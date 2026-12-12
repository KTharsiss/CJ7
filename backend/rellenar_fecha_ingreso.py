"""Rellena `acto.fecha_ingreso` de los actos ya guardados con los reportes del CEJ que hay en disco.

La fecha de ingreso (cuándo se presentó un escrito) se empezó a guardar después: los actos anteriores la
reciben en su siguiente consulta. Este script lo hace ya, leyendo el HTML de la última consulta correcta de
cada expediente (backend/salida/html/…). No consulta el CEJ. Se puede correr varias veces.

Uso (desde backend/):
    .venv\\Scripts\\python rellenar_fecha_ingreso.py
"""

from pathlib import Path

from cej_parser import parsear_reporte
from comun import db

RAIZ = Path(__file__).resolve().parent


def main():
    actualizados = expedientes = 0
    with db() as con:
        filas = con.execute(
            """SELECT DISTINCT ON (q.expediente_id) q.expediente_id, q.html_uri
               FROM consulta q
               WHERE q.resultado = 'ok' AND q.html_uri IS NOT NULL
               ORDER BY q.expediente_id, q.inicio DESC""").fetchall()
        for f in filas:
            carpeta = RAIZ / f["html_uri"]
            archivos = sorted(carpeta.glob("cuaderno_*.html")) if carpeta.is_dir() else []
            if not archivos:
                continue
            expedientes += 1
            for archivo in archivos:
                d = parsear_reporte(archivo.read_text(encoding="utf-8"))
                for a in d["actos"]:
                    if not a["fecha_ingreso"]:
                        continue
                    r = con.execute(
                        """UPDATE acto a SET fecha_ingreso = %(fi)s
                           FROM cuaderno c
                           WHERE c.id = a.cuaderno_id AND c.expediente_id = %(e)s
                             AND a.huella = %(h)s AND (%(c)s::text IS NULL OR c.codigo = %(c)s)
                             AND a.fecha_ingreso IS DISTINCT FROM %(fi)s""",
                        {"fi": a["fecha_ingreso"], "e": f["expediente_id"], "h": a["huella"], "c": d["codigo"]})
                    actualizados += r.rowcount
    print(f"Expedientes revisados: {expedientes}. Actos con fecha de ingreso nueva: {actualizados}.")


if __name__ == "__main__":
    main()
