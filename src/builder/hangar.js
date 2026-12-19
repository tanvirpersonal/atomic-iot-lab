/** The 3D Builder workspace: a grid floor where models are made from shapes. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { Builder, FIELDS, LIMIT } from './Builder.js';
import { MATERIALS, SHAPES } from './shapes.js';
import { PARTS } from './parts.js';
import { MIN_GAP, findLayers, footprint, shownOnSurface } from './layers.js';
import { PLACED_KEY, saveList } from '../store.js';
import { bindBack } from '../screen.js';

const $ = (id) => document.getElementById(id);
const VIEWS = { iso: [6, 5, 7], top: [0, 12, 0.001], front: [0, 1, 11], side: [11, 1, 0] };

bindBack($('back'));

// Scene. Frames are drawn only when something changes, which saves battery.
const container = $('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
container.appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111c2e);
scene.add(new THREE.HemisphereLight(0xe6f0ff, 0x55606e, 1.8));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(8, 14, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15 });
sun.shadow.normalBias = 0.02;
scene.add(sun);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.35 }));
floor.receiveShadow = true;
floor.position.y = -0.002;
const fine = new THREE.GridHelper(40, 80, 0x24405c, 0x24405c);
const major = new THREE.GridHelper(40, 40, 0x3f6a92, 0x3f6a92);
major.position.y = 0.001;
for (const grid of [fine, major]) grid.material.vertexColors = false; // so a room can recolour the grid
const line = (color, to) => new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([to.clone().negate(), to]), new THREE.LineBasicMaterial({ color }));
const xAxis = line(0xf87171, new THREE.Vector3(20, 0, 0));
const zAxis = line(0x60a5fa, new THREE.Vector3(0, 0, 20));
xAxis.position.y = zAxis.position.y = 0.003;
scene.add(floor, fine, major, xAxis, zAxis);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.minDistance = 1.5;
controls.maxDistance = 45;

let queued = false;
function redraw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    renderer.render(scene, camera);
  });
}
controls.addEventListener('change', redraw);

function setView(name) {
  camera.position.set(...VIEWS[name]);
  controls.target.set(0, 0.3, 0);
  controls.update();
  redraw();
}

new ResizeObserver(() => {
  const { clientWidth: width, clientHeight: height } = container;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
  redraw();
}).observe(container);

const builder = new Builder(scene);

/** A clear spot as near the middle of the view as possible. */
function freeSpot(size) {
  const { x, z } = controls.target;
  for (let ring = 0; ring < 12; ring++) {
    for (let step = 0; step < Math.max(1, ring * 6); step++) {
      const angle = (step / Math.max(1, ring * 6)) * Math.PI * 2;
      const spot = { x: x + Math.cos(angle) * ring, z: z + Math.sin(angle) * ring };
      if (builder.items.every((item) => Math.hypot(item.x - spot.x, item.z - spot.z) > (Math.max(item.w, item.d) + size) / 2)) return spot;
    }
  }
  return { x, z };
}

/** A free place on top of the biggest body shape (the board), or on the floor when there is no body. */
function partSpot(size) {
  const parts = builder.items.filter((item) => item.type === 'part');
  const bodies = builder.items.filter((item) => item.type !== 'part').sort((a, b) => b.w * b.d - a.w * a.d);
  for (const body of bodies) {
    const angle = THREE.MathUtils.degToRad(body.ry);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const step = Math.max(0.35, size + 0.1);
    for (let v = -body.d / 2 + step / 2; v <= body.d / 2 - step / 2 + 1e-6; v += step) {
      for (let u = -body.w / 2 + step / 2; u <= body.w / 2 - step / 2 + 1e-6; u += step) {
        const spot = { x: body.x + u * cos + v * sin, z: body.z - u * sin + v * cos };
        if (parts.every((p) => Math.hypot(p.x - spot.x, p.z - spot.z) > (Math.max(p.w, p.d) + size) / 2 + 0.02)) return spot;
      }
    }
  }
  return freeSpot(size);
}

