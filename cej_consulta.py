#!/usr/bin/env python3
"""
cej_consulta.py - Consulta de expedientes del CEJ con una persona en el paso del captcha.

Qué hace:
  1. Abre el CEJ en una ventana VISIBLE de Chromium/Chrome con perfil persistente.
  2. Rellena el formulario "Por Código de Expediente" a partir del código.
  3. SE DETIENE para que TÚ resuelvas el captcha y pulses "Consultar".
  4. Lee el "Reporte de expediente", guarda el HTML crudo y los datos en SQLite
     y te avisa de los actos procesales nuevos desde la última consulta.

Qué NO hace: resolver captchas, evadir la detección de bots ni usar servicios de terceros.
Si el CEJ muestra la página de bloqueo ("Anomaly Detected" / hCaptcha), el script espera
a que la desbloquees tú.

Uso:
  python cej_consulta.py --inspect                       # 1ª vez: vuelca la estructura real del formulario
  python cej_consulta.py 00376-2016-0-1706-JR-CO-08      # consulta uno o varios códigos
  python cej_consulta.py --file codigos.txt --max 10     # uno por línea
  python cej_consulta.py --parse-only guardado.html      # reanaliza un HTML ya guardado (sin red)

Los SELECTORES de abajo están POR VERIFICAR. Ejecuta --inspect, revisa inspect.json
y ajusta el diccionario SEL si algún campo no coincide. Mientras tanto, cada paso que
falle te pide hacerlo a mano en la ventana y el script continúa.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import sqlite3
import sys
import time
from dataclasses import dataclass, asdict
from datetime import datetime
from pathlib import Path

CEJ_URL = "https://cej.pj.gob.pe/cej/forms/busquedaform.html"

# ----------------------------------------------------------------------------
# SELECTORES - verificados contra el CEJ real el 29/11/2026 (formulario Angular).
# Los siete campos del código son <input type="text">, no <select>.
# "ver_detalle" sigue SIN verificar: solo aparece después de resolver el captcha.
# ----------------------------------------------------------------------------
SEL = {
    "tab_codigo": "text=Por Código de Expediente",
    "distprov": "#cod_distprov",       # texto, 4 dígitos (distrito judicial + provincia)
    "expediente": "#cod_expediente",   # número (5 dígitos)
    "anio": "#cod_anio",
    "incidente": "#cod_incidente",
    "organo": "#cod_organo",           # texto, 2 letras: JR, SP, ...
    "especialidad": "#cod_especialidad",
    "instancia": "#cod_instancia",     # número del órgano
    "parte": "#parte",                 # opcional: apellidos o razón social de la parte
    "captcha_img": "#captcha_image",   # imagen del captcha (/cej/Captcha.jpg), 4 caracteres
    "captcha_input": "#codigoCaptcha",
    "captcha_recargar": "#btnReload",
    "consultar": "#consultarExpedientes",
    "ver_detalle": "button[title*='detalle' i], a[title*='detalle' i], input[title*='detalle' i]",
}

MARCA_REPORTE = "REPORTE DE EXPEDIENTE"

# ----------------------------------------------------------------------------
# Parser del código de expediente
# ----------------------------------------------------------------------------
CODE_RE = re.compile(
    r"^(\d{5})-(\d{4})-(\d{1,4})-(\d{4})-([A-Z]{2})-([A-Z]{2})-(\d{1,3})$"
)


@dataclass
class Codigo:
    completo: str
    expediente: str    # 00376
    anio: str          # 2016
    incidente: str     # 0
    distprov: str      # 1706  (distrito judicial 17 + provincia 06)
    organo: str        # JR
    especialidad: str  # CO
    instancia: str     # 08


def parse_codigo(texto: str) -> Codigo:
    t = texto.strip().upper()
    m = CODE_RE.match(t)
    if not m:
        raise ValueError(
            f"Código inválido: {texto!r}. Formato esperado: 00123-2024-0-1801-JR-CI-01"
        )
    exp, anio, inc, dp, org, esp, ins = m.groups()
    return Codigo(t, exp, anio, str(int(inc)), dp, org, esp, ins)


# ----------------------------------------------------------------------------
# Extracción del reporte (por texto, tolerante a cambios de marcado)
# ----------------------------------------------------------------------------
CAMPOS = [
    "Expediente N°", "Órgano Jurisdiccional", "Distrito Judicial", "Juez",
    "Especialista Legal", "Fecha de Inicio", "Proceso", "Observación",
    "Especialidad", "Materia(s)", "Estado", "Etapa Procesal",
    "Fecha Conclusión", "Ubicación", "Motivo Conclusión", "Sumilla",
]
CAMPOS_ACTO = [
    "Fecha de Resolución", "Resolución", "Tipo de Notificación", "Acto",
    "Fojas", "Proveido", "Proveído", "Sumilla", "Descripción de Usuario",
    "Fecha de Ingreso",
]


def _limpia(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def _pares(texto: str, etiquetas: list[str]) -> dict[str, str]:
    """Convierte 'Etiqueta: valor Etiqueta2: valor2' en dict."""
    alt = "|".join(re.escape(e) for e in sorted(etiquetas, key=len, reverse=True))
    pat = re.compile(rf"({alt})\s*:\s*(.*?)(?=(?:{alt})\s*:|$)", re.S)
    out: dict[str, str] = {}
    for m in pat.finditer(_limpia(texto)):
        out.setdefault(m.group(1), m.group(2).strip())
    return out


def _seccion(texto: str, inicio: str, fin: str | None) -> str:
    t = _limpia(texto)
    i = t.upper().find(inicio.upper())
    if i < 0:
        return ""
    t = t[i + len(inicio):]
    if fin:
        j = t.upper().find(fin.upper())
        if j >= 0:
            t = t[:j]
    return t


def _tablas(soup) -> list[list[dict[str, str]]]:
    """Tablas con cabecera -> lista de filas como dict."""
    res = []
    for tb in soup.find_all("table"):
        filas = tb.find_all("tr")
        if len(filas) < 2:
            continue
        cab = [_limpia(c.get_text(" ")) for c in filas[0].find_all(["th", "td"])]
        if not any(cab):
            continue
        datos = []
        for tr in filas[1:]:
            cel = [_limpia(c.get_text(" ")) for c in tr.find_all(["td", "th"])]
            if len(cel) == len(cab):
                datos.append(dict(zip(cab, cel)))
        if datos:
            res.append(datos)
    return res


def huella_acto(a: dict[str, str]) -> str:
    base = "|".join(a.get(k, "") for k in ("fecha", "resolucion", "acto", "sumilla"))
    return hashlib.sha1(base.encode("utf-8")).hexdigest()


def parsear_reporte(html: str) -> dict:
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html, "html.parser")
    texto = soup.get_text("\n")

    cab = _seccion(texto, MARCA_REPORTE, "PARTES PROCESALES")
    campos = _pares(cab, CAMPOS)

    # Partes: tabla con cabecera que contenga "Parte" y "Tipo de Persona"
    partes: list[dict[str, str]] = []
    for filas in _tablas(soup):
        cabs = " ".join(filas[0].keys()).lower()
        if "parte" in cabs and "tipo de persona" in cabs:
            partes = filas
            break

    # Actos: primero por etiquetas (paneles), si no por tabla con cabecera
    actos: list[dict[str, str]] = []
    seg = _seccion(texto, "SEGUIMIENTO DEL EXPEDIENTE", None) or texto
    trozos = re.split(r"(?=Fecha de Resoluci[oó]n\s*:)", _limpia(seg))
    for tr in trozos:
        if not tr.lower().startswith("fecha de resoluci"):
            continue
        d = _pares(tr, CAMPOS_ACTO)
        actos.append({
            "fecha": d.get("Fecha de Resolución", ""),
            "resolucion": d.get("Resolución", ""),
            "tipo_notificacion": d.get("Tipo de Notificación", ""),
            "acto": d.get("Acto", ""),
            "fojas": d.get("Fojas", ""),
            "proveido": d.get("Proveído", d.get("Proveido", "")),
            "sumilla": d.get("Sumilla", ""),
            "usuario": d.get("Descripción de Usuario", ""),
        })
    if not actos:
        for filas in _tablas(soup):
            cabs = " ".join(filas[0].keys()).lower()
            if "fecha" in cabs and ("acto" in cabs or "sumilla" in cabs or "resoluci" in cabs):
                for f in filas:
                    low = {k.lower(): v for k, v in f.items()}
                    actos.append({
                        "fecha": next((v for k, v in low.items() if "fecha" in k), ""),
                        "resolucion": next((v for k, v in low.items() if k.startswith("resoluci")), ""),
                        "tipo_notificacion": next((v for k, v in low.items() if "notific" in k), ""),
                        "acto": low.get("acto", ""),
                        "fojas": low.get("fojas", ""),
                        "proveido": next((v for k, v in low.items() if k.startswith("prove")), ""),
                        "sumilla": low.get("sumilla", ""),
                        "usuario": next((v for k, v in low.items() if "usuario" in k), ""),
                    })
                break
    for a in actos:
        a["huella"] = huella_acto(a)

    return {"campos": campos, "partes": partes, "actos": actos}


# ----------------------------------------------------------------------------
# Almacenamiento (SQLite)
# ----------------------------------------------------------------------------
def abrir_db(ruta: Path) -> sqlite3.Connection:
    db = sqlite3.connect(ruta)
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS expedientes(
            codigo TEXT PRIMARY KEY, organo TEXT, juez TEXT, estado TEXT,
            etapa TEXT, materia TEXT, sumilla TEXT, ultima_consulta TEXT, datos_json TEXT);
        CREATE TABLE IF NOT EXISTS actos(
            codigo TEXT, huella TEXT, fecha TEXT, resolucion TEXT, acto TEXT,
            sumilla TEXT, detectado TEXT, PRIMARY KEY(codigo, huella));
        CREATE TABLE IF NOT EXISTS consultas(
            id INTEGER PRIMARY KEY AUTOINCREMENT, codigo TEXT, fecha TEXT, html_path TEXT);
        """
    )
    return db


