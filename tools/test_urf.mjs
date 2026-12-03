import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeRow,encodePage,fileHeader,parsePages,rgbaToGray} from '../docs/lib/urf.mjs';
function decodeRow(p,width){const a=[];let i=0;while(a.length<width){const n=p[i++];if(n<128){for(let j=0;j<=n;j++)a.push(p[i]);i++;}else if(n>128){for(let j=0;j<257-n;j++)a.push(p[i++]);}else throw Error('unexpected fill');}assert.equal(i,p.length);return a;}
test('RLE mixed runs, literals, 128-pixel boundaries and final singleton',()=>{
 for(const a of [[255],[1,2],Array(300).fill(0),Array.from({length:513},(_,i)=>(i*31)%251),[1,2,2,3,4,4,4,5]])assert.deepEqual(decodeRow(encodeRow(Uint8Array.from(a)),a.length),a);
});
test('repeated raster rows are bounded to 256 and preserve page dimensions',async()=>{
 async function* strips(){yield new Uint8Array(300*8).fill(255);}
 const data=new Uint8Array(await (await encodePage(strips(),{width:8,height:300,dpi:600})).arrayBuffer());
 assert.equal(new DataView(data.buffer).getUint32(16),300);assert.equal(data[32],255);assert.equal(data[35],43);
 assert.equal(fileHeader(2)[11],2);
});
test('incomplete and oversized raster are rejected before transmission',async()=>{
 async function* short(){yield new Uint8Array(8);}
 await assert.rejects(encodePage(short(),{width:8,height:2}),/incompleta/);
 await assert.rejects(encodePage(short(),{width:8,height:1,maxBytes:32}),/grande/);
});
test('page selection is explicit, deduplicated and limited',()=>{
 assert.deepEqual(parsePages('1-3, 2, 5',6),[1,2,3,5]);
 for(const v of ['0','5-2','8','1-11','x'])assert.throws(()=>parsePages(v,11===+v?11:7));
 assert.throws(()=>parsePages('',11),/10 pagine/);
});
test('transparent pixels are composed onto white',()=>{
 assert.deepEqual([...rgbaToGray(Uint8Array.of(0,0,0,0,0,0,0,255,255,255,255,255))],[255,0,255]);
});
