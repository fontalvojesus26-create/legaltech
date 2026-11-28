function checkReading(signal){
 if(signal?.aborted)throw Error('Lectura cancelada');
}

function waitForReading(task,signal){
 if(!signal)return task;
 return new Promise((resolve,reject)=>{
  const stop=()=>reject(Error('Lectura cancelada'));
  signal.addEventListener('abort',stop,{once:true});
  if(signal.aborted)stop();
  task.then(resolve,reject).finally(()=>signal.removeEventListener('abort',stop));
 });
}

export function pendingPdfBatches(totalPages,ranges){
 const covered=new Set();
 for(const {first_page:first,last_page:last,total_pages:total} of ranges){
  if(total!==totalPages||![first,last].every(Number.isInteger)||first<1||last<first||last>total||last-first>=10)continue;
  for(let n=first;n<=last;n++)covered.add(n);
 }
 const batches=[];
 for(let n=1;n<=totalPages;n++){
  if(covered.has(n))continue;
  const last=batches.at(-1);
  if(last&&n===last.lastPage+1&&n-last.firstPage<10)last.lastPage=n;
  else batches.push({firstPage:n,lastPage:n});
 }
 return {batches,existingPages:covered.size};
}

async function withPdf(blob,{forceOCR=false,onProgress=()=>{},signal}={},read){
 if(blob.type!=='application/pdf')throw Error('La lectura por páginas requiere un PDF');
 checkReading(signal);
 const pdfjs=await import('/vendor/pdf/pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdf/pdf.worker.min.mjs';
 const bytes=new Uint8Array(await blob.arrayBuffer());
 checkReading(signal);
 const loading=pdfjs.getDocument({data:bytes,isEvalSupported:false,standardFontDataUrl:'/vendor/pdf/standard_fonts/',wasmUrl:'/vendor/pdf/wasm/',disableFontFace:true});
 const wait=task=>waitForReading(task,signal);
 let worker,activePage;
 async function getWorker(){
  if(worker)return worker;
  onProgress('Preparando OCR local en español');
  const {default:Tesseract}=await import('/vendor/ocr/tesseract.esm.min.js');
  checkReading(signal);
  return wait(Tesseract.createWorker('spa',1,{
   workerPath:'/vendor/ocr/worker.min.js',corePath:'/vendor/ocr/core',langPath:'/vendor/ocr/lang',
   gzip:false,cacheMethod:'none',workerBlobURL:false,
   logger:m=>{if(!signal?.aborted&&m.status==='recognizing text')onProgress('OCR página '+activePage+' · '+Math.round(m.progress*100)+'%');}
  }).then(async created=>{
   if(signal?.aborted){await created.terminate();checkReading(signal);}
   worker=created;
   return worker;
  }));
 }
 try{
  const pdf=await wait(loading.promise);
  const readBatch=async({firstPage,lastPage})=>{
   let text='',ocr=0,hasText=false;
   for(let n=firstPage;n<=lastPage;n++){
    checkReading(signal);
    activePage=n;
    onProgress('Leyendo página '+n+' de '+pdf.numPages);
    const page=await wait(pdf.getPage(n));
    try{
     const content=await wait(page.getTextContent());
     let line=content.items.map(i=>i.str+(i.hasEOL?'\n':' ')).join('');
     if(forceOCR||line.trim().length<24){
      const recognizer=await getWorker();
      const base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(2,2200/Math.max(base.width,base.height))});
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      const render=page.render({canvasContext:canvas.getContext('2d'),viewport});
      try{
       await wait(render.promise);
       line=(await wait(recognizer.recognize(canvas))).data.text;
       ocr++;
      }finally{
       if(signal?.aborted)render.cancel();
       canvas.width=canvas.height=0;
      }
     }
     hasText ||= Boolean(line.trim());
     text+='\n\n[Página '+n+']\n'+line;
     if(text.length>500000)throw Error('Texto demasiado extenso. Procesa esta sección con un rango de páginas más corto.');
    }finally{page.cleanup();}
   }
   checkReading(signal);
   return hasText?{
    method:ocr?(ocr===lastPage-firstPage+1?'ocr_local':'mixto'):'texto_pdf',
    firstPage,lastPage,totalPages:pdf.numPages,text
   }:null;
  };
  return await read(pdf.numPages,readBatch);
 }finally{await Promise.allSettled([worker?.terminate(),loading.destroy()]);}
}

export async function extractDocumentText(blob,options={}){
 const {firstPage=1,lastPage=5,signal}=options;
 if(![firstPage,lastPage].every(Number.isInteger)||firstPage<1||lastPage<firstPage||lastPage-firstPage>=10)throw Error('Seleccione entre una y diez páginas por lote');
 checkReading(signal);
 if(blob.type==='text/plain'){
  const text=await blob.text();
  checkReading(signal);
  if(!text.trim())throw Error('Archivo sin texto');
  return {method:'texto_plano',firstPage:1,lastPage:1,totalPages:1,text:text.slice(0,500000)};
 }
 return withPdf(blob,options,async(total,readBatch)=>{
  if(firstPage>total)throw Error('La primera página supera el total del PDF');
  const result=await readBatch({firstPage,lastPage:Math.min(lastPage,total)});
  if(!result)throw Error('No se reconoció texto legible. Consulta el PDF original.');
  return result;
 });
}

export async function readMissingPdfPages(blob,{ranges,onBatch,onProgress,signal}){
 return withPdf(blob,{onProgress,signal},async(totalPages,readBatch)=>{
  const {batches,existingPages}=pendingPdfBatches(totalPages,ranges);
  let savedPages=0,unreadablePages=0;
  for(const batch of batches){
   const result=await readBatch(batch);
   const pages=batch.lastPage-batch.firstPage+1;
   if(!result){unreadablePages+=pages;continue;}
   checkReading(signal);
   await onBatch(result);
   savedPages+=pages;
   checkReading(signal);
  }
  return {totalPages,existingPages,savedPages,unreadablePages};
 });
}
