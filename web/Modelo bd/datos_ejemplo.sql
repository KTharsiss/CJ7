-- Datos de ejemplo (ficticios) para el modelo de 7 tablas. Mismos expedientes que el mock de la web.
-- Usuarios (contraseña de ambos: demo1234): abogada@ejemplo.pe (8 expedientes) y abogado@ejemplo.pe (1).
-- Uso: psql -U postgres -h localhost -d cej -f datos_ejemplo.sql
-- Se puede volver a correr: vacía las tablas antes de cargar.

BEGIN;

TRUNCATE sesion, novedad, acto, cuaderno, consulta, expediente, usuario RESTART IDENTITY CASCADE;

-- 2 abogados. El segundo sigue el mismo código que el expediente 1 de Rosa, pero es otro caso:
-- cada uno ve solo lo suyo.
INSERT INTO usuario (id, email, nombre, clave_hash, plan, plan_vence, activo) VALUES
  (1, 'abogada@ejemplo.pe', 'Rosa Quispe Huamán',
      'scrypt$16384$8$1$48e4605d41ec4758559f0d1c2c97ad51$8a149849fd7b06b582cac68a6273d523b134e8b4de9d073b44568e7069b5917855586f5604decc1bf17de0d434b76a182a5670a2adef2efa70ab75ec95738325',
      'Individual', '2027-01-31', TRUE),
  (2, 'abogado@ejemplo.pe', 'Carlos Medina Torres',
      'scrypt$16384$8$1$5fbc4db1fee22f2348778b6a822547c8$9dad3042fd799bd828f95b567b9adcc00656248a635db8c09300c99ffebcb6162586de14a9b02872895b28499c072db9dd3fb6f472f5196f44668fcfd1fa0f8d',
      'Individual', '2026-12-10', TRUE);

-- 8 expedientes -----------------------------------------------------------
INSERT INTO expediente (id, usuario_id, codigo, organo, juez, estado, etapa, demandante, demandado,
                        alias, cliente, etiquetas, urgente, ultima_consulta, estado_sync) VALUES
  (1, 1, '00376-2016-0-1706-JR-CO-08', '8.º Juzgado Comercial de Lima', 'Salazar Ramos, Carmen', 'En trámite', 'Ejecución',
      'Banco Andino S.A.', 'Inversiones Pardo S.A.C.', 'Andino vs. Pardo', 'Banco Andino', '{comercial,ejecución}', TRUE,
      '2026-11-29 07:05-05', 'ok'),
  (2, 1, '01204-2022-0-1801-JR-LA-12', '12.º Juzgado de Trabajo de Lima', 'Vega Linares, Julio', 'En trámite', 'Postulatoria',
      'Mendoza Rojas, Luis', 'Transportes Rímac S.A.', 'Mendoza — despido', 'Luis Mendoza', '{laboral}', FALSE,
      '2026-11-29 07:10-05', 'ok'),
  (3, 1, '00587-2021-0-1801-JR-CI-03', '3.º Juzgado Civil de Lima', 'Paredes Núñez, Ana', 'En trámite', 'Probatoria',
      'Castro Díaz, Elena; Castro Díaz, Mario', 'Inmobiliaria Sol S.A.', 'Castro — desalojo', 'Familia Castro', '{civil,desalojo}', FALSE,
      '2026-11-29 07:15-05', 'ok'),
  (4, 1, '02310-2023-0-0401-JR-FC-02', '2.º Juzgado de Familia de Arequipa', 'Cornejo Málaga, Rita', 'En trámite', 'Sentencia',
      'Flores Apaza, Julia', 'Mamani Ccori, Hugo', 'Flores — alimentos', 'Julia Flores', '{familia}', TRUE,
      '2026-11-29 07:20-05', 'ok'),
  (5, 1, '00915-2020-0-1801-JR-CI-21', '21.º Juzgado Civil de Lima', 'Salinas Ortiz, Pedro', 'Archivado', 'Archivo',
      'Constructora Meridian S.A.', 'Municipalidad de Surco', 'Meridian — obra', 'Meridian', '{civil}', FALSE,
      '2026-11-28 07:25-05', 'ok'),
  (6, 1, '03358-2024-0-1801-JR-PE-07', '7.º Juzgado Penal de Lima', 'Bustamante Cruz, Iván', 'En trámite', 'Investigación',
      'Ministerio Público', 'Rojas Tello, Marco', 'Rojas — estafa', 'Marco Rojas', '{penal}', FALSE,
      '2026-11-27 07:30-05', 'requiere_revision'),
  (7, 1, '00044-2025-0-2501-JR-CI-01', '1.º Juzgado Civil de Pucallpa', 'Tuesta Vela, Rosario', 'En trámite', 'Postulatoria',
      'Sánchez Ríos, Gladys', 'Vásquez Paima, Hugo', 'Sánchez — división', 'Gladys Sánchez', '{civil}', FALSE,
      NULL, 'en_cola'),                       -- recién agregado: aún sin consulta ni cuadernos
  (8, 1, '01877-2019-0-1801-JR-CO-05', '5.º Juzgado Comercial de Lima', 'Ayala Montes, Teresa', 'En trámite', 'Ejecución',
      'Financiera Cumbre S.A.', 'Textiles Aguirre E.I.R.L.', 'Cumbre — pagaré', 'Financiera Cumbre', '{comercial}', FALSE,
      '2026-11-29 07:40-05', 'error'),
  (9, 2, '00376-2016-0-1706-JR-CO-08', '8.º Juzgado Comercial de Lima', 'Salazar Ramos, Carmen', 'En trámite', 'Ejecución',
      'Banco Andino S.A.', 'Inversiones Pardo S.A.C.', 'Pardo — defensa', 'Inversiones Pardo', '{comercial}', FALSE,
      '2026-11-29 08:00-05', 'ok');

