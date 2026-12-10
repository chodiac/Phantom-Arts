/* =====================================================================
   FLOWSTATE - jellyfish: soft-body layer
   The supplied model is a STATIC mesh (no skeleton, skin weights or animation),
   so motion is procedural and tied to a small physics simulation:

   three independent layers (they never overwrite each other):
     1. PATH     - anchor pose set by the caller every frame (scroll path). Pure input.
     2. PHYSICS  - spring-damper body offset + tilt, 4 length-constrained tentacle chains,
                   impulses and dragging. Fixed time step, clamped forces / speeds / stretch.
     3. BODY ANIM - bell pulse oscillator, idle drift, dent from touch. Drives shader uniforms.
   final transform = path + physics offset + idle drift.

   The simulated chains are sampled in the vertex shader (4 sectors around the axis, blended
   by angle), so the visible tentacles and oral arms bend, lag and settle with the simulation.
   ===================================================================== */
import * as THREE from 'three';

export const PULSE_PERIOD = 3.4;      // seconds, calm resting pulse
const H_FULL = 1 / 90, H_LIGHT = 1 / 60;   // fixed physics step (light = phones / low tier)
const MAX_STEPS = 6;                  // per rendered frame (spiral-of-death guard)
const NODES = 8;                      // segments per chain  (NODES + 1 points)
const CHAINS = 4;
const ROOT_Y = 0.715, TIP_Y = -1.163; // tentacle root / tip in model space
const CHAIN_LEN = ROOT_Y - TIP_Y;     // 1.878 local units
const SEG = CHAIN_LEN / NODES;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function createJelly({ gltf, texture, maxAnisotropy = 4 }) {
  /* ---------------------------------------------------------- materials / shader */
  const uniforms = {
    uTime: { value: 0 }, uArm: { value: 0.5 }, uRim: { value: 0.9 }, uPulse: { value: 0 }, uAmp: { value: 1 },
    uRage: { value: 0 }, uFlash: { value: 0 },
    uLag: { value: V3() }, uHit: { value: new THREE.Vector4(0, 0, 0, 0) },
    uChain: { value: Array.from({ length: CHAINS * (NODES + 1) }, () => V3()) },
  };
  texture.anisotropy = maxAnisotropy;
  const mats = [];
  const root = gltf.scene;
  root.traverse(o => {
    if (!o.isMesh) return;
    const kind = o.name === 'Tentacles' ? 1 : 0;
    const mat = new THREE.MeshStandardMaterial({
      map: texture, transparent: true, side: THREE.DoubleSide, roughness: 0.38, metalness: 0,
      emissive: new THREE.Color(0x2d5bff), emissiveIntensity: 0.3, depthWrite: false,
    });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uniforms, { uKind: { value: kind } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime, uKind, uPulse, uAmp, uArm, uRage; uniform vec3 uLag; uniform vec4 uHit; uniform vec3 uChain[${CHAINS * (NODES + 1)}];
          vec3 chainNode(int c, int i){ return uChain[c * ${NODES + 1} + clamp(i, 0, ${NODES})]; }
          vec3 chainAt(float t, float ang){
            float fi = clamp(t, 0., 1.) * ${NODES}.; int i0 = int(min(floor(fi), ${NODES - 1}.)); float f = fi - float(i0);
            vec3 d = vec3(0.); float ws = 0.;
            for (int c = 0; c < ${CHAINS}; c++) {                       // Catmull-Rom through the simulated nodes: smooth curve, no kinks
              vec3 p0 = chainNode(c, i0 - 1), p1 = chainNode(c, i0), p2 = chainNode(c, i0 + 1), p3 = chainNode(c, i0 + 2);
              vec3 cr = .5 * ((2. * p1) + (p2 - p0) * f + (2. * p0 - 5. * p1 + 4. * p2 - p3) * f * f + (-p0 + 3. * p1 - 3. * p2 + p3) * f * f * f);
              float w = max(cos(ang - float(c) * 1.5707963), 0.); w *= w;
              d += w * cr; ws += w;
            }
            return d / max(ws, 1e-4);
          }`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ang = atan(position.z, position.x);
          if (uKind < .5) {
            float yy = position.y;
            float bellW = smoothstep(.05, .95, yy);
            transformed.xz *= 1. - .12 * uPulse * bellW;
            transformed.y  -= .06 * uPulse * bellW;
            float low = 1. - smoothstep(-.25, .72, yy);
            transformed.x += sin(uTime * 1.6 - yy * 3.5 + ang) * .02 * low * uAmp;
            transformed.z += cos(uTime * 1.3 - yy * 3. + ang * 2.) * .018 * low * uAmp;
            transformed.xz += vec2(sin(uTime * 47. + yy * 9.), cos(uTime * 53. + ang * 3.)) * .012 * uRage * uRage * (1. - .5 * yy);   // angry shiver
            float skirt = (1. - smoothstep(.2, .9, yy)) * smoothstep(-.3, .4, yy);
            transformed.xz -= uLag.xz * skirt * .5;
            float aw = 1. - smoothstep(0., .5, yy);                       // oral arms follow the chains
            transformed += chainAt((.5 - yy) / 1.6, ang) * aw * uArm;
            vec3 dv = position - uHit.xyz; float fall = exp(-dot(dv, dv) / .1);   // touch dent
            transformed -= normalize(position * vec3(1., .4, 1.) + 1e-4) * uHit.w * fall * .2;
          } else {
            float t = clamp((${ROOT_Y.toFixed(3)} - position.y) / ${CHAIN_LEN.toFixed(3)}, 0., 1.);
            transformed += chainAt(t, ang);
            transformed.x += sin(uTime * 2.1 - position.y * 7. + ang * 3.) * .006 * t * uAmp;
            transformed.z += cos(uTime * 1.7 - position.y * 6. + ang * 2.) * .006 * t * uAmp;
            transformed.xz *= 1. - .06 * uPulse * (1. - t * .5);
          }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uRim, uRage, uFlash;`)
        .replace('#include <opaque_fragment>', `
          float rimF = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0., 1.), 2.4);
          outgoingLight += vec3(.28, .42, 1.0) * rimF * uRim * .55 + vec3(.55, .25, 1.0) * rimF * rimF * uRim * .35;
          diffuseColor.a = clamp(diffuseColor.a + rimF * .45, 0., 1.);
          float luma = dot(outgoingLight, vec3(.299, .587, .114));                    // easter egg: fast clicks turn it red, 10th click = red flash
          vec3 redC = vec3(luma * 1.8 + .1 * uRage, luma * .18, luma * .14) + vec3(.55, .03, .03) * rimF * uRage;
          outgoingLight = mix(outgoingLight, redC, clamp(uRage * .94, 0., 1.));
          outgoingLight += vec3(.5, .38, 1.) * uFlash * 1.8;          // the flash itself is blue-violet
          diffuseColor.a = clamp(diffuseColor.a + uFlash, 0., 1.);
          #include <opaque_fragment>`);
    };
    o.material = mat; mats.push(mat);
    o.renderOrder = kind === 1 ? 8 : 7;      // after project screens + glass: the jelly floats in front of them
  });
  const group = new THREE.Group();
  group.add(root);

  /* ---------------------------------------------------------- state */
  // 1. PATH layer (written by the caller, read-only for the simulation)
  const anchor = { p: V3(), rx: 0, ry: 0, rz: 0, s: 1 };
  // 2. PHYSICS layer
  const P = {
    off: V3(), vel: V3(), tiltX: 0, tiltZ: 0, tvx: 0, tvz: 0,
    lure: V3(), lureW: 0, lureOn: false,
    dragging: false, dragTarget: V3(), dragStartOff: V3(), dragPlane: new THREE.Plane(), dragHit: V3(),
    bounds: V3(2.2, 1.5, 1.6),            // ellipsoid half-extents (world units, x jelly scale)
    chains: Array.from({ length: CHAINS }, () => ({ x: Array.from({ length: NODES + 1 }, () => V3()), p: Array.from({ length: NODES + 1 }, () => V3()) })),
    ready: false,
  };
  // 3. BODY ANIMATION layer
  const A = { phase: Math.random() * 6.28, excite: 0, hitT: 99, hitAmp: 0, hitLocal: V3(), time: 0, idleP: V3(), idleRy: 0, idleRx: 0, idleRz: 0 };
  const cfg = { amp: 1, enabled: true, h: H_FULL, iters: 6, detail: 'full' };
  const chainK = [1.0, 1.12, 0.9, 1.05], chainD = [1.0, 0.9, 1.1, 0.95];
  let acc = 0, steps = 0, stepsLast = 0, kicks = 0;
  // easter egg: poke it fast (gap < RAGE_GAP) and it gets angrier (more red); the 10th fast poke = red flash, then it calms down
  const RAGE_GAP = 0.9, RAGE_MAX = 10;
  const R = { count: 0, last: -99, level: 0, flash: 0, flashes: 0, cb: null };
  const nowS = () => performance.now() / 1000;
  function rageStep(dt) {
    if (!R.hold && nowS() - R.last > RAGE_GAP) R.count = 0;   // R.hold: QA hook that freezes the click counter
    const target = R.count / RAGE_MAX;
    R.level = target > R.level ? R.level + (target - R.level) * Math.min(1, dt * 12) : R.level * Math.exp(-dt / 1.1);
    if (R.level < 0.004) R.level = 0;
    R.flash *= Math.exp(-dt / 0.3); if (R.flash < 0.004) R.flash = 0;
    uniforms.uRage.value = R.level; uniforms.uFlash.value = R.flash;
    if (R.cb && (R.level > 0 || R.flash > 0 || R.cbOn)) { R.cb(R.level, R.flash); R.cbOn = R.level > 0 || R.flash > 0; }
  }
  function rageHit() {
    const t = nowS();
    R.count = t - R.last > RAGE_GAP ? 1 : R.count + 1; R.last = t;
    if (R.count >= RAGE_MAX) {                         // too much: red flash, then it cools off
      R.count = 0; R.last = -99; R.flash = 1; R.flashes++; R.level = 1;
      A.excite = 2; P.vel.y += 1.4; A.phase = Math.PI * 1.5 - 0.1;
      if (R.cb) R.cb(1, 1, true);
    }
  }

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), S = V3(), Pos = V3();
  const invQ = new THREE.Quaternion();
  const tmp = V3(), tmp2 = V3(), axis = V3(), rootW = V3(), down = V3();

  function bodyPose() {
    Pos.copy(anchor.p).add(A.idleP).add(P.off);
    E.set(anchor.rx + A.idleRx + P.tiltX, anchor.ry + A.idleRy, anchor.rz + A.idleRz + P.tiltZ);
    Q.setFromEuler(E);
    S.setScalar(anchor.s);
    M.compose(Pos, Q, S);
  }

  function restTarget(i, out) {            // where chain node i would be with no sway (world)
    return out.set(0, ROOT_Y - i * SEG, 0).multiplyScalar(anchor.s).applyQuaternion(Q).add(Pos);
  }

  function resetChains() {
    bodyPose();
    for (const c of P.chains) for (let i = 0; i <= NODES; i++) { restTarget(i, c.x[i]); c.p[i].copy(c.x[i]); }
    P.ready = true;
  }

  /* ---------------------------------------------------------- fixed-step physics */
  function step(h) {
    const s = anchor.s;
    // body animation: pulse phase (frequency rises with excitement), dent oscillation
    const rate = (Math.PI * 2 / PULSE_PERIOD) * (1 + 0.9 * A.excite);
    A.phase += h * rate;
    A.excite *= Math.exp(-h / 1.4);
    A.hitT += h;
    A.hitAmp = A.hitT < 2.5 ? Math.exp(-3.4 * A.hitT) * Math.cos(15 * A.hitT) : 0;
    A.time += h;

    // ---- body: spring-damper toward the path (or toward the finger while dragging)
    let k = 11, c = 4.6, F;
    if (P.dragging) { k = 46; c = 11.5; }
    P.lureW += ((P.lureOn ? 1 : 0) - P.lureW) * Math.min(1, h * 2.5);           // lure fades in/out smoothly
    const lx = P.lure.x * P.lureW, ly = P.lure.y * P.lureW, lz = P.lure.z * P.lureW;
    const fx = P.dragging ? P.dragTarget.x - P.off.x : lx - P.off.x;
    const fy = P.dragging ? P.dragTarget.y - P.off.y : ly - P.off.y;
    const fz = P.dragging ? P.dragTarget.z - P.off.z : lz - P.off.z;
    F = tmp.set(fx * k - P.vel.x * c, fy * k - P.vel.y * c, fz * k - P.vel.z * c);
    // jet thrust while the bell contracts (small), plus faint life-like drift forces
    const thrust = Math.max(0, Math.cos(A.phase)) * (0.55 + 0.9 * A.excite) * cfg.amp;
    axis.set(0, 1, 0).applyQuaternion(Q);
    F.addScaledVector(axis, thrust * s);
    F.x += Math.sin(A.time * 0.83 + 1.3) * 0.22 * s * cfg.amp; F.z += Math.cos(A.time * 0.61) * 0.18 * s * cfg.amp;
    const fm = F.length(); if (fm > 150) F.multiplyScalar(150 / fm);                   // force clamp
    P.vel.addScaledVector(F, h);
    const sp = P.vel.length(); if (sp > 9) P.vel.multiplyScalar(9 / sp);              // speed clamp
    P.off.addScaledVector(P.vel, h);
    // soft ellipsoid bounds: project back and drop the outward velocity (small restitution)
    const bx = P.bounds.x * s, by = P.bounds.y * s, bz = P.bounds.z * s;
    const ex = P.off.x / bx, ey = P.off.y / by, ez = P.off.z / bz, el = Math.hypot(ex, ey, ez);
    if (el > 1) {
      P.off.set(P.off.x / el, P.off.y / el, P.off.z / el);
      tmp2.set(ex / bx, ey / by, ez / bz).normalize();
      const vn = P.vel.dot(tmp2); if (vn > 0) P.vel.addScaledVector(tmp2, -1.2 * vn);
    }
    // tilt: lean into the motion, spring-damped, limited
    const ttx = clamp(P.vel.z * 0.07, -0.4, 0.4), ttz = clamp(-P.vel.x * 0.07, -0.4, 0.4);
    P.tvx += ((ttx - P.tiltX) * 38 - P.tvx * 7) * h; P.tiltX = clamp(P.tiltX + P.tvx * h, -0.5, 0.5);
    P.tvz += ((ttz - P.tiltZ) * 38 - P.tvz * 7) * h; P.tiltZ = clamp(P.tiltZ + P.tvz * h, -0.5, 0.5);

    // ---- tentacle chains (verlet, inextensible segments, rest-shape spring, drag, small noise)
    bodyPose();
    rootW.set(0, ROOT_Y, 0).multiplyScalar(s).applyQuaternion(Q).add(Pos);
    down.set(0, -1, 0).applyQuaternion(Q);
    const segW = SEG * s;
    for (let ci = 0; ci < CHAINS; ci++) {
      const ch = P.chains[ci], x = ch.x, p = ch.p;
      for (let i = 1; i <= NODES; i++) {
        const stiff = (12 + 44 * Math.pow(1 - i / NODES, 1.4)) * chainK[ci];
        restTarget(i, tmp2);
        const damp = 1 - (1.7 + 2.2 * (i / NODES)) * h * chainD[ci];
        const nx = x[i].x + (x[i].x - p[i].x) * damp + ((tmp2.x - x[i].x) * stiff + Math.sin(A.time * (1.1 + ci * 0.37) + i * 0.8 + ci * 2) * 0.5 * cfg.amp) * h * h;
        const ny = x[i].y + (x[i].y - p[i].y) * damp + ((tmp2.y - x[i].y) * stiff - 0.35 * s) * h * h;
        const nz = x[i].z + (x[i].z - p[i].z) * damp + ((tmp2.z - x[i].z) * stiff + Math.cos(A.time * (0.9 + ci * 0.29) + i * 0.7 + ci) * 0.5 * cfg.amp) * h * h;
        // per-step displacement clamp (speed limit)
        tmp.set(nx - x[i].x, ny - x[i].y, nz - x[i].z);
        const ml = segW * 0.35, dl = tmp.length(); if (dl > ml) tmp.multiplyScalar(ml / dl);
        p[i].copy(x[i]); x[i].add(tmp);
      }
      p[0].copy(x[0]); x[0].copy(rootW);
      // bending stiffness: pull each interior node toward the midpoint of its neighbours (no sharp whip hooks)
      for (let i = 1; i < NODES; i++) { tmp.copy(x[i - 1]).add(x[i + 1]).multiplyScalar(0.5); x[i].lerp(tmp, 0.22); }
      for (let it = 0; it < cfg.iters; it++) {
        for (let i = 1; i <= NODES; i++) {
          tmp.copy(x[i]).sub(x[i - 1]); const len = tmp.length() || 1e-6; const diff = (len - segW) / len;
          if (i - 1 === 0) x[i].addScaledVector(tmp, -diff);
          else { x[i].addScaledVector(tmp, -0.5 * diff); x[i - 1].addScaledVector(tmp, 0.5 * diff); }
        }
        x[0].copy(rootW);
      }
    }
  }

  /* ---------------------------------------------------------- public update (per frame) */
  function update(dtReal, nowT) {
    if (!cfg.enabled) { applyStatic(); return; }
    rageStep(Math.min(dtReal, 0.1));
    A.idleP.set(Math.sin(nowT * 0.43 + 1) * 0.1, Math.sin(nowT * 0.7) * 0.18, 0).multiplyScalar(cfg.amp);
    A.idleRy = Math.sin(nowT * 0.21) * 0.12 * cfg.amp; A.idleRx = Math.sin(nowT * 0.5) * 0.04 * cfg.amp; A.idleRz = Math.sin(nowT * 0.37) * 0.05 * cfg.amp;
    if (!P.ready) resetChains();
    acc += Math.min(dtReal, 0.05); steps = 0;
    while (acc >= cfg.h && steps < MAX_STEPS) { step(cfg.h); acc -= cfg.h; steps++; }
    if (steps === MAX_STEPS) acc = 0;
    stepsLast = steps;
    publish();
  }

  function applyStatic() {      // reduced motion: fixed calm pose, no simulation
    P.off.set(0, 0, 0); P.vel.set(0, 0, 0); P.tiltX = P.tiltZ = 0; A.idleP.set(0, 0, 0); A.idleRx = A.idleRy = A.idleRz = 0;
    uniforms.uPulse.value = 0.35; uniforms.uAmp.value = 0;
    uniforms.uChain.value.forEach(v => v.set(0, 0, 0)); uniforms.uHit.value.w = 0; uniforms.uLag.value.set(0, 0, 0);
    bodyPose(); group.position.copy(Pos); group.quaternion.copy(Q); group.scale.copy(S);
  }

  function publish() {
    bodyPose();
    group.position.copy(Pos); group.quaternion.copy(Q); group.scale.copy(S);
    invQ.copy(Q).invert();
    const s = anchor.s, inv = 1 / s;
    // chain displacement from rest, expressed in model space for the shader
    for (let ci = 0; ci < CHAINS; ci++) {
      for (let i = 0; i <= NODES; i++) {
        restTarget(i, tmp2);
        const d = tmp.copy(P.chains[ci].x[i]).sub(tmp2).applyQuaternion(invQ).multiplyScalar(inv);
        const lim = SEG * i * 0.95; const dl = d.length(); if (dl > lim && lim > 0) d.multiplyScalar(lim / dl);   // stretch guard
        uniforms.uChain.value[ci * (NODES + 1) + i].copy(d);
      }
    }
    const c = Math.sin(A.phase) * 0.5 + 0.5;
    uniforms.uPulse.value = Math.pow(c, 1.3) * (1 + 0.45 * Math.min(1, A.excite)) * cfg.amp;
    uniforms.uAmp.value = cfg.amp; uniforms.uTime.value = A.time;
    uniforms.uLag.value.copy(P.vel).applyQuaternion(invQ).multiplyScalar(0.06 * inv).clampLength(0, 0.25);
    uniforms.uHit.value.set(A.hitLocal.x, A.hitLocal.y, A.hitLocal.z, A.hitAmp);
  }

  /* ---------------------------------------------------------- pointer interaction */
  const spheres = [[0, 0.62, 0, 0.58, 'bell'], [0, -0.1, 0, 0.5, 'bell'], [0, -0.75, 0, 0.45, 'tentacle']];
  const hitOut = { point: V3(), part: '', local: V3(), dist: 0, tNorm: 0 };
  const sph = V3(), oc = V3();
  function hit(ray, pad = 1.0) {           // ray vs three body spheres (generous, forgiving)
    bodyPose(); let best = null;
    for (const [x, y, z, r, part] of spheres) {
      sph.set(x, y, z).multiplyScalar(anchor.s).applyQuaternion(Q).add(Pos);
      const R = r * anchor.s * pad; oc.copy(ray.origin).sub(sph);
      const b = oc.dot(ray.direction), cc = oc.dot(oc) - R * R, disc = b * b - cc;
      if (disc < 0) continue;
      let t = -b - Math.sqrt(disc); if (t < 0) t = -b + Math.sqrt(disc); if (t < 0) continue;
      if (!best || t < best.dist) best = { dist: t, part, c: sph.clone() };
    }
    if (!best) return null;
    hitOut.dist = best.dist; hitOut.part = best.part;
    ray.at(best.dist, hitOut.point);
    hitOut.local.copy(hitOut.point).sub(Pos).applyQuaternion(invQ.copy(Q).invert()).multiplyScalar(1 / anchor.s);
    hitOut.tNorm = clamp((ROOT_Y - hitOut.local.y) / CHAIN_LEN, 0, 1);
    return hitOut;
  }

  function poke(h, strength = 1) {          // gentle impulse at the touched place (clamped)
    bodyPose();
    const s = anchor.s;
    const dir = tmp.copy(Pos).sub(h.point); dir.y += 0.25 * s;
    if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
    dir.normalize();
    const mag = clamp(1.9 * strength, 0, 3.2);
    P.vel.addScaledVector(dir, mag);
    const sp = P.vel.length(); if (sp > 6) P.vel.multiplyScalar(6 / sp);
    A.excite = Math.min(2, A.excite + 0.9 * strength);
    if (h.part === 'bell') {                  // local dent in the bell
      A.hitLocal.copy(h.local); A.hitLocal.y = clamp(A.hitLocal.y, -0.2, 1.05); A.hitT = 0;
    } else {                                  // flick the nearby tentacle nodes
      const idx = Math.round(h.tNorm * NODES);
      for (let ci = 0; ci < CHAINS; ci++) for (let i = Math.max(1, idx - 1); i <= Math.min(NODES, idx + 1); i++) {
        P.chains[ci].p[i].addScaledVector(dir, -0.045 * s * (1 + ci * 0.15));   // moves the previous position -> adds velocity
      }
    }
    kicks++;
    rageHit();
  }

  const plane = new THREE.Plane(), pt = V3();
  function grab(ray, camDir) {
    const h = hit(ray, 1.12); if (!h) return null;
    P.dragging = true;
    plane.setFromNormalAndCoplanarPoint(camDir, h.point);
    P.dragPlane.copy(plane); P.dragHit.copy(h.point); P.dragStartOff.copy(P.off); P.dragTarget.copy(P.off);
    A.excite = Math.min(2, A.excite + 0.5);
    return h;
  }
  function drag(ray) {
    if (!P.dragging) return;
    if (!ray.intersectPlane(P.dragPlane, pt)) return;
    P.dragTarget.copy(P.dragStartOff).add(pt).sub(P.dragHit);
    // keep target inside the allowed space (the sim also clamps; this stops far targets winding up)
    const s = anchor.s, ex = P.dragTarget.x / (P.bounds.x * s), ey = P.dragTarget.y / (P.bounds.y * s), ez = P.dragTarget.z / (P.bounds.z * s), el = Math.hypot(ex, ey, ez);
    if (el > 1) P.dragTarget.multiplyScalar(1 / el);
  }
  function release() { P.dragging = false; }

  function setEnabled(v) { cfg.enabled = v; if (!v) { P.dragging = false; } }
  function setAmplitude(a) { cfg.amp = a; }
  // soft attraction: the jelly drifts toward a world-space offset (relative to its path), bounded by the allowed space
  function setLure(off) {
    if (!off || !cfg.enabled) { P.lureOn = false; return; }
    P.lure.copy(off);
    const bx = P.bounds.x * anchor.s * 0.8, by = P.bounds.y * anchor.s * 0.8, bz = P.bounds.z * anchor.s * 0.8;
    const e = Math.hypot(P.lure.x / bx, P.lure.y / by, P.lure.z / bz); if (e > 1) P.lure.multiplyScalar(1 / e);
    P.lureOn = true;
  }
  // body pulse on demand (greeting / click feedback): a visible contraction + a little jet
  function pulse(a = 1) { if (!cfg.enabled) return; A.excite = Math.max(A.excite, 0.8 * a); A.phase = Math.PI * 1.5 - 0.1; P.vel.y += 0.9 * a; }
  function setDetail(level) { const light = level === 'light'; cfg.h = light ? H_LIGHT : H_FULL; cfg.iters = light ? 4 : 6; cfg.detail = level; }

  return {
    group, anchor, uniforms, update, hit, poke, grab, drag, release, setEnabled, setAmplitude, setDetail, setLure, pulse,
    get dragging() { return P.dragging; },
    set onRage(fn) { R.cb = fn; },
    rageHold(n) { R.hold = n != null; R.count = n || 0; },   // QA only

    materials: mats, boundsScale: P.bounds,
    debug: () => ({ off: P.off.toArray(), vel: P.vel.toArray(), tilt: [P.tiltX, P.tiltZ], excite: A.excite, rage: R.level, rageCount: R.count, flashes: R.flashes, flash: R.flash, lureW: P.lureW, pulse: uniforms.uPulse.value, steps: stepsLast, kicks, dragging: P.dragging,
      chainTip: P.chains.map(c => c.x[NODES].toArray()), segErr: Math.max(...P.chains.map(c => Math.max(...c.x.slice(1).map((n, i) => Math.abs(n.distanceTo(c.x[i]) - SEG * anchor.s))))) }),
    uChainMax: () => Math.max(...uniforms.uChain.value.map(v => v.length())),
    resetChains,
  };
}
