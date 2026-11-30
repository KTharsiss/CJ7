import { httpApi } from "./http";
import { mock } from "./mock";

export { http } from "./http";

// Fuente de datos única de la web.
// - Con `npm run dev`: todo sale del backend (backend/app.py sobre PostgreSQL), incluida la
//   actualización, que hace el worker consultando el CEJ real.
// - Con `npm run dev:mock`: todo sale del mock (sin backend ni base de datos; CEJ simulado).
export const api = import.meta.env.VITE_DATOS === "mock" ? mock : { ...mock, ...httpApi };
export const modoMock = import.meta.env.VITE_DATOS === "mock";