// Rooms. Body: shapes you can edit, parts shown dim. Circuit: parts you can edit, the body shown dim as a base.
const ROOMS = {
  body: { allow: (item) => item.type !== 'part', background: 0x111c2e, fine: 0x24405c, major: 0x3f6a92, hint: 'Build the body here. Boards and plates are bases for the Circuit room.' },
  circuit: { allow: (item) => item.type === 'part', background: 0x0b2a24, fine: 0x1d4b3f, major: 0x2f8a6e, hint: 'Circuit room: place parts on top of your body. They appear in the Diagram automatically.' },
};
let room = 'body';
try { room = localStorage.getItem('atomic-iot-lab.room') === 'circuit' ? 'circuit' : 'body'; } catch { /* storage blocked */ }
const inRoom = (item) => ROOMS[room].allow(item);

/** Dim everything that belongs to the other room so it reads as background. */
function applyRoom() {
  builder.items.forEach((item, i) => {
    const material = builder.meshes[i].material;
    material.userData.base ??= { transparent: material.transparent, opacity: material.opacity, depthWrite: material.depthWrite };
    const base = material.userData.base;
    const mine = inRoom(item);
    const transparent = mine ? base.transparent : true;
    if (material.transparent !== transparent) { material.transparent = transparent; material.needsUpdate = true; }
    material.opacity = mine ? base.opacity : Math.min(base.opacity, 0.4);
    material.depthWrite = mine ? base.depthWrite : false;
    builder.meshes[i].visible = itemShown(item);
  });
  const down = surfaceNow()?.face === 'down';
  fine.visible = major.visible = !down; // the floor grid would cut across a view from below
}
function setRoom(name) {
  room = name;
  if (name !== 'circuit') leaveSurface();
  try { localStorage.setItem('atomic-iot-lab.room', name); } catch { /* storage blocked */ }
  document.body.dataset.room = name;
  document.querySelectorAll('[data-room]').forEach((b) => b.classList.toggle('active', b.dataset.room === name));
  scene.background.setHex(ROOMS[name].background);
  fine.material.color.setHex(ROOMS[name].fine);
  major.material.color.setHex(ROOMS[name].major);
  fine.material.needsUpdate = major.material.needsUpdate = true;
  if (builder.item && !inRoom(builder.item)) builder.select(-1);
  render();
}

// Layers: boards stacked with gaps. A gap is a circuit bay; its two surfaces are edited in a flat 2D view.
let wanted = null; // { face, layer } of the surface being edited
let layerInfo = { layers: [], bays: [] };
function surfaceNow() {
  if (!wanted || room !== 'circuit') return null;
  for (const bay of layerInfo.bays) {
    const found = bay.surfaces.find((surface) => surface.face === wanted.face && surface.layer === wanted.layer);
    if (found) return found;
  }
  return null;
}
const itemShown = (item) => {
  const surface = surfaceNow();
  return !surface || shownOnSurface(item, surface);
};
const canPick = (item) => inRoom(item) && itemShown(item);

/** Camera straight onto the surface: from above for a top, from below for an underside. */
function lookAtSurface(surface) {
  const main = builder.items[layerInfo.layers[surface.layer].main];
  const box = footprint(main);
  const fov = THREE.MathUtils.degToRad(camera.fov / 2);
  const distance = Math.max(box.halfX / camera.aspect, box.halfZ) * 1.15 / Math.tan(fov) + 0.6;
  controls.target.set(box.x, surface.y, box.z);
  camera.position.set(box.x, surface.y + (surface.face === 'up' ? distance : -distance), box.z + 0.001);
  controls.update();
}
function enterSurface(face, layer) {
  wanted = { face, layer };
  layerInfo = findLayers(builder.items);
  const surface = surfaceNow();
  if (!surface) { wanted = null; return; }
  if (builder.item && !canPick(builder.item)) builder.select(-1);
  controls.enableRotate = false;
  lookAtSurface(surface);
  render();
}
function leaveSurface() {
  if (!wanted) return;
  wanted = null;
  controls.enableRotate = true;
  render();
}

