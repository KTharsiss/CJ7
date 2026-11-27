# Consulta CEJ con captcha resuelto por una persona

Automatiza lo repetitivo (abrir el CEJ, rellenar el formulario por código, leer el reporte,
guardar en SQLite y avisar de actos nuevos) y **deja el captcha en tus manos**.
No resuelve captchas ni evade la detección de bots.

## Instalación
    pip install -r requirements.txt
    playwright install chromium          # o usa tu Chrome con --channel chrome

## Primer uso: verificar los selectores
    python cej_consulta.py --inspect
Se abre una ventana. Si el CEJ muestra "Anomaly Detected"/hCaptcha, resuélvelo tú.
Abre la pestaña "Por Código de Expediente" y pulsa Enter en la terminal. Se genera
`salida/inspect.json` con los ids/names reales. Compáralos con el diccionario `SEL` al
inicio de `cej_consulta.py` y corrige lo que difiera.

## Consultar
    python cej_consulta.py 00376-2016-0-1706-JR-CO-08
    python cej_consulta.py --file codigos.txt --max 10 --channel chrome
Flujo: el script rellena los campos -> TÚ resuelves el captcha y pulsas "Consultar" ->
pulsas Enter en la terminal -> el script lee el reporte. Si algún campo no se rellena,
te pide hacerlo a mano y continúa.

## Resultados (carpeta `salida/`)
- `cej.sqlite`: tablas `expedientes`, `actos` (con huella para detectar novedades) y `consultas`.
- `html/`: HTML crudo de cada consulta. Si cambia el parser, reanaliza sin volver al CEJ:
      python cej_consulta.py --parse-only salida/html/<archivo>.html

## Importante
- Los selectores del formulario y la estructura del reporte están **sin verificar contra el
  CEJ real**: el CEJ me bloqueó con Radware/hCaptcha al inspeccionarlo. Las pruebas
  (`pytest`) usan HTML sintético. Espera ajustar `SEL` y quizá `parsear_reporte`.
- Usa el perfil persistente (`--perfil`) y una ventana visible: tras desbloquear una vez,
  las cookies se reutilizan. Mantén pocos expedientes por sesión (`--max`) y pausas largas.
- Respeta los términos de uso del CEJ y la normativa de protección de datos personales.

## Modo interfaz + extensión (recomendado)
    python servidor.py            # abre http://127.0.0.1:8000
1. En Brave: `brave://extensions` -> "Modo de desarrollador" -> "Cargar descomprimida" -> carpeta `extension/`.
2. Abre http://127.0.0.1:8000 (arriba a la derecha debe decir "Extensión: conectada").
3. Pega los expedientes (`codigo,cliente`), "Cargar lista", "Iniciar consultas".
4. La extensión abre una pestaña del CEJ en segundo plano y rellena el formulario. La imagen del
   CAPTCHA aparece en la interfaz: la escribes y Enter. Si el CEJ pide verificación (Radware), la
   pestaña pasa al frente y la completas tú.
5. El reporte se guarda en `salida/cej.sqlite` y la tabla marca los actos nuevos.
Hay pausas aleatorias de 20-45 s entre expedientes. Los selectores del formulario no están
verificados contra el CEJ real: si algún campo no se rellena, la interfaz te lo indica.
