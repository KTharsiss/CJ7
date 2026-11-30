// Datos con los que el CEJ valida al consultante. Se guardan SOLO en memoria de esta pestaña:
// no van al servidor, ni a localStorage, ni a sessionStorage (SDD 8, regla 5: no se guardan).
// Al recargar la página se vuelven a pedir cuando el CEJ los necesite.
export interface Identidad {
  tipo: "DNI";
  numero: string;        // 8 dígitos
  verificador: string;   // 1 dígito
  nacimiento: string;    // AAAA-MM-DD
  emision: string;       // AAAA-MM-DD, opcional ("" si no se indicó)
}

let actual: Identidad | null = null;

export const identidadActual = () => actual;
export const guardarIdentidad = (i: Identidad) => { actual = i; };
export const olvidarIdentidad = () => { actual = null; };
