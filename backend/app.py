"""API de Seguimiento CEJ sobre PostgreSQL (modelo: web/Modelo bd/schema.sql).

Arranque:  uvicorn app:app --reload --port 8000      (desde la carpeta backend/)
La web (Vite, puerto 5173) redirige /api/v1 a este servidor.

Sesión por cookie (httpOnly): POST /api/v1/sesion con correo y contraseña de un usuario de la
tabla `usuario`. Cada consulta filtra por el abogado de la sesión: nadie ve lo de otro.
"""

import os
import re
from datetime import date, datetime
from pathlib import Path
from typing import Optional

import psycopg
from fastapi import Cookie, Depends, FastAPI, HTTPException, Response
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

import actualizaciones
from comun import db, no_encontrado, usuario_actual, usuario_de_cookie
from seguridad import CLAVE_FALSA, cifrar_clave, hash_token, nuevo_token, verificar_clave

CODIGO_CEJ = re.compile(r"^\d{5}-\d{4}-\d{1,4}-\d{4}-[A-Z]{2}-[A-Z]{2}-\d{1,3}$")
COOKIE = "cej_sesion"
DIAS_SESION = 30
COOKIE_SEGURA = os.environ.get("CEJ_COOKIE_SECURE", "0") == "1"  # 1 en producción (solo HTTPS)

app = FastAPI(title="Seguimiento CEJ", version="0.3.0")
app.include_router(actualizaciones.router)
app.include_router(actualizaciones.router_ext)


@app.exception_handler(psycopg.OperationalError)
def sin_base(_req, _exc):
    return JSONResponse(status_code=503, content={"detalle": "No se pudo conectar con la base de datos. ¿Está encendido PostgreSQL?"})


@app.exception_handler(HTTPException)
def error_http(_req, exc: HTTPException):
    # La web lee el mensaje del campo "detalle".
    return JSONResponse(status_code=exc.status_code, content={"detalle": exc.detail})


# ── Sesión ─────────────────────────────────────────────────────────────────────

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


# ── Perfil del abogado (sus datos y los que pide el CEJ) ───────────────────────

SELECT_PERFIL = """SELECT id, email, nombre, plan, plan_vence, activo, tipo_documento, numero_documento,
                          codigo_verificacion, fecha_emision, fecha_nacimiento
                   FROM usuario WHERE id = %(u)s"""


@app.get("/api/v1/perfil")
def ver_perfil(u: int = Depends(usuario_actual)):
    with db() as con:
        return con.execute(SELECT_PERFIL, {"u": u}).fetchone()


class EdicionPerfil(BaseModel):
    nombre: Optional[str] = None
    tipo_documento: Optional[str] = None
    numero_documento: Optional[str] = None
    codigo_verificacion: Optional[str] = None
    fecha_emision: Optional[date] = None
    fecha_nacimiento: Optional[date] = None


@app.patch("/api/v1/perfil")
def editar_perfil(datos: EdicionPerfil, u: int = Depends(usuario_actual)):
    cambios = datos.model_dump(exclude_unset=True)
    for k in ("nombre", "tipo_documento", "numero_documento", "codigo_verificacion"):
        if isinstance(cambios.get(k), str):
            cambios[k] = cambios[k].strip() or None
    if "nombre" in cambios and not cambios["nombre"]:
        raise HTTPException(status_code=400, detail="Escribe tu nombre.")
    if cambios.get("tipo_documento") not in (None, "DNI", "CE"):
        raise HTTPException(status_code=400, detail="El tipo de documento debe ser DNI o CE.")
    tipo = cambios.get("tipo_documento") or "DNI"
    num = cambios.get("numero_documento")
    if num and tipo == "DNI" and not re.fullmatch(r"\d{8}", num):
        raise HTTPException(status_code=400, detail="El DNI debe tener 8 dígitos.")
    if num and tipo == "CE" and not re.fullmatch(r"[A-Za-z0-9]{6,12}", num):
        raise HTTPException(status_code=400, detail="El carné de extranjería debe tener de 6 a 12 caracteres.")
    ver = cambios.get("codigo_verificacion")
    if ver and not re.fullmatch(r"[0-9A-Za-z]", ver):
        raise HTTPException(status_code=400, detail="El código de verificación es un solo dígito o letra.")
    hoy = date.today()
    emi, nac = cambios.get("fecha_emision"), cambios.get("fecha_nacimiento")
    if emi and emi > hoy:
        raise HTTPException(status_code=400, detail="La fecha de emisión no puede ser futura.")
    if nac and nac > hoy:
        raise HTTPException(status_code=400, detail="La fecha de nacimiento no puede ser futura.")
    if emi and nac and emi < nac:
        raise HTTPException(status_code=400, detail="La fecha de emisión no puede ser anterior a la de nacimiento.")
    with db() as con:
        if cambios:
            sets = ", ".join(f"{k} = %({k})s" for k in cambios)  # claves fijas del modelo, no del usuario
            con.execute(f"UPDATE usuario SET {sets} WHERE id = %(u)s", {**cambios, "u": u})
        return con.execute(SELECT_PERFIL, {"u": u}).fetchone()


