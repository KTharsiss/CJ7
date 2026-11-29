import { httpApi } from "./http";
import { mock } from "./mock";

export { http } from "./http";

// Fuente de datos única de la web.
// - Sesión, expedientes, cuadernos, actos y novedades: backend/app.py sobre PostgreSQL.
// - Actualización con CAPTCHA: sigue simulada en el mock (el worker que consulta el CEJ aún no existe),
//   pero recibe los expedientes reales de la base.
// Con `npm run dev:mock` todo sale del mock (sin backend ni base de datos).
const conBackend = {
  ...mock,
  ...httpApi,
  async iniciarActualizacion(ids?: number[]) {
    const todos = await httpApi.expedientes();
    const lista = ids?.length ? todos.filter((e) => ids.includes(e.id)) : todos.filter((e) => e.estado !== "Archivado");
    await mock.iniciarActualizacionDe(lista.map((e) => e.codigo));
  },
};

export const api = import.meta.env.VITE_DATOS === "mock" ? mock : conBackend;
export const modoMock = import.meta.env.VITE_DATOS === "mock";
