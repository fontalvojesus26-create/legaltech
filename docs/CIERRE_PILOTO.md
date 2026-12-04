# Cierre del piloto: orden, evidencia y decisión

Corte: 4 de diciembre de 2026, hora de Bogotá. **Decisión actual: no lanzar.** La base aislada ya está preparada y tiene resultados técnicos con datos ficticios. El portal está instalado únicamente en el entorno privado de pruebas. La ronda completa del despacho no se ha ejecutado ni firmado. La [matriz de aceptación](ACEPTACION_PILOTO.md) registra 42 verificados, 7 parciales y 1 pendiente.

## Evidencia técnica en el entorno alojado

- Entorno: **777 Legaltech QA**, región `us-east-2`. Versión del portal registrada en la base privada: **0.45.0**, del candidato técnico `0b433bc1b9d7a16260a04f26c20118ccbb8889fb`. La huella SHA-256 de la portada privada en la base fue `a598b64a8ba47fd53b93c61ac19e8b962647653502a0055ed7ec0b8be996a314`; la revisión alojada se comprobó por separado.
- Se comprobó el historial de 52 cambios, cuatro depósitos privados y registro público deshabilitado. Cinco usuarios ficticios, dos firmas y dos expedientes comprobaron el doble acceso, el aislamiento entre firmas y las vistas por clasificación.
- Los cinco archivos ficticios se descargaron íntegros en los perfiles autorizados. Al retirar al auxiliar, su sesión abierta perdió el expediente y los anexos; secretaría conservó el acceso administrativo. Esto no reemplaza la prueba en los equipos del despacho.
- **Paso 22 verificado en Supabase QA.** Con doble acceso y un perfil ficticio de secretaría, se confirmó la descarga íntegra del control válido. La base y el proveedor rechazaron un archivo de 5.242.881 bytes (`EntityTooLarge`) y un CSV (`InvalidMimeType`). El cotejo independiente no encontró ningún metadato ni objeto de los dos intentos, y confirmó que se conservaron los cinco objetos previos y se desactivó el perfil temporal.

