/* =====================================================================
   FLOWSTATE - site controller
   scroll position -> stage value -> one 3D director (space.js).
   Real content, navigation, detail view and form live in HTML.
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const root = document.documentElement;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const params = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/.test(location.hostname);

const ROUTE_STOP = { top: 0, 'o-nama': 1, radovi: 2, usluge: 10, proces: 11, kontakt: 12 };
const works = $$('.work');
const acts = $$('[data-stop]');
let stops = [];                      // measured: {el, i, c, d, tall}
let space = null;                    // 3D director (null in calm / fallback modes)
let target = 0, stage = 0;           // stage target (from scroll) and damped stage
let mode = 'full';                   // 'full' | 'calm' (reduced motion) | 'static' (no WebGL)

history.scrollRestoration = 'auto';
if (reduced.matches) { root.classList.add('rm'); mode = 'calm'; }
reduced.addEventListener?.('change', () => location.reload());

/* ------------------------------------------------------------ measuring */
function measure() {
  stops = acts.map(el => {
    const r = el.getBoundingClientRect();
    return { el, i: +el.dataset.stop, c: r.top + scrollY + r.height / 2, top: r.top + scrollY, h: r.height, d: parseFloat(el.dataset.dwell || '0.22'), dout: el.dataset.dwellOut != null ? parseFloat(el.dataset.dwellOut) : null, din: el.dataset.dwellIn != null ? parseFloat(el.dataset.dwellIn) : null };
  }).sort((a, b) => a.i - b.i);
  if (typeof anchorAbout === 'function') anchorAbout();
}
function stageFromScroll() {
  if (!stops.length) return 0;
  const y = scrollY + innerHeight / 2;
  if (y <= stops[0].c) return 0;
  for (let k = 0; k < stops.length - 1; k++) {
    const a = stops[k], b = stops[k + 1];
    if (y <= b.c) { const f = (y - a.c) / (b.c - a.c); return k + smooth(a.dout ?? a.d, 1 - (b.din ?? b.d), f); }
  }
  return stops.length - 1;
}
function scrollTargetFor(stopIdx) {
  const s = stops.find(x => x.i === stopIdx); if (!s) return 0;
  if (stopIdx === 0) return 0;
  const bar = parseFloat(getComputedStyle(root).getPropertyValue('--bar-h')) || 72;
  return Math.max(0, s.h > innerHeight - bar ? s.top - 8 : s.c - innerHeight / 2);
}
let navLock = null;                    // while a programmatic smooth scroll is flying, do not rewrite the hash
function goToStop(i, { instant = false } = {}) {
  const top = scrollTargetFor(i), smoothly = !(instant || reduced.matches);
  navLock = smoothly ? { y: top, t: performance.now() } : null;
  window.scrollTo({ top, behavior: smoothly ? 'smooth' : 'auto' });
}
['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(ev => addEventListener(ev, () => { navLock = null; }, { passive: true }));
function routeFor(i) { return i <= 0 ? 'top' : i === 1 ? 'o-nama' : i <= 9 ? 'radovi' : i === 10 ? 'usluge' : i === 11 ? 'proces' : 'kontakt'; }

/* ---------------------------------------------------------------- acts */
let activeStop = -1;
function updateActs() {
  const near = Math.round(stage);
  stops.forEach(s => {
    const d = Math.abs(stage - s.i);
    const on = s.el.classList.contains('is-on');
    if (!on && d < 0.42) s.el.classList.add('is-on');
    else if (on && d > 0.58) s.el.classList.remove('is-on');
  });
  if (near !== activeStop && Math.abs(stage - near) < 0.2) {
    activeStop = near;
    const r = routeFor(near);
    $$('.bar__nav a').forEach(a => { if (a.dataset.go === r && r !== 'top') a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  }
  root.classList.toggle('past-hero', stage > 0.18);
  const reading = stage > 0.82 && Math.abs(stage - Math.round(stage)) < 0.38;
  root.classList.toggle('is-reading', reading && near !== 1 && mode === 'full');
  // scrim sits behind the text column of the current act
  if (reading) {
    const w = works.find(x => +x.dataset.stop === near);
    const vx = w ? (w.classList.contains('work--right') ? 24 : 76) : near === 10 ? 62 : near === 11 ? 72 : 28;
    root.style.setProperty('--vx', vx + '%');
  }
  $('#railFill').style.setProperty('--p', (stage / 12).toFixed(4));
}

/* ----------------------------------------------------- hash + history */
let idleTimer = 0, hashLocked = false;
function currentHash() {
  const near = Math.round(stageFromScroll());
  if (near <= 0) return '';
  if (near >= 2 && near <= 9) return '#radovi-' + works[near - 2].dataset.slug;
  return '#' + routeFor(near);
}
function syncHash() {
  if (hashLocked || detailOpen) return;
  if (navLock && performance.now() - navLock.t < 8000 && Math.abs(scrollY - navLock.y) > 6) return;
  navLock = null;
  const h = currentHash();
  if (h === location.hash || (h === '' && !location.hash)) return;
  history.replaceState(history.state, '', location.pathname + location.search + h);
}
function onScrollIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(syncHash, 260); }

function routeFromHash(hash) {
  const h = decodeURIComponent((hash || '').replace(/^#/, ''));
  if (!h) return { type: 'stop', i: 0 };
  if (h.startsWith('projekat-')) { const k = works.findIndex(w => w.dataset.slug === h.slice(9)); if (k >= 0) return { type: 'detail', i: 2 + k, work: works[k] }; }
  if (h.startsWith('radovi-')) { const k = works.findIndex(w => w.dataset.slug === h.slice(7)); if (k >= 0) return { type: 'stop', i: 2 + k }; }
  if (h in ROUTE_STOP) return { type: 'stop', i: ROUTE_STOP[h] };
  return null;
}
function navigateTo(route, { push = false, instant = false } = {}) {
  if (push) history.pushState(null, '', route === 'top' ? location.pathname + location.search : '#' + route);
  goToStop(ROUTE_STOP[route], { instant });
}
$$('[data-go]').forEach(a => a.addEventListener('click', e => {
  const r = a.dataset.go; if (!(r in ROUTE_STOP)) return;
  e.preventDefault();
  closeMenu();
  if (detailOpen) closeDetail(true);
  navigateTo(r, { push: true });
}));
addEventListener('popstate', () => {
  const r = routeFromHash(location.hash);
  if (!r) return;
  if (r.type === 'detail') { goToStop(r.i, { instant: true }); openDetail(r.work, { fromHistory: true }); return; }
  if (detailOpen) closeDetail(true);
  goToStop(r.i);
});

/* ------------------------------------------------------- mobile menu */
const menu = $('#menu'), menuBtn = $('#menuBtn');
function closeMenu() { if (menu.hidden) return; menu.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.setAttribute('aria-label', 'Meni'); document.body.style.overflow = ''; }
menuBtn.addEventListener('click', () => {
  const open = menu.hidden;
  menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open)); menuBtn.setAttribute('aria-label', open ? 'Zatvori meni' : 'Meni');
  document.body.style.overflow = open ? 'hidden' : '';
  if (open) $('a', menu).focus();
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { closeMenu(); menuBtn.focus(); } });

/* -------------------------------------------------------- detail view */
const detail = $('#detail');
let detailOpen = false, detailPushed = false, lastFocus = null;
function openDetail(work, { fromHistory = false } = {}) {
  if (!work) return;
  lastFocus = $('[data-open]', work);          // focus always returns to the visible "Detalji projekta" button
  const ds = work.dataset;
  $('#detailImg').src = ds.img; $('#detailImg').alt = $('.work__fig img', work).alt;
  $('#detailMeta').textContent = $('.work__cat', work).textContent;
  $('#detailTitle').textContent = $('.work__name', work).textContent;
  $('#detailDesc').textContent = $('.work__desc', work).textContent;
  const links = $('#detailLinks'); links.textContent = '';
  if (ds.link) { const a = document.createElement('a'); a.className = 'lnk'; a.href = ds.link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = ds.linkLabel + ' ↗'; links.appendChild(a); }
  else if (ds.soon === '1') { const s = document.createElement('span'); s.className = 'soon'; s.textContent = 'Uskoro online'; links.appendChild(s); }
  else { const a = document.createElement('a'); a.className = 'lnk'; a.href = '#kontakt'; a.textContent = 'Započni projekat →'; a.addEventListener('click', e => { e.preventDefault(); closeDetail(true); navigateTo('kontakt', { push: true }); }); links.appendChild(a); }
  const sbw = innerWidth - document.documentElement.clientWidth;
  root.style.setProperty('--sbw', sbw + 'px'); root.classList.add('modal-open');
  if (!detail.open) detail.showModal();
  detailOpen = true;
  if (!fromHistory) { history.pushState({ detail: ds.slug }, '', '#projekat-' + ds.slug); detailPushed = true; }
  else detailPushed = true;
}
function closeDetail(silent = false) {
  if (!detailOpen) return;
  detailOpen = false;
  if (detail.open) detail.close();
  root.classList.remove('modal-open');
  if (!silent && detailPushed) { detailPushed = false; history.back(); }
  else if (/^#projekat-/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#radovi-' + location.hash.slice(10));
  detailPushed = false;
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
}
detail.addEventListener('click', e => { if (e.target === detail || e.target.closest('[data-close]')) closeDetail(); });
detail.addEventListener('cancel', e => { e.preventDefault(); closeDetail(); });
works.forEach(w => $('[data-open]', w).addEventListener('click', () => openDetail(w)));

/* --------------------------------------------------- contact form */
(function initForm() {
  const form = $('#contactForm'), notice = $('[data-form-notice]'); if (!form) return;
  const ENDPOINT = 'https://formsubmit.co/ajax/flowstate.srbija@gmail.com';
  const btn = $('button[type="submit"]', form);
  // local development NEVER posts to the real endpoint (no real inquiries from tests)
  const testMode = LOCAL || params.get('form') === 'test';
  const say = (m, c) => { notice.className = 'form__notice' + (c ? ' ' + c : ''); notice.textContent = m; };
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!form.checkValidity()) { say('Dodaj ime, ispravan email, uslugu i poruku, pa probaj ponovo.', 'is-err'); form.reportValidity(); return; }
    const data = Object.fromEntries(new FormData(form).entries());
    data._subject = 'FLOWSTATE upit - ' + data.service + ' (' + data.name + ')'; data._template = 'table'; data._captcha = 'false';
    btn.disabled = true; say('Šaljem...');
    try {
      if (testMode) {
        await new Promise(r => setTimeout(r, 500));
        if (params.get('form') === 'fail') throw new Error('test: simulirana greška');
        window.__lastFormTest = data;                     // visible to QA, never leaves the browser
        form.reset();
        say('TEST REŽIM: upit nije poslat nikome. U produkciji bi stigao na email studija.', 'is-ok');
        return;
      }
      const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || String(out.success) !== 'true') throw new Error(out.message || ('HTTP ' + res.status));
      form.reset(); say('Hvala! Upit je poslat - javljamo se u roku od dva radna dana.', 'is-ok');
    } catch (err) {
      const body = 'Ime: ' + data.name + '\nFirma: ' + (data.company || '-') + '\nEmail: ' + data.email + '\nTelefon: ' + (data.phone || '-') + '\nUsluga: ' + data.service + '\n\n' + data.message;
      notice.className = 'form__notice is-err';
      notice.textContent = 'Slanje nije uspelo' + (err && err.message ? ' (' + err.message + ')' : '') + '. ';
      const a = document.createElement('a');
      a.href = 'mailto:flowstate.srbija@gmail.com?subject=' + encodeURIComponent(data._subject) + '&body=' + encodeURIComponent(body);
      a.textContent = 'Pošalji isti upit mejlom'; a.style.cssText = 'color:inherit;text-decoration:underline;font-weight:600';
      notice.appendChild(a);
    } finally { btn.disabled = false; }
  });
})();
$$('[data-year]').forEach(y => { y.textContent = new Date().getFullYear(); });

