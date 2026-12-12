import type {
  Acto, Cuaderno, DocumentoConsultante, EdicionPerfil, EstadoActualizacion, Perfil, Expediente, ExpedienteDetalle, FiltrosExpedientes, Novedad, PlazoEscritos, Usuario,
} from "./types";

const ahora = Date.now();
const hace = (min: number) => new Date(ahora - min * 60_000).toISOString();

const usuario: Usuario = {
  id: 1, email: "abogada@ejemplo.pe", nombre: "Rosa Quispe Huamán",
  plan: "Individual", plan_vence: "2027-01-31", activo: true,
};

// Datos reales opcionales: `python web/scripts/generar_datos_reales.py` crea datos-reales.local.json
// (ignorado por git, contiene datos de terceros). Si existe, reemplaza al expediente 1 de ejemplo.
interface Real { codigo: string; organo: string; juez: string; estado: string; etapa: string; demandante: string; demandado: string;
  actos: Omit<Acto, "id" | "cuaderno_id" | "nuevo" | "tiene_documento" | "documento_nombre">[] }
const real: Real | undefined = Object.values(
  import.meta.glob<Real[]>("./datos-reales.local.json", { eager: true, import: "default" }),
)[0]?.[0];

const expedientes: Omit<Expediente, "cuadernos" | "parte_consulta" | "ultimo_escrito">[] = [
  { id: 1, codigo: "00376-2016-0-1706-JR-CO-08", organo: "8.º Juzgado Comercial de Lima", juez: "Salazar Ramos, Carmen",
    estado: "En trámite", etapa: "Ejecución", demandante: "Banco Andino S.A.", demandado: "Inversiones Pardo S.A.C.",
    alias: "Andino vs. Pardo", cliente: "Banco Andino", etiquetas: ["comercial", "ejecución"], urgente: true,
    ultima_consulta: hace(95), estado_sync: "ok", novedades_sin_leer: 0 },
  { id: 2, codigo: "01204-2022-0-1801-JR-LA-12", organo: "12.º Juzgado de Trabajo de Lima", juez: "Vega Linares, Julio",
    estado: "En trámite", etapa: "Postulatoria", demandante: "Mendoza Rojas, Luis", demandado: "Transportes Rímac S.A.",
    alias: "Mendoza — despido", cliente: "Luis Mendoza", etiquetas: ["laboral"], urgente: false,
    ultima_consulta: hace(96), estado_sync: "ok", novedades_sin_leer: 0 },
  { id: 3, codigo: "00587-2021-0-1801-JR-CI-03", organo: "3.º Juzgado Civil de Lima", juez: "Paredes Núñez, Ana",
    estado: "En trámite", etapa: "Probatoria", demandante: "Castro Díaz, Elena; Castro Díaz, Mario", demandado: "Inmobiliaria Sol S.A.",
    alias: "Castro — desalojo", cliente: "Familia Castro", etiquetas: ["civil", "desalojo"], urgente: false,
    ultima_consulta: hace(97), estado_sync: "ok", novedades_sin_leer: 0 },
  { id: 4, codigo: "02310-2023-0-0401-JR-FC-02", organo: "2.º Juzgado de Familia de Arequipa", juez: "Cornejo Málaga, Rita",
    estado: "En trámite", etapa: "Sentencia", demandante: "Flores Apaza, Julia", demandado: "Mamani Ccori, Hugo",
    alias: "Flores — alimentos", cliente: "Julia Flores", etiquetas: ["familia"], urgente: true,
    ultima_consulta: hace(97), estado_sync: "ok", novedades_sin_leer: 0 },
  { id: 5, codigo: "00915-2020-0-1801-JR-CI-21", organo: "21.º Juzgado Civil de Lima", juez: "Salinas Ortiz, Pedro",
    estado: "Archivado", etapa: "Archivo", demandante: "Constructora Meridian S.A.", demandado: "Municipalidad de Surco",
    alias: "Meridian — obra", cliente: "Meridian", etiquetas: ["civil"], urgente: false,
    ultima_consulta: hace(60 * 30), estado_sync: "ok", novedades_sin_leer: 0 },
  { id: 6, codigo: "03358-2024-0-1801-JR-PE-07", organo: "7.º Juzgado Penal de Lima", juez: "Bustamante Cruz, Iván",
    estado: "En trámite", etapa: "Investigación", demandante: "Ministerio Público", demandado: "Rojas Tello, Marco",
    alias: "Rojas — estafa", cliente: "Marco Rojas", etiquetas: ["penal"], urgente: false,
    ultima_consulta: hace(60 * 52), estado_sync: "requiere_revision", novedades_sin_leer: 0 },
  { id: 7, codigo: "00044-2025-0-2501-JR-CI-01", organo: "1.º Juzgado Civil de Pucallpa", juez: "Tuesta Vela, Rosario",
    estado: "En trámite", etapa: "Postulatoria", demandante: "Sánchez Ríos, Gladys", demandado: "Vásquez Paima, Hugo",
    alias: "Sánchez — división", cliente: "Gladys Sánchez", etiquetas: ["civil"], urgente: false,
    ultima_consulta: null, estado_sync: "en_cola", novedades_sin_leer: 0 },
  { id: 8, codigo: "01877-2019-0-1801-JR-CO-05", organo: "5.º Juzgado Comercial de Lima", juez: "Ayala Montes, Teresa",
    estado: "En trámite", etapa: "Ejecución", demandante: "Financiera Cumbre S.A.", demandado: "Textiles Aguirre E.I.R.L.",
    alias: "Cumbre — pagaré", cliente: "Financiera Cumbre", etiquetas: ["comercial"], urgente: false,
    ultima_consulta: hace(60 * 5), estado_sync: "error", novedades_sin_leer: 0 },
];

