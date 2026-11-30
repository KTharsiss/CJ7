import type { DocumentoConsultante, EdicionPerfil, Perfil } from "../api/types";

// Datos que pide el CEJ en «Validación de identidad del consultante». Se guardan en el perfil del abogado.

export const tiposDocumento = [
  { valor: "DNI", texto: "DNI" },
  { valor: "CE", texto: "Carné de extranjería" },
];

export function identidadCompleta(d: Partial<DocumentoConsultante>): boolean {
  return !!(d.numero && d.emision && d.nacimiento && (d.tipo !== "DNI" || d.verificador));
}

export function documentoDePerfil(p: Perfil | null | undefined): DocumentoConsultante | null {
  if (!p || !p.numero_documento) return null;
  return {
    tipo: p.tipo_documento ?? "DNI", numero: p.numero_documento, verificador: p.codigo_verificacion ?? undefined,
    emision: p.fecha_emision ?? undefined, nacimiento: p.fecha_nacimiento ?? undefined,
  };
}

export function perfilDeDocumento(d: DocumentoConsultante): EdicionPerfil {
  return {
    tipo_documento: d.tipo === "CE" ? "CE" : "DNI", numero_documento: d.numero,
    codigo_verificacion: d.tipo === "DNI" ? d.verificador ?? null : null,
    fecha_emision: d.emision ?? null, fecha_nacimiento: d.nacimiento ?? null,
  };
}

// Antes el documento se recordaba en el navegador: se borra para que solo quede en el perfil.
export function borrarCopiaLocal() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("cej-identidad:")) localStorage.removeItem(k);
  } catch { /* sin almacenamiento */ }
}
