import * as THREE from 'three';
import { SceneManager } from './scene/SceneManager.js';
import { TerrainManager, SURFACES } from './scene/TerrainManager.js';

const $ = (id) => document.getElementById(id);

const state = { surface: 'dirt', rockCount: 160, seed: 7 };

const sceneManager = new SceneManager($('viewport'));
const terrain = new TerrainManager(sceneManager.scene, state);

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

function setPanel(open) {
  $('panel').classList.toggle('collapsed', !open);
  $('panelToggle').setAttribute('aria-expanded', String(open));
}
$('panelToggle').addEventListener('click', () => setPanel($('panel').classList.contains('collapsed')));
if (matchMedia('(max-width: 700px)').matches) setPanel(false);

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

sceneManager.start();
