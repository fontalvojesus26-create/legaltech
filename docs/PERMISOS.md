# Diseño de permisos de 777 LEGALTECH · MVP interno

## Regla general

**Doble condición:** (1) usuario autenticado con rol activo; (2) asignación expresa al expediente. La URL o el ID no conceden acceso. Los documentos tienen además clasificación obligatoria.

| Operación | Abogado asignado | Auxiliar asignado | Secretaría asignada |
|---|---|---|---|
| Consultar asunto | Sí | Sí | Sí: metadatos |
| Registrar cliente ficticio | Sí | Sí | Sí |
| Crear expediente | Sí | No | No |
| Corregir asunto y consultar su historial | Solo abogado titular, con dos capas; solo corrige expedientes activos no importados | No | No |
| Asignar integrantes | Solo abogado titular | No | No |
| Ver documento administrativo | Sí | Sí | Sí |
| Ver documento de trabajo | Sí | Sí | No |
| Ver documento reservado | Sí | Solo autorización expresa por expediente | No |
| Ver secreto profesional | Sí | No | No |
| Subir documento | Cualquier categoría | Administrativo / trabajo | Administrativo |
| Proponer término | Sí | Sí | Sí |
| Registrar revisión de término | Sí | No | No |
| Aprobar y radicar memorial | Futuro: abogado aprobador | Nunca | Nunca |

Las asignaciones de abogado a expediente permiten ver la categoría `secreto_profesional`: esta regla requiere revisión adicional cuando haya conflictos de interés, asuntos personales o información especialmente restringida. Es preferible restringir por equipos y crear compartimentos especiales antes de un piloto real.

El cambio de asunto conserva cada versión y su motivo. No modifica el radicado, la vinculación del cliente, la especialidad ni el responsable. Para un expediente importado, el origen y las correcciones de calidad siguen su procedimiento administrativo independiente.

## Controles necesarios para pasar a producción

- Autenticación OIDC con MFA obligatorio, sesiones seguras, revocación y aprovisionamiento de usuarios.
- PostgreSQL con RLS verificado en integración: aislamiento de firma, expediente y clasificación.
- Separación de permisos de administración de seguridad y acceso al contenido (ninguna cuenta con lectura global por defecto).
- Bitácora inmutable remota o WORM; alertas de cambios de permisos; correlación de solicitudes; evidencia y retención definida.
- Gestión de conflictos de interés al aceptar casos y separación de expedientes sensibles.
- Encriptación administrada, antivirus, escaneo de PDF/DOCX, controles de egress, respaldo y pruebas de restauración.
- Políticas de conservación, autorización, consultas y reclamos sobre datos personales; contratos y revisión de proveedores.
- Cómputo de términos independiente de fechas propuestas; pruebas por jurisdicción con aprobación humana.
- Fuentes de jurisprudencia oficiales con paginación/cita, revisión de vigencia y prevención de alucinaciones.

## Permisos adicionales en v0.2

- **Clientes en recepción:** el creador y el abogado receptor designado pueden verlos. El abogado que no haya sido designado no ve clientes sueltos de otros usuarios. Los miembros de un expediente asociado también ven el nombre del cliente.
- **Actuaciones procesales:** lectura y creación por los mismos niveles de clasificación que los documentos. Un soporte de mayor reserva obliga a clasificar suficientemente la anotación.
- **Rectificación de fechas:** solo el abogado titular puede modificar una fecha propuesta abierta; la revisión anterior queda anulada y debe repetirse.
- **Cierre de tarea:** solo abogado asignado, requiere una revisión previa y descripción de la evidencia. No hay radicación automática.
- **Retirar integrante:** únicamente abogado titular; está prohibido retirarse a sí mismo.
- **Bitácora por expediente:** consulta limitada al abogado titular y a eventos del expediente correspondiente.

## Biblioteca jurídica · v0.3

- Todos los usuarios autenticados pueden consultar **solo fichas revisadas**; abogados y auxiliares también pueden leer fichas en preparación u observadas, mientras secretaría no.
- Solo los abogados pueden crear, corregir, añadir o retirar pasajes y registrar una revisión interna.
- Emitir una cita requiere que `status='revisada'` y `approved_revision=revision`.
- Solo abogados asignados al expediente pueden vincular un pasaje revisado a su caso. Solo abogados y auxiliares asignados pueden leer la pertinencia interna.
- Toda modificación de metadatos o pasajes vuelve a `pendiente`; una referencia previamente vinculada no se elimina, pero aparece como no revisada y exige nueva comprobación.
- Las notas analíticas no deben contener información privada porque están en el catálogo compartido, no en el expediente. Para asuntos confidenciales use el módulo de expediente con permisos por usuario.

## Taller documental v0.4

| Capacidad | Abogado asignado | Auxiliar asignado | Secretaría |
|---|---|---|---|
| Extraer texto de documento permitido | Sí | Sí | No |
| Crear ficha con cita literal y localizador | Sí | Sí | No |
| Revisar jurídicamente ficha | Sí | No | No |
| Ver contrastes dentro de su nivel de reserva | Sí | Sí | No |
| Crear, editar y aprobar memorial | Sí | No | No |
| Leer/exportar memorial dentro de su clasificación | Sí | Sí, sujeto a reserva | No |

La clasificación de un borrador se eleva al mayor nivel de reserva entre sus fichas de origen. La membresía al expediente se exige para **todas** las rutas. La revocación por el titular invalida el acceso desde la siguiente petición. La aprobación es un registro de intervención humana, no radicación, firma digital ni certificación de que el borrador sea correcto.

## Conector Supabase y Privacidad Ley 1581 · v0.5

| Capacidad | Abogado | Auxiliar | Secretaría |
|---|---|---|---|
| Consultar estado general de conexión Supabase (`GET /api/supabase/status`) | Sí (completo) | Sí (resumen) | Sí (resumen) |
| Descargar SQL consolidado, probar Ping RPC/Storage y exportar paquete JSON | Sí | No | No |
| Vincular cuenta de usuario local con `auth.users.id` de Supabase | Sí | No | No |
| Consultar registros de privacidad / Habeas Data de cliente visible | Sí | Sí | Sí |
| Registrar consulta, reclamo, rectificación o supresión Habeas Data | Sí | Sí | Sí |
| Registrar autorización o base habilitante que actualiza `privacy_basis` | Sí (o creador del cliente) | Solo si creó el cliente | Solo si creó el cliente |
