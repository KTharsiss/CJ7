# web/ — Seguimiento CEJ (React + Vite + TypeScript)

```
npm install
npm run dev      # http://localhost:5173, con datos de ejemplo (mock)
npm run build
```

Cualquier correo y una contraseña de 4 o más caracteres entran en la versión de prueba.
En el CAPTCHA simulado, escribir `xxxxx` provoca un error para probar el reintento.

## Estructura
- `src/api/types.ts`: tipos del contrato (según `modelo_datos.md`).
- `src/api/mock.ts`: datos de ejemplo en memoria. `src/api/client.ts` es el único punto que usan las pantallas; cuando exista `backend/openapi.yaml` se reemplaza `api = mock` por llamadas HTTP a `/api/v1` (ya hay un proxy en `vite.config.ts` y un helper `http`).
- `src/pages/`: Login, Novedades (pantalla de entrada), Expedientes, Detalle, Actualizar (CAPTCHA), Configuración y plan.
- `src/styles/app.css`: tokens y estilos. Contexto de producto en `/PRODUCT.md`.

## Pendiente
- Alta por CSV, recuperación de contraseña y registro (esperan al contrato).
- Actualización en vivo por Server-Sent Events (hoy consulta por polling).
- Pruebas de punta a punta.
