import '@fontsource/grenze-gotisch/600.css';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import './style.css';
import { Game, POWERS } from './sim/game.js';
import { Rival } from './sim/ai.js';
import { N, LH, vi, clamp } from './sim/world.js';
import { Stage } from './render/stage.js';
import { Hud, KEYS } from './ui/hud.js';
import * as audio from './audio.js';

const canvas = document.getElementById('view'), body = document.body, stage = new Stage(canvas);
const ISLES = ['Saltmere', 'Ember Reach', 'Palewater', 'Ochre Sound', 'Gannet Hollow', 'Low Candle', 'Whitherstrand', 'Kelp Crown', 'Lastlight'];
const store = { get level() { return +localStorage.tidehallowLevel || 0; }, set level(v) { localStorage.tidehallowLevel = v; }, get skill() { return +(localStorage.tidehallowSkill ?? 0); }, set skill(v) { localStorage.tidehallowSkill = v; } };
const isle = n => ISLES[n % ISLES.length] + (n >= ISLES.length ? ` ${Math.floor(n / ISLES.length) + 1}` : '');
let game, rivals = [], mode = 'title', tool = 'level', speed = 1, paused = false, quiet = false, spot = null;
const hud = new Hud(document.getElementById('ui'), act);
const centre = (p, d = 34) => Object.assign(stage.goal, { x: p.x, z: p.z, dist: d });

function load(level, play) {
  const skill = clamp(0.12 + store.skill * 0.28 + level * 0.06, 0, 1);
  game = new Game({ seed: 101 + level * 37, grace: play ? 170 - store.skill * 40 : 60 });
  rivals = play ? [new Rival(game, 1, skill)] : [new Rival(game, 0, 0.6), new Rival(game, 1, 0.6)];
  stage.load(game, level); paused = false; body.classList.remove('paused', 'ended');
}
function title() {
  mode = 'title'; load(store.level, false); for (let i = 0; i < 2600; i++) { game.step(0.05); rivals.forEach(r => r.step(0.05)); } game.events.length = 0; stage.terrain.reset(game);
  body.classList.add('titled'); centre({ x: N / 2, z: N / 2 }, 58); stage.goal.pitch = 0.5; refreshTitle();
}
function refreshTitle() {
  hud.$('[data-act=begin]').textContent = store.level ? `Continue to ${isle(store.level)}` : 'Begin'; hud.$('[data-act=fresh]').style.display = store.level ? '' : 'none';
  for (const k of [0, 1, 2]) hud.$(`[data-act=skill${k}]`).setAttribute('aria-pressed', store.skill === k);
}
function begin() {
  mode = 'play'; load(store.level, true); body.classList.remove('titled'); choose('level'); hud.begin(); hud.note(isle(store.level));
  centre(game.world.starts[0]); Object.assign(stage.goal, { pitch: 0.85, yaw: 0.6 });
}
function finish(winner) {
  mode = 'end'; const won = winner === 0; hud.$('#end h2').textContent = won ? `${isle(store.level)} is yours` : 'The lamps go out';
  hud.$('#end p').textContent = won ? `The last Thornkin are gone after ${Math.round(game.time / 60)} minutes. ${isle(store.level + 1)} lies beyond, and its thorns grow faster.` : 'No Lanternkin remain on the island. Level more ground early, and keep settlements above the tide.';
  if (won) store.level++; hud.$('[data-act=next]').textContent = won ? `Sail to ${isle(store.level)}` : 'Try again'; setTimeout(() => body.classList.add('ended'), 1600);
}
function choose(t) { tool = t; }
const WHY = { faith: 'Not enough faith yet.', reach: 'Too far from your people.', limit: 'The land cannot go any further here.', home: 'A colossus needs a settlement to rise from.' };
const fail = r => { if (r !== 'ok') { hud.warn(WHY[r]); audio.play({ type: 'no' }); } return r === 'ok'; };

