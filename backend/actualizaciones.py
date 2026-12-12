"""Actualización de expedientes: la extensión consulta el CEJ en el navegador del abogado.

Por qué la extensión: el CEJ protege su página con Radware, que no deja pasar a un navegador
automatizado. La extensión trabaja en el Edge/Chrome normal del abogado (donde él mismo entra al CEJ)
y solo hace lo repetitivo: rellenar el formulario, resolver el CAPTCHA y traer los reportes.
El CAPTCHA lo lee captcha_ocr.py (OCR local) y se envía solo (CEJ_CAPTCHA_AUTO=0: solo se sugiere en la
web); si el OCR no da texto, lo escribe el abogado en la web. No evade la verificación de seguridad
(Radware): si el CEJ la pide, la completa el abogado.

Flujo por expediente:
1. El hilo de la actualización publica un `trabajo` (código, parte y un token de un solo uso).
2. La página /actualizar de la web se lo pasa a la extensión, que abre una pestaña del CEJ.
3. La extensión habla con /api/v1/ext/* usando el token: manda la imagen del CAPTCHA, recoge el texto
   que leyó el OCR (o que escribió el abogado) y, al final, envía el HTML de cada cuaderno.
4. Antes del reporte, la extensión pregunta qué documentos de actos faltan (/documentos/faltantes), los
   descarga del CEJ con la sesión de esa pestaña (el enlace no sirve fuera de ella) y los sube uno a uno.
5. procesador.py guarda cuadernos, actos (con su documento, si llegó) y novedades.

Un expediente recién agregado (alta) no existe en la base hasta que su primera consulta sale bien:
viaja en memoria con id None y se inserta en la misma transacción que sus cuadernos. Si la consulta
falla, se cancela o nadie responde, no queda nada guardado.

El documento de identidad, si el CEJ lo pide, va de la web a la extensión directamente: no pasa por aquí.
"""

from __future__ import annotations

import base64
import binascii
import os
import queue
import random
import re
import secrets
import threading
import time
import traceback
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel

import psycopg

import procesador

try:  # opcional: sin ddddocr/OpenCV no hay sugerencia de CAPTCHA
    import captcha_ocr
except ImportError:
    captcha_ocr = None
from cej_parser import parsear_reporte, partes_codigo
from comun import db, usuario_actual

PAUSA_MIN = float(os.environ.get("CEJ_PAUSA_MIN", "20"))   # RNF-01: 20–45 s entre expedientes
PAUSA_MAX = float(os.environ.get("CEJ_PAUSA_MAX", "45"))
CEJ_URL = os.environ.get("CEJ_URL", "https://cej.pj.gob.pe/cej/forms/busquedaform.html")
API_PUBLICA = os.environ.get("CEJ_API_PUBLICA", "http://127.0.0.1:8000")   # adonde llama la extensión
# El OCR (captcha_ocr.py) escribe y envía el CAPTCHA solo. CEJ_CAPTCHA_AUTO=0: solo lo sugiere en la web.
CAPTCHA_AUTO = os.environ.get("CEJ_CAPTCHA_AUTO", "1") != "0"
ESPERA_PERSONA_S = 10 * 60     # sin noticias en 10 min (CAPTCHA sin escribir, pestaña cerrada…): se abandona
AVISO_EXTENSION_S = 45          # si la extensión no da señales en este tiempo, la web lo avisa
# Fallos pasajeros (CAPTCHA que no coincide, error del CEJ, página que no cargó, pestaña sin respuesta): la
# pestaña se cierra y el MISMO expediente se reintenta en una nueva, sin límite, hasta que salga o se cancele.
# «sin_resultados» no se reintenta: el CEJ respondió que no existe ese código con esa parte.
REINTENTAR = {"captcha_fallido", "bloqueado", "error_parser"}
PAUSAS_REINTENTO_S = (15, 30, 60, 120)   # pausa antes de cada reintento (la última se repite)
CARPETA_HTML = Path(__file__).resolve().parent / "salida" / "html"   # HTML crudo (datos de terceros: no se sube)
CARPETA_DOCS = Path(__file__).resolve().parent / "salida" / "documentos"   # documentos de los actos (tampoco se suben)
# Documentos por consulta: los que falten se piden en las siguientes, para no cargar al CEJ de golpe.
MAX_DOCUMENTOS = int(os.environ.get("CEJ_MAX_DOCUMENTOS", "40"))
MAX_BYTES_DOCUMENTO = 30 * 1024 * 1024
# Un documento que el CEJ no entregó no se vuelve a pedir en cada consulta: se espera este tiempo.
REINTENTO_DOCUMENTO_H = float(os.environ.get("CEJ_REINTENTO_DOCUMENTO_H", "24"))
EXTENSIONES = {"application/pdf": ".pdf", "application/msword": ".doc",
               "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
               "image/jpeg": ".jpg", "image/png": ".png", "image/tiff": ".tif", "application/zip": ".zip"}

