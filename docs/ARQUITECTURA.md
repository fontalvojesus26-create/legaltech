# Arquitectura destino 777 LEGALTECH

- **Piloto local ejecutable**: servidor Node.js 22 sin librerías externas, HTML/CSS/JS y SQLite nativo; almacena archivos de demostración en disco local. No tiene integración con IA ni proveedores.
- **Destino productivo**: Next.js/TypeScript + NestJS/TypeScript; PostgreSQL 15+ con RLS (migración 001); almacenamiento S3 con cifrado, bloqueo y versiones; OIDC MFA; colas para alertas; servicio de extracción documental aislado; motor RAG indexado sobre fuentes oficiales.
- **Fronteras**: API verifica permisos en cada llamada; DB replica límites mediante RLS; documentos privados separados del índice jurisprudencial público; servicio de IA sin acceso directo a todas las causas.
- **Flujos**: cliente -> expediente -> asignación -> actuaciones/términos -> documentos; documentos de fuente oficial -> metadatos -> párrafo/página -> búsqueda -> borrador con citas -> revisión de abogado -> aprobación.
- **Terminos**: no se calcula un vencimiento de oficio en este primer corte. Sólo registro manual, nota de soporte y validación del abogado.
- **Auditoría**: el prototipo conserva eventos de login, creación, asignación, subida/descarga y revisiones; el destino productivo necesita auditoría completa, resistencia a administradores y retención.

## Amenazas prioritarias

1. IDOR: acceso a expedientes mediante modificación del ID.
2. Escalada de rol: auxiliar/secretaría intenta aprobar términos o asignar usuarios.
3. Revelación de documentos reservados en listados, enlaces y descargas.
4. Fuga de datos a IA, buscadores externos, logs o servicios de terceros.
5. Pérdida o corrupción de evidencia documental y de bitácora.
6. Términos calculados con interpretación jurídica incorrecta.

## Criterio de aceptación de primera implementación

- Tres perfiles con contraseñas aleatorias de desarrollo.
- Persistencia local de clientes, expedientes, asignaciones, fechas y archivos.
- Acceso a caso exclusivamente para integrantes expresamente asignados.
- Secretaría no ve ni descarga documento reservado o de trabajo.
- Auxiliar sin autorización no ve reservado y jamás ve secreto profesional.
- Ningún rol distinto de abogado asignado valida un término.
- Archivo descargado conserva SHA-256 de entrada.
- Todas las validaciones del abogado quedan asociadas a su identidad.

## Fuentes legales de diseño

- Ley 1581 de 2012, artículos 4, 17 y 18: https://www.cancilleria.gov.co/normograma/compilacion/docs/ley_1581_2012.htm
- Ley 1123 de 2007, artículo 28 numeral 9: https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=22962

**Advertencia**: este prototipo local aún no garantiza cumplimiento normativo ni es apto para gestionar datos personales reales, piezas sujetas a reserva ni producción institucional.

## Actualización v0.2

- `case_events` define la cronología procesal (tipo, fecha, clase documental, observaciones y documento de soporte opcional); el backend filtra por clasificación al consultar.
- `clients.intake_lawyer_id` permite recepción sin visibilidad institucional global; lo ve el creador, el abogado receptor y los integrantes de expedientes posteriores.
- `deadlines` registra fuente, fecha de origen, medio, norma, asignado, revisión y evidencia de cierre. Cambiar la fecha invalida la revisión previa.
- `audit_events.details` permite conservar las fechas anterior y nueva de una rectificación. El titular consulta un resumen por expediente.
- `GET /api/dashboard` agrega **solo casos asignados** y usa la fecha local de Bogotá; sus estados no equivalen a cómputo jurídico oficial.
- Las migraciones incrementales locales se aplican por `PRAGMA user_version` (v0.2: versión 3). Las migraciones PostgreSQL 003 y 004 son plantillas pendientes de ejecución.

