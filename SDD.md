# SDD — Plataforma de Seguimiento de Expedientes CEJ

Versión 3 · 27/11/2026 · Reemplaza al PDF del 25/11/2026 (modelo con estudios, roles y rondas, y consulta desde una extensión).
Documentos hermanos: [`modelo_datos.md`](modelo_datos.md) (detalle de las 7 tablas) y [`PLAN_DE_TRABAJO.md`](PLAN_DE_TRABAJO.md) (calendario y reparto).

> **Actualización del 29/11/2026 (pendiente de revisar con Diego).** Radware no deja pasar a un navegador automatizado (verificado el 29/11: la página se queda en «Verifying your browser…» incluso desde una IP doméstica y con perfil persistente; un Chrome abierto por una persona sí carga el formulario). Por eso el backend de la rama `cuadernos-login-backend` hace la consulta con la **extensión** en el navegador del abogado (`extension/`, coordinada por `/api/v1/ext/*`), y no con un navegador automatizado en el servidor. Además, el documento del consultante **se guarda en el perfil** del abogado (tabla `usuario`), y `expediente` lleva `parte_consulta`. Esto cambia las secciones 6, 7.1, 8 (regla 5) y 11, que siguen describiendo la versión anterior hasta que se actualicen.

## Cambios respecto a la versión 1

| Tema | Antes | Ahora |
|---|---|---|
| Cliente | Un estudio con varios usuarios | Abogados individuales con suscripción propia |
| Aislamiento | Por estudio (`estudio_id`) | Por abogado (`usuario_id`) |
| Roles | admin, abogado, asistente | Ninguno: cada usuario ve solo lo suyo |
| Expediente | Único por código y estudio, compartido por suscripciones | Una fila por abogado: `UNIQUE(usuario_id, codigo)` |
| Actualización | Rondas por estudio, frecuencia por expediente | Una vez cada mañana, todos los expedientes |
| Tablas | 13 | 7: `usuario`, `sesion`, `expediente`, `cuaderno`, `acto`, `consulta`, `novedad` |
| Cuadernos | No existían | Un expediente tiene 1 a 3 cuadernos y cada cuaderno sus propios actos (`cuaderno` entre `expediente` y `acto`) |
| Quién consulta el CEJ | Extensión en el navegador del operador | El servidor, con un navegador automatizado; la web solo manda la petición y muestra el CAPTCHA |
| Contenido guardado | Actos, partes, notificaciones | Datos principales y actos hasta la sumilla; las notificaciones del CEJ no se guardan |
| Ingresos | Por estudio | Suscripción por abogado (`plan`, `plan_vence`) |

## 1. Introducción

Cada abogado carga sus expedientes una vez. Cada mañana la plataforma los actualiza y le muestra en cuáles hubo cambios, con los actos hasta la sumilla. Se vende como suscripción a abogados, no a estudios.

**Problema.** Para ver un expediente actualizado, una persona entra al CEJ, digita los siete campos del código, resuelve el CAPTCHA y lee todo el reporte para encontrar qué cambió. Con decenas de expedientes, ese trabajo se repite cada día.

**Objetivos**
1. Registrar un expediente una sola vez por abogado y conservar su historial.
2. Actualizar todos los expedientes cada mañana con la mínima intervención humana que el CEJ permita.
3. Mostrar solo lo nuevo: actos detectados desde la última revisión, con aviso por correo o en la plataforma.
4. Ofrecer un panel: lista, filtros, detalle, línea de tiempo de actos y novedades.

**Glosario**

