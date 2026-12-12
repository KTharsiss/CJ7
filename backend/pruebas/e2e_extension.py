"""Prueba de punta a punta: web + backend + extensión, contra el CEJ falso (no toca el CEJ real).

Antes, en tres terminales (desde backend/, con una base de prueba para no ensuciar la tuya):
    $env:CEJ_DB_URL = "postgresql://postgres:postgres@localhost:5432/cej_prueba"
    .venv\\Scripts\\python preparar_base.py --reiniciar
    .venv\\Scripts\\python -m uvicorn pruebas.cej_falso:app --port 8765
    $env:CEJ_DB_URL = "postgresql://postgres:postgres@localhost:5432/cej_prueba"; $env:CEJ_URL = "http://127.0.0.1:8765/cej/forms/busquedaform.html"; $env:CEJ_PAUSA_MIN = "1"; $env:CEJ_PAUSA_MAX = "2"; .venv\\Scripts\\python -m uvicorn app:app --port 8000
    (y la web: cd web; npm run dev)
Luego:
    .venv\\Scripts\\python -m playwright install chromium     # una vez
    .venv\\Scripts\\python pruebas\\e2e_extension.py
"""

import json
import shutil
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = "http://localhost:5173"
FALSO = "http://127.0.0.1:8765"
RAIZ = Path(__file__).resolve().parents[2]


def falso(ruta: str) -> str:
    return urllib.request.urlopen(FALSO + ruta).read().decode()


def copia_extension(destino: Path) -> Path:
    """La extensión con el origen del CEJ falso agregado (la original solo actúa en cej.pj.gob.pe)."""
    ext = destino / "extension"
    shutil.copytree(RAIZ / "extension", ext)
    m = json.loads((ext / "manifest.json").read_text(encoding="utf-8"))
    m["host_permissions"].append(FALSO + "/*")
    for cs in m["content_scripts"]:   # alertas.js y cej.js
        if any("cej.pj.gob.pe" in x for x in cs["matches"]):
            cs["matches"].append(FALSO + "/cej/forms/*")
    (ext / "manifest.json").write_text(json.dumps(m, indent=1), encoding="utf-8")
    return ext


def esperar(pg, *textos, t=90):
    fin = time.time() + t
    while time.time() < fin:
        cuerpo = pg.inner_text("main")
        for x in textos:
            if x in cuerpo:
                return x
        time.sleep(0.5)
    raise SystemExit(f"FALLÓ: no apareció {textos}. Pantalla:\n{pg.inner_text('main')[:900]}")


def captcha(pg, texto=None):
    pg.wait_for_selector("img.captcha-img", timeout=90000)
    pg.fill("#cap", texto or falso("/_captcha"))
    pg.click("button:has-text('Enviar')")


