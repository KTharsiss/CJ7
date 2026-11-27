# Modelo de datos tentativo — Seguimiento CEJ (5 tablas)

## Premisas del producto
- SaaS: se vende un plan a **abogados** individuales, no a estudios.
- Cada mañana se actualizan **todos** los expedientes (sin frecuencias ni rondas).
- Cada abogado trabaja con **sus propios expedientes**. Varios abogados pueden llevar el mismo código, pero son casos distintos y no comparten nada: cada uno tiene su propio expediente, con sus propios actos y novedades.
- Por cada expediente se muestran los datos principales y los actos **hasta la sumilla**. Nada más.
- Las notificaciones del CEJ (tarjetas y ventanas "Más detalles") no se guardan.

## Diagrama

```mermaid
erDiagram
    USUARIO ||--o{ EXPEDIENTE : tiene
    USUARIO ||--o{ CONSULTA : "resuelve el captcha"
    EXPEDIENTE ||--o{ ACTO : contiene
    EXPEDIENTE ||--o{ CONSULTA : "se consulta en"
    EXPEDIENTE ||--o{ NOVEDAD : genera
    CONSULTA ||--o{ ACTO : "detecta por primera vez"
    ACTO ||--o| NOVEDAD : origina
```

## Tablas

### usuario
`id, email, nombre, plan, plan_vence, activo`
El plan que paga el abogado va aquí. Si luego se necesita historial de pagos, se separa en otra tabla.

### expediente
`id, usuario_id, codigo, organo, juez, estado, etapa, demandante, demandado, alias, cliente, etiquetas, urgente, ultima_consulta, estado_sync`
- `UNIQUE(usuario_id, codigo)`: un abogado no puede repetir un código, pero dos abogados sí pueden tener el mismo.
- `demandante` y `demandado` son texto; varias partes se separan con "; ".
- `estado_sync`: ok, en_cola, error, requiere_revision.

### acto (hasta la sumilla)
`id, expediente_id, numero, fecha_resolucion, resolucion, acto, tipo_notificacion, fojas, proveido, sumilla, huella, primera_consulta_id`
- `UNIQUE(expediente_id, numero)` y `UNIQUE(expediente_id, huella)`.
- Si cambia la huella de un `numero` ya conocido, es una modificación, no un acto nuevo.

### consulta
`id, expediente_id, usuario_id, inicio, resultado (ok, captcha_fallido, bloqueado, sin_resultados, error_parser), paginas_leidas, actos_encontrados, html_uri`
`usuario_id` es quien resolvió el captcha (el dueño del expediente).

### novedad
`id, expediente_id, tipo (acto_nuevo, acto_modificado, cambio_estado, cambio_etapa, cambio_juez), acto_id (opcional), detalle, leida, leida_en, creada_en`
Pertenece a un solo abogado, por eso la lectura es un campo y no una tabla.

## Reglas
1. La primera consulta de un expediente fija la línea base: no genera novedades.
2. Se leen todas las páginas del paginador; `paginas_leidas` lo registra.
3. Un acto ausente en una consulta nueva no se borra: se marca para revisión.
4. Datos de identidad del consultante (DNI, etc.) nunca se guardan.

## Costo de este diseño
Si dos abogados llevan el mismo código, el CEJ se consulta dos veces (una por abogado) y se resuelve un captcha por cada una. Es el precio de mantener los casos totalmente separados. Si el volumen lo justifica, más adelante se puede compartir la consulta sin cambiar lo que ve cada abogado.

## Pendiente de decidir
- Quién resuelve el captcha cada mañana (cada abogado el suyo, o un operador). No cambia las tablas, pero sí el flujo.
- Si se necesita historial de pagos o varios planes, separar `plan` en su propia tabla.
