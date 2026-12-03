# Audiencias y reprogramación: requisito pendiente del piloto

El portal conectado puede registrar una actuación de tipo «audiencia» con fecha y resumen. La agenda muestra tareas y términos pendientes, no audiencias. Registrar otra actuación no demuestra que una audiencia quedó reprogramada ni cuál de sus fechas sigue vigente. No usar un término ficticio como sustituto.

## Avance en la rama de pruebas

La base de datos conserva versiones de alta, cambio y cancelación. En el ensayo con servicios oficiales aislados se comprobó el cambio de día según hora de Bogotá, el conflicto de una edición desactualizada, la agenda sin duplicados, la visibilidad por perfil y la recuperación del historial con el vínculo a la citación. Para el piloto solo se admiten citaciones de clasificación administrativa en el mismo expediente. En Chromium conectado al entorno aislado se verificó el alta desde el portal, la descarga íntegra de la citación, la presentación de la hora de Bogotá, el cambio de mes sin duplicados, la cancelación y la reapertura del historial. Sigue pendiente la validación en los equipos del despacho y en un entorno alojado separado.

## Criterio de aceptación

1. Registrar una audiencia de prueba desde un expediente autorizado: fecha y hora en Bogotá, responsable habilitado, modalidad y referencia a una citación ya incorporada al expediente. La agenda distingue audiencias de términos y compromisos internos.
2. Reprogramarla desde su ficha, indicando nueva fecha y hora, motivo y soporte si existe. Conservar fecha anterior, autor, fecha del cambio y motivo. Mantener una sola fecha vigente, sin borrar ni sobrescribir el historial. Una edición basada en una versión anterior muestra un conflicto y no pisa el cambio más reciente.
3. Ver la nueva fecha al volver a la agenda, sin duplicar la anterior. Desde la nueva cita, abrir el expediente y consultar el historial y el soporte con los permisos correspondientes. Una audiencia cancelada ya no aparece como compromiso activo; su historia sigue disponible.
4. Repetir con abogado titular, secretaría asignada y una cuenta sin acceso al expediente. Comprobar que cada cuenta recibe exactamente la vista permitida, y que retirar una asignación surte efecto en una sesión ya abierta.
5. Restaurar base y documentos aislados; cotejar fecha vigente, historia y citación. Validar la presentación en los navegadores del equipo antes de activar con casos reales.

## Alcance para la implementación

Mantener las actuaciones históricas intactas. Guardar fecha y hora como instante con zona y mostrar explícitamente hora de Bogotá. Usar identificador estable y revisiones para distinguir alta, cambio y cancelación. Aplicar las restricciones existentes del expediente y del soporte también al listado de agenda. No enviar invitaciones, mensajes ni notificaciones a terceros en este piloto.
