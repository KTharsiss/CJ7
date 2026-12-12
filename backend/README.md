# backend/ — API de Seguimiento CEJ (FastAPI + PostgreSQL)

Lee y escribe en la base `cej` (modelo de 7 tablas: `web/Modelo bd/schema.sql`) y coordina la consulta al CEJ,
que hace la extensión `extension/` en el navegador del abogado (el CAPTCHA lo lee `captcha_ocr.py` con OCR local).

## Primera vez
    cd backend
    python -m venv .venv
    .venv\Scripts\python -m pip install -r requirements.txt

Crear la base `cej`, sus tablas y los datos de ejemplo (usa `web/Modelo bd/schema.sql` y `datos_ejemplo.sql`):
    .venv\Scripts\python preparar_base.py               # se niega si la base ya tiene tablas
    .venv\Scripts\python preparar_base.py --reiniciar   # BORRA todo y recarga los datos de ejemplo
    .venv\Scripts\python preparar_base.py --migrar      # base ya creada: aplica cambios nuevos sin borrar

## Arrancar
    .venv\Scripts\python -m uvicorn app:app --port 8000

(Sin `--reload`: al recargar se cortaría una actualización en curso y su navegador.)

Documentación interactiva: http://127.0.0.1:8000/docs. La web (`npm run dev`) redirige `/api/v1` aquí.

Variables (opcionales):
- `CEJ_DB_URL`, por defecto `postgresql://postgres:postgres@localhost:5432/cej`
- `CEJ_COOKIE_SECURE=1` en producción, para que la cookie de sesión solo viaje por HTTPS
- `CEJ_PAUSA_MIN` / `CEJ_PAUSA_MAX`: pausa entre expedientes en segundos (por defecto 20–45, RNF-01)
- `CEJ_URL`: dirección del formulario del CEJ (para pruebas, el CEJ falso)
- `CEJ_API_PUBLICA`: dirección del backend a la que llama la extensión (por defecto `http://127.0.0.1:8000`)

## Consulta al CEJ (extensión + backend)
**Por qué una extensión:** el CEJ protege su página con Radware, que no deja pasar a un navegador automatizado
(se probó el 29/11/2026: se queda en «Verifying your browser…»). La extensión trabaja en el Edge/Chrome normal
del abogado, donde él entra al CEJ como siempre, y solo hace lo repetitivo. El CAPTCHA lo resuelve el OCR; la verificación de seguridad (Radware) no se evade:
la completa el abogado.

1. «Agregar expediente», «Actualizar expediente» o «Actualizar todos» crean una actualización (`actualizaciones.py`,
   un hilo por abogado) que publica un *trabajo* por expediente: código, parte y un token de un solo uso.
2. La página /actualizar de la web se lo pasa a la extensión, que abre una pestaña del CEJ y rellena el formulario.
3. La extensión manda la imagen del CAPTCHA a `/api/v1/ext/evento`; `captcha_ocr.py` la lee con OCR local y el
   texto se envía solo (si no coincide, la extensión trae otra imagen, hasta 3 intentos). Con `CEJ_CAPTCHA_AUTO=0`
   el texto solo se sugiere en la web y lo envía el abogado; si el OCR no lee nada (o falta `ddddocr`), el abogado
   lo escribe en la web. La extensión lo recoge en `/api/v1/ext/captcha`. Si el CEJ pide el DNI del consultante, la web se lo pasa **directo a
   la extensión** (no llega al servidor).
4. La extensión trae el detalle de **cada cuaderno** de la lista (misma petición que su botón; si no se puede, abre
   cada uno y vuelve) y lo envía. `cej_parser.py` lo lee y `procesador.py` guarda cuadernos, actos y novedades.
   El HTML crudo queda en `backend/salida/html/` (no se sube: datos de terceros).

**Si el CEJ pide su verificación (Radware)**, la pestaña del CEJ pasa al frente: complétala ahí y la consulta sigue.

**Si algo no se lee bien**, el HTML de esa consulta queda en `backend/salida/html/<expediente>/<fecha>/`: con él se
ajustan los selectores (`SEL` en `extension/cej.js`) o el parser, sin volver a consultar el CEJ.