-- Parte para consultar el CEJ: el primer apellido o razón social del demandante.
UPDATE expediente SET parte_consulta = split_part(split_part(demandante, ';', 1), ',', 1);

-- Consultas al CEJ (la primera de cada expediente es la línea base) ---------
INSERT INTO consulta (id, expediente_id, usuario_id, inicio, resultado, cuadernos_leidos, paginas_leidas, actos_encontrados, html_uri) VALUES
  ( 1, 1, 1, '2026-11-20 07:05-05', 'ok',             3, 3, 17, 'html/1/2026-11-20.html'),
  ( 2, 1, 1, '2026-11-29 07:05-05', 'ok',             3, 3, 18, 'html/1/2026-11-29.html'),
  ( 3, 2, 1, '2026-11-20 07:10-05', 'ok',             1, 1,  6, 'html/2/2026-11-20.html'),
  ( 4, 2, 1, '2026-11-29 07:10-05', 'ok',             1, 1,  7, 'html/2/2026-11-29.html'),
  ( 5, 3, 1, '2026-11-20 07:15-05', 'ok',             1, 1,  8, 'html/3/2026-11-20.html'),
  ( 6, 3, 1, '2026-11-28 07:15-05', 'ok',             2, 2, 11, 'html/3/2026-11-28.html'),
  ( 7, 4, 1, '2026-11-20 07:20-05', 'ok',             2, 2, 11, 'html/4/2026-11-20.html'),
  ( 8, 4, 1, '2026-11-29 07:20-05', 'ok',             2, 2, 11, 'html/4/2026-11-29.html'),
  ( 9, 5, 1, '2026-11-28 07:25-05', 'ok',             1, 1, 10, 'html/5/2026-11-28.html'),
  (10, 6, 1, '2026-11-20 07:30-05', 'ok',             2, 2,  7, 'html/6/2026-11-20.html'),
  (11, 6, 1, '2026-11-27 07:30-05', 'ok',             2, 2,  6, 'html/6/2026-11-27.html'),  -- falta un acto: requiere revisión
  (12, 8, 1, '2026-11-20 07:40-05', 'ok',             1, 1,  6, 'html/8/2026-11-20.html'),
  (13, 8, 1, '2026-11-29 07:40-05', 'bloqueado',      0, 0,  0, NULL),
  (14, 9, 2, '2026-11-29 08:00-05', 'ok',             1, 1,  5, 'html/9/2026-11-29.html');

-- Cuadernos: 1, 2 o 3 por expediente ---------------------------------------
INSERT INTO cuaderno (id, expediente_id, codigo, nombre, orden, primera_consulta_id) VALUES
  ( 1, 1, '00376-2016-0-1706-JR-CO-08', 'Principal',  1, 1),
  ( 2, 1, '00376-2016-1-1706-JR-CO-08', 'Cautelar',   2, 1),
  ( 3, 1, '00376-2016-2-1706-JR-CO-08', 'Apelación',  3, 1),
  ( 4, 2, '01204-2022-0-1801-JR-LA-12', 'Principal',  1, 3),
  ( 5, 3, '00587-2021-0-1801-JR-CI-03', 'Principal',  1, 5),
  ( 6, 3, '00587-2021-1-1801-JR-CI-03', 'Cautelar',   2, 6),   -- apareció después de la línea base
  ( 7, 4, '02310-2023-0-0401-JR-FC-02', 'Principal',  1, 7),
  ( 8, 4, '02310-2023-1-0401-JR-FC-02', 'Incidente',  2, 7),
  ( 9, 5, '00915-2020-0-1801-JR-CI-21', 'Principal',  1, 9),
  (10, 6, '03358-2024-0-1801-JR-PE-07', 'Principal',  1, 10),
  (11, 6, '03358-2024-1-1801-JR-PE-07', 'Incidente',  2, 10),
  (12, 8, '01877-2019-0-1801-JR-CO-05', 'Principal',  1, 12),
  (13, 9, '00376-2016-0-1706-JR-CO-08', 'Principal',  1, 14);

