import {test,afterEach} from 'node:test';import assert from 'node:assert/strict';
import {Bridge,bridgeOrigin,localPageHost} from '../docs/lib/bridge.mjs';
const original=globalThis.fetch;afterEach(()=>globalThis.fetch=original);
function mock({badAck=false,failChunk=false}={}){const calls=[];globalThis.fetch=async(url,o)=>{
 calls.push({url,o});let data={ok:true};
 if(url.endsWith('/health'))data={ok:true,device:'stampa-casa',mode:'shared-lan'};
 if(url.endsWith('/session'))data={ok:true,token:'session-for-test-only',expiresIn:1800};
 if(url.endsWith('/jobs/start'))data={ok:true,id:'job-for-test',chunkSize:8192};
 if(url.endsWith('/jobs/chunk')){if(failChunk)throw new TypeError('network');data={ok:true,offset:badAck?0:+o.headers['X-Offset']+o.body.size};}
 return {ok:true,json:async()=>data};};return calls;}
test('shared LAN connection needs no personal link or stored pairing code',async()=>{
 const calls=mock(),b=new Bridge();await b.connect();await b.connect();
 assert.equal(calls[0].url,'http://stampa-casa.local/health');assert.equal(calls.filter(c=>c.url.endsWith('/session')).length,1);
 assert.ok(!calls[1].o.headers.Authorization);
 assert.equal(calls[1].o.referrerPolicy,'same-origin');
});
test('only the known local name or a private IP is accepted',()=>{
 assert.equal(bridgeOrigin('192.168.10.2'),'http://192.168.10.2');
 for(const host of ['example.com','127.0.0.1','https://stampa-casa.local','192.168.1.1:8080','stampa-casa.local.evil'])assert.throws(()=>bridgeOrigin(host));
});
test('binary payload is sent in bounded ordered blocks then committed once',async()=>{
 const calls=mock(),b=new Bridge();await b.connect();await b.print(new Blob([new Uint8Array(20000)]),1);
 const chunks=calls.filter(c=>c.url.endsWith('/jobs/chunk'));
 assert.deepEqual(chunks.map(c=>+c.o.headers['X-Offset']),[0,8192,16384]);assert.ok(chunks.every(c=>c.o.body.size<=8192));
 assert.equal(calls.filter(c=>c.url.endsWith('/jobs/finish')).length,1);
});
test('a lost block response is not retried and releases the active job',async()=>{
 const calls=mock({failChunk:true}),b=new Bridge();await b.connect();
 await assert.rejects(b.print(new Blob([new Uint8Array(9000)]),1));
 assert.equal(calls.filter(c=>c.url.endsWith('/jobs/chunk')).length,1);
 assert.equal(calls.filter(c=>c.url.endsWith('/jobs/finish')).length,0);
 assert.equal(calls.filter(c=>c.url.endsWith('/jobs/abort')).length,1);
});
test('unexpected offsets are rejected instead of duplicating data',async()=>{
 const calls=mock({badAck:true}),b=new Bridge();await b.connect();await assert.rejects(b.print(new Blob([new Uint8Array(10)]),1),/ordine/);
 assert.ok(calls.some(c=>c.url.endsWith('/jobs/abort')));
});

test('local HTTP page uses the ESP32 origin without a public-to-local request',()=>{
 assert.equal(localPageHost({protocol:'http:',hostname:'192.168.10.2'}),'192.168.10.2');
 assert.equal(localPageHost({protocol:'http:',hostname:'stampa-casa.local'}),'stampa-casa.local');
 assert.equal(localPageHost({protocol:'https:',hostname:'gabrielegrazzini.github.io'}),null);
 assert.equal(localPageHost({protocol:'http:',hostname:'untrusted.example'}),null);
});
