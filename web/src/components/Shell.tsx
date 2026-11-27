import { FolderOpen, Inbox, LogOut, RefreshCw, Settings } from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth";
import { useAsync } from "../lib/useAsync";

export default function Shell() {
  const { usuario, salir } = useAuth();
  const nav = useNavigate();
  const { pathname } = useLocation();
  // Se vuelve a pedir al cambiar de pantalla para que el contador no quede desfasado.
  const sinLeer = useAsync(() => api.novedades(true), [pathname]).datos?.length ?? 0;

  const enlaces = (
    <>
      <NavLink to="/novedades" end>
        <Inbox aria-hidden="true" />
        Novedades
        {sinLeer > 0 && <span className="tag tag-nuevo cuenta" aria-label={`${sinLeer} sin leer`}>{sinLeer}</span>}
      </NavLink>
      <NavLink to="/expedientes">
        <FolderOpen aria-hidden="true" />
        Mis expedientes
      </NavLink>
      <NavLink to="/configuracion">
        <Settings aria-hidden="true" />
        Configuración y plan
      </NavLink>
    </>
  );

  return (
    <div className="app">
      <aside className="rail">
        <div className="marca"><span className="marca-sello" aria-hidden="true">§</span>Seguimiento CEJ</div>
        <nav className="nav" aria-label="Principal">{enlaces}</nav>
        <div className="rail-pie">
          <button className="btn btn-primary" onClick={() => nav("/actualizar")}>
            <RefreshCw aria-hidden="true" />Actualizar ahora
          </button>
          <div className="yo"><strong>{usuario?.nombre}</strong>{usuario?.email}</div>
          <button className="btn btn-ghost btn-sm" onClick={() => salir()} style={{ justifyContent: "flex-start" }}>
            <LogOut aria-hidden="true" />Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="main"><div className="main-in"><Outlet /></div></main>

      <nav className="pestanas" aria-label="Principal">
        <NavLink to="/novedades" end><Inbox aria-hidden="true" />Novedades{sinLeer > 0 && <span className="punto" />}</NavLink>
        <NavLink to="/expedientes"><FolderOpen aria-hidden="true" />Expedientes</NavLink>
        <NavLink to="/actualizar"><RefreshCw aria-hidden="true" />Actualizar</NavLink>
        <NavLink to="/configuracion"><Settings aria-hidden="true" />Cuenta</NavLink>
      </nav>
    </div>
  );
}
