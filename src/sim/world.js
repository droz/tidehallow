// Heightfield world: integer levels on a vertex grid, neighbours never differ by more than one.
export const N = 64;           // cells per side
export const V = N + 1;        // vertices per side
export const LH = 0.55;        // world units per level
export const MIN = -2, MAX = 9;
export const SEA = 0.5;        // resting sea level, in levels

export const vi = (x, z) => z * V + x;
export const ci = (x, z) => z * N + x;
export const inCell = (x, z) => x >= 0 && z >= 0 && x < N && z < N;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(rand) {
  const T = Float32Array.from({ length: 4096 }, rand);
  const at = (x, y) => T[((x & 63) + (y & 63) * 64) & 4095];
  const n = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  return (x, y) => n(x, y) * 0.55 + n(x * 2.1 + 9, y * 2.1 + 4) * 0.3 + n(x * 4.3 + 21, y * 4.3 + 7) * 0.15;
}

export class World {
  constructor(seed) {
    this.h = new Int8Array(V * V).fill(MIN);
    this.version = 0;
    this.rand = rng(seed);
    this.generate();
  }

  generate() {
    const r = this.rand, noise = makeNoise(r);
    const ang = Math.PI * 0.25 + (r() - 0.5) * 0.7;
    const d = 17.5, c = N / 2;
    const s = [0, 1].map(k => {
      const sg = k ? -1 : 1;
      return { x: Math.round(c - sg * Math.cos(ang) * d), z: Math.round(c + sg * Math.sin(ang) * d) };
    });
    this.starts = s;
    const islets = Array.from({ length: 4 }, () => ({ x: 9 + r() * 46, z: 9 + r() * 46, r: 4 + r() * 6 }));
    const ox = r() * 40, oz = r() * 40;
    for (let z = 0; z < V; z++) for (let x = 0; x < V; x++) {
      let m = 0;
      for (const p of s) m = Math.max(m, 1.15 - Math.hypot(x - p.x, z - p.z) / 17);
      for (const p of islets) m = Math.max(m, 0.75 - Math.hypot(x - p.x, z - p.z) / (p.r * 2));
      const n = noise(ox + x * 0.11, oz + z * 0.11);
      const edge = Math.min(x, z, N - x, N - z);
      let v = (m * 1.15 + (n - 0.5) * 2.1) * 4.3 - 0.9;
      v = Math.min(v, (edge - 2) * 0.8 - 2);
      this.h[vi(x, z)] = clamp(Math.round(v), MIN, 6);
    }
    for (let pass = 0; pass < 12; pass++) for (let z = 0; z < V; z++) for (let x = 0; x < V; x++) {
      const i = vi(x, z);
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const X = x + a, Z = z + b;
        if (X >= 0 && Z >= 0 && X < V && Z < V) this.h[i] = Math.min(this.h[i], this.h[vi(X, Z)] + 1);
      }
    }
    // Starting meadows, two levels up so the first tides cannot reach them.
    for (const p of s) for (let b = -2; b <= 3; b++) for (let a = -2; a <= 3; a++) this.force(p.x + a, p.z + b, 2);
    // A causeway that only the high tide covers.
    const steps = 80;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, bend = Math.sin(t * Math.PI) * (noise(ox + 50, oz) - 0.5) * 22;
      const x = Math.round(s[0].x + (s[1].x - s[0].x) * t + Math.sin(ang) * bend);
      const z = Math.round(s[0].z + (s[1].z - s[0].z) * t + Math.cos(ang) * bend);
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = vi(clamp(x + a, 4, N - 4), clamp(z + b, 4, N - 4));
        if (this.h[i] < 1) this.force(i % V, (i / V) | 0, 1);
      }
    }
    this.version++;
  }

  force(x, z, v) { const p = this.plan(x, z, v); if (p) this.apply(p); }

  /** Work out every vertex that must move to put (x,z) at level v. Null if the world edge would move. */
  plan(x, z, v) {
    if (x < 1 || z < 1 || x >= N || z >= N || v < MIN || v > MAX) return null;
    const h = this.h, i0 = vi(x, z);
    if (h[i0] === v) return null;
    const m = new Map([[i0, v]]), q = [i0];
    let cost = 0;
    for (let k = 0; k < q.length; k++) {
      const i = q[k], ha = m.get(i), ax = i % V, az = (i / V) | 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const X = ax + a, Z = az + b;
        if ((!a && !b) || X < 0 || Z < 0 || X >= V || Z >= V) continue;
        const j = vi(X, Z), hb = m.has(j) ? m.get(j) : h[j];
        const nv = hb > ha + 1 ? ha + 1 : hb < ha - 1 ? ha - 1 : hb;
        if (nv !== hb) {
          if (X === 0 || Z === 0 || X === N || Z === N) return null;
          m.set(j, nv); q.push(j);
        }
      }
    }
    for (const [i, nv] of m) cost += Math.abs(nv - h[i]);
    m.cost = cost;
    return m;
  }

  apply(map) { for (const [i, v] of map) this.h[i] = v; this.version++; }

  flatAt(x, z) {
    const h = this.h, i = vi(x, z), v = h[i];
    return v > SEA && h[i + 1] === v && h[i + V] === v && h[i + V + 1] === v ? v : null;
  }
  avg(x, z) { const h = this.h, i = vi(x, z); return (h[i] + h[i + 1] + h[i + V] + h[i + V + 1]) / 4; }
}

/** Flat-sided surface for the 2.5D view: two triangles a cell (keep in step with facet in render/glsl.js). */
export function facetSurface(h, x, z) {
  const ix = clamp(Math.floor(x), 0, N - 1), iz = clamp(Math.floor(z), 0, N - 1), fx = clamp(x - ix, 0, 1), fz = clamp(z - iz, 0, 1);
  const a = h[vi(ix, iz)], b = h[vi(ix + 1, iz)], c = h[vi(ix, iz + 1)], d = h[vi(ix + 1, iz + 1)];
  if (Math.abs(a - d) <= Math.abs(b - c)) return (fx > fz ? a + (b - a) * fx + (d - b) * fz : a + (d - c) * fx + (c - a) * fz) * LH;
  return (fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz)) * LH;
}

/** Smooth surface shared with the shaders (keep in step with hAt in render/glsl.js). */
export function surface(h, x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const g = (a, b) => h[vi(clamp(ix + a, 0, N), clamp(iz + b, 0, N))];
  const w = f => { const g1 = 1 - f; return [g1 * g1 * g1 / 6, (4 - 6 * f * f + 3 * f * f * f) / 6, (1 + 3 * f + 3 * f * f - 3 * f * f * f) / 6, f * f * f / 6]; };
  const wx = w(fx), wz = w(fz);
  let sp = 0;
  for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) sp += wx[a] * wz[b] * g(a - 1, b - 1);
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const p = g(0, 0) + (g(1, 0) - g(0, 0)) * sx, q = g(0, 1) + (g(1, 1) - g(0, 1)) * sx;
  return (sp * 0.5 + (p + (q - p) * sz) * 0.5) * LH;
}
