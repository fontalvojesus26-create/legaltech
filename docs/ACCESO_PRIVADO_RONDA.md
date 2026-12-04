# Acceso privado para la ronda del despacho

**Sin desplegar.** La ronda usa exclusivamente el proyecto **777 Legaltech QA** y datos ficticios. El entorno original queda fuera. El objetivo es probar en un computador y un teléfono del despacho, no habilitar clientes ni lanzar una versión pública.

## Ruta recomendada

1. **Primero, usar infraestructura privada que el despacho ya tenga habilitada**, si permite HTTPS de confianza y acceso individual, funciona en ambos equipos y no expone la ruta de origen. No se ha confirmado que exista.
2. **Si se necesita otro alojamiento, evaluar Cloudflare Workers con Access** en una aplicación separada. Proteger todo el Worker antes de poner el paquete, limitarlo a correos individuales autorizados y retirar los permisos al terminar. No abrir una cuenta ni registrar un medio de pago para esta evaluación. Cloudflare documenta que su alta de Zero Trust puede requerir los datos de pago incluso con plan gratuito. La protección solo de vistas previas no sirve: el alias y las demás URL también deben estar cubiertos. En un Worker con archivos estáticos no se debe dar por hecho que el código de aplicación recibe `ctx.access`; la primera barrera aquí sería la política del alojamiento, verificada desde fuera.
3. **Vercel con una cuenta comercial ya habilitada** es alternativa, si la organización puede proteger todas las URL con autenticación individual. No usar Hobby para este piloto comercial: el proveedor lo limita a uso personal no comercial. Si ninguna ruta existe, no sustituirla por una URL pública con un nombre difícil de adivinar.

Fuentes de producto: [Cloudflare Access para Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/), [alta de Zero Trust](https://developers.cloudflare.com/learning-paths/secure-internet-traffic/initial-setup/create-zero-trust-org/), [protección de despliegues de Vercel](https://vercel.com/docs/deployment-protection), [alcance del plan Hobby](https://vercel.com/docs/plans/hobby). Confirmar las condiciones en la cuenta concreta antes de activar nada.

## Verificación de cuentas disponibles

La cuenta conectada de Vercel declara Hobby y no mostró un proyecto Legaltech. El plan comercial de su equipo no se pudo verificar: no usar la cuenta Hobby ni activar una prueba. La opción siguiente es un alojamiento o VPN privada que el despacho ya tenga autorizada. Antes de subir el paquete, comprobar todas las rutas sobre una instalación vacía. [GitHub Pages con publicación privada](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/about-privately-published-github-pages-sites) no es una opción para este repositorio personal: esa modalidad requiere un repositorio de organización en Enterprise Cloud. Una prueba privada solo para el dueño no reemplaza la ronda del equipo.

## Qué se entrega al alojamiento

- Usar solo el archivo `publico/portal-qa.tar.gz` del candidato `2cf209df371dba7d54cc7f85daf5f807604286a1`, tras cotejar `SHA256SUMS`. Se verificaron 94 archivos, el mayor de 3.905.767 bytes. No contiene SQL, bases de datos ni claves privadas. No subir la raíz del repositorio, el archivo de control de la entrega ni la carpeta `privado/`.
- Verificar en la respuesta real que se aplican los encabezados del paquete: política de contenido que limita la conexión a QA, prohibición de incrustar el portal y `Cache-Control: no-store`. No dar por hecho que el proveedor interpreta `_headers`.
- Probar primero la protección con una página sin contenido. Después de instalar el portal, repetir los controles de acceso de la tabla. Mantener el registro público y el portal de clientes deshabilitados.

## Evidencia antes de distribuir el enlace

| Sesión | Dónde y qué comprobar | Condición para admitir el resultado |
|---|---|---|
| Visitante sin sesión | Dirección asignada, alias del proveedor, cualquier URL directa de despliegue y rutas `/`, `/supabase.html`, `/public-config.json` y un recurso estático | Solo muestra autenticación o rechazo; no entrega el portal ni sus archivos. |
| Usuario de prueba no incluido | Abrir el enlace en un navegador separado | El alojamiento rechaza a la cuenta, aunque ya haya iniciado sesión con el proveedor. |
| Usuario de prueba autorizado | Navegador de escritorio y teléfono: portada, segundo acceso, autenticador, expediente ficticio, descarga y cierre | La puerta del alojamiento no sustituye las dos del portal; la hora de Bogotá y la descarga se registran en el acta. |
| Usuario de prueba retirado | Repetir tras retirar el permiso y cerrar la sesión del proveedor | No puede entrar a una ruta directa ni reabrir el portal. |

Registrar fecha de Bogotá, candidato, dominio, rutas, resultado y dispositivo. No guardar códigos de autenticación ni identificadores de sesión. Si falla la protección de una ruta, detener la distribución y deshabilitar la ruta afectada antes de repetir. No abrir invitaciones al equipo ni usar cuentas automatizadas para la ronda. Consultar [el acta del despacho](RONDA_ACEPTACION_EQUIPO.md#acta-de-la-ronda).

## Conservación del acceso al reemplazar la portada

La edición alojada usa un ajuste **solo de QA** para separar las activaciones de abogado y administrador. Los trabajos anteriores conservaron su alcance y el valor por defecto de las nuevas activaciones pasó a abogado. El permiso administrativo solo se crea si el alcance se eligió explícitamente. Se comprobó con una cuenta ficticia de abogado que la activación deja el rol de abogado, configura MFA y no crea permisos administrativos.

La copia revisable de esa adaptación es [`tools/qa/scoped-staff-activation.sql`](../tools/qa/scoped-staff-activation.sql). No forma parte de las 52 migraciones de producto y **no se repite** al reemplazar los archivos estáticos o la portada interna. No se ejecuta en producción. Antes de un reemplazo, identificar la versión privada que sirve el portal, verificar su huella de portada interna y confirmar que las invitaciones administrativas y de abogados mantienen su alcance. Para revertir se conservan la versión alojada anterior y su SQL de portada correspondiente; no se restablecen ni se amplían cuentas.