def guardar(db: sqlite3.Connection, codigo: str, datos: dict, html_path: Path) -> list[dict]:
    ahora = datetime.now().isoformat(timespec="seconds")
    c = datos["campos"]
    db.execute(
        "INSERT INTO expedientes VALUES(?,?,?,?,?,?,?,?,?) "
        "ON CONFLICT(codigo) DO UPDATE SET organo=excluded.organo, juez=excluded.juez, "
        "estado=excluded.estado, etapa=excluded.etapa, materia=excluded.materia, "
        "sumilla=excluded.sumilla, ultima_consulta=excluded.ultima_consulta, "
        "datos_json=excluded.datos_json",
        (codigo, c.get("Órgano Jurisdiccional"), c.get("Juez"), c.get("Estado"),
         c.get("Etapa Procesal"), c.get("Materia(s)"), c.get("Sumilla"), ahora,
         json.dumps(datos, ensure_ascii=False)),
    )
    nuevos = []
    for a in datos["actos"]:
        cur = db.execute(
            "INSERT OR IGNORE INTO actos VALUES(?,?,?,?,?,?,?)",
            (codigo, a["huella"], a["fecha"], a["resolucion"], a["acto"], a["sumilla"], ahora),
        )
        if cur.rowcount:
            nuevos.append(a)
    db.execute("INSERT INTO consultas(codigo,fecha,html_path) VALUES(?,?,?)",
               (codigo, ahora, str(html_path)))
    db.commit()
    return nuevos


