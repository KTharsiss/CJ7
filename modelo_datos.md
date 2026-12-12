# Modelo de datos tentativo — Seguimiento CEJ (7 tablas)

## Premisas del producto
- SaaS: se vende un plan a **abogados** individuales, no a estudios.
- El abogado se registra, entra con su correo y contraseña y ve **sus expedientes actualizados** (primero los que tienen novedades); desde ahí puede **agregar expedientes nuevos** y actualizar uno o todos.
- Cada mañana se actualizan **todos** los expedientes (sin frecuencias ni rondas).
- Cada abogado trabaja con **sus propios expedientes**. Varios abogados pueden llevar el mismo código, pero son casos distintos y no comparten nada: cada uno tiene su propio expediente, con sus propios cuadernos, actos y novedades.
- Al consultar un expediente, el CEJ muestra sus **cuadernos** (a veces 1, a veces 2 o 3). Cada cuaderno tiene **sus propios actos**.
- Por cada expediente se muestran los datos principales y, por cuaderno, los actos **hasta la sumilla**. Nada más.
- Para consultar, el CEJ exige el código y el **apellido o la razón social de una de las partes**; por eso se guarda con el expediente.
- Las notificaciones del CEJ (tarjetas y ventanas "Más detalles") no se guardan.

## Diagrama

```mermaid
erDiagram
    USUARIO ||--o{ SESION : "inicia"
    USUARIO ||--o{ EXPEDIENTE : tiene
    USUARIO ||--o{ CONSULTA : "resuelve el captcha"
    EXPEDIENTE ||--|{ CUADERNO : "se divide en"
    CUADERNO ||--o{ ACTO : contiene
    EXPEDIENTE ||--o{ CONSULTA : "se consulta en"
    EXPEDIENTE ||--o{ NOVEDAD : genera
    CONSULTA ||--o{ ACTO : "detecta por primera vez"
    ACTO ||--o| NOVEDAD : origina
```

## Tablas

### usuario
`id, email, nombre, clave_hash, plan, plan_vence, activo, tipo_documento, numero_documento, codigo_verificacion, fecha_emision, fecha_nacimiento`
- `tipo_documento` (DNI o CE), `numero_documento`, `codigo_verificacion`, `fecha_emision` y `fecha_nacimiento`: lo que pide el CEJ en «Validación de identidad del consultante». El abogado los completa y corrige en Configuración → Mis datos; cada consulta se los pasa a la extensión, que los rellena sola. Son datos personales (Ley 29733): solo los ve y edita su dueño.
- `clave_hash`: la contraseña cifrada con scrypt y sal aleatoria (`backend/seguridad.py`). La contraseña nunca se guarda.
- El correo es único sin distinguir mayúsculas (`UNIQUE(lower(email))`).
- Solo entran los usuarios con `activo = true`.
- El plan que paga el abogado va aquí. Si luego se necesita historial de pagos, se separa en otra tabla.

### sesion (nueva)
`token_hash, usuario_id, creada_en, expira_en`
- Una fila por sesión abierta. El navegador guarda un token aleatorio en una cookie httpOnly; aquí solo se guarda su SHA-256, así que leer la tabla no permite hacerse pasar por nadie.
- Dura 30 días. Cerrar sesión borra la fila; las vencidas se limpian en cada inicio de sesión.

### expediente
`id, usuario_id, codigo, organo, juez, estado, etapa, demandante, demandado, alias, cliente, parte_consulta, etiquetas, urgente, ultima_consulta, estado_sync`
- `UNIQUE(usuario_id, codigo)`: un abogado no puede repetir un código, pero dos abogados sí pueden tener el mismo.
- `codigo` y `parte_consulta` los escribe el abogado al agregar el expediente; el resto lo trae el worker del CEJ (datos del cuaderno principal).
- `demandante` y `demandado` son texto; varias partes se separan con "; ".
- `estado_sync`: ok, en_cola, error, requiere_revision.

### cuaderno (nueva)
`id, expediente_id, codigo, nombre, orden, primera_consulta_id`
- Un expediente tiene uno o más cuadernos; se crean al leer la respuesta del CEJ, no los escribe el abogado.
- `codigo`: número completo del cuaderno tal como lo muestra el CEJ.
- `nombre`: la etiqueta que muestra el CEJ (por ejemplo, principal o cautelar). `orden`: posición en la lista (1, 2, 3…).
- `UNIQUE(expediente_id, codigo)`.
- `primera_consulta_id`: la consulta en la que apareció; sirve para detectar cuadernos nuevos.

