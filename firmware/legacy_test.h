// Static test page sender and USB Wi-Fi configuration.
// Test only: one static page in flash, exposed as a stream to HTTPClient.
// HTTPClient reads at most its small transport buffer, not the whole job into RAM.
class JobStream : public Stream {
  size_t position = 0;
  uint8_t at(size_t n) { return n>=4 && n<8 ? (uint8_t)(requestId >> ((7-n)*8)) : pgm_read_byte(TEST_JOB+n); }
public:
  const uint32_t requestId=(esp_random()&0x7fffffffUL)|1;
  int available() override { return sizeof(TEST_JOB) - position; }
  int read() override { return available() ? at(position++) : -1; }
  int peek() override { return available() ? at(position) : -1; }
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
      if (head[0] <= 2 && id == job.requestId && status < 0x0100) {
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

