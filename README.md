# Seguimiento CEJ

Plataforma para que cada abogado siga sus expedientes del CEJ: web (`web/`), API (`backend/`) y PostgreSQL.
Modelo de datos en `web/Modelo bd/`.

## Cómo correr la plataforma en tu PC (Windows)

### 1. Instalar lo necesario (una sola vez)
- **Node.js LTS** (20.19 o más nuevo): `winget install OpenJS.NodeJS.LTS`
- **Python 3.12**: `winget install Python.Python.3.12`
- **PostgreSQL 17**: `winget install PostgreSQL.PostgreSQL.17`. El instalador pide una contraseña
  para el usuario `postgres`: si pones `postgres`, no tienes que configurar nada más.

Cierra y vuelve a abrir la terminal después de instalar.

### 2. Preparar el backend y la base (una sola vez)
```
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python preparar_base.py
```
`preparar_base.py` crea la base `cej`, sus 7 tablas y los datos de ejemplo.
Si tu contraseña de `postgres` **no** es `postgres`, antes de los comandos del backend ejecuta
(en la misma terminal, cada vez que la abras):
```
$env:CEJ_DB_URL = "postgresql://postgres:TU_CLAVE@localhost:5432/cej"
```

### 3. Preparar la web (una sola vez)
```
cd web
npm install
```

### 4. Arrancar (cada vez), en dos terminales
```
# Terminal 1
cd backend
.venv\Scripts\python -m uvicorn app:app --port 8000

# Terminal 2
cd web
npm run dev
```
Abre http://localhost:5173 y entra con `abogada@ejemplo.pe` / `demo1234`
(o `abogado@ejemplo.pe` / `demo1234`, otro abogado con un solo expediente).

### Otros comandos
- Si ya tenías la base de antes: `.venv\Scripts\python preparar_base.py --migrar` (aplica los cambios sin borrar nada)
- Volver a los datos de ejemplo (BORRA todo lo que haya): `.venv\Scripts\python preparar_base.py --reiniciar`
- Registrar un abogado: `.venv\Scripts\python crear_usuario.py correo@dominio.pe "Nombre Apellido"`
- Ver solo la web, sin backend ni base: `npm run dev:mock` (entra cualquier correo).
- Ver la base: pgAdmin 4 (se instala con PostgreSQL), servidor `localhost`, base `cej`.

### 5. Instalar la extensión (una vez, para consultar el CEJ)
El CEJ no deja consultar a un navegador automatizado, así que la consulta la hace la extensión en tu navegador:
1. Abre `edge://extensions` (o `chrome://extensions`) y activa el **Modo de desarrollador**.
2. **Cargar desempaquetada** → elige la carpeta `extension` del proyecto.
3. Si cambias algo en `extension/`, pulsa el botón de recargar de la extensión en esa página.

Con eso, «Agregar expediente» (código + apellido o razón social de una parte), «Actualizar expediente» y
«Actualizar todos» consultan el CEJ real: se abre una pestaña del CEJ y el CAPTCHA se resuelve solo con OCR
(si no lo lee, la web te lo pide). Si el CEJ
muestra su verificación de seguridad, la pestaña pasa al frente: complétala ahí y la consulta sigue sola.
Los expedientes de los datos de ejemplo son ficticios: en el CEJ real darán «Sin resultados».

---

# Prototipo: consulta CEJ con captcha resuelto por una persona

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