/* ----------------------------------------------- services constellation (services as stars) */
(function initConstellation() {
  const box = $('.const'); if (!box) return;
  const stars = $$('.star', box), svg = $('.const__svg', box), NS = 'http://www.w3.org/2000/svg';
  const lines = JSON.parse(box.dataset.links || '[]').map(([a, b]) => { const el = document.createElementNS(NS, 'line'); svg.appendChild(el); return { a, b, el }; });
  const cur = document.createElementNS(NS, 'line'); cur.setAttribute('class', 'const__cur'); svg.appendChild(cur);
  const mobile = () => matchMedia('(max-width: 760px), (max-aspect-ratio: 4/5)').matches;
  let tx = 0, ty = 0, px = 0, py = 0, mx = -1e3, my = -1e3, over = -1, pin = -1, vis = false, raf = 0;
  const pos = stars.map(() => [0, 0]);
  const frame = t => {
    raf = vis ? requestAnimationFrame(frame) : 0;
    if (mobile()) return;
    const still = reduced.matches;
    px += (tx - px) * 0.08; py += (ty - py) * 0.08;
    stars.forEach((n, i) => {
      const z = +n.dataset.z, li = n.parentElement, lx = n.classList.contains('star--l');
      const dx = still ? 0 : px * z * 34 + Math.sin(t / 1700 + i * 1.7) * 5, dy = still ? 0 : py * z * 34 + Math.cos(t / 2100 + i * 2.3) * 5;
      n.style.setProperty('--tx', dx.toFixed(1) + 'px'); n.style.setProperty('--ty', dy.toFixed(1) + 'px');
      // dot centre in box coordinates (CSS anchors the star at -14px / +14px with 10px padding and a 12px dot)
      pos[i][0] = li.offsetLeft + dx + (lx ? -2 : 2); pos[i][1] = li.offsetTop + dy;
    });
    lines.forEach(l => { const A = pos[l.a], B = pos[l.b]; l.el.setAttribute('x1', A[0]); l.el.setAttribute('y1', A[1]); l.el.setAttribute('x2', B[0]); l.el.setAttribute('y2', B[1]); });
    // a faint thread from the pointer to the nearest star
    let best = -1, bd = 1e9;
    stars.forEach((n, i) => { const d = Math.hypot(pos[i][0] - mx, pos[i][1] - my); if (d < bd) { bd = d; best = i; } });
    if (best >= 0 && bd < 280 && !still) { cur.setAttribute('x1', pos[best][0]); cur.setAttribute('y1', pos[best][1]); cur.setAttribute('x2', mx); cur.setAttribute('y2', my); cur.style.opacity = String(Math.min(1, (280 - bd) / 160)); }
    else cur.style.opacity = '0';
  };
  const run = () => { if (!raf && vis) raf = requestAnimationFrame(frame); };
  new IntersectionObserver(es => { vis = es[0].isIntersecting; run(); }, { threshold: 0 }).observe(box);
  const host = box.parentElement;
  host.addEventListener('pointermove', e => {
    const R = box.getBoundingClientRect();
    tx = (e.clientX - R.left) / R.width - 0.5; ty = (e.clientY - R.top) / R.height - 0.5; mx = e.clientX - R.left; my = e.clientY - R.top;
  });
  host.addEventListener('pointerleave', () => { tx = ty = 0; mx = my = -1e3; });
  const show = () => {                       // what is lit: the hovered star, else the pinned one
    const i = over >= 0 ? over : pin;
    box.style.setProperty('--hc', i >= 0 ? stars[i].dataset.accent : '#8fa8ff');
    lines.forEach(l => l.el.classList.toggle('is-hot', i >= 0 && (l.a === i || l.b === i)));
    if (space) space.setAccent(i >= 0 ? stars[i].dataset.accent : null, i >= 0 ? 0.85 : 0);
  };
  stars.forEach((n, i) => {
    n.addEventListener('pointerenter', () => { over = i; show(); }); n.addEventListener('pointerleave', () => { over = -1; show(); });
    n.addEventListener('focus', () => { over = i; show(); }); n.addEventListener('blur', () => { over = -1; show(); });
    n.addEventListener('click', () => {      // click / tap pins the details (second click unpins)
      pin = pin === i ? -1 : i;
      stars.forEach((o, k) => { o.classList.toggle('is-pin', k === pin); o.setAttribute('aria-expanded', String(k === pin)); });
      show();
    });
  });
})();

