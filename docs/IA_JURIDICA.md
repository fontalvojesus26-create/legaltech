# IA jurídica y biblioteca de 777 Legaltech

**Primera entrega: catálogo de fuentes y ficha jurisprudencial verificable. No hay entrenamiento iniciado ni corpus completo.** El [catálogo semilla](IA_JURIDICA_SEMILLA.json) contiene únicamente referencias públicas y una ficha de sentencia. No está conectado al portal ni a la base de producción.

## Decisión de diseño

Usar búsqueda con citas sobre un índice actualizable antes de ajustar un modelo. El modelo debe poder decir que no encontró una fuente confiable, distinguir fallo de salvamento, aclaración o alegato de parte, y devolver corporación, sala, fecha, radicado, pasaje y enlace oficial. El índice se corrige o retira sin reentrenar. Una decisión posterior sobre ajuste del modelo se limita primero a datos sintéticos y material con permisos verificados, para evaluar formato y método, no memorizar expedientes.

- **Público:** providencias en su versión oficial pública. Revisar condiciones y datos sensibles, aun cuando el documento esté accesible. Guardar versión, huella, localizador, fecha de providencia, fecha de publicación si consta y fecha de revisión por separado. Una corrección o versión anonimizada posterior debe sustituir la anterior en búsqueda, citas y caché.
- **Reservado:** ningún expediente real en GitHub, Supabase QA ni entrenamiento general. Para una futura consulta privada por expediente, revisar finalidad, base jurídica, secreto profesional, contrato y retención del proveedor, alcance de acceso y borrado. Probar con expedientes ficticios permisos por firma, expediente y rol, revocación y ausencia de citas cruzadas. Un ajuste del modelo no sustituye esas comprobaciones.
- **Doctrina:** registrar fichas, ediciones, ISBN/DOI, idioma, tema, fuente y derechos. Indexar texto completo solo después de comprobar derechos para ese uso; acceso sin pago no equivale a licencia de entrenamiento ni comercialización. Si los derechos no se verifican, se conserva ficha y enlace, sin texto completo. La doctrina internacional no se presenta como avalada por las altas cortes colombianas sin verificar cómo la citó la providencia.

Referencias: [Ley 1123 de 2007, art. 28](https://www1.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=22962), [Ley 1581 de 2012](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981), [Circular SIC 002 de 2024](https://sedeelectronica.sic.gov.co/sites/default/files/normativa/Circular%20Externa%20No.%20002%20del%2021%20de%20agosto%20de%202024.pdf), [Decisión Andina 351, DNDA](https://www.derechodeautor.gov.co/es/node/1433).

## Sentencias desde 2000

Empezar por inventario y textos oficiales de Corte Constitucional. Separar las dos colecciones de Consejo de Estado, el buscador tradicional y Mi Relatoría, con corte de catalogación informado por esa corporación el 1 de diciembre de 2021. Seguir por Corte Suprema, disciplina judicial, JEP, jurisdicción penal militar y fuentes oficiales de tribunales y juzgados. No se presume una fuente única ni exhaustividad de actuaciones inéditas, no digitalizadas o reservadas. No usar consultas de expedientes previstas solo para consulta pública como mecanismo masivo.

Para medir cobertura, conciliar identificadores únicos por fuente, sala y año: inventariadas, con versión pública verificada, indexadas, pendientes, corregidas y no disponibles. Reportar porcentajes solo sobre denominadores documentados. Releer períodos anteriores para incorporar publicaciones tardías. Primer control: [C-037 de 2000](https://www.corteconstitucional.gov.co/relatoria/2000/C-037-00.htm). Probar que responde con citas válidas, no adjudica valor de precedente automáticamente a una mera referencia y reconoce fuentes faltantes.

## Mallas y bibliografías

La muestra compara las diez primeras instituciones de [SCImago 2026, Derecho en Colombia](https://www.scimagoir.com/rankings.php?area=3308&country=COL&ranking=Overall&sector=Higher+educ.). El ranking combina investigación, innovación e impacto social; no mide directamente la calidad docente. Las fuentes localizadas no equivalen a diez programas completos por nivel. Verificar oferta, código, sede y vigencia en [SNIES](https://snies.mineducacion.gov.co/portal/CONSULTAS-PUBLICAS/Consulta-Programas/) y guardar cohorte, plan y créditos por institución, programa y nivel. Marcar explícitamente asignatura sin programa o sin bibliografía pública. No inferir libros asignados a partir del nombre de una materia.

Arrancar por disciplinario, administrativo, responsabilidad estatal, constitucional/tutela, penal general, probatorio, penal militar y policial y seguridad social/CASUR. Extender a civil, familia, comercial, laboral, tributario, ambiental, internacional y las demás ramas halladas en las mallas de pregrado, especialización, maestría y doctorado. Fuentes iniciales: [IEMP](https://iemp.gov.co/publicaciones/disciplinario/), [Externado](https://publicaciones.uexternado.edu.co/acceso-abierto.html) y [Rosario](https://editorial.urosario.edu.co/acceso-abierto/libros-acceso-abierto.html). Distinguir bibliografía atribuida a un programa de lecturas recomendadas por la firma.

## Criterio de entrega

Mantener este frente separado de la decisión de lanzamiento inicial del portal. Integrar primero una búsqueda pública acotada y probada; no anunciar cobertura nacional o una biblioteca integral hasta poder medir lo incorporado y documentar lo que falta.
