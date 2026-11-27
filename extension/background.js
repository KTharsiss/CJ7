// Service worker: abre la pestaña del CEJ, guarda el trabajo en curso y reenvía llamadas al servidor local.
const SERVIDOR = "http://127.0.0.1:8000";
const CEJ_URL = "https://cej.pj.gob.pe/cej/forms/busquedaform.html";

const leer = async () => (await chrome.storage.session.get("st")).st || null;
const guardar = (st) => chrome.storage.session.set({ st });
const limpiar = () => chrome.storage.session.remove("st");

async function cerrarPestana(st) {
  if (st && st.tabId != null) { try { await chrome.tabs.remove(st.tabId); } catch (_) {} }
}

chrome.runtime.onMessage.addListener((m, sender, enviar) => {
  (async () => {
    const st = await leer();
    switch (m.t) {
      case "ping": return enviar({ ok: true });
      case "abrir": {
        await cerrarPestana(st);
        const tab = await chrome.tabs.create({ url: CEJ_URL, active: false });
        await guardar({ job: m.job, tabId: tab.id, fase: "abierto", intentos: 0, t: Date.now() });
        return enviar({ ok: true });
      }
      case "identidad":   // datos del documento escritos en la interfaz (no pasan por el servidor)
        if (st && m.job && m.job.identidad) { st.job.identidad = m.job.identidad; await guardar(st); return enviar({ ok: true }); }
        return enviar({ ok: false });
      case "cancelar": case "fin":
        await cerrarPestana(st); await limpiar();
        return enviar({ ok: true });
      case "esJob":
        if (st && sender.tab && sender.tab.id === st.tabId) return enviar(st);
        return enviar({ job: null });
      case "setFase":
        if (st) { Object.assign(st, m.cambios, { t: Date.now() }); await guardar(st); }
        return enviar({ ok: true });
      case "foco":
        if (st && st.tabId != null) {
          const tab = await chrome.tabs.update(st.tabId, { active: true });
          if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
        }
        return enviar({ ok: true });
      case "api": {
        try {
          const r = await fetch(SERVIDOR + m.path, {
            method: m.method || "GET",
            headers: { "Content-Type": "application/json" },
            body: m.body ? JSON.stringify(m.body) : undefined,
          });
          return enviar(await r.json());
        } catch (e) { return enviar({ ok: false, error: String(e), cancelar: false }); }
      }
      default: return enviar({ ok: false });
    }
  })();
  return true;
});

// Si el CEJ abre el detalle en una pestaña nueva, seguimos con esa.
chrome.tabs.onCreated.addListener(async (tab) => {
  const st = await leer();
  if (st && tab.openerTabId === st.tabId) { st.tabId = tab.id; await guardar(st); }
});