router = APIRouter(prefix="/api/v1/actualizaciones")
router_ext = APIRouter(prefix="/api/v1/ext")
_actuales: dict[int, "Actualizacion"] = {}
_por_token: dict[str, "Actualizacion"] = {}
_lock = threading.Lock()


class Cancelada(Exception):
    pass


class Actualizacion:
    def __init__(self, usuario_id: int, expedientes: list[dict], identidad: Optional[dict] = None):
        self.usuario_id = usuario_id
        self.identidad = identidad   # documento del perfil: la extensión lo usa si el CEJ lo pide
        self.cola = expedientes
        self._lock = threading.Lock()
        self._eventos: queue.Queue = queue.Queue()
        self._cancelar = threading.Event()
        self._captcha: Optional[str] = None
        self.trabajo: Optional[dict] = None
        self._exp: Optional[dict] = None
        self._docs_pedidos: dict[tuple[str, str], str] = {}   # (cuaderno, huella) → url que se pidió descargar
        self._docs: dict[tuple[str, str], dict] = {}          # (cuaderno, huella) → {documento, nombre, tipo}
        self._docs_pendientes = 0                              # los que no entraron por MAX_DOCUMENTOS
        self.estado = {
            "fase": "iniciando", "total": len(expedientes), "hechos": 0, "fallidos": 0,
            "actual": None, "actual_nombre": None, "captcha_img": None, "captcha_sugerencia": None, "intento": 1,
            "mensaje": "", "resultados": [], "trabajo": None,
            "documentos": None,   # {total, actual, guardados, pendientes} mientras se descargan los del expediente
        }

    # ── estado compartido con la web ───────────────────────────────────────────
    def foto(self) -> dict:
        with self._lock:
            return {**self.estado, "resultados": list(self.estado["resultados"])}

    def _set(self, **kw):
        with self._lock:
            self.estado.update(kw)

    @property
    def activa(self) -> bool:
        return self.estado["fase"] not in ("terminada", "cancelada")

    def cancelar(self):
        self._cancelar.set()
        self._eventos.put({"tipo": "_cancelar"})

    # ── lo que manda la web ────────────────────────────────────────────────────
    def recibir_captcha(self, texto: str):
        with self._lock:
            self._captcha = texto
            self.estado.update(fase="consultando", captcha_img=None, mensaje="Consultando el CEJ…")

    # ── lo que manda la extensión ──────────────────────────────────────────────
    def token_valido(self, token: str, job_id: str) -> bool:
        t = self.trabajo
        return bool(t) and secrets.compare_digest(t["token"], token) and t["id"] == job_id

    def sacar_captcha(self) -> dict:
        if self._cancelar.is_set():
            return {"cancelar": True}
        with self._lock:
            texto, self._captcha = self._captcha, None
        return {"texto": texto} if texto else {}

    def evento(self, ev: dict):
        self._eventos.put(ev)

    def documentos_faltantes(self, cuadernos: list[dict]) -> list[dict]:
        """Actos de estos reportes con documento en el CEJ que todavía no está guardado. Se saltan los que
        fallaron hace menos de REINTENTO_DOCUMENTO_H horas y, pasado MAX_DOCUMENTOS, el resto queda para después."""
        exp = self._exp
        if exp is None:
            return []
        guardados: set[tuple[str, str]] = set(self._docs)
        if exp["id"] is not None:
            with db() as con:
                guardados |= {(r["codigo"], r["huella"]) for r in con.execute(
                    """SELECT c.codigo, a.huella FROM acto a JOIN cuaderno c ON c.id = a.cuaderno_id
                       WHERE c.expediente_id = %(e)s
                         AND (a.documento IS NOT NULL
                              OR a.documento_fallo > now() - make_interval(secs => %(s)s))""",
                    {"e": exp["id"], "s": REINTENTO_DOCUMENTO_H * 3600}).fetchall()}
        faltan, pendientes = [], 0
        for c in cuadernos:
            try:
                d = parsear_reporte(c.get("html") or "")
            except Exception:
                continue
            codigo = d["codigo"] or c.get("codigo") or ""
            for a in d["actos"]:
                clave = (codigo, a["huella"])
                if not a["documento_url"] or clave in guardados:
                    continue
                guardados.add(clave)
                if len(faltan) >= MAX_DOCUMENTOS:
                    pendientes += 1
                    continue
                faltan.append({"cuaderno": codigo, "huella": a["huella"], "url": a["documento_url"],
                               "acto": a["acto"] or "acto", "fecha": a["fecha_resolucion"]})
        with self._lock:
            self._docs_pedidos.update({(f["cuaderno"], f["huella"]): f["url"] for f in faltan})
            self._docs_pendientes = pendientes
            if faltan:
                self.estado.update(documentos={"total": len(faltan), "actual": 0, "guardados": 0, "pendientes": pendientes},
                                   mensaje=f"Descargando los documentos de {len(faltan)} acto(s) nuevos o que faltaban…")
        return faltan

    def guardar_documento(self, cuaderno: str, huella: str, nombre: str, tipo: str, datos: bytes):
        """Guarda un documento que la extensión bajó del CEJ. Solo los que se le pidieron."""
        clave = (cuaderno, huella)
        with self._lock:
            if clave not in self._docs_pedidos:
                raise HTTPException(status_code=400, detail="Ese documento no se pidió.")
        tipo = (tipo or "application/octet-stream").split(";")[0].strip().lower()
        ext = EXTENSIONES.get(tipo) or (Path(nombre).suffix.lower() if re.fullmatch(r"\.\w{1,5}", Path(nombre).suffix) else ".bin")
        carpeta = CARPETA_DOCS / re.sub(r"[^\w-]", "_", cuaderno)
        carpeta.mkdir(parents=True, exist_ok=True)
        archivo = carpeta / (re.sub(r"[^\w-]", "_", huella) + ext)
        archivo.write_bytes(datos)
        nombre = re.sub(r'[\\/:*?"<>|\r\n]', "_", nombre).strip() or archivo.name
        if not Path(nombre).suffix:
            nombre += ext
        with self._lock:
            self._docs[clave] = {"documento": str(archivo.relative_to(CARPETA_DOCS.parent.parent)).replace("\\", "/"),
                                 "nombre": nombre[:200], "tipo": tipo}
            if self.estado["documentos"]:
                d = self.estado["documentos"]
                self.estado["documentos"] = {**d, "guardados": d["guardados"] + 1}

    # ── hilo de la actualización ───────────────────────────────────────────────
    def ejecutar(self):
        try:
            for i, exp in enumerate(self.cola):
                if self._cancelar.is_set():
                    break
                self._uno(exp)
                self._set(hechos=self.estado["hechos"] + 1)
                if i < len(self.cola) - 1 and not self._cancelar.is_set():
                    s = random.uniform(PAUSA_MIN, PAUSA_MAX)
                    self._set(fase="pausa", trabajo=None,
                              mensaje=f"Pausa de {s:.0f} s antes del siguiente, para no saturar el CEJ.")
                    fin = time.time() + s
                    while time.time() < fin and not self._cancelar.is_set():
                        time.sleep(0.25)
        except Cancelada:
            pass
        except Exception as e:
            traceback.print_exc()
            self._set(mensaje=f"La actualización se detuvo: {e}")
        finally:
            self._soltar_trabajo()
            cancelada = self._cancelar.is_set()
            extra = {"mensaje": "Actualización cancelada."} if cancelada else {"mensaje": ""}
            self._set(fase="cancelada" if cancelada else "terminada", actual=None, actual_nombre=None,
                      captcha_img=None, trabajo=None, **extra)

    def _soltar_trabajo(self):
        with _lock:
            if self.trabajo:
                _por_token.pop(self.trabajo["token"], None)
        self.trabajo = None

    def _uno(self, exp: dict):
        self._exp = exp
        with self._lock:
            self._docs_pedidos, self._docs, self._docs_pendientes = {}, {}, 0
            self.estado["documentos"] = None
        nombre = exp["alias"] or exp["codigo"]
        self._set(actual=exp["codigo"], actual_nombre=nombre, intento=1, captcha_img=None)
        parte = (exp.get("parte_consulta") or "").strip()
        if not parte:
            self._fin(exp, "error_parser", "Falta la parte (apellido o razón social) para consultar el CEJ.", None, 0)
            return
        for n in range(1, 10**6):
            fallo = self._intento(exp, parte)
            if fallo is None:
                return
            resultado, detalle, uri = fallo
            if resultado not in REINTENTAR:
                self._registrar_fallo(exp, resultado, uri)
                self._fin(exp, resultado, detalle, uri, 0)
                return
            # Pasajero: la extensión ya cerró su pestaña. Se espera y se abre otra para el mismo expediente.
            self._soltar_trabajo()
            s = PAUSAS_REINTENTO_S[min(n, len(PAUSAS_REINTENTO_S)) - 1]
            self._set(fase="pausa", trabajo=None, captcha_img=None,
                      mensaje=f"Falló el intento {n} ({detalle.rstrip('.')}). Cerramos la pestaña y volvemos a intentar en {s} s…")
            fin = time.time() + s
            while time.time() < fin:
                if self._cancelar.is_set():
                    raise Cancelada()
                time.sleep(0.25)

    def _intento(self, exp: dict, parte: str) -> Optional[tuple[str, str, Optional[str]]]:
        """Una consulta en una pestaña nueva. None si terminó (bien, o con un resultado ya registrado);
        si no, (resultado, detalle, html_uri) del fallo, para que _uno decida si reintenta."""
        token = secrets.token_urlsafe(24)
        self.trabajo = {"id": secrets.token_hex(8), "token": token, "api": API_PUBLICA, "cej_url": CEJ_URL,
                        "expediente_id": exp["id"] or 0, "codigo_completo": exp["codigo"],
                        "codigo": partes_codigo(exp["codigo"]), "parte": parte.upper(),
                        **({"identidad": self.identidad} if self.identidad else {})}
        with _lock:
            _por_token[token] = self
        with self._eventos.mutex:
            self._eventos.queue.clear()
        self._set(fase="esperando_extension", trabajo=dict(self.trabajo),
                  mensaje="Abriendo el CEJ en tu navegador…")

        ultimo = inicio = time.time()
        avisado = False
        while True:
            if self._cancelar.is_set():
                raise Cancelada()
            try:
                ev = self._eventos.get(timeout=1)
            except queue.Empty:
                quieto = time.time() - ultimo
                if self.estado["fase"] == "esperando_extension" and not avisado and time.time() - inicio > AVISO_EXTENSION_S:
                    avisado = True
                    self._set(mensaje="La extensión no responde. Revisa que esté instalada y activa, y que esta "
                                      "pestaña siga abierta.")
                if quieto > ESPERA_PERSONA_S:
                    return "error_parser", "sin respuesta de la pestaña del CEJ en 10 minutos", None
                continue
            ultimo = time.time()
            tipo = ev.get("tipo")
            if tipo == "_cancelar":
                raise Cancelada()
            if tipo == "captcha":
                self._set(fase="esperando_captcha", captcha_img=ev.get("img"), captcha_sugerencia=None,
                          intento=ev.get("intento") or 1, mensaje=ev.get("detalle") or "")
                threading.Thread(target=self._sugerir_captcha, args=(ev.get("img"),), daemon=True).start()
            elif tipo == "progreso":
                with self._lock:
                    self.estado.update(fase="consultando", mensaje=ev.get("detalle") or "Consultando el CEJ…")
                    if ev.get("doc_actual") and self.estado["documentos"]:
                        self.estado["documentos"] = {**self.estado["documentos"], "actual": ev["doc_actual"]}
            elif tipo == "verificacion":
                self._set(fase="bloqueado", captcha_img=None,
                          mensaje="El CEJ pidió una verificación de seguridad. Complétala en la pestaña del CEJ que "
                                  "se abrió en tu navegador; la consulta sigue sola después.")
            elif tipo == "identidad":
                self._set(fase="esperando_identidad", captcha_img=None,
                          mensaje=ev.get("detalle") or "El CEJ pide validar la identidad de quien consulta.")
            elif tipo == "reporte":
                self._procesar(exp, ev)
                return None
            elif tipo == "error":
                uri = self._guardar_html(exp, [("error.html", ev["html"])] if ev.get("html") else [])
                resultado = ev.get("resultado") if ev.get("resultado") in procesador.ESTADO_POR_RESULTADO else "error_parser"
                return resultado, ev.get("detalle") or "La consulta no terminó.", uri

    def _sugerir_captcha(self, img: Optional[str]):
        """Lee la imagen con OCR. Con CAPTCHA_AUTO lo envía como si lo hubiera escrito el abogado (si falla, la
        extensión trae otra imagen y se vuelve a leer, hasta sus 3 intentos); si no, queda como sugerencia.
        Si el OCR no da texto, el campo de la web queda para escribirlo a mano."""
        texto = captcha_ocr.sugerir(img) if captcha_ocr else None
        if not texto:
            return
        with self._lock:
            if self.estado["captcha_img"] != img or self.estado["fase"] != "esperando_captcha":
                return   # llegó otra imagen, o alguien ya lo escribió a mano
            self.estado["captcha_sugerencia"] = texto
            if CAPTCHA_AUTO:
                self._captcha = texto
                self.estado.update(fase="consultando", captcha_img=None,
                                   mensaje=f"CAPTCHA leído automáticamente ({texto}). Consultando el CEJ…")

    def _procesar(self, exp: dict, ev: dict):
        self._set(fase="consultando", captcha_img=None, mensaje="Guardando cuadernos y actos…")
        recibidos = [c for c in (ev.get("cuadernos") or []) if c.get("html")]
        htmls = ([("resultados.html", ev["lista"])] if ev.get("lista") else []) + \
                [(f"cuaderno_{i}.html", c["html"]) for i, c in enumerate(recibidos, start=1)]
        uri = self._guardar_html(exp, htmls)
        try:
            cuadernos = []
            for c in recibidos:
                d = parsear_reporte(c["html"])
                d["codigo"] = d["codigo"] or c.get("codigo")
                cuadernos.append(d)
            if not cuadernos or not any(c["actos"] or c["organo"] for c in cuadernos):
                raise ValueError("el reporte no tiene datos ni actos reconocibles")
            # Un alta se inserta aquí, en la misma transacción que sus cuadernos: si algo falla, no queda nada.
            with db() as con:
                if exp["id"] is None:
                    exp["id"] = con.execute(
                        """INSERT INTO expediente (usuario_id, codigo, cliente, parte_consulta)
                           VALUES (%(u)s, %(c)s, NULLIF(%(cli)s, ''), %(p)s) RETURNING id""",
                        {"u": self.usuario_id, "c": exp["codigo"], "cli": exp.get("cliente") or "",
                         "p": exp["parte_consulta"]}).fetchone()["id"]
                try:
                    with self._lock:
                        docs = dict(self._docs)
                        fallidos = set(self._docs_pedidos) - set(docs)   # pedidos que no llegaron
                    res = procesador.registrar_ok(con, exp, self.usuario_id, cuadernos, uri, docs, fallidos)
                except Exception:
                    if exp.get("alta"):
                        exp["id"] = None   # la transacción se deshace: el alta no llegó a guardarse
                    raise
        except Exception as e:
            if exp.get("alta") and isinstance(e, psycopg.errors.UniqueViolation):
                # Mientras se consultaba, el mismo código se agregó por otro lado.
                self._fin(exp, "error_parser", "Ya sigues un expediente con ese código.", uri, 0)
                return
            traceback.print_exc()
            self._registrar_fallo(exp, "error_parser", uri)
            self._fin(exp, "error_parser", f"No pude leer el reporte: {e}", uri, 0)
            return
        detalle = (f"{res['cuadernos']} cuaderno(s), {res['actos']} actos. " +
                   ("Primera consulta: queda como base." if res["linea_base"] else
                    f"{res['novedades']} novedad(es)." if res["novedades"] else "Sin cambios."))
        detalle += _resumen_documentos(len(docs), len(fallidos), self._docs_pendientes)
        self._fin(exp, "ok", detalle, uri, res["novedades"])

    def _registrar_fallo(self, exp: dict, resultado: str, uri: Optional[str]):
        if exp["id"] is None:
            return   # alta que no salió bien: no se guarda el expediente ni su consulta
        with db() as con:
            procesador.registrar_fallo(con, exp, self.usuario_id, resultado, uri)

    def _fin(self, exp: dict, resultado: str, detalle: str, uri: Optional[str], novedades: int):
        self._soltar_trabajo()
        with self._lock:
            self.estado["trabajo"] = None
            self.estado["documentos"] = None
            self.estado["resultados"].append({"expediente_id": exp["id"], "codigo": exp["codigo"],
                                              "nombre": exp["alias"] or exp["codigo"], "resultado": resultado,
                                              "detalle": detalle, "novedades": novedades})
            if resultado != "ok":
                self.estado["fallidos"] += 1

    def _guardar_html(self, exp: dict, htmls: list[tuple[str, str]]) -> Optional[str]:
        if not htmls:
            return None
        carpeta = CARPETA_HTML / (str(exp["id"]) if exp["id"] else "alta_" + exp["codigo"]) / datetime.now().strftime("%Y%m%d_%H%M%S")
        carpeta.mkdir(parents=True, exist_ok=True)
        for nombre, html in htmls:
            (carpeta / re.sub(r"[^\w.-]", "_", nombre)).write_text(html, encoding="utf-8")
        return str(carpeta.relative_to(CARPETA_HTML.parent.parent)).replace("\\", "/")


