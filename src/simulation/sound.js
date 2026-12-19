/** One speaker for every buzzer: a square wave at the loudest requested pitch. Browsers need a tap first. */
export class Speaker {
  constructor(AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext) {
    this.AudioContextClass = AudioContextClass;
    this.context = null;
    this.oscillator = null;
    this.muted = false;
  }

  /** Call from a tap or click so the browser lets sound play. */
  unlock() {
    try {
      this.context ??= this.AudioContextClass ? new this.AudioContextClass() : null;
      this.context?.resume?.();
    } catch { this.context = null; }
  }

  /** Play this pitch (Hz), or fall silent when it is 0. */
  play(frequency) {
    const wanted = this.muted || !this.context ? 0 : frequency;
    if (!wanted) {
      if (this.oscillator) {
        try { this.oscillator.stop(); } catch { /* already stopped */ }
        this.oscillator = null;
      }
      return;
    }
    if (!this.oscillator) {
      const gain = this.context.createGain();
      gain.gain.value = 0.04;
      gain.connect(this.context.destination);
      this.oscillator = this.context.createOscillator();
      this.oscillator.type = 'square';
      this.oscillator.connect(gain);
      this.oscillator.start();
    }
    this.oscillator.frequency.value = Math.min(8000, Math.max(50, wanted));
  }
}