## Probar sin el CEJ real
`pruebas/cej_falso.py` imita el CEJ (formulario, CAPTCHA, cuadernos, reportes) y `pruebas/e2e_extension.py`
prueba todo (web + backend + extensión) contra él; las instrucciones están al inicio de ese archivo. A mano:
    .venv\Scripts\python -m uvicorn pruebas.cej_falso:app --port 8765
    $env:CEJ_URL = "http://127.0.0.1:8765/cej/forms/busquedaform.html"; .venv\Scripts\python -m uvicorn app:app --port 8000
Casos: `01500-2023-0-1801-JR-CI-05` con parte `TORRES` (2 cuadernos) y `02200-2024-0-1801-JR-LA-03` con `QUISPE`.
El texto del CAPTCHA falso está en http://127.0.0.1:8765/_captcha; `/_nuevo_acto`, `/_nuevo_cuaderno`,
`/_cambiar_estado` y `/_pedir_identidad` simulan cambios en el CEJ.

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
| GET | `/api/v1/perfil` | Datos del abogado, incluido el documento que pide el CEJ |
| PATCH | `/api/v1/perfil` | Edita nombre y documento (tipo, número, código de verificación, fechas) |
| POST | `/api/v1/perfil/clave` | Cambia la contraseña (`{actual, nueva}`) |
| GET | `/api/v1/expedientes?q&estado&etiqueta&solo_novedades&sin_escritos&unidad` | Lista los expedientes del abogado: primero los que tienen novedades. Cada uno trae `ultimo_escrito`; con `sin_escritos=N&unidad=dias|meses`, solo los consultados sin escritos en ese plazo, del más antiguo al más reciente |
| POST | `/api/v1/expedientes` | Agrega uno (`{codigo, parte, cliente}`); 409 si ya existe |
| GET | `/api/v1/expedientes/{id}` | Datos del expediente, sus cuadernos y su historial de consultas |
| PATCH | `/api/v1/expedientes/{id}` | Edita alias, cliente, etiquetas, urgente |
| DELETE | `/api/v1/expedientes/{id}` | Deja de seguirlo (borra cuadernos, actos y novedades) |
| GET | `/api/v1/cuadernos/{id}/actos` | Actos de un cuaderno |
| GET | `/api/v1/actos/{id}/documento` | Descarga el documento del acto (si se trajo del CEJ) |
| GET | `/api/v1/novedades?solo_sin_leer` | Novedades del abogado |
| POST | `/api/v1/novedades/leidas` | Marca leídas (`{ids: [...]}`) |
| POST | `/api/v1/actualizaciones` | Inicia la actualización (`{ids: [...]}` o `null` = todos los no archivados) |
| GET | `/api/v1/actualizaciones/actual` | Estado: fase, progreso, imagen del CAPTCHA, resultados |
| POST | `/api/v1/actualizaciones/actual/captcha` | Texto del CAPTCHA (`{texto}`) |
| POST | `/api/v1/actualizaciones/actual/identidad` | Avisa que la web ya le pasó el documento a la extensión |
| DELETE | `/api/v1/actualizaciones/actual` | Cancela |
| GET | `/api/v1/ext/captcha?id=` | (extensión, con `X-CEJ-Token`) Texto del CAPTCHA (leído por el OCR o escrito por el abogado) |
| POST | `/api/v1/ext/evento` | (extensión, con `X-CEJ-Token`) CAPTCHA, progreso, verificación, identidad, reporte o error |
| POST | `/api/v1/ext/documentos/faltantes` | (extensión, con `X-CEJ-Token`) Antes del reporte: qué documentos de actos faltan por descargar |
| POST | `/api/v1/ext/documentos` | (extensión, con `X-CEJ-Token`) Sube un documento descargado del CEJ (base64) |

## Pendiente
- Pantallas de registro y de recuperación de contraseña (hoy: `crear_usuario.py`).
- Verificar con consultas reales al CEJ la lista de cuadernos y el detalle de cada uno (el formulario y el reporte
  vienen de la extensión anterior y de reportes reales).
- Bloquear la actualización si el plan venció (RF-02) y el planificador de cada mañana.
- Un solo servidor: las actualizaciones en curso viven en memoria y se pierden si se reinicia.
- La actualización necesita un navegador con la extensión abierto en /actualizar (no funciona desde el celular).
- `openapi.yaml` del contrato (FastAPI ya lo genera en `/openapi.json`).
