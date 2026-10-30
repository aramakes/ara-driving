// A small synth so the game needs no audio files: an engine note that follows speed, and short chimes.
export class Sound {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  muted = false;

  unlock() {
    if (this.ctx) return;
    try {
      this.ctx = new AudioContext();
      this.osc = this.ctx.createOscillator();
      this.gain = this.ctx.createGain();
      this.osc.type = 'sawtooth';
      this.gain.gain.value = 0;
      const low = this.ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 420;
      this.osc.connect(low).connect(this.gain).connect(this.ctx.destination);
      this.osc.start();
    } catch { this.ctx = null; }
  }

  engine(ratio: number, running: boolean, throttle: number) {
    if (!this.ctx || !this.osc || !this.gain) return;
    const t = this.ctx.currentTime;
    this.osc.frequency.setTargetAtTime(48 + ratio * 150 + throttle * 16, t, 0.08);
    this.gain.gain.setTargetAtTime(running && !this.muted ? 0.035 + throttle * 0.03 : 0, t, 0.1);
  }

  chime(freq = 880) {
    if (!this.ctx || this.muted) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), t = this.ctx.currentTime;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.ctx.destination);
    o.start();
    o.stop(t + 0.32);
  }
}
