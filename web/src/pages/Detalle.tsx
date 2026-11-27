import { Flag } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { Acto, ExpedienteDetalle } from "../api/types";
import { CargandoLista, ErrorCarga, EstadoSyncTag, Migas } from "../components/ui";
import { fecha, hace } from "../lib/format";
import { useAsync } from "../lib/useAsync";

const PAGINA = 15;
const resultadoTxt = { ok: "Consulta correcta", captcha_fallido: "CAPTCHA incorrecto", bloqueado: "Bloqueado por el CEJ", sin_resultados: "Sin resultados", error_parser: "No se pudo leer el reporte" };

export default function Detalle() {
  const { id } = useParams();
  const d = useAsync(() => api.expediente(Number(id)), [id]);

  if (d.error) return <><Migas items={[{ a: "/expedientes", t: "Mis expedientes" }]} /><ErrorCarga mensaje={d.error} reintentar={d.recargar} /></>;
  if (d.cargando || !d.datos) return <><Migas items={[{ a: "/expedientes", t: "Mis expedientes" }]} /><CargandoLista filas={5} /></>;
  return <Contenido e={d.datos} recargar={d.recargar} />;
}

function Contenido({ e, recargar }: { e: ExpedienteDetalle; recargar: () => void }) {
  const nav = useNavigate();
  const [visibles, setVisibles] = useState(PAGINA);
  const [editando, setEditando] = useState(false);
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
      </dl>

      <section className="seccion" aria-labelledby="h-actos">
        <h2 id="h-actos">Actos del expediente</h2>
        <p className="ayuda">Del más reciente al más antiguo, hasta la sumilla. {e.actos.length} en total.</p>
        <ol className="linea">
          {e.actos.slice(0, visibles).map((a) => <ActoItem key={a.id} a={a} />)}
        </ol>
        {visibles < e.actos.length && (
          <button className="btn" onClick={() => setVisibles((v) => v + PAGINA)}>
            Mostrar {Math.min(PAGINA, e.actos.length - visibles)} más antiguos
          </button>
        )}
      </section>

      <section className="seccion" aria-labelledby="h-hist">
        <h2 id="h-hist">Historial de consultas</h2>
        <p className="ayuda" style={{ marginBottom: "0.75rem" }}>Cada vez que la plataforma consultó este expediente en el CEJ.</p>
        <ul className="hist">
          {e.consultas.map((c) => (
            <li key={c.id}>
              <span style={{ minWidth: "8.5rem" }}>{fecha(c.inicio)} · {new Date(c.inicio).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" })}</span>
              <span className={`tag ${c.resultado === "ok" ? "tag-ok" : "tag-error"}`}>{resultadoTxt[c.resultado]}</span>
              {c.resultado === "ok" && <span className="muted">{c.actos_encontrados} actos</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className="seccion" aria-labelledby="h-ed">
        <h2 id="h-ed" style={{ marginBottom: "0.75rem" }}>Tus datos de este expediente</h2>
        {editando
          ? <FormEditar e={e} onListo={() => { setEditando(false); recargar(); }} onCancelar={() => setEditando(false)} />
          : <button className="btn" onClick={() => setEditando(true)}>Editar alias, cliente y etiquetas</button>}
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

const LARGO_SUMILLA = 320;

function ActoItem({ a }: { a: Acto }) {
  const [abierta, setAbierta] = useState(false);
  const larga = a.sumilla.length > LARGO_SUMILLA;
  const f = a.fecha_resolucion ? `Resolución del ${fecha(a.fecha_resolucion)}` : a.proveido ? `Ingreso, proveído ${fecha(a.proveido)}` : "";
  return (
    <li className={`acto ${a.nuevo ? "acto-nuevo" : ""}`}>
      <div className="acto-cab">
        <strong>{a.acto}</strong>
        <span>Resolución {a.resolucion}</span>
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

function FormEditar({ e, onListo, onCancelar }: { e: ExpedienteDetalle; onListo: () => void; onCancelar: () => void }) {
  const [alias, setAlias] = useState(e.alias);
  const [cliente, setCliente] = useState(e.cliente);
  const [etiquetas, setEtiquetas] = useState(e.etiquetas.join(", "));
  const [urgente, setUrgente] = useState(e.urgente);
  const [guardando, setGuardando] = useState(false);

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setGuardando(true);
    await api.editar(e.id, { alias: alias.trim(), cliente: cliente.trim(), urgente, etiquetas: etiquetas.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean) });
    onListo();
  }

  return (
    <form className="editar" onSubmit={enviar}>
      <div className="campo"><label htmlFor="alias">Alias</label><input id="alias" className="input" value={alias} onChange={(x) => setAlias(x.target.value)} /></div>
      <div className="campo"><label htmlFor="cli">Cliente</label><input id="cli" className="input" value={cliente} onChange={(x) => setCliente(x.target.value)} /></div>
      <div className="campo">
        <label htmlFor="eti">Etiquetas</label>
        <input id="eti" className="input" value={etiquetas} onChange={(x) => setEtiquetas(x.target.value)} aria-describedby="eti-a" />
        <span id="eti-a" className="ayuda">Separadas por comas.</span>
      </div>
      <label className="chk"><input type="checkbox" checked={urgente} onChange={(x) => setUrgente(x.target.checked)} />Marcar como urgente</label>
      <div className="editar-acc">
        <button className="btn btn-primary" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
        <button type="button" className="btn" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}
