/** Pure circuit logic (no Three.js). A pin id is "socket:PIN"; a wire is [idA, idB]. */

const INPUT_ONLY = new Set(['VP', 'VN', 'D34', 'D35']);
const GROUND = /^(GND(\.\d)?|BAT-)$/;
const SUPPLIES = { 'battery:BAT+': 'BAT', 'l298n:12V': null, 'l298n:5V': '5V', 'esp32:3V3': '3V3' };

export const pinName = (id) => id.slice(id.indexOf(':') + 1);
export const isGround = (id) => GROUND.test(pinName(id));
export const isGpio = (id) => id.startsWith('esp32:') && /^(D\d+|VP|VN|TX\d|RX\d)$/.test(pinName(id));
export const isPower = (id) => /^(BAT\+|12V|5V|3V3|VIN|VCC)$/.test(pinName(id));

export function buildNets(wires) {
  const parent = new Map();
  const find = (id) => {
    if (!parent.has(id)) parent.set(id, id);
    while (parent.get(id) !== id) id = parent.get(id);
    return id;
  };
  const join = (a, b) => parent.set(find(a), find(b));
  join('esp32:GND.1', 'esp32:GND.2'); // connected on the board
  wires.forEach(([a, b]) => join(a, b));
  const members = (id) => {
    const root = find(id);
    return [...parent.keys()].filter((other) => find(other) === root);
  };
  return { same: (a, b) => find(a) === find(b), members };
}

/** Why this wire must be refused, or null if it can be made. */
export function refusal(wires, a, b) {
  if (a === b) return 'That is the same pin.';
  if (a.split(':')[0] === b.split(':')[0]) return 'Pick a pin on a different part.';
  if ((pinName(a) === 'U.FL') !== (pinName(b) === 'U.FL')) return 'U.FL only takes the antenna coax.';
  const nets = buildNets(wires);
  if (nets.same(a, b)) return 'These pins are already connected.';
  const merged = [...nets.members(a), ...nets.members(b)];
  const rails = new Set(merged.map((id) => SUPPLIES[id]).filter(Boolean));
  if (rails.size && merged.some(isGround)) return 'Refused: that would short power to ground.';
  if (rails.size > 1) return 'Refused: that joins two different voltages.';
  if ((rails.has('BAT') || rails.has('5V')) && merged.some(isGpio)) return 'Refused: more than 3.3 V would damage that ESP32 pin.';
  return null;
}

/**
 * What works with these wires. `present` is the set of mounted socket ids.
 * The result also carries the GPIO map that the firmware and physics use.
 */
