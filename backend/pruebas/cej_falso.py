"""CEJ falso para probar el worker sin tocar el CEJ real (solo desarrollo).

Imita la estructura que conocemos del CEJ: pestaña «Por código», combos que se cargan en cadena,
campo de la parte, CAPTCHA con recarga, lista de resultados (un formulario de detalle por cuaderno)
y reportes con recuadros pnlSeguimientoN y ventanas «Más detalles» que deben ignorarse.

Arranque:  .venv\\Scripts\\python -m uvicorn pruebas.cej_falso:app --port 8765
Backend:   $env:CEJ_URL = "http://127.0.0.1:8765/cej/forms/busquedaform.html"
Extensión: necesita una copia con este origen en el manifiesto (la arma pruebas/e2e_extension.py).

Casos: 01500-2023-0-1801-JR-CI-05 con parte TORRES (2 cuadernos) y
       02200-2024-0-1801-JR-LA-03 con parte QUISPE (1 cuaderno). Cualquier otro: sin resultados.
Para las pruebas: GET /_captcha (texto actual), /_nuevo_acto, /_nuevo_cuaderno, /_cambiar_estado,
/_pedir_identidad (la próxima consulta pide DNI), /_error_ajax?veces=N (las próximas N consultas
responden con el alert «Error: [object Object]», como el CEJ real), /_solo_navegacion (el detalle solo se entrega al
navegar, no por fetch: obliga a la extensión a usar su plan B), /_trampa (cuántas veces se siguió el enlace
oculto de trampa: debe ser 0), /_documentos (cuántos documentos se descargaron), /_documentos_fallan
(desde ahí, los documentos de resoluciones múltiplos de 4 responden con una página en vez del archivo).
Los actos que no son escritos traen un enlace «Descargar» (documentoD.html?nid=…) y, al lado, el enlace
oculto con nid=FALSO que el CEJ real pone como trampa para robots.
"""

import random
from datetime import date, timedelta
from html import escape

from fastapi import FastAPI, Form, Request
from fastapi.responses import HTMLResponse, PlainTextResponse, Response

app = FastAPI()
ESTADO = {"captcha": "", "identidad": False, "estado": "EN TRAMITE", "solo_navegacion": False, "errores_ajax": 0,
          "trampa": 0, "documentos": 0, "fallan": False, "pedidos_fallidos": 0}
SUMILLAS = ["SE RESUELVE: TENGASE POR CUMPLIDO EL MANDATO.", "CORRASE TRASLADO A LA PARTE DEMANDADA.",
            "AGREGUESE A LOS AUTOS.", "SE SEÑALA FECHA PARA AUDIENCIA UNICA."]


def _actos(n: int, semilla: int) -> list[dict]:
    hoy = date(2026, 11, 20)
    out = []
    for i in range(n):  # del más antiguo al más reciente
        d = hoy - timedelta(days=(n - i) * 9 + semilla)
        escrito = i % 3 == 2
        out.append({"fecha": None if escrito else d.strftime("%d/%m/%Y"), "res": "" if escrito else str(i + 1),
                    "acto": "ESCRITO" if escrito else ("AUTO" if i % 2 else "DECRETO"),
                    "notif": "" if escrito else "CEDULA", "fojas": str(2 + i % 4),
                    "proveido": d.strftime("%d/%m/%Y") if escrito else "",
                    "sumilla": SUMILLAS[i % len(SUMILLAS)]})
    out.append(dict(out[0]))  # dos actos con el mismo contenido: la huella debe distinguirlos
    return out


CASOS = {
    ("01500-2023-0-1801-JR-CI-05", "TORRES"): {
        "organo": "5° JUZGADO CIVIL DE LIMA", "juez": "RAMIREZ SOTO, LUCIA", "etapa": "PROBATORIA",
        "materia": "OBLIGACION DE DAR SUMA DE DINERO", "demandante": "TORRES VEGA, JUAN", "demandado": "COMERCIAL ANDES S.A.C.",
        "cuadernos": {"01500-2023-0-1801-JR-CI-05": _actos(11, 0), "01500-2023-1-1801-JR-CI-05": _actos(3, 4)},
    },
    ("02200-2024-0-1801-JR-LA-03", "QUISPE"): {
        "organo": "3° JUZGADO DE TRABAJO DE LIMA", "juez": "PAREDES LUNA, OMAR", "etapa": "POSTULATORIA",
        "materia": "PAGO DE BENEFICIOS SOCIALES", "demandante": "QUISPE MAMANI, ROSA", "demandado": "TRANSPORTES SUR S.A.",
        "cuadernos": {"02200-2024-0-1801-JR-LA-03": _actos(4, 2)},
    },
}