/** A free place on the surface's board for a new part. */
function surfaceSpot(size, surface) {
  const board = builder.items[layerInfo.layers[surface.layer].main];
  const angle = THREE.MathUtils.degToRad(board.ry);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const here = builder.items.filter((item) => item.type === 'part' && item.pin && item.face === surface.face && Math.abs(item.base - surface.y) < 0.02);
  const step = Math.max(0.35, size + 0.1);
  for (let v = -board.d / 2 + step / 2; v <= board.d / 2 - step / 2 + 1e-6; v += step) {
    for (let u = -board.w / 2 + step / 2; u <= board.w / 2 - step / 2 + 1e-6; u += step) {
      const spot = { x: board.x + u * cos + v * sin, z: board.z - u * sin + v * cos };
      if (here.every((p) => Math.hypot(p.x - spot.x, p.z - spot.z) > (Math.max(p.w, p.d) + size) / 2 + 0.02)) return spot;
    }
  }
  return { x: board.x, z: board.z };
}

/** The layer list, with a name box per layer and the two surfaces of every bay. */
const layerBox = Object.assign(document.createElement('div'), { id: 'layers', className: 'layers for-circuit' });
$('shapeList').prepend(layerBox);
function renderLayers() {
  layerInfo = findLayers(builder.items);
  if (wanted && !surfaceNow()) { wanted = null; controls.enableRotate = true; }
  const active = surfaceNow();
  const rows = [Object.assign(document.createElement('p'), { className: 'group', textContent: 'Layers by height' })];
  if (!layerInfo.layers.length) {
    rows.push(Object.assign(document.createElement('p'), { className: 'note', textContent: 'Add boards in the Body room. Raise one with Lift to leave a gap: that gap is a circuit layer.' }));
  }
  layerInfo.layers.forEach((layer) => {
    const row = document.createElement('label');
    row.className = 'layer-name';
    const name = Object.assign(document.createElement('input'), { type: 'text', value: layer.name, maxLength: 24 });
    name.setAttribute('aria-label', `Name of layer ${layer.number}`);
    name.addEventListener('change', () => {
      for (const index of layer.members) builder.items[index].layer = name.value.trim().slice(0, 24).replace(/[^\w .\-]/g, '');
      builder.commit();
    });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); e.stopPropagation(); });
    row.append(`${layer.number}`, name, Object.assign(document.createElement('small'), { textContent: `${layer.bottom.toFixed(2)}–${layer.top.toFixed(2)}` }));
    rows.push(row);
  });
  if (layerInfo.layers.length > 1 && !layerInfo.bays.length) {
    rows.push(Object.assign(document.createElement('p'), { className: 'note', textContent: `No gap of ${MIN_GAP}+ between layers yet. Raise a board with Lift.` }));
  }
  for (const bay of layerInfo.bays) {
    rows.push(Object.assign(document.createElement('p'), {
      className: 'group', textContent: `Bay: ${layerInfo.layers[bay.lower].name} ↔ ${layerInfo.layers[bay.upper].name} (gap ${bay.gap.toFixed(2)})`,
    }));
    for (const surface of bay.surfaces) {
      const button = Object.assign(document.createElement('button'), { textContent: `${surface.face === 'up' ? '▲' : '▼'} ${surface.label}` });
      button.classList.toggle('active', Boolean(active) && active.face === surface.face && active.layer === surface.layer);
      button.addEventListener('click', () => (button.classList.contains('active') ? leaveSurface() : enterSurface(surface.face, surface.layer)));
      rows.push(button);
    }
  }
  layerBox.replaceChildren(...rows);
}

// Panel
for (const [kind, { label, size }] of Object.entries(SHAPES)) {
  const button = document.createElement('button');
  button.textContent = `+ ${label}`;
  button.className = 'for-body';
  button.addEventListener('click', () => {
    const spot = freeSpot(Math.max(size[0], size[2]));
    builder.add(kind, spot.x, spot.z);
  });
  $('shapeList').append(button);
}
const heading = Object.assign(document.createElement('p'), { textContent: 'IoT parts: dropped on the body', className: 'group for-circuit' });
$('shapeList').append(heading);
for (const [kind, { label, size }] of Object.entries(PARTS)) {
  const button = document.createElement('button');
  button.textContent = `+ ${label}`;
  button.className = 'for-circuit';
  button.addEventListener('click', () => {
    const surface = surfaceNow();
    const spot = surface ? surfaceSpot(Math.max(size[0], size[2]), surface) : partSpot(Math.max(size[0], size[2]));
    builder.add(kind, spot.x, spot.z, surface);
    if (surface && size[1] > surface.gap) render(`${label} is ${size[1]} tall but the gap is ${surface.gap.toFixed(2)}. Raise the upper board with Lift.`);
  });
  $('shapeList').append(button);
}
for (const [key, { label }] of Object.entries(MATERIALS)) $('material').add(new Option(label, key));

