/**
 * Procedural meshes for every part. Each builder returns a Group whose origin is
 * the mounting point. userData.pins lists { name, position } in local space for wiring.
 * The rover faces +Z; its left side is +X.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { labelTexture } from '../scene/textures.js';

const materials = new Map();
function mat(color, roughness = 0.6, metalness = 0) {
  const key = `${color}/${roughness}/${metalness}`;
  if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  return materials.get(key);
}
const METAL = () => mat(0xc4c9cf, 0.35, 0.85);
const GOLD = () => mat(0xd9a93a, 0.35, 0.8);
const BLACK = () => mat(0x15171b, 0.7);

function add(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
const box = (p, w, h, d, m, x, y, z) => add(p, new THREE.BoxGeometry(w, h, d), m, x, y, z);
/** A box with softened edges, which catches light like a moulded or routed part. */
const rounded = (p, w, h, d, m, x, y, z) =>
  add(p, new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.3), m, x, y, z);

/** Printed text lying flat on top of something. */
function decal(parent, lines, w, d, x, y, z, options) {
  const material = new THREE.MeshBasicMaterial({
    map: labelTexture(lines, { width: 256, height: Math.round((256 * d) / w), ...options }), transparent: true, depthWrite: false,
  });
  const mesh = add(parent, new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), material, x, y, z);
  mesh.castShadow = false;
  return mesh;
}
const cylinder = (p, r, h, m, x, y, z, segments = 24) =>
  add(p, new THREE.CylinderGeometry(r, r, h, segments), m, x, y, z);

/** Merges a group's still meshes into one per material, to save draw calls. */
function bake(group) {
  const batches = new Map();
  for (const mesh of group.children) {
    if (!mesh.isMesh || mesh.userData.keep) continue;
    if (!batches.has(mesh.material)) batches.set(mesh.material, []);
    batches.get(mesh.material).push(mesh);
  }
  for (const [material, meshes] of batches) {
    if (meshes.length < 2) continue;
    const pieces = meshes.map((mesh) => {
      mesh.updateMatrix();
      const piece = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      return piece.applyMatrix4(mesh.matrix);
    });
    add(group, mergeGeometries(pieces), material);
    for (const piece of pieces) piece.dispose();
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      group.remove(mesh);
    }
  }
  return group;
}

/** Adds a visible header pin and records it for the wiring system. */
function pin(group, name, x, y, z) {
  box(group, 0.025, 0.09, 0.025, GOLD(), x, y - 0.045, z);
  group.userData.pins.push({ name, position: new THREE.Vector3(x, y, z) });
}

function part() {
  const group = new THREE.Group();
  group.userData.pins = [];
  return group;
}

function cardboardTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b98a54';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 12) {
    ctx.fillStyle = 'rgba(80,52,24,0.10)';
    ctx.fillRect(x, 0, 5, 256);
  }
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,230,190,0.18)' : 'rgba(70,45,20,0.18)';
    ctx.fillRect((i * 97) % 256, (i * 57 + (i % 13) * 19) % 256, 2, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The wavy paper layer visible on a corrugated cardboard edge, running along X. */
function flute(length, height) {
  const points = [];
  const waves = Math.round(length / 0.09);
  for (let i = 0; i <= waves * 8; i++) {
    const t = i / (waves * 8);
    points.push(new THREE.Vector3((t - 0.5) * length, Math.sin(t * waves * Math.PI * 2) * height / 2, 0));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), waves * 8, 0.008, 4);
}

export const DECK_Y = 0.65;

export function chassis() {
  const group = part();
  const board = new THREE.MeshStandardMaterial({ map: cardboardTexture(), roughness: 0.95 });
  for (const y of [DECK_Y - 0.0125, DECK_Y - 0.0875]) rounded(group, 1.8, 0.025, 2.6, board, 0, y, 0);
  const paper = mat(0x9a6f3f, 0.95);
  for (const z of [-1.28, 1.28]) add(group, flute(1.78, 0.05), paper, 0, DECK_Y - 0.05, z);
  for (const x of [-0.88, 0.88]) {
    add(group, flute(2.58, 0.05), paper, x, DECK_Y - 0.05, 0).rotation.y = Math.PI / 2;
  }
  return bake(group);
}

