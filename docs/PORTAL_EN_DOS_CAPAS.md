# Portal en dos capas · v0.21

El sitio estático entrega únicamente `public/portal-gate.html`. La portada interna de `public/supabase.html` no debe copiarse a ninguna ruta pública del alojamiento.

`scripts/build-portal.mjs` genera `dist/index.html` y `dist/supabase.html` con la puerta previa y prepara `build/portal-release.sql` fuera de `dist`. La segunda pantalla se guarda como contenido genérico en `lt_private.lt21_portal_release` y solo la entrega `lt21_open_portal` después de autorizar la cuenta y registrar la apertura. No contiene datos de clientes, contraseñas ni tokens.

Al modificar la portada interna en futuras entregas: actualizar la versión del generador, construir, inspeccionar el SQL de la nueva publicación y aplicar su actualización como una nueva migración de versión antes de desplegar los assets correspondientes. No reaplicar la migración inicial de v0.21 ni alojar el SQL generado como archivo estático.

La primera capa obtiene una sesión de contraseña, abre el portal mediante RPC y termina solo esa sesión (`scope=local`). Conserva en memoria únicamente identificador de apertura, usuario, correo y caducidad. La apertura permite iniciar la segunda capa durante 30 minutos. La segunda capa exige otro inicio de sesión con la misma cuenta y MFA; `lt21_enter_workspace` valida la apertura y registra la nueva sesión antes de consultar personal o expedientes. Los tokens no se guardan en almacenamiento persistente del navegador. El cierre de la puerta o una recarga vuelve a pedir el primer acceso.

Las tablas de negocio existentes y los dos buckets privados tienen una política restrictiva `lt21_two_layers`. Una sesión AAL2 sin registro interno también se rechaza. Las nuevas tablas de negocio o buckets que se creen en futuras etapas deben incorporar la misma protección además de sus políticas propias de firma, expediente y clasificación.

Los puentes privilegiados viven en `lt_private`, con búsqueda de objetos por nombre completo, comprobación de identidad y sesión activa, y permisos de ejecución limitados. Los wrappers públicos son invoker. No se conceden permisos directos de lectura ni escritura sobre la auditoría o la publicación interna. Los datos de usuario, firma, rol, IP y navegador provienen de Auth/personal en el servidor; la hora la fija PostgreSQL. La IP registrada pertenece al inicio de la sesión de Auth y puede identificar una VPN o red compartida. El user-agent sigue siendo una declaración del dispositivo.

El administrador de la firma con ambas capas completas puede consultar hasta 93 días por vez y paginar de 50 en 50. El CSV corresponde solo a la página visible, usa UTC y neutraliza prefijos de fórmulas. La pantalla muestra Bogotá. La relación `parent_id` vincula el acceso interno con su apertura previa. La lectura del reporte no concede acceso entre firmas.

El reporte de la aplicación empieza con v0.21 y enumera aperturas autorizadas y entradas internas confirmadas; no es un inventario retrospectivo de intentos fallidos ni prueba que una persona haya leído físicamente una pantalla. Los eventos adicionales de Auth se consultan en su auditoría. No se implementó geolocalización, GPS ni un proveedor externo de IP. Definir retención y tratamiento de logs antes de producción.

Validación: `db/preflight/V021_VERIFICACION_ROLLBACK.sql`, regresiones de Marketing/taller con sesiones de prueba, pruebas locales y QA visual con datos sintéticos. La primera capa también se comprobó con Auth real; no se configuró ni utilizó el autenticador del usuario. La aceptación operativa completa con su propio MFA queda pendiente.

Referencias de implementación: [Auth Audit Logs](https://supabase.com/docs/guides/auth/audit-logs), [Signing out y scopes](https://supabase.com/docs/guides/auth/signout), [validación de usuario](https://supabase.com/docs/reference/javascript/auth-getuser).
