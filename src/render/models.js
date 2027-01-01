import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from './glsl.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
/** One tinted primitive: geometry, colour, position, scale, rotation, glow. */
function part(geo, color, [x, y, z], s = 1, [rx, ry, rz] = [0, 0, 0], glow = 0) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv'); S.set(...(Array.isArray(s) ? s : [s, s, s]));
  g.applyMatrix4(M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S)); g.computeVertexNormals();
  const n = g.attributes.position.count, c = new THREE.Color(color), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
  return g;
}
const cyl = (a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n);
const cone = (r, h, n = 8) => new THREE.ConeGeometry(r, h, n);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const ball = (r, d = 0) => new THREE.IcosahedronGeometry(r, d);
const join = a => { const g = mergeGeometries(a); g.computeBoundingSphere(); return g; };

export const solid = (opt = {}) => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, flatShading: true }), {
  vHead: `attribute float glow; varying float vG; uniform float uTime;`,
  vertex: { begin_vertex: `@@\nvG=glow;` + (opt.sway ? `
    #ifdef USE_INSTANCING
    float ph=instanceMatrix[3].x*.7+instanceMatrix[3].z*.5;
    transformed.x+=sin(uTime*1.3+ph)*.05*transformed.y*transformed.y; transformed.z+=cos(uTime*1.1+ph)*.035*transformed.y*transformed.y;
    #endif` : '') },
  fHead: `varying float vG; uniform float uNight;`,
  fragment: { emissivemap_fragment: `@@\ntotalEmissiveRadiance+=diffuseColor.rgb*vG*mix(.45,2.6,uNight);` },
});

