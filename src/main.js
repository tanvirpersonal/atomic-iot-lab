import * as THREE from 'three';
import { SceneManager } from './scene/SceneManager.js';
import { TerrainManager, SURFACES } from './scene/TerrainManager.js';
import { AssemblySystem, SOCKETS } from './hardware/AssemblySystem.js';
import { PARTS } from './hardware/ComponentFactory.js';
import { WiringSystem } from './wiring/WiringSystem.js';
import { AUTO_WIRES } from './wiring/netlist.js';
import { AXLE_Z, PhysicsEngine, WHEEL_RADIUS } from './simulation/PhysicsEngine.js';
import { DriveControls } from './simulation/DriveControls.js';
import { PLACED_KEY, WIRES_KEY, saveList } from './store.js';
import { Esp32Runtime } from './firmware/Esp32Runtime.js';
import { PRESETS } from './firmware/presets.js';
import { sonarDistance } from './firmware/sonar.js';
import { drawOled } from './firmware/oled.js';
import { BOOTH, Cloud, signal } from './simulation/WifiSimulator.js';
import { WifiBooth } from './scene/WifiBooth.js';
import { Builder } from './builder/Builder.js';
import { Speaker } from './simulation/sound.js';
import { enterFullscreen, toggleFullscreen } from './screen.js';

const $ = (id) => document.getElementById(id);

const state = { mode: 'explore', selection: null, surface: 'dirt', rockCount: 160, seed: 7 };

const sceneManager = new SceneManager($('viewport'));
const terrain = new TerrainManager(sceneManager.scene, state);
const assembly = new AssemblySystem(sceneManager.scene);
sceneManager.onUpdate((dt) => assembly.update(dt));
// The model sent over from the 3D Builder.
const model = new Builder(sceneManager.scene, PLACED_KEY);
function showModel() {
  terrain.setStructures(model.obstacles());
  $('removeModel').hidden = !model.items.length;
}
showModel();
$('removeModel').addEventListener('click', () => { model.clear(); showModel(); });
const wiring = new WiringSystem(assembly); // draws the saved wires on the rover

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
  const sheet = phone.matches ? $('panel').offsetHeight : 0;
  document.documentElement.style.setProperty('--sheet', `${sheet}px`);
  sceneManager.setBottomInset(sheet);
}

function setPanel(open) {
  $('panel').classList.toggle('collapsed', !open);
  $('panelToggle').setAttribute('aria-expanded', String(open));
}
new ResizeObserver(fitSheet).observe($('panel'));
phone.addEventListener('change', fitSheet);
$('panelToggle').addEventListener('click', () => setPanel($('panel').classList.contains('collapsed')));
if (phone.matches || matchMedia('(max-height: 520px)').matches) setPanel(false);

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

// Diagram and 3D Builder open inside the app, so full screen is kept.
function openPage(url) {
  sceneManager.pause();
  controls.held.clear();
  $('overlay').src = url;
  $('overlay').hidden = false;
}
function closePage() {
  $('overlay').hidden = true;
  $('overlay').src = 'about:blank';
  assembly.reload();
  wiring.reload();
  assembly.changed();
  model.reload();
  showModel();
  sceneManager.start();
}
addEventListener('message', (e) => {
  if (e.origin === location.origin && e.source === $('overlay').contentWindow && e.data === 'atomic:close') closePage();
});
$('openDiagram').addEventListener('click', () => openPage('diagram.html'));
$('openBuilder').addEventListener('click', () => openPage('builder.html'));

$('fullscreen').addEventListener('click', toggleFullscreen);
$('goFull').addEventListener('click', enterFullscreen);
// Phones go full screen on the first touch (browsers require a gesture).
if (matchMedia('(pointer: coarse)').matches) addEventListener('click', enterFullscreen, { once: true });
// The back button can restore a stale page after wiring in the diagram.
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

const TITLES = { explore: 'Drive', build: 'Parts', run: 'Firmware', network: 'Network and cloud' };

function setMode(mode) {
  state.mode = mode;
  state.selection = null;
  assembly.select(null);
  marker.visible = false;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== mode; });
  $('panelTitle').textContent = TITLES[mode];
  $('drive').hidden = mode !== 'explore';
  controls.held.clear();
  $('panel').classList.toggle('wide', mode === 'run');
  if (mode === 'build') {
    stopSketch();
    sceneManager.setView('close');
  }
  if (mode !== 'explore') setPanel(true);
  booth.coverage.visible = mode === 'network';
  if (mode === 'network') sceneManager.setView('iso');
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

