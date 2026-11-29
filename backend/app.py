"""API de Seguimiento CEJ sobre PostgreSQL (modelo de 7 tablas: web/Modelo bd/schema.sql).

Arranque:  uvicorn app:app --reload --port 8000      (desde la carpeta backend/)
La web (Vite, puerto 5173) redirige /api/v1 a este servidor.

Sesión por cookie (httpOnly): POST /api/v1/sesion con correo y contraseña de un usuario de la
tabla `usuario`. Cada consulta filtra por el abogado de la sesión: nadie ve lo de otro.
"""

import os
from contextlib import contextmanager
from datetime import date, datetime
from typing import Optional

import psycopg
from fastapi import Cookie, Depends, FastAPI, HTTPException, Response
from fastapi.responses import JSONResponse
from psycopg.rows import dict_row
from pydantic import BaseModel

from seguridad import CLAVE_FALSA, hash_token, nuevo_token, verificar_clave

DB_URL = os.environ.get("CEJ_DB_URL", "postgresql://postgres:postgres@localhost:5432/cej")
COOKIE = "cej_sesion"
DIAS_SESION = 30
COOKIE_SEGURA = os.environ.get("CEJ_COOKIE_SECURE", "0") == "1"  # 1 en producción (solo HTTPS)

app = FastAPI(title="Seguimiento CEJ", version="0.2.0")


@contextmanager
def db():
    with psycopg.connect(DB_URL, row_factory=dict_row) as con:
        yield con


@app.exception_handler(psycopg.OperationalError)
def sin_base(_req, _exc):
    return JSONResponse(status_code=503, content={"detalle": "No se pudo conectar con la base de datos. ¿Está encendido PostgreSQL?"})


@app.exception_handler(HTTPException)
def error_http(_req, exc: HTTPException):
    # La web lee el mensaje del campo "detalle".
    return JSONResponse(status_code=exc.status_code, content={"detalle": exc.detail})


def no_encontrado(que: str):
    raise HTTPException(status_code=404, detail=f"No encontramos ese {que}.")


# ── Sesión ─────────────────────────────────────────────────────────────────────

def usuario_de_cookie(con, token: Optional[str]):
    if not token:
        return None
    return con.execute(
        """SELECT u.id, u.email, u.nombre, u.plan, u.plan_vence, u.activo
           FROM sesion s JOIN usuario u ON u.id = s.usuario_id
           WHERE s.token_hash = %(t)s AND s.expira_en > now() AND u.activo""",
        {"t": hash_token(token)},
    ).fetchone()


def usuario_actual(cej_sesion: Optional[str] = Cookie(default=None)) -> int:
    """Dependencia de cada endpoint privado: devuelve el id del abogado de la sesión."""
    with db() as con:
        u = usuario_de_cookie(con, cej_sesion)
    if not u:
        raise HTTPException(status_code=401, detail="Tu sesión expiró. Vuelve a entrar.")
    return u["id"]


class Credenciales(BaseModel):
    email: str
    clave: str


@app.post("/api/v1/sesion")
def entrar(datos: Credenciales, response: Response):
    with db() as con:
        u = con.execute(
            """SELECT id, email, nombre, plan, plan_vence, activo, clave_hash
               FROM usuario WHERE lower(email) = lower(%(e)s)""",
            {"e": datos.email.strip()},
        ).fetchone()
        valida = verificar_clave(datos.clave, u["clave_hash"] if u else CLAVE_FALSA)
        if not u or not valida:
            raise HTTPException(status_code=401, detail="Correo o contraseña incorrectos.")
        if not u["activo"]:
            raise HTTPException(status_code=403, detail="Tu cuenta está desactivada. Escríbenos para reactivarla.")
        token = nuevo_token()
        con.execute("DELETE FROM sesion WHERE expira_en <= now()")
        con.execute(
            "INSERT INTO sesion (token_hash, usuario_id, expira_en) VALUES (%(t)s, %(u)s, now() + make_interval(days => %(d)s))",
            {"t": hash_token(token), "u": u["id"], "d": DIAS_SESION},
        )
    response.set_cookie(COOKIE, token, max_age=DIAS_SESION * 86400, httponly=True, samesite="lax",
                        secure=COOKIE_SEGURA, path="/")
    del u["clave_hash"]
    return u


@app.get("/api/v1/sesion")
def sesion(cej_sesion: Optional[str] = Cookie(default=None)):
    """El usuario de la sesión, o null si no hay sesión (la web muestra entonces el login)."""
    with db() as con:
        return usuario_de_cookie(con, cej_sesion)