# ----------------------------------------------------------------------------
# Navegador con persona en el captcha
# ----------------------------------------------------------------------------
def pedir(msg: str) -> None:
    input(f"\n>>> {msg}\n    (pulsa Enter aquí cuando esté listo) ")


def bloqueado(page) -> bool:
    try:
        t = (page.title() or "") + " " + page.content()[:6000]
    except Exception:
        return False
    t = t.lower()
    return "anomaly detected" in t or "radware captcha" in t


def esperar_desbloqueo(page) -> None:
    while bloqueado(page):
        pedir("El CEJ pide verificación (Radware/hCaptcha). Resuélvela TÚ en la ventana del navegador.")
        page.wait_for_timeout(1500)


def html_con_reporte(ctx) -> str | None:
    for pg in reversed(ctx.pages):
        for fr in pg.frames:
            try:
                h = fr.content()
            except Exception:
                continue
            if MARCA_REPORTE in h.upper():
                return h
    return None


def intentar(fn, descripcion: str) -> bool:
    try:
        fn()
        return True
    except Exception as e:  # selector por verificar: pasamos a modo manual
        print(f"   [manual] No pude {descripcion} automáticamente ({type(e).__name__}).")
        return False


def rellenar(page, c: Codigo) -> bool:
    ok = True
    ok &= intentar(lambda: page.click(SEL["tab_codigo"], timeout=4000), "abrir la pestaña 'Por Código de Expediente'")

    ok &= intentar(lambda: page.fill(SEL["distprov"], c.distprov, timeout=3000), f"escribir distrito/provincia {c.distprov}")
    ok &= intentar(lambda: page.fill(SEL["expediente"], c.expediente, timeout=3000), "escribir el número")
    ok &= intentar(lambda: page.fill(SEL["anio"], c.anio, timeout=3000), "escribir el año")
    ok &= intentar(lambda: page.fill(SEL["incidente"], c.incidente, timeout=3000), "escribir el incidente")
    ok &= intentar(lambda: page.fill(SEL["organo"], c.organo, timeout=3000), f"escribir órgano {c.organo}")
    ok &= intentar(lambda: page.fill(SEL["especialidad"], c.especialidad, timeout=3000), f"escribir especialidad {c.especialidad}")
    ok &= intentar(lambda: page.fill(SEL["instancia"], c.instancia, timeout=3000), "escribir la instancia")
    return bool(ok)


