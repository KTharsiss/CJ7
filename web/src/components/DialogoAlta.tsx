import { useState, type FormEvent } from "react";
import { api } from "../api/client";
import { CODIGO_CEJ } from "../lib/format";
import Dialogo from "./Dialogo";

// Agregar un expediente: el código y el cliente son obligatorios.
export default function DialogoAlta({ abierto, onCerrar, onListo }: { abierto: boolean; onCerrar: () => void; onListo: () => void }) {
  const [codigo, setCodigo] = useState("");
  const [cliente, setCliente] = useState("");
  const [errores, setErrores] = useState<{ codigo?: string; cliente?: string; general?: string }>({});
  const [enviando, setEnviando] = useState(false);

  function limpiar() { setCodigo(""); setCliente(""); setErrores({}); }
  function cerrar() { limpiar(); onCerrar(); }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const c = codigo.trim().toUpperCase();
    const cli = cliente.trim();
    const err: typeof errores = {};
    if (!c) err.codigo = "Escribe el código del expediente.";
    else if (!CODIGO_CEJ.test(c)) err.codigo = "El código debe tener 7 partes, por ejemplo 00376-2016-0-1706-JR-CO-08.";
    if (!cli) err.cliente = "Escribe el nombre del cliente.";
    setErrores(err);
    if (err.codigo || err.cliente) return;
    setEnviando(true);
    try { await api.agregar(c, cli); limpiar(); onListo(); }
    catch (ex) { setErrores({ general: (ex as Error).message }); }
    finally { setEnviando(false); }
  }

  return (
    <Dialogo abierto={abierto} titulo="Agregar expediente" onCerrar={cerrar} bloqueado={enviando}>
      <form onSubmit={enviar} noValidate className="form-modal">
        <div className="campo">
          <label htmlFor="alta-codigo">Código del expediente</label>
          <input id="alta-codigo" className="input mono" value={codigo} onChange={(e) => setCodigo(e.target.value)}
            placeholder="00376-2016-0-1706-JR-CO-08" required aria-required="true" aria-invalid={!!errores.codigo}
            aria-describedby="alta-codigo-ayuda" autoFocus />
          <span id="alta-codigo-ayuda" className={errores.codigo ? "error-txt" : "ayuda"}>{errores.codigo ?? "Tal como aparece en el CEJ."}</span>
        </div>
        <div className="campo">
          <label htmlFor="alta-cliente">Cliente</label>
          <input id="alta-cliente" className="input" value={cliente} onChange={(e) => setCliente(e.target.value)}
            required aria-required="true" aria-invalid={!!errores.cliente} aria-describedby={errores.cliente ? "alta-cliente-err" : undefined} />
          {errores.cliente && <span id="alta-cliente-err" className="error-txt">{errores.cliente}</span>}
        </div>
        {errores.general && <div className="aviso aviso-error" role="alert">{errores.general}</div>}
        <div className="modal-acc">
          <button type="button" className="btn" onClick={cerrar} disabled={enviando}>Cancelar</button>
          <button className="btn btn-primary" disabled={enviando}>{enviando ? "Agregando…" : "Agregar"}</button>
        </div>
      </form>
    </Dialogo>
  );
}
