/* main.js — สลับแท็บ แถบสรุปบนมือถือ และประกาศผลให้โปรแกรมอ่านหน้าจอ */
(function () {
  'use strict';
  var U = window.UI, $ = U.$;
  var TABS = [
    { id: 'compare', tab: 't-compare', panel: 'p-compare', show: function () { window.CompareTab.show(); } },
    { id: 'plan', tab: 't-plan', panel: 'p-plan', show: function () { window.OwnerTab.plan.show(); } },
    { id: 'chunk', tab: 't-chunk', panel: 'p-chunk', show: function () { window.OwnerTab.chunk.show(); } }
  ];
  var active = TABS[0], barText = {}, sayTimer = null, lastSaid = {}, io = null;

  function byId(id) { for (var i = 0; i < TABS.length; i++) if (TABS[i].id === id) return TABS[i]; return null; }

  function show(id, opts) {
    opts = opts || {};
    var t = byId(id) || TABS[0];
    TABS.forEach(function (x) {
      var on = x === t, btn = $(x.tab);
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
      $(x.panel).hidden = !on;
    });
    active = t;
    var bt = $(t.tab), bar = bt.parentNode, br = bar.getBoundingClientRect(), r = bt.getBoundingClientRect();
    if (r.left < br.left || r.right > br.right) bar.scrollLeft = Math.max(0, bar.scrollLeft + r.left - br.left - 16);
    U.untip();
    t.show();
    if (opts.focus) $(t.tab).focus();
    if (!opts.keepHash && history.replaceState) history.replaceState(null, '', '#' + t.id);
    paintBar();
    watchVerdict();
  }

  function paintBar() { $('mbar-text').textContent = barText[active.id] || ''; }

  function watchVerdict() {
    if (!('IntersectionObserver' in window)) return;
    if (io) io.disconnect();
    var v = $(active.panel).querySelector('.verdict');
    io = new IntersectionObserver(function (es) { $('mbar').classList.toggle('on', !es[es.length - 1].isIntersecting); });
    io.observe(v);
  }

  var tablist = document.querySelector('[role=tablist]');
  TABS.forEach(function (t, i) {
    $(t.tab).addEventListener('click', function () { show(t.id); });
    $(t.tab).addEventListener('keydown', function (e) {
      var j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
      else if (e.key === 'ArrowLeft') j = (i - 1 + TABS.length) % TABS.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = TABS.length - 1;
      if (j === null) return;
      e.preventDefault();
      show(TABS[j].id, { focus: true });
    });
  });
  void tablist;

  $('mbar-link').addEventListener('click', function (e) {
    e.preventDefault();
    var v = $(active.panel).querySelector('.verdict');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    v.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  });

  window.addEventListener('hashchange', function () {
    var id = location.hash.slice(1);
    if (byId(id) && id !== active.id) show(id, { keepHash: true });
  });

  window.App = {
    show: show,
    bar: function (id, text) { barText[id] = text; if (active.id === id) paintBar(); },
    say: function (id, text) {
      if (id !== active.id || lastSaid[id] === text) return;
      clearTimeout(sayTimer);
      sayTimer = setTimeout(function () { lastSaid[id] = text; $('live').textContent = text; }, 900);
    },
    toPlan: function (o) {
      window.OwnerTab.setFrom(o);
      show('plan');
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.querySelector('.tabbar').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      $('p-plan').focus({ preventScroll: true });
    }
  };

  window.CompareTab.init();
  window.OwnerTab.init();
  show(byId(location.hash.slice(1)) ? location.hash.slice(1) : 'compare', { keepHash: true });
})();
