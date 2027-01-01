import test from 'node:test';
import assert from 'node:assert/strict';
import { World, V, vi } from '../src/sim/world.js';
import { Game } from '../src/sim/game.js';
import { Rival } from '../src/sim/ai.js';

const slopeOk = w => { for (let z = 0; z < V; z++) for (let x = 0; x < V - 1; x++) if (Math.abs(w.h[vi(x, z)] - w.h[vi(x + 1, z)]) > 1 || Math.abs(w.h[vi(z, x)] - w.h[vi(z, x + 1)]) > 1) return false; return true; };

test('every island obeys the slope rule and joins both peoples by land', () => {
  for (let s = 1; s <= 40; s++) {
    const g = new Game({ seed: s });
    assert.ok(slopeOk(g.world), `slope, seed ${s}`);
    assert.equal(g.settlements.length, 2, `starts, seed ${s}`);
    const p = g.world.starts[0];
    assert.ok(g.fields[0].march[p.z * 64 + p.x] < 1e6, `connected, seed ${s}`);
  }
});
test('sculpting propagates, costs faith and respects reach', () => {
  const g = new Game({ seed: 3 }), p = g.world.starts[0], q = g.world.starts[1];
  const before = g.faith[0];
  assert.equal(g.sculpt(0, p.x + 4, p.z, g.world.h[vi(p.x + 4, p.z)] + 1), 'ok');
  assert.ok(g.faith[0] < before); assert.ok(slopeOk(g.world));
  assert.equal(g.sculpt(0, q.x, q.z, 1), 'reach');
});
test('a high tide drowns level-one land and spares level two', () => {
  const g = new Game({ seed: 5 }); let peak = 0;
  for (let t = 0; t < 185; t += 0.05) { g.step(0.05); peak = Math.max(peak, g.sea); }
  assert.ok(peak > 1.1 && peak < 2);
});
test('starfall leaves a valid crater and razes the target', () => {
  const g = new Game({ seed: 7 }), p = g.world.starts[1]; g.faith[0] = 600;
  assert.equal(g.cast(0, 'star', p.x + 0.5, p.z + 0.5), 'ok');
  for (let i = 0; i < 40; i++) g.step(0.05);
  assert.ok(slopeOk(g.world)); assert.ok(!g.settlementAt(p.x, p.z));
});
test('a stronger rival beats an idle player', () => {
  const g = new Game({ seed: 11 }), a = new Rival(g, 1, 0.8);
  for (let i = 0; i < 20 * 1800 && g.winner === null; i++) { g.step(0.05); a.step(0.05); }
  assert.equal(g.winner, 1);
});
