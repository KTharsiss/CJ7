import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { CODIGO_CEJ } from "../lib/format";
import Dialogo from "./Dialogo";

type Errores = { codigo?: string; parte?: string; general?: string };

// Agregar un expediente: código y parte son obligatorios. El cliente queda vacío.
// Al agregarlo se consulta en el CEJ enseguida (pide el CAPTCHA en /actualizar).
export default function DialogoAlta({ abierto, onCerrar, onListo }: { abierto: boolean; onCerrar: () => void; onListo: () => void }) {
  const nav = useNavigate();
  const [codigo, setCodigo] = useState("");
  const [parte, setParte] = useState("");
  const [errores, setErrores] = useState<Errores>({});
  const [enviando, setEnviando] = useState(false);

  function limpiar() { setCodigo(""); setParte(""); setErrores({}); }
  function cerrar() { limpiar(); onCerrar(); }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const c = codigo.trim().toUpperCase();
    const err: Errores = {};
    if (!c) err.codigo = "Escribe el código del expediente.";
    else if (!CODIGO_CEJ.test(c)) err.codigo = "El código debe tener 7 partes, por ejemplo 00376-2016-0-1706-JR-CO-08.";
    if (parte.trim().length < 2) err.parte = "El CEJ lo pide para consultar: el apellido o la razón social de una de las partes.";
    setErrores(err);
    if (err.codigo || err.parte) return;
    setEnviando(true);
    try {
      await api.agregar(c, parte.trim());   // se guarda solo si la consulta en el CEJ sale bien
      limpiar();
      onListo();
      nav("/actualizar");
    } catch (ex) {
      setErrores({ general: (ex as Error).message });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialogo abierto={abierto} titulo="Agregar expediente" onCerrar={cerrar} bloqueado={enviando}>
      <form onSubmit={enviar} noValidate className="form-modal">
        {errores.general && <div className="aviso aviso-error" role="alert">{errores.general}</div>}
        <div className="campo">
          <label htmlFor="alta-codigo">Código del expediente</label>
          <input id="alta-codigo" className="input mono" value={codigo} onChange={(e) => setCodigo(e.target.value)}
            placeholder="00376-2016-0-1706-JR-CO-08" required aria-required="true" aria-invalid={!!errores.codigo}
            aria-describedby="alta-codigo-ayuda" autoFocus />
          <span id="alta-codigo-ayuda" className={errores.codigo ? "error-txt" : "ayuda"}>{errores.codigo ?? "Tal como aparece en el CEJ."}</span>
        </div>
        <div className="campo">
          <label htmlFor="alta-parte">Parte del proceso</label>
          <input id="alta-parte" className="input" value={parte} onChange={(e) => setParte(e.target.value)} placeholder="Apellido o razón social"
            required aria-required="true" aria-invalid={!!errores.parte} aria-describedby="alta-parte-ayuda" />
          <span id="alta-parte-ayuda" className={errores.parte ? "error-txt" : "ayuda"}>
            {errores.parte ?? "Apellido o razón social de una de las partes, como en el CEJ (por ejemplo, TORRES o BANCO ANDINO)."}
          </span>
        </div>
        <p className="ayuda" style={{ margin: 0 }}>Lo consultamos en el CEJ: te pediremos el CAPTCHA y traeremos sus cuadernos y actos. Solo se agrega a tu lista si la consulta termina bien.</p>
        <div className="modal-acc">
          <button type="button" className="btn" onClick={cerrar} disabled={enviando}>Cancelar</button>
          <button className="btn btn-primary" disabled={enviando}>{enviando ? "Agregando…" : "Agregar y consultar en el CEJ"}</button>
        </div>
      </form>
    </Dialogo>
  );
}