// Driving
const physics = new PhysicsEngine(terrain);
const controls = new DriveControls($('pad'));
let circuit = wiring.report();
let refreshDevices = () => {};
assembly.onChange(() => {
  circuit = wiring.report();
  stopSketch();
  refreshDevices();
});

// Firmware
let cloud;
const runtime = new Esp32Runtime((pin, triggered) => {
  const { sonar } = circuit.io;
  if (!sonar || sonar.echo !== pin || !triggered.delete(sonar.trig)) return 0;
  const metres = sonarDistance(physics, terrain);
  return metres === null ? 0 : metres * 100 * 58;
}, { link: () => currentLink(), cloud: (cloud = new Cloud()) }, {
  io: () => circuit.io,
  climate: () => ({ temperature: Number($('temp').value), humidity: Number($('hum').value) }),
});
$('temp').addEventListener('input', (e) => { $('tempOut').value = `${e.target.value} °C`; });
$('hum').addEventListener('input', (e) => { $('humOut').value = `${e.target.value} %`; });

let drawn = '';
let oledMesh = null;
function updateDevices() {
  const horn = assembly.mounted.get('servo')?.userData.horn;
  if (horn) horn.rotation.y = THREE.MathUtils.degToRad(runtime.servoAngle - 90);
  const oled = assembly.mounted.get('oled') ?? null;
  const key = `${runtime.screenVersion}`;
  if (key === drawn && oled === oledMesh) return;
  drawn = key;
  oledMesh = oled;
  drawOled($('oledView'), runtime.screen);
  if (!oled) return;
  drawOled(oled.userData.screen.canvas, runtime.screen);
  oled.userData.screen.texture.needsUpdate = true;
}

// Wi-Fi
const booth = new WifiBooth(sceneManager.scene);
function currentLink() {
  const rover = assembly.root.position;
  return signal(Math.hypot(rover.x - BOOTH.x, rover.z - BOOTH.z), Boolean(circuit.io.antenna));
}
document.querySelectorAll('[data-command]').forEach((button) => {
  button.addEventListener('click', () => cloud.command(button.dataset.command));
});
$('startCloud').addEventListener('click', () => {
  $('preset').value = 'cloud';
  $('preset').dispatchEvent(new Event('change'));
  $('runSketch').click();
});

const antennaTip = new THREE.Vector3();
let networkText = '';
let logVersion = -1;
function updateNetwork(dt) {
  const link = currentLink();
  booth.setRange(link.range);
  if (cloud.packets.length) {
    antennaTip.set(0.72, 1.8, -1.14);
    assembly.root.localToWorld(antennaTip);
    cloud.packets.splice(0).forEach((packet) => booth.launch(packet, antennaTip));
  }
  booth.update(dt);
  if (state.mode !== 'network') return;

  const status = runtime.wifi ? (runtime.WiFi_status() === 3 ? 'connected' : 'connecting…') : 'not started';
  const text = `Wi-Fi: ${status}\n${link.distance.toFixed(1)} m of ${link.range} m range\n` +
    (link.connected ? `${link.rssi} dBm, ${link.latency} ms, ${Math.round(link.loss * 100)}% loss` : 'Out of range');
  if (text !== networkText) {
    networkText = $('linkInfo').textContent = text;
    $('linkBar').value = link.connected ? link.rssi : -90;
    $('startCloud').hidden = runtime.running;
  }
  if (cloud.version !== logVersion) {
    logVersion = cloud.version;
    $('cloudStats').textContent = `desired: ${cloud.desired}\npackets: ${cloud.sent}, lost: ${cloud.lost}`;
    $('cloudLog').textContent = cloud.log.join('\n');
    document.querySelectorAll('[data-command]').forEach((b) => b.classList.toggle('active', b.dataset.command === cloud.desired));
  }
}

const CODE_KEY = 'atomic-iot-lab.code';
for (const [key, { label }] of Object.entries(PRESETS)) $('preset').add(new Option(label, key));
$('preset').add(new Option('My sketch', 'mine'));
let savedCode = null;
try { savedCode = localStorage.getItem(CODE_KEY); } catch { /* storage unavailable */ }
$('code').value = savedCode ?? PRESETS.square.code;
$('preset').value = savedCode === null ? 'square' : 'mine';

