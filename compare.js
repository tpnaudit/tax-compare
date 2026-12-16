/* compare.js — แท็บ "จดบริษัทคุ้มไหม": เทียบภาษีทางบุคคลธรรมดากับนิติบุคคลตามระดับรายได้ */
(function () {
  'use strict';
  var T = window.TaxCore, U = window.UI, h = U.h, b = U.baht, $ = U.$;
  var COL = { ind: '#d9641e', co: '#1291a4', div: '#7d5fc4', wht: '#b5306a', cost: '#8795a0' };

  var TYPE_INFO = {
    freelance: { name: 'รับจ้างอิสระ ฟรีแลนซ์', hint: 'เงินได้ 40(2) หักค่าใช้จ่ายเหมา 50% รวมกับเงินเดือนแล้วไม่เกิน 100,000 บาท หักตามจริงไม่ได้' },
    trade60: { name: 'ขายของ ร้านอาหาร ขนส่ง', hint: 'เงินได้ 40(8) ที่หักเหมาได้ 60% เช่น ขายของที่ไม่ได้ผลิตเอง ร้านอาหาร ขนส่ง หรือเลือกหักตามจริง' },
    service: { name: 'ธุรกิจที่ไม่มีอัตราเหมา', hint: 'เงินได้ 40(8) ประเภทที่ไม่อยู่ในรายการอัตราเหมา หักค่าใช้จ่ายตามจริงเท่านั้น' },
    prof30: { name: 'วิชาชีพอิสระ', hint: 'เงินได้ 40(6) วิชากฎหมาย วิศวกรรม สถาปัตยกรรม การบัญชี หักเหมา 30% หรือตามจริง' },
    prof60: { name: 'การประกอบโรคศิลปะ', hint: 'เงินได้ 40(6) เช่น แพทย์ ทันตแพทย์ หักเหมา 60% หรือตามจริง' },
    contract: { name: 'รับเหมาที่จัดหาสัมภาระเอง', hint: 'เงินได้ 40(7) ผู้รับเหมาลงทุนซื้อวัสดุเอง หักเหมา 60% หรือตามจริง' }
  };
  var TYPE_ORDER = ['freelance', 'trade60', 'service', 'prof30', 'prof60', 'contract'];

  var PRESETS = [
    { t: 'ฟรีแลนซ์ 1.5 ล้าน', v: { type: 'freelance', revenue: 1500000, expenseRate: 0.2, otherSalary: 0 } },
    { t: 'ขายของออนไลน์ 3 ล้าน', v: { type: 'trade60', revenue: 3000000, expenseRate: 0.7, otherSalary: 0 } },
    { t: 'วิชาชีพอิสระ 2 ล้าน', v: { type: 'prof30', revenue: 2000000, expenseRate: 0.15, otherSalary: 0 } },
    { t: 'พนักงานมีงานเสริม', v: { type: 'freelance', revenue: 600000, expenseRate: 0.1, otherSalary: 600000 } }
  ];

  var DEF = {
    type: 'freelance', revenue: 1500000, expenseRate: 0.2, allowances: 60000, otherSalary: 0,
    companyCost: 40000, payout: 1, salaryMode: 'auto', salary: 600000, ownerPayType: '401',
    dividendMethod: 'auto', smeCapital: true, whtShare: 0, refundPersonal: true, refundCorp: false
  };
  var S = {};
  function reset() { for (var k in DEF) S[k] = DEF[k]; }
  reset();

  var pnl, chart, queued = false, ready = false;
  function change() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; render(); });
  }

  // ---------- แผงกรอกข้อมูล ----------
  function buildControls() {
    var chips = U.chipField({
      label: 'ลองตัวอย่าง (ตัวเลขสมมติ)',
      items: PRESETS.map(function (p) {
        return {
          t: p.t,
          apply: function () { for (var k in p.v) S[k] = p.v[k]; },
          active: function () { for (var k in p.v) if (S[k] !== p.v[k]) return false; return true; }
        };
      }),
      change: function () { pnl.sync(); change(); }
    });
    var typeF = U.selectField({
      label: 'ทำธุรกิจแบบไหน',
      options: TYPE_ORDER.map(function (k) { return { v: k, t: TYPE_INFO[k].name }; }),
      get: function () { return S.type; },
      set: function (v) { S.type = v; if (!T.TYPES[v].fee) S.ownerPayType = '401'; },
      hint: function () { return TYPE_INFO[S.type].hint; },
      change: function () { pnl.sync(); change(); }
    });
    var revF = U.moneyField({
      label: 'รายได้ต่อปี',
      get: function () { return S.revenue; }, set: function (v) { S.revenue = v; },
      min: 0, max: 500000000, slider: { max: 30000000, curve: 2, round: U.niceRound }, change: change
    });
    var expF = U.pctField({
      label: 'ค่าใช้จ่ายจริงของธุรกิจ', min: 0, max: 0.95, step: 0.01,
      get: function () { return S.expenseRate; }, set: function (v) { S.expenseRate = v; },
      valueText: function () { return U.pct(S.expenseRate) + ' = ' + b(S.revenue * S.expenseRate) + ' บาท'; },
      hint: 'ต้นทุนสินค้า ค่าจ้าง ค่าเช่า ค่าโฆษณา ที่มีหลักฐาน ใช้เท่ากันทั้งสองทาง', change: change
    });
    var allowF = U.moneyField({
      label: 'ค่าลดหย่อนรวมของคุณ', small: true, max: 5000000,
      get: function () { return S.allowances; }, set: function (v) { S.allowances = v; },
      hint: 'ส่วนตัว 60,000 บาท บวกประกัน กองทุน บุตร และพ่อแม่ที่ใช้สิทธิ์ได้', change: change
    });
    var costF = U.moneyField({
      label: 'ค่าทำบัญชีและสอบบัญชีของบริษัทต่อปี', small: true, max: 5000000,
      get: function () { return S.companyCost; }, set: function (v) { S.companyCost = v; },
      hint: 'รวมค่าทำบัญชี สอบบัญชี ยื่นแบบ และค่าธรรมเนียมรายปี ทางบุคคลธรรมดาไม่มีส่วนนี้', change: change
    });

    var otherSalF = U.moneyField({
      label: 'เงินเดือนประจำจากที่อื่นต่อปี', small: true, max: 100000000,
      get: function () { return S.otherSalary; }, set: function (v) { S.otherSalary = v; },
      hint: 'ถ้ามีงานประจำด้วย เงินเดือนทำให้อัตราภาษีขั้นสูงสุดของคุณสูงขึ้น', change: change
    });
    var whtF = U.pctField({
      label: 'รายได้ส่วนที่ลูกค้าหักภาษี ณ ที่จ่าย 3%', min: 0, max: 1, step: 0.05,
      get: function () { return S.whtShare; }, set: function (v) { S.whtShare = v; },
      valueText: function () { return U.pct(S.whtShare) + ' = ' + b(S.revenue * S.whtShare * 0.03) + ' บาท'; },
      hint: 'ลูกค้าที่เป็นบริษัทมักหักไว้ 3% ของค่าบริการ', change: function () { pnl.sync(); change(); }
    });
    var refP = U.checkField({
      label: 'ขอคืนภาษีบุคคลธรรมดาที่ถูกหักเกิน',
      get: function () { return S.refundPersonal; }, set: function (v) { S.refundPersonal = v; },
      hint: 'ถ้าไม่ขอคืน ส่วนที่ถูกหักเกินภาษีจริงนับเป็นต้นทุน',
      show: function () { return S.whtShare > 0 || S.otherSalary > 0; }, change: change
    });
    var refC = U.checkField({
      label: 'บริษัทขอคืนภาษีที่ถูกหักเกิน',
      get: function () { return S.refundCorp; }, set: function (v) { S.refundCorp = v; },
      hint: 'ค่าเริ่มต้นคือไม่ขอคืน ส่วนที่ถูกหักเกินภาษีจริงจึงเสียเปล่า',
      show: function () { return S.whtShare > 0; }, change: change
    });
    var salMode = U.segField({
      label: 'เงินเดือนที่บริษัทจ่ายให้คุณ',
      options: [{ v: 'auto', t: 'หาจุดที่ภาษีต่ำสุด' }, { v: 'manual', t: 'กำหนดเอง' }],
      get: function () { return S.salaryMode; },
      set: function (v) {
        if (v === 'manual' && S.salaryMode !== 'manual') S.salary = U.roundTo(T.calcCompany(S).salary, 12000);
        S.salaryMode = v;
      },
      change: function () { pnl.sync(); change(); }
    });
    var salF = U.moneyField({
      label: 'เงินเดือนต่อเดือน', unit: 'บาท/เดือน', small: true, max: 10000000,
      get: function () { return S.salary / 12; }, set: function (v) { S.salary = v * 12; },
      show: function () { return S.salaryMode === 'manual'; }, change: change
    });
    var payType = U.segField({
      label: 'บริษัทจ่ายให้คุณเป็น',
      options: [{ v: '401', t: 'เงินเดือน 40(1)' }, { v: '406', t: 'ค่าวิชาชีพ 40(6)' }],
      get: function () { return S.ownerPayType; }, set: function (v) { S.ownerPayType = v; },
      hint: 'ค่าวิชาชีพหักเหมาได้ตามอัตรา 40(6) ใช้ได้เมื่อคุณให้บริการวิชาชีพแก่บริษัทจริง',
      show: function () { return T.TYPES[S.type].fee; }, change: change
    });
    var payF = U.pctField({
      label: 'จ่ายเงินปันผล', min: 0, max: 1, step: 0.05,
      get: function () { return S.payout; }, set: function (v) { S.payout = v; },
      valueText: function () { return U.pct(S.payout) + ' ของกำไรหลังภาษี'; },
      hint: 'ส่วนที่ไม่จ่ายเก็บไว้ในบริษัท', change: change
    });
    var divF = U.segField({
      label: 'ภาษีเงินปันผล',
      options: [{ v: 'auto', t: 'เลือกที่ต่ำกว่า' }, { v: 'final', t: 'จบที่ 10%' }, { v: 'credit', t: 'รวมคำนวณ' }],
      get: function () { return S.dividendMethod; }, set: function (v) { S.dividendMethod = v; },
      hint: 'รวมคำนวณได้เครดิตภาษีเงินปันผล แต่ต้องรวมเงินปันผลทุกบริษัทที่ได้รับ', change: change
    });
    var smeF = U.checkField({
      label: 'ทุนชำระแล้วไม่เกิน 5 ล้านบาท',
      get: function () { return S.smeCapital; }, set: function (v) { S.smeCapital = v; },
      hint: 'ได้อัตรา SME เมื่อรายได้ไม่เกิน 30 ล้านบาทด้วย', change: change
    });

    pnl = U.panel($('c-controls'), 'ข้อมูลธุรกิจของคุณ', [
      chips, typeF, revF, expF, allowF, costF,
      { details: 'ตั้งค่าเพิ่มเติม', items: [
        { group: 'เงินได้อื่นและภาษีหัก ณ ที่จ่าย', items: [otherSalF, whtF, refP, refC] },
        { group: 'ถ้าจดบริษัท', items: [salMode, salF, payType, payF, divF, smeF] }
      ] }
    ], [h('button', { type: 'button', class: 'btn ghost', text: 'กลับเป็นค่าเริ่มต้น', onclick: function () { reset(); pnl.sync(); change(); } })]);
  }

  // ---------- ค่าที่ใช้ซ้ำ (เส้นกราฟไม่ขึ้นกับรายได้ปัจจุบัน) ----------
  function curveKey() {
    return JSON.stringify(S, function (k, v) { return k === 'revenue' ? undefined : v; });
  }
  var beMemo = { key: null, val: null }, cvMemo = { key: null, val: null };
  function breakevens() {
    var k = curveKey();
    if (beMemo.key !== k) beMemo = { key: k, val: T.breakevens(S) };
    return beMemo.val;
  }
  var LADDER = [1e6, 2e6, 3e6, 5e6, 1e7, 2e7, 3e7, 5e7, 1e8, 2e8, 5e8];
  function pickMax(rev, bes) {
    var need = Math.max(rev * 1.25, 800000);
    var first = bes.length ? bes[0].x : null;
    if (first !== null && first > rev && first <= 4 * Math.max(rev, 500000)) need = Math.max(need, first * 1.3);
    for (var i = 0; i < LADDER.length; i++) if (LADDER[i] >= need) return LADDER[i];
    return LADDER[LADDER.length - 1];
  }
  function curve(L, bes) {
    var k = curveKey() + '|' + L;
    if (cvMemo.key !== k) cvMemo = { key: k, val: T.curve(S, L, 120, bes.map(function (x) { return x.x; })) };
    return cvMemo.val;
  }

  // ---------- วาด ----------
  function render() {
    if (!ready) return;
    pnl.sync();
    var r = T.compare(S);
    var bes = breakevens();
    var L = pickMax(S.revenue, bes);
    var pts = curve(L, bes).slice();
    if (S.revenue > 0 && S.revenue < L) {
      var at = T.costAt(S, S.revenue), i = 0;
      while (i < pts.length && pts[i].x < at.x) i++;
      if (!(pts[i] && Math.abs(pts[i].x - at.x) < 1e-6)) pts.splice(i, 0, at);
    }
    verdict(r, bes);
    readout(r, bes);
    drawChart(r, bes, L, pts);
    bars(r);
    summary(r);
    notes(r);
    details(r);
    if (!$('c-table').hidden) table(r, bes, L);
  }

  function key(color) { return h('span', { class: 'key', style: { background: color }, 'aria-hidden': 'true' }); }

  function mainText(r) {
    var p;
    if (S.revenue <= 0) p = { parts: ['ใส่รายได้ต่อปี', 'เพื่อเริ่มเทียบ'], c: null };
    else if (Math.abs(r.saving) < 1000) p = { parts: ['สองทางเสียใกล้เคียงกัน ', 'ต่างกันไม่ถึง ', '1,000 บาทต่อปี'], c: null };
    else if (r.saving > 0) p = { parts: ['จดบริษัท', 'เสียน้อยกว่า ', b(r.saving) + ' บาทต่อปี'], c: COL.co };
    else p = { parts: ['ทำในนามบุคคลธรรมดา', 'เสียน้อยกว่า ', b(-r.saving) + ' บาทต่อปี'], c: COL.ind };
    p.t = p.parts.join('');
    return p;
  }

  function verdict(r, bes) {
    var co = r.company, m = mainText(r), sub = [];
    if (bes.length === 1) {
      sub.push('จุดคุ้มอยู่ที่รายได้ประมาณ ', h('b', { text: b(U.roundTo(bes[0].x, 1000)) }), ' บาทต่อปี ',
        bes[0].to === 'company' ? 'รายได้สูงกว่านี้จดบริษัทคุ้มกว่า' : 'รายได้สูงกว่านี้บุคคลธรรมดาคุ้มกว่า');
    } else if (bes.length > 1) {
      sub.push('สองทางสลับกันถูกกว่า ' + bes.length + ' ครั้ง ที่รายได้ ' + bes.map(function (x) { return b(U.roundTo(x.x, 1000)); }).join(', ') + ' บาท');
    } else {
      sub.push(r.individual.routeCost <= co.routeCost
        ? 'ในช่วงรายได้ไม่เกิน 30 ล้านบาท ทางบุคคลธรรมดาเสียน้อยกว่าตลอด'
        : 'ในช่วงรายได้ไม่เกิน 30 ล้านบาท จดบริษัทเสียน้อยกว่าตลอด');
    }
    sub.push(' · คิดรวมค่าทำบัญชีและสอบบัญชีของบริษัท ' + b(S.companyCost) + ' บาทต่อปีแล้ว');

    var act = null;
    if (co.profitBeforeOwner > 0 && S.revenue > 0) {
      var line = co.salary < 1
        ? ['ถ้าจด: ไม่ต้องจ่ายเงินเดือนให้ตัวเอง เอากำไรออกเป็นเงินปันผลเสียน้อยกว่า']
        : ['ถ้าจด: ' + (co.salaryAuto ? 'เงินเดือนของคุณที่ภาษีรวมต่ำสุดประมาณ ' : 'เงินเดือนที่กำหนดไว้ '), h('b', { text: b(U.roundTo(co.salary / 12, 100)) }), ' บาทต่อเดือน'];
      act = h('div', { class: 'v-act' }, [h('span', {}, line),
        h('button', { type: 'button', class: 'btn ghost', text: 'วางแผนเงินเดือนและปันผลต่อ', onclick: toPlan })]);
    }
    U.fill($('c-verdict'), [
      h('p', { class: 'v-ctx' }, ['ที่รายได้ ', h('b', { text: b(S.revenue) }), ' บาทต่อปี · ค่าใช้จ่ายจริง ' + U.pct(S.expenseRate) + ' · ' + TYPE_INFO[S.type].name]),
      h('p', { class: 'v-main' }, [m.c ? key(m.c) : null, U.chunks(m.parts)]),
      h('p', { class: 'v-sub' }, sub),
      act
    ]);
    U.keepUnits($('c-verdict'));
    window.App.bar('compare', m.t);
    window.App.say('compare', m.t);
  }

  function ro(color, name, val, note, kind) {
    return h('div', { class: 'ro' }, [
      h('span', { class: 'sw' + (kind ? ' ' + kind : ''), style: color ? { background: color } : null }),
      h('span', { class: 'ro-name', text: name }),
      h('span', { class: 'ro-val' }, [val, h('small', { text: 'บาท' })]),
      h('span', { class: 'ro-note', text: note })
    ]);
  }
  function readout(r, bes) {
    var ind = r.individual, co = r.company;
    U.fill($('c-readout'), [
      ro(COL.ind, 'บุคคลธรรมดา', b(ind.routeCost), ind.whtForgone > 0.5 ? 'ภาษีเงินได้และภาษีถูกหักที่ไม่ขอคืน' : 'ภาษีเงินได้บุคคลธรรมดา'),
      ro(COL.co, 'นิติบุคคล', b(co.routeCost), 'ภาษี ' + b(co.totalTax) + ' + ค่าบริษัท ' + b(co.companyCost)),
      bes.length ? ro(null, 'จุดคุ้ม', b(U.roundTo(bes[0].x, 1000)), 'รายได้ที่สองทางเสียเท่ากัน', 'ref') : null
    ]);
    U.keepUnits($('c-readout'));
  }

  function drawChart(r, bes, L, pts) {
    var ind = r.individual, co = r.company;
    var maxY = 0;
    pts.forEach(function (p) { maxY = Math.max(maxY, p.individual, p.company); });
    var yAx = U.niceAxis(maxY * 1.04, 4);
    var narrow = ($('c-chart').clientWidth || 600) < 560;
    chart.render({
      height: function (w) { return w < 560 ? 280 : 340; },
      x: { max: L, ticks: U.ticksWithin(L, narrow ? 4 : 5), fmt: U.axis, title: 'รายได้ต่อปี (บาท)' },
      y: { max: yAx.max, ticks: yAx.ticks, fmt: U.axis, title: 'ภาษีและต้นทุนต่อปี (บาท)' },
      series: [
        { name: 'บุคคลธรรมดา', color: COL.ind, pts: pts.map(function (p) { return [p.x, p.individual]; }), endLabel: 'บุคคลธรรมดา' },
        { name: 'นิติบุคคล', color: COL.co, pts: pts.map(function (p) { return [p.x, p.company]; }), endLabel: 'นิติบุคคล' }
      ],
      labelRoom: 96,
      wash: { a: 0, b: 1, colorA: COL.ind, colorB: COL.co, opacity: 0.12 },
      refs: bes.filter(function (x) { return x.x < L; }).map(function (x) { return { x: x.x, label: 'จุดคุ้ม ' + b(U.roundTo(x.x, 1000)) }; }),
      marker: {
        x: Math.min(S.revenue, L), pill: U.axis(S.revenue),
        valueText: 'รายได้ ' + b(S.revenue) + ' บาทต่อปี บุคคลธรรมดา ' + b(ind.routeCost) + ' นิติบุคคล ' + b(co.routeCost),
        dots: [{ y: ind.routeCost, color: COL.ind }, { y: co.routeCost, color: COL.co }]
      },
      gap: S.revenue > 0 ? { a: ind.routeCost, b: co.routeCost, label: 'ต่าง ' + b(Math.abs(r.saving)) } : null,
      snap: 10000, keyStep: 10000, bigStep: 100000,
      onSet: function (x) { S.revenue = x; change(); },
      tooltip: function (x) {
        var c = T.costAt(S, x), d = c.individual - c.company;
        return {
          title: 'รายได้ ' + b(x) + ' บาทต่อปี',
          rows: [
            { color: COL.ind, name: 'บุคคลธรรมดา', value: b(c.individual) },
            { color: COL.co, name: 'นิติบุคคล', value: b(c.company) }
          ],
          foot: Math.abs(d) < 1000 ? 'สองทางใกล้เคียงกัน' : (d > 0 ? 'จดบริษัทเสียน้อยกว่า ' : 'บุคคลธรรมดาเสียน้อยกว่า ') + b(Math.abs(d)),
          dots: [{ y: c.individual, color: COL.ind }, { y: c.company, color: COL.co }]
        };
      }
    });
  }

  function legendItem(color, name, extra) {
    return h('li', {}, [h('span', { class: 'sw', style: { background: color } }), h('span', { text: name }), extra ? h('span', { class: 'lg-val', text: extra }) : null]);
  }

  function bars(r) {
    var ind = r.individual, co = r.company;
    var pitCo = co.parts.pit, citCo = co.parts.cit;
    if (pitCo < 0) { citCo = Math.max(0, citCo + pitCo); pitCo = 0; }
    var cats = [
      { id: 'pit', name: 'ภาษีเงินได้บุคคลธรรมดา', color: COL.ind },
      { id: 'cit', name: 'ภาษีเงินได้นิติบุคคล', color: COL.co },
      { id: 'div', name: 'ภาษีเงินปันผล 10%', color: COL.div },
      { id: 'wht', name: 'ภาษีถูกหัก ณ ที่จ่ายที่ไม่ได้ขอคืน', color: COL.wht },
      { id: 'cost', name: 'ค่าทำบัญชีและสอบบัญชีของบริษัท', color: COL.cost }
    ];
    var byId = {};
    cats.forEach(function (c) { byId[c.id] = c; });
    function part(id, v) { return { name: byId[id].name, color: byId[id].color, value: v, id: id }; }
    var A = [part('pit', ind.parts.pit), part('wht', ind.parts.wht)];
    var B = [part('cit', citCo), part('div', co.parts.dividend), part('pit', pitCo), part('wht', co.parts.wht), part('cost', co.companyCost)];
    var max = Math.max(ind.routeCost, co.routeCost, 1);
    function row(name, parts, total, label) {
      return h('div', { class: 'sbar-row' }, [
        h('div', { class: 'sbar-name', text: name }),
        h('div', { class: 'sbar-line' }, [
          total > 0.5 ? U.stackBar(parts, total, total / max, label) : h('span', { class: 'sbar-zero', text: 'ไม่มีภาษี' }),
          h('span', { class: 'sbar-total', text: b(total) })
        ])
      ]);
    }
    $('c-bars-sub').textContent = 'ที่รายได้ ' + b(S.revenue) + ' บาทต่อปี ความยาวแท่งคือภาษีและต้นทุนทั้งปีของแต่ละทาง';
    U.fill($('c-bars'), [
      row('บุคคลธรรมดา', A, ind.routeCost, 'ทางบุคคลธรรมดา'),
      row('นิติบุคคล', B, co.routeCost, 'ทางนิติบุคคล')
    ]);
    var used = {};
    A.concat(B).forEach(function (p) { if (p.value > 0.5) used[p.id] = true; });
    U.fill($('c-bars-legend'), cats.filter(function (c) { return used[c.id]; }).map(function (c) { return legendItem(c.color, c.name); }));
  }

  function tr(label, cells, cls) {
    return h('tr', { class: cls || null }, [h('th', { scope: 'row', text: label })].concat(cells.map(function (c) { return h('td', { class: 'n', text: c }); })));
  }
  function neg(v) { return v > 0.5 ? '(' + b(v) + ')' : '–'; }
  function tbl(head, rows) {
    return h('table', {}, [
      h('thead', {}, h('tr', {}, head.map(function (t, i) { return h('th', { scope: 'col', class: i ? 'n' : null, text: t }); }))),
      h('tbody', {}, rows)
    ]);
  }

  function summary(r) {
    var ind = r.individual, co = r.company, rows = [];
    rows.push(tr('รายได้ของธุรกิจ', [b(ind.revenue), b(co.revenue)]));
    if (S.otherSalary > 0) rows.push(tr('เงินเดือนจากที่อื่น', [b(S.otherSalary), b(S.otherSalary)]));
    rows.push(tr('หัก ค่าใช้จ่ายจริงของธุรกิจ', [neg(ind.expense), neg(co.expense)]));
    rows.push(tr('หัก ค่าทำบัญชีและสอบบัญชีของบริษัท', ['–', neg(co.companyCost)]));
    rows.push(tr('หัก ภาษีทั้งหมด', [neg(ind.totalTax), neg(co.totalTax)]));
    rows.push(tr('เหลือเป็นเงินของคุณ', [b(ind.wealth), b(co.wealth)], 'total'));
    rows.push(tr('ถึงมือคุณแล้ว', [b(ind.cash), b(co.cash)]));
    rows.push(tr('ยังเก็บไว้ในบริษัท', ['–', b(co.retained)]));
    U.fill($('c-summary'), tbl(['', 'บุคคลธรรมดา', 'นิติบุคคล'], rows));
  }

  function notes(r) {
    var ind = r.individual, co = r.company, out = [], t = T.TYPES[S.type];
    if (S.revenue <= 0) { U.fill($('c-notes'), h('li', { text: 'ใส่รายได้ต่อปีเพื่อดูข้อสังเกต' })); return; }
    if (t.shared && ind.revenue + S.otherSalary > 200000) {
      out.push('เงินได้ 40(2) หักค่าใช้จ่ายได้รวมกับเงินเดือนไม่เกิน 100,000 บาท ถ้าค่าใช้จ่ายจริงสูงกว่านี้ จดบริษัทจะหักได้ตามจริง');
    } else if (ind.dedMethod === 'flat' && ind.flatAmount > ind.expense + 1) {
      out.push('ทางบุคคลธรรมดาเลือกหักค่าใช้จ่ายเหมา ' + b(ind.dedBiz) + ' บาท ซึ่งมากกว่าค่าใช้จ่ายจริง ' + b(ind.expense) + ' บาท แต่บริษัทหักได้เฉพาะค่าใช้จ่ายจริง');
    } else if (ind.dedMethod === 'actual' && t.flat > 0) {
      out.push('ค่าใช้จ่ายจริง ' + b(ind.expense) + ' บาท มากกว่าอัตราเหมา ' + U.pct(t.flat) + ' ทางบุคคลธรรมดาจึงหักตามจริง');
    }
    if (ind.usedMinTax) out.push('ภาษีบุคคลธรรมดาคิดจากวิธีที่ 2 คือ 0.5% ของรายได้ ได้ ' + b(ind.taxMin) + ' บาท เพราะสูงกว่าวิธีเงินได้สุทธิ ' + b(ind.taxProgressive) + ' บาท');
    out.push('ทางบุคคลธรรมดา เงินได้สุทธิ ' + b(ind.net) + ' บาท เสียภาษีขั้นสูงสุด ' + U.pct(ind.topRate) +
      ' · ถ้าจดบริษัท เงินได้สุทธิของคุณ ' + b(co.owner.net) + ' บาท ขั้นสูงสุด ' + U.pct(co.owner.topRate));
    if (co.taxable > 0) {
      out.push(co.sme
        ? 'บริษัทได้อัตรา SME: กำไรสุทธิ 300,000 บาทแรกไม่เสียภาษี ส่วนที่เกินถึง 3 ล้านบาทเสีย 15% กำไรสุทธิ ' + b(co.taxable) + ' บาท เสีย ' + b(co.cit) + ' บาท'
        : 'บริษัทเสียภาษี 20% ของกำไรสุทธิ ' + (r.smeLost ? 'เพราะรายได้เกิน 30 ล้านบาท' : 'เพราะทุนชำระแล้วเกิน 5 ล้านบาท') + ' ได้ ' + b(co.cit) + ' บาท');
    }
    if (co.dividend > 0.5) {
      out.push(co.dividendMethod === 'credit'
        ? 'เงินปันผล ' + b(co.dividend) + ' บาท เลือกรวมคำนวณ ได้เครดิตภาษีเงินปันผล ' + b(co.owner.credit) + ' บาท เพราะเสียน้อยกว่าแบบจบที่ 10%'
        : 'เงินปันผล ' + b(co.dividend) + ' บาท ให้บริษัทหักภาษี 10% แล้วจบ ไม่ต้องนำมารวมคำนวณ');
    }
    if (co.retained > 0.5) out.push('เงินที่เก็บไว้ในบริษัท ' + b(co.retained) + ' บาท ยังไม่ได้เสียภาษีเงินปันผล ถ้าจ่ายภายหลังจะเสียอีกประมาณ ' + b(co.retained * 0.1) + ' บาท');
    if (ind.whtForgone > 0.5) out.push('ทางบุคคลธรรมดาถูกหักภาษีไว้เกินภาษีจริง ' + b(ind.whtForgone) + ' บาท ถ้าขอคืน ต้นทุนส่วนนี้จะหายไป');
    if (co.whtForgoneCorp > 0.5) out.push('บริษัทถูกหักภาษี ณ ที่จ่าย ' + b(co.whtCorp) + ' บาท มากกว่าภาษีที่ต้องเสีย ส่วนที่เกิน ' + b(co.whtForgoneCorp) + ' บาท เสียเปล่าถ้าไม่ขอคืน');
    if (r.vat) out.push('รายได้เกิน 1.8 ล้านบาทต่อปี ต้องจดทะเบียนภาษีมูลค่าเพิ่มทั้งทางบุคคลธรรมดาและบริษัท เครื่องมือนี้ยังไม่ได้รวม VAT');
    U.fill($('c-notes'), out.map(function (t2) { return h('li', {}, U.phrase(t2)); }));
  }

  function details(r) {
    var ind = r.individual, co = r.company, o = co.owner, t = T.TYPES[S.type];
    var A = [];
    A.push(tr('เงินได้จากธุรกิจ ' + t.sec, [b(ind.revenue)]));
    if (ind.otherSalary > 0) A.push(tr('เงินเดือนจากที่อื่น 40(1)', [b(ind.otherSalary)]));
    if (ind.otherSalary > 0) A.push(tr('หัก ค่าใช้จ่ายของเงินเดือน', [neg(ind.dedSalary)]));
    A.push(tr('หัก ค่าใช้จ่ายของธุรกิจ (' + (ind.dedMethod === 'flat' ? 'เหมา ' + U.pct(t.flat) + (t.shared ? ' ไม่เกิน 100,000' : '') : 'ตามจริง') + ')', [neg(ind.dedBiz)]));
    A.push(tr('หัก ค่าลดหย่อน', [neg(ind.allowances)]));
    A.push(tr('เงินได้สุทธิ', [b(ind.net)], 'sum'));
    A.push(tr('ภาษีวิธีที่ 1 อัตราก้าวหน้า', [b(ind.taxProgressive)]));
    A.push(tr('ภาษีวิธีที่ 2 ร้อยละ 0.5 ของเงินได้ที่ไม่ใช่เงินเดือน', [b(ind.taxMin)]));
    A.push(tr('ภาษีเงินได้บุคคลธรรมดา (วิธีที่สูงกว่า)', [b(ind.pit)]));
    if (ind.whtForgone > 0.5) A.push(tr('ภาษีถูกหัก ณ ที่จ่ายที่ไม่ได้ขอคืน', [b(ind.whtForgone)]));
    A.push(tr('รวมต้นทุนทางบุคคลธรรมดา', [b(ind.routeCost)], 'total'));

    var B = [];
    B.push(h('tr', { class: 'sec' }, h('th', { colspan: '2', scope: 'colgroup', text: 'บริษัท' })));
    B.push(tr('รายได้', [b(co.revenue)]));
    B.push(tr('หัก ค่าใช้จ่ายจริง', [neg(co.expense)]));
    B.push(tr('หัก ค่าทำบัญชีและสอบบัญชี', [neg(co.companyCost)]));
    B.push(tr('กำไรก่อนจ่ายเจ้าของ', [b(co.profitBeforeOwner)], 'sum'));
    B.push(tr('หัก ' + (co.payType === '406' ? 'ค่าวิชาชีพที่จ่ายเจ้าของ' : 'เงินเดือนเจ้าของ'), [neg(co.salary)]));
    B.push(tr('กำไรสุทธิ', [b(co.profit)], 'sum'));
    B.push(tr('ภาษีเงินได้นิติบุคคล (' + (co.sme ? 'SME' : '20%') + ')', [b(co.cit)]));
    if (co.whtForgoneCorp > 0.5) B.push(tr('ภาษีถูกหักที่บริษัทไม่ได้ขอคืน', [b(co.whtForgoneCorp)]));
    B.push(tr('กำไรหลังภาษี', [b(co.afterTax)]));
    B.push(tr('เงินปันผลจ่าย (' + U.pct(co.payout) + ')', [b(co.dividend)]));
    B.push(h('tr', { class: 'sec' }, h('th', { colspan: '2', scope: 'colgroup', text: 'เจ้าของ' })));
    if (o.inc1 > 0) B.push(tr('เงินเดือน 40(1)' + (S.otherSalary > 0 ? ' รวมจากที่อื่น' : ''), [b(o.inc1)]));
    if (o.inc1 > 0) B.push(tr('หัก ค่าใช้จ่าย 50% ไม่เกิน 100,000', [neg(o.ded1)]));
    if (o.inc6 > 0) B.push(tr('ค่าวิชาชีพ 40(6)', [b(o.inc6)]));
    if (o.inc6 > 0) B.push(tr('หัก ค่าใช้จ่ายเหมา ' + U.pct(t.flat), [neg(o.ded6)]));
    if (o.dividendIncluded > 0) B.push(tr('เงินปันผลรวมเครดิตภาษีที่นำมารวมคำนวณ', [b(o.dividendIncluded)]));
    B.push(tr('หัก ค่าลดหย่อน', [neg(S.allowances)]));
    B.push(tr('เงินได้สุทธิ', [b(o.net)], 'sum'));
    B.push(tr('ภาษีเงินได้บุคคลธรรมดา', [b(o.pit)]));
    if (o.credit > 0.5) B.push(tr('หัก เครดิตภาษีเงินปันผล', [neg(o.credit)]));
    if (o.dividendTax > 0.5) B.push(tr('ภาษีเงินปันผลหัก ณ ที่จ่าย 10%', [b(o.dividendTax)]));
    if (o.whtForgone > 0.5) B.push(tr('ภาษีถูกหักที่เจ้าของไม่ได้ขอคืน', [b(o.whtForgone)]));
    B.push(tr('รวมภาษีทั้งบริษัทและเจ้าของ', [b(co.totalTax)], 'sum'));
    B.push(tr('รวมต้นทุนทางนิติบุคคล (ภาษี + ค่าบริษัท)', [b(co.routeCost)], 'total'));

    U.fill($('c-detail-body'), [
      h('div', {}, [h('h3', {}, [h('span', { class: 'sw', style: { background: COL.ind } }), 'บุคคลธรรมดา']), h('div', { class: 'tbl-wrap' }, tbl(['รายการ', 'บาท'], A))]),
      h('div', {}, [h('h3', {}, [h('span', { class: 'sw', style: { background: COL.co } }), 'นิติบุคคล']), h('div', { class: 'tbl-wrap' }, tbl(['รายการ', 'บาท'], B))])
    ]);
  }

  function table(r, bes, L) {
    var xs = [];
    for (var i = 1; i <= 10; i++) xs.push(L * i / 10);
    xs.push(S.revenue);
    bes.forEach(function (x) { if (x.x < L) xs.push(U.roundTo(x.x, 1000)); });
    xs = xs.filter(function (x, j) { return x > 0 && xs.indexOf(x) === j; }).sort(function (a, c) { return a - c; });
    var rows = xs.map(function (x) {
      var c = T.costAt(S, x), d = c.individual - c.company;
      var who = Math.abs(d) < 1000 ? 'ใกล้เคียงกัน' : (d > 0 ? 'นิติบุคคล' : 'บุคคลธรรมดา');
      var isBe = bes.some(function (e) { return U.roundTo(e.x, 1000) === x; });
      var label = b(x) + (x === S.revenue ? ' (ตอนนี้)' : (isBe ? ' (จุดคุ้ม)' : ''));
      return h('tr', { class: x === S.revenue ? 'here' : null }, [
        h('th', { scope: 'row', class: 'n', text: label }),
        h('td', { class: 'n', text: b(c.individual) }), h('td', { class: 'n', text: b(c.company) }),
        h('td', { class: 'n', text: b(Math.abs(d)) }), h('td', { text: who })
      ]);
    });
    U.fill($('c-table'), tbl(['รายได้ต่อปี', 'บุคคลธรรมดา', 'นิติบุคคล (รวมค่าบริษัท)', 'ต่าง', 'ทางที่เสียน้อยกว่า'], rows));
  }

  function toPlan() {
    var co = T.calcCompany(S);
    window.App.toPlan({
      profitBefore: Math.max(0, Math.round(co.profitBeforeOwner)),
      salary: Math.min(U.roundTo(co.salary, 12000), Math.max(0, Math.round(co.profitBeforeOwner))),
      sme: co.sme, whtCorp: Math.round(co.whtCorp), refundCorp: S.refundCorp, lossCarry: 0,
      otherSalary: S.otherSalary, otherIncome: 0, otherIncomeExp: 0, allowances: S.allowances,
      otherWht: 0, refundPersonal: S.refundPersonal, rent: 0, interest: 0,
      payout: S.payout, planDivMethod: S.dividendMethod === 'credit' ? 'include' : S.dividendMethod
    });
  }

  function init() {
    buildControls();
    chart = new U.LineChart($('c-chart'), 'กราฟภาษีของสองทางตามรายได้ ลูกศรซ้ายขวาเปลี่ยนรายได้');
    var btn = $('c-table-btn');
    btn.addEventListener('click', function () {
      var box = $('c-table'), open = box.hidden;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'ซ่อนตาราง' : 'ดูเป็นตาราง';
      if (open) render();
    });
    ready = true;
  }

  window.CompareTab = { init: init, show: render, render: render };
})();
