#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WebServer.h>
#include <esp_system.h>
#include "test_job.h"

// Test only: one static page in flash, exposed as a stream to HTTPClient.
// HTTPClient reads at most its small transport buffer, not the whole job into RAM.
class JobStream : public Stream {
  size_t position = 0;
public:
  int available() override { return sizeof(TEST_JOB) - position; }
  int read() override { return available() ? pgm_read_byte(TEST_JOB + position++) : -1; }
  int peek() override { return available() ? pgm_read_byte(TEST_JOB + position) : -1; }
  void flush() override {}
  size_t write(uint8_t) override { return 0; }
};

// HTTPClient decodes HTTP chunking before writing to this bounded sink.
class ResponseHead : public Stream {
public:
  uint8_t head[8] = {};
  size_t used = 0;
  int available() override { return 0; }
  int read() override { return -1; }
  int peek() override { return -1; }
  void flush() override {}
  size_t write(uint8_t b) override {
    if (used < sizeof(head)) head[used++] = b;
    return 1;
  }
  size_t write(const uint8_t* data, size_t length) override {
    for (size_t i = 0; i < length && used < sizeof(head); i++) head[used++] = data[i];
    return length;  // remaining attributes are deliberately discarded
  }
};

WebServer server(80);
const char* ALLOWED_ORIGIN = "https://gabrielegrazzini.github.io";
String pairKey;
String lastRequest;
String lastResult;
int lastHttp = 0;
Preferences prefs;
bool ready = false;

String line() {
  String result;
  while (true) {
    if (Serial.available()) {
      char c = Serial.read();
      if (c == '\n') return result;
      if (c != '\r' && result.length() < 128) result += c;
    }
    delay(10);
  }
}

void connectWifi(bool configure) {
  prefs.begin("print-wifi", false);
  String ssid = prefs.getString("ssid", "");
  String pass = prefs.getString("pass", "");
  if (configure || ssid.isEmpty()) {
    Serial.println("Nome rete Wi-Fi 2.4 GHz (invia con Nuova riga):");
    ssid = line();
    Serial.println("Password Wi-Fi (non viene ristampata):");
    pass = line();
  }
  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid.c_str(), pass.c_str());
  Serial.println("Connessione Wi-Fi...");
  uint32_t started = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - started < 25000) delay(100);
  ready = WiFi.status() == WL_CONNECTED;
  if (ready) {
    prefs.putString("ssid", ssid); prefs.putString("pass", pass);
    Serial.print("ESP32 IP: "); Serial.println(WiFi.localIP());
    Serial.println("Pronto. Invia P per stampare UNA pagina, W per riconfigurare Wi-Fi.");
  } else {
    Serial.println("Wi-Fi non connesso. Invia W per riprovare la configurazione.");
  }
  prefs.end();
}

String printTest() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Wi-Fi assente; invia W."); return "{\"ok\":false,\"message\":\"Wi-Fi assente\"}";
  }
  WiFiClient tcp;
  HTTPClient http;
  http.setConnectTimeout(5000);
  http.setTimeout(20000);
  http.setReuse(false);
  if (!http.begin(tcp, "http://192.168.1.46:631/ipp/print")) {
    Serial.println("Errore inizializzazione HTTP."); return "{\"ok\":false,\"message\":\"Connessione HP non inizializzata\"}";
  }
  http.addHeader("Content-Type", "application/ipp");
  JobStream job;
  Serial.printf("Invio %u byte, una pagina URF A4, 600 dpi...\n", (unsigned)sizeof(TEST_JOB));
  bool accepted = false;
  int ippStatus = -1;
  int code = http.sendRequest("POST", &job, sizeof(TEST_JOB));
  Serial.printf("HTTP: %d\n", code);
  if (code == 200) {
    // IPP success must be checked separately from HTTP success.
    ResponseHead response;
    int received = http.writeToStream(&response);
    const uint8_t* head = response.head;
    if (received >= 8 && response.used == 8) {
      uint16_t status = (uint16_t(head[2]) << 8) | head[3];
      ippStatus = status;
      uint32_t id = (uint32_t(head[4]) << 24) | (uint32_t(head[5]) << 16) |
                    (uint32_t(head[6]) << 8) | head[7];
      Serial.printf("Stato IPP: 0x%04x, request-id: %u\n", status, (unsigned)id);
      if (head[0] <= 2 && id == 1 && status < 0x0100) {
        accepted = true;
        Serial.println("Job accettato dalla HP. Verifica fisicamente il foglio ESP32 OK.");
      }
      else
        Serial.println("Risposta IPP inattesa o job rifiutato. Non riprovare automaticamente.");
    } else Serial.println("Risposta IPP incompleta. Esito incerto: controlla la stampante prima di riprovare.");
  } else {
    Serial.println("Invio non confermato. Controlla la HP prima di riprovare: il job potrebbe essere arrivato.");
  }
  http.end();
  return String("{\"ok\":") + (accepted ? "true" : "false") +
    ",\"http\":" + code + ",\"ipp\":" + ippStatus +
    ",\"message\":\"" + (accepted ? "La HP ha accettato una pagina ESP32 OK. Controlla il foglio." :
    "Esito non confermato. Controlla la HP prima di riprovare.") + "\"}";
}

