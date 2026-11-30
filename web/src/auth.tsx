import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api/client";
import type { Usuario } from "./api/types";

interface Auth {
  usuario: Usuario | null;
  listo: boolean;
  entrar: (email: string, clave: string) => Promise<void>;
  salir: () => Promise<void>;
  refrescar: () => Promise<void>; // vuelve a leer el usuario (p. ej. tras cambiar el nombre)
}

const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    api.sesion().then(setUsuario).catch(() => setUsuario(null)).finally(() => setListo(true));
    const expirada = () => setUsuario(null);
    window.addEventListener("cej:sesion-expirada", expirada);
    return () => window.removeEventListener("cej:sesion-expirada", expirada);
  }, []);

  const entrar = async (email: string, clave: string) => setUsuario(await api.login(email, clave));
  const salir = async () => { await api.logout(); setUsuario(null); };
  const refrescar = async () => setUsuario(await api.sesion());

  return <Ctx.Provider value={{ usuario, listo, entrar, salir, refrescar }}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth fuera de AuthProvider");
  return c;
}
