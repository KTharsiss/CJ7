-- Migración para bases creadas antes del worker del CEJ (se puede correr varias veces).
-- Uso: psql -U postgres -h localhost -d cej -f migracion_01_worker.sql
--      (o: backend\.venv\Scripts\python backend\preparar_base.py --migrar)

BEGIN;

-- El CEJ exige el apellido o la razón social de una de las partes para consultar.
ALTER TABLE expediente ADD COLUMN IF NOT EXISTS parte_consulta TEXT;
UPDATE expediente
   SET parte_consulta = split_part(split_part(demandante, ';', 1), ',', 1)
 WHERE parte_consulta IS NULL AND demandante IS NOT NULL;

-- El número de un acto es su posición en el reporte (1 = el más reciente) y cambia al llegar
-- actos nuevos: la identidad del acto es su huella, no su número.
ALTER TABLE acto DROP CONSTRAINT IF EXISTS acto_cuaderno_id_numero_key;

COMMIT;
