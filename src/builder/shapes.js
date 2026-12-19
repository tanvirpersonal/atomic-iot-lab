/** Geometry and materials for user-made structures. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { seededRandom } from '../scene/textures.js';
import { makePartGeometry } from './parts.js';

export const SHAPES = {
  box: { label: 'Box', size: [1, 0.6, 1] },
  board: { label: 'Board', type: 'box', size: [3, 0.1, 2], material: 'pcb' },
  plate: { label: 'Plate', type: 'box', size: [2, 0.1, 1.4] },
  wall: { label: 'Wall', type: 'box', size: [2.4, 1.2, 0.15] },
  cylinder: { label: 'Cylinder', size: [0.8, 1, 0.8] },
  tube: { label: 'Tube', size: [1, 0.8, 1] },
  sphere: { label: 'Ball', size: [0.8, 0.8, 0.8] },
  cone: { label: 'Cone', size: [0.8, 1, 0.8] },
  wedge: { label: 'Ramp', size: [1.2, 0.5, 1.6] },
};

export const MATERIALS = {
  cardboard: { label: 'Cardboard', color: '#b98a54', roughness: 0.95, grain: 'paper' },
  wood: { label: 'Wood', color: '#a9713f', roughness: 0.65, grain: 'wood' },
  plastic: { label: 'Plastic', color: '#2f6fd6', roughness: 0.35 },
  metal: { label: 'Metal', color: '#c4c9cf', roughness: 0.3, metalness: 0.9 },
  acrylic: { label: 'Clear acrylic', color: '#9fe3f5', roughness: 0.08, opacity: 0.4 },
  rubber: { label: 'Rubber', color: '#24272c', roughness: 1 },
  pcb: { label: 'Circuit board', color: '#1f7a46', roughness: 0.5 },
  brick: { label: 'Brick', color: '#a9503d', roughness: 0.9, grain: 'brick' },
};

const textures = new Map();
function grainTexture(kind) {
  if (textures.has(kind)) return textures.get(kind);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const random = seededRandom(9);
  ctx.fillStyle = '#eee';
  ctx.fillRect(0, 0, 256, 256);
  if (kind === 'wood') {
    for (let y = 0; y < 256; y += 3) {
      ctx.fillStyle = `rgba(70,40,15,${0.08 + random() * 0.28})`;
      ctx.fillRect(0, y + Math.sin(y * 0.09) * 3, 256, 1 + random() * 2);
    }
  } else if (kind === 'brick') {
    ctx.fillStyle = '#fff';
    for (let row = 0; row < 8; row++) {
      ctx.fillRect(0, row * 32, 256, 3);
      for (let x = (row % 2) * 32; x < 256; x += 64) ctx.fillRect(x, row * 32, 3, 32);
    }
  } else {
    for (let i = 0; i < 5000; i++) {
      ctx.fillStyle = random() < 0.5 ? 'rgba(80,50,20,0.25)' : 'rgba(255,255,255,0.4)';
      ctx.fillRect(random() * 256, random() * 256, 2, 1);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textures.set(kind, texture);
  return texture;
}

export function makeMaterial(item) {
  if (item.type === 'part') return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
  const look = MATERIALS[item.material];
  return new THREE.MeshStandardMaterial({
    color: item.color,
    map: look.grain ? grainTexture(look.grain) : null,
    roughness: look.roughness,
    metalness: look.metalness ?? 0,
    transparent: Boolean(look.opacity),
    opacity: look.opacity ?? 1,
    depthWrite: !look.opacity,
    side: item.type === 'tube' ? THREE.DoubleSide : THREE.FrontSide,
  });
}

/** Geometry of the item's real size, centred on the origin. */
export function makeGeometry({ type, w, h, d, round, taper, part, color }) {
  if (type === 'part') return makePartGeometry({ part, w, h, d, color });
  let geometry;
  if (type === 'box') {
    const radius = Math.min(w, h, d) * 0.5 * Math.min(round, 0.98);
    geometry = radius > 0.005 ? new RoundedBoxGeometry(w, h, d, 3, radius) : new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  } else if (type === 'wedge') {
    const side = new THREE.Shape().moveTo(-d / 2, -h / 2).lineTo(d / 2, -h / 2).lineTo(d / 2, h / 2).closePath();
    // Profile is drawn in X/Y, then turned so the slope rises towards -Z.
    geometry = new THREE.ExtrudeGeometry(side, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
  } else {
    if (type === 'sphere') geometry = new THREE.SphereGeometry(0.5, 32, 20);
    else if (type === 'cone') geometry = new THREE.ConeGeometry(0.5, 1, 32);
    else if (type === 'tube') {
      const inner = 0.5 - (0.04 + 0.4 * round) * 0.5;
      geometry = new THREE.LatheGeometry(
        [[inner, -0.5], [0.5, -0.5], [0.5, 0.5], [inner, 0.5], [inner, -0.5]].map(([x, y]) => new THREE.Vector2(x, y)), 40);
    } else geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
    geometry.scale(w, h, d);
  }
  if (taper > 0) {
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const k = 1 - taper * (position.getY(i) / h + 0.5);
      position.setXYZ(i, position.getX(i) * k, position.getY(i), position.getZ(i) * k);
    }
    geometry.computeVertexNormals();
  }
  return geometry;
}