class CambioClave(BaseModel):
    actual: str
    nueva: str


@app.post("/api/v1/perfil/clave", status_code=204)
def cambiar_clave(datos: CambioClave, u: int = Depends(usuario_actual)):
    if len(datos.nueva) < 8:
        raise HTTPException(status_code=400, detail="La contraseña nueva debe tener al menos 8 caracteres.")
    with db() as con:
        fila = con.execute("SELECT clave_hash FROM usuario WHERE id = %(u)s", {"u": u}).fetchone()
        if not verificar_clave(datos.actual, fila["clave_hash"]):
            raise HTTPException(status_code=400, detail="La contraseña actual no es correcta.")
        con.execute("UPDATE usuario SET clave_hash = %(h)s WHERE id = %(u)s", {"h": cifrar_clave(datos.nueva), "u": u})
    return Response(status_code=204)


# ── Expedientes ────────────────────────────────────────────────────────────────

SELECT_EXPEDIENTE = """
SELECT * FROM (
  SELECT e.id, e.codigo,
         COALESCE(e.organo, 'Por consultar') AS organo, COALESCE(e.juez, '—') AS juez,
         COALESCE(e.estado, '—') AS estado, COALESCE(e.etapa, '—') AS etapa,
         COALESCE(e.demandante, '—') AS demandante, COALESCE(e.demandado, '—') AS demandado,
         COALESCE(e.alias, '') AS alias, COALESCE(e.cliente, '') AS cliente,
         COALESCE(e.parte_consulta, '') AS parte_consulta,
         e.etiquetas, e.urgente, e.ultima_consulta, e.estado_sync,
         (SELECT count(*) FROM novedad n WHERE n.expediente_id = e.id AND NOT n.leida)::int AS novedades_sin_leer,
         (SELECT count(*) FROM cuaderno c WHERE c.expediente_id = e.id)::int AS cuadernos,
         -- Último escrito presentado, en cualquier cuaderno. Sin fecha de ingreso (actos guardados antes de
         -- leerla), se usa la del proveído, que es posterior pero cercana.
         (SELECT max(COALESCE(a.fecha_ingreso, a.proveido)) FROM acto a JOIN cuaderno c ON c.id = a.cuaderno_id
          WHERE c.expediente_id = e.id AND a.acto ILIKE 'ESCRITO%%') AS ultimo_escrito
  FROM expediente e
  WHERE e.usuario_id = %(u)s
) e
WHERE TRUE
"""

# Primero los que tienen novedades sin leer; luego urgentes; luego los consultados más recientemente.
ORDEN_EXPEDIENTES = " ORDER BY (e.novedades_sin_leer > 0) DESC, e.urgente DESC, e.ultima_consulta DESC NULLS FIRST, e.id"


@app.get("/api/v1/expedientes")
def listar_expedientes(q: str = "", estado: str = "", etiqueta: str = "", solo_novedades: bool = False,
                       sin_escritos: int = 0, unidad: str = "meses", u: int = Depends(usuario_actual)):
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
    orden = ORDEN_EXPEDIENTES
    if sin_escritos > 0:
        # Sin escritos en los últimos N días o meses (o ninguno). Los nunca consultados no cuentan: no se sabe.
        if unidad not in ("dias", "meses"):
            raise HTTPException(status_code=400, detail="La unidad del plazo debe ser «dias» o «meses».")
        intervalo = "make_interval(days => %(n)s)" if unidad == "dias" else "make_interval(months => %(n)s)"
        sql += (" AND e.ultima_consulta IS NOT NULL"
                f" AND (e.ultimo_escrito IS NULL OR e.ultimo_escrito < current_date - {intervalo})")
        p["n"] = min(sin_escritos, 36500 if unidad == "dias" else 1200)
        orden = " ORDER BY e.ultimo_escrito NULLS FIRST, e.id"   # los más abandonados primero
    with db() as con:
        return con.execute(sql + orden, p).fetchall()


