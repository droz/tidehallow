import * as THREE from 'three';
import { U, NOISE, HEIGHT, BAKED, CLOUD, Baker, patch, N, V, LH } from './glsl.js';
import { ci } from '../sim/world.js';

const data = (w, type, fmt, filter, ch) => {
  const t = new THREE.DataTexture(type === THREE.FloatType ? new Float32Array(w * w * ch) : new Uint8Array(w * w * ch), w, w, fmt, type);
  t.magFilter = t.minFilter = filter; t.needsUpdate = true; return t;
};

export class Terrain {
  constructor(scene) {
    this.rh = new Float32Array(V * V);
    U.uH.value = this.hTex = data(V, THREE.FloatType, THREE.RedFormat, THREE.NearestFilter, 1);
    U.uCell.value = this.cell = data(N, THREE.UnsignedByteType, THREE.RGBAFormat, THREE.LinearFilter, 4);
    U.uGlow.value = this.glow = data(N, THREE.UnsignedByteType, THREE.RGBAFormat, THREE.LinearFilter, 4);
    this.target = { cell: new Float32Array(N * N * 4), glow: new Float32Array(N * N * 4) };
    this.cur = { cell: new Float32Array(N * N * 4), glow: new Float32Array(N * N * 4) };

    this.grids = {};
    this.baker = new Baker();
    const disp = 'float hh=hB(position.xz).r; vec3 transformed=vec3(position.x,hh,position.z);';
    const mat = patch(new THREE.MeshStandardMaterial({ roughness: 0.95 }), {
      vHead: BAKED + 'varying vec3 vW; varying vec3 vNw;',
      vertex: {
        beginnormal_vertex: 'vec3 bk=hB(position.xz); vec3 objectNormal=normalize(vec3(bk.g,1.,bk.b)); vNw=objectNormal;',
        begin_vertex: disp + 'vW=transformed;',
      },
      fHead: `uniform float uTime,uSea,uNight,uReach,uSnow; uniform vec4 uCursor; uniform vec3 uCursorCol,uGrassA,uGrassB,uRock,uSand;
        uniform sampler2D uCell,uGlow; varying vec3 vW; varying vec3 vNw; ${NOISE} ${CLOUD} ${HEIGHT}
        float bump(vec2 p){ return .5*vn(p)+.25*vn(p*2.03+5.)+.1*vn(p*4.1+9.); }
        float gSnow, gRock; vec3 gN;`,
      fragment: {
        color_fragment: `
          vec2 p=vW.xz; float lv=vW.y/${LH}; float n=.5, n2=.5; if(uRetro<.5){ n=fbm(p*.9); n2=fbm(p*4.3+7.); }
          float fine=vn(p*19.); vec4 cell=texture2D(uCell,p/${N}.);
          float slope=1.-normalize(vNw).y;
          gRock=smoothstep(.10,.24,slope+(n2-.5)*.14);
          vec3 grass=mix(uGrassA,uGrassB,smoothstep(.3,.72,n))*(.78+.3*n2+.12*fine);
          float strata=vn(vec2(p.x*.7+p.y*.5,vW.y*9.+n*2.)); 
          vec3 rock=uRock*(.62+.5*strata+.25*n2);
          vec3 sand=uSand*(.86+.16*fine+.1*n2);
          vec3 col=mix(grass,rock,gRock);
          float beach=1.-smoothstep(.95,1.5,lv+(n-.5)*.7);
          col=mix(col,sand,beach);
          gSnow=smoothstep(uSnow,uSnow+.9,lv+(n2-.5)*1.4)*(1.-smoothstep(.25,.5,slope));
          col=mix(col,vec3(.93,.96,1.),gSnow);
          vec3 nR=vec3(0.,1.,0.);
          if(uRetro>.5){                       // flat-sided tiles in a few plain tones
            vec3 fc=facet(p); nR=normalize(vec3(-fc.y,1.,-fc.z)); slope=1.-nR.y;
            vec2 t=floor(p), tq=min(fract(p),1.-fract(p)); float ck=mod(t.x+t.y,2.); beach=step(lv,1.02);
            gRock=step(.2,slope); gSnow=step(uSnow,lv)*(1.-gRock);
            col=mix(uGrassA,uGrassB,.12+.38*ck)*(1.-slope*1.2);
            col=mix(col,uRock*(.8+.15*ck),gRock); col=mix(col,uSand*(.88+.1*ck),beach); col=mix(col,vec3(.92,.96,1.),gSnow);
            col*=step(.045,min(tq.x,tq.y))*.22+.78; fine=.5; n2=.5;
          }
          // worked fields, each cell ploughed its own way
          vec2 id=floor(p), q=fract(p); float r=h21(id+3.7);
          float row=r>.5?q.x:q.y; float stripe=.5+.5*sin(row*6.2831*mix(5.,3.,uRetro));
          vec2 eb=min(q,1.-q); float plot=smoothstep(.02,.09,min(eb.x,eb.y)+(n2-.5)*.05);
          vec3 cropA=mix(vec3(.30,.19,.09),mix(vec3(.86,.62,.16),vec3(.42,.56,.14),step(.55,fract(r*7.))),.35+.65*stripe);
          vec3 cropB=mix(vec3(.15,.08,.12),mix(vec3(.50,.12,.26),vec3(.33,.20,.42),step(.5,fract(r*7.))),.35+.65*stripe);
          float fl=1.-smoothstep(.02,.07,slope);
          col=mix(col,cropA*(.8+.3*fine),smoothstep(.35,.7,cell.r)*plot*fl*.92);
          col=mix(col,cropB*(.8+.3*fine),smoothstep(.35,.7,cell.g)*plot*fl*.92);
          col=mix(col,vec3(.055,.045,.045)*(.6+n2),smoothstep(.08,.6,cell.b+(n2-.5)*.3)*.92);
          col=mix(col,col*vec3(.9,1.25,.75)+vec3(.02,.05,.0),cell.a*.7);
          // wet shore and sea floor
          float wet=1.-smoothstep(uSea+.01,uSea+.14,vW.y+(n2-.5)*.05);
          col*=mix(1.,.56,wet);
          if(uRetro<.5) col*=1.-.42*cloudShade(p)*(1.-uNight*.6);
          diffuseColor.rgb=col;`,
        roughnessmap_fragment: '@@\nroughnessFactor=mix(mix(.96,.8,gRock),.45,max(wet*.8,gSnow*.5));',
        normal_fragment_maps: `@@
          if(uRetro>.5) gN=nR; else {
            const float eps=.05; float b0=bump(p*3.), bx=bump((p+vec2(eps,0))*3.), bz=bump((p+vec2(0,eps))*3.);
            gN=normalize(vNw+vec3(b0-bx,0.,b0-bz)/eps*mix(.10,.34,gRock)*(1.-beach*.6)); }
          normal=normalize((viewMatrix*vec4(gN,0.)).xyz);`,
        emissivemap_fragment: `@@
          vec4 gl=texture2D(uGlow,p/${N}.);
          totalEmissiveRadiance+=gl.rgb*(col*1.6+.03)*uNight*1.5;
          totalEmissiveRadiance+=vec3(1.,.3,.06)*smoothstep(.75,1.,cell.b)*pow(n2,2.)*3.;
          if(uReach>0.){ float a=gl.a; float w=fwidth(a)*1.6+.004; float ln=1.-smoothstep(0.,w,abs(a-.5));
            totalEmissiveRadiance+=vec3(1.,.66,.25)*ln*.55*uReach; totalEmissiveRadiance*=1.; col*=1.; }
          if(uCursor.w>0.){ vec2 cd=abs(p-uCursor.xy); float d=uRetro>.5?max(cd.x,cd.y):length(cd); float rr=uCursor.z;
            float ring=smoothstep(.10,.03,abs(d-rr)); float fill=smoothstep(rr,0.,d)*.16;
            totalEmissiveRadiance+=uCursorCol*(ring*1.3+fill)*uCursor.w; }`,
      },
    });
    this.mesh = new THREE.Mesh(this.grid(4), mat);
    this.mesh.receiveShadow = this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.mesh.customDepthMaterial = patch(new THREE.MeshDepthMaterial(), { vHead: BAKED, vertex: { begin_vertex: disp } });
    scene.add(this.mesh);
    this.addGrass(scene);
  }

