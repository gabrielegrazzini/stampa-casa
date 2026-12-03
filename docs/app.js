'use strict';
const $ = id => document.getElementById(id);
const address = $('address'), key = $('key'), connect = $('connect'), save = $('save');
const print = $('print'), setup = $('setup'), status = $('status');
const connectionResult = $('connection-result'), printResult = $('print-result');
const storageKey = 'stampa-casa:prova-02';
let linked = false, busy = false, dirty = false, hadConnected = false;
let permissionState = 'unknown';
let permissionStatus;

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
  if (typeof saved.ip === 'string') address.value = saved.ip;
  if (typeof saved.key === 'string') key.value = saved.key;
  hadConnected = saved.connected === true;
} catch { /* The configuration can still be used in this tab. */ }

const fragment = new URLSearchParams(location.hash.slice(1));
if (fragment.has('key') || fragment.has('ip')) {
  if (/^[a-f0-9]{32}$/i.test(fragment.get('key') || '')) key.value = fragment.get('key');
  if (fragment.has('ip')) address.value = fragment.get('ip');
  history.replaceState(null, '', location.pathname + location.search);
}
function savePairing() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      ip:address.value.trim(), key:key.value.trim(), connected:hadConnected,
    }));
  } catch { /* Private or restricted storage may not persist between visits. */ }
}
function endpoint(path) {
  const ip = address.value.trim();
  const octets = ip.split('.');
  if (octets.length !== 4 || octets.some(n => !/^\d{1,3}$/.test(n) || +n > 255) ||
      !(+octets[0] === 10 || (+octets[0] === 192 && +octets[1] === 168) ||
        (+octets[0] === 172 && +octets[1] >= 16 && +octets[1] <= 31))) {
    throw new Error('Inserisci l’indirizzo IP locale dell’ESP32, per esempio 192.168.1.100.');
  }
  return `http://${ip}${path}`;
}
function validPairing() {
  try { endpoint('/health'); } catch { return false; }
  return /^[a-f0-9]{32}$/i.test(key.value.trim());
}
function controls() {
  connect.disabled = busy; save.disabled = busy;
  print.disabled = busy || !linked || dirty || !validPairing();
  address.disabled = busy; key.disabled = busy;
}
function message(label, text, state = '') {
  status.textContent = label; status.className = state;
  connectionResult.textContent = text; connectionResult.className = `result ${state}`;
}
function showPermission() {
  linked = false; connect.hidden = false;
  if (permissionState === 'denied') {
    connect.textContent = 'Riprova dopo aver consentito l’accesso';
    message('Accesso da consentire', 'Consenti l’accesso alla rete locale nelle autorizzazioni di questo sito in Chrome. Poi riprova.', 'error');
  } else {
    connect.textContent = 'Consenti accesso alla rete locale';
    message('Primo accesso', 'L’ESP32 è già acceso. Consenti una volta a questo browser di raggiungerlo sulla rete di casa.');
  }
  controls();
}
function editConfiguration() {
  dirty = true; linked = false; connect.hidden = true;
  message('Configurazione da salvare', 'Salva i dati della scheda. Alle prossime aperture il collegamento sarà automatico.');
  controls();
}
address.addEventListener('input', editConfiguration);
key.addEventListener('input', editConfiguration);

