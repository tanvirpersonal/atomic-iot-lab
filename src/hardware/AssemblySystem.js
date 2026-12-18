import * as THREE from 'three';
import { PARTS, DECK_Y, chassis } from './ComponentFactory.js';
import { BUILD_KEY, loadList, saveList } from '../store.js';

const UNDER = DECK_Y - 0.1;

/** Each socket accepts one part type. `needs` names a socket that must be filled first. */
export const SOCKETS = {
  esp32: { part: 'esp32', at: [0.3, DECK_Y, 0.12] },
  l298n: { part: 'l298n', at: [0, DECK_Y, -0.8] },
  battery: { part: 'battery', at: [0, UNDER, 0.2] },
  motorL: { part: 'motor', at: [0.66, UNDER, -0.55], side: 1 },
  motorR: { part: 'motor', at: [-0.66, UNDER, -0.55], side: -1 },
  wheelL: { part: 'wheel', at: [1.12, 0.38, -0.65], needs: 'motorL' },
  wheelR: { part: 'wheel', at: [-1.12, 0.38, -0.65], needs: 'motorR' },
  caster: { part: 'caster', at: [0, UNDER, 1.0] },
  antenna: { part: 'antenna', at: [0.72, DECK_Y, -1.14] },
  hcsr04: { part: 'hcsr04', at: [0, DECK_Y, 1.24] },
  servo: { part: 'servo', at: [0, DECK_Y, 0.92] },
  dht22: { part: 'dht22', at: [-0.6, DECK_Y, -0.12] },
  divider: { part: 'divider', at: [-0.3, DECK_Y, 0.95] },
  oled: { part: 'oled', at: [-0.42, DECK_Y, 0.42] },
};

const DROP = 0.9;

/** A soft dark patch under the chassis, which the sun shadow alone is too sharp to give. */
function contactShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
  fade.addColorStop(0, 'rgba(0,0,0,0.45)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 128, 128);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 3.6).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  );
  mesh.position.y = 0.015;
  mesh.raycast = () => {};
  return mesh;
}

export class AssemblySystem {
  constructor(scene) {
    this.root = new THREE.Group();
    this.chassis = chassis();
    this.root.add(this.chassis, contactShadow());
    scene.add(this.root);

    this.mounted = new Map(); // socket id -> part group
    this.listeners = [];
    this.selected = null;
    this.time = 0;
    this.buildVisuals();
    this.load();
  }

  buildVisuals() {
    this.markers = new Map();
    const ring = new THREE.TorusGeometry(0.13, 0.022, 8, 32).rotateX(Math.PI / 2);
    for (const [id, socket] of Object.entries(SOCKETS)) {
      const marker = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({
        color: 0x22d3ee, transparent: true, depthTest: false,
      }));
      marker.position.set(...socket.at);
      marker.renderOrder = 10;
      marker.visible = false;
      this.root.add(marker);
      this.markers.set(id, marker);
    }
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  changed() {
    this.refreshMarkers();
    saveList(BUILD_KEY, [...this.mounted.keys()]);
    this.listeners.forEach((fn) => fn());
  }

  load() {
    const saved = loadList(BUILD_KEY);
    for (const id of Object.keys(SOCKETS)) if (saved.includes(id)) this.place(id, false);
  }

  /** Re-read the saved build (another page may have changed it), then call changed(). */
  reload() {
    for (const id of [...this.mounted.keys()]) this.detach(id);
    for (const id of Object.keys(SOCKETS)) if (loadList(BUILD_KEY).includes(id)) this.place(id, false);
  }

  canMount(id) {
    const socket = SOCKETS[id];
    return !this.mounted.has(id) && (!socket.needs || this.mounted.has(socket.needs));
  }

  freeSockets(partId) {
    return Object.keys(SOCKETS).filter((id) => SOCKETS[id].part === partId && this.canMount(id));
  }

  select(partId) {
    this.selected = partId;
    this.refreshMarkers();
  }

  refreshMarkers() {
    const free = this.selected ? this.freeSockets(this.selected) : [];
    for (const [id, marker] of this.markers) marker.visible = free.includes(id);
  }

  place(id, animate) {
    if (!SOCKETS[id] || !this.canMount(id)) return false;
    const socket = SOCKETS[id];
    const group = PARTS[socket.part].build(socket);
    group.position.set(...socket.at);
    group.userData.socket = id;
    group.userData.drop = animate ? 1 : 0;
    this.root.add(group);
    this.mounted.set(id, group);
    return true;
  }

  mount(id) {
    if (!this.place(id, true)) return false;
    if (!this.freeSockets(this.selected).length) this.selected = null;
    this.changed();
    return true;
  }

  detach(id) {
    const group = this.mounted.get(id);
    if (!group) return;
    for (const [other, socket] of Object.entries(SOCKETS)) if (socket.needs === id) this.detach(other);
    this.root.remove(group);
    group.traverse((node) => node.geometry?.dispose());
    this.mounted.delete(id);
  }

  unmount(id) {
    this.detach(id);
    this.changed();
  }

  assembleAll() {
    for (const id of Object.keys(SOCKETS)) this.place(id, true);
    this.selected = null;
    this.changed();
  }

  clear() {
    for (const id of [...this.mounted.keys()]) this.detach(id);
    this.changed();
  }

  /** Nearest open socket to a tap, measured on screen so hidden and small sockets stay tappable. */
  socketAt(x, y, camera, rect, reach = 44) {
    let best = null;
    const point = new THREE.Vector3();
    for (const [id, marker] of this.markers) {
      if (!marker.visible) continue;
      marker.getWorldPosition(point).project(camera);
      const distance = Math.hypot(
        rect.left + ((point.x + 1) / 2) * rect.width - x,
        rect.top + ((1 - point.y) / 2) * rect.height - y,
      );
      if (distance < reach) { best = id; reach = distance; }
    }
    return best;
  }

  partAt(raycaster) {
    const hit = raycaster.intersectObjects([...this.mounted.values()], true)[0];
    let node = hit?.object;
    while (node && !node.userData.socket) node = node.parent;
    return node?.userData.socket ?? null;
  }

  update(dt) {
    this.time += dt;
    const pulse = 1 + Math.sin(this.time * 5) * 0.2;
    for (const marker of this.markers.values()) marker.scale.setScalar(pulse);
    for (const [id, group] of this.mounted) {
      const t = group.userData.drop = Math.max(0, group.userData.drop - dt * 3);
      group.position.y = SOCKETS[id].at[1] + DROP * t * t;
    }
  }
}
