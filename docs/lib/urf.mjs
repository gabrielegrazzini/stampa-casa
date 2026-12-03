export const PAGE={width:4960,height:7016,dpi:600,margin:118};
export const MAX_BYTES=100*1024*1024;
export function fileHeader(pages){
  if(!Number.isInteger(pages)||pages<1||pages>10)throw new Error('Seleziona da 1 a 10 pagine.');
  const a=new Uint8Array(12);a.set([85,78,73,82,65,83,84,0]);new DataView(a.buffer).setUint32(8,pages);return a;
}
export function pageHeader(width=PAGE.width,height=PAGE.height,dpi=PAGE.dpi){
  const a=new Uint8Array(32);a.set([8,0,1,4]);const v=new DataView(a.buffer);
  v.setUint32(12,width);v.setUint32(16,height);v.setUint32(20,dpi);return a;
}
export function encodeRow(row){
  const out=new Uint8Array(row.length*2+2);let n=0,x=0;
  const runAt=i=>{let count=1;while(count<128&&i+count<row.length&&row[i+count]===row[i])count++;return count;};
  while(x<row.length){
    const run=runAt(x);
    if(run>1){out[n++]=run-1;out[n++]=row[x];x+=run;continue;}
    const start=x++;
    while(x<row.length&&x-start<128&&runAt(x)<2)x++;
    const count=x-start;
    if(count===1){out[n++]=0;out[n++]=row[start];}
    else{out[n++]=257-count;out.set(row.subarray(start,x),n);n+=count;}
  }
  return out.slice(0,n);
}
const same=(a,b)=>{if(!a||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;};
export async function encodePage(strips,{width=PAGE.width,height=PAGE.height,dpi=PAGE.dpi,signal,onProgress=()=>{},maxBytes=MAX_BYTES}={}){
  const parts=[pageHeader(width,height,dpi)];let bytes=32,previous=null,repeats=0,rows=0;
  function flush(){if(!previous)return;const encoded=encodeRow(previous);bytes+=1+encoded.length;
    if(bytes>maxBytes)throw new Error('Documento raster troppo grande: seleziona meno pagine.');
    parts.push(Uint8Array.of(repeats-1),encoded);}
  for await(const strip of strips){
    signal?.throwIfAborted();
    if(!(strip instanceof Uint8Array)||strip.length%width)throw new Error('Fascia raster non valida.');
    for(let offset=0;offset<strip.length;offset+=width){
      const row=strip.subarray(offset,offset+width);
      if(repeats<256&&same(previous,row))repeats++;
      else{flush();previous=row.slice();repeats=1;}
      if(++rows>height)throw new Error('Troppe righe raster.');
    }
    onProgress(rows/height);
  }
  if(rows!==height)throw new Error('Pagina raster incompleta.');flush();
  return new Blob(parts,{type:'image/urf'});
}
export function rgbaToGray(rgba){
  const gray=new Uint8Array(rgba.length/4);
  for(let i=0,j=0;i<gray.length;i++,j+=4){
    const a=rgba[j+3]/255;
    gray[i]=Math.round((0.2126*rgba[j]+0.7152*rgba[j+1]+0.0722*rgba[j+2])*a+255*(1-a));
  }
  return gray;
}
export function parsePages(value,total){
  const result=new Set();
  for(const item of (value.trim()||`1-${total}`).split(',')){
    const match=/^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(item);
    if(!match)throw new Error('Pagine non valide. Esempio: 1-3, 5.');
    const a=+match[1],b=+(match[2]||match[1]);
    if(a<1||b<a||b>total)throw new Error(`Le pagine devono essere comprese tra 1 e ${total}.`);
    for(let n=a;n<=b;n++){result.add(n);if(result.size>10)throw new Error('Puoi stampare al massimo 10 pagine per invio.');}
  }
  return [...result].sort((a,b)=>a-b);
}
