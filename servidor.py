#!/usr/bin/env python3
"""
servidor.py - Interfaz local para consultar expedientes del CEJ con una extensión de tu navegador.

    python servidor.py        ->  http://127.0.0.1:8000

Cómo funciona:
  * Tú cargas los expedientes aquí.
  * La extensión (carpeta ./extension, instalada en tu Brave/Chrome) abre una pestaña del CEJ en
    tu navegador real, rellena el formulario y envía aquí la imagen del CAPTCHA.
  * TÚ escribes el CAPTCHA en esta interfaz. La extensión lo pone y pulsa Consultar.
  * La extensión envía el reporte; este servidor lo analiza, lo guarda en SQLite (salida/cej.sqlite)
    y marca los actos nuevos.

No resuelve CAPTCHAs ni evade Radware: si el CEJ pide verificación, la pestaña se trae al frente
y la completas tú. El servidor solo escucha en 127.0.0.1.
"""
from __future__ import annotations

import random
import threading
import time
from dataclasses import asdict
from datetime import datetime
from pathlib import Path

from flask import Flask, Response, jsonify, request

import cej_consulta as cej

SALIDA = Path("salida")
DB_PATH = SALIDA / "cej.sqlite"
PUERTO = 8000
HOSTS_OK = {f"127.0.0.1:{PUERTO}", f"localhost:{PUERTO}"}
PAUSA_S = (20, 45)          # espera aleatoria entre expedientes
TIMEOUT_JOB_S = 900         # máximo por expediente (incluye tu tiempo para el CAPTCHA)
REINTENTOS_RESULTADO = 3

app = Flask(__name__)
lock = threading.RLock()

ST: dict = {}
CAPTCHA_TXT: dict = {"texto": None}


def reiniciar_estado(cola=None):
    ST.clear()
    ST.update(cola=cola or [], actual=None, corriendo=False, mensaje="", captcha=None,
              abrir=None, cancelar=0, pausa_hasta=0.0, abrir_id=0, t_job=0.0,
              hechos=set(), ext_visto=0.0, pide_identidad=0)
    CAPTCHA_TXT["texto"] = None


reiniciar_estado()


# ------------------------------------------------------------------ seguridad básica
@app.before_request
def _proteger():
    if request.host not in HOSTS_OK:
        return ("host no permitido", 403)
    o = request.headers.get("Origin")
    if o and not (o in (f"http://127.0.0.1:{PUERTO}", f"http://localhost:{PUERTO}")
                  or o.startswith("chrome-extension://")):
        return ("origen no permitido", 403)


# ------------------------------------------------------------------ lógica
def _fin(idx: int, estado: str, detalle: str = "", nuevos: list | None = None):
    """Cierra el expediente actual (llamar con el lock tomado)."""
    it = ST["cola"][idx]
    it["estado"], it["detalle"] = estado, detalle
    it["nuevos"] = nuevos or []
    ST["actual"] = None
    ST["abrir"] = None
    ST["captcha"] = None
    ST["pide_identidad"] = 0
    ST["cancelar"] = ST["abrir_id"]            # la extensión cierra su pestaña
    ST["pausa_hasta"] = time.time() + random.uniform(*PAUSA_S)
    CAPTCHA_TXT["texto"] = None


def _job_vigente(jid) -> bool:
    return ST["actual"] is not None and jid == ST["abrir_id"] and ST["corriendo"]


def planificador():
    while True:
        time.sleep(1)
        with lock:
            if not ST["corriendo"]:
                continue
            if ST["actual"] is not None:
                if time.time() - ST["t_job"] > TIMEOUT_JOB_S:
                    _fin(ST["actual"], "error", "Tiempo agotado")
                continue
            if time.time() < ST["pausa_hasta"]:
                ST["mensaje"] = f"Pausa de {int(ST['pausa_hasta'] - time.time())} s antes del siguiente…"
                continue
            idx = next((i for i in range(len(ST["cola"])) if i not in ST["hechos"]), None)
            if idx is None:
                ST["corriendo"] = False
                ST["mensaje"] = "Terminado."
                continue
            ST["hechos"].add(idx)
            it = ST["cola"][idx]
            ST["actual"] = idx
            ST["t_job"] = time.time()
            ST["abrir_id"] += 1
            ST["abrir"] = {"id": ST["abrir_id"], "abierta": False, "cliente": it["cliente"],
                           "codigo": asdict(cej.parse_codigo(it["codigo"]))}
            ST["captcha"] = None
            ST["mensaje"] = ""
            it["estado"], it["detalle"], it["nuevos"] = "abriendo", "", []


# ------------------------------------------------------------------ API para la interfaz
@app.get("/")
def index():
    return Response(HTML, mimetype="text/html")


