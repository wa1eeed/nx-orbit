'use strict';
/* Creativity layer: tasteful premium motion. Content is visible without
   JS; reveal states are added by JS only and a safety timer reveals all. */
(function () {
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* navbar glass/shrink on scroll */
  var header = document.querySelector('.site-header');
  var onScroll = function () {
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 24);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* mobile menu: Escape closes, focus returns to toggle */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var nav = document.querySelector('[data-primary-nav]');
    var toggle = document.querySelector('[data-menu-toggle]');
    if (nav && nav.classList.contains('open')) {
      nav.classList.remove('open');
      if (toggle) { toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
    }
  });

  if (reduced || !('IntersectionObserver' in window)) return;

  var SEL = '.z-benefit,.z-step,.z-aud,.z-feature-text,.z-feature .mock,.service-card,.step-card,.faq-item,.section-head,.z-pay,.cta-band,.hero-visual,.panel';
  var seen = new WeakSet();
  function arm(root) {
    (root || document).querySelectorAll(SEL).forEach(function (el) {
      if (seen.has(el)) return;
      seen.add(el);
      var sibs = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
      el.classList.add('rv');
      if (el.classList.contains('z-feature-text')) el.classList.add('rv-l');
      if (el.classList.contains('mock') && el.closest('.z-feature')) el.classList.add('rv-r');
      el.style.setProperty('--rv-d', Math.min(sibs, 5) * 90 + 'ms');
      io.observe(el);
      /* safety: never leave content hidden */
      setTimeout(function () { el.classList.add('in'); }, 2600);
    });
    /* counters in mock KPIs + any [data-count] */
    (root || document).querySelectorAll('.mock-kpi strong,[data-count]').forEach(function (el) {
      if (seen.has(el)) return;
      seen.add(el);
      io.observe(el);
    });
  }
  function count(el) {
    var raw = (el.getAttribute('data-count') || el.textContent || '').replace(/[^0-9.]/g, '');
    var target = parseFloat(raw);
    if (!isFinite(target) || target <= 0) return;
    var suffix = (el.textContent || '').replace(/[0-9,.]/g, '');
    var t0 = null, dur = 1200;
    function frame(ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased).toLocaleString('en-US') + suffix;
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      en.target.classList.add('in');
      if (en.target.matches('.mock-kpi strong,[data-count]')) count(en.target);
      io.unobserve(en.target);
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });

  arm(document);
  /* SPA re-renders: arm new nodes */
  var main = document.getElementById('main');
  if (main && 'MutationObserver' in window) {
    var pending = false;
    new MutationObserver(function () {
      if (pending) return;
      pending = true;
      requestAnimationFrame(function () { pending = false; arm(main); bindTilt(); });
    }).observe(main, { childList: true, subtree: true });
  }

  /* hero mockup tilt-lite + parallax (pointer:fine only) */
  function bindTilt() {
    if (!window.matchMedia('(pointer:fine)').matches) return;
    document.querySelectorAll('.hero-visual').forEach(function (wrap) {
      if (wrap.dataset.tilt) return;
      wrap.dataset.tilt = '1';
      var mock = wrap.querySelector('.mock');
      if (!mock) return;
      wrap.addEventListener('pointermove', function (e) {
        var r = wrap.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5;
        var y = (e.clientY - r.top) / r.height - 0.5;
        mock.style.transform = 'rotateY(' + (x * 5) + 'deg) rotateX(' + (-y * 5) + 'deg) translateY(-4px)';
      });
      wrap.addEventListener('pointerleave', function () { mock.style.transform = ''; });
    });
  }
  bindTilt();
})();
