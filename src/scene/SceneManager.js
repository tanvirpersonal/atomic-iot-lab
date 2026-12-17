import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const VIEWS = {
  iso: [11, 9, 11],
  top: [0, 30, 0.01],
  side: [16, 2.5, 0],
  close: [4, 3, 4],
};

export class SceneManager {
  constructor(container) {
    this.container = container;
    this.updaters = [];
    this.bottomInset = 0;
    this.focusPoint = new THREE.Vector3();
    this.following = true;

    // Phones have dense screens and weak GPUs: render fewer pixels there.
    const touch = matchMedia('(pointer: coarse)').matches;
    this.pixelRatio = Math.min(devicePixelRatio, touch ? 1.25 : 1.5);
    this.frameTime = 0;
    this.frames = 0;
    this.renderer = new THREE.WebGLRenderer({ antialias: !(touch && devicePixelRatio >= 2), powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x080d16);
    this.scene.fog = new THREE.Fog(0x080d16, 52, 125);

    // Soft reflections so metal parts do not render black.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.48;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 70;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.setView('iso');

    this.addLights();
    this.raycaster = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  addLights() {
    this.scene.add(new THREE.HemisphereLight(0xcfe7ff, 0x293344, 1.35));
    const fill = new THREE.DirectionalLight(0x68aaff, 0.72);
    fill.position.set(-16, 10, -12);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0x42dff2, 0.42);
    rim.position.set(2, 8, -20);
    this.scene.add(rim);
    const sun = new THREE.DirectionalLight(0xffe5c2, 2.1);
    sun.position.set(18, 28, 12);
    sun.castShadow = true;
    // A small shadow area that travels with the rover: cheaper and sharper.
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 80 });
    sun.shadow.bias = -0.0005;
    this.scene.add(sun, sun.target);
    this.sun = sun;
  }

  setView(name) {
    const view = VIEWS[name];
    if (!view) return;
    this.camera.position.set(...view).add(this.focusPoint);
    this.controls.target.copy(this.focusPoint);
    this.controls.update();
  }

  /** Keep the camera with a moving target without changing the viewing angle. */
  follow(x, z) {
    const delta = new THREE.Vector3(x, 0, z).sub(this.focusPoint);
    this.focusPoint.add(delta);
    this.sun.position.add(delta);
    this.sun.target.position.add(delta);
    if (!this.following) return;
    this.camera.position.add(delta);
    this.controls.target.add(delta);
  }

  setBottomInset(pixels) {
    if (pixels === this.bottomInset) return; // resizing reallocates the canvas
    this.bottomInset = pixels;
    this.resize();
  }

  ray(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    return this.raycaster;
  }

  pick(event, object) {
    return this.ray(event).intersectObject(object)[0]?.point ?? null;
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    this.camera.aspect = width / height;
    // Widen the view on portrait phones so the scene is not cropped.
    this.camera.fov = width < height ? 65 : 50;
    // Lift the scene above a bottom sheet so it stays visible.
    if (this.bottomInset) this.camera.setViewOffset(width, height, 0, this.bottomInset / 2, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  onUpdate(fn) {
    this.updaters.push(fn);
  }

  /** If frames stay slow, lower the resolution a step (never back up, to avoid flicker). */
  adapt(seconds) {
    if (this.pixelRatio <= 0.75 || seconds > 0.5) return; // ignore pauses such as a hidden tab
    this.frameTime += seconds;
    if (++this.frames < 90) return;
    if (this.frameTime / this.frames > 1 / 40) {
      this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
    }
    this.frameTime = this.frames = 0;
  }

  start() {
    this.renderer.setAnimationLoop(() => {
      const elapsed = this.clock.getDelta();
      this.adapt(elapsed);
      const dt = Math.min(elapsed, 0.05);
      for (const update of this.updaters) update(dt);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
  }
}
