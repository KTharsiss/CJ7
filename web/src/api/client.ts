import { mock } from "./mock";

// Fuente de datos única de la web. Hoy responde el mock; cuando Choto publique
// backend/openapi.yaml, cada método pasa a llamar a /api/v1 con `http`.
export async function http<T>(ruta: string, init?: RequestInit): Promise<T> {
  const r = await fetch("/api/v1" + ruta, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.detalle ?? `Error ${r.status}`);
  return r.status === 204 ? (undefined as T) : r.json();
}

// TODO(contrato): sustituir por la implementación HTTP cuando exista openapi.yaml.
export const api = mock;
