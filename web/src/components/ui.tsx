import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { EstadoSync } from "../api/types";
import { etiquetaSync } from "../lib/format";

export function Sk({ w = "100%", h = "1rem" }: { w?: string; h?: string }) {
  return <span className="sk" style={{ width: w, height: h }} aria-hidden="true" />;
}

export function CargandoLista({ filas = 4 }: { filas?: number }) {
  return (
    <div className="panel" role="status" aria-label="Cargando">
      <div style={{ display: "grid", gap: "1.1rem" }}>
        {Array.from({ length: filas }, (_, i) => (
          <div key={i} style={{ display: "grid", gap: "0.4rem" }}>
            <Sk w={`${55 + ((i * 13) % 30)}%`} h="1rem" />
            <Sk w={`${30 + ((i * 17) % 25)}%`} h="0.8rem" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Vacio({ titulo, texto, accion }: { titulo: string; texto: string; accion?: ReactNode }) {
  return (
    <div className="vacio">
      <h2>{titulo}</h2>
      <p>{texto}</p>
      {accion}
    </div>
  );
}

export function ErrorCarga({ mensaje, reintentar }: { mensaje: string; reintentar?: () => void }) {
  return (
    <div className="aviso aviso-error" role="alert">
      {mensaje}{" "}
      {reintentar && <button className="btn btn-sm" onClick={reintentar} style={{ marginLeft: "0.5rem" }}>Reintentar</button>}
    </div>
  );
}

export function EstadoSyncTag({ estado }: { estado: EstadoSync }) {
  const clase = estado === "ok" ? "tag-ok" : estado === "en_cola" ? "tag-acc" : "tag-error";
  return <span className={`tag ${clase}`}>{etiquetaSync[estado]}</span>;
}

export function Migas({ items }: { items: { a?: string; t: string }[] }) {
  return (
    <nav className="migas" aria-label="Ruta">
      {items.map((m, i) => (
        <span key={m.t}>
          {i > 0 && " / "}
          {m.a ? <Link to={m.a}>{m.t}</Link> : <span className="muted">{m.t}</span>}
        </span>
      ))}
    </nav>
  );
}
