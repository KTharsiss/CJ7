# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
React + Vite + TypeScript (confirmado por Lian, 27/11/2026). SPA que consume solo la API pública; hasta que exista el backend, trabaja contra un mock generado del contrato (`backend/openapi.yaml`, que edita Choto).

## Users
Abogados litigantes del Perú que llevan decenas de expedientes en el CEJ (Poder Judicial). Cada uno trabaja solo con sus propios expedientes. El uso típico es una revisión rápida cada mañana: entrar, ver en cuáles hubo cambios, leer las sumillas de los actos nuevos y salir; a ratos desde el móvil. Menos a menudo, gestionar la cartera (alta, CSV, etiquetas, alias, cliente).

## Product Purpose
Evitar que el abogado entre al CEJ expediente por expediente. Cada abogado carga sus expedientes una vez; cada mañana la plataforma los actualiza y le muestra en cuáles hubo cambios, con los actos hasta la sumilla. Éxito: el abogado sabe en un minuto qué se movió en su cartera.

## Positioning
Se vende como suscripción a abogados individuales, no a estudios. A diferencia de mirar el CEJ a mano, muestra solo lo nuevo desde la última revisión. Cada abogado tiene su propio expediente aunque otro lleve el mismo código: no se comparte nada.

## Operating Context
- La automatización contra el CEJ corre en el servidor de la plataforma; el cliente (la web) solo envía la petición. Ya no hay extensión de navegador en el producto final (decisión de Lian, 27/11/2026).
- El CEJ exige CAPTCHA en cada consulta: lo lee un OCR local en el servidor y se envía solo; si el OCR no lo lee, el abogado lo escribe en la web.
- Se actualizan todos los expedientes cada mañana; también existe «Actualizar ahora» sobre un expediente o una selección.
- El plan del abogado (`plan`, `plan_vence`) bloquea la actualización si venció.
- Sesión por cookie; correo con resumen diario de novedades.

## Capabilities and Constraints
- Datos que se muestran por expediente: código, órgano, juez, estado, etapa, demandante, demandado, alias, cliente, etiquetas, urgente, última consulta, estado de sincronización (ok, en cola, error, requiere revisión) y actos hasta la sumilla (fecha de resolución, resolución, acto, tipo de notificación, fojas, proveído, sumilla). Nada más.
- Las notificaciones del CEJ no se muestran ni se guardan. Los datos de identidad del consultante nunca se guardan.
- Novedades: acto nuevo, acto modificado, cambio de estado, de etapa o de juez; con marca de leída.
- Código de expediente de 7 partes, p. ej. 00376-2016-0-1706-JR-CO-08.
- Los actos llegan ordenados del más reciente al más antiguo; el número del recuadro no es estable.
- Sin decidir: cómo se cobra el plan (a mano o pasarela), si un operador resuelve CAPTCHAs, alojamiento.

## Evidence on Hand
Dos reportes reales del CEJ guardados en `salida/html/` (un expediente de 138 actos), que no se suben al repositorio. No hay clientes, testimonios, métricas ni precios confirmados: no inventarlos.

## Product Principles
1. Lo nuevo primero: la pantalla de entrada responde «¿qué cambió?» antes que «¿qué tengo?».
2. El abogado confía en lo que ve: nunca mostrar un acto como nuevo si no lo es; indicar siempre cuándo se consultó por última vez.
3. Cada expediente es del abogado: nada compartido, nada de otros.
4. Pocas pantallas, familiares: tabla, bandeja, línea de tiempo.
5. Español peruano jurídico claro, sin jerga de software.

## Accessibility & Inclusion
Usable en móvil para leer novedades. Contraste AA como mínimo; navegación completa por teclado.
