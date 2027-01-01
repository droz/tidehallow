// Every sound is synthesised; there are no audio files.
let ac, out, noise, muted = false, last = {};
export function wake() {
  if (ac) { ac.resume(); return; }
  ac = new AudioContext(); out = ac.createGain(); out.gain.value = muted ? 0 : 0.5; out.connect(ac.destination);
  const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; noise = b;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), l = ac.createOscillator(), lg = ac.createGain();   // surf
  s.buffer = b; s.loop = true; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0.07; l.frequency.value = 0.11; lg.gain.value = 0.045; l.connect(lg).connect(g.gain); s.connect(f).connect(g).connect(out); s.start(); l.start();
}
export function mute(v) { muted = v; if (out) out.gain.setTargetAtTime(v ? 0 : 0.5, ac.currentTime, 0.05); }
const env = (g, v, a, d) => { const t = ac.currentTime; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
function tone(f0, f1, v, d, type = 'sine', delay = 0) { setTimeout(() => { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, ac.currentTime); o.frequency.exponentialRampToValueAtTime(f1, ac.currentTime + d); env(g, v, 0.01, d); o.connect(g).connect(out); o.start(); o.stop(ac.currentTime + d + 0.1); }, delay); }
function hiss(f0, f1, v, a, d, q = 0.8) { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; s.loop = true; f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(f0, ac.currentTime); f.frequency.exponentialRampToValueAtTime(f1, ac.currentTime + a + d); env(g, v, a, d); s.connect(f).connect(g).connect(out); s.start(); s.stop(ac.currentTime + a + d + 0.1); }
const bell = (f, v = 0.1, delay = 0) => { tone(f, f, v, 1.4, 'sine', delay); tone(f * 2.76, f * 2.76, v * 0.3, 0.6, 'sine', delay); };
const GAP = { clash: 0.12, fall: 0.2, found: 0.25, grow: 0.3, raze: 0.15, sculpt: 0.05, no: 0.25 };
const S = {
  sculpt: e => { if (e.f) return; tone(e.up ? 105 : 150, e.up ? 170 : 85, 0.28, 0.13, 'triangle'); hiss(500, 250, 0.1, 0.005, 0.1); },
  found: e => { if (!e.f) bell(660, 0.05); }, grow: e => { if (!e.f) { bell(587, 0.06); bell(880, 0.05, 90); } },
  clash: () => tone(1500 + Math.random() * 900, 900, 0.025, 0.07, 'square'), raze: () => { hiss(500, 90, 0.3, 0.01, 0.5); tone(120, 45, 0.2, 0.35); },
  capture: e => (e.f ? [330, 262, 220] : [392, 494, 659]).forEach((f, i) => bell(f, 0.08, i * 110)), smash: () => { tone(85, 34, 0.55, 0.4); hiss(700, 100, 0.25, 0.01, 0.35); }, crumble: () => hiss(400, 70, 0.4, 0.05, 1.3),
  beacon: () => { bell(440, 0.1); bell(660, 0.08, 120); }, war: () => [0, 420].forEach(d => tone(98, 110, 0.16, 0.9, 'sawtooth', d)), tidewarn: () => { bell(196, 0.22); bell(196, 0.16, 900); },
  cast: e => ({ bloom: () => [523, 659, 784, 1047].forEach((f, i) => bell(f, 0.06, i * 90)), whirl: () => hiss(200, 900, 0.35, 2, 7, 2), colossus: () => { tone(40, 75, 0.6, 2); hiss(120, 260, 0.35, 0.6, 1.6); }, star: () => hiss(2600, 300, 0.3, 1.1, 0.4, 2), moon: () => { bell(147, 0.22); hiss(200, 480, 0.35, 3, 8); } })[e.name](),
  impact: () => { tone(95, 24, 0.95, 1.5); hiss(900, 60, 0.7, 0.005, 1.7, 0.4); }, no: () => tone(150, 120, 0.12, 0.12, 'square'), over: e => (e.winner ? [330, 294, 247, 196] : [392, 494, 587, 784]).forEach((f, i) => bell(f, 0.14, i * 230)),
};
export function play(e) { if (!ac || muted || !S[e.type]) return; const t = ac.currentTime; if (t - (last[e.type] ?? -9) < (GAP[e.type] || 0)) return; last[e.type] = t; S[e.type](e); }
