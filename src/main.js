import * as THREE from 'three';
import { SceneManager } from './scene/SceneManager.js';
import { TerrainManager, SURFACES } from './scene/TerrainManager.js';
import { AssemblySystem, SOCKETS } from './hardware/AssemblySystem.js';
import { PARTS } from './hardware/ComponentFactory.js';
import { WiringSystem } from './wiring/WiringSystem.js';

const $ = (id) => document.getElementById(id);

const state = { mode: 'explore', selection: null, surface: 'dirt', rockCount: 160, seed: 7 };

const sceneManager = new SceneManager($('viewport'));
const terrain = new TerrainManager(sceneManager.scene, state);
const assembly = new AssemblySystem(sceneManager.scene);
sceneManager.onUpdate((dt) => assembly.update(dt));
const wiring = new WiringSystem(assembly);

// HUD
for (const [key, { label }] of Object.entries(SURFACES)) {
  $('surface').add(new Option(label, key, false, key === state.surface));
}
$('rockCount').value = state.rockCount;
$('rockCountOut').value = state.rockCount;

$('surface').addEventListener('change', (e) => {
  state.surface = e.target.value;
  terrain.setSurface(state.surface);
});
$('rockCount').addEventListener('input', (e) => {
  state.rockCount = Number(e.target.value);
  $('rockCountOut').value = state.rockCount;
  terrain.scatterRocks(state.rockCount, state.seed);
});
$('reseed').addEventListener('click', () => {
  state.seed += 1;
  terrain.scatterRocks(state.rockCount, state.seed);
});
document.querySelectorAll('[data-view]').forEach((button) => {
  button.addEventListener('click', () => sceneManager.setView(button.dataset.view));
});

const phone = matchMedia('(max-width: 700px)');

function fitSheet() {
  sceneManager.setBottomInset(phone.matches ? $('panel').offsetHeight : 0);
}

function setPanel(open) {
  $('panel').classList.toggle('collapsed', !open);
  $('panelToggle').setAttribute('aria-expanded', String(open));
}
new ResizeObserver(fitSheet).observe($('panel'));
phone.addEventListener('change', fitSheet);
$('panelToggle').addEventListener('click', () => setPanel($('panel').classList.contains('collapsed')));
if (phone.matches) setPanel(false);

// Build mode
for (const [id, { label }] of Object.entries(PARTS)) {
  const button = document.createElement('button');
  button.dataset.part = id;
  button.textContent = label;
  button.addEventListener('click', () => {
    state.selection = null;
    assembly.select(assembly.selected === id ? null : id);
    renderBuild();
  });
  $('tray').append(button);
}

function renderBuild() {
  for (const button of $('tray').children) {
    const id = button.dataset.part;
    button.disabled = assembly.freeSockets(id).length === 0;
    button.classList.toggle('active', assembly.selected === id);
  }
  $('selection').hidden = !state.selection;
  if (state.selection) $('selectionName').textContent = PARTS[SOCKETS[state.selection].part].label;
  $('buildHint').textContent = assembly.selected
    ? 'Tap a glowing ring to snap it on.'
    : `${assembly.mounted.size}/${Object.keys(SOCKETS).length} mounted. Pick a part, or tap one on the rover.`;
}
assembly.onChange(renderBuild);

$('remove').addEventListener('click', () => {
  const id = state.selection;
  state.selection = null;
  assembly.unmount(id);
});
$('assembleAll').addEventListener('click', () => { state.selection = null; assembly.assembleAll(); });
$('clearBuild').addEventListener('click', () => { state.selection = null; assembly.clear(); });

// Diagram mode
const socketLabel = (socket) => {
  const { label } = PARTS[SOCKETS[socket].part];
  return socket.endsWith('L') ? `${label} (L)` : socket.endsWith('R') ? `${label} (R)` : label;
};
const pinLabel = (id) => id.replace(':', ' ');

function makeButton(text, onClick, active = false) {
  const button = document.createElement('button');
  button.textContent = text;
  button.classList.toggle('active', active);
  button.addEventListener('click', onClick);
  return button;
}

