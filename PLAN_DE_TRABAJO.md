# Plan de trabajo — Plataforma de seguimiento de expedientes CEJ

Documento vivo. Base: `SDD — Plataforma de Seguimiento de Expedientes CEJ.pdf` y `modelo_datos.md` (versión simplificada de 5 tablas).
Los plazos son estimaciones y se ajustan al cerrar la Fase 0.

## Equipo

| Rol | Persona | Se encarga de | Carpetas propias |
|---|---|---|---|
| **A** | Choto | Backend y datos | `backend/`, `migraciones/`, `infra/` |
| **B** | Lian | Extensión y web | `extension/`, `web/` |

Nadie edita las carpetas del otro. Se coordinan por el contrato de la API (`backend/openapi.yaml`, lo edita A).

## Producto en una línea
Cada abogado carga sus expedientes una vez. Cada mañana la plataforma los actualiza y le muestra en cuáles hubo cambios, con los actos hasta la sumilla. Se vende como suscripción a abogados, no a estudios.

## Calendario tentativo (8 semanas desde el lunes 30/11/2026)

| Semana | Fechas | Fase |
|---|---|---|
| 1–2 | 30 nov – 11 dic | Fase 0: validar parser y selectores |
| 3 | 14 – 18 dic | Contrato de la API y andamiaje |
| 4–6 | 21 dic – 8 ene | Flujo diario de actualización (incluye feriados del 25/12 y 1/1) |
| 7–8 | 11 – 22 ene | Avisos, planes, despliegue y piloto |

## Semanas 1–2 · Fase 0: validar el parser

**Choto (A)**
- [ ] Corregir `parsear_reporte` para leer solo los recuadros numerados (`pnlSeguimiento`) e ignorar las ventanas de notificación (`myModal-*`).
- [ ] Leer todas las páginas del paginador y calcular la huella con `numero`.
- [ ] Pruebas con HTML real guardado (sin subir esos HTML al repo).
- [ ] Esquema de las 5 tablas y script de migración. Los 288 actos actuales se descartan.

**Lian (B)**
- [ ] Verificar los selectores del formulario del CEJ con `--inspect`.
- [ ] Capturar 20 reportes reales y entregárselos a Choto por un canal privado.
- [ ] Medir el tiempo humano por captcha y por expediente.
- [ ] Confirmar cómo se cambia de página (1, 2, 3, 4) desde la extensión y si el número del recuadro es estable.

**Puerta 1:** el parser acierta en el 95 % o más de los reportes reales.

## Semana 3 · Contrato y andamiaje

**Choto (A)**
- [ ] `backend/openapi.yaml` con todos los endpoints.
- [ ] Registro, inicio de sesión y recuperación de contraseña.
- [ ] Repositorio con CI (pruebas en cada pull request).

**Lian (B)**
- [ ] Maqueta de la web contra un mock generado del contrato.
- [ ] Vinculación de la extensión con un token de dispositivo.
- [ ] Esqueleto de `web/` y `extension/`.

**Puerta 2:** contrato congelado. Los cambios posteriores se acuerdan entre los dos.

## Semanas 4–6 · Flujo diario de actualización

**Choto (A)**
- [ ] Endpoints de expedientes: alta por código, carga por CSV, detalle, editar alias/cliente/etiquetas, borrar.
- [ ] Planificador de la mañana: marca todos los expedientes como pendientes a una hora fija.
- [ ] Cola de trabajo y endpoints `/ext/*` para la extensión.
- [ ] Procesador de reportes: parsea, compara huellas y crea novedades. La primera consulta fija la línea base.

**Lian (B)**
- [ ] Extensión: pide el siguiente expediente, abre el CEJ, rellena y sube la imagen del captcha.
- [ ] Extensión: recorre las páginas del paginador y devuelve el HTML.
- [ ] Pantalla de captcha con foco automático y progreso en vivo.
- [ ] Panel "Mis expedientes": lista, filtros y búsqueda.

**Puerta 3:** primera actualización de punta a punta con un expediente real.

## Semanas 7–8 · Avisos, planes y salida

**Choto (A)**
- [ ] Correo de resumen diario con las novedades.
- [ ] Control de plan: `plan_vence` bloquea la actualización si venció.
- [ ] Despliegue en staging y producción, respaldos y monitoreo.
- [ ] Pruebas de API y de aislamiento entre abogados.

**Lian (B)**
- [ ] Bandeja de novedades con marca de leída.
- [ ] Detalle del expediente con línea de tiempo de actos.
- [ ] Pantallas de configuración y de plan.
- [ ] Pruebas de punta a punta y empaquetado de la extensión.

**Puerta 4:** piloto con 3 abogados y unos 100 expedientes durante 2 semanas.

## Cómo trabajamos
- Rama principal `main`. Cada tarea va en una rama `feature/<area>-<tema>` y entra por pull request.
- Cada pull request lo revisa la otra persona.
- Reunión corta de sincronización dos veces por semana y prueba conjunta en cada puerta.
- Un issue por tarea, asignado a su responsable.
- No se suben al repositorio: HTML de expedientes reales, bases de datos (`salida/`), contraseñas ni tokens.

## Decisiones pendientes

| # | Decisión | Quién | Para cuándo | Afecta a |
|---|---|---|---|---|
| 1 | Quién resuelve el captcha cada mañana: cada abogado el suyo o un operador | Ambos | Antes de la semana 4 | Flujo, pantalla de captcha |
| 2 | Cobro de los planes: registrar `plan_vence` a mano o integrar pasarela de pago | Choto | Antes de la semana 7 | Backend, puede sumar 1–2 semanas |
| 3 | Dónde se aloja (AWS, Google Cloud u otro) | Choto | Antes de la semana 7 | Infraestructura |
| 4 | Revisión legal de los términos de uso del CEJ | Ambos | Antes del piloto | Lanzamiento |
| 5 | Actualizar el SDD al modelo de 5 tablas (quitar estudios, rondas, roles) | Lian | Semana 1 | Documentación |

## Riesgos principales
- **El CEJ cambia su HTML o endurece la verificación.** Se guarda el HTML crudo y se alerta por `error_parser`.
- **El tiempo humano por captcha no escala.** Se mide en la Fase 0 antes de comprometer fechas.
- **Fuga de datos entre abogados.** Pruebas automáticas de acceso cruzado desde la semana 3.
- **Objeción legal al uso automatizado del CEJ.** Una persona interviene en cada consulta y se revisan los términos antes del piloto.

## Definición de terminado (por tarea)
1. Funciona en el entorno local de la otra persona.
2. Tiene pruebas automáticas cuando toca lógica.
3. El pull request fue revisado por la otra persona.
4. El contrato OpenAPI y la documentación están al día.
