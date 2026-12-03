import {Bridge,DEFAULT_HOST,LAN_FALLBACK,localPageHost} from './lib/bridge.mjs?v=ios-local-04';
import {PAGE,MAX_BYTES,fileHeader,encodePage,parsePages} from './lib/urf.mjs';
import {openDocument,previewDocument,documentStrips} from './lib/document.mjs';
const $=id=>document.getElementById(id);
let bridge,online=false,busy=false,connecting=false,doc=null,currentPage=1,loadNumber=0,controller=null,previewBusy=false;
let permission='unknown',permissionStatus=null;
const prefsKey='stampa-casa:shared';
const localHost=localPageHost(window.location);
let host=localHost||DEFAULT_HOST,hadConnected=false;
try{const p=JSON.parse(localStorage.getItem(prefsKey)||'{}');host=localHost||p.host||DEFAULT_HOST;hadConnected=p.connected===true;
  localStorage.removeItem('stampa-casa:prova-02');}catch{}
try{bridge=new Bridge(host);}catch{host=DEFAULT_HOST;bridge=new Bridge();}
$('address').value=host;
const localLink=$('local-site');
if(localLink){localLink.href=`http://${LAN_FALLBACK}/`;localLink.hidden=!!localHost;}
// Retire previous personal links; no token or pairing code is read or needed.
if(location.hash)history.replaceState(null,'',location.pathname+location.search);
function remember(){try{localStorage.setItem(prefsKey,JSON.stringify({host,connected:hadConnected}));}catch{}}
function state(text,kind=''){$('status').textContent=text;$('status').className=kind;}
function note(text,kind=''){$('connection-result').textContent=text;$('connection-result').className=`message ${kind}`;}
function controls(){
  $('file').disabled=busy;$('print').disabled=busy||!online||!doc;
  $('test').disabled=busy||!online;$('connect').disabled=busy||connecting;
  $('cancel').hidden=!controller;$('pages').disabled=busy;
  $('previous').disabled=busy||previewBusy||!doc||currentPage<=1;$('next').disabled=busy||previewBusy||!doc||currentPage>=doc.pages;
  $('save').disabled=busy||connecting;$('address').disabled=busy||connecting;
}
async function readPermission(){
  if(localHost)return permission='granted';
  if(permissionStatus)return permission=permissionStatus.state;
  try{permissionStatus=await navigator.permissions.query({name:'local-network'});permission=permissionStatus.state;}
  catch{permission='unknown';}return permission;
}
function needsPermission(){
  $('connect').hidden=false;
  if(permission==='denied'){
    state('Accesso da consentire','warning');note('Consenti la rete locale nelle autorizzazioni di questo sito in Chrome, poi riprova.');
    $('connect').textContent='Riprova';
  }else{state('Primo accesso','warning');note('Consenti una volta a questo browser di raggiungere la stampante sulla rete di casa.');$('connect').textContent='Consenti accesso alla rete locale';}
}
async function connect(){
  if(busy||connecting)return;connecting=true;$('connect').hidden=true;controls();state('Cerco la stampante…');
  try{
    try{await bridge.connect();}
    catch(e){
      if(host!==DEFAULT_HOST)throw e;
      bridge=new Bridge(LAN_FALLBACK);await bridge.connect();
    }
    online=true;hadConnected=true;remember();state('ESP32 pronto','ok');
    note(localHost?'Collegamento diretto all’ESP32 sulla rete di casa. Nessun codice da inserire.':'Chi è sulla rete di casa può stampare da questo sito. Nessun codice da inserire.');
    await readPermission();await updateToner();
  }catch(e){online=false;await readPermission();if(permission==='denied')needsPermission();
    else{state('In attesa della stampante','warning');note(e.message,'error');$('connect').textContent='Riprova';$('connect').hidden=false;}}
  finally{connecting=false;controls();}
}
async function updateToner(){
  if(!online||busy)return;
  try{
    const data=await bridge.call('/toner',{timeout:10000});
    const known=Number.isInteger(data.percent)&&data.percent>=0&&data.percent<=100;
    const gauge=$('toner-gauge');gauge.classList.toggle('unknown',!known);
    if(known){
      gauge.style.setProperty('--level',`${data.percent}%`);gauge.setAttribute('aria-valuenow',String(data.percent));
      $('toner-value').textContent=`${data.percent}%`;
      $('toner-description').textContent=data.stale?'Ultimo dato disponibile · stima HP':'Stima approssimativa comunicata dalla HP';
    }else{gauge.removeAttribute('aria-valuenow');$('toner-value').textContent='—';$('toner-description').textContent='La HP non comunica un livello leggibile.';}
  }catch{$('toner-description').textContent='Livello toner momentaneamente non disponibile.';}
}
async function showPreview(){
  if(!doc||previewBusy)return;previewBusy=true;const version=loadNumber;
  $('page-label').textContent=`Pagina ${currentPage} di ${doc.pages}`;controls();
  try{await previewDocument(doc,currentPage,$('preview'));if(version!==loadNumber)return;}
  catch{$('file-message').textContent='Anteprima non disponibile per questa pagina.';}
  finally{previewBusy=false;controls();}
}
async function load(file){
  if(!file||busy)return;
  const version=++loadNumber;busy=true;controls();$('file-message').className='message';$('file-message').textContent='Apro il file nel browser…';
  const old=doc;doc=null;if(old)await old.destroy();
  try{
    const opened=await openDocument(file);if(version!==loadNumber){await opened.destroy();return;}
    doc=opened;currentPage=1;$('preview-area').hidden=false;$('empty-preview').hidden=true;
    $('file-name').textContent=file.name;$('file-meta').textContent=`${(file.size/1024/1024).toFixed(2)} MB · ${doc.pages} ${doc.pages===1?'pagina':'pagine'}`;
    $('pages').value=doc.pages>10?'1-10':doc.pages===1?'1':`1-${doc.pages}`;
    $('file-message').textContent=doc.pages>10?'Selezionate le prime 10 pagine. Puoi cambiare l’intervallo.':'Anteprima in scala di grigi su A4. Il file rimane nel browser.';
    await showPreview();
  }catch(e){$('file-message').textContent=e.message;$('file-message').className='message error';$('preview-area').hidden=true;$('empty-preview').hidden=false;}
  finally{busy=false;controls();}
}
function progress(value,text){$('progress-area').hidden=false;$('progress').value=value;$('progress-text').textContent=text;}
async function printDocument(){
  if(!doc||busy||!online)return;
  let pages;try{pages=parsePages($('pages').value,doc.pages);}catch(e){$('print-result').textContent=e.message;return;}
  busy=true;controller=new AbortController();controls();$('print-result').textContent='';
  const signal=controller.signal;
  try{
    const parts=[fileHeader(pages.length)];let bytes=12;
    for(let i=0;i<pages.length;i++){
      signal.throwIfAborted();
      const page=await encodePage(documentStrips(doc,pages[i],signal),{signal,maxBytes:MAX_BYTES-bytes,
        onProgress:f=>progress(Math.round(50*(i+f)/pages.length),`Preparo pagina ${i+1} di ${pages.length}…`)});
      parts.push(page);bytes+=page.size;
    }
    signal.throwIfAborted();
    const blob=new Blob(parts,{type:'image/urf'});
    progress(50,'Invio il documento alla stampante…');
    const result=await bridge.print(blob,pages.length,{signal,onProgress:f=>progress(50+Math.round(f*45),'Trasferimento a blocchi…')});
    progress(100,'Documento accettato dalla HP');$('print-result').textContent=result.message;$('print-result').className='message ok';
  }catch(e){
    $('print-result').textContent=e.name==='AbortError'?'Invio interrotto. Controlla eventuali pagine già ricevute dalla HP.':`${e.message} Controlla la HP prima di riprovare.`;
    $('print-result').className='message error';
  }finally{busy=false;controller=null;controls();void updateToner();}
}
$('file').addEventListener('change',()=>void load($('file').files[0]));
$('dropzone').addEventListener('dragover',e=>{e.preventDefault();$('dropzone').classList.add('dragging');});
$('dropzone').addEventListener('dragleave',()=>$('dropzone').classList.remove('dragging'));
$('dropzone').addEventListener('drop',e=>{e.preventDefault();$('dropzone').classList.remove('dragging');void load(e.dataTransfer.files[0]);});
$('previous').addEventListener('click',()=>{if(!previewBusy&&currentPage>1){currentPage--;void showPreview();}});
$('next').addEventListener('click',()=>{if(!previewBusy&&doc&&currentPage<doc.pages){currentPage++;void showPreview();}});
$('print').addEventListener('click',()=>void printDocument());
$('cancel').addEventListener('click',()=>controller?.abort());
$('connect').addEventListener('click',()=>void connect());
$('refresh-toner').addEventListener('click',()=>void updateToner());
$('save').addEventListener('click',()=>{
  try{const b=new Bridge($('address').value);host=$('address').value.trim();bridge=b;online=false;remember();void connect();}
  catch(e){note(e.message,'error');}
});
$('test').addEventListener('click',async()=>{
  if(busy||!online)return;busy=true;controls();
  try{const data=await bridge.call('/test-print',{method:'POST',auth:true,timeout:65000});$('print-result').textContent=data.message;}
  catch(e){$('print-result').textContent=e.message;}
  finally{busy=false;controls();}
});
function reconnect(){if(!busy&&!connecting&&document.visibilityState==='visible'&&(permission==='granted'||(permission==='unknown'&&hadConnected)))void connect();}
document.addEventListener('visibilitychange',reconnect);window.addEventListener('focus',reconnect);setInterval(reconnect,30000);
async function start(){
  controls();await readPermission();
  if(permissionStatus?.addEventListener)permissionStatus.addEventListener('change',()=>{
    permission=permissionStatus.state;if(permission==='granted')reconnect();else{online=false;needsPermission();controls();}
  });
  if(localHost||permission==='granted'||(permission==='unknown'&&hadConnected))await connect();else needsPermission();
}
void start();
