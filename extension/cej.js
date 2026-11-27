// Content script en el CEJ. Solo actúa en la pestaña que abrió la extensión para un trabajo.
// Rellena el formulario, envía la imagen del CAPTCHA a la interfaz local, escribe lo que tú
// tecleas allí, pulsa Consultar y manda el reporte. No resuelve CAPTCHAs ni pasa verificaciones.
(() => {
  // Selectores del formulario (tomados de un volcado anterior; ajusta aquí si el CEJ cambia).
  const SEL = {
    tab: "a[title='Por código de expediente']",
    campos: {
      expediente: "#cod_expediente", anio: "#cod_anio", incidente: "#cod_incidente",
      distprov: "#cod_distprov", organo: "#cod_organo", especialidad: "#cod_especialidad",
      instancia: "#cod_instancia",
    },
    img: "#captcha_image", recargar: "#btnReload", input: "#codigoCaptcha",
    parte: "#parte",   // obligatorio: apellidos o razón social de una de las partes
    consultar: "#consultarExpedientes",
    id: { numero: "#numDocumento", tipo: "#tipoDocumento", verif: "#codVerificacion",
          emision: "#fechaEmision", nacimiento: "#fechaNacimiento", validar: "#btnValidarConsultante" },
    detalleForm: 'form[action*="detalleform.html"]', informe: "#gridRE",
    detalle: "button[title*='detalle' i], a[title*='detalle' i], input[title*='detalle' i]",
  };
  // true: la extensión pulsa CONSULTAR tras escribir el CAPTCHA. false: lo pulsas tú.
  const AUTO_CLICK = true;
  const MAX_INTENTOS = 3;
  const ESPERA_RESULTADO_MS = 60000;

  const bg = (m) => chrome.runtime.sendMessage(m);
  const api = (path, method = "GET", body) => bg({ t: "api", path, method, body });
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => !!el && el.getClientRects().length > 0;
  const q = (s) => document.querySelector(s);
  const texto = () => (document.body ? document.body.innerText : "");

  const bloqueado = () => {
    const t = (document.title + " " + texto().slice(0, 3000)).toLowerCase();
    return t.includes("radware") || t.includes("verifying your browser") || t.includes("anomaly detected");
  };
  const hayReporte = () => {
    const t = texto().toUpperCase();
    return t.includes("REPORTE DE EXPEDIENTE")
      && (!!q(SEL.informe) || t.includes("PARTES PROCESALES") || t.includes("SEGUIMIENTO DEL EXPEDIENTE"));
  };

  function poner(el, valor) {
    if (!el) return false;
    if (el.tagName === "SELECT") {
      const num = /^\d+$/.test(valor) ? parseInt(valor, 10) : null;
      const op = [...el.options].find((o) => o.value === valor)
        || [...el.options].find((o) => num !== null && /^\d+$/.test(o.value) && parseInt(o.value, 10) === num)
        || [...el.options].find((o) => o.text.trim().toUpperCase().startsWith(valor.toUpperCase()));
      if (!op) return false;
      el.value = op.value;
    } else {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      set.call(el, valor);
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  async function rellenar(job) {
    const c = job.codigo;
    const pestana = q(SEL.tab);
    if (pestana) { pestana.click(); await dormir(600); }
    const faltan = [];
    for (const [k, sel] of Object.entries(SEL.campos)) {
      if (!poner(q(sel), String(c[k] ?? ""))) faltan.push(k);
    }
    const parte = (job.cliente || "").trim().toUpperCase();
    if (!parte || !poner(q(SEL.parte), parte)) faltan.push("parte");
    return faltan;
  }

  async function fotoCaptcha() {
    for (let i = 0; i < 30; i++) {
      const img = q(SEL.img);
      if (img && img.complete && img.naturalWidth > 0) {
        const cv = document.createElement("canvas");
        cv.width = img.naturalWidth; cv.height = img.naturalHeight;
        cv.getContext("2d").drawImage(img, 0, 0);
        return cv.toDataURL("image/png");
      }
      await dormir(300);
    }
    return null;
  }

  let identidadHecha = false;
  let pedidaIdentidad = false;
  async function rellenarIdentidad(d) {
    const I = SEL.id;
    poner(q(I.tipo), d.tipo || "DNI");
    await dormir(500);
    poner(q(I.numero), String(d.numero));
    if ((d.tipo || "DNI") === "DNI" && d.verificador != null) poner(q(I.verif), String(d.verificador));
    if (d.emision) poner(q(I.emision), d.emision);          // AAAA-MM-DD
    if (d.nacimiento) poner(q(I.nacimiento), d.nacimiento); // AAAA-MM-DD
    await dormir(300);
    const b = q(I.validar);
    if (b && !b.disabled) b.click();
  }

  let tClick = 0;
  function diagnostico() {
    const vis = [...document.querySelectorAll(".modal, [class*=alert], [class*=error], [class*=mensaje], [id*=mensaje], [id*=error]")]
      .filter(visible).map((e) => (e.id || e.className) + ": " + e.innerText.replace(/\s+/g, " ").slice(0, 150)).slice(0, 6);
    const rec = performance.getEntriesByType("resource").filter((r) => r.startTime >= tClick)
      .map((r) => r.name.replace(location.origin, "")).slice(-8);
    return JSON.stringify({ visibles: vis, recursos: rec });
  }

  let avisoVerif = false;
  let primera = true;

  async function paso() {
    const j = await bg({ t: "esJob" });
    if (!j || !j.job) return "fin";
    const id = j.job.id;
    const evento = (tipo, extra = {}) => api("/ext/evento", "POST", { id, tipo, ...extra });
    const fase = (cambios) => bg({ t: "setFase", cambios });

    // Si la página se recargó mientras esperábamos el CAPTCHA, la imagen enviada ya no vale.
    if (primera) { primera = false; if (j.fase === "captcha") { await fase({ fase: "abierto" }); j.fase = "abierto"; } }

    if (bloqueado()) {
      if (!avisoVerif) {
        avisoVerif = true;
        await evento("verificacion", { detalle: "Completa la verificación en la pestaña del CEJ (se trajo al frente)" });
        await bg({ t: "foco" });
      }
      return "seguir";
    }
    if (visible(q(SEL.id.numero))) {                 // ventana "Validación de identidad del consultante"
      const d = j.job.identidad;
      if (!identidadHecha) {
        if (d && d.numero) {
          identidadHecha = true;
          await evento("progreso", { detalle: "Validando identidad del consultante…" });
          await rellenarIdentidad(d);
          await fase({});                              // reinicia el reloj de espera
        } else if (!pedidaIdentidad) {
          pedidaIdentidad = true;                      // la interfaz muestra el formulario del documento
          await evento("identidad");
        }
      } else if (Date.now() - j.t > 20000 && !avisoVerif) {
        avisoVerif = true;
        await evento("verificacion", { detalle: "La validación de identidad no avanzó: complétala tú en la pestaña" });
        await bg({ t: "foco" });
      }
      return "seguir";
    }
    identidadHecha = false;
    pedidaIdentidad = false;
    avisoVerif = false;

    if (hayReporte()) {
      await evento("reporte", { html: "<!doctype html>" + document.documentElement.outerHTML });
      await bg({ t: "fin" });
      return "fin";
    }

    const formulario = visible(q(SEL.campos.expediente)) || !!q(SEL.tab);

    if (j.fase === "consultado") {
      const sub = SEL.detalleForm + " button, " + SEL.detalleForm + " input[type=submit], " + SEL.detalleForm + " input[type=image]";
      const btn = [...document.querySelectorAll(sub)].find(visible) || [...document.querySelectorAll(SEL.detalle)].find(visible);
      if (btn) { await fase({ fase: "detalle" }); btn.click(); return "seguir"; }
      if (formulario && Date.now() - j.t > ESPERA_RESULTADO_MS) {
        if (/no se encontr|sin resultados/i.test(texto())) {
          await evento("error", { detalle: "El CEJ no encontró resultados para ese código" });
          await bg({ t: "fin" });
          return "fin";
        }
        if (j.intentos + 1 >= MAX_INTENTOS) {
          await evento("error", { detalle: "Sin resultado tras varios intentos (¿CAPTCHA incorrecto?)", html: "<!doctype html>" + document.documentElement.outerHTML, texto: diagnostico() });
          await bg({ t: "fin" });
          return "fin";
        }
        await evento("progreso", { detalle: "Intento " + (j.intentos + 1) + " sin resultado. " + diagnostico() });
        await fase({ fase: "abierto", intentos: j.intentos + 1 });
      }
      return "seguir";
    }

    if (j.fase === "detalle") {
      if (Date.now() - j.t > 60000) {
        await evento("error", { detalle: "No apareció el reporte tras abrir el detalle" });
        await bg({ t: "fin" });
        return "fin";
      }
      return "seguir";
    }

    if (j.fase === "abierto" && formulario) {
      const faltan = await rellenar(j.job);
      if (j.intentos > 0 && q(SEL.recargar)) { q(SEL.recargar).click(); await dormir(1200); }
      const img = await fotoCaptcha();
      if (!img) { await evento("progreso", { detalle: "No se pudo leer la imagen del CAPTCHA" }); return "seguir"; }
      const aviso = faltan.length ? "Completa a mano en el CEJ: " + faltan.join(", ") : (j.intentos ? "CAPTCHA incorrecto, reintentando" : "");
      await evento("captcha", { img, detalle: aviso });
      await fase({ fase: "captcha" });
      return "seguir";
    }

    if (j.fase === "captcha" && formulario) {
      const r = await api("/ext/captcha?id=" + id);
      if (r && r.cancelar) { await bg({ t: "fin" }); return "fin"; }
      if (r && r.texto) {
        const campo = q(SEL.input);
        const cap = r.texto.toUpperCase();
        if (!poner(campo, cap)) { await evento("error", { detalle: "No se encontró el campo del CAPTCHA" }); await bg({ t: "fin" }); return "fin"; }
        for (const tipo of ["keydown", "keypress", "keyup"]) campo.dispatchEvent(new KeyboardEvent(tipo, { bubbles: true, key: cap.slice(-1) }));
        await fase({ fase: "consultado" });
        tClick = performance.now();
        if (AUTO_CLICK) {
          const btn = q(SEL.consultar);
          if (btn) btn.click();
        } else {
          await evento("progreso", { detalle: "Pulsa CONSULTAR tú en la pestaña del CEJ (se trajo al frente)" });
          await bg({ t: "foco" });
        }
      }
    }
    return "seguir";
  }

  (async () => {
    for (;;) {
      try { if ((await paso()) === "fin") break; } catch (e) { console.warn("[CEJ Local]", e); }
      await dormir(1500);
    }
  })();
})();