def main():
    fallos = []
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        ext = copia_extension(Path(tmp))
        ctx = p.chromium.launch_persistent_context(
            str(Path(tmp) / "perfil"), channel="chromium", headless=True,
            args=[f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: fallos.append(str(e)))
        pg.goto(WEB + "/entrar")
        pg.fill("#email", "abogada@ejemplo.pe"); pg.fill("#clave", "demo1234"); pg.click("button:has-text('Entrar')")
        pg.wait_for_url("**/novedades")
        print("extensión detectada por la web:", pg.evaluate("document.documentElement.dataset.cejExtension"))

        print("== 1) Agregar expediente; CAPTCHA mal la primera vez")
        pg.goto(WEB + "/expedientes"); pg.click("button:has-text('Agregar expediente')")
        pg.fill("#alta-codigo", "01500-2023-0-1801-JR-CI-05"); pg.fill("#alta-parte", "Torres")
        pg.click("button:has-text('Agregar y consultar')"); pg.wait_for_url("**/actualizar")
        captcha(pg, "ZZZZ")
        print("   ", esperar(pg, "no coincidió"))
        captcha(pg)
        esperar(pg, "Actualización terminada")
        print("   resumen:", pg.inner_text(".resumen").replace("\n", " | "))

        print("== 2) Lo que llegó")
        pg.click(".resumen a"); pg.wait_for_selector(".cuadernos")
        print("   órgano:", pg.inner_text(".datos div:nth-child(1) dd"))
        print("   cuadernos:", [t.replace("\n", " ") for t in pg.locator(".cuaderno-c").all_inner_texts()])

        print("== 3) Cambios en el CEJ + pide DNI + detalle solo navegando (plan B) -> 'Actualizar expediente'")
        for r in ("/_nuevo_acto", "/_nuevo_cuaderno", "/_cambiar_estado", "/_pedir_identidad", "/_solo_navegacion"):
            falso(r)
        pg.goto(WEB + "/expedientes"); pg.wait_for_selector(".tabla tbody tr")
        pg.locator(".tabla tbody tr", has_text="01500-2023-0-1801-JR-CI-05") \
          .locator("button:has-text('Actualizar expediente')").click()
        pg.wait_for_url("**/actualizar")
        captcha(pg)
        print("   ", esperar(pg, "validar la identidad"))
        pg.fill("#doc-num", "12345678"); pg.fill("#doc-ver", "1")
        pg.fill("#doc-emi", "2022-04-15"); pg.fill("#doc-nac", "2001-03-09")
        pg.click("button:has-text('Validar')")
        esperar(pg, "Actualización terminada")
        print("   resumen:", pg.inner_text(".resumen").replace("\n", " | "))
        pg.goto(WEB + "/novedades"); pg.wait_for_selector(".grupo")
        g = pg.locator(".grupo", has_text="01500-2023-0-1801-JR-CI-05")
        print("   novedades:", [t.split("\n")[0] for t in g.locator(".nov-c").all_inner_texts()])

        print("== 3b) Datos guardados equivocados -> el CEJ los rechaza -> la web los vuelve a pedir")
        pg.goto(WEB + "/configuracion"); pg.wait_for_selector("#h-datos")
        print("   Configuración muestra:", pg.locator("section:has(#h-datos) .datos-planos").nth(1).inner_text().replace(chr(10), " "))
        pg.click("button:has-text('Corregir datos del documento')")
        pg.fill("#doc-num", "00000000"); pg.click("form.doc-form button:has-text('Guardar')")
        pg.wait_for_selector("text=Datos del documento guardados")
        falso("/_pedir_identidad")
        pg.goto(WEB + "/expedientes"); pg.wait_for_selector(".tabla tbody tr")
        pg.locator(".tabla tbody tr", has_text="01500-2023-0-1801-JR-CI-05")           .locator("button:has-text('Actualizar expediente')").click()
        pg.wait_for_url("**/actualizar"); captcha(pg)
        print("   ", esperar(pg, "no aceptó"), "->", pg.inner_text(".doc-caja p").strip()[:110])
        pg.fill("#doc-num", "12345678"); pg.click("button:has-text('Validar')")
        esperar(pg, "Actualización terminada")
        print("   resumen:", pg.inner_text(".resumen").replace("\n", " | "))

        print("== 3c) Datos guardados correctos -> se envían solos (sin formulario)")
        falso("/_pedir_identidad")
        pg.goto(WEB + "/expedientes"); pg.wait_for_selector(".tabla tbody tr")
        pg.locator(".tabla tbody tr", has_text="01500-2023-0-1801-JR-CI-05")           .locator("button:has-text('Actualizar expediente')").click()
        pg.wait_for_url("**/actualizar"); captcha(pg)
        esperar(pg, "Actualización terminada")
        print("   resumen:", pg.inner_text(".resumen").replace("\n", " | "), "| se mostró el formulario:",
              pg.locator("#doc-num").count() > 0)

        print("== 4) Parte equivocada -> sin resultados")
        pg.goto(WEB + "/expedientes"); pg.click("button:has-text('Agregar expediente')")
        pg.fill("#alta-codigo", "02200-2024-0-1801-JR-LA-03"); pg.fill("#alta-parte", "GARCIA")
        pg.click("button:has-text('Agregar y consultar')"); pg.wait_for_url("**/actualizar")
        captcha(pg); esperar(pg, "Actualización terminada")
        print("   resumen:", pg.inner_text(".resumen").replace("\n", " | "))

        print("== 5) Actualizar todos -> Sí -> cancelar")
        pg.goto(WEB + "/expedientes"); pg.locator(".cab-acc button:has-text('Actualizar todos')").click()
        pg.click("dialog.modal[open] button:has-text('Sí, actualizar')"); pg.wait_for_url("**/actualizar")
        pg.wait_for_selector("img.captcha-img", timeout=90000)
        print("   progreso:", pg.inner_text("#prog-txt"), "| pestañas abiertas:", len(ctx.pages))
        pg.click("button:has-text('Cancelar actualización')"); print("   ", esperar(pg, "Actualización cancelada"))
        time.sleep(2)
        print("   pestañas tras cancelar:", len(ctx.pages), "(la del CEJ se cierra)")
        ctx.close()
    print("errores de JavaScript en la web:", fallos or "ninguno")


if __name__ == "__main__":
    sys.exit(main())
