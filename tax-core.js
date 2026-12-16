/*
 * tax-core.js — ตัวคำนวณภาษีของเว็บ "บุคคล หรือ นิติบุคคล"
 * ใช้ได้ทั้งในเบราว์เซอร์ (window.TaxCore) และ node (require) ไม่มี dependency
 *
 * ที่มาของอัตรา (ตรวจกับคำแนะนำกรมสรรพากร ปี 2569 เมื่อ 16 ธ.ค. 2569)
 *  - ภาษีเงินได้บุคคลธรรมดา อัตราก้าวหน้า 0–35% และภาษีวิธี 0.5%: คำแนะนำ ภ.ง.ด.94 ปี 2569
 *  - อัตราหักค่าใช้จ่ายเป็นการเหมา 40(5)–(8): คำแนะนำ ภ.ง.ด.94 ปี 2569 (ตารางที่ 2)
 *  - ภาษีเงินได้นิติบุคคล SME 0% / 15% / 20%: คำแนะนำ ภ.ง.ด.51 ปี 2569
 * โครงการคำนวณย้ายมาจากไฟล์ tax_planning_v8.xlsx และ Tax Planning เอาเงินออกจากบริษัท v1.xlsx
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TaxCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var INF = Infinity;

  var RULES = {
    taxYear: 2569,
    checkedOn: '2026-12-16',
    // [เพดานของขั้น, อัตรา]
    pit: [[150000, 0], [300000, 0.05], [500000, 0.10], [750000, 0.15], [1000000, 0.20], [2000000, 0.25], [5000000, 0.30], [INF, 0.35]],
    citSme: [[300000, 0], [3000000, 0.15], [INF, 0.20]],
    citGeneral: 0.20,
    smeRevenueCap: 30000000,
    smeCapitalCap: 5000000,
    salaryDedRate: 0.5,       // 40(1)(2) หักเหมา 50%
    salaryDedCap: 100000,     // รวมกันไม่เกิน 100,000
    minTaxRate: 0.005,        // ภาษีวิธีที่ 2: 0.5% ของเงินได้ที่ไม่ใช่เงินเดือน
    minTaxFloor: 120000,
    minTaxExempt: 5000,
    dividendWht: 0.10,
    serviceWht: 0.03,
    personalAllowance: 60000,
    vatThreshold: 1800000
  };

  // ประเภทรายได้ของธุรกิจเมื่อทำในนามบุคคลธรรมดา
  var TYPES = {
    trade60:   { id: 'trade60',   sec: '40(8)', flat: 0.6, actual: true,  shared: false, fee: false },
    service:   { id: 'service',   sec: '40(8)', flat: 0,   actual: true,  shared: false, fee: false },
    freelance: { id: 'freelance', sec: '40(2)', flat: 0.5, actual: false, shared: true,  fee: false },
    prof30:    { id: 'prof30',    sec: '40(6)', flat: 0.3, actual: true,  shared: false, fee: true },
    prof60:    { id: 'prof60',    sec: '40(6)', flat: 0.6, actual: true,  shared: false, fee: true },
    contract:  { id: 'contract',  sec: '40(7)', flat: 0.6, actual: true,  shared: false, fee: false }
  };

  function num(v, d) { v = +v; return isFinite(v) ? v : (d || 0); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function round2(v) { return Math.round((v + Number.EPSILON) * 100) / 100; }

  /** ภาษีแบบขั้นบันได: table = [[เพดานขั้น, อัตรา], ...] */
  function tiered(amount, table) {
    if (!(amount > 0)) return 0;
    var tax = 0, prev = 0;
    for (var i = 0; i < table.length; i++) {
      var cap = table[i][0];
      if (amount <= prev) break;
      tax += (Math.min(amount, cap) - prev) * table[i][1];
      prev = cap;
    }
    return tax;
  }

  function pitProgressive(net) { return tiered(net, RULES.pit); }

  /** อัตราภาษีขั้นสูงสุดที่เงินได้สุทธินี้แตะ */
  function pitTopRate(net) {
    if (!(net > 0)) return 0;
    var prev = 0;
    for (var i = 0; i < RULES.pit.length; i++) {
      if (net <= RULES.pit[i][0]) return RULES.pit[i][1];
      prev = RULES.pit[i][0];
    }
    return RULES.pit[RULES.pit.length - 1][1];
  }

  /** ภาษีวิธีที่ 2: 0.5% ของเงินได้พึงประเมินที่ไม่ใช่เงินเดือน (ไม่เกิน 5,000 บาท ได้รับยกเว้น) */
  function minTax(base) {
    if (!(base >= RULES.minTaxFloor)) return 0;
    var t = base * RULES.minTaxRate;
    return t > RULES.minTaxExempt ? t : 0;
  }

  function cit(profit, sme) {
    if (!(profit > 0)) return 0;
    return sme ? tiered(profit, RULES.citSme) : profit * RULES.citGeneral;
  }

  /** กำไรที่ทำให้ภาษีนิติบุคคลเท่ากับ tax (ใช้หาจุดที่ภาษีถูกหัก ณ ที่จ่ายใช้ได้หมดพอดี) */
  function profitForCit(tax, sme) {
    if (!(tax > 0)) return sme ? 300000 : 0;
    if (!sme) return tax / RULES.citGeneral;
    var top15 = (3000000 - 300000) * 0.15; // 405,000
    return tax <= top15 ? 300000 + tax / 0.15 : 3000000 + (tax - top15) / 0.20;
  }

  function salaryDed(income) { return Math.min(income * RULES.salaryDedRate, RULES.salaryDedCap); }

  // ---------------------------------------------------------------------
  // แท็บ 1: จดบริษัทคุ้มไหม
  // ---------------------------------------------------------------------

  var DEFAULTS = {
    type: 'freelance',
    revenue: 1500000,
    expenseRate: 0.2,
    expense: null,          // ถ้าใส่เป็นบาท จะใช้แทน expenseRate
    allowances: 60000,
    otherSalary: 0,
    companyCost: 40000,
    payout: 1,
    salaryMode: 'auto',     // auto = หาเงินเดือนที่ภาษีรวมต่ำสุด
    salary: 0,              // ต่อปี ใช้เมื่อ salaryMode = manual
    ownerPayType: '401',    // 401 = เงินเดือน, 406 = ค่าวิชาชีพอิสระ (เฉพาะประเภท 40(6))
    dividendMethod: 'auto', // final = จบที่ 10%, credit = รวมคำนวณ + เครดิตภาษี, auto = ทางที่ต่ำกว่า
    smeCapital: true,
    whtShare: 0,            // สัดส่วนรายได้ที่ถูกหัก ณ ที่จ่าย 3%
    refundPersonal: true,
    refundCorp: false       // ค่าเริ่มต้นเดียวกับไฟล์ Excel: บริษัทไม่ขอคืน
  };

  function normalize(p) {
    var o = {}, k;
    for (k in DEFAULTS) o[k] = DEFAULTS[k];
    if (p) for (k in p) if (p[k] !== undefined) o[k] = p[k];
    if (!TYPES[o.type]) o.type = DEFAULTS.type;
    o.revenue = Math.max(0, num(o.revenue));
    o.expenseRate = clamp(num(o.expenseRate), 0, 1.5);
    o.allowances = Math.max(0, num(o.allowances));
    o.otherSalary = Math.max(0, num(o.otherSalary));
    o.companyCost = Math.max(0, num(o.companyCost));
    o.payout = clamp(num(o.payout, 1), 0, 1);
    o.salary = Math.max(0, num(o.salary));
    o.whtShare = clamp(num(o.whtShare), 0, 1);
    if (o.ownerPayType !== '406' || !TYPES[o.type].fee) o.ownerPayType = '401';
    if (o.dividendMethod !== 'final' && o.dividendMethod !== 'credit') o.dividendMethod = 'auto';
    o.salaryMode = o.salaryMode === 'manual' ? 'manual' : 'auto';
    return o;
  }

  function expenseOf(p) {
    return (p.expense !== null && p.expense !== undefined && isFinite(+p.expense)) ? Math.max(0, +p.expense) : p.revenue * p.expenseRate;
  }

  /** ทางที่ 1: ทำในนามบุคคลธรรมดา */
  function calcIndividual(p0) {
    var p = normalize(p0), t = TYPES[p.type];
    var R = p.revenue, E = expenseOf(p), J = p.otherSalary, A = p.allowances;

    var dedSalary = salaryDed(J);
    var dedBiz, method, flatAmount;
    if (t.shared) {
      // 40(2) ใช้เพดาน 100,000 ร่วมกับเงินเดือน 40(1)
      flatAmount = salaryDed(J + R) - dedSalary;
      dedBiz = flatAmount;
      method = 'flat';
    } else {
      flatAmount = t.flat * R;
      if (t.actual && E > flatAmount) { dedBiz = E; method = 'actual'; }
      else { dedBiz = flatAmount; method = t.flat > 0 ? 'flat' : 'actual'; }
    }

    var net = Math.max(0, J + R - dedSalary - dedBiz - A);
    var prog = pitProgressive(net);
    var alt = minTax(R);
    var pit = Math.max(prog, alt);

    var whtBiz = R * p.whtShare * RULES.serviceWht;
    var salaryWht = pitProgressive(Math.max(0, J - dedSalary - A)); // นายจ้างหักไว้ประมาณเท่าภาษีของเงินเดือนอย่างเดียว
    var refundable = Math.max(0, whtBiz + salaryWht - pit);
    var forgone = p.refundPersonal ? 0 : refundable;
    var taxCost = pit + forgone;

    return {
      route: 'individual',
      revenue: R, expense: E, otherSalary: J, allowances: A,
      dedSalary: dedSalary, dedBiz: dedBiz, dedMethod: method, flatRate: t.flat, flatAmount: flatAmount,
      net: net, taxProgressive: prog, taxMin: alt, pit: pit, usedMinTax: alt > prog,
      wht: whtBiz, refundable: refundable, whtForgone: forgone,
      totalTax: taxCost, companyCost: 0, routeCost: taxCost,
      cash: J + R - E - taxCost, retained: 0, wealth: J + R - E - taxCost,
      topRate: pitTopRate(net),
      parts: { pit: pit, cit: 0, dividend: 0, wht: forgone, companyCost: 0 }
    };
  }

  /** ฝั่งเจ้าของเมื่อมีบริษัท คืนค่าต้นทุนภาษีของเจ้าของ (ตัวเลข) หรือรายละเอียด */
  function ownerSide(c, S, D, taxable, citAmt, method, detail) {
    var is406 = c.is406;
    var inc1 = c.J + (is406 ? 0 : S);
    var ded1 = salaryDed(inc1);
    var inc6 = is406 ? S : 0;
    var ded6 = inc6 * c.flat;
    var credit = 0, incDiv = 0, divFinal = 0;
    if (method === 'credit') {
      // เครดิตภาษีเงินปันผล ม.47 ทวิ = ภาษีนิติบุคคลของกำไรส่วนที่จ่ายปันผล
      credit = (taxable - citAmt) > 0 ? citAmt * Math.min(1, D / (taxable - citAmt)) : 0;
      incDiv = D + credit;
    } else {
      divFinal = D * RULES.dividendWht;
    }
    var net = Math.max(0, inc1 + inc6 + incDiv - ded1 - ded6 - c.A);
    var prog = pitProgressive(net);
    var alt = minTax(inc6 + incDiv);
    var pit = Math.max(prog, alt);
    var forgone = 0;
    if (!c.refundPersonal) {
      var salaryWht = pitProgressive(Math.max(0, inc1 - ded1 - c.A));
      var pool = salaryWht + inc6 * RULES.serviceWht + (method === 'credit' ? D * RULES.dividendWht + credit : 0);
      forgone = Math.max(0, pool - pit);
    }
    var cost = pit - credit + divFinal + forgone;
    if (!detail) return cost;
    return {
      method: method, inc1: inc1, ded1: ded1, inc6: inc6, ded6: ded6,
      dividendIncluded: incDiv, credit: credit, net: net,
      taxProgressive: prog, taxMin: alt, pit: pit, usedMinTax: alt > prog,
      dividendTax: method === 'credit' ? 0 : divFinal,
      pitNet: pit - credit, whtForgone: forgone, cost: cost, topRate: pitTopRate(net)
    };
  }

  function companyContext(p) {
    var t = TYPES[p.type];
    var R = p.revenue, E = expenseOf(p), K = p.companyCost;
    return {
      p: p, R: R, E: E, K: K, J: p.otherSalary, A: p.allowances,
      P0: R - E - K,
      sme: !!p.smeCapital && R <= RULES.smeRevenueCap,
      whtCorp: R * p.whtShare * RULES.serviceWht,
      is406: p.ownerPayType === '406' && t.fee,
      flat: t.flat,
      refundPersonal: !!p.refundPersonal, refundCorp: !!p.refundCorp,
      payout: p.payout, method: p.dividendMethod
    };
  }

  /** ทางที่ 2 ที่เงินเดือนเจ้าของ = S ต่อปี คืนค่าภาษีรวม (ตัวเลข) หรือรายละเอียดเมื่อ detail = true */
  function companyAt(c, S, detail) {
    S = clamp(S, 0, Math.max(0, c.P0));
    var profit = c.P0 - S;
    var taxable = Math.max(0, profit);
    var citAmt = cit(taxable, c.sme);
    var forgoneCorp = c.refundCorp ? 0 : Math.max(0, c.whtCorp - citAmt);
    var after = profit - citAmt - forgoneCorp;
    var D = c.payout * Math.max(0, after);

    var method = c.method, ownerCost;
    if (method === 'auto') {
      var cf = ownerSide(c, S, D, taxable, citAmt, 'final', false);
      var cc = ownerSide(c, S, D, taxable, citAmt, 'credit', false);
      if (cc < cf - 0.005) { method = 'credit'; ownerCost = cc; } else { method = 'final'; ownerCost = cf; }
    } else {
      ownerCost = ownerSide(c, S, D, taxable, citAmt, method, false);
    }
    var totalTax = citAmt + forgoneCorp + ownerCost;
    if (!detail) return totalTax;

    var o = ownerSide(c, S, D, taxable, citAmt, method, true);
    var cash = c.J + S + D - o.cost;
    var retained = after - D;
    return {
      route: 'company',
      revenue: c.R, expense: c.E, companyCost: c.K, otherSalary: c.J, allowances: c.A,
      profitBeforeOwner: c.P0, salary: S, payType: c.is406 ? '406' : '401',
      profit: profit, taxable: taxable, sme: c.sme, cit: citAmt,
      whtCorp: c.whtCorp, whtForgoneCorp: forgoneCorp,
      afterTax: after, dividend: D, payout: c.payout, retained: retained,
      owner: o, dividendMethod: method,
      totalTax: totalTax, routeCost: totalTax + c.K,
      cash: cash, wealth: cash + retained,
      parts: { pit: o.pitNet, cit: citAmt, dividend: o.dividendTax, wht: forgoneCorp + o.whtForgone, companyCost: c.K }
    };
  }

  /** หาเงินเดือนเจ้าของที่ภาษีรวมต่ำสุด (ถ้าเท่ากันเลือกเงินเดือนที่สูงกว่า เพราะเงินถึงมือมากกว่า) */
  function bestSalary(c) {
    var P0 = c.P0;
    if (!(P0 > 0)) return 0;
    var cands = [0, P0], i, T, S;
    var thresholds = [0, 150000, 300000, 500000, 750000, 1000000, 2000000, 5000000];
    var J = c.J, A = c.A;
    if (!c.is406) {
      cands.push(200000 - J);
      for (i = 0; i < thresholds.length; i++) {
        T = thresholds[i];
        var incHalf = (T + A) * 2;
        cands.push((incHalf <= 200000 ? incHalf : T + A + 100000) - J);
      }
    } else {
      var base1 = J - salaryDed(J);
      for (i = 0; i < thresholds.length; i++) {
        cands.push((thresholds[i] + A - base1) / (1 - c.flat));
      }
      cands.push(RULES.minTaxFloor, RULES.minTaxExempt / RULES.minTaxRate);
    }
    cands.push(P0 - 300000, P0 - 3000000);
    if (!c.refundCorp && c.whtCorp > 0) cands.push(P0 - profitForCit(c.whtCorp, c.sme));
    var G = 32;
    for (i = 1; i < G; i++) cands.push(P0 * i / G);

    var bestS = 0, bestV = INF;
    function tryS(s) {
      if (!(s >= 0)) s = 0;
      if (s > P0) s = P0;
      var v = companyAt(c, s, false);
      if (v < bestV - 0.005 || (v <= bestV + 0.005 && s > bestS)) { if (v < bestV) bestV = v; bestS = s; }
    }
    for (i = 0; i < cands.length; i++) tryS(cands[i]);
    // เก็บละเอียดรอบจุดที่ดีที่สุด (กรณีวิธีเครดิตภาษีที่ไม่เป็นเส้นตรง)
    var span = P0 / G;
    for (var pass = 0; pass < 2; pass++) {
      var center = bestS, n = 12;
      for (i = -n; i <= n; i++) tryS(center + span * i / n);
      span = span / n;
    }
    return bestS;
  }

  /** ทางที่ 2: ทำในนามบริษัท */
  function calcCompany(p0) {
    var p = normalize(p0), c = companyContext(p);
    var auto = p.salaryMode !== 'manual';
    var S = auto ? bestSalary(c) : p.salary;
    var r = companyAt(c, S, true);
    r.salaryAuto = auto;
    return r;
  }

  /** เทียบสองทางที่รายได้ปัจจุบัน */
  function compare(p0) {
    var p = normalize(p0);
    var ind = calcIndividual(p), co = calcCompany(p);
    var saving = ind.routeCost - co.routeCost; // > 0 = บริษัทเสียน้อยกว่า
    return {
      params: p, individual: ind, company: co,
      saving: saving,
      better: Math.abs(saving) < 1 ? 'same' : (saving > 0 ? 'company' : 'individual'),
      vat: p.revenue > RULES.vatThreshold,
      smeLost: p.revenue > RULES.smeRevenueCap
    };
  }

  function costsAt(p, x) {
    var q = {}, k;
    for (k in p) q[k] = p[k];
    q.revenue = x;
    q.expense = null; // ตามเส้นกราฟใช้ค่าใช้จ่ายเป็นสัดส่วนของรายได้
    var ind = calcIndividual(q);
    var c = companyContext(normalize(q));
    var S = q.salaryMode === 'manual' ? clamp(q.salary, 0, Math.max(0, c.P0)) : bestSalary(c);
    var tax = companyAt(c, S, false);
    return { x: x, individual: ind.routeCost, company: tax + c.K, companyTax: tax, salary: S };
  }

  function prepCurve(p0) {
    var p = normalize(p0);
    if (p.expense !== null && p.expense !== undefined && p.revenue > 0) p.expenseRate = clamp(expenseOf(p) / p.revenue, 0, 1.5);
    p.expense = null;
    return p;
  }

  /** ภาษีและต้นทุนของสองทางที่รายได้ x (ค่าใช้จ่ายเป็นสัดส่วนเดิมของรายได้) */
  function costAt(p0, x) { return costsAt(prepCurve(p0), Math.max(0, x)); }

  /** เส้นกราฟภาษีและต้นทุนของสองทาง ตั้งแต่รายได้ 0 ถึง xmax (extra = จุดที่ต้องมีบนเส้นพอดี เช่น รายได้ปัจจุบัน จุดคุ้ม) */
  function curve(p0, xmax, n, extra) {
    var p = prepCurve(p0);
    n = n || 96;
    var xs = [], i;
    for (i = 0; i <= n; i++) xs.push(xmax * i / n);
    if (extra) for (i = 0; i < extra.length; i++) if (extra[i] > 0 && extra[i] < xmax) xs.push(extra[i]);
    xs.sort(function (u, v) { return u - v; });
    var out = [], last = -1;
    for (i = 0; i < xs.length; i++) {
      if (xs[i] - last < 1e-6) continue;
      out.push(costsAt(p, xs[i]));
      last = xs[i];
    }
    return out;
  }

  /** จุดคุ้ม: รายได้ที่ต้นทุนของสองทางเท่ากัน ค้นถึง limit (ค่าเริ่มต้น 30 ล้านบาท) */
  function breakevens(p0, limit) {
    var p = prepCurve(p0);
    limit = limit || RULES.smeRevenueCap;
    var n = 220, prevX = 0, prevD = null, out = [];
    function diff(x) { var c = costsAt(p, x); return c.individual - c.company; }
    for (var i = 0; i <= n; i++) {
      var f = i / n, x = limit * f * f; // ถี่ช่วงรายได้น้อย
      var d = diff(x);
      if (prevD !== null && Math.abs(d) > 0.5 && Math.abs(prevD) > 0.5 && (d > 0) !== (prevD > 0)) {
        var lo = prevX, hi = x, dlo = prevD;
        for (var k = 0; k < 40 && hi - lo > 50; k++) {
          var mid = (lo + hi) / 2, dm = diff(mid);
          if ((dm > 0) === (dlo > 0)) { lo = mid; dlo = dm; } else { hi = mid; }
        }
        out.push({ x: (lo + hi) / 2, to: d > 0 ? 'company' : 'individual' });
      }
      if (Math.abs(d) > 0.5 || prevD === null) { prevX = x; prevD = d; }
    }
    return out;
  }

  // ---------------------------------------------------------------------
  // แท็บ 2: เอาเงินออกจากบริษัททางไหน (ย้ายจาก Tax Planning เอาเงินออกจากบริษัท v1.xlsx)
  // ---------------------------------------------------------------------

  var EXTRACT_DEFAULTS = {
    profitBefore: 3000000,   // กำไรก่อนภาษี ก่อนหักผลตอบแทนกรรมการ
    sme: true,
    whtCorp: 150000,         // ภาษีที่บริษัทถูกหัก ณ ที่จ่ายทั้งปี
    refundCorp: false,
    lossCarry: 0,
    salary: 600000, rent: 0, interest: 0, dividend: 0,   // ผลตอบแทนที่กรรมการรับอยู่แล้ว
    otherSalary: 0, otherIncome: 0, otherIncomeExp: 0,
    allowances: 160000, otherWht: 0, refundPersonal: true,
    extract: 500000,         // เงินที่จะเอาออกเพิ่ม (วัดที่กำไรก่อนภาษีของบริษัท)
    rentDedRate: 0.3, rentWht: 0.05, rentStamp: 0.001,
    intWht: 0.15, intSbt: 0.033,
    intMethod: 'final',      // final = จบที่ 15%, include = รวมคำนวณ
    divMethod: 'final',      // วิธีเสียภาษีของเงินปันผลที่รับอยู่แล้ว
    divWht: 0.10,
    rentCap: 240000, intCap: 100000,
    salaryStep: 120000, payout: 1
  };

  function normalizeExtract(q) {
    var o = {}, k;
    for (k in EXTRACT_DEFAULTS) o[k] = EXTRACT_DEFAULTS[k];
    if (q) for (k in q) if (q[k] !== undefined) o[k] = q[k];
    ['profitBefore', 'whtCorp', 'lossCarry', 'salary', 'rent', 'interest', 'dividend', 'otherSalary', 'otherIncome',
      'otherIncomeExp', 'allowances', 'otherWht', 'extract', 'rentCap', 'intCap', 'salaryStep'].forEach(function (key) {
      o[key] = Math.max(0, num(o[key]));
    });
    o.payout = clamp(num(o.payout, 1), 0, 1);
    return o;
  }

  function extractCit(q, taxable) {
    return round2(q.sme ? tiered(taxable, RULES.citSme) : taxable * RULES.citGeneral);
  }

  /** คำนวณหนึ่งวิธี: add = { salary, rent, interest }, div = เงินปันผลจ่าย, incDiv/incInt = 1 เมื่อรวมคำนวณ */
  function extractScenario(q, add, div, incDiv, incInt) {
    var sal = q.salary + (add.salary || 0);
    var rent = q.rent + (add.rent || 0);
    var intr = q.interest + (add.interest || 0);
    var pbt = q.profitBefore - sal - rent - intr;
    var taxable = Math.max(0, pbt - q.lossCarry);
    var citAmt = extractCit(q, taxable);
    var forgoneCorp = q.refundCorp ? 0 : Math.max(0, q.whtCorp - citAmt);
    var corpCost = citAmt + forgoneCorp;
    var after = pbt - corpCost;
    var retained = after - div;

    var inc12 = q.otherSalary + sal;
    var ded12 = salaryDed(inc12);
    var rentDed = rent * q.rentDedRate;
    var otherDed = Math.min(q.otherIncomeExp, q.otherIncome);
    var intIncl = intr * incInt, divIncl = div * incDiv;
    var credit = (taxable - citAmt) <= 0 ? 0 : round2(incDiv * citAmt * Math.min(1, div / (taxable - citAmt)));
    var assessable = inc12 + rent + q.otherIncome + intIncl + divIncl + credit;
    var ded = ded12 + rentDed + otherDed;
    var net = Math.max(0, assessable - ded - q.allowances);
    var prog = round2(pitProgressive(net));
    var alt = round2(minTax(assessable - inc12));
    var pit = Math.max(prog, alt);
    var finalWht = div * (1 - incDiv) * q.divWht + intr * (1 - incInt) * q.intWht;
    var sbtStamp = intr * q.intSbt + rent * q.rentStamp;
    var creditable = q.otherWht + rent * q.rentWht + intr * incInt * q.intWht + div * incDiv * q.divWht;
    var forgoneP = q.refundPersonal ? 0 : Math.max(0, creditable + credit - pit);
    var personalCost = pit - credit + finalWht + sbtStamp + forgoneP;
    var cash = inc12 + rent + q.otherIncome + intr + div - personalCost;
    return {
      salary: sal, rent: rent, interest: intr, profit: pbt, taxable: taxable, cit: citAmt,
      whtForgoneCorp: forgoneCorp, corpCost: corpCost, afterTax: after, dividend: div, retained: retained,
      net: net, pit: pit, credit: credit, finalWht: finalWht, sbtStamp: sbtStamp, whtForgone: forgoneP,
      personalCost: personalCost, totalTax: corpCost + personalCost, cash: cash, total: cash + retained
    };
  }

  /** เทียบ 5 วิธีเอาเงินก้อนเดียวกันออกจากบริษัท */
  function extractCompare(q0) {
    var q = normalizeExtract(q0);
    var X = q.extract;
    var incDivCur = q.divMethod === 'final' ? 0 : 1;
    var incInt = q.intMethod === 'final' ? 0 : 1;

    var current = extractScenario(q, {}, q.dividend, incDivCur, incInt);
    var bySalary = extractScenario(q, { salary: X }, q.dividend, incDivCur, incInt);
    var byRent = extractScenario(q, { rent: X }, q.dividend, incDivCur, incInt);
    var byInterest = extractScenario(q, { interest: X }, q.dividend, incDivCur, incInt);
    // เงินปันผล: เงินก้อนเดียวกันต้องเสียภาษีนิติก่อน ส่วนที่เหลือจึงจ่ายปันผล
    var divAmount = q.dividend + Math.max(0, X - (current.corpCost - bySalary.corpCost));
    var byDivFinal = extractScenario(q, {}, divAmount, 0, incInt);
    var byDivCredit = extractScenario(q, {}, divAmount, 1, incInt);

    var methods = [
      { id: 'salary', r: bySalary, feasible: true },
      { id: 'rent', r: byRent, feasible: byRent.rent <= q.rentCap },
      { id: 'interest', r: byInterest, feasible: byInterest.interest <= q.intCap },
      { id: 'divFinal', r: byDivFinal, feasible: true },
      { id: 'divCredit', r: byDivCredit, feasible: true }
    ];
    methods.forEach(function (m) {
      m.gain = m.r.cash - current.cash;
      m.taxOnChunk = X - m.gain;
      m.rate = X > 0 ? m.taxOnChunk / X : 0;
    });
    var sorted = methods.slice().sort(function (a, b) { return b.gain - a.gain; });
    methods.forEach(function (m) { m.rank = sorted.indexOf(m) + 1; });
    var best = null;
    methods.forEach(function (m) { if (m.feasible && (!best || m.gain > best.gain)) best = m; });

    var topRate = pitTopRate(current.net);
    var corpSaved = X > 0 ? (current.corpCost - bySalary.corpCost) / X : 0;
    var keepProfit = q.whtCorp <= 0 ? 0 : profitForCit(q.whtCorp, q.sme);
    return {
      params: q, current: current, methods: methods, best: best,
      topRate: topRate, corpSavedRate: corpSaved,
      keepProfit: keepProfit, roomBeforeKeep: current.taxable - keepProfit
    };
  }

  /** หนึ่งแถวของแผน: เงินเดือนรวมต่อปี = A กำไรหลังภาษีจ่ายปันผลตามสัดส่วน payout (ค่าเช่าและดอกเบี้ยคงตามที่กรอก) */
  function sweepRow(q, A, incDiv, incInt) {
    var pbt = q.profitBefore - A - q.rent - q.interest;
    var taxable = Math.max(0, pbt - q.lossCarry);
    var citAmt = extractCit(q, taxable);
    var forgoneCorp = q.refundCorp ? 0 : Math.max(0, q.whtCorp - citAmt);
    var after = pbt - citAmt - forgoneCorp;
    var div = Math.max(0, after) * q.payout;
    var credit = (taxable - citAmt) <= 0 ? 0 : round2(incDiv * citAmt * Math.min(1, div / (taxable - citAmt)));
    var inc12 = q.otherSalary + A;
    var net = Math.max(0, inc12 - salaryDed(inc12) + q.rent * (1 - q.rentDedRate) + q.otherIncome -
      Math.min(q.otherIncomeExp, q.otherIncome) + q.interest * incInt + div * incDiv + credit - q.allowances);
    var pit = Math.max(round2(pitProgressive(net)),
      round2(minTax(q.rent + q.otherIncome + q.interest * incInt + div * incDiv + credit)));
    var divFinal = div * (1 - incDiv) * q.divWht;
    var intFinal = q.interest * (1 - incInt) * q.intWht;
    var sbtStamp = q.interest * q.intSbt + q.rent * q.rentStamp;
    var forgoneP = q.refundPersonal ? 0 : Math.max(0, q.otherWht + q.rent * q.rentWht + q.interest * incInt * q.intWht +
      div * incDiv * q.divWht + credit - pit);
    var personal = pit - credit + divFinal + intFinal + sbtStamp + forgoneP;
    var corp = citAmt + forgoneCorp;
    var row = {
      salary: A, monthly: A / 12, rent: q.rent, interest: q.interest,
      profit: pbt, taxable: taxable, cit: citAmt, whtForgoneCorp: forgoneCorp,
      afterTax: after, dividend: div, credit: credit, net: net, pit: pit, topRate: pitTopRate(net),
      divMethodUsed: incDiv ? 'include' : 'final',
      dividendTax: divFinal, interestTax: intFinal, sbtStamp: sbtStamp, whtForgone: forgoneP,
      ownerTax: personal - divFinal,          // ภาษีฝั่งเจ้าของที่ไม่ใช่ภาษีเงินปันผล 10%
      personalCost: personal, corpCost: corp, totalTax: personal + corp,
      cash: q.otherSalary + A + q.rent + q.otherIncome + q.interest + div - personal,
      retained: after - div
    };
    row.total = row.cash + row.retained;
    return row;
  }

  function planRow(q, A) {
    var incInt = q.intMethod === 'final' ? 0 : 1;
    if (q.divMethod === 'auto') {
      var f = sweepRow(q, A, 0, incInt), c = sweepRow(q, A, 1, incInt);
      return c.totalTax < f.totalTax - 0.005 ? c : f;
    }
    return sweepRow(q, A, q.divMethod === 'final' ? 0 : 1, incInt);
  }

  /** แผนปัจจุบันของเจ้าของกับบริษัท (เงินเดือนตามที่กรอก หรือค่า salary ที่ส่งมา) */
  function ownerPlan(q0, salary) {
    var q = normalizeExtract(q0);
    return planRow(q, salary === undefined || salary === null ? q.salary : Math.max(0, +salary));
  }

  /** เงินเดือนสูงสุดที่ยังไม่ทำให้บริษัทขาดทุน */
  function salaryRoom(q0) {
    var q = normalizeExtract(q0);
    return Math.max(0, q.profitBefore - q.rent - q.interest);
  }

  /** ต้นทุนภาษีของเจ้าของจากเงินได้อื่นอย่างเดียว (ไม่มีเงินจากบริษัท) ใช้แยกภาษีที่เกิดจากกำไรของบริษัท */
  function planBase(q0) {
    var q = normalizeExtract(q0), b = {}, k;
    for (k in q) b[k] = q[k];
    b.rent = 0; b.interest = 0; b.payout = 0; b.profitBefore = 0; b.whtCorp = 0; b.lossCarry = 0;
    return sweepRow(b, 0, 0, 0).personalCost;
  }

  /** แผนที่ภาษีรวมต่ำสุด ไล่เงินเดือนทีละ step ต่อปี (ค่าเริ่มต้น 12,000 = เดือนละ 1,000 บาท) */
  function bestPlan(q0, step) {
    var q = normalizeExtract(q0);
    step = step > 0 ? step : 12000;
    var room = Math.max(0, q.profitBefore - q.rent - q.interest);
    var best = null, A, r;
    for (A = 0; A <= room + 1e-6; A += step) {
      r = planRow(q, A);
      if (!best || r.totalTax < best.totalTax - 0.5) best = r;
    }
    r = planRow(q, room);
    if (r.totalTax < best.totalTax - 0.5) best = r;
    return best;
  }

  /** จุดของเส้นกราฟแผน: n ช่วงจากเงินเดือน 0 ถึงเงินเดือนสูงสุด และจุดที่ต้องมีพอดี (extra) */
  function planCurve(q0, n, extra) {
    var q = normalizeExtract(q0);
    var room = Math.max(0, q.profitBefore - q.rent - q.interest);
    n = n || 120;
    var xs = [], i;
    for (i = 0; i <= n; i++) xs.push(room * i / n);
    if (extra) for (i = 0; i < extra.length; i++) if (extra[i] > 0 && extra[i] < room) xs.push(extra[i]);
    xs.sort(function (a, b) { return a - b; });
    var out = [], last = -1;
    for (i = 0; i < xs.length; i++) {
      if (xs[i] - last < 1e-6) continue;
      out.push(planRow(q, xs[i]));
      last = xs[i];
    }
    return out;
  }

  /** ไล่เงินเดือนรวมต่อปี หาจุดที่ภาษีทั้งระบบต่ำสุด (ค่าเช่าและดอกเบี้ยคงตามที่กรอก) */
  function extractSalarySweep(q0, opts) {
    var q = normalizeExtract(q0);
    opts = opts || {};
    var step = opts.step || q.salaryStep;
    var count = opts.count || 21;
    var rows = [], best = null;
    for (var i = 0; i < count; i++) {
      var row = planRow(q, i * step);
      rows.push(row);
      if (row.profit >= 0 || i === 0) { if (!best || row.totalTax < best.totalTax - 0.005) best = row; }
    }
    return { rows: rows, best: best, step: step };
  }

  return {
    RULES: RULES, TYPES: TYPES, DEFAULTS: DEFAULTS, EXTRACT_DEFAULTS: EXTRACT_DEFAULTS,
    tiered: tiered, pitProgressive: pitProgressive, pitTopRate: pitTopRate, minTax: minTax, cit: cit,
    profitForCit: profitForCit, salaryDed: salaryDed,
    normalize: normalize, expenseOf: expenseOf,
    calcIndividual: calcIndividual, calcCompany: calcCompany, compare: compare,
    curve: curve, costAt: costAt, breakevens: breakevens,
    normalizeExtract: normalizeExtract, extractCompare: extractCompare, extractSalarySweep: extractSalarySweep,
    ownerPlan: ownerPlan, salaryRoom: salaryRoom, planBase: planBase, bestPlan: bestPlan, planCurve: planCurve,
    _internal: { companyContext: companyContext, companyAt: companyAt, bestSalary: bestSalary, ownerSide: ownerSide }
  };
});