def _identidad(p: Optional[dict]) -> Optional[dict]:
    """Documento del perfil en el formato de la extensión, solo si está completo."""
    if not p or not p["numero_documento"] or not p["fecha_emision"] or not p["fecha_nacimiento"]:
        return None
    tipo = p["tipo_documento"] or "DNI"
    if tipo == "DNI" and not p["codigo_verificacion"]:
        return None
    return {"tipo": tipo, "numero": p["numero_documento"], "verificador": p["codigo_verificacion"],
            "emision": p["fecha_emision"].isoformat(), "nacimiento": p["fecha_nacimiento"].isoformat()}


def _inactiva() -> dict:
    return {"fase": "inactiva", "total": 0, "hechos": 0, "fallidos": 0, "actual": None, "actual_nombre": None,
            "captcha_img": None, "captcha_sugerencia": None, "intento": 1, "mensaje": "", "resultados": [],
            "trabajo": None, "documentos": None}


def _resumen_documentos(guardados: int, fallidos: int, pendientes: int) -> str:
    """Frase para el resultado del expediente; vacía si no hubo nada que descargar."""
    partes = []
    if guardados:
        partes.append(f"{guardados} documento(s) descargado(s)")
    if fallidos:
        h = f"{REINTENTO_DOCUMENTO_H:g}"
        partes.append(f"{fallidos} que el CEJ no entregó (se reintentan en {h} h)")
    if pendientes:
        partes.append(f"{pendientes} quedan para la próxima consulta")
    return (" " + "; ".join(partes) + ".") if partes else ""


