'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../docs/app.js'), 'utf8');
const saved = {ip:'192.168.10.2', key:'0'.repeat(32)};
const settle = async () => { await new Promise(setImmediate); await new Promise(setImmediate); };
function app({config=saved, permission='granted', hash='', offline=false}={}) {
  const nodes = Object.fromEntries(['address','key','connect','save','print','setup','status',
    'connection-result','print-result','browser-info'].map(id => [id, {
      value:'', hidden:true, disabled:false, open:false, textContent:'', className:'', handlers:{},
      addEventListener(event, fn) { this.handlers[event] = fn; },
    }]));
  const store = new Map(config ? [['stampa-casa:prova-02',JSON.stringify(config)]] : []);
  const calls = [], timers = [], history = [], docEvents = {}, windowEvents = {};
  const network = {offline};
  const permissionStatus = {state:permission, addEventListener(event, fn) { this.onchange=fn; }};
  const sandbox = {
    document:{getElementById:id=>nodes[id], visibilityState:'visible',
      addEventListener:(event,fn)=>docEvents[event]=fn},
    window:{isSecureContext:true, addEventListener:(event,fn)=>windowEvents[event]=fn},
    navigator:{userAgent:'test',permissions:{query:async ({name})=>{
      assert.equal(name,'local-network');
      if (permission==='unknown') throw new TypeError('unsupported');
      return permissionStatus;
    }}},
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    location:{hash,pathname:'/stampa-casa/',search:''},
    history:{replaceState:(...args)=>history.push(args)},
    fetch:async (url,options)=>{
      calls.push({url,options});
      if (network.offline) throw new TypeError('offline');
      return {ok:true,json:async()=>url.endsWith('/health') ? {
        ok:true,device:'stampa-casa',version:'prova-02',ip:saved.ip,printer:'192.168.10.3',
      } : {ok:true,message:'accepted'}};
    },
    setTimeout,clearTimeout,setInterval:fn=>timers.push(fn),
    AbortController, URLSearchParams, Uint8Array, TypeError,
    crypto:{getRandomValues:a=>a.fill(1)},
  };
  vm.runInNewContext(source,sandbox);
  return {nodes,store,calls,timers,history,network,permissionStatus,docEvents,windowEvents};
}
test('already authorized browser reconnects on opening, without a click or print', async()=>{
  const a=app(); await settle();
  assert.equal(a.calls.length,1); assert.ok(a.calls[0].url.endsWith('/health'));
  assert.equal(a.nodes.status.textContent,'ESP32 pronto');
  assert.equal(a.nodes.print.disabled,false); assert.equal(a.nodes.connect.hidden,true);
  assert.equal(a.nodes.setup.open,false);
});
test('first permission needs one explicit click and does not fetch at load',async()=>{
  const a=app({permission:'prompt'}); await settle();
  assert.equal(a.calls.length,0); assert.equal(a.nodes.connect.hidden,false);
  a.permissionStatus.state='granted'; await a.nodes.connect.handlers.click(); await settle();
  assert.equal(a.calls.length,1); assert.equal(a.nodes.print.disabled,false);
});
test('denied permission cannot cause automatic network requests',async()=>{
  const a=app({permission:'denied'}); await settle(); a.timers[0](); await settle();
  assert.equal(a.calls.length,0); assert.equal(a.nodes.print.disabled,true);
  assert.match(a.nodes['connection-result'].textContent,/autorizzazioni/);
});
test('new browser shows initial configuration without guessing or scanning LAN addresses',async()=>{
  const a=app({config:null}); await settle();
  assert.equal(a.calls.length,0); assert.equal(a.nodes.setup.open,true);
});
test('private pairing fragment initializes this browser then disappears from the address',async()=>{
  const a=app({config:null,hash:`#ip=${saved.ip}&key=${saved.key}`}); await settle();
  assert.equal(a.calls.length,1); assert.equal(a.history[0][2],'/stampa-casa/');
  assert.equal(JSON.parse(a.store.get('stampa-casa:prova-02')).key,saved.key);
});
test('unrecognized permission API auto-reconnects only after previous success',async()=>{
  const first=app({permission:'unknown'}); await settle(); assert.equal(first.calls.length,0);
  const returning=app({permission:'unknown',config:{...saved,connected:true}}); await settle();
  assert.equal(returning.calls.length,1);
});
test('offline bridge is retried automatically without sending printable jobs',async()=>{
  const a=app({offline:true}); await settle(); assert.equal(a.nodes.print.disabled,true);
  a.network.offline=false; a.timers[0](); await settle();
  assert.equal(a.nodes.status.textContent,'ESP32 pronto');
  assert.equal(a.calls.length,2); assert.ok(a.calls.every(c=>c.url.endsWith('/health')));
});
test('permission granted from site settings resumes connection',async()=>{
  const a=app({permission:'denied'}); await settle();
  a.permissionStatus.state='granted'; a.permissionStatus.onchange(); await settle();
  assert.equal(a.calls.length,1); assert.equal(a.nodes.print.disabled,false);
});
test('editing configuration stops background reconnects until it is saved',async()=>{
  const a=app(); await settle(); a.nodes.address.value='192.168.10.4';
  a.nodes.address.handlers.input(); a.timers[0](); await settle();
  assert.equal(a.calls.length,1); assert.equal(a.nodes.print.disabled,true);
  a.nodes.save.handlers.click(); await settle();
  assert.equal(a.calls.length,2); assert.ok(a.calls[1].url.startsWith('http://192.168.10.4/'));
});
test('only an explicit print click sends a single printable request',async()=>{
  const a=app(); await settle();
  a.nodes.print.handlers.click(); a.nodes.print.handlers.click(); await settle();
  const prints=a.calls.filter(c=>c.url.endsWith('/test-print'));
  assert.equal(prints.length,1); assert.equal(prints[0].options.method,'POST');
  assert.equal(prints[0].options.headers.Authorization,`Bearer ${saved.key}`);
});
