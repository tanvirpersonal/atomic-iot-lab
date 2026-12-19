/** Runs a compiled sketch in simulated time and holds GPIO and Serial state. */
import { compile } from './compiler.js';
import { SSID } from '../simulation/WifiSimulator.js';

const BUDGET = 3000; // loop passes per frame
const OUTPUT_PINS = new Set([1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33]);
const SERIAL_LIMIT = 4000;

export class Esp32Runtime {
  /** `measureEcho(pin, trigger)` returns a pulse length in microseconds, or 0. */
  constructor(measureEcho, network = null, board = null) {
    this.board = board; // { io(), climate() }: what is wired, and the room
    this.screenVersion = 0;
    this.measureEcho = measureEcho;
    this.network = network; // { link(), cloud }
    this.serial = '';
    this.pressed = new Set(); // GPIO numbers whose button is held down (set by the lab)
    this.stop();
  }

  start(source) {
    this.stop();
    this.serial = '';
    this.error = '';
    try {
      const sketch = compile(source)(this);
      this.program = (function* main() {
        yield* sketch.setup();
        for (;;) {
          yield* sketch.loop();
          yield 1;
        }
      })();
      this.running = true;
    } catch (error) {
      this.fail(error);
    }
    return this.running;
  }

  stop() {
    this.program = null;
    this.running = false;
    this.now = 0;
    this.wake = 0;
    this.modes = {};
    this.gpio = {}; // pin -> 0..1 for outputs
    this.tones = {}; // pin -> { frequency, until }
    this.triggered = new Set();
    this.baud = 0;
    this.budget = BUDGET;
    this.wifi = null; // { ssid, readyAt } after WiFi.begin()
    this.response = '';
    this.servoPin = null;
    this.servoAngle = 90;
    this.dhtPin = null;
    this.dhtReady = false;
    this.i2c = { sda: 21, scl: 22 };
    this.draft = { items: [], x: 0, y: 0, size: 1 };
    this.screen = [];
    this.screenVersion++;
  }

  fail(error) {
    this.stop();
    this.error = error instanceof RangeError ? 'The sketch ran out of memory (endless recursion?)' : error.message;
  }

  /** Advance the sketch by dt seconds. */
  step(dt) {
    if (!this.running) return;
    const target = this.now + dt * 1000;
    this.budget = BUDGET;
    try {
      let resumes = 0;
      while (this.wake <= target && resumes++ < 200) {
        this.now = Math.max(this.now, this.wake);
        const { value, done } = this.program.next();
        if (done) return this.stop();
        if (value === 0 && this.budget < 0) break; // busy loop: give the frame back
        this.wake = this.now + value;
      }
      this.now = target;
    } catch (error) {
      this.fail(error);
    }
  }

  // Built-ins called by the sketch.
  pinMode(pin, mode) {
    this.modes[pin] = mode;
    if (mode === 1) this.gpio[pin] = 0;
    else delete this.gpio[pin];
  }
  digitalWrite(pin, value) {
    if (this.modes[pin] !== 1 || !OUTPUT_PINS.has(pin)) return;
    if (value && !this.gpio[pin]) this.triggered.add(pin);
    this.gpio[pin] = value ? 1 : 0;
  }
  digitalRead(pin) {
    if (this.modes[pin] === 1 || this.modes[pin] === undefined) return this.gpio[pin] ? 1 : 0;
    if (this.pressed.has(pin)) return 0; // the button shorts the pin to GND
    return this.modes[pin] === 2 ? 1 : 0; // INPUT_PULLUP idles high; a bare INPUT floats (read as low)
  }
  tone(pin, frequency, duration = 0) {
    if (!OUTPUT_PINS.has(pin)) return;
    this.modes[pin] = 1;
    this.tones[pin] = { frequency: this.constrain(frequency, 31, 20000), until: duration > 0 ? this.now + duration : Infinity };
  }
  noTone(pin) { delete this.tones[pin]; }
  /** Pitch (Hz) this pin is making now: a tone(), or 2.7 kHz while an active buzzer is driven high. */
  pitch(pin) {
    const tone = this.tones[pin];
    if (tone && tone.until > this.now) return tone.frequency;
    return this.gpio[pin] > 0 ? 2700 : 0;
  }
  analogWrite(pin, value) {
    if (!OUTPUT_PINS.has(pin)) return;
    this.modes[pin] = 1;
    this.gpio[pin] = Math.max(0, Math.min(255, value)) / 255;
  }
  analogRead() {
    return 0; // no analog sensor is available yet
  }
  pulseIn(pin) {
    return Math.round(this.measureEcho(pin, this.triggered));
  }
  millis() { return Math.floor(this.now); }
  micros() { return Math.floor(this.now * 1000); }
  serialBegin(baud) { this.baud = baud; }
  print(text) {
    if (!this.baud) return;
    const shown = this.baud === 115200 ? text : text.replace(/[^\n]/g, '?');
    this.serial = (this.serial + shown).slice(-SERIAL_LIMIT);
  }
  // Servo, DHT22 and OLED. Each works only if the wiring matches the pins in the code.
  servo_attach(pin) { this.servoPin = pin; }
  servo_write(angle) {
    if (this.servoPin !== null && this.servoPin === this.board.io().servo) this.servoAngle = this.constrain(angle, 0, 180);
  }
  servo_read() { return this.servoAngle; }
  dht_pin(pin) { this.dhtPin = pin; }
  dht_begin() { this.dhtReady = true; }
  dhtValue(key) {
    const ok = this.dhtReady && this.dhtPin !== null && this.dhtPin === this.board.io().dht;
    return ok ? this.board.climate()[key] : NaN;
  }
  dht_readTemperature() { return this.dhtValue('temperature'); }
  dht_readHumidity() { return this.dhtValue('humidity'); }
  isnan(value) { return Number.isNaN(value); }
  Wire_begin(sda = 21, scl = 22) { this.i2c = { sda, scl }; }
  oledWired() {
    const { oled } = this.board.io();
    return Boolean(oled) && oled.sda === this.i2c.sda && oled.scl === this.i2c.scl;
  }
  display_begin() { return this.oledWired(); }
  display_clearDisplay() { Object.assign(this.draft, { items: [], x: 0, y: 0 }); }
  display_setCursor(x, y) { Object.assign(this.draft, { x, y }); }
  display_setTextSize(size) { this.draft.size = this.constrain(size, 1, 4); }
  display_setTextColor() {}
  display_print(text) {
    const d = this.draft;
    text.split('\n').forEach((line, i) => {
      if (i) { d.x = 0; d.y += 8 * d.size; }
      if (line && d.items.length < 64 && d.y < 64) d.items.push({ text: line.slice(0, 32), x: d.x, y: d.y, size: d.size });
      d.x += line.length * 6 * d.size;
    });
  }
  display_println(text = '') { this.display_print(`${text}\n`); }
  display_display() {
    if (!this.oledWired()) return;
    this.screen = this.draft.items.map((item) => ({ ...item }));
    this.screenVersion++;
  }