def _actual(u: int) -> Optional[Actualizacion]:
    with _lock:
        return _actuales.get(u)


# ── Endpoints de la web (sesión del abogado) ───────────────────────────────────

class Inicio(BaseModel):
    ids: Optional[list[int]] = None   # sin ids: todos los que no están archivados


@router.post("")
def iniciar(datos: Inicio, u: int = Depends(usuario_actual)):
    with _lock:
        a = _actuales.get(u)
        if a and a.activa:
            # Pedir una nueva reemplaza a la anterior (p. ej. quedó esperando en un navegador sin la extensión
            # o se borró su expediente). La extensión cierra la pestaña vieja al ver que su trabajo ya no existe.
            a.cancelar()
        with db() as con:
            sql = """SELECT id, codigo, alias, estado, etapa, juez, parte_consulta, demandante
                     FROM expediente WHERE usuario_id = %(u)s"""
            if datos.ids:
                sql += " AND id = ANY(%(ids)s)"
            else:
                sql += " AND COALESCE(estado, '') NOT ILIKE 'archivado'"
            sql += " ORDER BY urgente DESC, ultima_consulta NULLS FIRST, id"
            exps = con.execute(sql, {"u": u, "ids": datos.ids or []}).fetchall()
            perfil = con.execute(
                """SELECT tipo_documento, numero_documento, codigo_verificacion, fecha_emision, fecha_nacimiento
                   FROM usuario WHERE id = %(u)s""", {"u": u}).fetchone()
        if not exps:
            raise HTTPException(status_code=400, detail="No hay expedientes para actualizar.")
        a = Actualizacion(u, exps, _identidad(perfil))
        _actuales[u] = a
    threading.Thread(target=a.ejecutar, name=f"actualizacion-{u}", daemon=True).start()
    return a.foto()


