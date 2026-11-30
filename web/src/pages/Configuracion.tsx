import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Perfil } from "../api/types";
import { useAuth } from "../auth";
import FormDocumento from "../components/FormDocumento";
import { ErrorCarga } from "../components/ui";
import { diasHasta, fecha } from "../lib/format";
import { borrarCopiaLocal, documentoDePerfil, perfilDeDocumento, tiposDocumento } from "../lib/identidad";

export default function Configuracion() {
  const { usuario, salir, refrescar } = useAuth();
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    borrarCopiaLocal(); // el documento ya no se guarda en el navegador, sino en el perfil
    api.perfil().then(setPerfil).catch((e: Error) => setError(e.message));
  }, []);

  if (!usuario) return null;
  const dias = diasHasta(usuario.plan_vence);
  const vencido = dias < 0;
  const porVencer = !vencido && dias <= 14;

  return (
    <>
      <header className="cab"><div><h1>Configuración y plan</h1></div></header>

      <section className="panel" aria-labelledby="h-plan">
        <h2 id="h-plan">Tu plan</h2>
        <p style={{ margin: "0.5rem 0" }}>
          Plan <strong>{usuario.plan}</strong>{" "}
          <span className={`tag ${vencido ? "tag-error" : porVencer ? "tag-nuevo" : "tag-ok"}`}>
            {vencido ? "Vencido" : porVencer ? `Vence en ${dias} días` : "Vigente"}
          </span>
        </p>
        <p className="muted">{vencido ? "Venció" : "Vence"} el {fecha(usuario.plan_vence)}.</p>
        {vencido && <div className="aviso aviso-error" style={{ marginTop: "0.9rem" }}>Con el plan vencido no se actualizan tus expedientes. Renuévalo para volver a recibir novedades.</div>}
        <p className="ayuda" style={{ marginTop: "0.9rem" }}>El cobro y la renovación se coordinan con nosotros por ahora.</p>
      </section>

      {error && <ErrorCarga mensaje={error} />}
      {perfil && (
        <MisDatos perfil={perfil} onGuardado={async (p) => { setPerfil(p); await refrescar(); }} />
      )}

      <CambiarClave />

      <section className="panel" aria-labelledby="h-av">
        <h2 id="h-av">Avisos por correo</h2>
        <label className="chk" style={{ marginTop: "0.5rem" }}><input type="checkbox" defaultChecked />Recibir el resumen diario de novedades</label>
        <p className="ayuda">Se envía por la mañana, solo si hubo cambios.</p>
      </section>

      <section className="panel">
        <button className="btn" onClick={() => salir()}>Cerrar sesión</button>
      </section>
    </>
  );
}

const oculto = (n: string) => (n.length > 3 ? "•".repeat(n.length - 3) + n.slice(-3) : n);
const textoTipo = (t: string | null) => tiposDocumento.find((x) => x.valor === t)?.texto ?? "DNI";

