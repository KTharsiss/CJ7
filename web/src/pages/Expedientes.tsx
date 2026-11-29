import { Flag, Plus, RefreshCw, Search } from "lucide-react";
import { useMemo, useState, type FormEvent, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { Expediente } from "../api/types";
import ActualizarTodos from "../components/ActualizarTodos";
import { CargandoLista, ErrorCarga, EstadoSyncTag, Vacio } from "../components/ui";
import { CODIGO_CEJ, hace } from "../lib/format";
import { useAsync } from "../lib/useAsync";

export default function Expedientes() {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState("");
  const [etiqueta, setEtiqueta] = useState("");
  const [soloNovedades, setSoloNovedades] = useState(false);
  const [agregando, setAgregando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const todos = useAsync(() => api.expedientes(), []);
  // El backend ya los devuelve con los que tienen novedades primero.
  const lista = useAsync(() => api.expedientes({ q, estado, etiqueta, soloNovedades }), [q, estado, etiqueta, soloNovedades]);

  const opciones = useMemo(() => {
    const d = todos.datos ?? [];
    return { estados: [...new Set(d.map((e) => e.estado))].sort(), etiquetas: [...new Set(d.flatMap((e) => e.etiquetas))].sort() };
  }, [todos.datos]);

  const filas = lista.datos ?? [];

  async function actualizarUno(e: Expediente) {
    setError(null);
    try {
      await api.iniciarActualizacion([e.id]);
      nav("/actualizar");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // Toda la fila lleva al expediente; se ignora si el clic fue en un botón/enlace o si se está seleccionando texto.
  function abrirFila(ev: MouseEvent<HTMLTableRowElement>, id: number) {
    if ((ev.target as HTMLElement).closest("a, button, input, select, label")) return;
    if (window.getSelection()?.toString()) return;
    nav(`/expedientes/${id}`);
  }

  return (
    <>
      <header className="cab">
        <div>
          <h1>Mis expedientes</h1>
          <p>{todos.datos ? `${todos.datos.length} en seguimiento` : "Cargando…"}</p>
        </div>
        <div className="cab-acc">
          <button className="btn" onClick={() => setAgregando((v) => !v)} aria-expanded={agregando}>
            <Plus aria-hidden="true" />Agregar expediente
          </button>
          <ActualizarTodos />
        </div>
      </header>

      {agregando && <FormAlta onListo={() => { setAgregando(false); todos.recargar(); lista.recargar(); }} onCancelar={() => setAgregando(false)} />}

      <div className="filtros" role="search">
        <div className="buscar">
          <Search aria-hidden="true" />
          <input className="input" type="search" placeholder="Buscar por código, alias, cliente o parte" aria-label="Buscar expedientes"
            value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input" aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="">Todos los estados</option>
          {opciones.estados.map((x) => <option key={x}>{x}</option>)}
        </select>
        <select className="input" aria-label="Etiqueta" value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)}>
          <option value="">Todas las etiquetas</option>
          {opciones.etiquetas.map((x) => <option key={x}>{x}</option>)}
        </select>
        <label className="chk"><input type="checkbox" checked={soloNovedades} onChange={(e) => setSoloNovedades(e.target.checked)} />Con novedades</label>
      </div>

      {error && <ErrorCarga mensaje={error} />}
      {lista.error && <ErrorCarga mensaje={lista.error} reintentar={lista.recargar} />}
      {lista.cargando && !lista.error && <CargandoLista filas={5} />}

      {!lista.cargando && !lista.error && filas.length === 0 && (
        (todos.datos?.length ?? 0) === 0
          ? <Vacio titulo="Aún no sigues ningún expediente"
              texto="Agrega el código de tu primer expediente. Lo consultamos y desde mañana te avisamos de cada cambio, sin que vuelvas a digitarlo en el CEJ."
              accion={<button className="btn btn-primary" onClick={() => setAgregando(true)}><Plus aria-hidden="true" />Agregar expediente</button>} />
          : <Vacio titulo="Ningún expediente coincide" texto="Prueba con otra búsqueda o quita algún filtro."
              accion={<button className="btn" onClick={() => { setQ(""); setEstado(""); setEtiqueta(""); setSoloNovedades(false); }}>Quitar filtros</button>} />
      )}

      {!lista.cargando && !lista.error && filas.length > 0 && (
        <table className="tabla tabla-click">
          <thead>
            <tr>
              <th>Expediente</th><th>Órgano y etapa</th><th>Última consulta</th><th>Estado</th><th><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {filas.map((e) => (
              <tr key={e.id} onClick={(ev) => abrirFila(ev, e.id)} className={e.novedades_sin_leer > 0 ? "con-novedad" : undefined}>
                <td className="celda-exp">
                  <Link to={`/expedientes/${e.id}`}>{e.alias || e.codigo}</Link>
                  <span className="mono">{e.codigo}</span>
                  <span className="partes">{e.demandante} c/ {e.demandado}</span>
                  <div className="fila-tags">
                    {e.novedades_sin_leer > 0 && <span className="tag tag-nuevo"><span className="punto" aria-hidden="true" />{e.novedades_sin_leer} {e.novedades_sin_leer === 1 ? "novedad" : "novedades"}</span>}
                    {e.urgente && <span className="tag tag-error"><Flag aria-hidden="true" />Urgente</span>}
                    {e.cuadernos > 1 && <span className="tag">{e.cuadernos} cuadernos</span>}
                    {e.etiquetas.map((t) => <span key={t} className="tag">{t}</span>)}
                  </div>
                </td>
                <td>{e.organo}<span className="muted" style={{ display: "block", fontSize: "0.8125rem" }}>{e.etapa}{e.juez !== "—" ? ` · ${e.juez}` : ""}</span></td>
                <td className="muted">{hace(e.ultima_consulta)}</td>
                <td><EstadoSyncTag estado={e.estado_sync} /></td>
                <td className="acc">
                  <button className="btn btn-sm" onClick={() => actualizarUno(e)} aria-label={`Actualizar expediente ${e.alias || e.codigo}`}>
                    <RefreshCw aria-hidden="true" />Actualizar expediente
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function FormAlta({ onListo, onCancelar }: { onListo: () => void; onCancelar: () => void }) {
  const [codigo, setCodigo] = useState("");
  const [cliente, setCliente] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const c = codigo.trim().toUpperCase();
    if (!CODIGO_CEJ.test(c)) { setError("El código debe tener 7 partes, por ejemplo 00376-2016-0-1706-JR-CO-08."); return; }
    setError(null); setEnviando(true);
    try { await api.agregar(c, cliente.trim()); onListo(); }
    catch (err) { setError((err as Error).message); setEnviando(false); }
  }

  return (
    <form className="editar" onSubmit={enviar} style={{ marginBottom: "1.25rem" }} noValidate>
      <div className="campo">
        <label htmlFor="codigo">Código del expediente</label>
        <input id="codigo" className="input mono" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="00376-2016-0-1706-JR-CO-08"
          aria-invalid={!!error} aria-describedby="codigo-ayuda" autoFocus />
        <span id="codigo-ayuda" className={error ? "error-txt" : "ayuda"}>{error ?? "Tal como aparece en el CEJ."}</span>
      </div>
      <div className="campo">
        <label htmlFor="cliente">Cliente <span className="muted">(opcional)</span></label>
        <input id="cliente" className="input" value={cliente} onChange={(e) => setCliente(e.target.value)} />
      </div>
      <div className="editar-acc">
        <button className="btn btn-primary" disabled={enviando}>{enviando ? "Agregando…" : "Agregar"}</button>
        <button type="button" className="btn" onClick={onCancelar}>Cancelar</button>
      </div>
      <p className="ayuda">¿Tienes muchos? La carga por CSV (código, cliente) estará disponible pronto.</p>
    </form>
  );
}