function saveCode() {
  try { localStorage.setItem(CODE_KEY, $('code').value); } catch { /* storage unavailable */ }
}
$('preset').addEventListener('change', (e) => {
  if (!PRESETS[e.target.value]) return;
  stopSketch();
  $('code').value = PRESETS[e.target.value].code;
  saveCode();
});
$('code').addEventListener('input', () => { $('preset').value = 'mine'; saveCode(); });
$('code').addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.shiftKey) return;
  e.preventDefault();
  e.target.setRangeText('  ', e.target.selectionStart, e.target.selectionEnd, 'end');
  saveCode();
});

function showRun(message) {
  $('runStatus').textContent = message;
  $('runSketch').textContent = runtime.running ? '↻ Restart' : '▶ Run';
  $('stopSketch').disabled = !runtime.running;
}
function stopSketch() {
  if (!runtime.running) return;
  runtime.stop();
  showRun('Stopped.');
}
$('runSketch').addEventListener('click', () => {
  if (!circuit.io.esp) {
    runtime.stop();
    showRun('The ESP32 has no power. Use Quick setup in the Drive tab, or wire it in the Diagram.');
    return;
  }
  speaker.unlock();
  runtime.start($('code').value);
  showRun(runtime.running ? 'Running.' : runtime.error);
});
$('stopSketch').addEventListener('click', stopSketch);
$('resetRover').addEventListener('click', stopSketch);
showRun('Ready.');

