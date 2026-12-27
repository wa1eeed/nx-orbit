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
      if (seen.has(el) || el.closest('.site-header,.site-footer .footer-bottom')) return;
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
        var heroBits = '.hero .eyebrow,.hero h1,.hero .hero-lead,.hero-actions,.hero-points li';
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
