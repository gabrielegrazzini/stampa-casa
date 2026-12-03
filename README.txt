STAMPA CASA — PROVA 02: GITHUB PAGES -> ESP32 -> HP

Stadio attuale: una pagina di prova già verificata fisicamente dalla HP.
Questa fase aggiunge il comando dal browser. PDF e immagini arriveranno
dopo aver verificato permessi di rete locale e CORS sul browser effettivo.
Il PC serve solo per programmare l'ESP32. Nessun programma residente.
La HP M1217nfw è monocromatica: anche le foto saranno in scala di grigi.

STRUTTURA
  docs/index.html, style.css, app.js: sito statico GitHub Pages
  docs/.nojekyll: pubblicazione diretta dei file
  firmware/firmware.ino: sketch Arduino ESP32
  firmware/test_job.h: job URF/IPP dimostrativo in flash
  tools/generate_fixture.py: generazione indipendente del job
  tools/verify_fixture.py: verifica pixel per pixel usando libcups su Linux
  evidence/: log solo locali, esclusi da Git

PROGRAMMARE L'ESP32
1. Arduino IDE: aggiungi tra le URL del Gestore schede
   https://espressif.github.io/arduino-esp32/package_esp32_index.json
2. Installa esp32 di Espressif Systems. Questa prova è compilata con 4.0.0.
3. Apri firmware/firmware.ino; lascia test_job.h accanto allo sketch.
4. Scheda: ESP32 Dev Module. Seleziona la porta CP2102 e carica.
5. Monitor seriale: 115200 baud, Nuova riga. Premi EN/RESET.
6. Se non già salvati, inserisci SSID Wi-Fi 2.4GHz e password alla richiesta.
   Le credenziali rimangono nella NVS dell'ESP32, assenti dal codice.
7. Annotare l'indirizzo ESP32 IP. La rete assegna l'IP via DHCP: può cambiare.
8. Invia K per leggere il codice di abbinamento. Non pubblicarlo nel repository.
   P stampa una pagina via seriale; W riconfigura il Wi-Fi.

USARE IL SITO
URL previsto: https://gabrielegrazzini.github.io/stampa-casa/
Apri in Chrome recente sulla stessa rete. Inserisci l'IP dell'ESP32 e il
codice di abbinamento. Premi Verifica collegamento e consenti l'accesso
alla rete locale. Poi premi Stampa una pagina per una sola pagina ESP32 OK.
Il codice è conservato in localStorage del browser, separato per origine.
È possibile inizializzare il browser con #ip=IP&key=CODICE: il frammento non
viene inviato a GitHub e viene rimosso dalla barra URL subito dal sito.
Non condividere quel link: contiene un codice che abilita la stampa sulla LAN.
Gli input IP vengono limitati a IPv4 privati per evitare destinazioni arbitrarie.

PUBBLICARE SU GITHUB PAGES
La repository è privata per richiesta dell'utente. GitHub Free consente Pages
solo da repository pubbliche; Pro e altri piani indicati da GitHub supportano
anche repository private. Non cambiare visibilità senza richiesta dell'utente.
La pubblicazione iniziale era su ramo main, cartella /docs, HTTPS.
Le istruzioni seguenti servono per una futura riattivazione compatibile con
il piano dell'account e con la visibilità scelta.
Dall'interfaccia GitHub: Settings -> Pages -> Deploy from a branch -> main /docs.
Oppure, dopo aver effettuato login con gh e push del ramo main:
  gh api --method POST repos/UTENTE/REPO/pages -f build_type=legacy -f 'source[branch]=main' -f 'source[path]=/docs'
Se cambi proprietario o origine, aggiorna ALLOWED_ORIGIN nel firmware e
ricaricalo. Origine = https://UTENTE.github.io, senza percorso del repository.
Non inserire la password Wi-Fi o il codice di abbinamento in GitHub.

SCELTE E LIMITI
- Solo librerie del core ufficiale Espressif: WiFi, HTTPClient, WebServer,
  Preferences. Il sito non richiede framework o dipendenze esterne.
- Il firmware conserva il piccolo job dimostrativo nella flash e lo espone
  come Stream a HTTPClient: nessun documento completo nella RAM ESP32.
  La ricezione di documenti a blocchi dal browser NON è ancora implementata.
- GET /health verifica rete, risposta HTTP e CORS senza consumare carta.
- POST /test-print richiede Origin esatta, Authorization: Bearer CODICE,
  X-Request-Id casuale di 32 caratteri esadecimali. OPTIONS gestisce il preflight.
- Il codice è casuale a 128 bit, generato sulla scheda e conservato in NVS.
  Su questa LAN HTTP i dati non sono cifrati; la NVS non è cifrata.
- Niente ristampe automatiche. Solo l'ultima richiesta è deduplicata in RAM:
  non è una garanzia di exactly-once dopo reset o richieste interposte.
- La risposta di stampa conferma accettazione IPP, non l'uscita fisica del foglio.
- Chrome recente ha eccezioni mixed content per IP privati con permesso LNA;
  CORS rimane necessario. Safari/iPhone va verificato separatamente.
- Alternativa se un browser blocca Pages HTTPS -> ESP32 HTTP: servire anche
  l'interfaccia dall'ESP32, senza aggiungere altri dispositivi accesi.

VERIFICA DEL MODELLO HP
La scheda tecnica HP indica host-based, con AirPrint a seconda del firmware.
L'esemplare reale, firmware 20201023, annuncia via IPP:
  image/urf, application/PCLm, application/octet-stream
  URF W8, RS600; A4; solo fronte; nessun PDF/JPEG diretto.
PCLm non equivale a PCL5/PCL6 e non significa accettare qualunque PDF.
Una pagina URF A4 a 600dpi è stata accettata, completata e confermata su carta.

FONTI
HP: https://support.hp.com/us-en/product/product-specs/hp-laserjet-pro-m1217nfw-multifunction-printer-series/4292048
URF/CUPS: https://github.com/OpenPrinting/cups/blob/master/cups/raster-stream.c
PDF.js, per la fase successiva: https://mozilla.github.io/pdf.js/
Chrome: https://developer.chrome.com/blog/local-network-access
CORS: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
Espressif: https://docs.espressif.com/projects/arduino-esp32/en/latest/installing.html
Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