  /** Land mesh with this many segments per cell, built on first use. */
  grid(k) { return this.grids[k] ||= new THREE.PlaneGeometry(N, N, N * k, N * k).rotateX(-Math.PI / 2).translate(N / 2, 0, N / 2); }

  addGrass(scene) {
    const g = new THREE.InstancedBufferGeometry(), pos = [], COUNT = 42000;
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7 + 0.3, ox = Math.cos(a * 2.3) * 0.09, oz = Math.sin(a * 2.3) * 0.09, w = 0.022, h = 0.75 + (k % 3) * 0.17;
      pos.push(ox - Math.cos(a) * w, 0, oz - Math.sin(a) * w, ox + Math.cos(a) * w, 0, oz + Math.sin(a) * w, ox + Math.sin(a) * 0.05, h, oz - Math.cos(a) * 0.05);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const spot = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i++) spot.set([2 + Math.random() * (N - 4), 2 + Math.random() * (N - 4), Math.random(), Math.random()], i * 4);
    g.setAttribute('spot', new THREE.InstancedBufferAttribute(spot, 4));
    g.instanceCount = COUNT;
    const mat = patch(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), {
      vHead: HEIGHT + BAKED + NOISE + `attribute vec4 spot; uniform float uTime,uSea,uSnow; uniform sampler2D uCell; varying vec3 vT; varying vec2 vXZ; varying float vF;`,
      vertex: {
        begin_vertex: `
          ivec2 ic=ivec2(floor(spot.xy)); float a0=hT(ic),a1=hT(ic+ivec2(1,0)),a2=hT(ic+ivec2(0,1)),a3=hT(ic+ivec2(1,1));
          float rg=max(max(a0,a1),max(a2,a3))-min(min(a0,a1),min(a2,a3));
          float gh=hB(spot.xy).r, lv=gh/${LH}; vec4 cell=texture2D(uCell,spot.xy/${N}.);
          float keep=smoothstep(1.2,1.75,lv)*(1.-smoothstep(uSnow-.8,uSnow,lv))*(1.-smoothstep(.5,1.2,rg)*.85)*(1.-smoothstep(.15,.5,max(max(cell.r,cell.g),cell.b)));
          keep*=step(.18,fbm(spot.xy*.9)+spot.w*.25); keep*=step(uSea,gh);
          float ht=(.16+.17*spot.z)*(1.+cell.a*.6)*keep;
          float c=cos(spot.z*40.), s=sin(spot.z*40.);
          vec3 transformed=vec3(position.x*c-position.z*s, position.y*ht, position.x*s+position.z*c);
          transformed.xz*=step(.02,ht);
          float gust=vn(spot.xy*.25-uTime*vec2(.9,.5));
          transformed.xz+=vec2(.8,.45)*position.y*position.y*(gust*.16+.03*sin(uTime*3.+spot.w*20.))*keep;
          transformed+=vec3(spot.x,gh-.01,spot.y);
          vF=step(.965,spot.w)+cell.a*step(.72,spot.w); vT=vec3(position.y,spot.z,spot.w); vXZ=spot.xy;`,
      },
      fHead: `uniform vec3 uGrassA,uGrassB; uniform float uTime,uNight; varying vec3 vT; varying vec2 vXZ; varying float vF; ${NOISE} ${CLOUD}`,
      fragment: {
        color_fragment: `
          vec3 g=mix(uGrassA,uGrassB,smoothstep(.3,.72,fbm(vXZ*.9)))*(.72+vT.x*.75);
          vec3 fl=vT.y<.33?vec3(.96,.86,.5):vT.y<.66?vec3(.78,.62,.95):vec3(1.,.97,.92);
          g=mix(g,fl,clamp(vF,0.,1.)*smoothstep(.55,.8,vT.x));
          diffuseColor.rgb=g*(1.-.42*cloudShade(vXZ)*(1.-uNight*.6));`,
        normal_fragment_maps: '@@\nnormal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);',
      },
    });
    this.grass = new THREE.Mesh(g, mat);
    this.grass.frustumCulled = false; this.grass.receiveShadow = true;
    scene.add(this.grass);
  }

  reset(game) { this.rh.set(game.world.h); this.cur.cell.fill(0); this.cur.glow.fill(0); this.paint(game); this.moving = true; }

  /** Recompute what each cell should look like; the textures ease towards it. */
  paint(game) {
    const c = this.target.cell.fill(0), g = this.target.glow.fill(0), by = new Map(game.settlements.map(s => [s.id, s]));
    for (let i = 0; i < N * N; i++) {
      const s = by.get(game.owner[i]);
      if (s) c[i * 4 + s.f] = 255;
      c[i * 4 + 2] = Math.min(1, game.scorch[i]) * 255; c[i * 4 + 3] = game.bloom[i] > 0 ? 255 : 0;
      g[i * 4 + 3] = game.influence[0][i] * 255;
    }
    const COL = [[255, 168, 78], [255, 70, 130]];
    for (const s of game.settlements) {
      const r = 2.6 + s.tier * 0.5, k = 0.5 + s.tier * 0.14;
      game.disc(s.x + 0.5, s.z + 0.5, r, (i, d) => { const f = (1 - d) ** 1.4 * k; for (let j = 0; j < 3; j++) g[i * 4 + j] = Math.min(255, g[i * 4 + j] + COL[s.f][j] * f); });
    }
  }
  update(game, dt) {
    const h = game.world.h, r = this.rh, k = 1 - Math.exp(-dt * 11); let moving = false;
    for (let i = 0; i < r.length; i++) { const d = h[i] - r[i]; if (d !== 0) { r[i] = Math.abs(d) < 0.004 ? h[i] : r[i] + d * k; moving = true; } }
    if (moving || this.moving) { this.hTex.image.data.set(r); this.hTex.needsUpdate = true; this.dirty = true; }
    this.dirty = moving || this.moving || this.dirty; this.moving = moving;
    const e = 1 - Math.exp(-dt * 4);
    for (const n of ['cell', 'glow']) {
      const a = this.cur[n], t = this.target[n], out = this[n].image.data;
      for (let i = 0; i < a.length; i++) { a[i] += (t[i] - a[i]) * e; out[i] = a[i] + 0.5; }
      this[n].needsUpdate = true;
    }
    return moving;
  }
}
export { ci };
