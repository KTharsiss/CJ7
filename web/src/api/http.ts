import type { Acto, Expediente, ExpedienteDetalle, FiltrosExpedientes, Novedad, Usuario } from "./types";

export async function http<T>(ruta: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch("/api/v1" + ruta, {
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      ...init,
    });
  } catch {
    throw new Error("No hay conexión con el servidor.");
  }
  if (r.status === 502 || r.status === 504) throw new Error("El servidor no responde. ¿Está corriendo el backend en el puerto 8000?");
  // Sesión vencida en cualquier pantalla: AuthProvider escucha este evento y vuelve al login.
  if (r.status === 401 && ruta !== "/sesion") window.dispatchEvent(new Event("cej:sesion-expirada"));
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.detalle ?? `Error ${r.status}`);
  return r.status === 204 ? (undefined as T) : r.json();
}

const json = (cuerpo: unknown, method = "POST"): RequestInit => ({ method, body: JSON.stringify(cuerpo) });

// Operaciones que ya resuelve el backend (backend/app.py) contra PostgreSQL.
export const httpApi = {
  sesion: (): Promise<Usuario | null> => http("/sesion"),
  login: (email: string, clave: string): Promise<Usuario> => http("/sesion", json({ email, clave })),
  logout: (): Promise<void> => http("/sesion", { method: "DELETE" }),

  expedientes(f: FiltrosExpedientes = {}): Promise<Expediente[]> {
    const p = new URLSearchParams();
    if (f.q?.trim()) p.set("q", f.q.trim());
    if (f.estado) p.set("estado", f.estado);
    if (f.etiqueta) p.set("etiqueta", f.etiqueta);
    if (f.soloNovedades) p.set("solo_novedades", "true");
    const qs = p.toString();
    return http(`/expedientes${qs ? "?" + qs : ""}`);
  },
  expediente: (id: number): Promise<ExpedienteDetalle> => http(`/expedientes/${id}`),
  actosCuaderno: (cuadernoId: number): Promise<Acto[]> => http(`/cuadernos/${cuadernoId}/actos`),
  editar: (id: number, c: Partial<Pick<Expediente, "alias" | "cliente" | "etiquetas" | "urgente">>): Promise<void> =>
    http(`/expedientes/${id}`, json(c, "PATCH")),
  borrar: (id: number): Promise<void> => http(`/expedientes/${id}`, { method: "DELETE" }),
  agregar: (codigo: string, cliente: string): Promise<Expediente> => http("/expedientes", json({ codigo, cliente })),
  novedades: (soloSinLeer = false): Promise<Novedad[]> => http(`/novedades${soloSinLeer ? "?solo_sin_leer=true" : ""}`),
  marcarLeidas: (ids: number[]): Promise<void> => http("/novedades/leidas", json({ ids })),
};
