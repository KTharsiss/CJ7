import { useEffect, useRef, type ReactNode } from "react";

// Ventana emergente centrada con fondo atenuado (<dialog> nativo: foco atrapado y Escape cierran).
// `bloqueado` impide cerrarla mientras se está enviando.
export default function Dialogo({ abierto, titulo, onCerrar, bloqueado = false, children }: {
  abierto: boolean; titulo: string; onCerrar: () => void; bloqueado?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (abierto && !d.open) d.showModal();
    if (!abierto && d.open) d.close();
  }, [abierto]);

  return (
    <dialog ref={ref} className="modal modal-form" aria-labelledby="dlg-titulo"
      onCancel={(e) => { e.preventDefault(); if (!bloqueado) onCerrar(); }}
      onClick={(e) => { if (e.target === ref.current && !bloqueado) onCerrar(); }}>
      {abierto && (
        <div className="modal-caja">
          <h2 id="dlg-titulo">{titulo}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}