const sliders = {};
for (const [key, { label, min, max, step }] of Object.entries(FIELDS)) {
  const wrap = document.createElement('label');
  const title = document.createElement('span');
  const value = Object.assign(document.createElement('input'), { type: 'number', className: 'num', min, max, step, inputMode: 'decimal' });
  const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step });
  title.textContent = label;
  wrap.append(title, value, input);
  input.addEventListener('input', () => {
    value.value = input.value;
    builder.edit({ [key]: Number(input.value) });
    redraw();
  });
  input.addEventListener('change', () => builder.commit());
  // Type an exact number instead of dragging.
  value.addEventListener('change', () => {
    const typed = Number(value.value);
    if (!Number.isFinite(typed)) { value.value = input.value; return; }
    input.value = value.value = Math.min(max, Math.max(min, typed));
    builder.edit({ [key]: Number(input.value) });
    redraw();
    builder.commit();
  });
  value.addEventListener('keydown', (e) => { if (e.key === 'Enter') value.blur(); e.stopPropagation(); });
  // A swipe that starts on a slider is a scroll, not an edit: when the browser takes the touch for
  // scrolling it cancels the pointer, so put the value back where it was.
  let before = null;
  input.addEventListener('pointerdown', (e) => { before = e.pointerType === 'touch' ? input.value : null; });
  input.addEventListener('pointercancel', () => {
    if (before === null || input.value === before) return;
    input.value = before;
    input.dispatchEvent(new Event('input'));
    before = null;
  });
  $('fields').append(wrap);
  sliders[key] = { wrap, title, input, value };
}

function render(message) {
  const item = builder.item;
  $('inspector').hidden = !item;
  $('undo').disabled = !builder.history.length;
  $('redo').disabled = !builder.future.length;
  $('duplicate').disabled = $('deleteShape').disabled = !item;
  $('send').disabled = $('clearShapes').disabled = !builder.items.length;
  $('builderHint').textContent = message ?? (item
    ? 'Use the handles, or press G (move), R (rotate), S (scale) like Blender.'
    : `${ROOMS[room].hint} (${builder.items.length}/${LIMIT})`);
  renderLayers();
  applyRoom();
  attachGizmo();
  redraw();
  if (!item) return;
  $('material').value = item.material;
  $('color').value = item.color;
  for (const [key, slider] of Object.entries(sliders)) slider.input.value = slider.value.value = item[key];
  const isPart = item.type === 'part';
  $('material').closest('label').hidden = isPart;
  sliders.round.wrap.hidden = item.type !== 'box' && item.type !== 'tube';
  sliders.taper.wrap.hidden = isPart;
  sliders.round.title.textContent = item.type === 'tube' ? 'Wall thickness' : FIELDS.round.label;
}
builder.onChange(() => render());

$('material').addEventListener('change', (e) => builder.setMaterial(e.target.value));
$('color').addEventListener('input', (e) => { builder.edit({ color: e.target.value }); redraw(); });
$('color').addEventListener('change', () => builder.commit());
$('duplicate').addEventListener('click', () => builder.duplicate());
$('deleteShape').addEventListener('click', () => builder.remove());
$('undo').addEventListener('click', () => builder.undo());
$('redo').addEventListener('click', () => builder.redo());
$('clearShapes').addEventListener('click', () => builder.clear((item) => !inRoom(item)));
document.querySelectorAll('[data-room]').forEach((b) => b.addEventListener('click', () => setRoom(b.dataset.room)));
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
/** Keep the lab and the diagram in step with the model: a copy, keeping its layout, on clear ground in front of the rover. */
function syncToLab() {
  const middle = (key) => (Math.min(...builder.items.map((i) => i[key])) + Math.max(...builder.items.map((i) => i[key]))) / 2;
  const cx = builder.items.length ? middle('x') : 0;
  const cz = builder.items.length ? middle('z') : 0;
  saveList(PLACED_KEY, builder.items.map((item) => ({ ...item, x: item.x - cx, z: item.z - cz + 8 })));
}
builder.onChange(syncToLab);
$('send').addEventListener('click', () => {
  syncToLab();
  render('Saved. Go back to the Lab to see it.');
});

