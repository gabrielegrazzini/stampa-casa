# 🖨️ Stampa casa

**Una pagina web, un ESP32 e la stampante di casa.**

Un progetto per stampare sulla **HP LaserJet Professional M1217nfw MFP** senza tenere acceso un PC che faccia da server. Il browser prepara i documenti; l’ESP32 fa da ponte Wi-Fi verso la stampante.

> **Stato: prototipo funzionante, in sviluppo.** La stampa della pagina di prova dall’ESP32 è stata confermata su carta. Il collegamento dal sito è pronto per il collaudo in Chrome. Caricamento di foto e PDF ancora da implementare.

[**Apri la pagina di prova**](https://gabrielegrazzini.github.io/stampa-casa/) · [Firmware](firmware/firmware.ino) · [Controlli senza stampare](tools/check_bridge.py)

## Come funziona

```mermaid
flowchart LR
    Pages["GitHub Pages"] -->|"HTML, CSS e JavaScript · HTTPS"| Browser["Browser sulla rete di casa"]
    Browser -->|"HTTP locale + codice di abbinamento"| ESP["ESP32"]
    ESP -->|"IPP + pagina URF"| HP["HP LaserJet M1217nfw"]
```

GitHub Pages ospita i file del sito. La richiesta di stampa viaggia sulla rete locale dal browser all’ESP32, poi alla HP. Durante l’utilizzo non serve un programma residente sul PC: il dispositivo che apre il sito può essere anche un telefono, dopo averne verificato la compatibilità.

La stampante è **monocromatica**: anche le foto saranno stampate in scala di grigi.

## Cosa funziona oggi

| Funzione | Stato |
| --- | --- |
| Connessione Wi-Fi dell’ESP32 | Verificata |
| Una pagina A4 «ESP32 OK» via IPP e URF | Stampata e confermata su carta |
| Validità della pagina URF | Verificata pixel per pixel con CUPS |
| Endpoint HTTP, CORS e rifiuto delle richieste non autorizzate | 7 controlli superati, senza stampare |
| Sito statico su GitHub Pages | Implementato |
| Collegamento da Chrome al sito e all’ESP32 | Da confermare nel browser |
| Anteprima e conversione di PDF e immagini | Da implementare |
| Ricezione e inoltro dei documenti a blocchi | Da implementare |
| iPhone / Safari | Da collaudare separatamente |

## Cosa serve

- **ESP32 DevKit V1**, con Wi-Fi a 2,4 GHz e collegamento USB per la programmazione.
- **HP LaserJet Professional M1217nfw MFP**, raggiungibile sulla stessa rete.
- **Chrome recente** sul computer per la prima prova del sito.
- **Arduino IDE** con il pacchetto ufficiale `esp32` di Espressif Systems. Versione usata per la compilazione: **4.0.0**.

Il sito non richiede framework, account aggiuntivi o dipendenze JavaScript esterne. Il firmware usa `WiFi`, `HTTPClient`, `WebServer` e `Preferences` del core ufficiale Espressif.

## Primo avvio

### 1. Programma l’ESP32

1. In Arduino IDE aggiungi questa URL al Gestore schede:

   ```text
   https://espressif.github.io/arduino-esp32/package_esp32_index.json
   ```

2. Installa **esp32 di Espressif Systems**.
3. Apri [`firmware/firmware.ino`](firmware/firmware.ino), lasciando `test_job.h` nella stessa cartella.
4. Seleziona **ESP32 Dev Module**, scegli la porta USB della scheda e carica lo sketch.
5. Apri il monitor seriale a **115200 baud**, con terminazione **Nuova riga**, e premi **EN/RESET**.
6. Se richiesti, inserisci nome e password della rete Wi-Fi. Le credenziali vengono conservate nella memoria NVS della scheda.
7. Annota l’indirizzo mostrato dopo `ESP32 IP`.

Il firmware e la pagina URF dimostrativa usano `192.168.1.46` come indirizzo della HP. Per una stampante a un altro IP, aggiorna gli indirizzi in `firmware.ino` e `tools/generate_fixture.py`, rigenera `test_job.h` e ricompila. Si tratta di configurazione di rete locale, non di un servizio raggiungibile da Internet.

Se il caricamento rimane su `Connecting`, tieni premuto **BOOT** durante la connessione e rilascialo quando inizia la scrittura.

### 2. Abbina il browser

1. Nel monitor seriale invia **`K`** per leggere il codice di abbinamento della scheda.
2. Apri la [pagina di prova](https://gabrielegrazzini.github.io/stampa-casa/) in Chrome, dalla stessa rete dell’ESP32.
3. Solo al primo accesso, apri **Configurazione della scheda**, inserisci IP e codice e premi **Salva e continua**. Un collegamento personale di abbinamento può precompilare entrambi senza pubblicarli nel sito.
4. Consenti l’accesso alla rete locale quando Chrome lo richiede.
5. Quando compare **ESP32 pronto**, accendi la HP, inserisci carta A4 e premi **Stampa una pagina**.

Alle aperture successive, nello stesso browser, il sito recupera la configurazione e si ricollega automaticamente se il permesso è già concesso. IP e codice rimangono nella sezione di configurazione, normalmente chiusa. Il sito riprova ogni 30 secondi mentre è visibile e quando torni sulla pagina; nessuna stampa parte automaticamente.

L’ESP32 acceso 24/7 resta disponibile sulla LAN, ma ogni nuovo browser deve conoscere la scheda e autorizzare il sito. Se cancelli i dati del browser o usi una sessione privata, può essere necessario configurarlo di nuovo. Se il router cambia l’IP della scheda, aggiorna l’indirizzo salvato; una prenotazione DHCP sul router è una possibilità da configurare separatamente.

L’ESP32 non stampa automaticamente al riavvio. Il sito non reinvia automaticamente una richiesta se il risultato è incerto: controlla la HP prima di riprovare.

### Comandi disponibili via USB

| Comando | Azione |
| --- | --- |
| `K` | Mostra il codice di abbinamento |
| `P` | Invia una sola pagina di prova |
| `W` | Riconfigura la rete Wi-Fi |

## Perché URF e non un PDF inviato direttamente?

La [scheda tecnica HP](https://support.hp.com/us-en/product/product-specs/hp-laserjet-pro-m1217nfw-multifunction-printer-series/4292048) indica stampa **host-based** e supporto AirPrint a seconda del firmware. Una porta 9100 aperta non dimostra che la stampante accetti PDF, PostScript o PCL.

L’esemplare provato, con firmware `20201023`, ha annunciato via IPP:

| Proprietà | Risposta della stampante |
| --- | --- |
| Formati | `image/urf`, `application/PCLm`, `application/octet-stream` |
| Raster URF | Scala di grigi a 8 bit, 600 dpi |
| Carta usata nella prova | A4, solo fronte |
| PDF e JPEG diretti | Non annunciati come formati supportati |

**PCLm non equivale a PCL5/PCL6** e non significa accettare qualunque PDF. La prova usa URF, verificato con il decoder CUPS e poi stampato dalla HP.

Per la fase successiva è previsto [PDF.js](https://mozilla.github.io/pdf.js/) per rasterizzare i PDF nel browser, Canvas per le immagini e un encoder URF JavaScript. L’elaborazione sul telefono e l’uso della memoria andranno collaudati prima di dichiarare questa parte funzionante.

## Browser e accesso alla rete locale

Un sito HTTPS che contatta un dispositivo HTTP locale deve rispettare **permessi di rete locale, CORS e regole sul mixed content**.

- **Chrome recente su computer e Android:** esiste un percorso documentato tramite Local Network Access. Questa prima prova si concentra sul computer.
- **Safari e iPhone:** il collegamento diretto da Pages all’ESP32 HTTP non è garantito; va verificato sul dispositivo effettivo.
- **Alternativa:** ospitare anche l’interfaccia sull’ESP32, senza aggiungere un altro server o un altro dispositivo acceso.

L’ESP32 ammette l’origine configurata in `ALLOWED_ORIGIN`. L’origine è `https://UTENTE.github.io`, **senza il percorso della repository**. Se pubblichi un fork, aggiorna il firmware.

Riferimenti: [Chrome Local Network Access](https://developer.chrome.com/blog/local-network-access) · [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS).

## Credenziali e limiti del prototipo

- Nome e password Wi-Fi vengono inseriti via USB e salvati sull’ESP32: non sono necessari nei sorgenti.
- Il codice di abbinamento viene generato sulla scheda e conservato in NVS. Il browser lo mantiene nel proprio `localStorage`.
- Il comando di stampa richiede origine autorizzata, codice di abbinamento e identificatore della richiesta.
- Sulla LAN il collegamento usa **HTTP**, quindi non è cifrato. Anche la NVS non è cifrata in questa prova.
- Il prototipo conserva soltanto l’ultima richiesta per evitare di ristamparla immediatamente; questa protezione non sopravvive al reset.
- Una risposta IPP positiva conferma l’accettazione del job. La verifica del foglio resta distinta.

La pagina dimostrativa è conservata nella flash e inviata come flusso tramite `HTTPClient`. La futura ricezione di PDF e immagini dal browser dovrà mantenere il trasferimento a blocchi; non è ancora inclusa in questa versione.

## Struttura della repository

```text
.
├── docs/                       # Sito statico per GitHub Pages
│   ├── index.html
│   ├── app.js
│   └── style.css
├── firmware/
│   ├── firmware.ino            # Ponte ESP32, endpoint e stampa di prova
│   └── test_job.h              # Pagina URF e richiesta IPP nella flash
├── tools/
│   ├── check_bridge.py         # Verifica HTTP, CORS e accessi senza stampare
│   ├── test_autoconnect.cjs     # Verifica riconnessione e primo permesso
│   ├── generate_fixture.py     # Rigenera la pagina dimostrativa
│   └── verify_fixture.py       # Confronta i pixel decodificati da CUPS
└── README.md
```

Build, log locali, archivi, file `.env` e chiavi private sono esclusi da Git tramite [`.gitignore`](.gitignore).

## Verifiche per lo sviluppo

Dalla cartella della repository:

```bash
# Sintassi JavaScript e comportamento della riconnessione
node --check docs/app.js
node --test tools/test_autoconnect.cjs

# Generazione e decodifica indipendente della pagina URF
python3 tools/generate_fixture.py
python3 tools/verify_fixture.py

# Controlli del ponte, senza inviare una pagina stampabile
python3 tools/check_bridge.py http://IP_ESP32
```

Il controllo URF richiede `libcups` su Linux. Gli script Python usano la libreria standard.

Con Arduino CLI e il core installato:

```bash
arduino-cli compile --fqbn esp32:esp32:esp32 --build-path .build firmware
arduino-cli upload --fqbn esp32:esp32:esp32 --port PORTA_USB --input-dir .build
```

## Pubblicazione su GitHub Pages

Su GitHub: **Settings → Pages → Deploy from a branch → `main` → `/docs`**. La cartella contiene `.nojekyll`, quindi i file vengono serviti direttamente.

GitHub Free consente Pages da repository pubbliche. I piani compatibili consentono anche repository private; la visibilità del sito è distinta da quella del codice. [Documentazione Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).

## Prossimi passi

- [x] Verificare i formati reali della HP tramite IPP.
- [x] Stampare una pagina dall’ESP32 e controllarla su carta.
- [x] Preparare il sito diagnostico e gli endpoint protetti.
- [ ] Confermare il percorso GitHub Pages → Chrome → ESP32.
- [ ] Generare URF in JavaScript e confrontarlo con CUPS.
- [ ] Aggiungere immagini, PDF, anteprima e trasferimento a blocchi.
- [ ] Collaudare Android e iPhone.
- [ ] Configurare un nome locale, dopo la stampa completa.

Altri riferimenti: [Arduino ESP32](https://docs.espressif.com/projects/arduino-esp32/en/latest/installing.html) · [Implementazione raster CUPS](https://github.com/OpenPrinting/cups/blob/master/cups/raster-stream.c).
