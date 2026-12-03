import {PAGE,rgbaToGray} from './urf.mjs';
let pdfLibrary;
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
async function pdfjs(){
  if(!pdfLibrary){pdfLibrary=await import('../vendor/pdfjs/pdf.mjs');
    pdfLibrary.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdfjs/pdf.worker.mjs',import.meta.url).href;}
  return pdfLibrary;
}
export async function openDocument(file){
  if(file.size>20*1024*1024)throw new Error('Il limite per file è 20 MB.');
  const signature=new Uint8Array(await file.slice(0,8).arrayBuffer());
  const isPDF=String.fromCharCode(...signature.slice(0,5))==='%PDF-';
  if(isPDF){
    const lib=await pdfjs();
    const loading=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
      cMapUrl:new URL('../vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,
      standardFontDataUrl:new URL('../vendor/pdfjs/standard_fonts/',import.meta.url).href,
      wasmUrl:new URL('../vendor/pdfjs/wasm/',import.meta.url).href});
    let pdf;try{pdf=await loading.promise;}catch(e){if(e.name==='PasswordException')throw new Error('I PDF protetti da password non sono ancora supportati.');throw new Error('Non riesco ad aprire questo PDF.');}
    return {kind:'pdf',pages:pdf.numPages,name:file.name,
      async draw(ctx,page,width,height,offsetY=0){
        const p=await pdf.getPage(page),base=p.getViewport({scale:1}),margin=width*PAGE.margin/PAGE.width;
        const scale=Math.min((width-2*margin)/base.width,(height-2*margin)/base.height),viewport=p.getViewport({scale});
        const x=(width-viewport.width)/2,y=(height-viewport.height)/2;
        ctx.fillStyle='white';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
        await p.render({canvasContext:ctx,viewport,transform:[1,0,0,1,x,y-offsetY],background:'rgb(255,255,255)'}).promise;
      },destroy:()=>loading.destroy()};
  }
  const isPNG=signature[0]===137&&signature[1]===80&&signature[2]===78&&signature[3]===71;
  const isJPEG=signature[0]===255&&signature[1]===216;
  const isWEBP=String.fromCharCode(...signature.slice(0,4))==='RIFF'&&/\.webp$/i.test(file.name);
  if(!isPNG&&!isJPEG&&!isWEBP)throw new Error('Scegli un PDF o un’immagine JPEG, PNG o WebP.');
  let image;try{image=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{throw new Error('Non riesco ad aprire questa immagine.');}
  if(image.width*image.height>25000000){image.close();throw new Error('L’immagine supera 25 megapixel: riducila prima di caricarla.');}
  return {kind:'image',pages:1,name:file.name,
    async draw(ctx,page,width,height,offsetY=0){
      const margin=width*PAGE.margin/PAGE.width,scale=Math.min((width-2*margin)/image.width,(height-2*margin)/image.height);
      const w=image.width*scale,h=image.height*scale;
      ctx.fillStyle='white';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      ctx.drawImage(image,(width-w)/2,(height-h)/2-offsetY,w,h);
    },destroy:()=>image.close()};
}
export async function previewDocument(doc,page,canvas){
  canvas.width=744;canvas.height=1052;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  await doc.draw(ctx,page,canvas.width,canvas.height);
  const data=ctx.getImageData(0,0,canvas.width,canvas.height),gray=rgbaToGray(data.data);
  for(let i=0;i<gray.length;i++)data.data[i*4]=data.data[i*4+1]=data.data[i*4+2]=gray[i];
  ctx.putImageData(data,0,0);
}
export async function* documentStrips(doc,page,signal){
  const canvas=document.createElement('canvas');canvas.width=PAGE.width;
  try{
    for(let y=0;y<PAGE.height;y+=128){
      signal?.throwIfAborted();canvas.height=Math.min(128,PAGE.height-y);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      await doc.draw(ctx,page,PAGE.width,PAGE.height,y);
      yield rgbaToGray(ctx.getImageData(0,0,canvas.width,canvas.height).data);
      await pause();
    }
  }finally{canvas.width=canvas.height=1;}
}
