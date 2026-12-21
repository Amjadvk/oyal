// Tiny synthesized sound kit — no audio files, everything is generated with WebAudio.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
let haptics = true;

export function configureFeedback(opts: { sound: boolean; haptics: boolean }) {
  enabled = opts.sound;
  haptics = opts.haptics;
}

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    // Gentle "room" via a short feedback delay.
    const delay = ctx.createDelay();
    delay.delayTime.value = 0.09;
    const fb = ctx.createGain();
    fb.gain.value = 0.18;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    master.connect(ctx.destination);
    master.connect(delay);
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// iOS needs a user gesture to unlock audio.
export function unlockAudio() {
  try {
    const c = ac();
    const b = c.createBuffer(1, 1, 22050);
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(c.destination);
    s.start(0);
  } catch {
    /* noop */
  }
}

interface ToneOpts {
  freq: number;
  to?: number;
  type?: OscillatorType;
  dur?: number;
  gain?: number;
  delay?: number;
  attack?: number;
}

function tone({ freq, to, type = 'sine', dur = 0.12, gain = 0.3, delay = 0, attack = 0.004 }: ToneOpts) {
  const c = ac();
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master!);
  o.start(t);
  o.stop(t + dur + 0.05);
}

// A sine "voice" with vibrato, for Oyo's little noises.
function coo({ freq, to, dur = 0.14, gain = 0.2, delay = 0, vib = 14, depth = 0.04 }: { freq: number; to?: number; dur?: number; gain?: number; delay?: number; vib?: number; depth?: number }) {
  const c = ac();
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const lfo = c.createOscillator();
  const lg = c.createGain();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur * 0.8);
  lfo.frequency.value = vib;
  lg.gain.value = freq * depth;
  lfo.connect(lg);
  lg.connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master!);
  o.start(t);
  lfo.start(t);
  o.stop(t + dur + 0.05);
  lfo.stop(t + dur + 0.05);
}

function noise(dur = 0.03, gain = 0.15, hp = 2000, delay = 0) {
  const c = ac();
  const t = c.currentTime + delay;
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = c.createBufferSource();
  s.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = c.createGain();
  g.gain.value = gain;
  s.connect(f);
  f.connect(g);
  g.connect(master!);
  s.start(t);
}

function buzz(pattern: number | number[]) {
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  if (haptics && 'vibrate' in navigator && (!ua || ua.hasBeenActive)) {
    try {
      navigator.vibrate(pattern);
    } catch {
      /* noop */
    }
  }
}

function play(fn: () => void) {
  if (!enabled) return;
  try {
    fn();
  } catch {
    /* audio may be unavailable */
  }
}

