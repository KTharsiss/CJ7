// Puente entre la interfaz local (127.0.0.1:8000) y el service worker de la extensión.
window.addEventListener("message", async (e) => {
  const d = e.data;
  if (e.source !== window || !d || !d.cejapp) return;
  const responder = (extra) => window.postMessage({ cejapp_resp: true, tipo: d.tipo, ...extra }, "*");
  if (d.tipo === "ping") return window.postMessage({ cejapp_resp: true, tipo: "pong" }, "*");
  if (d.tipo === "pong") return;
  try {
    const r = await chrome.runtime.sendMessage({ t: d.tipo, job: d.job });
    responder({ ...r, id: d.job && d.job.id });
  } catch (err) {
    responder({ ok: false, error: String(err) });
  }
});
