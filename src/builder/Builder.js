/** The 3D Builder: a list of shapes the user creates, edits and drags around. */
import * as THREE from 'three';
import { MODEL_KEY, loadList, saveList } from '../store.js';
import { MATERIALS, SHAPES, makeGeometry, makeMaterial } from './shapes.js';
import { PARTS } from './parts.js';

export const LIMIT = 150;
const snap = (value) => Math.round(value * 10) / 10;
const clamp = (value, low, high, fallback) => (Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);

/** Range of every adjustable number. */
export const FIELDS = {
  w: { label: 'Width', min: 0.1, max: 6, step: 0.05 },
  h: { label: 'Height', min: 0.05, max: 4, step: 0.05 },
  d: { label: 'Depth', min: 0.1, max: 6, step: 0.05 },
  ry: { label: 'Turn °', min: 0, max: 360, step: 5 },
  rx: { label: 'Tilt °', min: -90, max: 90, step: 5 },
  lift: { label: 'Lift', min: 0, max: 5, step: 0.05 },
  round: { label: 'Round edges', min: 0, max: 1, step: 0.05 },
  taper: { label: 'Taper', min: 0, max: 0.95, step: 0.05 },
};

function valid(item) {
  if (!item || !['box', 'cylinder', 'tube', 'sphere', 'cone', 'wedge', 'part'].includes(item.type) || !Object.hasOwn(MATERIALS, item.material)) return null;
  if (item.type === 'part' && !Object.hasOwn(PARTS, item.part)) return null;
  const clean = { type: item.type, material: item.material, color: /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : MATERIALS[item.material].color };
  if (item.type === 'part') {
    clean.part = item.part;
    if (typeof item.uid === 'string' && item.uid.startsWith(item.part) && /^[a-z]+\d{1,3}$/.test(item.uid)) clean.uid = item.uid;
  }
  for (const [key, { min, max }] of Object.entries(FIELDS)) clean[key] = clamp(item[key], min, max, key === 'w' || key === 'h' || key === 'd' ? 1 : 0);
  for (const key of ['x', 'z']) clean[key] = clamp(item[key], -39, 39, 0);
  clean.base = clamp(item.base, 0, 20, 0);
  // A part fixed to a surface of a layer ('up' = on top of a board, 'down' = hanging under one).
  if (item.type === 'part' && item.pin === true && (item.face === 'up' || item.face === 'down')) {
    clean.pin = true;
    clean.face = item.face;
  }
  if (item.type === 'part' && typeof item.where === 'string') clean.where = item.where.slice(0, 40).replace(/[^\w .\-]/g, '');
  if (item.type !== 'part' && typeof item.layer === 'string') clean.layer = item.layer.slice(0, 24).replace(/[^\w .\-]/g, '').trim();
  return clean;
}