export function evaluate(wires, present) {
  const nets = buildNets(wires);
  const checks = [];
  const io = { motors: {} };
  const has = (...ids) => ids.every((id) => present.has(id));
  const check = (label, problem) => {
    checks.push({ label, ok: !problem, message: problem ?? 'OK' });
    return !problem;
  };
  // An ESP32 with no battery or driver (a standalone project) is powered over USB.
  const usbOnly = present.has('esp32') && !present.has('battery') && !present.has('l298n');
  const grounded = (id) => nets.same(id, 'battery:BAT-') || (usbOnly && nets.same(id, 'esp32:GND.1'));
  const gpio = (id) => {
    const pin = nets.members(id).find(isGpio);
    if (!pin) return null;
    const name = pinName(pin);
    return { name, number: { VP: 36, VN: 39, TX0: 1, RX0: 3, TX2: 17, RX2: 16 }[name] ?? Number(name.slice(1)) };
  };
  const outputProblem = (signal, label) => {
    if (!signal) return `${label} needs a GPIO`;
    if (INPUT_ONLY.has(signal.name)) return `${signal.name} is input only`;
    return null;
  };

  const driver = has('l298n', 'battery') && nets.same('l298n:12V', 'battery:BAT+') && grounded('l298n:GND');
  if (present.has('l298n')) {
    check('Motor power', driver ? null : 'Wire battery BAT+ to 12V and BAT- to GND');
  }

  const fromFive = driver && nets.same('esp32:VIN', 'l298n:5V');
  const fromBattery = present.has('battery') && nets.same('esp32:VIN', 'battery:BAT+');
  const esp = present.has('esp32') && (usbOnly || (grounded('esp32:GND.1') && (fromFive || fromBattery)));
  io.esp = esp;
  if (present.has('esp32')) check('ESP32 power', esp ? null : 'Wire 5V to VIN and share GND with the battery');

  for (const [motor, label] of [['motorL', 'Left motor'], ['motorR', 'Right motor']]) {
    if (!present.has(motor)) continue;
    let problem = 'Wire M+ and M- to one output pair';
    for (const [out1, out2, in1, in2, en] of [['OUT1', 'OUT2', 'IN1', 'IN2', 'ENA'], ['OUT3', 'OUT4', 'IN3', 'IN4', 'ENB']]) {
      const forward = nets.same(`${motor}:M+`, `l298n:${out1}`) && nets.same(`${motor}:M-`, `l298n:${out2}`);
      const reverse = nets.same(`${motor}:M+`, `l298n:${out2}`) && nets.same(`${motor}:M-`, `l298n:${out1}`);
      if (!forward && !reverse) continue;
      const a = gpio(`l298n:${forward ? in1 : in2}`);
      const b = gpio(`l298n:${forward ? in2 : in1}`);
      const enable = gpio(`l298n:${en}`);
      problem = !driver ? 'Driver has no power' : !esp ? 'ESP32 has no power'
        : outputProblem(a, in1) ?? outputProblem(b, in2) ?? (enable && outputProblem(enable, en));
      // An unwired enable pin keeps its jumper cap, so the channel is always on.
      if (!problem) io.motors[motor] = { a: a.number, b: b.number, en: enable?.number ?? null };
    }
    check(label, problem);
  }

  const supply = (part, rail) => {
    const source = rail === '5V' ? 'l298n:5V' : 'esp32:3V3';
    if (!esp) return 'ESP32 has no power';
    if (!nets.same(`${part}:VCC`, source) || (rail === '5V' && !driver)) return `VCC needs ${rail}`;
    return grounded(`${part}:GND`) ? null : 'GND is not connected';
  };

  if (present.has('hcsr04')) {
    const trig = gpio('hcsr04:TRIG');
    let problem = supply('hcsr04', '5V') ?? outputProblem(trig, 'TRIG');
    let echo = null;
    if (!problem && gpio('hcsr04:ECHO')) problem = 'ECHO is 5 V: route it through the divider';
    if (!problem) {
      echo = gpio('divider:OUT');
      if (!present.has('divider') || !nets.same('hcsr04:ECHO', 'divider:IN')) problem = 'Wire ECHO to divider IN';
      else if (!grounded('divider:GND')) problem = 'Divider GND is not connected';
      else if (!echo) problem = 'Wire divider OUT to a GPIO';
    }
    if (!problem) io.sonar = { trig: trig.number, echo: echo.number };
    check('Ultrasonic', problem);
  }

  if (present.has('servo')) {
    const signal = gpio('servo:SIG');
    const problem = supply('servo', '5V') ?? outputProblem(signal, 'SIG');
    if (!problem) io.servo = signal.number;
    check('Servo', problem);
  }
  if (present.has('dht22')) {
    const data = gpio('dht22:DATA');
    const problem = supply('dht22', '3V3') ?? outputProblem(data, 'DATA');
    if (!problem) io.dht = data.number;
    check('DHT22', problem);
  }
  if (present.has('oled')) {
    const scl = gpio('oled:SCL');
    const sda = gpio('oled:SDA');
    const problem = supply('oled', '3V3') ?? outputProblem(scl, 'SCL') ?? outputProblem(sda, 'SDA');
    if (!problem) io.oled = { scl: scl.number, sda: sda.number };
    check('OLED', problem);
  }
  if (present.has('antenna')) {
    io.antenna = nets.same('antenna:U.FL', 'esp32:U.FL');
    check('Antenna', io.antenna ? null : 'Connect U.FL to U.FL');
  }

  // Parts placed from the 3D Builder (ids like led1).
  io.leds = [];
  io.buzzers = [];
  io.buttons = [];
  const ids = (kind) => [...present].filter((id) => id.replace(/\d+$/, '') === kind && /\d$/.test(id));
  for (const id of ids('led')) {
    let signal = null;
    let problem;
    for (const resistor of ids('resistor')) {
      for (const [near, far] of [['A', 'B'], ['B', 'A']]) {
        if (!signal && nets.same(`${resistor}:${far}`, `${id}:A`) && gpio(`${resistor}:${near}`)) signal = gpio(`${resistor}:${near}`);
      }
    }
    if (!esp) problem = 'ESP32 has no power';
    else if (!grounded(`${id}:K`)) problem = 'Wire K (cathode) to GND';
    else if (gpio(`${id}:A`)) problem = 'No resistor: this LED would burn out. Put a resistor between the GPIO and A';
    else if (!signal) problem = 'Wire A through a resistor to a GPIO';
    else problem = outputProblem(signal, 'LED');
    if (!problem) io.leds.push({ id, pin: signal.number });
    check(`LED ${id}`, problem);
  }
  for (const id of ids('buzzer')) {
    const signal = gpio(`${id}:+`);
    const problem = !esp ? 'ESP32 has no power' : !grounded(`${id}:-`) ? 'Wire - to GND' : outputProblem(signal, '+');
    if (!problem) io.buzzers.push({ id, pin: signal.number });
    check(`Buzzer ${id}`, problem);
  }
  for (const id of ids('button')) {
    const signal = gpio(`${id}:A`);
    const problem = !esp ? 'ESP32 has no power' : !grounded(`${id}:B`) ? 'Wire B to GND (the pin reads LOW when pressed)' : !signal ? 'Wire A to a GPIO' : null;
    if (!problem) io.buttons.push({ id, pin: signal.number });
    check(`Button ${id}`, problem);
  }

  const warnings = [];
  const used = new Set(wires.flat());
  if (used.has('esp32:D12')) warnings.push('D12 is a boot strapping pin: if held high at reset, a real board will not boot.');
  if (used.has('esp32:TX0') || used.has('esp32:RX0')) warnings.push('TX0/RX0 are shared with USB serial uploads.');
  return { checks, warnings, io };
}

