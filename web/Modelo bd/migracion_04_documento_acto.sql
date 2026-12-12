-- Documento (resolución, decreto…) que el CEJ ofrece para descargar en algunos actos.
-- La extensión lo descarga durante la consulta y el backend lo guarda en backend/salida/documentos/.
-- Se puede correr varias veces.

BEGIN;

ALTER TABLE acto ADD COLUMN IF NOT EXISTS documento        TEXT;   -- ruta del archivo, relativa a backend/
ALTER TABLE acto ADD COLUMN IF NOT EXISTS documento_nombre TEXT;   -- nombre con el que se descarga
ALTER TABLE acto ADD COLUMN IF NOT EXISTS documento_tipo   TEXT;   -- tipo MIME (application/pdf…)

COMMIT;