// Gizmo: move, rotate and scale the selected shape.
// Rotation handles sit on a yaw-only pivot, so the Y ring always turns about the vertical and the X ring
// always tilts. (On a tilted shape in local space the Y ring leans over and every drag lost its roll.)
const pivot = new THREE.Object3D();
pivot.rotation.order = 'YXZ';
scene.add(pivot);
let tiltStart = 0;
let yawStart = 0;
const startQuat = new THREE.Quaternion();
const turned = new THREE.Quaternion();
function attachGizmo() {
  const mesh = builder.meshes[builder.selected];
  if (!mesh || !builder.item) { gizmo.detach(); return; }
  if (gizmo.mode === 'rotate') {
    pivot.position.copy(mesh.position);
    pivot.rotation.set(0, mesh.rotation.y, 0);
    gizmo.attach(pivot);
  } else gizmo.attach(mesh);
}
const gizmo = new TransformControls(camera, canvas);
gizmo.setTranslationSnap(0.1);
gizmo.setScaleSnap(0.05);
gizmo.size = matchMedia('(pointer: coarse)').matches ? 2.6 : 2;
gizmo.showZ = false; // set per tool below
scene.add(gizmo.getHelper());
gizmo.addEventListener('change', redraw);
gizmo.addEventListener('dragging-changed', (e) => { controls.enabled = !e.value; });
gizmo.addEventListener('objectChange', () => {
  const mesh = gizmo.object;
  if (!mesh || !builder.item) return;
  if (gizmo.mode === 'rotate') {
    // Angle turned since the drag began, read from the quaternion so it never wraps at 90 degrees.
    turned.copy(startQuat).invert().multiply(pivot.quaternion);
    const about = (part) => 2 * Math.atan2(part, turned.w) * (turned.w < 0 ? -1 : 1);
    // The stock handle turns ~2 degrees per pixel, too twitchy to aim: slow it down and snap to 5 degrees.
    const wrap = (a) => THREE.MathUtils.degToRad(Math.round(THREE.MathUtils.radToDeg(Math.atan2(Math.sin(a), Math.cos(a))) * 0.4 / 5) * 5);
    if (gizmo.axis === 'X') builder.turnTo(tiltStart + wrap(about(turned.x)), yawStart);
    else if (gizmo.axis === 'Y') builder.turnTo(tiltStart, yawStart + wrap(about(turned.y)));
  }
  else if (gizmo.mode === 'translate') builder.placeAt(mesh.position.x, mesh.position.y, mesh.position.z, /Y/.test(gizmo.axis ?? ''));
});
gizmo.addEventListener('mouseDown', () => {
  tiltStart = THREE.MathUtils.degToRad(builder.item?.rx ?? 0);
  yawStart = THREE.MathUtils.degToRad(builder.item?.ry ?? 0);
  startQuat.copy(pivot.quaternion);
});
gizmo.addEventListener('mouseUp', () => {
  const mesh = gizmo.object;
  if (mesh && gizmo.mode === 'scale') builder.stretch(mesh.scale.x, mesh.scale.y, mesh.scale.z);
  builder.commit();
});

function setTool(mode) {
  gizmo.setMode(mode);
  gizmo.setSpace(mode === 'translate' ? 'world' : 'local');
  attachGizmo();
  gizmo.showZ = mode !== 'rotate'; // no roll: shapes keep a flat base
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === mode));
  redraw();
}
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
// Blender-style modal transform: G move, R rotate, S scale. Then X/Y/Z, a number, click or Enter, Esc.
const mouse = { x: 0, y: 0 };
const snap1 = (v) => Math.round(v * 10) / 10;
const limit = (v, low, high) => Math.min(high, Math.max(low, v));
let modal = null;
let skipTap = false;

function modalHint() {
  const names = { G: 'Move', R: 'Rotate', S: 'Scale' };
  $('builderHint').textContent = `${names[modal.kind]}${modal.axis ? ` ${modal.axis.toUpperCase()}` : ''}${modal.typed ? `: ${modal.typed}` : ''}` +
    ' | X Y Z lock axis, type a number, click or Enter = OK, Esc = cancel';
}

