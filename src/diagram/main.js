/** 2D circuit diagram: tap one pin, then another, to wire them. */
import { AUTO_WIRES, evaluate, isGround, isPower, refusal } from '../wiring/netlist.js';
import { BUILD_KEY, WIRES_KEY, loadList, saveList } from '../store.js';
import { bindBack } from '../screen.js';
import { IOT_PINS, autoIot, placedParts } from '../wiring/iotParts.js';

const WIDTH = 1340;
let HEIGHT = 900;
const ROW = 28;
const COLORS = ['#ca8a04', '#16a34a', '#2563eb', '#ea580c', '#9333ea', '#0891b2', '#db2777', '#4f46e5'];

/** Box positions on the sheet. Keys match the 3D socket ids; pins face left or right. */
const PARTS = {
  motorL: { title: 'Left motor', x: 30, y: 60, w: 110, right: ['M+', 'M-'] },
  motorR: { title: 'Right motor', x: 30, y: 200, w: 110, right: ['M+', 'M-'] },
  wheelL: null,
  wheelR: null,
  caster: null,
  l298n: { title: 'L298N driver', x: 260, y: 60, w: 160, left: ['OUT1', 'OUT2', 'OUT3', 'OUT4'],
    right: ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB', '12V', 'GND', '5V'] },
  battery: { title: 'Battery 7.4 V', x: 260, y: 440, w: 160, right: ['BAT+', 'BAT-'] },
  esp32: { title: 'ESP32 DevKit (32U)', x: 570, y: 60, w: 170,
    left: ['EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'D13', 'GND.1', 'VIN'],
    right: ['U.FL', 'D23', 'D22', 'TX0', 'RX0', 'D21', 'D19', 'D18', 'D5', 'TX2', 'RX2', 'D4', 'D2', 'D15', 'GND.2', '3V3'] },
  antenna: { title: '2.4 GHz antenna', x: 940, y: 20, w: 160, left: ['U.FL'] },
  oled: { title: 'OLED 128x64', x: 940, y: 100, w: 160, left: ['GND', 'VCC', 'SCL', 'SDA'] },
  servo: { title: 'SG90 servo', x: 940, y: 255, w: 160, left: ['SIG', 'VCC', 'GND'] },
  dht22: { title: 'DHT22', x: 940, y: 382, w: 160, left: ['VCC', 'DATA', 'NC', 'GND'] },
  hcsr04: { title: 'HC-SR04', x: 940, y: 537, w: 160, left: ['VCC', 'TRIG', 'ECHO', 'GND'] },
  divider: { title: 'Echo divider 1k/2k', x: 940, y: 692, w: 160, left: ['IN', 'OUT', 'GND'] },
};
const ALL = Object.keys(PARTS);
const ROVER = new Set(ALL);
const boxHeight = (part) => 34 + Math.max(part.left?.length ?? 0, part.right?.length ?? 0) * ROW;

const PINS = new Map();
let placed = [];

/** Rebuild the pin table. Parts placed from the 3D Builder get boxes in a column on the right. */
function layout() {
  for (const id of Object.keys(PARTS)) if (!ROVER.has(id)) delete PARTS[id];
  placed = placedParts();
  let y = 20;
  for (const { id, kind } of placed) {
    PARTS[id] = { title: kind === 'resistor' ? `${id} 220 \u03a9` : id, x: 1170, y, w: 150, left: IOT_PINS[kind] };
    y += boxHeight(PARTS[id]) + 16;
  }
  HEIGHT = Math.max(900, y + 20);
  PINS.clear();
  for (const [id, part] of Object.entries(PARTS)) {
    if (!part) continue;
    for (const [side, dir] of [['left', -1], ['right', 1]]) {
      (part[side] ?? []).forEach((name, i) => PINS.set(`${id}:${name}`, {
        part: id, name, dir, x: dir < 0 ? part.x : part.x + part.w, y: part.y + 42 + i * ROW,
      }));
    }
  }
}

const $ = (id) => document.getElementById(id);
bindBack($('back'));
const svg = $('diagram');
let present;
let wires;
let pending = null;
let selected = null;
let message = '';
let zoom = 1;

function load() {
  layout();
  present = new Set([...loadList(BUILD_KEY).filter((id) => ROVER.has(id)), ...placed.map((part) => part.id)]);
  if (placed.length) present.add('esp32'); // a project with circuit parts always has an ESP32 (USB powered)
  wires = [];
  for (const [a, b] of loadList(WIRES_KEY)) {
    if (has(a) && has(b) && !refusal(wires, a, b)) wires.push([a, b]);
  }
  pending = selected = null;
}
const has = (pin) => PINS.has(pin) && present.has(PINS.get(pin).part);

function element(tag, attributes = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

/** Right-angled path that goes round the boxes instead of through them. */
function route(a, b, index) {
  const out = 14 + (index % 14) * 8;
  const from = a.x + a.dir * out;
  const to = b.x + b.dir * out;
  const boxes = [...present].map((id) => PARTS[id]).filter(Boolean);
  const blocked = (x1, x2, y) => boxes.some((box) =>
    y > box.y && y < box.y + boxHeight(box) && Math.max(x1, x2) > box.x + 1 && Math.min(x1, x2) < box.x + box.w - 1);

  // One vertical run is enough when both horizontal legs are clear.
  const middles = a.dir === b.dir
    ? [a.dir > 0 ? Math.max(from, to) : Math.min(from, to)]
    : [from, to];
  const middle = middles.find((x) => !blocked(a.x, x, a.y) && !blocked(x, b.x, b.y));
  if (middle !== undefined) return `M${a.x} ${a.y}H${middle}V${b.y}H${b.x}`;

  const lane = 776 + (index % 15) * 8;
  return `M${a.x} ${a.y}H${from}V${lane}H${to}V${b.y}H${b.x}`;
}

function color(a, b, index) {
  if (isGround(a) || isGround(b)) return '#111827';
  if (isPower(a) || isPower(b)) return '#dc2626';
  return COLORS[index % COLORS.length];
}

function draw() {
  svg.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`);
  svg.replaceChildren();

  for (const id of present) {
    const part = PARTS[id];
    if (!part) continue;
    const group = element('g', { class: 'part' },
      element('rect', { x: part.x, y: part.y, width: part.w, height: boxHeight(part), rx: 8 }),
      element('text', { class: 'title', x: part.x + part.w / 2, y: part.y + 19, 'text-anchor': 'middle' }, part.title));
    svg.append(group);
  }

  wires.forEach(([a, b], index) => {
    const d = route(PINS.get(a), PINS.get(b), index);
    const wire = element('g', { class: `wire${selected === index ? ' selected' : ''}` },
      element('path', { class: 'grab', d }),
      element('path', { class: 'line', d, stroke: color(a, b, index) }),
      element('title', {}, `${a.replace(':', ' ')} → ${b.replace(':', ' ')}`));
    wire.addEventListener('click', () => {
      selected = index;
      pending = null;
      message = `Selected ${a.replace(':', ' ')} → ${b.replace(':', ' ')}. Press "Delete wire" to remove it.`;
      render();
    });
    svg.append(wire);
  });

  for (const [id, pin] of PINS) {
    if (!present.has(pin.part)) continue;
    const width = PARTS[pin.part].w / 2 - 4;
    const group = element('g', { class: `pin${pending === id ? ' active' : ''}`, 'data-pin': id, role: 'button', tabindex: 0 },
      element('rect', { class: 'hit', x: pin.dir < 0 ? pin.x + 1 : pin.x - width - 1, y: pin.y - 13, width, height: 26, rx: 5 }),
      element('circle', { cx: pin.x, cy: pin.y, r: 5 }),
      element('text', { x: pin.x - pin.dir * 10, y: pin.y + 4, 'text-anchor': pin.dir < 0 ? 'start' : 'end' }, pin.name));
    group.addEventListener('click', () => choose(id));
    group.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(id); }
    });
    svg.append(group);
  }
}

function render() {
  draw();
  const missing = ALL.filter((id) => PARTS[id] && !present.has(id)).length;
  $('addParts').hidden = missing === 0;
  $('remove').disabled = selected === null;
  $('hint').textContent = message || (present.size
    ? 'Tap a pin, then tap the pin to connect it to. Tap a wire to select it.'
    : 'No parts yet. Press "Add all parts", or mount them in the 3D Lab.');

  const { checks, warnings } = evaluate(wires, present);
  const items = [
    ...checks.map((c) => [c.ok ? 'ok' : 'bad', `${c.ok ? '✓' : '✗'} ${c.label}: ${c.message}`]),
    ...warnings.map((w) => ['warn', `! ${w}`]),
  ];
  $('summary').textContent = `Checks: ${checks.filter((c) => c.ok).length}/${checks.length} working`;
  $('checks').replaceChildren(...items.map(([className, text]) => {
    const item = document.createElement('li');
    item.className = className;
    item.textContent = text;
    return item;
  }));
}

function commit(text) {
  message = text;
  saveList(WIRES_KEY, wires);
  render();
}

function choose(id) {
  selected = null;
  if (!pending || pending === id) {
    pending = pending === id ? null : id;
    message = pending ? `${id.replace(':', ' ')} selected. Now tap the other end.` : '';
    render();
    return;
  }
  const problem = refusal(wires, pending, id);
  if (!problem) wires.push([pending, id]);
  pending = null;
  commit(problem ?? 'Wire added.');
}

$('addParts').addEventListener('click', () => {
  present = new Set([...ALL, ...placed.map((part) => part.id)]);
  saveList(BUILD_KEY, ALL);
  commit('All parts added to the rover.');
});
$('autoWire').addEventListener('click', () => {
  wires = [];
  for (const [a, b] of [...AUTO_WIRES, ...autoIot(placed)]) if (has(a) && has(b) && !refusal(wires, a, b)) wires.push([a, b]);
  pending = selected = null;
  commit(present.size ? `Auto-wired ${wires.length} connections.` : 'Add parts first.');
});
$('remove').addEventListener('click', () => {
  wires.splice(selected, 1);
  selected = null;
  commit('Wire removed.');
});
$('clear').addEventListener('click', () => {
  wires = [];
  pending = selected = null;
  commit('All wires removed.');
});

function setZoom(value) {
  zoom = Math.min(2.5, Math.max(0.3, value));
  svg.setAttribute('width', WIDTH * zoom);
  svg.setAttribute('height', HEIGHT * zoom);
}
const fitZoom = () => Math.min($('sheet').clientWidth / WIDTH, $('sheet').clientHeight / HEIGHT);
$('zoomIn').addEventListener('click', () => setZoom(zoom * 1.25));
$('zoomOut').addEventListener('click', () => setZoom(zoom / 1.25));
$('fit').addEventListener('click', () => setZoom(fitZoom()));

const small = matchMedia('(max-width: 800px)').matches;
if (small) $('checksBox').open = false;
load();
render();
// On phones, start large enough to tap; the sheet scrolls.
setZoom(small ? 0.75 : fitZoom());
addEventListener('pageshow', (e) => { if (e.persisted) { load(); message = ''; render(); } });
