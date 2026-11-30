# web/ — Seguimiento CEJ (React + Vite + TypeScript)

```
npm install
npm run dev        # http://localhost:5173, datos desde PostgreSQL (requiere backend/ en el puerto 8000)
npm run dev:mock   # sin backend ni base de datos: todo con datos de ejemplo en memoria
npm run build
```

Con `npm run dev`, el login, los expedientes, cuadernos, actos y novedades vienen de `backend/` (ver su README).
Se entra con un usuario de la tabla `usuario`; los datos de ejemplo traen `abogada@ejemplo.pe` / `demo1234`.
Con `npm run dev:mock` entra cualquier correo y una contraseña de 4 o más caracteres.
Con `npm run dev`, «Agregar expediente» y «Actualizar» consultan el CEJ real a través del worker del backend
(la web muestra el CAPTCHA). Con `npm run dev:mock`, la actualización es simulada.
En el CAPTCHA simulado, escribir `xxxxx` provoca un error para probar el reintento.

## Estructura
- `src/api/types.ts`: tipos del contrato (según `modelo_datos.md`).
- `src/api/http.ts`: llamadas a `/api/v1` (proxy en `vite.config.ts`). `src/api/mock.ts`: datos de ejemplo en memoria. `src/api/client.ts` es el único punto que usan las pantallas y decide cuál usar.
- `src/pages/`: Login, Novedades (pantalla de entrada), Expedientes, Detalle (datos y cuadernos), CuadernoActos (actos de un cuaderno), Actualizar (CAPTCHA), Configuración y plan.
- `src/styles/app.css`: tokens y estilos. Contexto de producto en `/PRODUCT.md`.

## Pendiente
- Alta por CSV, recuperación de contraseña y registro (esperan al contrato).
- Actualización en vivo por Server-Sent Events (hoy consulta por polling).
- Pruebas de punta a punta.
