// Puente entre la web (localhost:5173) y el service worker de la extensión.
// La web manda {cejapp: true, tipo, job} con window.postMessage y recibe {cejapp_resp: true, tipo, ...}.
// Puede llegar dos veces (content script + inyección al arrancar): la segunda no hace nada.
(() => {
  if (window.__cejPuente) return;
  window.__cejPuente = true;
  window.addEventListener("message", async (e) => {
    const d = e.data;
    if (e.source !== window || !d || !d.cejapp) return;
    const responder = (extra) => window.postMessage({ cejapp_resp: true, tipo: d.tipo, ...extra }, "*");
    try {
      const r = await chrome.runtime.sendMessage({ t: d.tipo, job: d.job });
      responder({ ...r, id: d.job && d.job.id });
    } catch (err) {
      responder({ ok: false, error: String(err) });
    }
  });
  // Señal de vida para que la web sepa que la extensión está instalada.
  document.documentElement.dataset.cejExtension = chrome.runtime.getManifest().version;
})();
