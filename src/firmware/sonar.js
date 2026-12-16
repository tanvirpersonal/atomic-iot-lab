/** HC-SR04: distance to the nearest boulder or arena wall inside a 30 degree beam. */
import { AXLE_Z } from '../simulation/PhysicsEngine.js';
import { TERRAIN_SIZE } from '../scene/TerrainManager.js';

const SENSOR_AHEAD = 1.41 - AXLE_Z;
const RANGE = 4; // metres, the real sensor's limit

export function sonarDistance(physics, terrain) {
  const origin = physics.point(0, SENSOR_AHEAD);
  let best = Infinity;
  for (const angle of [-0.26, -0.13, 0, 0.13, 0.26]) {
    const dx = Math.sin(physics.heading + angle);
    const dz = Math.cos(physics.heading + angle);
    for (const rock of terrain.rocks) {
      if (rock.climbable) continue;
      const rx = rock.x - origin.x;
      const rz = rock.z - origin.z;
      const along = rx * dx + rz * dz;
      const miss = rock.radius ** 2 - (rx * rx + rz * rz - along * along);
      if (along > 0 && miss >= 0) best = Math.min(best, Math.max(0.02, along - Math.sqrt(miss)));
    }
    for (const [from, direction] of [[origin.x, dx], [origin.z, dz]]) {
      if (direction) best = Math.min(best, (Math.sign(direction) * TERRAIN_SIZE / 2 - from) / direction);
    }
  }
  return best <= RANGE ? best : null;
}
