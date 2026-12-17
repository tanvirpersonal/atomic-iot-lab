/** Procedural textures, so the app needs no image downloads. */
import * as THREE from 'three';

export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise that repeats every `cells` lattice steps, so textures tile. */
function tileNoise(seed, cells) {
  const random = seededRandom(seed);
  const lattice = Float32Array.from({ length: cells * cells }, random);
  const at = (x, y) => lattice[(y % cells) * cells + (x % cells)];
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = (x - xi) ** 2 * (3 - 2 * (x - xi));
    const fy = (y - yi) ** 2 * (3 - 2 * (y - yi));
    const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * fx;
    const bottom = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * fx;
    return top + (bottom - top) * fy;
  };
}

function canvasTexture(size, paint, color = true) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d'), size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const GROUND = {
  dirt: { grain: 0.5, patches: 0.5, specks: 2600, bump: 3.2, ripple: 0 },
  concrete: { grain: 0.22, patches: 0.22, specks: 1400, bump: 1.1, ripple: 0 },
  sand: { grain: 0.3, patches: 0.18, specks: 3500, bump: 2.2, ripple: 0.5 },
  ice: { grain: 0.05, patches: 0.3, specks: 80, bump: 0.35, ripple: 0 },
};

/** Grey albedo (tinted by the material) and a matching normal map for one surface. */
export function groundMaps(kind) {
  const look = GROUND[kind];
  const size = 512;
  const coarse = tileNoise(11, 6);
  const middle = tileNoise(12, 24);
  const fine = tileNoise(13, 96);
  const height = new Float32Array(size * size);

  const map = canvasTexture(size, (ctx) => {
    const image = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const big = coarse(u, v) - 0.5;
        const small = fine(u, v) - 0.5;
        const wave = look.ripple * Math.sin((v * 14 + coarse(u, v) * 2) * Math.PI * 2);
        height[y * size + x] = (middle(u, v) - 0.5) + small * look.grain * 0.25 + wave * 0.35;
        const shade = 214 + big * 75 * look.patches + small * 36 * look.grain + wave * 10;
        image.data.set([shade, shade, shade, 255], (y * size + x) * 4);
      }
    }
    ctx.putImageData(image, 0, 0);
    const random = seededRandom(5);
    for (let i = 0; i < look.specks; i++) {
      const shade = random() < 0.5 ? 120 : 255;
      ctx.fillStyle = `rgba(${shade},${shade},${shade},${0.2 + random() * 0.35})`;
      ctx.beginPath();
      ctx.arc(random() * size, random() * size, 0.5 + random() * random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(60,70,80,0.3)';
    if (kind === 'concrete') ctx.strokeRect(0, 0, size, size); // expansion joints
    if (kind === 'ice') {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      for (let i = 0; i < 14; i++) {
        let x = random() * size;
        let y = random() * size;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let j = 0; j < 4; j++) ctx.lineTo((x += (random() - 0.5) * 60), (y += (random() - 0.5) * 60));
        ctx.stroke();
      }
    }
  });

  const normalMap = canvasTexture(size, (ctx) => {
    const image = ctx.createImageData(size, size);
    const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
    const n = new THREE.Vector3();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        n.set((at(x - 1, y) - at(x + 1, y)) * look.bump, (at(x, y + 1) - at(x, y - 1)) * look.bump, 1).normalize();
        image.data.set([n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128, 255], (y * size + x) * 4);
      }
    }
    ctx.putImageData(image, 0, 0);
  }, false);

  return { map, normalMap };
}

export const HORIZON = 0xc7d8e6;

/** Equirectangular daytime sky, used both as background and for reflections. */
export function skyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, '#2f6bb5');
  gradient.addColorStop(0.3, '#6fa3d6');
  gradient.addColorStop(0.5, '#c7d8e6');
  gradient.addColorStop(0.55, '#8d8478');
  gradient.addColorStop(1, '#4b443c');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1024, 512);
  const random = seededRandom(21);
  for (let i = 0; i < 260; i++) {
    const x = random() * 1024;
    const y = 120 + random() ** 2 * 100;
    const r = 8 + random() * 34;
    const cloud = ctx.createRadialGradient(x, y, 0, x, y, r);
    cloud.addColorStop(0, 'rgba(255,255,255,0.22)');
    cloud.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cloud;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** White silk-screen lettering on a transparent background, for circuit boards and chips. */
export function labelTexture(lines, { width = 256, height = 256, color = '#f4f4f5', font = 40 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.font = `700 ${font}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, width / 2, height / 2 + (i - (lines.length - 1) / 2) * font * 1.15, width - 8));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
