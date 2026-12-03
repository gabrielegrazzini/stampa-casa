export const DEFAULT_HOST='stampa-casa.local';
// Shared LAN routing configuration; not a password or public Internet endpoint.
export const LAN_FALLBACK='192.168.1.112';
export function bridgeOrigin(host=DEFAULT_HOST){
  host=host.trim().toLowerCase();
  if(host===DEFAULT_HOST)return `http://${host}`;
  const a=host.split('.');
  if(a.length!==4||a.some(n=>!/^\d{1,3}$/.test(n)||+n>255)||
    !(+a[0]===10||(+a[0]===192&&+a[1]===168)||(+a[0]===172&&+a[1]>=16&&+a[1]<=31)))throw new Error('Indirizzo locale non valido.');
  return `http://${host}`;
}
// A page opened on the ESP32 uses its own HTTP origin, avoiding HTTPS -> HTTP mixed content.
export function localPageHost(location){
  if(location?.protocol!=='http:')return null;
  try{bridgeOrigin(location.hostname);return location.hostname;}catch{return null;}
}
export class Bridge{
  constructor(host=DEFAULT_HOST){this.origin=bridgeOrigin(host);this.token=null;this.expires=0;}
  async call(path,{method='GET',headers={},body,signal,timeout=15000,auth=false}={}){
    const control=new AbortController(),timer=setTimeout(()=>control.abort(),timeout);
    const abort=()=>control.abort();signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)control.abort();
    try{
      const response=await fetch(this.origin+path,{method,headers:{...headers,...(auth?{Authorization:`Bearer ${this.token}`}:{})},
        body,signal:control.signal,referrerPolicy:'same-origin',mode:'cors',credentials:'omit',cache:'no-store',targetAddressSpace:'local'});
      const data=await response.json();
      if(!response.ok||!data.ok){const e=new Error(data.message||`Errore HTTP ${response.status}`);e.status=response.status;throw e;}
      return data;
    }catch(e){
      if(signal?.aborted)throw new DOMException('Invio annullato','AbortError');
      if(e.name==='AbortError')throw new Error('L’ESP32 non ha risposto in tempo.');
      if(e instanceof TypeError)throw new Error('ESP32 non raggiungibile. Controlla rete locale e permessi del browser.');
      throw e;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  async connect(){
    const health=await this.call('/health');
    if(health.device!=='stampa-casa'||health.mode!=='shared-lan')throw new Error('Aggiorna il firmware ESP32 alla modalità condivisa.');
    if(!this.token||Date.now()>this.expires){
      const session=await this.call('/session',{method:'POST'});
      this.token=session.token;this.expires=Date.now()+(session.expiresIn-60)*1000;
    }
    return health;
  }
  async print(blob,pages,{signal,onProgress=()=>{}}={}){
    if(!this.token||Date.now()>this.expires)await this.connect();
    let id;
    try{
      const job=await this.call('/jobs/start',{method:'POST',auth:true,signal,headers:{'X-Bytes':String(blob.size),'X-Pages':String(pages)}});
      id=job.id;
      if(!id||!Number.isInteger(job.chunkSize)||job.chunkSize<1||job.chunkSize>8192)throw new Error('Risposta ESP32 non valida.');
      for(let offset=0;offset<blob.size;offset+=job.chunkSize){
        signal?.throwIfAborted();
        const chunk=blob.slice(offset,offset+job.chunkSize);
        const ack=await this.call('/jobs/chunk',{method:'POST',auth:true,signal,body:chunk,
          headers:{'Content-Type':'application/octet-stream','X-Job-Id':id,'X-Offset':String(offset)},timeout:25000});
        if(ack.offset!==offset+chunk.size)throw new Error('Il ponte ha confermato un ordine di blocchi inatteso.');
        onProgress(ack.offset/blob.size);
      }
      signal?.throwIfAborted();
      return await this.call('/jobs/finish',{method:'POST',auth:true,signal,headers:{'X-Job-Id':id},timeout:35000});
    }catch(e){
      if(e.status===401){this.token=null;this.expires=0;}
      if(id)try{await this.call('/jobs/abort',{method:'POST',auth:true,headers:{'X-Job-Id':id},timeout:5000});}catch{}
      throw e;
    }
  }
}
