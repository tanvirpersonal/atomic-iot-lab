/**
 * Differential-drive physics. No rendering here.
 * Input: `gpio` maps a pin number to 0..1 (digital or PWM duty).
 * `motors` comes from the wiring report: { motorL: { a, b, en }, motorR: ... }.
 * The pose (x, z) is the middle of the drive axle. heading 0 faces +Z; positive turns left.
 */
import { TERRAIN_SIZE } from '../scene/TerrainManager.js';

export const AXLE_Z = -0.65;
export const WHEEL_RADIUS = 0.38;
const TRACK = 2.24;
const CASTER_AHEAD = 1.65;
const TOP_SPEED = 3;    // m/s at full duty
const DEAD_ZONE = 0.2;  // below this duty a TT motor stalls
const LIMIT = TERRAIN_SIZE / 2 - 1.8;
/** Body outline as circles, measured forward from the axle. */
const BODY = [{ ahead: 0.1, radius: 1.15 }, { ahead: 1.3, radius: 0.85 }];

export function motorDuty(motor, gpio) {
  if (!motor) return 0;
  const enable = motor.en === null ? 1 : gpio[motor.en] ?? 0;
  const duty = ((gpio[motor.a] ?? 0) - (gpio[motor.b] ?? 0)) * enable;
  return Math.abs(duty) < DEAD_ZONE ? 0 : Math.max(-1, Math.min(1, duty));
}

export class PhysicsEngine {
  constructor(terrain) {
    this.terrain = terrain;
    this.reset();
  }

  reset() {
    Object.assign(this, { x: 0, z: AXLE_Z, heading: 0, vL: 0, vR: 0, y: 0, pitch: 0, roll: 0, blocked: false });
  }

  /** World position of a point given as (left, ahead) of the axle. */
  point(left, ahead, pose = this) {
    const sin = Math.sin(pose.heading);
    const cos = Math.cos(pose.heading);
    return { x: pose.x + sin * ahead + cos * left, z: pose.z + cos * ahead - sin * left };
  }

  /** How deep the body overlaps boulders and the arena edge. */
  overlap(pose) {
    let total = 0;
    for (const circle of BODY) {
      const c = this.point(0, circle.ahead, pose);
      for (const rock of this.terrain.query(c.x, c.z, circle.radius).rocks) {
        if (!rock.climbable) total += circle.radius + rock.radius - Math.hypot(rock.x - c.x, rock.z - c.z);
      }
      total += Math.max(0, Math.abs(c.x) - LIMIT) + Math.max(0, Math.abs(c.z) - LIMIT);
    }
    return total;
  }

  /** Height of the pebble under one contact point, rounded off so the ride is smooth. */
  ground(left, ahead) {
    const p = this.point(left, ahead);
    let height = 0;
    for (const rock of this.terrain.query(p.x, p.z, 0.1).rocks) {
      if (!rock.climbable) continue;
      const t = Math.hypot(rock.x - p.x, rock.z - p.z) / (rock.radius + 0.1);
      height = Math.max(height, rock.height * (1 - t * t));
    }
    return height;
  }

  step(dt, gpio, motors) {
    const hL = this.ground(TRACK / 2, 0);
    const hR = this.ground(-TRACK / 2, 0);
    const hC = this.ground(0, CASTER_AHEAD);

    // Traction limits how fast wheel speed can change; slippery ground slides.
    const friction = this.terrain.friction;
    const grip = 0.55 + 0.45 * friction;
    const change = (1 + 9 * friction) * dt;
    const approach = (value, motor, height) => {
      const target = motorDuty(motor, gpio) * TOP_SPEED * grip * (1 - 1.6 * height);
      return value + Math.max(-change, Math.min(change, target - value));
    };
    this.vL = approach(this.vL, motors.motorL, hL);
    this.vR = approach(this.vR, motors.motorR, hR);

    const speed = (this.vL + this.vR) / 2;
    const turn = (this.vR - this.vL) / TRACK;
    const next = {
      heading: this.heading + turn * dt,
      x: this.x + Math.sin(this.heading + (turn * dt) / 2) * speed * dt,
      z: this.z + Math.cos(this.heading + (turn * dt) / 2) * speed * dt,
    };
    // Refuse moves that push deeper into an obstacle; backing out stays possible.
    this.blocked = this.overlap(next) > this.overlap(this) + 1e-6;
    if (this.blocked) this.vL = this.vR = 0;
    else Object.assign(this, next);

    const ease = Math.min(1, dt * 12);
    this.y += ((hL + hR + hC) / 3 - this.y) * ease;
    this.pitch += (-Math.atan2(hC - (hL + hR) / 2, CASTER_AHEAD) - this.pitch) * ease;
    this.roll += (Math.atan2(hL - hR, TRACK) - this.roll) * ease;
  }
}
