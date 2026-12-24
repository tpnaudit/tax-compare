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
    sbtRate: 0.033,           // ภาษีธุรกิจเฉพาะ 3% + ภาษีท้องถิ่น 10% ของภาษี = 3.3% ของดอกเบี้ยรับ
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
  // รายได้เป็นรายการได้หลายทาง (lines) แต่ละรายการเลือกได้ว่าจะย้ายเข้าบริษัทหรือคงไว้ในชื่อตัวเอง
  // ---------------------------------------------------------------------

  // ประเภทรายการรายได้ (รวม TYPES ของธุรกิจ + เงินเดือนจากนายจ้าง + ค่าเช่าทรัพย์สิน)
  var KINDS = {
    salary:    { id: 'salary',    sec: '40(1)', flat: 0,   actual: false, cap: true,  wht: 0,    movable: false, fee: false },
    freelance: { id: 'freelance', sec: '40(2)', flat: 0.5, actual: false, cap: true,  wht: 0.03, movable: true,  fee: false },
    rent:      { id: 'rent',      sec: '40(5)', flat: 0.3, actual: true,  cap: false, wht: 0.05, movable: true,  fee: false },
    prof30:    { id: 'prof30',    sec: '40(6)', flat: 0.3, actual: true,  cap: false, wht: 0.03, movable: true,  fee: true },
    prof60:    { id: 'prof60',    sec: '40(6)', flat: 0.6, actual: true,  cap: false, wht: 0.03, movable: true,  fee: true },
    contract:  { id: 'contract',  sec: '40(7)', flat: 0.6, actual: true,  cap: false, wht: 0.03, movable: true,  fee: false },
    trade60:   { id: 'trade60',   sec: '40(8)', flat: 0.6, actual: true,  cap: false, wht: 0.03, movable: true,  fee: false },
    service:   { id: 'service',   sec: '40(8)', flat: 0,   actual: true,  cap: false, wht: 0.03, movable: true,  fee: false }
  };

  var DEFAULTS = {
    lines: null,            // [{ kind, amount, expMode: 'pct'|'baht', expRate, expense, toCompany, whtShare }]
    // รูปแบบเดิม (รายได้ทางเดียว) ยังใช้ได้: แปลงเป็น lines ใน normalize
    type: 'freelance', revenue: 1500000, expenseRate: 0.2, expense: null, otherSalary: 0, whtShare: 0,
    allowances: 60000,
    companyCost: 40000,
    payout: 1,
    salaryMode: 'auto',     // auto = หาเงินเดือนที่ภาษีรวมต่ำสุด
    salary: 0,              // ต่อปี ใช้เมื่อ salaryMode = manual
    ownerPayType: '401',    // 401 = เงินเดือน, 406 = ค่าวิชาชีพอิสระ, mix = ผสม (เมื่อมีรายได้ 40(6) ย้ายเข้าบริษัท)
    feeCapPct: 0.5,         // แบบผสม: ค่าวิชาชีพไม่เกิน % ของรายได้วิชาชีพ 40(6) ที่ย้ายเข้าบริษัท
    dividendMethod: 'auto', // final = จบที่ 10%, credit = รวมคำนวณ + เครดิตภาษี, auto = ทางที่ต่ำกว่า
    smeCapital: true,
    refundPersonal: true,
    refundCorp: false,      // ค่าเริ่มต้นเดียวกับไฟล์ Excel: บริษัทไม่ขอคืน
    dirLoan: false,         // ให้กรรมการกู้เงินส่วนที่ไม่ได้จ่ายปันผล
    loanRate: 0.015,        // ดอกเบี้ยต่อปีที่บริษัทคิดกรรมการ
    countDeferred: false    // true = นับภาษีเงินปันผล 10% ของกำไรที่เก็บไว้ในบริษัทไว้ล่วงหน้า (หน้าจอไม่ใช้: คิด 10% เฉพาะส่วนที่จ่ายออก)
  };

  function normLine(l) {
    var k = KINDS[l && l.kind] ? l.kind : 'freelance', K = KINDS[k];
    var amount = Math.max(0, num(l.amount));
    var mode = l.expMode === 'baht' ? 'baht' : 'pct';
    var rate = clamp(num(l.expRate), 0, 1.5);
    var exp = mode === 'baht' ? Math.max(0, num(l.expense)) : amount * rate;
    if (k === 'salary') exp = 0;
    return {
      kind: k, amount: amount, expMode: mode, expRate: mode === 'baht' ? (amount > 0 ? exp / amount : 0) : rate,
      expense: exp,
      toCompany: K.movable && l.toCompany !== false,
      whtShare: K.wht > 0 ? clamp(num(l.whtShare), 0, 1) : 0
    };
  }

  function normalize(p) {
    var o = {}, k;
    for (k in DEFAULTS) o[k] = DEFAULTS[k];
    if (p) for (k in p) if (p[k] !== undefined) o[k] = p[k];
    var lines;
    if (o.lines && o.lines.length !== undefined) {
      lines = o.lines.map(normLine);
    } else {
      var t = TYPES[o.type] ? o.type : DEFAULTS.type;
      var hasExp = o.expense !== null && o.expense !== undefined && isFinite(+o.expense);
      lines = [normLine({ kind: t, amount: o.revenue, expMode: hasExp ? 'baht' : 'pct', expRate: o.expenseRate, expense: o.expense, toCompany: true, whtShare: o.whtShare })];
      if (num(o.otherSalary) > 0) lines.push(normLine({ kind: 'salary', amount: o.otherSalary }));
    }
    o.lines = lines;
    o.allowances = Math.max(0, num(o.allowances));
    o.companyCost = Math.max(0, num(o.companyCost));
    o.payout = clamp(num(o.payout, 1), 0, 1);
    o.salary = Math.max(0, num(o.salary));
    var moved = lines.filter(function (l) { return l.toCompany; });
    o.feeFlat = 0;
    moved.forEach(function (l) { if (KINDS[l.kind].fee && l.amount > 0) o.feeFlat = Math.max(o.feeFlat, KINDS[l.kind].flat); });
    if ((o.ownerPayType !== '406' && o.ownerPayType !== 'mix') || !(o.feeFlat > 0)) o.ownerPayType = '401';
    o.feeCapPct = clamp(num(o.feeCapPct, 0.5), 0, 1);
    o.feeRevenue = sum(moved.filter(function (l) { return KINDS[l.kind].fee; }), 'amount');
    if (o.dividendMethod !== 'final' && o.dividendMethod !== 'credit') o.dividendMethod = 'auto';
    o.salaryMode = o.salaryMode === 'manual' || o.salaryMode === 'credit' ? o.salaryMode : 'auto'; // credit = เหลือกำไรพอใช้ภาษีที่ถูกหักหมด
    o.countDeferred = o.countDeferred === true;
    o.dirLoan = o.dirLoan === true;
    o.loanRate = clamp(num(o.loanRate, 0.015), 0, 1);
    // ค่าสรุปไว้แสดงผล
    o.revenue = sum(moved, 'amount');
    o.keptIncome = sum(lines.filter(function (l) { return !l.toCompany; }), 'amount');
    return o;
  }

  function sum(list, key) { var s = 0; for (var i = 0; i < list.length; i++) s += list[i][key]; return s; }

  /** ค่าใช้จ่ายจริงของรายการที่ย้ายเข้าบริษัท (ใช้ในข้อมูลสรุป) */
  function expenseOf(p) { return sum(normalize(p).lines.filter(function (l) { return l.toCompany; }), 'expense'); }

  /**
   * ภาษีบุคคลธรรมดาจากรายการรายได้ + เงินได้จากบริษัท
   * lines = รายการที่ยังอยู่ในชื่อตัวเอง · ex = { sal: 40(1) เพิ่ม, fee: 40(6) เพิ่ม, feeFlat, div: เงินปันผลรวมเครดิตที่นำมารวมคำนวณ }
   */
  function personalTax(lines, ex, A) {
    var sal = ex.sal || 0, fee = ex.fee || 0, div = ex.div || 0;
    var inc1 = sal, inc2 = 0, i, l, K;
    for (i = 0; i < lines.length; i++) {
      l = lines[i];
      if (l.kind === 'salary') inc1 += l.amount; else if (l.kind === 'freelance') inc2 += l.amount;
    }
    var ded1 = salaryDed(inc1);
    var ded2 = salaryDed(inc1 + inc2) - ded1;    // 40(2) ใช้เพดาน 100,000 ร่วมกับ 40(1)
    var rows = [], dedOther = 0, incOther = 0;
    for (i = 0; i < lines.length; i++) {
      l = lines[i]; K = KINDS[l.kind];
      if (K.cap) continue;
      var flatAmt = K.flat * l.amount, d, m;
      if (K.actual && l.expense > flatAmt) { d = l.expense; m = 'actual'; } else { d = flatAmt; m = K.flat > 0 ? 'flat' : 'actual'; }
      if (K.flat === 0) { d = l.expense; m = 'actual'; }
      rows.push({ line: l, ded: d, method: m, flatAmount: flatAmt });
      dedOther += d; incOther += l.amount;
    }
    var ded6 = fee * (ex.feeFlat || 0);
    var assess = inc1 + inc2 + incOther + fee + div;
    var net = Math.max(0, assess - ded1 - ded2 - dedOther - ded6 - A);
    var prog = pitProgressive(net);
    var alt = minTax(assess - inc1);
    return {
      inc1: inc1, ded1: ded1, inc2: inc2, ded2: ded2, incOther: incOther, dedOther: dedOther, rows: rows,
      inc6: fee, ded6: ded6, divIncluded: div, assess: assess,
      net: net, taxProgressive: prog, taxMin: alt, pit: Math.max(prog, alt), usedMinTax: alt > prog, topRate: pitTopRate(net)
    };
  }

  /** ภาษีหัก ณ ที่จ่ายของรายการ (ไม่รวมเงินเดือน) */
  function lineWht(lines) { var w = 0; for (var i = 0; i < lines.length; i++) w += lines[i].amount * lines[i].whtShare * KINDS[lines[i].kind].wht; return w; }
  /** นายจ้างหักภาษีเงินเดือนไว้ประมาณเท่าภาษีของเงินเดือนอย่างเดียว */
  function salaryWhtOf(inc1, A) { return pitProgressive(Math.max(0, inc1 - salaryDed(inc1) - A)); }

  /** ทางที่ 1: ทำในนามบุคคลธรรมดา (ทุกรายการอยู่ในชื่อตัวเอง) */
  function calcIndividual(p0) {
    var p = p0 && p0._norm ? p0 : normalize(p0);
    var L = p.lines, A = p.allowances;
    var t = personalTax(L, {}, A);
    var wht = lineWht(L);
    var salaryWht = salaryWhtOf(t.inc1, A);
    var refundable = Math.max(0, wht + salaryWht - t.pit);
    var forgone = p.refundPersonal ? 0 : refundable;
    var cost = t.pit + forgone;
    var income = sum(L, 'amount'), expense = sum(L, 'expense');
    var moved = L.filter(function (l) { return l.toCompany; });
    var biz = t.rows.filter(function (r) { return r.line.toCompany; });
    return {
      route: 'individual', tax: t,
      revenue: sum(moved, 'amount'), expense: expense, income: income, otherSalary: t.inc1, allowances: A,
      dedSalary: t.ded1, dedBiz: t.ded2 + sum(biz, 'ded'),
      dedMethod: biz.length ? biz[0].method : (t.inc2 > 0 ? 'flat' : 'actual'),
      flatAmount: t.inc2 > 0 ? t.ded2 : sum(biz, 'flatAmount'),
      net: t.net, taxProgressive: t.taxProgressive, taxMin: t.taxMin, pit: t.pit, usedMinTax: t.usedMinTax,
      wht: wht, salaryWht: salaryWht, refundable: refundable, whtForgone: forgone,
      totalTax: cost, companyCost: 0, routeCost: cost,
      cash: income - expense - cost, retained: 0, wealth: income - expense - cost,
      topRate: t.topRate,
      parts: { pit: t.pit, cit: 0, dividend: 0, wht: forgone, later: 0, companyCost: 0 }
    };
  }

  /** ฝั่งเจ้าของเมื่อมีบริษัท คืนค่าต้นทุนภาษีของเจ้าของ (ตัวเลข) หรือรายละเอียด */
  function ownerSide(c, pay, D, taxable, citAmt, method, detail) {
    var credit = 0, incDiv = 0, divFinal = 0;
    if (method === 'credit') {
      // เครดิตภาษีเงินปันผล ม.47 ทวิ = ภาษีนิติบุคคลของกำไรส่วนที่จ่ายปันผล
      credit = (taxable - citAmt) > 0 ? citAmt * Math.min(1, D / (taxable - citAmt)) : 0;
      incDiv = D + credit;
    } else {
      divFinal = D * RULES.dividendWht;
    }
    var t = personalTax(c.kept, { sal: pay.sal, fee: pay.fee, feeFlat: c.flat, div: incDiv }, c.A);
    var forgone = 0;
    if (!c.refundPersonal) {
      var pool = salaryWhtOf(t.inc1, c.A) + c.keptWht + t.inc6 * RULES.serviceWht + (method === 'credit' ? D * RULES.dividendWht + credit : 0);
      forgone = Math.max(0, pool - t.pit);
    }
    var cost = t.pit - credit + divFinal + forgone;
    if (!detail) return cost;
    return {
      method: method, tax: t, inc1: t.inc1, ded1: t.ded1, inc6: t.inc6, ded6: t.ded6,
      dividendIncluded: incDiv, credit: credit, net: t.net,
      taxProgressive: t.taxProgressive, taxMin: t.taxMin, pit: t.pit, usedMinTax: t.usedMinTax,
      dividendTax: method === 'credit' ? 0 : divFinal,
      pitNet: t.pit - credit, whtForgone: forgone, cost: cost, topRate: t.topRate
    };
  }

  function companyContext(p) {
    var moved = p.lines.filter(function (l) { return l.toCompany; });
    var kept = p.lines.filter(function (l) { return !l.toCompany; });
    var R = sum(moved, 'amount'), E = sum(moved, 'expense'), K = p.companyCost;
    var J = 0;
    kept.forEach(function (l) { if (l.kind === 'salary') J += l.amount; });
    // ภาษีของรายได้ที่คงไว้ในชื่อตัวเอง เมื่อไม่มีเงินจากบริษัทเลย (ใช้แยกว่าส่วนไหนคือภาษีตอนเอาเงินออก)
    var baseT = personalTax(kept, {}, p.allowances);
    var keptWht = lineWht(kept);
    var baseForgone = p.refundPersonal ? 0 : Math.max(0, salaryWhtOf(baseT.inc1, p.allowances) + keptWht - baseT.pit);
    return {
      p: p, R: R, E: E, K: K, J: J, A: p.allowances, kept: kept, keptWht: keptWht,
      keptOther: baseT.assess - baseT.inc1 - baseT.ded2 - baseT.dedOther, // เงินได้สุทธิส่วนที่ไม่ใช่ 40(1) ก่อนลดหย่อน
      baseCost: baseT.pit + baseForgone,
      P0: R - E - K,
      sme: !!p.smeCapital && R <= RULES.smeRevenueCap,
      whtCorp: lineWht(moved),
      is406: p.ownerPayType === '406' && p.feeFlat > 0,
      mix: p.ownerPayType === 'mix' && p.feeFlat > 0,
      // แบบผสม + กำหนดเอง: เงินเดือน 40(1) สำหรับงานบริหารตามที่กรอก ค่าวิชาชีพหาจุดที่ภาษีต่ำสุดภายในเพดาน
      fixedSal: p.ownerPayType === 'mix' && p.feeFlat > 0 && p.salaryMode === 'manual' ? p.salary : null,
      feeCap: p.feeCapPct * p.feeRevenue,
      salFirst: Math.max(0, 2 * RULES.salaryDedCap - J - baseT.inc2),
      flat: p.feeFlat,
      refundPersonal: !!p.refundPersonal, refundCorp: !!p.refundCorp,
      payout: p.payout, method: p.dividendMethod, countDeferred: p.countDeferred,
      dirLoan: p.dirLoan && p.payout < 1, loanRate: p.loanRate
    };
  }

  /** แบ่งเงินที่บริษัทจ่ายเจ้าของ S เป็นเงินเดือนและค่าวิชาชีพ */
  function payOf(c, S, feeFirst) {
    if (c.is406) return { sal: 0, fee: S };
    if (!c.mix) return { sal: S, fee: 0 };
    // 40(1) ส่วนแรกหัก 50% คุ้มกว่า 40(6) ที่หัก 30% เกินจากนั้นค่าวิชาชีพคุ้มกว่า (ไม่เกินเพดาน)
    var s1 = feeFirst ? 0 : Math.min(S, c.salFirst), f = Math.min(S - s1, c.feeCap);
    return { sal: S - f, fee: f };
  }
  /** ทางที่ 2 ที่บริษัทจ่ายเจ้าของ = S ต่อปี คืนค่าภาษีรวม (ตัวเลข) หรือรายละเอียดเมื่อ detail = true */
  function companyAt(c, S, detail) {
    S = clamp(S, 0, Math.max(0, c.P0));
    if (!c.mix) return companyPay(c, S, payOf(c, S, false), detail);
    if (c.fixedSal !== null) { var fs = Math.min(c.fixedSal, S); return companyPay(c, S, { sal: fs, fee: Math.min(S - fs, c.feeCap) }, detail); }
    // ลองสามแบบ: เงินเดือนก่อนถึง 200,000 / ค่าวิชาชีพก่อน / เงินเดือนทั้งหมด (เงินได้ต่ำและไม่ขอคืนภาษีถูกหัก 3%)
    var opts = [payOf(c, S, false), payOf(c, S, true), { sal: S, fee: 0 }];
    var pay = opts[0], best = companyPay(c, S, pay, false);
    for (var i = 1; i < opts.length; i++) {
      if (opts[i].fee === pay.fee) continue;
      var v = companyPay(c, S, opts[i], false);
      if (v < best - 0.005) { best = v; pay = opts[i]; }
    }
    return companyPay(c, S, pay, detail);
  }
  function companyPay(c, S, pay, detail) {
    var profit = c.P0 - S;
    var taxable = Math.max(0, profit);
    var citAmt = cit(taxable, c.sme);
    var forgoneCorp = c.refundCorp ? 0 : Math.max(0, c.whtCorp - citAmt);
    var after = profit - citAmt - forgoneCorp;
    var D = c.payout * Math.max(0, after);
    var later = c.countDeferred ? Math.max(0, after - D) * RULES.dividendWht : 0;

    var method = c.method, ownerCost;
    if (method === 'auto') {
      var cf = ownerSide(c, pay, D, taxable, citAmt, 'final', false);
      var cc = ownerSide(c, pay, D, taxable, citAmt, 'credit', false);
      if (cc < cf - 0.005) { method = 'credit'; ownerCost = cc; } else { method = 'final'; ownerCost = cf; }
    } else {
      ownerCost = ownerSide(c, pay, D, taxable, citAmt, method, false);
    }
    // ให้กรรมการกู้เงินส่วนที่ไม่ได้จ่ายปันผล: ดอกเบี้ยคิดเฉพาะทางภาษี (ม.65 ทวิ (4)) ไม่บันทึกบัญชีและไม่ได้จ่ายจริง
    // บริษัทเสียภาษีธุรกิจเฉพาะของดอกเบี้ย และภาษีนิติบุคคลที่เพิ่มขึ้นจากดอกเบี้ยสุทธิ (คิดตามอัตรา SME/20% ของบริษัทนี้)
    var loan = 0, interest = 0, sbt = 0, loanCorp = 0;
    if (c.dirLoan && after - D > 0.5) {
      loan = after - D; interest = loan * c.loanRate; sbt = interest * RULES.sbtRate;
      var citL = cit(Math.max(0, profit + interest - sbt), c.sme);
      var forgL = c.refundCorp ? 0 : Math.max(0, c.whtCorp - citL);
      loanCorp = (citL + forgL) - (citAmt + forgoneCorp);
    }
    var totalTax = citAmt + forgoneCorp + ownerCost + later + sbt + loanCorp;
    if (!detail) return totalTax;

    var o = ownerSide(c, pay, D, taxable, citAmt, method, true);
    var keptNet = sum(c.kept, 'amount') - sum(c.kept, 'expense');   // รายได้ที่คงไว้ หลังค่าใช้จ่ายจริงของรายการนั้น
    var cash = keptNet + S + D - o.cost + loan;              // เงินสดถึงมือรวมเงินกู้ (ดอกเบี้ยไม่ได้จ่ายจริง)
    var retained = after - D - sbt - loanCorp;                // เงินของบริษัท (รวมลูกหนี้กรรมการ = loan) หลังจ่ายภาษีของดอกเบี้ย
    var corpTax = citAmt + forgoneCorp;
    var keptTax = Math.min(c.baseCost, o.cost);
    return {
      route: 'company',
      revenue: c.R, expense: c.E, companyCost: c.K, otherSalary: c.J, keptIncome: sum(c.kept, 'amount'), keptExpense: sum(c.kept, 'expense'), allowances: c.A,
      profitBeforeOwner: c.P0, salary: S, payType: c.is406 ? '406' : (c.mix ? 'mix' : '401'),
      ownerSal: pay.sal, ownerFee: pay.fee, feeCap: c.mix ? c.feeCap : 0,
      profit: profit, taxable: taxable, sme: c.sme, cit: citAmt,
      whtCorp: c.whtCorp, whtForgoneCorp: forgoneCorp,
      afterTax: after, dividend: D, payout: c.payout, retained: retained, deferredTax: later,
      owner: o, dividendMethod: method,
      // แยกภาษีเป็น 3 ก้อน: ภาษีของบริษัท / ภาษีตอนเอาเงินออกจากบริษัท / ภาษีของรายได้ที่คงไว้ในชื่อตัวเอง
      split: { corp: corpTax, extract: o.cost - keptTax + later, kept: keptTax, loan: sbt + loanCorp },
      loan: loan, loanRate: c.loanRate, loanInterest: interest, loanSbt: sbt, loanCit: loanCorp,
      totalTax: totalTax, routeCost: totalTax + c.K,
      cash: cash, wealth: cash - loan + retained - later,
      parts: { pit: o.pitNet, cit: citAmt, dividend: o.dividendTax, wht: forgoneCorp + o.whtForgone, later: later, loan: sbt + loanCorp, companyCost: c.K }
    };
  }

  /** หาเงินเดือนเจ้าของที่ภาษีรวมต่ำสุด (ถ้าเท่ากันเลือกเงินเดือนที่สูงกว่า เพราะเงินถึงมือมากกว่า) */
  function bestSalary(c) {
    var P0 = c.P0;
    if (!(P0 > 0)) return 0;
    var cands = [0, P0], i, T;
    var thresholds = [0, 150000, 300000, 500000, 750000, 1000000, 2000000, 5000000];
    var J = c.J, A = c.A - c.keptOther;   // รายได้อื่นที่คงไว้ดันขั้นภาษีขึ้นเหมือนลดค่าลดหย่อน
    if (c.mix) cands.push(c.salFirst, c.salFirst + c.feeCap);
    if (!c.is406) {
      cands.push(200000 - J);
      for (i = 0; i < thresholds.length; i++) {
        T = thresholds[i];
        var incHalf = (T + A) * 2;
        cands.push((incHalf <= 200000 ? incHalf : T + A + 100000) - J);
        cands.push(T + c.A + 100000 - J, (T + c.A) * 2 - J);
      }
    }
    if (c.is406 || c.mix) {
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

  /** แบบผสม + เงินเดือนกำหนดเอง: หาค่าวิชาชีพ (0 ถึงเพดาน) ที่ภาษีรวมต่ำสุด คืนค่าเงินที่จ่ายเจ้าของรวม */
  function bestFee(c) {
    var lo = Math.min(c.fixedSal, Math.max(0, c.P0)), hi = Math.min(Math.max(0, c.P0), lo + c.feeCap);
    var bestS = lo, bestV = companyAt(c, lo, false), n = 48, i, s0, v;
    function tryS(x) { x = clamp(x, lo, hi); v = companyAt(c, x, false); if (v < bestV - 0.005 || (v <= bestV + 0.005 && x > bestS)) { if (v < bestV) bestV = v; bestS = x; } }
    for (i = 1; i <= n; i++) tryS(lo + (hi - lo) * i / n);
    var span = (hi - lo) / n;
    for (var pass = 0; pass < 2; pass++) { s0 = bestS; for (i = -12; i <= 12; i++) tryS(s0 + span * i / 12); span /= 12; }
    return bestS;
  }

  /** เงินที่จ่ายเจ้าของรวมที่ทำให้กำไรของบริษัทเหลือพอให้ภาษีนิติเท่าภาษีที่ถูกหัก (ไม่มีเครดิตหรือขอคืน = จุดภาษีต่ำสุด) */
  function creditSalary(c) {
    if (c.refundCorp || !(c.whtCorp > 0.5)) return bestSalary(c);
    return clamp(c.P0 - profitForCit(c.whtCorp, c.sme), 0, Math.max(0, c.P0));
  }

  /** ทางที่ 2: ทำในนามบริษัท */
  function calcCompany(p0) {
    var p = p0 && p0._norm ? p0 : normalize(p0), c = companyContext(p);
    var auto = p.salaryMode === 'auto';
    var S = p.salaryMode === 'credit' ? creditSalary(c) : (c.fixedSal !== null ? bestFee(c) : (auto ? bestSalary(c) : p.salary));
    var r = companyAt(c, S, true);
    r.salaryAuto = auto;
    r.salaryMode = p.salaryMode;
    r.creditPlan = null;
    // แผนใช้เครดิตพอดี: เหลือกำไรให้ภาษีนิติบุคคลเท่าภาษีที่ถูกหักไว้ ส่วนที่เหลือจ่ายเจ้าของ
    if (!c.refundCorp && c.whtCorp > 0.5 && c.P0 > 0) {
      var keep = profitForCit(c.whtCorp, c.sme), Sk = clamp(c.P0 - keep, 0, c.P0);
      var rk = Math.abs(Sk - S) < 0.5 ? r : companyAt(c, Sk, true);
      r.creditPlan = { keep: keep, salary: Sk, reached: c.P0 >= keep - 0.5, same: Math.abs(rk.totalTax - r.totalTax) < 0.5, r: rk };
    }
    return r;
  }

  /** เทียบสองทางที่รายได้ปัจจุบัน */
  function compare(p0) {
    var p = normalize(p0);
    p._norm = true;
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

  /** เปลี่ยนรายได้ที่ย้ายเข้าบริษัทรวมเป็น x โดยคงสัดส่วนระหว่างรายการ และสัดส่วนค่าใช้จ่ายต่อรายได้ */
  function scaleTo(p, x) {
    var q = {}, k;
    for (k in p) q[k] = p[k];
    var tot = p.revenue, moved = p.lines.filter(function (l) { return l.toCompany; }).length;
    q.lines = p.lines.map(function (l) {
      if (!l.toCompany) return l;
      var f = tot > 0 ? l.amount / tot : 1 / moved;
      var a = x * f;
      return { kind: l.kind, amount: a, expMode: 'pct', expRate: l.expRate, expense: a * l.expRate, toCompany: true, whtShare: l.whtShare };
    });
    q.revenue = x;
    q._norm = true;
    return q;
  }

  function costsAt(p, x) {
    var q = scaleTo(p, x);
    var ind = calcIndividual(q);
    var c = companyContext(q);
    var S = q.salaryMode === 'credit' ? creditSalary(c) : (c.fixedSal !== null ? bestFee(c) : (q.salaryMode === 'manual' ? clamp(q.salary, 0, Math.max(0, c.P0)) : bestSalary(c)));
    var tax = companyAt(c, S, false);
    return { x: x, individual: ind.routeCost, company: tax + c.K, companyTax: tax, salary: S };
  }

  function prepCurve(p0) { var p = normalize(p0); p._norm = true; return p; }

  /** ภาษีและต้นทุนของสองทางที่รายได้ย้ายเข้าบริษัท x (ค่าใช้จ่ายเป็นสัดส่วนเดิมของรายได้) */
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

  /** จุดคุ้ม: รายได้ (ส่วนที่ย้ายเข้าบริษัท) ที่ต้นทุนของสองทางเท่ากัน ค้นถึง limit (ค่าเริ่มต้น 30 ล้านบาท) */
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
    // ตัดคู่จุดคุ้มที่ช่วงระหว่างกันสองทางต่างกันไม่ถึง 3,000 บาท (เส้นแทบทับกัน สลับไปมาไม่มีความหมาย)
    var changed = true;
    while (changed && out.length > 1) {
      changed = false;
      for (var j = 0; j + 1 < out.length; j++) {
        var big = 0;
        for (var m = 1; m < 12; m++) big = Math.max(big, Math.abs(diff(out[j].x + (out[j + 1].x - out[j].x) * m / 12)));
        if (big < 3000) { out.splice(j, 2); changed = true; break; }
      }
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
    pnd51: 0,                // ภาษีครึ่งปี ภ.ง.ด.51 ที่จ่ายไปแล้ว (เป็นเครดิตตอนยื่น ภ.ง.ด.50 เหมือนภาษีถูกหัก)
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
    salaryStep: 120000, payout: 1,
    // โบนัสค้างจ่าย: บริษัทตั้งค้างจ่ายปีนี้ (หักรายจ่ายปีนี้) จ่ายจริงปีหน้า เจ้าของเสียภาษีปีที่ได้รับ
    bonusAccrue: 0,          // ตั้งค้างจ่ายปีนี้ จ่ายปีหน้า
    bonusPrior: 0,           // โบนัสค้างจ่ายของปีก่อนที่ได้รับปีนี้ (บริษัทหักรายจ่ายไปแล้วปีก่อน) เป็นเงินได้ 40(1) ปีนี้
    // ให้กรรมการกู้กำไรที่ไม่ได้จ่ายปันผล (แท็บ 2): ดอกเบี้ยคิดเฉพาะทางภาษี ไม่บันทึกบัญชี ไม่จ่ายจริง
    dirLoan: false, loanRate: 0.015,
    // ค่าวิชาชีพอิสระ 40(6) ที่บริษัทจ่ายเจ้าของ คิดเป็น % ของรายได้โปรเจกต์ที่เจ้าของทำ
    profRevenue: 0,          // รายได้ของโปรเจกต์ที่เจ้าของทำงานวิชาชีพ (ต่อปี)
    profPct: 0,              // % ที่จ่ายเป็นค่าวิชาชีพอยู่ตอนนี้
    profCapPct: 0.5,         // % สูงสุดที่สมเหตุสมผล (เพดานของแท็บ 3)
    profFlat: 0.3,           // หักค่าใช้จ่ายเหมา 30% (ประกอบโรคศิลปะ 60%)
    // ช่องทางที่ใช้ได้จริง (ติ๊กออก = ไม่มีช่องทางนี้ เช่น กรรมการไม่มีเงินให้บริษัทกู้) ช่องที่ปิดนับเป็น 0 แต่ตัวเลขที่กรอกไว้ยังเก็บอยู่
    useSalary: true,         // เพิ่มเงินเดือน / โบนัส (แท็บ 3)
    useBonus: true, useFee: true, useRent: true, useInt: true,
    useDiv: true             // เอาออกเป็นเงินปันผล (แท็บ 3)
  };

  function normalizeExtract(q) {
    var o = {}, k;
    for (k in EXTRACT_DEFAULTS) o[k] = EXTRACT_DEFAULTS[k];
    if (q) for (k in q) if (q[k] !== undefined) o[k] = q[k];
    ['profitBefore', 'whtCorp', 'pnd51', 'lossCarry', 'salary', 'rent', 'interest', 'dividend', 'otherSalary', 'otherIncome',
      'otherIncomeExp', 'allowances', 'otherWht', 'extract', 'rentCap', 'intCap', 'salaryStep', 'bonusAccrue', 'bonusPrior'].forEach(function (key) {
      o[key] = Math.max(0, num(o[key]));
    });
    o.payout = clamp(num(o.payout, 1), 0, 1);
    o.dirLoan = o.dirLoan === true;
    o.loanRate = clamp(num(o.loanRate, 0.015), 0, 1);
    o.profRevenue = Math.max(0, num(o.profRevenue));
    o.profPct = clamp(num(o.profPct), 0, 1);
    o.profCapPct = clamp(num(o.profCapPct, 0.5), 0, 1);
    ['useSalary', 'useBonus', 'useFee', 'useRent', 'useInt', 'useDiv'].forEach(function (key) { o[key] = o[key] !== false; });
    if (!o.useRent) { o.rent = 0; o.rentCap = 0; }
    if (!o.useInt) { o.interest = 0; o.intCap = 0; }
    if (!o.useFee) o.profRevenue = 0;
    if (!o.useBonus) o.bonusAccrue = 0;
    o.profFlat = num(o.profFlat) === 0.6 ? 0.6 : 0.3;
    o.creditCorp = o.whtCorp + o.pnd51;
    o.fee = o.profRevenue * o.profPct;
    o.feeCap = Math.max(o.fee, o.profRevenue * o.profCapPct);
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
    var acc = q.bonusAccrue + (add.bonus || 0);
    var fee = q.fee + (add.fee || 0);
    var pbt = q.profitBefore - sal - rent - intr - acc - fee;
    var taxable = Math.max(0, pbt - q.lossCarry);
    var citAmt = extractCit(q, taxable);
    var forgoneCorp = q.refundCorp ? 0 : Math.max(0, q.creditCorp - citAmt);
    var corpCost = citAmt + forgoneCorp;
    var after = pbt - corpCost;
    var retained = after - div;

    var inc12 = q.otherSalary + sal + q.bonusPrior;
    var ded12 = salaryDed(inc12);
    var rentDed = rent * q.rentDedRate;
    var otherDed = Math.min(q.otherIncomeExp, q.otherIncome);
    var intIncl = intr * incInt, divIncl = div * incDiv;
    var credit = (taxable - citAmt) <= 0 ? 0 : round2(incDiv * citAmt * Math.min(1, div / (taxable - citAmt)));
    var assessable = inc12 + rent + q.otherIncome + intIncl + divIncl + credit + fee;
    var ded = ded12 + rentDed + otherDed + fee * q.profFlat;
    var net = Math.max(0, assessable - ded - q.allowances);
    var prog = round2(pitProgressive(net));
    var alt = round2(minTax(assessable - inc12));
    var pit = Math.max(prog, alt);
    var finalWht = div * (1 - incDiv) * q.divWht + intr * (1 - incInt) * q.intWht;
    var sbtStamp = intr * q.intSbt + rent * q.rentStamp;
    var creditable = q.otherWht + rent * q.rentWht + intr * incInt * q.intWht + div * incDiv * q.divWht + fee * RULES.serviceWht;
    var forgoneP = q.refundPersonal ? 0 : Math.max(0, creditable + credit - pit);
    var personalNow = pit - credit + finalWht + sbtStamp + forgoneP;
    var cash = inc12 + rent + q.otherIncome + intr + div + fee - personalNow;
    // ภาษีของโบนัสค้างจ่ายที่เลื่อนไปปีหน้า ประมาณจากเงินได้ปีนี้ (ภาษีส่วนเพิ่มเมื่อบวกโบนัสเข้าไป)
    var deferred = 0;
    if (acc > 0) {
      var net2 = Math.max(0, assessable + acc - (salaryDed(inc12 + acc) + rentDed + otherDed + fee * q.profFlat) - q.allowances);
      deferred = Math.max(0, Math.max(round2(pitProgressive(net2)), alt) - pit);
    }
    var personalCost = personalNow + deferred;
    return {
      salary: sal, rent: rent, interest: intr, fee: fee, profit: pbt, taxable: taxable, cit: citAmt,
      whtForgoneCorp: forgoneCorp, corpCost: corpCost, afterTax: after, dividend: div, retained: retained,
      net: net, pit: pit, credit: credit, finalWht: finalWht, sbtStamp: sbtStamp, whtForgone: forgoneP,
      bonusAccrue: acc, bonusPrior: q.bonusPrior, deferredPit: deferred, due: acc - deferred,
      personalNow: personalNow, personalCost: personalCost, taxNow: corpCost + personalNow,
      totalTax: corpCost + personalCost, cash: cash, total: cash + retained + acc - deferred
    };
  }

  /**
   * แบบผสมที่ดีที่สุดภายในเพดาน: ดอกเบี้ยและค่าเช่าไม่เกินเพดานที่กรอก เงินเดือนเพิ่ม s ส่วนที่เหลือเสียภาษีนิติแล้วจ่ายปันผล
   * ลองเงินเดือนทีละขั้น แล้วละเอียดขึ้นรอบจุดที่ดีที่สุด เลือกปันผลแบบจบ 10% หรือรวมคำนวณที่ถึงมือมากกว่า
   */
  function bestMix(q, X, incDivCur, incInt, current, expCap) {
    var Y = expCap === undefined ? X : clamp(expCap, 0, X); // รายจ่ายกรรมการรวมไม่เกิน Y ส่วนที่เหลือเป็นเงินปันผล
    var q0 = {}; for (var k in q) q0[k] = q[k];
    q0.profitBefore = q.profitBefore - X;
    var base0 = extractScenario(q0, {}, 0, incDivCur, incInt);
    var rentRoom = Math.max(0, q.rentCap - q.rent), intRoom = Math.max(0, q.intCap - q.interest);
    var feeRoom = Math.max(0, q.feeCap - q.fee);
    // 40(1) ส่วนแรกหักได้ 50% (รวมไม่เกิน 100,000) คุ้มกว่า 40(6) ที่หัก 30% เกินจากนั้นค่าวิชาชีพคุ้มกว่า
    var salFirst = Math.max(0, 2 * RULES.salaryDedCap - (q.otherSalary + q.salary + q.bonusPrior));
    function split(T, feeFirst) {
      var s1 = feeFirst ? 0 : Math.min(T, salFirst), f = Math.min(T - s1, feeRoom);
      return { salary: T - f, fee: f };
    }
    var best = null;
    function tryMix(T, r, i) {
      if (T < 0 || r < 0 || i < 0 || T + r + i > Y + 1e-6) return;
      tryOne(split(T, false), T, r, i);
      if (feeRoom > 0.5) { if (salFirst > 0.5) tryOne(split(T, true), T, r, i); tryOne({ salary: T, fee: 0 }, T, r, i); }
    }
    function tryOne(sp, T, r, i) {
      var s = sp.salary;
      if (!q.useSalary && s > 0.5) return;
      var add = { salary: s, fee: sp.fee, rent: r, interest: i };
      var m = extractScenario(q, add, q.dividend, incDivCur, incInt);
      var d = Math.max(0, m.afterTax - base0.afterTax);
      [0, 1].forEach(function (incDiv) {
        if ((d < 0.5 || !q.useDiv) && incDiv !== incDivCur) return;
        if (!q.useDiv) d = 0;
        var R = d < 0.5 ? m : extractScenario(q, add, q.dividend + d, incDiv, incInt);
        var gain = (R.cash + R.due) - (current.cash + current.due);
        if (!best || gain > best.gain + 1e-6) best = { gain: gain, r: R, parts: { salary: s, fee: sp.fee, pay: T, rent: r, interest: i, dividend: d, divMethod: d < 0.5 ? null : (incDiv ? 'include' : 'final') } };
      });
    }
    function at(s) {
      var left = Y - s;
      var i1 = Math.min(intRoom, left), r1 = Math.min(rentRoom, left - i1);
      var r2 = Math.min(rentRoom, left), i2 = Math.min(intRoom, left - r2);
      tryMix(s, r1, i1); tryMix(s, r2, i2);
      tryMix(s, Math.min(rentRoom, left), 0); tryMix(s, 0, Math.min(intRoom, left)); tryMix(s, 0, 0);
    }
    if (!(X > 0)) return { r: current, parts: { salary: 0, fee: 0, pay: 0, rent: 0, interest: 0, dividend: 0, divMethod: null } };
    var step = Math.max(1000, Math.ceil(Y / 300 / 1000) * 1000);
    for (var s = 0; s < Y; s += step) at(s);
    at(Y);
    if (feeRoom > 0.5) at(Math.min(Y, feeRoom));
    var c = best.parts.pay, fine = Math.max(100, Math.round(step / 20));
    for (var s2 = Math.max(0, c - step); s2 <= Math.min(Y, c + step); s2 += fine) at(s2);
    return best;
  }

  /** เทียบวิธีเอาเงินก้อนเดียวกันออกจากบริษัท รวมแบบผสมที่ดีที่สุด */
  function extractCompare(q0) {
    var q = normalizeExtract(q0);
    var X = q.extract;
    var incDivCur = q.divMethod === 'final' ? 0 : 1;
    var incInt = q.intMethod === 'final' ? 0 : 1;

    var current = extractScenario(q, {}, q.dividend, incDivCur, incInt);
    var bySalary = extractScenario(q, { salary: X }, q.dividend, incDivCur, incInt);
    var byRent = extractScenario(q, { rent: X }, q.dividend, incDivCur, incInt);
    var byInterest = extractScenario(q, { interest: X }, q.dividend, incDivCur, incInt);
    var byBonus = extractScenario(q, { bonus: X }, q.dividend, incDivCur, incInt);
    var byFee = extractScenario(q, { fee: X }, q.dividend, incDivCur, incInt);
    // เงินปันผล: เงินก้อนเดียวกันต้องเสียภาษีนิติก่อน ส่วนที่เหลือจึงจ่ายปันผล
    var divAmount = q.dividend + Math.max(0, X - (current.corpCost - bySalary.corpCost));
    var byDivFinal = extractScenario(q, {}, divAmount, 0, incInt);
    var byDivCredit = extractScenario(q, {}, divAmount, 1, incInt);

    var mix = bestMix(q, X, incDivCur, incInt, current);
    var keepProfit = q.creditCorp <= 0 ? 0 : profitForCit(q.creditCorp, q.sme);
    var roomBeforeKeep = current.taxable - keepProfit;
    // แผนใช้เครดิตพอดี: รายจ่ายกรรมการไม่ให้กำไรต่ำกว่าจุดที่ภาษีนิติเท่าเครดิต ส่วนที่เหลือจ่ายเป็นเงินปันผล
    var credit = null;
    if (!q.refundCorp && q.creditCorp > 0.5 && X > 0) credit = bestMix(q, X, incDivCur, incInt, current, Math.max(0, roomBeforeKeep));
    // จุดหักมุมที่เครดิตใช้หมดพอดีอาจตกระหว่างช่องที่แบบผสมไล่ ถ้าแผนเครดิตได้มากกว่า ใช้เป็นแบบผสมด้วย
    if (credit && (credit.r.cash + credit.r.due) > (mix.r.cash + mix.r.due) + 1e-6) mix = credit;
    var methods = [
      { id: 'mix', r: mix.r, feasible: true, parts: mix.parts },
      { id: 'credit', r: credit ? credit.r : current, feasible: true, parts: credit ? credit.parts : null, hidden: !credit },
      { id: 'salary', r: bySalary, feasible: true, hidden: !q.useSalary },
      { id: 'bonusAcc', r: byBonus, feasible: true, hidden: !q.useBonus },
      { id: 'fee', r: byFee, feasible: q.fee + X <= q.feeCap + 0.5, over: q.fee + X - q.feeCap, hidden: !(q.profRevenue > 0) },
      { id: 'rent', r: byRent, feasible: byRent.rent <= q.rentCap, over: byRent.rent - q.rentCap, hidden: !q.useRent },
      { id: 'interest', r: byInterest, feasible: byInterest.interest <= q.intCap, over: byInterest.interest - q.intCap, hidden: !q.useInt },
      { id: 'divFinal', r: byDivFinal, feasible: true, hidden: !q.useDiv },
      { id: 'divCredit', r: byDivCredit, feasible: true, hidden: !q.useDiv }
    ];
    methods = methods.filter(function (m) { return !m.hidden; });
    methods.forEach(function (m) {
      // นับเงินที่จะได้ปีหน้าด้วย (โบนัสค้างจ่ายหลังหักภาษีที่เลื่อนไป) ไม่เช่นนั้นโบนัสค้างจ่ายจะดูไม่ได้อะไรเลย
      m.gain = (m.r.cash + m.r.due) - (current.cash + current.due);
      m.gainNow = m.r.cash - current.cash;
      m.taxOnChunk = X - m.gain;
      m.rate = X > 0 ? m.taxOnChunk / X : 0;
    });
    // ทางที่ทำได้จริงขึ้นก่อน ทางที่เกินเพดานไว้ท้าย แต่ละกลุ่มเรียงตามเงินถึงมือ
    var sorted = methods.slice().sort(function (a, b) { return (b.feasible - a.feasible) || (b.gain - a.gain); });
    if (credit) {
      var cm = methods.filter(function (m) { return m.id === 'credit'; })[0], mm = methods[0];
      cm.sameAsMix = Math.abs(cm.gain - mm.gain) < 0.5;
      cm.lost = cm.r.whtForgoneCorp;
    }
    methods.forEach(function (m) { m.rank = sorted.indexOf(m) + 1; });
    var best = null;
    methods.forEach(function (m) { if (m.feasible && (!best || m.gain > best.gain)) best = m; });

    var topRate = pitTopRate(current.net);
    var corpSaved = X > 0 ? (current.corpCost - bySalary.corpCost) / X : 0;
    return {
      params: q, current: current, methods: methods, best: best,
      topRate: topRate, corpSavedRate: corpSaved,
      keepProfit: keepProfit, roomBeforeKeep: roomBeforeKeep, creditCorp: q.refundCorp ? 0 : q.creditCorp
    };
  }

  /** หนึ่งแถวของแผน: เงินเดือนรวมต่อปี = A กำไรหลังภาษีจ่ายปันผลตามสัดส่วน payout (ค่าเช่าและดอกเบี้ยคงตามที่กรอก) */
  function sweepRow(q, A, incDiv, incInt) {
    var B = q.bonusAccrue, F = q.fee;
    var pbt = q.profitBefore - A - q.rent - q.interest - B - F;
    var taxable = Math.max(0, pbt - q.lossCarry);
    var citAmt = extractCit(q, taxable);
    var forgoneCorp = q.refundCorp ? 0 : Math.max(0, q.creditCorp - citAmt);
    var after = pbt - citAmt - forgoneCorp;
    var div = Math.max(0, after) * q.payout;
    var credit = (taxable - citAmt) <= 0 ? 0 : round2(incDiv * citAmt * Math.min(1, div / (taxable - citAmt)));
    var inc12 = q.otherSalary + A + q.bonusPrior;
    var restNet = q.rent * (1 - q.rentDedRate) + q.otherIncome - Math.min(q.otherIncomeExp, q.otherIncome) +
      q.interest * incInt + div * incDiv + credit + F * (1 - q.profFlat) - q.allowances;
    var net = Math.max(0, inc12 - salaryDed(inc12) + restNet);
    var alt = round2(minTax(q.rent + q.otherIncome + q.interest * incInt + div * incDiv + credit + F));
    var pit = Math.max(round2(pitProgressive(net)), alt);
    // ภาษีของโบนัสค้างจ่ายที่เลื่อนไปปีหน้า ประมาณจากเงินได้ปีนี้
    var deferred = 0;
    if (B > 0) {
      var net2 = Math.max(0, inc12 + B - salaryDed(inc12 + B) + restNet);
      deferred = Math.max(0, Math.max(round2(pitProgressive(net2)), alt) - pit);
    }
    var divFinal = div * (1 - incDiv) * q.divWht;
    var intFinal = q.interest * (1 - incInt) * q.intWht;
    var sbtStamp = q.interest * q.intSbt + q.rent * q.rentStamp;
    var forgoneP = q.refundPersonal ? 0 : Math.max(0, q.otherWht + q.rent * q.rentWht + q.interest * incInt * q.intWht +
      div * incDiv * q.divWht + credit + F * RULES.serviceWht - pit);
    var personal = pit - credit + divFinal + intFinal + sbtStamp + forgoneP;
    // เงินกู้ยืมกรรมการจากกำไรที่ไม่ได้จ่ายปันผล: บริษัทเสีย SBT 3.3% ของดอกเบี้ย และภาษีนิติบุคคลของดอกเบี้ยสุทธิ
    var loan = 0, lInt = 0, lSbt = 0, lCit = 0;
    if (q.dirLoan && after - div > 0.5) {
      loan = after - div; lInt = loan * q.loanRate; lSbt = lInt * RULES.sbtRate;
      var citL = extractCit(q, Math.max(0, pbt + lInt - lSbt - q.lossCarry));
      var forgL = q.refundCorp ? 0 : Math.max(0, q.creditCorp - citL);
      lCit = (citL + forgL) - (citAmt + forgoneCorp);
    }
    var corp = citAmt + forgoneCorp + lSbt + lCit;
    var row = {
      salary: A, monthly: A / 12, rent: q.rent, interest: q.interest, fee: F,
      profit: pbt, taxable: taxable, cit: citAmt, whtForgoneCorp: forgoneCorp,
      afterTax: after, dividend: div, credit: credit, net: net, pit: pit, topRate: pitTopRate(net),
      divMethodUsed: incDiv ? 'include' : 'final',
      dividendTax: divFinal, interestTax: intFinal, sbtStamp: sbtStamp, whtForgone: forgoneP,
      ownerTax: personal + deferred - divFinal, // ภาษีฝั่งเจ้าของที่ไม่ใช่ภาษีเงินปันผล 10% (รวมภาษีโบนัสที่เลื่อนไปปีหน้า)
      bonusAccrue: B, bonusPrior: q.bonusPrior, deferredPit: deferred, due: B - deferred,
      personalNow: personal, taxNow: personal + corp,
      personalCost: personal + deferred, corpCost: corp, totalTax: personal + deferred + corp,
      loan: loan, loanRate: q.loanRate, loanInterest: lInt, loanSbt: lSbt, loanCit: lCit,
      cash: q.otherSalary + A + q.bonusPrior + q.rent + q.otherIncome + q.interest + F + div - personal + loan,
      retained: after - div - lSbt - lCit
    };
    row.total = row.cash - loan + row.retained + row.due;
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
    return Math.max(0, q.profitBefore - q.rent - q.interest - q.bonusAccrue - q.fee);
  }

  /** ต้นทุนภาษีของเจ้าของจากเงินได้อื่นอย่างเดียว (ไม่มีเงินจากบริษัท) ใช้แยกภาษีที่เกิดจากกำไรของบริษัท */
  function planBase(q0) {
    var q = normalizeExtract(q0), b = {}, k;
    for (k in q) b[k] = q[k];
    b.rent = 0; b.interest = 0; b.payout = 0; b.profitBefore = 0; b.whtCorp = 0; b.pnd51 = 0; b.creditCorp = 0; b.lossCarry = 0; b.bonusAccrue = 0; b.bonusPrior = 0; b.fee = 0;
    return sweepRow(b, 0, 0, 0).personalCost;
  }

  /** แผนใช้เครดิตพอดี (แท็บ 2): เงินเดือนที่ทำให้กำไรสุทธิของบริษัทเหลือพอให้ภาษีนิติบุคคลเท่าเครดิตภาษีที่ไม่ขอคืน */
  function creditPlan(q0) {
    var q = normalizeExtract(q0);
    if (q.refundCorp || !(q.creditCorp > 0.5)) return null;
    var room = Math.max(0, q.profitBefore - q.rent - q.interest - q.bonusAccrue - q.fee);
    var keep = profitForCit(q.creditCorp, q.sme);
    var A = clamp(room - q.lossCarry - keep, 0, room);
    return { keep: keep, credit: q.creditCorp, salary: A, reached: room - q.lossCarry >= keep - 0.5, row: planRow(q, A) };
  }

  /** แผนที่ภาษีรวมต่ำสุด ไล่เงินเดือนทีละ step ต่อปี (ค่าเริ่มต้น 12,000 = เดือนละ 1,000 บาท) */
  function bestPlan(q0, step) {
    var q = normalizeExtract(q0);
    step = step > 0 ? step : 12000;
    var room = Math.max(0, q.profitBefore - q.rent - q.interest - q.bonusAccrue - q.fee);
    var best = null, A, r;
    for (A = 0; A <= room + 1e-6; A += step) {
      r = planRow(q, A);
      if (!best || r.totalTax < best.totalTax - 0.5) best = r;
    }
    r = planRow(q, room);
    if (r.totalTax < best.totalTax - 0.5) best = r;
    var cp = creditPlan(q);
    if (cp && cp.row.totalTax < best.totalTax - 0.5) best = cp.row;
    return best;
  }

  /** จุดของเส้นกราฟแผน: n ช่วงจากเงินเดือน 0 ถึงเงินเดือนสูงสุด และจุดที่ต้องมีพอดี (extra) */
  function planCurve(q0, n, extra) {
    var q = normalizeExtract(q0);
    var room = Math.max(0, q.profitBefore - q.rent - q.interest - q.bonusAccrue - q.fee);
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
    RULES: RULES, TYPES: TYPES, KINDS: KINDS, DEFAULTS: DEFAULTS, EXTRACT_DEFAULTS: EXTRACT_DEFAULTS,
    tiered: tiered, pitProgressive: pitProgressive, pitTopRate: pitTopRate, minTax: minTax, cit: cit,
    profitForCit: profitForCit, salaryDed: salaryDed,
    normalize: normalize, expenseOf: expenseOf, personalTax: personalTax,
    calcIndividual: calcIndividual, calcCompany: calcCompany, compare: compare,
    curve: curve, costAt: costAt, breakevens: breakevens,
    normalizeExtract: normalizeExtract, extractCompare: extractCompare, extractSalarySweep: extractSalarySweep,
    ownerPlan: ownerPlan, creditPlan: creditPlan, salaryRoom: salaryRoom, planBase: planBase, bestPlan: bestPlan, planCurve: planCurve,
    _internal: { companyContext: companyContext, companyAt: companyAt, bestSalary: bestSalary, ownerSide: ownerSide }
  };
});
