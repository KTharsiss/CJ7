// Service worker: abre la pestaña del CEJ para cada trabajo, lo guarda mientras dura
// y reenvía las llamadas del content script al backend (con el token del trabajo).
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
      case "ping": return enviar({ ok: true, version: chrome.runtime.getManifest().version });

      case "abrir": {   // la web /actualizar pasa un trabajo nuevo
        if (st && st.job && st.job.id === m.job.id) return enviar({ ok: true, ya: true });
        await cerrarPestana(st);
        const tab = await chrome.tabs.create({ url: m.job.cej_url || CEJ_URL, active: false });
        await guardar({ job: m.job, tabId: tab.id, fase: "abierto", intentos: 0, t: Date.now() });
        return enviar({ ok: true });
      }

      case "identidad":   // documento escrito en la web: llega aquí directo, sin pasar por el servidor
        if (st && m.job && m.job.identidad) { st.job.identidad = m.job.identidad; await guardar(st); return enviar({ ok: true }); }
        return enviar({ ok: false });

      case "olvidarIdentidad":   // el CEJ rechazó el documento: se pedirá otra vez en la web
        if (st && st.job) { delete st.job.identidad; await guardar(st); }
        return enviar({ ok: true });

      case "cancelar": case "fin":
        await cerrarPestana(st); await limpiar();
        return enviar({ ok: true });

      case "esJob":   // ¿esta pestaña del CEJ es la del trabajo en curso?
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
        if (!st || !st.job) return enviar({ ok: false, cancelar: true });
        try {
          const r = await fetch(st.job.api + m.path, {
            method: m.method || "GET",
            headers: { "Content-Type": "application/json", "X-CEJ-Token": st.job.token },
            body: m.body ? JSON.stringify(m.body) : undefined,
          });
          if (r.status === 404) return enviar({ ok: false, cancelar: true });   // el trabajo ya no existe
          return enviar(await r.json());
        } catch (e) { return enviar({ ok: false, error: String(e) }); }
      }
      default: return enviar({ ok: false });
    }
  })();
  return true;
});

// Si el CEJ abre el detalle en una pestaña nueva, el trabajo sigue en esa.
chrome.tabs.onCreated.addListener(async (tab) => {
  const st = await leer();
  if (st && tab.openerTabId === st.tabId) { st.tabId = tab.id; await guardar(st); }
});

// Al arrancar el navegador, la pestaña de la app puede cargarse ANTES que la extensión y quedarse sin
// bridge.js (la web diría «no tiene la extensión»). Se inyecta en las pestañas de la app ya abiertas.
const APP = ["http://localhost:5173/*", "http://127.0.0.1:5173/*"];
async function conectarPestanasDeLaApp() {
  const tabs = await chrome.tabs.query({ url: APP });
  for (const t of tabs) {
    try { await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["bridge.js"] }); } catch (_) {}
  }
}
chrome.runtime.onStartup.addListener(conectarPestanasDeLaApp);
chrome.runtime.onInstalled.addListener(conectarPestanasDeLaApp);
// Cargada con --load-extension, la extensión aparece DESPUÉS de que la pestaña inicial terminó de cargar:
// cada vez que arranca este service worker se revisan las pestañas de la app durante unos segundos.
for (const ms of [0, 1500, 4000, 8000]) setTimeout(() => conectarPestanasDeLaApp().catch(() => {}), ms);
// Y cada vez que una pestaña de la app termina de cargar (cubre el arranque: la pestaña inicial aparece
// después de onStartup). bridge.js se protege contra la doble carga.
const ES_APP = /^http:\/\/(localhost|127\.0\.0\.1):5173\//;
chrome.tabs.onUpdated.addListener((tabId, cambio, tab) => {
  if (cambio.status === "complete" && tab.url && ES_APP.test(tab.url)) {
    chrome.scripting.executeScript({ target: { tabId }, files: ["bridge.js"] }).catch(() => {});
  }
});