  // Wi-Fi, HTTP and MQTT.
  WiFi_begin(ssid) {
    this.wifi = { ssid, readyAt: this.now + 1200 };
  }
  WiFi_status() {
    if (!this.wifi) return 0;
    if (this.wifi.ssid !== SSID) return 1;
    if (!this.network.link().connected) {
      this.wifi.readyAt = this.now + 800; // reconnects shortly after coming back
      return 6;
    }
    return this.now >= this.wifi.readyAt ? 3 : 6;
  }
  WiFi_RSSI() {
    return this.WiFi_status() === 3 ? this.network.link().rssi : 0;
  }
  WiFi_localIP() {
    return this.WiFi_status() === 3 ? '192.168.4.2' : '0.0.0.0';
  }
  http_begin(url) { this.url = url; }
  http_addHeader() {}
  http_end() { this.response = ''; }
  http_getString() { return this.response; }
  /** One request and reply. Returns an HTTP status, or -1 if it failed. */
  *request(label) {
    if (this.WiFi_status() !== 3) return -1;
    const { cloud } = this.network;
    const link = this.network.link();
    const sent = cloud.transfer(link, true, label);
    yield link.latency;
    return sent && cloud.transfer(this.network.link(), false, null) ? 200 : -1;
  }
  *http_POST(body) {
    return yield* this.request(`POST ${body}`);
  }
  *http_GET() {
    const status = yield* this.request(null);
    this.response = status === 200 ? this.network.cloud.desired : '';
    return status;
  }
  mqtt_setServer() {}
  mqtt_connect() { return this.WiFi_status() === 3; }
  *mqtt_publish(topic, message) {
    if (this.WiFi_status() !== 3) return false;
    const link = this.network.link();
    const sent = this.network.cloud.transfer(link, true, `MQTT ${topic} ${message}`);
    yield link.latency;
    return sent;
  }

  text(value, type) {
    if (type === 'float') return Number(value).toFixed(2);
    if (type === 'char') return String.fromCharCode(value);
    return String(Number(value));
  }
  map(x, inMin, inMax, outMin, outMax) {
    return this.div((x - inMin) * (outMax - outMin), inMax - inMin) + outMin;
  }
  constrain(x, low, high) { return Math.min(Math.max(x, low), high); }
  min(a, b) { return Math.min(a, b); }
  max(a, b) { return Math.max(a, b); }
  abs(a) { return Math.abs(a); }
  random(a, b) {
    const [low, high] = b === undefined ? [0, a] : [a, b];
    return Math.floor(low + Math.random() * Math.max(0, high - low));
  }
  randomSeed() {}
  div(a, b) {
    if (b === 0) throw new Error('Division by zero');
    return Math.trunc(a / b);
  }
  mod(a, b) {
    if (b === 0) throw new Error('Division by zero');
    return a % b;
  }
  index(array, i) {
    if (i < 0 || i >= array.length) throw new Error(`Array index ${i} is out of range`);
    return i;
  }
  array(size, items, empty) {
    if (size < 0 || size > 10000) throw new Error('Array size must be 0 to 10000');
    return Array.from({ length: size }, (_, i) => items[i] ?? empty);
  }
}