/* ----------------------------------------------- O nama: facts swing around the jelly on an orbit, tied to it by threads */
function initOrbit() {
  const box = $('[data-orbit]'); if (!box) return;
  const svg = $('.orbit__svg', box), NS = 'http://www.w3.org/2000/svg', facts = $$('.fact', box);
  const sats = facts.map((el, i) => {
    const tie = document.createElementNS(NS, 'line'); tie.setAttribute('class', 'orbit__tie'); svg.appendChild(tie);
    return { el, tie, a: (+el.dataset.a) * Math.PI / 180, ph: i * 2.1, t: i * 5, hot: false };
  });
  const small = () => matchMedia('(max-width: 760px), (max-aspect-ratio: 4/5)').matches;
  let W = 0, H = 0, vis = false, raf = 0, last = 0, px = 0, py = 0, tx = 0, ty = 0;
  const place = dt => {
    const sm = small(), rx = W * (sm ? 0.31 : 0.4), ry = H * (sm ? 0.36 : 0.4), amp = sm ? 0.2 : 0.3, still = reduced.matches;
    sats.forEach((o, i) => {
      if (!o.hot && !still) o.t += dt;
      const th = o.a + (still ? 0 : amp * Math.sin(o.t * 0.42 + o.ph)), br = 1 + (still ? 0 : 0.05 * Math.sin(o.t * 0.31 + o.ph * 1.7));
      const x = Math.cos(th) * rx * br + (still ? 0 : px * 16 * (i + 1) / 2), y = Math.sin(th) * ry * br + (still ? 0 : py * 12 * (i + 1) / 2);
      o.el.style.setProperty('--x', x.toFixed(1) + 'px'); o.el.style.setProperty('--y', y.toFixed(1) + 'px');
      // thread from the jelly's edge to the edge of the text
      const d = Math.hypot(x, y) || 1, w = o.el.offsetWidth / 2 + 12, h = o.el.offsetHeight / 2 + 10;
      const k = Math.min(w / (Math.abs(x) || 1e-3), h / (Math.abs(y) || 1e-3)), edge = Math.min(d * 0.3, sm ? 62 : 90);
      o.tie.setAttribute('x1', W / 2 + (x / d) * edge); o.tie.setAttribute('y1', H / 2 + (y / d) * edge);
      o.tie.setAttribute('x2', W / 2 + x - x * k); o.tie.setAttribute('y2', H / 2 + y - y * k);
    });
  };
  const frame = t => {
    raf = vis && !reduced.matches ? requestAnimationFrame(frame) : 0;
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
    px += (tx - px) * 0.06; py += (ty - py) * 0.06;
    place(dt);
  };
  const size = () => { W = box.clientWidth; H = box.clientHeight; place(0); };
  size(); addEventListener('resize', size); if (document.fonts) document.fonts.ready.then(size);
  new IntersectionObserver(es => { vis = es[0].isIntersecting; if (vis && !raf && !reduced.matches) raf = requestAnimationFrame(frame); }, { threshold: 0 }).observe(box);
  const host = box.closest('.act');
  host.addEventListener('pointermove', e => { const R = box.getBoundingClientRect(); tx = (e.clientX - R.left) / R.width - 0.5; ty = (e.clientY - R.top) / R.height - 0.5; });
  host.addEventListener('pointerleave', () => { tx = ty = 0; });
  sats.forEach(o => {
    const on = v => { o.hot = v; o.el.classList.toggle('is-hot', v); o.tie.classList.toggle('is-hot', v); };
    o.el.addEventListener('pointerenter', () => on(true)); o.el.addEventListener('pointerleave', () => on(false));
  });
}
initOrbit();

