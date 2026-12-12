"""Guarda en la base lo que el worker leyó del CEJ y genera las novedades.

Reglas (web/Modelo bd/modelo_datos.md):
1. La primera consulta correcta de un expediente fija la línea base: no genera novedades.
2. Un acto se identifica por su huella de contenido; su número (posición) se actualiza en cada consulta.
3. Un cuaderno que aparece después de la línea base genera «cuaderno_nuevo»; sus actos son su propia base.
4. Un cuaderno o acto que ya no aparece no se borra: el expediente queda en «requiere_revision».
"""

from __future__ import annotations

from cej_parser import nombre_cuaderno

# resultado de la consulta → estado del expediente en la lista
ESTADO_POR_RESULTADO = {
    "captcha_fallido": "error",
    "bloqueado": "error",
    "sin_resultados": "requiere_revision",
    "error_parser": "requiere_revision",
}


def registrar_fallo(con, exp: dict, usuario_id: int, resultado: str, html_uri: str | None) -> None:
    con.execute(
        """INSERT INTO consulta (expediente_id, usuario_id, resultado, html_uri)
           VALUES (%(e)s, %(u)s, %(r)s, %(h)s)""",
        {"e": exp["id"], "u": usuario_id, "r": resultado, "h": html_uri},
    )
    con.execute("UPDATE expediente SET estado_sync = %(s)s WHERE id = %(e)s",
                {"s": ESTADO_POR_RESULTADO.get(resultado, "error"), "e": exp["id"]})


def _novedad(con, exp_id: int, tipo: str, detalle: str, acto_id=None, cuaderno_id=None):
    con.execute(
        """INSERT INTO novedad (expediente_id, tipo, acto_id, cuaderno_id, detalle)
           VALUES (%(e)s, %(t)s, %(a)s, %(c)s, %(d)s)""",
        {"e": exp_id, "t": tipo, "a": acto_id, "c": cuaderno_id, "d": detalle},
    )


def _poner_documento(con, acto_id: int, doc: dict) -> None:
    con.execute("""UPDATE acto SET documento = %(d)s, documento_nombre = %(n)s, documento_tipo = %(t)s,
                                   documento_fallo = NULL
                   WHERE id = %(id)s""", {"d": doc["documento"], "n": doc["nombre"], "t": doc["tipo"], "id": acto_id})


def _anotar_fallo(con, acto_id: int) -> None:
    """El CEJ no entregó el documento: no se vuelve a pedir hasta que pase CEJ_REINTENTO_DOCUMENTO_H."""
    con.execute("UPDATE acto SET documento_fallo = now() WHERE id = %(id)s AND documento IS NULL", {"id": acto_id})


# Resto del «Reporte de expediente»: se guardan tal cual, sin generar novedades.
CAMPOS_REPORTE = ("distrito", "especialista", "fecha_inicio", "proceso", "observacion", "especialidad", "materia",
                  "fecha_conclusion", "ubicacion", "motivo_conclusion", "sumilla")


