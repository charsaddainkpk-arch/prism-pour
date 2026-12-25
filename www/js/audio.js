// WebAudio sound effects and a light ambient loop. Created lazily after a user gesture.
let ctx = null;
let master = null;
let musicBus = null;
let sfxBus = null;
let noiseBuf = null;
let musicTimer = null;
let musicStep = 0;
let musicOn = false;
let musicVol = 0.35;
let sfxVol = 0.7;

export function setVolumes(music, sfx) {
  musicVol = clamp01(music);
  sfxVol = clamp01(sfx);
  if (ctx) {
    musicBus.gain.setTargetAtTime(musicVol * 0.5, ctx.currentTime, 0.05);
    sfxBus.gain.setTargetAtTime(sfxVol * 0.9, ctx.currentTime, 0.05);
  }
}

function clamp01(v) {
  return Math.max(0, Math.min(1, Number(v) || 0));
}

export function ensureContext() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return true;
  }
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return false;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    musicBus = ctx.createGain();
    sfxBus = ctx.createGain();
    musicBus.gain.value = musicVol * 0.5;
    sfxBus.gain.value = sfxVol * 0.9;
    musicBus.connect(master);
    sfxBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) {
    ctx = null;
    return false;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return true;
}

function tone(freq, t0, dur, type = 'sine', gain = 0.3, bus = null, endFreq = null) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(bus || sfxBus);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

export function play(name, opts = {}) {
  if (!ensureContext() || sfxVol <= 0) return;
  const t = ctx.currentTime;
  switch (name) {
    case 'select':
      tone(660, t, 0.09, 'sine', 0.18, null, 880);
      break;
    case 'pour': {
      // Filtered noise whose pitch rises as the glass fills.
      const dur = Math.min(1, opts.duration || 0.4);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 6;
      bp.frequency.setValueAtTime(700, t);
      bp.frequency.exponentialRampToValueAtTime(1800, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.22, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(sfxBus);
      src.start(t);
      src.stop(t + dur + 0.02);
      break;
    }
    case 'land':
      tone(220, t, 0.12, 'triangle', 0.25, null, 140);
      break;
    case 'invalid':
      tone(150, t, 0.18, 'square', 0.08, null, 110);
      break;
    case 'undo':
      tone(520, t, 0.14, 'triangle', 0.2, null, 300);
      break;
    case 'tube':
      [880, 1320].forEach((f, k) => tone(f, t + k * 0.04, 0.6, 'sine', 0.16));
      break;
    case 'hint':
      [659, 784].forEach((f, k) => tone(f, t + k * 0.09, 0.25, 'sine', 0.15));
      break;
    case 'star':
      tone(1046, t, 0.2, 'triangle', 0.14);
      break;
    case 'click':
      tone(1200, t, 0.03, 'sine', 0.12);
      break;
    case 'win': {
      const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
      notes.forEach((f, k) => tone(f, t + k * 0.11, 0.9, 'triangle', 0.2));
      break;
    }
    default:
      break;
  }
}

// Ambient loop: slow pad chords plus a sparse arpeggio. Scheduled ahead to avoid jitter.
const CHORDS = [
  [261.63, 329.63, 392.0],
  [220.0, 261.63, 329.63],
  [174.61, 220.0, 261.63],
  [196.0, 246.94, 293.66],
];
const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0];
const CHORD_LEN = 3.2;

function scheduleMusic() {
  if (!ctx || !musicOn) return;
  const horizon = ctx.currentTime + 0.6;
  while (musicStep.nextAt < horizon) {
    const idx = musicStep.count % CHORDS.length;
    const t0 = musicStep.nextAt;
    for (const f of CHORDS[idx]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.8);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + CHORD_LEN);
      o.connect(g);
      g.connect(musicBus);
      o.start(t0);
      o.stop(t0 + CHORD_LEN + 0.05);
    }
    for (let k = 0; k < 4; k++) {
      if (Math.random() < 0.6) {
        const f = SCALE[Math.floor(Math.random() * SCALE.length)];
        tone(f, t0 + k * 0.8 + 0.2, 0.9, 'sine', 0.05, musicBus);
      }
    }
    musicStep.nextAt += CHORD_LEN;
    musicStep.count++;
  }
}

export function startMusic() {
  if (!ensureContext() || musicOn) return;
  musicOn = true;
  musicStep = { nextAt: ctx.currentTime + 0.1, count: 0 };
  scheduleMusic();
  musicTimer = setInterval(scheduleMusic, 400);
}

export function stopMusic() {
  musicOn = false;
  if (musicTimer) clearInterval(musicTimer);
  musicTimer = null;
  if (ctx) musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
  setTimeout(() => {
    if (!musicOn && ctx) musicBus.gain.setTargetAtTime(musicVol * 0.5, ctx.currentTime, 0.05);
  }, 600);
}

export function suspendAudio() {
  if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
}

export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

export function vibrate(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (e) {
    /* unsupported */
  }
}