def _nuevo_captcha() -> str:
    ESTADO["captcha"] = "".join(random.choice("ABCDEFGHKMNPRSTUWXYZ23456789") for _ in range(4))
    return ESTADO["captcha"]


@app.get("/cej/captcha.svg")
def captcha_svg():
    t = ESTADO["captcha"] or _nuevo_captcha()
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#eee"/>'
           f'<text x="14" y="28" font-family="monospace" font-size="24" letter-spacing="4">{t}</text></svg>')
    return Response(svg, media_type="image/svg+xml", headers={"Cache-Control": "no-store"})


def _formulario(mensaje: str = "") -> str:
    _nuevo_captcha()
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>Consulta de Expedientes Judiciales</title></head><body>
<a href="#" title="Por código de expediente" onclick="document.getElementById('porCodigo').style.display='block';return false">Por Código de Expediente</a>
<div id="porCodigo" style="display:none">
<form id="f" method="post" action="busquedaform.html">
  <select id="cod_distprov" name="distprov" onchange="cargarOrganos()"><option value="">--</option><option value="1801">LIMA</option><option value="1706">LAMBAYEQUE</option></select>
  <select id="cod_organo" name="organo" onchange="cargarEsp()"><option value="">--</option></select>
  <select id="cod_especialidad" name="especialidad"><option value="">--</option></select>
  <input id="cod_expediente" name="expediente"><input id="cod_anio" name="anio"><input id="cod_incidente" name="incidente"><input id="cod_instancia" name="instancia">
  <input id="parte" name="parte">
  <img id="captcha_image" src="/cej/captcha.svg?r={random.random()}"><button type="button" id="btnReload"
    onclick="fetch('/_recargar').then(()=>{{document.getElementById('captcha_image').src='/cej/captcha.svg?r='+Math.random()}})">↻</button>
  <input id="codigoCaptcha" name="captcha">
  <button type="button" id="consultarExpedientes" onclick="fetch('/_consultar_falla').then(r=>r.text()).then(t=>{{ if (t==='1') {{ fetch('/_recargar').then(()=>{{document.getElementById('captcha_image').src='/cej/captcha.svg?r='+Math.random()}}); alert('Error: [object Object]'); }} else document.getElementById('f').submit(); }})">Consultar</button>
</form></div>
<div class="mensaje">{escape(mensaje)}</div>
<script>
function cargarOrganos(){{ setTimeout(()=>{{ document.getElementById('cod_organo').innerHTML='<option value="">--</option><option value="JR">JUZGADO ESPECIALIZADO</option><option value="SP">SALA</option>'; }}, 400); }}
function cargarEsp(){{ setTimeout(()=>{{ document.getElementById('cod_especialidad').innerHTML='<option value="">--</option><option value="CI">CIVIL</option><option value="LA">LABORAL</option><option value="CO">COMERCIAL</option>'; }}, 400); }}
</script></body></html>"""


@app.get("/cej/forms/busquedaform.html", response_class=HTMLResponse)
def busqueda():
    return _formulario()


@app.post("/cej/forms/busquedaform.html", response_class=HTMLResponse)
def consultar(distprov: str = Form(""), organo: str = Form(""), especialidad: str = Form(""), expediente: str = Form(""),
              anio: str = Form(""), incidente: str = Form(""), instancia: str = Form(""), parte: str = Form(""),
              captcha: str = Form("")):
    if captcha.strip().upper() != ESTADO["captcha"]:
        return _formulario("Código de captcha incorrecto. Inténtelo nuevamente.")
    if ESTADO["identidad"]:
        ESTADO["identidad"] = False
        return """<!doctype html><html><body><div class="modal" style="display:block"><h3>Validación de identidad del consultante</h3>
