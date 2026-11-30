-- Datos que pide el CEJ para validar la identidad de quien consulta (ventana «Validación de identidad
-- del consultante»). Se guardan en el perfil del abogado para no pedirlos en cada consulta.
-- Se puede correr varias veces.

BEGIN;

ALTER TABLE usuario ADD COLUMN IF NOT EXISTS tipo_documento      TEXT;   -- DNI o CE
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS numero_documento    TEXT;
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS codigo_verificacion TEXT;   -- dígito del DNI
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS fecha_emision       DATE;
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS fecha_nacimiento    DATE;

ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_tipo_documento_check;
ALTER TABLE usuario ADD CONSTRAINT usuario_tipo_documento_check CHECK (tipo_documento IN ('DNI', 'CE'));

COMMIT;