export const sfx = {
  tap() {
    buzz(6);
    play(() => noise(0.018, 0.08, 3500));
  },
  tick() {
    buzz(4);
    play(() => tone({ freq: 2200, dur: 0.025, gain: 0.07, type: 'triangle' }));
  },
  toggle() {
    buzz(8);
    play(() => tone({ freq: 660, to: 990, dur: 0.07, gain: 0.12, type: 'triangle' }));
  },
  set() {
    // Satisfying two-step pluck for a completed set.
    buzz([10, 30, 14]);
    play(() => {
      tone({ freq: 784, dur: 0.16, gain: 0.22, type: 'triangle' });
      tone({ freq: 1175, dur: 0.22, gain: 0.18, type: 'sine', delay: 0.065 });
      noise(0.02, 0.05, 5000);
    });
  },
  exercise() {
    buzz([12, 40, 12, 40, 20]);
    play(() => {
      [659, 880, 1319].forEach((f, i) => tone({ freq: f, dur: 0.22, gain: 0.16, type: 'triangle', delay: i * 0.07 }));
    });
  },
  success() {
    buzz([20, 60, 20, 60, 40]);
    play(() => {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, i) => {
        tone({ freq: f, dur: 0.6, gain: 0.16, type: 'sine', delay: i * 0.085 });
        tone({ freq: f * 2, dur: 0.35, gain: 0.04, type: 'triangle', delay: i * 0.085 });
      });
      tone({ freq: 261.6, dur: 1.1, gain: 0.12, type: 'sine', delay: 0.05 });
    });
  },
  pop() {
    buzz(12);
    play(() => {
      tone({ freq: 320, to: 980, dur: 0.11, gain: 0.22, type: 'sine' });
      tone({ freq: 1400, dur: 0.06, gain: 0.05, type: 'triangle', delay: 0.06 });
    });
  },
  water() {
    buzz(10);
    play(() => {
      tone({ freq: 180, to: 520, dur: 0.16, gain: 0.25, type: 'sine' });
      tone({ freq: 620, to: 1200, dur: 0.09, gain: 0.08, type: 'sine', delay: 0.08 });
    });
  },
  shutter() {
    buzz(15);
    play(() => {
      noise(0.05, 0.25, 1200);
      noise(0.04, 0.18, 2400, 0.07);
    });
  },
  scanned() {
    buzz([10, 40, 10]);
    play(() => {
      tone({ freq: 880, dur: 0.12, gain: 0.14, type: 'sine' });
      tone({ freq: 1320, dur: 0.2, gain: 0.14, type: 'sine', delay: 0.09 });
    });
  },
  timerEnd() {
    buzz([60, 80, 60, 80, 120]);
    play(() => {
      [0, 0.22, 0.44].forEach((d, i) => tone({ freq: i === 2 ? 1568 : 1175, dur: 0.25, gain: 0.22, type: 'sine', delay: d }));
    });
  },
  error() {
    buzz([30, 40, 30]);
    play(() => {
      tone({ freq: 220, to: 160, dur: 0.18, gain: 0.18, type: 'triangle' });
    });
  },
  /** Oyo's voice when tapped: a soft jelly "bloop" plus a little coo that fits the reaction. */
  oyo(mood: 'happy' | 'excited' | 'surprised' = 'happy') {
    buzz(10);
    play(() => {
      tone({ freq: 210, to: 120, dur: 0.12, gain: 0.16, type: 'sine' }); // squish
      if (mood === 'excited') {
        // tiny giggle
        [880, 1175, 988, 1319].forEach((f, i) => coo({ freq: f, to: f * 1.12, dur: 0.075, gain: 0.13, delay: 0.04 + i * 0.065, vib: 22, depth: 0.03 }));
      } else if (mood === 'surprised') {
        // "oh!" boing
        coo({ freq: 420, to: 980, dur: 0.22, gain: 0.17, delay: 0.03, vib: 16, depth: 0.05 });
      } else {
        // "bwip!"
        coo({ freq: 620, to: 1040, dur: 0.1, gain: 0.15, delay: 0.03 });
        coo({ freq: 900, to: 1400, dur: 0.12, gain: 0.12, delay: 0.12 });
      }
    });
  },
  swoosh() {
    play(() => noise(0.12, 0.06, 900));
  },
  xp() {
    // Bright coin sparkle for a finished quest.
    buzz([8, 30, 8]);
    play(() => {
      tone({ freq: 1318.5, dur: 0.09, gain: 0.12, type: 'square' });
      tone({ freq: 1975.5, dur: 0.22, gain: 0.1, type: 'triangle', delay: 0.07 });
      tone({ freq: 2637, dur: 0.18, gain: 0.04, type: 'sine', delay: 0.12 });
    });
  },
  levelUp() {
    buzz([30, 50, 30, 50, 80]);
    play(() => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ freq: f, dur: 0.18, gain: 0.14, type: 'triangle', delay: i * 0.09 }));
      [1046.5, 1318.5, 1568].forEach((f) => tone({ freq: f, dur: 0.9, gain: 0.1, type: 'sine', delay: 0.38 }));
      noise(0.3, 0.05, 6000, 0.38);
    });
  },
};
