// Corre en la página del CEJ (mundo MAIN), antes que sus scripts. El CEJ avisa sus errores con alert()
// (p. ej. «Error: [object Object]» cuando falla su petición). Un alert congela la pestaña, y con ella a la
// extensión, hasta que alguien pulse Aceptar. Aquí se reemplaza por un registro que cej.js lee y atiende.
// Solo en la pestaña que está consultando para la extensión (cej.js la marca en sessionStorage); en
// cualquier otra, el alert del CEJ se muestra como siempre.
(() => {
  const original = window.alert;
  window.alert = function (mensaje) {
    let nuestra = false;
    try { nuestra = sessionStorage.getItem("seguimientoCej") === "1"; } catch (_) {}
    if (!nuestra) return original.call(window, mensaje);
    const raiz = document.documentElement;
    raiz.dataset.cejAlerta = String(mensaje ?? "");
    raiz.dataset.cejAlertaEn = String(Date.now());
  };
})();
