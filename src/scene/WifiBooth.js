/** The access point kiosk, its coverage dome and the animated data packets. */
import * as THREE from 'three';
import { BOOTH, RANGE, SSID } from '../simulation/WifiSimulator.js';

const TOP = new THREE.Vector3(BOOTH.x, 3.5, BOOTH.z);

function sign() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#06121f';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#22d3ee';
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(SSID, 256, 50);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: texture }));
}

export class WifiBooth {
  constructor(scene) {
    this.scene = scene;
    this.flights = [];
    const booth = new THREE.Group();
    booth.position.set(BOOTH.x, 0, BOOTH.z);
    const body = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.5, metalness: 0.4 });
    const glow = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const add = (geometry, material, y) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = y;
      mesh.castShadow = true;
      booth.add(mesh);
      return mesh;
    };
    add(new THREE.BoxGeometry(1.1, 1.4, 1.1), body, 0.7);
    add(new THREE.BoxGeometry(1.14, 0.1, 1.14), glow, 1.1);
    add(new THREE.CylinderGeometry(0.09, 0.14, 2, 12), body, 2.4);
    add(new THREE.SphereGeometry(0.17, 20, 12), glow, TOP.y);
    const label = sign();
    label.position.y = 4.2;
    label.scale.set(3.2, 0.6, 1);
    booth.add(label);

    this.coverage = new THREE.Group();
    this.coverage.add(new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }),
    ));
    for (const fraction of [0.33, 0.66, 1]) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(fraction - 0.008, fraction, 96).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.55, depthWrite: false }),
      );
      ring.position.y = 0.004;
      this.coverage.add(ring);
    }
    this.coverage.visible = false;
    this.setRange(RANGE.onboard);
    booth.add(this.coverage);
    scene.add(booth);

    this.orb = new THREE.SphereGeometry(0.14, 12, 8);
  }

  setRange(range) {
    this.coverage.scale.set(range, range, range);
  }

  /** Send a glowing orb along an arc between the rover antenna and the booth. */
  launch({ up, delivered, latency }, antenna) {
    if (this.flights.length > 20) return;
    const color = !delivered ? 0xf87171 : up ? 0xfacc15 : 0x4ade80;
    const mesh = new THREE.Mesh(this.orb, new THREE.MeshBasicMaterial({ color, transparent: true }));
    const from = up ? antenna.clone() : TOP.clone();
    const to = up ? TOP.clone() : antenna.clone();
    const middle = from.clone().lerp(to, 0.5);
    middle.y += 2 + from.distanceTo(to) * 0.2;
    this.scene.add(mesh);
    this.flights.push({ mesh, delivered, t: 0, time: 0.6 + latency / 600, curve: new THREE.QuadraticBezierCurve3(from, middle, to) });
  }

  update(dt) {
    this.flights = this.flights.filter((flight) => {
      flight.t += dt / flight.time;
      const end = flight.delivered ? 1 : 0.55; // lost packets fade out on the way
      if (flight.t >= end) {
        this.scene.remove(flight.mesh);
        flight.mesh.material.dispose();
        return false;
      }
      flight.curve.getPoint(flight.t, flight.mesh.position);
      if (!flight.delivered) flight.mesh.material.opacity = 1 - flight.t / end;
      return true;
    });
  }
}
