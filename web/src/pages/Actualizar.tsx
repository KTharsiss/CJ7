import { Loader2, PlugZap, ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, modoMock } from "../api/client";
import type { DescargaDocumentos, DocumentoConsultante, EstadoActualizacion, ResultadoConsulta, TrabajoExtension } from "../api/types";
import ActualizarTodos from "../components/ActualizarTodos";
import FormDocumento from "../components/FormDocumento";
import { enviarAExtension, versionExtension } from "../lib/extension";
import { documentoDePerfil, perfilDeDocumento } from "../lib/identidad";

const resultadoTxt: Record<ResultadoConsulta, string> = {
  ok: "Consultado", captcha_fallido: "CAPTCHA incorrecto", bloqueado: "Bloqueado por el CEJ",
  sin_resultados: "Sin resultados", error_parser: "No se pudo leer",
};

// El servidor consulta el CEJ y su OCR envía el CAPTCHA solo; si no lo lee, la web muestra la imagen y envía lo
// que escribe el abogado.
// Se consulta el estado cada 1,5 s (el contrato prevé Server-Sent Events más adelante).
export default function Actualizar() {
  const [est, setEst] = useState<EstadoActualizacion | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    const leer = async () => {
      try { const s = await api.estadoActualizacion(); if (vivo) { setEst(s); setError(null); } }
      catch (e) { if (vivo) setError((e as Error).message); }
    };
    leer();
    const t = setInterval(leer, 1500);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  // ¿Está la extensión en este navegador? Se mira la marca que deja bridge.js y, por si llegó tarde, se le
  // pregunta directamente (ping). Mientras se comprueba (null) no se muestra el aviso de instalarla.
  const [hayExtension, setHayExtension] = useState<boolean | null>(() => (versionExtension() ? true : null));
  // El service worker de la extensión (MV3) se duerme y puede tardar en despertar: un ping lento no es
  // «no instalada». Solo se avisa tras varios intentos seguidos sin respuesta, y una vez detectada
  // la extensión el aviso no vuelve a salir.
  useEffect(() => {
    if (modoMock) return;
    let vivo = true;
    let fallos = 0;
    let detectada = !!versionExtension();
    const probar = () => {
      if (versionExtension()) { detectada = true; fallos = 0; setHayExtension(true); return; }
      enviarAExtension("ping", undefined, 4000)
        .then(() => { detectada = true; fallos = 0; if (vivo) setHayExtension(true); })
        .catch(() => { fallos += 1; if (vivo && !detectada && fallos >= 3) setHayExtension(false); });
    };
    probar();
    const t = setInterval(probar, 2000);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  // Cada expediente en curso se le pasa una sola vez a la extensión, que abre el CEJ en este navegador.
  // El trabajo ya trae el documento del perfil (si está completo): la extensión lo usa si el CEJ lo pide.
  const abierto = useRef<string | null>(null);
  useEffect(() => {
    const t = est?.trabajo;
    if (modoMock || !t || est?.fase !== "esperando_extension" || abierto.current === t.id || !hayExtension) return;
    abierto.current = t.id;
    enviarAExtension("abrir", t).catch((e: Error) => { abierto.current = null; setError(e.message); });
  }, [est?.trabajo?.id, est?.fase, hayExtension]);

  const refrescar = async () => setEst(await api.estadoActualizacion());
  async function cancelar() {
    if (!modoMock) enviarAExtension("cancelar").catch(() => {});
    await api.cancelarActualizacion();
    await refrescar();
  }

  if (!est) return <h1>Actualizar</h1>;
  const pct = est.total ? Math.round((est.hechos / est.total) * 100) : 0;
  const enCurso = !["inactiva", "terminada", "cancelada"].includes(est.fase);

  return (
    <div className="act">
      <header className="cab"><div><h1>Actualizar expedientes</h1>
        <p>Consultamos el CEJ por ti y resolvemos el CAPTCHA automáticamente. Solo te lo pediremos si no logramos leerlo.</p></div></header>

      {modoMock && <div className="aviso">Modo de prueba: la consulta al CEJ es simulada y los datos no cambian.</div>}
      {error && <div className="aviso aviso-error" role="alert">{error}</div>}

      {(est.fase === "inactiva" || ((est.fase === "terminada" || est.fase === "cancelada") && est.total === 0)) && (
        <div className="panel">
          <h2>Consultar todos tus expedientes</h2>
          <p className="muted" style={{ margin: "0.35rem 0 1rem" }}>Se consultan los expedientes en trámite, uno a la vez y con pausas, para respetar al CEJ.</p>
          {est.mensaje && <div className="aviso aviso-error">{est.mensaje}</div>}
          <ActualizarTodos>Empezar</ActualizarTodos>
        </div>
      )}

      {enCurso && (
        <div className="panel">
          <p className="ayuda" id="prog-txt">{est.hechos} de {est.total} consultados{est.fallidos ? ` · ${est.fallidos} con problemas` : ""}</p>
          <div className="progreso" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-describedby="prog-txt"><i style={{ width: `${pct}%` }} /></div>
          {est.actual && (
            <p style={{ margin: "1rem 0 0.75rem" }}>
              <strong>{est.actual_nombre}</strong>{est.actual_nombre !== est.actual && <> · <span className="codigo">{est.actual}</span></>}
            </p>
          )}

          {est.fase === "esperando_captcha" && <FormCaptcha est={est} onEnviado={refrescar} />}
          {est.fase === "esperando_identidad" && <FormIdentidad mensaje={est.mensaje} trabajo={est.trabajo} onEnviado={refrescar} />}
          {est.fase === "esperando_extension" && !modoMock && hayExtension === false && <InstalarExtension />}
          {est.fase === "bloqueado" && (
            <div className="aviso aviso-alerta" role="alert"><ShieldAlert aria-hidden="true" /><span>{est.mensaje}</span></div>
          )}
          {(["iniciando", "consultando", "pausa"].includes(est.fase) || (est.fase === "esperando_extension" && (hayExtension !== false || modoMock))) && (
            <p className="trabajando" role="status"><Loader2 aria-hidden="true" className="girar" />{est.mensaje || "Trabajando…"}</p>
          )}
          {est.fase === "consultando" && est.documentos && <Descargas d={est.documentos} />}

          <p style={{ marginTop: "1rem" }}><button className="btn btn-ghost btn-sm" onClick={cancelar}>Cancelar actualización</button></p>
        </div>
      )}

      {(est.fase === "terminada" || est.fase === "cancelada") && est.total > 0 && (
        <div className="panel">
          <h2>{est.fase === "cancelada" ? "Actualización cancelada" : "Actualización terminada"}</h2>
          <p className="muted" style={{ margin: "0.35rem 0 0.9rem" }}>
            {est.hechos} de {est.total} consultados{est.fallidos ? `, ${est.fallidos} con problemas` : ""}.
            {est.mensaje && est.fase === "terminada" ? ` ${est.mensaje}` : ""}
          </p>
          {est.resultados.length > 0 && (
            <ul className="resumen">
              {est.resultados.map((r) => (
                <li key={r.codigo}>
                  <span className={`tag ${r.resultado === "ok" ? "tag-ok" : "tag-error"}`}>{resultadoTxt[r.resultado]}</span>
                  <span className="resumen-c">
                    {r.expediente_id != null
                      ? <Link to={`/expedientes/${r.expediente_id}`}>{r.nombre}</Link>
                      : <span>{r.nombre} <span className="muted">(no se agregó)</span></span>}
                    <span className="muted">{r.detalle}</span>
                  </span>
                  {r.novedades > 0 && <span className="tag tag-nuevo">{r.novedades} {r.novedades === 1 ? "novedad" : "novedades"}</span>}
                </li>
              ))}
            </ul>
          )}
          <div className="editar-acc" style={{ marginTop: "1rem" }}>
            <Link className="btn btn-primary" to="/novedades">Ver novedades</Link>
            <Link className="btn" to="/expedientes">Mis expedientes</Link>
          </div>
        </div>
      )}
    </div>
  );
}

function FormCaptcha({ est, onEnviado }: { est: EstadoActualizacion; onEnviado: () => Promise<void> }) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);

  const editado = useRef(false); // el abogado ya tocó el campo para esta imagen
  const sugerencia = est.captcha_sugerencia ?? "";

  // Cada imagen nueva vacía el campo y le devuelve el foco, para encadenar CAPTCHAs sin usar el mouse.
  useEffect(() => { setTexto(""); editado.current = false; setEnviando(false); campo.current?.focus(); }, [est.captcha_img]);

  // El OCR del servidor propone el texto un instante después de la imagen: se pone en el campo, seleccionado
  // para sobrescribirlo de un tecleo, salvo que el abogado ya haya empezado a escribir. Lo envía él.
  useEffect(() => {
    if (!sugerencia || editado.current) return;
    setTexto(sugerencia);
    requestAnimationFrame(() => campo.current?.select());
  }, [sugerencia, est.captcha_img]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!texto.trim() || enviando) return;
    setEnviando(true);
    setError(null);
    try { await api.enviarCaptcha(texto); await onEnviado(); }
    catch (er) { setError((er as Error).message); setEnviando(false); }
  }

  return (
    <>
      {est.captcha_img && (
        <>
          <img className="captcha-img" src={est.captcha_img} alt="Imagen del CAPTCHA del CEJ" />
          <a className="captcha-descargar" href={est.captcha_img}
             download={`captcha-${est.actual ?? "cej"}-intento${est.intento}.png`} tabIndex={-1}>
            Descargar imagen
          </a>
        </>
      )}
      <form onSubmit={enviar} style={{ marginTop: "0.9rem" }}>
        {(est.intento > 1 || est.mensaje) && <div className="error-txt" role="alert" style={{ marginBottom: "0.5rem" }}>{est.mensaje || "El CAPTCHA no coincidió. Prueba con esta nueva imagen."}</div>}
        {error && <div className="error-txt" role="alert" style={{ marginBottom: "0.5rem" }}>{error}</div>}
        <label htmlFor="cap" className="sr-only">Texto de la imagen</label>
        <div className="captcha-fila">
          <input id="cap" ref={campo} className="input" value={texto} onChange={(e) => { editado.current = true; setTexto(e.target.value); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={8} autoFocus />
          <button className="btn btn-primary" disabled={!texto.trim() || enviando}>{enviando ? "Enviando…" : "Enviar"}</button>
        </div>
        {sugerencia && texto === sugerencia && (
          <p className="captcha-nota">Texto sugerido automáticamente. Compáralo con la imagen antes de enviar.</p>
        )}
      </form>
    </>
  );
}

// Documentos de los actos del expediente en curso: solo se piden los que faltan, así que en las
// siguientes consultas esta parte suele no aparecer o ser corta.
function Descargas({ d }: { d: DescargaDocumentos }) {
  const pct = d.total ? Math.round((Math.max(d.actual - 1, 0) / d.total) * 100) : 0;
  return (
    <div className="descargas">
      <p className="ayuda" id="docs-txt">
        Documentos de los actos: {Math.min(d.actual || 1, d.total)} de {d.total}
        {d.guardados ? `, ${d.guardados} guardados` : ""}. Solo se descargan los que aún no tienes.
        {d.pendientes > 0 && ` Otros ${d.pendientes} quedan para la próxima consulta.`}
      </p>
      <div className="progreso progreso-fino" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
        aria-describedby="docs-txt"><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function InstalarExtension() {
  return (
    <div className="aviso aviso-alerta" role="alert">
      <PlugZap aria-hidden="true" />
      <div>
        <strong>Este navegador no tiene la extensión «Seguimiento CEJ».</strong>
        <p style={{ margin: "0.35rem 0" }}>
          Abre la app con el acceso directo <strong>«Seguimiento CEJ»</strong> del escritorio, que ya la trae, y pulsa
          ahí «Actualizar expediente». La consulta que está esperando aquí se puede cancelar.
        </p>
        <p style={{ margin: "0.35rem 0" }}>
          ¿Ya estás en esa ventana (arriba dice «Chrome for Testing»)? Recarga la página:{" "}
          <button className="btn btn-sm" onClick={() => window.location.reload()}>Recargar la página</button>
        </p>
        <p style={{ margin: "0.35rem 0" }}>O instálala en este navegador (una vez):</p>
        <ol style={{ margin: "0 0 0.35rem", paddingLeft: "1.2rem" }}>
          <li>Abre <span className="mono">edge://extensions</span> (o <span className="mono">chrome://extensions</span>).</li>
          <li>Activa el <strong>Modo de desarrollador</strong>.</li>
          <li>Pulsa <strong>Cargar desempaquetada</strong> y elige la carpeta <span className="mono">extension</span> del proyecto.</li>
          <li>Recarga esta página. La consulta sigue esperando.</li>
        </ol>
      </div>
    </div>
  );
}

function FormIdentidad({ mensaje, trabajo, onEnviado }: {
  mensaje: string; trabajo: TrabajoExtension | null; onEnviado: () => Promise<void>;
}) {
  const [inicial, setInicial] = useState<DocumentoConsultante | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.perfil().then((p) => setInicial(documentoDePerfil(p))).catch(() => setInicial(null)); }, []);

  async function enviar(doc: DocumentoConsultante, guardar: boolean) {
    setError(null);
    if (guardar) {
      try { await api.editarPerfil(perfilDeDocumento(doc)); }
      catch (e) { setError((e as Error).message); return; }
    }
    if (!modoMock && trabajo) await enviarAExtension("identidad", { id: trabajo.id, identidad: doc });
    await api.enviarIdentidad(doc);
    await onEnviado();
  }
  if (inicial === undefined) return <p className="trabajando"><Loader2 aria-hidden="true" className="girar" />Cargando tus datos…</p>;
  return (
    <div className="doc-caja">
      <p style={{ marginBottom: "0.75rem" }}>{mensaje}</p>
      <FormDocumento inicial={inicial} textoBoton="Validar" conRecordar error={error} onEnviar={enviar} />
      <p className="ayuda" style={{ marginTop: "0.6rem" }}>
        Si lo guardas en tu perfil, la próxima vez se completa solo. Puedes cambiarlo en Configuración → Mis datos.
      </p>
    </div>
  );
}
