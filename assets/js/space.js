/* =====================================================================
   FLOWSTATE - space engine
   one continuous scene: point-cloud galaxy (supplied PLY, baked to
   galaxy.bin), the supplied jellyfish (GLB), project "screens", and a
   camera path driven by a single scalar: stage s in [0, N-1].
   ===================================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createJelly } from './jelly.js';

const ASSET = new URL('../space/', import.meta.url).href;
const GALAXY_RADIUS = 62;               // world units, disc radius
const PULSE_PERIOD = 3.4;               // seconds

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

export const STOPS = { hero: 0, quote: 1, work0: 2, workN: 9, services: 10, about: 11, contact: 12, count: 13 };

/* ---------------------------------------------------------------- tiers */
export function pickTier() {
  const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
  const mem = navigator.deviceMemory || (mobile ? 3 : 8);
  const cores = navigator.hardwareConcurrency || (mobile ? 4 : 8);
  if (mobile) return mem <= 3 || cores <= 4 ? 'low' : 'mid';
  return mem <= 4 || cores <= 4 ? 'mid' : 'high';
}
const TIERS = {
  high: { dpr: 2,    points: 50000, jelly: 'full',  dust: 5000 },
  mid:  { dpr: 1.75, points: 34000, jelly: 'full',  dust: 3000 },
  low:  { dpr: 1.5,  points: 20000, jelly: 'light', dust: 1500 },
};

