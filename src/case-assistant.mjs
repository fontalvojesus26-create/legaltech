export const assistantModes={resumen:'Resumen de registros',pendientes:'Pendientes',actuaciones:'Actuaciones recientes',documentos:'Texto de documentos y citas',decision:'Fichas de decisión',buscar:'Buscar en todo el expediente'};
export const evidenceKinds={expediente:'Expediente',documento:'Archivo registrado',texto:'Texto de una versión',texto_importado:'Texto importado',actuacion:'Actuación',termino:'Término registrado',tarea:'Tarea',faltante:'Documento pendiente',ficha:'Ficha de decisión',cita:'Cita vinculada'};
export function evidenceStateLabel(state){return({texto_pdf:'Texto de PDF',ocr_local:'Lectura OCR',mixto:'Texto y OCR',texto_plano:'Texto plano',texto_importado:'Texto importado',pendiente:'Pendiente',en_curso:'En curso',completada:'Completada',cancelada:'Cancelada',cumplido:'Cumplido',recibido:'Recibido',no_disponible:'No disponible según constancia',cita:'Cita vinculada',ficha:'Ficha de decisión',con_texto:'Texto disponible',sin_texto:'Sin lectura',activo:'Activo',cerrado:'Cerrado'})[state]||String(state||'Registro').replaceAll('_',' ');}
const normalize=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const filler=new Set('a al algo alguna algun algunos ante acerca con cual cuales como de del dice dicen documento documentos donde el en es esta este esto expediente falta faltan faltante faltantes fue ha hay la las lo los me mi mostrar muestra necesito o para pendientes pendiente por proceso que quien quienes quiero saber se sentencia sentencias sin sobre su sus texto tengo tiene todos ultima ultimas ultimo ultimos un una unos ver y ya caso buscar busca encuentra localiza fuente fuentes evidencia revisar revision hacer resumen decision decidio decidieron resolvio actuaciones actuacion terminos termino vencimientos vencimiento compromisos compromiso registrado registrada registrados registradas registro registros muestrame'.split(' '));
export function prepareAssistantQuestion(question='',selectedMode='auto'){
 if(typeof question!=='string'||question.trim().length>300||selectedMode!=='auto'&&!Object.hasOwn(assistantModes,selectedMode))throw Error('Consulta del asistente inválida');
 const original=question.trim(),normalized=normalize(original);let mode=selectedMode;
 if(mode==='auto'){
  if(!original||/\b(resumen|panorama)\b/.test(normalized))mode='resumen';
  else if(/\b(pendientes?|faltantes?|falta|faltan|hacer|vencimientos?|compromisos?)\b/.test(normalized))mode='pendientes';
  else if(/\b(actuaciones?|ultima actuacion|ultimo movimiento)\b/.test(normalized))mode='actuaciones';
  else if(/\b(decidio|decidieron|resolvio|decision|fallo)\b/.test(normalized))mode='decision';
  else if(/\b(documentos?|sentencias?|texto|dice|dicen|citas?)\b/.test(normalized))mode='documentos';
  else mode='buscar';
 }
 // Guided retrieval, never an inferred legal conclusion. The interpreted filter is shown.
 let query=original?original.replace(/[¿?¡!;,.:]/g,' ').split(/\s+/).filter(w=>w&&!filler.has(normalize(w))).join(' ').slice(0,300):'';
 if(mode==='buscar'&&original&&!query)query=original;
 return {mode,query,question:original};
}
export function evidenceReviewLabel(row){
 const prefix=(row.metadata?.match_status&&row.metadata.match_status!=='radicado_coincide'?'Identidad pendiente de cotejo · ':'')+(row.metadata?.storage_status&&row.metadata.storage_status!=='disponible'?'Original pendiente de disponibilidad · ':'');
 if(row.review_state==='desactualizado')return prefix+'Revisión desactualizada: requiere nuevo cotejo';
 if(row.kind==='texto'||row.kind==='texto_importado')return prefix+(['ocr_local','mixto'].includes(row.state)?'OCR pendiente de cotejo con el original':'Texto guardado pendiente de cotejo con el original');
 if(row.review_state==='revisado')return prefix+'Revisión registrada en el sistema';
 if(row.review_state==='pendiente')return prefix+'Pendiente de revisión';
 return prefix+'Registro del equipo; no acredita actividad externa';
}
export function assistantIntro(packet){
 if(!packet?.rows?.length)return 'No encontré evidencia visible que coincida con esta consulta. Esto no demuestra que el hecho o documento no exista. Ajusta las palabras o incorpora el documento y su texto.';
 if(packet.mode==='decision')return 'Estas son las fichas de decisión registradas. Coteja su revisión y el documento original antes de utilizarlas.';
 if(packet.mode==='pendientes')return 'Estos son los pendientes registrados y visibles. Las fechas de tareas son compromisos internos; los términos requieren revisión jurídica.';
 if(packet.mode==='actuaciones')return 'Estas son las actuaciones registradas, ordenadas de más reciente a más antigua. El listado no acredita que el juzgado no tenga otras actuaciones.';
 return 'Encontré los siguientes registros y fragmentos autorizados. Son evidencia para revisar; no constituyen una conclusión jurídica automática.';
}
export function assistantCopyText({caseTitle,question,packet}){
 const rows=packet.rows.slice(0,20),start=packet.page*20;
 return [`777 Legaltech · Consulta del expediente`,`Expediente: ${caseTitle}`,`Consulta: ${question||assistantModes[packet.mode]}`,`Filtro: ${assistantModes[packet.mode]} · Palabras: ${packet.query||'(sin palabras adicionales)'}`,`Consulta realizada: ${packet.generated_at}`,assistantIntro(packet),...rows.map((r,i)=>`[F${start+i+1}] ${evidenceKinds[r.kind]||r.kind} · ${r.title}\n${r.locator}\nEstado: ${evidenceStateLabel(r.state)} · ${evidenceReviewLabel(r)}\n${r.excerpt}\nRegistro: ${r.source_id}${r.metadata?.sha256?' · SHA-256: '+r.metadata.sha256:''}`),`Alcance: ${packet.total_matches} coincidencias visibles; esta copia contiene ${rows.length} de la página ${packet.page+1}.`,`Los fragmentos pueden estar recortados; ⟦ ⟧ señala coincidencias. Consulta la fuente completa. La ausencia de coincidencias no acredita ausencia de hechos. Revisión jurídica humana pendiente.`].join('\n\n');
}