/* the jelly sits where the orbit is: tell the 3D scene where the stage centre lands on screen once the act is settled */
let anchorKey = '';
function anchorAbout() {
  const box = $('[data-orbit]'); if (!box || !space || !space.setAnchor || !stops.length) return;
  const R = box.getBoundingClientRect(), cy = R.top + scrollY + R.height / 2 - scrollTargetFor(1);
  const nx = ((R.left + R.width / 2) / innerWidth) * 2 - 1, ny = 1 - (cy / innerHeight) * 2;
  // Usluge / Proces: on wide screens the content column is centred, so the jelly follows the heading column instead of a fixed % of the screen
  const hs = $('.svc__head'), hp = $('.proc__head');
  const x10 = hs ? ((hs.getBoundingClientRect().left + 150) / innerWidth) * 2 - 1 : -0.7;
  const x11 = hp ? ((hp.getBoundingClientRect().left + hp.getBoundingClientRect().width / 2) / innerWidth) * 2 - 1 : -0.52;
  const key = [nx, ny, x10, x11].map(v => v.toFixed(3)).join('|');
  if (key !== anchorKey) { anchorKey = key; space.setAnchors({ 1: { x: nx, y: ny }, 10: { x: x10 }, 11: { x: x11 } }); }
}

/* ----------------------------------------------- Proces: the thread fills with scroll, steps ignite one by one */
(function initSteps() {
  const list = $('[data-steps]'); if (!list) return;
  const act = list.closest('.act'), steps = $$('.step', list);
  let queued = false, accN = -1;
  const calc = () => {
    queued = false;
    if (root.classList.contains('rm') || root.classList.contains('no-3d')) return;
    const dots = steps.map(s => s.offsetTop + 11), y0 = dots[0], len = dots[dots.length - 1] - y0;
    const ref = innerHeight * 0.62 - list.getBoundingClientRect().top;
    list.style.setProperty('--y0', y0 + 'px'); list.style.setProperty('--len', len + 'px');
    list.style.setProperty('--fill', Math.max(0, Math.min(len, ref - y0)).toFixed(1) + 'px');
    let n = -1; dots.forEach((d, i) => { if (ref >= d) n = i; });
    steps.forEach((s, i) => s.classList.toggle('is-lit', i <= n));
    const want = act.classList.contains('is-on') ? n : -1;
    if (want !== accN && space) { accN = want; space.setAccent(want >= 0 ? steps[want].style.getPropertyValue('--c').trim() : null, want >= 0 ? 0.55 : 0); }
  };
  const q = () => { if (!queued) { queued = true; requestAnimationFrame(calc); } };
  addEventListener('scroll', q, { passive: true }); addEventListener('resize', q); addEventListener('load', q); q();
})();

