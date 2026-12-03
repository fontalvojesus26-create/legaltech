# Ronda guiada de 777 Legaltech con el despacho

**Estado: lista para ejecutar, no ejecutada por el equipo.** Esta ronda no habilita el uso con expedientes reales ni el lanzamiento. La [matriz de 50 pasos](ACEPTACION_PILOTO.md) distingue la evidencia ya obtenida de la que falta.

El coordinador puede repartir las [fichas por rol](FICHAS_RONDA_PILOTO.md), que incluyen la hoja de evidencias para los pasos pendientes.

## Antes de empezar

- La persona coordinadora registra enlace privado de pruebas, organización y referencia de la base aislada, commit exacto, hora en Bogotá y responsable de decisión. Si no se puede distinguir inequívocamente de producción, se suspende la ronda.
- Preparar cinco cuentas con doble acceso: abogado titular, auxiliar asignado, secretaría asignada, abogado de la misma firma sin asignación y abogado de una segunda firma ficticia. Administrar el ensayo con una cuenta explícitamente habilitada. Cada participante usa su propia sesión; no se comparten contraseñas ni códigos.
- Preparar el expediente ficticio A, con un PDF administrativo marcado «ENSAYO», un Word de trabajo jurídico y un documento reservado marcado «ENSAYO»; el expediente B pertenece a la segunda firma ficticia. Usar citación administrativa ficticia de A. El responsable jurídico entrega previamente una fecha esperada para el ejercicio de término, sin efectos procesales.
- Ejecutar el relevo en el computador de uso habitual y repetir acceso, agenda, carga y cierre en al menos un teléfono usado por el equipo. Anotar navegador, versión y dispositivo, y usar datos ficticios también en capturas. No incluir claves, códigos, identificadores de sesiones ni direcciones IP en el acta.

## Recorrido en una sola ronda

| Quién | Acción | Resultado que se debe observar |
|---|---|---|
| Todos | Abrir el portal, entrar en la mesa, completar el autenticador y volver a cargar. Cerrar sesión al terminar. | No hay expedientes antes del segundo factor. Después del cierre se pide acceso nuevamente. |
| Secretaría asignada | Registrar una notificación ficticia de A y ubicar el soporte. Abrir la agenda de la audiencia marcada «ENSAYO». | La notificación conserva fecha y soporte accesible según rol. La agenda identifica hora de Bogotá. El documento reservado no aparece. |
| Auxiliar asignado | Abrir A, enlazar la notificación con soporte y proponer por separado la fecha base y el vencimiento. Completar una tarea de A con constancia. | Se distingue la fecha de notificación de la fecha base propuesta. Se puede descargar el soporte y ver al titular responsable. La propuesta sigue pendiente de revisión; la tarea muestra la constancia. |
| Abogado titular | Revisar el término contra la fuente del ejercicio y registrar la revisión solo si el cotejo es conforme. Si no, dejarlo pendiente y anotar el motivo en el acta. Abrir la audiencia de A, reprogramarla para otro día y descargar su citación. | Se conserva quién revisó. La agenda solo muestra la fecha vigente de la audiencia; el historial conserva fecha anterior y motivo. La citación descargada coincide con el original. |
| Abogado titular | Reasignar una segunda tarea entre integrantes de A; retirar al auxiliar el acceso a A y pedirle actualizar su sesión ya abierta. | Cambian los pendientes personales. El auxiliar pierde A y sus contenidos; secretaría mantiene su acceso. |
| Abogados de control | El no asignado busca A. El de la segunda firma busca A y abre B. | A no aparece en ninguna de esas dos cuentas; B sí aparece para su titular. Si aparece contenido indebido, parar y no descargarlo. |
| Administrador | Filtrar el informe de accesos por capa. Cambiar el estado de una cuenta ficticia; revisar su bitácora y restablecer el estado previsto. | Ambas capas y sus horas quedan registradas. La bitácora identifica responsable, cuenta, hora y motivo. No aparece la segunda firma. |
| Operador técnico | Ejecutar el procedimiento de [recuperación](OPERACION_Y_RECUPERACION.md) solo en el entorno autorizado. Comparar documento, permisos y bitácora recuperados. | Se deja constancia del tiempo y el resultado. No se ocupa ni modifica producción. |

## Acta de la ronda

Copiar este bloque por cada prueba fallida, bloqueada o no ejecutada. Para las demás, basta anotar el resultado y un enlace a la evidencia sintética.

```text
Fecha y hora Bogotá:
Entorno de prueba / commit:
Paso de la matriz:
Rol / dispositivo / navegador:
Resultado: pasó / falló / bloqueado / no ejecutado
Esperado y observado:
Evidencia sintética / ubicación privada:
Prioridad / responsable / fecha de corrección:
Resultado al repetir:
```

Cerrar el acta con una decisión inequívoca: **repetir la ronda**, **aprobar la aceptación del piloto ficticio** o **detener por bloqueo**. Solo el responsable de aceptación designado puede registrar la segunda opción. Fugas de información, permisos erróneos, pérdida o duplicación de evidencia, fallos sin recuperación o fechas que puedan inducir a error bloquean la aceptación. La aprobación del piloto ficticio no habilita datos reales ni venta.
