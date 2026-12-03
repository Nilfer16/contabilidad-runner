// Sonidos generados con Web Audio (sin archivos).
let ctx = null;
let master = null;
export const audio = { muted: false };

export function unlockAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.35;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch (e) { ctx = null; }
}

function tone(freq, start, dur, type = 'sine', vol = 0.5, slideTo = null) {
  const t0 = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise(start, dur, vol = 0.4) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = vol;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 900;
  src.connect(f).connect(g).connect(master);
  src.start(ctx.currentTime + start);
}

function play(fn) {
  if (audio.muted || !ctx) return;
  try { fn(); } catch (e) { /* nada */ }
}

export const sfx = {
  correct: () => play(() => { tone(523, 0, 0.12, 'triangle'); tone(659, 0.08, 0.12, 'triangle'); tone(784, 0.16, 0.22, 'triangle'); tone(1047, 0.24, 0.3, 'sine', 0.3); }),
  wrong:   () => play(() => { tone(300, 0, 0.35, 'sawtooth', 0.25, 120); tone(220, 0.12, 0.4, 'square', 0.12, 90); }),
  lane:    () => play(() => tone(600, 0, 0.05, 'sine', 0.08, 700)),
  tick:    () => play(() => tone(1400, 0, 0.03, 'square', 0.08)),
  land:    () => play(() => { tone(660, 0, 0.1, 'triangle', 0.3); tone(990, 0.08, 0.18, 'triangle', 0.3); }),
  medal:   () => play(() => { [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.1, 0.3, 'triangle', 0.3)); }),
  record:  () => play(() => { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.09, 0.25, 'triangle', 0.3)); }),
};

export function buzz(ms) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* no soportado */ }
}
