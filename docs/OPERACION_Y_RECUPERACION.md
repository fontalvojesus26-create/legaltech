# Operación y recuperación · 777 Legaltech

Guía para preparar el lanzamiento. Los tiempos indicados son objetivos iniciales para el ensayo, no garantías contractuales.

## Antes de activar producción

- Identificar versión, proyecto, responsable y entorno en el acta de cambio. Conservar el paquete estático anterior, su huella y el manifiesto correspondiente. Separar qué se modifica en el alojamiento, qué en PostgreSQL y qué en Storage.
- Probar en un entorno aislado y con expedientes ficticios el ingreso con doble factor, el aislamiento entre dos firmas, la carga y descarga de archivos, la bitácora, y el recorrido desde la apertura hasta la revisión del término.
- Revisar alertas de disponibilidad, autenticación, errores de descarga, fallos de respaldo y vencimientos operativos. No enviar a monitoreo documentos, tokens, radicados, identificaciones ni correos de clientes. Definir quién responde y cómo se deja trazabilidad.
- El día del cambio, registrar prueba corta antes y después: portada y segundo factor, visibilidad esperada, descarga de documento sintético y constancia de cierre. Una anomalía de reserva detiene el despliegue.

## Dos copias, una sola recuperación comprobada

Supabase advierte que el respaldo de la base de datos no incluye el contenido de los objetos de Storage, solo su información en la base. Por eso, recuperar únicamente PostgreSQL no recupera el expediente completo. [Documentación oficial de respaldos](https://supabase.com/docs/guides/platform/backups).

1. Generar o verificar un respaldo de PostgreSQL con hora de corte e identificar qué componentes quedan fuera.
2. Inventariar objetos privados para el mismo corte: contenedor, ruta, tamaño, huella SHA-256 y versión cuando aplique. Guardar los binarios en una copia cifrada y restringida, con cuentas y permisos separados del portal. No guardar claves en GitHub ni en la bitácora.
3. Registrar un corte coherente. Si hubo cargas o retiros durante la copia, reconciliar los cambios antes de aprobarla; el inventario y la base deben referirse a los mismos objetos.
4. Restaurar ambos conjuntos en un entorno aislado. En un ensayo comercial previo, usar únicamente información ficticia. Comparar huellas, comprobar que no falten objetos, repetir la descarga con un usuario autorizado y verificar el acceso por firma y rol.
5. Medir antigüedad máxima de los datos que se perderían (RPO inicial: 24 horas) y tiempo real de recuperación (RTO inicial: 4 horas). Ajustar objetivos después del ensayo y registrar capacidad, frecuencia y cobertura por proveedor. No certificar tiempos sin mediciones.

## Si el cambio falla

- **Solo interfaz:** volver al paquete previo si la base conserva compatibilidad, y repetir las comprobaciones por rol.
- **Cambio de base:** no improvisar una migración inversa. Suspender nuevas escrituras según el incidente y aplicar el procedimiento probado, verificando qué información posterior al corte quedaría pendiente.
- **Incidente de reserva o faltantes:** limitar acceso, preservar evidencias sin difundir contenido, identificar alcance y responsables, y seguir el procedimiento de respuesta de la firma. No restaurar ni reabrir antes de comprobar seguridad e integridad.
- La reapertura exige revisión de roles y firmas, documentos, bitácora y evidencia de datos recuperados; anotar quién verificó y en qué versión.

## Preparar una instalación de Supabase aislada para aceptación

Desde la raíz del repositorio, `node tools/qa/create-native-workdir.mjs` genera un directorio nuevo con PostgreSQL 17, migraciones de ensayo, registro público desactivado y sin vinculación a un proyecto remoto. No ejecuta migraciones. En un equipo compatible con el [entorno nativo experimental de Supabase](https://supabase.com/docs/guides/local-development/docker-and-native-runtimes) que pueda descargar los servicios oficiales, ejecuta:

```sh
trial=$(node tools/qa/create-native-workdir.mjs)
cd "$trial"
supabase start --runtime native --stack legaltech-qa-native \
  --exclude realtime,functions,studio,mail,analytics,pooler --eager
```

Ejecuta estas pruebas solo dentro de ese directorio y contra la URL local que devuelve el CLI. No uses `supabase link`, `--remote` ni configuración o credenciales de producción. La comprobación debe usar cuentas y archivos ficticios. No imprimas ni guardes las claves locales en el repositorio. El camino nativo no queda certificado hasta completar inicio, doble factor, permisos y manejo de objetos. Si la estación no permite ejecutarlo, usa un entorno aislado compatible, no la base de producción.

## Verificar el objeto después de la restauración

El comando `node tools/qa/verify-native-restore.mjs /ruta/privada/fixture.json` verifica dos instalaciones QA locales en puertos distintos. Antes de ejecutarlo, crea sendas cuentas ficticias con autenticador TOTP verificado y un abogado asignado al expediente ficticio. Guarda el mismo documento y sus metadatos en el original y recupéralos en el destino. La ruta debe terminar exactamente en `qa-restoration.pdf` y el identificador y la huella de referencia se registran antes del respaldo.

El JSON reúne `documentId`, `sha256` y las secciones `source` y `restored`. Cada sección contiene `origin` (127.0.0.1 con su puerto local), `apiKey` (solo publicable), `email` (@example.invalid), `password` y `totpSecret` de esa cuenta ficticia. Mantén este archivo temporal fuera de Git con permisos restringidos. El verificador no crea la copia, no restaura por sí solo y no conecta a Supabase alojado. La prueba automatizada de este verificador usa respuestas simuladas y no reemplaza su ejecución contra dos instalaciones reales de QA.

## Ensayo ejecutado con servicios oficiales completos

En Linux x86-64, con Node 22.16 o posterior, Bash, OpenSSL, curl, zstd, Python 3.12 y puertos locales libres, ejecuta `bash tools/qa/native-services/run.sh`. El guion descarga PostgreSQL, Auth, PostgREST y Storage desde el espejo oficial y compara las huellas SHA-256 fijadas en el [catálogo de Supabase CLI v2.119.0](https://github.com/supabase/cli/blob/v2.119.0/packages/stack/src/Artifacts.ts). Si ya tienes los archivos oficiales, pasa `QA_ARTIFACT_DIR=/ruta/a/esos/archivos`; las huellas se verifican igual. No requiere Docker ni un proyecto alojado. Los servicios escuchan solo en el equipo local, no se despliega nada, no se envían correos y el entorno temporal se elimina al finalizar.

Resultado del ensayo del 3 de diciembre de 2026:

- Se aplicaron las 49 migraciones revisadas para el ensayo sobre PostgreSQL 17.11 con Auth y Storage oficiales.
- Una cuenta ficticia abrió el portal, completó TOTP con una segunda sesión y solo vio su expediente después de registrarse la entrada. Cargó y descargó un PDF ficticio con coincidencia de bytes y SHA-256.
- Se cerraron los servicios y se copiaron por separado la base y los archivos. Los servicios restaurados arrancaron en otros puertos. La misma cuenta se autenticó, conservó el control de doble acceso y descargó el PDF con la huella esperada.

Este resultado acredita recuperación local de los dos componentes con datos ficticios. No certifica la recuperación administrada en un plan de Supabase alojado, los tiempos de producción ni la aceptación del equipo. El ensayo de navegador con respuestas simuladas es evidencia separada del que usa los servicios locales reales.

### Ampliación del ensayo: cinco perfiles y navegador

En la misma instalación aislada se registraron cinco cuentas ficticias con TOTP, distribuidas entre dos firmas. El abogado titular vio las cuatro clasificaciones; el auxiliar asignado vio las categorías administrativa y de trabajo; secretaría vio la administrativa; el abogado no asignado no vio el expediente, y el abogado de la otra firma solo vio su propio expediente. Los perfiles autorizados descargaron exactamente los archivos visibles. Secretaría registró una notificación, el auxiliar propuso un término y el abogado lo revisó; el resultado fue visible para el auxiliar. Con una tarea versionada, el abogado asignó y el auxiliar dejó constancia de cierre; el abogado confirmó el estado y cerró el término con constancia. Al retirar su asignación, su sesión abierta dejó de ver expedientes, documentos y términos; la cuenta de secretaría conservó su acceso.

Para incluir la comprobación de la interfaz, instala Playwright para Python y Chromium, y agrega `LEGALTECH_NATIVE_BROWSER=1` al comando de ensayo. Si se requiere, `LEGALTECH_PYTHON` y `LEGALTECH_CHROMIUM` seleccionan instalaciones ya disponibles. Chromium ejerció la portada, la segunda capa con TOTP, la vista de un expediente autorizado y el cierre de sesión. El transporte de prueba reenvía las llamadas del origen sintético solo a los procesos locales; no modifica la aplicación de producción ni sustituye las respuestas del servidor. La prueba de tres anchos con respuestas simuladas sigue siendo una comprobación separada.

La variable `LEGALTECH_BROWSER_WIDTH` selecciona 320, 390 o 1280 píxeles (1280 por defecto). Con servicios oficiales locales y Chromium se completaron el doble acceso, las altas, la agenda de términos, la consulta de tareas, las audiencias y la descarga de su citación, y la salida. En la vista móvil se verificó la apertura y el cierre del menú, y que acceso, resumen y audiencias no requirieran desplazamiento horizontal. La emulación móvil no sustituye las pruebas de los equipos del despacho.

### Límite de carga y publicación

El portal y los registros de documentos rechazan archivos de más de 5 MiB. El servicio oficial local no rechazó todo exceso antes de guardar. La política exige que tamaño y tipo informados por Storage coincidan con el registro antes de permitir la descarga o el enlace como soporte. No es un antivirus ni garantiza que no se ocupen recursos de almacenamiento. Antes de habilitar expedientes reales, verificar en el entorno alojado el rechazo del exceso en la recepción y documentar el retiro de objetos inválidos de la prueba aislada.

### Ensayo de fallo: reaparece la ficha, pero falta el archivo

Ejecutar `LEGALTECH_QA_MISSING_OBJECTS_DRILL=1 bash tools/qa/native-services/run.sh` exclusivamente en el entorno local desechable. El guion restaura la base en un directorio nuevo y omite la copia de los objetos; conserva intacto el origen. La misma cuenta ficticia completa ambos accesos y ve los metadatos del archivo, pero no lo puede descargar. La presencia del registro no acredita integridad documental.

En el ensayo local, Storage devolvió HTTP 500. Ese código no indica por sí solo que un archivo falte: aquí la falta se conoce porque la copia se omitió deliberadamente. Ante un fallo semejante en operación, mantener cerrado el acceso, reconciliar inventario y binarios, y repetir la recuperación completa y su comparación de huellas antes de reabrir. Para el control positivo, ejecutar el mismo guion sin la variable. El ejercicio no prueba restauración en el proveedor alojado.

## Conciliar el inventario antes de ensayar una copia

Corte del 4 de diciembre de 2026, 10:00 a. m. Bogotá, **solo 777 Legaltech QA y expedientes ficticios**. Consulta de solo lectura: comparar `lt6_documents.object_path` con el nombre del objeto vigente de `777-legaltech-v06`; excluir versiones archivadas y marcas de borrado; conciliar en ambas direcciones. Comparar el tamaño de la fila y el registrado por Storage, verificar que la fila tenga una huella de formato SHA-256, que exista el expediente y pertenezca a la misma firma, y que no haya dos versiones vigentes de un objeto. Registrar solo conteos, no rutas, claves ni datos de expedientes.

Resultado: **5 archivos conciliados**. Cero faltantes, huérfanos, tamaños discrepantes, huellas de metadatos ausentes o inválidas, cruces firma-expediente o versiones vigentes duplicadas. Los cuatro depósitos del proyecto estaban privados; este corte no encontró objetos en los otros tres. Es una comprobación de inventario, **no** una copia, una lectura de los bytes en ese corte ni una restauración administrada. Antes de acreditar recuperación, descargar con autorización en un destino aislado, calcular las cinco huellas sobre los archivos recuperados y repetir permisos por firma y rol. No extrapolar el resultado a producción.

## Ensayo de reversión de la portada privada de QA

**Verificado en PostgreSQL 17.11 aislado, no en el sitio alojado.** Con dos expedientes ficticios y el SQL exacto de la actualización de QA se reprodujo la secuencia anterior → nueva → anterior de la portada. Las huellas SHA-256 coincidieron en ambos sentidos. Una sesión reciente hizo que la reversión se detuviera sin cambiar la portada; un segundo intento sobre la versión ya restaurada también se detuvo. Los dos expedientes siguieron intactos. Es un ensayo de la portada almacenada, no una recuperación integral de la base ni de los archivos.

En el proveedor se confirmó, solo en lectura, que la versión estática anterior sigue guardada y que su publicación histórica terminó correctamente. La versión nueva sigue habilitada. Si surge un incidente, registrar la compatibilidad y coordinar ambas piezas (sitio y portada), comprobar el alcance, las sesiones y las huellas antes de un cambio. Retener la audiencia privada; si falta una confirmación, no efectuar una reversión parcial ni repetir un cambio incierto.

## Primera medición del tiempo de recuperación local

Ensayo del 4 de diciembre de 2026, con servicios oficiales en la misma máquina y datos exclusivamente ficticios. Se midió desde la orden de detener el origen, pasando por copia en frío y arranque aislado, hasta que quedaron comprobados el doble factor, los permisos y la descarga del PDF con su huella. La medición fue de **1,95 s** en ese recorrido (servicios listos tras 1,26 s). Tamaños aparentes de los directorios al corte: 52.717.040 bytes de PostgreSQL y 5.243.822 bytes de Storage. La prueba incluyó las cuentas ficticias preparadas para el piloto.

Es una medición de laboratorio de una sola muestra. Parte del momento en que el operador ya ordenó detener el origen, no de la detección del incidente. No incluye descarga de copias remotas, disponibilidad del proveedor, tiempos humanos, verificación de navegador ni reapertura a usuarios. No acredita el RPO de una programación, la integridad de cada objeto por separado ni una garantía de producción. Para aprobar una recuperación alojada, medir desde la declaración del incidente y registrar el corte de una copia real de QA, el volumen, la restauración, el cotejo de objetos y la decisión de reapertura.

## Decisión del respaldo para el entorno alojado de pruebas

Corte del 4 de diciembre de 2026. El proyecto aislado está activo, en PostgreSQL 17.12, y su organización está en el plan Free. [Supabase no ofrece respaldos diarios automáticos como prestación de Free](https://supabase.com/kb/faqs/platform/free-plan-backups). Existe una [nota del proveedor sobre posibles respaldos disponibles tras subir de plan](https://supabase.com/kb/troubleshooting/will-backups-be-accessible-from-the-dashboard-immediately-after-upgrading-to-a-paid-plan-hXY4rs), pero no se certificó ni se presupone un respaldo accesible para este proyecto. No se cambió de plan ni se inició la restauración administrada. Los [respaldos de la base](https://supabase.com/docs/guides/platform/backups) no contienen los bytes de Storage, y la [clonación administrada de una copia hacia otro proyecto](https://supabase.com/docs/guides/platform/clone-project) requiere una modalidad paga con respaldo físico habilitado.

Para ensayar sin cambiar el plan, preparar un **paquete lógico de datos ficticios** y una copia aparte de los objetos autorizados, de un mismo corte. Confirmar de nuevo los dos expedientes de prueba, conciliar inventario por firma y expediente, y no exportar la base de autenticación, sesiones, registros de acceso personal, contraseñas ni claves. Recrear las cuentas ficticias en el destino aislado identificado antes de importar. Cotejar las cinco descargas con las huellas esperadas y probar de nuevo los permisos de dos firmas. Una copia así ensaya recuperación del material ficticio de la aplicación: no acredita recuperación administrada de toda la plataforma, ni sustituye el plan productivo.

Este ensayo alojado necesita permisos de lectura de los objetos y un destino de recuperación separado del sitio en uso. Si solo existe acceso al inventario, registrar ese límite: una lista de archivos no contiene sus bytes. No sobrescribir el piloto activo ni usar producción como destino de prueba.

## Acta de aceptación de la recuperación alojada

**Precontrol de QA, 4 de diciembre de 2026 a las 7:32 p. m. Bogotá.** Una consulta de solo lectura concilió dos expedientes, cinco registros documentales y cinco objetos vigentes. Sin diferencias de tamaño, objetos faltantes o huérfanos, duplicados de rutas vigentes, huellas de formato inválido ni desajustes de firma entre cliente, expediente y documento. Los cuatro depósitos estaban privados; los demás no tenían objetos vigentes. No se leyeron archivos ni se produjo un respaldo. Este corte sirve para decidir si se puede preparar el ensayo, no para aprobarlo: repetir la consulta en el corte real de la copia.

Completar esta acta en el canal restringido del equipo. No incluir correos, rutas de objetos, credenciales ni contenido de expedientes en GitHub, capturas o informes de seguimiento.

| Control | Registro que debe quedar en el acta |
|---|---|
| Origen y destino | Operador, versión, origen QA y destino autorizado, vacío y distinto de QA y producción. Evidencia de que el ámbito contiene únicamente datos ficticios. Si falta un destino separado, no se importa. |
| Corte verificable | Hora Bogotá y UTC, control de escrituras para mantener coherencia y recuentos de clientes, expedientes y objetos en el mismo corte. Si el origen cambia durante la copia, reconciliar y repetir el corte antes de aprobar. |
| Datos y archivos | Copias separadas, con lista explícita de datos de aplicación permitidos y manifiesto privado con tamaño y SHA-256 calculado sobre cada archivo. Excluir la base de Auth, sesiones, credenciales y registros de acceso de personas. |
| Recuperación | Instalar el candidato exacto, recrear cuentas de prueba con TOTP y restablecer relaciones con las identidades ficticias del destino, sin reutilizar sesiones. Comparar filas y relaciones y cotejar los cinco binarios restaurados contra el manifiesto de origen. |
| Permisos y tiempos | Registrar un acceso permitido y otro denegado para expedientes y archivos entre las dos firmas ficticias; cada actor opera con su rol. Medir la antigüedad del corte y el tiempo hasta terminar las verificaciones, por separado del tiempo de reapertura. |
| Aprobación | Responsable y revisor, con hora y evidencia; estados posibles: pendiente, rechazado o aprobado. Una diferencia de huella, archivo faltante, error de permisos o medición ausente impide marcar el ensayo como aprobado. |

**Estado:** pendiente de destino autorizado y de cotejo de archivos restaurados. Los conteos no prueban que los bytes sean recuperables. Una aceptación futura cubrirá solo los datos de prueba de la aplicación y no restaurará la plataforma alojada ni autorizará producción.

## Ejercicio de mesa de privacidad: alerta sin confirmación de entrega

**Escenario ficticio para la primera ronda operativa.** La firma A informa que una notificación podría describir un documento de la firma B. No se sabe si el mensaje se envió ni si permitió acceso. No se reproduce el supuesto defecto ni se descarga contenido de la otra firma. El coordinador entrega solo los datos inventados del ejercicio; la respuesta no implica que haya ocurrido un incidente en Legaltech.

| Momento del ensayo | Respuesta esperada | Evidencia mínima |
|---|---|---|
| Detección | Abrir caso interno restringido, registrar la hora de Bogotá y avisar al encargado interno. Escalar como sospecha de confidencialidad, no como filtración confirmada. | Hora de detección y de escalamiento; versión, componente y responsable. Sin copias de expedientes ni credenciales. |
| Contención | Mantener pausado el canal afectado en el ejercicio. No borrar registros, avisar por cuenta propia a posibles afectados ni ampliar accesos para investigar. | Alcance de la pausa y constancia de preservación; separar hipótesis de hechos. |
| Determinación | Conciliar la salida del aviso y los registros de acceso por el canal autorizado. Aquí se entrega una constancia ficticia de generación, pero falta la de entrega: el resultado es **indeterminado**, no «sin exposición». Si no se puede verificar, se mantiene el bloqueo del canal. | Fuente de cada hecho, responsable de obtención y pendiente específico; no afirmar descarga ni acceso sin evidencia. |
| Decisión de notificar | El responsable de privacidad y jurídico identifican su rol, el contrato y el canal oficial aplicable, y dejan fecha de conocimiento y decisión. No esperar a resolver la causa para evaluar si hay un deber de informar o reportar. | Decisión y fundamento registrados. En esta simulación no se envía comunicación externa ni se fija plazo real. |
| Reapertura | Solo bajo decisión registrada y con nueva prueba de ambas firmas, expedientes y notificaciones ficticias del mismo candidato. La prueba de recuperación por sí sola no habilita el canal. | Responsable jurídico y operativo, hora, resultado y restricción si falta evidencia. |

**Resultado del recorrido de escritorio:** con una constancia de generación pero sin prueba sobre la entrega, corresponde mantener bloqueado el canal ficticio y pasar a revisión del responsable. No se debe cerrar como «sin afectación». Esta revisión del guion no reemplaza un ejercicio con el personal ni prueba contención, detección o notificación en producción.

Fuentes para revisar las obligaciones aplicables en un hecho real: [Ley 1581 de 2012, arts. 17 y 18](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981), [guía de incidentes de la SIC](https://sedeelectronica.sic.gov.co/noticias/superindustria-expide-guia-para-la-gestion-de-incidentes-de-seguridad-en-el-tratamiento-de-datos-personales) y [orientación de la SIC sobre el reporte](https://sedeelectronica.sic.gov.co/publicaciones/boletin-juridico/concepto/cumplimiento-de-la-obligacion-del-reporte-de-incidentes-de-seguridad). Para ejecutar el ejercicio, registrar «entregado» o «no verificado» en cada fila y dejar expresamente quién tiene autoridad para decidir; no designar responsables reales por inferencia.