function modalStart(kind) {
  const item = builder.item;
  if (!item || modal) return;
  const mesh = builder.meshes[builder.selected];
  const rect = canvas.getBoundingClientRect();
  const c = mesh.position.clone().project(camera);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -mesh.position.y);
  modal = {
    kind, axis: null, typed: '', start: { ...item }, mouse: { ...mouse }, plane,
    center: { x: rect.left + ((c.x + 1) / 2) * rect.width, y: rect.top + ((1 - c.y) / 2) * rect.height },
    hit: ray({ clientX: mouse.x, clientY: mouse.y }).ray.intersectPlane(plane, new THREE.Vector3()),
    perPixel: (2 * camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / rect.height,
  };
  gizmo.enabled = false;
  gizmo.getHelper().visible = false;
  controls.enabled = false;
  modalHint();
  redraw();
}

function modalUpdate() {
  const { kind, axis, typed, start } = modal;
  const item = builder.item;
  const mesh = builder.meshes[builder.selected];
  const num = typed !== '' && Number.isFinite(Number(typed)) ? Number(typed) : null;
  Object.assign(item, start);
  if (kind === 'G') {
    let dx = 0;
    let dy = 0;
    let dz = 0;
    if (axis === 'y') dy = num ?? -(mouse.y - modal.mouse.y) * modal.perPixel;
    else {
      const point = ray({ clientX: mouse.x, clientY: mouse.y }).ray.intersectPlane(modal.plane, new THREE.Vector3());
      if (point && modal.hit) ({ x: dx, z: dz } = point.sub(modal.hit));
      if (axis === 'x') dz = 0;
      if (axis === 'z') dx = 0;
      if (num !== null) [dx, dz] = axis === 'z' ? [0, num] : [num, 0];
    }
    item.x = limit(snap1(start.x + dx), -39, 39);
    item.z = limit(snap1(start.z + dz), -39, 39);
    if (!item.pin) item.base = builder.support(item.x, item.z, mesh);
    item.lift = limit(snap1(start.lift + (item.face === 'down' ? -dy : dy)), 0, 5);
    builder.position(mesh, item);
  } else if (kind === 'R') {
    const deg = Math.round(num ?? (mouse.x - modal.mouse.x) * 0.5);
    if (axis === 'x') item.rx = limit(start.rx + deg, -90, 90);
    else item.ry = (((start.ry + deg) % 360) + 360) % 360;
    builder.position(mesh, item);
  } else {
    const from = Math.hypot(modal.mouse.x - modal.center.x, modal.mouse.y - modal.center.y);
    const factor = num ?? Math.hypot(mouse.x - modal.center.x, mouse.y - modal.center.y) / Math.max(from, 20);
    for (const key of axis ? [{ x: 'w', y: 'h', z: 'd' }[axis]] : ['w', 'h', 'd']) {
      item[key] = limit(Math.round(start[key] * Math.abs(factor) * 100) / 100, FIELDS[key].min, FIELDS[key].max);
    }
    builder.shape(mesh, item);
    builder.select(builder.selected);
  }
  modalHint();
  redraw();
}

function modalEnd(ok) {
  const item = builder.item;
  if (!ok) {
    Object.assign(item, modal.start);
    builder.shape(builder.meshes[builder.selected], item);
    builder.select(builder.selected);
  }
  modal = null;
  gizmo.enabled = true;
  gizmo.getHelper().visible = true;
  controls.enabled = true;
  if (ok) builder.commit();
  else render();
}

canvas.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  if (modal) modalUpdate();
});
canvas.addEventListener('contextmenu', (e) => { if (modal) { e.preventDefault(); modalEnd(false); } });

addEventListener('keydown', (e) => {
  if (e.target.matches('input, select') || e.ctrlKey || e.metaKey) return;
  if (modal) {
    e.preventDefault();
    if (e.key === 'Escape') modalEnd(false);
    else if (e.key === 'Enter') modalEnd(true);
    else if (/^[xyz]$/i.test(e.key)) { modal.axis = modal.axis === e.key.toLowerCase() ? null : e.key.toLowerCase(); modalUpdate(); }
    else if (/^[0-9.\-]$/.test(e.key)) { modal.typed += e.key; modalUpdate(); }
    else if (e.key === 'Backspace') { modal.typed = modal.typed.slice(0, -1); modalUpdate(); }
    return;
  }
  const kind = { KeyG: 'G', KeyR: 'R', KeyS: 'S' }[e.code];
  if (kind) modalStart(kind);
  else if ((e.key === 'Delete' || e.key === 'Backspace') && builder.item) builder.remove();
});

