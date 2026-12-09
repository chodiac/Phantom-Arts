/* =====================================================================
   FLOWSTATE - v2 (clean redesign)
   GSAP + ScrollTrigger + Lenis. Plain script, no build step.
   ===================================================================== */
(() => {
  'use strict';

  const $  = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp  = (a, b, t) => a + (b - a) * t;
  const easeIO = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const root = document.documentElement;
  const hasGSAP = !!(window.gsap && window.ScrollTrigger);
  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  // motion stays on regardless of the OS setting (opt out with ?reduce)
  const REDUCE = /[?&]reduce\b/.test(location.search);

  const loaderEl = $('#loader');
  const finishLoader = () => {
    if (loaderEl) loaderEl.classList.add('is-done');
    document.body.classList.remove('is-loading');
  };

  if (!hasGSAP) {            // CDN blocked / offline: show the page as plain static content
    root.classList.add('js-failed');
    finishLoader();
    initFormOnly();
    return;
  }

  const ST = ScrollTrigger;
  gsap.registerPlugin(ST);
  ST.config({ ignoreMobileResize: true });
  root.classList.add('js');
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  let lenis = null;
  const safe = fn => { try { fn(); } catch (err) { console.error('[flowstate]', fn.name, err); } };

  /* ================================================================
     SMOOTH SCROLL + ANCHORS
     ================================================================ */
  function initScroll() {
    if (window.Lenis && !REDUCE) {
      lenis = new Lenis({
        duration: 1.1,
        easing: t => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
      });
      lenis.on('scroll', ST.update);
      gsap.ticker.add(t => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
    }
    window.lenisRef = lenis;

    $$('a[href^="#"]').forEach(a => {
      a.addEventListener('click', e => {
        const id = a.getAttribute('href');
        if (!id || id === '#') return;
        const target = id === '#top' ? 0 : $(id);
        if (target === null) return;
        e.preventDefault();
        setMenu(false);
        goTo(target);
      });
    });
    const back = $('[data-back-top]');
    if (back) back.addEventListener('click', () => goTo(0));
  }
  function goTo(target, immediate) {
    const y = typeof target === 'number' ? target : target.getBoundingClientRect().top + window.scrollY;
    if (immediate) {
      if (lenis) { lenis.resize(); lenis.scrollTo(y, { immediate: true, force: true }); }
      window.scrollTo(0, y);
      ST.update();
    } else if (lenis) lenis.scrollTo(y, { duration: 1.4 });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  }

  /* ================================================================
     NAV + MOBILE MENU + PROGRESS
     ================================================================ */
  let menuOpen = false;
  function setMenu(open) {
    const nav = $('#nav'), menu = $('#menu'), burger = $('#navBurger');
    if (!menu || menuOpen === open) return;
    menuOpen = open;
    nav.classList.toggle('is-open', open);
    menu.classList.toggle('is-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    burger.setAttribute('aria-expanded', String(open));
    if (open) { nav.classList.remove('is-hidden'); lenis ? lenis.stop() : (document.body.style.overflow = 'hidden'); }
    else { lenis ? lenis.start() : (document.body.style.overflow = ''); }
  }
  function initNav() {
    const nav = $('#nav'), burger = $('#navBurger');
    burger.addEventListener('click', () => setMenu(!menuOpen));
    window.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

    ST.create({
      start: 0, end: 'max',
      onUpdate: self => {
        if (menuOpen) return;
        const y = self.scroll();
        if (y > 260 && self.direction === 1) nav.classList.add('is-hidden');
        else if (self.direction === -1 || y <= 260) nav.classList.remove('is-hidden');
      },
    });

    $$('[data-nav]').forEach(sec => {
      const link = $('.nav__links a[href="#' + sec.dataset.nav + '"]');
      if (!link) return;
      ST.create({ trigger: sec, start: 'top 55%', end: 'bottom 55%', onToggle: s => link.classList.toggle('is-on', s.isActive) });
    });

    const bar = $('[data-progress]');
    ST.create({ start: 0, end: 'max', onUpdate: self => { bar.style.transform = 'scaleX(' + self.progress + ')'; } });
  }

  /* ================================================================
     TEXT HELPERS
     ================================================================ */
  function splitNode(node, wrap) {
    Array.from(node.childNodes).forEach(child => {
      if (child.nodeType === 3) {
        const f = document.createDocumentFragment();
        child.textContent.split(/(\s+)/).forEach(p => {
          if (!p) return;
          if (/^\s+$/.test(p)) { f.appendChild(document.createTextNode(' ')); return; }
          f.appendChild(wrap(p));
        });
        node.replaceChild(f, child);
      } else if (child.nodeType === 1) {
        if (child.classList.contains('grad')) child.classList.add('is-split');
        splitNode(child, wrap);
      }
    });
  }
  const maskWord = txt => {
    const o = document.createElement('span'); o.className = 'sw';
    const i = document.createElement('span'); i.className = 'wi'; i.textContent = txt;
    o.appendChild(i); return o;
  };
  const plainWord = txt => {
    const w = document.createElement('span'); w.className = 'wd'; w.textContent = txt; return w;
  };

  function initText() {
    // headings: words rise out of a mask
    $$('[data-split]').forEach(el => {
      splitNode(el, maskWord);
      const words = $$('.wi', el);
      gsap.set(words, { yPercent: 112 });
      ST.create({
        trigger: el, start: 'top 88%', once: true,
        onEnter: () => gsap.to(words, { yPercent: 0, duration: 1.05, ease: 'power4.out', stagger: 0.055 }),
      });
    });

    // generic fade-ups
    const items = $$('[data-reveal]');
    gsap.set(items, { opacity: 0, y: 34 });
    ST.batch(items, {
      start: 'top 90%', once: true,
      onEnter: b => gsap.to(b, { opacity: 1, y: 0, duration: 1, ease: 'power3.out', stagger: 0.09, overwrite: true }),
    });

    // intro statement: words light up as you scroll
    const lead = $('[data-scrub-words]');
    if (lead) {
      splitNode(lead, plainWord);
      gsap.fromTo($$('.wd', lead), { opacity: 0.16 }, {
        opacity: 1, ease: 'none', stagger: 0.12,
        scrollTrigger: { trigger: lead, start: 'top 82%', end: 'bottom 48%', scrub: true },
      });
    }

    // counters
    $$('[data-count]').forEach(el => {
      const target = parseFloat(el.dataset.count), o = { v: 0 };
      el.textContent = '0';
      ST.create({
        trigger: el, start: 'top 90%', once: true,
        onEnter: () => gsap.to(o, { v: target, duration: 1.6, ease: 'power2.out', onUpdate: () => { el.textContent = Math.round(o.v); } }),
      });
    });
  }

  /* ================================================================
     MAGNETIC BUTTONS
     ================================================================ */
  function initMagnetic() {
    if (isTouch) return;
    $$('[data-magnetic]').forEach(el => {
      const xTo = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'elastic.out(1,0.55)' });
      const yTo = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'elastic.out(1,0.55)' });
      el.addEventListener('pointermove', e => {
        const r = el.getBoundingClientRect();
        xTo((e.clientX - (r.left + r.width / 2)) * 0.28);
        yTo((e.clientY - (r.top + r.height / 2)) * 0.28);
      });
      el.addEventListener('pointerleave', () => { xTo(0); yTo(0); });
    });
  }

  /* ================================================================
     HERO - fullscreen video -> rounded square in the intro section
     ================================================================ */
  let heroVideoCtl = null;
  function initHero() {
    const media = $('#heroMedia'), video = $('#heroVideo');
    const slot = $('#heroSlot'), intro = $('#studio'), hero = $('#hero');
    const stage = $('.hero__stage'), copy = $('[data-hero-copy]');
    const fadeWrap = $('[data-hero-wrap]'), mid = $('[data-hero-mid]');
    if (!media || !slot || !hero) return;

    gsap.set($$('.hero__chip, [data-hero-fade]'), { opacity: 0 });
    gsap.set($$('.ln__i'), { yPercent: 112 });
    let landed = false, progress = 0;
    let start = { w: 0, h: 0 }, end = { top: 0, left: 0, w: 0, h: 0 };

    /* ---- video: plays through once, then only two frozen frames ---- */
    let started = false, hasPlayedOnce = false;
    const play = () => { const p = video.play(); if (p && p.catch) p.catch(() => {}); };
    const freezeAt = t => {
      video.pause();
      if (Number.isFinite(video.duration)) video.currentTime = t;
      else video.addEventListener('loadedmetadata', () => { video.currentTime = t; }, { once: true });
    };
    const atEnd = () => freezeAt(Math.max(0, (video.duration || 0) - 0.04));
    video.addEventListener('ended', () => { hasPlayedOnce = true; if (!landed) { media.classList.add('is-idle'); fx.start(); } });
    video.addEventListener('loadeddata', () => { if (started && !hasPlayedOnce) play(); });
    new IntersectionObserver(([e]) => {
      if (!started || hasPlayedOnce) return;
      e.isIntersecting ? play() : video.pause();
    }, { threshold: 0.05 }).observe(media);
    heroVideoCtl = { start: () => { started = true; if (video.readyState >= 2) play(); } };


    /* ---- idle backdrop: faint twinkling stars + the odd shooting star ---- */
    const fx = (() => {
      const cv = $('#heroFx');
      if (!cv) return { start() {}, stop() {} };
      const ctx = cv.getContext('2d');
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      let raf = 0, w = 0, h = 0, stars = [], shots = [], last = 0, nextShot = 0;
      const seed = () => {
        stars = Array.from({ length: Math.round(w * h / 8500) }, () => ({
          x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.1 + 0.25,
          a: Math.random() * 0.55 + 0.25, s: Math.random() * 2 + 0.6, p: Math.random() * 6.28,
        }));
      };
      const size = () => {
        const cw = cv.clientWidth, ch = cv.clientHeight;
        if (!cw || !ch) return false;
        if (cw !== w || ch !== h) { w = cw; h = ch; cv.width = w * dpr; cv.height = h * dpr; seed(); }
        return true;
      };
      const spawn = () => {
        const ang = (200 + Math.random() * 20) * Math.PI / 180, sp = 620 + Math.random() * 380;
        shots.push({
          x: w * (0.35 + Math.random() * 0.8), y: -10 + Math.random() * h * 0.3,
          vx: Math.cos(ang) * sp, vy: -Math.sin(ang) * sp, life: 0, max: 0.9 + Math.random() * 0.7,
          len: 130 + Math.random() * 120,
        });
      };
      const frame = t => {
        raf = requestAnimationFrame(frame);
        if (!size()) return;
        const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        stars.forEach(s => {
          ctx.fillStyle = 'rgba(190,205,255,' + (s.a * (0.55 + 0.45 * Math.sin(t / 1000 * s.s + s.p))).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
        });
        if (t > nextShot) { spawn(); nextShot = t + 1500 + Math.random() * 2600; }
        shots = shots.filter(s => s.life < s.max);
        shots.forEach(s => {
          s.life += dt; s.x += s.vx * dt; s.y += s.vy * dt;
          const k = s.life / s.max, a = Math.sin(Math.PI * k);
          const n = Math.hypot(s.vx, s.vy), tx = s.x - s.vx / n * s.len, ty = s.y - s.vy / n * s.len;
          const g = ctx.createLinearGradient(s.x, s.y, tx, ty);
          g.addColorStop(0, 'rgba(235,242,255,' + (0.9 * a).toFixed(3) + ')');
          g.addColorStop(0.3, 'rgba(111,141,255,' + (0.45 * a).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(45,91,255,0)');
          ctx.strokeStyle = g; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(tx, ty); ctx.stroke();
        });
      };
      return {
        start() { if (!raf) { last = performance.now(); nextShot = last + 700; raf = requestAnimationFrame(frame); } },
        stop() { cancelAnimationFrame(raf); raf = 0; shots = []; },
      };
    })();

    /* ---- geometry ---- */
    function measure() {
      start = { w: root.clientWidth, h: window.innerHeight };
      const r = slot.getBoundingClientRect();
      const introTop = intro.getBoundingClientRect().top + window.scrollY;
      end = { top: r.top + window.scrollY - introTop, left: r.left, w: r.width, h: r.height };
    }
    const radius = () => parseFloat(getComputedStyle(slot).borderTopLeftRadius) || 28;

    function apply(p) {
      progress = p;
      const tp = clamp(p / 0.2, 0, 1);
      fadeWrap.style.opacity = String(1 - tp);
      fadeWrap.style.transform = 'translate3d(0,' + (-tp * 70) + 'px,0)';
      stage.style.pointerEvents = tp > 0.9 ? 'none' : '';
      const mi = clamp((p - 0.34) / 0.1, 0, 1);
      mid.style.opacity = String(mi * (1 - clamp((p - 0.5) / 0.08, 0, 1)));
      mid.style.transform = 'translate3d(' + ((1 - mi) * 48) + 'px,-50%,0)';

      const sp = easeIO(clamp((p - 0.1) / 0.55, 0, 1));
      media.style.setProperty('--shade', String(1 - sp));
      media.style.setProperty('--rec', String(sp > 0.9 ? 1 : 0));

      if (p >= 0.999 && !landed) {
        landed = true;
        slot.appendChild(media);
        media.classList.add('is-landed');
        media.style.width = media.style.height = media.style.transform = media.style.borderRadius = '';
        if (hasPlayedOnce) { atEnd(); media.classList.remove('is-idle'); fx.stop(); }
      } else if (p < 0.999 && landed) {
        landed = false;
        media.classList.remove('is-landed');
        document.body.insertBefore(media, document.body.firstChild);
        if (hasPlayedOnce) { media.classList.add('is-idle'); fx.start(); }
      }
      if (!landed) {
        media.style.width = lerp(start.w, end.w, sp) + 'px';
        media.style.height = lerp(start.h, end.h, sp) + 'px';
        media.style.transform = 'translate3d(' + lerp(0, end.left, sp) + 'px,' + lerp(0, end.top, sp) + 'px,0)';
        media.style.borderRadius = lerp(0, radius(), sp) + 'px';
      }
    }

    ST.create({
      trigger: hero, start: 'top top', end: 'bottom top',
      invalidateOnRefresh: true,
      onRefreshInit: measure,
      onRefresh: () => { measure(); if (!landed) apply(progress); },
      onUpdate: self => apply(self.progress),
    });
    measure();
    apply(0);
  }

  function heroIntro() {
    const tl = gsap.timeline({ defaults: { ease: 'power4.out' } });
    tl.fromTo('.hero__chip', { y: 20, opacity: 0 }, { y: 0, opacity: 1, duration: 0.9 }, 0.05)
      .fromTo('.ln__i', { yPercent: 112 }, { yPercent: 0, duration: 1.25, stagger: 0.12 }, 0.1)
      .fromTo('[data-hero-fade]', { y: 28, opacity: 0 }, { y: 0, opacity: 1, duration: 1, stagger: 0.1 }, 0.55);
    if (heroVideoCtl) heroVideoCtl.start();
  }

  /* ================================================================
     MARQUEE (reacts to scroll speed + direction)
     ================================================================ */
  function initMarquee() {
    const m = $('[data-marquee]');
    if (!m) return;
    const track = $('.marquee__track', m);
    const tween = gsap.to(track, { xPercent: -50, duration: 36, ease: 'none', repeat: -1 });
    let dir = 1;
    ST.create({
      trigger: m, start: 'top bottom', end: 'bottom top',
      onUpdate: self => {
        dir = self.direction || dir;
        tween.timeScale(dir * (1 + Math.min(Math.abs(self.getVelocity()) / 260, 7)));
      },
    });
    gsap.ticker.add(() => {
      const ts = tween.timeScale();
      tween.timeScale(ts + (dir - ts) * 0.07);
    });
  }

  /* ================================================================
     SERVICES - tabs + scaled mini scenes
     ================================================================ */
  function initServices() {
    const stage = $('[data-svc-stage]');
    if (!stage) return;
    const tabs = $$('.svc__tab'), scenes = $$('.sc', stage);
    const tagsEl = $('[data-svc-tags]'), titleEl = $('[data-svc-title]'), descEl = $('[data-svc-desc]');

    const setK = () => stage.style.setProperty('--k', String(stage.clientWidth / 440));
    setK();
    if ('ResizeObserver' in window) new ResizeObserver(setK).observe(stage);
    window.addEventListener('resize', setK);

    const swap = el => { el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); };
    const activate = (tab, focus) => {
      if (tab.classList.contains('is-active')) return;
      tabs.forEach(t => {
        const on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
      });
      scenes.forEach(s => s.classList.toggle('is-active', s.dataset.sc === tab.dataset.sc));
      tagsEl.innerHTML = '';
      tab.dataset.tags.split(' · ').forEach(t => { const s = document.createElement('span'); s.textContent = t; tagsEl.appendChild(s); });
      titleEl.textContent = $('.svc__name', tab).textContent;
      descEl.textContent = tab.dataset.desc;
      swap(titleEl); swap(descEl); swap(tagsEl);
      if (focus) tab.focus();
      if (window.innerWidth <= 900) tab.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    };
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === 0 ? 0 : -1;
      tab.addEventListener('click', () => activate(tab));
      if (!isTouch) tab.addEventListener('mouseenter', () => { if (window.innerWidth > 900) activate(tab); });
      tab.addEventListener('keydown', e => {
        const k = e.key;
        if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(k)) return;
        e.preventDefault();
        const d = (k === 'ArrowDown' || k === 'ArrowRight') ? 1 : -1;
        activate(tabs[(i + d + tabs.length) % tabs.length], true);
      });
    });

    initInteractiveField();
  }

  /* the node network reacts to the cursor; every device gets a tap ripple */
  function initInteractiveField() {
    const field = $('[data-ix]');
    if (!field) return;
    const nodeEls = $$('.ix__node', field), lineEls = $$('.ix__lines line', field), ring = $('.ix__ring', field);
    const nodes = nodeEls.map((el, i) => {
      const core = el.classList.contains('ix__core');
      return { el, core, line: core ? null : lineEls[i], rx: parseFloat(el.style.left), ry: parseFloat(el.style.top), pull: core ? 0.12 : 0.28 + (i % 3) * 0.07 };
    });
    const pos = nodes.map(n => ({ x: n.rx, y: n.ry }));
    const place = i => {
      const n = nodes[i], p = pos[i];
      n.el.style.left = p.x + '%'; n.el.style.top = p.y + '%';
      if (n.line) { n.line.setAttribute('x2', p.x); n.line.setAttribute('y2', p.y); }
      if (n.core) {
        lineEls.forEach(l => { l.setAttribute('x1', p.x); l.setAttribute('y1', p.y); });
        ring.style.left = p.x + '%'; ring.style.top = p.y + '%';
      }
    };
    const toPct = e => {
      const r = field.getBoundingClientRect();
      return { x: clamp((e.clientX - r.left) / r.width * 100, 0, 100), y: clamp((e.clientY - r.top) / r.height * 100, 0, 100) };
    };
    if (!isTouch && !REDUCE) {
      const tw = nodes.map((n, i) => ({
        x: gsap.quickTo(pos[i], 'x', { duration: 0.6, ease: 'power3', onUpdate: () => place(i) }),
        y: gsap.quickTo(pos[i], 'y', { duration: 0.6, ease: 'power3', onUpdate: () => place(i) }),
      }));
      field.addEventListener('pointermove', e => {
        const p = toPct(e);
        nodes.forEach((n, i) => { tw[i].x(n.rx + (p.x - n.rx) * n.pull); tw[i].y(n.ry + (p.y - n.ry) * n.pull); });
      });
      field.addEventListener('pointerleave', () => nodes.forEach((n, i) => { tw[i].x(n.rx); tw[i].y(n.ry); }));
    }
    field.addEventListener('pointerdown', e => {
      const p = toPct(e), r = document.createElement('span');
      r.className = 'ix__ripple'; r.style.left = p.x + '%'; r.style.top = p.y + '%';
      field.appendChild(r);
      r.addEventListener('animationend', () => r.remove());
    });
  }

  /* ================================================================
     FORMATS - pinned horizontal scroll on desktop, swipe row on mobile
     ================================================================ */
  function initFormats() {
    const pin = $('[data-fmt-pin]'), rail = $('[data-fmt-rail]'), bar = $('[data-fmt-bar]');
    if (!pin || !rail) return;

    const btn = $('[data-reel-play]'), glow = $('[data-reel-glow]');
    if (btn && glow) {
      btn.addEventListener('click', () => {
        glow.classList.remove('is-pulsing'); void glow.offsetWidth; glow.classList.add('is-pulsing');
      });
      glow.addEventListener('animationend', () => glow.classList.remove('is-pulsing'));
    }

    gsap.matchMedia().add('(min-width: 901px)', () => {
      const dist = () => Math.max(0, rail.scrollWidth - root.clientWidth);
      gsap.to(rail, {
        x: () => -dist(), ease: 'none',
        scrollTrigger: {
          trigger: pin, start: 'top top', end: () => '+=' + dist(),
          pin: true, scrub: 0.6, anticipatePin: 1, invalidateOnRefresh: true,
          onUpdate: self => { bar.style.transform = 'scaleX(' + self.progress + ')'; },
        },
      });
      return () => { bar.style.transform = ''; };
    });
  }

  /* ================================================================
     WORK - stacking cards + image parallax + logo veil
     ================================================================ */
  function initWork() {
    const cards = $$('[data-wc]');
    if (!cards.length) return;

    cards.forEach(c => {
      const media = $('[data-wc-media]', c), img = $('.wc__shot', c), body = $('.wc__body', c);

      // reveal: preview unmasks from the bottom, text follows
      gsap.set(media, { clipPath: 'inset(0 0 100% 0)' });
      gsap.set(body, { opacity: 0, y: 30 });
      ST.create({
        trigger: c, start: 'top 86%', once: true,
        onEnter: () => {
          gsap.to(media, { clipPath: 'inset(0 0 0% 0)', duration: 1.2, ease: 'power4.out', clearProps: 'clipPath' });
          gsap.to(body, { opacity: 1, y: 0, duration: 1, ease: 'power3.out', delay: 0.25 });
        },
      });

      // slow parallax inside the frame
      gsap.fromTo(img, { yPercent: -5 }, {
        yPercent: 5, ease: 'none',
        scrollTrigger: { trigger: c, start: 'top bottom', end: 'bottom top', scrub: true },
      });

      // light follows the pointer
      if (!isTouch) {
        media.addEventListener('pointermove', e => {
          const r = media.getBoundingClientRect();
          media.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
          media.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
        });
      }
      if (isTouch) media.addEventListener('click', () => media.classList.toggle('is-open'));
    });
  }

  /* ================================================================
     PROCESS - progress line + step highlight
     ================================================================ */
  function initProcess() {
    const list = $('[data-proc-list]'), fill = $('[data-proc-fill]');
    if (!list) return;
    gsap.to(fill, {
      scaleY: 1, ease: 'none',
      scrollTrigger: { trigger: list, start: 'top 62%', end: 'bottom 62%', scrub: true },
    });
    $$('.proc__step', list).forEach(s => {
      ST.create({
        trigger: s, start: 'top 66%',
        onEnter: () => s.classList.add('is-on'),
        onLeaveBack: () => s.classList.remove('is-on'),
      });
    });
  }

  /* ================================================================
     CONTACT FORM (FormSubmit -> email) + FOOTER
     ================================================================ */
  function initForm() {
    const form = $('#contactForm'), notice = $('[data-form-notice]');
    if (!form) return;
    const ENDPOINT = 'https://formsubmit.co/ajax/flowstate.srbija@gmail.com';
    const btn = $('button[type="submit"]', form);
    const say = (msg, cls) => { notice.className = 'form__notice' + (cls ? ' ' + cls : ''); notice.textContent = msg; };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!form.checkValidity()) {
        say('Dodaj ime, ispravan email, uslugu i poruku, pa probaj ponovo.', 'is-err');
        form.reportValidity();
        return;
      }
      const data = Object.fromEntries(new FormData(form).entries());
      data._subject = 'FLOWSTATE upit - ' + data.service + ' (' + data.name + ')';
      data._template = 'table';
      data._captcha = 'false';
      btn.disabled = true;
      say('Šaljem...');
      try {
        const res = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(data),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok || String(out.success) !== 'true') throw new Error(out.message || ('HTTP ' + res.status));
        form.reset();
        say('Hvala! Upit je poslat - javljamo se u roku od dva radna dana.', 'is-ok');
      } catch (err) {
        // never lose an inquiry: offer the same text as a ready-to-send email
        const body = 'Ime: ' + data.name + '\nFirma: ' + (data.company || '-') + '\nEmail: ' + data.email +
          '\nTelefon: ' + (data.phone || '-') + '\nUsluga: ' + data.service +
          '\n\n' + data.message;
        const href = 'mailto:flowstate.srbija@gmail.com?subject=' + encodeURIComponent(data._subject) + '&body=' + encodeURIComponent(body);
        notice.className = 'form__notice is-err';
        notice.textContent = 'Slanje nije uspelo' + (err && err.message ? ' (' + err.message + ')' : '') + '. ';
        const a = document.createElement('a');
        a.href = href; a.textContent = 'Pošalji isti upit mejlom';
        a.style.cssText = 'color:inherit;text-decoration:underline;font-weight:600';
        notice.appendChild(a);
      } finally {
        btn.disabled = false;
      }
    });
  }

  function initFooter() {
    const y = $('[data-year]');
    if (y) y.textContent = new Date().getFullYear();
    const word = $('[data-footer-word]'), footer = $('.footer');
    if (word && footer) {
      gsap.fromTo(word, { yPercent: 38, opacity: 0.2 }, {
        yPercent: 0, opacity: 1, ease: 'none',
        scrollTrigger: { trigger: footer, start: 'top 95%', end: 'bottom bottom', scrub: true },
      });
    }
  }

  /* ---- static fallback (no GSAP): at least keep the form working ---- */
  function initFormOnly() {
    const form = $('#contactForm'), notice = $('[data-form-notice]');
    if (!form) return;
    form.addEventListener('submit', e => {
      e.preventDefault();
      notice.textContent = 'Piši nam direktno na flowstate.srbija@gmail.com.';
    });
  }

  /* ================================================================
     BOOT
     ================================================================ */
  function boot() {
    window.scrollTo(0, 0);
    [initScroll, initNav, initText, initMagnetic, initHero, initMarquee,
     initServices, initFormats, initWork, initProcess, initForm, initFooter].forEach(safe);

    ST.refresh();
    const fill = $('[data-loader-fill]');
    if (fill) { fill.style.transition = 'transform .35s ease-out'; fill.style.transform = 'scaleX(1)'; }

    setTimeout(() => {
      finishLoader();
      ST.refresh();
      const hash = location.hash;
      const target = hash && hash.length > 1 ? $(hash) : null;
      if (target) setTimeout(() => goTo(target, true), 60);
      safe(heroIntro);
    }, 380);
  }

  // loader bar creeps while assets load, then boot()
  (() => {
    const fill = $('[data-loader-fill]');
    if (fill) { fill.style.transition = 'transform 2.4s cubic-bezier(.22,1,.36,1)'; requestAnimationFrame(() => { fill.style.transform = 'scaleX(.82)'; }); }
    const minTime = new Promise(r => setTimeout(r, 900));
    const loaded = new Promise(r => { document.readyState === 'complete' ? r() : window.addEventListener('load', r, { once: true }); });
    const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    Promise.race([Promise.all([minTime, loaded, fonts]), new Promise(r => setTimeout(r, 4500))]).then(boot);
  })();

  window.addEventListener('load', () => ST.refresh());
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => ST.refresh());
  window.addEventListener('error', () => { /* a late runtime error must never leave content hidden */
    if (!document.body.classList.contains('is-loading')) return;
    root.classList.add('js-failed'); finishLoader();
  });
})();