function setView(on) {
  localStorage.tidehallowView = on ? '2.5d' : '3d'; stage.setRetro(on);
  for (const b of document.querySelectorAll('[data-act=view]')) b.setAttribute('aria-pressed', on);
}
function act(a, d) {
  audio.wake();
  if (a === 'begin' || a === 'next') begin(); else if (a === 'home') title(); else if (a === 'fresh') { store.level = 0; title(); }
  else if (a.startsWith('skill')) { store.skill = +a[5]; refreshTitle(); } else if (a === 'skip') hud.hideAdvice();
  else if (a === 'view') setView(!stage.retro);
  else if (a === 'mute') { quiet = !quiet; audio.mute(quiet); hud.icon('mute', quiet ? 'quiet' : 'sound', quiet ? 'Turn sound on' : 'Turn sound off'); }
  if (mode !== 'play') return;
  if (a === 'jump') Object.assign(stage.goal, d);
  else if (a === 'pause') { paused = !paused; body.classList.toggle('paused', paused); hud.icon('pause', paused ? 'play' : 'pause', paused ? 'Resume' : 'Pause'); }
  else if (a === 'speed') { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; hud.$('[data-act=speed]').textContent = speed + '×'; }
  else if (a === 'shape' || a === 'level') choose(a);
  else if (a === 'settle' || a === 'march') { game.setStance(0, a); if (a === 'march') hud.stats.marched = true; if (tool === 'gather') choose('level'); }
  else if (a === 'gather') { game.setStance(0, 'gather'); choose('gather'); }
  else if (a === 'colossus') fail(game.cast(0, a));
  else if (POWERS[a]) { if (game.faith[0] < POWERS[a].cost) fail('faith'); else choose(tool === a ? 'level' : a); }
}

// ---------- pointer ----------
const ptr = { x: innerWidth / 2, y: innerHeight / 2, down: -1, over: false, t: 0, level: 0 };
const vert = p => ({ x: clamp(Math.round(p.x), 1, N - 1), z: clamp(Math.round(p.z), 1, N - 1) });
function work(first) {
  if (!spot || paused || mode !== 'play') return;
  const v = vert(spot), H = game.world.h, now = h => h[vi(v.x, v.z)];
  if (tool === 'level' && ptr.down === 0) {
    if (first) { ptr.level = Math.max(1, now(H)); }
    // Nearest wrong vertex under the brush goes first, one level at a time.
    let n = 0, r = 'ok';
    const todo = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = v.x + a, z = v.z + b, h = H[vi(x, z)]; if (h !== ptr.level) todo.push([x, z, a * a + b * b]); }
    todo.sort((a, b) => a[2] - b[2]);
    for (const [x, z] of todo) { const h = H[vi(x, z)]; if (h === ptr.level) continue; r = game.sculpt(0, x, z, h + Math.sign(ptr.level - h)); if (r === 'ok') { n++; hud.stats.sculpts++; } if (n >= 3 || r === 'faith') break; }
    if (!n && todo.length) fail(r);
  } else if (tool === 'shape' || (tool === 'level' && ptr.down === 2)) { if (fail(game.sculpt(0, v.x, v.z, now(H) + (ptr.down === 2 ? -1 : 1)))) hud.stats.sculpts++; }
  else if (first && ptr.down === 0) {
    if (tool === 'gather') { game.setBeacon(0, spot.x, spot.z); choose('level'); }
    else if (POWERS[tool] && fail(game.cast(0, tool, spot.x, spot.z))) choose('level');
  } else if (first && ptr.down === 2) choose('level');
}
canvas.addEventListener('pointerdown', e => {
  audio.wake(); ptr.x = e.clientX; ptr.y = e.clientY; if (mode !== 'play') return;
  canvas.setPointerCapture(e.pointerId); ptr.down = e.button === 0 && e.altKey ? 1 : e.button; spot = stage.pick(ptr.x, ptr.y); ptr.t = 0.22; if (ptr.down !== 1) work(true); e.preventDefault();
});
addEventListener('pointermove', e => {
  if (ptr.down === 1) { stage.goal.yaw -= (e.clientX - ptr.x) * 0.006; stage.goal.pitch += (e.clientY - ptr.y) * 0.005; }
  ptr.x = e.clientX; ptr.y = e.clientY; ptr.over = e.target === canvas; ptr.seen = true;
});
const up = () => { ptr.down = -1; }; addEventListener('pointerup', up); addEventListener('pointercancel', up); document.addEventListener('pointerleave', () => { ptr.seen = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', e => { e.preventDefault(); if (mode === 'play') stage.goal.dist *= Math.exp(clamp(e.deltaY, -120, 120) * 0.0016); }, { passive: false });
const held = new Set();
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey) return; const k = e.key.toLowerCase(); held.add(k);
  if (k === 'v' && !e.repeat) act('view');
  if (mode !== 'play' || e.repeat) return;
  if (k === ' ') { e.preventDefault(); act('pause'); } else if (k === 'escape') choose('level'); else if (stage.retro && (k === 'q' || k === 'e')) stage.turn += k === 'e' ? 1 : -1; else if (KEYS[k]) act(KEYS[k]);
});
addEventListener('keyup', e => held.delete(e.key.toLowerCase())); addEventListener('blur', () => { held.clear(); up(); });

