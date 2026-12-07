-- Datos completos del «Reporte de expediente» del CEJ (los que faltaban en la tabla expediente).
-- Se llenan en la siguiente consulta al CEJ. Se puede correr varias veces.

BEGIN;

ALTER TABLE expediente ADD COLUMN IF NOT EXISTS distrito          TEXT;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS especialista      TEXT;   -- especialista legal
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS fecha_inicio      DATE;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS proceso           TEXT;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS observacion       TEXT;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS especialidad      TEXT;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS materia           TEXT;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS fecha_conclusion  DATE;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS ubicacion         TEXT;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS motivo_conclusion TEXT;
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS sumilla           TEXT;   -- sumilla de la demanda

COMMIT;
