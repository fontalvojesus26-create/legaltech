# 777 Legaltech: control de salida al mercado

Consulta la [matriz de 50 pasos de aceptación](ACEPTACION_PILOTO.md) y el [guion de la ronda con el despacho](RONDA_ACEPTACION_EQUIPO.md). Los resultados técnicos locales no cuentan como aceptación del equipo. Para cerrar los pasos pendientes, usa el [inventario de cierre](CIERRE_PILOTO.md).

Ámbito inicial propuesto: producto para firmas colombianas. El piloto no autoriza tratar expedientes reales ni publicar el producto. La unidad de aprobación es la versión exacta, el entorno identificado y pruebas que se puedan repetir.

| Puerta | Evidencia mínima | Estado inicial |
|---|---|---|
| 1. Piloto | Compilación limpia; acceso de dos capas; usuarios ficticios de abogado, auxiliar y secretaría; expediente completo con documentos, agenda, términos y continuidad; acta con defectos y responsable. | Pruebas locales y portal aislado instalados. 42 de 50 pasos verificados; falta la aceptación del despacho. |
| 2. Producción | Entorno separado, permisos comprobados por firma, expediente y clasificación, almacenamiento privado, recuperación de respaldo ensayada, bitácora y respuesta a incidentes. | Pendiente. |
| 3. Operación limitada | Equipo entrenado, responsable de soporte, alta y retiro de usuarios, control de cambios, aprobación interna y registro de incidencias y recuperación. | Pendiente. |
| 4. Lanzamiento comercial | Producto y condiciones comerciales definidos; contrato y tratamiento de datos revisados; incorporación y salida de una firma probadas; soporte, versiones y reversión documentados; aprobación expresa de lanzamiento. | Pendiente. |

## Paso del piloto al programa original: lista de control