/* ============================================================== 3D boot */
function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
function fallbackStatic(reason) {
  console.warn('[flowstate] static fallback:', reason);
  space = null; mode = 'static';
  root.classList.add('no-3d'); root.classList.remove('is-ready');
  measure();
}

const hit = document.createElement('button');
hit.id = 'planeHit'; hit.type = 'button'; hit.tabIndex = -1; hit.setAttribute('aria-hidden', 'true');
document.body.appendChild(hit);
let hoverWi = -1;
function glassHover(wi, on, e) {
  if (!space || wi < 0) return;
  let u = 0.5, v = 0.5;
  if (e) { const r = hit.getBoundingClientRect(); if (r.width > 0) { u = (e.clientX - r.left) / r.width; v = 1 - (e.clientY - r.top) / r.height; } }
  space.setHover(wi, on, u, v);
}
hit.addEventListener('pointerenter', e => { if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return; hoverWi = Math.round(stage) - 2; glassHover(hoverWi, true, e); });
hit.addEventListener('pointerleave', e => { glassHover(hoverWi, false); hoverWi = -1; });
works.forEach((w, i) => {                                   // keyboard users get the same reveal
  w.addEventListener('focusin', () => glassHover(i, true));
  w.addEventListener('focusout', () => glassHover(i, false));
});
hit.addEventListener('click', () => { const w = works.find(x => +x.dataset.stop === Math.round(stage)); if (w) openDetail(w); });

