import { POWERS, FAITH_MAX, TIDE_PERIOD, TIER_NAMES, TIERS } from '../sim/game.js';
import { N, LH, vi } from '../sim/world.js';

const I = {
  shape: '<path d="M3 25h26M6 25q5-1 7-8t3-7q1 0 3 7t7 8M16 6V2m-3 2 3-3 3 3"/>', level: '<path d="M3 24h26M7 24v-6h18v6M16 4v9m-4-4 4 4 4-4"/>',
  settle: '<path d="M6 27V15h20v12M3 16 16 5l13 11M13 27v-7h6v7"/>', gather: '<path d="M16 29V12M10 29h12M16 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M6 4q-4 4 0 9M26 4q4 4 0 9"/>', march: '<path d="M8 29V3l17 6-17 7M20 29l6-6m0 6-6-6"/>',
  bloom: '<path d="M16 29V16m0 8q-7 0-8-6 8 0 8 6m0-2q7 0 8-6-8 0-8 6M16 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6M16 10V4m3 7 4-4m-10 4L9 7"/>', whirl: '<path d="M4 6h24M7 11h19M11 16h12M12 21h7M15 26h3"/>',
  colossus: '<path d="M12 4h8v6h-8zM8 12h16v9H8zM8 13l-4 9M24 13l4 9M12 21v8M20 21v8"/>', star: '<path d="M20 17a5 5 0 1 0 0 10 5 5 0 0 0 0-10M16 18 4 4M21 16 14 4M15 23 3 14"/>', moon: '<path d="M20 4a8 8 0 1 0 5 12 8 8 0 0 1-5-12M3 27q3.200-3 6.500 0t6.500 0 6.500 0 6.500 0"/>',
  iso: '<path d="M16 4 28 10v12l-12 6-12-6V10zM4 10l12 6 12-6M16 16v12"/>',
  sound: '<path d="M4 12v8h6l8 6V6l-8 6zM22 12q3 4 0 8M25 8q6 8 0 16"/>', quiet: '<path d="M4 12v8h6l8 6V6l-8 6zM23 13l6 6m0-6-6 6"/>', pause: '<path d="M11 6v20M21 6v20"/>', play: '<path d="M10 5v22l16-11z"/>',
};
const ic = n => `<svg class="ic" viewBox="0 0 32 32" aria-hidden="true">${I[n]}</svg>`;
export const HINT = {
  shape: 'Left-click raises land, right-click lowers it. Hold to keep going.', level: 'Press on ground at the height you want, then drag to flatten around it.',
  settle: 'Your people spread out and build on flat ground.', gather: 'Click the map to light a beacon. Your people gather there and merge into stronger bands.', march: 'Your people attack the nearest Thornkin.',
  bloom: 'Click near your people. Settlements there grow three times as fast for 40 seconds.', whirl: 'Click anywhere. The wind scatters walkers and wears settlements down, yours included.',
  colossus: 'A stone giant rises at your largest settlement and wades towards the nearest Thornkin.', star: 'Click anywhere. The impact razes settlements and leaves a crater.', moon: 'The sea rises two levels for a short time. Everyone on low land is at risk.',
};
const TOOLS = [['shape', 'Shape', '1'], ['level', 'Level', '2']], STANCE = [['settle', 'Settle', 'Z'], ['gather', 'Gather', 'X'], ['march', 'March', 'C']];
const POW = Object.keys(POWERS).map((k, i) => [k, POWERS[k].name, String(i + 3)]);
export const KEYS = Object.fromEntries([...TOOLS, ...STANCE, ...POW].map(t => [t[2].toLowerCase(), t[0]]));
const btn = ([k, n, key], cost) => `<button class="tool" data-act="${k}" aria-pressed="false" aria-keyshortcuts="${key}">${cost ? '<i class="fill"></i>' : ''}${ic(k)}${n}<small>${cost ? `${cost} faith` : key}</small></button>`;

const STEPS = [
  ['Make level ground', 'Choose Level, press on the meadow near your camp and drag outwards. Flat land is the only land your people can build on.', (g, s) => s.sculpts > 12],
  ['Let them spread', 'The more flat land around a settlement, the bigger it grows. Full settlements send out new settlers.', g => g.settlements.filter(s => s.f === 0).length >= 6],
  ['Mind the tide', 'The dial counts down to high water. Each tide climbs higher than the last, so build above it.', g => g.time > TIDE_PERIOD + 30],
  ['Drive out the Thornkin', 'Gather your people at a beacon to form strong bands, then order them to March. Spend faith on powers to break the defenders.', (g, s) => s.marched],
];

