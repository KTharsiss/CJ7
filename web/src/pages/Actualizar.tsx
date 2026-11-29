import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { EstadoActualizacion } from "../api/types";
import ActualizarTodos from "../components/ActualizarTodos";

// El servidor consulta el CEJ; la web solo muestra la imagen del CAPTCHA y envía lo que escribe el abogado.
// Hoy se consulta por polling; el contrato prevé Server-Sent Events (GET /eventos).
export default function Actualizar() {
  const [est, setEst] = useState<EstadoActualizacion | null>(null);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const imgActual = useRef<string | null>(null);

  useEffect(() => {
    let vivo = true;
    const leer = async () => { const s = await api.estadoActualizacion(); if (vivo) setEst(s); };
    leer();
    const t = setInterval(leer, 1500);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  // Cada imagen nueva devuelve el foco al campo para encadenar CAPTCHAs sin usar el mouse.
  useEffect(() => {
    if (est?.captcha_img && est.captcha_img !== imgActual.current) {
      imgActual.current = est.captcha_img;
      setTexto("");
      campo.current?.focus();
    }
  }, [est?.captcha_img]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!texto.trim() || enviando) return;
    setEnviando(true);
    await api.enviarCaptcha(texto);
    setEst(await api.estadoActualizacion());
    setEnviando(false);
  }

  if (!est) return <h1>Actualizar</h1>;

  const pct = est.total ? Math.round((est.hechos / est.total) * 100) : 0;

  return (
    <div className="act">
      <header className="cab"><div><h1>Actualizar ahora</h1>
        <p>El CEJ pide un CAPTCHA por cada expediente. Escríbelo y seguimos con el siguiente.</p></div></header>

      <div className="aviso">Por ahora la consulta al CEJ es <strong>simulada</strong>: puedes probar el flujo del CAPTCHA, pero los datos de tus expedientes no cambian.</div>

      {est.fase === "inactiva" && (
        <div className="panel">
          <h2>Consultar todos tus expedientes</h2>
          <p className="muted" style={{ margin: "0.35rem 0 1rem" }}>Se consultan los expedientes en trámite, uno a la vez y con pausas, para respetar al CEJ.</p>
          <ActualizarTodos>Empezar</ActualizarTodos>
        </div>
      )}

      {est.fase === "esperando_captcha" && (
        <div className="panel">
          <p className="ayuda" id="prog-txt">{est.hechos} de {est.total} consultados</p>
          <div className="progreso" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-describedby="prog-txt"><i style={{ width: `${pct}%` }} /></div>
          <p style={{ margin: "1rem 0 0.75rem" }}>Expediente <span className="mono">{est.actual}</span></p>
          {est.captcha_img && <img className="captcha-img" src={est.captcha_img} alt="Imagen del CAPTCHA del CEJ" />}
          <form onSubmit={enviar} style={{ marginTop: "0.9rem" }}>
            {est.intento > 1 && <div className="error-txt" role="alert" style={{ marginBottom: "0.5rem" }}>El CAPTCHA no coincidió. Prueba con esta nueva imagen.</div>}
            <label htmlFor="cap" className="sr-only">Texto de la imagen</label>
            <div className="captcha-fila">
              <input id="cap" ref={campo} className="input" value={texto} onChange={(e) => setTexto(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={8} autoFocus />
              <button className="btn btn-primary" disabled={!texto.trim() || enviando}>{enviando ? "Enviando…" : "Enviar"}</button>
            </div>
          </form>
          <p style={{ marginTop: "1rem" }}><button className="btn btn-ghost btn-sm" onClick={async () => { await api.cancelarActualizacion(); setEst(await api.estadoActualizacion()); }}>Cancelar actualización</button></p>
        </div>
      )}

      {est.fase === "terminada" && (
        <div className="panel">
          <h2>Listo: {est.hechos} expedientes consultados</h2>
          <p className="muted" style={{ margin: "0.35rem 0 1rem" }}>Revisa qué cambió.</p>
          <Link className="btn btn-primary" to="/novedades">Ver novedades</Link>
        </div>
      )}
    </div>
  );
}
