import * as THREE from 'three';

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
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ddd';
  ctx.fillRect(0, 0, 256, 256);
  const random = seededRandom(3);
  for (let i = 0; i < 4500; i++) {
    const shade = 150 + Math.floor(random() * 105);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(random() * 256, random() * 256, 1 + random() * 2, 1 + random() * 2);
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
      if (Math.hypot(x, z) < SPAWN_CLEAR) continue;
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
      this.rocks.push(rock);
      const key = this.cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(rock);
    }

    this.mesh.count = this.rocks.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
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
