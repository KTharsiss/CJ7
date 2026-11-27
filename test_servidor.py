"""Pruebas del servidor local simulando a la extensión (sin red ni navegador)."""
import time
from pathlib import Path

import pytest

import servidor
from test_cej import REPORTE

COD = "00376-2016-0-1706-JR-CO-08"
H = {"Host": "127.0.0.1:8000"}


@pytest.fixture
def c(tmp_path, monkeypatch):
    monkeypatch.setattr(servidor, "SALIDA", tmp_path)
    monkeypatch.setattr(servidor, "DB_PATH", tmp_path / "cej.sqlite")
    monkeypatch.setattr(servidor, "PAUSA_S", (0, 0))
    servidor.reiniciar_estado()
    return servidor.app.test_client()


def planificar():
    """Un ciclo del planificador sin hilo ni espera."""
    import threading, itertools
    with servidor.lock:
        s = servidor.ST
        if s["corriendo"] and s["actual"] is None and time.time() >= s["pausa_hasta"]:
            idx = next((i for i in range(len(s["cola"])) if i not in s["hechos"]), None)
            if idx is None:
                s["corriendo"] = False
                return
            s["hechos"].add(idx); s["actual"] = idx; s["t_job"] = time.time()
            s["abrir_id"] += 1
            from dataclasses import asdict
            s["abrir"] = {"id": s["abrir_id"], "abierta": False,
                          "codigo": asdict(servidor.cej.parse_codigo(s["cola"][idx]["codigo"]))}
            s["cola"][idx]["estado"] = "abriendo"


def post(c, ruta, **j):
    return c.post(ruta, json=j, headers=H).get_json()


def test_flujo_completo(c):
    assert post(c, "/api/cargar", texto=f"{COD},ACME\nmalo")["cargados"] == 1
    assert post(c, "/api/iniciar")["ok"]
    planificar()
    s = c.get("/api/estado", headers=H).get_json()
    jid = s["abrir"]["id"]
    assert s["abrir"]["codigo"]["expediente"] == "00376" and s["abrir"]["codigo"]["instancia"] == "08"
    # la extensión envía el captcha, la persona lo escribe, la extensión lo recoge
    assert post(c, "/ext/evento", id=jid, tipo="captcha", img="data:image/png;base64,AAAA")["ok"]
    assert c.get("/api/estado", headers=H).get_json()["captcha"].startswith("data:image")
    assert c.get(f"/ext/captcha?id={jid}", headers=H).get_json()["texto"] is None
    post(c, "/api/captcha", texto="ABC12")
    assert c.get(f"/ext/captcha?id={jid}", headers=H).get_json()["texto"] == "ABC12"
    assert c.get(f"/ext/captcha?id={jid}", headers=H).get_json()["texto"] is None   # se consume una vez
    # reporte
    assert post(c, "/ext/evento", id=jid, tipo="reporte", html=REPORTE)["ok"]
    it = c.get("/api/estado", headers=H).get_json()["cola"][0]
    assert it["estado"] == "ok" and len(it["nuevos"]) == 2
    assert (servidor.SALIDA / "cej.sqlite").exists()
    # tras terminar, la extensión debe cancelar/cerrar y no quedan jobs vigentes
    assert c.get(f"/ext/captcha?id={jid}", headers=H).get_json()["cancelar"] is True


def test_evento_de_job_viejo_se_ignora(c):
    post(c, "/api/cargar", texto=COD)
    post(c, "/api/iniciar"); planificar()
    r = post(c, "/ext/evento", id=999, tipo="reporte", html=REPORTE)
    assert r["ok"] is False and r["cancelar"] is True


def test_reporte_invalido_es_error(c):
    post(c, "/api/cargar", texto=COD); post(c, "/api/iniciar"); planificar()
    jid = c.get("/api/estado", headers=H).get_json()["abrir"]["id"]
    post(c, "/ext/evento", id=jid, tipo="reporte", html="<html><body>nada</body></html>")
    assert c.get("/api/estado", headers=H).get_json()["cola"][0]["estado"] == "error"


def test_origen_y_host_ajenos_rechazados(c):
    assert c.post("/api/iniciar", json={}, headers={**H, "Origin": "https://malo.example"}).status_code == 403
    assert c.get("/api/estado", headers={"Host": "evil.example"}).status_code == 403
    assert c.post("/api/ping", json={}, headers={**H, "Origin": "chrome-extension://abc"}).status_code == 200


def test_omitir_y_detener(c):
    post(c, "/api/cargar", texto=COD); post(c, "/api/iniciar"); planificar()
    post(c, "/api/omitir")
    s = c.get("/api/estado", headers=H).get_json()
    assert s["cola"][0]["estado"] == "omitido" and s["actual"] is None


def test_pide_identidad_y_se_limpia(c):
    post(c, "/api/cargar", texto=f"{COD},ACME"); post(c, "/api/iniciar"); planificar()
    jid = c.get("/api/estado", headers=H).get_json()["abrir"]["id"]
    post(c, "/ext/evento", id=jid, tipo="identidad")
    s = c.get("/api/estado", headers=H).get_json()
    assert s["pide_identidad"] == jid and s["cola"][0]["estado"] == "esperando_identidad"
    post(c, "/api/identidad_enviada")
    s = c.get("/api/estado", headers=H).get_json()
    assert s["pide_identidad"] == 0 and s["cola"][0]["estado"] == "consultando"
