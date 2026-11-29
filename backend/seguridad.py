"""Contraseñas y tokens de sesión, solo con la biblioteca estándar.

- Contraseñas: scrypt con sal aleatoria. Formato guardado: scrypt$n$r$p$sal_hex$hash_hex
- Sesiones: la cookie lleva un token aleatorio; en la base solo se guarda su SHA-256,
  así que quien lea la tabla `sesion` no puede hacerse pasar por nadie.
"""

import hashlib
import hmac
import secrets

N, R, P = 2**14, 8, 1


def cifrar_clave(clave: str) -> str:
    sal = secrets.token_bytes(16)
    h = hashlib.scrypt(clave.encode(), salt=sal, n=N, r=R, p=P)
    return f"scrypt${N}${R}${P}${sal.hex()}${h.hex()}"


def verificar_clave(clave: str, guardado: str | None) -> bool:
    try:
        alg, n, r, p, sal, h = (guardado or "").split("$")
        if alg != "scrypt":
            return False
        calc = hashlib.scrypt(clave.encode(), salt=bytes.fromhex(sal), n=int(n), r=int(r), p=int(p))
        return hmac.compare_digest(calc.hex(), h)
    except ValueError:
        return False


# Se usa cuando el correo no existe, para que la respuesta tarde lo mismo y no delate qué correos hay.
CLAVE_FALSA = cifrar_clave(secrets.token_hex(8))


def nuevo_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