@app.get("/api/estado")
def api_estado():
    with lock:
        s = {k: v for k, v in ST.items() if k not in ("hechos",)}
        s["extension"] = (time.time() - ST["ext_visto"]) < 6
        return jsonify(s)


@app.post("/api/cargar")
def api_cargar():
    txt = (request.get_json(force=True).get("texto") or "")
    nuevos, errores = [], []
    for linea in txt.splitlines():
        linea = linea.strip()
        if not linea or linea.lower().startswith("expediente"):
            continue
        codigo, _, cliente = linea.partition(",")
        try:
            c = cej.parse_codigo(codigo)
        except ValueError as e:
            errores.append(str(e))
            continue
        nuevos.append({"codigo": c.completo, "cliente": cliente.strip(), "estado": "pendiente",
                       "detalle": "", "nuevos": []})
    with lock:
        if not ST["corriendo"]:
            ST["cola"] = nuevos
    return jsonify(cargados=len(nuevos), errores=errores)


@app.post("/api/iniciar")
def api_iniciar():
    with lock:
        if ST["corriendo"] or not ST["cola"]:
            return jsonify(ok=False)
        ST["hechos"] = set()
        ST["corriendo"] = True
        ST["pausa_hasta"] = 0.0
        ST["mensaje"] = ""
        for it in ST["cola"]:
            it["estado"], it["detalle"], it["nuevos"] = "pendiente", "", []
    return jsonify(ok=True)


@app.post("/api/detener")
def api_detener():
    with lock:
        ST["corriendo"] = False
        if ST["actual"] is not None:
            _fin(ST["actual"], "omitido", "Detenido")
        ST["mensaje"] = "Detenido."
    return jsonify(ok=True)


@app.post("/api/omitir")
def api_omitir():
    with lock:
        if ST["actual"] is not None:
            _fin(ST["actual"], "omitido", "Omitido por el usuario")
    return jsonify(ok=True)


@app.post("/api/captcha")
def api_captcha():
    t = (request.get_json(force=True).get("texto") or "").strip()
    with lock:
        if t and ST["actual"] is not None and ST["captcha"]:
            CAPTCHA_TXT["texto"] = t
            ST["captcha"] = None
            ST["cola"][ST["actual"]]["estado"] = "consultando"
    return jsonify(ok=bool(t))


@app.post("/api/identidad_enviada")
def api_identidad_enviada():
    """Solo avisa de que la interfaz pasó el documento a la extensión; los datos no llegan aquí."""
    with lock:
        if ST["actual"] is not None and ST["pide_identidad"]:
            ST["pide_identidad"] = 0
            ST["cola"][ST["actual"]]["estado"] = "consultando"
            ST["cola"][ST["actual"]]["detalle"] = "Validando identidad del consultante…"
    return jsonify(ok=True)


@app.post("/api/abierta")
def api_abierta():
    jid = request.get_json(force=True).get("id")
    with lock:
        if ST["abrir"] and ST["abrir"]["id"] == jid:
            ST["abrir"]["abierta"] = True
    return jsonify(ok=True)


@app.post("/api/ping")
def api_ping():
    with lock:
        ST["ext_visto"] = time.time()
    return jsonify(ok=True)


# ------------------------------------------------------------------ API para la extensión
@app.get("/ext/captcha")
def ext_captcha():
    """La pestaña del CEJ pregunta si ya escribiste el CAPTCHA (o si debe cancelarse)."""
    jid = request.args.get("id", type=int)
    with lock:
        if not _job_vigente(jid):
            return jsonify(cancelar=True)
        t, CAPTCHA_TXT["texto"] = CAPTCHA_TXT["texto"], None
        return jsonify(cancelar=False, texto=t)


@app.post("/ext/evento")
def ext_evento():
    d = request.get_json(force=True)
    jid, tipo = d.get("id"), d.get("tipo")
    with lock:
        if not _job_vigente(jid):
            return jsonify(ok=False, cancelar=True)
        idx = ST["actual"]
        it = ST["cola"][idx]
        if tipo == "captcha":
            ST["captcha"] = d.get("img")
            it["estado"], it["detalle"] = "esperando_captcha", d.get("detalle", "")
            CAPTCHA_TXT["texto"] = None
        elif tipo == "verificacion":
            it["estado"] = "verificacion"
            it["detalle"] = d.get("detalle") or "Completa la verificación en la pestaña del CEJ"
        elif tipo == "identidad":
            ST["pide_identidad"] = jid
            it["estado"], it["detalle"] = "esperando_identidad", "Completa tu documento en la interfaz"
        elif tipo == "progreso":
            it["detalle"] = d.get("detalle", "")
        elif tipo == "error":
            if d.get("html"):
                (SALIDA / "debug").mkdir(parents=True, exist_ok=True)
                ruta = SALIDA / "debug" / f"{it['codigo']}_{datetime.now():%Y%m%d_%H%M%S}.html"
                ruta.write_text(d["html"], encoding="utf-8")
            _fin(idx, "error", d.get("detalle", "Error"))
        elif tipo == "reporte":
            _guardar_reporte(idx, d.get("html") or "")
    return jsonify(ok=True)


