// Development only: sends one generated PDF test page, exactly once.
import {readFile} from 'node:fs/promises';import {Bridge} from '../docs/lib/bridge.mjs';
if(process.argv.length!==3)throw new Error('Uso: node tools/print_generated_sample.mjs IP_ESP32');
const original=globalThis.fetch;
globalThis.fetch=(url,options={})=>original(url,{...options,headers:{...options.headers,Origin:'https://gabrielegrazzini.github.io'}});
const b=new Bridge(process.argv[2]);await b.connect();
const bytes=await readFile(new URL('../evidence/document-pdf.urf',import.meta.url));let blocks=0;
const result=await b.print(new Blob([bytes],{type:'image/urf'}),1,{onProgress:()=>blocks++});
console.log(JSON.stringify({bytes:bytes.length,blocks,...result}));
