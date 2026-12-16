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
new WiringSystem(assembly); // draws the saved wires on the rover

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

$('openDiagram').addEventListener('click', () => { location.href = 'diagram.html'; });
// The back button can restore a stale page after wiring in the diagram.
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

const TITLES = { explore: 'Environment', build: 'Parts' };

function setMode(mode) {
  state.mode = mode;
  state.selection = null;
  assembly.select(null);
  marker.visible = false;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== mode; });
  $('panelTitle').textContent = TITLES[mode];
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