// Último escrito de cada expediente de ejemplo, en días atrás (null: ninguno o nunca consultado).
const diasAtras = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);
const escritoHace: Record<number, number | null> = { 1: 12, 2: 48, 3: 105, 4: 23, 5: 420, 6: 200, 7: null, 8: 75 };
const ultimoEscrito = (e: { id: number; ultima_consulta: string | null }) =>
  e.ultima_consulta && escritoHace[e.id] != null ? diasAtras(escritoHace[e.id]!) : null;

const sumillas = [
  "Se resuelve: téngase por cumplido el mandato; póngase en conocimiento de las partes.",
  "Se corre traslado del escrito de la parte demandada por el plazo de ley.",
  "Se tiene por presentado el escrito; agréguese a los autos.",
  "Se señala fecha para la audiencia única; notifíquese a las partes.",
  "Se declara consentida la resolución anterior; cúmplase con lo ejecutoriado.",
  "Se requiere el pago de la suma liquidada bajo apercibimiento de embargo.",
];
const tiposActo = ["AUTO", "DECRETO", "AUTO FINAL", "RESOLUCIÓN"];
const numerales = ["UNO", "DOS", "TRES", "CUATRO", "CINCO", "SEIS", "SIETE", "OCHO", "NUEVE", "DIEZ", "ONCE", "DOCE"];

// Cuadernos de cada expediente (el 7 aún no se consulta: sin cuadernos). id del cuaderno = expediente * 10 + orden.
const nombresCuadernos: Record<number, string[]> = {
  1: ["Principal", "Cautelar", "Apelación"], 2: ["Principal"], 3: ["Principal", "Cautelar"], 4: ["Principal", "Incidente"],
  5: ["Principal"], 6: ["Principal", "Incidente"], 8: ["Principal"],
};
const actosPorCuaderno = (cid: number) => (cid % 10 === 1 ? 12 + Math.floor(cid / 10) : 2 + (cid % 3));

function cuadernosDe(e: Omit<Expediente, "cuadernos" | "parte_consulta">): Cuaderno[] {
  return (nombresCuadernos[e.id] ?? []).map((nombre, i) => {
    const id = e.id * 10 + i + 1;
    const partes = e.codigo.split("-");
    partes[2] = String(i);
    return {
      id, expediente_id: e.id, codigo: partes.join("-"), nombre, orden: i + 1,
      actos: id === 11 && real ? real.actos.length : actosPorCuaderno(id),
      actos_nuevos: i === 0 ? nuevosDe(e.id) : 0, nuevo: false,
      ultimo_movimiento: new Date(2026, 3, 30 - i * 9).toISOString().slice(0, 10),
    };
  });
}