| Término | Significado |
|---|---|
| CEJ | Consulta de Expedientes Judiciales del Poder Judicial (cej.pj.gob.pe) |
| Expediente | Proceso judicial con código de 7 partes, p. ej. 00376-2016-0-1706-JR-CO-08 |
| Cuaderno | Parte del expediente que muestra el CEJ (principal, cautelar…); cada uno tiene sus propios actos |
| Acto | Recuadro numerado del seguimiento: fecha, resolución, acto, sumilla |
| Huella | Hash del contenido de un acto, para saber si ya se vio |
| Worker | Proceso del servidor que abre el CEJ con un navegador automatizado, rellena el formulario y trae el reporte |
| Novedad | Cambio detectado en un expediente (acto nuevo o modificado, estado, etapa, juez) |

## 2. Alcance

| Entra en el MVP | Queda fuera |
|---|---|
| Cuenta por abogado con plan y fecha de vencimiento | Resolver CAPTCHA o evadir Radware (descartado) |
| Alta de expedientes por código o carga por CSV | Descarga de escritos y adjuntos |
| Actualización diaria hecha por el servidor, con el CAPTCHA escrito por el abogado en la web | Notificaciones del CEJ y ventanas «Más detalles» |
| Detección de actos nuevos o modificados y cambios de estado, etapa o juez | Estudios, roles e invitaciones |
| Resumen diario por correo y bandeja en la plataforma | Frecuencias distintas por expediente, rondas |
| Panel con filtros, detalle y línea de tiempo | Exportar, notas, auditoría, WhatsApp (fase 2) |
| | App móvil nativa; integración o convenio con el Poder Judicial (fase 3) |

## 3. Situación actual

Existe un prototipo local: `cej_consulta.py` (Playwright, parser, huella, SQLite), `servidor.py` (Flask en 127.0.0.1:8000), `extension/` (MV3) y pruebas con HTML sintético. `cej_consulta.py` es la base del worker del servidor. `extension/` ya no es parte del producto: se conserva solo como herramienta de pruebas para cargar expedientes mientras no exista la API.

Limitaciones:
- Un solo usuario y una sola máquina; la cola se pierde al reiniciar.
- Los expedientes se cargan a mano en cada sesión.
- El parser lee también las ventanas de notificación (`myModal-*`), no solo los recuadros numerados (`pnlSeguimiento`); se corrige en la Fase 0.
- Los selectores del formulario no están verificados contra el CEJ real.
- Los 288 actos actuales en `salida/cej.sqlite` se descartan: no se migran. Incluyen ventanas de notificación y no tienen sumilla.
- Los HTML guardados mezclan UTF-8 y Latin-1; el parser debe decodificar cada texto por separado (ver `web/scripts/generar_datos_reales.py`).

### 3.1 Hallazgos sobre el reporte real (27/11/2026)

Analizados dos reportes guardados del mismo expediente (138 actos):
- **El paginador es del navegador.** Todos los actos vienen en un solo HTML (`pnlSeguimiento1` a `pnlSeguimiento138`), agrupados en 15 páginas de 10 con la clase `cpnlSeguimientoN`. Las páginas 2 a 15 solo están ocultas (`display: none`). El worker no necesita cambiar de página: le basta con guardar el DOM completo, y el parser lee todos los recuadros.
- **El número del recuadro no es estable.** El 1 es el acto más reciente y el 138 el más antiguo. Un acto nuevo desplaza a todos los demás. Por eso:
  - la huella se calcula con el contenido del acto, no con su número;
  - si hace falta distinguir actos idénticos, se usa el orden desde el más antiguo (`total − numero + 1`), que no cambia al llegar actos nuevos.
- **Por validar con los 20 reportes de la Fase 0:** que el orden sea el mismo en todos los reportes y que no existan dos actos con el mismo contenido.

## 4. Requisitos funcionales

