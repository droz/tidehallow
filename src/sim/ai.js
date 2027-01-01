import { N, vi, clamp } from './world.js';
import { POWERS } from './game.js';

/** Rival deity. Plays by the player's rules: same faith, same reach, same costs. */
export class Rival {
  constructor(game, f = 1, skill = 0.4) {
    this.g = game; this.f = f; this.skill = skill;
    this.interval = 1.15 - skill * 0.85; this.t = 2; this.war = 0; this.castT = game.grace;
  }
  mine() { return this.g.settlements.filter(s => s.f === this.f); }
  step(dt) {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = this.interval * (0.7 + this.g.rand() * 0.6);
    const reserve = this.g.time > this.g.grace ? 40 * this.skill : 0;
    if (this.g.faith[this.f] > 15 + reserve) this.shape();
    this.command(); this.pray();
  }
  nudge(x, z, want) {
    const g = this.g, h = g.world.h[vi(x, z)];
    if (h === want) return false;
    const p = g.world.plan(x, z, h + Math.sign(want - h));
    if (!p || p.cost > 12) return false;
    for (const s of g.settlements) if (s.f === this.f) for (const k of [0, 1]) for (const j of [0, 1]) if (p.has(vi(s.x + k, s.z + j))) return false;
    return g.sculpt(this.f, x, z, h + Math.sign(want - h)) === 'ok';
  }
  shape() {
    const g = this.g, r = g.rand, mine = this.mine();
    if (!mine.length) return;
    for (let tries = 0; tries < 5; tries++) {
      const s = mine[(r() * mine.length) | 0];
      let cx = s.x, cz = s.z, want = s.h;
      if (r() < 0.4 || s.tier === 4) {                 // open up a new site nearby
        cx = clamp(s.x + Math.round((r() - 0.5) * 14), 5, N - 6); cz = clamp(s.z + Math.round((r() - 0.5) * 14), 5, N - 6);
        if (!g.spaced(cx, cz)) continue;
        cx = Math.round(cx / 5) * 5; cz = Math.round(cz / 5) * 5;
        want = Math.max(Math.floor(g.tidePeak()) + 1, Math.round(g.world.avg(cx, cz)));
      }
      const spots = [];
      for (let b = -2; b <= 3; b++) for (let a = -2; a <= 3; a++) if (g.world.h[vi(cx + a, cz + b)] !== want) spots.push([cx + a, cz + b, Math.hypot(a - 0.5, b - 0.5) + r()]);
      spots.sort((a, b) => a[2] - b[2]);
      for (const p of spots.slice(0, 4)) if (this.nudge(p[0], p[1], want)) return;
    }
  }
  command() {
    const g = this.g;
    if (g.time < g.grace) return;
    const a = g.population(this.f), b = g.population(1 - this.f);
    if (this.war > 0) { this.war -= this.interval; if (this.war <= 0) g.setStance(this.f, 'settle'); }
    else if (a > b * (1.5 - this.skill * 0.45) && g.rand() < 0.05) { this.war = 35 + this.skill * 30; g.setStance(this.f, 'march'); g.emit('war', { f: this.f }); }
  }
  pray() {
    const g = this.g, f = this.f;
    if (g.time < this.castT) return;
    const foes = g.settlements.filter(s => s.f !== f).sort((a, b) => b.pop - a.pop), mine = this.mine().sort((a, b) => b.pop - a.pop);
    const opts = ['bloom', 'whirl', 'colossus', 'star', 'moon'].filter(p => g.faith[f] >= POWERS[p].cost);
    if (!opts.length || g.rand() > 0.12 + this.skill * 0.2) return;
    const p = opts[(g.rand() * opts.length) | 0], foe = foes[(g.rand() * Math.min(3, foes.length)) | 0];
    if (p === 'moon') {
      const wet = k => g.settlements.filter(s => s.f === k && s.h <= 2).length;
      if (wet(f) * 1.6 > wet(1 - f)) return;
    }
    const at = p === 'bloom' ? mine[0] : foe;
    if (!at) return;
    if (g.cast(f, p, at.x + 0.5, at.z + 0.5) === 'ok') this.castT = g.time + 75 - this.skill * 50;
  }
}
