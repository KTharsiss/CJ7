import { ChevronRight, Flag } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { Acto, Cuaderno, ExpedienteDetalle } from "../api/types";
import { CargandoLista, ErrorCarga, EstadoSyncTag, Migas, Vacio } from "../components/ui";
import { fecha, hace } from "../lib/format";
import { useAsync } from "../lib/useAsync";

export default function Detalle() {
  const { id } = useParams();
  const d = useAsync(() => api.expediente(Number(id)), [id]);

  if (d.error) return <><Migas items={[{ a: "/expedientes", t: "Mis expedientes" }]} /><ErrorCarga mensaje={d.error} reintentar={d.recargar} /></>;
  if (d.cargando || !d.datos) return <><Migas items={[{ a: "/expedientes", t: "Mis expedientes" }]} /><CargandoLista filas={5} /></>;
  return <Contenido e={d.datos} />;
}

function Contenido({ e }: { e: ExpedienteDetalle }) {
  const nav = useNavigate();
  const [confirmar, setConfirmar] = useState(false);

  async function borrar() { await api.borrar(e.id); nav("/expedientes", { replace: true }); }

  return (
    <>
      <Migas items={[{ a: "/expedientes", t: "Mis expedientes" }, { t: e.alias || e.codigo }]} />
      <header className="cab">
        <div>
          <h1>{e.alias || e.codigo}</h1>
          <p className="mono">{e.codigo}</p>
        </div>
        <div className="cab-acc">
          {e.urgente && <span className="tag tag-error"><Flag aria-hidden="true" />Urgente</span>}
          <EstadoSyncTag estado={e.estado_sync} />
          <span className="tag">Consultado: {hace(e.ultima_consulta)}</span>
        </div>
      </header>

      <dl className="datos">
        <div><dt>Órgano jurisdiccional</dt><dd>{e.organo}</dd></div>
        <div><dt>Juez</dt><dd>{e.juez}</dd></div>
        <div><dt>Estado</dt><dd>{e.estado}</dd></div>
        <div><dt>Etapa procesal</dt><dd>{e.etapa}</dd></div>
        <div><dt>Demandante</dt><dd>{e.demandante}</dd></div>
        <div><dt>Demandado</dt><dd>{e.demandado}</dd></div>
        <div><dt>Cliente</dt><dd>{e.cliente || "—"}</dd></div>
        <div><dt>Etiquetas</dt><dd>{e.etiquetas.length ? e.etiquetas.join(", ") : "—"}</dd></div>
        <div><dt>Parte para consultar el CEJ</dt><dd><ParteConsulta e={e} /></dd></div>
      </dl>

      <section className="seccion" aria-labelledby="h-cuad">
        <h2 id="h-cuad">Cuadernos</h2>
        {e.cuadernos.length > 0 ? (
          <>
            <p className="ayuda">{e.cuadernos.length === 1 ? "Este expediente tiene 1 cuaderno." : `Este expediente tiene ${e.cuadernos.length} cuadernos.`} Elige uno para ver sus actos.</p>
            <ul className="cuadernos">
              {e.cuadernos.map((c) => <CuadernoItem key={c.id} c={c} expedienteId={e.id} />)}
            </ul>
          </>
        ) : (
          <Vacio titulo="Aún no hay cuadernos"
            texto="Todavía no consultamos este expediente en el CEJ. Cuando lo hagamos, aquí aparecerán sus cuadernos con sus actos." />
        )}
      </section>

      <section className="peligro">
        {confirmar ? (
          <div className="editar-acc" role="alert" style={{ alignItems: "center" }}>
            <span>¿Dejar de seguir este expediente? Se borrarán sus actos y novedades.</span>
            <button className="btn btn-danger" onClick={borrar}>Sí, dejar de seguir</button>
            <button className="btn" onClick={() => setConfirmar(false)}>Cancelar</button>
          </div>
        ) : <button className="btn btn-danger btn-sm" onClick={() => setConfirmar(true)}>Dejar de seguir este expediente</button>}
      </section>
    </>
  );
}