| ID | Requisito | Prioridad |
|---|---|---|
| RF-01 | Registro e inicio de sesión con correo y contraseña; recuperación de contraseña | MVP |
| RF-02 | Plan con fecha de vencimiento (`plan_vence`); si venció, no se actualiza | MVP |
| RF-03 | Agregar un expediente por código completo, validando el formato de 7 partes | MVP |
| RF-04 | Carga masiva por CSV (`codigo,cliente`), con informe de filas inválidas | MVP |
| RF-05 | Cada abogado ve solo sus expedientes; dos abogados con el mismo código tienen casos separados | MVP |
| RF-06 | Alias, cliente, etiquetas y marca de urgente por expediente | MVP |
| RF-07 | Actualización diaria automática de todos los expedientes, hecha por el servidor | MVP |
| RF-08 | «Actualizar ahora» sobre un expediente o una selección | MVP |
| RF-09 | Detección de actos nuevos o modificados por huella y de cambios en estado, etapa o juez | MVP |
| RF-10 | La primera consulta de un expediente fija la línea base y no genera novedades | MVP |
| RF-11 | Bandeja de novedades con marca de leída | MVP |
| RF-12 | Correo con resumen diario de novedades | MVP |
| RF-13 | Detalle: datos principales, línea de tiempo de actos hasta la sumilla, historial de consultas | MVP |
| RF-14 | Búsqueda y filtros por código, cliente, órgano, estado, etiqueta y «con novedades» | MVP |
| RF-15 | Editar o borrar un expediente | MVP |
| RF-16 | Exportar expedientes y novedades a Excel/CSV | Fase 2 |
| RF-17 | WhatsApp o Telegram como canal de aviso | Fase 2 |

Se eliminan de la versión 1: invitación de usuarios y roles, suscripciones compartidas, frecuencia por expediente, rondas y auditoría.

## 5. Requisitos no funcionales

| ID | Atributo | Requisito |
|---|---|---|
| RNF-01 | Respeto al CEJ | Una consulta a la vez por abogado, pausa aleatoria de 20–45 s entre consultas, sin acceso fuera del formulario público |
| RNF-02 | Capacidad | 50 expedientes en menos de 1 h con una persona atendiendo CAPTCHAs (a confirmar con la medición de la Fase 0) |
| RNF-03 | Rendimiento de la web | Listado y detalle en menos de 1 s con 2 000 expedientes por abogado |
| RNF-04 | Disponibilidad | 99 % mensual en horario laboral (lun–sáb, 7:00–21:00, hora de Lima) |
| RNF-05 | Durabilidad | Respaldo diario con 30 días de retención; el HTML crudo de cada consulta se conserva para reprocesar |
| RNF-06 | Seguridad | HTTPS en todo, contraseñas con hash lento (scrypt hoy; Argon2 por decidir), sesiones con expiración de 30 días en cookie httpOnly, aislamiento estricto por abogado |
| RNF-07 | Privacidad | Ley 29733 de Protección de Datos Personales; los datos de un abogado solo los ve él |
| RNF-08 | Mantenibilidad | El parser se prueba contra HTML real guardado; un cambio del CEJ se detecta por alerta |
| RNF-09 | Observabilidad | Métricas de la actualización diaria (consultas, éxitos, fallos, tiempo por CAPTCHA); alerta si `error_parser` supera el 5 % |
| RNF-10 | Compatibilidad | Web en Chrome, Edge, Firefox y Safari recientes; usable en móvil para leer novedades y escribir el CAPTCHA. No requiere instalar nada |

## 6. Arquitectura

La plataforma vive en la nube y la consulta al CEJ la hace el servidor con un navegador automatizado. El abogado no instala nada: pide la actualización desde la web y escribe el CAPTCHA que el CEJ muestra, en el momento en que se lo pide.

```
Navegador del abogado             Plataforma (nube)
┌────────────────────┐  HTTPS   ┌───────────────────────────────┐
│ Web: panel,        │◄────────►│ API: auth, expedientes,       │
│ novedades,         │   SSE    │ actualizaciones               │
│ pantalla de CAPTCHA│          ├───────────────────────────────┤
└────────────────────┘          │ Worker de consulta            │────► CEJ
                                │ navegador automatizado        │      (Poder Judicial)
                                │ parsea y detecta novedades    │
                                ├───────────────────────────────┤
                                │ Base de datos · HTML crudo    │
                                │ Planificador · correo diario  │
                                └───────────────────────────────┘
```

