/* owner.js — แท็บ "โยกเงินเจ้าของกับบริษัท" และ "เอาเงินก้อนออกทางไหน" ใช้ข้อมูลบริษัทและเจ้าของชุดเดียวกัน */
(function () {
  'use strict';
  var T = window.TaxCore, U = window.UI, h = U.h, b = U.baht, $ = U.$;
  var COL = { own: '#d9641e', co: '#1291a4', div: '#7d5fc4', oth: '#b5306a', cash: '#3f525c', keep: '#8795a0', total: '#1d2b33', loan: '#a8780f', due: '#6f9a3a' };

  var DEF = {};
  for (var k0 in T.EXTRACT_DEFAULTS) DEF[k0] = T.EXTRACT_DEFAULTS[k0];
  DEF.planDivMethod = 'auto';
  // เงินที่กรรมการให้บริษัทกู้ได้จริง × อัตราดอกเบี้ย = ดอกเบี้ยสูงสุดที่เอาออกได้ (intCap)
  DEF.lendAmt = 2000000; DEF.lendRate = 0.05;
  var S = {};
  // เงินเดือนและเงินก้อนที่ผู้ใช้ตั้งไว้ ตัวที่ใช้คำนวณ (S) ลดลงชั่วคราวได้เมื่อกำไรที่เหลือไม่พอ
  // แต่ค่าที่ตั้งไว้ต้องอยู่ เพราะระหว่างพิมพ์ช่องอื่น (กำไร โบนัส ค่าเช่า) ตัวเลขที่ยังพิมพ์ไม่จบทำให้กำไรดูไม่พอ
  var W = {};
  function want(k, v) { W[k] = S[k] = v; }
  function keepWant() { W.salary = S.salary; W.extract = S.extract; }
  function fit() { S.salary = Math.min(W.salary, room()); S.extract = Math.min(W.extract, chunkRoom()); }
  function reset() { for (var k in DEF) S[k] = DEF[k]; keepWant(); }
  reset();

  function planQ() { var q = {}; for (var k in S) q[k] = S[k]; q.divMethod = S.planDivMethod; return q; }
  /** ค่าที่ใช้คำนวณจริง: ช่องทางที่ติ๊กออกนับเป็น 0 (ตัวเลขที่กรอกไว้ยังเก็บอยู่ ติ๊กกลับมาก็ได้คืน) */
  var GATE = { rent: 'useRent', rentCap: 'useRent', interest: 'useInt', intCap: 'useInt', bonusAccrue: 'useBonus', profRevenue: 'useFee' };
  function E(k) { return GATE[k] && S[GATE[k]] === false ? 0 : S[k]; }
  function on(k) { return S[k] !== false; }
  function fee() { return E('profRevenue') * S.profPct; }
  function room() { return Math.max(0, S.profitBefore - E('rent') - E('interest') - E('bonusAccrue') - fee()); }
  function chunkRoom() { return Math.max(0, S.profitBefore - S.salary - E('rent') - E('interest') - E('bonusAccrue') - fee()); }
  function rateText(r) { return (Math.round(r * 10000) / 100) + '%'; }

  var ready = false, pnlPlan, pnlChunk, chart, queued = {};
  /** วาดใหม่โดยให้ช่องที่กำลังพิมพ์อยู่กับที่ (ผลลัพธ์ด้านบนสูงขึ้นหรือเตี้ยลงได้ระหว่างพิมพ์) */
  function steady(render) {
    var el = document.activeElement;
    if (!el || el.tagName !== 'INPUT' || !el.closest('.controls')) { render(); return; }
    var y = el.getBoundingClientRect().top;
    render();
    var d = el.getBoundingClientRect().top - y, box = el.closest('.controls');
    if (Math.abs(d) < 1) return;
    if (box.scrollHeight > box.clientHeight + 1 && getComputedStyle(box).overflowY === 'auto') box.scrollTop += d;
    else window.scrollBy({ top: d, behavior: 'instant' });
  }
  function schedule(which) {
    if (queued[which]) return;
    queued[which] = true;
    requestAnimationFrame(function () { queued[which] = false; steady(which === 'plan' ? renderPlan : renderChunk); });
  }
  function changePlan() { if (window.Jobs) window.Jobs.touch(); schedule('plan'); }
  function changeChunk() { if (window.Jobs) window.Jobs.touch(); schedule('chunk'); }

  // ---------- ช่องกรอกที่ใช้ทั้งสองแท็บ ----------
  function money(label, key, change, extra) {
    var cfg = { label: label, small: true, max: Infinity, get: function () { return S[key]; }, set: function (v) { S[key] = v; }, change: change };
    if (extra) for (var k in extra) cfg[k] = extra[k];
    return U.moneyField(cfg);
  }
  function fProfit(change) {
    return U.moneyField({
      label: 'กำไรของบริษัทก่อนจ่ายเจ้าของ ต่อปี', max: Infinity,
      get: function () { return S.profitBefore; }, set: function (v) { S.profitBefore = v; },
      slider: { grow: 20000000, curve: 2, round: U.niceRound },
      hint: 'กำไรก่อนภาษี ก่อนหักเงินเดือน ค่าเช่า และดอกเบี้ยที่จ่ายให้เจ้าของ', change: change
    });
  }
  function fSalary(change, label) {
    return U.moneyField({
      label: label, unit: 'บาท/เดือน',
      get: function () { return W.salary / 12; }, set: function (v) { want('salary', v * 12); fit(); },
      max: Infinity,
      slider: { max: function () { return room() / 12; }, curve: 1, round: function (v) { return U.roundTo(v, 1000); } },
      hint: function () {
        return W.salary - S.salary > 0.5
          ? 'กำไรที่เหลือจ่ายได้ไม่ถึง ตอนนี้คิดที่ ' + b(S.salary / 12) + ' บาทต่อเดือน (' + b(S.salary) + ' ต่อปี) ถ้าเพิ่มกำไรหรือลดรายการอื่น จะกลับไปใช้ตัวเลขที่ตั้งไว้'
          : 'เท่ากับ ' + b(S.salary) + ' บาทต่อปี';
      }, change: change
    });
  }
  function fSme(change) {
    return U.segField({
      label: 'อัตราภาษีเงินได้นิติบุคคล',
      options: [{ v: true, t: 'SME 0 / 15 / 20%' }, { v: false, t: 'ทั่วไป 20%' }],
      get: function () { return S.sme; }, set: function (v) { S.sme = v; },
      hint: 'SME คือทุนชำระแล้วไม่เกิน 5 ล้านบาท และรายได้ไม่เกิน 30 ล้านบาท', change: change
    });
  }
  function fPnd51(change) {
    return money('ภาษีครึ่งปี ภ.ง.ด.51 ที่จ่ายแล้ว', 'pnd51', change, { hint: 'เป็นเครดิตตอนยื่น ภ.ง.ด.50 เหมือนภาษีที่ถูกหัก ถ้าภาษีทั้งปีน้อยกว่าเครดิตรวม ต้องขอคืนหรือเสียเปล่า' });
  }
  function fRefCorp(change) {
    return U.checkField({
      label: 'บริษัทขอคืนภาษีที่ถูกหักเกิน', get: function () { return S.refundCorp; }, set: function (v) { S.refundCorp = v; },
      hint: 'ถ้าไม่ขอคืน เครดิตส่วนที่เกินภาษีจริงเสียเปล่า การขอคืนมักถูกเรียกตรวจ จึงมีแผนเหลือกำไรให้พอใช้เครดิตหมด', change: change
    });
  }
  function fRefP(change) {
    return U.checkField({
      label: 'เจ้าของขอคืนภาษีที่ถูกหักเกิน', get: function () { return S.refundPersonal; }, set: function (v) { S.refundPersonal = v; },
      change: change
    });
  }
  function capHint(key, cap, base) {
    return function () { return S[key] > S[cap] ? 'เกินเพดานที่กรอกไว้ ' + b(S[cap]) + ' บาท' : base; };
  }
  function fRent(change) { return money('ค่าเช่าที่บริษัทจ่ายให้เจ้าของต่อปี', 'rent', change, { hint: capHint('rent', 'rentCap', 'ต้องมีสัญญาเช่า และบริษัทใช้ทรัพย์สินจริงในราคาตลาด'), show: function () { return on('useRent'); } }); }
  function fInt(change) { return money('ดอกเบี้ยเงินกู้กรรมการที่บริษัทจ่ายต่อปี', 'interest', change, { hint: capHint('interest', 'intCap', 'ต้องมีเงินกู้จริงและสัญญากู้'), show: function () { return on('useInt'); } }); }
  function fRentCap(change) {
    return U.moneyField({
      label: 'ค่าเช่าตลาดสูงสุดที่ให้เช่าได้ ต่อเดือน', unit: 'บาท/เดือน', small: true, max: Infinity,
      get: function () { return S.rentCap / 12; }, set: function (v) { S.rentCap = v * 12; },
      hint: function () { return 'รวมทุกอย่างที่ให้บริษัทเช่าได้จริง เช่น รถ 36,000 บาทต่อเดือน · เท่ากับ ' + b(S.rentCap) + ' บาทต่อปี'; },
      show: function () { return on('useRent'); }, change: change
    });
  }
  function capOfLend() { S.intCap = S.lendAmt * S.lendRate; }
  function fLendAmt(change) {
    return U.moneyField({
      label: 'เงินที่กรรมการให้บริษัทกู้ได้', small: true, max: Infinity,
      get: function () { return S.lendAmt; }, set: function (v) { S.lendAmt = v; capOfLend(); },
      hint: 'เงินของกรรมการที่มีอยู่จริงและบริษัทต้องใช้จริง โอนผ่านบัญชีธนาคาร มีสัญญากู้',
      show: function () { return on('useInt'); }, change: change
    });
  }
  function fLendRate(change) {
    return U.moneyField({
      label: 'อัตราดอกเบี้ยที่บริษัทจ่าย', unit: '% ต่อปี', small: true, min: 0, max: 100,
      get: function () { return S.lendRate * 100; }, set: function (v) { S.lendRate = v / 100; capOfLend(); },
      fmt: function (v) { return (Math.round(v * 100) / 100).toString(); },
      hint: function () { return 'ไม่ควรสูงกว่าที่ธนาคารคิดกับบริษัท ส่วนที่สูงเกินอาจถูกตัดเป็นรายจ่ายต้องห้าม · ดอกเบี้ยสูงสุดที่เอาออกได้ ' + b(S.intCap) + ' บาทต่อปี'; },
      show: function () { return on('useInt'); }, change: change
    });
  }
  function fUse(key, label, hint, change) {
    return U.checkField({ label: label, hint: hint, get: function () { return on(key); }, set: function (v) { S[key] = v; }, change: change });
  }
  function fProf(change, withCap) {
    var items = [
      U.segField({
        label: 'วิชาชีพ', options: [{ v: 0.3, t: 'วิชาชีพอื่น หักเหมา 30%' }, { v: 0.6, t: 'ประกอบโรคศิลปะ 60%' }],
        get: function () { return S.profFlat; }, set: function (v) { S.profFlat = +v; }, change: change
      }),
      money('รายได้ของโปรเจกต์ที่เจ้าของทำงานวิชาชีพต่อปี', 'profRevenue', change, { hint: 'ค่างานที่บริษัทเก็บจากลูกค้า ของโปรเจกต์ที่เจ้าของเป็นผู้ทำหรือลงนามในฐานะผู้มีใบอนุญาต' }),
      U.pctField({
        label: 'จ่ายเป็นค่าวิชาชีพให้เจ้าของ', min: 0, max: 1, step: 0.05,
        get: function () { return S.profPct; }, set: function (v) { S.profPct = v; },
        valueText: function () { return U.pct(S.profPct) + ' = ' + b(fee()) + ' บาท'; },
        hint: 'บริษัทหักเป็นรายจ่าย และหักภาษี ณ ที่จ่าย 3% (ภ.ง.ด.3) เจ้าของหักค่าใช้จ่ายเหมาไม่มีเพดาน ต่างจากเงินเดือนที่หักได้ไม่เกิน 100,000 บาท',
        show: function () { return S.profRevenue > 0; }, change: change
      })
    ];
    if (withCap) items.push(U.pctField({
      label: 'ค่าวิชาชีพสูงสุดที่สมเหตุสมผล', min: 0, max: 1, step: 0.05,
      get: function () { return S.profCapPct; }, set: function (v) { S.profCapPct = v; },
      valueText: function () { return U.pct(S.profCapPct) + ' = ' + b(S.profRevenue * S.profCapPct) + ' บาท'; },
      hint: 'เพดานของทางค่าวิชาชีพและแบบผสม', show: function () { return S.profRevenue > 0; }, change: change
    }));
    return { group: 'ค่าวิชาชีพ 40(6) ที่บริษัทจ่ายเจ้าของ', items: items, show: function () { return on('useFee'); } };
  }
  function fIntMethod(change) {
    return U.segField({
      label: 'ภาษีดอกเบี้ย', options: [{ v: 'final', t: 'จบที่ 15%' }, { v: 'include', t: 'รวมคำนวณ' }],
      get: function () { return S.intMethod; }, set: function (v) { S.intMethod = v; }, change: change,
      show: function () { return on('useInt'); }
    });
  }

  // ---------- แท็บ 2: แผงกรอก ----------
  function buildPlanControls() {
    var fPayout = U.pctField({
      label: 'จ่ายเงินปันผล', min: 0, max: 1, step: 0.05,
      get: function () { return S.payout; }, set: function (v) { S.payout = v; },
      valueText: function () { return U.pct(S.payout) + ' ของกำไรหลังภาษี'; },
      hint: function () {
        return S.payout < 0.995 ? 'ส่วนที่ไม่จ่ายเก็บไว้ในบริษัท ยังไม่เสียภาษีเงินปันผล แต่ก็ยังไม่ถึงมือเจ้าของ' : 'จ่ายกำไรหลังภาษีออกทั้งหมด เสียภาษีเงินปันผลของทั้งก้อน';
      }, change: changePlan
    });
    var fLoan = U.checkField({
      label: 'ดึงเงินที่ไม่ได้ปันผลออกเป็นเงินกู้ยืมกรรมการ',
      get: function () { return S.dirLoan; }, set: function (v) { S.dirLoan = v; },
      hint: 'บริษัทให้เจ้าของกู้เงินส่วนที่เก็บไว้ทั้งก้อน ดอกเบี้ยคิดเฉพาะทางภาษี ไม่ต้องบันทึกบัญชีและไม่ต้องจ่ายจริง บริษัทเสียภาษีธุรกิจเฉพาะ 3.3% ของดอกเบี้ย และภาษีนิติบุคคลของดอกเบี้ยตามอัตราของบริษัท เงินกู้ต้องคืนบริษัท',
      show: function () { return S.payout < 0.995; }, change: changePlan
    });
    var fRate = U.moneyField({
      label: 'ดอกเบี้ยที่ใช้คิดภาษีต่อปี', unit: '% ต่อปี', small: true, min: 0, max: 100,
      get: function () { return S.loanRate * 100; }, set: function (v) { S.loanRate = v / 100; },
      fmt: function (v) { return (Math.round(v * 100) / 100).toString(); },
      hint: 'ดอกเบี้ยตามราคาตลาดที่สรรพากรใช้ประเมิน (มาตรา 65 ทวิ (4)) ค่าเริ่มต้น 1.5% สูงกว่าดอกเบี้ยเงินฝากประจำ ถ้าบริษัทมีเงินกู้ยืมที่เสียดอกเบี้ยอยู่ ต้องใช้อัตราสูงกว่าต้นทุนกู้ยืมนั้น',
      show: function () { return S.payout < 0.995 && S.dirLoan; }, change: changePlan
    });
    var fBonusA = money('ตั้งโบนัสค้างจ่ายปีนี้ (จ่ายปีหน้า)', 'bonusAccrue', changePlan, {
      show: function () { return on('useBonus'); },
      hint: 'บริษัทหักเป็นรายจ่ายปีนี้ เจ้าของเสียภาษีปีที่ได้รับเงินจริง (ปีหน้า) ต้องมีมติหรือหลักเกณฑ์ก่อนสิ้นรอบบัญชี จำนวนแน่นอน และจ่ายจริงภายหลัง โบนัสที่จัดสรรจากกำไรในฐานะผู้ถือหุ้นอาจหักเป็นรายจ่ายไม่ได้'
    });
    var fBonusP = money('โบนัสของปีก่อนที่ได้รับปีนี้', 'bonusPrior', changePlan, {
      hint: 'เป็นเงินได้ 40(1) ของเจ้าของปีนี้ บริษัทหักรายจ่ายไปแล้วปีก่อน ถ้าตั้งโบนัสเท่ากันทุกปี ให้ใส่ตัวเลขนี้ด้วย ไม่อย่างนั้นจะดูประหยัดกว่าความจริง'
    });
    var fDiv = U.segField({
      label: 'ภาษีเงินปันผล',
      options: [{ v: 'auto', t: 'เลือกที่ต่ำกว่า' }, { v: 'final', t: 'จบที่ 10%' }, { v: 'include', t: 'รวมคำนวณ' }],
      get: function () { return S.planDivMethod; }, set: function (v) { S.planDivMethod = v; },
      hint: 'รวมคำนวณได้เครดิตภาษีเงินปันผล แต่ต้องรวมเงินปันผลทุกบริษัทที่ได้รับ', change: changePlan
    });
    pnlPlan = U.panel($('o-controls'), 'บริษัทและเจ้าของ', [
      fProfit(changePlan),
      fSalary(changePlan, 'เงินเดือนเจ้าของ ต่อเดือน'),
      fPayout, fLoan, fRate,
      { group: 'ช่องทางที่ใช้ได้', items: [
        fUse('useBonus', 'โบนัสค้างจ่าย', null, changePlan),
        fUse('useFee', 'ค่าวิชาชีพ 40(6)', 'เจ้าของมีใบอนุญาตและทำงานวิชาชีพให้โปรเจกต์ของบริษัท', changePlan),
        fUse('useRent', 'ค่าเช่า', 'เจ้าของมีทรัพย์สินให้บริษัทเช่าจริง เช่น รถ อาคาร ที่ดิน', changePlan),
        fUse('useInt', 'ดอกเบี้ยเงินกู้กรรมการ', 'เจ้าของมีเงินให้บริษัทกู้จริง', changePlan)
      ] },
      { group: 'โบนัสค้างจ่าย', items: [fBonusA, fBonusP] },
      fProf(changePlan, false),
      { group: 'ค่าเช่าและดอกเบี้ยที่บริษัทจ่ายให้เจ้าของ', items: [fRent(changePlan), fRentCap(changePlan), fInt(changePlan), fLendAmt(changePlan), fLendRate(changePlan), fIntMethod(changePlan)], show: function () { return on('useRent') || on('useInt'); } },
      { group: 'บริษัท', items: [fSme(changePlan), money('ภาษีที่บริษัทถูกหัก ณ ที่จ่ายทั้งปี', 'whtCorp', changePlan, { hint: 'ตามหนังสือรับรองการหักภาษีที่ลูกค้าให้มา' }), fPnd51(changePlan), fRefCorp(changePlan), money('ขาดทุนสะสมยกมา', 'lossCarry', changePlan)] },
      { group: 'เจ้าของ', items: [money('ค่าลดหย่อนรวมของเจ้าของ', 'allowances', changePlan, { hint: 'ส่วนตัว 60,000 บาท บวกประกัน กองทุน บุตร และพ่อแม่' }), money('เงินเดือนจากที่อื่นต่อปี', 'otherSalary', changePlan), fDiv] },
      { details: 'ช่องทางอื่นและตั้งค่าเพิ่มเติม', items: [
        { group: 'เงินได้อื่นของเจ้าของ', items: [money('เงินได้อื่นต่อปี', 'otherIncome', changePlan, { hint: 'เช่น ค่าเช่าจากผู้อื่น งานเสริม' }), money('ค่าใช้จ่ายของเงินได้อื่น', 'otherIncomeExp', changePlan), money('ภาษีที่ถูกหัก ณ ที่จ่ายจากที่อื่น', 'otherWht', changePlan), fRefP(changePlan)] }
      ] }
    ], [h('button', { type: 'button', class: 'btn ghost', text: 'กลับเป็นค่าเริ่มต้น', onclick: function () { reset(); changePlan(); } })]);
  }

  // ---------- แท็บ 2: คำนวณ ----------
  function keyOf(q) { return JSON.stringify(q, function (k, v) { return k === 'salary' || k === 'extract' || k === 'dividend' ? undefined : v; }); }
  var bestMemo = { key: null }, curveMemo = { key: null };
  function bestOf(q) {
    var key = keyOf(q);
    if (bestMemo.key !== key) bestMemo = { key: key, val: T.bestPlan(q, 12000), base: T.planBase(q) };
    return bestMemo;
  }
  function curveOf(q, bestSalary, cpSalary) {
    var key = keyOf(q);
    if (curveMemo.key !== key) curveMemo = { key: key, val: T.planCurve(q, 160, cpSalary === null || cpSalary === undefined ? [bestSalary] : [bestSalary, cpSalary]) };
    return curveMemo.val;
  }
  /** แยกส่วนที่เกิดจากกำไรของบริษัท (ตัดภาษีของเงินได้อื่นที่เสียอยู่แล้วออก) */
  function attr(row, base) {
    var own = row.personalCost - base - row.dividendTax;
    return {
      total: row.totalTax - base, own: own, div: row.dividendTax, corp: row.corpCost,
      cash: row.cash - S.otherSalary - S.otherIncome + base, retained: row.retained,
      fee: row.fee || 0, loan: row.loan || 0, due: row.due || 0, deferred: row.deferredPit || 0, prior: row.bonusPrior || 0,
      loanTax: (row.loanSbt || 0) + (row.loanCit || 0)
    };
  }

  function renderPlan() {
    if (!ready) return;
    var R = room();
    fit();
    pnlPlan.sync();
    var q = planQ();
    var bm = bestOf(q), bst = bm.val, base = bm.base;
    var cur = T.ownerPlan(q, S.salary);
    var cp = T.creditPlan(q);
    var a = attr(cur, base), ab = attr(bst, base);
    planVerdict(cur, bst, a, ab, R, cp, base);
    split(a);
    planChart(q, cur, bst, base, R, cp);
    planSummary(cur, bst, a, ab, base, cp);
    planNotes(q, cur, a, R, cp);
    if (!$('o-table').hidden) planTable(q, base, R, cur, bst);
  }

  function planVerdict(cur, bst, a, ab, R, cp, base) {
    var host = $('o-verdict');
    if (R <= 0) {
      U.fill(host, [h('p', { class: 'v-main', text: 'ใส่กำไรของบริษัทก่อนจ่ายเจ้าของ เพื่อเริ่มวางแผน' })]);
      window.App.bar('plan', 'ใส่กำไรของบริษัทเพื่อเริ่มวางแผน');
      return;
    }
    var save = a.total - ab.total;
    var mainParts = ['ภาษีรวม ', b(a.total) + ' บาทต่อปี ', 'หรือ ', U.pct(S.profitBefore > 0 ? a.total / S.profitBefore : 0, 1) + ' ของกำไร'];
    var main = mainParts.join('');
    var sub = ['เงินถึงมือเจ้าของ ', h('b', { text: b(a.cash) }), ' บาท' +
      (a.loan > 0.5 ? ' (รวมเงินกู้จากบริษัท ' + b(a.loan) + ' ที่ต้องคืน)' : '') +
      (a.retained > 0.5 && a.loan < 0.5 ? ' · เก็บไว้ในบริษัท ' + b(a.retained) + ' บาท' : '') +
      (a.due > 0.5 ? ' · โบนัสค้างรับได้ปีหน้า ' + b(a.due) + ' บาทหลังภาษี' : '')];
    if (a.deferred > 0.5) sub.push(' · ภาษีรวมนี้นับภาษีโบนัสที่เลื่อนไปปีหน้า ' + b(a.deferred) + ' บาทแล้ว');
    var act;
    if (save > 50) {
      act = h('div', { class: 'v-act' }, [
        h('span', {}, ['ถ้าปรับเงินเดือนเป็น ', h('b', { text: b(bst.salary / 12) }), ' บาทต่อเดือน ภาษีรวมลดลง ', h('b', { text: b(save) }), ' บาทต่อปี']),
        h('button', { type: 'button', class: 'btn', text: 'ใช้เงินเดือนนี้', onclick: function () { want('salary', bst.salary); changePlan(); window.App.say('plan', 'ปรับเงินเดือนเป็น ' + b(bst.salary / 12) + ' บาทต่อเดือนแล้ว'); } })
      ]);
    } else {
      act = h('div', { class: 'v-act' }, [h('span', { class: 'tag good', text: 'จุดที่ภาษีรวมต่ำสุดแล้ว' }), h('span', { text: 'ปรับเงินเดือนไปทางไหนก็เสียภาษีรวมมากขึ้นหรือเท่าเดิม' })]);
    }
    var act2 = null;
    if (cp && cp.reached) {
      var ac = attr(cp.row, base), atCp = Math.abs(S.salary - cp.salary) < 6000, sameBest = Math.abs(cp.salary - bst.salary) < 6000;
      var txt = ['แผนใช้เครดิตพอดี: เงินเดือน ', h('b', { text: b(cp.salary / 12) }), ' บาทต่อเดือน บริษัทเหลือกำไร ' + b(cp.keep) + ' บาท เสียภาษีนิติเท่าเครดิต ' + b(cp.credit) + ' บาท' +
        (sameBest ? ' · ตรงกับจุดภาษีรวมต่ำสุด' : ' · ภาษีรวม ' + b(ac.total) + ' บาท' + (ac.total - ab.total > 0.5 ? ' มากกว่าจุดต่ำสุด ' + b(ac.total - ab.total) : ''))];
      act2 = h('div', { class: 'v-act' }, [
        h('span', {}, txt),
        atCp ? h('span', { class: 'tag good', text: 'ใช้แผนนี้อยู่' }) : h('button', { type: 'button', class: 'btn', text: 'ใช้แผนนี้', onclick: function () { want('salary', cp.salary); changePlan(); window.App.say('plan', 'ปรับเงินเดือนเป็น ' + b(cp.salary / 12) + ' บาทต่อเดือน ใช้เครดิตภาษีพอดี'); } })
      ]);
    }
    U.fill(host, [
      h('p', { class: 'v-ctx' }, ['เงินเดือนเจ้าของ ', h('b', { text: b(S.salary / 12) }), ' บาทต่อเดือน · จ่ายปันผล ' + U.pct(S.payout) + ' ของกำไรหลังภาษี']),
      h('p', { class: 'v-main' }, U.chunks(mainParts)),
      h('p', { class: 'v-sub' }, sub),
      act, act2
    ]);
    U.keepUnits(host);
    window.App.bar('plan', 'ภาษีรวม ' + b(a.total) + ' · ถึงมือ ' + b(a.cash));
    window.App.say('plan', main);
  }

  function split(a) {
    var own = a.own, corp = a.corp, credited = own < -0.5;
    if (credited) { corp = Math.max(0, corp + own); own = 0; }
    var parts = [
      { name: 'เงินถึงมือเจ้าของ', value: a.cash - a.loan - a.prior, color: COL.cash },
      { name: 'เงินให้เจ้าของกู้ (ถึงมือแต่ต้องคืน)', value: a.loan, color: COL.loan },
      { name: 'เงินที่เก็บไว้ในบริษัท', value: Math.max(0, a.retained - a.loan), color: COL.keep },
      { name: 'โบนัสค้างจ่าย ได้ปีหน้า (หลังภาษี)', value: a.due, color: COL.due },
      { name: 'ภาษีเงินได้บุคคลธรรมดาของเจ้าของ', value: own, color: COL.own },
      { name: 'ภาษีเงินปันผล 10%', value: a.div, color: COL.div },
      { name: credited ? 'ภาษีของบริษัท หลังเครดิตภาษีเงินปันผลที่เจ้าของได้คืน' : 'ภาษีของบริษัท', value: corp - a.loanTax, color: COL.co },
      { name: 'ภาษีจากดอกเบี้ยเงินกู้ยืมกรรมการ', value: a.loanTax, color: COL.oth }
    ];
    parts = parts.filter(function (p) { return p.value > 0.5 || ['เงินถึงมือเจ้าของ', 'เงินที่เก็บไว้ในบริษัท'].indexOf(p.name) >= 0; });
    var whole = S.profitBefore;
    var pos = parts.filter(function (p) { return p.value > 0.5; });
    var sum = pos.reduce(function (s0, p) { return s0 + p.value; }, 0);
    var bar = $('o-split');
    U.clear(bar);
    pos.forEach(function (p) {
      var blk = h('span', { class: 'blk', tabindex: '0', role: 'img', 'aria-label': p.name + ' ' + b(p.value) + ' บาท', style: { 'flex-grow': String(p.value), background: p.color } });
      U.bindTip(blk, function () {
        return U.tipBody(p.name, [{ color: p.color, name: 'จำนวน', value: b(p.value) + ' บาท' }], 'คิดเป็น ' + U.pct(whole > 0 ? p.value / whole : 0, 1) + ' ของกำไรก่อนจ่ายเจ้าของ');
      });
      bar.appendChild(blk);
    });
    if (!pos.length) bar.appendChild(h('span', { class: 'sbar-zero', text: 'ยังไม่มีกำไร' }));
    bar.setAttribute('aria-label', 'กำไรก่อนจ่ายเจ้าของ ' + b(whole) + ' บาท แบ่งเป็น ' + parts.map(function (p) { return p.name + ' ' + b(p.value); }).join(', '));
    U.fill($('o-split-legend'), parts.map(function (p) {
      var share = whole > 0 ? ' · ' + U.pct(p.value / whole, 1) : '';
      return h('li', {}, [h('span', { class: 'sw', style: { background: p.color } }), h('span', { text: p.name }), h('span', { class: 'lg-val', text: b(p.value) + share })]);
    }));
    void sum;
  }

  function planChart(q, cur, bst, base, R, cp) {
    var rows = curveOf(q, bst.salary, cp && cp.reached ? cp.salary : null).slice();
    var i = 0;
    while (i < rows.length && rows[i].salary < cur.salary) i++;
    if (!(rows[i] && Math.abs(rows[i].salary - cur.salary) < 1e-6)) rows.splice(i, 0, cur);
    var xmax = R / 12;
    function tot(r) { return r.totalTax - base; }
    function own(r) { return r.personalCost - base; }
    var maxY = 0, minY = 0;
    rows.forEach(function (r) { maxY = Math.max(maxY, tot(r), own(r), r.corpCost); minY = Math.min(minY, own(r)); });
    var yAx = U.niceRange(minY < 0 ? minY * 1.1 : 0, maxY * 1.04, 4);
    function ser(fn) { return rows.map(function (r) { return [r.salary / 12, fn(r)]; }); }
    var atBest = Math.abs(cur.salary - bst.salary) < 6000;
    var narrow = ($('o-chart').clientWidth || 600) < 560;
    chart.render({
      height: function (w) { return w < 560 ? 290 : 350; },
      x: { max: xmax, ticks: U.ticksWithin(xmax, narrow ? 4 : 5), fmt: U.axis, title: 'เงินเดือนเจ้าของ (บาทต่อเดือน)' },
      y: { min: yAx.min, max: yAx.max, ticks: yAx.ticks, fmt: U.axis, title: 'ภาษีต่อปี (บาท)' },
      series: [
        { name: 'ภาษีของบริษัท', color: COL.co, pts: ser(function (r) { return r.corpCost; }), endLabel: 'ภาษีบริษัท' },
        { name: 'ภาษีฝั่งเจ้าของ', color: COL.own, pts: ser(own), endLabel: 'ภาษีเจ้าของ' },
        { name: 'ภาษีรวม', color: COL.total, width: 2.75, pts: ser(tot), endLabel: 'ภาษีรวม' }
      ],
      labelRoom: 88,
      refs: cp && cp.reached && cp.salary > 0.5 && cp.salary < R - 0.5 ? [{ x: cp.salary / 12, label: 'ใช้เครดิตพอดี ' + U.axis(cp.salary / 12) }] : [],
      minPt: { x: bst.salary / 12, y: tot(bst), color: COL.total, label: atBest ? null : 'ต่ำสุดที่ ' + U.axis(bst.salary / 12) },
      marker: {
        x: S.salary / 12, pill: U.axis(S.salary / 12),
        valueText: 'เงินเดือน ' + b(S.salary / 12) + ' บาทต่อเดือน ภาษีรวม ' + b(tot(cur)) + ' บาท',
        dots: [{ y: cur.corpCost, color: COL.co }, { y: own(cur), color: COL.own }, { y: tot(cur), color: COL.total }]
      },
      snap: 1000, keyStep: 1000, bigStep: 10000,
      onSet: function (x) { want('salary', Math.min(x * 12, R)); changePlan(); },
      tooltip: function (x) {
        var r = T.ownerPlan(q, Math.min(x * 12, R)), aa = attr(r, base), side = aa.own + aa.div;
        var how = r.dividend > 0.5 ? (r.divMethodUsed === 'include' ? 'ปันผลรวมคำนวณ' : 'ปันผลจบที่ 10% = ' + b(aa.div)) : '';
        return {
          title: 'เงินเดือน ' + b(x) + ' บาทต่อเดือน',
          rows: [
            { color: COL.total, name: 'ภาษีรวม', value: b(aa.total) },
            { color: COL.co, name: 'ภาษีของบริษัท', value: b(aa.corp) },
            { color: COL.own, name: 'ภาษีฝั่งเจ้าของ' + (how ? ' (' + how + ')' : ''), value: b(side) }
          ],
          foot: 'ถึงมือเจ้าของ ' + b(aa.cash) + (aa.retained > 0.5 ? ' · เก็บในบริษัท ' + b(aa.retained) : ''),
          dots: [{ y: aa.corp, color: COL.co }, { y: side, color: COL.own }, { y: aa.total, color: COL.total }]
        };
      }
    });
    $('o-chart-sub').textContent = 'เงินเดือนสูงขึ้น ภาษีของบริษัทลดลง แต่ภาษีฝั่งเจ้าของเพิ่มขึ้น จุดต่ำสุดของเส้นภาษีรวมคือเงินเดือนที่เสียภาษีน้อยที่สุด ภาษีฝั่งเจ้าของรวมภาษีเงินได้และภาษีเงินปันผล' + (minY < 0 ? ' ค่าติดลบคือเครดิตภาษีเงินปันผลที่ได้คืน' : '') + (cp && cp.reached && cp.salary > 0.5 ? ' เส้นประ "ใช้เครดิตพอดี" คือเงินเดือนที่บริษัทเหลือกำไรพอให้ภาษีนิติเท่าเครดิตภาษี เงินเดือนสูงกว่านี้ภาษีบริษัทไม่ลดลงแล้ว' : '');
    U.fill($('o-chart-legend'), [
      ['ภาษีรวม', COL.total], ['ภาษีของบริษัท', COL.co], ['ภาษีฝั่งเจ้าของ', COL.own]
    ].map(function (x) { return h('li', {}, [h('span', { class: 'sw line', style: { background: x[1] } }), h('span', { text: x[0] })]); }));
  }

  function sgn(v) { return Math.abs(v) < 0.5 ? '0' : (v > 0 ? '+' : '−') + b(Math.abs(v)); }
  function tr(label, cells, cls) {
    return h('tr', { class: cls || null }, [h('th', { scope: 'row', text: label })].concat(cells.map(function (c) { return h('td', { class: 'n', text: c }); })));
  }
  function tbl(head, rows) {
    return h('table', {}, [
      h('thead', {}, h('tr', {}, head.map(function (t, i) { return h('th', { scope: 'col', class: i ? 'n' : null, text: t }); }))),
      h('tbody', {}, rows)
    ]);
  }

  function planSummary(cur, bst, a, ab, base, cp) {
    // คอลัมน์: แผนนี้ / จุดภาษีรวมต่ำสุด / ใช้เครดิตพอดี (ถ้าต่างจากจุดต่ำสุด) / ต่าง (จุดต่ำสุด − แผนนี้)
    var R = [cur, bst], A = [a, ab], head = ['', 'แผนนี้', 'จุดภาษีรวมต่ำสุด'];
    if (cp && cp.reached && Math.abs(cp.salary - bst.salary) >= 6000) { R.push(cp.row); A.push(attr(cp.row, base)); head.push('ใช้เครดิตพอดี'); }
    head.push('ต่าง');
    var rows = [];
    function any(fn) { return R.some(function (r, k) { return Math.abs(fn(r, A[k])) > 0.5; }); }
    function line(label, fn, cls) {
      var v = R.map(function (r, k) { return fn(r, A[k]); });
      rows.push(tr(label, v.map(b).concat([sgn(v[1] - v[0])]), cls));
    }
    line('เงินเดือนต่อเดือน', function (r) { return r.salary / 12; });
    line('เงินเดือนต่อปี', function (r) { return r.salary; });
    if (E('rent') + E('interest') > 0) line('ค่าเช่าและดอกเบี้ยที่บริษัทจ่ายเจ้าของ', function (r) { return r.rent + r.interest; });
    if (cur.fee > 0.5) line('ค่าวิชาชีพ 40(6) ที่บริษัทจ่ายเจ้าของ', function (r) { return r.fee; });
    line('กำไรสุทธิของบริษัท', function (r) { return r.taxable; });
    line('ภาษีเงินได้นิติบุคคล', function (r) { return r.cit; });
    if (any(function (r) { return r.whtForgoneCorp; })) line('เครดิตภาษีที่บริษัทไม่ได้ขอคืน (เสียเปล่า)', function (r) { return r.whtForgoneCorp; });
    line('เงินปันผลจ่าย', function (r) { return r.dividend; });
    line('ภาษีเงินปันผล 10%', function (r, t) { return t.div; });
    if (any(function (r) { return r.credit; })) line('เครดิตภาษีเงินปันผลที่ได้', function (r) { return r.credit; });
    if (E('bonusAccrue') > 0) line('โบนัสค้างจ่ายที่บริษัทหักปีนี้', function (r) { return r.bonusAccrue; });
    if (S.bonusPrior > 0) line('โบนัสของปีก่อนที่ได้รับปีนี้', function (r) { return r.bonusPrior; });
    var hasLoan = any(function (r, t) { return t.loan; }), hasDue = any(function (r, t) { return t.due; });
    if (hasLoan) line('ภาษีจากดอกเบี้ยเงินกู้ยืมกรรมการ (SBT + ภาษีนิติบุคคล)', function (r, t) { return t.loanTax; });
    line('ภาษีเงินได้บุคคลธรรมดาของเจ้าของ', function (r, t) { return t.own - t.deferred; });
    if (any(function (r, t) { return t.deferred; })) line('ภาษีบุคคลธรรมดาของโบนัสที่เลื่อนไปปีหน้า (ประมาณ)', function (r, t) { return t.deferred; });
    rows.push(tr('อัตราภาษีขั้นสูงสุดของเจ้าของ', R.map(function (r) { return U.pct(r.topRate); }).concat([''])));
    line('ภาษีรวม', function (r, t) { return t.total; }, 'total');
    line(hasLoan ? 'เงินถึงมือเจ้าของ (รวมเงินกู้จากบริษัท)' : 'เงินถึงมือเจ้าของ', function (r, t) { return t.cash; });
    if (hasLoan) line('หัก หนี้เงินกู้ยืมที่ต้องคืนบริษัท', function (r, t) { return -t.loan; });
    line(hasLoan ? 'เงินที่ยังอยู่ในบริษัท (รวมลูกหนี้กรรมการ)' : 'เงินที่เก็บไว้ในบริษัท', function (r, t) { return t.retained; });
    if (hasDue) line('โบนัสค้างรับ ได้ปีหน้า (หลังภาษี)', function (r, t) { return t.due; });
    line('รวมเงินของเจ้าของ', function (r, t) { return t.cash - t.loan + t.retained + t.due; }, 'sum');
    var kids = [tbl(head, rows)];
    if (base > 0.5) kids.push(h('p', { class: 'sub', style: { 'margin-top': '8px' }, text: 'ตัวเลขข้างบนไม่รวมภาษีของเงินได้อื่นที่เจ้าของเสียอยู่แล้ว ' + b(base) + ' บาทต่อปี' }));
    U.fill($('o-summary'), kids);
  }

  function corpMarginal(row) {
    if (!S.refundCorp && row.cit < S.whtCorp + S.pnd51 - 0.5) return 0;
    if (!S.sme) return 0.2;
    return row.taxable <= 300000 ? 0 : (row.taxable <= 3000000 ? 0.15 : 0.2);
  }

  function planNotes(q, cur, a, R, cp) {
    var out = [];
    if (R <= 0) { U.fill($('o-notes'), h('li', { text: 'ใส่กำไรของบริษัทก่อนจ่ายเจ้าของ เพื่อดูข้อสังเกต' })); return; }
    if (cur.salary + 12000 <= R) {
      var up = T.ownerPlan(q, cur.salary + 12000), dT = up.totalTax - cur.totalTax;
      var c = corpMarginal(cur), divRate = c + (1 - c) * S.divWht;
      out.push('ขึ้นเงินเดือนอีก 1,000 บาทต่อเดือน ภาษีรวม' + (dT > 0.5 ? 'เพิ่มขึ้น ' + b(dT) + ' บาทต่อปี' : (dT < -0.5 ? 'ลดลง ' + b(-dT) + ' บาทต่อปี' : 'เท่าเดิม')) +
        ' · เงินเดือนบาทถัดไปเสียภาษีเจ้าของขั้นสูงสุด ' + U.pct(cur.topRate) + ' ส่วนกำไรที่จ่ายเป็นปันผลเสียภาษีบริษัท ' + U.pct(c) + ' แล้วหักอีก 10% รวม ' + U.pct(divRate, 1));
    }
    if (cp) {
      out.push('เครดิตภาษีของบริษัท ' + b(cp.credit) + ' บาท (ถูกหัก ณ ที่จ่าย ' + b(S.whtCorp) + (S.pnd51 > 0 ? ' + ภ.ง.ด.51 ' + b(S.pnd51) : '') + ') ถ้ากำไรสุทธิต่ำกว่า ' + b(cp.keep) + ' บาท ภาษีจริงจะน้อยกว่าเครดิต ส่วนเกินเสียเปล่าเพราะไม่ขอคืน' +
        (cur.whtForgoneCorp > 0.5 ? ' แผนนี้เสียเปล่า ' + b(cur.whtForgoneCorp) + ' บาท' : ''));
      out.push(cp.reached
        ? 'แผนใช้เครดิตพอดี: เงินเดือน ' + b(cp.salary / 12) + ' บาทต่อเดือน บริษัทเหลือกำไรสุทธิ ' + b(cp.keep) + ' บาท เสียภาษีนิติบุคคลเท่าเครดิตพอดี ไม่ต้องขอคืนภาษี จึงไม่ถูกเรียกตรวจจากการขอคืน'
        : 'กำไรของบริษัทต่ำกว่า ' + b(cp.keep) + ' บาท แม้ไม่จ่ายเงินเดือนเลย ภาษีนิติบุคคลก็ยังน้อยกว่าเครดิต ส่วนที่เหลือต้องขอคืนหรือเสียเปล่า');
    }
    if (cur.dividend > 0.5 && S.planDivMethod === 'auto') {
      out.push(cur.divMethodUsed === 'include'
        ? 'เงินปันผล ' + b(cur.dividend) + ' บาท เลือกรวมคำนวณ ได้เครดิตภาษี ' + b(cur.credit) + ' บาท เพราะเสียน้อยกว่าแบบจบที่ 10%'
        : 'เงินปันผล ' + b(cur.dividend) + ' บาท เลือกแบบจบที่ 10% เพราะเสียน้อยกว่ารวมคำนวณ');
    }
    if (a.loan > 0.5) {
      out.push('ให้เจ้าของกู้ ' + b(a.loan) + ' บาท คิดดอกเบี้ยทางภาษี ' + rateText(S.loanRate) + ' ต่อปี = ' + b(cur.loanInterest) + ' บาท บริษัทเสียภาษีธุรกิจเฉพาะ ' + b(cur.loanSbt) + ' บาท และภาษีนิติบุคคลเพิ่ม ' + b(cur.loanCit) + ' บาท รวม ' + b(a.loanTax) + ' บาทต่อปีตราบที่ยังกู้อยู่ ถ้าจ่ายเป็นเงินปันผลแทนเสียภาษี 10% ครั้งเดียวประมาณ ' + b(a.loan * S.divWht) + ' บาท');
      out.push('ดอกเบี้ยไม่ต้องบันทึกบัญชีและไม่ต้องจ่ายจริง แต่ต้องบวกดอกเบี้ยตามราคาตลาดเป็นรายได้ใน ภ.ง.ด.50 และยื่น ภ.ธ.40 (มาตรา 65 ทวิ (4)) ยอดเงินกู้ยืมกรรมการแสดงเป็นลูกหนี้ในงบการเงิน');
    }
    if (cur.fee > 0.5) out.push(profNote());
    if (E('bonusAccrue') > 0) {
      out.push('โบนัสค้างจ่าย ' + b(E('bonusAccrue')) + ' บาท บริษัทหักรายจ่ายปีนี้ เจ้าของเสียภาษีปีหน้าประมาณ ' + b(cur.deferredPit) + ' บาท (ประมาณจากเงินได้ปีนี้) ถ้าตั้งเท่ากันทุกปี ประโยชน์จริงคือเลื่อนภาษีหนึ่งปี และเกลี่ยเงินได้ในปีที่กำไรสูงผิดปกติ');
      out.push('โบนัสค้างจ่ายหักเป็นรายจ่ายได้เมื่อ ณ วันสิ้นรอบบัญชีมีหน้าที่ต้องจ่ายและจำนวนแน่นอน (มีมติหรือหลักเกณฑ์) และจ่ายจริงภายหลัง พร้อมหักภาษี ณ ที่จ่ายตอนจ่าย โบนัสที่จัดสรรจากกำไรในฐานะผู้ถือหุ้นอาจหักไม่ได้');
    }
    if (a.retained > 0.5 && a.loan < 0.5) out.push('เงินที่เก็บไว้ในบริษัท ' + b(a.retained) + ' บาท ยังไม่ได้เสียภาษีเงินปันผล ถ้าจ่ายภายหลังจะเสียอีกประมาณ ' + b(a.retained * S.divWht) + ' บาท');
    if (E('rent') > E('rentCap')) out.push('ค่าเช่า ' + b(S.rent) + ' บาท เกินค่าเช่าตลาดที่กรอกไว้ ' + b(S.rentCap) + ' บาท ส่วนที่เกินอาจถูกตัดเป็นรายจ่ายต้องห้าม');
    if (E('interest') > E('intCap')) out.push('ดอกเบี้ย ' + b(S.interest) + ' บาท เกินยอดเงินกู้ ' + b(S.lendAmt) + ' บาท คูณอัตราดอกเบี้ย ' + rateText(S.lendRate) + ' = ' + b(S.intCap) + ' บาท');
    out.push('เงินเดือนกรรมการต้องสมควรกับหน้าที่งาน มีมติหรือสัญญาจ้าง และหักภาษี ณ ที่จ่ายนำส่ง ภ.ง.ด.1 ทุกเดือน');
    U.fill($('o-notes'), out.map(function (t) { return h('li', {}, U.phrase(t)); }));
  }

  function profNote() {
    return 'ค่าวิชาชีพ 40(6) จะไม่ถูกจัดเป็นเงินเดือนเมื่อ เจ้าของมีใบอนุญาตและทำงานวิชาชีพนั้นจริง มีสัญญาจ้างวิชาชีพแยกรายโปรเจกต์ ไม่ใช่หน้าที่ประจำในฐานะกรรมการ คิดเป็น % ของค่างานที่สมเหตุสมผล และมีหลักฐานงาน เช่น รายงานหรือแบบที่ลงนาม ถ้าถูกจัดเป็น 40(1) จะเสียสิทธิ์หักค่าใช้จ่ายเหมา';
  }

  function planTable(q, base, R, cur, bst) {
    var mx = R / 12;
    var st = Math.max(1000, U.roundTo(niceStep(mx, 20), 1000));
    var xs = [];
    for (var m = 0; m <= mx + 1e-6; m += st) xs.push(m * 12);
    xs.push(cur.salary, bst.salary, R);
    xs = xs.filter(function (x, i) { return xs.indexOf(x) === i; }).sort(function (a, c) { return a - c; });
    var rows = xs.map(function (x) {
      var r = T.ownerPlan(q, x), a = attr(r, base);
      var tag = x === cur.salary ? ' (ตอนนี้)' : (x === bst.salary ? ' (ต่ำสุด)' : '');
      return h('tr', { class: x === cur.salary ? 'here' : null }, [
        h('th', { scope: 'row', class: 'n', text: b(x / 12) + tag }),
        h('td', { class: 'n', text: b(a.corp) }), h('td', { class: 'n', text: b(r.dividend) }), h('td', { class: 'n', text: b(a.div) }),
        h('td', { class: 'n', text: b(a.own) }), h('td', { class: x === bst.salary ? 'n best' : 'n', text: b(a.total) }),
        h('td', { class: 'n', text: b(a.cash) }), h('td', { class: 'n', text: b(a.retained) })
      ]);
    });
    U.fill($('o-table'), tbl(['เงินเดือนต่อเดือน', 'ภาษีบริษัท', 'เงินปันผล', 'ภาษีปันผล', 'ภาษีเจ้าของ', 'ภาษีรวม', 'ถึงมือเจ้าของ', 'เก็บในบริษัท'], rows));
  }
  function niceStep(span, count) {
    if (!(span > 0)) return 1000;
    var raw = span / count, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }

  // ---------- แท็บ 3: เอาเงินก้อนออกทางไหน ----------
  var NAME = { mix: 'แบบผสมที่ดีที่สุด', credit: 'เหลือกำไรพอใช้เครดิตภาษีหมด', fee: 'ค่าวิชาชีพ 40(6)', salary: 'เงินเดือน / โบนัส', bonusAcc: 'โบนัสค้างจ่าย (ได้ปีหน้า)', rent: 'ค่าเช่า', interest: 'ดอกเบี้ยเงินกู้กรรมการ', divFinal: 'เงินปันผล แบบจบที่ 10%', divCredit: 'เงินปันผล แบบรวมคำนวณ' };
  var COND = {
    fee: 'หักค่าใช้จ่ายเหมาโดยไม่มีเพดาน ต้องมีใบอนุญาต สัญญาจ้างวิชาชีพแยกรายโปรเจกต์ และไม่ใช่หน้าที่ประจำของกรรมการ',
    credit: 'เอาออกเป็นรายจ่ายกรรมการได้จนกำไรของบริษัทเหลือพอให้ภาษีนิติบุคคลเท่าเครดิตภาษี (ถูกหัก ณ ที่จ่าย และ ภ.ง.ด.51) ส่วนที่เหลือจ่ายเป็นเงินปันผล บริษัทไม่ต้องขอคืนภาษีและเครดิตไม่เสียเปล่า',
    mix: 'ใช้ค่าเช่า ดอกเบี้ย และค่าวิชาชีพได้ไม่เกินเพดานที่กรอก ส่วนเงินเดือนตั้งเป็นโบนัสค้างจ่ายแทนได้ ภาษีรวมเท่ากันแต่ภาษีบุคคลธรรมดาเลื่อนไปปีหน้า',
    salary: 'ต้องสมควรกับหน้าที่งาน มีมติหรือสัญญาจ้าง และหักภาษีนำส่ง ภ.ง.ด.1',
    bonusAcc: 'บริษัทหักรายจ่ายปีนี้ เงินและภาษีบุคคลธรรมดาเลื่อนไปปีหน้า (ภาษีประมาณจากเงินได้ปีนี้) ต้องมีมติหรือหลักเกณฑ์ก่อนสิ้นรอบบัญชี จำนวนแน่นอน และจ่ายจริงภายหลัง',
    rent: 'ต้องมีสัญญาเช่า บริษัทใช้พื้นที่จริง และราคาไม่เกินราคาตลาด',
    interest: 'ต้องมีเงินกู้จริงและสัญญากู้ ดอกเบี้ยเอาออกได้ไม่เกินยอดเงินกู้คูณอัตราดอกเบี้ย',
    divFinal: 'ต้องมีกำไรสะสม กันสำรองตามกฎหมาย และมีมติจ่ายปันผล',
    divCredit: 'เลือกรวมคำนวณแล้วต้องรวมเงินปันผลทุกบริษัท และเครดิตได้เฉพาะกำไรที่บริษัทเสียภาษีจริง'
  };
  var SHORT = { mix: 'แบบผสม', credit: 'ใช้เครดิตพอดี', fee: 'ค่าวิชาชีพ', salary: 'เงินเดือน', bonusAcc: 'โบนัสค้างจ่าย', rent: 'ค่าเช่า', interest: 'ดอกเบี้ย', divFinal: 'ปันผล จบ 10%', divCredit: 'ปันผล รวมคำนวณ' };
  var OVER = { rent: 'เกินค่าเช่าตลาดที่กรอกไว้ ', interest: 'เกินยอดเงินกู้คูณอัตราดอกเบี้ยที่กรอกไว้ ', fee: 'เกินค่าวิชาชีพสูงสุดที่กรอกไว้ ' };

  function buildChunkControls() {
    var fExtract = U.moneyField({
      label: 'เงินก้อนที่จะเอาออกเพิ่ม', max: Infinity,
      get: function () { return W.extract; }, set: function (v) { want('extract', v); fit(); },
      slider: { max: function () { return chunkRoom(); }, curve: 1, round: function (v) { return U.roundTo(v, 10000); } },
      hint: function () {
        return (W.extract - S.extract > 0.5 ? 'กำไรที่เหลือเอาออกได้ไม่ถึง ตอนนี้คิดที่ ' + b(S.extract) + ' บาท · ' : '') + 'วัดที่กำไรก่อนภาษีของบริษัท เทียบกับตอนนี้ที่เงินก้อนนี้ยังค้างอยู่ในบริษัท';
      }, change: changeChunk
    });
    var fExDiv = U.segField({
      label: 'ภาษีเงินปันผลที่รับอยู่แล้ว', options: [{ v: 'final', t: 'จบที่ 10%' }, { v: 'include', t: 'รวมคำนวณ' }],
      get: function () { return S.divMethod; }, set: function (v) { S.divMethod = v; }, change: changeChunk
    });
    pnlChunk = U.panel($('k-controls'), 'บริษัทและกรรมการ', [
      fExtract,
      { group: 'ช่องทางที่เอาออกได้', items: [
        fUse('useSalary', 'เพิ่มเงินเดือน / โบนัส', null, changeChunk),
        fUse('useBonus', 'โบนัสค้างจ่าย (ได้ปีหน้า)', null, changeChunk),
        fUse('useFee', 'ค่าวิชาชีพ 40(6)', 'เจ้าของมีใบอนุญาตและทำงานวิชาชีพให้โปรเจกต์ของบริษัท', changeChunk),
        fUse('useRent', 'ค่าเช่า', 'เจ้าของมีทรัพย์สินให้บริษัทเช่าจริง เช่น รถ อาคาร ที่ดิน', changeChunk),
        fRentCap(changeChunk),
        fUse('useInt', 'ดอกเบี้ยเงินกู้กรรมการ', 'กรรมการมีเงินให้บริษัทกู้จริง ถ้าไม่มีเงินให้กู้ ให้ติ๊กออก', changeChunk),
        fLendAmt(changeChunk), fLendRate(changeChunk),
        fUse('useDiv', 'เงินปันผล', null, changeChunk)
      ] },
      fProfit(changeChunk),
      fSalary(changeChunk, 'เงินเดือนที่กรรมการรับอยู่ ต่อเดือน'),
      { group: 'บริษัท', items: [fSme(changeChunk), money('ภาษีที่บริษัทถูกหัก ณ ที่จ่ายทั้งปี', 'whtCorp', changeChunk), fPnd51(changeChunk), fRefCorp(changeChunk), money('ขาดทุนสะสมยกมา', 'lossCarry', changeChunk)] },
      { group: 'กรรมการ', items: [money('ค่าลดหย่อนรวมของกรรมการ', 'allowances', changeChunk), money('เงินเดือนจากที่อื่นต่อปี', 'otherSalary', changeChunk), money('เงินได้อื่นต่อปี', 'otherIncome', changeChunk), money('ค่าใช้จ่ายของเงินได้อื่น', 'otherIncomeExp', changeChunk), money('ภาษีที่ถูกหัก ณ ที่จ่ายจากที่อื่น', 'otherWht', changeChunk), fRefP(changeChunk)] },
      fProf(changeChunk, true),
      { details: 'ที่รับอยู่แล้ว และวิธีเสียภาษี', items: [
        { group: 'ที่บริษัทจ่ายให้อยู่แล้ว', items: [fRent(changeChunk), fInt(changeChunk), money('เงินปันผลที่รับอยู่แล้วต่อปี', 'dividend', changeChunk),
          money('โบนัสค้างจ่ายที่ตั้งไว้แล้วปีนี้', 'bonusAccrue', changeChunk, { hint: 'บริษัทหักรายจ่ายปีนี้ จ่ายจริงปีหน้า', show: function () { return on('useBonus'); } }),
          money('โบนัสของปีก่อนที่ได้รับปีนี้', 'bonusPrior', changeChunk, { hint: 'เป็นเงินได้ 40(1) ของกรรมการปีนี้' })] },
        { group: 'วิธีเสียภาษี', items: [fIntMethod(changeChunk), fExDiv] }
      ] }
    ], [h('button', { type: 'button', class: 'btn ghost', text: 'กลับเป็นค่าเริ่มต้น', onclick: function () { reset(); changeChunk(); } })]);
  }

  /** แยกภาษีของเงินก้อนนี้ตามประเภท */
  function decompose(m, cur, X) {
    var r = m.r;
    var dInc = (r.salary + r.rent + r.interest + r.dividend + r.bonusAccrue + r.fee) - (cur.salary + cur.rent + cur.interest + cur.dividend + cur.bonusAccrue + cur.fee);
    var p = {
      corp: X - dInc,
      fin: r.finalWht - cur.finalWht,
      oth: (r.sbtStamp - cur.sbtStamp) + (r.whtForgone - cur.whtForgone),
      pit: (r.pit - r.credit + r.deferredPit) - (cur.pit - cur.credit + cur.deferredPit)
    };
    ['oth', 'fin', 'pit'].forEach(function (k) { if (p[k] < 0) { p.corp += p[k]; p[k] = 0; } });
    if (p.corp < 0) p.corp = 0;
    return p;
  }

  function renderChunk() {
    if (!ready) return;
    fit();
    pnlChunk.sync();
    var x = T.extractCompare(S);
    chunkVerdict(x);
    rank(x);
    keys(x);
    chunkTable(x);
    decide(x);
  }

  function chunkVerdict(x) {
    var X = x.params.extract, host = $('k-verdict');
    if (!(X > 0)) {
      var msg = chunkRoom() > 0 ? 'ใส่จำนวนเงินที่จะเอาออกจากบริษัท' : 'บริษัทไม่มีกำไรเหลือให้เอาออก ลองเพิ่มกำไรหรือลดเงินเดือนที่รับอยู่';
      U.fill(host, [h('p', { class: 'v-main', text: msg })]);
      window.App.bar('chunk', msg);
      return;
    }
    if (x.methods.length === 1) {
      U.fill(host, [h('p', { class: 'v-main', text: 'ติ๊กเลือกช่องทางที่เอาออกได้อย่างน้อยหนึ่งทาง' })]);
      window.App.bar('chunk', 'ยังไม่ได้เลือกช่องทาง');
      return;
    }
    var best = x.best;
    var better = x.methods.filter(function (m) { return !m.feasible && m.gain > best.gain; });
    var main = 'เอาออกเป็น' + NAME[best.id] + ' ถึงมือมากที่สุด ' + b(best.gain) + ' บาท';
    var sub = ['เสียภาษีทั้งระบบ ', h('b', { text: b(best.taxOnChunk) }), ' บาท หรือ ' + U.pct(best.rate, 1) + ' ของเงินก้อนนี้'];
    if (better.length) sub.push(' · ' + better.map(function (m) { return NAME[m.id]; }).join(' และ ') + ' ได้มากกว่า แต่เกินเพดานที่กรอก');
    U.fill(host, [
      h('p', { class: 'v-ctx' }, ['เอาเงินออกเพิ่ม ', h('b', { text: b(X) }), ' บาท จากกำไร ' + b(S.profitBefore) + ' บาท · เงินเดือนที่รับอยู่ ' + b(S.salary / 12) + ' บาทต่อเดือน']),
      h('p', { class: 'v-main' }, U.chunks(['เอาออกเป็น', NAME[best.id] + ' ', 'ถึงมือมากที่สุด ', b(best.gain) + ' บาท'])),
      h('p', { class: 'v-sub' }, sub)
    ]);
    U.keepUnits(host);
    window.App.bar('chunk', NAME[best.id] + ' ถึงมือ ' + b(best.gain));
    window.App.say('chunk', main);
  }

  function rank(x) {
    var X = x.params.extract, cur = x.current;
    var cats = [
      { id: 'gain', name: 'ถึงมือกรรมการ', color: COL.cash },
      { id: 'corp', name: 'ภาษีของบริษัท', color: COL.co },
      { id: 'fin', name: 'ภาษีหัก ณ ที่จ่ายแบบจบ', color: COL.div },
      { id: 'pit', name: 'ภาษีเงินได้บุคคลธรรมดา', color: COL.own },
      { id: 'oth', name: 'ภาษีธุรกิจเฉพาะ อากร และภาษีที่ไม่ได้ขอคืน', color: COL.oth }
    ];
    if (!(X > 0)) { U.clear($('k-rank')); U.clear($('k-legend')); return; }
    var list = x.methods.slice().sort(function (a, c) { return a.rank - c.rank; });
    var parts = list.map(function (m) { var p = decompose(m, cur, X); p.gain = Math.max(0, m.gain); return p; });
    var whole = Math.max.apply(null, parts.map(function (p) { return p.gain + p.corp + p.fin + p.pit + p.oth; }).concat([X]));
    var used = {};
    U.fill($('k-rank'), list.map(function (m, i) {
      var p = parts[i];
      var track = h('div', { class: 'rank-track', role: 'group', 'aria-label': NAME[m.id] });
      cats.forEach(function (c) {
        var v = p[c.id];
        if (!(v > 0.5)) return;
        used[c.id] = true;
        var seg = h('span', {
          class: 'rk-seg', tabindex: '0', role: 'img', 'aria-label': c.name + ' ' + b(v) + ' บาท',
          style: { 'flex-grow': String(v), background: c.color }
        });
        U.bindTip(seg, function () { return U.tipBody(NAME[m.id], [{ color: c.color, name: c.name, value: b(v) }], 'คิดเป็น ' + U.pct(v / X, 1) + ' ของเงินก้อนนี้'); });
        track.appendChild(seg);
      });
      var rest = whole - (p.gain + p.corp + p.fin + p.pit + p.oth);
      if (rest > 0.5) track.appendChild(h('span', { class: 'rk-rest', style: { 'flex-grow': String(rest) } }));
      var tags = [h('span', { class: 'rank-no', text: 'อันดับ ' + m.rank })];
      if (m === x.best) tags.push(h('span', { class: 'tag good', text: 'ดีที่สุดในเพดาน' }));
      if (!m.feasible) tags.push(h('span', { class: 'tag risk', text: 'เกินเพดาน' }));
      if (m.id === 'credit' && m.sameAsMix) tags.push(h('span', { class: 'tag', text: 'เท่ากับแบบผสม' }));
      return h('div', { class: 'rank-row' + (m.feasible ? '' : ' off') }, [
        h('div', { class: 'rank-top' }, [h('span', { class: 'rank-name', text: NAME[m.id] })].concat(tags)),
        h('div', { class: 'rank-line' }, [track, h('div', { class: 'rank-val' }, [
          h('span', {}, [m.id === 'bonusAcc' ? 'ถึงมือปีหน้า ' : 'ถึงมือ ', h('b', { text: b(m.gain) })]),
          h('span', { class: 'rank-tax', text: 'ภาษี ' + b(m.taxOnChunk) + ' (' + U.pct(m.rate, 1) + ')' })
        ])]),
        m.parts ? mixParts(m) : null,
        h('p', { class: 'rank-note', text: (m.id === 'bonusAcc' && m.r.deferredPit - cur.deferredPit > 0.5
          ? 'ภาษีปีนี้ ' + b(m.taxOnChunk - (m.r.deferredPit - cur.deferredPit)) + ' บาท เลื่อนไปปีหน้า ' + b(m.r.deferredPit - cur.deferredPit) + ' บาท · ' : '') +
          (m.feasible ? '' : (OVER[m.id] || 'เกินเพดาน ') + b(m.over) + ' บาท · ') + (m.id === 'credit' ? creditNote(m, x) : '') + COND[m.id] })
      ]);
    }));
    U.fill($('k-legend'), cats.filter(function (c) { return used[c.id]; }).map(function (c) {
      return h('li', {}, [h('span', { class: 'sw', style: { background: c.color } }), h('span', { text: c.name })]);
    }));
  }

  function creditNote(m, x) {
    var t = 'เครดิตภาษี ' + b(x.creditCorp) + ' บาท ใช้หมดเมื่อกำไรสุทธิเหลือ ' + b(x.keepProfit) + ' บาท · ';
    if (x.roomBeforeKeep <= 0.5) return t + 'ตอนนี้กำไรต่ำกว่าจุดนั้นแล้ว จึงเอาออกเป็นเงินปันผลทั้งก้อน · ';
    if (x.roomBeforeKeep >= x.params.extract - 0.5) return t + 'เงินก้อนนี้เอาออกเป็นรายจ่ายกรรมการได้ทั้งก้อน กำไรยังไม่ต่ำกว่าจุดนั้น เอาออกได้อีก ' + b(x.roomBeforeKeep - x.params.extract) + ' บาทก่อนเครดิตจะเสียเปล่า · ';
    if (m.sameAsMix) return t + 'แบบผสมที่ดีที่สุดก็หยุดรายจ่ายกรรมการที่จุดนี้ ส่วนที่เหลือจ่ายเป็นเงินปันผล · ';
    var mx = x.methods[0];
    return t + 'ถึงมือน้อยกว่าแบบผสม ' + b(mx.gain - m.gain) + ' บาท เพราะแบบผสมยอมเสียเครดิต ' + b(mx.r.whtForgoneCorp) + ' บาท เพื่อเอาออกเป็นรายจ่ายกรรมการที่ภาษีต่ำกว่าเงินปันผล · ';
  }

  /** ส่วนผสมของแบบผสม: เอาออกทางไหนเท่าไร */
  function mixParts(m) {
    var p = m.parts, items = [];
    if (p.salary > 0.5) items.push(['เงินเดือนเพิ่ม', b(p.salary) + ' (' + b(p.salary / 12) + ' ต่อเดือน)']);
    if (p.fee > 0.5) items.push(['ค่าวิชาชีพ', b(p.fee)]);
    if (p.interest > 0.5) items.push(['ดอกเบี้ย', b(p.interest)]);
    if (p.rent > 0.5) items.push(['ค่าเช่า', b(p.rent)]);
    if (p.dividend > 0.5) items.push(['เงินปันผล' + (p.divMethod === 'include' ? ' แบบรวมคำนวณ' : ' แบบจบที่ 10%'), b(p.dividend) + ' (หลังภาษีนิติบุคคล)']);
    return h('ul', { class: 'mix-parts' }, items.map(function (it) {
      return h('li', {}, [h('span', { text: it[0] }), ' ', h('b', { text: it[1] })]);
    }));
  }

  function keys(x) {
    var kids = [];
    function kv(label, val, note) {
      kids.push(h('dt', { text: label }), h('dd', { text: val }));
      if (note) kids.push(h('p', { class: 'kv-note', text: note }));
    }
    kv('อัตราภาษีขั้นสูงสุดของกรรมการตอนนี้', U.pct(x.topRate));
    kv('ภาษีนิติบุคคลที่ประหยัดได้ ถ้าเงินก้อนนี้เป็นรายจ่ายของบริษัท', U.pct(x.corpSavedRate, 1));
    if (x.creditCorp > 0) {
      kv('เครดิตภาษีของบริษัทที่ไม่ขอคืน (ถูกหัก ณ ที่จ่าย + ภ.ง.ด.51)', b(x.creditCorp) + ' บาท');
      kv('กำไรที่ควรเหลือในบริษัทให้ใช้เครดิตหมด', b(x.keepProfit) + ' บาท',
        'ต่ำกว่าจุดนี้ ภาษีนิติบุคคลจะน้อยกว่าเครดิต ส่วนที่เกินเสียเปล่าเพราะไม่ขอคืน รายจ่ายกรรมการที่เพิ่มจึงไม่ลดภาษีนิติบุคคล');
      kv('รายจ่ายกรรมการที่เพิ่มได้ก่อนถึงจุดนั้น', b(x.roomBeforeKeep) + ' บาท',
        x.roomBeforeKeep < 0 ? 'ติดลบแปลว่ากำไรต่ำกว่าจุดนั้นแล้ว ควรเอาออกทางเงินปันผล หรือขอคืนภาษี' : null);
    }
    U.fill($('k-keys'), kids);
  }

  function chunkTable(x) {
    var cols = [x.current].concat(x.methods.map(function (m) { return m.r; }));
    function row(label, fn, cls) { return tr(label, cols.map(function (c) { return b(fn(c)); }), cls); }
    function sec(t) { return h('tr', { class: 'sec' }, h('th', { colspan: String(cols.length + 1), scope: 'colgroup', text: t })); }
    var ms = x.methods;
    var rows = [
      sec('ระดับบริษัท'),
      row('ค่าวิชาชีพ 40(6) ที่จ่ายกรรมการ', function (c) { return c.fee; }),
      row('กำไรก่อนภาษี', function (c) { return c.profit; }),
      row('กำไรสุทธิทางภาษี', function (c) { return c.taxable; }),
      row('ภาษีเงินได้นิติบุคคล', function (c) { return c.cit; }),
      row('ภาษีถูกหักที่ไม่ได้ขอคืน', function (c) { return c.whtForgoneCorp; }),
      row('กำไรหลังภาษี', function (c) { return c.afterTax; }),
      row('เงินปันผลจ่าย', function (c) { return c.dividend; }),
      row('กำไรที่เหลือในบริษัท', function (c) { return c.retained; }),
      sec('ระดับกรรมการ'),
      row('เงินได้สุทธิ', function (c) { return c.net; }),
      row('ภาษีเงินได้บุคคลธรรมดา', function (c) { return c.pit; }),
      row('หัก เครดิตภาษีเงินปันผล', function (c) { return c.credit; }),
      row('ภาษีหัก ณ ที่จ่ายที่จบแล้ว', function (c) { return c.finalWht; }),
      row('ภาษีธุรกิจเฉพาะ อากร ภาษีที่ดิน', function (c) { return c.sbtStamp; }),
      row('ภาษีที่ไม่ได้ขอคืน', function (c) { return c.whtForgone; }),
      row('ภาษีบุคคลธรรมดาของโบนัสที่เลื่อนไปปีหน้า', function (c) { return c.deferredPit; }),
      row('ต้นทุนภาษีของกรรมการ', function (c) { return c.personalCost; }, 'sum'),
      sec('สรุป'),
      row('ภาษีรวมทั้งระบบ', function (c) { return c.totalTax; }, 'total'),
      row('เงินถึงมือกรรมการปีนี้', function (c) { return c.cash; }),
      row('โบนัสค้างรับ ได้ปีหน้า (หลังภาษี)', function (c) { return c.due; }),
      row('รวมเงินถึงมือ โบนัสค้างรับ และเงินในบริษัท', function (c) { return c.total; }),
      tr('เงินถึงมือเพิ่มขึ้น', ['–'].concat(ms.map(function (m) { return b(m.gain); }))),
      tr('ภาษีของเงินก้อนนี้', ['–'].concat(ms.map(function (m) { return b(m.taxOnChunk); }))),
      tr('อัตราภาษีของเงินก้อนนี้', ['–'].concat(ms.map(function (m) { return U.pct(m.rate, 1); }))),
      tr('อันดับ', ['–'].concat(ms.map(function (m) { return String(m.rank) + (m.feasible ? '' : ' (เกินเพดาน)'); })))
    ];
    U.fill($('k-table'), tbl(['', 'ตอนนี้'].concat(x.methods.map(function (m) { return SHORT[m.id]; })), rows));
  }

  function decide(x) {
    var q = x.params, rows = [];
    var corpCols = [0, 0.15, 0.2];
    for (var t = 0; t <= 0.35 + 1e-9; t += 0.05) {
      var rt = Math.round(t * 100) / 100;
      var sal = rt, rent = rt * (1 - q.rentDedRate) + q.rentStamp, intr = Math.min(rt, q.intWht) + q.intSbt;
      var divs = corpCols.map(function (c) { return c + (1 - c) * q.divWht; });
      var opts = [['เงินเดือน', sal], ['ค่าเช่า', rent], ['ดอกเบี้ย', intr]];
      var minV = Math.min(sal, rent, intr);
      var minName = opts.filter(function (o) { return o[1] === minV; })[0][0];
      var cheapest = divs.map(function (d) { return d < minV ? 'เงินปันผล' : minName; });
      var here = Math.abs(rt - x.topRate) < 1e-9;
      rows.push(h('tr', { class: here ? 'here' : null }, [
        h('th', { scope: 'row', class: 'n', text: U.pct(rt) + (here ? ' (กรรมการ)' : '') }),
        h('td', { class: 'n', text: (sal * 100).toFixed(1) }), h('td', { class: 'n', text: (rent * 100).toFixed(1) }), h('td', { class: 'n', text: (intr * 100).toFixed(1) }),
        h('td', { class: 'n', text: (divs[0] * 100).toFixed(1) }), h('td', { class: 'n', text: (divs[1] * 100).toFixed(1) }), h('td', { class: 'n', text: (divs[2] * 100).toFixed(1) }),
        h('td', { text: cheapest[0] }), h('td', { text: cheapest[1] }), h('td', { text: cheapest[2] })
      ]));
    }
    U.fill($('k-decide-table'), tbl(['ขั้นภาษีกรรมการ', 'เงินเดือน', 'ค่าเช่า', 'ดอกเบี้ย', 'ปันผล นิติ 0%', 'ปันผล นิติ 15%', 'ปันผล นิติ 20%', 'ถูกสุด นิติ 0%', 'ถูกสุด นิติ 15%', 'ถูกสุด นิติ 20%'], rows));
    U.fill($('k-decide-notes'), [
      'หาแถวตามขั้นภาษีสูงสุดของกรรมการ แล้วดูคอลัมน์ตามอัตราภาษีนิติบุคคลที่ประหยัดได้จริง (ตอนนี้ ' + U.pct(x.corpSavedRate, 1) + ') ค่าเช่าและดอกเบี้ยใช้ได้เท่าที่มีข้อเท็จจริงรองรับ',
      'เงินเดือน ค่าเช่า ดอกเบี้ย หักเป็นรายจ่ายบริษัทได้ ภาษีจึงมีแต่ฝั่งกรรมการ ส่วนเงินปันผลเสียภาษีนิติบุคคลก่อน แล้วหัก ณ ที่จ่ายอีก 10%',
      'คอลัมน์ภาษีนิติ 0% ใช้เมื่อกำไรไม่เกิน 300,000 บาท (SME) หรือเมื่อไม่ขอคืนภาษีและภาษีนิติบุคคลยังต่ำกว่าภาษีที่ถูกหัก',
      'เงินเดือน: ถ้าเงินได้ 40(1)(2) ยังไม่ถึง 200,000 บาทต่อปี หักค่าใช้จ่ายได้อีก 50% ภาษีจริงจะต่ำกว่าในตาราง',
      'ตารางนี้คืออัตราของเงินบาทถัดไป ถ้าเอาออกมากจนข้ามขั้นภาษี ให้ดูผลจากการเทียบข้างบนและแท็บโยกเงิน'
    ].map(function (t2) { return h('li', { text: t2 }); }));
  }

  // ---------- เริ่มต้น ----------
  function toggle(btnId, boxId, after) {
    var btn = $(btnId);
    btn.addEventListener('click', function () {
      var box = $(boxId), open = box.hidden;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'ซ่อนตาราง' : 'ดูเป็นตาราง';
      if (open) after();
    });
  }
  function init() {
    buildPlanControls();
    buildChunkControls();
    chart = new U.LineChart($('o-chart'), 'กราฟภาษีรวมตามเงินเดือนเจ้าของ ลูกศรซ้ายขวาปรับเงินเดือน');
    toggle('o-table-btn', 'o-table', renderPlan);
    ready = true;
  }
  /** รับตัวเลขจากแท็บ 1 */
  function setFrom(o) { for (var k in o) if (o[k] !== undefined) S[k] = o[k]; if (o.salary !== undefined) W.salary = S.salary; if (o.extract !== undefined) W.extract = S.extract; if (window.Jobs) window.Jobs.touch(); }
  function getState() { var o = JSON.parse(JSON.stringify(S)); o.salary = W.salary; o.extract = W.extract; return o; }
  /** ยังไม่ได้ใช้แท็บ 2–3 (ค่ายังเป็นค่าเริ่มต้นทั้งหมด) */
  function isDefault() { for (var k in DEF) if (S[k] !== DEF[k]) return false; return true; }
  function setState(o) {
    reset();
    if (o) for (var k in DEF) if (o[k] !== undefined) S[k] = o[k];
    // งานที่บันทึกก่อนมีช่องยอดเงินกู้: คิดยอดเงินกู้ย้อนจากเพดานดอกเบี้ยเดิม
    if (o && o.lendAmt === undefined && o.intCap !== undefined) S.lendAmt = S.lendRate > 0 ? S.intCap / S.lendRate : 0;
    keepWant();
    if (ready) { pnlPlan.sync(); pnlChunk.sync(); }
  }

  window.OwnerTab = {
    init: init, setFrom: setFrom, getState: getState, setState: setState, isDefault: isDefault,
    plan: { show: renderPlan },
    chunk: { show: renderChunk }
  };
})();