function steer(dt) {
  if (mode === 'title') { stage.goal.yaw += dt * 0.035; return; }
  const on = (...k) => k.some(q => held.has(q)), m = 12, edge = ptr.seen && ptr.over && ptr.down === -1;
  const x = (on('d', 'arrowright') || (edge && ptr.x > innerWidth - m)) - (on('a', 'arrowleft') || (edge && ptr.x < m)), z = (on('s', 'arrowdown') || (edge && ptr.y > innerHeight - m)) - (on('w', 'arrowup') || (edge && ptr.y < m));
  if (x || z) stage.pan(x * dt * stage.goal.dist * 0.65, z * dt * stage.goal.dist * 0.65);
  stage.goal.yaw += (on('e') - on('q')) * dt * 1.6;
}

// ---------- loop ----------
function events() {
  for (const e of game.events) {
    stage.react(e); if (mode === 'title') continue; audio.play(e);
    if (e.type === 'tidewarn') hud.note('The tide is turning'); else if (e.type === 'war') hud.note('The Thornkin are marching', true);
    else if (e.type === 'cast' && e.f === 1 && e.name !== 'bloom') hud.note(`The Thornkin call ${{ whirl: 'a whirlwind', colossus: 'a colossus', star: 'a starfall', moon: 'the moon down' }[e.name]}`, true);
    else if (e.type === 'over' && mode === 'play') finish(e.winner);
  }
  game.events.length = 0;
}
// Full speed while the player is steering or sculpting, half while watching, nothing while paused and still.
let last = performance.now(), acc = 0, busyT = 0, wakeT = 0;
const nudge = () => { wakeT = performance.now(); }, busy = () => { busyT = wakeT = performance.now(); };
for (const t of ['pointermove', 'resize', 'focus', 'click', 'keyup']) addEventListener(t, nudge);
for (const t of ['pointerdown', 'keydown', 'wheel']) addEventListener(t, busy, { passive: true });
function pace(now) {
  const edge = ptr.seen && ptr.over && (ptr.x < 12 || ptr.y < 12 || ptr.x > innerWidth - 12 || ptr.y > innerHeight - 12);
  const fast = ptr.down >= 0 || held.size > 0 || (mode === 'play' && edge) || now - busyT < 900;
  if (paused && !fast && now - wakeT > 400 && !stage.settling()) return 0;
  return fast ? 1000 / 60 : 1000 / 30;
}
function loop(now) {
  requestAnimationFrame(loop);
  const goal = pace(now); if (!goal) { last = now; return; }
  if (now - last < goal * 0.9) return;
  const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000)); last = now;
  const run = paused ? 0 : mode === 'play' ? speed : 1; acc = Math.min(acc + dt * run, 0.4);
  while (acc >= 0.05) { game.step(0.05); rivals.forEach(r => r.step(0.05)); acc -= 0.05; }
  events(); if (mode === 'title' && game.winner !== null) title();
  steer(dt); spot = mode === 'play' && (ptr.over || ptr.down >= 0) ? stage.pick(ptr.x, ptr.y) : null;
  if (ptr.down === 0 || ptr.down === 2) { ptr.t -= dt; if (ptr.t <= 0) { ptr.t = tool === 'level' ? 0.07 : 0.15; work(false); } }
  const land = tool === 'level' || tool === 'shape', v = spot && (land ? vert(spot) : spot);
  stage.cursor(v, { level: 1.45, shape: 0.5, bloom: 5, star: 3.2, whirl: 1.9, gather: 1.2, moon: 1 }[tool], v && (land || tool === 'bloom' ? game.reaches(0, v.x, v.z) : true));
  stage.reach(mode === 'play' && (land || tool === 'bloom') ? 1 : 0);
  stage.frame(dt, paused ? 0 : dt, goal); if (mode === 'play') hud.update(game, tool, spot, stage.view);
}
title(); setView(localStorage.tidehallowView === '2.5d'); requestAnimationFrame(loop);
if (import.meta.env.DEV) window.tide = { get game() { return game; }, stage, act, load, get rivals() { return rivals; } };
