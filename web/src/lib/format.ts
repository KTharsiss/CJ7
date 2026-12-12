import type { EstadoSync, TipoNovedad } from "../api/types";

const fechaCorta = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "short", year: "numeric" });
const hora = new Intl.DateTimeFormat("es-PE", { hour: "2-digit", minute: "2-digit" });

export const fecha = (iso: string | null) => (iso ? fechaCorta.format(new Date(iso.length === 10 ? iso + "T12:00:00" : iso)).replace(".", "") : "—");

// Como la escribe el CEJ: 04/05/2016.
export const fechaNum = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

export function hace(iso: string | null): string {
  if (!iso) return "Nunca consultado";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "Hace un momento";
  if (min < 60) return `Hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `Hoy, ${hora.format(new Date(iso))}`;
  const d = Math.round(h / 24);
  return d === 1 ? "Ayer" : `Hace ${d} días`;
}

// Tiempo transcurrido desde una fecha (AAAA-MM-DD), en días, meses o años: «Hace 4 meses».
export function tiempoDesde(iso: string): string {
  const d = new Date(iso.slice(0, 10) + "T12:00:00");
  const hoy = new Date();
  const dias = Math.floor((hoy.getTime() - d.getTime()) / 86_400_000);
  if (dias < 1) return "Hoy";
  if (dias === 1) return "Ayer";
  if (dias < 31) return `Hace ${dias} días`;
  const meses = mesesEntre(d, hoy);
  if (meses < 12) return meses <= 1 ? "Hace 1 mes" : `Hace ${meses} meses`;
  const a = Math.floor(meses / 12), m = meses % 12;
  return `Hace ${a} ${a === 1 ? "año" : "años"}${m ? ` y ${m} ${m === 1 ? "mes" : "meses"}` : ""}`;
}

export function mesesEntre(desde: Date, hasta: Date): number {
  let m = (hasta.getFullYear() - desde.getFullYear()) * 12 + hasta.getMonth() - desde.getMonth();
  if (hasta.getDate() < desde.getDate()) m--;
  return Math.max(m, 0);
}

export const etiquetaSync: Record<EstadoSync, string> = {
  ok: "Al día",
  en_cola: "En cola",
  error: "Error al consultar",
  requiere_revision: "Revisar código",
};

export const etiquetaNovedad: Record<TipoNovedad, string> = {
  acto_nuevo: "Acto nuevo",
  acto_modificado: "Acto modificado",
  cuaderno_nuevo: "Cuaderno nuevo",
  cambio_estado: "Cambio de estado",
  cambio_etapa: "Cambio de etapa",
  cambio_juez: "Cambio de juez",
};

// Un código del CEJ tiene 7 partes: 00376-2016-0-1706-JR-CO-08
// El 3.er número (cuaderno/incidente) puede venir con ceros: 0, 00, 000 son el mismo.
export const CODIGO_CEJ = /^\d{5}-\d{4}-\d{1,4}-\d{4}-[A-Z]{2}-[A-Z]{2}-\d{1,3}$/;

export function diasHasta(iso: string): number {
  return Math.ceil((new Date(iso + "T23:59:59").getTime() - Date.now()) / 86_400_000);
}
