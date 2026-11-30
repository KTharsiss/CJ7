import { useState, type FormEvent } from "react";
import { guardarIdentidad, type Identidad } from "../lib/identidad";
import Dialogo from "./Dialogo";

type Errores = Partial<Record<"numero" | "verificador" | "nacimiento" | "emision", string>>;

const soloDigitos = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

// Primera vez que el abogado agrega un expediente: datos que el CEJ pide para validar al consultante.
export default function DialogoIdentidad({ abierto, onCerrar, onListo }: { abierto: boolean; onCerrar: () => void; onListo: (i: Identidad) => void }) {
  const [numero, setNumero] = useState("");
  const [verificador, setVerificador] = useState("");
  const [nacimiento, setNacimiento] = useState("");
  const [emision, setEmision] = useState("");
  const [errores, setErrores] = useState<Errores>({});
  const hoy = new Date().toISOString().slice(0, 10);

  function enviar(e: FormEvent) {
    e.preventDefault();
    const err: Errores = {};
    if (!/^\d{8}$/.test(numero)) err.numero = "El DNI tiene 8 dígitos.";
    if (!/^\d$/.test(verificador)) err.verificador = "Es un solo dígito.";
    if (!nacimiento) err.nacimiento = "Indica tu fecha de nacimiento.";
    else if (nacimiento > hoy) err.nacimiento = "La fecha no puede ser futura.";
    if (emision && emision > hoy) err.emision = "La fecha no puede ser futura.";
    setErrores(err);
    if (Object.keys(err).length) return;
    const datos: Identidad = { tipo: "DNI", numero, verificador, nacimiento, emision };
    guardarIdentidad(datos);
    onListo(datos);
  }

  return (
    <Dialogo abierto={abierto} titulo="Tus datos para el CEJ" onCerrar={onCerrar}>
      <p className="ayuda" style={{ margin: 0 }}>
        El CEJ pide validar quién consulta. Los usaremos solo en esta sesión: <strong>no se guardan</strong> en nuestros servidores.
      </p>
      <form onSubmit={enviar} noValidate className="form-modal">
        <div className="campo">
          <label htmlFor="id-tipo">Tipo de documento</label>
          <select id="id-tipo" className="input" disabled defaultValue="DNI"><option value="DNI">DNI</option></select>
        </div>
        <div className="fila-campos">
          <div className="campo">
            <label htmlFor="id-numero">Número de DNI</label>
            <input id="id-numero" className="input mono" inputMode="numeric" autoComplete="off" value={numero}
              onChange={(e) => setNumero(soloDigitos(e.target.value, 8))} required aria-required="true" aria-invalid={!!errores.numero}
              aria-describedby={errores.numero ? "id-numero-err" : undefined} autoFocus />
            {errores.numero && <span id="id-numero-err" className="error-txt">{errores.numero}</span>}
          </div>
          <div className="campo campo-corto">
            <label htmlFor="id-verif">Dígito verificador</label>
            <input id="id-verif" className="input mono" inputMode="numeric" autoComplete="off" value={verificador}
              onChange={(e) => setVerificador(soloDigitos(e.target.value, 1))} required aria-required="true" aria-invalid={!!errores.verificador}
              aria-describedby={errores.verificador ? "id-verif-err" : undefined} />
            {errores.verificador && <span id="id-verif-err" className="error-txt">{errores.verificador}</span>}
          </div>
        </div>
        <div className="campo">
          <label htmlFor="id-nac">Fecha de nacimiento</label>
          <input id="id-nac" className="input" type="date" max={hoy} value={nacimiento} onChange={(e) => setNacimiento(e.target.value)}
            required aria-required="true" aria-invalid={!!errores.nacimiento} aria-describedby={errores.nacimiento ? "id-nac-err" : undefined} />
          {errores.nacimiento && <span id="id-nac-err" className="error-txt">{errores.nacimiento}</span>}
        </div>
        <div className="campo">
          <label htmlFor="id-emi">Fecha de emisión del DNI <span className="muted">(si la tienes)</span></label>
          <input id="id-emi" className="input" type="date" max={hoy} value={emision} onChange={(e) => setEmision(e.target.value)}
            aria-invalid={!!errores.emision} aria-describedby={errores.emision ? "id-emi-err" : undefined} />
          {errores.emision && <span id="id-emi-err" className="error-txt">{errores.emision}</span>}
        </div>
        <div className="modal-acc">
          <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primary">Continuar</button>
        </div>
      </form>
    </Dialogo>
  );
}