La web solo habla con la API. El worker lee el CAPTCHA del CEJ, se lo pasa a la API para que la web lo muestre, y escribe lo que el abogado teclea.

**Decisiones clave**

| Decisión | Elegida | Descartada | Motivo |
|---|---|---|---|
| Quién consulta el CEJ | El servidor, con un navegador automatizado | Extensión en el navegador del abogado | Sin instalar nada, funciona desde el móvil y hay un solo flujo; el abogado solo escribe el CAPTCHA |
| CAPTCHA | Lo escribe el abogado en la web | Resolverlo el sistema | Una persona interviene en cada consulta (ver sección 11) |
| Lenguaje del backend | Python + FastAPI | Node.js | Reutiliza `cej_consulta.py` (Playwright), el parser y las pruebas |
| Propiedad del expediente | Una fila por abogado y código | Una copia compartida | Los casos son distintos y no comparten nada; simplifica el aislamiento |
| Cuándo se actualiza | Todos, cada mañana, a hora fija | Frecuencia por expediente | Menos estados y menos tablas |

**Costos de estas decisiones**
- Si dos abogados llevan el mismo código, el CEJ se consulta dos veces y se resuelve un CAPTCHA por cada una. Si el volumen lo justifica, se podrá compartir la consulta sin cambiar lo que ve cada abogado.
- Un servidor en la nube es más fácil de bloquear para Radware que el navegador de una persona. Es el riesgo principal de esta arquitectura (sección 14); se mide en la Fase 0 antes de construir el worker.

## 7. Diseño de componentes

### 7.1 Worker de consulta del CEJ (Choto, con apoyo de Lian en la Fase 0)
- Navegador automatizado (Playwright) en el servidor, basado en `cej_consulta.py`. Un solo worker activo por abogado.
- **Ciclo por expediente.** Abre el formulario, rellena los siete campos del código y la parte, captura la imagen del CAPTCHA y la publica para la web. Espera el texto del abogado, pulsa Consultar, abre el detalle y guarda el DOM completo (todos los recuadros, sin cambiar de página; ver 3.1).
- **Sin lógica de negocio.** Entrega el HTML crudo al procesador de reportes; no decide qué es nuevo.
- **Selectores** en un solo módulo, verificados con `--inspect` en la Fase 0.
- **Identidad del consultante.** Si el CEJ pide DNI u otro dato, se pide al abogado en la web, se usa en esa sesión y no se guarda.
- Si el CEJ muestra la verificación de Radware, el worker no intenta evadirla: marca `bloqueado`, pausa la actualización y la web lo informa (ver decisión pendiente 7).

### 7.2 API backend (Choto)
- Python 3.12 + FastAPI. Contrato en `backend/openapi.yaml`.
- Módulos: `auth`, `expedientes`, `novedades`, `plan`, `actualizaciones`.
- Toda consulta lleva el `usuario_id` autenticado; el aislamiento se aplica en el repositorio, no en cada endpoint.

### 7.3 Motor de actualización (Choto)
- **Planificador.** A una hora fija de la mañana marca todos los expedientes como pendientes (`estado_sync = en_cola`), salvo los de abogados con el plan vencido.
- **Procesador de reportes.** Recibe el HTML, lo guarda, lo parsea (solo recuadros `pnlSeguimiento`), compara huellas y genera novedades. Si el parser falla, guarda el HTML y marca `requiere_revision`.
- **Cola de trabajo.** Un expediente en consulta queda bloqueado un tiempo para no consultarlo dos veces. La tecnología de la cola se decide en la semana 3.

