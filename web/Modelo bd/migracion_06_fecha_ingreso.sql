-- «Fecha de Ingreso» de cada acto: cuándo se presentó un escrito. Con ella la lista de expedientes muestra
-- el último escrito y filtra los que llevan meses sin escritos. Se llena en la siguiente consulta al CEJ
-- (o al momento con: .venv\Scripts\python rellenar_fecha_ingreso.py). Se puede correr varias veces.

BEGIN;

ALTER TABLE acto ADD COLUMN IF NOT EXISTS fecha_ingreso DATE;

COMMIT;