-- Actos: cada cuaderno con su propia numeración (1 = el más reciente, como en la web) --
-- (cuaderno, cantidad de actos, consulta base, cuántos actos son nuevos, consulta que los trajo)
WITH plan (cuaderno_id, n, base, nuevos, consulta_nueva) AS (VALUES
  ( 1, 12,  1, 1,  2), ( 2, 4,  1, 0, NULL), ( 3, 2,  1, 0, NULL),
  ( 4,  7,  3, 1,  4),
  ( 5,  9,  5, 1,  6), ( 6, 2,  6, 0, NULL),
  ( 7,  8,  7, 0, NULL), ( 8, 3,  7, 0, NULL),
  ( 9, 10,  9, 0, NULL),
  (10,  5, 10, 0, NULL), (11, 2, 10, 0, NULL),
  (12,  6, 12, 0, NULL),
  (13,  5, 14, 0, NULL)
),
sumillas (s) AS (SELECT ARRAY[
  'Se resuelve: téngase por cumplido el mandato; póngase en conocimiento de las partes.',
  'Se corre traslado del escrito de la parte demandada por el plazo de ley.',
  'Se tiene por presentado el escrito; agréguese a los autos.',
  'Se señala fecha para la audiencia única; notifíquese a las partes.',
  'Se declara consentida la resolución anterior; cúmplase con lo ejecutoriado.',
  'Se requiere el pago de la suma liquidada bajo apercibimiento de embargo.']),
filas AS (
  SELECT p.*, i, (i % 2 = 1) AS escrito,
         DATE '2026-11-26' - (i * 17 + p.cuaderno_id * 3) AS d
  FROM plan p, generate_series(0, p.n - 1) AS i
)
INSERT INTO acto (cuaderno_id, numero, fecha_resolucion, resolucion, acto, tipo_notificacion, fojas,
                  proveido, sumilla, huella, primera_consulta_id)
SELECT f.cuaderno_id,
       f.i + 1,
       CASE WHEN f.escrito THEN NULL ELSE f.d END,
       CASE WHEN f.escrito THEN NULL ELSE (ARRAY['UNO','DOS','TRES','CUATRO','CINCO','SEIS','SIETE','OCHO','NUEVE','DIEZ','ONCE','DOCE'])[f.n - f.i] END,
       CASE WHEN f.escrito THEN 'ESCRITO' ELSE (ARRAY['AUTO','DECRETO','AUTO FINAL','RESOLUCIÓN'])[f.i % 4 + 1] END,
       CASE WHEN f.escrito THEN NULL ELSE 'Pta. Cédula Not.' END,
       CASE WHEN f.escrito THEN NULL ELSE (2 + f.i % 5)::text END,
       CASE WHEN f.escrito THEN f.d ELSE NULL END,
       s.s[f.i % 6 + 1],
       md5(f.cuaderno_id || '|' || (f.i + 1) || '|' || s.s[f.i % 6 + 1]),
       CASE WHEN f.i < f.nuevos THEN f.consulta_nueva ELSE f.base END
FROM filas f, sumillas s;

-- Novedades ---------------------------------------------------------------
INSERT INTO novedad (expediente_id, tipo, acto_id, cuaderno_id, detalle, leida, leida_en, creada_en)
SELECT v.expediente_id, v.tipo, a.id, v.cuaderno_id, v.detalle, v.leida, v.leida_en, v.creada_en
FROM (VALUES
  (1, 'acto_nuevo',     1,    1, 'Cuaderno Principal: nuevo acto AUTO, resolución DOCE', FALSE, NULL::timestamptz, TIMESTAMPTZ '2026-11-29 07:05-05'),
  (1, 'cambio_juez',    NULL, NULL::bigint, 'Juez: de «Rivas León, Marta» a «Salazar Ramos, Carmen»', FALSE, NULL, '2026-11-29 07:05-05'),
  (2, 'acto_nuevo',     4,    1, 'Cuaderno Principal: nuevo acto AUTO, resolución SIETE', FALSE, NULL, '2026-11-29 07:10-05'),
  (4, 'cambio_etapa',   NULL, NULL, 'Etapa: de «Probatoria» a «Sentencia»', FALSE, NULL, '2026-11-29 07:20-05'),
  (3, 'cuaderno_nuevo', 6,    NULL, 'Nuevo cuaderno: Cautelar (00587-2021-1-1801-JR-CI-03)', TRUE, '2026-11-28 09:12-05', '2026-11-28 07:15-05'),
  (3, 'acto_nuevo',     5,    1, 'Cuaderno Principal: nuevo acto AUTO, resolución NUEVE', TRUE, '2026-11-28 09:12-05', '2026-11-28 07:15-05')
) AS v (expediente_id, tipo, cuaderno_id, numero, detalle, leida, leida_en, creada_en)
LEFT JOIN acto a ON a.cuaderno_id = v.cuaderno_id AND a.numero = v.numero;

-- Ajusta los contadores para que los próximos INSERT sigan después de estos ids
SELECT setval('usuario_id_seq',    (SELECT max(id) FROM usuario));
SELECT setval('expediente_id_seq', (SELECT max(id) FROM expediente));
SELECT setval('consulta_id_seq',   (SELECT max(id) FROM consulta));
SELECT setval('cuaderno_id_seq',   (SELECT max(id) FROM cuaderno));

COMMIT;
