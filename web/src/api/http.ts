import type {
  Acto, DocumentoConsultante, EdicionPerfil, EstadoActualizacion, Expediente, ExpedienteDetalle, FiltrosExpedientes,
  Novedad, Perfil, Usuario,
} from "./types";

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

  perfil: (): Promise<Perfil> => http("/perfil"),
  editarPerfil: (c: EdicionPerfil): Promise<Perfil> => http("/perfil", json(c, "PATCH")),
  cambiarClave: (actual: string, nueva: string): Promise<void> => http("/perfil/clave", json({ actual, nueva })),

  expedientes(f: FiltrosExpedientes = {}): Promise<Expediente[]> {
    const p = new URLSearchParams();
    if (f.q?.trim()) p.set("q", f.q.trim());
    if (f.estado) p.set("estado", f.estado);
    if (f.etiqueta) p.set("etiqueta", f.etiqueta);
    if (f.soloNovedades) p.set("solo_novedades", "true");
    if (f.sinEscritos && f.sinEscritos.cantidad > 0) {
      p.set("sin_escritos", String(f.sinEscritos.cantidad));
      p.set("unidad", f.sinEscritos.unidad);
    }
    const qs = p.toString();
    return http(`/expedientes${qs ? "?" + qs : ""}`);
  },
  expediente: (id: number): Promise<ExpedienteDetalle> => http(`/expedientes/${id}`),
  actosCuaderno: (cuadernoId: number): Promise<Acto[]> => http(`/cuadernos/${cuadernoId}/actos`),
  // Enlace directo (no fetch): el navegador descarga el archivo con la cookie de sesión.
  urlDocumento: (a: Acto): string => `/api/v1/actos/${a.id}/documento`,
  editar: (id: number, c: Partial<Pick<Expediente, "alias" | "cliente" | "etiquetas" | "urgente" | "parte_consulta">>): Promise<void> =>
    http(`/expedientes/${id}`, json(c, "PATCH")),
  borrar: (id: number): Promise<void> => http(`/expedientes/${id}`, { method: "DELETE" }),
    // No lo guarda todavía: arranca su consulta en el CEJ y solo queda guardado si sale bien.
  agregar: (codigo: string, parte: string, cliente = ""): Promise<EstadoActualizacion> =>
    http("/expedientes", json({ codigo, parte, cliente })),
  novedades: (soloSinLeer = false): Promise<Novedad[]> => http(`/novedades${soloSinLeer ? "?solo_sin_leer=true" : ""}`),
  marcarLeidas: (ids: number[]): Promise<void> => http("/novedades/leidas", json({ ids })),

  // Actualización real: el worker del backend consulta el CEJ y pide aquí el CAPTCHA.
  iniciarActualizacion: (ids?: number[]): Promise<EstadoActualizacion> => http("/actualizaciones", json({ ids: ids ?? null })),
  estadoActualizacion: (): Promise<EstadoActualizacion> => http("/actualizaciones/actual"),
  enviarCaptcha: (texto: string): Promise<void> => http("/actualizaciones/actual/captcha", json({ texto })),
  // El documento va directo a la extensión (ver Actualizar.tsx); al backend solo se le avisa que se envió.
  enviarIdentidad: (_d: DocumentoConsultante): Promise<void> => http("/actualizaciones/actual/identidad", json({})),
  cancelarActualizacion: (): Promise<void> => http("/actualizaciones/actual", { method: "DELETE" }),
};