// Tap selects a shape; handles on the gizmo are not taps.
const raycaster = new THREE.Raycaster();
function ray(e) {
  const rect = canvas.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
  return raycaster;
}
let press = null;
canvas.addEventListener('pointerdown', (e) => {
  if (modal) { skipTap = true; modalEnd(e.button === 0); press = null; return; }
  press = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, onGizmo: gizmo.axis !== null } : null;
});
canvas.addEventListener('pointerup', (e) => {
  if (skipTap) { skipTap = false; press = null; return; }
  if (!press || !e.isPrimary) return;
  const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6;
  if (!moved && !press.onGizmo) {
    const hit = builder.pick(ray(e), canPick);
    builder.select(hit ? hit.object.userData.index : -1);
    render();
  }
  press = null;
});

setTool('translate');
setView('iso');
setRoom(room);

// Hide or show the side panels.
for (const [id, cls] of [['toggleShapes', 'hide-shapes'], ['toggleProps', 'hide-props']]) {
  const button = $(id);
  button.addEventListener('click', () => {
    const hidden = document.body.classList.toggle(cls);
    const left = id === 'toggleShapes';
    button.textContent = left ? (hidden ? '›' : '‹') : (hidden ? '‹' : '›');
    button.setAttribute('aria-expanded', String(!hidden));
    requestAnimationFrame(() => requestAnimationFrame(refreshGrips));
  });
}

// A fat scroll handle beside a panel: drag it down to scroll the panel down.
const grips = [];
function makeGrip(panel, id, side) {
  const track = document.createElement('div');
  const thumb = document.createElement('i');
  track.className = 'grip idle';
  track.id = id;
  track.append(thumb);
  document.body.append(track);
  const update = () => {
    const r = panel.getBoundingClientRect();
    const room = panel.scrollHeight - panel.clientHeight;
    track.classList.toggle('idle', room < 4 || !r.width);
    track.style.top = `${r.top + 6}px`;
    track.style.height = `${Math.max(0, r.height - 12)}px`;
    track.style[side] = side === 'left' ? `${r.left + 4}px` : `${innerWidth - r.right + 4}px`;
    const span = track.clientHeight - thumb.offsetHeight;
    thumb.style.top = `${room > 0 ? (panel.scrollTop / room) * span : 0}px`;
  };
  const move = (e) => {
    const room = panel.scrollHeight - panel.clientHeight;
    const span = track.clientHeight - thumb.offsetHeight;
    const y = e.clientY - track.getBoundingClientRect().top - thumb.offsetHeight / 2;
    panel.scrollTop = (Math.min(span, Math.max(0, y)) / span) * room;
  };
  track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); move(e); track.onpointermove = move; });
  track.addEventListener('pointerup', () => { track.onpointermove = null; });
  track.addEventListener('pointercancel', () => { track.onpointermove = null; });
  panel.addEventListener('scroll', update);
  grips.push(update);
}
function refreshGrips() { grips.forEach((update) => update()); }
makeGrip(document.querySelector('aside'), 'grip-props', 'right');
makeGrip($('shapeList'), 'grip-shapes', 'left');
new ResizeObserver(refreshGrips).observe(document.body);
new ResizeObserver(refreshGrips).observe(document.querySelector('aside'));
new MutationObserver(refreshGrips).observe($('inspector'), { attributes: true });
refreshGrips();

// Test hook: open builder.html?debug to inspect the builder from the console.
if (new URLSearchParams(location.search).has('debug')) globalThis.atomicBuilder = builder;


// Commands from the parent unified workspace menu.
addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.source !== parent) return;
  const command = event.data?.type === 'atomic:workspace-command' ? event.data.command : null;
  if (command === 'undo') builder.undo();
  else if (command === 'redo') builder.redo();
  else if (command === 'duplicate' && builder.item) builder.duplicate();
  else if (command === 'delete' && builder.item) builder.remove();
  else if (command === 'move') setTool('translate');
  else if (command === 'rotate') setTool('rotate');
  else if (command === 'scale') setTool('scale');
});
