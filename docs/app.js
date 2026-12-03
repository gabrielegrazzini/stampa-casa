'use strict';
const $ = id => document.getElementById(id);
const address = $('address'), key = $('key'), connect = $('connect'), print = $('print');
const connectionResult = $('connection-result'), printResult = $('print-result'), status = $('status');
const storageKey = 'stampa-casa:prova-02';
let linked = false, busy = false;
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
  if (saved.ip) address.value = saved.ip;
  if (saved.key) key.value = saved.key;
} catch { /* Storage may be disabled; pairing still works in this tab. */ }
const fragment = new URLSearchParams(location.hash.slice(1));
if (fragment.has('key')) {
  if (/^[a-f0-9]{32}$/i.test(fragment.get('key'))) key.value = fragment.get('key');
  if (fragment.has('ip')) address.value = fragment.get('ip');
  history.replaceState(null, '', location.pathname + location.search);
}
function savePairing() {
  try { localStorage.setItem(storageKey, JSON.stringify({ip:address.value.trim(), key:key.value.trim()})); } catch {}
}
savePairing();
function endpoint(path) {
  const ip = address.value.trim();
  const octets = ip.split('.');
  if (octets.length !== 4 || octets.some(n => !/^\d{1,3}$/.test(n) || +n > 255) ||
      !(+octets[0] === 10 || (+octets[0] === 192 && +octets[1] === 168) ||
        (+octets[0] === 172 && +octets[1] >= 16 && +octets[1] <= 31))) {
    throw new Error('Inserisci un indirizzo IPv4 privato valido, per esempio 192.168.1.112.');
  }
  return `http://${ip}${path}`;
}
function controls() {
  connect.disabled = busy; print.disabled = busy || !linked;
  address.disabled = busy; key.disabled = busy;
}
function reset() {
  linked = false; status.textContent = 'Da collegare'; status.className = '';
  controls();
}
address.addEventListener('input', reset); key.addEventListener('input', reset);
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
    if (error.name === 'AbortError') throw new Error('Tempo di attesa terminato. Controlla ESP32 e rete locale.');
    if (error instanceof TypeError) throw new Error('Collegamento bloccato o dispositivo non raggiungibile. Controlla IP, rete e permesso di accesso alla rete locale in Chrome.');
    throw error;
  } finally { clearTimeout(timer); }
}
connect.addEventListener('click', async () => {
  if (busy) return;
  busy = true; linked = false; controls();
  connectionResult.className = 'result'; connectionResult.textContent = 'Contatto l’ESP32…';
  try {
    const health = await request('/health');
    if (health.device !== 'stampa-casa' || health.version !== 'prova-02') throw new Error('Il dispositivo risponde, ma il firmware non corrisponde a questa prova.');
    linked = true; savePairing(); status.textContent = 'Collegato'; status.className = 'ok';
    connectionResult.textContent = `ESP32 raggiungibile a ${health.ip}. La HP è configurata su ${health.printer}.`;
    connectionResult.className = 'result ok';
    printResult.textContent = 'Collegamento verificato. Puoi inviare una pagina di prova.';
  } catch (error) {
    status.textContent = 'Da verificare'; status.className = 'error';
    connectionResult.textContent = error.message; connectionResult.className = 'result error';
  } finally { busy = false; controls(); }
});
print.addEventListener('click', async () => {
  if (busy || !linked) return;
  if (!/^[a-f0-9]{32}$/i.test(key.value.trim())) {
    printResult.textContent = 'Inserisci il codice di abbinamento di 32 caratteri della scheda.';
    printResult.className = 'result error'; return;
  }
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
  } finally { busy = false; controls(); }
});
$('browser-info').textContent = `Contesto HTTPS: ${window.isSecureContext ? 'sì' : 'no'}. ${navigator.userAgent}`;
controls();