// ---- Lanternkin: round drum houses, shell-blue roofs, lamps everywhere ----
const L = { wall: '#dccdb0', wall2: '#c4b08c', roof: '#1f7f8c', roof2: '#2c9a94', wood: '#6a4730', lamp: '#ffb04a', cloth: '#e9dcc0' };
function drum(x, z, r, h, roof = L.roof) {
  const out = [part(cyl(r * 0.94, r, h, 10), L.wall, [x, h / 2, z]), part(cyl(r * 1.02, r * 1.05, h * 0.16, 10), L.wall2, [x, h * 0.08, z]),
    part(cone(r * 1.32, r * 0.62, 10), roof, [x, h + r * 0.28, z]), part(cone(r * 0.8, r * 0.85, 10), L.roof2, [x, h + r * 0.72, z]),
    part(ball(r * 0.13, 1), L.lamp, [x, h + r * 1.22, z], 1, undefined, 1)];
  for (let k = 0; k < 3; k++) { const a = k * 2.1 + x * 5 + 0.5; out.push(part(box(r * 0.3, h * 0.34, r * 0.1), L.lamp, [x + Math.sin(a) * r * 0.95, h * 0.55, z + Math.cos(a) * r * 0.95], 1, [0, a, 0], 1)); }
  return out;
}
const post = (x, z, h = 0.34) => [part(cyl(0.012, 0.016, h, 5), L.wood, [x, h / 2, z]), part(ball(0.04, 1), L.lamp, [x, h, z], 1, undefined, 1.3)];
const lantern = [
  () => [part(cone(0.27, 0.36, 6), L.cloth, [0, 0.18, 0]), part(cone(0.15, 0.2, 6), L.roof, [0, 0.3, 0]), part(box(0.1, 0.16, 0.03), L.lamp, [0, 0.08, 0.23], 1, [-0.5, 0, 0], 1), ...post(0.3, 0.2)],
  () => [...drum(0, 0, 0.3, 0.3), ...post(0.42, 0.28), part(box(0.2, 0.1, 0.13), L.wood, [-0.42, 0.05, 0.2], 1, [0, 0.5, 0])],
  () => [...drum(-0.2, -0.16, 0.32, 0.36), ...drum(0.38, 0.1, 0.24, 0.26, L.roof2), ...drum(-0.18, 0.46, 0.2, 0.22), ...post(0.2, 0.52)],
  () => [...drum(0, 0, 0.44, 0.58), ...drum(0.6, 0.28, 0.25, 0.3, L.roof2), ...drum(-0.55, 0.38, 0.25, 0.28), ...drum(-0.3, -0.62, 0.22, 0.26, L.roof2), part(cyl(0.9, 0.95, 0.07, 14), L.wall2, [0, 0.035, 0]), ...post(0.3, 0.78), ...post(0.75, -0.4)],
  () => {
    const o = [part(cyl(1.05, 1.12, 0.12, 16), L.wall2, [0, 0.06, 0]), part(cyl(0.34, 0.5, 0.7, 12), L.wall, [0, 0.45, 0]), part(cyl(0.27, 0.34, 0.6, 12), L.roof, [0, 1.1, 0]),
      part(cyl(0.22, 0.27, 0.6, 12), L.wall, [0, 1.7, 0]), part(cyl(0.34, 0.24, 0.1, 12), L.wood, [0, 2.04, 0]), part(cyl(0.17, 0.17, 0.26, 10), L.lamp, [0, 2.22, 0], 1, undefined, 2.4),
      part(cone(0.33, 0.32, 12), L.roof2, [0, 2.5, 0]), part(ball(0.05, 1), L.lamp, [0, 2.7, 0], 1, undefined, 1.5)];
    for (let k = 0; k < 5; k++) { const a = k * 1.257 + 0.3; o.push(...drum(Math.sin(a) * 0.78, Math.cos(a) * 0.78, 0.22 + (k % 2) * 0.05, 0.28 + (k % 3) * 0.05, k % 2 ? L.roof : L.roof2).map(g => g.translate(0, 0.1, 0))); }
    for (let k = 0; k < 6; k++) o.push(part(box(0.06, 0.1, 0.03), L.lamp, [Math.sin(k) * 0.36, 0.5 + k * 0.22, Math.cos(k) * 0.36], [1, 1, 1 - k * 0.1], [0, k, 0], 1));
    return o;
  },
];
// ---- Thornkin: leaning briar spires with lit seams ----
const T = { bark: '#4d3b4e', dark: '#33283a', bone: '#b9a7a0', thorn: '#a8325a', lit: '#ff4d86' };
function spire(x, z, r, h, lean = 0.12, turn = 0) {
  const lx = Math.sin(turn) * lean, lz = Math.cos(turn) * lean;
  const o = [part(cyl(r * 0.72, r, h * 0.5, 5), T.bark, [x, h * 0.25, z], 1, [lz * 0.4, turn, -lx * 0.4]), part(cone(r * 0.86, h * 0.72, 5), T.thorn, [x + lx * h * 0.35, h * 0.78, z + lz * h * 0.35], 1, [lz, turn + 0.6, -lx]),
    part(ball(r * 0.18), T.lit, [x + lx * h * 0.85, h * 1.15, z + lz * h * 0.85], 1, undefined, 1.2)];
  for (let k = 0; k < 3; k++) { const a = turn + k * 2.09; o.push(part(cone(r * 0.16, r * 0.9, 4), T.bone, [x + Math.sin(a) * r, h * 0.42, z + Math.cos(a) * r], 1, [Math.cos(a) * 1.05, 0, -Math.sin(a) * 1.05]), part(box(r * 0.16, h * 0.26, r * 0.1), T.lit, [x + Math.sin(a + 1) * r * 0.78, h * 0.25, z + Math.cos(a + 1) * r * 0.78], 1, [0, a + 1, 0], 1)); }
  return o;
}
const thorn = [
  () => [part(ball(0.27), T.bark, [0, 0.08, 0], [1, 0.8, 1]), part(box(0.13, 0.12, 0.05), T.lit, [0, 0.1, 0.24], 1, undefined, 1), ...[0, 1, 2].map(k => part(cone(0.05, 0.3, 4), T.bone, [Math.sin(k * 2.1) * 0.16, 0.3, Math.cos(k * 2.1) * 0.16], 1, [Math.cos(k * 2.1) * 0.5, 0, -Math.sin(k * 2.1) * 0.5]))],
  () => [...spire(0, 0, 0.28, 0.5)],
  () => [...spire(-0.2, -0.1, 0.3, 0.64, 0.16, 1), ...spire(0.36, 0.14, 0.22, 0.44, 0.2, 2.6), ...spire(-0.1, 0.46, 0.18, 0.36, 0.2, 5)],
  () => [part(cyl(0.88, 1, 0.08, 7), T.dark, [0, 0.04, 0]), ...spire(0, 0, 0.4, 1.0, 0.08, 1), ...spire(0.58, 0.26, 0.23, 0.52, 0.25, 1.2), ...spire(-0.5, 0.42, 0.23, 0.5, 0.25, 5.3), ...spire(-0.16, -0.62, 0.22, 0.46, 0.25, 3.3)],
  () => { const o = [part(cyl(1.02, 1.14, 0.13, 7), T.dark, [0, 0.065, 0]), ...spire(0, 0, 0.5, 1.9, 0.05, 0.5), part(ball(0.2), T.lit, [0.03, 2.4, 0.06], [0.7, 1.5, 0.7], undefined, 2)];
    for (let k = 0; k < 6; k++) { const a = k * 1.047; o.push(...spire(Math.sin(a) * 0.76, Math.cos(a) * 0.76, 0.2, 0.55 + (k % 3) * 0.14, 0.3, a)); } return o; },
];
export const houses = [lantern.map(f => join(f())), thorn.map(f => join(f()))];

