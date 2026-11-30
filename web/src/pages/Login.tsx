import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { modoMock } from "../api/client";
import { useAuth } from "../auth";

export default function Login() {
  const { usuario, entrar } = useAuth();
  const [email, setEmail] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (usuario) return <Navigate to="/novedades" replace />;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    try { await entrar(email.trim(), clave); }
    catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }

  return (
    <div className="login">
      <div className="login-caja">
        <div className="marca"><span className="marca-sello" aria-hidden="true">§</span>Seguimiento CEJ</div>
        <h1>Entra a tu cartera</h1>
        <p className="muted">Tus expedientes, actualizados cada mañana.</p>
        <form onSubmit={enviar} noValidate>
          {error && <div className="aviso aviso-error" role="alert">{error}</div>}
          <div className="campo">
            <label htmlFor="email">Correo</label>
            <input id="email" className="input" type="email" autoComplete="email" required value={email}
              onChange={(e) => setEmail(e.target.value)} aria-invalid={!!error} placeholder="nombre@correo.pe" />
          </div>
          <div className="campo">
            <label htmlFor="clave">Contraseña</label>
            <input id="clave" className="input" type="password" autoComplete="current-password" required value={clave}
              onChange={(e) => setClave(e.target.value)} aria-invalid={!!error} />
            <a href="#recuperar" className="ayuda" onClick={(e) => e.preventDefault()}>Olvidé mi contraseña</a>
          </div>
          <button className="btn btn-primary" disabled={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
          {modoMock && <p className="ayuda">Modo de prueba: cualquier correo y una contraseña de 4 o más caracteres.</p>}
        </form>
      </div>
    </div>
  );
}
