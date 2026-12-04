# Registro técnico de defectos del piloto

Corte: 4 de diciembre de 2026, hora de Bogotá. Expedientes y cuentas ficticios; producción no intervenida. «Corregido localmente» no significa aceptado en el alojamiento o por el despacho.

| ID | Hallazgo | Prioridad y estado | Evidencia y condición de cierre |
|---|---|---|---|
| PIL-01 | Al montar el segundo acceso, el programa podía devolver el foco al correo mientras se escribía la contraseña. | Alta · corregido localmente | Repetir en el enlace privado del equipo con carga lenta y escritura durante la inicialización; no guardar contraseñas en evidencias. |
| PIL-02 | La barra de acciones desbordaba en una vista de 320 px. | Media · corregido localmente | Verificación visual local a 320 px; repetir en un teléfono del equipo. |
| PIL-03 | El tablero podía omitir términos vigentes al alcanzar el límite con términos ya cerrados. | Bloqueante · corregido localmente | Cuatro términos activos y 305 cierres históricos: los avisos y el resumen concilian con la agenda. Repetir en el alojamiento antes de operar. |
| PIL-04 | El Storage local aceptó un objeto superior al límite configurado. | Alta · control técnico verificado en QA alojado | El proveedor alojado rechazó en recepción un archivo de 5 MiB + 1 byte y un CSV no permitido. Ningún intento dejó objeto ni metadatos; un archivo permitido se descargó con la huella esperada. Repetir si cambia el proveedor o la regla. |
| PIL-05 | Al interrumpirse la carga, podía quedar incierto si el Word se había guardado. | Alta · corregido localmente | Cortes antes y después de guardar: una versión, descarga íntegra y confirmación solo tras recuperar. Repetir con una conexión de prueba del equipo. |
| PIL-06 | Los radicados compartidos e incompletos requerían una advertencia expresa. | Alta · corregido localmente | Las fichas no se fusionan ni se infieren dígitos. La constancia conserva el original también después de restaurar. |
| PIL-07 | En el teléfono del administrador, la página de activación recibió un enlace incompleto y no permitió verificarlo. | Alta · alternativa desplegada; activación móvil administrativa comprobada | La versión privada permite pegar el enlace completo del correo en un campo enmascarado. Se verificó la activación del administrador y su entrada desde móvil a ambas capas después del ajuste. Falta repetir con otros dispositivos y cuentas, sin conservar enlaces ni códigos. |

Anotar los hallazgos nuevos en el [acta de la ronda](RONDA_ACEPTACION_EQUIPO.md#acta-de-la-ronda). La persona coordinadora valida el resultado al repetir, asigna responsables y fechas y registra la decisión. No se cierra el piloto si falta comprobar un bloqueo, la integridad de un documento o un permiso.
