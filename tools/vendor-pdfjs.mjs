import {cp,mkdir,copyFile} from 'node:fs/promises';
const base=new URL('../node_modules/pdfjs-dist/',import.meta.url),out=new URL('../docs/vendor/pdfjs/',import.meta.url);
await mkdir(out,{recursive:true});
for(const name of ['pdf.mjs','pdf.worker.mjs'])await copyFile(new URL('legacy/build/'+name,base),new URL(name,out));
for(const name of ['cmaps','standard_fonts','wasm'])await cp(new URL(name,base),new URL(name,out),{recursive:true});
await copyFile(new URL('LICENSE',base),new URL('LICENSE',out));
console.log('PDF.js 6.5.438 assets copied with Apache-2.0 license.');