function esp32() {
  const group = part();
  rounded(group, 0.52, 0.04, 0.98, mat(0x10251c, 0.4), 0, 0.09, 0);
  rounded(group, 0.3, 0.07, 0.34, METAL(), 0, 0.145, -0.2); // WROOM-32U can
  decal(group, ['ESP32', 'WROOM-32U'], 0.28, 0.2, 0, 0.182, -0.2, { color: '#20252c', font: 46 });
  decal(group, ['DevKit V1'], 0.3, 0.09, 0, 0.112, 0.27, { font: 44 });
  cylinder(group, 0.03, 0.03, GOLD(), 0.1, 0.19, -0.33); // U.FL socket
  box(group, 0.15, 0.07, 0.13, METAL(), 0, 0.14, 0.45); // USB
  for (const x of [-0.13, 0.13]) box(group, 0.08, 0.05, 0.08, BLACK(), x, 0.135, 0.38); // EN / BOOT
  group.userData.led = box(group, 0.04, 0.02, 0.06,
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x000000 }), 0.09, 0.12, 0.14);
  group.userData.led.userData.keep = true;
  const left = ['EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'D13', 'GND', 'VIN'];
  const right = ['D23', 'D22', 'TX0', 'RX0', 'D21', 'D19', 'D18', 'D5', 'TX2', 'RX2', 'D4', 'D2', 'D15', 'GND', '3V3'];
  left.forEach((name, i) => pin(group, name === 'GND' ? 'GND.1' : name, -0.23, 0.2, -0.43 + i * 0.061));
  right.forEach((name, i) => pin(group, name === 'GND' ? 'GND.2' : name, 0.23, 0.2, -0.43 + i * 0.061));
  group.userData.pins.push({ name: 'U.FL', position: new THREE.Vector3(0.1, 0.21, -0.33) });
  return group;
}

function l298n() {
  const group = part();
  rounded(group, 0.86, 0.05, 0.8, mat(0xa3201d, 0.4), 0, 0.08, 0);
  decal(group, ['L298N'], 0.3, 0.1, 0, 0.107, 0.2, { font: 72 });
  box(group, 0.34, 0.3, 0.2, BLACK(), 0, 0.26, -0.08); // heatsink
  for (let i = -3; i <= 3; i++) box(group, 0.02, 0.3, 0.1, BLACK(), i * 0.048, 0.26, 0.07);
  for (const x of [-0.24, 0.24]) cylinder(group, 0.06, 0.18, mat(0x334155, 0.3, 0.6), x, 0.19, 0.18);
  const terminal = mat(0x1e5fbf, 0.5);
  for (const x of [-0.37, 0.37]) box(group, 0.12, 0.13, 0.3, terminal, x, 0.17, -0.05);
  box(group, 0.4, 0.13, 0.12, terminal, -0.1, 0.17, -0.33);
  pin(group, 'OUT1', 0.37, 0.28, -0.13); pin(group, 'OUT2', 0.37, 0.28, 0.03);
  pin(group, 'OUT3', -0.37, 0.28, 0.03); pin(group, 'OUT4', -0.37, 0.28, -0.13);
  pin(group, '12V', -0.23, 0.28, -0.33); pin(group, 'GND', -0.1, 0.28, -0.33); pin(group, '5V', 0.03, 0.28, -0.33);
  ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'].forEach((name, i) => pin(group, name, -0.25 + i * 0.1, 0.21, 0.33));
  return group;
}

