import { CheckCheck } from "lucide-react";
import { useMemo, type CSSProperties } from "react";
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
  let orden = 0; // escalona el trazo del resaltador al cargar
  const error = nov.error ?? exps.error;

  return (
    <>
      <header className="cab">
        <div>
          <h1>Novedades</h1>
          <p className="titular">
            {cargando ? "Revisando tu cartera…" : sinLeer.length ? (() => {
              const exps = new Set(sinLeer.map((x) => x.expediente_id)).size;
              return <>Tienes <mark className="resaltado">{sinLeer.length} {sinLeer.length === 1 ? "cambio sin leer" : "cambios sin leer"}</mark> en {exps} {exps === 1 ? "expediente" : "expedientes"}.</>;
            })() : "Tu cartera está al día: no hay cambios sin leer."}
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

      {!cargando && !error && grupos.length > 0 && (
        <div className="libro">
          {grupos.map(({ exp, lista }) => (
            <section className="libro-fila" key={exp.id} aria-labelledby={`nov-exp-${exp.id}`}>
              <div className="libro-exp">
                <Link id={`nov-exp-${exp.id}`} to={`/expedientes/${exp.id}`}>{exp.alias || exp.codigo}</Link>
                <span className="codigo">{exp.codigo}</span>
                <span className="libro-organo">{exp.organo}</span>
              </div>
              <ul className="cambios">
                {lista.map((n) => {
                  orden += n.leida ? 0 : 1;
                  return (
                    <li key={n.id} className={n.leida ? "cambio cambio-leido" : "cambio"}>
                      <div className="cambio-cab">
                        <strong>
                          {n.leida
                            ? etiquetaNovedad[n.tipo]
                            : <mark className="resaltado" style={{ "--i": orden } as CSSProperties}>{etiquetaNovedad[n.tipo]}</mark>}
                        </strong>
                        {!n.leida && <span className="sr-only"> (sin leer)</span>}
                        <span className="cambio-cuando">{hace(n.creada_en)}</span>
                      </div>
                      <p className="juzgado">{n.detalle}</p>
                      {n.cuaderno_id && <Link className="cambio-ir" to={`/expedientes/${exp.id}/cuadernos/${n.cuaderno_id}`}>Ver actos del cuaderno</Link>}
                      {!n.leida && <button className="btn btn-sm btn-ghost cambio-leer" onClick={() => marcar([n.id])}>Marcar leída</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
