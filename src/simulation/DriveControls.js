/** Manual driving from the on-screen pad or keyboard. It writes GPIO values as firmware would. */
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };

export class DriveControls {
  constructor(pad) {
    this.held = new Map(); // source (key or pointer) -> direction
    this.speed = 0.8;
    for (const button of pad.querySelectorAll('[data-drive]')) {
      button.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        this.held.set(`p${e.pointerId}`, button.dataset.drive);
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, (e) => this.held.delete(`p${e.pointerId}`));
      }
      button.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    addEventListener('keydown', (e) => {
      if (!KEYS[e.code] || e.ctrlKey || e.metaKey || e.target.matches('input, select, textarea')) return;
      e.preventDefault();
      this.held.set(e.code, KEYS[e.code]);
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.held.clear());
  }

  gpio(motors) {
    const active = new Set(this.held.values());
    const axis = (plus, minus) => Number(active.has(plus)) - Number(active.has(minus));
    const forward = axis('up', 'down');
    const turn = axis('left', 'right');
    const pins = {};
    for (const [id, command] of [['motorL', forward - turn], ['motorR', forward + turn]]) {
      const motor = motors[id];
      if (!motor || !command) continue;
      pins[motor.a] = command > 0 ? 1 : 0;
      pins[motor.b] = command < 0 ? 1 : 0;
      if (motor.en !== null) pins[motor.en] = this.speed;
      else pins[command > 0 ? motor.a : motor.b] = this.speed;
    }
    return pins;
  }
}
