# Salida de una firma: entrega documentada y retiro de acceso

**Diseño operativo y comprobación de un paquete ficticio.** El portal actual no ofrece una exportación comercial integral. No reactivar la exportación global bloqueada, usar una cuenta de servicio para descargar sin distinción de firma ni entregar un volcado de un respaldo compartido.

1. **Acordar alcance y corte.** Verificar quién solicita y quién puede recibir. Registrar firma, expedientes, categorías de documentos, versiones y metadatos autorizados. Separar activos de la firma de expedientes de otra firma, credenciales de usuarios, registros de seguridad y materiales de terceros. Ante una duda de reserva o conservación, suspender esa entrega hasta revisión.
2. **Preparar entrega de solo lectura.** Conciliar la lista de elementos esperados con el paquete. Cotejar tamaño y SHA-256 de cada documento, relación firma-expediente-documento y registros de excepción. Verificar apertura de documentos y que la otra firma siga funcionando. Cuando la entrega comercial esté habilitada, definir un canal privado de acceso limitado, confirmar destinatario y registrar recepción de la versión exacta. No sustituir la recepción por una copia enviada.
3. **Retirar accesos y decidir conservación aparte.** Con alcance y responsables registrados, probar revocación de cuentas y sesiones de la firma saliente, conservando acceso de la otra firma. Una entrega verificada no autoriza borrar. Documentar retención, registros preservados, excepciones, respaldo y tratamiento de copias recuperadas con el responsable competente. No prometer purga inmediata ni ejecutarla por un guion genérico.
4. **Cerrar con dos decisiones diferenciadas.** La primera cubre integridad, recepción y acceso; la segunda, el destino de los datos. Registrar evidencia, responsable, fecha, incidencias y qué quedó fuera. Un faltante, una huella distinta o un cruce entre firmas impiden acreditar la entrega.

## Comprobación local del paquete ficticio

Con Node.js en Linux:

```sh
node --test tests/offboarding-fixture.test.mjs
node tools/qa/verify-offboarding-fixture.mjs <carpeta-exclusiva-de-ensayo> <uuid-firma-ficticia>
```

El directorio de ensayo, local y bajo control del operador, contiene exactamente `manifiesto.json` y la carpeta `documentos/`. El manifiesto tiene `schema: 1`, `synthetic: true`, `firmId` y `cases`. Cada expediente contiene `id`, `firmId` y `documents`; cada documento, `id`, `firmId`, `caseId`, `size` y `sha256`. El archivo se llama `documentos/<id>.bin`, y su contenido ficticio comienza por `777-LEGALTECH-ENSAYO` seguido de un salto de línea. El tamaño y la huella son de todos sus bytes, incluida la marca.

El verificador es local y no importa, exporta, comparte ni elimina datos. Detecta faltantes y extras, cruces en los identificadores declarados, enlaces y bytes que difieren de la huella consignada. **No autentica el origen del manifiesto ni acredita que un archivo marcado como ficticio carezca de datos reales.** Úsalo exclusivamente con materiales inventados creados para el ensayo. Tampoco valida que se hayan seleccionado todos los expedientes: esa conciliación parte de un inventario independiente. La prueba de extremo a extremo exige todavía generar y abrir la entrega desde un entorno alojado aislado y repetir la revocación y la comprobación de la firma que permanece.
