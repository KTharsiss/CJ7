import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import Shell from "./components/Shell";
import Actualizar from "./pages/Actualizar";
import Configuracion from "./pages/Configuracion";
import CuadernoActos from "./pages/CuadernoActos";
import Detalle from "./pages/Detalle";
import Expedientes from "./pages/Expedientes";
import Login from "./pages/Login";
import Novedades from "./pages/Novedades";

function Privado() {
  const { usuario, listo } = useAuth();
  if (!listo) return null;
  return usuario ? <Shell /> : <Navigate to="/entrar" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/entrar" element={<Login />} />
      <Route element={<Privado />}>
        <Route index element={<Navigate to="/novedades" replace />} />
        <Route path="/novedades" element={<Novedades />} />
        <Route path="/expedientes" element={<Expedientes />} />
        <Route path="/expedientes/:id" element={<Detalle />} />
        <Route path="/expedientes/:id/cuadernos/:cid" element={<CuadernoActos />} />
        <Route path="/actualizar" element={<Actualizar />} />
        <Route path="/configuracion" element={<Configuracion />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

