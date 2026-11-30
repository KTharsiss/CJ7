// Comunicación con la extensión «Seguimiento CEJ» (carpeta extension/ del repositorio).
// La extensión inyecta extension/bridge.js en esta página: escucha window.postMessage y responde igual.

export function versionExtension(): string | null {
  return document.documentElement.dataset.cejExtension ?? null;
}

export function enviarAExtension<T = { ok: boolean }>(tipo: string, job?: unknown, msMax = 5000): Promise<T> {
  return new Promise((resolver, rechazar) => {
    const alRecibir = (e: MessageEvent) => {
      if (e.source !== window || !e.data?.cejapp_resp || e.data.tipo !== tipo) return;
      window.removeEventListener("message", alRecibir);
      clearTimeout(reloj);
      resolver(e.data as T);
    };
    const reloj = setTimeout(() => {
      window.removeEventListener("message", alRecibir);
      rechazar(new Error("La extensión no respondió."));
    }, msMax);
    window.addEventListener("message", alRecibir);
    window.postMessage({ cejapp: true, tipo, job }, window.location.origin);
  });
}
