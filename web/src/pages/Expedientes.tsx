import { Flag, Plus, RefreshCw, Search } from "lucide-react";
import { useMemo, useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { Expediente } from "../api/types";
import ActualizarTodos from "../components/ActualizarTodos";
import { CargandoLista, ErrorCarga, EstadoSyncTag, Vacio } from "../components/ui";
import DialogoAlta from "../components/DialogoAlta";
import DialogoIdentidad from "../components/DialogoIdentidad";
import { hace } from "../lib/format";
import { identidadActual } from "../lib/identidad";
import { useAsync } from "../lib/useAsync";

export default function Expedientes() {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState("");
  const [etiqueta, setEtiqueta] = useState("");
  const [soloNovedades, setSoloNovedades] = useState(false);
  const [ventana, setVentana] = useState<"ninguna" | "identidad" | "alta">("ninguna");
  const [error, setError] = useState<string | null>(null);

  const todos = useAsync(() => api.expedientes(), []);
  // El backend ya los devuelve con los que tienen novedades primero.
  const lista = useAsync(() => api.expedientes({ q, estado, etiqueta, soloNovedades }), [q, estado, etiqueta, soloNovedades]);

  const opciones = useMemo(() => {
    const d = todos.datos ?? [];
    return { estados: [...new Set(d.map((e) => e.estado))].sort(), etiquetas: [...new Set(d.flatMap((e) => e.etiquetas))].sort() };
  }, [todos.datos]);

  const filas = lista.datos ?? [];

  // Primera vez: sin expedientes y sin datos de identidad en esta sesión, primero se piden los del CEJ.
  function abrirAlta() {
    const primeraVez = (todos.datos?.length ?? 0) === 0 && !identidadActual();
    setVentana(primeraVez ? "identidad" : "alta");
  }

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
          <button className="btn" onClick={abrirAlta} aria-haspopup="dialog">
            <Plus aria-hidden="true" />Agregar expediente
          </button>
          <ActualizarTodos />
        </div>
      </header>

      <DialogoIdentidad abierto={ventana === "identidad"} onCerrar={() => setVentana("ninguna")} onListo={() => setVentana("alta")} />
      <DialogoAlta abierto={ventana === "alta"} onCerrar={() => setVentana("ninguna")}
        onListo={() => { setVentana("ninguna"); todos.recargar(); lista.recargar(); }} />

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
              accion={<button className="btn btn-primary" onClick={abrirAlta}><Plus aria-hidden="true" />Agregar expediente</button>} />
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
