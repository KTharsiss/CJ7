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

// Perfil: datos del abogado y los que pide el CEJ para validar a quien consulta.
export interface Perfil extends Usuario {
  tipo_documento: "DNI" | "CE" | null;
  numero_documento: string | null;
  codigo_verificacion: string | null;
  fecha_emision: string | null; // AAAA-MM-DD
  fecha_nacimiento: string | null; // AAAA-MM-DD
}

export type EdicionPerfil = Partial<Pick<Perfil, "nombre" | "tipo_documento" | "numero_documento" |
  "codigo_verificacion" | "fecha_emision" | "fecha_nacimiento">>;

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
  parte_consulta: string; // apellido o razón social de una parte: el CEJ lo exige para consultar
  etiquetas: string[];
  urgente: boolean;
  ultima_consulta: string | null; // ISO
  ultimo_escrito: string | null; // AAAA-MM-DD: fecha de ingreso del último escrito, en cualquier cuaderno
  estado_sync: EstadoSync;
  novedades_sin_leer: number;
  cuadernos: number; // cuántos cuadernos tiene en el CEJ (0 si aún no se consultó)
}

// Un expediente se divide en uno o más cuadernos (principal, cautelar, ...); cada uno con sus actos.
export interface Cuaderno {
  id: number;
  expediente_id: number;
  codigo: string; // número completo del cuaderno en el CEJ
  nombre: string;
  orden: number; // 1, 2, 3...
  actos: number;
  actos_nuevos: number;
  nuevo: boolean; // apareció en la última consulta y no se ha leído la novedad
  ultimo_movimiento: string | null; // AAAA-MM-DD
}

export interface Acto {
  id: number;
  cuaderno_id: number;
  numero: number; // posición en el reporte del cuaderno: 1 = más reciente. NO es estable.
  fecha_resolucion: string | null;
  resolucion: string;
  acto: string;
  tipo_notificacion: string;
  fojas: string;
  proveido: string;
  sumilla: string;
  nuevo: boolean; // detectado en la última consulta
  tiene_documento: boolean; // el CEJ ofrecía un documento y ya se descargó en una consulta
  documento_nombre: string | null;
}

export type TipoNovedad =
  | "acto_nuevo"
  | "acto_modificado"
  | "cuaderno_nuevo"
  | "cambio_estado"
  | "cambio_etapa"
  | "cambio_juez";

export interface Novedad {
  id: number;
  expediente_id: number;
  tipo: TipoNovedad;
  acto_id: number | null;
  cuaderno_id: number | null;
  detalle: string;
  leida: boolean;
  creada_en: string; // ISO
}

export interface Consulta {
  id: number;
  inicio: string;
  resultado: "ok" | "captcha_fallido" | "bloqueado" | "sin_resultados" | "error_parser";
  cuadernos_leidos: number;
  actos_encontrados: number;
}

export interface ExpedienteDetalle extends Omit<Expediente, "cuadernos"> {
  // Resto del «Reporte de expediente» del CEJ ("" o null si aún no se consultó)
  distrito: string;
  especialista: string; // especialista legal
  fecha_inicio: string | null; // AAAA-MM-DD
  proceso: string;
  observacion: string;
  especialidad: string;
  materia: string;
  fecha_conclusion: string | null; // AAAA-MM-DD
  ubicacion: string;
  motivo_conclusion: string;
  sumilla: string;
  cuadernos: Cuaderno[];
  consultas: Consulta[];
}

export interface PlazoEscritos {
  cantidad: number;
  unidad: "dias" | "meses";
}

export interface FiltrosExpedientes {
  q?: string;
  estado?: string;
  etiqueta?: string;
  soloNovedades?: boolean;
  sinEscritos?: PlazoEscritos | null; // sin escritos en este plazo (o ninguno); null = sin filtro
}

// Actualización en curso: el servidor consulta el CEJ y pide el CAPTCHA al abogado.
export type FaseActualizacion =
  | "inactiva"
  | "iniciando"
  | "esperando_extension" // la web le pasa el trabajo a la extensión, que abre el CEJ en este navegador
  | "consultando"
  | "esperando_captcha"
  | "esperando_identidad" // el CEJ pide el documento de quien consulta (no se guarda)
  | "bloqueado" // el CEJ pidió su verificación de seguridad: la completa una persona en la ventana
  | "pausa" // espera entre expedientes para no saturar el CEJ
  | "terminada"
  | "cancelada";

export type ResultadoConsulta = Consulta["resultado"];

export interface ResultadoActualizacion {
  expediente_id: number | null; // null: expediente nuevo cuya consulta no salió bien (no se guardó)
  codigo: string;
  nombre: string;
  resultado: ResultadoConsulta;
  detalle: string;
  novedades: number;
}

export interface EstadoActualizacion {
  fase: FaseActualizacion;
  total: number;
  hechos: number;
  fallidos: number;
  actual: string | null; // código del expediente en curso
  actual_nombre: string | null;
  captcha_img: string | null; // data URL de la imagen
  captcha_sugerencia?: string | null; // texto que propone el OCR del servidor; lo revisa y envía el abogado
  intento: number;
  mensaje: string;
  resultados: ResultadoActualizacion[];
  trabajo: TrabajoExtension | null; // lo que la extensión necesita para consultar el expediente en curso
  documentos?: DescargaDocumentos | null; // mientras se descargan los documentos de los actos del expediente en curso
}

export interface DescargaDocumentos {
  total: number; // los que se piden en esta consulta (solo los que faltan)
  actual: number; // n.º del que se está descargando
  guardados: number;
  pendientes: number; // los que no entraron por el límite por consulta: van en la próxima
}

export interface TrabajoExtension {
  id: string;
  token: string;
  api: string;
  cej_url: string;
  expediente_id: number;
  codigo_completo: string;
  codigo: Record<string, string>;
  parte: string;
  identidad?: DocumentoConsultante; // del perfil: la extensión lo completa sola si el CEJ lo pide
}

export interface DocumentoConsultante {
  tipo: string; // DNI, CE...
  numero: string;
  verificador?: string; // código de verificación del DNI
  emision?: string; // AAAA-MM-DD
  nacimiento?: string; // AAAA-MM-DD
}