### 7.4 Frontend web (Lian)
- React + Vite + TypeScript, servido como SPA; consume solo la API pública. Está en `web/`; contexto de producto en `PRODUCT.md`.
- Vistas: Novedades (entrada), Mis expedientes (tabla con filtros y búsqueda), Detalle (línea de tiempo de actos), Actualizar (CAPTCHA y progreso), Configuración y plan.
- La vista Actualizar muestra la imagen del CAPTCHA con el campo en foco automático, para resolver cada uno en segundos, y el progreso en vivo.
- Trabaja contra un mock (`src/api/mock.ts`) hasta que exista el contrato; `src/api/client.ts` es el único punto que cambia.

### 7.5 Notificaciones
- Correo transaccional (Amazon SES o similar): resumen diario con las novedades.
- Marca de novedades no leídas en la plataforma.
- Fase 2: WhatsApp o Telegram.

## 8. Modelo de datos

Siete tablas (detalle y reglas en [`modelo_datos.md`](modelo_datos.md)). Base de datos: PostgreSQL.

```
usuario ──< sesion
   │
   └──< expediente ──< cuaderno ──< acto
            │  └────────< novedad >── acto, cuaderno (opcionales)
            └──< consulta
```

| Tabla | Campos clave | Notas |
|---|---|---|
| `usuario` | id, email, nombre, clave_hash, plan, plan_vence, activo | El plan que paga el abogado va aquí; correo único sin distinguir mayúsculas |
| `sesion` | token_hash, usuario_id, creada_en, expira_en | Solo se guarda el SHA-256 del token de la cookie; dura 30 días |
| `expediente` | id, usuario_id, codigo, organo, juez, estado, etapa, demandante, demandado, alias, cliente, etiquetas, urgente, ultima_consulta, estado_sync | `UNIQUE(usuario_id, codigo)`; `estado_sync`: ok, en_cola, error, requiere_revision |
| `cuaderno` | id, expediente_id, codigo, nombre, orden, primera_consulta_id | Se crea al leer el CEJ, no lo escribe el abogado; `UNIQUE(expediente_id, codigo)` |
| `acto` | id, cuaderno_id, numero, fecha_resolucion, resolucion, acto, tipo_notificacion, fojas, proveido, sumilla, huella, primera_consulta_id | Solo hasta la sumilla |
| `consulta` | id, expediente_id, usuario_id, inicio, resultado, cuadernos_leidos, paginas_leidas, actos_encontrados, html_uri | Resultado: ok, captcha_fallido, bloqueado, sin_resultados, error_parser |
| `novedad` | id, expediente_id, tipo, acto_id, detalle, leida, leida_en, creada_en | Tipo: acto_nuevo, acto_modificado, cuaderno_nuevo, cambio_estado, cambio_etapa, cambio_juez; `cuaderno_id` opcional |

Reglas:
1. La primera consulta fija la línea base: no genera novedades.
2. Se leen todos los cuadernos y, en cada uno, todos los recuadros; `cuadernos_leidos` y `paginas_leidas` lo registran.
3. Un cuaderno que aparece después de la línea base genera una novedad `cuaderno_nuevo`; sus actos forman su propia línea base.
4. Un cuaderno o un acto ausente en una consulta nueva no se borra: se marca para revisión.
5. Los datos de identidad del consultante (DNI, etc.) nunca se guardan.
6. Las notificaciones del CEJ (tarjetas y ventanas «Más detalles») no se guardan.

**Punto abierto con Choto.** `modelo_datos.md` define `UNIQUE(cuaderno_id, numero)` y trata un `numero` con otra huella como modificación. Como `numero` cambia al llegar actos nuevos (3.1), esa regla marcaría casi todos los actos como modificados. Propuesta: la identidad del acto es su huella de contenido; `numero` se guarda solo como posición, sin restricción de unicidad, y una modificación se detecta por el orden desde el más antiguo. Se cierra con los 20 reportes reales.

El HTML crudo de cada consulta va a almacenamiento de objetos referenciado por `consulta.html_uri`, y no se sube al repositorio.