/* ------------------------------------------------------------ the engine */
export async function createSpace(canvas, { tier = 'high', onProgress = () => {} } = {}) {
  let cfg = { ...TIERS[tier] };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier === 'high', alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x03040b, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 900);
  let W = 1, H = 1, portrait = false;
  let loaded = 0; const totalAssets = 3;
  const tick = () => onProgress(++loaded / totalAssets);

  /* ---------- galaxy (supplied point cloud) ---------- */
  const meta = await (await fetch(ASSET + 'galaxy.json')).json();
  const buf = await (await fetch(ASSET + 'galaxy.bin')).arrayBuffer();
  tick();
  const n = Math.min(meta.count, cfg.points);
  const u16 = new Uint16Array(buf, 0, meta.count * 3);
  const u8 = new Uint8Array(buf, meta.count * 6, meta.count * 3);
  const gPos = new Float32Array(n * 3), gCol = new Float32Array(n * 3), gSeed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      gPos[i * 3 + k] = (meta.min[k] + (u16[i * 3 + k] / 65535) * (meta.max[k] - meta.min[k])) * GALAXY_RADIUS;
      gCol[i * 3 + k] = u8[i * 3 + k] / 255;
    }
    gSeed[i] = Math.random() * 6.2831;
  }
  const galaxyGeo = new THREE.BufferGeometry();
  galaxyGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
  galaxyGeo.setAttribute('aCol', new THREE.BufferAttribute(gCol, 3));
  galaxyGeo.setAttribute('aSeed', new THREE.BufferAttribute(gSeed, 1));
  const pointUniforms = {
    uTime: { value: 0 }, uPx: { value: 1 }, uAccent: { value: new THREE.Color(0x2d5bff) }, uAccentAmt: { value: 0 },
    uAlpha: { value: 0.9 },
  };
  const pointMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: pointUniforms,
    vertexShader: `
      attribute vec3 aCol; attribute float aSeed;
      uniform float uTime, uPx;
      varying vec3 vCol; varying float vD; varying float vTw;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vD = -mv.z; vCol = aCol;
        vTw = 0.82 + 0.18 * sin(uTime * 0.9 + aSeed * 3.0);
        float s = uPx * clamp(36.0 / max(vD, 1.0), 1.3, 3.2);
        gl_PointSize = s;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uAccent; uniform float uAccentAmt, uAlpha;
      varying vec3 vCol; varying float vD; varying float vTw;
      void main(){
        vec2 p = gl_PointCoord - .5; float d = length(p);
        if (d > .5) discard;
        float a = smoothstep(.5, .0, d); a *= a;
        // no big flares: fade points that are almost on the lens, and far haze
        float near = smoothstep(3.0, 14.0, vD);
        float far  = 1.0 - smoothstep(150.0, 330.0, vD);
        // brand grading: pale scan colours pulled toward electric blue / violet, warm core kept subtle
        float lum = dot(vCol, vec3(.299, .587, .114));
        vec3 blue = vec3(.30, .46, 1.0), violet = vec3(.62, .40, 1.0);
        vec3 c = mix(blue, violet, smoothstep(0.55, 1.0, fract(vCol.r * 7.0 + vCol.b * 3.0)) * .5);
        c = mix(c, vCol, .42);
        c = mix(c, uAccent, uAccentAmt * .55);
        gl_FragColor = vec4(c * (.9 + lum * .5), a * uAlpha * near * far * vTw);
      }`,
  });
  const galaxy = new THREE.Points(galaxyGeo, pointMat);
  galaxy.rotation.x = -Math.PI / 2;           // disc normal -> world up
  galaxy.frustumCulled = false;
  scene.add(galaxy);

  /* distant dust shells: depth layers around the whole journey (kept sparse) */
  const dustN = cfg.dust, dPos = new Float32Array(dustN * 3), dCol = new Float32Array(dustN * 3), dSeed = new Float32Array(dustN);
  for (let i = 0; i < dustN; i++) {
    const r = 120 + Math.random() * 260, th = Math.random() * 6.283, ph = Math.acos(2 * Math.random() - 1);
    dPos[i * 3] = r * Math.sin(ph) * Math.cos(th); dPos[i * 3 + 1] = r * Math.cos(ph) * .6; dPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th) - 40;
    dCol[i * 3] = .8; dCol[i * 3 + 1] = .85; dCol[i * 3 + 2] = 1; dSeed[i] = Math.random() * 6.28;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aCol', new THREE.BufferAttribute(dCol, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dSeed, 1));
  const dustMat = pointMat.clone(); dustMat.uniforms = { ...pointUniforms, uAlpha: { value: 0.6 } };
  const dust = new THREE.Points(dustGeo, dustMat); dust.frustumCulled = false; scene.add(dust);

  /* soft nebula washes (two huge sprites) - atmosphere, not blobs on content */
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const mkGlow = (color, size, opacity, pos) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    s.scale.setScalar(size); s.position.copy(pos); scene.add(s); return s;
  };
  const coreGlow = mkGlow(0x4a6bff, 70, 0.30, new THREE.Vector3(0, 0, 0));
  const violetGlow = mkGlow(0x7a3cff, 160, 0.10, new THREE.Vector3(30, 5, -70));

  /* ---------- jellyfish (supplied model, GLB) + soft-body layer (see jelly.js) ---------- */
  const jTex = await new THREE.TextureLoader().loadAsync(ASSET + 'jellyfish.webp');
  jTex.wrapS = jTex.wrapT = THREE.RepeatWrapping; jTex.colorSpace = THREE.SRGBColorSpace;
  tick();
  const gltf = await new GLTFLoader().loadAsync(ASSET + 'jellyfish.glb');
  tick();
  const jellyBody = createJelly({ gltf, texture: jTex, maxAnisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
  const jelly = jellyBody.group;
  scene.add(jelly);
  jellyBody.setDetail(cfg.jelly);
  const jellyHalo = mkGlow(0x3d5bff, 9, 0.22, new THREE.Vector3());
  const haloBase = new THREE.Color(0x3d5bff);
  const hemi = new THREE.HemisphereLight(0x9fb4ff, 0x140a30, 1.35); scene.add(hemi);
  const key = new THREE.DirectionalLight(0x8aa5ff, 2.1); scene.add(key); scene.add(key.target);
  const rimL = new THREE.DirectionalLight(0xa86bff, 1.8); scene.add(rimL); scene.add(rimL.target);


  /* ---------- shooting stars (hero frame only), attached to the camera so they live in screen space ---------- */
  scene.add(camera);
  const MET_N = 5, MET_D = 40;
  const metGeo = new THREE.PlaneGeometry(1, 1); metGeo.translate(-0.5, 0, 0);            // head at x = 0, tail towards -x
  const metVert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
  const metFrag = `uniform float uA; uniform vec3 uCol; varying vec2 vUv;
    void main(){ float along = vUv.x, cross = 1. - abs(vUv.y - .5) * 2.;
      float tail = pow(along, 2.6) * pow(cross, 3.2);
      float head = smoothstep(.9, 1., along) * pow(cross, 1.4) * 1.5;
      float a = (tail * .95 + head) * uA; gl_FragColor = vec4(uCol * a, a); }`;
  const meteors = [];
  for (let i = 0; i < MET_N; i++) {
    const m = new THREE.Mesh(metGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, vertexShader: metVert, fragmentShader: metFrag, uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color(0xcfe0ff) } } }));
    m.visible = false; m.renderOrder = 1; m.frustumCulled = false; camera.add(m);
    meteors.push({ m, live: false, t0: 0, dur: 1, x: 0, y: 0, dx: 0, dy: 0, len: 0, thick: 0 });
  }
  let metNext = 1.2, metOff = false;
  function spawnMeteor(now, delay = 0) {
    const mt = meteors.find(k => !k.live); if (!mt) return;
    const hh = MET_D * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), hw = hh * camera.aspect;
    const a = 0.28 + Math.random() * 0.42, sgn = Math.random() < 0.8 ? 1 : -1;                // mostly right-to-left, sometimes the other way
    mt.dx = -Math.cos(a) * sgn; mt.dy = -Math.sin(a);
    mt.x = (sgn > 0 ? 0.15 + Math.random() * 0.85 : -(0.15 + Math.random() * 0.85)) * hw; mt.y = (0.15 + Math.random() * 0.8) * hh;
    mt.travel = (0.9 + Math.random() * 0.9) * hh * 1.1; mt.len = (0.7 + Math.random() * 0.6) * hh; mt.thick = hh * (0.016 + Math.random() * 0.01);
    mt.t0 = now + delay; mt.dur = 0.7 + Math.random() * 0.6; mt.live = true;
  }
  function updateMeteors(now, dt) {
    const hf = 1 - smooth(0.25, 1.0, state.s);
    if (!metOff && hf > 0.5 && now >= metNext) { spawnMeteor(now); metNext = now + 1.6 + Math.random() * 3.2; }
    for (const mt of meteors) {
      if (!mt.live) continue;
      const u = (now - mt.t0) / mt.dur;
      if (u >= 1) { mt.live = false; mt.m.visible = false; continue; }
      if (u < 0) { mt.m.visible = false; continue; }
      const e = 1 - Math.pow(1 - u, 1.6), vx = mt.dx, vy = mt.dy;
      mt.m.visible = true;
      mt.m.position.set(mt.x + vx * mt.travel * e, mt.y + vy * mt.travel * e, -MET_D);
      mt.m.rotation.z = Math.atan2(vy, vx);
      mt.m.scale.set(mt.len, mt.thick, 1);
      mt.m.material.uniforms.uA.value = Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.05)), 0.7) * hf;
    }
  }

  /* ---------- project screens ---------- */
  const planes = [];     // {mesh, mat, tex, ar, state}
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const planeVert = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const planeFrag = `
    uniform sampler2D uTex; uniform float uAlpha, uAspect, uHas, uTexAr; varying vec2 vUv;
    vec2 cover(vec2 uv){ float k = uTexAr / uAspect; return k < 1. ? vec2(uv.x, 1. - (1. - uv.y) * k) : vec2((uv.x - .5) / k + .5, uv.y); }   // object-fit: cover, top aligned
    void main(){
      vec2 p = (vUv - .5) * vec2(uAspect, 1.0);
      vec2 b = vec2(uAspect, 1.0) * .5 - .035;
      vec2 q = abs(p) - b; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - .035;
      float mask = 1.0 - smoothstep(-.004, .004, d);
      vec3 col = uHas > .5 ? texture2D(uTex, cover(vUv)).rgb : vec3(.05, .07, .14);
      float edge = smoothstep(-.02, .0, d) * mask;
      col = mix(col, vec3(.55, .66, 1.0), edge * .55);
      gl_FragColor = vec4(col, mask * uAlpha);
    }`;

  /* ---------- glass veil over each screen that has a logo: frosted shards + logo, scatter on hover ---------- */
  const glassVert = `
    attribute vec3 aBary; attribute vec2 aPiv; attribute vec4 aRnd;
    uniform float uAspect, uProg; uniform vec2 uHov;
    varying vec2 vUv; varying vec3 vB; varying float vFade, vE, vShade; varying vec2 vOff;
    mat3 rot(vec3 ax, float a){ ax = normalize(ax); float s = sin(a), c = cos(a), t = 1. - c;
      return mat3(t*ax.x*ax.x + c, t*ax.x*ax.y + s*ax.z, t*ax.x*ax.z - s*ax.y,
                  t*ax.x*ax.y - s*ax.z, t*ax.y*ax.y + c, t*ax.y*ax.z + s*ax.x,
                  t*ax.x*ax.z + s*ax.y, t*ax.y*ax.z - s*ax.x, t*ax.z*ax.z + c); }
    void main(){
      vUv = position.xy;
      vec2 pivUv = aPiv;
      vec2 sc2 = vec2(uAspect, 1.);
      vec2 pivP = (pivUv - .5) * sc2, hovP = (uHov - .5) * sc2;
      float dist = length(pivP - hovP) / (uAspect * .5 + .5);
      float delay = clamp(dist, 0., 1.) * .46 + aRnd.x * .26;
      float t = clamp((uProg * 1.3 - delay) / .52, 0., 1.);
      float e = 1. - pow(1. - t, 3.);
      vec2 dir = pivP - hovP; float dl = length(dir);
      dir = dl > 1e-4 ? dir / dl : vec2(cos(aRnd.z * 6.2832), sin(aRnd.z * 6.2832));
      dir = normalize(dir + (aRnd.yz - .5) * 1.5);
      float lite = mix(1.35, .65, aRnd.w);                       // small shards fly farther than big ones
      vec3 off = vec3(dir * (.05 + aRnd.y * .30) * lite * e, (.02 + aRnd.z * .09) * e);
      off.y -= .14 * e * e * (.4 + aRnd.x) * lite;
      vec3 loc = vec3((vUv - pivUv) * sc2, 0.);
      loc = rot(vec3(aRnd.z - .5, aRnd.x - .5, aRnd.y + .2), e * (1.5 + aRnd.x * 6.5) * (aRnd.z > .5 ? 1. : -1.)) * loc;
      loc *= 1. - .6 * smoothstep(.3, 1., t);
      vec3 pos = vec3(pivP, .004) + off + loc;
      vFade = 1. - smoothstep(.38, .92, t); vE = e; vShade = aRnd.x; vB = aBary; vOff = (aRnd.yz - .5) * .035;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.);
    }`;
  const glassFrag = `
    uniform sampler2D uTex, uLogo; uniform float uAlpha, uAspect, uHas, uHasLogo, uLogoAr, uTexAr;
    varying vec2 vUv; varying vec3 vB; varying float vFade, vE, vShade; varying vec2 vOff;
    vec2 cover(vec2 uv){ float k = uTexAr / uAspect; return k < 1. ? vec2(uv.x, 1. - (1. - uv.y) * k) : vec2((uv.x - .5) / k + .5, uv.y); }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec3 blurred(vec2 uv){
      vec2 r = vec2(.016 / uAspect, .016); vec3 s = vec3(0.);
      for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += textureLod(uTex, cover(uv + vec2(float(i), float(j)) * r), 2.6).rgb;
      return s / 9.;
    }
    void main(){
      vec2 p = (vUv - .5) * vec2(uAspect, 1.0);
      vec2 b = vec2(uAspect, 1.0) * .5 - .035;
      vec2 q = abs(p) - b; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - .035;
      float mask = 1.0 - smoothstep(-.004, .004, d);
      vec3 col = uHas > .5 ? blurred(vUv + vOff) : vec3(.05, .07, .14);       // each shard refracts the picture a little differently
      col *= .6; col = mix(vec3(dot(col, vec3(.3, .59, .11))), col, .8);
      col += vec3(.42, .56, .85) * (.085 + .06 * vShade);                      // icy tint, per-shard brightness
      col *= .82 + vShade * .36;
      col += (hash(vUv * vec2(931., 677.)) - .5) * .035;
      float sheen = smoothstep(0., .5, 1. - abs(vUv.x * .9 + vUv.y * .55 - .62) * 2.6) * .07; col += vec3(.6, .72, 1.) * sheen;
      float eb = min(min(vB.x, vB.y), vB.z); float glint = vE * (1. - vE) * 4.;
      float edge = 1. - smoothstep(0., .03 + .05 * glint, eb);
      col += vec3(.7, .82, 1.) * edge * (.09 + .6 * glint);                    // frosty cracks
      col += vec3(.75, .86, 1.) * (1. - smoothstep(0., .22, eb)) * .03 * (1. - vShade);   // thicker ice towards the shard edge
      if (uHasLogo > .5) {
        float bw = min(.58 * uAspect, .34 * uLogoAr), bh = bw / uLogoAr;
        vec2 luv = p / vec2(bw, bh) + .5;
        if (luv.x > 0. && luv.x < 1. && luv.y > 0. && luv.y < 1.) {
          float ga = textureLod(uLogo, luv, 3.7).a; col = mix(col, vec3(.92, .96, 1.), clamp(ga * 1.9, 0., .62));
          vec4 lg = texture2D(uLogo, luv); col = mix(col, lg.rgb, lg.a);
        } else {
          vec2 lo = clamp((p / vec2(bw, bh) + .5), -.5, 1.5); float ga = textureLod(uLogo, clamp(lo, 0., 1.), 3.7).a * (1. - smoothstep(0., .5, length(max(abs(lo - .5) - .5, 0.))));
          col = mix(col, vec3(.92, .96, 1.), clamp(ga * 1.9, 0., .62));
        }
      }
      gl_FragColor = vec4(col, mask * uAlpha * vFade);
    }`;
  function makeGlass(item, p) {
    const cols = tier === 'low' ? 9 : 13, rows = Math.max(5, Math.round(cols / item.ar));
    const rnd = mulberry(item.seed || 7);
    // jittered lattice: border vertices slide along the border only, so the glass always tiles the exact rectangle
    const V = [];
    for (let r = 0; r <= rows; r++) { V.push([]); for (let c = 0; c <= cols; c++) {
      let x = c / cols, y = r / rows;
      const jx = (rnd() - .5) * .84 / cols, jy = (rnd() - .5) * .84 / rows;
      if (c > 0 && c < cols) x += jx; if (r > 0 && r < rows) y += jy;
      V[r].push([x, y]);
    } }
    let tris = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = V[r][c], b = V[r][c + 1], d = V[r + 1][c], e = V[r + 1][c + 1];
      if (rnd() < .5) { tris.push([a, b, d], [b, e, d]); } else { tris.push([a, b, e], [a, e, d]); }
    }
    const area = t => Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;
    const a0 = 1 / (cols * rows) / 2;
    const split = (t, depth) => {                                     // 3-way split around a random inner point: no T-junctions, so no cracks
      if (depth > 2 || rnd() > (depth === 0 ? .55 : .35)) return [t];
      const w1 = .2 + rnd() * .3, w2 = .2 + rnd() * .3, w0 = 1 - w1 - w2, m = [w0 * t[0][0] + w1 * t[1][0] + w2 * t[2][0], w0 * t[0][1] + w1 * t[1][1] + w2 * t[2][1]];
      return [[t[0], t[1], m], [t[1], t[2], m], [t[2], t[0], m]].flatMap(k => split(k, depth + 1));
    };
    tris = tris.flatMap(t => split(t, 0));
    const n = tris.length, pos = new Float32Array(n * 9), bary = new Float32Array(n * 9), piv = new Float32Array(n * 6), rn = new Float32Array(n * 12);
    tris.forEach((t, i) => {
      const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cy = (t[0][1] + t[1][1] + t[2][1]) / 3, sz = Math.min(1, Math.sqrt(area(t) / a0) / 1.4);
      const r4 = [rnd(), rnd(), rnd(), sz];
      for (let k = 0; k < 3; k++) {
        pos.set([t[k][0], t[k][1], 0], i * 9 + k * 3);
        bary.set([k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0], i * 9 + k * 3);
        piv.set([cx, cy], i * 6 + k * 2);
        rn.set(r4, i * 12 + k * 4);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aBary', new THREE.BufferAttribute(bary, 3));
    geo.setAttribute('aPiv', new THREE.BufferAttribute(piv, 2));
    geo.setAttribute('aRnd', new THREE.BufferAttribute(rn, 4));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: glassVert, fragmentShader: glassFrag,
      uniforms: { uTex: p.mat.uniforms.uTex, uHas: p.mat.uniforms.uHas, uLogo: { value: null }, uHasLogo: { value: 0 }, uLogoAr: { value: 1 }, uAlpha: { value: 0 },
        uAspect: { value: item.ar }, uTexAr: { value: item.texAr || item.ar }, uProg: { value: 0 }, uHov: { value: new THREE.Vector2(.5, .5) } },
    });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 6; scene.add(mesh);
    return { mesh, mat, shards: n };
  }
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function setProjects(list) {
    planes.forEach(p => { scene.remove(p.mesh); p.mat.dispose(); p.tex && p.tex.dispose(); if (p.glass) { scene.remove(p.glass.mesh); p.glass.mesh.geometry.dispose(); p.glass.mat.dispose(); } p.logoTex && p.logoTex.dispose(); });
    planes.length = 0;
    list.forEach(item => {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, vertexShader: planeVert, fragmentShader: planeFrag,
        uniforms: { uTex: { value: null }, uAlpha: { value: 0 }, uAspect: { value: item.ar }, uHas: { value: 0 }, uTexAr: { value: item.texAr || item.ar } },
      });
      const mesh = new THREE.Mesh(planeGeo, mat); mesh.visible = false; mesh.renderOrder = 5; scene.add(mesh);
      const p = { mesh, mat, tex: null, ar: item.ar, src: item.src, logo: item.logo || '', logoTex: null, logoLoading: false, glass: null, prog: 0, target: 0, dwell: 0, loading: false, w: 0, stop: STOPS.work0 + planes.length };
      if (item.logo || item.glass) { item.seed = 11 + planes.length * 17; p.glass = makeGlass(item, p); }
      planes.push(p);
    });
    layoutKeys();
  }
  const texLoader = new THREE.TextureLoader();
  function ensureLogo(p) {
    if (!p.glass || !p.logo || p.logoTex || p.logoLoading) return;
    p.logoLoading = true;
    texLoader.load(p.logo, t => {
      if (Math.abs(state.s - p.stop) > 3.0) { t.dispose(); p.logoLoading = false; return; }
      t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
      p.logoTex = t; const u = p.glass.mat.uniforms; u.uLogo.value = t; u.uHasLogo.value = 1; u.uLogoAr.value = t.image.width / t.image.height;
    });
  }
  function ensureTexture(p) {
    ensureLogo(p);
    if (p.tex || p.loading) return;
    p.loading = true;
    texLoader.load(p.src, t => {
      if (Math.abs(state.s - p.stop) > 3.0) { t.dispose(); p.loading = false; return; }
      t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;   // shader output is not re-encoded, so keep the picture's own values (no darkening)
      p.tex = t; p.mat.uniforms.uTex.value = t; p.mat.uniforms.uHas.value = 1;
    });
  }

  /* ---------- camera / jellyfish keys ---------- */
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  let keys = [];                       // per stop: {c, l, j:{p, ry, rx, rz, s, v}}
  let curveC, curveL, curveJ;
  const PLANE_H = 8;                   // world height of a screen
  const planeSide = i => (i % 2 === 0 ? -1 : 1);       // even: screen sits left, odd: right

  function planeCenter(i) { return V(planeSide(i) * 7.4, 1.8, 44 - i * 8.6); }

  const anchors = {};
  function layoutKeys() {
    portrait = W / H < 0.95;
    const vfov = portrait ? 54 : 42;
    camera.fov = vfov; camera.aspect = W / H; camera.updateProjectionMatrix();
    const tanV = Math.tan(THREE.MathUtils.degToRad(vfov) / 2), tanH = tanV * (W / H);
    const K = [];
    const jellyAt = (c, l, fwd, side, up, extra = {}) => {          // jelly placed relative to a camera pose
      const dir = l.clone().sub(c).normalize();
      const right = new THREE.Vector3().crossVectors(dir, V(0, 1, 0)).normalize();
      const p = c.clone().addScaledVector(dir, fwd).addScaledVector(right, side).addScaledVector(V(0, 1, 0), up);
      return { p, ry: extra.ry ?? 0.5, rx: extra.rx ?? 0, rz: extra.rz ?? 0, s: extra.s ?? 1.3, v: extra.v ?? 1 };
    };
    // 0 encounter
    let l = V(-18, 5, 44), c = V(-22, 26, 92);
    c = l.clone().add(c.clone().sub(l).multiplyScalar(3.1));           // galaxy far away in the distance
    K[0] = { c, l, j: portrait ? jellyAt(c, l, 11.5, 0.3, 2.6, { ry: 0.35, s: 1.3 }) : jellyAt(c, l, 11.5, -0.25 - 0.26 * 11.5 * tanH, -0.5 - 0.13 * 11.5 * tanV, { ry: 0.35, s: 1.4 }) };   // start pose: left of the galaxy core, a little lower (about 35% / 62% of the frame)
    // 1 entering: jelly slides forward and to the side, opening the way
    c = V(5, 14, 66); l = V(0, 3, 22);
    // O nama: the jelly is the centre of the orbit; its place on screen comes from the page layout (setAnchor); W1X/W1Y calibrate origin -> visual centre
    const a1 = anchors[1], W1X = 0, W1Y = 0;
    K[1] = { c, l, j: a1 ? jellyAt(c, l, 15, a1.x * 15 * tanH - W1X, a1.y * 15 * tanV - W1Y, { ry: 0.9, rz: 0.06, s: portrait ? 1.3 : 1.7 }) : jellyAt(c, l, 15, portrait ? 2.6 : 7.4, portrait ? 4.2 : -0.4, { ry: 1.15, rz: 0.12, s: portrait ? 1.0 : 1.25 }) };
    // 2..9 projects: screens alternate left/right, camera slips between them
    for (let i = 0; i < 8; i++) {
      const P = planeCenter(i), side = planeSide(i), pl = planes[i], ar = pl ? pl.ar : 1.5;
      const Hh = PLANE_H, Ww = Hh * ar;
      let D, L;
      if (!portrait) {
        const Dw = Ww / (2 * 0.42 * tanH), Dh = Hh / (2 * 0.62 * tanV);
        D = Math.max(Dw, Dh);
        L = P.clone().add(V(-side * 0.40 * D * tanH, 0, 0));            // shifts the screen toward its side
      } else {
        const Dw = Ww / (2 * 0.90 * tanH), Dh = Hh / (2 * 0.40 * tanV);
        D = Math.max(Dw, Dh);
        L = P.clone().add(V(0, -0.37 * D * tanV, 0));                  // screen rides in the upper half
      }
      c = L.clone().add(V(-side * (portrait ? 0 : 1.8), 0.5, D));
      // the jelly floats right under its screen, on the same side: screen on the left -> jelly under it on the left,
      // screen on the right -> jelly swims across and sits under it on the right (so it travels left <-> right as you scroll)
      const fw = D - 1.2;
      const nx = side * (portrait ? 0.36 : 0.26);                         // under its screen, nudged toward the middle (screen centre is 0.40 ndc)
      const jr = portrait
        ? jellyAt(c, L, fw, nx * fw * tanH, 0.03 * fw * tanV, { ry: 0.35 + side * 0.3, s: 1.9, v: 1 })
        : jellyAt(c, L, fw, nx * fw * tanH, -0.70 * fw * tanV, { ry: 0.35 + side * 0.3, s: 1.9, v: 1 });
      K[2 + i] = { c, l: L, j: jr, plane: { i, P, D } };
    }
    // 10 services: calmer, camera lifts out of the dense plane and looks to the quiet outer disc
    c = V(-3, 20, -34); l = V(0, 2, -92);
    // desktop: the jelly keeps the same place on screen (about 15% from the left, 59% from the top) whatever the window proportions
    const bx = -0.606 + 8.4 / (22 * tanV * 1.6), by = -0.294 + 2.6 / (22 * tanV);       // origin->screen bias, calibrated at 1440x900
    K[10] = { c, l, j: jellyAt(c, l, 22, portrait ? 3.8 : ((anchors[10] ? anchors[10].x : -0.70) - bx) * 22 * tanH, portrait ? 7.6 : (-0.18 - by) * 22 * tanV, { ry: 0.2, rz: 0.1, s: portrait ? 1.0 : 1.5 }) };
    // 11 about: far past the galaxy, jelly again in the distance linking back to the start
    c = V(2, 6, -86); l = V(0, 4, -150);
    // desktop: lower left, under the sticky heading of Proces (about 24% / 68% of the frame); phones: centred above the content
    K[11] = { c, l, j: jellyAt(c, l, 38, portrait ? 0 : (anchors[11] ? anchors[11].x : -0.52) * 38 * tanH, 5.2 + (portrait ? 0.37 : -0.78) * 38 * tanV, { ry: 5.6, s: portrait ? 2.4 : 4.0 }) };
    // 12 contact: open quiet space; jelly comes alongside, leaving the content area empty
    c = V(0, 4, -124); l = V(0, 4, -150);
    K[12] = { c, l, j: jellyAt(c, l, portrait ? 12 : 11, portrait ? -1.2 : 2.1, portrait ? 3.4 : -0.4, { ry: 0.9, s: portrait ? 1.2 : 1.35 }) };
    // dev hook: window.__KEYS = {0:{c:[x,y,z], l:[x,y,z]}, ...} overrides camera keys for tuning screenshots
    const ov = window.__KEYS || {};
    Object.keys(ov).forEach(k => {
      const o = ov[k], i = +k;
      if (o.c) K[i].c = V(...o.c); if (o.l) K[i].l = V(...o.l);
      if (o.j) K[i].j = jellyAt(K[i].c, K[i].l, o.j[0], o.j[1], o.j[2], o.j[3] || {});
    });
    keys = K;
    curveC = new THREE.CatmullRomCurve3(K.map(k => k.c), false, 'catmullrom', 0.35);
    curveL = new THREE.CatmullRomCurve3(K.map(k => k.l), false, 'catmullrom', 0.35);
    curveJ = new THREE.CatmullRomCurve3(K.map(k => k.j.p), false, 'catmullrom', 0.35);
  }

  /* ---------- state + frame ---------- */
  const state = { tail: 0, reading: 0, readingT: 0, s: 0, px: 0, py: 0, calm: 0, time: 0, accent: 0, accentTarget: 0, accentColor: new THREE.Color(0x2d5bff), pointerEnabled: true };
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  const N1 = STOPS.count - 1;

  function poseAt(s) {
    s = clamp(s, 0, N1);
    const u = s / N1, i = Math.min(Math.floor(s), N1 - 1), f = s - i;
    const a = keys[i].j, b = keys[Math.min(i + 1, N1)].j;
    return {
      c: curveC.getPoint(u), l: curveL.getPoint(u), jp: curveJ.getPoint(u),
      jry: THREE.MathUtils.lerp(a.ry, b.ry, f), jrx: THREE.MathUtils.lerp(a.rx, b.rx, f), jrz: THREE.MathUtils.lerp(a.rz, b.rz, f),
      js: THREE.MathUtils.lerp(a.s, b.s, f), jv: THREE.MathUtils.lerp(a.v, b.v, f),
    };
  }

  function applyPose(s, dt) {
    const P = poseAt(s);
    camera.position.copy(P.c);
    // gentle cursor parallax (small, damped, reduced while reading)
    const amp = state.pointerEnabled ? (1 - state.calm * 0.65) : 0;
    tmpA.copy(P.l);
    const dist = P.c.distanceTo(P.l);
    tmpA.x += state.px * dist * 0.012 * amp; tmpA.y += state.py * dist * 0.008 * amp;
    camera.lookAt(tmpA);
    // jellyfish: PATH layer only writes the anchor; physics offset + body animation live in jelly.js
    const an = jellyBody.anchor;
    an.p.copy(P.jp);
    if (portrait && state.tail > 0) { const dj = P.c.distanceTo(P.jp); an.p.y += state.tail * (2 * dj * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / H); }
    an.rx = P.jrx; an.ry = P.jry; an.rz = P.jrz; an.s = P.js;
    jellyBody.update(dt, state.time);
    jellyHalo.position.copy(jelly.position); jellyHalo.position.y -= 0.2 * P.js;
    jellyHalo.scale.setScalar(7.5 * P.js);
    key.position.copy(jelly.position).add(V(4, 5, 5)); key.target.position.copy(jelly.position);
    rimL.position.copy(jelly.position).add(V(-5, 1, -4)); rimL.target.position.copy(jelly.position);
    return P;
  }

  const projRect = planes => planes; // (placeholder to keep API shape)

  let dtNow = 0.016, autoReveal = false, glassOff = false;
  function updatePlanes(s) {
    planes.forEach((p, i) => {
      const stop = STOPS.work0 + i, w = clamp(1 - Math.abs(s - stop), 0, 1);
      const near = Math.abs(s - stop) < 2.4;
      if (near) ensureTexture(p);
      else if (p.tex && Math.abs(s - stop) > 3.0) { p.tex.dispose(); p.tex = null; p.mat.uniforms.uTex.value = null; p.mat.uniforms.uHas.value = 0; p.loading = false; }   // free GPU memory of far screens
      if (p.logoTex && Math.abs(s - stop) > 3.0) { p.logoTex.dispose(); p.logoTex = null; p.logoLoading = false; if (p.glass) { p.glass.mat.uniforms.uLogo.value = null; p.glass.mat.uniforms.uHasLogo.value = 0; } }
      p.w = w;
      const k = keys[stop];
      const show = w > 0.001;
      p.mesh.visible = show;
      if (!show) return;
      const pc = planeCenter(i), cpos = k.c;
      p.mesh.position.copy(pc);
      p.mesh.rotation.set(0, Math.atan2(cpos.x - pc.x, cpos.z - pc.z), 0);
      const sc = 0.94 + 0.06 * smooth(0, 1, w);
      p.mesh.scale.set(PLANE_H * p.ar * sc, PLANE_H * sc, 1);
      p.mat.uniforms.uAlpha.value = smooth(0.08, 0.85, w);
      if (p.glass) {
        const g = p.glass;
        // auto-reveal (touch / no hover): once the screen is settled in view the glass scatters, and re-forms when leaving
        if (autoReveal) { const settled = Math.abs(s - stop) < 0.14; p.dwell = settled ? p.dwell + dtNow : 0; p.target = settled && p.dwell > 1.5 ? 1 : (p.hoverHeld ? 1 : 0); }
        else p.target = p.hoverHeld ? 1 : 0;
        if (p.freeze != null) { p.prog = p.freeze; }
        else if (glassOff) { p.prog = 1; }
        else p.prog = p.prog + (p.target - p.prog) * (1 - Math.exp(-(p.target > p.prog ? 2.1 : 1.1) * dtNow));
        if (Math.abs(p.target - p.prog) < 0.002) p.prog = p.target;
        g.mesh.visible = p.prog < 0.999;
        g.mesh.position.copy(pc); g.mesh.rotation.copy(p.mesh.rotation);
        g.mesh.scale.setScalar(PLANE_H * sc);
        const u = g.mat.uniforms; u.uAlpha.value = smooth(0.08, 0.85, w); u.uProg.value = p.prog;
      }
    });
  }

  /* screen-space rectangle of the screen for stop i (for the click target) */
  const rectOut = { x: 0, y: 0, w: 0, h: 0, visible: false };
  function projectRect(i) {
    const p = planes[i];
    if (!p || !p.mesh.visible) { rectOut.visible = false; return rectOut; }
    p.mesh.updateMatrixWorld(true);
    const hw = 0.5, hh = 0.5; let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const [x, y] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
      tmpB.set(x, y, 0).applyMatrix4(p.mesh.matrixWorld).project(camera);
      const sx = (tmpB.x * 0.5 + 0.5) * W, sy = (-tmpB.y * 0.5 + 0.5) * H;
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
    }
    rectOut.x = minX; rectOut.y = minY; rectOut.w = maxX - minX; rectOut.h = maxY - minY; rectOut.visible = true;
    return rectOut;
  }


  /* ---------- hero interaction: the jelly is drawn toward a UI element (screen point) ---------- */
  const lureScr = { on: false, x: 0, y: 0 }, lureRay = new THREE.Raycaster(), lureV = new THREE.Vector3(), lureDir = new THREE.Vector3(), lureN = new THREE.Vector2();
  function applyLure() {
    if (!lureScr.on || state.s > 0.7) { jellyBody.setLure(null); return; }
    lureN.set((lureScr.x / W) * 2 - 1, -(lureScr.y / H) * 2 + 1);
    lureRay.setFromCamera(lureN, camera);
    camera.getWorldDirection(lureDir);
    const dj = camera.position.distanceTo(jellyBody.anchor.p) / Math.max(0.2, lureRay.ray.direction.dot(lureDir));
    lureV.copy(lureRay.ray.origin).addScaledVector(lureRay.ray.direction, dj).sub(jellyBody.anchor.p).multiplyScalar(0.3);
    jellyBody.setLure(lureV);
  }

  function resize(w, h) {
    W = Math.max(1, w); H = Math.max(1, h);
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.dpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    pointUniforms.uPx.value = (tier === 'low' ? 1.6 : 2.0) * dpr * clamp(H / 900, 0.8, 1.4);
    layoutKeys();
  }

  function render(dt) {
    state.time += dt;
    state.accent = damp(state.accent, state.accentTarget, 3, dt);
    state.reading = damp(state.reading, state.readingT, 2.5, dt || 1);
    pointUniforms.uTime.value = state.time;
    pointUniforms.uAlpha.value = 0.9 * (1 - 0.48 * state.reading);
    pointUniforms.uAccentAmt.value = state.accent;
    pointUniforms.uAccent.value.copy(state.accentColor);
    const P = applyPose(state.s, dt);
    dtNow = Math.min(dt || 0.016, 0.05);
    updatePlanes(state.s);
    updateMeteors(state.time, dt || 0.016);
    applyLure();
    jellyHalo.material.color.copy(haloBase).lerp(state.accentColor, state.accent * 0.8);
    coreGlow.material.opacity = 0.26 * (1 - smooth(1.5, 3.5, Math.abs(state.s - 4.6)) * 0.55);
    renderer.render(scene, camera);
    return P;
  }

  function degrade() {            // adaptive quality: step down one tier of cost
    if (cfg.dpr > 1) { cfg.dpr = Math.max(1, cfg.dpr - 0.5); resize(W, H); return true; }
    if (galaxyGeo.drawRange.count === Infinity || galaxyGeo.drawRange.count > n * 0.6) { galaxyGeo.setDrawRange(0, Math.floor(n * 0.6)); return true; }
    if (cfg.jelly !== 'light') { cfg.jelly = 'light'; jellyBody.setDetail('light'); return true; }
    return false;
  }

  function dispose() {
    scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.map && m.map.dispose(); m.dispose(); }); });
    planes.forEach(p => { p.tex && p.tex.dispose(); p.logoTex && p.logoTex.dispose(); });
    renderer.dispose(); renderer.forceContextLoss();
  }

  return {
    state, renderer, camera, jelly: jellyBody, setProjects, resize, render, projectRect, degrade, dispose,
    renderStill(stage = 0, t = 1.6) { state.s = stage; state.time = t; return render(0); },
    setStage(s) { state.s = s; },
    heroLure(x, y) { if (x == null) lureScr.on = false; else { lureScr.on = true; lureScr.x = x; lureScr.y = y; } },
    burst(n = 3) { jellyBody.pulse(1.3); const now = state.time; for (let i = 0; i < n; i++) spawnMeteor(now, i * 0.14); },
    setMeteors(on) { metOff = !on; },
    meteorInfo() { let live = 0, a = 0; for (const m of meteors) if (m.live && m.m.visible) { live++; a = Math.max(a, m.m.material.uniforms.uA.value); } return { live, alpha: a }; },
    lureInfo() { return { on: lureScr.on, w: jellyBody.debug().lureW }; },
    setHover(i, on, u = 0.5, v = 0.5) { const p = planes[i]; if (!p || !p.glass) return; if (on && !p.hoverHeld) p.glass.mat.uniforms.uHov.value.set(THREE.MathUtils.clamp(u, 0, 1), THREE.MathUtils.clamp(v, 0, 1)); p.hoverHeld = !!on; },
    setAutoReveal(v) { autoReveal = !!v; },
    setGlass(on) { glassOff = !on; },
    freezeGlass(i, v) { const p = planes[i]; if (p) p.freeze = v; },   // QA hook: pin the scatter progress
    glassInfo(i) { const p = planes[i]; return p && p.glass ? { shards: p.glass.shards, prog: p.prog, target: p.target, visible: p.glass.mesh.visible, hasLogo: p.glass.mat.uniforms.uHasLogo.value } : null; },
    setCalm(v) { state.calm = v; },
    setReading(v) { state.readingT = v; },
    setTail(px) { state.tail = px; },
    setPointer(x, y) { state.px = x; state.py = y; },
    accentInfo: () => ({ target: state.accentTarget, color: state.accentColor.getHexString() }),   // QA
    setAccent(hex, amt) { if (hex != null) state.accentColor.set(hex); state.accentTarget = amt; },
    setAnchor(i, x, y) { anchors[i] = { x, y }; layoutKeys(); },
    setAnchors(map) { Object.keys(map).forEach(k => { anchors[k] = map[k]; }); layoutKeys(); },
    jellyScreen() { tmpB.copy(jelly.position).project(camera); return { x: (tmpB.x * 0.5 + 0.5) * W, y: (-tmpB.y * 0.5 + 0.5) * H, visible: tmpB.z < 1 && Math.abs(tmpB.x) < 0.98 && Math.abs(tmpB.y) < 0.98 }; },
    info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, points: n, tier }),
    get portrait() { return portrait; },
  };
}
