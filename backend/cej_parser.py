"""Lee el HTML del CEJ: la lista de resultados (cuadernos) y el reporte de cada cuaderno.

Estructura del reporte, tomada de reportes reales (ver web/scripts/generar_datos_reales.py):
- Datos generales: pares etiqueta → valor con las clases `roptionss` / `celdaGridN` (etiqueta)
  y `fleft` / `celdaGrid` (valor), fuera de los recuadros de seguimiento y de las ventanas modales.
- Partes: filas `div.partes` con [tipo, tipo de persona, nombre…].
- Actos: un recuadro `div#pnlSeguimientoN` por acto; N = 1 es el más reciente. Todos vienen en el
  mismo HTML aunque el paginador del navegador oculte las páginas 2 en adelante.
- Las ventanas «Más detalles» (`myModal-*`) son notificaciones: no se leen.
- Documento del acto: enlace visible `a.aDescarg` → `documentoD.html?nid=…` (solo vale en la sesión del CEJ).
  Junto a él hay un enlace oculto con `nid=FALSO`, una trampa para robots: nunca se sigue.
"""

from __future__ import annotations

import hashlib
import re
from collections import Counter

from bs4 import BeautifulSoup

CODIGO_RE = re.compile(r"\b(\d{5}-\d{4}-\d{1,4}-\d{4}-[A-Z]{2}-[A-Z]{2}-\d{1,3})\b")
MARCA_REPORTE = "REPORTE DE EXPEDIENTE"


def partes_codigo(codigo: str) -> dict:
    """'00376-2016-0-1706-JR-CO-08' → los 7 campos del formulario del CEJ."""
    m = re.match(r"^(\d{5})-(\d{4})-(\d{1,4})-(\d{4})-([A-Z]{2})-([A-Z]{2})-(\d{1,3})$", codigo.strip().upper())
    if not m:
        raise ValueError(f"Código inválido: {codigo}")
    exp, anio, inc, dp, org, esp, ins = m.groups()
    return {"expediente": exp, "anio": anio, "incidente": str(int(inc)), "distprov": dp,
            "organo": org, "especialidad": esp, "instancia": ins}


def limpio(s: str | None) -> str:
    t = re.sub(r"\s+", " ", (s or "").replace("\xa0", " ")).strip()
    if "Ã" in t or "Â" in t:  # texto con doble codificación (UTF-8 leído como Latin-1)
        try:
            t = t.encode("cp1252").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
    return t


def fecha_iso(d: str | None) -> str | None:
    """'23/11/2026' o '23/11/2026 10:15' → '2026-11-23'."""
    m = re.match(r"\s*(\d{2})/(\d{2})/(\d{4})", d or "")
    return f"{m[3]}-{m[2]}-{m[1]}" if m else None


def _pares(raiz) -> dict[str, str]:
    out: dict[str, str] = {}
    for et in raiz.select(".roptionss, .celdaGridN"):
        if et.find_parent(class_=re.compile("modal", re.I)):
            continue
        val = et.find_next_sibling(class_=re.compile("fleft|celdaGrid"))
        clave = limpio(et.get_text()).rstrip(":").strip()
        if val is not None and clave and clave not in out:
            out[clave] = limpio(val.get_text())
    return out


def _valor(d: dict[str, str], *prefijos: str) -> str:
    for p in prefijos:
        for k, v in d.items():
            if k.lower().startswith(p.lower()):
                return v
    return ""


def _sin_guiones(v: str) -> str:
    """El CEJ escribe «-------» cuando un dato no existe."""
    return "" if re.fullmatch(r"[-\s]*", v) else v


def huellas(actos: list[dict]) -> list[str]:
    """Huella de contenido de cada acto. Si dos actos tienen el mismo contenido, se distinguen por
    su orden desde el más antiguo, que no cambia cuando llegan actos nuevos (llegan arriba)."""
    base = []
    for a in actos:
        txt = "|".join(limpio(str(a.get(k) or "")).upper() for k in
                       ("fecha_resolucion", "resolucion", "acto", "tipo_notificacion", "fojas", "proveido", "sumilla"))
        base.append(hashlib.sha1(txt.encode("utf-8")).hexdigest())
    vistos: Counter[str] = Counter()
    res = [""] * len(actos)
    for i in sorted(range(len(actos)), key=lambda i: -actos[i]["numero"]):  # del más antiguo al más reciente
        vistos[base[i]] += 1
        res[i] = base[i] if vistos[base[i]] == 1 else f"{base[i]}#{vistos[base[i]]}"
    return res


def _url_documento(panel) -> str | None:
    """Enlace de descarga del acto, si lo tiene. Solo el visible (`a.aDescarg`), nunca el oculto de trampa."""
    for a in panel.select("a.aDescarg[href]"):
        href = a["href"].strip()
        estilo = (a.get("style") or "").replace(" ", "").lower()
        if "display:none" in estilo or a.get("aria-hidden") == "true":
            continue
        m = re.search(r"documentoD\.html\?nid=([\w-]+)$", href)
        if m and m[1].upper() != "FALSO":
            return "documentoD.html?nid=" + m[1]   # relativa a /cej/forms/: la resuelve la extensión
    return None