## 9. API REST

Una sola superficie bajo `/api/v1`, con sesión por cookie. El contrato definitivo es `backend/openapi.yaml` (lo edita Choto); la web ya implementa estas operaciones contra su mock.

| Método y ruta | Propósito |
|---|---|
| `POST /auth/registro`, `/auth/login`, `/auth/logout`, `/auth/recuperar` | Sesión (RF-01) |
| `GET /plan` | Plan y vencimiento (RF-02) |
| `GET /expedientes?q=&estado=&etiqueta=&novedades=` | Listado con filtros (RF-14) |
| `POST /expedientes` | Alta por código (RF-03) |
| `POST /expedientes/importar` | Alta masiva por CSV (RF-04) |
| `GET /expedientes/{id}` | Detalle con actos y consultas (RF-13) |
| `PATCH /expedientes/{id}` | Alias, cliente, etiquetas, urgente (RF-06) |
| `DELETE /expedientes/{id}` | Dejar de seguir (RF-15) |
| `GET /novedades?leidas=false`, `POST /novedades/marcar-leidas` | Bandeja (RF-11) |
| `POST /actualizaciones` | Inicia la actualización de todos o de una lista de ids (RF-07, RF-08) |
| `GET /actualizaciones/actual` | Estado: fase, hechos, expediente en curso, imagen del CAPTCHA |
| `POST /actualizaciones/actual/captcha` | Texto del CAPTCHA escrito por el abogado |
| `POST /actualizaciones/actual/identidad` | Documento que el CEJ pida; se usa en la sesión y no se guarda |
| `DELETE /actualizaciones/actual` | Cancelar |

Eventos en tiempo real hacia la web (nueva imagen de CAPTCHA, progreso, novedad) por Server-Sent Events en `GET /eventos`. Hasta que existan, la web consulta `GET /actualizaciones/actual` cada pocos segundos.

## 10. Flujo de actualización diaria

La plataforma decide qué actualizar y cuándo, y consulta, compara y avisa sola; el abogado solo escribe el CAPTCHA que le pide la web. Decisión confirmada el 27/11/2026: el CAPTCHA lo escribe el abogado.

1. A la hora fija de la mañana, el planificador marca como pendientes los expedientes de los abogados con plan vigente.
2. El abogado abre la web, que muestra «Hay N expedientes por actualizar», e inicia la actualización (o usa «Actualizar ahora» sobre una selección).
3. El worker abre el CEJ, rellena el formulario y publica la imagen del CAPTCHA.
4. La web la muestra con el campo en foco; el abogado la escribe y la envía.
5. El worker consulta, abre el detalle y guarda el DOM completo.
6. El procesador parsea, compara huellas y campos, y crea las novedades.
7. Pausa de 20–45 s y se pasa al siguiente expediente.

**Programación**
- Orden de la cola: urgentes primero, luego los que llevan más tiempo sin consultarse.
- Una actualización activa por abogado; cada abogado atiende solo la suya.
- La actualización puede cancelarse y retomarse; lo ya consultado no se repite.

**Detección de cambios**
- Actos: la huella se calcula sobre el contenido normalizado (fecha, resolución, acto, sumilla), nunca sobre `numero`. Huella desconocida = acto nuevo.
- Campos generales: se comparan estado, etapa y juez con la consulta anterior; cada diferencia es una novedad.
- La primera consulta de un expediente no genera novedades.

**Resultados y reintentos**

| Resultado | Acción |
|---|---|
| `ok` | Guarda, genera novedades, marca `ok` |
| `captcha_fallido` | Pide nueva imagen; tras 3 fallos marca `error` y sigue con el siguiente |
| `bloqueado` (Radware) | Pausa la actualización y avisa al abogado en la web; no se intenta evadir |
| `sin_resultados` | Marca `requiere_revision` (revisar el código); no reintenta |
| `error_parser` | Guarda el HTML, marca `requiere_revision` y alerta al equipo técnico |
| Sin respuesta del abogado (10 min) | Pausa la actualización y deja pendiente lo que falta |

