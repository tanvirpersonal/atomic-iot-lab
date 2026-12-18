/** Procedural IoT parts for the 3D Builder. Each part is one merged, vertex-coloured geometry. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Natural size [w, h, d] in builder units, and the colour of the part's accent (LED dome, button cap...). */
export const PARTS = {
  led: { label: 'LED', size: [0.25, 0.45, 0.25], accent: '#ff3b30' },
  buzzer: { label: 'Buzzer', size: [0.4, 0.3, 0.4], accent: '#1a1a1a' },
  button: { label: 'Button', size: [0.3, 0.25, 0.3], accent: '#2f6fd6' },
  relay: { label: 'Relay', size: [0.55, 0.45, 0.45], accent: '#2d6cdf' },
  ldr: { label: 'Light sensor', size: [0.26, 0.3, 0.26], accent: '#c9822b' },
  pir: { label: 'Motion PIR', size: [0.5, 0.4, 0.5], accent: '#f4f4f0' },
  soil: { label: 'Soil sensor', size: [0.22, 0.12, 0.9], accent: '#1f3a2b' },
  resistor: { label: 'Resistor', size: [0.6, 0.14, 0.14], accent: '#d9b777' },
  breadboard: { label: 'Breadboard', size: [1.6, 0.12, 0.55], accent: '#f0ece0' },
};

const MATS = { metal: '#c4c9cf', black: '#1b1d21', pcb: '#1f7a46', white: '#f2f2ee', gold: '#d4af37' };

