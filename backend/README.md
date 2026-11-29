# backend/ — API de Seguimiento CEJ (FastAPI + PostgreSQL)

Lee y escribe en la base `cej` (modelo de 7 tablas: `web/Modelo bd/schema.sql`).

## Primera vez
    cd backend
    python -m venv .venv
    .venv\Scripts\python -m pip install -r requirements.txt

Crear la base `cej`, sus tablas y los datos de ejemplo (usa `web/Modelo bd/schema.sql` y `datos_ejemplo.sql`):
    .venv\Scripts\python preparar_base.py               # se niega si la base ya tiene tablas
    .venv\Scripts\python preparar_base.py --reiniciar   # BORRA todo y recarga los datos de ejemplo

## Arrancar
    .venv\Scripts\python -m uvicorn app:app --reload --port 8000

Documentación interactiva: http://127.0.0.1:8000/docs. La web (`npm run dev`) redirige `/api/v1` aquí.

Variables (opcionales):
- `CEJ_DB_URL`, por defecto `postgresql://postgres:postgres@localhost:5432/cej`
- `CEJ_COOKIE_SECURE=1` en producción, para que la cookie de sesión solo viaje por HTTPS

## Usuarios
Los datos de ejemplo traen dos (contraseña de ambos: `demo1234`):
- `abogada@ejemplo.pe` (Rosa Quispe, 8 expedientes)
- `abogado@ejemplo.pe` (Carlos Medina, 1 expediente con el mismo código que uno de Rosa: cada uno ve solo el suyo)

Para registrar otro abogado (o cambiarle la contraseña) mientras no exista la pantalla de registro:
    .venv\Scripts\python crear_usuario.py correo@dominio.pe "Nombre Apellido" --dias 30

## Endpoints
Todas, salvo `/sesion` y `/salud`, exigen sesión (cookie `cej_sesion`) y responden 401 sin ella.

| Método | Ruta | Qué hace |
|---|---|---|
| POST | `/api/v1/sesion` | Inicia sesión (`{email, clave}`); deja la cookie httpOnly |
| GET | `/api/v1/sesion` | El usuario de la sesión, o `null` |
| DELETE | `/api/v1/sesion` | Cierra la sesión |
| GET | `/api/v1/expedientes?q&estado&etiqueta&solo_novedades` | Lista los expedientes del abogado: primero los que tienen novedades |
| POST | `/api/v1/expedientes` | Agrega uno (`{codigo, cliente}`); 409 si ya existe |
| GET | `/api/v1/expedientes/{id}` | Datos del expediente, sus cuadernos y su historial de consultas |
| PATCH | `/api/v1/expedientes/{id}` | Edita alias, cliente, etiquetas, urgente |
| DELETE | `/api/v1/expedientes/{id}` | Deja de seguirlo (borra cuadernos, actos y novedades) |
| GET | `/api/v1/cuadernos/{id}/actos` | Actos de un cuaderno |
| GET | `/api/v1/novedades?solo_sin_leer` | Novedades del abogado |
| POST | `/api/v1/novedades/leidas` | Marca leídas (`{ids: [...]}`) |

## Pendiente
- Pantallas de registro y de recuperación de contraseña (hoy: `crear_usuario.py`).
- Actualización con CAPTCHA (el worker que consulta el CEJ): sigue simulada en el mock de la web.
- `openapi.yaml` del contrato (FastAPI ya lo genera en `/openapi.json`).
