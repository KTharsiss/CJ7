import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// El backend (FastAPI) corre aparte; en desarrollo se redirige /api/v1 para evitar CORS.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api/v1": "http://127.0.0.1:8000" } },
});