| Orden | Paso(s) de la matriz | Qué falta y quién lo hace | Evidencia de cierre |
|---|---|---|---|
| 1. Preparar entorno | Condición previa | Proyecto de Supabase aislado confirmado. El sitio privado ya está instalado y las rutas directas exigen sesión. La comprobación en equipos del despacho corresponde a la ronda. | Referencia y región del entorno de pruebas, commit, huella, y constancia de que no apunta a producción. No se anotan claves. |
| 2. Verificar proveedor | 22, 46 | Paso 22 completado en QA. Repetir si cambian el alojamiento, las reglas de carga o el almacenamiento. El paso 46 conserva sus demás condiciones de decisión. | Resultado del proveedor, control de metadatos y descarga, y constancia del destino aislado y de ausencia de residuos. |
| 3. Organizar ronda | 5, 28, 44 | El despacho designa responsable operativo y jurídico; los participantes usan cuentas de prueba propias. Repetir en su escritorio habitual y en al menos un teléfono del equipo. | Dispositivo/aplicación y versión, hora de Bogotá, rol, resultados y evidencias que no exponen datos privados ni códigos. |
| 4. Cotejar términos | 32 | El responsable jurídico fija primero el resultado manual de los casos ficticios y verifica fundamento, notificación y eventual cierre. Los [cuatro controles preparados](COTEJO_TERMINOS_PILOTO.md) no sustituyen su aceptación. | Matriz firmada o aprobada en el acta, discrepancias y repetición. No se valida ningún plazo real por extrapolación. |
| 5. Resolver y documentar | 45, 46, 49 | El coordinador integra el [registro de defectos](REGISTRO_DEFECTOS_PILOTO.md) y el [acta](RONDA_ACEPTACION_EQUIPO.md#acta-de-la-ronda), asigna responsables y documenta una prueba de repetición por cada bloqueo. | Defectos por severidad y decisión, resultados adjuntos, responsables, fechas y cotejo con el mismo entorno y versión. |
| 6. Decidir | 50 | El responsable designado indica si se repite, se bloquea o se acepta el ensayo ficticio. No se confunde aceptar el ensayo con autorizar datos reales, producción o ventas. | Decisión fechada con quién la tomó, alcance, condiciones de cierre y siguiente revisión. |

## Preparar los archivos, sin desplegar

Con el commit técnico exacto y una configuración nueva que contenga únicamente la URL, referencia y clave **publicable** del proyecto de pruebas, ejecutar:

```sh
bash tools/qa/prepare-hosted-pilot.sh <commit-completo> <proyecto-aislado> <config-publica.json>
```

El comando rechaza el proyecto original, discrepancias de URL y referencia, claves privadas o campos extra. Genera en `build/hosted-pilot/` una entrega con huellas verificables. La carpeta `publico/` contiene la portada y el cliente; `privado/` contiene el borrador adaptado del esquema y el SQL que registra la portada interna. **No subir `privado/` al alojamiento web.** Se mantiene doble acceso y no se habilita el portal de clientes.

Antes de la primera instalación la base debe estar vacía. En una reanudación no se reinicializa: el operador coteja el historial, el destino aprobado y la presencia exclusiva de datos ficticios, sin integraciones externas habilitadas. `sha256sum -c SHA256SUMS` verifica la entrega. La preparación es local: ni aplica SQL ni publica el portal.

## Acceso privado para la ronda

Consultar el [plan de alojamiento y pruebas desde los dispositivos](ACCESO_PRIVADO_RONDA.md). La ronda técnica local de escritorio con el navegador en hora del Pacífico conservó la hora de Bogotá, exigió doble factor y ocultó el expediente de otra firma. Se verificó un ingreso móvil del administrador antes de la actualización, no una ronda de escritorio del despacho. Para documentar esta última, usar [el guion de administración](RONDA_ADMIN_QA.md); las activaciones de abogados siguen en espera.

Servir únicamente `publico/` detrás de un control de acceso en el alojamiento, además de las dos capas de la aplicación. Antes de distribuir el enlace, comprobar en un navegador sin sesión que la portada y cualquier URL directa del portal quedan detrás del control; luego comprobar el acceso previsto en un escritorio y un teléfono. No usar la mera falta de un enlace público como protección. No enviar invitaciones ni compartir cuentas de pruebas automatizadas. Entregar las cuentas a los participantes solo cuando el acceso privado y su audiencia estén confirmados.

## No avanzar ante un bloqueo

- Parar si no se puede diferenciar el destino del proyecto original, si una cuenta ve expedientes indebidos o si no se puede recuperar íntegramente un documento. No descargar contenido indebido para demostrar el defecto.
- Si un plazo informado contradice el manual o una fecha histórica posiblemente afectada no se ha cotejado, no usar esa fecha. Conservar el historial y preparar una revisión separada.
- Mantener el candidato anterior y el [procedimiento de reversión](OPERACION_Y_RECUPERACION.md). El paquete del portal no revierte una base.
- No usar este expediente de prueba para incorporaciones externas. Las puertas posteriores están en [salida al mercado](SALIDA_AL_MERCADO.md).

## Reanudar la instalación de pruebas sin repetir cambios

Obtener del proyecto aislado su historial actual de migraciones y guardarlo con la forma `{"migrations":[{"version":"…","name":"…"}]}`. Ejecutar:

```sh
node tools/qa/hosted-migration-checkpoint.mjs <ref-aislada> <carpeta-paquete> <historial.json>
```

El comando coteja el paquete con el historial SQL revisado de este checkout, exige una secuencia sin saltos y muestra el siguiente bloque. No se conecta, no aplica SQL, no sustituye una aprobación y no garantiza que la copia del historial esté actualizada. Ante un resultado incierto, volver a consultar al proveedor, verificar el destino y revisar el estado existente antes de decidir. No crear cuentas ni cargar expedientes, siquiera ficticios, si falta un bloque de esquema.
