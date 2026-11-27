import { useCallback, useEffect, useRef, useState } from "react";

export interface Carga<T> {
  datos: T | null;
  cargando: boolean;
  error: string | null;
  recargar: () => void;
}

// Carga de datos mínima: ignora respuestas viejas si cambian las dependencias.
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): Carga<T> {
  const [estado, setEstado] = useState<{ datos: T | null; cargando: boolean; error: string | null }>({ datos: null, cargando: true, error: null });
  const [tick, setTick] = useState(0);
  const ultima = useRef(0);

  useEffect(() => {
    const id = ++ultima.current;
    setEstado((s) => ({ ...s, cargando: true, error: null }));
    fn().then(
      (datos) => { if (id === ultima.current) setEstado({ datos, cargando: false, error: null }); },
      (e: Error) => { if (id === ultima.current) setEstado({ datos: null, cargando: false, error: e.message }); },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const recargar = useCallback(() => setTick((t) => t + 1), []);
  return { ...estado, recargar };
}
