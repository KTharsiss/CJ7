# Modelo de datos tentativo — Seguimiento CEJ (7 tablas)

## Premisas del producto
- SaaS: se vende un plan a **abogados** individuales, no a estudios.
- El abogado se registra, entra con su correo y contraseña y ve **sus expedientes actualizados** (primero los que tienen novedades); desde ahí puede **agregar expedientes nuevos** y actualizar uno o todos.
- Cada mañana se actualizan **todos** los expedientes (sin frecuencias ni rondas).
- Cada abogado trabaja con **sus propios expedientes**. Varios abogados pueden llevar el mismo código, pero son casos distintos y no comparten nada: cada uno tiene su propio expediente, con sus propios cuadernos, actos y novedades.
- Al consultar un expediente, el CEJ muestra sus **cuadernos** (a veces 1, a veces 2 o 3). Cada cuaderno tiene **sus propios actos**.
- Por cada expediente se muestran los datos principales y, por cuaderno, los actos **hasta la sumilla**. Nada más.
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
`id, email, nombre, clave_hash, plan, plan_vence, activo`
- `clave_hash`: la contraseña cifrada con scrypt y sal aleatoria (`backend/seguridad.py`). La contraseña nunca se guarda.
- El correo es único sin distinguir mayúsculas (`UNIQUE(lower(email))`).
- Solo entran los usuarios con `activo = true`.
- El plan que paga el abogado va aquí. Si luego se necesita historial de pagos, se separa en otra tabla.

### sesion (nueva)
`token_hash, usuario_id, creada_en, expira_en`
- Una fila por sesión abierta. El navegador guarda un token aleatorio en una cookie httpOnly; aquí solo se guarda su SHA-256, así que leer la tabla no permite hacerse pasar por nadie.
- Dura 30 días. Cerrar sesión borra la fila; las vencidas se limpian en cada inicio de sesión.

### expediente
`id, usuario_id, codigo, organo, juez, estado, etapa, demandante, demandado, alias, cliente, etiquetas, urgente, ultima_consulta, estado_sync`
- `UNIQUE(usuario_id, codigo)`: un abogado no puede repetir un código, pero dos abogados sí pueden tener el mismo.
- `codigo` es el que escribe el abogado al agregar el expediente.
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
`id, cuaderno_id, numero, fecha_resolucion, resolucion, acto, tipo_notificacion, fojas, proveido, sumilla, huella, primera_consulta_id`
- Cambia `expediente_id` por `cuaderno_id`: el acto pertenece a un cuaderno, y el cuaderno al expediente.
- `UNIQUE(cuaderno_id, numero)` y `UNIQUE(cuaderno_id, huella)`: la numeración se repite en cada cuaderno, por eso la unicidad es por cuaderno y no por expediente.
- **Punto abierto (SDD 3.1 y 8):** el `numero` del CEJ no es estable (el 1 es el acto más reciente y cambia al llegar actos nuevos), así que tratar un `numero` con otra huella como modificación marcaría casi todo como modificado. Propuesta: la identidad del acto es su huella; `numero` queda como posición, sin `UNIQUE`, y una modificación se detecta por el orden desde el más antiguo. Se cierra con los 20 reportes reales de la Fase 0.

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
5. Datos de identidad del consultante (DNI, etc.) nunca se guardan.
6. Cada consulta a la base filtra por el abogado de la sesión: nadie ve, edita ni borra lo de otro.

## Costo de este diseño
Si dos abogados llevan el mismo código, el CEJ se consulta dos veces (una por abogado) y se resuelve un captcha por cada una. Es el precio de mantener los casos totalmente separados. Si el volumen lo justifica, más adelante se puede compartir la consulta sin cambiar lo que ve cada abogado.

## Pendiente de decidir
- ~~Quién resuelve el captcha~~ Resuelto el 27/11: lo escribe el abogado en la web.
- Regla de identidad del acto (ver `acto`).
- Hash de contraseñas: hoy scrypt (`backend/seguridad.py`); el SDD pedía Argon2.
- Si se necesita historial de pagos o varios planes, separar `plan` en su propia tabla.
- Si cada cuaderno muestra su propio órgano, juez o estado en el CEJ, mover esos campos de `expediente` a `cuaderno`.
