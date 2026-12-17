/** Panel controls and pointer handling for the 3D Builder. */
import * as THREE from 'three';
import { Builder, FIELDS, LIMIT } from './Builder.js';
import { MATERIALS, SHAPES } from './shapes.js';

const $ = (id) => document.getElementById(id);

export function setupBuilder(sceneManager, terrain) {
  const builder = new Builder(sceneManager.scene);
  const canvas = sceneManager.renderer.domElement;
  let active = false;
  let drag = null;
  let press = null;

  function button(text, onClick) {
    const el = document.createElement('button');
    el.textContent = text;
    el.addEventListener('click', onClick);
    return el;
  }

  /** A clear spot just beyond where the camera looks, so it is visible on narrow screens too. */
  function freeSpot(size) {
    const { target } = sceneManager.controls;
    const right = new THREE.Vector3().setFromMatrixColumn(sceneManager.camera.matrixWorld, 0).setY(0).normalize();
    const away = new THREE.Vector3(right.z, 0, -right.x);
    const spot = new THREE.Vector3();
    for (let far = 3.5; far < 16; far += 2.2) {
      for (const side of [0, 2.2, -2.2, 4.4, -4.4]) {
        spot.copy(target).addScaledVector(away, far).addScaledVector(right, side);
        const clear = builder.items.every((item) => Math.hypot(item.x - spot.x, item.z - spot.z) > (Math.max(item.w, item.d) + size) / 2);
        if (clear) return spot;
      }
    }
    return spot;
  }

  $('shapeList').append(...Object.entries(SHAPES).map(([kind, { label, size }]) => button(`+ ${label}`, () => {
    const spot = freeSpot(Math.max(size[0], size[2]));
    builder.add(kind, spot.x, spot.z);
  })));
  for (const [key, { label }] of Object.entries(MATERIALS)) $('material').add(new Option(label, key));

  const sliders = {};
  for (const [key, { label, min, max, step }] of Object.entries(FIELDS)) {
    const wrap = document.createElement('label');
    const title = document.createElement('span');
    const value = document.createElement('output');
    const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step });
    title.textContent = label;
    wrap.append(title, value, input);
    input.addEventListener('input', () => {
      value.value = input.value;
      builder.edit({ [key]: Number(input.value) });
    });
    input.addEventListener('change', () => builder.commit());
    $('fields').append(wrap);
    sliders[key] = { wrap, title, input, value };
  }

  function render() {
    const item = builder.item;
    $('inspector').hidden = !item;
    $('undo').disabled = !builder.history.length;
    $('builderHint').textContent = item
      ? 'Drag the outlined shape to move it. It rests on what is below.'
      : `${builder.items.length}/${LIMIT} shapes. Add one, or tap one to edit it.`;
    if (!item) return;
    $('material').value = item.material;
    $('color').value = item.color;
    for (const [key, slider] of Object.entries(sliders)) slider.input.value = slider.value.value = item[key];
    sliders.round.wrap.hidden = item.type !== 'box' && item.type !== 'tube';
    sliders.round.title.textContent = item.type === 'tube' ? 'Wall thickness' : FIELDS.round.label;
  }

  function choose(index) {
    builder.select(index);
    render();
  }

  builder.onChange(() => {
    terrain.setStructures(builder.obstacles());
    render();
  });
  terrain.setStructures(builder.obstacles());

  $('material').addEventListener('change', (e) => builder.setMaterial(e.target.value));
  $('color').addEventListener('input', (e) => builder.edit({ color: e.target.value }));
  $('color').addEventListener('change', () => builder.commit());
  $('duplicate').addEventListener('click', () => builder.duplicate());
  $('deleteShape').addEventListener('click', () => builder.remove());
  $('undo').addEventListener('click', () => builder.undo());
  $('clearShapes').addEventListener('click', () => builder.clear());

  // Capture phase, so orbiting can be switched off before the camera sees the drag.
  canvas.addEventListener('pointerdown', (e) => {
    if (!active || !e.isPrimary || e.button !== 0) return;
    press = { x: e.clientX, y: e.clientY };
    const hit = builder.pick(sceneManager.ray(e));
    if (!hit || hit.object.userData.index !== builder.selected) return;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hit.point.y);
    drag = { plane, dx: builder.item.x - hit.point.x, dz: builder.item.z - hit.point.z };
    sceneManager.controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
  }, { capture: true });

  canvas.addEventListener('pointermove', (e) => {
    if (!drag || !e.isPrimary) return;
    const point = sceneManager.ray(e).ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (point) builder.moveTo(point.x + drag.dx, point.z + drag.dz);
  });

  function release(e) {
    if (!e.isPrimary) return;
    const moved = press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6;
    if (drag) {
      drag = null;
      sceneManager.controls.enabled = true;
      builder.commit();
    } else if (active && press && !moved && e.type === 'pointerup') {
      const hit = builder.pick(sceneManager.ray(e));
      choose(hit ? hit.object.userData.index : -1);
    }
    press = null;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  render();
  return {
    builder,
    get active() { return active; },
    setActive(on) {
      active = on;
      if (!on) choose(-1);
    },
  };
}
