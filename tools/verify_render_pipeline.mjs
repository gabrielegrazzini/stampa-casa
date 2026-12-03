import {createCanvas,loadImage,DOMMatrix,ImageData,Path2D} from '@napi-rs/canvas';
import {writeFile,mkdir} from 'node:fs/promises';import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
Object.assign(globalThis,{DOMMatrix,ImageData,Path2D});
globalThis.document={createElement:()=>createCanvas(1,1)};
globalThis.createImageBitmap=async blob=>{const image=await loadImage(Buffer.from(await blob.arrayBuffer()));image.close=()=>{};return image;};
const {openDocument,documentStrips,previewDocument}=await import('../docs/lib/document.mjs');
const {PAGE,rgbaToGray,fileHeader,encodePage}=await import('../docs/lib/urf.mjs');
const output=new URL('../evidence/',import.meta.url);await mkdir(output,{recursive:true});
function makePDF(){
 const stream='0.12 0.2 0.3 rg 45 665 505 110 re f\n1 1 1 rg BT /F1 24 Tf 65 730 Td (STAMPA CASA) Tj 0 -35 Td /F1 14 Tf (PDF - ESP32 - INVIO A BLOCCHI) Tj ET\n0 0 0 rg BT /F1 12 Tf 50 600 Td (Pagina generata per verificare la stampa dal browser.) Tj ET\n0.1 0.5 0.8 rg 50 350 220 160 re f\n0.65 g 310 350 220 160 re f\n';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
 '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.276 841.89] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
 `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 let pdf='%PDF-1.4\n';const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
 const start=pdf.length;pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
 for(const n of offsets.slice(1))pdf+=`${String(n).padStart(10,'0')} 00000 n \n`;
 pdf+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;return Buffer.from(pdf);
}
const pdf=makePDF();await writeFile(new URL('sample.pdf',output),pdf);
const image=createCanvas(800,600),ic=image.getContext('2d');
ic.fillStyle='white';ic.fillRect(0,0,800,600);const gradient=ic.createLinearGradient(0,0,800,600);gradient.addColorStop(0,'#1a5d9c');gradient.addColorStop(1,'#e59255');ic.fillStyle=gradient;ic.fillRect(25,25,750,550);ic.fillStyle='#fff';ic.font='bold 54px sans-serif';ic.fillText('STAMPA CASA',95,285);
const png=await image.encode('png');await writeFile(new URL('sample.png',output),png);
const encoded=[],hashes=[];
for(const [data,name,type] of [[pdf,'sample.pdf','application/pdf'],[png,'sample.png','image/png']]){
 const doc=await openDocument(new File([data],name,{type}));
 const preview=createCanvas(1,1);await previewDocument(doc,1,preview);await writeFile(new URL(name+'.preview.png',output),await preview.encode('png'));
 const reference=createCanvas(PAGE.width,PAGE.height);await doc.draw(reference.getContext('2d'),1,PAGE.width,PAGE.height);
 const ref=rgbaToGray(reference.getContext('2d').getImageData(0,0,PAGE.width,PAGE.height).data);
 const expected=createHash('sha256').update(ref).digest('hex');
 let offset=0;
 async function* checkedStrips(){for await(const strip of documentStrips(doc,1)){
   assert.deepEqual(strip,ref.subarray(offset,offset+strip.length),`${name}: stripe differs from full-page reference at byte ${offset}`);
   offset+=strip.length;yield strip;
 }}
 const blob=await encodePage(checkedStrips());assert.equal(offset,ref.length);
 encoded.push(blob);hashes.push(expected);await doc.destroy();console.log(`${name}: preview and all stripe pixels match; URF ${blob.size} bytes.`);
}
await writeFile(new URL('document-pdf.urf',output),Buffer.from(await new Blob([fileHeader(1),encoded[0]]).arrayBuffer()));
await writeFile(new URL('documents-both.urf',output),Buffer.from(await new Blob([fileHeader(2),...encoded]).arrayBuffer()));
await writeFile(new URL('render-expected.json',output),JSON.stringify({width:PAGE.width,height:PAGE.height,hashes},null,2));