**Cotejo en GitHub del 4 de diciembre de 2026.** `main` sigue en [`0d85c4b`](https://github.com/fontalvojesus26-create/legaltech/commit/0d85c4bd54db20acbdf526c13d17aec32a523291). El [candidato técnico instalado solo en QA](https://github.com/fontalvojesus26-create/legaltech/compare/0d85c4bd54db20acbdf526c13d17aec32a523291...0b433bc1b9d7a16260a04f26c20118ccbb8889fb) está 58 commits adelante, sin divergencia, con 87 archivos distintos. Esta comparación mide Git, **no** demuestra el estado de la base original ni autoriza fusionar o desplegar.

| Orden | Control operativo | Cuándo detenerse |
|---|---|---|
| 1 | Identificar el commit y los paquetes en uso, el destino real y el historial aplicado. Contrastar cada versión con el registro del proveedor. | Si el historial no coincide o la versión activa es incierta, no fusionar, aplicar SQL ni adivinar el siguiente paso. |
| 2 | Acordar ventana y responsable. Acreditar un mismo corte recuperable de la base y los archivos privados, con inventario, huellas y prueba de descarga tras restaurar. Conservar el paquete anterior. | Si solo hay respaldo de la base, o no se puede reproducir la recuperación, no iniciar el cambio. |
| 3 | Revisar solo las siete migraciones incrementales v046–v052: audiencias, evidencia de actuaciones y términos, congruencia de almacenamiento, revisiones de términos, calendario y versión del asunto. Excluir el esquema limpio adaptado y la activación exclusiva de QA. | Si aparecen cambios no ensayados, una dependencia nueva o alteración de vencimientos históricos, detener y cotejar. |
| 4 | En la ventana aprobada, verificar el paquete, los permisos desde cuentas propias de prueba, la descarga íntegra y la continuidad de audiencias y vencimientos. Registrar versión, hora de Bogotá y resultado antes de ampliar el acceso. | Ante mezcla de firmas, documento faltante o vencimiento alterado, no mantener ni ampliar el acceso. |

**Reversión:** si falla solo la interfaz y se acredita compatibilidad con el estado efectivo de la base, restablecer el paquete anterior y repetir los controles. Si fallan migraciones, integridad o permisos, detener escrituras, conservar evidencias y seguir la [recuperación coordinada de base y archivos](OPERACION_Y_RECUPERACION.md); identificar y conciliar lo ingresado después del corte antes de reabrir. Volver a un commit no revierte datos. El ensayo incremental y la recuperación se completaron únicamente con datos ficticios en un entorno aislado, no en producción.

## Habilitar el entorno de pruebas

1. Identificar la organización, región, costo, propietario y referencia del nuevo proyecto; contrastar explícitamente que no es producción.
2. Validar la versión mayor de PostgreSQL y los servicios requeridos por el historial SQL. Revisar primero las migraciones históricas con dependencias de cuentas, datos y estado del piloto. No copiar expedientes ni restaurar una base real en el entorno de aceptación. Preparar un esquema limpio y datos ficticios con una trazabilidad separada de las migraciones de producción.
3. Configurar una clave publicable, nunca de servicio; aprovisionar manualmente usuarios ficticios con los roles previstos, dos firmas ficticias y al menos dos expedientes. Incluir archivos ficticios marcados con una combinación de permisos esperada.
4. Configurar el factor de prueba, el registro de ambos accesos y la política del almacenamiento. Verificar en sesión propia de cada rol los flujos normales: únicamente el contenido permitido debe aparecer. La ausencia de un enlace en la interfaz no acredita por sí sola el control del servidor.
5. Compilar el portal fijando la referencia de pruebas (ver README), cargar la portada interna exclusivamente en el entorno autorizado y conservar evidencia y reglas de reversión. Registrar commit, entorno, fecha, ejecutor y resultado sin capturar contraseñas, claves, documentos ni códigos MFA.

## Dependencias del historial SQL confirmadas por inspección

- `20261102152113` (v0.25): combina definición del esquema de sincronización, un destino remoto y una programación de tareas. No activar la sincronización en pruebas. Separar la preparación estructural de la habilitación de integraciones; la aceptación usa una fuente ficticia, sin llamadas a servicios judiciales.
- `20261105141756` (v0.45): mezcla controles de disponibilidad y políticas con el retiro de un registro histórico específico. Una base vacía no debe fallar por buscar ese registro ni copiarlo para satisfacer la migración. Conservar los controles de disponibilidad y dejar fuera del esquema limpio la operación histórica sobre datos.
- Validar que el esquema limpio reproduce permisos, funciones y almacenamiento en un proyecto aislado antes de adoptarlo. Esta identificación es estática; no equivale a haber ejecutado una migración.

## Validación local del esquema y la restauración

`node tools/qa/staging-schema.mjs` genera un borrador de esquema bajo `build/` y verifica el inventario y las huellas del historial. No modifica las migraciones originales, no contacta un proyecto y no intenta aplicar el borrador. El ensayo elimina el alta histórica del piloto, desactiva el transporte y las tareas externas, y conserva las políticas del retiro histórico sin usar los datos a los que se refería.

Para repetir el ensayo PostgreSQL en una base efímera, usa Node 22.16 o posterior:

```sh
qa_deps=$(mktemp -d)
npm install --prefix "$qa_deps" --no-audit --no-fund --ignore-scripts @electric-sql/pglite@0.6.1
LT_PGLITE="$qa_deps" node tools/qa/test-local-postgres.mjs
```

El ensayo ejecuta el historial revisado y sus adaptaciones de prueba sobre PostgreSQL local con tablas y sesiones ficticias que representan Auth y Storage. Verifica que no haya contenedores públicos, que ambas capas sean necesarias y que los expedientes y documentos visibles coincidan con firma, rol, asignación y clasificación para cinco cuentas. Prueba el relevo entre secretaría, auxiliar y abogado: notificación, propuesta y revisión del término, tarea asignada y cierre. Restaura la copia local, compara huellas SHA-256 de nueve conjuntos de datos y vuelve a comprobar la visibilidad de los cinco perfiles. Los objetos de almacenamiento se representan por sus metadatos; no se prueban los archivos binarios en el proveedor alojado. No equivale a validar Auth, Storage, MFA de usuarios, respaldo o recuperación en Supabase alojado.

## Repetir la prueba local del navegador

Instala Playwright para Python y su Chromium de pruebas. Compila con la referencia ficticia `abcdefghijklmnopqrst`, URL `https://abcdefghijklmnopqrst.supabase.co`, clave `sb_publishable_synthetic`, doble acceso habilitado y `productionReady: true`. Ejecuta `PORT=0 node src/portal-server.mjs` y pasa la URL local impresa a `PILOT_ORIGIN=http://127.0.0.1:<puerto> python3 scripts/smoke-portal-browser.py`. La prueba intercepta todas las llamadas remotas; no usa una cuenta, expediente ni autenticador real. Verifica portal, segunda capa, botón de bloqueo visible, rechazo y aceptación de códigos ficticios, apertura de la mesa y cierre de sesión en escritorio y móvil.

## Portabilidad y salida de una firma

Consultar el [control de entrega y retiro de acceso](SALIDA_DE_UNA_FIRMA.md). El verificador de ensayos no habilita una exportación real.

## Reglas de no lanzamiento

- Cualquier acceso no autorizado, mezcla de firmas, pérdida de evidencia o respaldo no restaurable bloquea la salida.
- Una simulación no reemplaza una prueba real del entorno aislado. Una prueba del entorno aislado no reemplaza la verificación del despliegue que se pretende habilitar.
- Un cálculo de términos sin validación humana no se comunica como vencimiento confirmado. Antes de comercializar, probar ejemplos de jurisdicciones atendidas acordados por el equipo jurídico.
- No migrar expedientes reales ni habilitar altas externas sin acuerdo sobre responsables, alcance, atención de incidentes y reversión.
- Antes de vender a otra firma, documentar quién decide las finalidades del tratamiento y quién actúa por cuenta de otro; validar contrato, subencargados, región, solicitudes de titulares, exportación y eliminación, conservación, respaldo, secreto profesional y deberes de información. No declarar cumplimiento jurídico a partir de resultados técnicos. Referencias de revisión: [Ley 1581 de 2012, arts. 17 y 18](https://www.forpo.gov.co/es/normatividad/leyes/leyes-2012/196-ley-1581-del-17-de-octubre-de-2012/file) y [cartilla del Ministerio de Justicia sobre deberes del abogado, art. 28 de la Ley 1123](https://www.suin-juriscol.gov.co/archivo/CartillaAbogacia.pdf#page=41).
- La decisión final requiere evidencia adjunta, responsable de aceptación y registro explícito de pendientes. La mejora de módulos accesorios no sustituye estos controles.

## Empaquetar y cotejar un candidato

En una estación Linux con Node 22.16 o posterior, Git, GNU tar y gzip, ejecuta `bash tools/qa/package-candidate.sh` desde la versión exacta a aprobar. El empaquetador extrae solo los archivos rastreados en ese commit, recompila y ejecuta las pruebas. Genera `build/release-candidate/<commit>/` con el archivo público de QA, la huella y el resumen de verificación. No copia configuraciones locales, no incluye el SQL de la portada y no publica nada. La conexión remota queda deshabilitada.

Para cotejar el candidato, ejecuta `sha256sum -c SHA256SUMS` en ese directorio y verifica que el commit del manifiesto sea el aprobado. La salida comercial requiere además una referencia de producción verificada, evidencia del entorno aislado y un plan de reversión con el paquete anterior identificado, copia de datos comprobada y una persona responsable. Revertir un paquete estático no revierte automáticamente una migración.

## Accesos: comprobaciones previas al lanzamiento

En QA, al 4 de diciembre de 2026, el asesor de Supabase no informó alertas de salud. Sus tres avisos informativos de tablas con seguridad por fila y sin políticas se contrastaron con permisos efectivos: no admiten lectura ni escritura directa de visitantes ni de cuentas autenticadas. No se deben abrir esas tablas para silenciar el aviso. Esto no reemplaza el ensayo de permisos de las funciones de la aplicación, ni certifica ausencia de otros riesgos.

El asesor sí indicó que la comprobación de contraseñas filtradas estaba desactivada. [Supabase limita su protección integrada al plan Pro o superior](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). Antes de habilitar cuentas reales para el lanzamiento, verificar que la solución de identidad propuesta rechace credenciales conocidas como comprometidas, conserve el doble factor y documente altas, recuperación y retiro de cuentas. El resultado del asesor corresponde al piloto; no se inspeccionó ni se modificó producción, ni se cambió el plan.

## Control de tratamiento de datos antes de admitir una firma

**Decisión provisional (4 de diciembre de 2026):** el piloto continúa solo con datos ficticios. La región confirmada es `us-east-2` (Ohio) para el proyecto QA; no se verificó la futura región de producción. La [documentación de regiones](https://supabase.com/docs/guides/platform/regions) y la [ficha de residencia y flujos](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq) de Supabase distinguen dónde está la base de dónde se trata información de uso o servicio, incluida telemetría. No use la región de la base para declarar que todos los datos y respaldos permanecen en ese lugar. Revise además correo de altas y recuperación, alojamiento web, monitoreo, soporte y subencargados.

| Antes de habilitar datos reales | Quién lo verifica | Evidencia que debe quedar |
|---|---|---|
| Identificar al responsable y encargado **por finalidad**, diferenciando expedientes de la firma, cuentas, facturación, soporte y futuras funciones de IA. | Jurídico y responsable de la firma | Inventario por finalidad, categorías, base jurídica y quién decide cada uso. Validación especial de datos sensibles y de menores cuando apliquen. |
| Identificar flujos y destinatarios fuera de Colombia: almacenamiento, autenticación, registros, respaldo, soporte y correo. | Operaciones con jurídico | Matriz por proveedor: servicio, tipo de dato, país/región, quién tiene acceso, subencargados, plazo, documentos aplicables y fecha. Lo desconocido queda marcado como pendiente. |
| Clasificar cada flujo como transmisión o transferencia conforme a los roles reales. | Jurídico | Si es encargo, acuerdo que delimite alcance, instrucciones, seguridad y confidencialidad; si hay transferencia, verificar su régimen y habilitación por separado. No dar por suficiente un documento del proveedor sin verificar parte contratante, versión, plan y alcance. |
| Ensayar solicitudes, incidentes y salida de una firma. | Operaciones y responsable de privacidad | Contacto interno designado, solicitud ficticia trazable, control de identidad, inventario separado, respaldo recuperable, exclusión de otra firma y decisión separada sobre conservación. |
| Mantener excluidos expedientes, documentos y consultas de clientes de cualquier entrenamiento o mejora del modelo. | Jurídico y producto | Mapa de fuentes autorizadas y controles de acceso, registro y envío. Antes de incorporar IA sobre datos personales, realizar evaluación específica y conservar evidencia, sin asumir que publicación significa autorización de cualquier reutilización. |

**Fuentes de revisión:** [Ley 1581 de 2012, arts. 3, 4, 5–7, 17, 18 y 26](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981), [Decreto 1074 de 2015, arts. 2.2.2.25.4.4, 2.2.2.25.5.1–5.2 y 2.2.2.25.6.1](https://www.cancilleria.gov.co/sites/default/files/Normograma/docs/decreto_1074_2015_pr026.htm), [Ley 1123 de 2007, art. 28.9, secreto profesional](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=22962) y [Circular Externa SIC 002 de 2024 sobre datos personales e IA](https://sedeelectronica.sic.gov.co/sites/default/files/normativa/Circular%20Externa%20No.%20002%20del%2021%20de%20agosto%20de%202024.pdf#page=1). Esta lista no certifica cumplimiento ni formaliza condiciones comerciales. Antes de aceptar a la primera firma externa, jurídico y operaciones deben registrar su decisión sobre la configuración y proveedores efectivamente elegidos.
