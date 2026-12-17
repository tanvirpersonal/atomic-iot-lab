import * as THREE from 'three';
import { BOOTH } from '../simulation/WifiSimulator.js';

export const SURFACES = {
  dirt: { label: 'Packed dirt', color: 0x8a6f50, friction: 0.8 },
  concrete: { label: 'Concrete', color: 0x8d939c, friction: 0.95 },
  sand: { label: 'Loose sand', color: 0xc9ab72, friction: 0.55 },
  ice: { label: 'Ice', color: 0xbfe3f2, friction: 0.15 },
};

export const TERRAIN_SIZE = 80;
/** Rocks no taller than this can be driven over. */
export const CLIMB_LIMIT = 0.22;
const CELL = 2;
const SPAWN_CLEAR = 3.5;
/** Solid fixtures: no rocks spawn on them and nothing drives through them. */
const FIXTURES = [{ x: BOOTH.x, z: BOOTH.z, radius: 0.8, height: 3, climbable: false }];

function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function groundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d7d6d0';
  ctx.fillRect(0, 0, 512, 512);
  const random = seededRandom(3);

  // Fine aggregate and subtle concrete mottling.
  for (let i = 0; i < 15000; i++) {
    const shade = 168 + Math.floor(random() * 82);
    const alpha = 0.12 + random() * 0.22;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${alpha})`;
    const size = 0.5 + random() * 2.2;
    ctx.fillRect(random() * 512, random() * 512, size, size);
  }

  // Faint expansion joints give the test surface scale without looking like a grid.
  ctx.strokeStyle = 'rgba(48, 61, 72, 0.13)';
  ctx.lineWidth = 1.5;
  for (let p = 0; p <= 512; p += 128) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
  }

  // Sparse hairline scuffs catch grazing light.
  for (let i = 0; i < 170; i++) {
    const x = random() * 512, y = random() * 512;
    ctx.strokeStyle = `rgba(45, 54, 63, ${0.035 + random() * 0.07})`;
    ctx.lineWidth = 0.5 + random();
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + 4 + random() * 22, y + (random() - 0.5) * 3);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(16, 16);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class TerrainManager {
  constructor(scene, { surface, rockCount, seed }) {
    this.scene = scene;
    this.rocks = [];
    this.grid = new Map();

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1 }),
    );
    this.ground.receiveShadow = true;
    scene.add(this.ground);

    const geometry = new THREE.DodecahedronGeometry(1, 0);
    const material = new THREE.MeshStandardMaterial({ color: 0x777a80, roughness: 0.95, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geometry, material, 400);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);

    this.setSurface(surface);
    this.scatterRocks(rockCount, seed);
  }

  setSurface(key) {
    const surface = SURFACES[key];
    this.friction = surface.friction;
    this.ground.material.color.setHex(surface.color);
    this.ground.material.roughness = key === 'ice' ? 0.25 : 1;
  }

  scatterRocks(count, seed) {
    const random = seededRandom(seed);
    const dummy = new THREE.Object3D();
    this.rocks = [];
    this.grid.clear();
    const half = TERRAIN_SIZE / 2 - 1;

    while (this.rocks.length < Math.min(count, this.mesh.instanceMatrix.count)) {
      const x = (random() * 2 - 1) * half;
      const z = (random() * 2 - 1) * half;
      if (Math.hypot(x, z) < SPAWN_CLEAR || Math.hypot(x - BOOTH.x, z - BOOTH.z) < 2.5) continue;
      const boulder = random() < 0.22;
      const radius = boulder ? 0.45 + random() * 0.8 : 0.1 + random() * 0.14;
      // Rocks are squashed and partly buried; height is what sticks out of the ground.
      const squash = 0.65;
      const height = radius * squash * 1.3;

      dummy.position.set(x, radius * squash * 0.3, z);
      dummy.rotation.set(0, random() * Math.PI * 2, 0);
      dummy.scale.set(radius, radius * squash, radius);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(this.rocks.length, dummy.matrix);

      const rock = { x, z, radius, height, climbable: height <= CLIMB_LIMIT };
      this.addObstacle(rock);
    }

    this.mesh.count = this.rocks.length;
    FIXTURES.forEach((fixture) => this.addObstacle(fixture));
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }

  addObstacle(obstacle) {
    this.rocks.push(obstacle);
    const key = this.cellKey(Math.floor(obstacle.x / CELL), Math.floor(obstacle.z / CELL));
    if (!this.grid.has(key)) this.grid.set(key, []);
    this.grid.get(key).push(obstacle);
  }

  cellKey(i, j) {
    return `${i},${j}`;
  }

  /** What a circle of `radius` at (x, z) touches. */
  query(x, z, radius) {
    const reach = radius + 1.3; // largest rock radius is 1.25
    const hits = [];
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        for (const rock of this.grid.get(this.cellKey(i, j)) ?? []) {
          if (Math.hypot(rock.x - x, rock.z - z) < radius + rock.radius) hits.push(rock);
        }
      }
    }
    return {
      rocks: hits,
      blocked: hits.some((rock) => !rock.climbable),
      height: hits.reduce((max, rock) => Math.max(max, rock.height), 0),
      friction: this.friction,
    };
  }
}