@app.delete("/api/v1/sesion", status_code=204)
def salir(cej_sesion: Optional[str] = Cookie(default=None)):
    if cej_sesion:
        with db() as con:
            con.execute("DELETE FROM sesion WHERE token_hash = %(t)s", {"t": hash_token(cej_sesion)})
    r = Response(status_code=204)
    r.delete_cookie(COOKIE, path="/")
    return r


# ── Expedientes ────────────────────────────────────────────────────────────────

SELECT_EXPEDIENTE = """
SELECT * FROM (
  SELECT e.id, e.codigo,
         COALESCE(e.organo, 'Por consultar') AS organo, COALESCE(e.juez, '—') AS juez,
         COALESCE(e.estado, '—') AS estado, COALESCE(e.etapa, '—') AS etapa,
         COALESCE(e.demandante, '—') AS demandante, COALESCE(e.demandado, '—') AS demandado,
         COALESCE(e.alias, '') AS alias, COALESCE(e.cliente, '') AS cliente,
         e.etiquetas, e.urgente, e.ultima_consulta, e.estado_sync,
         (SELECT count(*) FROM novedad n WHERE n.expediente_id = e.id AND NOT n.leida)::int AS novedades_sin_leer,
         (SELECT count(*) FROM cuaderno c WHERE c.expediente_id = e.id)::int AS cuadernos
  FROM expediente e
  WHERE e.usuario_id = %(u)s
) e
WHERE TRUE
"""

# Primero los que tienen novedades sin leer; luego urgentes; luego los consultados más recientemente.
ORDEN_EXPEDIENTES = " ORDER BY (e.novedades_sin_leer > 0) DESC, e.urgente DESC, e.ultima_consulta DESC NULLS FIRST, e.id"


@app.get("/api/v1/expedientes")
def listar_expedientes(q: str = "", estado: str = "", etiqueta: str = "", solo_novedades: bool = False,
                       u: int = Depends(usuario_actual)):
    sql = SELECT_EXPEDIENTE
    p: dict = {"u": u}
    if q.strip():
        sql += " AND concat_ws(' ', e.codigo, e.alias, e.cliente, e.organo, e.demandante, e.demandado) ILIKE %(q)s"
        p["q"] = f"%{q.strip()}%"
    if estado:
        sql += " AND e.estado = %(estado)s"
        p["estado"] = estado
    if etiqueta:
        sql += " AND %(etiqueta)s = ANY(e.etiquetas)"
        p["etiqueta"] = etiqueta
    if solo_novedades:
        sql += " AND e.novedades_sin_leer > 0"
    with db() as con:
        return con.execute(sql + ORDEN_EXPEDIENTES, p).fetchall()


@app.get("/api/v1/expedientes/{eid}")
def detalle_expediente(eid: int, u: int = Depends(usuario_actual)):
    with db() as con:
        e = con.execute(SELECT_EXPEDIENTE + " AND e.id = %(id)s", {"u": u, "id": eid}).fetchone()
        if not e:
            no_encontrado("expediente")
        e["cuadernos"] = con.execute(
            """
            SELECT c.id, c.expediente_id, c.codigo, COALESCE(c.nombre, 'Cuaderno ' || c.orden) AS nombre, c.orden,
                   (SELECT count(*) FROM acto a WHERE a.cuaderno_id = c.id)::int AS actos,
                   (SELECT count(*) FROM acto a JOIN novedad n ON n.acto_id = a.id
                     WHERE a.cuaderno_id = c.id AND n.tipo = 'acto_nuevo' AND NOT n.leida)::int AS actos_nuevos,
                   EXISTS (SELECT 1 FROM novedad n WHERE n.cuaderno_id = c.id AND n.tipo = 'cuaderno_nuevo' AND NOT n.leida) AS nuevo,
                   (SELECT max(COALESCE(a.fecha_resolucion, a.proveido)) FROM acto a WHERE a.cuaderno_id = c.id) AS ultimo_movimiento
            FROM cuaderno c
            WHERE c.expediente_id = %(id)s
            ORDER BY c.orden
            """,
            {"id": eid},
        ).fetchall()
        e["consultas"] = con.execute(
            """
            SELECT id, inicio, resultado, cuadernos_leidos, actos_encontrados
            FROM consulta WHERE expediente_id = %(id)s ORDER BY inicio DESC LIMIT 20
            """,
            {"id": eid},
        ).fetchall()
        return e


class AltaExpediente(BaseModel):
    codigo: str
    cliente: str = ""


@app.post("/api/v1/expedientes", status_code=201)
def agregar_expediente(datos: AltaExpediente, u: int = Depends(usuario_actual)):
    codigo = datos.codigo.strip().upper()
    with db() as con:
        try:
            fila = con.execute(
                """INSERT INTO expediente (usuario_id, codigo, cliente) VALUES (%(u)s, %(c)s, NULLIF(%(cli)s, ''))
                   RETURNING id""",
                {"u": u, "c": codigo, "cli": datos.cliente.strip()},
            ).fetchone()
        except psycopg.errors.UniqueViolation:
            raise HTTPException(status_code=409, detail="Ya sigues un expediente con ese código.")
        return con.execute(SELECT_EXPEDIENTE + " AND e.id = %(id)s", {"u": u, "id": fila["id"]}).fetchone()


