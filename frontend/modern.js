'use strict';
/* NX Orbit modern polish (2026-12-28): behaviour for the interactive hero
   simulation and the feature visuals rendered by app.js. One delegated
   listener set, so SPA re-renders need no rebinding; counters and chart
   bars arm via IntersectionObserver + MutationObserver. Reduced-motion
   users get final values immediately, no animation. */
(function () {
  var reduced = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }

  /* ---------- counters + chart bars ---------- */
  function count(el) {
    var target = parseFloat(el.getAttribute('data-sim-count'));
    if (!isFinite(target)) return;
    var fmtT = function (n) {
      return target % 1 !== 0 ? n.toFixed(1) : fmt(n);
    };
    if (reduced) { el.textContent = fmtT(target); return; }
    var t0 = null, dur = 1100;
    function frame(ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmtT(target * eased);
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      en.target.classList.add('is-in');
      if (en.target.hasAttribute('data-sim-count')) count(en.target);
      io.unobserve(en.target);
    });
  }, { threshold: 0.25 }) : null;
  var armed = new WeakSet();
  function arm(root) {
    (root || document).querySelectorAll('[data-sim-count],.sim-chart,.fm-progress').forEach(function (el) {
      if (armed.has(el)) return;
      armed.add(el);
      if (io && !reduced) io.observe(el);
      else { el.classList.add('is-in'); if (el.hasAttribute('data-sim-count')) count(el); }
    });
  }
  arm(document);
  var main = document.getElementById('main');
  if (main && 'MutationObserver' in window) {
    var pending = false;
    new MutationObserver(function () {
      if (pending) return;
      pending = true;
      requestAnimationFrame(function () { pending = false; arm(main); });
    }).observe(main, { childList: true, subtree: true });
  }

  /* ---------- hero simulation ---------- */
  function selectTab(sim, tab, focus) {
    sim.querySelectorAll('[data-sim-tab]').forEach(function (b) {
      var on = b === tab;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    sim.querySelectorAll('[data-sim-panel]').forEach(function (p) {
      p.hidden = p.getAttribute('data-sim-panel') !== tab.getAttribute('data-sim-tab');
    });
    if (focus) tab.focus();
    /* Counters inside a freshly shown panel may never have intersected. */
    arm(sim);
  }
  function advanceOrder(btn) {
    var card = btn.closest('[data-sim-order]');
    if (!card) return;
    var step = (parseInt(card.getAttribute('data-step'), 10) || 0) + 1;
    if (step > 2) step = 0;
    card.setAttribute('data-step', String(step));
    var items = card.querySelectorAll('[data-sim-steps] li');
    items.forEach(function (li, i) {
      li.classList.toggle('is-done', i < step);
      li.classList.toggle('is-current', i === step);
    });
    var status = card.querySelector('[data-sim-order-status]');
    if (status && items[step]) {
      status.textContent = items[step].textContent.trim();
      status.className = 'mock-pill' + (step === 2 ? '' : step === 1 ? ' violet' : ' amber');
    }
    var bar = card.querySelector('[data-sim-progress]');
    if (bar) bar.style.width = [8, 55, 100][step] + '%';
    btn.textContent = step === 2 ? btn.getAttribute('data-restart-label')
      : btn.getAttribute('data-advance-label');
  }
  function recalcPay(sim) {
    var subtotal = 500;
    sim.querySelectorAll('[data-sim-addon]').forEach(function (wrap) {
      var sw = wrap.querySelector('.sim-switch');
      if (sw && sw.getAttribute('aria-checked') === 'true') {
        subtotal += parseFloat(wrap.getAttribute('data-price')) || 0;
      }
    });
    var vat = Math.round(subtotal * 0.15);
    var set = function (sel, v) {
      var el = sim.querySelector(sel);
      if (el) el.textContent = fmt(v);
    };
    set('[data-sim-subtotal]', subtotal);
    set('[data-sim-vat]', vat);
    set('[data-sim-total]', subtotal + vat);
    var pay = sim.querySelector('[data-sim-pay]');
    if (pay && pay.classList.contains('is-paid')) {
      pay.classList.remove('is-paid');
      pay.textContent = pay.getAttribute('data-pay-label');
    }
  }
  function toggleSwitch(sw) {
    var on = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    return on;
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest) return;
    var tab = t.closest('[data-sim-tab]');
    if (tab) { selectTab(tab.closest('[data-sim]'), tab, false); return; }

    var adv = t.closest('[data-sim-advance]');
    if (adv) { advanceOrder(adv); return; }

    var slot = t.closest('[data-sim-slot]');
    if (slot && !slot.disabled) {
      var sim1 = slot.closest('[data-sim]');
      sim1.querySelectorAll('[data-sim-slot]').forEach(function (b) {
        b.setAttribute('aria-pressed', b === slot ? 'true' : 'false');
      });
      var sum = sim1.querySelector('[data-sim-slot-summary]');
      if (sum) sum.textContent = slot.textContent.trim();
      var book = sim1.querySelector('[data-sim-book]');
      if (book && book.classList.contains('is-done')) {
        book.classList.remove('is-done');
        book.textContent = book.getAttribute('data-confirm-label');
      }
      return;
    }
    var bookBtn = t.closest('[data-sim-book]');
    if (bookBtn) {
      bookBtn.classList.add('is-done');
      bookBtn.textContent = bookBtn.getAttribute('data-confirmed-label');
      return;
    }
    var approveBtn = t.closest('[data-sim-approve]');
    if (approveBtn) {
      approveBtn.classList.add('is-done');
      approveBtn.textContent = approveBtn.getAttribute('data-approved-label');
      return;
    }
    var payBtn = t.closest('[data-sim-pay]');
    if (payBtn) {
      payBtn.classList.add('is-paid');
      payBtn.textContent = payBtn.getAttribute('data-paid-label');
      return;
    }
    var sw = t.closest('.sim-switch');
    if (sw) {
      var on = toggleSwitch(sw);
      var addon = sw.closest('[data-sim-addon]');
      if (addon) { recalcPay(sw.closest('[data-sim]')); return; }
      var pub = sw.closest('[data-sim-publish]');
      if (pub) {
        var sim2 = sw.closest('[data-sim]');
        var row = sw.closest('.sim-content-row');
        var st = row && row.querySelector('[data-sim-pub-status]');
        if (st) st.textContent = on ? pub.getAttribute('data-on-label')
          : pub.getAttribute('data-off-label');
        var n = 0;
        sim2.querySelectorAll('[data-sim-publish] .sim-switch').forEach(function (s) {
          if (s.getAttribute('aria-checked') === 'true') n++;
        });
        var countEl = sim2.querySelector('[data-sim-pub-count]');
        if (countEl) countEl.textContent =
          countEl.getAttribute('data-template').replace('{n}', String(n));
      }
      return;
    }
    /* feature visuals */
    var fmSlot = t.closest('[data-fm-slot]');
    if (fmSlot && !fmSlot.disabled) {
      fmSlot.closest('.fm-slots').querySelectorAll('[data-fm-slot]').forEach(function (b) {
        b.setAttribute('aria-pressed', b === fmSlot ? 'true' : 'false');
      });
      return;
    }
    var fmDay = t.closest('[data-fm-day]');
    if (fmDay) {
      var nowOn = fmDay.getAttribute('aria-pressed') !== 'true';
      fmDay.setAttribute('aria-pressed', nowOn ? 'true' : 'false');
      fmDay.classList.toggle('is-on', nowOn);
      var fm = fmDay.closest('.fm');
      var cap = fm && fm.querySelector('[data-fm-week-count]');
      if (cap) {
        var c = fm.querySelectorAll('[data-fm-day][aria-pressed="true"]').length;
        var ar = document.documentElement.lang === 'ar';
        cap.textContent = ar ? c + ' منشورات مجدولة هذا الأسبوع'
          : c + ' posts scheduled this week';
      }
    }
  });

  /* Tablist keyboard: arrows move (RTL-aware), Home/End jump. */
  document.addEventListener('keydown', function (e) {
    var tab = e.target.closest && e.target.closest('[data-sim-tab]');
    if (!tab) return;
    var sim = tab.closest('[data-sim]');
    var tabs = Array.prototype.slice.call(sim.querySelectorAll('[data-sim-tab]'));
    var i = tabs.indexOf(tab);
    var rtl = document.documentElement.dir === 'rtl';
    var next = null;
    if (e.key === 'ArrowRight') next = tabs[(i + (rtl ? -1 : 1) + tabs.length) % tabs.length];
    else if (e.key === 'ArrowLeft') next = tabs[(i + (rtl ? 1 : -1) + tabs.length) % tabs.length];
    else if (e.key === 'Home') next = tabs[0];
    else if (e.key === 'End') next = tabs[tabs.length - 1];
    if (next) { e.preventDefault(); selectTab(sim, next, true); }
  });

  /* ---------- platform story (pf-*): self-running simulations ----------
     waleed.in pattern: runs alone, IO pauses off-screen, reduced-motion
     shows the final state. nx.sa pattern: sector chips rotate ~4.2s and
     stop permanently at first touch/key. */
  function pfVisible(el, cb) {
    if (!('IntersectionObserver' in window)) { cb(true); return function(){}; }
    var on = false;
    /* threshold 0 + rootMargin, never a ratio: a tall section (the
       ten-module list is several screens high) can never be 20% visible
       at once, so a ratio threshold left it opacity:0 forever — the
       dead blank the owner reported mid-page (2026-12-31). */
    var o = new IntersectionObserver(function (es) {
      es.forEach(function (en) { on = en.isIntersecting; cb(on); });
    }, { threshold: 0, rootMargin: '0px 0px -6% 0px' });
    o.observe(el);
    return function () { o.disconnect(); };
  }
  /* One armed-set per feature: the sectors section is also a .pf-section,
     so a shared set would mark it armed by the reveal loop and silently
     skip its chip wiring. */
  var pfArmed = new WeakSet();
  var pfAutoArmed = new WeakSet();
  var pfSectorArmed = new WeakSet();
  var pfTypedArmed = new WeakSet();
  function pfArm(root) {
    (root || document).querySelectorAll('.pf-section,.pf-hero-visual').forEach(function (sec) {
      if (pfArmed.has(sec)) return;
      pfArmed.add(sec);
      if (!reduced) {
        sec.classList.add('pf-reveal');
        pfVisible(sec, function (on) { if (on) sec.classList.add('is-in'); });
        /* Fail-safe: content must never stay hidden behind an animation.
           If the observer somehow never fires, reveal anyway. */
        setTimeout(function () { sec.classList.add('is-in'); }, 1600);
      } else sec.classList.add('is-in');
    });
    /* hero sim: auto-cycle tabs until the visitor interacts */
    (root || document).querySelectorAll('[data-pf-auto]').forEach(function (sim) {
      if (pfAutoArmed.has(sim)) return;
      pfAutoArmed.add(sim);
      if (reduced) return;
      var stopped = false, visible = false, timer = null;
      sim.addEventListener('pointerdown', function () { stopped = true; }, { once: true });
      sim.addEventListener('keydown', function () { stopped = true; }, { once: true });
      pfVisible(sim, function (on) { visible = on; });
      timer = setInterval(function () {
        if (stopped || !visible || !document.contains(sim)) {
          if (!document.contains(sim)) clearInterval(timer);
          return;
        }
        var tabs = Array.prototype.slice.call(sim.querySelectorAll('[data-sim-tab]'));
        var i = tabs.findIndex(function (t) { return t.getAttribute('aria-selected') === 'true'; });
        selectTab(sim, tabs[(i + 1) % tabs.length], false);
      }, 3400);
    });
    /* sector chips: rotate 4.2s, stop forever at first touch */
    (root || document).querySelectorAll('[data-pf-sectors]').forEach(function (sec) {
      if (pfSectorArmed.has(sec)) return;
      pfSectorArmed.add(sec);
      var chips = Array.prototype.slice.call(sec.querySelectorAll('[data-pf-sector]'));
      function pick(chip, focus) {
        chips.forEach(function (c) {
          var on = c === chip;
          c.setAttribute('aria-selected', on ? 'true' : 'false');
          c.tabIndex = on ? 0 : -1;
        });
        sec.querySelectorAll('[data-pf-sector-panel]').forEach(function (pn) {
          pn.hidden = pn.getAttribute('data-pf-sector-panel') !== chip.getAttribute('data-pf-sector');
        });
        if (focus) chip.focus();
      }
      var touched = false, visible = false;
      sec.addEventListener('pointerdown', function () { touched = true; }, { once: true });
      sec.addEventListener('keydown', function (e) {
        touched = true;
        var chip = e.target.closest && e.target.closest('[data-pf-sector]');
        if (!chip) return;
        var i = chips.indexOf(chip), rtl = document.documentElement.dir === 'rtl', next = null;
        if (e.key === 'ArrowRight') next = chips[(i + (rtl ? -1 : 1) + chips.length) % chips.length];
        else if (e.key === 'ArrowLeft') next = chips[(i + (rtl ? 1 : -1) + chips.length) % chips.length];
        else if (e.key === 'Home') next = chips[0];
        else if (e.key === 'End') next = chips[chips.length - 1];
        if (next) { e.preventDefault(); pick(next, true); }
      });
      chips.forEach(function (c) { c.addEventListener('click', function () { pick(c, false); }); });
      if (reduced) return;
      pfVisible(sec, function (on) { visible = on; });
      var timer = setInterval(function () {
        if (!document.contains(sec)) { clearInterval(timer); return; }
        if (touched || !visible) return;
        var i = chips.findIndex(function (c) { return c.getAttribute('aria-selected') === 'true'; });
        pick(chips[(i + 1) % chips.length], false);
      }, 4200);
    });
    /* desk typing, word by word, once visible */
    (root || document).querySelectorAll('[data-pf-typed]').forEach(function (el) {
      if (pfTypedArmed.has(el)) return;
      pfTypedArmed.add(el);
      var text = el.getAttribute('data-text') || el.textContent;
      if (reduced) { el.textContent = text; el.classList.add('is-done'); return; }
      el.textContent = '';
      var started = false;
      pfVisible(el, function (on) {
        if (!on || started) return;
        started = true;
        var words = text.split(' '), i = 0;
        var t = setInterval(function () {
          i++;
          el.textContent = words.slice(0, i).join(' ');
          if (i >= words.length) { clearInterval(t); el.classList.add('is-done'); }
        }, 140);
      });
    });
  }
  pfArm(document);
  if (main && 'MutationObserver' in window) {
    new MutationObserver(function () { pfArm(main); })
      .observe(main, { childList: true, subtree: true });
  }
  /* pf delegated controls: stamp, control note, calculator */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest) return;
    var stamp = t.closest('[data-pf-stamp]');
    if (stamp) {
      var mark = stamp.parentNode.querySelector('[data-pf-stamp-mark]');
      if (mark) {
        mark.hidden = false;
        mark.classList.remove('is-on');
        void mark.offsetWidth;
        mark.classList.add('is-on');
      }
      return;
    }
    var tog = t.closest('[data-pf-toggle]');
    if (tog) {
      var card = tog.closest('.pf-sim-card');
      setTimeout(function () {
        var all = card.querySelectorAll('[data-pf-toggle] .sim-switch');
        var n = 0;
        all.forEach(function (sw) { if (sw.getAttribute('aria-checked') === 'true') n++; });
        var note = card.querySelector('[data-pf-control-note]');
        if (note) note.textContent = document.documentElement.lang === 'ar'
          ? 'مفعّل: ' + n + ' من ' + all.length : 'On: ' + n + ' of ' + all.length;
      }, 0);
    }
  });
  document.addEventListener('input', function (e) {
    var card = e.target.closest && e.target.closest('[data-pf-calc]');
    if (!card) return;
    var branches = parseInt(card.querySelector('[data-pf-calc-branches]').value, 10) || 1;
    var orders = parseInt(card.querySelector('[data-pf-calc-orders]').value, 10) || 0;
    card.querySelector('[data-pf-calc-branches-out]').textContent = branches;
    card.querySelector('[data-pf-calc-orders-out]').textContent = orders;
    /* illustrative sample maths only, labelled as such in the UI */
    var total = 99 + (branches - 1) * 49 + Math.round(orders / 100) * 10;
    card.querySelector('[data-pf-calc-total]').textContent = fmt(total);
  });
})();