async function request(path, options = {}, timeout = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(endpoint(path), {
      ...options, mode:'cors', credentials:'omit', cache:'no-store',
      targetAddressSpace:'local', signal:controller.signal,
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || `Risposta HTTP ${response.status}`);
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('L’ESP32 non risponde. Controlla che questo dispositivo sia sulla rete di casa e che l’ESP32 sia acceso.');
    if (error instanceof TypeError) throw new Error('ESP32 non raggiungibile. Controlla la rete di casa, il suo indirizzo IP e il permesso di accesso alla rete locale di Chrome.');
    throw error;
  } finally { clearTimeout(timer); }
}
async function readPermission() {
  if (permissionStatus) return permissionState = permissionStatus.state;
  if (!navigator.permissions?.query) return permissionState = 'unknown';
  try {
    // Do not query the legacy combined permission name: it is unsafe on some older Chromium builds.
    permissionStatus = await navigator.permissions.query({name:'local-network'});
    permissionState = permissionStatus.state;
    return permissionState;
  } catch { return permissionState = 'unknown'; }
}
async function connectDevice() {
  if (busy) return;
  if (!validPairing()) {
    setup.open = true; connect.hidden = true;
    message('Prima configurazione', 'Inserisci una sola volta l’indirizzo e il codice dell’ESP32, oppure apri il collegamento personale di abbinamento.');
    controls(); return;
  }
  dirty = false; busy = true; connect.hidden = true; controls();
  message('Connessione…', 'Contatto automaticamente l’ESP32…');
  try {
    const health = await request('/health');
    if (health.device !== 'stampa-casa' || health.version !== 'prova-02') throw new Error('Il dispositivo risponde, ma il firmware non corrisponde a questa prova.');
    linked = true; hadConnected = true; savePairing(); setup.open = false;
    message('ESP32 pronto', 'Collegamento attivo. L’ESP32 è pronto a inoltrare la stampa alla HP.', 'ok');
    printResult.textContent = 'Puoi inviare una pagina di prova.';
    printResult.className = 'result';
    await readPermission();
  } catch (error) {
    linked = false;
    await readPermission();
    if (permissionState === 'denied') showPermission();
    else {
      message('In attesa dell’ESP32', error.message, 'error');
      connect.textContent = 'Riprova'; connect.hidden = false;
    }
  } finally { busy = false; controls(); }
}
function mayReconnect() {
  return permissionState === 'granted' || (permissionState === 'unknown' && hadConnected);
}
function reconnect() {
  if (!busy && !dirty && validPairing() && mayReconnect() && document.visibilityState === 'visible') {
    void connectDevice();
  }
}
// Manual action is only needed for initial permission or recovery, never a routine verification step.
connect.addEventListener('click', () => { void connectDevice(); });
save.addEventListener('click', () => {
  if (!validPairing()) {
    setup.open = true;
    message('Dati da completare', 'Inserisci un IP locale valido e il codice di abbinamento di 32 caratteri della scheda.', 'error');
    return;
  }
  dirty = false; hadConnected = false; savePairing();
  // This click is an explicit user gesture and may trigger the first browser permission prompt.
  void connectDevice();
});
print.addEventListener('click', async () => {
  if (busy || !linked || dirty || !validPairing()) return;
  busy = true; controls(); printResult.className = 'result';
  printResult.textContent = 'Invio una sola pagina alla HP…';
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
  try {
    const data = await request('/test-print', {method:'POST', headers:{
      Authorization:`Bearer ${key.value.trim()}`, 'X-Request-Id':id,
    }}, 65000);
    savePairing(); printResult.textContent = data.message; printResult.className = 'result ok';
  } catch (error) {
    printResult.textContent = `${error.message} Nessun reinvio automatico: controlla il foglio e la HP prima di un altro tentativo.`;
    printResult.className = 'result error';
    if (error.message === 'Codice di abbinamento errato') {
      linked = false; setup.open = true;
      message('Abbinamento da aggiornare', 'Il codice salvato non corrisponde a quello della scheda. Aggiornalo nella configurazione.', 'error');
    }
  } finally { busy = false; controls(); }
});
async function start() {
  controls();
  $('browser-info').textContent = `Contesto HTTPS: ${window.isSecureContext ? 'sì' : 'no'}. ${navigator.userAgent}`;
  await readPermission();
  if (permissionStatus?.addEventListener) permissionStatus.addEventListener('change', () => {
    permissionState = permissionStatus.state;
    if (permissionState === 'granted') reconnect();
    else showPermission();
  });
  if (!validPairing()) { await connectDevice(); return; }
  savePairing();
  if (mayReconnect()) await connectDevice();
  else showPermission();
}
document.addEventListener('visibilitychange', reconnect);
window.addEventListener('focus', reconnect);
setInterval(reconnect, 30000);
void start();
