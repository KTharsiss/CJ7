// Tipos del contrato (según modelo_datos.md). Cuando exista backend/openapi.yaml,
// se generan desde allí y este archivo se reemplaza.

export type EstadoSync = "ok" | "en_cola" | "error" | "requiere_revision";

export interface Usuario {
  id: number;
  email: string;
  nombre: string;
  plan: string;
  plan_vence: string; // AAAA-MM-DD
  activo: boolean;
}

export interface Expediente {
  id: number;
  codigo: string; // 00376-2016-0-1706-JR-CO-08
  organo: string;
  juez: string;
  estado: string;
  etapa: string;
  demandante: string; // varias partes separadas con "; "
  demandado: string;
  alias: string;
  cliente: string;
  etiquetas: string[];
  urgente: boolean;
  ultima_consulta: string | null; // ISO
  estado_sync: EstadoSync;
  novedades_sin_leer: number;
}

export interface Acto {
  id: number;
  expediente_id: number;
  numero: number; // posición en el reporte: 1 = más reciente. NO es estable.
  fecha_resolucion: string | null;
  resolucion: string;
  acto: string;
  tipo_notificacion: string;
  fojas: string;
  proveido: string;
  sumilla: string;
  nuevo: boolean; // detectado en la última consulta
}

export type TipoNovedad =
  | "acto_nuevo"
  | "acto_modificado"
  | "cambio_estado"
  | "cambio_etapa"
  | "cambio_juez";

export interface Novedad {
  id: number;
  expediente_id: number;
  tipo: TipoNovedad;
  acto_id: number | null;
  detalle: string;
  leida: boolean;
  creada_en: string; // ISO
}

export interface Consulta {
  id: number;
  inicio: string;
  resultado: "ok" | "captcha_fallido" | "bloqueado" | "sin_resultados" | "error_parser";
  actos_encontrados: number;
}

export interface ExpedienteDetalle extends Expediente {
  actos: Acto[];
  consultas: Consulta[];
}

export interface FiltrosExpedientes {
  q?: string;
  estado?: string;
  etiqueta?: string;
  soloNovedades?: boolean;
}

// Actualización en curso: el servidor consulta el CEJ y pide el CAPTCHA al abogado.
export type FaseActualizacion = "inactiva" | "esperando_captcha" | "consultando" | "terminada";

export interface EstadoActualizacion {
  fase: FaseActualizacion;
  total: number;
  hechos: number;
  fallidos: number;
  actual: string | null; // código del expediente en curso
  captcha_img: string | null; // data URL de la imagen
  intento: number;
}