def registrar_ok(con, exp: dict, usuario_id: int, cuadernos: list[dict], html_uri: str | None,
                 documentos: dict | None = None, documentos_fallidos: set | None = None) -> dict:
    """`cuadernos`: lo que devuelve cej_parser.parsear_reporte para cada cuaderno, con `codigo`.
    `documentos`: (código del cuaderno, huella) → {documento, nombre, tipo}, los que la extensión descargó.
    `documentos_fallidos`: (código del cuaderno, huella) que se pidieron y no llegaron: se anota la hora del fallo
    para no volver a pedirlos en cada consulta.
    Devuelve un resumen: {linea_base, novedades, actos, cuadernos}."""
    eid = exp["id"]
    linea_base = not con.execute(
        "SELECT 1 FROM consulta WHERE expediente_id = %(e)s AND resultado = 'ok' LIMIT 1", {"e": eid}).fetchone()

    total_actos = sum(len(c["actos"]) for c in cuadernos)
    consulta_id = con.execute(
        """INSERT INTO consulta (expediente_id, usuario_id, resultado, cuadernos_leidos, paginas_leidas,
                                 actos_encontrados, html_uri)
           VALUES (%(e)s, %(u)s, 'ok', %(c)s, %(p)s, %(a)s, %(h)s) RETURNING id""",
        {"e": eid, "u": usuario_id, "c": len(cuadernos), "p": sum(c["paginas"] for c in cuadernos),
         "a": total_actos, "h": html_uri},
    ).fetchone()["id"]

    novedades = 0
    revisar = False

    # Datos generales: los del cuaderno principal (mismo código que el expediente), si no el primero.
    principal = next((c for c in cuadernos if c["codigo"] == exp["codigo"]), cuadernos[0])
    nuevos_datos = {k: principal.get(k) or None for k in ("organo", "juez", "estado", "etapa", "demandante", "demandado")
                    + CAMPOS_REPORTE}
    if not linea_base:
        for campo, tipo, txt in (("estado", "cambio_estado", "Estado"), ("etapa", "cambio_etapa", "Etapa"),
                                 ("juez", "cambio_juez", "Juez")):
            antes, ahora = exp.get(campo), nuevos_datos[campo]
            if antes and ahora and antes.strip().lower() != ahora.strip().lower():
                _novedad(con, eid, tipo, f"{txt}: de «{antes}» a «{ahora}»")
                novedades += 1

    documentos = documentos or {}
    documentos_fallidos = documentos_fallidos or set()
    vistos_cuadernos = set()
    for orden, c in enumerate(cuadernos, start=1):
        codigo = c["codigo"] or f"{exp['codigo']}#{orden}"
        nombre = nombre_cuaderno(codigo, exp["codigo"], orden)
        fila = con.execute("SELECT id FROM cuaderno WHERE expediente_id = %(e)s AND codigo = %(c)s",
                           {"e": eid, "c": codigo}).fetchone()
        cuaderno_nuevo = fila is None
        if cuaderno_nuevo:
            cid = con.execute(
                """INSERT INTO cuaderno (expediente_id, codigo, nombre, orden, primera_consulta_id)
                   VALUES (%(e)s, %(c)s, %(n)s, %(o)s, %(q)s) RETURNING id""",
                {"e": eid, "c": codigo, "n": nombre, "o": orden, "q": consulta_id},
            ).fetchone()["id"]
            if not linea_base:
                _novedad(con, eid, "cuaderno_nuevo", f"Nuevo cuaderno: {nombre} ({codigo})", cuaderno_id=cid)
                novedades += 1
        else:
            cid = fila["id"]
            con.execute("UPDATE cuaderno SET orden = %(o)s WHERE id = %(id)s", {"o": orden, "id": cid})
        vistos_cuadernos.add(cid)

        existentes = {r["huella"]: r["id"] for r in con.execute(
            "SELECT id, huella FROM acto WHERE cuaderno_id = %(c)s", {"c": cid}).fetchall()}
        vistas = set()
        for a in c["actos"]:
            vistas.add(a["huella"])
            clave = (c["codigo"] or "", a["huella"])
            doc = documentos.get(clave) or {}
            if a["huella"] in existentes:
                con.execute("UPDATE acto SET numero = %(n)s, fecha_ingreso = COALESCE(%(fi)s, fecha_ingreso) WHERE id = %(id)s",
                            {"n": a["numero"], "fi": a.get("fecha_ingreso"), "id": existentes[a["huella"]]})
                if doc:
                    _poner_documento(con, existentes[a["huella"]], doc)
                elif clave in documentos_fallidos:
                    _anotar_fallo(con, existentes[a["huella"]])
                continue
            aid = con.execute(
                """INSERT INTO acto (cuaderno_id, numero, fecha_resolucion, resolucion, acto, tipo_notificacion,
                                     fojas, proveido, sumilla, huella, fecha_ingreso, primera_consulta_id)
                   VALUES (%(c)s, %(numero)s, %(fecha_resolucion)s, NULLIF(%(resolucion)s, ''), NULLIF(%(acto)s, ''),
                           NULLIF(%(tipo_notificacion)s, ''), NULLIF(%(fojas)s, ''), %(proveido)s,
                           NULLIF(%(sumilla)s, ''), %(huella)s, %(fecha_ingreso)s, %(q)s)
                   RETURNING id""",
                {"fecha_ingreso": None, **a, "c": cid, "q": consulta_id},
            ).fetchone()["id"]
            if doc:
                _poner_documento(con, aid, doc)
            elif clave in documentos_fallidos:
                _anotar_fallo(con, aid)
            if not linea_base and not cuaderno_nuevo:
                res = f", resolución {a['resolucion']}" if a["resolucion"] else ""
                _novedad(con, eid, "acto_nuevo", f"Cuaderno {nombre}: nuevo acto {a['acto'] or 'sin nombre'}{res}",
                         acto_id=aid, cuaderno_id=cid)
                novedades += 1
        if set(existentes) - vistas:
            revisar = True  # un acto conocido ya no aparece: no se borra, se revisa

    otros = con.execute("SELECT count(*) AS n FROM cuaderno WHERE expediente_id = %(e)s AND NOT (id = ANY(%(v)s))",
                        {"e": eid, "v": list(vistos_cuadernos)}).fetchone()["n"]
    if otros:
        revisar = True

    con.execute(
        """UPDATE expediente SET organo = COALESCE(%(organo)s, organo), juez = COALESCE(%(juez)s, juez),
                  estado = COALESCE(%(estado)s, estado), etapa = COALESCE(%(etapa)s, etapa),
                  demandante = COALESCE(%(demandante)s, demandante), demandado = COALESCE(%(demandado)s, demandado),
                  """ + "".join(f"{c} = COALESCE(%({c})s, {c}), " for c in CAMPOS_REPORTE) + """
                  ultima_consulta = now(), estado_sync = %(sync)s
           WHERE id = %(e)s""",
        {**nuevos_datos, "sync": "requiere_revision" if revisar else "ok", "e": eid},
    )
    return {"linea_base": linea_base, "novedades": novedades, "actos": total_actos, "cuadernos": len(cuadernos)}