/** TT gear motor. Origin is the deck underside; `side` is +1 left, -1 right. */
function motor(side) {
  const group = part();
  const yellow = mat(0xf2c21b, 0.45);
  rounded(group, 0.42, 0.24, 0.52, yellow, 0, -0.17, 0);
  cylinder(group, 0.12, 0.34, METAL(), 0, -0.17, 0.4).rotation.x = Math.PI / 2;
  box(group, 0.24, 0.1, 0.2, yellow, 0, -0.05, 0);
  cylinder(group, 0.045, 0.34, mat(0xf4f4f5, 0.4), side * 0.34, -0.17, -0.1).rotation.z = Math.PI / 2;
  pin(group, 'M+', -side * 0.08, -0.08, 0.58);
  pin(group, 'M-', side * 0.08, -0.08, 0.58);
  return group;
}

/** Origin is the axle. userData.spin rotates around X when driving. */
function wheel() {
  const group = part();
  const spin = new THREE.Group();
  group.add(spin);
  add(spin, new THREE.TorusGeometry(0.29, 0.09, 12, 40), BLACK()).rotation.y = Math.PI / 2;
  cylinder(spin, 0.24, 0.13, mat(0xf2c21b, 0.45), 0, 0, 0).rotation.z = Math.PI / 2;
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    box(spin, 0.17, 0.035, 0.05, BLACK(), 0, Math.cos(a) * 0.375, Math.sin(a) * 0.375).rotation.x = a;
  }
  for (const angle of [0, Math.PI / 2]) box(spin, 0.15, 0.4, 0.04, BLACK(), 0, 0, 0).rotation.x = angle;
  group.userData.spin = spin;
  return group;
}

function caster() {
  const group = part();
  box(group, 0.3, 0.04, 0.3, METAL(), 0, -0.02, 0);
  cylinder(group, 0.07, 0.28, METAL(), 0, -0.18, 0);
  add(group, new THREE.SphereGeometry(0.15, 24, 16), METAL(), 0, -0.4, 0);
  return group;
}

function battery() {
  const group = part();
  box(group, 0.62, 0.1, 0.72, BLACK(), 0, -0.06, 0);
  for (const x of [-0.14, 0.14]) {
    cylinder(group, 0.13, 0.64, mat(0x16a34a, 0.4), x, -0.21, 0).rotation.x = Math.PI / 2;
  }
  pin(group, 'BAT+', 0.33, -0.02, 0.3);
  pin(group, 'BAT-', -0.33, -0.02, 0.3);
  return group;
}

function antenna() {
  const group = part();
  box(group, 0.16, 0.08, 0.16, BLACK(), 0, 0.04, 0);
  cylinder(group, 0.05, 0.14, GOLD(), 0, 0.15, 0);
  cylinder(group, 0.04, 0.95, BLACK(), 0, 0.69, 0);
  cylinder(group, 0.052, 0.1, BLACK(), 0, 1.19, 0);
  group.userData.pins.push({ name: 'U.FL', position: new THREE.Vector3(0, 0.12, 0.09) });
  return group;
}

function hcsr04() {
  const group = part();
  box(group, 0.82, 0.36, 0.04, mat(0x1d4ed8, 0.5), 0, 0.25, 0);
  for (const x of [-0.22, 0.22]) {
    cylinder(group, 0.15, 0.14, METAL(), x, 0.25, 0.09).rotation.x = Math.PI / 2;
    cylinder(group, 0.11, 0.02, BLACK(), x, 0.25, 0.165).rotation.x = Math.PI / 2;
  }
  ['VCC', 'TRIG', 'ECHO', 'GND'].forEach((name, i) => pin(group, name, -0.09 + i * 0.06, 0.09, -0.05));
  const length = 3;
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(Math.tan(THREE.MathUtils.degToRad(15)) * length, length, 12, 1, true)
      .rotateX(-Math.PI / 2).translate(0, 0, length / 2),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.3, depthWrite: false }),
  );
  cone.position.set(0, 0.25, 0.17);
  cone.raycast = () => {}; // the beam is not a tappable surface
  group.add(cone);
  group.userData.cone = cone;
  return group;
}

