# Fichas de trabajo para la ronda del despacho

**Plantilla sin ejecutar.** El coordinador entrega solo la sección correspondiente a cada rol. Se usa después de confirmar el entorno privado y aislado, con cuentas separadas y expedientes ficticios. Ninguna ficha autoriza radicar, notificar, contactar a clientes o migrar información.

## Coordinación: preparar y controlar

1. Registrar el identificador del ensayo, referencia aislada, commit, huella del paquete y fecha y hora en Bogotá. Nombrar a quien coordina, a quien revisa términos y a quien toma la decisión. Si falta uno, no registrar aprobación.
2. Preparar dos firmas de ensayo. En la primera, expediente **A-ENSAYO** con PDF administrativo, Word de trabajo y documento reservado; no conceder acceso expreso al reservado al auxiliar. En la segunda, expediente **B-ENSAYO**. Añadir una audiencia con citación y dos tareas en A. No usar fechas, nombres, archivos ni radicados de casos reales.
3. Preparar un escritorio habitual y un teléfono del despacho. Anotar navegador, versión y dispositivo. Antes de cargar evidencias, confirmar que la captura no incluye claves, códigos, notificaciones del teléfono ni información ajena al ensayo.
4. Ejecutar en el orden de las tarjetas. No retirar al auxiliar antes de que termine sus comprobaciones. El operador técnico registra aparte la prueba alojada de tamaño y recuperación según el [orden de cierre](CIERRE_PILOTO.md). No reutilizar para el acta resultados de otra versión o entorno.

## Secretaría · S1

- Ingresa a A con los dos accesos. Registra una notificación ficticia con el PDF administrativo como soporte; vuelve a abrirla y verifica que la fecha y el archivo sean los mismos.
- Abre la audiencia, registra la fecha y hora mostradas y su etiqueta de zona horaria; repite en el teléfono. Comprueba que el documento reservado no figure.
- Entrega al auxiliar el identificador ficticio de la notificación. Después del retiro del auxiliar, vuelve a abrir la notificación: debe seguir accesible para Secretaría.

## Auxiliar · A1

- Comprueba que puedes ver el PDF administrativo y el Word de trabajo, no el reservado. Enlaza a un término la notificación que registró Secretaría. Registra fecha de notificación, fecha base y vencimiento en sus campos; el término debe quedar pendiente de revisión.
- Completa una tarea asignada con la constancia «ENSAYO: verifiqué el soporte». Sal y vuelve a entrar: comprueba que se mantengan el vínculo al soporte, el estado de la tarea y la constancia.
- Cuando el titular confirme el retiro de tu asignación, actualiza la sesión que ya estaba abierta. A y sus documentos deben dejar de estar disponibles. Si queda contenido visible, no lo descargues ni lo compartas; detén esa prueba.

## Responsable jurídico y abogado titular · J1

- Antes de ver el resultado del sistema, el responsable jurídico deja escrita su fecha esperada, la fuente consultada y los días incluidos y excluidos. Usa los [casos ficticios de cotejo](COTEJO_TERMINOS_PILOTO.md), sin extrapolarlos a expedientes reales.
- El titular contrasta la propuesta del auxiliar con el cotejo firmado. Solo registra revisión si coinciden el soporte, la fecha base, el vencimiento y la regla usada. Si no coinciden, deja el término pendiente y abre un defecto.
- Reprograma la audiencia ficticia, deja el motivo y coteja la citación descargada. Debe existir una fecha vigente; la anterior queda en el historial. Reasigna la segunda tarea y retira al auxiliar. Pide las comprobaciones negativas de A1 y la comprobación positiva de S1.

## Controles de acceso y administración · C1

- Con la cuenta no asignada, busca A; no debe aparecer. Con la cuenta de la segunda firma, busca A y comprueba que B sí esté disponible. Una comprobación sin acceso a ningún expediente no sustituye el control positivo de B.
- Con el administrador de prueba, coteja que las dos capas de acceso se registren en la bitácora. Cambia el estado de una cuenta ficticia, comprueba responsable, hora y motivo y restablece el estado inicial. La actividad de la segunda firma no debe aparecer.

## Hoja de resultados y decisión

Por cada registro: **ficha / paso de la matriz / rol / equipo y navegador / hora Bogotá / esperado / observado / resultado / evidencia privada**. Marca una de cuatro opciones: **pasó**, **falló**, **bloqueado** o **no ejecutado**. Para fallo o bloqueo, agrega ID de defecto, responsable, fecha y evidencia de repetición. Un control negativo no pasa si el control positivo correspondiente falló.

| Evidencia que recoge el coordinador | Paso |
|---|---:|
| Responsables y alcance del ensayo identificados | 5 |
| Prueba alojada de tamaño y constancia de limpieza si aplica | 22 |
| Hora Bogotá en escritorio y teléfono, anotada por separado | 28 |
| Cotejo previo e independiente y decisión del revisor jurídico | 32 |
| Fichas por rol, navegador y dispositivo, con resultados observados | 44 |
| Defectos con prioridad, tratamiento y repetición | 45 |
| Bloqueos cerrados con evidencia de la misma versión y entorno | 46 |
| Acta con evidencia, pendientes y aprobación de quienes corresponda | 49 |
| Decisión explícita del responsable: repetir, detener o aceptar el ensayo | 50 |

Acceso indebido, pérdida de documentos, respaldo que no se puede restaurar o discrepancia no resuelta en un término detienen el ensayo. La aceptación, si llega a constar, se limita al entorno, la versión y los datos ficticios probados. Usa el [acta de la ronda](RONDA_ACEPTACION_EQUIPO.md#acta-de-la-ronda); estas fichas no son acta firmada ni aprobación.

## Cotejo técnico de los cinco perfiles

Después de instalar el esquema completo, la verificación técnica aislada añade al expediente A un documento de secreto profesional y al B un documento administrativo. Preparar los cuatro niveles en A; no habilitar reserva excepcional para el auxiliar. Después de pasar el primer acceso pero antes del segundo factor, y después del factor pero antes de entrar a la mesa, no debe haber expedientes visibles. Repetir la lectura después del retiro del auxiliar y comprobar que las demás cuentas mantienen el acceso que les corresponde. El perfil de la segunda firma debe ver B y su documento; comprobar solo que no ve A no basta.

Registrar los resultados observados, usando únicamente los nombres de ensayo y sin credenciales. El [ejemplo simulado](../tools/qa/fixtures/hosted-role-evidence-sample.json) sirve como plantilla, no como evidencia. Cotejar la copia del resultado con:

```sh
node tools/qa/verify-hosted-role-evidence.mjs <evidencia.json> <ref-aislada> <commit-completo>
```

El cotejo es local: detecta inconsistencias en lo registrado, no interroga a Supabase, no prueba por sí mismo las políticas y no reemplaza el acta. El operador debe conservar por separado la evidencia privada de cada observación y el resultado de la prueba de tamaño.
