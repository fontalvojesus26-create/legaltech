# Paso del piloto al programa original: cambios y reversión

**Decisión actual: no desplegar.** Comparación de repositorio realizada el 3 de diciembre de 2026, hora de Bogotá, sin consultar ni modificar producción. La matriz estaba en 42 de 50 verificadas; falta ensayar el acceso privado con el despacho y registrar su aceptación. Esta hoja no acredita el estado del alojamiento, del historial aplicado a la base original ni de sus respaldos.

## Delta verificado

- `main` remoto: `0d85c4bd54db20acbdf526c13d17aec32a523291`; es antecesor del candidato de aplicación alojado en QA: `2cf209df371dba7d54cc7f85daf5f807604286a1` (árbol `4021e3e5bc536fe51e4cb9ad9c353de875b2fba5`). Los dos declaran `0.45.0`: no identificar paquetes solo por esa etiqueta. Entre ambos hay **42 commits, 55 archivos, 3.869 líneas agregadas y 74 eliminadas**, incluyendo documentación, pruebas y herramientas. No confundir el candidato con la punta de la rama de preparación ni asumir que `main` es el artefacto actualmente servido.
- El inventario Git pasa de **45 a 52 archivos SQL**: siete nuevos, sin modificaciones en los anteriores. Los **16 bloques de instalación limpia** verificados en QA son un historial adaptado, no un plan de actualización de la base original. No volver a ejecutar el historial ni instalar el paquete SQL de QA en producción. Solo se planearían los incrementos ausentes después de cotejar, con autorización, el historial y el esquema efectivos.
- El [calendario por despacho](CALENDARIO_DESPACHOS.md) es un prototipo separado y no hace parte del candidato alojado. Los avances posteriores requieren un candidato nuevo, con huellas y alcance propios, si se quieren incluir.

| Incremento | Cambio que debe verificarse | Riesgo al volver a la interfaz anterior |
|---|---|---|
| v046 | Agenda y versiones de audiencias; permisos por firma y doble acceso. | Podría no mostrar las nuevas versiones de audiencias. No descartarlas. |
| v047–v048 | Vínculos de eventos y términos a soportes; controles sobre las relaciones y la audiencia autorizada. | La interfaz previa puede omitir evidencia o no reconocer las restricciones nuevas. Probarla bajo el esquema nuevo. |
| v049 | La lectura de objetos exige coincidencia del tamaño y MIME registrados por Storage con el expediente. | El portal anterior no restaura visibilidad de un archivo incongruente. No desactivar el control; reconciliar con evidencia. |
| v050 | Rectificar plazos manuales deja historial y exige una nueva revisión; la versión vigente se tramita por la operación nueva. | La interfaz anterior no admite esa operación y una actualización directa puede ser rechazada sobre un plazo ya rectificado. |
| v051 | Calendario v2; se conserva v1 y no se reescriben plazos guardados. | La app antigua puede pedir v1 cuando las reglas activas exigen v2. No volver a activar el calendario viejo por conveniencia. |
| v052 | Rectificación controlada del título y su historial, sin sustituir el acto fuente. | La interfaz anterior puede no mostrar el historial o no permitir el flujo correcto. |

## Ensayo incremental ya ejecutado, fuera de producción

Con PostgreSQL oficial 17.11 local se instalaron las 45 migraciones de partida con las adaptaciones documentadas para el entorno aislado. Se documentó un expediente, una actuación y un término ficticios. Se aplicaron en orden v046–v052 y se recompuso el estado de partida en otro servidor PostgreSQL local a partir del corte anterior a la actualización. La proyección del expediente, la actuación, el término y el calendario anterior coincidió antes, después y en la restauración. Tras actualizar, la regla activa rechazó solicitar v1 para un cálculo nuevo; la prueba v2 cambió su propuesta sin reescribir la fecha ya guardada.

El ensayo incremental no acredita compatibilidad del navegador anterior, restauración de binarios privados, historial real de producción ni recuperación del servicio público. La evidencia previa de recuperación de binarios se obtuvo en un ensayo aislado separado.

## Orden, verificación y responsables

1. **Coordinación del despacho:** fijar objetivo, ventana, versión exacta, responsable técnico, abogado de aceptación y autoridad de reapertura. Exigir ronda en dispositivos habituales, acta y cierre de defectos bloqueantes. Cualquier cambio al artefacto exige volver a verificar huella y casos afectados.
2. **Operador del despliegue:** con el alcance aprobado, identificar el artefacto realmente servido, destino y estado previo. Revisar solo historial, objetos de esquema y controles operativos necesarios. Si faltan dependencias, hay divergencia o aparecen migraciones imprevistas, detenerse y preparar un plan nuevo, sin improvisar ni reparar el historial.
3. **Custodio de respaldo:** conservar artefacto previo, configuración no secreta y versión de la portada interna; verificar corte coherente de PostgreSQL más binarios privados de Storage, inventario de tamaño y huellas, y ensayo de restauración aislado. Medir pérdida posible y tiempo real; el ejercicio local ficticio no certifica el respaldo de producción. Consultar [operación y recuperación](OPERACION_Y_RECUPERACION.md).
4. **Operador y verificador independiente:** antes de tocar producción, ensayar en QA una actualización incremental desde una base sintética equivalente al punto de partida y probar la matriz interfaz anterior/nueva × esquema anterior/nuevo. En una ventana expresamente aprobada, restringir escrituras, cotejar el corte, aplicar solo incrementos aprobados en orden y comprobar el esquema y cada bloque antes de seguir. Desplegar el paquete exacto y la portada interna compatibles como una pareja. No poner ambas interfaces a editar simultáneamente.
5. **Abogado titular y coordinación:** verificar acceso, aislamiento, descarga, auditoría, agenda y revisión de plazos en los modos permitidos, sin modificar datos reales para probar. Si hay plazos posiblemente afectados, ponerlos en revisión manual sin reescribir fechas ni comunicar un nuevo vencimiento sin cotejo. Autorizar reapertura solo tras el visto bueno técnico y jurídico.

**Detener:** ante cualquier acceso indebido, mezcla de firmas, fallo de MFA, soporte faltante o con huella diferente, discrepancia de plazos, escritura incompatible, error SQL, recuperación incompleta o identidad de destino dudosa. Si falla solo el portal, servir el paquete y la portada previos **solo si** ya se verificó su compatibilidad con el esquema nuevo. Si no la hay, no retirar políticas ni borrar nuevos historiales para volver atrás: mantener escrituras restringidas y aplicar una corrección hacia adelante o una restauración aprobada del corte completo. Antes de restaurar, preservar y conciliar lo escrito después del corte sin mezclar firmas. Reabrir solo después de repetir los controles y dejar constancia.
