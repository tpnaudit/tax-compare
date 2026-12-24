/* ui.js — ตัวช่วยหน้าจอที่ทุกแท็บใช้ร่วมกัน: จัดรูปตัวเลข สร้าง DOM ช่องกรอก tooltip และกราฟเส้น */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

  // ---------- ตัวเลข ----------
  function baht(n) {
    if (n === null || n === undefined || !isFinite(n)) return '–';
    var r = Math.round(n);
    if (r === 0) return '0';
    var s = nf.format(Math.abs(r));
    return r < 0 ? '−' + s : s;
  }
  function pct(r, d) {
    if (!isFinite(r)) return '–';
    var v = (r * 100).toFixed(d === undefined ? 0 : d);
    if (/^-0(\.0+)?$/.test(v)) v = v.slice(1);
    return (v.charAt(0) === '-' ? '−' + v.slice(1) : v) + '%';
  }
  function axis(v) {
    if (Math.abs(v) >= 1e8) return nf.format(Math.round(v / 1e6)) + ' ล้าน';
    if (Math.abs(v) >= 1e6) return (Math.round(v / 1e4) / 100) + ' ล้าน';
    return nf.format(Math.round(v));
  }
  function parseNum(str) {
    var t = String(str).replace(/[,\s฿บาท]/g, '').replace(/−/g, '-');
    if (t === '' || t === '-' || t === '.') return null;
    var v = Number(t);
    return isFinite(v) ? v : null;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function roundTo(v, step) { return Math.round(v / step) * step; }
  /** ปัดรายได้หรือกำไรให้เป็นตัวเลขกลม ๆ ตามขนาด (ใช้กับแถบเลื่อน) */
  function niceRound(v) {
    if (v < 1e6) return roundTo(v, 10000);
    if (v < 5e6) return roundTo(v, 50000);
    if (v < 5e7) return roundTo(v, 100000);
    if (v < 5e8) return roundTo(v, 1000000);
    return roundTo(v, 10000000);
  }
  /** ปลายแถบเลื่อนที่ขยายตามตัวเลขที่พิมพ์: ไม่เกิน base ใช้ base, เกินแล้วขยายเป็น 1-2-5 ที่มากกว่าค่านั้น 25% */
  function growMax(base, v) {
    if (!(v > base)) return base;
    var t = v * 1.25, p = Math.pow(10, Math.floor(Math.log(t) / Math.LN10));
    var steps = [1, 2, 5, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * p >= t) return steps[i] * p;
    return 10 * p;
  }

  // ---------- DOM ----------
  function add(e, kids) {
    if (kids === null || kids === undefined || kids === false) return;
    if (Array.isArray(kids)) { for (var i = 0; i < kids.length; i++) add(e, kids[i]); return; }
    e.appendChild(typeof kids === 'string' || typeof kids === 'number' ? document.createTextNode(String(kids)) : kids);
  }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'style' && typeof v === 'object') { for (var p in v) e.style.setProperty(p, v[p]); }
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else e.setAttribute(k, v);
    }
    add(e, kids);
    return e;
  }
  function s(tag, attrs, kids) {
    var e = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'text') e.textContent = v; else e.setAttribute(k, v);
    }
    add(e, kids);
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  /** ข้อความที่ตัวเลขกับหน่วยอยู่บรรทัดเดียวกันเสมอ (ภาษาไทยตัดคำได้ทุกที่ เช่น "บาทต่อ / ปี") */
  var NUM_UNIT = /(−?\d[\d,]*(?:\.\d+)?%?(?: (?:บาทต่อปี|บาทต่อเดือน|บาท|ล้าน))?|บาทต่อปี|บาทต่อเดือน|บุคคลธรรมดา|นิติบุคคล|เงินเดือน|เงินปันผล|เงินก้อนนี้|เอาเงินออก)/;
  function phrase(str) {
    return String(str).split(NUM_UNIT).map(function (p, i) {
      if (!p) return null;
      return i % 2 ? h('span', { class: 'nw', text: p }) : p;
    });
  }
  /** หัวข้อที่ตัดบรรทัดได้เฉพาะระหว่างวลี: วลีที่ลงท้ายด้วยช่องว่างตัดที่ช่องว่าง วลีที่ติดกันตัดที่รอยต่อ */
  function chunks(parts) {
    var out = [];
    parts.forEach(function (p, i) {
      var sp = / $/.test(p);
      out.push(h('span', { class: 'nw', text: sp ? p.slice(0, -1) : p }));
      if (i < parts.length - 1) out.push(sp ? ' ' : h('wbr'));
    });
    return out;
  }
  /** ใช้ phrase กับข้อความทุกส่วนในกล่อง (หลังวาดเสร็จ) */
  function keepUnits(root) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), list = [], n;
    while ((n = w.nextNode())) {
      if (n.parentNode && n.parentNode.closest && n.parentNode.closest('.nw, button')) continue;
      if (NUM_UNIT.test(n.nodeValue)) list.push(n);
    }
    list.forEach(function (t) {
      var frag = document.createDocumentFragment();
      add(frag, phrase(t.nodeValue));
      t.parentNode.replaceChild(frag, t);
    });
    return root;
  }
  function fill(e, kids) { clear(e); add(e, kids); return e; }
  function $(id) { return document.getElementById(id); }

  // ---------- tooltip (ตัวเดียวทั้งหน้า) ----------
  var tipEl = null;
  function tip(content, x, y) {
    if (!tipEl) { tipEl = h('div', { class: 'tip', 'aria-hidden': 'true' }); document.body.appendChild(tipEl); }
    fill(tipEl, content);
    tipEl.hidden = false;
    var w = tipEl.offsetWidth, ht = tipEl.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var left = x + 16, top = y - ht - 14;
    if (left + w > vw - 8) left = x - w - 16;
    if (left < 8) left = 8;
    if (top < 8) top = y + 20;
    if (top + ht > vh - 8) top = Math.max(8, vh - ht - 8);
    tipEl.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
  }
  function untip() { if (tipEl) tipEl.hidden = true; }
  function tipBody(title, rows, foot) {
    return [
      h('div', { class: 'tip-h', text: title }),
      rows.map(function (r) {
        return h('div', { class: 'tip-r' }, [
          h('span', { class: 'sw', style: { background: r.color || 'transparent' } }),
          h('span', { text: r.name }), h('b', { text: r.value })
        ]);
      }),
      foot ? h('div', { class: 'tip-f', text: foot }) : null
    ];
  }
  /** ผูก tooltip กับองค์ประกอบ HTML (แท่ง ส่วนของแท่ง) ทั้งเมาส์ นิ้ว และคีย์บอร์ด */
  function bindTip(el, content) {
    function at(e) { tip(content(), e.clientX, e.clientY); }
    el.addEventListener('pointerenter', at);
    el.addEventListener('pointermove', at);
    el.addEventListener('pointerleave', untip);
    el.addEventListener('focus', function () {
      var r = el.getBoundingClientRect();
      tip(content(), r.left + r.width / 2, r.top);
    });
    el.addEventListener('blur', untip);
  }

  // ---------- ช่องกรอก ----------
  var uid = 0;
  function nextId(p) { uid += 1; return (p || 'f') + uid; }

  function hintEl(id) { return h('p', { class: 'f-hint', id: id }); }
  function setHint(el, hint) {
    if (!el) return;
    var t = typeof hint === 'function' ? hint() : hint;
    el.textContent = t || '';
    el.hidden = !t;
  }

  /**
   * ช่องตัวเลข (บาท) พร้อมแถบเลื่อนถ้าต้องการ
   * cfg: label, unit, get(), set(v), min, max (ตัวเลขหรือฟังก์ชัน), hint, change(),
   *      slider: { max: ฟังก์ชันหรือตัวเลข, curve: 1 = เส้นตรง 2 = ละเอียดช่วงต้น, round: fn }, small: true, show: fn
   */
  function moneyField(cfg) {
    var fmt = cfg.fmt || baht;   // รูปแบบตัวเลขในช่อง (ค่าเริ่มต้น: บาทจำนวนเต็ม)
    var id = nextId('m'), hid = id + '-h';
    var input = h('input', { id: id, type: 'text', inputmode: cfg.fmt ? 'decimal' : 'numeric', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': cfg.hint ? hid : null });
    var box = h('div', { class: 'f-num' + (cfg.small ? ' sm' : '') }, [input, h('span', { class: 'f-unit', 'aria-hidden': 'true', text: cfg.unit || 'บาท' })]);
    var range = null, ends = null;
    var hint = cfg.hint ? hintEl(hid) : null;
    var labelOf = function () { return typeof cfg.label === 'function' ? cfg.label() : cfg.label; };
    var lab = h('label', { class: 'f-label', for: id, text: labelOf() });
    var wrap = h('div', { class: 'field' }, [lab, box]);
    function maxOf() { return typeof cfg.max === 'function' ? cfg.max() : (cfg.max === undefined ? 1e12 : cfg.max); }
    function minOf() { return typeof cfg.min === 'function' ? cfg.min() : (cfg.min || 0); }
    // slider.grow = ปลายแถบเลื่อนปกติ ถ้าพิมพ์ตัวเลขเกินจะขยายปลายให้ (ไม่ขยายระหว่างลาก เพื่อไม่ให้ปุ่มกระโดด)
    var curMax = null, dragging = false;
    function regrow(shrink) {
      if (!(cfg.slider && cfg.slider.grow)) return;
      var m = growMax(cfg.slider.grow, cfg.get());
      curMax = (shrink || curMax === null) ? m : Math.max(curMax, m);   // หดเฉพาะตอนพิมพ์ตัวเลขใหม่
    }
    function sliderMax() {
      if (cfg.slider.grow) { if (curMax === null) regrow(); return curMax; }
      var m = cfg.slider.max; return typeof m === 'function' ? m() : m;
    }
    var curve = cfg.slider && cfg.slider.curve ? cfg.slider.curve : 1;
    function toPos(v) { var m = sliderMax(); if (!(m > 0)) return 0; return Math.round(1000 * Math.pow(clamp(v / m, 0, 1), 1 / curve)); }
    function fromPos(p) {
      var m = sliderMax(), v = m * Math.pow(p / 1000, curve);
      if (cfg.slider.round) v = cfg.slider.round(v);
      return clamp(v, minOf(), Math.min(maxOf(), m));
    }
    if (cfg.slider) {
      range = h('input', { type: 'range', min: '0', max: '1000', step: '1', 'aria-label': labelOf() + ' แถบเลื่อน' });
      ends = h('div', { class: 'ends', 'aria-hidden': 'true' }, [h('span', { text: '0' }), h('span')]);
      wrap.appendChild(range);
      wrap.appendChild(ends);
      range.addEventListener('change', function () { dragging = false; regrow(); paint(); });
      range.addEventListener('input', function () {
        dragging = true;
        var v = fromPos(+range.value);
        cfg.set(v);
        input.value = fmt(cfg.get());
        paint();
        cfg.change();
      });
    }
    if (hint) wrap.appendChild(hint);
    function paint() {
      if (!range) return;
      var v = cfg.get();
      range.value = String(toPos(v));
      range.style.setProperty('--pct', (+range.value / 10) + '%');
      range.setAttribute('aria-valuetext', baht(v) + ' ' + (cfg.unit || 'บาท'));
      ends.lastChild.textContent = axis(sliderMax());
    }
    input.addEventListener('focus', function () { input.select(); });
    input.addEventListener('input', function () {
      var v = parseNum(input.value);
      // ลบจนช่องว่าง = 0 (ไม่อย่างนั้นโปรแกรมยังใช้ตัวเลขเดิมทั้งที่ช่องว่างแล้ว)
      if (v === null) { if (input.value.trim() !== '') return; v = minOf(); }
      cfg.set(clamp(v, minOf(), maxOf()));
      regrow(true);
      paint();
      cfg.change();
    });
    input.addEventListener('blur', function () { input.value = fmt(cfg.get()); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { input.value = fmt(cfg.get()); input.select(); }
    });
    function sync() {
      if (cfg.show) wrap.hidden = !cfg.show();
      if (typeof cfg.label === 'function') lab.textContent = labelOf();
      if (document.activeElement !== input) input.value = fmt(cfg.get());
      if (!dragging) regrow();
      paint();
      setHint(hint, cfg.hint);
    }
    return { el: wrap, sync: sync };
  }

  /** แถบเลื่อนเปอร์เซ็นต์ cfg: label, get() 0..1, set(v), min, max (0..1), step (0..1), valueText(), hint, change() */
  function pctField(cfg) {
    var id = nextId('p'), hid = id + '-h';
    var lo = cfg.min || 0, hi = cfg.max === undefined ? 1 : cfg.max, st = cfg.step || 0.01;
    var range = h('input', { id: id, type: 'range', min: String(lo * 100), max: String(hi * 100), step: String(st * 100), 'aria-describedby': cfg.hint ? hid : null });
    var val = h('span', { class: 'f-val', 'aria-hidden': 'true' });
    var hint = cfg.hint ? hintEl(hid) : null;
    var wrap = h('div', { class: 'field' }, [
      h('div', { class: 'f-top' }, [h('label', { class: 'f-label', for: id, text: cfg.label }), val]),
      range,
      h('div', { class: 'ends', 'aria-hidden': 'true' }, [h('span', { text: pct(lo) }), h('span', { text: pct(hi) })]),
      hint
    ]);
    function paint() {
      var v = cfg.get();
      range.value = String(Math.round(v * 100 / (st * 100)) * st * 100);
      range.style.setProperty('--pct', ((v - lo) / (hi - lo) * 100) + '%');
      var t = cfg.valueText ? cfg.valueText() : pct(v);
      val.textContent = t;
      range.setAttribute('aria-valuetext', t);
    }
    range.addEventListener('input', function () { cfg.set(+range.value / 100); paint(); setHint(hint, cfg.hint); cfg.change(); });
    function sync() { if (cfg.show) wrap.hidden = !cfg.show(); paint(); setHint(hint, cfg.hint); }
    return { el: wrap, sync: sync };
  }

  /** ปุ่มเลือกแบบแบ่งช่อง cfg: label, options [{v, t}], get(), set(v), hint, change(), show() */
  function segField(cfg) {
    var id = nextId('s'), hid = id + '-h';
    var hint = cfg.hint ? hintEl(hid) : null;
    var btns = cfg.options.map(function (o) {
      return h('button', {
        type: 'button', 'aria-pressed': 'false', text: o.t,
        onclick: function () { cfg.set(o.v); sync(); cfg.change(); }
      });
    });
    var grp = h('div', { class: 'seg', role: 'group', 'aria-labelledby': id, 'aria-describedby': cfg.hint ? hid : null }, btns);
    var wrap = h('div', { class: 'field' }, [h('span', { class: 'f-label', id: id, text: cfg.label }), grp, hint]);
    function sync() {
      if (cfg.show) wrap.hidden = !cfg.show();
      var v = cfg.get();
      cfg.options.forEach(function (o, i) { btns[i].setAttribute('aria-pressed', String(o.v === v)); });
      setHint(hint, cfg.hint);
    }
    return { el: wrap, sync: sync };
  }

  /** ช่องติ๊ก cfg: label, get(), set(bool), hint, change(), show() */
  function checkField(cfg) {
    var id = nextId('c'), hid = id + '-h';
    var box = h('input', { id: id, type: 'checkbox', 'aria-describedby': cfg.hint ? hid : null });
    var hint = cfg.hint ? hintEl(hid) : null;
    var wrap = h('div', { class: 'field' }, [
      h('label', { class: 'f-check', for: id }, [box, h('span', {}, [h('span', { class: 'f-label', text: cfg.label }), hint])])
    ]);
    box.addEventListener('change', function () { cfg.set(box.checked); setHint(hint, cfg.hint); cfg.change(); });
    function sync() { if (cfg.show) wrap.hidden = !cfg.show(); box.checked = !!cfg.get(); setHint(hint, cfg.hint); }
    return { el: wrap, sync: sync };
  }

  /** รายการเลือก cfg: label, options [{v, t}], get(), set(v), hint, change() */
  function selectField(cfg) {
    var id = nextId('l'), hid = id + '-h';
    var sel = h('select', { id: id, class: 'f-select', 'aria-describedby': cfg.hint ? hid : null },
      cfg.options.map(function (o) { return h('option', { value: o.v, text: o.t }); }));
    var hint = cfg.hint ? hintEl(hid) : null;
    var wrap = h('div', { class: 'field' }, [h('label', { class: 'f-label', for: id, text: cfg.label }), sel, hint]);
    sel.addEventListener('change', function () { cfg.set(sel.value); setHint(hint, cfg.hint); cfg.change(); });
    function sync() { if (cfg.show) wrap.hidden = !cfg.show(); sel.value = cfg.get(); setHint(hint, cfg.hint); }
    return { el: wrap, sync: sync };
  }

  /** ชิปตัวอย่าง cfg: label, items [{t, apply(), active()}], change() */
  function chipField(cfg) {
    var id = nextId('k');
    var btns = cfg.items.map(function (it) {
      return h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', text: it.t, onclick: function () { it.apply(); cfg.change(true); } });
    });
    var wrap = h('div', { class: 'field' }, [h('span', { class: 'f-label', id: id, text: cfg.label }), h('div', { class: 'chips', role: 'group', 'aria-labelledby': id }, btns)]);
    function sync() { cfg.items.forEach(function (it, i) { btns[i].setAttribute('aria-pressed', String(!!it.active())); }); }
    return { el: wrap, sync: sync };
  }

  /** ประกอบแผงกรอกข้อมูลจากรายการ: field, { group, items }, { details, items } */
  function panel(host, title, items, footer) {
    var syncs = [];
    function build(list, parent) {
      list.forEach(function (it) {
        if (!it) return;
        if (it.group !== undefined) {
          var g = h('div', { class: 'grp' }, it.group ? h('h3', { text: it.group }) : null);
          build(it.items, g);
          if (it.show) syncs.push(function () { g.hidden = !it.show(); });
          parent.appendChild(g);
        } else if (it.details) {
          var d = h('details', { class: 'more' }, h('summary', { text: it.details }));
          build(it.items, d);
          parent.appendChild(d);
        } else {
          parent.appendChild(it.el);
          syncs.push(it.sync);
        }
      });
    }
    clear(host);
    host.appendChild(h('h2', { text: title }));
    var body = h('div', { class: 'grp' });
    host.appendChild(body);
    build(items, body);
    if (footer) host.appendChild(h('div', { class: 'ctl-foot' }, footer));
    return { sync: function () { syncs.forEach(function (f) { f(); }); } };
  }

  // ---------- สเกลกราฟ ----------
  function niceStep(span, count) {
    if (!(span > 0)) return 1;
    var raw = span / Math.max(1, count), p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    var m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return m * p;
  }
  /** แกนที่เริ่ม 0 และจบที่ขีดถัดไปที่ครอบค่าสูงสุด */
  function niceAxis(dataMax, count) {
    if (!(dataMax > 0)) dataMax = 1;
    var st = niceStep(dataMax, count || 4), top = Math.ceil(dataMax / st - 1e-9) * st, out = [];
    for (var i = 0; i * st <= top + st * 1e-6; i++) out.push(i * st);
    return { max: top, ticks: out };
  }
  /** แกนที่ครอบทั้งค่าติดลบและค่าบวก (ถ้าไม่มีค่าติดลบ เริ่มที่ 0) */
  function niceRange(dataMin, dataMax, count) {
    if (!(dataMin < 0)) { var a = niceAxis(dataMax, count); a.min = 0; return a; }
    if (!(dataMax > 0)) dataMax = 0;
    var st = niceStep(dataMax - dataMin, count || 4);
    var lo = Math.floor(dataMin / st + 1e-9) * st, hi = Math.ceil(dataMax / st - 1e-9) * st, out = [];
    if (hi <= 0) hi = st;
    for (var v = lo; v <= hi + st * 1e-6; v += st) out.push(Math.abs(v) < st * 1e-6 ? 0 : v);
    return { min: lo, max: hi, ticks: out };
  }
  /** ขีดบนแกนที่ปลายแกนคงที่ (ขีดไม่เกินปลายแกน) */
  function ticksWithin(max, count) {
    var st = niceStep(max, count || 5), out = [];
    for (var i = 0; i * st <= max + st * 1e-6; i++) out.push(i * st);
    return out;
  }

  // ---------- กราฟเส้น (ใช้ทั้งแท็บ 1 และ 2) ----------
  function LineChart(host, aria) {
    var self = this;
    this.host = host;
    this.d = null;
    this.drag = false;
    this.svg = s('svg', { tabindex: '0', role: 'slider', 'aria-label': aria || 'กราฟ' });
    this.gBase = s('g');
    this.gData = s('g');
    this.gMark = s('g');
    this.hit = s('rect', { class: 'hit' });
    this.gHover = s('g', { 'pointer-events': 'none' });
    [this.gBase, this.gData, this.gMark, this.hit, this.gHover].forEach(function (g) { self.svg.appendChild(g); });
    host.appendChild(this.svg);

    this.hit.addEventListener('pointerdown', function (e) {
      if (!self.d) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      self.drag = true;
      try { self.hit.setPointerCapture(e.pointerId); } catch (err) { /* ไม่รองรับ */ }
      self.setFrom(e);
      self.hover(e);
    });
    this.hit.addEventListener('pointermove', function (e) {
      if (!self.d) return;
      if (self.drag) self.setFrom(e);
      self.hover(e);
    });
    function end(e) {
      self.drag = false;
      try { self.hit.releasePointerCapture(e.pointerId); } catch (err) { /* ไม่รองรับ */ }
      if (e.pointerType !== 'mouse') self.hover(null);
    }
    this.hit.addEventListener('pointerup', end);
    this.hit.addEventListener('pointercancel', end);
    this.hit.addEventListener('pointerleave', function () { if (!self.drag) self.hover(null); });
    this.svg.addEventListener('keydown', function (e) { self.key(e); });
    this.svg.addEventListener('blur', function () { self.hover(null); });
    if (window.ResizeObserver) {
      var lastW = 0;
      new ResizeObserver(function () {
        var w = host.clientWidth;
        if (w && Math.abs(w - lastW) > 1 && self.d) { lastW = w; self.render(self.d); }
      }).observe(host);
    }
  }

  LineChart.prototype.layout = function (d) {
    var w = Math.max(280, this.host.clientWidth || 600);
    var narrow = w < 560;
    var hgt = d.height ? d.height(w) : (narrow ? 270 : 330);
    var labels = !narrow && d.series.some(function (x) { return x.endLabel; });
    var m = { l: narrow ? 52 : 64, r: labels ? (d.labelRoom || 100) : 14, t: 46, b: 44 };
    return { w: w, h: hgt, m: m, pw: w - m.l - m.r, ph: hgt - m.t - m.b, labels: labels, narrow: narrow };
  };

  LineChart.prototype.X = function (v) { var L = this.L; return L.m.l + (this.d.x.max > 0 ? v / this.d.x.max : 0) * L.pw; };
  LineChart.prototype.Y = function (v) {
    var L = this.L, lo = this.d.y.min || 0, span = this.d.y.max - lo;
    return L.m.t + L.ph - (span > 0 ? (v - lo) / span : 0) * L.ph;
  };

  LineChart.prototype.render = function (d) {
    this.d = d;
    this.pendingX = null;
    var L = this.L = this.layout(d), self = this;
    var X = function (v) { return self.X(v); }, Y = function (v) { return self.Y(v); };
    var svg = this.svg;
    svg.setAttribute('viewBox', '0 0 ' + L.w + ' ' + L.h);
    svg.setAttribute('aria-valuemin', '0');
    svg.setAttribute('aria-valuemax', String(Math.round(d.x.max)));
    svg.setAttribute('aria-valuenow', String(Math.round(d.marker ? d.marker.x : 0)));
    if (d.marker && d.marker.valueText) svg.setAttribute('aria-valuetext', d.marker.valueText);

    // ฐาน: เส้นตาราง แกน ป้าย
    var base = clear(this.gBase);
    var x0 = L.m.l, x1 = L.m.l + L.pw, y0 = L.m.t, y1 = L.m.t + L.ph;
    d.y.ticks.forEach(function (t) {
      var y = Y(t);
      base.appendChild(s('line', { class: t === 0 ? 'axis' : 'grid', x1: x0, x2: x1, y1: y, y2: y }));
      base.appendChild(s('text', { x: x0 - 8, y: y + 4, 'text-anchor': 'end', class: 'n', text: d.y.fmt(t) }));
    });
    base.appendChild(s('text', { x: 0, y: 13, class: 'unit', text: d.y.title }));
    var markX = d.marker ? X(d.marker.x) : null;
    var pillW = d.marker ? Math.max(58, String(d.marker.pill || '').length * 7.4 + 22) : 0;
    d.x.ticks.forEach(function (t) {
      var x = X(t);
      if (markX !== null && Math.abs(x - markX) < pillW / 2 + 22) return;
      var anchor = t === 0 ? 'start' : (x > x1 - 20 ? 'end' : 'middle');
      base.appendChild(s('text', { x: t === 0 ? x0 : x, y: y1 + 18, 'text-anchor': anchor, class: 'n', text: d.x.fmt(t) }));
    });
    base.appendChild(s('text', { x: x1, y: L.h - 4, 'text-anchor': 'end', class: 'unit', text: d.x.title }));

    // ข้อมูล
    var g = clear(this.gData);
    if (d.wash) this.drawWash(g, d.wash);
    // ป้ายเส้นอ้างอิง: ถ้าชนป้ายก่อนหน้า ขึ้นแถวบน ถ้ายังชนก็ไม่แสดงป้าย (เส้นยังอยู่)
    var placed = [];
    (d.refs || []).slice().sort(function (a, b) { return a.x - b.x; }).forEach(function (r) {
      var x = X(r.x);
      if (x < x0 - 0.5 || x > x1 + 0.5) return;
      g.appendChild(s('line', { class: 'ref', x1: x, x2: x, y1: y0, y2: y1 }));
      var anchor = x > x1 - 90 ? 'end' : (x < x0 + 90 ? 'start' : 'middle');
      var t = s('text', { class: 'reflab', x: x, y: y0 - 9, 'text-anchor': anchor, text: r.label });
      g.appendChild(t);
      var w = t.getComputedTextLength ? t.getComputedTextLength() : r.label.length * 7;
      var a = anchor === 'end' ? x - w : (anchor === 'start' ? x : x - w / 2), b2 = a + w;
      var rows = [y0 - 9, y0 - 25], ok = false;
      for (var k = 0; k < rows.length && !ok; k++) {
        var hit = placed.some(function (q) { return q.y === rows[k] && a < q.b + 8 && b2 > q.a - 8; });
        if (!hit) { t.setAttribute('y', rows[k]); placed.push({ a: a, b: b2, y: rows[k] }); ok = true; }
      }
      if (!ok) g.removeChild(t);
    });
    d.series.forEach(function (se) {
      if (!se.pts.length) return;
      var path = se.pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join(' ');
      g.appendChild(s('path', { class: 'ln', d: path, stroke: se.color, 'stroke-width': se.width || 2 }));
    });
    if (L.labels) {
      var labs = d.series.filter(function (se) { return se.endLabel && se.pts.length; }).map(function (se) {
        return { t: se.endLabel, y: Y(se.pts[se.pts.length - 1][1]) + 4 };
      }).sort(function (a, b) { return a.y - b.y; });
      for (var i = 1; i < labs.length; i++) if (labs[i].y - labs[i - 1].y < 16) labs[i].y = labs[i - 1].y + 16;
      var over = labs.length ? labs[labs.length - 1].y - (y1 + 4) : 0;
      if (over > 0) labs.forEach(function (l) { l.y -= over; });
      labs.forEach(function (l) { g.appendChild(s('text', { class: 'lab', x: x1 + 8, y: l.y, text: l.t })); });
    }
    if (d.minPt) {
      var mx = X(d.minPt.x), my = Y(d.minPt.y);
      g.appendChild(s('circle', { class: 'dot', cx: mx, cy: my, r: 5, fill: d.minPt.color }));
      if (d.minPt.label) {
        var a2 = mx > x1 - 70 ? 'end' : (mx < x0 + 70 ? 'start' : 'middle');
        g.appendChild(s('text', { class: 'lab', x: mx, y: my - 12, 'text-anchor': a2, text: d.minPt.label }));
      }
    }

    // ตัวบอกตำแหน่งปัจจุบัน
    var mk = clear(this.gMark);
    if (d.marker) {
      var X0 = markX;
      mk.appendChild(s('line', { class: 'mark', x1: X0, x2: X0, y1: y0, y2: y1 }));
      if (d.gap && Math.abs(Y(d.gap.a) - Y(d.gap.b)) > 6) {
        var ya = Y(d.gap.a), yb = Y(d.gap.b);
        mk.appendChild(s('line', { class: 'gap', x1: X0, x2: X0, y1: ya, y2: yb }));
        var right = X0 < x0 + L.pw * 0.68;
        mk.appendChild(s('text', { class: 'lab', x: X0 + (right ? 10 : -10), y: (ya + yb) / 2 + 4, 'text-anchor': right ? 'start' : 'end', text: d.gap.label }));
      }
      (d.marker.dots || []).forEach(function (dt) {
        mk.appendChild(s('circle', { class: 'dot', cx: X0, cy: Y(dt.y), r: 5, fill: dt.color }));
      });
      var px = clamp(X0 - pillW / 2, x0 - 6, x1 - pillW + 6);
      mk.appendChild(s('rect', { x: px, y: y1 + 4, width: pillW, height: 21, rx: 4, fill: '#0e5e6f', class: 'grip' }));
      mk.appendChild(s('text', { x: px + pillW / 2, y: y1 + 19, 'text-anchor': 'middle', class: 'n', fill: '#fff', style: 'fill:#fff;font-weight:600', text: d.marker.pill || '' }));
    }

    this.hit.setAttribute('x', x0 - 8);
    this.hit.setAttribute('y', 0);
    this.hit.setAttribute('width', L.pw + 16);
    this.hit.setAttribute('height', y1 + 28);
    if (this.hoverX !== undefined && this.hoverX !== null) this.drawHover(this.hoverX, null);
  };

  /** ระบายพื้นที่ระหว่างสองเส้น สีตามเส้นที่ต่ำกว่า */
  LineChart.prototype.drawWash = function (g, w) {
    var A = this.d.series[w.a].pts, B = this.d.series[w.b].pts, self = this;
    if (A.length < 2 || A.length !== B.length) return;
    var runs = [], cur = null;
    function sign(i) { var dd = B[i][1] - A[i][1]; return Math.abs(dd) < 0.5 ? 0 : (dd > 0 ? 1 : -1); }
    function push(x, ya, yb, sg) {
      if (!cur || cur.sg !== sg) { if (cur) runs.push(cur); cur = { sg: sg, top: [], bot: [] }; }
      cur.top.push([x, ya]); cur.bot.push([x, yb]);
    }
    for (var i = 0; i < A.length; i++) {
      var sg = sign(i);
      if (i > 0) {
        var sp = sign(i - 1);
        if (sp !== 0 && sg !== 0 && sp !== sg) {
          var d0 = B[i - 1][1] - A[i - 1][1], d1 = B[i][1] - A[i][1], f = d0 / (d0 - d1);
          var xc = A[i - 1][0] + f * (A[i][0] - A[i - 1][0]), yc = A[i - 1][1] + f * (A[i][1] - A[i - 1][1]);
          push(xc, yc, yc, sp);
          push(xc, yc, yc, sg);
        }
      }
      push(A[i][0], A[i][1], B[i][1], sg === 0 ? (cur ? cur.sg : 0) : sg);
    }
    if (cur) runs.push(cur);
    runs.forEach(function (r) {
      if (r.sg === 0 || r.top.length < 2) return;
      var pts = r.top.concat(r.bot.slice().reverse()).map(function (p) { return self.X(p[0]).toFixed(1) + ',' + self.Y(p[1]).toFixed(1); }).join(' ');
      g.appendChild(s('polygon', { points: pts, fill: r.sg > 0 ? w.colorA : w.colorB, 'fill-opacity': w.opacity || 0.13 }));
    });
  };

  LineChart.prototype.valueAt = function (e) {
    var r = this.svg.getBoundingClientRect(), L = this.L;
    var px = (e.clientX - r.left) * (L.w / r.width);
    var v = (px - L.m.l) / L.pw * this.d.x.max;
    v = clamp(v, 0, this.d.x.max);
    var st = this.d.snap || 1;
    v = Math.round(v / st) * st;
    return clamp(v, 0, this.d.x.max);
  };
  LineChart.prototype.setFrom = function (e) { if (this.d.onSet) this.d.onSet(this.valueAt(e)); };
  LineChart.prototype.hover = function (e) {
    if (!e) { this.hoverX = null; clear(this.gHover); untip(); return; }
    this.drawHover(this.valueAt(e), e);
  };
  LineChart.prototype.drawHover = function (x, e) {
    this.hoverX = x;
    var g = clear(this.gHover), L = this.L, d = this.d, self = this;
    if (!d.tooltip) return;
    var info = d.tooltip(x);
    var X0 = this.X(x);
    g.appendChild(s('line', { class: 'cross', x1: X0, x2: X0, y1: L.m.t, y2: L.m.t + L.ph }));
    (info.dots || []).forEach(function (dt) { g.appendChild(s('circle', { class: 'dot', cx: X0, cy: self.Y(dt.y), r: 4.5, fill: dt.color })); });
    if (e) tip(tipBody(info.title, info.rows, info.foot), e.clientX, e.clientY);
  };
  LineChart.prototype.key = function (e) {
    var d = this.d;
    if (!d || !d.marker || !d.onSet) return;
    var st = d.keyStep || d.snap || 1, big = d.bigStep || st * 10, nx = null;
    var x = this.pendingX !== null && this.pendingX !== undefined ? this.pendingX : d.marker.x;
    switch (e.key) {
      case 'ArrowRight': case 'ArrowUp': nx = x + st; break;
      case 'ArrowLeft': case 'ArrowDown': nx = x - st; break;
      case 'PageUp': nx = x + big; break;
      case 'PageDown': nx = x - big; break;
      case 'Home': nx = 0; break;
      case 'End': nx = d.x.max; break;
      default: return;
    }
    e.preventDefault();
    this.pendingX = clamp(Math.round(nx / st) * st, 0, d.x.max);
    d.onSet(this.pendingX);
  };

  // ---------- แท่งซ้อน / แท่งแบ่งส่วน ----------
  /** แท่งแนวนอนหนึ่งแถว parts: [{name, value, color}] ค่าลบถูกข้าม */
  function stackBar(parts, total, scale, label) {
    var bar = h('div', { class: 'sbar', style: { '--w': String(scale) }, role: 'group', 'aria-label': label });
    var sum = parts.reduce(function (a, p) { return a + Math.max(0, p.value); }, 0);
    parts.forEach(function (p) {
      if (!(p.value > 0.5)) return;
      var seg = h('span', {
        class: 'seg-b', tabindex: '0', role: 'img',
        'aria-label': p.name + ' ' + baht(p.value) + ' บาท',
        style: { 'flex-grow': String(p.value), background: p.color }
      });
      bindTip(seg, function () {
        return tipBody(p.name, [{ color: p.color, name: 'จำนวน', value: baht(p.value) + ' บาท' }], 'คิดเป็น ' + pct(sum > 0 ? p.value / sum : 0, 1) + ' ของ' + label);
      });
      bar.appendChild(seg);
    });
    return bar;
  }

  window.UI = {
    baht: baht, pct: pct, axis: axis, parseNum: parseNum, clamp: clamp, roundTo: roundTo, niceRound: niceRound,
    h: h, s: s, clear: clear, fill: fill, $: $,
    tip: tip, untip: untip, tipBody: tipBody, bindTip: bindTip,
    moneyField: moneyField, pctField: pctField, segField: segField, checkField: checkField,
    selectField: selectField, chipField: chipField, panel: panel,
    phrase: phrase, chunks: chunks, keepUnits: keepUnits, niceAxis: niceAxis, niceRange: niceRange, growMax: growMax, ticksWithin: ticksWithin, LineChart: LineChart, stackBar: stackBar
  };
})();
