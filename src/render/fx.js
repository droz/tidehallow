import * as THREE from 'three';
import { U, NOISE } from './glsl.js';

const MAX = 3000;
/** Pooled particles, premultiplied so glow and smoke share one draw call. */
export class Particles {
  constructor(scene) {
    this.p = Array.from({ length: MAX }, () => ({ life: 0 })); this.i = 0;
    const g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 4); this.sz = new Float32Array(MAX);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('tint', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('size', new THREE.BufferAttribute(this.sz, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 900 } }, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 tint; attribute float size; uniform float uScale; varying vec4 vC; void main(){ vC=tint; vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=size*uScale/-m.z; }`,
      fragmentShader: `varying vec4 vC; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=smoothstep(1.,.1,d); if(a<=0.) discard; gl_FragColor=vC*a; }`,
    });
    const m = new THREE.Points(g, this.mat); m.frustumCulled = false; m.renderOrder = 5; scene.add(m);
  }
  add(o) { Object.assign(this.p[this.i = (this.i + 1) % MAX], { vx: 0, vy: 0, vz: 0, g: 0, drag: 0, size: 0.2, grow: 0, a: 1, add: 1, r: 1, gr: 1, b: 1 }, o, { max: o.life }); }
  burst(n, x, y, z, o) {
    const s = o.speed || 1;
    for (let k = 0; k < n; k++) { const a = Math.random() * 6.28, e = Math.random(), v = s * (0.4 + Math.random() * 0.6);
      this.add({ ...o, x: x + Math.cos(a) * e * (o.spread || 0), y, z: z + Math.sin(a) * e * (o.spread || 0), vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: (o.up || 0) * (0.4 + Math.random() * 0.8), life: o.life * (0.6 + Math.random() * 0.6) }); }
  }
  update(dt, scale) {
    this.mat.uniforms.uScale.value = scale;
    for (let i = 0; i < MAX; i++) {
      const p = this.p[i]; if (p.life <= 0) { this.sz[i] = 0; continue; }
      p.life -= dt; const t = Math.max(0, p.life / p.max), d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      this.pos.set([p.x, p.y, p.z], i * 3); this.sz[i] = p.size + p.grow * (1 - t);
      const a = p.a * Math.min(1, t * 2.5) * Math.min(1, (1 - t) * 12 + 0.2);
      const l = p.add ? a : a * (1 - 0.82 * U.uNight.value);   // smoke is lit by the sky, sparks are not
      this.col.set([p.r * l, p.gr * l, p.b * l, a * (1 - p.add)], i * 4);
    }
    for (const k in this.geo.attributes) this.geo.attributes[k].needsUpdate = true;
  }
}

const glowMat = (color, frag) => new THREE.ShaderMaterial({
  uniforms: { uNz: U.uNz, uTime: U.uTime, uNight: U.uNight, uCol: { value: new THREE.Color(color) }, uA: { value: 1 } },
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec2 vU; void main(){ vU=uv; vec4 p=vec4(position,1.);
    #ifdef USE_INSTANCING
    p=instanceMatrix*p;
    #endif
    gl_Position=projectionMatrix*modelViewMatrix*p; }`,
  fragmentShader: `uniform float uTime,uNight,uA; uniform vec3 uCol; varying vec2 vU; ${NOISE} void main(){ float a=0.; ${frag} gl_FragColor=vec4(uCol*a*uA,1.); }`,
});
export function makeBeacon(color) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.3, 9, 24, 1, true).translate(0, 4.5, 0), glowMat(color, `a=pow(1.-vU.y,1.8)*(.35+.5*vn(vec2(vU.x*18.,vU.y*5.-uTime*1.4)));`));
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.1, 2.5, 48).rotateX(-Math.PI / 2), glowMat(color, `float d=length(vU-.5)*2.; a=smoothstep(.06,0.,abs(d-fract(uTime*.4)))*(1.-fract(uTime*.4))*1.2+smoothstep(.04,0.,abs(d-.95))*.5;`));
  ring.position.y = 0.12; const g = new THREE.Group(); g.add(m, ring); g.renderOrder = 4; g.visible = false; return g;
}
export function makeBeams(max) {
  const g = new THREE.CylinderGeometry(0.1, 1.0, 9, 16, 1, true).translate(0, -4.5, 0).rotateZ(Math.PI / 2 - 0.08);
  const m = new THREE.InstancedMesh(g, glowMat('#ffc873', `a=pow(vU.y,2.2)*.30*uNight;`), max); m.frustumCulled = false; m.count = 0; m.renderOrder = 4; return m;
}
export function makeWhirl() {
  const pts = []; for (let i = 0; i <= 20; i++) { const t = i / 20; pts.push(new THREE.Vector2(0.14 + t * t * 1.5 + t * 0.25, t * 5.2)); }
  const mk = (s, o) => { const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), new THREE.ShaderMaterial({
    uniforms: { uNz: U.uNz, uTime: U.uTime, uA: { value: 0 }, uHor: U.uHorizon, uSun: U.uSunCol }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `uniform float uTime; varying vec2 vU; void main(){ vU=uv; vec3 p=position; float s=p.y*.16; p.x+=sin(uTime*2.1+p.y*.9)*s; p.z+=cos(uTime*1.7+p.y*.8)*s; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
    fragmentShader: `uniform float uTime,uA; uniform vec3 uHor,uSun; varying vec2 vU; ${NOISE} void main(){ float u=vU.x*6.2831; float n=fbm(vec2(cos(u+uTime*${(5 * s).toFixed(1)}+vU.y*7.),sin(u+uTime*${(5 * s).toFixed(1)}+vU.y*7.))*1.7+vec2(vU.y*6.-uTime*1.5,${o}.)); float a=smoothstep(.34,.72,n)*(1.-smoothstep(.72,1.,vU.y))*smoothstep(0.,.06,vU.y); gl_FragColor=vec4((uHor*.55+uSun*.2)*(.5+n),a*uA*.8); }` }));
    m.scale.set(s, 1, s); return m; };
  const g = new THREE.Group(); g.add(mk(1, 3), mk(0.68, 11)); g.children.forEach(c => { c.renderOrder = 4; }); return g;
}
export const makeStar = () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 4.2, 1.4) }));