@app.get("/api/v1/expedientes/{eid}")
def detalle_expediente(eid: int, u: int = Depends(usuario_actual)):
    with db() as con:
        e = con.execute(SELECT_EXPEDIENTE + " AND e.id = %(id)s", {"u": u, "id": eid}).fetchone()
        if not e:
            no_encontrado("expediente")
        # Resto del «Reporte de expediente» del CEJ ('' si aún no se consultó o el CEJ no lo trae).
        e.update(con.execute(
            """SELECT COALESCE(distrito, '') AS distrito, COALESCE(especialista, '') AS especialista,
                      fecha_inicio, COALESCE(proceso, '') AS proceso, COALESCE(observacion, '') AS observacion,
                      COALESCE(especialidad, '') AS especialidad, COALESCE(materia, '') AS materia,
                      fecha_conclusion, COALESCE(ubicacion, '') AS ubicacion,
                      COALESCE(motivo_conclusion, '') AS motivo_conclusion, COALESCE(sumilla, '') AS sumilla
               FROM expediente WHERE id = %(id)s""", {"id": eid}).fetchone())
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
    parte: str          # apellido o razón social de una de las partes: el CEJ lo exige
    cliente: str = ""


@app.post("/api/v1/expedientes", status_code=202)
def agregar_expediente(datos: AltaExpediente, u: int = Depends(usuario_actual)):
    codigo = datos.codigo.strip().upper()
    if not CODIGO_CEJ.match(codigo):
        raise HTTPException(status_code=400, detail="El código debe tener 7 partes, por ejemplo 00376-2016-0-1706-JR-CO-08.")
    # Forma única: el cuaderno «000», «00» o «0» es el mismo (así lo escribe el CEJ en sus reportes).
    p = codigo.split("-")
    p[2] = str(int(p[2]))
    codigo = "-".join(p)
    if len(datos.parte.strip()) < 2:
        raise HTTPException(status_code=400, detail="Escribe el apellido o la razón social de una de las partes.")
    with db() as con:
        if con.execute("SELECT 1 FROM expediente WHERE usuario_id = %(u)s AND codigo = %(c)s",
                       {"u": u, "c": codigo}).fetchone():
            raise HTTPException(status_code=409, detail="Ya sigues un expediente con ese código.")
    # No se inserta aquí: se consulta en el CEJ y solo se guarda si la consulta termina bien.
    return actualizaciones.iniciar_alta(u, codigo, datos.parte.strip(), datos.cliente.strip())


class EdicionExpediente(BaseModel):
    alias: Optional[str] = None
    cliente: Optional[str] = None
    etiquetas: Optional[list[str]] = None
    urgente: Optional[bool] = None
    parte_consulta: Optional[str] = None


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
                   EXISTS (SELECT 1 FROM novedad n WHERE n.acto_id = a.id AND n.tipo = 'acto_nuevo' AND NOT n.leida) AS nuevo,
                   a.documento IS NOT NULL AS tiene_documento, a.documento_nombre
            FROM acto a
            WHERE a.cuaderno_id = %(c)s
            ORDER BY a.numero
            """,
            {"c": cid},
        ).fetchall()


CARPETA_BACKEND = Path(__file__).resolve().parent


@app.get("/api/v1/actos/{aid}/documento")
def documento_de_acto(aid: int, u: int = Depends(usuario_actual)):
    """El documento que el CEJ ofrecía para este acto, tal como se descargó en la última consulta."""
    with db() as con:
        a = con.execute(
            """SELECT a.documento, a.documento_nombre, a.documento_tipo
               FROM acto a JOIN cuaderno c ON c.id = a.cuaderno_id JOIN expediente e ON e.id = c.expediente_id
               WHERE a.id = %(a)s AND e.usuario_id = %(u)s""",
            {"a": aid, "u": u},
        ).fetchone()
    if not a:
        no_encontrado("acto")
    archivo = (CARPETA_BACKEND / a["documento"]).resolve() if a["documento"] else None
    if not archivo or not archivo.is_relative_to(CARPETA_BACKEND / "salida" / "documentos") or not archivo.is_file():
        raise HTTPException(status_code=404, detail="Este acto no tiene documento guardado. Actualiza el expediente para traerlo del CEJ.")
    return FileResponse(archivo, media_type=a["documento_tipo"] or "application/octet-stream",
                        filename=a["documento_nombre"] or archivo.name)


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