export class Hud {
  constructor(root, on) {
    this.on = on; this.stats = {}; this.step = 0;
    root.innerHTML = `
      <div id="tide" class="panel hud"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="none" stroke="#2c555c" stroke-width="4"/><circle id="arc" cx="32" cy="32" r="29" fill="none" stroke="#ffb648" stroke-width="4" stroke-dasharray="182.200" transform="rotate(-90 32 32)"/><clipPath id="cc"><circle cx="32" cy="32" r="23"/></clipPath><g clip-path="url(#cc)"><rect width="64" height="64" fill="#163840"/><circle cx="32" cy="25" r="9" fill="#efe6d2"/><path id="wave" d="M-10 0q10.500-5 21 0t21 0 21 0 21 0v60h-84z" fill="#4fb5b3"/></g></svg><div><b id="tt"></b><span id="ts"></span></div></div>
      <div id="balance" class="panel hud"><div><span class="you">Lanternkin <b id="py"></b></span><span class="foe"><b id="pf"></b> Thornkin</span></div><i></i></div>
      <div id="menu" class="panel hud"><button data-act="speed" aria-label="Game speed">1×</button><button data-act="pause" aria-label="Pause">${ic('pause')}</button><button data-act="view" aria-label="2.5D view" title="2.5D view (V)" aria-pressed="false">${ic('iso')}</button><button data-act="mute" aria-label="Sound">${ic('sound')}</button></div>
      <div id="guide" class="panel hud"><b></b><p></p><button data-act="skip">Hide advice</button></div>
      <div id="note" class="hud" role="status"></div><div id="tip" class="panel hud"></div>
      <div id="dock" class="panel hud"><div id="faith"><b></b><span></span></div><hr>${TOOLS.map(t => btn(t)).join('')}<hr>${STANCE.map(t => btn(t)).join('')}<hr>${POW.map(t => btn(t, POWERS[t[0]].cost)).join('')}</div>
      <canvas id="map" class="hud" width="256" height="256" aria-label="Map. Click to move the view."></canvas>
      <div id="pause"><span>Paused</span></div>
      <div id="title"><h1>Tidehallow</h1><p>You are the light the Lanternkin pray to. Shape the island beneath them, keep them above a rising sea, and drive out the Thornkin.</p>
        <div class="row"><button class="go" data-act="begin"></button><button class="alt" data-act="fresh">Start over</button></div><div class="row" style="margin-top:12px"><button class="alt" data-act="skill0">Calm</button><button class="alt" data-act="skill1">Restless</button><button class="alt" data-act="skill2">Wrathful</button></div><div class="row" style="margin-top:12px"><button class="alt" data-act="view" aria-pressed="false">2.5D view</button></div>
        <p class="keys"><b>WASD</b> or screen edges move the view. <b>Q</b> and <b>E</b>, or middle-drag, turn it. <b>Scroll</b> zooms. <b>Space</b> pauses. <b>V</b> switches the 2.5D view.</p></div>
      <div id="end"><h2></h2><p></p><div class="row"><button class="go" data-act="next"></button><button class="alt" data-act="home">Title screen</button></div></div>`;
    this.$ = s => root.querySelector(s); this.root = root;
    root.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) { on(b.dataset.act); b.blur(); } });
    const tip = e => { const b = e.target.closest?.('.tool'); this.hover = b ? HINT[b.dataset.act] : null; };
    root.addEventListener('pointerover', tip); root.addEventListener('focusin', tip); root.addEventListener('focusout', () => { this.hover = null; });
    const map = this.$('#map'), jump = e => { if (e.buttons & 1) { const r = map.getBoundingClientRect(); on('jump', { x: (e.clientX - r.left) / r.width * N, z: (e.clientY - r.top) / r.height * N }); } };
    map.addEventListener('pointerdown', jump); map.addEventListener('pointermove', jump);
    this.ctx = map.getContext('2d'); this.img = new ImageData(N, N); this.small = Object.assign(document.createElement('canvas'), { width: N, height: N });
  }
  begin() { this.step = localStorage.tidehallowAdvice === 'off' ? 9 : 0; this.stats = { sculpts: 0 }; this.guide(); }
  guide() { const s = STEPS[this.step]; this.$('#guide').style.display = s ? '' : 'none'; if (s) { this.$('#guide b').textContent = s[0]; this.$('#guide p').textContent = s[1]; } }
  hideAdvice() { this.step = 9; localStorage.tidehallowAdvice = 'off'; this.guide(); }
  note(text, bad) { const n = this.$('#note'); n.textContent = text; n.className = 'hud on' + (bad ? ' bad' : ''); clearTimeout(this.nt); this.nt = setTimeout(() => n.classList.remove('on'), 3600); }
  warn(text) { this.flash = text; clearTimeout(this.ft); this.ft = setTimeout(() => { this.flash = null; }, 1600); }
  icon(act, n, label) { const b = this.$(`[data-act=${act}]`); b.innerHTML = ic(n); b.setAttribute('aria-label', label); }
  text(s, v) { const e = this.$(s); if (e.textContent !== v) e.textContent = v; }

  update(g, tool, spot, view) {
    const step = STEPS[this.step]; if (step && step[2](g, this.stats)) { this.step++; this.guide(); }
    const left = g.nextTide(), fl = g.flooding, peak = Math.floor(g.tidePeak(!fl) + 0.05);
    this.text('#tt', fl ? 'High water' : `Tide in ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`);
    this.text('#ts', g.surgeLevel > 0.1 ? 'The moon is pulling the sea up' : `${fl ? 'Floods' : 'Will flood'} land up to level ${peak}`);
    this.$('#tide').classList.toggle('soon', left < 25 || fl); this.$('#arc').style.strokeDashoffset = 182.2 * (1 - left / TIDE_PERIOD);
    this.$('#wave').setAttribute('transform', `translate(${Math.sin(g.time) * 4},${46 - (g.sea - 0.5) * 9})`);
    const a = g.population(0), b = g.population(1); this.text('#py', String(Math.round(a))); this.text('#pf', String(Math.round(b))); this.$('#balance').style.setProperty('--p', `${100 * a / Math.max(1, a + b)}%`);
    this.text('#faith b', String(Math.floor(g.faith[0]))); this.text('#faith span', g.faith[0] >= FAITH_MAX ? 'faith, full' : `faith, +${g.income(0).toFixed(1)}/s`);
    for (const el of this.root.querySelectorAll('.tool')) {
      const k = el.dataset.act, P = POWERS[k], on = k === tool || (k === g.stance[0] && !(tool === 'gather' && k !== 'gather'));
      el.setAttribute('aria-pressed', on); if (P) { el.style.setProperty('--f', `${Math.min(100, 100 * g.faith[0] / P.cost)}%`); el.classList.toggle('poor', g.faith[0] < P.cost); }
    }
    let t = this.flash || this.hover;
    if (!t && spot) { const s = g.settlements.find(s => Math.hypot(s.x + 0.5 - spot.x, s.z + 0.5 - spot.z) < 0.9);
      if (s) t = `${TIER_NAMES[s.f][s.tier]}, ${Math.round(s.pop)} of ${TIERS[s.tier].cap} people. ${s.farms} of 25 plots farmed, level ${s.h}.`; }
    if (!t && tool && !['shape', 'settle', 'march'].includes(tool)) t = HINT[tool];
    this.$('#tip').classList.toggle('on', !!t); if (t) this.text('#tip', t);
    if ((this.mt = (this.mt || 0) + 1) % 12 === 0) this.map(g, view);
  }
  map(g, v) {
    const d = this.img.data, h = g.world.h, C = [[10, 50, 70], [24, 104, 114], [210, 186, 132], [110, 142, 70], [128, 152, 78], [146, 156, 90], [140, 130, 112], [165, 156, 142], [215, 215, 215], [240, 242, 246], [250, 250, 255], [255, 255, 255]];
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) { const lv = h[vi(x, z)], i = (z * N + x) * 4, c = lv < g.sea ? C[lv < -1 ? 0 : 1] : C[Math.max(2, lv + 1)], k = 1 + (h[vi(x + 1, z + 1)] - lv) * -0.14; for (let j = 0; j < 3; j++) d[i + j] = c[j] * k; d[i + 3] = 255; }
    this.small.getContext('2d').putImageData(this.img, 0, 0); const c = this.ctx, S = 256 / N; c.imageSmoothingEnabled = true; c.drawImage(this.small, 0, 0, 256, 256);
    for (const w of g.walkers) { c.fillStyle = w.f ? '#ff5c8f' : '#ffe2a8'; c.fillRect(w.x * S - 1.5, w.z * S - 1.5, 3, 3); }
    for (const s of g.settlements) { const r = 3.5 + s.tier * 1.3; c.fillStyle = '#0d2429'; c.fillRect((s.x + 0.5) * S - r - 1, (s.z + 0.5) * S - r - 1, r * 2 + 2, r * 2 + 2); c.fillStyle = s.f ? '#ff3f7c' : '#ffb648'; c.fillRect((s.x + 0.5) * S - r, (s.z + 0.5) * S - r, r * 2, r * 2); }
    c.save(); c.translate(v.x * S, v.z * S); c.rotate(-v.yaw); c.strokeStyle = '#fff'; c.lineWidth = 2; const q = v.dist * S * 0.3; c.strokeRect(-q * 1.5, -q, q * 3, q * 2); c.restore();
  }
}
