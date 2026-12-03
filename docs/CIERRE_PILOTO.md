# Cierre del piloto: orden, evidencia y decisión

Corte: 3 de diciembre de 2026. **Decisión actual: no lanzar.** El código probado en local está listo para pasar a una ronda aislada con expedientes ficticios, no para uso real. Esta hoja no reemplaza el acta firmada del despacho ni certifica los resultados en un proveedor alojado.

| Orden | Paso(s) de la matriz | Qué falta y quién lo hace | Evidencia de cierre |
|---|---|---|---|
| 1. Preparar entorno | Condición previa | Confirmar un proyecto nuevo en Supabase, distinto del original, y un acceso privado de prueba. El operador técnico configura solo datos ficticios y comprueba que se reconoce inequívocamente el destino. | Referencia y región del entorno de pruebas, commit, huella, y constancia de que no apunta a producción. No se anotan claves. |
| 2. Verificar proveedor | 22, 46 | El operador comprueba el rechazo en recepción de un archivo superior al límite. Si se guarda pese al límite, conserva evidencia sintética, comprueba que el objeto inválido no es visible ni enlazable, lo retira con el procedimiento seguro del entorno aislado y deja el defecto abierto. | Resultado del proveedor, control de metadatos y descarga, y constancia del destino aislado y de la limpieza. |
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

Antes de usar los archivos, el operador comprueba de nuevo que la base está vacía, el destino es el aprobado y no hay integraciones externas ni expedientes reales. `sha256sum -c SHA256SUMS` verifica la entrega. La preparación es local: ni aplica SQL ni publica el portal.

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
