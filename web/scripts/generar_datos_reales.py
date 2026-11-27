"""Genera web/src/api/datos-reales.local.json a partir de un reporte real guardado del CEJ.

La web lo usa en lugar de los datos de ejemplo cuando el archivo existe. El JSON contiene datos
de terceros: está en .gitignore y no se sube. Este script sí se versiona porque no lleva datos.

Uso (desde la raíz del repositorio):
    python web/scripts/generar_datos_reales.py [reporte.html ...]
Sin argumentos toma el HTML más reciente de salida/html/ de cada expediente.
"""
import json
import re
import sys
from pathlib import Path

from bs4 import BeautifulSoup

RAIZ = Path(__file__).resolve().parents[2]
SALIDA = Path(__file__).resolve().parents[1] / "src" / "api" / "datos-reales.local.json"


def leer(ruta: Path) -> str:
    """Los HTML guardados mezclan UTF-8 y Latin-1: se decodifica cada texto por separado."""
    return ruta.read_bytes().decode("utf-8", errors="surrogateescape")


def limpio(s: str) -> str:
    try:
        b = s.encode("utf-8", errors="surrogateescape")
        t = b.decode("utf-8")
    except UnicodeDecodeError:
        t = b.decode("cp1252", errors="replace")
    t = re.sub(r"\s+", " ", t.replace("\xa0", " ")).strip()
    if "Ã" in t or "Â" in t:  # texto guardado con doble codificación
        try:
            t = t.encode("cp1252").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
    return t


def pares(raiz) -> dict[str, str]:
    """Pares etiqueta → valor de un bloque (`roptionss` seguido de `fleft`)."""
    out: dict[str, str] = {}
    for et in raiz.select(".roptionss, .celdaGridN"):
        if et.find_parent(class_=re.compile("modal")):
            continue
        val = et.find_next_sibling(class_=re.compile("fleft|celdaGrid"))
        clave = limpio(et.get_text()).rstrip(":").strip()
        if val is not None and clave and clave not in out:
            out[clave] = limpio(val.get_text())
    return out


def fecha_iso(d: str) -> str | None:
    m = re.match(r"(\d{2})/(\d{2})/(\d{4})", d or "")
    return f"{m[3]}-{m[2]}-{m[1]}" if m else None


def procesar(ruta: Path) -> dict:
    sopa = BeautifulSoup(leer(ruta), "html.parser")
    paneles = sopa.find_all("div", id=re.compile(r"^pnlSeguimiento\d+$"))

    # Datos generales: etiquetas que no pertenecen a ningún recuadro de seguimiento.
    for p in paneles:
        p.extract()
    g = pares(sopa)

    # Partes procesales
    demandantes, demandados = [], []
    for fila in sopa.select("div.partes"):
        celdas = [limpio(c.get_text()) for c in fila.find_all("div", recursive=False)]
        if len(celdas) >= 3 and celdas[0] in ("DEMANDANTE", "DEMANDADO"):
            nombre = " ".join(c for c in celdas[2:] if c)
            (demandantes if celdas[0] == "DEMANDANTE" else demandados).append(nombre)

    # Se vuelve a leer para recuperar los recuadros (se quitaron del árbol para los datos generales).
    sopa = BeautifulSoup(leer(ruta), "html.parser")
    actos = []
    for p in sopa.find_all("div", id=re.compile(r"^pnlSeguimiento\d+$")):
        numero = int(p["id"].replace("pnlSeguimiento", ""))
        f = pares(p)
        fecha = f.get("Fecha de Resolución") or ""
        ingreso = f.get("Fecha de Ingreso") or ""
        actos.append({
            "numero": numero,
            "fecha_resolucion": fecha_iso(fecha),
            "resolucion": f.get("Resolución", ""),
            "acto": f.get("Acto", ""),
            "tipo_notificacion": f.get("Tipo de Notificación", ""),
            "fojas": f.get("Fojas") or f.get("Folios") or "",
            "proveido": fecha_iso(f.get("Proveido", "")) or fecha_iso(ingreso) or "",
            "sumilla": f.get("Sumilla", ""),
        })
    actos.sort(key=lambda a: a["numero"])

    m = re.match(r"(\d{5}-\d{4}-\d+-\d{4}-[A-Z]{2}-[A-Z]{2}-\d+)", ruta.name)
    codigo = next((v for k, v in g.items() if k.startswith("Expediente")), None) or (m[1] if m else ruta.stem)
    return {
        "codigo": codigo,
        "organo": g.get("Órgano Jurisdiccional", ""),
        "distrito": g.get("Distrito Judicial", ""),
        "juez": g.get("Juez", ""),
        "estado": g.get("Estado", "").capitalize(),
        "etapa": g.get("Etapa Procesal", "").capitalize(),
        "materia": g.get("Materia(s)", ""),
        "sumilla": g.get("Sumilla", ""),
        "demandante": "; ".join(demandantes),
        "demandado": "; ".join(demandados),
        "actos": actos,
    }


def main() -> None:
    if len(sys.argv) > 1:
        rutas = [Path(a) for a in sys.argv[1:]]
    else:
        ultimos: dict[str, Path] = {}
        for r in sorted((RAIZ / "salida" / "html").glob("*.html")):
            ultimos[r.name.split("_")[0]] = r  # el nombre termina en la fecha: el último gana
        rutas = list(ultimos.values())
    datos = [procesar(r) for r in rutas]
    SALIDA.write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding="utf-8")
    for d in datos:
        print(f"{d['codigo']}: {len(d['actos'])} actos, {d['organo']}, juez {d['juez']}")
    print("Escrito", SALIDA.relative_to(RAIZ))


if __name__ == "__main__":
    main()