### acto (hasta la sumilla)
`id, cuaderno_id, numero, fecha_resolucion, resolucion, acto, tipo_notificacion, fojas, proveido, sumilla, huella, fecha_ingreso, documento, documento_nombre, documento_tipo, documento_fallo, primera_consulta_id`
- Cambia `expediente_id` por `cuaderno_id`: el acto pertenece a un cuaderno, y el cuaderno al expediente.
- `UNIQUE(cuaderno_id, huella)`: la identidad del acto es su contenido. `numero` es solo su posición en el reporte (1 = el más reciente) y **cambia cada vez que llega un acto nuevo**, por eso no es único y se actualiza en cada consulta.
- `huella`: SHA-1 de fecha, resolución, acto, notificación, fojas, proveído y sumilla. Si dos actos tienen el mismo contenido, se distinguen por su orden desde el más antiguo (`#2`, `#3`), que no cambia cuando llegan actos nuevos.
- `fecha_ingreso`: la «Fecha de Ingreso» del CEJ, cuándo se presentó un escrito. No entra en la huella. La lista de expedientes muestra el último escrito (`acto = ESCRITO`, en cualquier cuaderno) y filtra los que no tienen escritos en los últimos N meses. Los actos guardados antes de esta columna la reciben en su siguiente consulta, o al momento con `backend/rellenar_fecha_ingreso.py` (lee los HTML ya descargados).
- `documento`, `documento_nombre`, `documento_tipo`: el archivo que el CEJ ofrece en «Descargar» (resolución, decreto…), si lo hay. El enlace del CEJ solo sirve dentro de su sesión, así que la extensión lo descarga durante la consulta y el backend lo guarda en `backend/salida/documentos/` (no se sube a git). `documento` es la ruta relativa a `backend/`. Se descargan solo los que faltan, hasta `CEJ_MAX_DOCUMENTOS` (40) por consulta. Si el CEJ no entrega uno, `documento_fallo` guarda la hora y no se vuelve a pedir hasta pasadas `CEJ_REINTENTO_DOCUMENTO_H` (24) horas.

### consulta
`id, expediente_id, usuario_id, inicio, resultado (ok, captcha_fallido, bloqueado, sin_resultados, error_parser), cuadernos_leidos, paginas_leidas, actos_encontrados, html_uri`
- Una consulta es por expediente: un solo captcha trae todos sus cuadernos.
- `usuario_id` es quien resolvió el captcha (el dueño del expediente).
- `cuadernos_leidos`, `paginas_leidas` y `actos_encontrados` suman todos los cuadernos.

### novedad
`id, expediente_id, tipo (acto_nuevo, acto_modificado, cuaderno_nuevo, cambio_estado, cambio_etapa, cambio_juez), acto_id (opcional), cuaderno_id (opcional), detalle, leida, leida_en, creada_en`
- Pertenece a un solo abogado, por eso la lectura es un campo y no una tabla.
- `cuaderno_id` se llena en `cuaderno_nuevo` (y se puede llenar en los de actos, para mostrar "Cuaderno 2: acto nuevo" sin otra búsqueda).

## Reglas
1. La primera consulta de un expediente fija la línea base: no genera novedades (ni por sus cuadernos ni por sus actos).
2. Se leen todos los cuadernos y, en cada uno, todas las páginas del paginador; `cuadernos_leidos` y `paginas_leidas` lo registran.
3. Un cuaderno que aparece después de la línea base genera una novedad `cuaderno_nuevo`; sus actos de esa consulta forman su propia línea base.
4. Un cuaderno o un acto ausente en una consulta nueva no se borra: se marca para revisión.
5. Los datos de identidad del consultante se guardan solo en el perfil de su propio abogado (`usuario`), nunca en las consultas ni en los HTML guardados. Cambio respecto al SDD v3, que no los guardaba: se decidió el 29/11/2026 para no pedirlos en cada consulta.
6. Cada consulta a la base filtra por el abogado de la sesión: nadie ve, edita ni borra lo de otro.

## Cómo se llena (worker del CEJ, `backend/`)
1. Al agregar un expediente, o con «Actualizar expediente» / «Actualizar todos», el worker abre el formulario del CEJ y rellena el código y la parte.
2. El abogado escribe en la web el CAPTCHA que muestra el CEJ (y, si lo pide, su documento, que no se guarda).
3. El CEJ lista los cuadernos; el worker abre el detalle de cada uno, guarda el HTML crudo (`consulta.html_uri`) y `procesador.py` aplica las reglas de arriba.

## Costo de este diseño
Si dos abogados llevan el mismo código, el CEJ se consulta dos veces (una por abogado) y se resuelve un captcha por cada una. Es el precio de mantener los casos totalmente separados. Si el volumen lo justifica, más adelante se puede compartir la consulta sin cambiar lo que ve cada abogado.

## Pendiente de decidir
- ~~Quién resuelve el captcha~~ Resuelto el 27/11: lo escribe el abogado en la web.
- Hash de contraseñas: hoy scrypt (`backend/seguridad.py`); el SDD pedía Argon2.
- Si se necesita historial de pagos o varios planes, separar `plan` en su propia tabla.
- Si cada cuaderno muestra su propio órgano, juez o estado en el CEJ, mover esos campos de `expediente` a `cuaderno`.
