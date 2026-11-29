"""Registra un abogado o le cambia la contraseña (mientras no exista la pantalla de registro).

Uso:  .venv\\Scripts\\python crear_usuario.py correo@dominio.pe "Nombre Apellido" [--plan Individual] [--dias 30]
La contraseña se pide por teclado (no queda en el historial de la terminal).
Si el correo ya existe, solo se actualiza su contraseña.
"""

import argparse
import getpass
import os
import sys
from datetime import date, timedelta

import psycopg

from seguridad import cifrar_clave

DB_URL = os.environ.get("CEJ_DB_URL", "postgresql://postgres:postgres@localhost:5432/cej")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("email")
    ap.add_argument("nombre")
    ap.add_argument("--plan", default="Individual")
    ap.add_argument("--dias", type=int, default=30, help="días de plan desde hoy (por defecto 30)")
    a = ap.parse_args()

    clave = getpass.getpass("Contraseña (mínimo 8 caracteres): ")
    if len(clave) < 8:
        sys.exit("La contraseña debe tener al menos 8 caracteres.")
    if getpass.getpass("Repite la contraseña: ") != clave:
        sys.exit("Las contraseñas no coinciden.")

    with psycopg.connect(DB_URL) as con:
        fila = con.execute(
            """INSERT INTO usuario (email, nombre, clave_hash, plan, plan_vence)
               VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT (email) DO UPDATE SET clave_hash = EXCLUDED.clave_hash
               RETURNING id, (xmax = 0) AS nuevo""",
            (a.email.strip().lower(), a.nombre.strip(), cifrar_clave(clave), a.plan, date.today() + timedelta(days=a.dias)),
        ).fetchone()
    print(("Usuario creado" if fila[1] else "Contraseña actualizada") + f" (id {fila[0]}): {a.email}")


if __name__ == "__main__":
    main()
