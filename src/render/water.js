import * as THREE from 'three';
import { U, NOISE, BAKED, CLOUD, N, LH } from './glsl.js';

export function makeWater(scene) {
  const geo = new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2).translate(N / 2, 0, N / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false,
    vertexShader: `uniform float uSea; varying vec3 vW; void main(){ vW=vec3(position.x,uSea,position.z); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
    fragmentShader: `
      uniform float uTime,uSea,uNight,uRetro; uniform vec3 uSun,uSunCol,uZenith,uHorizon; uniform sampler2D uGlow; varying vec3 vW;
      ${NOISE} ${BAKED} ${CLOUD}
      float waves(vec2 p){ float t=uTime; return vn(p*.55+vec2(t*.22,t*.1))*.5+vn(p*1.3-vec2(t*.3,-t*.24))*.28+vn(p*3.1+vec2(-t*.5,t*.45))*.14+vn(p*7.+vec2(t*.8,t*.6))*.06; }
      void main(){
        vec2 p=vW.xz; vec3 v=cameraPosition-vW; float dist=length(v); v/=dist;
        float off=max(max(-p.x,p.x-${N}.),max(-p.y,p.y-${N}.)); float edge=smoothstep(-9.,-1.,off+(vn(p*.3)-.5)*5.);
        float depth=uSea-hB(p).r; depth=max(depth,edge*2.5);
        float e=.06+dist*.0015, w=waves(p), amp=.62*exp(-dist*.011);
        vec3 n=normalize(vec3((w-waves(p+vec2(e,0)))/e*amp,1.,(w-waves(p+vec2(0,e)))/e*amp));
        float lit=.22+.78*clamp(uSun.y*1.6,0.,1.); vec3 key=uSunCol*lit;
        vec3 shallow=vec3(.10,.56,.54), mid=vec3(.02,.27,.36), deep=vec3(.008,.085,.17);
        float dd=max(depth,0.); vec3 body=mix(shallow,mid,smoothstep(.1,.8,dd)); body=mix(body,deep,smoothstep(.7,2.,dd));
        body*=(key*.30+uZenith*.55+.06)*(1.-.3*cloudShade(p));
        body+=vec3(.05,.28,.24)*pow(w,3.)*key*.35*exp(-dd*.8);
        float fr=.03+.97*pow(1.-clamp(dot(n,v),0.,1.),5.);
        vec3 r=reflect(-v,n); vec3 sky=mix(uHorizon,uZenith,pow(clamp(r.y,0.,1.),.55));
        vec3 col=mix(body,sky,clamp(fr,0.,.85));
        vec3 hv=normalize(v+uSun); float sp=pow(max(dot(n,hv),0.),420.)*2.6+pow(max(dot(n,hv),0.),60.)*.10;
        col+=uSunCol*sp;
        // foam: a lapping edge plus two rollers that run up the beach
        float fn=fbm(p*3.2+vec2(uTime*.12,-uTime*.09)); 
        float lap=1.-smoothstep(.0,.10+.05*sin(uTime*.9+fbm(p*.4)*9.),dd+(fn-.5)*.12);
        float ph=dd*9.+uTime*.85+fbm(p*.5)*5.; float roll=smoothstep(.80,1.,sin(ph))*smoothstep(.62,.12,dd)*smoothstep(.36,.62,fn);
        float cap=smoothstep(.66,.80,w)*smoothstep(.45,.7,fn)*.22*smoothstep(1.,2.,dd)*exp(-dist*.012);
        float foam=clamp(lap*smoothstep(.25,.5,fn+lap*.3)+roll*.75+cap,0.,1.);
        col=mix(col,(key*.34+uZenith*.5+.1),foam*.9);
        vec4 gl=texture2D(uGlow,clamp(p/${N}.,0.,1.)); col+=gl.rgb*uNight*.28*(1.-edge)*(.4+w);
        float a=max(1.-exp(-dd*2.6),foam); a=mix(a,1.,edge); a=max(a,fr*.8); a*=smoothstep(-.02,.03,depth+foam*.02);
        if(uRetro>.5){                         // banded sea with drifting dashes and a stepped shore
          float t=floor(uTime*5.)/5.; vec2 q=floor(p*6.)/6.;
          float band=floor(clamp(dd/1.5,0.,1.)*3.)/3.;
          col=mix(vec3(.07,.40,.44),vec3(.015,.12,.24),band)*(key*.34+uZenith*.5+.08);
          float dash=step(.74,vn(vec2(q.x-q.y,(q.x+q.y)*3.)*.8+vec2(t*.5,0.)))*step(.5,vn(q*.35-t*.06));
          col+=dash*(uZenith*.35+key*.07);
          float surf=1.-step(.09+.05*sin(t*1.6+(p.x+p.y)*.8),dd);
          col=mix(col,key*.32+uZenith*.5+.1,surf*.9); col+=gl.rgb*uNight*.2*(1.-edge);
          a=max(mix(.72,1.,band),surf)*step(0.,depth);
        }
        float fog=(1.-uRetro)*smoothstep(70.,300.,dist); col=mix(col,uHorizon,fog);
        gl_FragColor=vec4(col,a);
      }`,
  });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 2;
  scene.add(m); return m;
}

export function makeSky(scene) {
  const mat = new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); }`,
    fragmentShader: `uniform float uTime,uNight; uniform vec3 uSun,uSunCol,uZenith,uHorizon; varying vec3 vD; ${NOISE}
      void main(){ vec3 d=normalize(vD); float y=max(d.y,0.);
        vec3 c=mix(uHorizon,uZenith,pow(y,.5)); float s=max(dot(d,uSun),0.);
        c+=uSunCol*(pow(s,8.)*.10+pow(s,180.)*.35+smoothstep(.9990,.9996,s)*3.);
        vec2 q=d.xz/(d.y+.16); float cl=smoothstep(.5,.85,fbm(q*1.3+uTime*.008))*smoothstep(.0,.25,d.y);
        c=mix(c,uHorizon*.7+uSunCol*.18,cl*.6);
        vec2 g=d.xz/(1.+d.y)*90.; float st=step(.985,h21(floor(g)))*smoothstep(.35,.0,length(fract(g)-.5));
        c+=st*uNight*(1.-cl)*smoothstep(.02,.3,d.y)*1.4; gl_FragColor=vec4(c,1.); }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), mat);
  m.frustumCulled = false; m.renderOrder = -10; scene.add(m); return m;
}

const C = h => new THREE.Color(h), mix3 = (out, a, b, t) => out.copy(a).lerp(b, t);
const K = {
  day: { sun: C('#ffe9c4'), zen: C('#2f78b8'), hor: C('#b9d6de'), sky: C('#a9cfe8'), gnd: C('#6b6a48'), i: 3.1, h: 1.25 },
  dusk: { sun: C('#ff9550'), zen: C('#3b4b8c'), hor: C('#f0a071'), sky: C('#a58fb5'), gnd: C('#6a4a3c'), i: 2.5, h: 0.95 },
  night: { sun: C('#8fb2ff'), zen: C('#0a1638'), hor: C('#1d3157'), sky: C('#3f5d9c'), gnd: C('#1c2434'), i: 1.0, h: 0.95 },
};
export const DAY = 210;
export class Daylight {
  constructor(scene) {
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035;
    const c = this.sun.shadow.camera; c.left = c.bottom = -44; c.right = c.top = 44; c.near = 1; c.far = 180;
    this.sun.target.position.set(N / 2, 0, N / 2);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = new THREE.Fog(0xffffff, 70, 300); this.scene = scene;
  }
  update(time) {
    const d = ((time / DAY) + 0.16) % 1, day = d < 0.66;
    const a = day ? d / 0.66 * Math.PI : (d - 0.66) / 0.34 * Math.PI;
    const dir = U.uSun.value.set(-Math.cos(a), Math.sin(a) * 0.95 + 0.12, 0.5).normalize(), el = Math.sin(a);
    const A = day ? K.day : K.night, t = 1 - Math.min(1, el / 0.42), s = t * t * (3 - 2 * t);
    const dusk = K.dusk, m = (k, o) => mix3(o, A[k], dusk[k], day ? s : s * 0.55);
    m('sun', U.uSunCol.value); m('zen', U.uZenith.value); m('hor', U.uHorizon.value); m('sky', this.hemi.color); m('gnd', this.hemi.groundColor);
    const q = day ? s : s * 0.55;
    this.sun.color.copy(U.uSunCol.value); this.sun.intensity = (A.i + (dusk.i - A.i) * q) * Math.min(1, 0.15 + el * 6);
    this.hemi.intensity = A.h + (dusk.h - A.h) * q;
    U.uNight.value = day ? Math.max(0, s - 0.45) * 0.9 : 1 - s * 0.5;
    if (U.uRetro.value) { const n = U.uNight.value; this.hemi.intensity *= 1.15 + n * 1.5; this.sun.intensity *= 1 + n * 0.9; }   // the small palette needs brighter nights
    this.sun.position.copy(dir).multiplyScalar(85).add(this.sun.target.position);
    this.scene.fog.color.copy(U.uHorizon.value);
  }
}
