"""Prueba de punta a punta de los documentos de los actos, contra el CEJ falso (no toca el CEJ real).

Comprueba que:
1. La consulta descarga los documentos (sin seguir el enlace oculto de trampa) y la web muestra el avance.
   Algunos documentos el CEJ falso no los entrega: el resultado lo dice.
2. La app muestra el botón en los actos con documento y el archivo descargado es el PDF.
3. Una segunda consulta no vuelve a pedir nada: ni lo guardado ni lo que falló hace poco.

Mismo arranque que pruebas/e2e_extension.py (base cej_prueba recién reiniciada, CEJ falso en 8765 recién
arrancado, backend con CEJ_URL apuntando a él y CEJ_CAPTCHA_AUTO=0, web en 5173). Luego:
    .venv\\Scripts\\python pruebas\\e2e_documentos.py
"""

import json
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

from e2e_extension import WEB, captcha, copia_extension, esperar, falso

CODIGO, PARTE = "01500-2023-0-1801-JR-CI-05", "TORRES"
DOCUMENTO = {"tipo_documento": "DNI", "numero_documento": "12345678", "codigo_verificacion": "1",
             "fecha_emision": "2022-04-15", "fecha_nacimiento": "2001-03-09"}


def consultar(pg, alta: bool):
    """Consulta el expediente; devuelve (resumen, textos del avance de documentos que se vieron)."""
    pg.goto(WEB + "/expedientes"); pg.wait_for_selector(".cab-acc")
    if alta:
        pg.click(".cab-acc button:has-text('Agregar expediente')")
        pg.fill("#alta-codigo", CODIGO); pg.fill("#alta-parte", PARTE)
        pg.click("button:has-text('Agregar y consultar')")
    else:
        pg.locator(".tabla tbody tr", has_text=CODIGO).locator("button[aria-label^='Actualizar expediente']").click()
    pg.wait_for_url("**/actualizar")
    captcha(pg)
    vistos = []
    fin = time.time() + 120
    while time.time() < fin and "Actualización terminada" not in pg.inner_text("main"):
        if pg.locator(".descargas").count():
            t = pg.locator(".descargas").inner_text().strip()
            if t and t not in vistos:
                vistos.append(t)
        time.sleep(0.3)
    esperar(pg, "Actualización terminada")
    return pg.inner_text(".resumen").replace("\n", " | "), vistos


def main():
    fallos = []
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        ext = copia_extension(Path(tmp))
        ctx = p.chromium.launch_persistent_context(
            str(Path(tmp) / "perfil"), channel="chromium", headless=True, accept_downloads=True,
            args=[f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: fallos.append(str(e)))
        pg.goto(WEB + "/entrar")
        pg.fill("#email", "abogada@ejemplo.pe"); pg.fill("#clave", "demo1234"); pg.click("button:has-text('Entrar')")
        pg.wait_for_url("**/novedades")
        # Con el documento en el perfil, el alta no pide la identidad antes de consultar.
        pg.request.patch(WEB + "/api/v1/perfil", data=json.dumps(DOCUMENTO), headers={"Content-Type": "application/json"})
        falso("/_documentos_fallan")

        print("== 1) Alta: descarga los documentos; algunos el CEJ no los entrega")
        resumen, avance = consultar(pg, alta=True)
        cej = json.loads(falso("/_trampa"))
        print("   resumen:", resumen)
        print("   avance visto:", avance[:2], "…" if len(avance) > 2 else "")
        print("   CEJ falso:", cej)
        if cej["trampa"]:
            fallos.append("se siguió el enlace de trampa")
        if not cej["documentos"]:
            fallos.append("no se descargó ningún documento")
        if not avance:
            fallos.append("la web no mostró el avance de los documentos")
        if "no entregó" not in resumen:
            fallos.append("el resultado no avisa de los documentos que el CEJ no entregó")

        print("== 2) En la app: botón en los actos con documento y descarga del PDF")
        pg.click(".resumen a"); pg.wait_for_selector(".cuadernos")
        pg.locator("a.cuaderno").first.click(); pg.wait_for_selector(".acto-ficha")
        botones = pg.locator(".acto-pie a")
        print("   actos:", pg.locator(".acto-ficha").count(), "| con documento:", botones.count())
        if botones.count():
            with pg.expect_download() as d:
                botones.first.click()
            inicio = Path(d.value.path()).read_bytes()[:5]
            print("   descargado:", d.value.suggested_filename, "| empieza con", inicio)
            if inicio != b"%PDF-":
                fallos.append("el documento descargado no es un PDF")
        else:
            fallos.append("ningún acto tiene botón de descarga")

        print("== 3) Segunda consulta: no pide lo guardado ni lo que falló hace poco")
        resumen, avance = consultar(pg, alta=False)
        despues = json.loads(falso("/_trampa"))
        print("   resumen:", resumen)
        print("   pedidos nuevos al CEJ:", despues["documentos"] - cej["documentos"], "descargados,",
              despues["pedidos_fallidos"] - cej["pedidos_fallidos"], "fallidos | avance visto:", bool(avance))
        if despues != cej:
            fallos.append("la segunda consulta volvió a pedir documentos")
        ctx.close()
    print("RESULTADO:", "OK" if not fallos else fallos)
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
