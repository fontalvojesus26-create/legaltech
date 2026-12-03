BEGIN;
-- Keep historical calendar rows and saved/approved proposals intact.
INSERT INTO lt_private.lt27_calendar_days(calendar_version,day,kind,label,source)
 SELECT 'co-judicial-2026-2028-v2',day,kind,label,source FROM lt_private.lt27_calendar_days
 WHERE calendar_version='co-judicial-2026-2028-v1';
INSERT INTO lt_private.lt27_calendar_days(calendar_version,day,kind,label,source)
 SELECT 'co-judicial-2026-2028-v2',day,'festivo','Nuestra Señora del Rosario de Chiquinquirá',
 'https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202578%20DEL%2001%20DE%20JUNIO%20DE%202026.pdf#page=2'
 FROM unnest(ARRAY[DATE '2026-07-13',DATE '2027-07-12',DATE '2028-07-10']) AS dates(day);
UPDATE lt_private.lt27_rules SET calendar_version='co-judicial-2026-2028-v2',
 sources=sources||jsonb_build_array(jsonb_build_object('title','Ley 2578 de 2026, artículo 6: festivo nacional de Chiquinquirá',
 'url','https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202578%20DEL%2001%20DE%20JUNIO%20DE%202026.pdf#page=2'))
 WHERE calendar_version='co-judicial-2026-2028-v1';
NOTIFY pgrst,'reload schema';
COMMIT;