function focusPart(socket) {
  wiring.setFocus(socket);
  const pins = wiring.pinsOf(socket);
  const centre = pins.reduce((sum, pin) => sum.add(pin.position), new THREE.Vector3()).divideScalar(pins.length);
  sceneManager.lookDown(centre, socket === 'esp32' ? 2.3 : 2.6);
}

function renderDiagram() {
  const sockets = [...assembly.mounted.keys()].filter((id) => assembly.mounted.get(id).userData.pins.length);
  $('wireHint').textContent = wiring.message ||
    (sockets.length ? 'Pick a part, then a pin. Repeat for the other end.' : 'Mount parts in Build mode first.');
  $('focusList').replaceChildren(...sockets.map((id) =>
    makeButton(socketLabel(id), () => focusPart(id), wiring.focus === id)));
  $('pinList').replaceChildren(...wiring.pinsOf(wiring.focus).map((pin) =>
    makeButton(pin.name, () => wiring.choose(pin.id), wiring.pending === pin.id)));
  $('wireList').replaceChildren(...wiring.wires.flatMap(([a, b], index) =>
    [a, b].some((id) => id.split(':')[0] === wiring.focus)
      ? [makeButton(`✕ ${pinLabel(a)} → ${pinLabel(b)}`, () => wiring.remove(index))] : []));

  const { checks, warnings } = wiring.report();
  const items = [
    ...checks.map((c) => [c.ok ? 'ok' : 'bad', `${c.ok ? '✓' : '✗'} ${c.label}: ${c.message}`]),
    ...warnings.map((w) => ['warn', `! ${w}`]),
  ];
  $('checks').replaceChildren(...items.map(([className, text]) => {
    const item = document.createElement('li');
    item.className = className;
    item.textContent = text;
    return item;
  }));
}
wiring.onChange(renderDiagram);
$('autoWire').addEventListener('click', () => wiring.autoWire());
$('clearWires').addEventListener('click', () => wiring.clear());

const TITLES = { explore: 'Environment', build: 'Parts', diagram: 'Wiring' };

function setMode(mode) {
  state.mode = mode;
  state.selection = null;
  assembly.select(null);
  marker.visible = false;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== mode; });
  $('panelTitle').textContent = TITLES[mode];
  assembly.setXray(mode === 'diagram');
  wiring.pending = null;
  wiring.message = '';
  wiring.setFocus(null);
  if (mode !== 'explore') {
    setPanel(true);
    sceneManager.setView('close');
  }
  renderBuild();
}
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

// Probe: a tap (not a drag) on the ground reports what the physics engine will see there.
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.55, 0.7, 40).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9, depthTest: false }),
);
marker.visible = false;
sceneManager.scene.add(marker);

const canvas = sceneManager.renderer.domElement;
let press = null;
canvas.addEventListener('pointerdown', (e) => {
  press = e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
});
canvas.addEventListener('pointerup', (e) => {
  if (!press || !e.isPrimary || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) return;
  if (state.mode === 'build') {
    buildTap(e);
    return;
  }
  const point = sceneManager.pick(e, terrain.ground);
  if (!point) return;
  const hit = terrain.query(point.x, point.z, 0.7);
  marker.position.set(point.x, 0.05, point.z);
  marker.visible = true;
  const verdict = hit.blocked ? 'BLOCKED by boulder' : hit.height > 0 ? 'climbable pebbles' : 'clear';
  $('probe').textContent =
    `x ${point.x.toFixed(1)}  z ${point.z.toFixed(1)}\n${verdict}\n` +
    `rock height ${hit.height.toFixed(2)} m\nfriction ${hit.friction.toFixed(2)}`;
});

function buildTap(e) {
  if (assembly.selected) {
    const socket = assembly.socketAt(e.clientX, e.clientY, sceneManager.camera, canvas.getBoundingClientRect());
    if (socket) assembly.mount(socket);
    return;
  }
  state.selection = assembly.partAt(sceneManager.ray(e));
  renderBuild();
}

renderBuild();
sceneManager.start();