<select id="tipoDocumento"><option value="1">Documento Nacional de Identidad</option><option value="2">Carné de Extranjería</option></select>
<input id="numDocumento"><input id="codVerificacion"><input id="fechaEmision" placeholder="dd/mm/aaaa"><input id="fechaNacimiento" placeholder="dd/mm/aaaa">
<div id="errores"></div>
<button id="btnValidarConsultante" onclick="validar()">Validar</button></div>
<div id="res" style="display:none">""" + _lista(distprov, organo, especialidad, expediente, anio, incidente, instancia, parte, solo_cuerpo=True) + """</div>
<script>
function validar() {
  const v = (id) => document.getElementById(id).value.trim(), f = /^[0-9]{2}[/][0-9]{2}[/][0-9]{4}$/, e = [];
  if (!/^[0-9]{8}$/.test(v('numDocumento')) || v('numDocumento') === '00000000') e.push('Documento no válido');
  if (!v('codVerificacion')) e.push('Ingrese código de verificación');
  if (!f.test(v('fechaEmision'))) e.push('Ingrese fecha de emisión');
  if (!f.test(v('fechaNacimiento'))) e.push('Ingrese fecha de nacimiento');
  if (e.length) { document.getElementById('errores').innerText = e.join(' · '); return; }
  document.querySelector('.modal').remove(); document.getElementById('res').style.display = 'block';
}
</script></body></html>"""
    return _lista(distprov, organo, especialidad, expediente, anio, incidente, instancia, parte)


def _lista(distprov, organo, especialidad, expediente, anio, incidente, instancia, parte, solo_cuerpo=False) -> str:
    codigo = f"{expediente}-{anio}-{incidente}-{distprov}-{organo}-{especialidad}-{instancia}"
    caso = next((c for (cod, p), c in CASOS.items() if cod == codigo and p in parte.upper()), None)
    if not caso:
        cuerpo = '<div class="mensaje">No se encontraron registros con los datos ingresados.</div>'
    else:
        filas = "".join(f"""<div class="row"><b>{cod}</b> · {caso['organo']}
<form method="post" action="detalleform.html"><input type="hidden" name="cuaderno" value="{cod}">
<button type="submit" title="Ver detalle de expediente">Ver</button></form></div>""" for cod in caso["cuadernos"])
        cuerpo = f"<h3>Resultados</h3>{filas}"
    return cuerpo if solo_cuerpo else f"<!doctype html><html><head><meta charset='utf-8'></head><body>{cuerpo}</body></html>"


@app.post("/cej/forms/detalleform.html", response_class=HTMLResponse)
def detalle(request: Request, cuaderno: str = Form(...)):
    if ESTADO["solo_navegacion"] and request.headers.get("sec-fetch-mode") != "navigate":
        return "<!doctype html><html><body>Cargando…</body></html>"
    caso = next(c for c in CASOS.values() if cuaderno in c["cuadernos"])
    actos = list(reversed(caso["cuadernos"][cuaderno]))  # el 1 es el más reciente

    def par(et, val):
        return f'<div class="roptionss">{et}:</div><div class="fleft">{escape(val or "")}</div>'

    paneles = ""
    for i, a in enumerate(actos, start=1):
        pagina = (i - 1) // 10 + 1
        oculto = "" if pagina == 1 else ' style="display:none"'
        paneles += (f'<div class="cpnlSeguimiento{pagina}"{oculto}><div id="pnlSeguimiento{i}">'
                    + (par("Fecha de Resolución", a["fecha"]) if a["fecha"] else par("Fecha de Ingreso", a["proveido"]))
                    + par("Resolución", a["res"]) + par("Tipo de Notificación", a["notif"]) + par("Acto", a["acto"])
                    + par("Fojas", a["fojas"]) + par("Proveido", a["proveido"]) + par("Sumilla", a["sumilla"])
                    + (f'<div class="dBotonDesc"><a class="aDescarg" href="documentoD.html?nid={_nid(cuaderno, a)}" '
                       f'title="Descargar">Descargar</a><a href="/cej/forms/documentoD.html?nid=FALSO" '
                       f'style="display:none; visibility:hidden;" aria-hidden="true" rel="nofollow">Descargar</a></div>'
                       if a["acto"] != "ESCRITO" else "")
                    + f'</div><div id="myModal-{i}-1" class="modal fade"><div class="roptionss">Destinatario:</div>'
                      f'<div class="fleft">NOTIFICACION QUE NO DEBE GUARDARSE</div></div></div>')
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>Detalle</title></head><body>
<h2>REPORTE DE EXPEDIENTE</h2><div id="gridRE">
{par("Expediente N°", cuaderno)}{par("Órgano Jurisdiccional", caso["organo"])}{par("Distrito Judicial", "LIMA")}
{par("Juez", caso["juez"])}{par("Especialista Legal", "GOMEZ, ANA")}{par("Materia(s)", caso["materia"])}
{par("Estado", ESTADO["estado"])}{par("Etapa Procesal", caso["etapa"])}</div>
<h3>PARTES PROCESALES</h3>
<div class="partes"><div>DEMANDANTE</div><div>NATURAL</div><div>{caso["demandante"]}</div></div>
<div class="partes"><div>DEMANDADO</div><div>JURIDICA</div><div>{caso["demandado"]}</div></div>
<h3>SEGUIMIENTO DEL EXPEDIENTE</h3>{paneles}</body></html>"""