def iniciar_alta(u: int, codigo: str, parte: str, cliente: str) -> dict:
    """Consulta en el CEJ un expediente que aún no está en la base; solo se guarda si la consulta sale bien."""
    exp = {"id": None, "alta": True, "codigo": codigo, "alias": None, "cliente": cliente, "parte_consulta": parte,
           "estado": None, "etapa": None, "juez": None, "demandante": None}
    with _lock:
        a = _actuales.get(u)
        if a and a.activa:
            a.cancelar()
        with db() as con:
            perfil = con.execute(
                """SELECT tipo_documento, numero_documento, codigo_verificacion, fecha_emision, fecha_nacimiento
                   FROM usuario WHERE id = %(u)s""", {"u": u}).fetchone()
        a = Actualizacion(u, [exp], _identidad(perfil))
        _actuales[u] = a
    threading.Thread(target=a.ejecutar, name=f"alta-{u}", daemon=True).start()
    return a.foto()


@router.get("/actual")
def estado(u: int = Depends(usuario_actual)):
    a = _actual(u)
    return a.foto() if a else _inactiva()


class Captcha(BaseModel):
    texto: str


@router.post("/actual/captcha", status_code=204)
def captcha(datos: Captcha, u: int = Depends(usuario_actual)):
    a = _actual(u)
    if not a or a.estado["fase"] != "esperando_captcha":
        raise HTTPException(status_code=409, detail="Ahora no se está esperando un CAPTCHA.")
    if not datos.texto.strip():
        raise HTTPException(status_code=400, detail="Escribe el texto de la imagen.")
    a.recibir_captcha(datos.texto.strip())
    return Response(status_code=204)


