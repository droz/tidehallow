import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { U, N, LH } from './glsl.js';
import { Terrain } from './terrain.js';
import { makeWater, makeSky, Daylight } from './water.js';
import { houses, folk, trees, solid, makeColossus } from './models.js';
import { Particles, makeBeacon, makeBeams, makeWhirl, makeStar } from './fx.js';
import { surface, ci, clamp } from '../sim/world.js';

const BIOMES = [
  { a: '#55843a', b: '#99a845', rock: '#7d7268', sand: '#dcc48e', snow: 6.2, trees: ['#ffffff', '#ffffff'] },
  { a: '#8a7a34', b: '#c08a3a', rock: '#73655f', sand: '#d8b787', snow: 7.2, trees: ['#d8d0a0', '#ff9a4a'] },
  { a: '#4d7a6a', b: '#8fae92', rock: '#68707c', sand: '#c9c4b0', snow: 3.4, trees: ['#b8e0ea', '#a8d0c0'] },
  { a: '#6c8d2e', b: '#c2bd52', rock: '#a0664a', sand: '#ecc690', snow: 9.5, trees: ['#d8ffb0', '#e8ff9a'] },
];
const D = new THREE.Object3D(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0), HOUSES = 220, FOLK = 260, TREES = 1100;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Stage {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.02;
    const s = this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(38, 1, 0.5, 700);
    this.view = { x: N / 2, z: N / 2, yaw: 0.7, pitch: 0.82, dist: 46 }; this.goal = { ...this.view }; this.eyeY = 1; this.shake = 0;
    makeSky(s); this.terrain = new Terrain(s); this.water = makeWater(s); this.light = new Daylight(s); this.fx = new Particles(s);
    const inst = (g, m, n) => { const o = new THREE.InstancedMesh(g, m, n); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.count = 0; s.add(o); return o; };
    const mat = solid();
    this.houses = houses.map(l => l.map(g => inst(g, mat, HOUSES)));
    this.folk = folk.map(g => inst(g, mat, FOLK));
    this.treeMat = solid({ sway: true }); this.trees = trees.map((g, k) => inst(g, k === 2 ? mat : this.treeMat, TREES));
    this.beams = makeBeams(HOUSES); s.add(this.beams);
    this.beacons = [makeBeacon('#ffb04a'), makeBeacon('#ff3d7c')]; s.add(...this.beacons);
    this.props = new Map(); this.looks = new Map();
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.comp = new EffectComposer(r, rt); this.comp.addPass(new RenderPass(s, this.cam));
    this.comp.addPass(this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.55, 1.0)); this.comp.addPass(new OutputPass());
    this.comp.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vU; void main(){ vec3 c=texture2D(tDiffuse,vU).rgb; float l=dot(c,vec3(.3,.59,.11));
        c=mix(vec3(l),c,1.12); c=mix(c,c*c*(3.-2.*c),.22); c+=mix(vec3(-.006,.004,.014),vec3(.014,.005,-.01),l); vec2 q=vU-.5; c*=1.-dot(q,q)*.5;
        c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5)-.5)/255.; gl_FragColor=vec4(c,1.); }` }));
    r.shadowMap.autoUpdate = false; this.q = 2; this.ft = 0; this.fn = 0; this.tick = 0;
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth || 1, h = innerHeight || 1, pr = Math.min(devicePixelRatio, [0.7, 1, 1.35, 1.75][this.q]);
    this.terrain.grass.geometry.instanceCount = [9000, 18000, 30000, 42000][this.q]; const ms = this.q > 1 ? 4 : this.q ? 2 : 0;
    for (const t of [this.comp.renderTarget1, this.comp.renderTarget2]) if (t.samples !== ms) { t.samples = ms; t.dispose(); }
    this.r.setPixelRatio(pr); this.r.setSize(w, h); this.comp.setPixelRatio(pr); this.comp.setSize(w, h);
    this.cam.aspect = w / h; this.cam.fov = w < h ? 52 : 38; this.cam.updateProjectionMatrix(); this.px = h * pr / (2 * Math.tan(this.cam.fov * Math.PI / 360));
  }
  load(game, level = 0) {
    this.game = game; const b = this.biome = BIOMES[level % BIOMES.length];
    U.uGrassA.value.set(b.a); U.uGrassB.value.set(b.b); U.uRock.value.set(b.rock); U.uSand.value.set(b.sand); U.uSnow.value = b.snow;
    this.terrain.reset(game); this.land = -1; this.looks.clear();
    for (const o of this.props.values()) this.scene.remove(o); this.props.clear();
    this.plant(level);
  }
  plant() {
    const g = this.game, W = g.world, L = [[], [], []], tint = this.biome.trees.map(c => new THREE.Color(c));
    for (let t = 0; t < 9000 && L[0].length + L[1].length < 850; t++) {
      const x = 3 + Math.random() * (N - 6), z = 3 + Math.random() * (N - 6), lv = surface(W.h, x, z) / LH;
      const grove = Math.sin(x * 0.42 + g.seed) * Math.cos(z * 0.37 - g.seed * 2) + Math.sin(x * 0.17 + z * 0.23);
      if (lv < 1.5 || grove < 0.25 || Math.random() > grove) continue;
      L[lv > 3 + Math.random() * 1.5 ? 0 : 1].push({ x, z });
    }
    for (let t = 0; t < 900 && L[2].length < 170; t++) { const x = 3 + Math.random() * (N - 6), z = 3 + Math.random() * (N - 6), lv = surface(W.h, x, z) / LH; if (lv > 0.2) L[2].push({ x, z }); }
    this.wood = L;
    L.forEach((l, k) => { this.trees[k].count = l.length; l.forEach((t, i) => { t.s = (k === 2 ? 0.5 + Math.random() * 1.1 : 0.75 + Math.random() * 0.6); t.r = Math.random() * 6.28; t.v = 1;
      const c = (k < 2 ? tint[k].clone() : new THREE.Color(1, 1, 1)).multiplyScalar(0.8 + Math.random() * 0.4); this.trees[k].setColorAt(i, c); }); if (this.trees[k].instanceColor) this.trees[k].instanceColor.needsUpdate = true; });
    this.replant = true;
  }
  /** Step quality up or down to hold a smooth frame rate. */
  govern(dt) {
    if (dt > 0.099 || document.hidden) return;
    this.ft += dt; if (++this.fn < 50) return;
    const ms = this.ft / this.fn * 1000; this.ft = this.fn = 0; this.ms = ms;
    if (ms > 26 && this.q > 0) { this.q--; this.cool = 1e9; this.resize(); } else if (ms < 18 && this.q < 3 && !this.cool) { this.q++; this.resize(); }
  }
  y(x, z) { return surface(this.terrain.rh, x, z); }

  // ---------- camera ----------
  moveCamera(dt) {
    const v = this.view, g = this.goal; g.x = clamp(g.x, 2, N - 2); g.z = clamp(g.z, 2, N - 2); g.pitch = clamp(g.pitch, 0.3, 1.45); g.dist = clamp(g.dist, 10, 82);
    const k = 1 - Math.exp(-dt * 9); for (const n in g) v[n] += (g[n] - v[n]) * k;
    this.eyeY += (Math.max(0.3, this.y(v.x, v.z)) - this.eyeY) * (1 - Math.exp(-dt * 3));
    const c = Math.cos(v.pitch) * v.dist, t = performance.now() / 1000, q = this.shake = still ? 0 : this.shake * Math.exp(-dt * 3.2);
    this.cam.position.set(v.x + Math.sin(v.yaw) * c + Math.sin(t * 61) * q, this.eyeY + Math.sin(v.pitch) * v.dist + Math.sin(t * 73) * q, v.z + Math.cos(v.yaw) * c);
    this.cam.position.y = Math.max(this.cam.position.y, this.y(this.cam.position.x, this.cam.position.z) + 1.5);
    this.cam.lookAt(v.x, this.eyeY, v.z); this.cam.updateMatrixWorld();
  }
  /** March a screen ray onto whichever is higher, land or sea. */
  pick(sx, sy) {
    const d = new THREE.Vector3(sx / innerWidth * 2 - 1, 1 - sy / innerHeight * 2, 0.5).unproject(this.cam).sub(this.cam.position).normalize(), o = this.cam.position;
    if (d.y > -0.02) return null;
    const top = this.game.sea * LH, f = t => { const x = o.x + d.x * t, z = o.z + d.z * t; return o.y + d.y * t - Math.max(top, this.y(x, z)); };
    let a = Math.max(0, (6 - o.y) / d.y), b = a; for (let i = 0; i < 500; i++) { b = a + 0.25; if (f(b) < 0) break; a = b; }
    for (let i = 0; i < 9; i++) { const m = (a + b) / 2; f(m) < 0 ? b = m : a = m; }
    const x = o.x + d.x * b, z = o.z + d.z * b; return x > 0 && z > 0 && x < N && z < N ? { x, z } : null;
  }
  pan(dx, dz) { const c = Math.cos(this.goal.yaw), s = Math.sin(this.goal.yaw); this.goal.x += dx * c + dz * s; this.goal.z += -dx * s + dz * c; }

  // ---------- reactions ----------
  react(e) {
    const fx = this.fx, x = e.x, z = e.z, y = x === undefined ? 0 : Math.max(this.y(x, z), this.game.sea * LH), smoke = { add: 0, r: 0.42, gr: 0.38, b: 0.34 };
    const hue = e.f ? { r: 2.4, gr: 0.5, b: 1.1 } : { r: 2.4, gr: 1.35, b: 0.45 };
    if (e.type === 'sculpt') { if (e.f === 0) fx.burst(7, x, y, z, { ...smoke, r: 0.55, gr: 0.45, b: 0.3, a: 0.5, life: 0.7, size: 0.1, grow: 0.35, speed: 0.9, up: 0.9, drag: 2, spread: 0.3 }); }
    else if (e.type === 'found' || e.type === 'grow') fx.burst(14, x, y + 0.2, z, { ...hue, life: 1, size: 0.07, speed: 0.9, up: 1.5, drag: 1.5, spread: 0.3 });
    else if (e.type === 'clash') fx.burst(5, x, y + 0.3, z, { r: 3, gr: 2.2, b: 1, life: 0.35, size: 0.05, speed: 2, up: 1.5, g: 5 });
    else if (e.type === 'fall') fx.burst(4, x, y + 0.25, z, { ...hue, life: 1.3, size: 0.07, speed: 0.15, up: 0.8 });
    else if (e.type === 'raze' || e.type === 'smash' || e.type === 'crumble') { fx.burst(22, x, y + 0.2, z, { ...smoke, a: 0.65, life: 1.7, size: 0.25, grow: 0.9, speed: 1.4, up: 1.1, drag: 1.8, spread: 0.5 }); this.shake += e.type === 'raze' ? 0 : 0.1; }
    else if (e.type === 'capture') fx.burst(34, x, y + 0.3, z, { ...hue, life: 1.5, size: 0.09, speed: 1.5, up: 2.6, drag: 1.2, spread: 0.5 });
    else if (e.type === 'cast' && e.name === 'bloom') fx.burst(150, x, y + 0.2, z, { r: 1.5, gr: 1.9, b: 0.6, life: 2.8, size: 0.07, speed: 0.5, up: 0.9, spread: 5 });
    else if (e.type === 'impact') {
      this.shake += 0.55; this.flash = 1;
      fx.burst(110, x, y + 0.3, z, { r: 6, gr: 2.3, b: 0.5, life: 1.2, size: 0.2, speed: 6, up: 7, g: 9, spread: 0.6 });
      fx.burst(80, x, y + 0.3, z, { add: 0, r: 0.14, gr: 0.11, b: 0.1, a: 0.85, life: 3.6, size: 0.7, grow: 2.6, speed: 3.2, up: 2.6, drag: 1.5, spread: 1.4 });
    }
  }

  // ---------- frame ----------
  frame(dt, simDt) {
    const g = this.game, t = U.uTime.value += dt; U.uSea.value = g.sea * LH;
    this.light.update(g.time); this.bloom.strength = 0.3 + U.uNight.value * 0.35 + (this.flash = (this.flash || 0) * Math.exp(-dt * 4)) * 0.8;
    this.cellT = (this.cellT || 0) - dt;
    if (this.land !== g.landVersion || this.cellT <= 0) { if (this.land !== g.landVersion) this.replant = true; this.land = g.landVersion; this.terrain.paint(g); this.cellT = 0.5; }
    if (this.terrain.update(g, dt)) this.replant = true;
    this.moveCamera(dt); this.drawTrees(dt); this.drawHouses(dt, t); this.drawFolk(simDt, t); this.drawProps(dt, t);
    this.govern(dt); if (this.terrain.dirty) { this.terrain.baker.run(this.r); this.terrain.dirty = false; }
    this.r.shadowMap.needsUpdate = this.tick++ % (this.q > 1 ? 2 : 3) === 0;
    this.fx.update(dt, this.px); this.comp.render(dt);
  }
  drawTrees(dt) {
    if (!this.replant) return; let busy = false;
    this.wood.forEach((l, k) => { const m = this.trees[k]; l.forEach((w, i) => {
      const y = this.y(w.x, w.z), c = ci(w.x | 0, w.z | 0), g = this.game;
      const want = k === 2 ? (g.owner[c] ? 0 : 1) : (g.owner[c] || g.scorch[c] > 0.3 || y < 1.15 * LH) ? 0 : 1;
      if (w.v !== want) { w.v += Math.sign(want - w.v) * Math.min(Math.abs(want - w.v), dt * (want ? 0.15 : 2)); busy = true; }
      D.position.set(w.x, y - 0.03, w.z); D.rotation.set(0, w.r, 0); D.scale.setScalar(Math.max(0.0001, w.s * w.v)); D.updateMatrix(); m.setMatrixAt(i, D.matrix);
    }); m.instanceMatrix.needsUpdate = true; });
    this.replant = busy;
  }
  drawHouses(dt, t) {
    const n = this.houses.map(l => l.map(() => 0)), seen = new Set(); let beams = 0;
    for (const s of this.game.settlements) {
      seen.add(s.id); let k = this.looks.get(s.id);
      if (!k) this.looks.set(s.id, k = { s: 0, v: 0, tier: s.tier, f: s.f, r: (s.id * 2.399) % 6.28 });
      if (k.tier !== s.tier || k.f !== s.f) { k.tier = s.tier; k.f = s.f; k.s = 0.55; k.v = 0; }
      const e = Math.min(dt, 0.033); k.v += ((1 - k.s) * 130 - k.v * 13) * e; k.s += k.v * e;
      const x = s.x + 0.5, z = s.z + 0.5, y = this.y(x, z), j = s.hit > 0 ? Math.sin(t * 50 + s.id) * 0.025 : 0;
      D.position.set(x + j, y - 0.02, z); D.rotation.set(0, k.r, 0); D.scale.set(1, Math.max(0.01, k.s), 1).multiplyScalar(1.05 * Math.min(1, 0.4 + k.s * 0.6)); D.updateMatrix();
      const i = n[s.f][s.tier]; if (i < HOUSES) { this.houses[s.f][s.tier].setMatrixAt(i, D.matrix); n[s.f][s.tier]++; }
      if (s.tier === 4 && s.f === 0) { D.position.y = y + 2.32; D.rotation.y = t * 0.5 + s.id; D.scale.setScalar(1); D.updateMatrix(); this.beams.setMatrixAt(beams++, D.matrix); }
      if (Math.random() < dt * (s.hit > 0 ? 9 : 0.5)) this.fx.add({ x: x + (Math.random() - 0.5) * 0.4, y: y + 0.6 + s.tier * 0.1, z, vx: 0.14, vy: 0.45, vz: 0.05, life: 2.6, size: 0.1, grow: 0.45, add: 0, r: s.hit > 0 ? 0.15 : 0.6, gr: s.hit > 0 ? 0.12 : 0.6, b: s.hit > 0 ? 0.1 : 0.62, a: s.hit > 0 ? 0.6 : 0.22 });
      if (s.fertile && Math.random() < dt * 3) this.fx.add({ x: x + (Math.random() - 0.5) * 3, y: y + 0.1, z: z + (Math.random() - 0.5) * 3, vy: 0.4, life: 1.6, size: 0.06, r: 1.4, gr: 1.9, b: 0.6 });
    }
    for (const id of this.looks.keys()) if (!seen.has(id)) this.looks.delete(id);
    this.houses.forEach((l, f) => l.forEach((m, k) => { m.count = n[f][k]; m.instanceMatrix.needsUpdate = true; }));
    this.beams.count = beams; this.beams.instanceMatrix.needsUpdate = true;
  }
  drawFolk(dt, t) {
    const n = [0, 0];
    for (const w of this.game.walkers) {
      const i = n[w.f]; if (i >= FOLK) continue; n[w.f]++;
      let y = this.y(w.x, w.z), spin = w.dir; w.vd = (w.vd ?? w.dir) + Math.atan2(Math.sin(w.dir - (w.vd ?? w.dir)), Math.cos(w.dir - (w.vd ?? w.dir))) * Math.min(1, dt * 9 + 0.02);
      const ph = t * 9 + w.id, s = 1.15 * (0.85 + Math.min(1.1, Math.sqrt(w.str) * 0.085));
      if (w.fly > 0) { y += Math.sin(w.fly / w.flyT * Math.PI) * 3.2; spin = t * 12; D.rotation.set(t * 7, spin, 0); }
      else D.rotation.set(w.fight > 0 ? Math.max(0, Math.sin(ph * 1.6)) * 0.5 : 0, w.vd, w.moving ? Math.sin(ph) * 0.1 : 0);
      y = Math.max(y, this.game.sea * LH - 0.18);
      D.position.set(w.x, y + (w.moving ? Math.abs(Math.sin(ph)) * 0.045 : 0), w.z); D.scale.setScalar(s); D.updateMatrix(); this.folk[w.f].setMatrixAt(i, D.matrix);
    }
    this.folk.forEach((m, f) => { m.count = n[f]; m.instanceMatrix.needsUpdate = true; });
  }
  prop(key, make) { let o = this.props.get(key); if (!o) { o = make(); this.props.set(key, o); this.scene.add(o); } o.userData.keep = true; return o; }
  drawProps(dt, t) {
    const g = this.game, fx = this.fx;
    for (const o of this.props.values()) o.userData.keep = false;
    for (const k of g.colossi) {
      const o = this.prop('c' + k.id, () => makeColossus(k.f)), L = o.userData, st = Math.sin(k.step * 4.2), sm = k.smash > 0.9 ? (1.5 - k.smash) / 0.6 : k.smash / 0.9;
      const ease = k.rise * k.rise * (3 - 2 * k.rise);
      o.position.set(k.x, Math.max(this.y(k.x, k.z), g.sea * LH - 1.1) - (1 - ease) * 2.6 + Math.abs(st) * 0.06, k.z); o.rotation.y = k.dir; o.rotation.z = st * 0.05;
      L.ll.rotation.x = st * 0.6; L.rl.rotation.x = -st * 0.6; const lift = k.smash > 0 ? -2.6 * sm : 0; L.la.rotation.x = lift || -st * 0.5; L.ra.rotation.x = lift || st * 0.5;
      if (k.rise < 1) { fx.burst(2, k.x, this.y(k.x, k.z), k.z, { add: 0, r: 0.4, gr: 0.34, b: 0.28, a: 0.6, life: 1.2, size: 0.3, grow: 0.6, speed: 1.2, up: 1, spread: 0.7 }); this.shake = Math.max(this.shake, 0.06); }
    }
    for (const v of g.whirls) {
      const o = this.prop('w' + v.id, makeWhirl), a = Math.min(1, v.t, (v.life - v.t) / 1.5), y = Math.max(this.y(v.x, v.z), g.sea * LH);
      o.position.set(v.x, y, v.z); o.children.forEach(c => { c.material.uniforms.uA.value = Math.max(0, a); });
      for (let k = 0; k < 2; k++) { const q = Math.random() * 6.28; fx.add({ x: v.x + Math.cos(q) * 0.9, y: y + 0.1, z: v.z + Math.sin(q) * 0.9, vx: -Math.sin(q) * 2.6, vz: Math.cos(q) * 2.6, vy: 1.8 + Math.random() * 2, life: 1.2, size: 0.12, grow: 0.5, add: 0, r: 0.5, gr: 0.44, b: 0.36, a: 0.5 }); }
    }
    g.stars.forEach((s, i) => {
      const o = this.prop('s' + i, makeStar), q = s.t / 1.5, e = q * q, y = this.y(s.x, s.z);
      o.position.set(s.x - 17 * (1 - e), y + 30 * (1 - e), s.z - 11 * (1 - e));
      for (let k = 0; k < 4; k++) fx.add({ x: o.position.x + (Math.random() - 0.5) * 0.5, y: o.position.y + (Math.random() - 0.5) * 0.5, z: o.position.z + (Math.random() - 0.5) * 0.5, vy: 0.4, life: 0.9, size: 0.6, grow: -0.4, r: 4, gr: 1.7, b: 0.5, a: 0.6 });
    });
    for (const [k, o] of this.props) if (!o.userData.keep) { this.scene.remove(o); this.props.delete(k); o.traverse(m => { m.geometry?.dispose(); m.material?.dispose(); }); }
    this.beacons.forEach((b, f) => { const p = g.beacon[f]; b.visible = !!p && g.stance[f] === 'gather'; if (p) b.position.set(p.x, Math.max(this.y(p.x, p.z), g.sea * LH), p.z); });
  }
  cursor(p, radius, ok, on = 1) { U.uCursor.value.set(p ? p.x : 0, p ? p.z : 0, radius, p ? on : 0); U.uCursorCol.value.set(ok ? '#ffd27a' : '#ff3b30'); }
  reach(v) { U.uReach.value = v; }
}