let px = 0, py = 0, tpx = 0, tpy = 0;
addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; tpx = (e.clientX / innerWidth) * 2 - 1; tpy = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });


/* ------------------------------------------- home: logo + hero buttons talk to the scene */
const heroBtns = Array.from(document.querySelectorAll('[data-hero]'));
const barLogo = document.querySelector('.bar__logo');
const HERO_ACCENT = { radovi: '#4f7bff', kontakt: '#a46bff' };
function centerOf(el) { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
heroBtns.forEach(b => {
  const key = b.dataset.hero;
  const on = e => { if (!space || mode !== 'full' || stage > 0.7) return; if (e.pointerType === 'touch') return; const [x, y] = centerOf(b); space.heroLure(x, y); space.setAccent(HERO_ACCENT[key], 0.55); };
  const off = () => { if (!space) return; space.heroLure(null); space.setAccent(null, 0); b.style.transform = ''; };
  b.addEventListener('pointerenter', on); b.addEventListener('pointerleave', off);
  b.addEventListener('focus', () => { if (!space || mode !== 'full') return; const [x, y] = centerOf(b); space.heroLure(x, y); space.setAccent(HERO_ACCENT[key], 0.55); });
  b.addEventListener('blur', off);
  b.addEventListener('pointermove', e => {                          // magnetic pull + light follows the cursor
    if (e.pointerType === 'touch') return;
    const r = b.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    b.style.setProperty('--mx', (e.clientX - r.left) + 'px'); b.style.setProperty('--my', (e.clientY - r.top) + 'px');
    if (!reduced.matches) b.style.transform = `translate(${(dx * 0.12).toFixed(1)}px, ${(dy * 0.2).toFixed(1)}px)`;
  });
  b.addEventListener('click', () => { if (space && mode === 'full') { space.burst(3); space.heroLure(null); } });
});
if (barLogo) {
  const greet = () => { if (space && mode === 'full' && stage < 1.2) space.burst(1); };
  barLogo.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') greet(); });
  barLogo.addEventListener('focus', greet);
  barLogo.addEventListener('click', () => { if (space && mode === 'full') space.burst(4); });
}

/* ------------------------------------------- jellyfish interaction (click / tap / drag) */
let jellyInput = null;
const jbtn = document.createElement('button');
jbtn.id = 'jellyBtn'; jbtn.type = 'button'; jbtn.hidden = true; jbtn.setAttribute('aria-pressed', 'false');
jbtn.innerHTML = '<span>Pomeraj meduzu</span>';
document.body.appendChild(jbtn);
function setJellyMode(on) {
  if (!jellyInput) return;
  jellyInput.setDragMode(on);
  jbtn.setAttribute('aria-pressed', String(on));
  jbtn.firstChild.textContent = on ? 'Gotovo - vrati skrol' : 'Pomeraj meduzu';
}
jbtn.addEventListener('click', () => setJellyMode(jbtn.getAttribute('aria-pressed') !== 'true'));
addEventListener('keydown', e => { if (e.key === 'Escape' && jbtn.getAttribute('aria-pressed') === 'true') setJellyMode(false); });
// easter egg: poke the jelly 10x fast -> it turns redder with every click, then a red flash (no explosion)
const rage = document.createElement('div'); rage.id = 'rage'; rage.setAttribute('aria-hidden', 'true'); document.body.appendChild(rage);
function initRage() {
  space.jelly.onRage = (level, flash, burst) => {
    if (burst) { const j = space.jellyScreen(); rage.style.setProperty('--rx', j.x + 'px'); rage.style.setProperty('--ry', j.y + 'px'); }
    rage.style.setProperty('--lv', level.toFixed(3)); rage.style.setProperty('--fl', flash.toFixed(3));
  };
}
async function initJellyInput() {
  initRage();
  const mod = await import('./jelly-input.js');
  jellyInput = mod.attachJellyInput({ jelly: space.jelly, getCamera: () => space.camera, getCanvas: () => $('#space'), enabled: () => !!space && mode === 'full' && !menuOpen() });
}
const menuOpen = () => !menu.hidden;
const COARSE = matchMedia('(pointer: coarse)').matches;
function updateJellyBtn() {                         // touch only: explicit drag mode, offered only while the jelly is on screen
  if (!COARSE || !space || mode !== 'full') { jbtn.hidden = true; return; }
  const j = space.jellyScreen();
  const show = j.visible && !detailOpen && menu.hidden;
  if (!show && jbtn.getAttribute('aria-pressed') === 'true') setJellyMode(false);
  jbtn.hidden = !show;
}

let lastT = 0, rafId = 0, frames = 0, slow = 0, fpsEl = null, fpsAcc = 0, fpsN = 0, lastW = 0, lastH = 0;
const debug = params.has('debug');
function frame(t) {
  rafId = requestAnimationFrame(frame);
  const dt = Math.min(0.05, lastT ? (t - lastT) / 1000 : 0.016); lastT = t;
  target = stageFromScroll();
  stage += (target - stage) * (1 - Math.exp(-4.2 * dt));
  if (Math.abs(target - stage) < 0.0004) stage = target;
  px += (tpx - px) * (1 - Math.exp(-2.4 * dt)); py += (tpy - py) * (1 - Math.exp(-2.4 * dt));
  updateActs();
  space.setStage(stage);
  const calm = 1 - clamp(Math.abs(stage - Math.round(stage)) * 3, 0, 1);
  space.setCalm(calm);
  space.setReading(stage > 0.85 && stage < 9.6 ? calm : 0);
  { const k = Math.round(stage); space.setTail(k >= 10 && Math.abs(stage - k) < 0.5 ? Math.max(0, scrollY - scrollTargetFor(k)) * (1 - Math.abs(stage - k) * 2) : 0); }
  space.setPointer(px, py);
  space.render(dt);
  if ((frames & 7) === 0) updateJellyBtn();
  // click target over the 3D project screen
  const near = Math.round(stage), wi = near - 2;
  if (wi >= 0 && wi < works.length && Math.abs(stage - near) < 0.18 && space.state.s > 1.5) {
    const r = space.projectRect(wi);
    if (r.visible) { hit.style.width = r.w + 'px'; hit.style.height = r.h + 'px'; hit.style.transform = `translate(${r.x}px,${r.y}px)`; hit.setAttribute('aria-label', 'Otvori detalje: ' + works[wi].querySelector('.work__name').textContent); hit.classList.add('is-on'); }
    else hit.classList.remove('is-on');
  } else hit.classList.remove('is-on');
  if (hoverWi >= 0 && !hit.classList.contains('is-on')) { glassHover(hoverWi, false); hoverWi = -1; }
  // adaptive quality: step down once if the first seconds are clearly slow
  frames++;
  if (frames > 40 && frames < 400) { slow += dt > 0.034 ? 1 : 0; if (frames === 399 && slow > 120) { const stepped = space.degrade(); if (stepped) console.info('[flowstate] adaptive quality step', space.info()); } }
  if (debug) { fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { fpsEl.textContent = (fpsN / fpsAcc).toFixed(0) + ' fps  ' + JSON.stringify(space.info()); fpsAcc = 0; fpsN = 0; } }
}
function start() { if (!rafId && space) { lastT = 0; rafId = requestAnimationFrame(frame); } }
function stop() { cancelAnimationFrame(rafId); rafId = 0; }
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });

function sizeCanvas() {
  const c = $('#space');
  const w = c.clientWidth, h = c.clientHeight;
  // ignore small height-only changes (mobile URL bar) so the scene does not re-layout / jump
  if (lastW && w === lastW && Math.abs(h - lastH) < 140) return;
  lastW = w; lastH = h;
  space.resize(w, h);
}

async function bootSpace() {
  if (!webglOK()) return fallbackStatic('WebGL not available');
  try {
    const mod = await import('./space.js');
    const tier = params.get('tier') || mod.pickTier();
    const canvas = $('#space');
    space = await mod.createSpace(canvas, { tier });
    window.__space = space;
    anchorAbout();
    space.setProjects(works.map(w => ({ src: w.dataset.img, ar: parseFloat(w.dataset.par || w.dataset.ar), texAr: parseFloat(w.dataset.ar), logo: w.dataset.logo || '', glass: w.dataset.glass === '1' })));
    space.setAutoReveal(matchMedia('(hover: none)').matches);
    sizeCanvas();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); fallbackStatic('context lost'); });
    if (mode === 'calm') {
      space.jelly.setEnabled(false); space.jelly.setAmplitude(0); space.setGlass(false); space.setMeteors(false);
      // reduced motion: one calm still frame, same aesthetic, no camera travel, no idle motion
      space.renderStill(1, 1.6);
      root.classList.add('is-ready');
      addEventListener('resize', () => { lastW = 0; sizeCanvas(); space.renderStill(1, 1.6); });
      return;
    }
    if (debug) { fpsEl = document.createElement('div'); fpsEl.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;font:11px monospace;color:#8fa8ff;background:rgba(0,0,0,.5);padding:4px 6px'; document.body.appendChild(fpsEl); }
    stage = target = stageFromScroll();
    space.setStage(stage); space.render(0.016);
    root.classList.add('is-ready');
    initJellyInput();
    start();
    let rt = 0;
    addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { measure(); sizeCanvas(); }, 120); });
    addEventListener('orientationchange', () => { lastW = 0; setTimeout(() => { measure(); sizeCanvas(); }, 250); });
  } catch (err) {
    fallbackStatic(err && err.message ? err.message : err);
  }
}