## Actualización v0.3: biblioteca pública curada

- Se separa el catálogo de fuentes jurídicas públicas (`legal_sources` y `legal_passages`) de los documentos privados y reservados (`documents`).
- Las relaciones `case_legal_references` incorporan **solo** pasajes revisados y guardan una justificación de su pertinencia al proceso.
- `legal_sources_fts` (SQLite FTS5) indexa metadatos, reseñas y pasajes. Las consultas se parametrizan y los términos se normalizan para evitar interpretar operadores FTS aportados por el usuario.
- Modificar fichas o pasajes incrementa `revision`, restablece `pendiente` e invalida `approved_revision`. Así ninguna cita editada conserva una revisión de una versión anterior.
- La comprobación de dominios institucionales es sintáctica (HTTPS, host permitido y correspondencia autoridad/dominio). **No hay extracción remota, validación de firmas, cotejo de citas ni comprobación de vigencia**.
- En PostgreSQL, la plantilla 005 contempla índices GIN y políticas SELECT con RLS; no están implementadas políticas de escritura ni un servicio conectado a PostgreSQL. No usar esta plantilla como prueba de preparación para producción.

## Extensión v0.4 (29 de octubre de 2026)

El monolito local de laboratorio añade `src/text-extract.mjs` (extracción TXT/DOCX/PDF sin servicios externos) y `src/document-analysis.mjs` (fichas probatorias y borradores estructurados), y las tablas SQLite `document_extractions`, `analysis_facts`, `analysis_drafts` y `draft_evidence_snapshots`. La migración v0.4 lleva SQLite a `user_version=5` y mantiene las entidades de v0.3.

La matriz probatoria exige referencias al documento original, fragmento literal, localizador ingresado por usuario y cotejo explícito por un abogado. La búsqueda de contrastes es categorial, no semántica: reúne fichas revisadas con la misma cuestión y signos opuestos. Los documentos de salida contienen plantillas editables, y se mantiene una instantánea de las revisiones de fuentes normativas o jurisprudenciales para bloquear aprobación cuando quedan desactualizadas.

Las plantillas PostgreSQL nuevas (`006_postgresql_document_analysis_TEMPLATE.sql`) **no se han ejecutado**: contienen RLS de lectura preliminar sin permisos de escritura, que requieren un backend de producción, auditoría de seguridad y pruebas PostgreSQL antes de usarse. No hay módulo RAG ni conexión con un proveedor de IA en esta versión.

## Extensión v0.5: Integración con Supabase y Privacidad Ley 1581 (29 de octubre de 2026)

- **Migración consolidada Supabase (`db/007_postgresql_supabase_v05.sql` y `supabase/migrations/20261029000000_777_legaltech_v05_supabase.sql`)**: unifica los esquemas `001` a `006`, corrige las llaves compuestas `UNIQUE (firm_id, id)` en `documents` y tablas dependientes, e integra `auth.uid()` / `request.jwt.claims` de Supabase Auth con `app.user_id` / `app.firm_id` en `legaltech.actor_id()` y `legaltech.firm_id()`.
- **Políticas RLS de escritura completas y triggers**: añade las políticas `INSERT`, `UPDATE` y `DELETE` y triggers transaccionales sobre `legal_sources`, `legal_passages`, `case_legal_references`, `document_extractions`, `analysis_facts`, `analysis_drafts` y `draft_evidence_snapshots`.
- **Supabase Storage (`legaltech-documents`)**: configura el bucket privado con límite de 5 MB y políticas RLS sobre `storage.objects` enlazadas a `legaltech.can_read_document` y `legaltech.can_write_document`.
- **Paridad SQLite (`db/007_sqlite_supabase_bridge.sql`, `PRAGMA user_version=6`)**: añade `firms`, `privacy_records` (autorizaciones, consultas y reclamos Ley 1581 de 2012) y `supabase_sync_log`, junto con el conector nativo sin dependencias `src/supabase.mjs`.
