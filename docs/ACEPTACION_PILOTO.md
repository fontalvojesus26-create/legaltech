# Acta de trabajo: aceptación técnica del piloto de 777 Legaltech

Corte: 4 de diciembre de 2026. Entorno aislado y expedientes ficticios. Esta matriz no es una aprobación del equipo ni una autorización de lanzamiento. Describe el alcance de lo comprobado, no un porcentaje de preparación comercial.

**V:** verificado en el alcance que se indica. **P:** prueba parcial; falta la comprobación indicada. **N:** no acreditado todavía.

**Evidencia:** [servicios reales y restauración](OPERACION_Y_RECUPERACION.md) (**S**), [ensayo PostgreSQL con dobles de Auth y Storage](../tools/qa/test-local-postgres.mjs) (**PGL**), [pruebas locales y compilación](../tests/) (**T**), [navegador con servicios reales](../tools/qa/native-services/verify-browser.py) (**B**), [ensayo visual simulado](../scripts/smoke-portal-browser.py) (**M**), [paquete reproducible](../tools/qa/package-candidate.sh) (**Q**). En S y B «real» significa servicios oficiales operados localmente, no el proyecto alojado del despacho.

| N.º | Paso del plan | Estado | Evidencia o cierre necesario |
|---:|---|:---:|---|
| 1 | Fijar versión y commit | V | Q fija el commit de entrada y registra la huella. |
| 2 | Separar pruebas de producción | V | S usa servicios locales y archivos temporales, sin vinculación remota. |
| 3 | Preparar casos, archivos y fechas ficticios | V | S y PGL crean firmas, cuentas, expedientes, PDF y fechas exclusivos de ensayo. |
| 4 | Preparar cuentas por rol | V | S usa cinco cuentas: titular, auxiliar, secretaría, abogado no asignado y abogado de otra firma. |
| 5 | Definir ejecución, revisión y evidencias | P | El [guion de la ronda](RONDA_ACEPTACION_EQUIPO.md) fija roles, evidencia y criterio de decisión. Falta designar al responsable operativo. |
| 6 | Entrar a la primera capa | V | B abre la portada y comprueba su paso al segundo acceso. |
| 7 | Impedir entrada de una cuenta inactiva o no autorizada | V | B suspende secretaría en una sesión administrativa, comprueba que su sesión abierta pierde el caso al actualizar y que no puede reingresar. La reactivación exige ambas capas. |
| 8 | Completar doble factor con la misma cuenta | V | S y B verifican TOTP real y el registro de ambas sesiones. |
| 9 | Ocultar expedientes antes de completar el acceso | V | S comprueba el listado vacío antes del registro de entrada, incluso con sesión AAL2. |
| 10 | Cierre, recarga y expiración | V | B confirma el regreso a portada al cerrar o recargar. S adelanta dos registros ficticios y comprueba que ni la portada caducada ni la sesión interna vencida permiten consultar el expediente. |
| 11 | Consultas y cambios del abogado titular | V | B: consulta y corrige el asunto de un expediente activo no importado, con motivo e historial. S impide edición directa, cambios con versiones obsoletas y acceso al historial sin titularidad. La ficha importada y los campos de identidad conservan sus controles separados. |
| 12 | Ocultar expediente al abogado no asignado | V | S verifica listados vacíos de expediente y documentos. |
| 13 | Acceso del auxiliar | V | S comprueba documentos administrativos y de trabajo y ejecución de la tarea asignada. |
| 14 | Acceso de secretaría | V | S comprueba lectura administrativa y registro de notificación. |
| 15 | Asignar y retirar acceso | V | S confirma que la sesión abierta pierde expediente, documentos y términos al retirar la asignación. |
| 16 | Registrar cliente y exigir campos | V | B comprueba el campo obligatorio, rechaza nombres en blanco y registra un cliente con tratamiento de datos pendiente; S verifica su recuperación. |
| 17 | Crear expediente vinculado | V | B abre el expediente desde el portal con el cliente recién creado, exige asunto y lo lista tras actualizar; S confirma vínculo, titular y especialidad tras restaurar. |
| 18 | Manejar radicado incompleto o duplicado | V | B distingue dos fichas con radicado compartido sin fusionarlas y registra la constancia de un radicado incompleto sin completar por inferencia. S restaura los registros, el dato original y la constancia. |
| 19 | Buscar y filtrar expedientes | V | B busca un radicado con separadores, distingue dos expedientes importados, filtra por estado y abre el resultado. Secretaría solo ve el asignado. S conserva las coincidencias internas tras restaurar y excluye la otra firma. |
| 20 | Editar ficha y volver a consultarla | V | B: administrador guarda y rectifica partes y cuantía de un expediente importado ficticio, cierra y reabre la ficha. S conserva dos versiones y la fila de origen intacta tras la restauración; las cuentas sin rol de administración no acceden a esta ficha. |
| 21 | Cargar PDF y Word en el expediente | V | S conserva y descarga el PDF privado; B carga un DOCX desde el portal y comprueba los bytes de la descarga. |
| 22 | Rechazar formato y límite de tamaño | V | B rechaza archivos vacíos, incompatibles o superiores a 5 MiB. S valida los metadatos y bloquea objetos incongruentes. Supabase QA rechazó en recepción un archivo de 5.242.881 bytes y un CSV, sin guardar ninguno; se comprobó la descarga íntegra del control permitido. |
| 23 | Clasificar documentos | V | S guarda cuatro clasificaciones en expedientes ficticios. |
| 24 | Ver y descargar según rol | V | S compara documentos visibles y descarga archivos permitidos para cada perfil asignado. |
| 25 | Corregir clasificación y conservar historia | V | B verifica el PDF e inscribe dos clasificaciones consecutivas con motivo y responsable. S confirma las dos versiones y la misma huella del PDF original tras restaurar; la clasificación no registra un cotejo jurídico. |
| 26 | Registrar notificación y soporte | V | B: secretaría registra la notificación con un PDF del mismo expediente y clasificación, y descarga el soporte con SHA-256 coincidente. S rechaza documentos fuera del alcance o con la carga pendiente. |
| 27 | Registrar audiencia y citación | V | B registra audiencia con hora, responsable y citación administrativa y comprueba la integridad de la descarga. |
| 28 | Mostrar hora de Colombia | P | B presenta ambas fechas en hora de Bogotá, incluso al cambiar de mes. El acceso móvil administrativo no verificó este flujo; falta repetirlo en los equipos de aceptación. |
| 29 | Reprogramar audiencia | V | B verifica nueva fecha, cancelación y reapertura del historial. S conserva versiones al restaurar; ver [criterio específico](ACEPTACION_AUDIENCIAS.md). |
| 30 | Reconstruir cronología con soportes | V | B: secretaría y abogado consultan las actuaciones y su vínculo. S conserva el vínculo y el archivo privado con SHA-256 tras recuperar la base y Storage. |
| 31 | Proponer término con origen, soporte y responsable | V | B: secretaría propone fecha base y vencimiento sin cálculo automático, enlaza la notificación, verifica el PDF y ve al abogado titular responsable. La revisión del abogado es separada. S conserva los vínculos tras restaurar. |
| 32 | Cotejar cálculo manual | P | [Cuatro ejemplos CGP y CPACA](COTEJO_TERMINOS_PILOTO.md) concilian día por día con el cálculo local y conectado; se corrigió el festivo de Chiquinquirá. Falta el cotejo del responsable jurídico del despacho en la ronda. |
| 33 | Reservar validación al abogado | V | S: secretaría y auxiliar ven la propuesta, pero no pueden guardar una revisión; el abogado la registra con autor y hora. B: secretaría ve el resultado sin controles de revisión o cierre. |
| 34 | Rectificar y solicitar nueva revisión | V | S y B, con propuestas manuales enlazadas: titular rectifica sin modificar el soporte. Solo la fecha vigente aparece en agenda; la anterior queda en el historial. Una revisión o un cierre de otra versión se rechaza. S restaura ambas etapas del registro. Ver [alcance](RECTIFICACION_TERMINOS_PILOTO.md). |
| 35 | Alertar vencimiento y registrar cierre | V | B muestra el aviso de término vencido en la agenda, lo abre desde su fecha y confirma que desaparece al cerrar con constancia. No prueba avisos externos. |
| 36 | Crear tarea con expediente, responsable y plazo | V | S crea tarea pendiente con auxiliar asignado y plazo ficticio. |
| 37 | Mostrar tarea a su responsable | V | S comprueba que la cuenta asignada lee la tarea vigente. |
| 38 | Reasignar tarea y conciliar pendientes | V | S comprueba que pasan de auxiliar a secretaría en pendientes y agenda personal. B verifica las tres versiones y la constancia de cierre. |
| 39 | Registrar avance y cerrar tarea con evidencia | V | S crea segunda revisión, agrega constancia de cotejo y comprueba el cierre leído por el abogado. |
| 40 | Conciliar tablero de estados | V | B concilia resumen y agenda con cuatro términos vigentes, dos expedientes y 305 cierres históricos. Verifica el corte de siete días, excluye los cumplidos de los avisos y conserva sus constancias en el expediente. |
| 41 | Verificar usuario y hora de acceso | V | B comprueba usuario, ambas capas, hora de Bogotá, filtro y CSV en UTC. S rechaza la consulta del abogado sin atribución administrativa. |
| 42 | Registrar usuario, fecha y cambio crítico | V | B comprueba la bitácora de suspensión y reactivación de cuenta ficticia; S verifica autor, persona afectada, hora y motivo tras la restauración. |
| 43 | Interrumpir carga y evitar un estado engañoso | V | B corta la carga de Word antes de llegar a Storage y después de que Storage guarda el objeto. El portal no confirma hasta recuperar, y crea una sola versión por archivo. |
| 44 | Repetir en los equipos de la firma | P | B conecta Chrome de prueba en escritorio y en vistas móviles de 320 y 390 px. Se confirmó una entrada móvil real del administrador a ambas capas; faltan los flujos del equipo en sus dispositivos. |
| 45 | Registrar defectos, prioridad y evidencia | P | El [registro técnico](REGISTRO_DEFECTOS_PILOTO.md) reúne los defectos, su prioridad y la comprobación pendiente en el equipo. Falta cerrar la ronda con el equipo. |
| 46 | Resolver bloqueos y defectos de reserva | P | El [inventario de cierre](CIERRE_PILOTO.md) fija orden, responsables por función, evidencias y criterios de suspensión. Faltan la prueba alojada, la designación y el cierre de defectos por el equipo. |
| 47 | Confirmar correcciones y regresiones | V | Candidato técnico identificado abajo: 214 pruebas automatizadas, dos paquetes idénticos y repetición del flujo conectado a servicios oficiales locales después de empaquetar. La ronda alojada no está incluida. |
| 48 | Relevar un expediente entre tres roles | V | B: secretaría registra con soporte, el auxiliar coteja el mismo archivo y deja constancia, y el titular revisa y retira el acceso del auxiliar sin afectar a secretaría. S conserva el historial sin devolver el permiso; la ronda con el equipo sigue aparte. |
| 49 | Consolidar acta con evidencias y pendientes | P | Se preparó la [plantilla de acta](RONDA_ACEPTACION_EQUIPO.md#acta-de-la-ronda). Falta ejecutar la ronda y adjuntar sus resultados. |
| 50 | Aprobar piloto y decidir el paso a etapa 2 | N | Sin aprobación ni autorización de uso con expedientes reales. |

## Línea de base técnica verificada

- Commit de código: [`2cf209df371dba7d54cc7f85daf5f807604286a1`](https://github.com/fontalvojesus26-create/legaltech/commit/2cf209df371dba7d54cc7f85daf5f807604286a1). Se documenta aquí después de la prueba; la huella corresponde a ese commit, no a esta acta.
- SHA-256 del paquete desconectado, generado dos veces: `1f1fe3bdc00d15e94b7b9dbadb1b81788682fd587bf8e3f0a97c51c38b013128`. El paquete no habilita producción.
- Desde el commit exacto, a 1280 px y después de empaquetar: segundo inicio de sesión con carga lenta, TOTP, flujos de expedientes y restauración con datos ficticios. La misma versión de código también pasó la comprobación local a 390 px.
- Resultado de esta matriz: **42 V, 7 P, 1 N**. El acceso privado ya existe y el administrador ingresó desde el móvil. Siguen pendientes la ronda del equipo y la aprobación del piloto.

## Estado de la versión instalada en el entorno privado

- La primera versión alojada en QA se basó en `2cf209d`. El enlace privado y el ingreso móvil del administrador no sustituyen una prueba de agenda, permisos y documentos en los equipos del despacho.
- El candidato [`0b433bc`](https://github.com/fontalvojesus26-create/legaltech/commit/0b433bc1b9d7a16260a04f26c20118ccbb8889fb) pasó 239 pruebas automatizadas y un ensayo de escritorio con servicios oficiales locales. Se instaló en QA el 4 de diciembre de 2026. Se verificó la versión publicada, la huella de la portada y el bloqueo de rutas sin sesión. Esto no acredita que el equipo haya ejecutado la ronda.
- En la próxima ronda registrar la versión realmente instalada, el dispositivo y el resultado de cada caso. No activar las cuentas pendientes ni enviar correos hasta que el despacho indique que se puede continuar.

## Qué se verifica a continuación

1. Actualizar esta matriz únicamente con evidencia reproducible. **P** no significa fallo, ni cuenta como verificación completa.
2. Repetir el relevo íntegro con el equipo y ejecutar la ronda guiada en el entorno alojado aislado.
3. Mantener separada la verificación del alojamiento, copias administradas y criterios comerciales. No trasladar ni cargar expedientes reales como sustituto de ninguna prueba.
