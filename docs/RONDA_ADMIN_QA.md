# Primera ronda de administración, con datos ficticios

**Ya verificado:** cuenta de administrador activa, autenticador confirmado y una entrada desde navegador móvil a las dos capas del portal. El sitio privado rechazó solicitudes sin sesión a la portada y a las páginas internas, incluida la activación. No se ha comprobado esta ronda en un computador habitual, ni la aceptación de los otros roles.

| Paso | Acción en el portal de pruebas | Resultado esperado |
|---|---|---|
| 1 | Abrir el portal privado desde el computador que usa el despacho. Entrar a la mesa con el correo de QA, la contraseña propia y el autenticador. | Ambas capas se distinguen; no se muestran expedientes sin el segundo factor. |
| 2 | En **Registro de accesos**, filtrar el día del ensayo por cada capa. | Aparecen separadas la entrada al portal y la entrada a la mesa; los horarios se presentan en Bogotá. No publicar el resultado ni sus datos técnicos. |
| 3 | En **Equipo**, usar exclusivamente una cuenta identificada como ficticia de prueba y reservada para el ejercicio, nunca las tres cuentas del despacho. Suspenderla durante el ensayo y comprobar que la bitácora registra el motivo. Restablecer el estado inicialmente acordado. | La bitácora muestra acción, cuenta, responsable, motivo y hora. Si no hay una cuenta ficticia preparada para eso, marcar «no ejecutado» en vez de usar otra. |
| 4 | Comprobar que el acceso administrativo alcanza el expediente ficticio A y no el expediente ficticio B de la otra firma. Simular el cierre de sesión desde escritorio. | Se mantiene la separación de firmas. Al cerrar, la mesa vuelve a pedir acceso. No descargar datos ajenos si algo inesperado aparece. |

Registrar dispositivo, navegador, hora de Bogotá y resultado de cada paso en el [acta del piloto](RONDA_ACEPTACION_EQUIPO.md#acta-de-la-ronda). No incluir contraseñas, códigos, IP, enlaces de activación ni datos de clientes en las capturas. Si aparece un permiso indebido o un expediente real, detener la ronda y registrar el bloqueo sin descargar ni modificar el material. Este ensayo no autoriza producción ni equivale a la aceptación del equipo.
