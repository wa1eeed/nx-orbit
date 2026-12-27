/* NX Orbit motion engine — original code.
   Storefront/landing: GSAP + ScrollTrigger + Lenis when vendored files load,
   with a full IntersectionObserver/WAAPI fallback so nothing ever stays hidden.
   Dashboards (/app, /admin): lightweight micro-interactions only, no Lenis.
   Respects prefers-reduced-motion; transform/opacity only; RTL aware. */
(function () {
  'use strict';
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover:hover) and (pointer:fine)').matches;
  var surface = (document.currentScript && document.currentScript.dataset.motion) || 'storefront';
  var isDash = surface === 'dashboard';
  document.documentElement.classList.add('m-motion');
  if (isDash) document.documentElement.classList.add('m-dash');
  if (reduced) { document.documentElement.classList.add('m-reduced'); return; }

  var REVEAL = isDash
    ? '.kpi,.card,.module-card,.chart-card,.plan-card,.media-card,.page-head,.locked-hero,.greet,.auth-card'
    : 'section,.hero .eyebrow,.hero h1,.hero .hero-lead,.hero-actions,.hero-points li,.cards-grid>*,.plan-card,.faq-item,.cta-band,.footer-inner>*,.state-card,.auth-panel,.account-item,.addon-item';
  var seen = new WeakSet();

  var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) { reveal(e.target); io.unobserve(e.target); }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }) : null;

  function reveal(el) {
    el.classList.remove('m-pre');
    el.classList.add('m-in');
    countUp(el);
    el.querySelectorAll && el.querySelectorAll('.kpi-v,.money,[data-count]').forEach(countUp);
  }

  function tag(root) {
    if (!root || !root.querySelectorAll) return;
    var els = [];
    if (root.matches && root.matches(REVEAL)) els.push(root);
    root.querySelectorAll(REVEAL).forEach(function (el) { els.push(el); });
    var byParent = new Map();
    els.forEach(function (el) {
      if (seen.has(el) || el.classList.contains('hero') || el.closest('.hero') || el.closest('.site-header,.site-footer .footer-bottom')) return;
      seen.add(el);
      var p = el.parentElement || document.body;
      var idx = byParent.get(p) || 0; byParent.set(p, idx + 1);
      el.style.transitionDelay = Math.min(idx, 8) * (isDash ? 45 : 70) + 'ms';
      if (el.matches('.hero-visual,.cta-band')) el.classList.add('m-zoom');
      el.classList.add('m-pre');
      if (io) io.observe(el); else reveal(el);
      /* Safety: never leave content hidden if observer misses (SPA swaps). */
      setTimeout(function () { if (el.isConnected && el.classList.contains('m-pre')) reveal(el); }, 2600);
    });
    tagCharts(root); tagImages(root); sidebarPill(); tabInk(root);
  }

  function tagCharts(root) {
    root.querySelectorAll && root.querySelectorAll('.chart,.chart-card svg').forEach(function (svg) {
      if (seen.has(svg)) return; seen.add(svg);
      svg.classList.add('m-chart');
      svg.querySelectorAll('path,polyline').forEach(function (p) {
        try { var L = p.getTotalLength(); p.style.strokeDasharray = L; p.style.strokeDashoffset = L; } catch (e) { /* noop */ }
      });
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        svg.classList.add('m-in');
        svg.querySelectorAll('path,polyline').forEach(function (p) { p.style.strokeDashoffset = '0'; });
      }); });
    });
  }
  function tagImages(root) {
    root.querySelectorAll && root.querySelectorAll('.cards-grid img,.hero img,article img').forEach(function (img) {
      var w = img.parentElement; if (!w || seen.has(w)) return; seen.add(w);
      w.classList.add('m-imgwrap'); if (io) io.observe(w); else w.classList.add('m-in');
    });
  }

  /* Animated counters: preserves formatting, Arabic-Indic digits untouched. */
  function countUp(el) {
    if (!el || el.dataset.mCounted) return;
    var raw = (el.textContent || '').trim();
    var m = raw.match(/^([^\d]*)([\d,]+(?:\.\d+)?)([^\d]*)$/);
    if (!m) return;
    var target = parseFloat(m[2].replace(/,/g, ''));
    if (!isFinite(target) || target === 0 || target > 1e9) return;
    el.dataset.mCounted = '1';
    var dec = (m[2].split('.')[1] || '').length, t0 = performance.now(), dur = 900;
    (function frame(t) {
      var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      var v = (target * e).toFixed(dec);
      el.textContent = m[1] + Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3];
      if (k < 1) requestAnimationFrame(frame); else el.textContent = raw;
    })(t0);
  }

  /* Navbar: glass/shrink on scroll, hide on scroll-down, show on scroll-up. */
  var header = document.querySelector('.site-header'), lastY = window.scrollY, ticking = false;
  var progress = null;
  if (!isDash) {
    progress = document.createElement('div'); progress.className = 'm-progress';
    progress.setAttribute('aria-hidden', 'true'); document.body.appendChild(progress);
  }
  function onScroll() {
    var y = window.scrollY;
    if (header) {
      header.classList.toggle('m-scrolled', y > 24);
      if (y > 420 && y > lastY + 6 && !document.querySelector('.primary-nav.open,[data-primary-nav].open')) header.classList.add('m-hidden');
      else if (y < lastY - 4 || y < 120) header.classList.remove('m-hidden');
    }
    if (progress) {
      var h = document.documentElement.scrollHeight - innerHeight;
      progress.style.transform = 'scaleX(' + (h > 0 ? Math.min(1, y / h) : 0) + ')';
    }
    parallax(y);
    lastY = y; ticking = false;
  }
  addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });

  /* Parallax depth: background orbits drift slower, hero visual eases. */
  var bg = document.querySelector('.bg-orbits');
  function parallax(y) {
    if (isDash) return;
    if (bg) bg.style.transform = 'translateY(' + (y * 0.12) + 'px)';
    var hv = document.querySelector('.hero-visual');
    if (hv && y < innerHeight) hv.style.transform = 'translateY(' + (y * -0.05) + 'px)';
  }
  if (finePointer && !isDash) {
    addEventListener('pointermove', function (e) {
      var hv = document.querySelector('.hero-visual');
      if (!hv || scrollY > innerHeight) return;
      var dx = (e.clientX / innerWidth - .5) * 14, dy = (e.clientY / innerHeight - .5) * 10;
      hv.animate([{ transform: hv.style.transform || 'none' }, { transform: 'translate(' + dx + 'px,' + dy + 'px)' }],
        { duration: 600, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' });
    }, { passive: true });
  }

  /* Magnetic buttons + card tilt/shine (fine pointers only). */
  if (finePointer) {
    document.addEventListener('pointermove', function (e) {
      var card = e.target.closest && e.target.closest('.cards-grid>*,.plan-card,.module-card,.hero-card');
      document.querySelectorAll('.m-tilt').forEach(function (c) {
        if (c !== card) { c.style.transform = ''; c.classList.remove('m-tilt'); }
      });
      if (card) {
        var r = card.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        card.classList.add('m-tilt');
        card.style.setProperty('--mx', (px * 100) + '%');
        card.style.setProperty('--my', (py * 100) + '%');
        var rtl = document.dir === 'rtl' ? -1 : 1;
        card.style.transform = 'perspective(900px) rotateX(' + ((0.5 - py) * 5) + 'deg) rotateY(' + (rtl * (px - 0.5) * 6) + 'deg) translateY(-4px)';
      }
      var btn = e.target.closest && e.target.closest('.btn--gold,.btn-primary,.auth-btn,.hero-actions .btn');
      if (btn) {
        var b = btn.getBoundingClientRect();
        btn.style.transform = 'translate(' + ((e.clientX - b.left - b.width / 2) * 0.14) + 'px,' + ((e.clientY - b.top - b.height / 2) * 0.22 - 2) + 'px)';
      }
    }, { passive: true });
    document.addEventListener('pointerout', function (e) {
      var btn = e.target.closest && e.target.closest('.btn,.auth-btn');
      if (btn) btn.style.transform = '';
    }, { passive: true });
  }

  /* Ripple on primary actions. */
  document.addEventListener('pointerdown', function (e) {
    var btn = e.target.closest && e.target.closest('.btn,.auth-btn,button');
    if (!btn || btn.disabled) return;
    var r = btn.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2;
    var s = document.createElement('span'); s.className = 'm-ripple';
    s.style.width = s.style.height = d + 'px';
    s.style.left = (e.clientX - r.left) + 'px'; s.style.top = (e.clientY - r.top) + 'px';
    btn.appendChild(s); setTimeout(function () { s.remove(); }, 600);
  }, { passive: true });

  /* Sidebar sliding pill + tab ink (dashboards). */
  function sidebarPill() {
    if (!isDash) return;
    var side = document.querySelector('.side,.sidebar'); if (!side) return;
    var active = side.querySelector('a.active,a[aria-current="page"],.side-a.active');
    var pill = side.querySelector('.m-side-pill');
    if (!active) { if (pill) pill.style.opacity = '0'; return; }
    if (!pill) { pill = document.createElement('span'); pill.className = 'm-side-pill'; pill.setAttribute('aria-hidden', 'true'); side.prepend(pill); }
    pill.style.opacity = '1';
    pill.style.top = active.offsetTop + 'px';
    pill.style.height = active.offsetHeight + 'px';
  }
  function tabInk(root) {
    if (!isDash || !root.querySelectorAll) return;
    root.querySelectorAll('.auth-tabs,.tabs,[role="tablist"]').forEach(function (bar) {
      var active = bar.querySelector('.active,[aria-selected="true"]'); if (!active) return;
      bar.classList.add('m-tabbar');
      var ink = bar.querySelector('.m-tab-ink');
      if (!ink) { ink = document.createElement('span'); ink.className = 'm-tab-ink'; ink.setAttribute('aria-hidden', 'true'); bar.appendChild(ink); }
      ink.style.left = active.offsetLeft + 'px'; ink.style.width = active.offsetWidth + 'px'; ink.style.opacity = '1';
    });
  }

  /* SPA view transitions + onboarding step direction. */
  var lastStep = -1;
  var mo = new MutationObserver(function (muts) {
    var added = [];
    muts.forEach(function (mu) { mu.addedNodes.forEach(function (n) { if (n.nodeType === 1) added.push(n); }); });
    if (!added.length) return;
    added.forEach(function (n) {
      tag(n);
      if (isDash && (n.matches && (n.matches('.page,.main>div,.auth-card') || n.querySelector && n.querySelector('.page')))) {
        var view = n.matches && n.matches('.page') ? n : (n.querySelector && n.querySelector('.page'));
        if (view && !view.classList.contains('m-view-in')) view.classList.add('m-view-in');
      }
      var dots = n.querySelectorAll ? n.querySelectorAll('.onb-dot') : [];
      if (dots.length) {
        var cur = 0; dots.forEach(function (d, i) { if (d.classList.contains('on') || d.getAttribute('aria-current')) cur = i; });
        var card = n.closest ? (n.closest('.auth-card') || n) : n;
        card.classList.remove('m-step-in', 'm-step-in-back'); void card.offsetWidth;
        card.classList.add(lastStep >= 0 && cur < lastStep ? 'm-step-in-back' : 'm-step-in');
        lastStep = cur;
      }
    });
    sidebarPill();
  });

  function init() {
    tag(document.body);
    mo.observe(document.body, { childList: true, subtree: true });
    onScroll();
    if (!isDash) initLibraries();
  }

  /* GSAP hero choreography + ScrollTrigger parallax + Lenis smooth scroll.
     Pure enhancement: the IO system above already guarantees visibility. */
  function initLibraries() {
    try {
      if (window.Lenis) {
        var lenis = new window.Lenis({ lerp: 0.09, wheelMultiplier: 1, smoothWheel: true });
        document.documentElement.classList.add('m-lenis');
        if (window.gsap && window.ScrollTrigger) {
          lenis.on('scroll', window.ScrollTrigger.update);
          window.gsap.ticker.add(function (t) { lenis.raf(t * 1000); });
          window.gsap.ticker.lagSmoothing(0);
        } else {
          (function raf(t) { lenis.raf(t); requestAnimationFrame(raf); })(performance.now());
        }
        document.querySelectorAll('a[href^="#"]').forEach(function (a) {
          a.addEventListener('click', function (e) {
            var t = document.querySelector(a.getAttribute('href'));
            if (t) { e.preventDefault(); lenis.scrollTo(t, { offset: -76 }); }
          });
        });
      }
      if (window.gsap) {
        if (window.ScrollTrigger) window.gsap.registerPlugin(window.ScrollTrigger);
        var heroBits = '.hero .eyebrow,.hero .hero-lead,.hero-actions,.hero-points li';
        if (document.querySelector('.hero')) {
          window.gsap.fromTo(heroBits, { y: 34, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.9, stagger: 0.09, ease: 'power3.out', clearProps: 'transform,opacity' });
          window.gsap.fromTo('.hero-visual', { y: 44, opacity: 0, scale: 0.96 },
            { y: 0, opacity: 1, scale: 1, duration: 1.1, delay: 0.15, ease: 'power3.out', clearProps: 'opacity,scale' });
        }
        if (window.ScrollTrigger) {
          document.querySelectorAll('.bg-orbit').forEach(function (o, i) {
            window.gsap.to(o, { y: (i + 1) * 60, rotate: (i + 1) * 14, ease: 'none',
              scrollTrigger: { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: 1.2 } });
          });
          document.querySelectorAll('.cta-band').forEach(function (band) {
            window.gsap.fromTo(band, { scale: 0.97 }, { scale: 1, ease: 'none',
              scrollTrigger: { trigger: band, start: 'top 92%', end: 'top 55%', scrub: 0.6 } });
          });
        }
      }
    } catch (e) { /* fallback already active */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* =====================================================================
   NX Orbit cinematic motion layer (2026-12-28, «زودها»)
   Award-site scroll storytelling, original code in NX identity:
   pinned hero scene scrubbed by scroll, word-assembled headline
   (Arabic-safe: words only, letter joining untouched), aurora morph,
   kinetic typography, pinned crossfading module scenes, horizontal
   showcase, velocity-reactive marquee, morphing cursor, brief
   skippable preloader, section indicator, auth particle backdrop.
   Everything is enhancement: content is complete without it, and
   prefers-reduced-motion / touch / small screens degrade gracefully.
   ===================================================================== */
(function () {
  'use strict';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var fine = window.matchMedia('(hover:hover) and (pointer:fine)').matches;
  var surface = (document.currentScript && document.currentScript.dataset.motion) || 'storefront';
  var rtl = function () { return document.dir === 'rtl'; };
  var dirSign = function () { return rtl() ? -1 : 1; };

  /* ---------- auth backdrop: light orbiting particles canvas ---------- */
  if (surface === 'dashboard') {
    var authObs = new MutationObserver(function () {
      var card = document.querySelector('.auth-card');
      if (card && !document.querySelector('.m-auth-canvas')) {
        var cv = document.createElement('canvas');
        cv.className = 'm-auth-canvas'; cv.setAttribute('aria-hidden', 'true');
        document.body.prepend(cv);
        var ctx = cv.getContext('2d'), W, H, pts = [], run = true;
        function size() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
        size(); addEventListener('resize', size);
        for (var i = 0; i < 46; i++) pts.push({ a: Math.random() * 6.28, r: 90 + Math.random() * Math.max(innerWidth, innerHeight) * .42, s: .0006 + Math.random() * .0016, z: .6 + Math.random() * 1.8, gold: Math.random() < .4 });
        (function frame(t) {
          if (!document.querySelector('.auth-card')) { cv.remove(); return; }
          if (run && !document.hidden) {
            ctx.clearRect(0, 0, W, H);
            var cx = W / 2, cy = H / 2;
            ctx.strokeStyle = 'rgba(125,211,200,.14)'; ctx.lineWidth = 1;
            [0.32, 0.46].forEach(function (k) {
              ctx.beginPath(); ctx.ellipse(cx, cy, W * k, H * k * .62, -.42, 0, 6.29); ctx.stroke();
            });
            pts.forEach(function (p) {
              p.a += p.s;
              var x = cx + Math.cos(p.a) * p.r, y = cy + Math.sin(p.a) * p.r * .62;
              ctx.beginPath(); ctx.arc(x, y, p.z, 0, 6.29);
              ctx.fillStyle = p.gold ? 'rgba(233,196,106,.75)' : 'rgba(125,211,200,.7)'; ctx.fill();
            });
          }
          requestAnimationFrame(frame);
        })(0);
      }
    });
    authObs.observe(document.body, { childList: true, subtree: true });
    return;
  }

  /* ---------- preloader: brief, first visit, skippable ---------- */
  try {
    if (!sessionStorage.getItem('orbit-intro') && location.pathname.replace(/\/$/, '').split('/').length <= 2) {
      sessionStorage.setItem('orbit-intro', '1');
      var pre = document.createElement('div');
      pre.className = 'm-preloader'; pre.setAttribute('aria-hidden', 'true');
      pre.innerHTML = '<div class="m-pre-ring"><span></span></div><strong>NX ORBIT</strong>';
      document.body.appendChild(pre);
      var killPre = function () { pre.classList.add('m-pre-done'); setTimeout(function () { pre.remove(); }, 650); };
      pre.addEventListener('click', killPre);
      setTimeout(killPre, 1050);
    }
  } catch (e) { /* private mode */ }

  /* ---------- aurora backdrop morphing with scroll ---------- */
  var aurora = document.createElement('div');
  aurora.className = 'm-aurora'; aurora.setAttribute('aria-hidden', 'true');
  aurora.innerHTML = '<i class="m-aur m-aur--a"></i><i class="m-aur m-aur--b"></i><i class="m-aur m-aur--c"></i>';
  document.body.prepend(aurora);

  /* ---------- morphing cursor follower (fine pointers) ---------- */
  if (fine) {
    var cur = document.createElement('div');
    cur.className = 'm-cursor'; cur.setAttribute('aria-hidden', 'true');
    cur.innerHTML = '<span></span>';
    document.body.appendChild(cur);
    document.documentElement.classList.add('m-has-cursor');
    var mx = innerWidth / 2, my = innerHeight / 2, cx2 = mx, cy2 = my;
    addEventListener('pointermove', function (e) {
      mx = e.clientX; my = e.clientY;
      var hot = e.target.closest && e.target.closest('a,button,.service-card,.plan-card,summary,input,select,textarea,[role="button"]');
      cur.classList.toggle('m-cursor--hot', !!hot);
      cur.classList.toggle('m-cursor--view', !!(e.target.closest && e.target.closest('.service-card-media,.hero-visual')));
    }, { passive: true });
    (function loop() {
      cx2 += (mx - cx2) * .16; cy2 += (my - cy2) * .16;
      cur.style.transform = 'translate(' + cx2 + 'px,' + cy2 + 'px)';
      requestAnimationFrame(loop);
    })();
  }

  /* ---------- split headline by words (Arabic joining preserved) ---------- */
  function splitWords(el) {
    if (!el || el.dataset.mSplit) return [];
    el.dataset.mSplit = '1';
    var words = [];
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            var w = document.createElement('span');
            w.className = 'm-word'; w.textContent = part;
            frag.appendChild(w); words.push(w);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
      });
    })(el);
    return words;
  }

  var triggers = [], currentHero = null, building = false;
  function killScenes() {
    triggers.forEach(function (t) { try { t.kill(); } catch (e) {} });
    triggers = []; currentHero = null;
    document.querySelectorAll('.m-scene,.m-kinetic,.m-indicator').forEach(function (n) { n.remove(); });
  }

  function build() {
    if (building || !window.gsap || !window.ScrollTrigger) return;
    var hero = document.querySelector('.hero');
    if (!hero) { if (currentHero && !currentHero.isConnected) killScenes(); return; }
    if (hero === currentHero) return;
    building = true;
    killScenes();
    currentHero = hero;
    var gsap = window.gsap, ST = window.ScrollTrigger;
    gsap.registerPlugin(ST);
    var mobile = innerWidth < 700;
    var main = document.querySelector('main') || document.body;

    /* headline assembles word by word */
    var words = splitWords(hero.querySelector('h1'));
    if (words.length) {
      gsap.fromTo(words, { yPercent: 115, rotateX: -72, opacity: 0 },
        { yPercent: 0, rotateX: 0, opacity: 1, duration: 1.05, stagger: 0.085, ease: 'power4.out', delay: 0.12, clearProps: 'opacity' });
    }

    /* pinned hero scene: scroll drives the film */
    var visual = hero.querySelector('.hero-visual');
    var heroTl = gsap.timeline({
      scrollTrigger: {
        trigger: hero, start: 'top top+=64', end: '+=' + Math.round(innerHeight * (mobile ? 0.85 : 1.3)),
        pin: true, scrub: 0.7, anticipatePin: 1, invalidateOnRefresh: true
      }
    });
    heroTl
      .fromTo(hero.querySelectorAll('.hero-points li'), { y: 0, opacity: 1 }, { y: -26, opacity: 0, stagger: 0.06, ease: 'power1.in', immediateRender: false }, 0)
      .fromTo(hero.querySelector('.hero-actions'), { y: 0, opacity: 1 }, { y: -34, opacity: 0, ease: 'power1.in', immediateRender: false }, 0.05)
      .fromTo(hero.querySelector('.lead'), { y: 0, opacity: 1 }, { y: -44, opacity: 0, ease: 'power1.in', immediateRender: false }, 0.1)
      .fromTo(hero.querySelector('h1'), { scale: 1, y: 0 }, { scale: mobile ? 1.12 : 1.28, y: mobile ? -30 : -56, ease: 'power1.inOut', immediateRender: false }, 0.1)
      .fromTo(hero.querySelector('.eyebrow'), { opacity: 1, y: 0 }, { opacity: 0, y: -20, immediateRender: false }, 0.1);
    if (visual) {
      heroTl.fromTo(visual, { scale: 1, rotate: 0, y: 0 }, { scale: mobile ? 1.14 : 1.34, rotate: rtl() ? 3.5 : -3.5, y: mobile ? 26 : 44, ease: 'power1.inOut', immediateRender: false }, 0.1)
        .fromTo(visual.querySelector('.hero-card--a'), { x: 0, y: 0, rotate: 0, opacity: 1 }, { x: dirSign() * -90, y: -70, rotate: -7, opacity: 0, ease: 'power1.in', immediateRender: false }, 0.35)
        .fromTo(visual.querySelector('.hero-card--b'), { x: 0, y: 0, rotate: 0, opacity: 1 }, { x: dirSign() * 90, y: 80, rotate: 7, opacity: 0, ease: 'power1.in', immediateRender: false }, 0.35)
        .fromTo(visual.querySelector('.orbit-svg'), { rotate: 0, scale: 1 }, { rotate: 46, scale: 1.12, ease: 'none', immediateRender: false }, 0.1);
    }
    heroTl.fromTo(hero, { opacity: 1, scale: 1, filter: 'blur(0px)' }, { opacity: 0.12, scale: 0.965, filter: 'blur(3px)', ease: 'power1.in', immediateRender: false }, 0.82);
    triggers.push(heroTl.scrollTrigger);

    /* aurora morph across whole page */
    var aurTl = gsap.timeline({ scrollTrigger: { trigger: main, start: 'top top', end: 'bottom bottom', scrub: 1.4 } });
    aurTl.to('.m-aur--a', { x: '38vw', y: '26vh', scale: 1.5, rotate: 40, ease: 'none' }, 0)
      .to('.m-aur--b', { x: '-34vw', y: '40vh', scale: 1.35, rotate: -30, ease: 'none' }, 0)
      .to('.m-aur--c', { x: '18vw', y: '-22vh', scale: 1.7, opacity: .85, ease: 'none' }, 0);
    triggers.push(aurTl.scrollTrigger);

    /* module words from the marquee drive kinetic + scene content */
    var labels = [];
    document.querySelectorAll('.hero-marquee .marquee-item').forEach(function (n) {
      var t = n.textContent.trim(); if (t && labels.indexOf(t) === -1) labels.push(t);
    });
    if (labels.length < 4) labels = ['NX Orbit', 'Orbit', 'NX', 'Orbit'];
    var marquee = document.querySelector('.hero-marquee');

    /* kinetic typography band */
    var kin = document.createElement('div');
    kin.className = 'm-kinetic'; kin.setAttribute('aria-hidden', 'true');
    var line = labels.slice(0, 4).join('  ✦  ') + '  ✦  ';
    kin.innerHTML = '<div class="m-kin-line m-kin-line--a">' + line.repeat(3) + '</div>' +
      '<div class="m-kin-line m-kin-line--b">' + line.repeat(3) + '</div>';
    if (marquee && marquee.parentNode) marquee.parentNode.insertBefore(kin, marquee.nextSibling);
    var kinTl = gsap.timeline({ scrollTrigger: { trigger: kin, start: 'top bottom', end: 'bottom top', scrub: 0.5 } });
    kinTl.fromTo('.m-kin-line--a', { x: dirSign() * 120 }, { x: dirSign() * -420, ease: 'none' }, 0)
      .fromTo('.m-kin-line--b', { x: dirSign() * -420 }, { x: dirSign() * 120, ease: 'none' }, 0);
    triggers.push(kinTl.scrollTrigger);

    /* pinned crossfading module scene */
    var scene = document.createElement('section');
    scene.className = 'm-scene'; scene.setAttribute('aria-hidden', 'true');
    var sceneCards = labels.slice(0, 4).map(function (t, i) {
      return '<article class="m-scene-card m-scene-card--' + i + '"><span class="m-scene-num">0' + (i + 1) +
        '</span><strong>' + t.replace(/</g, '&lt;') + '</strong><i></i></article>';
    }).join('');
    scene.innerHTML = '<div class="m-scene-stage"><div class="m-scene-ring"></div>' + sceneCards +
      '<div class="m-scene-dots">' + labels.slice(0, 4).map(function () { return '<b></b>'; }).join('') + '</div></div>';
    kin.parentNode.insertBefore(scene, kin.nextSibling);
    var cards = scene.querySelectorAll('.m-scene-card');
    var dots = scene.querySelectorAll('.m-scene-dots b');
    gsap.set(cards, { opacity: 0, scale: .82, rotateX: 38, y: 90 });
    gsap.set(cards[0], { opacity: 1, scale: 1, rotateX: 0, y: 0 });
    if (dots[0]) dots[0].classList.add('on');
    var sceneTl = gsap.timeline({
      scrollTrigger: {
        trigger: scene, start: 'top top', end: '+=' + (mobile ? '220%' : '300%'),
        pin: true, scrub: 0.65, anticipatePin: 1,
        onUpdate: function (self) {
          var idx = Math.min(cards.length - 1, Math.floor(self.progress * cards.length));
          dots.forEach(function (d, i) { d.classList.toggle('on', i === idx); });
        }
      }
    });
    sceneTl.to(scene.querySelector('.m-scene-ring'), { rotate: 260, scale: 1.25, ease: 'none', duration: cards.length }, 0);
    cards.forEach(function (card, i) {
      if (i === 0) return;
      sceneTl.fromTo(cards[i - 1], { opacity: 1, scale: 1, rotateX: 0, y: 0 }, { opacity: 0, scale: 1.22, rotateX: -34, y: -110, ease: 'power1.in', duration: .55, immediateRender: false }, i)
        .fromTo(card, { opacity: 0, scale: .82, rotateX: 38, y: 110 },
          { opacity: 1, scale: 1, rotateX: 0, y: 0, ease: 'power2.out', duration: .55 }, i + .18);
    });
    sceneTl.to(cards[cards.length - 1], { scale: 1.06, duration: .5 }, cards.length - .1);
    triggers.push(sceneTl.scrollTrigger);

    /* section heads sweep in scrubbed; card grids fan out */
    document.querySelectorAll('main .section-head').forEach(function (head) {
      var tw = gsap.fromTo(head, { x: dirSign() * 90, opacity: 0 },
        { x: 0, opacity: 1, ease: 'power2.out',
          scrollTrigger: { trigger: head, start: 'top 94%', end: 'top 58%', scrub: 0.6 } });
      triggers.push(tw.scrollTrigger);
    });
    document.querySelectorAll('main .cards-grid, main .steps-grid').forEach(function (grid) {
      var items = grid.children; if (!items.length) return;
      var tw = gsap.fromTo(items,
        { y: 110, opacity: 0, rotate: function (i) { return (i % 3 - 1) * 4.5; }, scale: .92 },
        { y: 0, opacity: 1, rotate: 0, scale: 1, stagger: 0.12, ease: 'power3.out',
          scrollTrigger: { trigger: grid, start: 'top 96%', end: 'top 42%', scrub: 0.7 } });
      triggers.push(tw.scrollTrigger);
    });

    /* marquee speed reacts to scroll velocity */
    if (marquee) {
      var tracks = marquee.querySelectorAll('.m-marquee-track');
      var vel = { v: 1 };
      ST.create({
        trigger: main, start: 'top top', end: 'bottom bottom',
        onUpdate: function (self) {
          var v = Math.min(4.5, 1 + Math.abs(self.getVelocity()) / 900);
          gsap.to(vel, { v: v, duration: .25, overwrite: true,
            onUpdate: function () { tracks.forEach(function (t) { t.style.animationDuration = (32 / vel.v) + 's'; }); } });
          gsap.to(vel, { v: 1, duration: 1.1, delay: .35, overwrite: false,
            onUpdate: function () { tracks.forEach(function (t) { t.style.animationDuration = (32 / vel.v) + 's'; }); } });
        }
      });
    }

    /* section indicator (desktop) */
    if (!mobile) {
      var secs = document.querySelectorAll('main .section[id], main .hero');
      if (secs.length > 2) {
        var ind = document.createElement('nav');
        ind.className = 'm-indicator'; ind.setAttribute('aria-hidden', 'true');
        secs.forEach(function () { ind.appendChild(document.createElement('b')); });
        document.body.appendChild(ind);
        secs.forEach(function (sec, i) {
          var st = ST.create({
            trigger: sec, start: 'top center', end: 'bottom center',
            onToggle: function (self) {
              if (self.isActive) ind.querySelectorAll('b').forEach(function (d, j) { d.classList.toggle('on', j === i); });
            }
          });
          triggers.push(st);
        });
      }
    }
    building = false;
    ST.refresh();
  }

  var obs = new MutationObserver(function () {
    if (currentHero && !currentHero.isConnected) killScenes();
    build();
  });
  function start() {
    obs.observe(document.body, { childList: true, subtree: true });
    var tries = 0;
    (function wait() { build(); if (!currentHero && ++tries < 40) setTimeout(wait, 250); })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