// El CEJ exige el apellido o la razón social de una parte. Si responde «sin resultados», suele ser esto.
function ParteConsulta({ e }: { e: ExpedienteDetalle }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(e.parte_consulta);
  const [guardado, setGuardado] = useState(e.parte_consulta);
  if (!editando) {
    return (
      <span className="dd-editar">
        {guardado || <span className="muted">Sin definir</span>}
        <button className="btn btn-ghost btn-sm" onClick={() => setEditando(true)}>Cambiar</button>
      </span>
    );
  }
  async function guardar() {
    await api.editar(e.id, { parte_consulta: valor.trim() });
    setGuardado(valor.trim());
    setEditando(false);
  }
  return (
    <span className="dd-editar">
      <input className="input" value={valor} onChange={(x) => setValor(x.target.value)} aria-label="Parte para consultar el CEJ" autoFocus />
      <button className="btn btn-sm btn-primary" onClick={guardar} disabled={valor.trim().length < 2}>Guardar</button>
      <button className="btn btn-sm" onClick={() => { setValor(guardado); setEditando(false); }}>Cancelar</button>
    </span>
  );
}

function CuadernoItem({ c, expedienteId }: { c: Cuaderno; expedienteId: number }) {
  return (
    <li>
      <Link className="cuaderno" to={`/expedientes/${expedienteId}/cuadernos/${c.id}`}>
        <span className="cuaderno-num" aria-hidden="true">{c.orden}</span>
        <span className="cuaderno-c">
          <strong>{c.nombre}</strong>
          <span className="mono">{c.codigo}</span>
          <span className="cuaderno-meta">
            {c.actos} {c.actos === 1 ? "acto" : "actos"}
            {c.ultimo_movimiento && <> · último movimiento {fecha(c.ultimo_movimiento)}</>}
          </span>
          {(c.nuevo || c.actos_nuevos > 0) && (
            <span className="fila-tags">
              {c.nuevo && <span className="tag tag-nuevo">Cuaderno nuevo</span>}
              {c.actos_nuevos > 0 && <span className="tag tag-nuevo"><span className="punto" aria-hidden="true" />{c.actos_nuevos} {c.actos_nuevos === 1 ? "acto nuevo" : "actos nuevos"}</span>}
            </span>
          )}
        </span>
        <ChevronRight className="cuaderno-ir" aria-hidden="true" />
      </Link>
    </li>
  );
}

const LARGO_SUMILLA = 320;

export function ActoItem({ a }: { a: Acto }) {
  const [abierta, setAbierta] = useState(false);
  const larga = a.sumilla.length > LARGO_SUMILLA;
  const f = a.fecha_resolucion ? `Resolución del ${fecha(a.fecha_resolucion)}` : a.proveido ? `Ingreso, proveído ${fecha(a.proveido)}` : "";
  return (
    <li className={`acto ${a.nuevo ? "acto-nuevo" : ""}`}>
      <div className="acto-cab">
        <strong>{a.acto}</strong>
        {a.resolucion && <span>Resolución {a.resolucion}</span>}
        {a.nuevo && <span className="tag tag-nuevo">Nuevo</span>}
      </div>
      <div className="acto-meta">{[f, a.tipo_notificacion, a.fojas && `${a.fojas} fojas`].filter(Boolean).join(" · ")}</div>
      {a.sumilla ? (
        <>
          <p className="acto-sum">{larga && !abierta ? a.sumilla.slice(0, LARGO_SUMILLA).trimEnd() + "…" : a.sumilla}</p>
          {larga && (
            <button className="btn btn-ghost btn-sm" style={{ marginTop: "0.25rem", marginLeft: "-0.65rem" }} aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}>
              {abierta ? "Mostrar menos" : "Leer sumilla completa"}
            </button>
          )}
        </>
      ) : <p className="acto-sum vacia">Sin sumilla.</p>}
    </li>
  );
}
