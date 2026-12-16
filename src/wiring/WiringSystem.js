import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { SOCKETS } from '../hardware/AssemblySystem.js';
import { AUTO_WIRES, evaluate, isGround, isPower, pinName, refusal } from './netlist.js';

const STORAGE_KEY = 'atomic-iot-lab.wires';
const SIGNAL_COLORS = [0xfacc15, 0x22c55e, 0x3b82f6, 0xf97316, 0xa855f7, 0x06b6d4, 0xec4899, 0xf4f4f5];

export class WiringSystem {
  constructor(assembly) {
    this.assembly = assembly;
    this.wires = [];
    this.meshes = new THREE.Group();
    this.badges = new THREE.Group();
    assembly.root.add(this.meshes, this.badges);
    this.focus = null;   // socket id whose pins are shown
    this.pending = null; // first pin of a new wire
    this.message = '';
    this.listeners = [];
    this.load();
    assembly.onChange(() => this.prune());
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  /** Every pin of a mounted part, as { id, name, position } in rover space. */
  pinsOf(socket) {
    const group = this.assembly.mounted.get(socket);
    if (!group) return [];
    const origin = new THREE.Vector3(...SOCKETS[socket].at);
    return group.userData.pins.map((pin) => ({
      id: `${socket}:${pin.name}`, name: pin.name, local: pin.position, position: origin.clone().add(pin.position),
    }));
  }

  pin(id) {
    return this.pinsOf(id.split(':')[0]).find((pin) => pin.id === id);
  }

  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? [];
      for (const [a, b] of saved) {
        if (this.pin(a) && this.pin(b) && !refusal(this.wires, a, b)) this.wires.push([a, b]);
      }
    } catch { /* missing or unreadable save */ }
    this.redraw();
  }

  changed() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.wires));
    } catch { /* storage unavailable */ }
    this.redraw();
    this.refreshBadges();
    this.listeners.forEach((fn) => fn());
  }

  prune() {
    this.wires = this.wires.filter(([a, b]) => this.pin(a) && this.pin(b));
    if (this.pending && !this.pin(this.pending)) this.pending = null;
    if (this.focus && !this.assembly.mounted.has(this.focus)) this.focus = null;
    this.changed();
  }

  report() {
    return evaluate(this.wires, new Set(this.assembly.mounted.keys()));
  }

  setFocus(socket) {
    this.focus = socket;
    this.refreshBadges();
    this.listeners.forEach((fn) => fn());
  }

  choose(id) {
    if (!this.pending) {
      this.pending = id;
      this.message = `${id.replace(':', ' ')} selected. Now pick the other end.`;
    } else if (this.pending === id) {
      this.pending = null;
      this.message = '';
    } else {
      const problem = refusal(this.wires, this.pending, id);
      this.message = problem ?? 'Wire added.';
      if (!problem) this.wires.push([this.pending, id]);
      this.pending = null;
    }
    this.changed();
  }

  remove(index) {
    this.wires.splice(index, 1);
    this.message = 'Wire removed.';
    this.changed();
  }

  autoWire() {
    this.wires = [];
    for (const [a, b] of AUTO_WIRES) {
      if (this.pin(a) && this.pin(b) && !refusal(this.wires, a, b)) this.wires.push([a, b]);
    }
    this.pending = null;
    this.message = `Auto-wired ${this.wires.length} connections.`;
    this.changed();
  }

  clear() {
    this.wires = [];
    this.pending = null;
    this.message = 'All wires removed.';
    this.changed();
  }

  color(a, b, index) {
    if (isGround(a) || isGround(b)) return 0x111111;
    if (isPower(a) || isPower(b)) return 0xdc2626;
    return SIGNAL_COLORS[index % SIGNAL_COLORS.length];
  }

  redraw() {
    for (const mesh of this.meshes.children) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.meshes.clear();
    this.wires.forEach(([a, b], index) => {
      const from = this.pin(a).position;
      const to = this.pin(b).position;
      const span = from.distanceTo(to);
      const lift = (p, h) => new THREE.Vector3(p.x, p.y + h, p.z);
      const middle = from.clone().lerp(to, 0.5);
      // Spread heights so neighbouring wires do not merge into one.
      middle.y = Math.max(from.y, to.y) + 0.2 + span * 0.18 + (index % 5) * 0.045;
      const curve = new THREE.CatmullRomCurve3([from, lift(from, 0.14), middle, lift(to, 0.14), to], false, 'centripetal');
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 48, 0.012, 6),
        new THREE.MeshStandardMaterial({ color: this.color(a, b, index), roughness: 0.45 }),
      );
      mesh.castShadow = true;
      mesh.raycast = () => {};
      this.meshes.add(mesh);
    });
  }

  /** Floating pin buttons for the focused part only, so they stay readable. */
  refreshBadges() {
    for (const badge of this.badges.children) badge.element.remove();
    this.badges.clear();
    if (!this.focus) return;
    const pins = this.pinsOf(this.focus);
    const columns = this.focus === 'esp32';
    pins.forEach((pin, index) => {
      const holder = document.createElement('div');
      const button = document.createElement('button');
      button.className = 'pin-badge';
      if (columns && pin.name !== 'U.FL') button.classList.add(pin.local.x < 0 ? 'left' : 'right');
      else button.style.setProperty('--row', String(index % 3));
      button.classList.toggle('active', this.pending === pin.id);
      button.textContent = pinName(pin.id);
      button.addEventListener('click', () => this.choose(pin.id));
      holder.append(button);
      const badge = new CSS2DObject(holder);
      badge.position.copy(pin.position);
      this.badges.add(badge);
    });
  }
}