## 11. Seguridad, privacidad y aspectos legales

La plataforma no resuelve CAPTCHAs ni evade la verificación de Radware: una persona (el abogado) interviene en cada consulta. Es la frontera que hace defendible el sistema ante el Poder Judicial, aunque la consulta la ejecute el servidor.

**Seguridad**
- Aislamiento por abogado en cada consulta a la base de datos, con pruebas automáticas de acceso cruzado desde la semana 3.
- El worker solo accede al formulario público del CEJ; nunca a sesiones ni cuentas del abogado.
- Los datos de identidad que pida el CEJ pasan de la web al worker en esa sesión y no se guardan ni se registran en logs.
- Cifrado en tránsito (TLS 1.2+) y en reposo; límite de intentos de login con bloqueo temporal tras 5 fallos.

**Privacidad (Ley 29733)**
- Cada abogado es titular de sus datos; la plataforma actúa como encargada del tratamiento. Si se crea un banco de datos, debe inscribirse ante la Autoridad Nacional de Protección de Datos Personales.
- Política de privacidad y términos de uso aceptados en el alta.
- Al borrar un expediente se eliminan sus actos, consultas y HTML en 30 días.

**Uso del CEJ**
- Volumen prudente: pausas aleatorias, una consulta a la vez por abogado, una vez al día por expediente.
- *Decisión pendiente 4:* revisión legal de los términos de uso del CEJ antes del piloto.
- Explorar con el Poder Judicial un canal oficial (convenio o servicio de datos).

## 12. Infraestructura, despliegue y observabilidad

Despliegue pequeño con contenedores; se puede crecer sin rediseñar. *Decisión pendiente 3: proveedor de alojamiento.*

| Elemento | Elección inicial | Motivo |
|---|---|---|
| Cómputo | 1 VM con Docker Compose: `api`, `worker` (con navegador), `scheduler`, `web` | Simple de operar; el worker necesita un navegador instalado |
| Salida a internet | IP del servidor a validar contra el CEJ | Riesgo de bloqueo (sección 14) |
| Base de datos | PostgreSQL gestionado | Respaldos y parches automáticos |
| Archivos | Almacenamiento de objetos S3 compatible | HTML crudo de consultas |
| Proxy | Caddy o Nginx con TLS automático | HTTPS sin gestión manual |
| Correo | Amazon SES o equivalente, con SPF, DKIM y DMARC | Entregabilidad |
| CI/CD | GitHub Actions: pruebas en cada pull request, despliegue a `staging` y luego `produccion` | Despliegue repetible |
| Registro y métricas | Logs JSON + Sentry + panel de métricas | RNF-09 |

**Alertas operativas.** `error_parser` superior al 5 %, actualización diaria sin avance durante 15 min, expedientes sin actualizar hace más de 3 días y errores 5xx de la API.

**Entornos.** Local con Docker Compose y HTML real guardado para pruebas (fuera del repositorio); `staging` con datos ficticios; `produccion`.

## 13. Plan de entregas

Calendario de 8 semanas desde el lunes 30/11/2026. Detalle y casillas en `PLAN_DE_TRABAJO.md`.

| Semana | Fechas | Fase | Puerta de salida |
|---|---|---|---|
| 1–2 | 30 nov – 11 dic | Fase 0: validar parser y selectores | Parser acierta en ≥ 95 % de reportes reales |
| 3 | 14 – 18 dic | Contrato de la API y andamiaje | Contrato congelado |
| 4–6 | 21 dic – 8 ene | Flujo diario de actualización (incluye feriados 25/12 y 1/1) | Primera actualización de punta a punta con un expediente real |
| 7–8 | 11 – 22 ene | Avisos, planes, despliegue y piloto | Piloto: 3 abogados, ~100 expedientes, 2 semanas |