class EdicionExpediente(BaseModel):
    alias: Optional[str] = None
    cliente: Optional[str] = None
    etiquetas: Optional[list[str]] = None
    urgente: Optional[bool] = None


@app.patch("/api/v1/expedientes/{eid}", status_code=204)
def editar_expediente(eid: int, datos: EdicionExpediente, u: int = Depends(usuario_actual)):
    cambios = datos.model_dump(exclude_none=True)
    if cambios:
        sets = ", ".join(f"{k} = %({k})s" for k in cambios)  # claves fijas del modelo, no del usuario
        with db() as con:
            r = con.execute(f"UPDATE expediente SET {sets} WHERE id = %(id)s AND usuario_id = %(u)s",
                            {**cambios, "id": eid, "u": u})
            if r.rowcount == 0:
                no_encontrado("expediente")
    return Response(status_code=204)


@app.delete("/api/v1/expedientes/{eid}", status_code=204)
def borrar_expediente(eid: int, u: int = Depends(usuario_actual)):
    with db() as con:
        r = con.execute("DELETE FROM expediente WHERE id = %(id)s AND usuario_id = %(u)s", {"id": eid, "u": u})
        if r.rowcount == 0:
            no_encontrado("expediente")
    return Response(status_code=204)


# ── Cuadernos y actos ──────────────────────────────────────────────────────────

@app.get("/api/v1/cuadernos/{cid}/actos")
def actos_de_cuaderno(cid: int, u: int = Depends(usuario_actual)):
    with db() as con:
        propio = con.execute(
            """SELECT 1 FROM cuaderno c JOIN expediente e ON e.id = c.expediente_id
               WHERE c.id = %(c)s AND e.usuario_id = %(u)s""",
            {"c": cid, "u": u},
        ).fetchone()
        if not propio:
            no_encontrado("cuaderno")
        return con.execute(
            """
            SELECT a.id, a.cuaderno_id, a.numero, a.fecha_resolucion,
                   COALESCE(a.resolucion, '') AS resolucion, COALESCE(a.acto, '') AS acto,
                   COALESCE(a.tipo_notificacion, '') AS tipo_notificacion, COALESCE(a.fojas, '') AS fojas,
                   COALESCE(a.proveido::text, '') AS proveido, COALESCE(a.sumilla, '') AS sumilla,
                   EXISTS (SELECT 1 FROM novedad n WHERE n.acto_id = a.id AND n.tipo = 'acto_nuevo' AND NOT n.leida) AS nuevo
            FROM acto a
            WHERE a.cuaderno_id = %(c)s
            ORDER BY a.numero
            """,
            {"c": cid},
        ).fetchall()


# ── Novedades ──────────────────────────────────────────────────────────────────

@app.get("/api/v1/novedades")
def listar_novedades(solo_sin_leer: bool = False, u: int = Depends(usuario_actual)):
    sql = """
        SELECT n.id, n.expediente_id, n.tipo, n.acto_id,
               COALESCE(n.cuaderno_id, a.cuaderno_id) AS cuaderno_id,
               COALESCE(n.detalle, '') AS detalle, n.leida, n.creada_en
        FROM novedad n
        JOIN expediente e ON e.id = n.expediente_id
        LEFT JOIN acto a ON a.id = n.acto_id
        WHERE e.usuario_id = %(u)s
    """
    if solo_sin_leer:
        sql += " AND NOT n.leida"
    sql += " ORDER BY n.creada_en DESC, n.id DESC"
    with db() as con:
        return con.execute(sql, {"u": u}).fetchall()


class Leidas(BaseModel):
    ids: list[int]


@app.post("/api/v1/novedades/leidas", status_code=204)
def marcar_leidas(datos: Leidas, u: int = Depends(usuario_actual)):
    if datos.ids:
        with db() as con:
            con.execute(
                """UPDATE novedad n SET leida = TRUE, leida_en = now()
                   FROM expediente e
                   WHERE e.id = n.expediente_id AND e.usuario_id = %(u)s AND n.id = ANY(%(ids)s) AND NOT n.leida""",
                {"u": u, "ids": datos.ids},
            )
    return Response(status_code=204)


@app.get("/api/v1/salud")
def salud():
    with db() as con:
        con.execute("SELECT 1")
    return {"ok": True, "hoy": date.today(), "hora": datetime.now()}
