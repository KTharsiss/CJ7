-- Modelo de datos — Seguimiento CEJ (7 tablas). PostgreSQL.
-- Detalle y reglas en modelo_datos.md.
-- Uso: psql -U postgres -d cej -f schema.sql   (se puede volver a correr: borra y crea de nuevo)

BEGIN;

DROP TABLE IF EXISTS sesion, novedad, acto, cuaderno, consulta, expediente, usuario CASCADE;

CREATE TABLE usuario (
    id          BIGSERIAL PRIMARY KEY,
    email       TEXT        NOT NULL UNIQUE,
    nombre      TEXT        NOT NULL,
    clave_hash  TEXT        NOT NULL,        -- scrypt con sal (backend/seguridad.py); nunca la contraseña
    -- Lo que pide el CEJ para validar a quien consulta; se completa en Configuración.
    tipo_documento      TEXT CHECK (tipo_documento IN ('DNI', 'CE')),
    numero_documento    TEXT,
    codigo_verificacion TEXT,
    fecha_emision       DATE,
    fecha_nacimiento    DATE,
    plan        TEXT        NOT NULL DEFAULT 'prueba',
    plan_vence  DATE,
    activo      BOOLEAN     NOT NULL DEFAULT TRUE
);

-- Una fila por sesión abierta. La cookie lleva el token; aquí solo su SHA-256.
CREATE TABLE sesion (
    token_hash  TEXT        PRIMARY KEY,
    usuario_id  BIGINT      NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    creada_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expira_en   TIMESTAMPTZ NOT NULL
);

CREATE TABLE expediente (
    id               BIGSERIAL PRIMARY KEY,
    usuario_id       BIGINT  NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    codigo           TEXT    NOT NULL,
    organo           TEXT,
    juez             TEXT,
    estado           TEXT,
    etapa            TEXT,
    demandante       TEXT,            -- varias partes separadas con "; "
    demandado        TEXT,
    -- Resto del «Reporte de expediente» del CEJ
    distrito          TEXT,
    especialista      TEXT,            -- especialista legal
    fecha_inicio      DATE,
    proceso           TEXT,
    observacion       TEXT,
    especialidad      TEXT,
    materia           TEXT,
    fecha_conclusion  DATE,
    ubicacion         TEXT,
    motivo_conclusion TEXT,
    sumilla           TEXT,            -- sumilla de la demanda
    alias           TEXT,
    cliente          TEXT,
    parte_consulta   TEXT,            -- apellido o razón social de una parte: el CEJ lo exige para consultar
    etiquetas        TEXT[]  NOT NULL DEFAULT '{}',
    urgente          BOOLEAN NOT NULL DEFAULT FALSE,
    ultima_consulta  TIMESTAMPTZ,
    estado_sync      TEXT    NOT NULL DEFAULT 'en_cola'
                     CHECK (estado_sync IN ('ok', 'en_cola', 'error', 'requiere_revision')),
    UNIQUE (usuario_id, codigo)
);

CREATE TABLE consulta (
    id                 BIGSERIAL PRIMARY KEY,
    expediente_id      BIGINT      NOT NULL REFERENCES expediente(id) ON DELETE CASCADE,
    usuario_id         BIGINT      NOT NULL REFERENCES usuario(id)    ON DELETE CASCADE, -- quien resolvió el captcha
    inicio             TIMESTAMPTZ NOT NULL DEFAULT now(),
    resultado          TEXT        NOT NULL
                       CHECK (resultado IN ('ok', 'captcha_fallido', 'bloqueado', 'sin_resultados', 'error_parser')),
    cuadernos_leidos   INTEGER     NOT NULL DEFAULT 0,
    paginas_leidas     INTEGER     NOT NULL DEFAULT 0,
    actos_encontrados  INTEGER     NOT NULL DEFAULT 0,
    html_uri           TEXT
);

CREATE TABLE cuaderno (
    id                   BIGSERIAL PRIMARY KEY,
    expediente_id        BIGINT  NOT NULL REFERENCES expediente(id) ON DELETE CASCADE,
    codigo               TEXT    NOT NULL,   -- número completo del cuaderno según el CEJ
    nombre               TEXT,               -- etiqueta del CEJ (principal, cautelar, ...)
    orden                INTEGER NOT NULL,   -- posición en la lista: 1, 2, 3...
    primera_consulta_id  BIGINT  REFERENCES consulta(id) ON DELETE SET NULL,
    UNIQUE (expediente_id, codigo)
);

CREATE TABLE acto (
    id                   BIGSERIAL PRIMARY KEY,
    cuaderno_id          BIGINT  NOT NULL REFERENCES cuaderno(id) ON DELETE CASCADE,
    numero               INTEGER NOT NULL,   -- posición en el reporte (1 = el más reciente); cambia al llegar actos
    fecha_resolucion     DATE,
    resolucion           TEXT,
    acto                 TEXT,
    tipo_notificacion    TEXT,
    fojas                TEXT,
    proveido             DATE,
    sumilla              TEXT,
    huella               TEXT    NOT NULL,
    documento            TEXT,               -- archivo descargado del CEJ (ruta relativa a backend/), si lo hay
    documento_nombre     TEXT,
    documento_tipo       TEXT,
    fecha_ingreso        DATE,               -- cuándo se presentó (escritos); «Fecha de Ingreso» del CEJ
    documento_fallo      TIMESTAMPTZ,        -- último intento fallido: no se reintenta antes de 24 h
    primera_consulta_id  BIGINT  REFERENCES consulta(id) ON DELETE SET NULL,
    UNIQUE (cuaderno_id, huella)         -- la identidad del acto es su contenido, no su número
);

CREATE TABLE novedad (
    id             BIGSERIAL PRIMARY KEY,
    expediente_id  BIGINT      NOT NULL REFERENCES expediente(id) ON DELETE CASCADE,
    tipo           TEXT        NOT NULL
                   CHECK (tipo IN ('acto_nuevo', 'acto_modificado', 'cuaderno_nuevo',
                                   'cambio_estado', 'cambio_etapa', 'cambio_juez')),
    acto_id        BIGINT      REFERENCES acto(id)     ON DELETE SET NULL,
    cuaderno_id    BIGINT      REFERENCES cuaderno(id) ON DELETE SET NULL,
    detalle        TEXT,
    leida          BOOLEAN     NOT NULL DEFAULT FALSE,
    leida_en       TIMESTAMPTZ,
    creada_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX ON usuario (lower(email));
CREATE INDEX ON sesion     (usuario_id);
CREATE INDEX ON expediente (usuario_id);
CREATE INDEX ON cuaderno   (expediente_id);
CREATE INDEX ON consulta   (expediente_id, inicio DESC);
CREATE INDEX ON novedad    (expediente_id, leida, creada_en DESC);

COMMIT;
