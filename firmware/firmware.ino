#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <esp_system.h>
#include "test_job.h"
#include "local_ui.h"

WebServer server(80);
Preferences prefs;
bool ready = false;
const char* ALLOWED_ORIGIN = "https://gabrielegrazzini.github.io";
const char* PRINTER_HOST = "192.168.1.46";
const char* LOCAL_NAME = "stampa-casa";
const uint32_t MAX_JOB = 100UL * 1024 * 1024;
const uint32_t MAX_CHUNK = 8192;
#include "legacy_test.h"

String randomId() {
  char s[33];
  snprintf(s,sizeof(s),"%08lx%08lx%08lx%08lx",(unsigned long)esp_random(),(unsigned long)esp_random(),(unsigned long)esp_random(),(unsigned long)esp_random());
  return String(s);
}
bool allowed(bool require=true) {
  String origin=server.header("Origin");
  return (!require && origin.isEmpty()) || origin == ALLOWED_ORIGIN ||
    origin == String("http://")+WiFi.localIP().toString() || origin == "http://stampa-casa.local";
}
void reply(int code, const String& json) {
  server.sendHeader("Cache-Control","no-store");
  server.sendHeader("Vary","Origin");
  if (allowed()) {
    server.sendHeader("Access-Control-Allow-Origin",server.header("Origin"));
    server.sendHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");
    server.sendHeader("Access-Control-Allow-Headers","Authorization, Content-Type, X-Request-Id, X-Job-Id, X-Offset, X-Bytes, X-Pages");
  }
  server.send(code,"application/json",json);
}
void error(int code,const char* text) { reply(code,String("{\"ok\":false,\"message\":\"")+text+"\"}"); }
bool originOK(bool require=true) {
  if (allowed(require)) return true;
  error(403,"Origine non autorizzata"); return false;
}
struct Session { String token; IPAddress ip; uint32_t touched=0; } sessions[6];
int sessionIndex() {
  if (!allowed()) return -1;
  String token=server.header("Authorization");
  for(int i=0;i<6;i++) if (token == "Bearer "+sessions[i].token && sessions[i].token.length()==32 &&
    sessions[i].ip == server.client().remoteIP() && millis()-sessions[i].touched < 1800000UL) {
    sessions[i].touched=millis(); return i;
  }
  return -1;
}
bool authorized() {
  if (!originOK()) return false;
  if (sessionIndex()<0) { error(401,"Sessione scaduta: ricollega il sito"); return false; }
  return true;
}
bool numberHeader(const char* name,uint32_t& result) {
  String v=server.header(name); if(v.isEmpty() || v.length()>9) return false;
  uint64_t n=0; for(size_t i=0;i<v.length();i++) { if(v[i]<'0'||v[i]>'9') return false; n=n*10+v[i]-'0'; }
  if(n>UINT32_MAX) return false; result=(uint32_t)n; return true;
}
void addAttr(String& out,uint8_t tag,const char* name,const String& value) {
  out+=(char)tag; size_t n=strlen(name),v=value.length();
  out+=(char)(n>>8);out+=(char)n;out+=name;out+=(char)(v>>8);out+=(char)v;out+=value;
}
String ippPrefix(uint16_t operation,uint32_t requestId) {
  const uint8_t header[]={1,1,(uint8_t)(operation>>8),(uint8_t)operation,(uint8_t)(requestId>>24),(uint8_t)(requestId>>16),(uint8_t)(requestId>>8),(uint8_t)requestId,1};
  String out((const char*)header,sizeof(header));
  addAttr(out,0x47,"attributes-charset","utf-8");addAttr(out,0x48,"attributes-natural-language","en");
  addAttr(out,0x45,"printer-uri",String("ipp://")+PRINTER_HOST+":631/ipp/print");
  addAttr(out,0x42,"requesting-user-name","esp32");
  return out;
}
struct PrintJob {
  bool active=false, validated=false;
  String id, owner;
  uint32_t total=0,sent=0,pages=0,touched=0,requestId=0;
  uint8_t prefix[44]; size_t prefixSize=0;
  WiFiClient tcp;
} job;
String finishedId,finishedOwner,finishedResult;
int finishedCode=0;
void stopJob() { job.tcp.stop();job.active=false; }
bool writeAll(const uint8_t* data,size_t n) {
  size_t offset=0; uint32_t started=millis();
  while(offset<n && job.tcp.connected() && millis()-started<15000) {
    size_t written=job.tcp.write(data+offset,n-offset);offset+=written;
    if(!written) delay(2);
  }
  return offset==n;
}
uint32_t be32(const uint8_t* p) { return ((uint32_t)p[0]<<24)|((uint32_t)p[1]<<16)|((uint32_t)p[2]<<8)|p[3]; }
bool checkURF() {
  const uint8_t* p=job.prefix;
  return memcmp(p,"UNIRAST\0",8)==0 && be32(p+8)==job.pages && p[12]==8 && p[13]==0 && p[14]==1 &&
    be32(p+24)==4960 && be32(p+28)==7016 && be32(p+32)==600;
}
int chunkError=0; String chunkMessage; uint32_t chunkStart=0,chunkLength=0;
void rawChunk() {
  HTTPRaw& r=server.raw();
  if(r.status==RAW_START) {
    chunkError=0;chunkMessage="";
    if(!allowed()) { chunkError=403;chunkMessage="Origine non autorizzata"; }
    else if(sessionIndex()<0) { chunkError=401;chunkMessage="Sessione scaduta"; }
    else if(!job.active || server.header("X-Job-Id")!=job.id || server.header("Authorization")!="Bearer "+job.owner) {
      chunkError=409;chunkMessage="Job non attivo o occupato";
    } else if(!numberHeader("X-Offset",chunkStart) || !numberHeader("Content-Length",chunkLength) || chunkLength==0 || chunkLength>MAX_CHUNK) {
      chunkError=413;chunkMessage="Blocco non valido: massimo 8192 byte";
    } else if(chunkStart!=job.sent || chunkLength>job.total-job.sent) {
      chunkError=409;chunkMessage="Ordine dei blocchi non valido";
    }
  } else if(r.status==RAW_WRITE && !chunkError) {
    size_t offset=0;
    if(!job.validated) {
      while(offset<r.currentSize && job.prefixSize<44) job.prefix[job.prefixSize++]=r.buf[offset++];
      if(job.prefixSize==44) {
        if(!checkURF()) { chunkError=400;chunkMessage="Formato URF non valido";stopJob();return; }
        job.validated=true;
        if(!writeAll(job.prefix,44)) { chunkError=502;chunkMessage="Connessione HP interrotta";stopJob();return; }
      }
    }
    if(job.validated && offset<r.currentSize && !writeAll(r.buf+offset,r.currentSize-offset)) {
      chunkError=502;chunkMessage="Invio alla HP interrotto";stopJob();return;
    }
    job.sent+=r.currentSize;job.touched=millis();
  } else if(r.status==RAW_ABORTED && !chunkError) {
    chunkError=408;chunkMessage="Caricamento interrotto";stopJob();
  }
}
class TonerSink : public Stream {
  String window; bool gauge=false,reading=false; String digits;
public:
  int percent=-1;
  int available() override{return 0;}int read() override{return -1;}int peek() override{return -1;}void flush() override{}
  size_t write(uint8_t c) override {
    if(percent>=0) return 1;
    window+=(char)c;if(window.length()>80) window.remove(0,40);
    if(window.indexOf("hpGasGaugeBorder")>=0) gauge=true;
    if(gauge && window.endsWith("WIDTH:")) {reading=true;digits="";}
    else if(reading) {
      if(c>='0'&&c<='9'&&digits.length()<3) digits+=(char)c;
      else if(c=='%' && digits.length()) {int n=digits.toInt();if(n>=0&&n<=100) percent=n;reading=false;}
      else if(c!=' ') reading=false;
    }
    return 1;
  }
  size_t write(const uint8_t* p,size_t n) override {for(size_t i=0;i<n;i++)write(p[i]);return n;}
};
int tonerPercent=-1;uint32_t tonerRead=0,tonerAttempt=0;bool tonerFresh=false;
void refreshToner() {
  if(job.active || (tonerAttempt && millis()-tonerAttempt<60000)) return;
  tonerAttempt=millis();tonerFresh=false;
  WiFiClient tcp;HTTPClient http;http.setConnectTimeout(2500);http.setTimeout(4000);
  if(http.begin(tcp,String("http://")+PRINTER_HOST+"/SSI/index.htm")) {
    if(http.GET()==200) { TonerSink sink; if(http.writeToStream(&sink)>0 && sink.percent>=0) {
      tonerPercent=sink.percent;tonerRead=millis();tonerFresh=true;
    }}
    http.end();
  }
}
String tonerJSON() {
  return String("{\"ok\":true,\"percent\":")+(tonerPercent<0?"null":String(tonerPercent))+
    ",\"estimated\":true,\"stale\":"+(tonerFresh?"false":"true")+",\"source\":\"HP web status\",\"ageSeconds\":"+
    (tonerRead?String((millis()-tonerRead)/1000):"null")+"}";
}
void startServer() {
  const char* headers[]={"Origin","Authorization","Content-Length","X-Job-Id","X-Offset","X-Bytes","X-Pages","X-Request-Id"};
  server.collectHeaders(headers,8);
  server.on("/",HTTP_GET,[](){
    server.sendHeader("Cache-Control","no-store");
    server.send_P(200,"text/html; charset=utf-8",LOCAL_INDEX);
  });
  server.on("/health",HTTP_GET,[](){
    if(!originOK(false))return;
    reply(200,String("{\"ok\":true,\"device\":\"stampa-casa\",\"version\":\"0.3.1\",\"mode\":\"shared-lan\",\"hostname\":\"stampa-casa.local\",\"ip\":\"")+WiFi.localIP().toString()+"\",\"busy\":"+(job.active?"true":"false")+"}");
  });
  server.on("/session",HTTP_POST,[](){
    if(!originOK())return;
    int index=-1;
    for(int i=0;i<6;i++) if(sessions[i].token.length()==32 && sessions[i].ip==server.client().remoteIP() && millis()-sessions[i].touched<1800000UL) {index=i;break;}
    for(int i=0;index<0 && i<6;i++) if(sessions[i].token.isEmpty() || millis()-sessions[i].touched>=1800000UL) {index=i;break;}
    if(index<0) {error(429,"Troppe sessioni attive: attendi");return;}
    if(sessions[index].token.isEmpty() || millis()-sessions[index].touched>=1800000UL) sessions[index].token=randomId();sessions[index].ip=server.client().remoteIP();sessions[index].touched=millis();
    reply(200,String("{\"ok\":true,\"token\":\"")+sessions[index].token+"\",\"expiresIn\":1800}");
  });
  server.on("/toner",HTTP_GET,[](){if(!originOK(false))return;refreshToner();reply(200,tonerJSON());});
  server.on("/test-print",HTTP_POST,[](){
    if(!authorized())return;if(job.active){error(409,"Stampante occupata");return;}
    String result=printTest();reply(result.startsWith("{\"ok\":true")?200:502,result);
  });
  server.on("/jobs/start",HTTP_POST,[](){
    if(!authorized())return;
    if(job.active){error(409,"Un altro documento e in invio");return;}
    uint32_t bytes,pages;
    if(!numberHeader("X-Bytes",bytes)||bytes<44||bytes>MAX_JOB||!numberHeader("X-Pages",pages)||pages<1||pages>10) {
      error(400,"Dimensione o numero di pagine non valido");return;
    }
    job.requestId=(esp_random()&0x7fffffffUL)|1;
    String ipp=ippPrefix(2,job.requestId);addAttr(ipp,0x42,"job-name","Stampa casa documento");addAttr(ipp,0x49,"document-format","image/urf");
    ipp+=(char)2;addAttr(ipp,0x44,"media","iso_a4_210x297mm");addAttr(ipp,0x44,"sides","one-sided");ipp+=(char)3;
    job.tcp.setTimeout(15000);
    if(!job.tcp.connect(PRINTER_HOST,631,5000)){error(502,"HP non raggiungibile");return;}
    job.tcp.print(String("POST /ipp/print HTTP/1.1\r\nHost: ")+PRINTER_HOST+":631\r\nContent-Type: application/ipp\r\nContent-Length: "+String(ipp.length()+bytes)+"\r\nConnection: close\r\n\r\n");
    if(!writeAll((const uint8_t*)ipp.c_str(),ipp.length())){stopJob();error(502,"HP non pronta");return;}
    job.active=true;job.id=randomId();job.owner=server.header("Authorization").substring(7);
    job.total=bytes;job.pages=pages;job.sent=0;job.prefixSize=0;job.validated=false;job.touched=millis();
    reply(200,String("{\"ok\":true,\"id\":\"")+job.id+"\",\"chunkSize\":8192}");
  });
  server.on("/jobs/chunk",HTTP_POST,[](){
    if(chunkError){reply(chunkError,String("{\"ok\":false,\"message\":\"")+chunkMessage+"\"}");return;}
    reply(200,String("{\"ok\":true,\"offset\":")+job.sent+"}");
  },rawChunk);
  server.on("/jobs/finish",HTTP_POST,[](){
    if(!authorized())return;
    String id=server.header("X-Job-Id"),owner=server.header("Authorization").substring(7);
    if(id==finishedId && owner==finishedOwner){reply(finishedCode,finishedResult);return;}
    if(!job.active||id!=job.id||owner!=job.owner){error(409,"Job non disponibile");return;}
    if(job.sent!=job.total||!job.validated){error(409,"Documento incompleto");return;}
    job.tcp.setTimeout(20000);
    String status=job.tcp.readStringUntil('\n');int httpCode=status.substring(9,12).toInt();
    bool chunked=false;uint32_t length=0;
    while(job.tcp.connected()||job.tcp.available()) {
      String line=job.tcp.readStringUntil('\n');line.trim();if(line.isEmpty())break;
      String low=line;low.toLowerCase();if(low.startsWith("transfer-encoding:")&&low.indexOf("chunked")>=0)chunked=true;
      if(low.startsWith("content-length:"))length=line.substring(15).toInt();
    }
    if(chunked){String line=job.tcp.readStringUntil('\n');length=strtoul(line.c_str(),nullptr,16);}
    uint8_t body[1024]={0};size_t wanted=length?min((uint32_t)sizeof(body),length):8;
    size_t n=job.tcp.readBytes(body,wanted);
    uint8_t discard[128];uint32_t remaining=length>n?length-n:0;
    while(remaining && job.tcp.connected()) {size_t got=job.tcp.readBytes(discard,min(remaining,(uint32_t)sizeof(discard)));if(!got)break;remaining-=got;}
    int ipp=n>=8?((body[2]<<8)|body[3]):-1;
    int printerJobId=0;
    for(size_t at=8;at<n;) {
      uint8_t tag=body[at++];if(tag==3)break;if(tag<=15)continue;
      if(at+2>n)break;uint16_t nameLen=(body[at]<<8)|body[at+1];at+=2;
      if(at+nameLen+2>n)break;const uint8_t* name=body+at;at+=nameLen;
      uint16_t valLen=(body[at]<<8)|body[at+1];at+=2;if(at+valLen>n)break;
      if(nameLen==6 && memcmp(name,"job-id",6)==0 && valLen==4)printerJobId=be32(body+at);
      at+=valLen;
    }
    bool accepted=httpCode==200&&n>=8&&(body[0]==1||body[0]==2)&&be32(body+4)==job.requestId&&ipp>=0&&ipp<256;
    finishedId=id;finishedOwner=owner;finishedCode=accepted?200:502;
    finishedResult=String("{\"ok\":")+(accepted?"true":"false")+",\"http\":"+httpCode+",\"ipp\":"+ipp+",\"jobId\":"+printerJobId+
      ",\"message\":\""+(accepted?"Documento accettato dalla HP. Controlla il foglio.":"Esito non confermato: controlla la HP prima di riprovare.")+"\"}";
    stopJob();reply(finishedCode,finishedResult);
  });
  server.on("/jobs/abort",HTTP_POST,[](){
    if(!authorized())return;
    if(job.active && (server.header("X-Job-Id")!=job.id || server.header("Authorization")!="Bearer "+job.owner)) {error(409,"Job di un altro utente");return;}
    stopJob();reply(200,"{\"ok\":true,\"message\":\"Invio interrotto. Verifica eventuali pagine gia ricevute dalla HP.\"}");
  });
  server.onNotFound([](){
    if(!originOK())return;
    if(server.method()==HTTP_OPTIONS)reply(204,"");else error(404,"Percorso non trovato");
  });
  server.begin();
  if(MDNS.begin(LOCAL_NAME)) {MDNS.addService("http","tcp",80);Serial.println("Nome locale: stampa-casa.local");}
}
void setup(){
  Serial.begin(115200);delay(1500);Serial.println("\nStampa casa 0.3.1 - modalita LAN condivisa");
  connectWifi(false);startServer();
}
void loop(){
  server.handleClient();
  if(job.active && (millis()-job.touched>60000 || !job.tcp.connected()))stopJob();
  if(Serial.available()) {
    String cmd=line();cmd.trim();if(cmd.equalsIgnoreCase("P")&&!job.active)printTest();
    else if(cmd.equalsIgnoreCase("W")&&!job.active)connectWifi(true);
  }
  delay(2);
}
