import { Flag, Plus, RefreshCw, Search, X } from "lucide-react";
import { useMemo, useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { DocumentoConsultante, Expediente, PlazoEscritos } from "../api/types";
import ActualizarTodos from "../components/ActualizarTodos";
import { CargandoLista, ErrorCarga, EstadoSyncTag, Vacio } from "../components/ui";
import DialogoAlta from "../components/DialogoAlta";
import DialogoDocumento from "../components/DialogoDocumento";
import { fecha, hace, mesesEntre, tiempoDesde } from "../lib/format";
import { documentoDePerfil, identidadCompleta } from "../lib/identidad";
import { useAsync } from "../lib/useAsync";

// Sin filtro de plazo, el tiempo sin escritos se resalta desde aquí. Con filtro, desde el plazo elegido.
const ALERTA_POR_DEFECTO: PlazoEscritos = { cantidad: 3, unidad: "meses" };

const textoPlazo = (p: PlazoEscritos) =>
  `${p.cantidad} ${p.unidad === "dias" ? (p.cantidad === 1 ? "día" : "días") : (p.cantidad === 1 ? "mes" : "meses")}`;

export default function Expedientes() {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState("");
  const [etiqueta, setEtiqueta] = useState("");
  const [soloNovedades, setSoloNovedades] = useState(false);
  const [plazoTxt, setPlazoTxt] = useState("");   // lo que escribe el abogado; vacío = sin filtro
  const [unidad, setUnidad] = useState<PlazoEscritos["unidad"]>("meses");
  const cantidad = Math.floor(Number(plazoTxt));
  const plazo: PlazoEscritos | null = plazoTxt.trim() && cantidad > 0 ? { cantidad, unidad } : null;
  const [ventana, setVentana] = useState<"ninguna" | "documento" | "alta">("ninguna");
  const [documento, setDocumento] = useState<DocumentoConsultante | null>(null);
  const [error, setError] = useState<string | null>(null);

  const todos = useAsync(() => api.expedientes(), []);
  // El backend ya los devuelve con los que tienen novedades primero.
  const lista = useAsync(() => api.expedientes({ q, estado, etiqueta, soloNovedades, sinEscritos: plazo }),
    [q, estado, etiqueta, soloNovedades, plazo?.cantidad, plazo?.unidad]);

  const opciones = useMemo(() => {
    const d = todos.datos ?? [];
    return { estados: [...new Set(d.map((e) => e.estado))].sort(), etiquetas: [...new Set(d.flatMap((e) => e.etiquetas))].sort() };
  }, [todos.datos]);

  const filas = lista.datos ?? [];

  // Primera vez: si el perfil aún no tiene los datos que pide el CEJ, se piden antes de agregar.
  async function abrirAlta() {
    try {
      const doc = documentoDePerfil(await api.perfil());
      if (!doc || !identidadCompleta(doc)) { setDocumento(doc); setVentana("documento"); return; }
    } catch { /* si no se puede leer el perfil, se sigue al alta */ }
    setVentana("alta");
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

      <DialogoDocumento abierto={ventana === "documento"} inicial={documento} onCerrar={() => setVentana("ninguna")} onListo={() => setVentana("alta")} />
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
        <div className={`plazo${plazo ? " plazo-activo" : ""}`} role="group" aria-labelledby="plazo-etq">
          <label id="plazo-etq" htmlFor="plazo-n">Sin escritos hace más de</label>
          <input id="plazo-n" className="input plazo-n" type="number" min={1} step={1} inputMode="numeric" placeholder="—"
            value={plazoTxt} onChange={(e) => setPlazoTxt(e.target.value)} />
          <select className="input plazo-u" aria-label="Unidad del plazo" value={unidad}
            onChange={(e) => setUnidad(e.target.value as PlazoEscritos["unidad"])}>
            <option value="dias">días</option>
            <option value="meses">meses</option>
          </select>
          {plazoTxt && (
            <button type="button" className="btn btn-ghost btn-sm btn-icono" onClick={() => setPlazoTxt("")} aria-label="Quitar el plazo" title="Quitar el plazo">
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <label className="chk"><input type="checkbox" checked={soloNovedades} onChange={(e) => setSoloNovedades(e.target.checked)} />Con novedades</label>
      </div>

      {plazo && !lista.cargando && filas.length > 0 && (
        <p className="ayuda filtro-nota">
          {filas.length} {filas.length === 1 ? "expediente" : "expedientes"} sin escritos desde hace más de {textoPlazo(plazo)}, del que lleva más tiempo al que menos. No incluye los que aún no se consultan.
        </p>
      )}

      {error && <ErrorCarga mensaje={error} />}
      {lista.error && <ErrorCarga mensaje={lista.error} reintentar={lista.recargar} />}
      {lista.cargando && !lista.error && <CargandoLista filas={5} />}

      {!lista.cargando && !lista.error && filas.length === 0 && (
        (todos.datos?.length ?? 0) === 0
          ? <Vacio titulo="Aún no sigues ningún expediente"
              texto="Agrega el código de tu primer expediente. Lo consultamos y desde mañana te avisamos de cada cambio, sin que vuelvas a digitarlo en el CEJ."
              accion={<button className="btn btn-primary" onClick={abrirAlta}><Plus aria-hidden="true" />Agregar expediente</button>} />
          : <Vacio titulo="Ningún expediente coincide" texto="Prueba con otra búsqueda o quita algún filtro."
              accion={<button className="btn" onClick={() => { setQ(""); setEstado(""); setEtiqueta(""); setSoloNovedades(false); setPlazoTxt(""); }}>Quitar filtros</button>} />
      )}

      {!lista.cargando && !lista.error && filas.length > 0 && (
        <table className="tabla tabla-click">
          <thead>
            <tr>
              <th>Expediente</th><th>Órgano y etapa</th><th>Último escrito</th><th>Última consulta</th><th>Estado</th><th><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {filas.map((e) => (
              <tr key={e.id} onClick={(ev) => abrirFila(ev, e.id)} className={e.novedades_sin_leer > 0 ? "con-novedad" : undefined}>
                <td className="celda-exp">
                  <Link to={`/expedientes/${e.id}`}>{e.alias || e.codigo}</Link>
                  <span className="codigo">{e.codigo}</span>
                  <span className="partes">{e.demandante} c/ {e.demandado}</span>
                  <div className="fila-tags">
                    {e.novedades_sin_leer > 0 && <mark className="resaltado resaltado-sm">{e.novedades_sin_leer} {e.novedades_sin_leer === 1 ? "novedad" : "novedades"}</mark>}
                    {e.urgente && <span className="tag tag-error"><Flag aria-hidden="true" />Urgente</span>}
                    {e.cuadernos > 1 && <span className="tag">{e.cuadernos} cuadernos</span>}
                    {e.etiquetas.map((t) => <span key={t} className="tag tag-etiqueta">{t}</span>)}
                  </div>
                </td>
                <td className="celda-organo">{e.organo}<span>{e.etapa}</span>{e.juez !== "—" && <span>{e.juez}</span>}</td>
                <td className="celda-escrito"><span className="etq-movil">Último escrito: </span><UltimoEscrito e={e} alerta={plazo ?? ALERTA_POR_DEFECTO} /></td>
                <td className="celda-cuando">{e.ultima_consulta && <span className="etq-movil">Consultado: </span>}{hace(e.ultima_consulta)}</td>
                <td><EstadoSyncTag estado={e.estado_sync} /></td>
                <td className="acc">
                  <button className="btn btn-sm btn-icono" onClick={() => actualizarUno(e)} aria-label={`Actualizar expediente ${e.alias || e.codigo}`} title="Actualizar este expediente">
                    <RefreshCw aria-hidden="true" />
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

// Cuánto hace del último escrito presentado. Resaltado si pasa del plazo de alerta.
function UltimoEscrito({ e, alerta }: { e: Expediente; alerta: PlazoEscritos }) {
  if (!e.ultima_consulta) return <span className="muted">—<span className="sr-only">Sin consultar</span></span>;
  if (!e.ultimo_escrito) return <span className="escrito-viejo">Sin escritos</span>;
  const desde = new Date(e.ultimo_escrito + "T12:00:00");
  const viejo = alerta.unidad === "dias"
    ? (Date.now() - desde.getTime()) / 86_400_000 >= alerta.cantidad
    : mesesEntre(desde, new Date()) >= alerta.cantidad;
  return (
    <>
      <span className={viejo ? "escrito-viejo" : undefined}>{tiempoDesde(e.ultimo_escrito)}</span>
      <span className="escrito-fecha">{fecha(e.ultimo_escrito)}</span>
    </>
  );
}