def _nid(cuaderno: str, a: dict) -> str:
    return (cuaderno + "R" + a["res"]).replace("-", "")


@app.get("/cej/forms/documentoD.html")
def documento(nid: str):
    if nid == "FALSO":
        ESTADO["trampa"] += 1
        return HTMLResponse("<!doctype html><html><body>Acceso no permitido</body></html>", status_code=403)
    res = nid.rsplit("R", 1)[-1]
    if ESTADO["fallan"] and res.isdigit() and int(res) % 4 == 0:
        ESTADO["pedidos_fallidos"] += 1
        return HTMLResponse("<!doctype html><html><body>Documento no disponible</body></html>")
    ESTADO["documentos"] += 1
    texto = f"Resolucion {nid}"
    pdf = (b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
           b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n"
           b"4 0 obj<</Length 60>>stream\nBT /F1 14 Tf 20 50 Td (" + texto.encode() + b") Tj ET\nendstream endobj\n"
           b"5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{nid}.pdf"'})


@app.get("/_trampa")
def trampa():
    return {"trampa": ESTADO["trampa"], "documentos": ESTADO["documentos"], "pedidos_fallidos": ESTADO["pedidos_fallidos"]}


@app.get("/_documentos_fallan")
def documentos_fallan():
    ESTADO["fallan"] = True
    return {"ok": True}


@app.get("/_documentos")
def documentos():
    return {"documentos": ESTADO["documentos"]}


@app.get("/_recargar")
def recargar():
    _nuevo_captcha()
    return {"ok": True}


@app.get("/_captcha", response_class=PlainTextResponse)
def captcha_actual():
    return ESTADO["captcha"]


@app.get("/_nuevo_acto")
def nuevo_acto():
    c = CASOS[("01500-2023-0-1801-JR-CI-05", "TORRES")]["cuadernos"]["01500-2023-0-1801-JR-CI-05"]
    c.append({"fecha": "25/11/2026", "res": str(len(c) + 1), "acto": "AUTO", "notif": "CEDULA", "fojas": "3",
              "proveido": "", "sumilla": "SE ADMITE EL MEDIO PROBATORIO OFRECIDO."})
    return {"actos": len(c)}


@app.get("/_nuevo_cuaderno")
def nuevo_cuaderno():
    CASOS[("01500-2023-0-1801-JR-CI-05", "TORRES")]["cuadernos"]["01500-2023-2-1801-JR-CI-05"] = _actos(2, 7)
    return {"ok": True}


@app.get("/_cambiar_estado")
def cambiar_estado():
    ESTADO["estado"] = "SENTENCIADO"
    return {"ok": True}


@app.get("/_solo_navegacion")
def solo_navegacion():
    ESTADO["solo_navegacion"] = True
    return {"ok": True}


@app.get("/_error_ajax")
def error_ajax(veces: int = 1):
    """Las próximas `veces` consultas fallan como el CEJ real: alert «Error: [object Object]» y CAPTCHA nuevo."""
    ESTADO["errores_ajax"] = veces
    return {"ok": True}


@app.get("/_consultar_falla", response_class=PlainTextResponse)
def consultar_falla():
    if ESTADO["errores_ajax"] > 0:
        ESTADO["errores_ajax"] -= 1
        return "1"
    return "0"


@app.get("/_pedir_identidad")
def pedir_identidad():
    ESTADO["identidad"] = True
    return {"ok": True}
