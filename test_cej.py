"""Pruebas sin red: parser de código, extracción del reporte y detección de actos nuevos."""
import sqlite3
import tempfile
from pathlib import Path

import pytest

import cej_consulta as cej

REPORTE = """
<html><body>
<div>REPORTE DE EXPEDIENTE</div>
<table>
<tr><td>Expediente N°:</td><td>00376-2016-0-1706-JR-CO-08</td><td>Órgano Jurisdiccional:</td><td>8º JUZGADO CIVIL - COMERCIAL</td></tr>
<tr><td>Juez:</td><td>PEREZ SANTA CRUZ ANA SOFIA</td><td>Distrito Judicial:</td><td>LAMBAYEQUE</td></tr>
<tr><td>Especialista Legal:</td><td>BETTY VARIAS CESPEDES</td><td>Fecha de Inicio:</td><td>04/05/2016</td></tr>
<tr><td>Proceso:</td><td>EJECUCION DE GARANTIA</td><td>Observación:</td><td>20 FS. ORIGINAL, 04 JUEGOS DE COPIAS</td></tr>
<tr><td>Especialidad:</td><td>COMERCIAL</td><td>Materia(s):</td><td>EJECUCION DE GARANTIAS</td></tr>
<tr><td>Estado:</td><td>EN EJECUCION</td><td>Etapa Procesal:</td><td>GENERAL</td></tr>
<tr><td>Fecha Conclusión:</td><td></td><td>Ubicación:</td><td>POOL ASIST. JUDICIAL</td></tr>
<tr><td>Motivo Conclusión:</td><td></td><td>Sumilla:</td><td>DEMANDA DE EJECUCION DE GARANTIAS REALES</td></tr>
</table>
<div>PARTES PROCESALES</div>
<table>
<tr><th>Parte</th><th>Tipo de Persona</th><th>Apellido Paterno / Razón Social</th><th>Apellido Materno</th><th>Nombres</th></tr>
<tr><td>DEMANDANTE</td><td>JURIDICA</td><td>CREDISCOTIA FINANCIERA SA</td><td></td><td></td></tr>
<tr><td>DEMANDADO</td><td>NATURAL</td><td>LOPEZ</td><td>DE TORRES</td><td>MARIA DIGNA</td></tr>
</table>
<div>SEGUIMIENTO DEL EXPEDIENTE</div>
<div>
 Fecha de Resolución: 30/04/2026 Resolución: 12 Tipo de Notificación: CEDULA Acto: AUTO
 Fojas: 3 Proveido: 25/11/2026 Sumilla: SE RESUELVE: APROBAR LA TASACION COMERCIAL Descripción de Usuario: JUEZ
</div>
<div>
 Fecha de Resolución: 10/03/2026 Resolución: 11 Tipo de Notificación: CEDULA Acto: DECRETO
 Fojas: 1 Proveido: 11/03/2026 Sumilla: CUMPLASE Descripción de Usuario: ESPECIALISTA
</div>
</body></html>
"""


def test_codigo_valido():
    c = cej.parse_codigo("00376-2016-0-1706-JR-CO-08")
    assert (c.expediente, c.anio, c.incidente, c.distprov, c.organo, c.especialidad, c.instancia) == (
        "00376", "2016", "0", "1706", "JR", "CO", "08")


def test_codigo_con_incidente_000_y_minusculas():
    c = cej.parse_codigo(" 00376-2016-000-1706-jr-co-08 ")
    assert c.incidente == "0" and c.organo == "JR"


@pytest.mark.parametrize("malo", ["", "123", "00376-2016-0-1706-JR-CO", "00376-16-0-1706-JR-CO-08"])
def test_codigo_invalido(malo):
    with pytest.raises(ValueError):
        cej.parse_codigo(malo)


def test_campos_del_reporte():
    d = cej.parsear_reporte(REPORTE)
    c = d["campos"]
    assert c["Expediente N°"] == "00376-2016-0-1706-JR-CO-08"
    assert c["Órgano Jurisdiccional"] == "8º JUZGADO CIVIL - COMERCIAL"
    assert c["Juez"] == "PEREZ SANTA CRUZ ANA SOFIA"
    assert c["Estado"] == "EN EJECUCION"
    assert c["Sumilla"] == "DEMANDA DE EJECUCION DE GARANTIAS REALES"
    assert c["Fecha Conclusión"] == ""


def test_partes():
    d = cej.parsear_reporte(REPORTE)
    assert [p["Parte"] for p in d["partes"]] == ["DEMANDANTE", "DEMANDADO"]
    assert d["partes"][1]["Nombres"] == "MARIA DIGNA"


def test_actos():
    d = cej.parsear_reporte(REPORTE)
    assert len(d["actos"]) == 2
    a = d["actos"][0]
    assert a["fecha"] == "30/04/2026" and a["acto"] == "AUTO"
    assert a["sumilla"].startswith("SE RESUELVE: APROBAR")
    assert a["usuario"] == "JUEZ"
    assert d["actos"][0]["huella"] != d["actos"][1]["huella"]


def test_actos_nuevos_solo_la_primera_vez():
    d = cej.parsear_reporte(REPORTE)
    with tempfile.TemporaryDirectory() as tmp:
        db = cej.abrir_db(Path(tmp) / "t.sqlite")
        n1 = cej.guardar(db, "X", d, Path("a.html"))
        n2 = cej.guardar(db, "X", d, Path("b.html"))
        assert len(n1) == 2 and n2 == []
        # aparece un acto nuevo
        d2 = cej.parsear_reporte(REPORTE.replace(
            "</body>",
            "<div>Fecha de Resolución: 20/11/2026 Resolución: 13 Acto: AUTO Sumilla: NUEVO REMATE</div></body>"))
        n3 = cej.guardar(db, "X", d2, Path("c.html"))
        assert len(n3) == 1 and n3[0]["fecha"] == "20/11/2026"
        assert db.execute("select count(*) from actos").fetchone()[0] == 3
        assert db.execute("select count(*) from consultas").fetchone()[0] == 3
        db.close()


def test_actos_en_tabla_con_cabecera():
    html = """<body>REPORTE DE EXPEDIENTE Estado: ABIERTO PARTES PROCESALES
    <table><tr><th>Fecha de Resolución</th><th>Acto</th><th>Sumilla</th></tr>
    <tr><td>01/02/2026</td><td>DECRETO</td><td>TENGASE PRESENTE</td></tr></table></body>"""
    d = cej.parsear_reporte(html)
    assert len(d["actos"]) == 1 and d["actos"][0]["acto"] == "DECRETO"


def test_pagina_de_bloqueo_no_se_confunde_con_reporte():
    assert cej.MARCA_REPORTE not in "<title>Radware Captcha Page</title> Anomaly Detected".upper()