export class Builder {
  constructor(scene, key = MODEL_KEY) {
    this.key = key;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x22d3ee, depthTest: false }));
    this.outline.renderOrder = 20;
    this.outline.raycast = () => {};
    this.items = [];
    this.meshes = [];
    this.selected = -1;
    this.history = [];
    this.future = [];
    this.listeners = [];
    this.reload();
  }

  reload() {
    this.restore(JSON.stringify(loadList(this.key)));
    this.saved = JSON.stringify(this.items);
    this.history = [];
    this.future = [];
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  get item() {
    return this.items[this.selected] ?? null;
  }

  restore(json) {
    this.items = JSON.parse(json).map(valid).filter(Boolean).slice(0, LIMIT);
    this.assignIds();
    this.rebuild(); // the selection is kept if that shape still exists
  }

  rebuild() {
    for (const mesh of this.meshes) this.dispose(mesh);
    this.outline.removeFromParent();
    this.meshes = this.items.map((_, i) => this.createMesh(i));
    this.select(this.selected);
  }

  createMesh(index) {
    const mesh = new THREE.Mesh();
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.index = index;
    this.group.add(mesh);
    this.shape(mesh, this.items[index]);
    return mesh;
  }

  dispose(mesh) {
    mesh.geometry.dispose();
    mesh.material.dispose();
    this.group.remove(mesh);
  }

  /** Apply an item's size, look and position to its mesh. */
  shape(mesh, item) {
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh.geometry = makeGeometry(item);
    mesh.material = makeMaterial(item);
    this.position(mesh, item);
  }

  position(mesh, item) {
    const down = item.face === 'down'; // hangs under a board, upside down
    mesh.rotation.set(THREE.MathUtils.degToRad(item.rx) + (down ? Math.PI : 0), THREE.MathUtils.degToRad(item.ry), 0, 'YXZ');
    // Keep a tilted shape's lowest point on its support.
    const tilt = THREE.MathUtils.degToRad(Math.abs(item.rx));
    const halfHeight = (Math.cos(tilt) * item.h + Math.sin(tilt) * item.d) / 2;
    mesh.position.set(item.x, down ? item.base - item.lift - halfHeight : item.base + item.lift + halfHeight, item.z);
  }

  select(index) {
    this.selected = this.meshes[index] ? index : -1;
    this.outline.removeFromParent();
    this.outline.geometry.dispose();
    if (this.selected < 0) return;
    this.outline.geometry = new THREE.EdgesGeometry(this.meshes[this.selected].geometry, 25);
    this.meshes[this.selected].add(this.outline);
  }

  /** Every placed part gets its own name (led1, led2...) that the diagram wires to. */
  assignIds() {
    const taken = new Set();
    for (const item of this.items) {
      if (item.type !== 'part') continue;
      if (item.uid && !taken.has(item.uid)) { taken.add(item.uid); continue; }
      let n = 1;
      while (taken.has(`${item.part}${n}`) || this.items.some((o) => o !== item && o.uid === `${item.part}${n}`)) n++;
      item.uid = `${item.part}${n}`;
      taken.add(item.uid);
    }
  }

  /** Save, and remember the previous state for Undo. */
  commit() {
    this.assignIds();
    const now = JSON.stringify(this.items);
    if (now !== this.saved) {
      this.history.push(this.saved);
      if (this.history.length > 60) this.history.shift();
      this.saved = now;
      this.future = [];
      saveList(this.key, this.items);
    }
    this.listeners.forEach((fn) => fn());
  }

  undo() {
    const previous = this.history.pop();
    if (previous === undefined) return;
    this.future.push(this.saved);
    this.restore(previous);
    this.saved = previous;
    saveList(this.key, this.items);
    this.listeners.forEach((fn) => fn());
  }

  redo() {
    const next = this.future.pop();
    if (next === undefined) return;
    this.history.push(this.saved);
    this.restore(next);
    this.saved = next;
    saveList(this.key, this.items);
    this.listeners.forEach((fn) => fn());
  }

  /** Height of whatever lies under (x, z), ignoring one item. */
  support(x, z, ignore) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0));
    this.group.updateMatrixWorld(true);
    const hit = ray.intersectObjects(this.meshes.filter((mesh) => mesh !== ignore), false)[0];
    return hit ? snap(hit.point.y * 2) / 2 : 0;
  }

  add(kind, x, z, surface = null) {
    if (this.items.length >= LIMIT) return false;
    if (Object.hasOwn(PARTS, kind)) return this.addPart(kind, x, z, surface);
    const [w, h, d] = SHAPES[kind].size;
    const material = SHAPES[kind].material ?? (kind === 'wall' ? 'brick' : 'cardboard');
    const item = valid({
      type: SHAPES[kind].type ?? kind, material, color: MATERIALS[material].color,
      w, h, d, x: snap(x), z: snap(z), ry: 0, rx: 0, lift: 0, round: kind === 'tube' ? 0.2 : 0, taper: 0,
      base: this.support(x, z),
    });
    this.items.push(item);
    this.meshes.push(this.createMesh(this.items.length - 1));
    this.select(this.items.length - 1);
    this.commit();
    return true;
  }

  /** An IoT part (LED, relay...) dropped on the floor or on top of whatever is under it. */
  addPart(kind, x, z, surface = null) {
    const [w, h, d] = PARTS[kind].size;
    const item = valid({
      type: 'part', part: kind, material: 'plastic', color: PARTS[kind].accent,
      w, h, d, x: snap(x), z: snap(z), ry: 0, rx: 0, lift: 0, round: 0, taper: 0,
      ...(surface ? { pin: true, face: surface.face, where: surface.label, base: surface.y } : { base: this.support(x, z) }),
    });
    this.items.push(item);
    this.meshes.push(this.createMesh(this.items.length - 1));
    this.select(this.items.length - 1);
    this.commit();
    return true;
  }

  /** Live edit while a slider moves. Call commit() when it is released. */
  edit(changes) {
    const item = this.item;
    if (!item) return;
    Object.assign(item, changes);
    this.shape(this.meshes[this.selected], item);
    this.select(this.selected);
  }

  setMaterial(material) {
    this.edit({ material, color: MATERIALS[material].color });
    this.commit();
  }

  /** Gizmo move: horizontal position always, height only when the vertical handle is used. */
  placeAt(x, y, z, useHeight) {
    const item = this.item;
    if (!item) return;
    const mesh = this.meshes[this.selected];
    item.x = clamp(snap(x), -39, 39, 0);
    item.z = clamp(snap(z), -39, 39, 0);
    if (!item.pin) item.base = this.support(item.x, item.z, mesh);
    if (useHeight) {
      const tilt = THREE.MathUtils.degToRad(Math.abs(item.rx));
      const half = (Math.cos(tilt) * item.h + Math.sin(tilt) * item.d) / 2;
      item.lift = clamp(item.face === 'down' ? item.base - y - half : y - item.base - half, 0, 5, 0);
    }
    this.position(mesh, item);
  }

  /** Gizmo rotate: yaw and tilt only. */
  turnTo(rx, ry) {
    const item = this.item;
    if (!item) return;
    item.ry = ((Math.round(THREE.MathUtils.radToDeg(ry)) % 360) + 360) % 360;
    item.rx = clamp(Math.round(THREE.MathUtils.radToDeg(rx)), -90, 90, 0);
    this.position(this.meshes[this.selected], item);
  }

  /** Gizmo scale: fold the stretch into the real size and rebuild the shape. */
  stretch(sx, sy, sz) {
    const item = this.item;
    if (!item) return;
    const fit = (key, factor) => clamp(Math.round(item[key] * Math.abs(factor) * 100) / 100, FIELDS[key].min, FIELDS[key].max, item[key]);
    Object.assign(item, { w: fit('w', sx), h: fit('h', sy), d: fit('d', sz) });
    const mesh = this.meshes[this.selected];
    mesh.scale.set(1, 1, 1);
    this.shape(mesh, item);
    this.select(this.selected);
  }

  moveTo(x, z) {
    const item = this.item;
    if (!item) return;
    const mesh = this.meshes[this.selected];
    Object.assign(item, { x: clamp(snap(x), -39, 39, 0), z: clamp(snap(z), -39, 39, 0) });
    if (!item.pin) item.base = this.support(item.x, item.z, mesh);
    this.position(mesh, item);
  }

  duplicate() {
    if (!this.item || this.items.length >= LIMIT) return;
    const copy = { ...this.item, uid: undefined, x: clamp(snap(this.item.x + this.item.w + 0.1), -39, 39, 0) };
    this.items.push(copy);
    this.meshes.push(this.createMesh(this.items.length - 1));
    this.select(this.items.length - 1);
    this.commit();
  }

  remove() {
    if (!this.item) return;
    this.items.splice(this.selected, 1);
    this.selected = -1;
    this.rebuild();
    this.commit();
  }

  clear(keep = () => false) {
    this.items = this.items.filter(keep);
    this.selected = -1;
    this.rebuild();
    this.commit();
  }

  /** The nearest shape the ray hits. `allow(item)` limits which ones can be picked. */
  pick(raycaster, allow = () => true) {
    const meshes = this.meshes.filter((mesh) => allow(this.items[mesh.userData.index]));
    return raycaster.intersectObjects(meshes, false)[0] ?? null;
  }

  /** Circles that stop the rover and reflect the ultrasonic beam. */
  obstacles() {
    const circles = [];
    for (const item of this.items) {
      if (item.type === 'part') continue; // small parts do not stop the rover
      const bottom = item.base + item.lift;
      const top = bottom + item.h;
      if (top <= 0.22 || bottom >= 1.1) continue; // low enough to drive over, or overhead
      const nx = Math.max(1, Math.ceil(item.w / 0.5));
      const nz = Math.max(1, Math.ceil(item.d / 0.5));
      const radius = Math.min(0.5, Math.hypot(item.w / nx, item.d / nz) * 0.45);
      const angle = THREE.MathUtils.degToRad(item.ry);
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          const u = ((i + 0.5) / nx - 0.5) * item.w;
          const v = ((j + 0.5) / nz - 0.5) * item.d;
          circles.push({
            x: item.x + u * Math.cos(angle) + v * Math.sin(angle),
            z: item.z - u * Math.sin(angle) + v * Math.cos(angle),
            radius, height: top, climbable: false,
          });
        }
      }
    }
    return circles;
  }
}