/** A safe standard circuit. Wires to parts that are not mounted are skipped by the caller. */
export const AUTO_WIRES = [
  ['battery:BAT+', 'l298n:12V'], ['battery:BAT-', 'l298n:GND'], ['l298n:GND', 'esp32:GND.1'], ['l298n:5V', 'esp32:VIN'],
  ['l298n:OUT1', 'motorL:M+'], ['l298n:OUT2', 'motorL:M-'], ['l298n:OUT3', 'motorR:M+'], ['l298n:OUT4', 'motorR:M-'],
  ['esp32:D26', 'l298n:IN1'], ['esp32:D27', 'l298n:IN2'], ['esp32:D14', 'l298n:IN3'], ['esp32:D13', 'l298n:IN4'],
  ['esp32:D25', 'l298n:ENA'], ['esp32:D33', 'l298n:ENB'],
  ['esp32:U.FL', 'antenna:U.FL'],
  ['l298n:5V', 'hcsr04:VCC'], ['esp32:GND.2', 'hcsr04:GND'], ['esp32:D18', 'hcsr04:TRIG'],
  ['hcsr04:ECHO', 'divider:IN'], ['divider:OUT', 'esp32:D19'], ['divider:GND', 'esp32:GND.2'],
  ['l298n:5V', 'servo:VCC'], ['esp32:GND.2', 'servo:GND'], ['esp32:D23', 'servo:SIG'],
  ['esp32:3V3', 'dht22:VCC'], ['esp32:GND.2', 'dht22:GND'], ['esp32:D4', 'dht22:DATA'],
  ['esp32:3V3', 'oled:VCC'], ['esp32:GND.2', 'oled:GND'], ['esp32:D22', 'oled:SCL'], ['esp32:D21', 'oled:SDA'],
];