// Datos del abogado: su nombre y lo que pide el CEJ para validar a quien consulta.
function MisDatos({ perfil, onGuardado }: { perfil: Perfil; onGuardado: (p: Perfil) => Promise<void> }) {
  const [editando, setEditando] = useState<"nombre" | "documento" | null>(null);
  const [nombre, setNombre] = useState(perfil.nombre);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const doc = documentoDePerfil(perfil);
  const completo = !!(perfil.numero_documento && perfil.fecha_emision && perfil.fecha_nacimiento &&
    (perfil.tipo_documento === "CE" || perfil.codigo_verificacion));

  async function guardarNombre(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try { await onGuardado(await api.editarPerfil({ nombre: nombre.trim() })); setEditando(null); setAviso("Nombre guardado."); }
    catch (er) { setError((er as Error).message); }
  }

  return (
    <section className="panel" aria-labelledby="h-datos">
      <h2 id="h-datos">Mis datos</h2>
      {aviso && <div className="aviso" role="status" style={{ margin: "0.75rem 0 0" }}>{aviso}</div>}

      <h3 className="sub">Cuenta</h3>
      {editando === "nombre" ? (
        <form className="doc-form" onSubmit={guardarNombre}>
          <div className="campo">
            <label htmlFor="p-nombre">Nombre</label>
            <input id="p-nombre" className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
          </div>
          {error && <div className="aviso aviso-error" role="alert" style={{ margin: 0 }}>{error}</div>}
          <div className="editar-acc">
            <button className="btn btn-primary" disabled={!nombre.trim()}>Guardar</button>
            <button type="button" className="btn" onClick={() => { setNombre(perfil.nombre); setEditando(null); setError(null); }}>Cancelar</button>
          </div>
        </form>
      ) : (
        <>
          <dl className="datos datos-planos">
            <div><dt>Nombre</dt><dd>{perfil.nombre}</dd></div>
            <div><dt>Correo</dt><dd>{perfil.email}</dd></div>
          </dl>
          <button className="btn btn-sm" onClick={() => { setAviso(null); setEditando("nombre"); }}>Cambiar nombre</button>
        </>
      )}

      <h3 className="sub">Para validar tu identidad en el CEJ</h3>
      <p className="muted" style={{ margin: "0 0 0.75rem" }}>
        El CEJ a veces pide el documento de quien consulta. Con estos datos la consulta lo completa sola y no te los vuelve a pedir.
      </p>
      {editando === "documento" ? (
        <FormDocumento inicial={doc} textoBoton="Guardar" error={error}
          onCancelar={() => { setEditando(null); setError(null); }}
          onEnviar={async (d) => {
            setError(null);
            try { await onGuardado(await api.editarPerfil(perfilDeDocumento(d))); setEditando(null); setAviso("Datos del documento guardados."); }
            catch (er) { setError((er as Error).message); }
          }} />
      ) : (
        <>
          {doc ? (
            <dl className="datos datos-planos">
              <div><dt>Documento</dt><dd>{textoTipo(perfil.tipo_documento)} {oculto(perfil.numero_documento ?? "")}</dd></div>
              {perfil.tipo_documento !== "CE" && <div><dt>Código de verificación</dt><dd>{perfil.codigo_verificacion ? "•" : "—"}</dd></div>}
              <div><dt>Fecha de emisión</dt><dd>{fecha(perfil.fecha_emision)}</dd></div>
              <div><dt>Fecha de nacimiento</dt><dd>{fecha(perfil.fecha_nacimiento)}</dd></div>
            </dl>
          ) : <p className="muted" style={{ marginBottom: "0.75rem" }}>Aún no los has guardado.</p>}
          {doc && !completo && <div className="aviso" style={{ marginBottom: "0.75rem" }}>Faltan datos: complétalos para que la consulta no te los pida.</div>}
          <button className="btn btn-sm" onClick={() => { setAviso(null); setError(null); setEditando("documento"); }}>
            {doc ? "Corregir datos del documento" : "Agregar datos del documento"}
          </button>
        </>
      )}
    </section>
  );
}

function CambiarClave() {
  const [abierto, setAbierto] = useState(false);
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetida, setRepetida] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (nueva.length < 8) { setError("La contraseña nueva debe tener al menos 8 caracteres."); return; }
    if (nueva !== repetida) { setError("Las contraseñas nuevas no coinciden."); return; }
    try {
      await api.cambiarClave(actual, nueva);
      setListo(true); setAbierto(false); setActual(""); setNueva(""); setRepetida("");
    } catch (er) { setError((er as Error).message); }
  }

  return (
    <section className="panel" aria-labelledby="h-clave">
      <h2 id="h-clave">Contraseña</h2>
      {listo && <div className="aviso" role="status" style={{ margin: "0.75rem 0" }}>Contraseña cambiada.</div>}
      {abierto ? (
        <form className="doc-form" onSubmit={enviar} style={{ marginTop: "0.75rem" }}>
          <div className="campo"><label htmlFor="c-act">Contraseña actual</label>
            <input id="c-act" className="input" type="password" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} /></div>
          <div className="campo"><label htmlFor="c-nue">Contraseña nueva</label>
            <input id="c-nue" className="input" type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} aria-describedby="c-nue-a" />
            <span id="c-nue-a" className="ayuda">Mínimo 8 caracteres.</span></div>
          <div className="campo"><label htmlFor="c-rep">Repite la contraseña nueva</label>
            <input id="c-rep" className="input" type="password" autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} /></div>
          {error && <div className="aviso aviso-error" role="alert" style={{ margin: 0 }}>{error}</div>}
          <div className="editar-acc">
            <button className="btn btn-primary" disabled={!actual || !nueva || !repetida}>Cambiar contraseña</button>
            <button type="button" className="btn" onClick={() => { setAbierto(false); setError(null); }}>Cancelar</button>
          </div>
        </form>
      ) : (
        <button className="btn btn-sm" style={{ marginTop: "0.75rem" }} onClick={() => { setListo(false); setAbierto(true); }}>Cambiar contraseña</button>
      )}
    </section>
  );
}