export const folk = [
  join([part(cone(0.1, 0.27, 7), '#2b8f95', [0, 0.14, 0]), part(cyl(0.07, 0.085, 0.05, 7), '#e9dcc0', [0, 0.23, 0]), part(ball(0.06, 1), '#d9a578', [0, 0.3, 0]), part(cone(0.07, 0.09, 7), '#1c5f6a', [0, 0.36, -0.01], 1, [-0.2, 0, 0]),
    part(cyl(0.008, 0.008, 0.42, 4), L.wood, [0.12, 0.21, 0.04]), part(ball(0.042, 1), L.lamp, [0.12, 0.43, 0.04], 1, undefined, 2)]),
  join([part(cone(0.11, 0.25, 5), '#6c2646', [0, 0.13, 0]), part(ball(0.065), '#a894a0', [0, 0.29, 0]), ...[-1, 1].map(s => part(cone(0.02, 0.13, 4), T.bone, [s * 0.05, 0.38, 0], 1, [0, 0, -s * 0.5])),
    part(cyl(0.008, 0.012, 0.44, 4), T.dark, [0.12, 0.22, 0.04], 1, [0.1, 0, 0]), part(cone(0.035, 0.13, 4), T.lit, [0.12, 0.48, 0.06], 1, undefined, 1.6)]),
];
const wood = (d) => [
  join([part(cyl(0.035, 0.055, 0.3, 5), '#5b4030', [0, 0.15, 0]), part(cone(0.3, 0.5, 7), '#2f5b3a', [0, 0.46, 0]), part(cone(0.23, 0.44, 7), '#386b41', [0, 0.72, 0], 1, [0, 0.5, 0]), part(cone(0.15, 0.36, 7), '#457c49', [0, 0.98, 0])]),
  join([part(cyl(0.035, 0.06, 0.42, 5), '#6b4c35', [0, 0.2, 0], 1, [0.06, 0, 0.05]), part(ball(0.27, 1), '#56803a', [0, 0.6, 0], [1, 0.85, 1]), part(ball(0.19, d), '#668f3f', [0.18, 0.5, 0.08]), part(ball(0.18, d), '#4a7436', [-0.16, 0.52, -0.08]), part(ball(0.16, d), '#7ba04a', [0.02, 0.8, 0.03])]),
  join([part(ball(0.2), '#857a70', [0, 0.06, 0], [1, 0.75, 0.85], [0.3, 0.4, 0]), part(ball(0.12), '#948a7e', [0.2, 0.03, 0.1], 1, [0.5, 0, 0.2])]),
];
export const trees = wood(1), treesLite = wood(0);

/** The Colossus: a walking sea-stack, barnacled and seamed with its maker's light. */
export function makeColossus(f) {
  const mat = solid(), lit = f ? T.lit : L.lamp, st = f ? '#5b4a5c' : '#8a8578', st2 = f ? '#463849' : '#6f6c63', moss = f ? T.thorn : '#4f7d55';
  const g = new THREE.Group(), add = (parts, x, y, z) => { const m = new THREE.Mesh(join(parts), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  const body = add([part(ball(0.5), st, [0, 0, 0], [1.05, 1.1, 0.8]), part(ball(0.34), st2, [0, 0.42, -0.05], [1.5, 0.7, 1]), part(ball(0.36), moss, [0, 0.58, -0.1], [1.25, 0.35, 0.9]), part(ball(0.2), lit, [0, 0.05, 0.33], [0.8, 1.2, 0.6], undefined, 2),
    part(ball(0.2), st, [0, 0.66, 0.22], [1, 0.8, 1]), part(box(0.2, 0.045, 0.05), lit, [0, 0.67, 0.4], 1, undefined, 2.4)], 0, 1.15, 0);
  const limb = (x, y, l, w) => add([part(ball(w), st2, [0, -0.05, 0]), part(cyl(w * 0.7, w * 0.9, l, 6), st, [0, -l * 0.5, 0]), part(ball(w * 1.25), st2, [0, -l, 0.04], [1, 0.75, 1.15])], x, y, 0);
  const parts = { body, la: limb(-0.66, 1.5, 0.85, 0.17), ra: limb(0.66, 1.5, 0.85, 0.17), ll: limb(-0.27, 0.78, 0.62, 0.2), rl: limb(0.27, 0.78, 0.62, 0.2) };
  g.userData = parts; return g;
}
