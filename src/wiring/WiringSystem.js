/** Draws the saved circuit as jumper wires on the 3D rover. Editing happens in diagram.html. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SOCKETS } from '../hardware/AssemblySystem.js';
import { WIRES_KEY, loadList, saveList } from '../store.js';
import { evaluate, isGround, isPower, refusal } from './netlist.js';
import { isIotId, placedParts } from './iotParts.js';

const SIGNAL_COLORS = [0xfacc15, 0x22c55e, 0x3b82f6, 0xf97316, 0xa855f7, 0x06b6d4, 0xec4899, 0xf4f4f5];

export class WiringSystem {
  constructor(assembly) {
    this.assembly = assembly;
    this.meshes = new THREE.Group();
    assembly.root.add(this.meshes);
    this.reload();
    assembly.onChange(() => this.prune());
  }

  reload() {
    this.wires = [];
    for (const [a, b] of loadList(WIRES_KEY)) {
      if (this.usable(a) && this.usable(b) && !refusal(this.wires, a, b)) this.wires.push([a, b]);
    }
    this.redraw();
  }

  /** Which devices work with this circuit, plus their GPIO numbers. */
  report() {
    const parts = placedParts().map((part) => part.id);
    const present = new Set([...this.assembly.mounted.keys(), ...parts]);
    if (parts.length) present.add('esp32'); // a project with placed parts has its own ESP32 (USB powered)
    return evaluate(this.wires, present);
  }

  /** A pin that exists: on a mounted rover part, or on a part placed in the model (drawn only in the diagram). */
  usable(id) {
    if (isIotId(id)) return placedParts().some((part) => part.id === id.split(':')[0]);
    return Boolean(this.position(id)) || (id.startsWith('esp32:') && placedParts().length > 0);
  }

  /** Pin position in rover space, or null if that part is not mounted. */
  position(id) {
    const [socket, name] = id.split(':');
    const pin = this.assembly.mounted.get(socket)?.userData.pins.find((p) => p.name === name);
    return pin ? new THREE.Vector3(...SOCKETS[socket].at).add(pin.position) : null;
  }

  /** Removing a part removes its wires. */
  prune() {
    this.wires = this.wires.filter(([a, b]) => this.usable(a) && this.usable(b));
    saveList(WIRES_KEY, this.wires);
    this.redraw();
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
    const byColor = new Map();
    this.wires.forEach(([a, b], index) => {
      const from = this.position(a);
      const to = this.position(b);
      if (!from || !to) return; // wires to placed parts are drawn in the diagram only
      const lift = (p) => new THREE.Vector3(p.x, p.y + 0.14, p.z);
      const middle = from.clone().lerp(to, 0.5);
      // Spread heights so neighbouring wires do not merge into one.
      middle.y = Math.max(from.y, to.y) + 0.2 + from.distanceTo(to) * 0.18 + (index % 5) * 0.045;
      const curve = new THREE.CatmullRomCurve3([from, lift(from), middle, lift(to), to], false, 'centripetal');
      const color = this.color(a, b, index);
      if (!byColor.has(color)) byColor.set(color, []);
      byColor.get(color).push(new THREE.TubeGeometry(curve, 24, 0.012, 5));
    });
    // One mesh per insulation colour.
    for (const [color, tubes] of byColor) {
      const mesh = new THREE.Mesh(mergeGeometries(tubes), new THREE.MeshStandardMaterial({ color, roughness: 0.45 }));
      for (const tube of tubes) tube.dispose();
      mesh.raycast = () => {};
      this.meshes.add(mesh);
    }
  }
}
