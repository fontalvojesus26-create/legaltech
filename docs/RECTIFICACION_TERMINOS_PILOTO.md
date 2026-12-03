# Rectificación de términos en el portal conectado

Estado: implementado y verificado en pruebas aisladas (migración v050 y navegador con datos ficticios). No aplicado en producción ni validado por el equipo del despacho. Corresponde al [paso 34](ACEPTACION_PILOTO.md) del piloto. No valida fechas ni desarrolla reglas de cómputo.

## Alcance

El programa local de escritorio ya permitía rectificar y quitar la revisión anterior. En el portal conectado, esta primera versión se circunscribe a propuestas manuales abiertas con una notificación enlazada. Los términos cerrados, los que provienen de un cálculo aprobado y los registros heredados quedan fuera de esa primera versión.

El titular activo del expediente podrá registrar una rectificación justificada de la fecha base, el vencimiento propuesto o ambos. No podrá cambiar desde este formulario la notificación, su soporte, el expediente ni el origen del término. Si el origen era equivocado, conservar el registro e indicar que requiere un tratamiento separado; no reutilizar esta acción.

## Condiciones de cierre

- Presentar ante el titular la fecha base y el vencimiento anterior y propuesto, por separado. Exigir justificación y confirmar que el vencimiento propuesto no antecede a la fecha base. No presentar el cambio como un cálculo ni como revisión jurídica.
- Guardar la rectificación en una sola operación de base de datos que compruebe la versión esperada, el expediente y su titular actual. Conservar las fechas, el origen, el autor, la justificación y la revisión anterior en un historial de solo adición. El término vigente queda pendiente de revisión, sin heredar el estado aprobado. El historial no amplía los permisos de lectura del término.
- La revisión y el cierre deben identificar la versión de fechas que se muestra al abogado, no solo el término. Una solicitud vieja no puede aprobar fechas distintas. Probar guardado simultáneo, doble clic y pérdida de la respuesta: el mismo intento no crea dos versiones.
- El tablero y la agenda deben conciliar un solo término vigente y nunca mostrar como vigente la fecha anterior. Si deja de aparecer en una categoría por cambiar la fecha, el historial debe seguir consultable en el expediente. Diferenciar visualmente un vencimiento propuesto de uno revisado.
- Con datos ficticios: confirmar que la secretaría y el auxiliar autorizados pueden leer lo que corresponde a su rol pero no rectificar ni revisar; el abogado no asignado y la otra firma no ven el registro ni su historial; el titular no puede rectificar uno cerrado ni un término de origen calculado. Tras restaurar, comprobar la notificación, el soporte íntegro, ambas fechas históricas y la revisión de la versión vigente.