@router.post("/actual/identidad", status_code=204)
def identidad_enviada(u: int = Depends(usuario_actual)):
    """La web ya le pasó el documento a la extensión (aquí no llega): solo se sigue esperando."""
    a = _actual(u)
    if a:
        # Si el abogado lo guardó en su perfil, los siguientes expedientes ya lo llevan.
        with db() as con:
            a.identidad = _identidad(con.execute(
                """SELECT tipo_documento, numero_documento, codigo_verificacion, fecha_emision, fecha_nacimiento
                   FROM usuario WHERE id = %(u)s""", {"u": u}).fetchone()) or a.identidad
        if a.estado["fase"] == "esperando_identidad":
            a._set(fase="consultando", mensaje="Validando la identidad en el CEJ…")
    return Response(status_code=204)


@router.delete("/actual", status_code=204)
def cancelar(u: int = Depends(usuario_actual)):
    a = _actual(u)
    if a and a.activa:
        a.cancelar()
    return Response(status_code=204)


# ── Endpoints de la extensión (token de un solo uso por expediente) ────────────

def _por(token: str, job_id: str) -> Actualizacion:
    with _lock:
        a = _por_token.get(token or "")
    if not a or not a.token_valido(token, job_id):
        raise HTTPException(status_code=404, detail="Ese trabajo ya no existe.")
    return a


