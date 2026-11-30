import { RefreshCw } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";

// Botón que pide confirmación antes de actualizar todos los expedientes: puede tardar varios minutos.
// Si el abogado responde "No", no se inicia nada.
export default function ActualizarTodos({ className = "btn btn-primary", children = "Actualizar todos" }: { className?: string; children?: ReactNode }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const nav = useNavigate();
  const [iniciando, setIniciando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abrir = () => { setError(null); dlg.current?.showModal(); };
  const cerrar = () => dlg.current?.close();

  async function confirmar() {
    setIniciando(true);
    setError(null);
    try {
      await api.iniciarActualizacion();
      cerrar();
      nav("/actualizar");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setIniciando(false);
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={abrir}>
        <RefreshCw aria-hidden="true" />{children}
      </button>
      {/* Clic fuera de la caja = No. Escape también cierra (comportamiento nativo de <dialog>). */}
      <dialog ref={dlg} className="modal" aria-labelledby="dlg-act-t" aria-describedby="dlg-act-d"
        onClick={(e) => { if (e.target === dlg.current && !iniciando) cerrar(); }}>
        <div className="modal-caja">
          <h2 id="dlg-act-t">¿Actualizar todos tus expedientes?</h2>
          <p id="dlg-act-d">
            La actualización puede demorar <strong>varios minutos</strong>: consultamos el CEJ un expediente a la vez, con
            pausas, y te pediremos el CAPTCHA de cada uno. Los archivados no se consultan.
          </p>
          {error && <div className="aviso aviso-error" role="alert">{error}</div>}
          <div className="modal-acc">
            <button type="button" className="btn" onClick={cerrar} disabled={iniciando}>No, ahora no</button>
            <button type="button" className="btn btn-primary" onClick={confirmar} disabled={iniciando}>
              {iniciando ? "Iniciando…" : "Sí, actualizar"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
