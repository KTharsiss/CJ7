import { useState, type FormEvent } from "react";
import type { DocumentoConsultante } from "../api/types";
import { identidadCompleta, tiposDocumento } from "../lib/identidad";

// Los mismos campos que pide el CEJ en «Validación de identidad del consultante».
export default function FormDocumento({ inicial, textoBoton, conRecordar = false, error, onEnviar, onCancelar }: {
  inicial?: DocumentoConsultante | null;
  textoBoton: string;
  conRecordar?: boolean;
  error?: string | null;
  onEnviar: (d: DocumentoConsultante, recordar: boolean) => Promise<void> | void;
  onCancelar?: () => void;
}) {
  const [tipo, setTipo] = useState(inicial?.tipo ?? "DNI");
  const [numero, setNumero] = useState(inicial?.numero ?? "");
  const [verificador, setVerificador] = useState(inicial?.verificador ?? "");
  const [emision, setEmision] = useState(inicial?.emision ?? "");
  const [nacimiento, setNacimiento] = useState(inicial?.nacimiento ?? "");
  const [recordar, setRecordar] = useState(true);
  const [enviando, setEnviando] = useState(false);

  const doc: DocumentoConsultante = {
    tipo, numero: numero.trim(), verificador: tipo === "DNI" ? verificador.trim() : undefined,
    emision: emision || undefined, nacimiento: nacimiento || undefined,
  };
  const completo = identidadCompleta(doc);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!completo || enviando) return;
    setEnviando(true);
    try { await onEnviar(doc, recordar); } finally { setEnviando(false); }
  }

  return (
    <form className="doc-form" onSubmit={enviar}>
      <div className="campo">
        <label htmlFor="doc-tipo">Tipo de documento</label>
        <select id="doc-tipo" className="input" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          {tiposDocumento.map((t) => <option key={t.valor} value={t.valor}>{t.texto}</option>)}
        </select>
      </div>
      <div className="doc-fila">
        <div className="campo" style={{ flex: "1 1 10rem" }}>
          <label htmlFor="doc-num">Número de documento</label>
          <input id="doc-num" className="input" value={numero} onChange={(e) => setNumero(e.target.value.replace(/\s/g, ""))}
            inputMode="numeric" autoComplete="off" maxLength={12} />
        </div>
        {tipo === "DNI" && (
          <div className="campo" style={{ flex: "0 0 8rem" }}>
            <label htmlFor="doc-ver">Código de verificación</label>
            <input id="doc-ver" className="input" value={verificador} onChange={(e) => setVerificador(e.target.value.trim())}
              maxLength={1} autoComplete="off" aria-describedby="doc-ver-a" />
          </div>
        )}
      </div>
      {tipo === "DNI" && <span id="doc-ver-a" className="ayuda" style={{ marginTop: "-0.4rem" }}>El dígito que aparece después del número en tu DNI.</span>}
      <div className="doc-fila">
        <div className="campo" style={{ flex: "1 1 10rem" }}>
          <label htmlFor="doc-emi">Fecha de emisión</label>
          <input id="doc-emi" className="input" type="date" value={emision} onChange={(e) => setEmision(e.target.value)} />
        </div>
        <div className="campo" style={{ flex: "1 1 10rem" }}>
          <label htmlFor="doc-nac">Fecha de nacimiento</label>
          <input id="doc-nac" className="input" type="date" value={nacimiento} onChange={(e) => setNacimiento(e.target.value)} />
        </div>
      </div>
      {conRecordar && (
        <label className="chk"><input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
          Guardar en mi perfil para las próximas consultas</label>
      )}
      {error && <div className="aviso aviso-error" role="alert" style={{ margin: 0 }}>{error}</div>}
      <div className="editar-acc">
        <button className="btn btn-primary" disabled={!completo || enviando}>{enviando ? "Enviando…" : textoBoton}</button>
        {onCancelar && <button type="button" className="btn" onClick={onCancelar}>Cancelar</button>}
      </div>
    </form>
  );
}