function servo() {
  const group = part();
  const blue = mat(0x2563eb, 0.35);
  rounded(group, 0.36, 0.24, 0.18, blue, 0, 0.12, 0);
  box(group, 0.5, 0.03, 0.18, blue, 0, 0.18, 0);
  cylinder(group, 0.07, 0.07, blue, 0.09, 0.27, 0);
  const horn = new THREE.Group();
  horn.position.set(0.09, 0.32, 0);
  box(horn, 0.34, 0.03, 0.07, mat(0xf4f4f5, 0.4), -0.08, 0, 0);
  group.add(horn);
  group.userData.horn = horn;
  ['SIG', 'VCC', 'GND'].forEach((name, i) => pin(group, name, -0.23, 0.11, -0.05 + i * 0.05));
  return group;
}

function dht22() {
  const group = part();
  const white = mat(0xe5e7eb, 0.6);
  rounded(group, 0.24, 0.36, 0.12, white, 0, 0.26, 0);
  for (let i = 0; i < 5; i++) box(group, 0.18, 0.025, 0.02, mat(0x64748b), 0, 0.18 + i * 0.055, 0.062);
  ['VCC', 'DATA', 'NC', 'GND'].forEach((name, i) => pin(group, name, -0.075 + i * 0.05, 0.09, 0));
  return group;
}

/** Screen faces the rear (-Z). Draw on userData.screen.canvas, then set texture.needsUpdate. */
function oled() {
  const group = part();
  box(group, 0.62, 0.46, 0.04, mat(0x1e3a8a, 0.5), 0, 0.31, 0);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#04070c';
  ctx.fillRect(0, 0, 256, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const screen = add(group, new THREE.PlaneGeometry(0.54, 0.27), new THREE.MeshBasicMaterial({ map: texture }), 0, 0.29, -0.022);
  screen.rotation.y = Math.PI;
  screen.userData.keep = true;
  group.userData.screen = { canvas, texture };
  ['GND', 'VCC', 'SCL', 'SDA'].forEach((name, i) => pin(group, name, 0.09 - i * 0.06, 0.62, 0));
  return group;
}

/** 1k / 2k resistor divider that brings a 5 V signal down to 3.3 V. */
function divider() {
  const group = part();
  box(group, 0.3, 0.03, 0.22, mat(0x166534, 0.6), 0, 0.03, 0);
  for (const x of [-0.07, 0.07]) cylinder(group, 0.03, 0.14, mat(0xd6b98c, 0.6), x, 0.07, 0).rotation.x = Math.PI / 2;
  ['IN', 'OUT', 'GND'].forEach((name, i) => pin(group, name, -0.1 + i * 0.1, 0.13, 0.08));
  return group;
}

/** Builds a part and merges its still pieces, including inside moving sub-groups. */
function baked(build) {
  return (socket) => {
    const group = build(socket);
    for (const child of [group.userData.spin, group.userData.horn]) if (child) bake(child);
    return bake(group);
  };
}

/** Catalogue shown in the parts tray. */
export const PARTS = {
  esp32: { label: 'ESP32 DevKit (32U)', build: esp32 },
  l298n: { label: 'L298N motor driver', build: l298n },
  battery: { label: 'Battery 2x18650', build: battery },
  motor: { label: 'TT gear motor', build: (socket) => motor(socket.side) },
  wheel: { label: 'Wheel', build: wheel },
  caster: { label: 'Swivel caster', build: caster },
  antenna: { label: '2.4 GHz antenna', build: antenna },
  hcsr04: { label: 'HC-SR04 ultrasonic', build: hcsr04 },
  divider: { label: 'Echo divider', build: divider },
  servo: { label: 'SG90 servo', build: servo },
  dht22: { label: 'DHT22 sensor', build: dht22 },
  oled: { label: 'OLED 128x64', build: oled },
};

for (const entry of Object.values(PARTS)) entry.build = baked(entry.build);
