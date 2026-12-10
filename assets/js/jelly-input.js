/* Pointer input for the jellyfish: click/tap = gentle impulse, drag = move inside bounds.
   Mouse: press-and-drag moves, quick click pokes.
   Touch: tap pokes immediately; dragging only in an explicit "drag mode" (so native scrolling is never hijacked). */
import * as THREE from 'three';

const INTERACTIVE = 'a, button, input, select, textarea, label, summary, dialog, [data-no-jelly]';

export function attachJellyInput({ jelly, getCamera, getCanvas, enabled = () => true, onPoke = () => {}, onGrabChange = () => {} }) {
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const camDir = new THREE.Vector3();
  const st = { dragMode: false, active: null, downT: 0, downX: 0, downY: 0, moved: 0, pokedAtDown: false, hitCache: null };

  function setRay(e) {
    const c = getCanvas(), r = c.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const cam = getCamera();
    ray.setFromCamera(ndc, cam);
    return cam;
  }
  const blocked = e => !enabled() || document.querySelector('dialog[open]') || (e.target.closest && e.target.id !== 'planeHit' && e.target.closest(INTERACTIVE));
  const eatClick = e => { e.stopImmediatePropagation(); e.preventDefault(); removeEventListener('click', eatClick, true); };
  const armEatClick = () => { addEventListener('click', eatClick, true); setTimeout(() => removeEventListener('click', eatClick, true), 600); };

  function down(e) {
    if (e.button > 0 || blocked(e) || st.active !== null) return;
    const cam = setRay(e);
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const h = jelly.hit(ray.ray, touch ? 1.35 : 1.12);
    if (!h) return;
    st.downT = performance.now(); st.downX = e.clientX; st.downY = e.clientY; st.moved = 0; st.pokedAtDown = false;
    if (touch && !st.dragMode) {
      jelly.poke(h, 0.9); st.pokedAtDown = true; onPoke(h); if (e.target.id === 'planeHit') armEatClick();          // tap works immediately, scroll is untouched
      return;
    }
    cam.getWorldDirection(camDir);
    if (jelly.grab(ray.ray, camDir)) {
      st.active = e.pointerId; st.hitCache = { point: h.point.clone(), part: h.part, local: h.local.clone(), tNorm: h.tNorm };
      document.documentElement.classList.add('jelly-grab');
      try { e.target.setPointerCapture && e.target.setPointerCapture(e.pointerId); } catch {}
      e.preventDefault(); onGrabChange(true); if (e.target.id === 'planeHit') armEatClick();
    }
  }
  function move(e) {
    if (st.active !== e.pointerId) return;
    st.moved = Math.max(st.moved, Math.hypot(e.clientX - st.downX, e.clientY - st.downY));
    setRay(e); jelly.drag(ray.ray); e.preventDefault();
  }
  function up(e) {
    if (st.active !== e.pointerId) return;
    jelly.release(); st.active = null;
    document.documentElement.classList.remove('jelly-grab'); onGrabChange(false);
    if (st.moved < 6 && performance.now() - st.downT < 320 && st.hitCache) { jelly.poke(st.hitCache, 1); onPoke(st.hitCache); }   // quick click = poke
    st.hitCache = null;
  }
  const cancel = e => { if (st.active === e.pointerId) { jelly.release(); st.active = null; document.documentElement.classList.remove('jelly-grab'); onGrabChange(false); } };

  addEventListener('pointerdown', down, { passive: false });
  addEventListener('pointermove', move, { passive: false });
  addEventListener('pointerup', up);
  addEventListener('pointercancel', cancel);
  return {
    state: st,
    setDragMode(v) { st.dragMode = !!v; document.documentElement.classList.toggle('jelly-mode', st.dragMode); if (!v) { jelly.release(); st.active = null; } },
    dispose() { removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); },
  };
}
