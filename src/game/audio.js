// Sonido sintetizado con WebAudio: motor, derrape, viento y pitidos de salida.
// Se puede jugar sin sonido: todo se silencia con un botón (o la tecla M).
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    try {
      this.muted = localStorage.getItem('asfalto.muted') === '1';
    } catch {
      this.muted = false;
    }
    this.ready = false;
  }

  /** Debe llamarse tras un gesto del usuario (clic o toque). */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this._build();
    } catch {
      this.ctx = null;
    }
  }

  _build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // --- Motor: dos osciladores + filtro paso bajo ---
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 500;
    this.engFilter.Q.value = 1.2;
    this.engGain.connect(this.engFilter);
    this.engFilter.connect(this.master);
    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc1.frequency.value = 60;
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    this.osc2.frequency.value = 30;
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    this.osc1.connect(this.engGain);
    this.osc2.connect(g2);
    g2.connect(this.engGain);
    this.osc1.start();
    this.osc2.start();

    // --- Ruido blanco para derrape y viento ---
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this.driftFilter = ctx.createBiquadFilter();
    this.driftFilter.type = 'bandpass';
    this.driftFilter.frequency.value = 900;
    this.driftFilter.Q.value = 1.1;
    this.driftGain = ctx.createGain();
    this.driftGain.gain.value = 0;
    this.driftSrc = ctx.createBufferSource();
    this.driftSrc.buffer = buf;
    this.driftSrc.loop = true;
    this.driftSrc.connect(this.driftFilter);
    this.driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.master);
    this.driftSrc.start();

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 380;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSrc = ctx.createBufferSource();
    this.windSrc.buffer = buf;
    this.windSrc.loop = true;
    this.windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windSrc.start();
    this.ready = true;
  }

  setMuted(m) {
    this.muted = !!m;
    try {
      localStorage.setItem('asfalto.muted', this.muted ? '1' : '0');
    } catch {
      /* sin almacenamiento */
    }
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.03);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Actualiza el motor según el estado del coche local.
   * @param {{speed:number, throttle:number, slide:number, wheelspin:number, scrape:number, active:boolean}} s
   */
  update(s) {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const speed = Math.max(0, s.speed || 0);
    const kmh = speed * 3.6;
    // Régimen del motor: 6 marchas simuladas, la aguja sube dentro de cada marcha,
    // cae al cambiar y se dispara con el patinaje de rueda o el gas a fondo.
    const load = Math.max(0, Math.min(1, s.throttle || 0));
    const gearSpan = 28;
    const gear = Math.min(5, Math.floor(kmh / gearSpan));
    const inGear = Math.max(0, Math.min(1, (kmh - gear * gearSpan) / gearSpan));
    const spin = Math.max(0, Math.min(1, s.wheelspin || 0));
    const rpm = Math.min(1.25, 0.14 + inGear * 0.78 + load * 0.09 + spin * 0.32);
    const base = 40 + rpm * 215 + load * 18 + spin * 26;
    const shiftCut = s.shiftCut ? 0.82 : 1;
    this.osc1.frequency.setTargetAtTime(base * shiftCut, t, 0.03);
    this.osc2.frequency.setTargetAtTime(base * 0.5 * shiftCut, t, 0.03);
    this.engFilter.frequency.setTargetAtTime(300 + rpm * 1350 + load * 950, t, 0.045);
    this.engFilter.Q.setTargetAtTime(1.4 + load * 1.1, t, 0.08);
    const vol = s.active === false ? 0 : 0.045 + load * 0.085 + rpm * 0.035;
    this.engGain.gain.setTargetAtTime(vol, t, 0.06);
    const drift = Math.min(1, Math.max(0, s.slide || 0) + (s.wheelspin || 0) * 0.4);
    this.driftFilter.frequency.setTargetAtTime(700 + drift * 900 + speed * 6, t, 0.05);
    this.driftGain.gain.setTargetAtTime(s.active === false ? 0 : drift * 0.22 + (s.scrape || 0) * 0.3, t, 0.04);
    this.windGain.gain.setTargetAtTime(s.active === false ? 0 : Math.min(1, speed / 46) ** 2 * 0.1, t, 0.12);
  }

  /** Silencio total (menú, pausa). */
  silence() {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.engGain.gain.setTargetAtTime(0, t, 0.08);
    this.driftGain.gain.setTargetAtTime(0, t, 0.08);
    this.windGain.gain.setTargetAtTime(0, t, 0.08);
  }

  /** Pitido corto (cuenta atrás, avisos). */
  beep(freq = 620, dur = 0.14, vol = 0.22) {
    if (!this.ctx) this.ensure();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  countdownBeep(final = false) {
    this.beep(final ? 980 : 560, final ? 0.5 : 0.16, final ? 0.26 : 0.2);
  }

  jingle() {
    // Pequeña fanfarria al terminar
    if (!this.ctx) return;
    [523, 659, 784, 1047].forEach((f, i) => {
      setTimeout(() => this.beep(f, 0.22, 0.18), i * 110);
    });
  }
}