def consultar_uno(ctx, page, c: Codigo, carpeta: Path) -> str | None:
    page.goto(CEJ_URL, wait_until="domcontentloaded")
    esperar_desbloqueo(page)
    ok = rellenar(page, c)
    if ok:
        print("   Campos rellenados.")
    else:
        pedir(f"Completa a mano los campos que falten para {c.completo}.")
    pedir("Resuelve el captcha de imagen del CEJ y pulsa 'Consultar'.")
    esperar_desbloqueo(page)

    html = html_con_reporte(ctx)
    if not html:
        intentar(lambda: page.click(SEL["ver_detalle"], timeout=4000), "abrir el detalle del expediente")
        page.wait_for_timeout(2500)
        html = html_con_reporte(ctx)
    if not html:
        pedir("Abre el 'Reporte de expediente' (detalle) del expediente correcto.")
        html = html_con_reporte(ctx)
    return html


def ejecutar(args) -> int:
    from playwright.sync_api import sync_playwright

    base = Path(args.salida)
    (base / "html").mkdir(parents=True, exist_ok=True)
    db = abrir_db(base / "cej.sqlite")

    with sync_playwright() as p:
        opciones = dict(
            user_data_dir=str(Path(args.perfil).expanduser()),
            headless=False,
            viewport=None,
            locale="es-PE",
            timezone_id="America/Lima",
        )
        if args.channel:
            opciones["channel"] = args.channel
        ctx = p.chromium.launch_persistent_context(**opciones)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()

        if args.inspect:
            page.goto(CEJ_URL, wait_until="domcontentloaded")
            esperar_desbloqueo(page)
            pedir("Si hace falta, abre la pestaña 'Por Código de Expediente' para que quede visible.")
            info = page.evaluate(
                """() => [...document.querySelectorAll('input,select,button,textarea,a[href^="#"],img')].map(e => ({
                    tag: e.tagName.toLowerCase(), id: e.id, name: e.name || '', type: e.type || '',
                    cls: (e.className || '').toString().slice(0, 60),
                    text: (e.innerText || e.value || e.alt || '').trim().slice(0, 50),
                    visible: !!(e.offsetWidth || e.offsetHeight),
                    options: e.tagName === 'SELECT'
                        ? [...e.options].slice(0, 40).map(o => o.value + ':' + o.text.trim()) : undefined}))"""
            )
            (base / "inspect.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
            (base / "inspect.html").write_text(page.content(), encoding="utf-8")
            print(f"Estructura guardada en {base/'inspect.json'} y {base/'inspect.html'}")
            ctx.close()
            return 0

        procesados = 0
        for i, texto in enumerate(args.codigos):
            if procesados >= args.max:
                print(f"Límite de {args.max} expedientes por sesión alcanzado; paro aquí.")
                break
            try:
                c = parse_codigo(texto)
            except ValueError as e:
                print(f"[omitido] {e}")
                continue
            print(f"\n== {c.completo} ({i+1}/{len(args.codigos)})")
            html = consultar_uno(ctx, page, c, base)
            if not html:
                print("   No se obtuvo el reporte; sigo con el siguiente.")
                continue
            ruta = base / "html" / f"{c.completo}_{datetime.now():%Y%m%d_%H%M%S}.html"
            ruta.write_text(html, encoding="utf-8")
            datos = parsear_reporte(html)
            nuevos = guardar(db, c.completo, datos, ruta)
            procesados += 1
            f = datos["campos"]
            print(f"   Órgano: {f.get('Órgano Jurisdiccional','?')} | Estado: {f.get('Estado','?')}"
                  f" | Actos leídos: {len(datos['actos'])} | NUEVOS: {len(nuevos)}")
            for a in nuevos:
                print(f"     * {a['fecha']}  {a['acto']}  {a['sumilla'][:90]}")
            if i < len(args.codigos) - 1 and procesados < args.max:
                pausa = random.uniform(args.pausa_min, args.pausa_max)
                print(f"   Pausa de {pausa:.0f}s antes del siguiente...")
                time.sleep(pausa)
        ctx.close()
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Consulta CEJ con captcha resuelto por una persona")
    ap.add_argument("codigos", nargs="*", help="códigos de expediente, p. ej. 00376-2016-0-1706-JR-CO-08")
    ap.add_argument("--file", help="archivo con un código por línea")
    ap.add_argument("--inspect", action="store_true", help="vuelca la estructura del formulario y sale")
    ap.add_argument("--parse-only", metavar="HTML", help="parsea un HTML guardado y muestra JSON (sin red)")
    ap.add_argument("--salida", default="salida", help="carpeta de resultados (SQLite + HTML)")
    ap.add_argument("--perfil", default="~/.cej_perfil", help="perfil persistente del navegador")
    ap.add_argument("--channel", default=None, help="'chrome' para usar el Chrome instalado")
    ap.add_argument("--max", type=int, default=10, help="máx. expedientes por sesión")
    ap.add_argument("--pausa-min", type=float, default=25)
    ap.add_argument("--pausa-max", type=float, default=70)
    args = ap.parse_args(argv)

    if args.parse_only:
        print(json.dumps(parsear_reporte(Path(args.parse_only).read_text(encoding="utf-8")),
                         ensure_ascii=False, indent=2))
        return 0

    if args.file:
        args.codigos += [l.strip() for l in Path(args.file).read_text(encoding="utf-8").splitlines()
                         if l.strip() and not l.startswith("#")]
    if not args.inspect and not args.codigos:
        ap.error("indica al menos un código, --file, --inspect o --parse-only")
    return ejecutar(args)


if __name__ == "__main__":
    sys.exit(main())