/** One coloured primitive, with its base sitting at y = 0 unless lifted. */
function piece(kind, color, size, at = [0, 0, 0], turn = [0, 0, 0]) {
  let geometry;
  if (kind === 'box') geometry = new THREE.BoxGeometry(...size);
  else if (kind === 'cyl') geometry = new THREE.CylinderGeometry(size[0], size[0], size[1], 20);
  else geometry = new THREE.SphereGeometry(size[0], 20, 12, 0, Math.PI * 2, 0, Math.PI / 2); // dome
  if (turn[0] || turn[1] || turn[2]) geometry.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]);
  geometry.translate(at[0], at[1], at[2]);
  const rgb = new THREE.Color(color);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([rgb.r, rgb.g, rgb.b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // merged geometries must agree on attributes
  geometry.deleteAttribute('uv');
  return geometry.index ? geometry.toNonIndexed() : geometry;
}

const BUILD = {
  led: (c) => [
    piece('cyl', '#d8d8d8', [0.13, 0.04], [0, 0.08, 0]), piece('cyl', c, [0.1, 0.2], [0, 0.2, 0]),
    piece('dome', c, [0.1], [0, 0.3, 0]), piece('box', MATS.metal, [0.02, 0.1, 0.02], [-0.04, 0.03, 0]),
    piece('box', MATS.metal, [0.02, 0.08, 0.02], [0.04, 0.04, 0]),
  ],
  buzzer: (c) => [
    piece('cyl', c, [0.2, 0.25], [0, 0.145, 0]), piece('cyl', MATS.black, [0.04, 0.02], [0, 0.275, 0]),
    piece('box', MATS.metal, [0.02, 0.05, 0.02], [-0.1, 0.025, 0]), piece('box', MATS.metal, [0.02, 0.05, 0.02], [0.1, 0.025, 0]),
  ],
  button: (c) => [
    piece('box', '#4a4f57', [0.3, 0.1, 0.3], [0, 0.07, 0]), piece('cyl', c, [0.09, 0.1], [0, 0.17, 0]),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => piece('box', MATS.metal, [0.03, 0.04, 0.03], [x * 0.16, 0.02, z * 0.1])),
  ],
  relay: (c) => [
    piece('box', MATS.pcb, [0.55, 0.04, 0.45], [0, 0.02, 0]), piece('box', c, [0.34, 0.26, 0.3], [-0.05, 0.17, 0.02]),
    piece('box', '#2f8f4f', [0.5, 0.14, 0.09], [0, 0.11, 0.18]),
    ...[-1, 0, 1].map((x) => piece('cyl', MATS.metal, [0.025, 0.04], [x * 0.15, 0.24, 0.18])),
    piece('box', MATS.black, [0.08, 0.06, 0.06], [0.2, 0.07, -0.12]),
  ],
  ldr: (c) => [
    piece('cyl', c, [0.12, 0.04], [0, 0.1, 0]), piece('box', '#3a2410', [0.16, 0.012, 0.02], [0, 0.13, -0.04]),
    piece('box', '#3a2410', [0.16, 0.012, 0.02], [0, 0.13, 0.04]), piece('box', '#3a2410', [0.16, 0.012, 0.02], [0, 0.13, 0]),
    piece('box', MATS.metal, [0.02, 0.2, 0.02], [-0.05, 0.0, 0]), piece('box', MATS.metal, [0.02, 0.2, 0.02], [0.05, 0.0, 0]),
  ],
  pir: (c) => [
    piece('box', MATS.pcb, [0.5, 0.04, 0.5], [0, 0.02, 0]), piece('cyl', '#d9d9d4', [0.19, 0.06], [0, 0.07, 0]),
    piece('dome', c, [0.18], [0, 0.1, 0]), piece('box', MATS.black, [0.18, 0.1, 0.05], [0, 0.07, -0.21]),
  ],
  soil: (c) => [
    piece('box', c, [0.22, 0.02, 0.7], [0, 0.01, 0.1]), piece('box', MATS.gold, [0.1, 0.022, 0.5], [0, 0.011, 0.18]),
    piece('box', MATS.black, [0.18, 0.1, 0.16], [0, 0.07, -0.32]),
  ],
  resistor: (c) => [
    piece('cyl', c, [0.06, 0.28], [0, 0.07, 0], [0, 0, Math.PI / 2]),
    ...[[-0.09, '#8b4513'], [-0.03, '#111'], [0.03, '#d62828'], [0.1, MATS.gold]].map(([x, band]) => piece('cyl', band, [0.064, 0.03], [x, 0.07, 0], [0, 0, Math.PI / 2])),
    piece('box', MATS.metal, [0.14, 0.015, 0.015], [-0.22, 0.07, 0]), piece('box', MATS.metal, [0.14, 0.015, 0.015], [0.22, 0.07, 0]),
  ],
  breadboard: (c) => {
    const list = [piece('box', c, [1.6, 0.1, 0.55], [0, 0.05, 0])];
    for (const z of [-0.25, 0.25]) {
      list.push(piece('box', '#d62828', [1.5, 0.004, 0.02], [0, 0.102, z * 0.9 + (z > 0 ? 0 : 0.0)]));
      list.push(piece('box', '#2f6fd6', [1.5, 0.004, 0.02], [0, 0.102, z * 0.9 + (z > 0 ? -0.05 : 0.05)]));
    }
    list.push(piece('box', '#c9c5b8', [1.5, 0.006, 0.04], [0, 0.102, 0]));
    for (let i = 0; i < 25; i++) {
      for (const z of [-0.13, -0.09, -0.05, 0.05, 0.09, 0.13]) list.push(piece('box', '#4a4a48', [0.03, 0.006, 0.03], [-0.72 + i * 0.06, 0.102, z]));
    }
    return list;
  },
};

/** Geometry of a part at the item's size, centred on the origin. */
export function makePartGeometry({ part, w, h, d, color }) {
  const info = PARTS[part];
  const geometry = mergeGeometries(BUILD[part](color));
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const size = box.getSize(new THREE.Vector3());
  // Centre the shape, then stretch it to the requested size.
  geometry.translate(-(box.min.x + box.max.x) / 2, -(box.min.y + box.max.y) / 2, -(box.min.z + box.max.z) / 2);
  geometry.scale(w / (size.x || info.size[0]), h / (size.y || info.size[1]), d / (size.z || info.size[2]));
  geometry.computeVertexNormals();
  return geometry;
}
