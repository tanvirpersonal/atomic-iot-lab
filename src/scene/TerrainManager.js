import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundMaps, seededRandom } from './textures.js';
import { BOOTH } from '../simulation/WifiSimulator.js';

export const SURFACES = {
  dirt: { label: 'Packed dirt', color: 0xa8855c, friction: 0.8 },
  concrete: { label: 'Concrete', color: 0xa7abb0, friction: 0.95 },
  sand: { label: 'Loose sand', color: 0xe0c085, friction: 0.55 },
  ice: { label: 'Ice', color: 0xcfeaf7, friction: 0.15 },
};

export const TERRAIN_SIZE = 80;
/** Rocks no taller than this can be driven over. */
export const CLIMB_LIMIT = 0.22;
const CELL = 2;
const SPAWN_CLEAR = 3.5;
/** Solid fixtures: no rocks spawn on them and nothing drives through them. */
const FIXTURES = [{ x: BOOTH.x, z: BOOTH.z, radius: 0.8, height: 3, climbable: false }];

/** A lumpy rock of about radius 1. Displacement depends only on position, so faces stay joined. */
function rockGeometry(detail) {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const position = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const lump = 0.93 + 0.1 * Math.sin(v.x * 3.1 + v.y * 1.7) * Math.sin(v.z * 2.6 - v.x)
      + 0.06 * Math.sin(v.y * 6.3 + v.z * 4.9);
    v.multiplyScalar(lump);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Scatter that is only for looks: it has no collision. */
function decoration(geometry, material, count, seed, place) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const random = seededRandom(seed);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    dummy.position.set((random() - 0.5) * TERRAIN_SIZE, 0, (random() - 0.5) * TERRAIN_SIZE);
    dummy.rotation.set(0, random() * Math.PI * 2, 0);
    place(dummy, random);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, tint.setScalar(0.75 + random() * 0.35));
  }
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  return mesh;
}

function tuftGeometry() {
  const blades = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    blades.push(new THREE.ConeGeometry(0.018, 0.22 + (i % 3) * 0.05, 3)
      .translate(0, 0.11, 0).rotateZ(0.45).rotateY(a));
  }
  return mergeGeometries(blades);
}

export class TerrainManager {
  constructor(scene, { surface, rockCount, seed }) {
    this.scene = scene;
    this.rocks = [];
    this.grid = new Map();
    this.structures = []; // obstacles from the 3D Builder
    this.naturalCount = 0;

    // Gentle large-scale colour variation hides the repeating texture.
    const plane = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, 64, 64).rotateX(-Math.PI / 2);
    const position = plane.attributes.position;
    const shades = new Float32Array(position.count * 3);
    for (let n = 0; n < position.count; n++) {
      const x = position.getX(n);
      const z = position.getZ(n);
      shades.fill(0.92 + 0.08 * Math.sin(x * 0.19 + Math.sin(z * 0.13) * 2) * Math.sin(z * 0.23), n * 3, n * 3 + 3);
    }
    plane.setAttribute('color', new THREE.BufferAttribute(shades, 3));
    this.ground = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 0.6 }));
    this.ground.receiveShadow = true;
    scene.add(this.ground);
    this.maps = new Map();
    // Phones skip the bump lighting and use less scatter.
    this.lite = matchMedia('(pointer: coarse)').matches;

    // Land beyond the arena, so the world does not end at a hard edge.
    this.surround = new THREE.Mesh(
      new THREE.CircleGeometry(260, 48).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ roughness: 1 }),
    );
    this.surround.position.y = -0.03;
    scene.add(this.surround);

    // Marker posts on the arena boundary.
    const posts = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.09, 0.12, 0.8, 8).translate(0, 0.4, 0),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.6 }), 64);
    const post = new THREE.Matrix4();
    for (let n = 0; n < 64; n++) {
      const along = ((n % 16) / 16) * TERRAIN_SIZE - TERRAIN_SIZE / 2;
      const half = TERRAIN_SIZE / 2;
      const [x, z] = [[along, -half], [half, along], [-along, half], [-half, -along]][Math.floor(n / 16)];
      posts.setMatrixAt(n, post.makeTranslation(x, 0, z));
    }
    scene.add(posts);

    const stone = new THREE.MeshStandardMaterial({ color: 0x8b8782, roughness: 0.92, flatShading: true });
    this.boulders = new THREE.InstancedMesh(rockGeometry(2), stone, 400);
    this.pebbles = new THREE.InstancedMesh(rockGeometry(1), stone, 400);
    for (const mesh of [this.boulders, this.pebbles]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }

    this.gravel = decoration(
      new THREE.IcosahedronGeometry(1, 0), stone, this.lite ? 350 : 900, 31,
      (dummy, random) => dummy.scale.setScalar(0.02 + random() * 0.05).multiply(new THREE.Vector3(1, 0.6, 1)),
    );
    this.grass = decoration(
      tuftGeometry(), new THREE.MeshStandardMaterial({ color: 0x74824a, roughness: 1 }), this.lite ? 180 : 450, 32,
      (dummy, random) => dummy.scale.setScalar(0.5 + random()),
    );
    scene.add(this.gravel, this.grass);

    this.setSurface(surface);
    this.scatterRocks(rockCount, seed);
  }

  setSurface(key) {
    const surface = SURFACES[key];
    this.friction = surface.friction;
    if (!this.maps.has(key)) this.maps.set(key, groundMaps(key)); // built on first use
    const { map, normalMap } = this.maps.get(key);
    map.repeat.set(14, 14);
    normalMap.repeat.set(14, 14);
    Object.assign(this.ground.material, { map, normalMap: this.lite ? null : normalMap, roughness: key === 'ice' ? 0.18 : 0.96 });
    this.ground.material.color.setHex(surface.color);
    this.ground.material.needsUpdate = true;
    this.surround.material.color.setHex(surface.color).multiplyScalar(0.62);
    this.grass.visible = key === 'dirt';
    this.gravel.visible = key !== 'ice';
  }

  scatterRocks(count, seed) {
    const random = seededRandom(seed);
    const dummy = new THREE.Object3D();
    this.rocks = [];
    this.grid.clear();
    this.boulders.count = this.pebbles.count = 0;
    const tint = new THREE.Color();
    const half = TERRAIN_SIZE / 2 - 1;

    while (this.rocks.length < Math.min(count, this.boulders.instanceMatrix.count)) {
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
      const mesh = boulder ? this.boulders : this.pebbles;
      mesh.setMatrixAt(mesh.count, dummy.matrix);
      mesh.setColorAt(mesh.count++, tint.setHSL(0.08, 0.04 + random() * 0.08, 0.55 + random() * 0.3));

      const rock = { x, z, radius, height, climbable: height <= CLIMB_LIMIT };
      this.addObstacle(rock);
    }

    this.naturalCount = this.rocks.length;
    this.addFixed();
    for (const mesh of [this.boulders, this.pebbles]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  addFixed() {
    for (const obstacle of [...FIXTURES, ...this.structures]) this.addObstacle(obstacle);
  }

  setStructures(list) {
    this.structures = list;
    const natural = this.rocks.slice(0, this.naturalCount);
    this.rocks = [];
    this.grid.clear();
    natural.forEach((rock) => this.addObstacle(rock));
    this.addFixed();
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