function actosDe(id: number, n: number, nuevos: number): Acto[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(2026, 3, 30 - i * 17);
    const escrito = i % 2 === 1;
    return {
      id: id * 1000 + i, cuaderno_id: id, numero: i + 1,
      fecha_resolucion: escrito ? null : d.toISOString().slice(0, 10),
      resolucion: numerales[(n - i - 1) % numerales.length],
      acto: escrito ? "ESCRITO" : tiposActo[i % tiposActo.length],
      tipo_notificacion: escrito ? "" : "Pta. Cédula Not.",
      fojas: escrito ? "" : String(2 + (i % 5)),
      proveido: escrito ? d.toISOString().slice(0, 10) : "",
      sumilla: sumillas[i % sumillas.length],
      nuevo: i < nuevos,
      tiene_documento: !escrito,
      documento_nombre: escrito ? null : `Resolución ${numerales[(n - i - 1) % numerales.length]}.pdf`,
    };
  });
}

if (real) {
  Object.assign(expedientes[0], {
    codigo: real.codigo, organo: real.organo, juez: real.juez, estado: real.estado, etapa: real.etapa,
    demandante: real.demandante, demandado: real.demandado, alias: "Ejecución de garantías", cliente: real.demandante,
  });
}

let novedades: Novedad[] = [
  { id: 1, expediente_id: 1, tipo: "acto_nuevo", acto_id: 11000, cuaderno_id: 11, detalle: "Nuevo acto: AUTO, resolución CINCUENTA Y CUATRO", leida: false, creada_en: hace(95) },
  { id: 2, expediente_id: 1, tipo: "cambio_juez", acto_id: null, cuaderno_id: null, detalle: `Juez: de «Rivas León, Marta» a «${real?.juez ?? "Salazar Ramos, Carmen"}»`, leida: false, creada_en: hace(95) },
  { id: 3, expediente_id: 2, tipo: "acto_nuevo", acto_id: 21000, cuaderno_id: 21, detalle: "Nuevo acto: DECRETO, resolución SIETE", leida: false, creada_en: hace(96) },
  { id: 4, expediente_id: 4, tipo: "cambio_etapa", acto_id: null, cuaderno_id: null, detalle: "Etapa: de «Probatoria» a «Sentencia»", leida: false, creada_en: hace(97) },
  { id: 5, expediente_id: 3, tipo: "acto_nuevo", acto_id: 31000, cuaderno_id: 31, detalle: "Nuevo acto: AUTO, resolución NUEVE", leida: true, creada_en: hace(60 * 26) },
];

const pausa = (ms = 350) => new Promise((r) => setTimeout(r, import.meta.env.VITE_AUTOLOGIN ? 0 : ms));
const copia = <T,>(x: T): T => structuredClone(x);

// Mismo orden que el backend: con novedades sin leer, urgentes, consultados más recientemente.
const ordenLista = (a: Expediente, b: Expediente) =>
  Number(b.novedades_sin_leer > 0) - Number(a.novedades_sin_leer > 0) || Number(b.urgente) - Number(a.urgente) ||
  (b.ultima_consulta ?? "9").localeCompare(a.ultima_consulta ?? "9") || a.id - b.id;

const nuevosDe = (id: number) => novedades.filter((x) => x.expediente_id === id && x.tipo === "acto_nuevo" && !x.leida).length;

function conConteo(): Expediente[] {
  return expedientes.map((e) => ({
    ...e, novedades_sin_leer: novedades.filter((n) => n.expediente_id === e.id && !n.leida).length,
    cuadernos: nombresCuadernos[e.id]?.length ?? 0,
    parte_consulta: partes[e.id] ?? e.demandante.split(/[;,]/)[0],
    ultimo_escrito: ultimoEscrito(e),
  }));
}

const limiteEscritos = (p: PlazoEscritos) => {
  const d = new Date();
  if (p.unidad === "dias") d.setDate(d.getDate() - p.cantidad); else d.setMonth(d.getMonth() - p.cantidad);
  return d.toISOString().slice(0, 10);
};

