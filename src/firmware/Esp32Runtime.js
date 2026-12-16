/** Runs a compiled sketch in simulated time and holds GPIO and Serial state. */
import { compile } from './compiler.js';

const BUDGET = 3000; // loop passes per frame
const OUTPUT_PINS = new Set([1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33]);
const SERIAL_LIMIT = 4000;

export class Esp32Runtime {
  /** `measureEcho(pin, trigger)` returns a pulse length in microseconds, or 0. */
  constructor(measureEcho) {
    this.measureEcho = measureEcho;
    this.serial = '';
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
    this.triggered = new Set();
    this.baud = 0;
    this.budget = BUDGET;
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
    return this.gpio[pin] ? 1 : 0;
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
