import { World, N, V, SEA, MIN, vi, ci, inCell, clamp, rng } from './world.js';

export const TIERS = [
  { cap: 12, grow: 0.20, farms: 0 },
  { cap: 24, grow: 0.30, farms: 5 },
  { cap: 42, grow: 0.45, farms: 11 },
  { cap: 66, grow: 0.62, farms: 17 },
  { cap: 100, grow: 0.85, farms: 24 },
];
export const TIER_NAMES = [
  ['Camp', 'Croft', 'Hamlet', 'Hall', 'Lighthouse'],
  ['Burrow', 'Thicket', 'Warren', 'Thornhold', 'Briar Spire'],
];
export const POWERS = {
  bloom: { cost: 80, name: 'Bloom' },
  whirl: { cost: 150, name: 'Whirlwind' },
  colossus: { cost: 240, name: 'Colossus' },
  star: { cost: 300, name: 'Starfall' },
  moon: { cost: 380, name: 'Moonpull' },
};
export const FAITH_MAX = 600;
export const TIDE_PERIOD = 150;
const RISE = 9, HOLD = 14, WALKER_CAP = 90;
const D8 = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
const INF = 1e6;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export class Game {
  constructor({ seed = 1, grace = 120 } = {}) {
    this.seed = seed;
    this.world = new World(seed);
    this.rand = rng(seed ^ 0x5bd1e995);
    this.grace = grace;
    this.time = 0;
    this.sea = SEA;
    this.surge = 0;            // extra seconds of moonpull left
    this.surgeLevel = 0;
    this.faith = [150, 150];
    this.stance = ['settle', 'settle'];
    this.beacon = [null, null];
    this.settlements = [];
    this.walkers = [];
    this.colossi = [];
    this.whirls = [];
    this.stars = [];
    this.events = [];
    this.nextId = 1;
    this.winner = null;
    this.owner = new Int32Array(N * N);       // settlement id working each cell
    this.scorch = new Float32Array(N * N);
    this.bloom = new Float32Array(N * N);     // seconds of fertility left
    this.influence = [new Uint8Array(N * N), new Uint8Array(N * N)];
    this.fields = [0, 1].map(() => ({ settle: null, march: null, gather: null }));
    this.landVersion = 0;                     // bumps whenever farms or houses change
    this.timer = 0;
    this.world.starts.forEach((p, f) => {
      this.found(f, p.x, p.z, 7);
      for (let k = 0; k < 4; k++) this.addWalker(f, p.x + 0.5 + (k % 2 ? 1 : -1), p.z + 0.5 + (k < 2 ? 1 : -1), 5);
    });
    this.refreshLand(); this.refreshFields();
  }

  emit(type, data) { this.events.push({ type, ...data }); }
  settlementAt(x, z) { return this.settlements.find(s => s.x === x && s.z === z); }
  population(f) {
    let p = 0;
    for (const s of this.settlements) if (s.f === f) p += s.pop;
    for (const w of this.walkers) if (w.f === f) p += w.str;
    return p;
  }
  income(f) { let p = 0; for (const s of this.settlements) if (s.f === f) p += s.pop; return p ? 1.6 + Math.sqrt(p) * 0.16 : 0.3; }
  /** Sea level, in land levels, that the coming (or current) high tide will reach. Each one swells. */
  tidePeak(ahead = true) {
    const into = this.time % TIDE_PERIOD, n = Math.floor(this.time / TIDE_PERIOD) + (ahead && into > RISE * 2 + HOLD ? 1 : 0);
    return SEA + Math.min(4, 1.05 + 0.22 * Math.max(0, n - 1));
  }
  nextTide() { return TIDE_PERIOD - (this.time % TIDE_PERIOD); }

  addWalker(f, x, z, str) {
    const w = { id: this.nextId++, f, x, z, tx: x, tz: z, str, dir: this.rand() * 6.28, fly: 0, fight: 0, wait: 0, moving: false };
    this.walkers.push(w); return w;
  }
  found(f, x, z, pop) {
    const s = { id: this.nextId++, f, x, z, pop, tier: 0, h: this.world.flatAt(x, z), born: this.time, hit: 0 };
    this.settlements.push(s); this.landDirty = true; this.emit('found', { f, x: x + 0.5, z: z + 0.5 });
    return s;
  }
  raze(s, survivors = true) {
    if (s.dead) return;
    s.dead = true; this.landDirty = true;
    if (survivors && s.pop >= 1) this.addWalker(s.f, s.x + 0.5, s.z + 0.5, Math.max(1, s.pop * 0.7));
    this.emit('raze', { f: s.f, x: s.x + 0.5, z: s.z + 0.5, tier: s.tier });
  }

  // ---------- land ----------
  spaced(x, z) {
    for (const s of this.settlements) if (!s.dead && Math.max(Math.abs(s.x - x), Math.abs(s.z - z)) < 3) return false;
    return true;
  }
  refreshLand() {
    this.landDirty = false;
    const w = this.world;
    for (const s of this.settlements) {
      const h = w.flatAt(s.x, s.z);
      if (h === null) this.raze(s); else s.h = h;
    }
    this.settlements = this.settlements.filter(s => !s.dead);
    this.owner.fill(0);
    for (const s of this.settlements) this.owner[ci(s.x, s.z)] = s.id;
    for (const s of this.settlements) {
      let n = 0;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
        const x = s.x + a, z = s.z + b;
        if (!inCell(x, z) || w.flatAt(x, z) !== s.h) continue;
        const c = ci(x, z);
        if (this.owner[c] && this.owner[c] !== s.id) continue;
        if (this.scorch[c] > 0.6) continue;
        this.owner[c] = s.id; n++;
      }
      let t = 0;
      TIERS.forEach((T, k) => { if (n >= T.farms) t = k; });
      if (t !== s.tier) { if (t > s.tier && this.time > 1) this.emit('grow', { f: s.f, x: s.x + 0.5, z: s.z + 0.5, tier: t }); s.tier = t; }
      s.farms = n;
    }
    this.seenWorld = w.version;
    this.landVersion++;
  }
  quality(x, z) {
    const h = this.world.flatAt(x, z);
    if (h === null || this.owner[ci(x, z)] || this.scorch[ci(x, z)] > 0.6 || !this.spaced(x, z)) return -1;
    let n = 0;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
      const X = x + a, Z = z + b;
      if (inCell(X, Z) && !this.owner[ci(X, Z)] && this.world.flatAt(X, Z) === h) n++;
    }
    return n + (h > this.peak ? 4 : 0);
  }
  dry(x, z) { return inCell(x, z) && this.world.avg(x, z) > this.sea + 0.1; }

  flood(sources) {
    const d = new Int32Array(N * N).fill(INF), buckets = [];
    const push = (c, v) => { if (v < d[c]) { d[c] = v; (buckets[v] ||= []).push(c); } };
    for (const [c, v] of sources) push(c, v);
    for (let v = 0; v < buckets.length; v++) for (const c of buckets[v] || []) {
      if (d[c] !== v) continue;
      const x = c % N, z = (c / N) | 0;
      for (let k = 0; k < 8; k++) {
        const X = x + D8[k][0], Z = z + D8[k][1];
        if (this.dry(X, Z)) push(ci(X, Z), v + (k < 4 ? 2 : 3));
      }
    }
    return d;
  }
  refreshFields() {
    this.peak = this.tidePeak();
    const cand = [];
    for (let z = 2; z < N - 2; z++) for (let x = 2; x < N - 2; x++) {
      if (!this.dry(x, z)) continue;
      const q = this.quality(x, z);
      if (q > 0) cand.push([ci(x, z), Math.round(Math.max(0, 28 - q) * 0.8)]);
    }
    const settle = this.flood(cand);
    for (const f of [0, 1]) {
      const src = [];
      for (const s of this.settlements) if (s.f !== f) src.push([ci(s.x, s.z), 0]);
      for (const w of this.walkers) if (w.f !== f && inCell(w.x | 0, w.z | 0)) src.push([ci(w.x | 0, w.z | 0), 4]);
      const b = this.beacon[f];
      this.fields[f] = { settle, march: this.flood(src), gather: b ? this.flood([[ci(b.x | 0, b.z | 0), 0]]) : null };
      const inf = this.influence[f].fill(0);
      const mark = (cx, cz, r) => {
        for (let z = Math.max(0, cz - r); z <= Math.min(N - 1, cz + r); z++) for (let x = Math.max(0, cx - r); x <= Math.min(N - 1, cx + r); x++)
          if ((x - cx) ** 2 + (z - cz) ** 2 <= r * r) inf[ci(x, z)] = 1;
      };
      for (const s of this.settlements) if (s.f === f) mark(s.x, s.z, 10);
      for (const w of this.walkers) if (w.f === f) mark(w.x | 0, w.z | 0, 4);
    }
  }

  // ---------- divine acts ----------
  reaches(f, x, z) { return !!this.influence[f][ci(clamp(Math.floor(x), 0, N - 1), clamp(Math.floor(z), 0, N - 1))]; }
  /** Set a vertex to a level. Returns 'ok' or the reason it failed. */
  sculpt(f, x, z, level) {
    if (!this.reaches(f, x, z)) return 'reach';
    const p = this.world.plan(x, z, level);
    if (!p) return 'limit';
    if (p.cost > this.faith[f]) return 'faith';
    this.faith[f] -= p.cost;
    const up = level > this.world.h[vi(x, z)];
    this.world.apply(p); this.landDirty = true;
    this.emit('sculpt', { f, x, z, up, n: p.cost });
    return 'ok';
  }
  setBeacon(f, x, z) { this.beacon[f] = { x: clamp(x, 1, N - 1), z: clamp(z, 1, N - 1) }; this.stance[f] = 'gather'; this.fieldTimer = 0; this.emit('beacon', { f, x, z }); }
  setStance(f, s) { if (s === 'gather' && !this.beacon[f]) return false; this.stance[f] = s; return true; }

  cast(f, name, x, z) {
    const P = POWERS[name];
    if (this.faith[f] < P.cost) return 'faith';
    if (name === 'colossus') {
      const home = this.settlements.filter(s => s.f === f).sort((a, b) => b.pop - a.pop)[0];
      if (!home) return 'home';
      this.colossi.push({ id: this.nextId++, f, x: home.x + 0.5, z: home.z + 1.7, hp: 160, max: 160, life: 100, dir: 0, rise: 0, smash: 0, step: 0 });
      x = home.x + 0.5; z = home.z + 1.7;
    } else if (name === 'bloom') {
      if (!this.reaches(f, x, z)) return 'reach';
      this.disc(x, z, 5, c => { this.bloom[c] = 40; this.scorch[c] = 0; }); this.landDirty = true;
    } else if (name === 'whirl') this.whirls.push({ id: this.nextId++, x, z, t: 0, life: 13, a: this.rand() * 6.28 });
    else if (name === 'star') this.stars.push({ x, z, t: 0, f });
    else if (name === 'moon') this.surge = 16;
    this.faith[f] -= P.cost;
    this.emit('cast', { f, name, x, z });
    return 'ok';
  }
  disc(x, z, r, fn) {
    for (let b = Math.floor(z - r); b <= z + r; b++) for (let a = Math.floor(x - r); a <= x + r; a++)
      if (inCell(a, b)) { const d = Math.hypot(a + 0.5 - x, b + 0.5 - z); if (d <= r) fn(ci(a, b), d / r); }
  }
  impact(x, z) {
    const w = this.world, cx = Math.round(x), cz = Math.round(z);
    for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
      const X = cx + a, Z = cz + b, d = Math.hypot(a, b);
      if (d > 3.2 || X < 1 || Z < 1 || X >= N || Z >= N) continue;
      const p = w.plan(X, Z, Math.max(MIN, w.h[vi(X, Z)] - Math.round(3.2 - d)));
      if (p) w.apply(p);
    }
    this.disc(x, z, 4.5, (c, d) => { this.scorch[c] = Math.max(this.scorch[c], 1.5 - d); this.bloom[c] = 0; });
    for (const s of this.settlements) if (Math.hypot(s.x + 0.5 - x, s.z + 0.5 - z) < 2.6) this.raze(s, false);
    for (const q of this.walkers) if (Math.hypot(q.x - x, q.z - z) < 3.2) q.str = 0;
    for (const k of this.colossi) if (Math.hypot(k.x - x, k.z - z) < 3.2) k.hp -= 120;
    this.landDirty = true; this.emit('impact', { x, z });
  }

  // ---------- step ----------
  step(dt) {
    this.time += dt;
    this.stepSea(dt);
    for (const f of [0, 1]) this.faith[f] = Math.min(FAITH_MAX, this.faith[f] + this.income(f) * dt);
    for (let i = 0; i < N * N; i++) { if (this.bloom[i] > 0) this.bloom[i] -= dt; if (this.scorch[i] > 0) this.scorch[i] -= dt * 0.012; }
    if (this.landDirty || this.seenWorld !== this.world.version) this.refreshLand();
    this.fieldTimer = (this.fieldTimer ?? 0) - dt;
    if (this.fieldTimer <= 0) { this.refreshFields(); this.fieldTimer = 0.7; }
    this.stepSettlements(dt); this.stepWalkers(dt); this.stepColossi(dt); this.stepWhirls(dt);
    for (const s of this.stars) { s.t += dt; if (s.t >= 1.5) { s.dead = true; this.impact(s.x, s.z); } }
    this.stars = this.stars.filter(s => !s.dead);
    if (this.winner === null) {
      const live = [0, 1].map(f => this.settlements.some(s => s.f === f && !s.dead) || this.walkers.some(w => w.f === f));
      if (!live[0] || !live[1]) { this.winner = live[0] ? 0 : 1; this.emit('over', { winner: this.winner }); }
    }
  }
  stepSea(dt) {
    const left = this.nextTide(), into = this.time % TIDE_PERIOD;
    // The surge straddles the cycle boundary so the dial's zero means "water arriving".
    let t = 0;
    if (this.time > TIDE_PERIOD - 1 && into < RISE * 2 + HOLD) t = into < RISE ? smooth(into / RISE) : into < RISE + HOLD ? 1 : 1 - smooth((into - RISE - HOLD) / RISE);
    if (left < 12 && !this.warned) { this.warned = true; this.emit('tidewarn', {}); }
    if (into > 1 && left > 20) this.warned = false;
    if (this.surge > 0) { this.surge -= dt; this.surgeLevel = Math.min(1, this.surgeLevel + dt / 6); } else this.surgeLevel = Math.max(0, this.surgeLevel - dt / 7);
    this.flooding = t > 0.1 || this.surgeLevel > 0.1;
    const high = t * (this.tidePeak(false) - SEA);
    this.sea = SEA + high + smooth(this.surgeLevel) * Math.max(0.4, 2.05 - high);
  }
  stepSettlements(dt) {
    const count = [0, 0]; for (const w of this.walkers) count[w.f]++;
    for (const s of this.settlements) {
      if (s.dead) continue;
      s.hit = Math.max(0, s.hit - dt);
      if (s.h < this.sea - 0.05) {                     // drowning
        s.pop -= (3 + s.pop * 0.1) * dt; s.hit = 0.3;
        if (s.pop < 1) this.raze(s, false);
        continue;
      }
      const T = TIERS[s.tier], fertile = this.bloom[ci(s.x, s.z)] > 0;
      s.fertile = fertile;
      if (s.pop < T.cap) s.pop = Math.min(T.cap, s.pop + T.grow * (fertile ? 3 : 1) * dt);
      else if (s.pop > T.cap) s.pop = Math.max(T.cap, s.pop - 2 * dt);
      if (s.pop >= T.cap && count[s.f] < WALKER_CAP) {
        const out = T.cap * 0.42; s.pop -= out; count[s.f]++;
        this.addWalker(s.f, s.x + 0.5, s.z + 0.5, out);
      }
    }
    this.settlements = this.settlements.filter(s => !s.dead);
  }
  stepWalkers(dt) {
    const W = this.walkers;
    for (let i = 0; i < W.length; i++) {
      const w = W[i]; w.fight = Math.max(0, w.fight - dt);
      if (w.str <= 0) continue;
      for (let j = i + 1; j < W.length; j++) {
        const o = W[j];
        if (o.str <= 0 || w.fly > 0 || o.fly > 0) continue;
        const dx = o.x - w.x, dz = o.z - w.z;
        if (dx > 0.8 || dx < -0.8 || dz > 0.8 || dz < -0.8) continue;
        if (o.f !== w.f) {
          const hit = (2 + Math.min(w.str, o.str) * 0.35) * dt, a = w.str, b = o.str;
          w.str -= hit * clamp(Math.sqrt(b / a), 0.5, 2); o.str -= hit * clamp(Math.sqrt(a / b), 0.5, 2);
          w.fight = o.fight = 0.3; w.dir = Math.atan2(dx, dz); o.dir = w.dir + Math.PI;
          if (this.rand() < dt * 2) this.emit('clash', { x: (w.x + o.x) / 2, z: (w.z + o.z) / 2 });
        } else if (this.stance[w.f] === 'gather' && w.str + o.str < 130 && this.nearBeacon(w) && this.nearBeacon(o)) { w.str += o.str; o.str = 0; o.merged = true; }
      }
    }
    for (const w of W) if (w.str > 0) this.moveWalker(w, dt);
    for (const w of W) if (w.str <= 0 && !w.merged && !w.home) this.emit('fall', { f: w.f, x: w.x, z: w.z });
    this.walkers = W.filter(w => w.str > 0);
  }
  nearBeacon(w) { const b = this.beacon[w.f]; return b && Math.hypot(w.x - b.x, w.z - b.z) < 2.5; }

  moveWalker(w, dt) {
    if (w.fly > 0) {
      w.fly -= dt; w.x = clamp(w.x + w.vx * dt, 2, N - 2); w.z = clamp(w.z + w.vz * dt, 2, N - 2);
      w.tx = w.x; w.tz = w.z; if (w.fly <= 0) w.str *= 0.7; return;
    }
    const cx = w.x | 0, cz = w.z | 0, wet = this.world.avg(cx, cz) < this.sea;
    w.wet = wet;
    if (wet) w.str -= (1 + w.str * 0.05) * dt;
    const s = this.settlementAt(cx, cz);
    if (s && !s.dead && s.f !== w.f) {                  // storming a settlement
      const rate = 2.5 + Math.min(w.str, s.pop) * 0.25;
      s.pop -= rate * dt; w.str -= rate * 0.85 * dt; w.fight = s.hit = 0.3; w.moving = false;
      if (this.rand() < dt * 2) this.emit('clash', { x: w.x, z: w.z });
      if (s.pop <= 0 && w.str > 0) {
        s.f = w.f; s.pop = Math.max(2, w.str); w.str = 0; w.home = true; this.landDirty = true;
        this.emit('capture', { f: s.f, x: s.x + 0.5, z: s.z + 0.5 });
      }
      return;
    }
    if (w.fight > 0) { w.moving = false; return; }
    if (w.wait > 0) { w.wait -= dt; w.moving = false; return; }
    const dx = w.tx - w.x, dz = w.tz - w.z, d = Math.hypot(dx, dz), sp = (wet ? 0.5 : 0.95) * dt;
    if (d > sp) { w.x += dx / d * sp; w.z += dz / d * sp; w.dir = Math.atan2(dx, dz); w.moving = true; return; }
    this.decide(w, cx, cz, wet);
  }
  decide(w, x, z, wet) {
    const st = this.stance[w.f], F = this.fields[w.f], c = ci(x, z);
    let field = st === 'march' ? F.march : st === 'gather' ? F.gather : F.settle;
    if (!field || (!wet && field[c] >= INF)) field = st === 'settle' ? F.march : F.settle;
    if (st === 'settle' && this.time < this.grace && field === F.march) field = null;
    if (st === 'gather' && this.nearBeacon(w)) { w.wait = 0.6 + this.rand(); w.tx = clamp(this.beacon[w.f].x + (this.rand() - 0.5) * 2.4, 1, N - 1); w.tz = clamp(this.beacon[w.f].z + (this.rand() - 0.5) * 2.4, 1, N - 1); return; }
    if (field === F.settle && !wet && this.quality(x, z) > 0) {
      let best = field[c];
      for (const [a, b] of D8) if (inCell(x + a, z + b)) best = Math.min(best, field[ci(x + a, z + b)] + 2);
      if (field[c] <= best) { this.found(w.f, x, z, w.str); w.str = 0; w.home = true; this.refreshLand(); return; }
    }
    let pick = null, bv = Infinity;
    for (const [a, b] of D8) {
      const X = x + a, Z = z + b;
      if (!inCell(X, Z)) continue;
      const ok = this.dry(X, Z);
      if (!ok && !wet) continue;
      const v = (ok && field ? Math.min(field[ci(X, Z)], 5000) : ok ? 0 : 9000 - this.world.avg(X, Z) * 100) + this.rand() * (field ? 0.9 : 50);
      if (v < bv) { bv = v; pick = [X, Z]; }
    }
    if (!pick) { w.wait = 0.5; w.moving = false; return; }
    w.tx = pick[0] + 0.25 + this.rand() * 0.5; w.tz = pick[1] + 0.25 + this.rand() * 0.5;
  }

  stepColossi(dt) {
    for (const k of this.colossi) {
      k.rise = Math.min(1, k.rise + dt / 2.2); k.smash = Math.max(0, k.smash - dt);
      if (k.rise < 1) continue;
      k.life -= dt;
      for (const w of this.walkers) if (w.f !== k.f && w.str > 0 && Math.hypot(w.x - k.x, w.z - k.z) < 1.1) { k.hp -= 2.5 * dt; w.str -= 14 * dt; w.fight = 0.3; }
      for (const o of this.colossi) if (o !== k && o.f !== k.f && Math.hypot(o.x - k.x, o.z - k.z) < 1.5) k.hp -= 15 * dt;
      let t = null, bd = Infinity;
      for (const s of this.settlements) if (s.f !== k.f && !s.dead) { const d = Math.hypot(s.x + 0.5 - k.x, s.z + 0.5 - k.z); if (d < bd) { bd = d; t = s; } }
      k.moving = false;
      if (t) {
        k.dir = Math.atan2(t.x + 0.5 - k.x, t.z + 0.5 - k.z);
        if (bd > 1.15) { k.x += Math.sin(k.dir) * 0.72 * dt; k.z += Math.cos(k.dir) * 0.72 * dt; k.moving = true; k.step += dt; }
        else if (k.smash <= 0) {
          k.smash = 1.5; t.pop -= 24; t.hit = 0.5; k.hp -= 3 + t.tier * 3;
          this.emit('smash', { x: t.x + 0.5, z: t.z + 0.5 });
          if (t.pop <= 0) { this.scorch[ci(t.x, t.z)] = 1; this.raze(t, false); }
        }
      }
      if (k.hp <= 0 || k.life <= 0) { k.dead = true; this.emit('crumble', { x: k.x, z: k.z }); }
    }
    this.colossi = this.colossi.filter(k => !k.dead);
  }
  stepWhirls(dt) {
    for (const v of this.whirls) {
      v.t += dt; v.a += (this.rand() - 0.5) * 5 * dt;
      v.x = clamp(v.x + Math.cos(v.a) * 0.55 * dt, 3, N - 3); v.z = clamp(v.z + Math.sin(v.a) * 0.55 * dt, 3, N - 3);
      if (v.t < 1) continue;
      for (const w of this.walkers) if (w.fly <= 0 && Math.hypot(w.x - v.x, w.z - v.z) < 1.9) {
        const a = this.rand() * 6.28, d = 2.5 + this.rand() * 2; w.fly = w.flyT = 1.7; w.vx = Math.cos(a) * d; w.vz = Math.sin(a) * d;
      }
      for (const s of this.settlements) if (!s.dead && Math.hypot(s.x + 0.5 - v.x, s.z + 0.5 - v.z) < 1.9) {
        s.pop -= (4 + s.pop * 0.16) * dt; s.hit = 0.3; if (s.pop < 1) this.raze(s, false);
      }
      if (v.t > v.life) v.dead = true;
    }
    this.whirls = this.whirls.filter(v => !v.dead);
  }
}
