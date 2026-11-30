"""Conexión a la base y sesión del abogado: lo comparten la API (app.py) y el worker (actualizaciones.py)."""

import os
from contextlib import contextmanager
from typing import Optional

import psycopg
from fastapi import Cookie, HTTPException
from psycopg.rows import dict_row

from seguridad import hash_token

DB_URL = os.environ.get("CEJ_DB_URL", "postgresql://postgres:postgres@localhost:5432/cej")


@contextmanager
def db():
    with psycopg.connect(DB_URL, row_factory=dict_row) as con:
        yield con


def usuario_de_cookie(con, token: Optional[str]):
    if not token:
        return None
    return con.execute(
        """SELECT u.id, u.email, u.nombre, u.plan, u.plan_vence, u.activo
           FROM sesion s JOIN usuario u ON u.id = s.usuario_id
           WHERE s.token_hash = %(t)s AND s.expira_en > now() AND u.activo""",
        {"t": hash_token(token)},
    ).fetchone()


def usuario_actual(cej_sesion: Optional[str] = Cookie(default=None)) -> int:
    """Dependencia de cada endpoint privado: devuelve el id del abogado de la sesión."""
    with db() as con:
        u = usuario_de_cookie(con, cej_sesion)
    if not u:
        raise HTTPException(status_code=401, detail="Tu sesión expiró. Vuelve a entrar.")
    return u["id"]


def no_encontrado(que: str):
    raise HTTPException(status_code=404, detail=f"No encontramos ese {que}.")