@router_ext.get("/captcha")
def ext_captcha(id: str, x_cej_token: str = Header(default="")):
    try:
        return _por(x_cej_token, id).sacar_captcha()
    except HTTPException:
        return {"cancelar": True}   # trabajo terminado o cancelado: la extensión cierra la pestaña


class EventoExt(BaseModel):
    id: str
    tipo: str                               # captcha, progreso, verificacion, identidad, reporte, error
    doc_actual: Optional[int] = None        # en "progreso": n.º del documento que se está descargando
    img: Optional[str] = None
    intento: Optional[int] = None
    detalle: Optional[str] = None
    resultado: Optional[str] = None         # en "error": sin_resultados, captcha_fallido, error_parser
    html: Optional[str] = None
    lista: Optional[str] = None             # en "reporte": HTML de la lista de cuadernos
    cuadernos: Optional[list[dict]] = None  # en "reporte": [{codigo, html}]


class Faltantes(BaseModel):
    id: str
    cuadernos: list[dict]                   # [{codigo, html}], los mismos que irán en el reporte


@router_ext.post("/documentos/faltantes")
def ext_faltantes(datos: Faltantes, x_cej_token: str = Header(default="")):
    return {"descargar": _por(x_cej_token, datos.id).documentos_faltantes(datos.cuadernos)}


class DocumentoExt(BaseModel):
    id: str
    cuaderno: str
    huella: str
    nombre: str = ""
    tipo: str = ""
    b64: str


@router_ext.post("/documentos")
def ext_documento(d: DocumentoExt, x_cej_token: str = Header(default="")):
    a = _por(x_cej_token, d.id)
    try:
        datos = base64.b64decode(d.b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="El documento no llegó bien.")
    if not datos or len(datos) > MAX_BYTES_DOCUMENTO:
        raise HTTPException(status_code=400, detail="El documento está vacío o es demasiado grande.")
    a.guardar_documento(d.cuaderno, d.huella, d.nombre, d.tipo, datos)
    return {"ok": True}


@router_ext.post("/evento")
def ext_evento(ev: EventoExt, x_cej_token: str = Header(default="")):
    a = _por(x_cej_token, ev.id)
    a.evento(ev.model_dump())
    return {"ok": True}