/* ----------------------------------------------------------- start up */
measure();
addEventListener('scroll', onScrollIdle, { passive: true });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { measure(); });
new ResizeObserver(() => measure()).observe(document.querySelector('main'));

const initial = routeFromHash(location.hash);
if (initial && initial.i > 0) {
  requestAnimationFrame(() => { goToStop(initial.i, { instant: true }); if (initial.type === 'detail') { history.replaceState(null, '', '#radovi-' + initial.work.dataset.slug); history.pushState({ detail: initial.work.dataset.slug }, '', '#projekat-' + initial.work.dataset.slug); detailPushed = true; openDetail(initial.work, { fromHistory: true }); } });
}
if (reduced.matches && !initial) { /* calm mode keeps natural top */ }
if (reduced.matches || !webglOK()) {
  // calm / static modes: all acts visible, content-first layout
  if (!webglOK()) fallbackStatic('WebGL not available'); else bootSpace();
  if (reduced.matches) $$('.act').forEach(a => a.classList.add('is-on'));
} else bootSpace();

// QA hooks
window.__site = { scrollToStage(v) { const k = clamp(Math.floor(v), 0, stops.length - 2), fr = v - k, a = stops[k], b = stops[k + 1]; let lo = 0, hi = 1; for (let n = 0; n < 40; n++) { const m = (lo + hi) / 2; if (smooth(a.dout ?? a.d, 1 - (b.din ?? b.d), m) < fr) lo = m; else hi = m; } window.scrollTo(0, a.c + lo * (b.c - a.c) - innerHeight / 2); }, snap() { stage = target = stageFromScroll(); updateActs(); if (space) { space.setStage(stage); space.state.reading = space.state.readingT; } }, get stage() { return stage; }, get target() { return target; }, goToStop, stopsInfo: () => stops.map(s => ({ i: s.i, c: Math.round(s.c), h: Math.round(s.h) })), get mode() { return mode; } };