function captchaFalso(): string {
  const alfabeto = "abcdefghkmnprstuwxyz23456789";
  const t = Array.from({ length: 5 }, () => alfabeto[Math.floor(Math.random() * alfabeto.length)]).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="56"><rect width="180" height="56" fill="#ece8e0"/><path d="M0 30 Q45 5 90 30 T180 28" stroke="#8a8478" fill="none"/><text x="18" y="38" font-family="monospace" font-size="28" letter-spacing="6" fill="#3a362f">${t}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

const partes: Record<number, string> = {};
const perfil: Perfil = {
  ...usuario, tipo_documento: null, numero_documento: null, codigo_verificacion: null, fecha_emision: null, fecha_nacimiento: null,
};
const inactiva: EstadoActualizacion = {
  fase: "inactiva", total: 0, hechos: 0, fallidos: 0, actual: null, actual_nombre: null, captcha_img: null, intento: 1,
  mensaje: "", resultados: [], trabajo: null,
};
let act: EstadoActualizacion = { ...inactiva };
let cola: { id: number; codigo: string; nombre: string }[] = [];

export const mock = {
  async sesion(): Promise<Usuario | null> {
    await pausa(150);
    return sessionStorage.getItem("cej-mock-sesion") || import.meta.env.VITE_AUTOLOGIN ? copia(usuario) : null; // VITE_AUTOLOGIN: solo para capturas
  },
  async login(email: string, clave: string): Promise<Usuario> {
    await pausa();
    if (!email.includes("@") || clave.length < 4) throw new Error("Correo o contraseña incorrectos.");
    sessionStorage.setItem("cej-mock-sesion", "1");
    return copia({ ...usuario, email });
  },
  async logout() { await pausa(100); sessionStorage.removeItem("cej-mock-sesion"); },

  async perfil(): Promise<Perfil> { await pausa(150); return copia(perfil); },
  async editarPerfil(c: EdicionPerfil): Promise<Perfil> { await pausa(200); Object.assign(perfil, c); usuario.nombre = perfil.nombre; return copia(perfil); },
  async cambiarClave(_actual: string, nueva: string) { await pausa(200); if (nueva.length < 8) throw new Error("La contraseña nueva debe tener al menos 8 caracteres."); },

  async expedientes(f: FiltrosExpedientes = {}): Promise<Expediente[]> {
    await pausa();
    const q = f.q?.trim().toLowerCase();
    return copia(conConteo().sort(ordenLista).filter((e) =>
      (!q || [e.codigo, e.alias, e.cliente, e.organo, e.demandante, e.demandado].some((c) => c.toLowerCase().includes(q))) &&
      (!f.estado || e.estado === f.estado) &&
      (!f.etiqueta || e.etiquetas.includes(f.etiqueta)) &&
      (!f.soloNovedades || e.novedades_sin_leer > 0) &&
      (!f.sinEscritos?.cantidad || (!!e.ultima_consulta && (!e.ultimo_escrito || e.ultimo_escrito < limiteEscritos(f.sinEscritos)))))
      .sort((a, b) => (f.sinEscritos?.cantidad ? (a.ultimo_escrito ?? "").localeCompare(b.ultimo_escrito ?? "") : 0)));
  },
  async expediente(id: number): Promise<ExpedienteDetalle> {
    await pausa();
    const e = conConteo().find((x) => x.id === id);
    if (!e) throw new Error("No encontramos ese expediente.");
    const cuadernos = cuadernosDe(e);
    const n = cuadernos.reduce((t, c) => t + c.actos, 0);
    return copia({
      ...e, cuadernos,
      distrito: "Lima", especialista: "Gómez Ríos, Patricia", fecha_inicio: "2016-05-04", proceso: "Ejecución de garantía",
      observacion: "29 fs. original, 04 juegos de copias", especialidad: "Comercial", materia: "Ejecución de garantías",
      fecha_conclusion: null, ubicacion: "Pool asist. judicial", motivo_conclusion: "", sumilla: "Demanda de ejecución de garantías reales",
      consultas: e.ultima_consulta ? [
        { id: 1, inicio: e.ultima_consulta, resultado: "ok", cuadernos_leidos: cuadernos.length, actos_encontrados: n },
        { id: 2, inicio: hace(60 * 24 + 95), resultado: "captcha_fallido", cuadernos_leidos: 0, actos_encontrados: 0 },
        { id: 3, inicio: hace(60 * 24 + 93), resultado: "ok", cuadernos_leidos: cuadernos.length, actos_encontrados: n - 1 },
      ] : [],
    });
  },
  async actosCuaderno(cuadernoId: number): Promise<Acto[]> {
    await pausa();
    const eid = Math.floor(cuadernoId / 10);
    const e = expedientes.find((x) => x.id === eid);
    if (!e || !nombresCuadernos[eid] || cuadernoId % 10 > nombresCuadernos[eid].length) throw new Error("No encontramos ese cuaderno.");
    const nuevos = cuadernoId % 10 === 1 ? nuevosDe(eid) : 0;
    if (cuadernoId === 11 && real) return copia(real.actos.map((a, i): Acto => ({ ...a, id: 11000 + i, cuaderno_id: 11, nuevo: i < nuevos,
      tiene_documento: a.acto !== "ESCRITO", documento_nombre: a.acto !== "ESCRITO" ? `${a.acto} ${a.resolucion}.pdf` : null })));
    return copia(actosDe(cuadernoId, actosPorCuaderno(cuadernoId), nuevos));
  },
  // Sin backend: un PDF mínimo para que el botón descargue algo.
  urlDocumento(_a: Acto): string {
    return "data:application/pdf;base64," + btoa("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  },
  async editar(id: number, c: Partial<Pick<Expediente, "alias" | "cliente" | "etiquetas" | "urgente" | "parte_consulta">>) {
    await pausa(200);
    const { parte_consulta, ...resto } = c;
    const e = expedientes.find((x) => x.id === id);
    if (e) Object.assign(e, resto);
    if (parte_consulta !== undefined) partes[id] = parte_consulta;
  },
  async borrar(id: number) {
    await pausa(200);
    const i = expedientes.findIndex((x) => x.id === id);
    if (i >= 0) expedientes.splice(i, 1);
    novedades = novedades.filter((n) => n.expediente_id !== id);
  },
  async agregar(codigo: string, parte: string, cliente = ""): Promise<EstadoActualizacion> {
    await pausa();
    if (expedientes.some((x) => x.codigo === codigo)) throw new Error("Ya sigues un expediente con ese código.");
    const e: Omit<Expediente, "cuadernos" | "parte_consulta" | "ultimo_escrito"> = {
      id: Math.max(0, ...expedientes.map((x) => x.id)) + 1, codigo, organo: "Por consultar", juez: "—",
      estado: "—", etapa: "—", demandante: "—", demandado: "—", alias: "", cliente, etiquetas: [],
      urgente: false, ultima_consulta: null, estado_sync: "en_cola", novedades_sin_leer: 0,
    };
    expedientes.unshift(e);
    partes[e.id] = parte;
    return this.iniciarActualizacion([e.id]);
  },

  async novedades(soloSinLeer = false): Promise<Novedad[]> {
    await pausa();
    return copia(novedades.filter((n) => !soloSinLeer || !n.leida).sort((a, b) => b.creada_en.localeCompare(a.creada_en)));
  },
  async marcarLeidas(ids: number[]) {
    await pausa(150);
    novedades = novedades.map((n) => (ids.includes(n.id) ? { ...n, leida: true } : n));
  },

  // Actualización simulada: un CAPTCHA falso por expediente; los datos no cambian.
  async iniciarActualizacion(ids?: number[]): Promise<EstadoActualizacion> {
    await pausa(200);
    const lista = ids?.length ? expedientes.filter((e) => ids.includes(e.id)) : expedientes.filter((e) => e.estado !== "Archivado");
    cola = lista.map((e) => ({ id: e.id, codigo: e.codigo, nombre: e.alias || e.codigo }));
    act = { ...inactiva, resultados: [], total: cola.length };
    siguiente();
    return copia(act);
  },
  async estadoActualizacion(): Promise<EstadoActualizacion> { await pausa(120); return copia(act); },
  async enviarCaptcha(texto: string) {
    await pausa(700);
    if (texto.trim().toLowerCase() === "xxxxx") { // simula CAPTCHA incorrecto
      act.intento += 1; act.captcha_img = captchaFalso(); act.mensaje = "El CAPTCHA no coincidió. Prueba con esta nueva imagen."; return;
    }
    const e = cola.shift()!;
    act.hechos += 1;
    act.resultados.push({ expediente_id: e.id, codigo: e.codigo, nombre: e.nombre, resultado: "ok", detalle: "Simulado: sin cambios.", novedades: 0 });
    siguiente();
  },
  async enviarIdentidad(_d: DocumentoConsultante) { await pausa(200); },
  async cancelarActualizacion() { await pausa(100); act = { ...act, fase: "cancelada", captcha_img: null, actual: null, mensaje: "Actualización cancelada." }; cola = []; },
};

function siguiente() {
  const e = cola[0];
  if (!e) { act = { ...act, fase: "terminada", actual: null, actual_nombre: null, captcha_img: null, mensaje: "" }; return; }
  act = { ...act, fase: "esperando_captcha", actual: e.codigo, actual_nombre: e.nombre, captcha_img: captchaFalso(), intento: 1, mensaje: "" };
}
