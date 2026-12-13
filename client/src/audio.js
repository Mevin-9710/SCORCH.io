// SCORCH.io 7-Cue Procedural Web Audio Synthesizer
// Zero external audio payload; initializes strictly on first user gesture.
// Exposes setMuted(bool) and setAdMute(bool).

const PENTATONIC_RATIOS = [1, 1.125, 1.25, 1.5, 1.667, 2.0, 2.25, 2.5];

export class ScorchAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;

    this.userMuted = false;
    this.adMuted = false;

    // Continuous Flare Boost voice
    this.boostActive = false;
    this.boostSource = null;
    this.boostGain = null;
    this.boostOsc = null;
    this.boostOscGain = null;

    // Rapid pickup combo pitch stepping
    this.lastPickupAt = 0;
    this.pickupCombo = 0;

    try {
      const saved = localStorage.getItem('scorch_muted');
      if (saved === '1') this.userMuted = true;
    } catch {
      // ignore storage restrictions
    }
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this._effectiveVolume();
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer(1.2);
    } catch {
      this.ctx = null;
    }
  }

  _effectiveVolume() {
    return this.userMuted || this.adMuted ? 0 : 0.72;
  }

  _applyGain() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this._effectiveVolume(), now, 0.015);
  }

  setMuted(muted) {
    this.userMuted = Boolean(muted);
    try {
      localStorage.setItem('scorch_muted', this.userMuted ? '1' : '0');
    } catch {
      // ignore
    }
    this._applyGain();
    if (this.userMuted) this.setBoostSound(false);
  }

  setAdMute(muted) {
    this.adMuted = Boolean(muted);
    this._applyGain();
    if (this.adMuted) this.setBoostSound(false);
  }

  isMuted() {
    return this.userMuted;
  }

  _canPlay() {
    return Boolean(
      this.ctx &&
        this.masterGain &&
        this.ctx.state === 'running' &&
        !this.userMuted &&
        !this.adMuted
    );
  }

  _createNoiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  // Cue 1: Fuel Stone Pickup — Crisp ceramic clink with gentle upward pitch-stepping on rapid pickups
  playPickup(isLoot = false) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPickupAt < 0.7) {
      this.pickupCombo = Math.min(7, this.pickupCombo + 1);
    } else {
      this.pickupCombo = 0;
    }
    this.lastPickupAt = now;

    const baseFreq = isLoot ? 620 : 540;
    const freq = baseFreq * PENTATONIC_RATIOS[this.pickupCombo];

    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + 0.045);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.42, now);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(isLoot ? 0.16 : 0.11, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);

    osc.connect(g);
    osc2.connect(g);
    g.connect(this.masterGain);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.1);
    osc2.stop(now + 0.1);
  }

  // Cue 2: Bite Slash (Hero Cue) — Sharp dry snap-shear confirming 1-ember spend and clean cut
  playBiteSlash() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;

    // Sharp filtered noise shear
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800, now);
    bp.frequency.exponentialRampToValueAtTime(820, now + 0.11);
    bp.Q.value = 2.6;

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.32, now + 0.005);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.13);

    // Crisp dry snap body
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.075);

    og.gain.setValueAtTime(0.2, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  // Cue 3: Staggered Chain Pop — Rapid pentatonic pop synced to each orb reveal
  // Volume-compressed and pitch-capped for 20+ orb cuts
  playChainPop(index = 0, total = 1) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;

    // Pitch-capped pentatonic climb
    const cappedIdx = Math.min(index, 14);
    const octave = Math.floor(cappedIdx / 5);
    const note = PENTATONIC_RATIOS[cappedIdx % 5];
    const freq = Math.min(1380, 340 * note * Math.pow(1.45, octave));

    // Dynamic compression so 20+ orb cascades stay punchy and never clip
    const comp = 1 / Math.sqrt(Math.max(1, total / 3.5));
    const peakGain = Math.max(0.045, Math.min(0.16, 0.15 * comp));

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.85, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + 0.028);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(peakGain, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.075);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  // Cue 4: 0-Orb Denied Bite / Bounce — Dull hollow clink-thud
  playDeniedBounce() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.095);

    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.105);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  // Cue 5: Flare Boost — Low filtered crackle-whoosh while held; clean release cut
  setBoostSound(active) {
    const shouldRun = Boolean(active) && this._canPlay();
    if (shouldRun === this.boostActive) return;

    if (!shouldRun) {
      this.boostActive = false;
      if (this.boostGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.boostGain.gain.cancelScheduledValues(now);
        this.boostGain.gain.setTargetAtTime(0.0001, now, 0.014);
      }
      if (this.boostOscGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.boostOscGain.gain.cancelScheduledValues(now);
        this.boostOscGain.gain.setTargetAtTime(0.0001, now, 0.014);
      }
      const oldSrc = this.boostSource;
      const oldOsc = this.boostOsc;
      this.boostSource = null;
      this.boostOsc = null;
      this.boostGain = null;
      this.boostOscGain = null;
      setTimeout(() => {
        try {
          oldSrc?.stop();
          oldOsc?.stop();
        } catch {
          // ignore
        }
      }, 65);
      return;
    }

    // Start low filtered crackle-whoosh
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.05);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 74;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 160;
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.075, now + 0.05);

    osc.connect(lp);
    lp.connect(og);
    og.connect(this.masterGain);
    osc.start(now);

    this.boostActive = true;
    this.boostSource = src;
    this.boostGain = g;
    this.boostOsc = osc;
    this.boostOscGain = og;
  }

  // Cue 6: Last-Spark (1) / Exposed Core (0) Alert — Subtle low ember pulse ONLY for local player
  playLowEmberAlert(orbCount) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;
    const isExposed = orbCount === 0;

    const playPulse = (delay, freq, amp) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + delay + 0.14);

      g.gain.setValueAtTime(0.001, now + delay);
      g.gain.linearRampToValueAtTime(amp, now + delay + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, now + delay + 0.16);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + delay);
      osc.stop(now + delay + 0.17);
    };

    if (isExposed) {
      // Double sharp low ember heartbeat for 0-orb Exposed Core
      playPulse(0, 175, 0.22);
      playPulse(0.14, 138, 0.25);
    } else {
      // Single subtle warning pulse for 1-orb Last Spark
      playPulse(0, 210, 0.15);
    }
  }

  // Cue 7: Head Clash — Snappy wooden clack on equal-length bounce; crisp ember shatter on elimination
  playHeadClash(isElimination = false) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;

    if (!isElimination) {
      // Snappy wooden clack
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.045);

      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.065);
      return;
    }

    // Crisp ember shatter on elimination
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1100, now);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.32, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    noise.connect(hp);
    hp.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.25);

    const bass = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(150, now);
    bass.frequency.exponentialRampToValueAtTime(44, now + 0.22);
    bg.gain.setValueAtTime(0.32, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    bass.connect(bg);
    bg.connect(this.masterGain);
    bass.start(now);
    bass.stop(now + 0.25);
  }
}
