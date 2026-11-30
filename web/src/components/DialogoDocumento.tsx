import { useState } from "react";
import { api } from "../api/client";
import type { DocumentoConsultante } from "../api/types";
import { perfilDeDocumento } from "../lib/identidad";
import Dialogo from "./Dialogo";
import FormDocumento from "./FormDocumento";

// Primera vez que el abogado agrega un expediente: los datos que el CEJ pide en
// «Validación de identidad del consultante». Si los guarda, quedan en su perfil.
export default function DialogoDocumento({ abierto, inicial, onCerrar, onListo }: {
  abierto: boolean; inicial: DocumentoConsultante | null; onCerrar: () => void; onListo: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function enviar(doc: DocumentoConsultante, guardar: boolean) {
    setError(null);
    if (guardar) {
      try { await api.editarPerfil(perfilDeDocumento(doc)); }
      catch (e) { setError((e as Error).message); return; }
    }
    onListo();
  }

  return (
    <Dialogo abierto={abierto} titulo="Tus datos para el CEJ" onCerrar={onCerrar}>
      <p className="ayuda" style={{ margin: 0 }}>
        El CEJ pide validar quién consulta. Los usamos solo para consultar tus expedientes; puedes cambiarlos
        en Configuración → Mis datos.
      </p>
      <FormDocumento inicial={inicial} textoBoton="Continuar" conRecordar error={error} onEnviar={enviar} onCancelar={onCerrar} />
    </Dialogo>
  );
}
