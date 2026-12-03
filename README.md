# 🖨️ Stampa casa

**Foto e documenti dal browser alla stampante di casa, passando per un ESP32.**

[**Apri il sito**](https://gabrielegrazzini.github.io/stampa-casa/) · [Firmware ESP32](firmware/firmware.ino) · [Verifiche](#verifiche)

Il sito prepara i documenti nel browser e li invia sulla rete locale. L’ESP32 li inoltra alla **HP LaserJet Professional M1217nfw MFP** senza tenere acceso un PC che faccia da server.

> **Versione 0.3.1 · modalità LAN condivisa.** Nessun link personale e nessun codice da inserire. Chi è sulla rete di casa può usare il sito, dopo il consenso del proprio browser per l’accesso alla rete locale.

## Cosa puoi fare

- Caricare **PDF, JPEG, PNG e WebP**, con anteprima in scala di grigi su A4.
- Scegliere le pagine di un PDF, ad esempio `1-3, 5`.
- Stampare fino a **10 pagine per invio**, solo fronte.
- Vedere il **livello toner animato**, letto dalla pagina di stato della HP.
- Interrompere un invio e riconnettere automaticamente il ponte quando torni sulla pagina.

Limiti attuali: **20 MB per file**, immagini fino a **25 megapixel**, raster compresso fino a **100 MB**. I PDF protetti da password non sono ancora supportati. La stampante è monocromatica: anche le foto escono in scala di grigi.

## Come funziona

```mermaid
flowchart LR
    Pages["GitHub Pages"] -->|"File del sito · HTTPS"| Browser["Browser sulla rete di casa"]
    Browser -->|"PDF.js o immagini + Canvas"| Raster["Raster URF, a fasce"]
    Raster -->|"Blocchi di massimo 8 KB · HTTP locale"| ESP["ESP32"]
    ESP -->|"IPP + URF"| HP["HP LaserJet M1217nfw"]
    HP -->|"Stima toner"| ESP
```

Il file scelto viene aperto nel browser. Foto e PDF non vengono caricati su GitHub: GitHub Pages serve soltanto HTML, CSS, JavaScript e gli asset di PDF.js.

Durante l’uso bastano **il dispositivo che apre il sito, l’ESP32 e la HP**. Il computer di sviluppo serve solo per programmare la scheda.

## Su iPhone: apri la versione locale

Apri **`http://192.168.1.112/`**, oppure **`http://stampa-casa.local/`** se il dispositivo risolve mDNS. La pagina iniziale è servita dall’ESP32; CSS, JavaScript e PDF.js vengono scaricati da GitHub Pages in HTTPS. Non serve un PC o un server aggiuntivo.

La pagina locale contatta l’API dell’ESP32 sulla **stessa origine HTTP**. Questo evita il percorso da una pagina pubblica HTTPS a un dispositivo HTTP locale, che può essere bloccato dai browser iOS anche dopo aver consentito la rete locale. Chrome su iPhone usa WebKit e non offre necessariamente le eccezioni di Chrome desktop.

La versione GitHub Pages include anche un collegamento alla versione locale. Su HTTP locale il sito usa direttamente il nome o l’IP della pagina aperta, senza configurazione e senza richiedere il permesso web necessario per il percorso pubblico → LAN.

Il collaudo sul dispositivo iPhone effettivo resta necessario. Gli asset provengono da GitHub Pages: questa modalità richiede che il telefono possa scaricarli da Internet. I file selezionati restano nel browser e nella LAN.

Riferimenti: [Chrome per iOS](https://developer.chrome.com/blog/chromium-chronicle-28) · [Mixed Content](https://www.w3.org/TR/mixed-content/).

## Collegamento condiviso

L’ESP32 annuncia `stampa-casa.local` tramite mDNS. Il sito usa quel nome e, se necessario, un indirizzo LAN di riserva definito in [`bridge.mjs`](docs/lib/bridge.mjs). Questo indirizzo è una configurazione condivisa, non una password o un endpoint pubblico su Internet.

Non serve configurare ogni telefono o distribuire codici. Il browser apre automaticamente una sessione locale temporanea; il token resta in memoria e non è incluso nei sorgenti. La modalità assume che **i dispositivi della LAN siano attendibili**: chi può usare questa rete e il sito autorizzato può stampare.

Al primo accesso, Chrome può chiedere **Consenti accesso alla rete locale**. Dopo il consenso il sito si ricollega da solo. Questo permesso è imposto dal browser e non può essere eliminato dal sito.

Se `.local` e l’indirizzo di riserva non funzionano, nella sezione **Collegamento e strumenti** è disponibile un IP alternativo. Una prenotazione DHCP sul router permette di mantenere stabile l’indirizzo; non viene configurata automaticamente da questo progetto.

## Toner: un dato reale, con i suoi limiti

La pagina web della HP comunica una percentuale approssimativa. Il firmware legge soltanto l’indicatore necessario, con una finestra di testo limitata, e conserva il dato per un minuto.

Via IPP questo esemplare restituisce `marker-levels = -2`, cioè **livello sconosciuto**; perciò l’interfaccia usa la pagina di stato HP. Se il dato non è disponibile mostra `—`, oppure segnala l’ultimo dato disponibile. L’animazione non inventa un livello.

Riferimento: [significato degli attributi marker in CUPS](https://openprinting.github.io/cups/doc/spec-ipp.html).

## Programmare l’ESP32

### Cosa serve

- ESP32 DevKit V1 con Wi-Fi a **2,4 GHz** e cavo USB.
- HP M1217nfw raggiungibile sulla stessa rete, con il firmware compatibile con URF.
- Arduino IDE con il core ufficiale **esp32 di Espressif Systems**. Versione usata: **4.0.0**.

### Installazione

1. Aggiungi questa URL al Gestore schede di Arduino IDE:

   ```text
   https://espressif.github.io/arduino-esp32/package_esp32_index.json
   ```

2. Installa **esp32 di Espressif Systems**.
3. Apri [`firmware/firmware.ino`](firmware/firmware.ino). Lascia gli altri file `.h` accanto allo sketch.
4. Seleziona **ESP32 Dev Module**, scegli la porta USB e carica il firmware. `local_ui.h` è già incluso; se modifichi `docs/index.html`, rigeneralo con `npm run build:local` prima di compilare.
5. Apri il monitor seriale a **115200 baud**, con **Nuova riga**, e premi **EN/RESET**.
6. Se richiesti, inserisci SSID e password Wi-Fi. Le credenziali rimangono nella NVS della scheda e non devono entrare nella repository.
7. Verifica che il log indichi il collegamento Wi-Fi e `stampa-casa.local`.

Se il caricamento rimane su `Connecting`, tieni premuto **BOOT** durante la connessione e rilascialo quando inizia la scrittura.

Il firmware usa `192.168.1.46` come indirizzo della HP. Per un’altra configurazione aggiorna `PRINTER_HOST` e gli indirizzi usati dal job statico in `legacy_test.h` e `tools/generate_fixture.py`, quindi rigenera `test_job.h`. Aggiorna anche il fallback LAN del sito quando necessario.

Comandi USB: **`P`** stampa una pagina dimostrativa; **`W`** riconfigura il Wi-Fi. La configurazione Wi-Fi viene mantenuta tra aggiornamenti del firmware che preservano la NVS.

## Usare il sito

1. Apri [Stampa casa](https://gabrielegrazzini.github.io/stampa-casa/) in Chrome sulla rete di casa.
2. Consenti la rete locale se richiesto. Attendi **ESP32 pronto**.
3. Scegli o trascina un file e controlla l’anteprima.
4. Se necessario, modifica l’intervallo di pagine.
5. Premi **Stampa documento**.

Il browser prepara la pagina a fasce di 128 righe, con margini di circa 5 mm. La dimensione del canvas di lavoro rimane limitata; il browser conserva il documento e il raster compresso necessari all’invio.

L’ESP32 riceve richieste da massimo **8192 byte**, le legge con il buffer raw da **1436 byte** del core e inoltra subito i dati alla connessione IPP. Non conserva un documento completo in RAM o sulla flash. Un solo job può essere in invio alla volta.

**Nessun reinvio automatico dei documenti.** Se la connessione cade, l’esito può essere incerto: controlla la HP prima di riprovare. Interrompere il trasferimento non garantisce di fermare pagine già ricevute o già in stampa.

## Formati della HP e compatibilità browser

La [scheda HP](https://support.hp.com/us-en/product/product-specs/hp-laserjet-pro-m1217nfw-multifunction-printer-series/4292048) indica stampa **host-based**. Una porta 9100 aperta non prova il supporto PDF o PCL.

L’esemplare provato, firmware `20201023`, annuncia `image/urf`, `application/PCLm` e `application/octet-stream`, con URF in scala di grigi a 8 bit e 600 dpi. PDF e JPEG diretti non sono annunciati. **PCLm non equivale a PCL5/PCL6** e non significa accettare qualunque PDF.

Il progetto rasterizza i file con [PDF.js](https://mozilla.github.io/pdf.js/) e Canvas, poi produce URF in JavaScript. PDF.js **6.5.438**, build `legacy`, è incluso localmente con licenza Apache-2.0: nessun CDN è necessario.

| Browser | Situazione |
| --- | --- |
| Chrome recente su computer | Percorso principale; richiede il permesso LAN |
| Chrome su Android | Da verificare sul dispositivo e sulla rete effettivi |
| Safari / Chrome su iPhone | Usa la pagina HTTP dell’ESP32; collaudo sul dispositivo necessario |

CORS è gestito dall’ESP32 per l’origine configurata in `ALLOWED_ORIGIN`. L’origine è `https://UTENTE.github.io`, senza il percorso della repository. Un fork deve aggiornare questa configurazione nel firmware e l’URL base in `tools/build-local-ui.mjs`, poi eseguire `npm run build:local` prima della compilazione.

Sulla LAN il trasporto HTTP e la NVS non sono cifrati. Il sito pubblico non rende l’ESP32 raggiungibile da Internet; questo progetto non apre porte sul router e non offre stampa da remoto.

Riferimenti: [Chrome Local Network Access](https://developer.chrome.com/blog/local-network-access) · [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS).

## Verifiche

```bash
npm ci --ignore-scripts
npm test
node --check docs/app.js

# Rigenera la pagina HTML locale prima di compilare il firmware dopo modifiche alla UI
npm run build:local

# Rigenera gli asset locali di PDF.js dopo un aggiornamento della dipendenza
npm run vendor

# PDF e immagine generati per la prova: confronto fasce / pagina completa
node tools/verify_render_pipeline.mjs

# Decodifica indipendente CUPS e confronto di tutti i pixel delle due pagine
python3 tools/verify_js_raster.py

# Controlli API senza inviare dati raster stampabili
python3 tools/check_bridge.py http://IP_ESP32
```

I test Node usano file dimostrativi generati localmente. La verifica con CUPS richiede `libcups` su Linux. Log, file di prova e build rimangono nella cartella locale `evidence/`, esclusa da Git.

La verifica del rendering e delle API non sostituisce il collaudo delle autorizzazioni e dell’interfaccia nel browser reale. Un risultato IPP positivo conferma l’accettazione del job; lo stato della stampante e il controllo del foglio restano distinti.

### Risultati della prova

- 10 test automatici per encoder, selezione pagine e trasferimento.
- 12 controlli API, inclusi ordine dei blocchi, job incompleti e accessi.
- PDF e immagine rasterizzati a fasce, confrontati con una pagina completa e decodificati da CUPS: tutti i pixel corrispondono.
- Una pagina PDF da 97.485 byte inviata dal client JavaScript in 12 blocchi: la HP ha confermato il job completato e una pagina stampata.
- Lettura reale della percentuale toner dalla pagina HP.

### API principali

| Endpoint | Funzione |
| --- | --- |
| `GET /health` | Disponibilità del ponte |
| `POST /session` | Sessione locale automatica, senza abbinamento manuale |
| `GET /toner` | Percentuale stimata o dato non disponibile |
| `POST /jobs/start` | Riserva il ponte e apre il job IPP |
| `POST /jobs/chunk` | Inoltra un blocco verificandone ordine e dimensione |
| `POST /jobs/finish` | Legge la risposta IPP della HP |
| `POST /jobs/abort` | Chiude il trasferimento attivo |

Le azioni richiedono l’origine autorizzata; i job richiedono inoltre una sessione temporanea associata all’IP del client. Offset errati, job interposti e documenti incompleti vengono rifiutati.

## Struttura

```text
├── docs/                 # Sito statico
│   ├── app.js            # Interfaccia, anteprima, progresso, toner
│   ├── lib/
│   │   ├── bridge.mjs    # Sessioni e trasferimento a blocchi
│   │   ├── document.mjs  # Lettura e rendering PDF / immagini
│   │   └── urf.mjs       # Encoder raster URF
│   └── vendor/pdfjs/     # PDF.js e licenza, serviti da Pages
├── firmware/             # Ponte Wi-Fi, mDNS, IPP, toner e pagina HTML locale
├── tools/                # Test e strumenti di sviluppo
├── package.json
└── README.md
```

Build, dipendenze di sviluppo, log locali, file `.env` e chiavi sono esclusi da Git tramite [`.gitignore`](.gitignore). Non inserire mai credenziali Wi-Fi nei sorgenti o nei log da pubblicare.

## GitHub Pages

Su GitHub: **Settings → Pages → Deploy from a branch → `main` → `/docs`**. La cartella include `.nojekyll`; i file vengono serviti direttamente.

[GitHub Free richiede una repository pubblica per Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).

## Prossimi passi

- [x] Stampa minima ESP32 → HP verificata su carta.
- [x] Modalità LAN condivisa senza link personali.
- [x] Livello toner letto dalla HP e visualizzazione animata.
- [x] PDF, immagini, anteprima e invio a blocchi.
- [ ] Collaudo completo dell’interfaccia e dei permessi su Chrome, Android e iPhone.
- [ ] Eventuale DNS del router per un nome `home.arpa`.

Altri riferimenti: [Arduino ESP32](https://docs.espressif.com/projects/arduino-esp32/en/latest/installing.html) · [mDNS Espressif](https://github.com/espressif/arduino-esp32/tree/master/libraries/ESPmDNS) · [Raster CUPS](https://github.com/OpenPrinting/cups/blob/master/cups/raster-stream.c).
