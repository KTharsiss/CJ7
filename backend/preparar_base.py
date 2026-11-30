"""Crea la base `cej` con sus 7 tablas y carga los datos de ejemplo (un solo comando, sin psql).

Uso (desde backend/):
    .venv\\Scripts\\python preparar_base.py              # primera vez
    .venv\\Scripts\\python preparar_base.py --reiniciar  # BORRA todo y vuelve a cargar los datos de ejemplo
    .venv\\Scripts\\python preparar_base.py --sin-datos  # solo las tablas, vacías
    .venv\\Scripts\\python preparar_base.py --migrar     # base ya creada: aplica los cambios nuevos sin borrar nada

Si tu usuario postgres tiene otra contraseña, antes define:
    $env:CEJ_DB_URL = "postgresql://postgres:TU_CLAVE@localhost:5432/cej"
"""

import argparse
import os
import sys
from pathlib import Path

import psycopg
from psycopg import sql

DB_URL = os.environ.get("CEJ_DB_URL", "postgresql://postgres:postgres@localhost:5432/cej")
CARPETA = Path(__file__).resolve().parent.parent / "web" / "Modelo bd"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reiniciar", action="store_true", help="borra las tablas existentes y las vuelve a crear")
    ap.add_argument("--sin-datos", action="store_true", help="no carga los datos de ejemplo")
    ap.add_argument("--migrar", action="store_true", help="aplica las migraciones a una base existente, sin borrar datos")
    a = ap.parse_args()

    info = psycopg.conninfo.conninfo_to_dict(DB_URL)
    nombre = info.get("dbname", "cej")

    # 1. Crear la base si no existe (conectándose a la base de mantenimiento "postgres").
    try:
        with psycopg.connect(**{**info, "dbname": "postgres"}, autocommit=True) as con:
            if not con.execute("SELECT 1 FROM pg_database WHERE datname = %s", (nombre,)).fetchone():
                con.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(nombre)))
                print(f"Base «{nombre}» creada.")
    except psycopg.OperationalError as e:
        sys.exit(f"No pude conectarme a PostgreSQL ({info.get('host')}:{info.get('port', 5432)}).\n"
                 f"¿Está instalado y encendido? ¿La contraseña es correcta? Revisa CEJ_DB_URL.\nDetalle: {e}")

    # 2. Tablas y datos. Los .sql controlan su propia transacción (BEGIN/COMMIT).
    with psycopg.connect(DB_URL, autocommit=True) as con:
        existe = con.execute("SELECT to_regclass('public.usuario') IS NOT NULL").fetchone()[0]
        if existe and a.migrar:
            for m in sorted(CARPETA.glob("migracion_*.sql")):
                con.execute(m.read_text(encoding="utf-8"))
                print(f"Migración aplicada: {m.name}")
            return
        if existe and not a.reiniciar:
            sys.exit(f"La base «{nombre}» ya tiene las tablas. No toqué nada.\n"
                     "Para aplicar cambios nuevos sin borrar nada: --migrar. Para BORRAR todo y recargar: --reiniciar.")
        con.execute("SET client_min_messages = warning")
        con.execute((CARPETA / "schema.sql").read_text(encoding="utf-8"))
        print("Tablas creadas (7).")
        if not a.sin_datos:
            con.execute((CARPETA / "datos_ejemplo.sql").read_text(encoding="utf-8"))
            n = con.execute("SELECT (SELECT count(*) FROM usuario), (SELECT count(*) FROM expediente)").fetchone()
            print(f"Datos de ejemplo cargados: {n[0]} usuarios, {n[1]} expedientes.")
            print("Entra con abogada@ejemplo.pe / demo1234")


if __name__ == "__main__":
    main()
