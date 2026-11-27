import { useAuth } from "../auth";
import { diasHasta, fecha } from "../lib/format";

export default function Configuracion() {
  const { usuario, salir } = useAuth();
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

      <section className="panel" aria-labelledby="h-cta">
        <h2 id="h-cta">Cuenta</h2>
        <dl className="datos" style={{ border: 0, padding: 0, background: "none", margin: "0.75rem 0 1rem" }}>
          <div><dt>Nombre</dt><dd>{usuario.nombre}</dd></div>
          <div><dt>Correo</dt><dd>{usuario.email}</dd></div>
        </dl>
        <button className="btn" onClick={() => salir()}>Cerrar sesión</button>
      </section>

      <section className="panel" aria-labelledby="h-av">
        <h2 id="h-av">Avisos por correo</h2>
        <label className="chk" style={{ marginTop: "0.5rem" }}><input type="checkbox" defaultChecked />Recibir el resumen diario de novedades</label>
        <p className="ayuda">Se envía por la mañana, solo si hubo cambios.</p>
      </section>
    </>
  );
}