def es_reporte(html: str) -> bool:
    return MARCA_REPORTE in html.upper() and ("pnlSeguimiento" in html or "SEGUIMIENTO DEL EXPEDIENTE" in html.upper())


def parsear_reporte(html: str) -> dict:
    """Datos de un cuaderno: código, datos generales, partes y actos (del más reciente al más antiguo)."""
    sopa = BeautifulSoup(html, "html.parser")
    for m in sopa.select("[id^=myModal], .modal"):
        m.decompose()
    paneles = sopa.find_all("div", id=re.compile(r"^pnlSeguimiento\d+$"))

    actos = []
    for p in paneles:
        f = _pares(p)
        actos.append({
            "numero": int(p["id"].replace("pnlSeguimiento", "")),
            "fecha_resolucion": fecha_iso(_valor(f, "Fecha de Resoluci")),
            "resolucion": _valor(f, "Resoluci"),  # "Fecha de Resolución" no empieza por "Resoluci"
            "acto": _valor(f, "Acto"),
            "tipo_notificacion": _valor(f, "Tipo de Notificaci"),
            "fojas": _valor(f, "Fojas", "Folios"),
            "proveido": fecha_iso(_valor(f, "Proveido", "Proveído")) or fecha_iso(_valor(f, "Fecha de Ingreso")),
            "sumilla": _valor(f, "Sumilla"),
            # Cuándo se presentó (escritos): «07/12/2026 16:38». No entra en la huella: un acto ya guardado
            # no cambia de identidad porque ahora se lea esta fecha.
            "fecha_ingreso": fecha_iso(_valor(f, "Fecha de Ingreso")),
            "documento_url": _url_documento(p),
        })
        p.extract()  # para que sus etiquetas no se mezclen con los datos generales
    actos.sort(key=lambda a: a["numero"])
    for a, h in zip(actos, huellas(actos)):
        a["huella"] = h

    g = _pares(sopa)
    demandantes, demandados = [], []
    for fila in sopa.select("div.partes"):
        celdas = [limpio(c.get_text()) for c in fila.find_all("div", recursive=False)]
        if len(celdas) >= 3:
            nombre = " ".join(c for c in celdas[2:] if c).strip()
            tipo = celdas[0].upper()
            if tipo.startswith("DEMANDANTE") or tipo.startswith("AGRAVIADO"):
                demandantes.append(nombre)
            elif tipo.startswith("DEMANDADO") or tipo.startswith("IMPUTADO") or tipo.startswith("INVESTIGADO"):
                demandados.append(nombre)

    codigo_txt = _valor(g, "Expediente N", "N° Expediente", "Expediente")
    m = CODIGO_RE.search(codigo_txt) or CODIGO_RE.search(limpio(sopa.get_text(" "))[:4000])
    paginas = {c for el in sopa.find_all(class_=re.compile(r"^cpnlSeguimiento\d+$")) for c in el.get("class", [])
               if re.match(r"^cpnlSeguimiento\d+$", c)}
    return {
        "codigo": m[1] if m else None,
        "organo": _valor(g, "Órgano Jurisdiccional", "Organo Jurisdiccional"),
        "distrito": _valor(g, "Distrito Judicial"),
        "juez": _valor(g, "Juez"),
        "especialista": _valor(g, "Especialista"),
        "estado": _valor(g, "Estado").capitalize(),
        "etapa": _valor(g, "Etapa Procesal").capitalize(),
        "materia": _valor(g, "Materia"),
        "proceso": _valor(g, "Proceso"),
        "especialidad": _valor(g, "Especialidad"),
        "fecha_inicio": fecha_iso(_valor(g, "Fecha de Inicio")),
        "observacion": _valor(g, "Observaci"),
        "fecha_conclusion": fecha_iso(_valor(g, "Fecha Conclusi", "Fecha de Conclusi")),
        "ubicacion": _valor(g, "Ubicaci"),
        "motivo_conclusion": _sin_guiones(_valor(g, "Motivo Conclusi", "Motivo de Conclusi")),
        "sumilla": _valor(g, "Sumilla"),
        "demandante": "; ".join(demandantes),
        "demandado": "; ".join(demandados),
        "actos": actos,
        "paginas": len(paginas) or (1 if actos else 0),
    }


def nombre_cuaderno(codigo: str, codigo_expediente: str, orden: int) -> str:
    """El CEJ distingue los cuadernos por el 3.er número del código (0 = principal)."""
    try:
        incidente = int(codigo.split("-")[2])
    except (IndexError, ValueError):
        return f"Cuaderno {orden}"
    if incidente == 0 or codigo == codigo_expediente:
        return "Principal"
    return f"Cuaderno {incidente}"


def sin_resultados(html: str) -> bool:
    t = limpio(BeautifulSoup(html, "html.parser").get_text(" ")).lower()
    return bool(re.search(r"no se encontr|no existen? (registros|resultados)|sin resultados|no hay resultados", t))


def captcha_incorrecto(html: str) -> bool:
    t = limpio(BeautifulSoup(html, "html.parser").get_text(" ")).lower()
    return bool(re.search(r"(c[oó]digo de )?captcha[^.]{0,40}(incorrect|inv[aá]lid|no coincide|err[oó]ne)", t))
