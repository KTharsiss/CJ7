import { ChevronRight, Download, Flag } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { Acto, Cuaderno, ExpedienteDetalle } from "../api/types";
import { CargandoLista, ErrorCarga, EstadoSyncTag, Migas, Vacio } from "../components/ui";
import { fecha, fechaNum, hace } from "../lib/format";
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
      <header className="caratula">
        <div>
          <h1>{e.alias || e.codigo}</h1>
          <p className="caratula-codigo">{e.codigo}</p>
          <p className="caratula-partes">{e.demandante} <span>contra</span> {e.demandado}</p>
        </div>
        <div className="cab-acc">
          {e.urgente && <span className="tag tag-error"><Flag aria-hidden="true" />Urgente</span>}
          <EstadoSyncTag estado={e.estado_sync} />
          <span className="cab-consulta">{e.ultima_consulta ? `Consultado ${hace(e.ultima_consulta).toLowerCase()}` : "Nunca consultado"}</span>
        </div>
      </header>

      <section className="reporte" aria-labelledby="h-rep">
        <h2 id="h-rep" className="reporte-tit">Reporte de expediente</h2>
        <dl className="rep">
          <Campo et="Expediente N.°" v={e.codigo} ancho fuerte />
          <Campo et="Órgano jurisdiccional" v={e.organo} />
          <Campo et="Distrito judicial" v={e.distrito} />
          <Campo et="Juez" v={e.juez} />
          <Campo et="Especialista legal" v={e.especialista} />
          <Campo et="Fecha de inicio" v={fechaNum(e.fecha_inicio)} />
          <Campo et="Proceso" v={e.proceso} />
          <Campo et="Observación" v={e.observacion} />
          <Campo et="Especialidad" v={e.especialidad} />
          <Campo et="Materia(s)" v={e.materia} />
          <Campo et="Estado" v={e.estado} />
          <Campo et="Etapa procesal" v={e.etapa} />
          <Campo et="Fecha conclusión" v={fechaNum(e.fecha_conclusion)} />
          <Campo et="Ubicación" v={e.ubicacion} />
          <Campo et="Motivo conclusión" v={e.motivo_conclusion} />
          <Campo et="Sumilla" v={e.sumilla} ancho />
        </dl>
      </section>

      <dl className="datos">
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

// Una fila etiqueta → valor, como en el reporte del CEJ.
function Campo({ et, v, ancho, fuerte }: { et: string; v: string | null; ancho?: boolean; fuerte?: boolean }) {
  return (
    <div className={ancho ? "ancho" : undefined}>
      <dt>{et}</dt>
      <dd className={fuerte ? "fuerte" : undefined}>{v && v !== "—" ? v : <span className="muted">—</span>}</dd>
    </div>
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
          <span className="codigo">{c.codigo}</span>
          <span className="cuaderno-meta">
            {c.actos} {c.actos === 1 ? "acto" : "actos"}
            {c.ultimo_movimiento && <> · último movimiento {fecha(c.ultimo_movimiento)}</>}
          </span>
          {(c.nuevo || c.actos_nuevos > 0) && (
            <span className="fila-tags">
              {c.nuevo && <mark className="resaltado resaltado-sm">Cuaderno nuevo</mark>}
              {c.actos_nuevos > 0 && <mark className="resaltado resaltado-sm">{c.actos_nuevos} {c.actos_nuevos === 1 ? "acto nuevo" : "actos nuevos"}</mark>}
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
  return (
    <li className={`acto ${a.nuevo ? "acto-nuevo" : ""}`}>
      <span className="acto-sello" title="Posición en el reporte del CEJ">
        <span className="sr-only">N.° </span>{a.numero}
      </span>
      <article className="acto-ficha" aria-label={`Acto ${a.numero}: ${a.acto || "sin nombre"}`}>
        <div className="acto-cab">
          {a.nuevo && <span className="acto-estampa">Nuevo</span>}
        </div>
        <dl className="acto-campos">
          <Celda et="Fecha de resolución" v={fechaNum(a.fecha_resolucion)} />
          <Celda et="Acto" v={a.acto} fuerte />
          <Celda et="Resolución" v={a.resolucion} />
          <Celda et="Fojas" v={a.fojas} />
          <Celda et="Tipo de notificación" v={a.tipo_notificacion} />
          <Celda et="Proveído" v={fechaNum(a.proveido)} />
        </dl>
        <div className="acto-sumilla">
          <h3>Sumilla</h3>
          {a.sumilla ? (
            <>
              <p className="juzgado">{larga && !abierta ? a.sumilla.slice(0, LARGO_SUMILLA).trimEnd() + "…" : a.sumilla}</p>
              {larga && (
                <button className="btn btn-ghost btn-sm acto-mas" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}>
                  {abierta ? "Mostrar menos" : "Leer sumilla completa"}
                </button>
              )}
            </>
          ) : <p className="vacia">Sin sumilla.</p>}
        </div>
        {a.tiene_documento && (
          <div className="acto-pie">
            <a className="btn btn-sm" href={api.urlDocumento(a)} download={a.documento_nombre ?? true}>
              <Download aria-hidden="true" />
              {a.acto ? `Descargar ${a.acto.toLowerCase()}` : "Descargar documento"}
            </a>
            {a.documento_nombre && <span className="acto-archivo">{a.documento_nombre}</span>}
          </div>
        )}
      </article>
    </li>
  );
}

// Una casilla de la ficha del acto: etiqueta del CEJ arriba, valor abajo; vacía se muestra «—».
function Celda({ et, v, fuerte }: { et: string; v: string | null; fuerte?: boolean }) {
  const vacio = !v || v === "—";
  return (
    <div className={fuerte ? "celda celda-fuerte" : "celda"}>
      <dt>{et}</dt>
      <dd className={vacio ? "vacia" : undefined}>{vacio ? "—" : v}</dd>
    </div>
  );
}
