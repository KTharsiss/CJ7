// Content script en el CEJ. Solo actúa en la pestaña que abrió la extensión para un trabajo.
// Rellena el formulario, manda la imagen del CAPTCHA a la web (vía el backend), escribe lo que el
// abogado teclea, pulsa Consultar y envía el reporte de CADA cuaderno de la lista de resultados.
// Antes del reporte descarga los documentos de los actos que el backend aún no tiene: el enlace
// «Descargar» del CEJ solo funciona dentro de esta sesión, así que no se puede bajar después.
// No resuelve CAPTCHAs ni pasa verificaciones: si el CEJ pide una, trae la pestaña al frente.
(() => {
  // Selectores del formulario (tomados del CEJ real; ajusta aquí si cambia).
  const SEL = {
    tab: "a[title='Por código de expediente'], a[title='Por Código de Expediente']",
    campos: {
      distprov: "#cod_distprov", organo: "#cod_organo", especialidad: "#cod_especialidad",
      expediente: "#cod_expediente", anio: "#cod_anio", incidente: "#cod_incidente", instancia: "#cod_instancia",
    },
    img: "#captcha_image", recargar: "#btnReload", input: "#codigoCaptcha",
    parte: "#parte",   // obligatorio: apellidos o razón social de una de las partes
    consultar: "#consultarExpedientes",
    id: { numero: "#numDocumento", tipo: "#tipoDocumento", verif: "#codVerificacion",
          emision: "#fechaEmision", nacimiento: "#fechaNacimiento", validar: "#btnValidarConsultante" },
    detalleForm: 'form[action*="detalleform"]', informe: "#gridRE",
    detalle: "button[title*='detalle' i], a[title*='detalle' i], input[title*='detalle' i]",
  };
  const CODIGO_RE = /\b(\d{5}-\d{4}-\d{1,4}-\d{4}-[A-Z]{2}-[A-Z]{2}-\d{1,3})\b/;
  const MAX_INTENTOS = 3;
  const ESPERA_RESULTADO_MS = 45000;

  const bg = (m) => chrome.runtime.sendMessage(m);
  const api = (path, method = "GET", body) => bg({ t: "api", path, method, body });
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => !!el && el.getClientRects().length > 0;
  const q = (s) => document.querySelector(s);
  const texto = () => (document.body ? document.body.innerText : "");
  const dom = () => "<!doctype html>" + document.documentElement.outerHTML;

  const bloqueado = () => {
    const t = (document.title + " " + texto().slice(0, 3000)).toLowerCase();
    return t.includes("radware") || t.includes("verifying your browser") || t.includes("anomaly detected");
  };
  const esReporte = (html) => /REPORTE DE EXPEDIENTE/i.test(html) && /pnlSeguimiento|SEGUIMIENTO DEL EXPEDIENTE/i.test(html);
  // Avisos (alert) del CEJ que alertas.js atrapó en vez de dejar que congelen la pestaña.
  const PAUSA_TRAS_ERROR_MS = 8000;
  function tomarAlerta() {
    const d = document.documentElement.dataset;
    if (d.cejAlerta === undefined) return null;
    const msg = d.cejAlerta.trim();
    delete d.cejAlerta; delete d.cejAlertaEn;
    return msg || "(sin mensaje)";
  }
  const hayReporte = () => esReporte(texto()) || (esReporte(document.documentElement.innerHTML) && !!q(SEL.informe));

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
    const pestana = q(SEL.tab);
    if (pestana) { pestana.click(); await dormir(600); }
    const faltan = [];
    for (const [k, sel] of Object.entries(SEL.campos)) {
      // Los combos dependen del anterior y se cargan por AJAX: se reintenta unos segundos.
      let ok = false;
      for (let i = 0; i < 20 && !(ok = poner(q(sel), String(job.codigo[k] ?? ""))); i++) await dormir(400);
      if (!ok) faltan.push(k);
    }
    if (!job.parte || !poner(q(SEL.parte), job.parte)) faltan.push("parte");
    return faltan;
  }

  async function fotoCaptcha() {
    for (let i = 0; i < 30; i++) {
      const img = q(SEL.img);
      if (img && visible(img) && img.complete && img.naturalWidth > 0) {
        const cv = document.createElement("canvas");
        cv.width = img.naturalWidth; cv.height = img.naturalHeight;
        cv.getContext("2d").drawImage(img, 0, 0);
        try { return cv.toDataURL("image/png"); } catch (_) { return null; }
      }
      await dormir(300);
    }
    return null;
  }

  // Fechas: la web las guarda como AAAA-MM-DD; el CEJ las muestra como DD/MM/AAAA (o usa un input date).
  function ponerFecha(el, iso) {
    if (!el || !iso) return false;
    const [a, m, d] = iso.split("-");
    const ok = poner(el, el.type === "date" ? iso : `${d}/${m}/${a}`);
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    return ok;
  }
  // El combo del CEJ dice «Documento Nacional de Identidad», no «DNI».
  function ponerTipo(el, tipo) {
    if (!el) return false;
    const claves = tipo === "CE" ? ["CE", "CARN", "EXTRANJ"] : ["DNI", "DOCUMENTO NACIONAL", "D.N.I"];
    const op = [...el.options].find((o) => claves.some((k) => o.value.toUpperCase() === k || o.text.toUpperCase().includes(k)));
    if (!op) return false;
    el.value = op.value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  let identidadHecha = false, identidadEn = 0;
  async function rellenarIdentidad(d) {
    const I = SEL.id;
    ponerTipo(q(I.tipo), d.tipo || "DNI");
    await dormir(500);
    poner(q(I.numero), String(d.numero));
    if ((d.tipo || "DNI") === "DNI" && d.verificador) poner(q(I.verif), String(d.verificador));
    ponerFecha(q(I.emision), d.emision);
    ponerFecha(q(I.nacimiento), d.nacimiento);
    await dormir(400);
    const b = q(I.validar);
    if (b && !b.disabled) b.click();
    identidadEn = Date.now();
  }
  // Mensajes de error visibles dentro de la ventana de identidad (p. ej. «Ingrese fecha de emisión»).
  function erroresIdentidad() {
    const caja = q(SEL.id.numero)?.closest(".modal, [role=dialog], form, div") || document.body;
    return (caja.innerText || "").split(/\r?\n/).map((l) => l.trim())
      .filter((l) => /ingrese|inv[aá]lid|incorrect|no coincide|no v[aá]lid|error/i.test(l)).slice(0, 3).join(" · ");
  }

  // ── Cuadernos de la lista de resultados ────────────────────────────────────
  function itemsDetalle() {
    const deForms = [...document.querySelectorAll(SEL.detalleForm)]
      .map((form) => ({ form, boton: [...form.querySelectorAll("button, input[type=submit], input[type=image]")].find(visible) }))
      .filter((x) => x.boton);
    if (deForms.length) return deForms;
    return [...document.querySelectorAll(SEL.detalle)].filter(visible).map((boton) => ({ form: boton.form || null, boton }));
  }
  function codigoCerca(el) {
    for (let n = el, i = 0; n && i < 6; n = n.parentElement, i++) {
      const m = (n.innerText || "").match(CODIGO_RE);
      if (m) return m[1];
    }
    return null;
  }
  function decodificar(buf, tipo) {
    const cs = (/charset=([\w-]+)/i.exec(tipo || "") || [])[1];
    let t = new TextDecoder(cs || "utf-8").decode(buf);
    if (!cs && (t.match(/�/g) || []).length > 3) t = new TextDecoder("windows-1252").decode(buf);
    return t;
  }
  // Pide el detalle con la misma petición que haría su botón (misma página, mismas cookies).
  async function traerDetalle(it) {
    const f = it.form;
    if (!f) return null;
    try {
      const datos = new FormData(f);
      if (it.boton.name) datos.append(it.boton.name, it.boton.value || "");
      const metodo = (f.getAttribute("method") || "GET").toUpperCase();
      const params = new URLSearchParams(datos);
      const url = metodo === "GET" ? f.action + (f.action.includes("?") ? "&" : "?") + params : f.action;
      const r = await fetch(url, { method: metodo, body: metodo === "GET" ? undefined : params, credentials: "include" });
      if (!r.ok) return null;
      const html = decodificar(await r.arrayBuffer(), r.headers.get("content-type"));
      return esReporte(html) ? html : null;
    } catch (_) { return null; }
  }

  // ── Documentos de los actos ────────────────────────────────────────────────
  const PAUSA_DOCUMENTO_MS = 1200;
  const aBase64 = (blob) => new Promise((ok, mal) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(",")[1] || "");
    fr.onerror = () => mal(fr.error);
    fr.readAsDataURL(blob);
  });
  function nombreDe(cd) {
    if (!cd) return "";
    const m8 = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(cd);
    if (m8) { try { return decodeURIComponent(m8[1].trim()); } catch (_) {} }
    const m = /filename\s*=\s*"?([^";]+)"?/i.exec(cd);
    return m ? m[1].trim() : "";
  }
  // Pide el documento. Si el CEJ responde con una página que lo incrusta (iframe/embed), se sigue una vez.
  async function bajar(ruta, saltos = 1) {
    const url = new URL(ruta, location.href);
    if (url.origin !== location.origin) return null;   // solo documentos del mismo CEJ
    const r = await fetch(url.href, { credentials: "include" });
    if (!r.ok) return null;
    const tipo = r.headers.get("content-type") || "";
    if (/text\/html/i.test(tipo)) {
      if (saltos <= 0) return null;
      const html = decodificar(await r.arrayBuffer(), tipo);
      const m = /<(?:iframe|embed|object)[^>]+(?:src|data)\s*=\s*["']([^"']+)["']/i.exec(html);
      return m ? bajar(new URL(m[1], r.url).href, saltos - 1) : null;
    }
    return { blob: await r.blob(), tipo, nombre: nombreDe(r.headers.get("content-disposition")) };
  }
  async function descargarDocumentos(id, cuadernos, evento) {
    const r = await api("/api/v1/ext/documentos/faltantes", "POST", { id, cuadernos });
    const lista = (r && r.descargar) || [];
    let bajados = 0;
    for (let i = 0; i < lista.length; i++) {
      const d = lista[i];
      await evento("progreso", { detalle: `Descargando documento ${i + 1} de ${lista.length}…`, doc_actual: i + 1 });
      try {
        const doc = await bajar(d.url);
        if (doc && doc.blob.size > 0) {
          const nombre = doc.nombre || [d.acto, d.fecha].filter(Boolean).join(" ");
          const ok = await api("/api/v1/ext/documentos", "POST",
            { id, cuaderno: d.cuaderno, huella: d.huella, nombre, tipo: doc.tipo, b64: await aBase64(doc.blob) });
          if (ok && ok.ok) bajados++;
        }
      } catch (e) { console.warn("[Seguimiento CEJ] documento", e); }
      if (i < lista.length - 1) await dormir(PAUSA_DOCUMENTO_MS);   // sin prisa: es el servidor del CEJ
    }
    return bajados;
  }
  async function enviarReporte(id, evento, cuadernos, lista) {
    try { await descargarDocumentos(id, cuadernos, evento); }
    catch (e) { console.warn("[Seguimiento CEJ] documentos", e); }   // sin documentos, el reporte igual se envía
    await evento("reporte", lista === undefined ? { cuadernos } : { cuadernos, lista });
  }

  async function leerCuadernos(j, evento) {
    const items = itemsDetalle();
    const codigos = items.map((it) => codigoCerca(it.boton));
    const lista = dom();
    const cuadernos = [];
    for (let i = 0; i < items.length; i++) {
      await evento("progreso", { detalle: `Leyendo el cuaderno ${i + 1} de ${items.length}…` });
      const html = await traerDetalle(items[i]);
      if (!html) {
        // Plan B: abrir cada detalle en esta pestaña y volver a la lista (se sigue tras recargar).
        await bg({ t: "setFase", cambios: { fase: "navegando", idx: 0, total: items.length, codigos, lista, cuadernos: [] } });
        items[0].boton.click();
        return;
      }
      cuadernos.push({ codigo: codigos[i], html });
      if (i < items.length - 1) await dormir(1500);   // sin prisa entre cuadernos
    }
    await enviarReporte(j.job.id, evento, cuadernos, lista);
    await bg({ t: "fin" });
  }

  // ── Bucle ──────────────────────────────────────────────────────────────────
  let avisoVerif = false, pedidaIdentidad = false, primera = true;

  async function paso() {
    const j = await bg({ t: "esJob" });
    if (!j || !j.job) { sessionStorage.removeItem("seguimientoCej"); return "fin"; }
    sessionStorage.setItem("seguimientoCej", "1");   // alertas.js atrapa los alert del CEJ solo en esta pestaña
    const id = j.job.id;
    const evento = (tipo, extra = {}) => api("/api/v1/ext/evento", "POST", { id, tipo, ...extra });
    const fase = (cambios) => bg({ t: "setFase", cambios });
    const terminar = async (resultado, detalle, html) => {
      await evento("error", { resultado, detalle, html });
      sessionStorage.removeItem("seguimientoCej");
      await bg({ t: "fin" });
      return "fin";
    };

    // Si la página se recargó mientras esperábamos el CAPTCHA, la imagen enviada ya no vale.
    if (primera) { primera = false; if (j.fase === "captcha") { await fase({ fase: "abierto" }); j.fase = "abierto"; } }

    if (bloqueado()) {
      if (!avisoVerif) {
        avisoVerif = true;
        await evento("verificacion", { detalle: "Completa la verificación en la pestaña del CEJ" });
        await bg({ t: "foco" });
      }
      return "seguir";
    }
    if (avisoVerif) { avisoVerif = false; await evento("progreso", { detalle: "Verificación completada. Seguimos…" }); }

    if (visible(q(SEL.id.numero))) {                 // ventana «Validación de identidad del consultante»
      const d = j.job.identidad;
      if (d && d.numero && !identidadHecha) {
        identidadHecha = true;
        await evento("progreso", { detalle: "Validando identidad del consultante…" });
        await rellenarIdentidad(d);
        await fase({});
      } else if (identidadHecha && Date.now() - identidadEn > 8000) {
        // La ventana sigue abierta: el CEJ no aceptó los datos. Se olvidan y se piden de nuevo en la web.
        const motivo = erroresIdentidad();
        identidadHecha = false;
        pedidaIdentidad = true;
        await bg({ t: "olvidarIdentidad" });
        await evento("identidad", { detalle: "El CEJ no aceptó los datos" + (motivo ? ": " + motivo : ".") + " Revísalos." });
      } else if (!d && !pedidaIdentidad) {
        pedidaIdentidad = true;                      // la web muestra el formulario del documento
        await evento("identidad");
      }
      return "seguir";
    }
    identidadHecha = false;
    pedidaIdentidad = false;

    // Plan B en marcha: estamos en un detalle o de vuelta en la lista.
    if (j.fase === "navegando") {
      if (hayReporte()) {
        const cuadernos = [...j.cuadernos, { codigo: j.codigos[j.idx], html: dom() }];
        if (j.idx + 1 >= j.total) {
          await enviarReporte(id, evento, cuadernos, j.lista);
          await bg({ t: "fin" });
          return "fin";
        }
        await fase({ fase: "volviendo", idx: j.idx + 1, cuadernos });
        history.back();
        return "seguir";
      }
      if (Date.now() - j.t > 60000) return terminar("error_parser", "No apareció el reporte del cuaderno " + (j.idx + 1), dom());
      return "seguir";
    }
    if (j.fase === "volviendo") {
      const items = itemsDetalle();
      if (items.length > j.idx) {
        await evento("progreso", { detalle: `Leyendo el cuaderno ${j.idx + 1} de ${j.total}…` });
        await fase({ fase: "navegando" });
        items[j.idx].boton.click();
      } else if (Date.now() - j.t > 20000) {
        // No se pudo volver a la lista: se envía lo que se leyó.
        await enviarReporte(id, evento, j.cuadernos, j.lista);
        await bg({ t: "fin" });
        return "fin";
      }
      return "seguir";
    }

    const formulario = visible(q(SEL.campos.expediente)) || !!q(SEL.tab);

    if (j.fase !== "consultado") {
      const alerta = tomarAlerta();
      if (alerta) await evento("progreso", { detalle: `Aviso del CEJ: «${alerta}». Seguimos…` });
    }

    if (j.fase === "consultado") {
      // El CEJ respondió con un aviso de error (p. ej. «Error: [object Object]»): su petición falló.
      // Se cuenta como intento fallido y, tras una pausa, se reintenta con un CAPTCHA nuevo.
      const alerta = tomarAlerta();
      if (alerta) {
        if (j.intentos + 1 >= MAX_INTENTOS) {
          return terminar("bloqueado", `El CEJ respondió con un error en ${MAX_INTENTOS} intentos («${alerta}»). Prueba más tarde.`, dom());
        }
        await evento("progreso", { detalle: `El CEJ respondió «${alerta}». Reintentamos en unos segundos…` });
        await dormir(PAUSA_TRAS_ERROR_MS);
        await fase({ fase: "abierto", intentos: j.intentos + 1 });
        return "seguir";
      }
      if (itemsDetalle().length) { await fase({ fase: "leyendo" }); await leerCuadernos(j, evento); return "seguir"; }
      if (hayReporte()) {                            // un solo cuaderno: el CEJ fue directo al reporte
        await enviarReporte(id, evento, [{ codigo: null, html: dom() }]);
        await bg({ t: "fin" });
        return "fin";
      }
      const t = texto();
      if (/no se encontr|no existen? (registros|resultados)|sin resultados/i.test(t)) {
        return terminar("sin_resultados", "El CEJ no encontró ese código con esa parte.", dom());
      }
      const captchaMal = /captcha[^.]{0,40}(incorrect|inv[aá]lid|no coincide)/i.test(t);
      if (captchaMal || (formulario && Date.now() - j.t > ESPERA_RESULTADO_MS)) {
        if (j.intentos + 1 >= MAX_INTENTOS) return terminar("captcha_fallido", `El CAPTCHA no coincidió en ${MAX_INTENTOS} intentos.`, dom());
        await fase({ fase: "abierto", intentos: j.intentos + 1 });
      }
      return "seguir";
    }

    if (j.fase === "abierto" && formulario) {
      if (!visible(q(SEL.input)) || !q(SEL.campos.expediente).value) {
        const faltan = await rellenar(j.job);
        if (faltan.length) return terminar("error_parser", "No pude rellenar en el CEJ: " + faltan.join(", "), dom());
      } else if (j.intentos > 0 && q(SEL.recargar)) {
        q(SEL.recargar).click(); await dormir(1200);
      }
      const img = await fotoCaptcha();
      if (!img) return terminar("error_parser", "No encontré la imagen del CAPTCHA en el CEJ.", dom());
      await evento("captcha", { img, intento: j.intentos + 1,
        detalle: j.intentos ? "El CAPTCHA no coincidió. Prueba con esta nueva imagen." : "" });
      await fase({ fase: "captcha" });
      return "seguir";
    }

    if (j.fase === "captcha" && formulario) {
      const r = await api("/api/v1/ext/captcha?id=" + encodeURIComponent(id));
      if (r && r.cancelar) { await bg({ t: "fin" }); return "fin"; }
      if (r && r.texto) {
        const campo = q(SEL.input);
        const cap = r.texto.toUpperCase();
        if (!poner(campo, cap)) return terminar("error_parser", "No se encontró el campo del CAPTCHA", dom());
        for (const tipo of ["keydown", "keypress", "keyup"]) campo.dispatchEvent(new KeyboardEvent(tipo, { bubbles: true, key: cap.slice(-1) }));
        await fase({ fase: "consultado" });
        const btn = q(SEL.consultar);
        if (btn) btn.click();
      }
    }
    return "seguir";
  }

  (async () => {
    for (;;) {
      try { if ((await paso()) === "fin") { sessionStorage.removeItem("seguimientoCej"); break; } }
      catch (e) { console.warn("[Seguimiento CEJ]", e); }
      await dormir(1500);
    }
  })();
})();