### 13.1 Reparto del trabajo

| Área | Choto (A) · Backend y datos | Lian (B) · Web |
|---|---|---|
| Carpetas propias | `backend/`, `migraciones/`, `infra/` | `web/` (y `extension/` como herramienta de pruebas hasta que exista la API) |
| Fase 0 | Parser y huella con reportes reales; esquema de 7 tablas | Selectores, 20 reportes reales, tiempo por CAPTCHA, prueba de bloqueo desde un servidor |
| Contrato y andamiaje | `openapi.yaml`, auth, repositorio con CI | Esqueleto de `web/` y maqueta con mock (hecho) |
| Actualización | Worker de consulta, endpoints, planificador, cola, procesador | Pantalla de CAPTCHA con progreso en vivo, panel «Mis expedientes», bloqueo por plan vencido |
| Avisos | Correo diario, control de plan | Bandeja de novedades, detalle con línea de tiempo, configuración y plan |
| Calidad y operación | Pruebas de API y aislamiento, despliegue, respaldos | Pruebas de punta a punta de la web |

**Coordinación**
- El contrato vive en `backend/openapi.yaml`; lo edita Choto y, tras la semana 3, cualquier cambio se acuerda entre los dos.
- Una rama `feature/<area>-<tema>` por tarea; cada pull request lo revisa la otra persona.
- Sincronización dos veces por semana y prueba conjunta en cada puerta.
- No se suben al repositorio HTML de expedientes reales, bases de datos (`salida/`), contraseñas ni tokens.

## 14. Riesgos y decisiones pendientes

| Riesgo | Impacto | Mitigación |
|---|---|---|
| El CEJ cambia su HTML o endurece la verificación | Alto: actualizaciones fallidas | HTML crudo guardado, alerta por `error_parser`, selectores en un solo módulo |
| Radware bloquea la IP o el navegador automatizado del servidor | Alto: la arquitectura no funciona | Probarlo en la Fase 0 desde un servidor real antes de construir el worker; pausas y ritmo bajo; proveedor y salida a internet elegidos con esa prueba |
| El tiempo humano por CAPTCHA no escala | Medio: cartera grande sin actualizar | Medirlo en la Fase 0 antes de comprometer fechas |
| Fuga de datos entre abogados | Alto: legal y reputacional | Aislamiento en el repositorio y pruebas de acceso cruzado |
| Objeción legal al uso automatizado del CEJ | Alto | Persona en cada consulta, revisión de términos antes del piloto |
| Falsas novedades por numeración o cambio del parser | Medio: pérdida de confianza | Huella sobre contenido normalizado, reprocesar HTML guardado antes de desplegar |

| # | Decisión pendiente | Quién | Para cuándo |
|---|---|---|---|
| 1 | ~~Quién resuelve el CAPTCHA~~ Resuelto el 27/11: lo escribe el abogado en la web | Lian | — |
| 2 | Cobro de planes: `plan_vence` a mano o pasarela de pago | Choto | Antes de la semana 7 |
| 3 | Alojamiento (AWS, Google Cloud u otro) | Choto | Antes de la semana 7 |
| 4 | Revisión legal de los términos de uso del CEJ | Ambos | Antes del piloto |
| 5 | Regla de identidad del acto (3.1 y 8) | Ambos | Al cerrar la Fase 0 |
| 6 | Si se necesita historial de pagos o varios planes, separar `plan` en su propia tabla | Choto | Después del piloto |
| 7 | Qué se hace si el CEJ muestra la verificación de Radware en el servidor: solo pausar y avisar, o alguna vía para que el abogado la complete | Ambos | Tras la prueba de bloqueo de la Fase 0 |
| 8 | Quién construye el worker de consulta (propuesto: Choto, dentro de `backend/`) y qué se hace con `extension/` cuando exista la API | Ambos | Antes de la semana 4 |