bool allowOrigin(bool requireOrigin = false) {
  String origin = server.header("Origin");
  if ((requireOrigin && origin.isEmpty()) || (!origin.isEmpty() && origin != ALLOWED_ORIGIN)) {
    server.send(403, "application/json", "{\"ok\":false,\"message\":\"Origine non autorizzata\"}");
    return false;
  }
  server.sendHeader("Cache-Control", "no-store");
  server.sendHeader("Vary", "Origin");
  if (origin == ALLOWED_ORIGIN) {
    server.sendHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
    server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    server.sendHeader("Access-Control-Allow-Headers", "Authorization, X-Request-Id, Content-Type");
  }
  return true;
}

void startServer() {
  Preferences pairing;
  pairing.begin("print-pair", false);
  pairKey = pairing.getString("key", "");
  if (pairKey.length() != 32) {
    char hex[33];
    snprintf(hex, sizeof(hex), "%08lx%08lx%08lx%08lx", (unsigned long)esp_random(),
      (unsigned long)esp_random(), (unsigned long)esp_random(), (unsigned long)esp_random());
    pairKey = hex;
    pairing.putString("key", pairKey);
  }
  pairing.end();
  const char* headers[] = {"Origin", "Authorization", "X-Request-Id"};
  server.collectHeaders(headers, 3);
  server.on("/health", HTTP_OPTIONS, []() { if (allowOrigin(true)) server.send(204); });
  server.on("/test-print", HTTP_OPTIONS, []() { if (allowOrigin(true)) server.send(204); });
  server.on("/health", HTTP_GET, []() {
    if (!allowOrigin()) return;
    server.send(200, "application/json", String("{\"ok\":true,\"device\":\"stampa-casa\",\"version\":\"prova-02\",\"ip\":\"") +
      WiFi.localIP().toString() + "\",\"printer\":\"192.168.1.46\"}");
  });
  server.on("/test-print", HTTP_POST, []() {
    if (!allowOrigin(true)) return;
    if (server.header("Authorization") != "Bearer " + pairKey) {
      server.send(401, "application/json", "{\"ok\":false,\"message\":\"Codice di abbinamento errato\"}"); return;
    }
    String request = server.header("X-Request-Id");
    if (request.length() != 32) {
      server.send(400, "application/json", "{\"ok\":false,\"message\":\"Identificatore richiesta mancante\"}"); return;
    }
    for (size_t i = 0; i < request.length(); i++) {
      if (!isxdigit((unsigned char)request[i])) {
        server.send(400, "application/json", "{\"ok\":false,\"message\":\"Identificatore richiesta non valido\"}"); return;
      }
    }
    if (request == lastRequest) { server.send(lastHttp, "application/json", lastResult); return; }
    lastRequest = request;
    lastResult = "{\"ok\":false,\"message\":\"Esito precedente incerto: controlla la HP\"}";
    lastHttp = 409;
    lastResult = printTest();
    lastHttp = lastResult.startsWith("{\"ok\":true") ? 200 : 502;
    server.send(lastHttp, "application/json", lastResult);
  });
  server.onNotFound([]() {
    if (allowOrigin()) server.send(404, "application/json", "{\"ok\":false,\"message\":\"Percorso non trovato\"}");
  });
  server.begin();
  Serial.println("HTTP pronto sulla porta 80. K mostra il codice di abbinamento via USB.");
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("\nProva 02 HP M1217nfw - nessuna stampa automatica all'avvio.");
  connectWifi(false);
  startServer();
}

void loop() {
  server.handleClient();
  if (Serial.available()) {
    String command = line(); command.trim();
    if (command.equalsIgnoreCase("P")) printTest();
    else if (command.equalsIgnoreCase("K")) Serial.println("PAIR_KEY=" + pairKey);
    else if (command.equalsIgnoreCase("W")) connectWifi(true);
    else Serial.println("Comandi: P = una pagina; W = configura Wi-Fi.");
  }
  delay(10);
}
