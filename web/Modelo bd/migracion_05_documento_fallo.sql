-- Hora del último intento fallido de descargar el documento de un acto. Mientras sea reciente
-- (CEJ_REINTENTO_DOCUMENTO_H, 24 h por defecto) no se vuelve a pedir al CEJ en cada consulta.
-- Se puede correr varias veces.

BEGIN;

ALTER TABLE acto ADD COLUMN IF NOT EXISTS documento_fallo TIMESTAMPTZ;

COMMIT;
