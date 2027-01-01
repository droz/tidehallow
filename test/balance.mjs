// node test/balance.mjs <skillA> <skillB> <seed...>
import { Game } from '../src/sim/game.js'; import { Rival } from '../src/sim/ai.js';
const [a, b, ...seeds] = process.argv.slice(2).map(Number);
for (const seed of seeds) {
  const g = new Game({ seed }), A = a >= 0 ? new Rival(g, 0, a) : null, B = new Rival(g, 1, b), log = []; const c = {};
  for (let i = 0; i < 20 * 1500 && g.winner === null; i++) {
    g.step(0.05); A?.step(0.05); B.step(0.05);
    for (const e of g.events) { const k = e.name || e.type; c[k] = (c[k] || 0) + 1; } g.events.length = 0;
    if (i % 3000 === 2999) log.push([0, 1].map(f => `${Math.round(g.population(f))}p/${g.settlements.filter(s => s.f === f).length}s/${Math.round(g.faith[f])}f`).join(' v '));
  }
  console.log(`seed ${seed} ${a}v${b} winner=${g.winner} t=${Math.round(g.time)}\n  ` + log.join('\n  ') + '\n  ' + JSON.stringify(c));
}
