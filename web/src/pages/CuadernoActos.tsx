import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { Acto, Cuaderno, ExpedienteDetalle } from "../api/types";
import { CargandoLista, ErrorCarga, Migas, Vacio } from "../components/ui";
import { useAsync } from "../lib/useAsync";
import { ActoItem } from "./Detalle";

const PAGINA = 15;

export default function CuadernoActos() {
  const { id, cid } = useParams();
  const exp = useAsync(() => api.expediente(Number(id)), [id]);
  const actos = useAsync(() => api.actosCuaderno(Number(cid)), [cid]);

  const e = exp.datos;
  const c = e?.cuadernos.find((x) => x.id === Number(cid));
  const migas = [
    { a: "/expedientes", t: "Mis expedientes" },
    ...(e ? [{ a: `/expedientes/${e.id}`, t: e.alias || e.codigo }] : []),
    ...(c ? [{ t: `Cuaderno ${c.nombre}` }] : []),
  ];

  const error = exp.error ?? actos.error ?? (e && !c ? "Este cuaderno no pertenece al expediente." : null);
  if (error) return <><Migas items={migas} /><ErrorCarga mensaje={error} reintentar={() => { exp.recargar(); actos.recargar(); }} /></>;
  if (!e || !c) return <><Migas items={migas} /><CargandoLista filas={5} /></>;

  return (
    <>
      <Migas items={migas} />
      <header className="caratula">
        <div>
          <h1>Cuaderno {c.nombre}</h1>
          <p className="caratula-codigo">{c.codigo}</p>
          <p className="caratula-partes">{e.alias || e.codigo} · {c.actos} {c.actos === 1 ? "acto" : "actos"}</p>
        </div>
      </header>

      {e.cuadernos.length > 1 && <Pestanas e={e} actual={c} />}

      <section className="seccion" aria-labelledby="h-actos" aria-busy={actos.cargando}>
        <h2 id="h-actos">Actos del cuaderno</h2>
        {actos.cargando || !actos.datos
          ? <CargandoLista filas={5} />
          : <ListaActos key={c.id} actos={actos.datos} />}
      </section>
    </>
  );
}

function Pestanas({ e, actual }: { e: ExpedienteDetalle; actual: Cuaderno }) {
  return (
    <nav className="pest-cuad" aria-label="Cuadernos del expediente">
      {e.cuadernos.map((c) => (
        <Link key={c.id} to={`/expedientes/${e.id}/cuadernos/${c.id}`} replace aria-current={c.id === actual.id ? "page" : undefined}>
          {c.nombre}
          <span className="muted">{c.actos}</span>
          {c.actos_nuevos > 0 && <span className="punto" aria-label={`${c.actos_nuevos} nuevos`} />}
        </Link>
      ))}
    </nav>
  );
}

function ListaActos({ actos }: { actos: Acto[] }) {
  const [visibles, setVisibles] = useState(PAGINA);
  if (actos.length === 0) return <Vacio titulo="Sin actos" texto="Este cuaderno todavía no registra actos en el CEJ." />;
  return (
    <>
      <p className="ayuda">Del más reciente al más antiguo, hasta la sumilla. {actos.length} en total.</p>
      <ol className="linea">
        {actos.slice(0, visibles).map((a) => <ActoItem key={a.id} a={a} />)}
      </ol>
      {visibles < actos.length && (
        <button className="btn" onClick={() => setVisibles((v) => v + PAGINA)}>
          Mostrar {Math.min(PAGINA, actos.length - visibles)} más antiguos
        </button>
      )}
    </>
  );
}