def _guardar_reporte(idx: int, html: str):
    it = ST["cola"][idx]
    try:
        datos = cej.parsear_reporte(html)
    except Exception as e:                                   # noqa: BLE001
        _fin(idx, "error", f"No se pudo analizar el reporte: {e.__class__.__name__}")
        return
    if not datos["campos"] and not datos["actos"]:
        _fin(idx, "error", "El reporte no tiene los datos esperados (¿cambió el sitio?)")
        return
    (SALIDA / "html").mkdir(parents=True, exist_ok=True)
    ruta = SALIDA / "html" / f"{it['codigo']}_{datetime.now():%Y%m%d_%H%M%S}.html"
    ruta.write_text(html, encoding="utf-8")
    db = cej.abrir_db(DB_PATH)
    try:
        nuevos = cej.guardar(db, it["codigo"], datos, ruta)
    finally:
        db.close()
    _fin(idx, "ok", f"{len(datos['actos'])} actos, {len(nuevos)} nuevos", nuevos)


# ------------------------------------------------------------------ interfaz
HTML = r"""<!doctype html><html lang="es"><meta charset="utf-8"><title>Consulta CEJ</title>
<style>
body{font:15px system-ui,sans-serif;margin:0;background:#f4f5f7;color:#1c2330}
header{background:#1f3a5f;color:#fff;padding:14px 24px;font-size:18px;display:flex;justify-content:space-between}
main{max-width:980px;margin:20px auto;padding:0 16px;display:grid;gap:16px}
.card{background:#fff;border-radius:10px;padding:16px;box-shadow:0 1px 3px #0002}
textarea{width:100%;height:110px;font:13px ui-monospace,monospace;box-sizing:border-box}
button{padding:8px 16px;border:0;border-radius:6px;background:#1f3a5f;color:#fff;cursor:pointer;font-size:14px}
button.sec{background:#e4e7ec;color:#1c2330}button:disabled{opacity:.5}
table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:7px 8px;border-bottom:1px solid #e6e8ec;font-size:13px}
.b{padding:2px 8px;border-radius:10px;font-size:12px;background:#e4e7ec}
.ok{background:#d3f2dc}.error{background:#fbd5d5}.esperando_captcha,.verificacion,.esperando_identidad{background:#fff0b8}
#cap{display:none;text-align:center}#cap img{border:1px solid #ccc;padding:6px;background:#fff;max-width:100%}
#cap input{text-transform:uppercase;font-size:24px;width:220px;text-align:center;letter-spacing:3px;margin:10px 0}
#msg{background:#fff4d6;padding:10px;border-radius:6px;display:none}
#ext{font-size:13px}.si{color:#9be7ae}.no{color:#ffb4b4}
</style>
<header><span>Consulta de expedientes — CEJ</span><span id="ext" class="no">Extensión: no detectada</span></header>
<main>
 <div class="card"><b>1. Expedientes</b> (uno por línea: <code>codigo,cliente</code>)
  <textarea id="txt" placeholder="00123-2023-0-1801-JR-CI-01,Cliente Ejemplo SAC"></textarea>
  <p><input type="file" id="f" accept=".csv,.txt"> <button onclick="cargar()">Cargar lista</button>
  <button onclick="iniciar()" id="bi">Iniciar consultas</button>
  <button class="sec" onclick="api('detener')">Detener</button></p>
  <div id="errs" style="color:#b00020"></div></div>
 <div class="card" id="idcap" style="display:none"><b>3. Validación de identidad del consultante</b> — el CEJ la pide para continuar<br>
  <p><select id="id_tipo"><option value="DNI">DNI</option></select>
  <input id="id_num" placeholder="N.º de documento" size="12" autocomplete="off">
  <input id="id_ver" placeholder="Dígito verificador" size="8" autocomplete="off">
  <label>Emisión <input id="id_emi" type="date"></label>
  <label>Nacimiento <input id="id_nac" type="date"></label></p>
  <p><label><input type="checkbox" id="id_rec"> Recordar en este navegador (la próxima vez se rellena solo)</label></p>
  <button onclick="enviarId()">Validar</button> <button class="sec" onclick="api('omitir')">Omitir expediente</button>
  <span id="id_err" style="color:#b00020"></span>
  <p style="font-size:12px;color:#555">Los datos van directo de esta página a la extensión: no pasan por el servidor ni se guardan en disco.</p></div>
 <div id="msg"></div>
 <div class="card" id="cap"><b>2. Escribe el CAPTCHA</b> — <span id="capexp"></span><br>
  <img id="capimg"><br>
  <input id="capin" autocomplete="off" onkeydown="if(event.key==='Enter')enviar()"><br>
  <button onclick="enviar()">Enviar (Enter)</button> <button class="sec" onclick="api('omitir')">Omitir expediente</button></div>
 <div class="card"><b>Cola</b><table><thead><tr><th>Expediente</th><th>Cliente</th><th>Estado</th><th>Detalle</th></tr></thead><tbody id="tb"></tbody></table></div>
</main>
<script>
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function api(p,b){return (await fetch('/api/'+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b||{})})).json()}
$('f').onchange=e=>{const r=new FileReader();r.onload=()=>$('txt').value=r.result;r.readAsText(e.target.files[0])};
async function cargar(){const r=await api('cargar',{texto:$('txt').value});$('errs').textContent=r.errores.join(' | ')}
async function iniciar(){if(!$('tb').children.length)await cargar();await api('iniciar')}
async function enviar(){const t=$('capin').value.trim();if(!t)return;$('capin').value='';$('cap').style.display='none';await api('captcha',{texto:t})}
// --- puente con la extensión (content script bridge.js)
let extOk=false,ultPong=0,ultAbierta=0,ultCancel=0;
const ext=(tipo,d)=>window.postMessage({cejapp:true,tipo,...d},'*');
window.addEventListener('message',async e=>{
 if(e.source!==window||!e.data||!e.data.cejapp_resp)return;
 if(e.data.tipo==='pong'){ultPong=Date.now();return}
 if(e.data.tipo==='abrir'&&e.data.ok)await api('abierta',{id:e.data.id});
});
setInterval(()=>{ext('ping');extOk=Date.now()-ultPong<4000;if(extOk)api('ping');
 $('ext').textContent='Extensión: '+(extOk?'conectada':'no detectada');$('ext').className=extOk?'si':'no'},1500);
const IDK='cej_identidad';
function leerId(){try{return JSON.parse(localStorage.getItem(IDK)||'null')}catch(e){return null}}
async function enviarId(){const d={tipo:$('id_tipo').value,numero:$('id_num').value.trim(),verificador:$('id_ver').value.trim(),emision:$('id_emi').value,nacimiento:$('id_nac').value};
 if(!d.numero||!d.emision||!d.nacimiento||(d.tipo==='DNI'&&!d.verificador)){$('id_err').textContent='Completa todos los campos';return}
 $('id_err').textContent='';
 if($('id_rec').checked)localStorage.setItem(IDK,JSON.stringify(d));else localStorage.removeItem(IDK);
 ext('identidad',{job:{identidad:d}});$('idcap').style.display='none';await api('identidad_enviada')}
(()=>{const d=leerId();if(d){$('id_rec').checked=true;$('id_tipo').value=d.tipo||'DNI';$('id_num').value=d.numero||'';$('id_ver').value=d.verificador||'';$('id_emi').value=d.emision||'';$('id_nac').value=d.nacimiento||''}})();
let ultimo=null;
async function tick(){
 const s=await (await fetch('/api/estado')).json();
 $('msg').style.display=s.mensaje?'block':'none';$('msg').textContent=s.mensaje;
 if(s.abrir&&!s.abrir.abierta&&extOk&&ultAbierta!==s.abrir.id){ultAbierta=s.abrir.id;ext('abrir',{job:{...s.abrir,identidad:leerId()}})}
 if(s.cancelar&&s.cancelar!==ultCancel){ultCancel=s.cancelar;ext('cancelar',{})}
 if(s.captcha){if(ultimo!==s.captcha){ultimo=s.captcha;$('capimg').src=s.captcha;
   $('capexp').textContent=s.cola[s.actual]?.codigo||'';$('cap').style.display='block';$('capin').focus()}}
 else{ultimo=null;$('cap').style.display='none'}
 const pide=!!s.pide_identidad;if(pide&&$('idcap').style.display==='none'){$('idcap').style.display='block';$('id_num').focus()}
 if(!pide)$('idcap').style.display='none';
 $('tb').innerHTML=s.cola.map(r=>`<tr><td>${esc(r.codigo)}</td><td>${esc(r.cliente)}</td><td><span class="b ${esc(r.estado)}">${esc(r.estado)}</span></td><td>${esc(r.detalle)}${(r.nuevos||[]).map(a=>`<br>• ${esc(a.fecha)} ${esc(a.acto)} ${esc(a.sumilla)}`).join('')}</td></tr>`).join('');
 $('bi').disabled=s.corriendo;
}
setInterval(tick,1000);tick();
</script></html>"""


if __name__ == "__main__":
    SALIDA.mkdir(exist_ok=True)
    threading.Thread(target=planificador, daemon=True).start()
    print(f"Abre http://127.0.0.1:{PUERTO}")
    app.run(host="127.0.0.1", port=PUERTO, threaded=True)
