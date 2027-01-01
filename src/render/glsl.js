import * as THREE from 'three';
import { N, V, LH } from '../sim/world.js';

// Uniform objects shared by every patched material.
export const U = {
  uH: { value: null }, uHB: { value: null }, uNz: { value: null }, uCell: { value: null }, uGlow: { value: null },
  uRetro: { value: 0 }, uTime: { value: 0 }, uSea: { value: 0.5 * LH }, uNight: { value: 0 },
  uCursor: { value: new THREE.Vector4(0, 0, 0, 0) }, uCursorCol: { value: new THREE.Color() }, uReach: { value: 0 },
  uGrassA: { value: new THREE.Color('#5d8a35') }, uGrassB: { value: new THREE.Color('#9aa846') },
  uRock: { value: new THREE.Color('#7d7268') }, uSand: { value: new THREE.Color('#dcc48e') },
  uSnow: { value: 6.2 },
  uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
};

export const NOISE = /* glsl */`
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
uniform highp sampler2D uNz;
float vn(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return textureLod(uNz,(i+f+.5)/256.,0.).r; }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
`;
/** Cheap lookup into the baked surface: height in r, slope in gb. */
export const BAKED = /* glsl */`
uniform highp sampler2D uHB;
vec3 hB(vec2 p){ return textureLod(uHB,clamp(p/${N}.,0.,1.),0.).rgb; }
`;
export const HEIGHT = /* glsl */`
uniform highp sampler2D uH; uniform float uRetro;
float hT(ivec2 p){ return texelFetch(uH, clamp(p, ivec2(0), ivec2(${N})), 0).r; }
// Flat-sided surface: height, then slope along x and z.
vec3 facet(vec2 p){
  ivec2 i=ivec2(clamp(floor(p),0.,${N-1}.)); vec2 f=clamp(p-vec2(i),0.,1.);
  float a=hT(i),b=hT(i+ivec2(1,0)),c=hT(i+ivec2(0,1)),d=hT(i+ivec2(1,1)); vec3 r;
  if(abs(a-d)<=abs(b-c)) r=f.x>f.y?vec3(a+(b-a)*f.x+(d-b)*f.y,b-a,d-b):vec3(a+(d-c)*f.x+(c-a)*f.y,d-c,c-a);
  else r=f.x+f.y<1.?vec3(a+(b-a)*f.x+(c-a)*f.y,b-a,c-a):vec3(d+(c-d)*(1.-f.x)+(b-d)*(1.-f.y),d-c,d-b);
  return r*${LH};
}
float hAt(vec2 p){
  if(uRetro>.5) return facet(p).x;
  vec2 c=floor(p), f=p-c, g=1.-f; ivec2 i=ivec2(c);
  vec4 wx=vec4(g.x*g.x*g.x, 4.-6.*f.x*f.x+3.*f.x*f.x*f.x, 1.+3.*f.x+3.*f.x*f.x-3.*f.x*f.x*f.x, f.x*f.x*f.x)/6.;
  vec4 wz=vec4(g.y*g.y*g.y, 4.-6.*f.y*f.y+3.*f.y*f.y*f.y, 1.+3.*f.y+3.*f.y*f.y-3.*f.y*f.y*f.y, f.y*f.y*f.y)/6.;
  float s=0.;
  for(int b=0;b<4;b++) s+=wz[b]*dot(wx, vec4(hT(i+ivec2(-1,b-1)),hT(i+ivec2(0,b-1)),hT(i+ivec2(1,b-1)),hT(i+ivec2(2,b-1))));
  vec2 m=f*f*(3.-2.*f);
  float q=mix(mix(hT(i),hT(i+ivec2(1,0)),m.x),mix(hT(i+ivec2(0,1)),hT(i+ivec2(1,1)),m.x),m.y);
  return (s+q)*.5*${LH};
}
`;
export const CLOUD = /* glsl */`
float cloudShade(vec2 p){ return smoothstep(.42,.72,fbm(p*.045+vec2(uTime*.012,uTime*.007))); }
`;

{ // Tiling value noise, filtered by the GPU.
  const d = new Uint16Array(256 * 256); for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(Math.random());
  const t = U.uNz.value = new THREE.DataTexture(d, 256, 256, THREE.RedFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
}
/** Evaluates the smooth surface once per texel, only when the land moves. */
export class Baker {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(768, 768, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false }); U.uHB.value = this.rt.texture;
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { uH: U.uH, uRetro: U.uRetro }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `varying vec2 vU; ${HEIGHT} void main(){ vec2 p=vU*${N}.; const float e=.16; gl_FragColor=vec4(hAt(p),(hAt(p-vec2(e,0))-hAt(p+vec2(e,0)))/(2.*e),(hAt(p-vec2(0,e))-hAt(p+vec2(0,e)))/(2.*e),1.); }` }));
    m.frustumCulled = false; this.scene.add(m);
  }
  run(r) { const t = r.getRenderTarget(); r.setRenderTarget(this.rt); r.render(this.scene, this.cam); r.setRenderTarget(t); }
}

export function patch(mat, { uniforms = {}, vHead = '', vertex = {}, fHead = '', fragment = {} }) {
  mat.onBeforeCompile = sh => {
    for (const k in U) sh.uniforms[k] = U[k];
    Object.assign(sh.uniforms, uniforms);
    const go = (src, head, reps) => {
      src = src.replace('#include <common>', '#include <common>\n' + head);
      for (const k in reps) {
        const tag = `#include <${k}>`;
        if (!src.includes(tag)) throw new Error('missing shader chunk ' + k);
        src = src.replace(tag, reps[k].includes('@@') ? reps[k].replace('@@', tag) : reps[k]);
      }
      return src;
    };
    sh.vertexShader = go(sh.vertexShader, vHead, vertex);
    sh.fragmentShader = go(sh.fragmentShader, fHead, fragment);
  };
  mat.customProgramCacheKey = () => vHead.length + ':' + fHead.length + ':' + JSON.stringify(vertex).length + ':' + JSON.stringify(fragment).length;
  return mat;
}
export { N, V, LH };
