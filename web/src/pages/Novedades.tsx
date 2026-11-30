import { CheckCheck } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { Expediente, Novedad } from "../api/types";
import { CargandoLista, ErrorCarga, Vacio } from "../components/ui";
import { etiquetaNovedad, hace } from "../lib/format";
import { useAsync } from "../lib/useAsync";

export default function Novedades() {
  const nov = useAsync(() => api.novedades(), []);
  const exps = useAsync(() => api.expedientes(), []);

  const grupos = useMemo(() => {
    const porExp = new Map<number, Novedad[]>();
    for (const n of nov.datos ?? []) porExp.set(n.expediente_id, [...(porExp.get(n.expediente_id) ?? []), n]);
    const mapa = new Map<number, Expediente>((exps.datos ?? []).map((e) => [e.id, e]));
    return [...porExp.entries()]
      .map(([id, lista]) => ({ exp: mapa.get(id), lista }))
      .filter((g): g is { exp: Expediente; lista: Novedad[] } => !!g.exp)
      .sort((a, b) => Number(b.lista.some((n) => !n.leida)) - Number(a.lista.some((n) => !n.leida)));
  }, [nov.datos, exps.datos]);

  const sinLeer = (nov.datos ?? []).filter((n) => !n.leida);

  async function marcar(ids: number[]) {
    await api.marcarLeidas(ids);
    nov.recargar();
  }

  const cargando = nov.cargando || exps.cargando;
  const error = nov.error ?? exps.error;

  return (
    <>
      <header className="cab">
        <div>
          <h1>Novedades</h1>
          <p>
            {cargando ? "Revisando tu cartera…" : sinLeer.length
              ? `${sinLeer.length} ${sinLeer.length === 1 ? "cambio sin leer" : "cambios sin leer"} en ${new Set(sinLeer.map((n) => n.expediente_id)).size} expedientes.`
              : "No hay cambios sin leer."}
          </p>
        </div>
        {sinLeer.length > 0 && (
          <button className="btn" onClick={() => marcar(sinLeer.map((n) => n.id))}>
            <CheckCheck aria-hidden="true" />Marcar todas como leídas
          </button>
        )}
      </header>

      {error && <ErrorCarga mensaje={error} reintentar={() => { nov.recargar(); exps.recargar(); }} />}
      {cargando && !error && <CargandoLista />}

      {!cargando && !error && grupos.length === 0 && (
        <Vacio titulo="Todavía no hay novedades"
          texto="Cuando la actualización de la mañana encuentre un acto nuevo o un cambio de estado, etapa o juez, aparecerá aquí con su sumilla."
          accion={<Link className="btn btn-primary" to="/expedientes">Ver mis expedientes</Link>} />
      )}

      {!cargando && !error && grupos.map(({ exp, lista }) => (
        <section className="grupo" key={exp.id} aria-label={exp.alias || exp.codigo}>
          <div className="grupo-cab">
            <Link to={`/expedientes/${exp.id}`}>{exp.alias || exp.codigo}</Link>
            <span className="muted mono">{exp.codigo}</span>
          </div>
          {lista.map((n) => (
            <div key={n.id} className={`nov ${n.leida ? "nov-leida" : ""}`}>
              <div className="nov-p"><span className="punto" aria-hidden="true" /></div>
              <div className="nov-c">
                <strong>{etiquetaNovedad[n.tipo]}</strong> <span className="muted">· {hace(n.creada_en)}</span>
                {!n.leida && <span className="sr-only"> (sin leer)</span>}
                <p>{n.detalle}</p>
                {n.cuaderno_id && <Link className="nov-ir" to={`/expedientes/${exp.id}/cuadernos/${n.cuaderno_id}`}>Ver actos del cuaderno</Link>}
              </div>
              {!n.leida && <button className="btn btn-sm btn-ghost" onClick={() => marcar([n.id])}>Marcar leída</button>}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