// Buttons, buzzers and LEDs placed in the 3D Builder and wired in the diagram.
const speaker = new Speaker();
$('sound').addEventListener('change', (e) => { speaker.muted = !e.target.checked; });
function showDevices() {
  const { buttons = [], buzzers = [] } = circuit.io;
  runtime.pressed.clear();
  $('devices').hidden = !buttons.length && !buzzers.length;
  $('buttons').replaceChildren(...buttons.map(({ id, pin }) => {
    const button = document.createElement('button');
    button.textContent = `${id} (D${pin})`;
    const set = (down) => {
      button.classList.toggle('down', down);
      if (down) runtime.pressed.add(pin); else runtime.pressed.delete(pin);
    };
    button.addEventListener('pointerdown', (e) => { button.setPointerCapture(e.pointerId); set(true); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, () => set(false));
    return button;
  }));
}
refreshDevices = showDevices;
showDevices();
function updateParts() {
  const { leds = [], buzzers = [] } = circuit.io;
  const lit = new Map(leds.map(({ id, pin }) => [id, runtime.running ? runtime.gpio[pin] ?? 0 : 0]));
  model.items.forEach((item, i) => {
    if (item.part !== 'led') return;
    const material = model.meshes[i].material;
    const level = lit.get(item.uid) ?? 0;
    material.emissive.set(level > 0 ? item.color : 0x000000);
    material.emissiveIntensity = level * 2.2;
  });
  speaker.play(runtime.running ? Math.max(0, ...buzzers.map(({ pin }) => runtime.pitch(pin))) : 0);
}

let shownSerial = '';
let shownGpio = '';
function updateMonitors() {
  if (runtime.serial !== shownSerial) {
    shownSerial = $('serial').textContent = runtime.serial;
    $('serial').scrollTop = $('serial').scrollHeight;
  }
  const pins = Object.entries(runtime.gpio);
  const signature = pins.map(([pin, value]) => `${pin}:${value.toFixed(2)}`).join();
  if (signature !== shownGpio) {
    shownGpio = signature;
    $('gpio').replaceChildren(...pins.map(([pin, value]) => {
      const row = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = `D${pin}`;
      const bar = document.createElement('meter');
      bar.value = value;
      row.append(label, bar, `${Math.round(value * 100)}%`);
      return row;
    }));
  }
  const led = assembly.mounted.get('esp32')?.userData.led;
  if (led) led.material.emissive.setHex(runtime.gpio[2] ? 0x3b82f6 : 0x000000).multiplyScalar(2 * (runtime.gpio[2] ?? 0));
}

function driveProblem() {
  const { motors } = circuit.io;
  const ready = ['L', 'R'].filter((side) => motors[`motor${side}`] && assembly.mounted.has(`wheel${side}`));
  if (ready.length === 2) return null;
  const failed = circuit.checks.find((c) => !c.ok && /Motor|motor|ESP32/.test(c.label));
  if (failed) return `${failed.label}: ${failed.message}`;
  if (ready.length === 1) return 'Only one side can drive.';
  return 'The rover needs motors, wheels and wiring.';
}

$('speed').addEventListener('input', (e) => {
  controls.speed = e.target.value / 100;
  $('speedOut').value = `${e.target.value}%`;
});
$('follow').addEventListener('change', (e) => { sceneManager.following = e.target.checked; });
$('resetRover').addEventListener('click', () => { physics.reset(); sceneManager.setView('iso'); });
$('quickSetup').addEventListener('click', () => {
  assembly.assembleAll();
  saveList(WIRES_KEY, AUTO_WIRES);
  location.reload();
});

function placeRover() {
  const origin = physics.point(0, -AXLE_Z);
  assembly.root.position.set(origin.x, physics.y, origin.z);
  assembly.root.rotation.set(physics.pitch, physics.heading, physics.roll, 'YXZ');
  sceneManager.follow(origin.x, origin.z);
}

let statusText = null;
sceneManager.onUpdate((dt) => {
  const wasRunning = runtime.running;
  runtime.step(dt);
  if (wasRunning && !runtime.running) showRun(runtime.error || 'Stopped.');
  updateMonitors();
  updateParts();
  updateDevices();
  const driving = state.mode !== 'build';
  const { motors } = circuit.io;
  // A motor with no wheel on it cannot push the rover.
  const pushing = {};
  for (const side of ['L', 'R']) {
    if (assembly.mounted.has(`wheel${side}`)) pushing[`motor${side}`] = motors[`motor${side}`];
  }
  // A running sketch owns the pins; otherwise the drive pad does.
  if (driving) physics.step(dt, runtime.running ? runtime.gpio : controls.gpio(motors), pushing);
  for (const [side, speed] of [['L', physics.vL], ['R', physics.vR]]) {
    const wheel = assembly.mounted.get(`wheel${side}`);
    if (wheel) wheel.userData.spin.rotation.x += (speed / WHEEL_RADIUS) * dt;
  }
  placeRover();
  updateNetwork(dt);

  const problem = driveProblem();
  const idle = runtime.running ? 'Your sketch is driving. Stop it in the Run tab.' : 'Hold the arrows or WASD to drive.';
  const text = problem ?? (physics.blocked ? 'Blocked by a boulder.' : idle);
  if (text !== statusText) {
    statusText = $('driveStatus').textContent = text;
    $('quickSetup').hidden = !problem;
  }
});

renderBuild();
sceneManager.start();

// Test hook: open index.html?debug to inspect the running lab from the console.
if (new URLSearchParams(location.search).has('debug')) globalThis.atomicLab = { model, runtime, circuit: () => circuit };


// Workspace menu shortcuts. The existing editor pages stay inside the same app overlay.
const openBuilderWorkspace = () => $('openBuilder').click();
const openCircuitWorkspace = () => $('openDiagram').click();
for (const id of ['quickBuilder', 'menuOpenBuilder', 'menuOpenBuilderObject', 'menuFileBuilder']) {
  $(id)?.addEventListener('click', openBuilderWorkspace);
}
$('menuFileDiagram')?.addEventListener('click', openCircuitWorkspace);
document.querySelectorAll('.menu-pop [data-mode]').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.menu[open]').forEach((menu) => { menu.open = false; });
  });
});
document.querySelectorAll('.menu-pop [data-view]').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.menu[open]').forEach((menu) => { menu.open = false; });
  });
});


document.querySelectorAll('[data-workspace-action]').forEach((button) => {
  button.addEventListener('click', () => {
    const command = button.dataset.workspaceAction;
    if (!['undo', 'redo', 'duplicate', 'delete', 'move', 'rotate', 'scale'].includes(command)) return;
    const frame = $('overlay');
    const send = () => frame.contentWindow?.postMessage({ type: 'atomic:workspace-command', command }, location.origin);
    if (!frame.hidden && frame.src.includes('builder.html')) {
      send();
    } else {
      frame.addEventListener('load', send, { once: true });
      openBuilderWorkspace();
    }
    document.querySelectorAll('.menu[open]').forEach((menu) => { menu.open = false; });
  });
});
