/* compare.js — แท็บ "จดบริษัทคุ้มไหม": เทียบภาษีทางบุคคลธรรมดากับนิติบุคคลตามระดับรายได้ */
(function () {
  'use strict';
  var T = window.TaxCore, U = window.UI, h = U.h, b = U.baht, $ = U.$;
  var COL = { ind: '#d9641e', co: '#1291a4', div: '#7d5fc4', wht: '#b5306a', cost: '#8795a0', loan: '#a8780f' };

  var KIND_INFO = {
    freelance: { name: 'รับจ้างอิสระ ฟรีแลนซ์ 40(2)', hint: 'หักค่าใช้จ่ายเหมา 50% รวมกับเงินเดือนแล้วไม่เกิน 100,000 บาท หักตามจริงไม่ได้ แต่ถ้าย้ายเข้าบริษัท บริษัทหักค่าใช้จ่ายจริงได้' },
    trade60: { name: 'ขายของ ร้านอาหาร ขนส่ง 40(8)', hint: 'หักเหมา 60% หรือหักตามจริง เช่น ขายของที่ไม่ได้ผลิตเอง ร้านอาหาร ขนส่ง' },
    service: { name: 'ธุรกิจที่ไม่มีอัตราเหมา 40(8)', hint: 'หักค่าใช้จ่ายตามจริงเท่านั้น' },
    prof30: { name: 'วิชาชีพอิสระ 40(6)', hint: 'กฎหมาย วิศวกรรม สถาปัตยกรรม บัญชี หักเหมา 30% หรือตามจริง' },
    prof60: { name: 'การประกอบโรคศิลปะ 40(6)', hint: 'แพทย์ ทันตแพทย์ หักเหมา 60% หรือตามจริง' },
    contract: { name: 'รับเหมาที่จัดหาสัมภาระเอง 40(7)', hint: 'หักเหมา 60% หรือตามจริง' },
    rent: { name: 'ค่าเช่าบ้าน อาคาร 40(5)', hint: 'หักเหมา 30% หรือตามจริง ย้ายเข้าบริษัทได้เมื่อบริษัทเป็นผู้ให้เช่าเอง ผู้เช่าที่เป็นนิติบุคคลหักภาษีไว้ 5%' },
    salary: { name: 'เงินเดือนจากนายจ้าง 40(1)', hint: 'อยู่ในชื่อคุณทั้งสองทาง ย้ายเข้าบริษัทไม่ได้ แต่ทำให้ขั้นภาษีของคุณสูงขึ้น' }
  };
  var KIND_ORDER = ['freelance', 'trade60', 'service', 'prof30', 'prof60', 'contract', 'rent', 'salary'];
  function kindName(k) { return KIND_INFO[k].name; }

  function line(kind, amount, expRate, extra) {
    var l = { kind: kind, amount: amount, expMode: 'pct', expRate: expRate || 0, expense: 0, toCompany: kind !== 'salary', whtShare: 0 };
    if (extra) for (var k in extra) l[k] = extra[k];
    return l;
  }
  var PRESETS = [
    { t: 'ฟรีแลนซ์ 1.5 ล้าน', lines: [line('freelance', 1500000, 0.2)] },
    { t: 'ขายของออนไลน์ 3 ล้าน', lines: [line('trade60', 3000000, 0.7)] },
    { t: 'วิชาชีพอิสระ 2 ล้าน', lines: [line('prof30', 2000000, 0.15, { whtShare: 1 })] },
    { t: 'พนักงานมีงานเสริม', lines: [line('salary', 600000), line('freelance', 600000, 0.1)] },
    { t: 'รายได้หลายทาง', lines: [line('salary', 480000), line('freelance', 900000, 0.15, { whtShare: 1 }), line('trade60', 1200000, 0.65), line('rent', 240000, 0.1, { toCompany: false })] }
  ];

  var DEF = {
    lines: PRESETS[0].lines, allowances: 60000,
    companyCost: 40000, payout: 1, salaryMode: 'auto', salary: 600000, ownerPayType: '401',
    dividendMethod: 'auto', smeCapital: true, refundPersonal: true, refundCorp: false, countDeferred: false,
    dirLoan: false, loanRate: 0.015, feeCapPct: 0.5
  };
  var S = {}, uid = 0, shape = 0;
  function copyLines(ls) { return ls.map(function (l) { var o = {}; for (var k in l) o[k] = l[k]; uid += 1; o.uid = uid; return o; }); }
  function reset() { for (var k in DEF) S[k] = DEF[k]; S.lines = copyLines(DEF.lines); shape += 1; }
  reset();

  function moved() { return S.lines.filter(function (l) { return l.toCompany && l.kind !== 'salary'; }); }
  function movedTotal() { return moved().reduce(function (a, l) { return a + (+l.amount || 0); }, 0); }
  function lineExp(l) { return l.kind === 'salary' ? 0 : (l.expMode === 'baht' ? (+l.expense || 0) : (+l.amount || 0) * (+l.expRate || 0)); }
  function hasFee() { return moved().some(function (l) { return T.KINDS[l.kind].fee && l.amount > 0; }); }
  /** ลากกราฟ: เปลี่ยนรายได้ที่ย้ายเข้าบริษัทรวม โดยคงสัดส่วนระหว่างรายการ */
  function setMovedTotal(x) {
    var m = moved(), tot = movedTotal();
    m.forEach(function (l) {
      var a = tot > 0 ? x * l.amount / tot : x / m.length;
      if (l.expMode === 'baht') l.expense = l.amount > 0 ? l.expense * a / l.amount : 0;
      l.amount = a;
    });
  }

  var pnl, chart, queued = false, ready = false;
  function change() {
    if (window.Jobs) window.Jobs.touch();
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; render(); });
  }

  // ---------- รายการรายได้ ----------
  function lineCard(l, idx) {
    var K = function () { return T.KINDS[l.kind]; };
    var kindF = U.selectField({
      label: 'รายได้ทางที่ ' + (idx + 1),
      options: KIND_ORDER.map(function (k) { return { v: k, t: kindName(k) }; }),
      get: function () { return l.kind; },
      set: function (v) { l.kind = v; if (v === 'salary') l.toCompany = false; },
      hint: function () { return KIND_INFO[l.kind].hint; },
      change: function () { pnl.sync(); change(); }
    });
    var amtF = U.moneyField({
      label: 'ต่อปี', small: true, max: Infinity,
      get: function () { return l.amount; },
      set: function (v) { if (l.expMode === 'baht' && l.amount > 0 && l.expense > v) l.expense = v; l.amount = v; },
      slider: { grow: 30000000, curve: 2, round: U.niceRound }, change: function () { pnl.sync(); change(); }
    });
    var modeF = U.segField({
      label: 'ค่าใช้จ่ายจริงของรายได้นี้',
      options: [{ v: 'pct', t: 'เป็น %' }, { v: 'baht', t: 'เป็นบาท' }],
      get: function () { return l.expMode; },
      set: function (v) {
        if (v === l.expMode) return;
        if (v === 'baht') l.expense = U.roundTo(l.amount * l.expRate, 1000);
        else l.expRate = l.amount > 0 ? Math.min(0.95, Math.round(l.expense / l.amount * 100) / 100) : 0;
        l.expMode = v;
      },
      hint: function () { return 'ที่มีหลักฐาน บริษัทหักได้เฉพาะส่วนนี้'; },
      show: function () { return l.kind !== 'salary'; },
      change: function () { pnl.sync(); change(); }
    });
    var pctF = U.pctField({
      label: 'สัดส่วนต่อรายได้', min: 0, max: 0.95, step: 0.01,
      get: function () { return l.expRate; }, set: function (v) { l.expRate = v; },
      valueText: function () { return U.pct(l.expRate) + ' = ' + b(l.amount * l.expRate) + ' บาท'; },
      show: function () { return l.kind !== 'salary' && l.expMode === 'pct'; }, change: change
    });
    var bahtF = U.moneyField({
      label: 'ค่าใช้จ่ายจริงต่อปี', small: true, max: function () { return Math.max(0, l.amount * 1.5); },
      get: function () { return l.expense; }, set: function (v) { l.expense = v; },
      hint: function () { return l.amount > 0 ? 'เท่ากับ ' + U.pct(l.expense / l.amount) + ' ของรายได้' : ''; },
      show: function () { return l.kind !== 'salary' && l.expMode === 'baht'; }, change: function () { pnl.sync(); change(); }
    });
    var whtF = U.pctField({
      label: 'ถูกหัก ณ ที่จ่าย', min: 0, max: 1, step: 0.05,
      get: function () { return l.whtShare; }, set: function (v) { l.whtShare = v; },
      valueText: function () { return U.pct(l.whtShare) + ' ของรายได้ = ' + b(l.amount * l.whtShare * K().wht) + ' บาท'; },
      hint: function () { return 'ส่วนของรายได้ที่ผู้จ่ายหักภาษีไว้ ' + U.pct(K().wht) + ' ลูกค้าที่เป็นบริษัทมักหัก ขายให้คนทั่วไปมักไม่ถูกหัก'; },
      show: function () { return K().wht > 0; }, change: change
    });
    var moveF = U.checkField({
      label: 'ย้ายรายได้นี้เข้าบริษัท',
      get: function () { return l.toCompany; }, set: function (v) { l.toCompany = v; },
      hint: function () { return l.toCompany ? 'ถ้าจดบริษัท รายได้และค่าใช้จ่ายนี้เป็นของบริษัท' : 'ถ้าจดบริษัท รายได้นี้ยังอยู่ในชื่อคุณ เสียภาษีบุคคลธรรมดาเหมือนเดิม'; },
      show: function () { return K().movable; }, change: function () { pnl.sync(); change(); }
    });
    var del = h('button', {
      type: 'button', class: 'btn ghost sm', text: 'ลบรายการนี้', 'aria-label': 'ลบรายได้ทางที่ ' + (idx + 1),
      onclick: function () { S.lines.splice(S.lines.indexOf(l), 1); shape += 1; pnl.sync(); change(); }
    });
    var fields = [kindF, amtF, modeF, pctF, bahtF, whtF, moveF];
    var el = h('div', { class: 'inc' }, fields.map(function (f) { return f.el; }).concat([S.lines.length > 1 ? h('div', { class: 'inc-foot' }, del) : null]));
    return { el: el, sync: function () { fields.forEach(function (f) { f.sync(); }); } };
  }

  function incomeList() {
    var box = h('div', { class: 'incs' });
    var add = h('button', {
      type: 'button', class: 'btn ghost', text: 'เพิ่มรายได้อีกทาง',
      onclick: function () { S.lines.push(copyLines([line('freelance', 300000, 0.1)])[0]); shape += 1; pnl.sync(); change(); }
    });
    var wrap = h('div', { class: 'field' }, [box, h('div', { class: 'inc-add' }, add)]);
    var cards = [], built = -1;
    function sync() {
      if (built !== shape) {
        cards = S.lines.map(lineCard);
        U.fill(box, cards.map(function (c) { return c.el; }));
        built = shape;
      }
      cards.forEach(function (c) { c.sync(); });
    }
    return { el: wrap, sync: sync };
  }

  // ---------- แผงกรอกข้อมูล ----------
  function buildControls() {
    var chips = U.chipField({
      label: 'ลองตัวอย่าง (ตัวเลขสมมติ)',
      items: PRESETS.map(function (p) {
        return {
          t: p.t,
          apply: function () { S.lines = copyLines(p.lines); shape += 1; },
          active: function () {
            if (S.lines.length !== p.lines.length) return false;
            return p.lines.every(function (q, i) {
              var l = S.lines[i];
              return l.kind === q.kind && l.amount === q.amount && l.expMode === q.expMode && l.expRate === q.expRate && l.toCompany === q.toCompany && l.whtShare === q.whtShare;
            });
          }
        };
      }),
      change: function () { pnl.sync(); change(); }
    });
    var allowF = U.moneyField({
      label: 'ค่าลดหย่อนรวมของคุณ', small: true, max: Infinity,
      get: function () { return S.allowances; }, set: function (v) { S.allowances = v; },
      hint: 'ส่วนตัว 60,000 บาท บวกประกัน กองทุน บุตร และพ่อแม่ที่ใช้สิทธิ์ได้', change: change
    });
    var salMode = U.segField({
      label: 'เงินเดือนที่บริษัทจ่ายให้คุณ',
      options: [{ v: 'auto', t: 'หาจุดที่ภาษีต่ำสุด' }, { v: 'credit', t: 'ใช้เครดิตพอดี' }, { v: 'manual', t: 'กำหนดเอง' }],
      get: function () { return S.salaryMode; },
      set: function (v) {
        if (v === 'manual' && S.salaryMode !== 'manual') { var c0 = T.calcCompany(S); S.salary = U.roundTo(c0.payType === 'mix' ? c0.ownerSal : c0.salary, 12000); }
        S.salaryMode = v;
      },
      hint: function () {
        return S.salaryMode === 'credit'
          ? 'จ่ายคุณจนบริษัทเหลือกำไรพอให้ภาษีนิติบุคคลเท่าภาษีที่ถูกหัก ณ ที่จ่าย ไม่ต้องขอคืนภาษี ใช้ได้กับเงินเดือน ค่าวิชาชีพ และแบบผสม ถ้าไม่มีภาษีถูกหักหรือเลือกขอคืน โปรแกรมใช้จุดภาษีต่ำสุดแทน'
          : 'เงินเดือนเป็นค่าใช้จ่ายของบริษัท ช่วยลดภาษีนิติบุคคล และเป็นเงินได้ของคุณที่ต้องเสียภาษีบุคคลธรรมดา';
      },
      change: function () { pnl.sync(); change(); }
    });
    var salF = U.moneyField({
      label: function () { return hasFee() && S.ownerPayType === 'mix' ? 'เงินเดือนงานบริหาร 40(1) ต่อเดือน' : 'เงินเดือนต่อเดือน'; }, unit: 'บาท/เดือน', small: true, max: Infinity,
      get: function () { return S.salary / 12; }, set: function (v) { S.salary = v * 12; },
      show: function () { return S.salaryMode === 'manual'; }, change: change
    });
    var payType = U.segField({
      label: 'บริษัทจ่ายให้คุณเป็น',
      options: [{ v: '401', t: 'เงินเดือน 40(1)' }, { v: '406', t: 'ค่าวิชาชีพ 40(6)' }, { v: 'mix', t: 'ผสมสองแบบ' }],
      get: function () { return S.ownerPayType; }, set: function (v) { S.ownerPayType = v; },
      hint: function () {
        return S.ownerPayType === 'mix'
          ? 'เงินเดือนสำหรับงานบริหาร และค่าวิชาชีพสำหรับงานวิชาชีพแยกรายโปรเจกต์ เงินเดือนจ่ายเท่าไรก็ได้ตามหน้าที่ แต่ส่วนที่หักค่าใช้จ่ายได้คือ 50% ของ 200,000 บาทแรกต่อปี (ไม่เกิน 100,000) เงินเดือนบาทที่เกินจากนั้นจึงเสียภาษีเต็ม ส่วนค่าวิชาชีพหักได้ 30% ทุกบาท ' +
            (S.salaryMode === 'manual' ? 'โปรแกรมใช้เงินเดือนที่กรอกไว้ แล้วหาค่าวิชาชีพที่ภาษีรวมต่ำสุดภายในเพดาน' : 'โหมดหาจุดภาษีต่ำสุดจึงให้เงินเดือนประมาณ 200,000 บาทต่อปีก่อน แล้วจ่ายค่าวิชาชีพจนถึงเพดาน ถ้าเงินเดือนตามหน้าที่สูงกว่านั้น ให้เลือกกำหนดเองแล้วกรอกเงินเดือน')
          : 'ค่าวิชาชีพหักเหมาได้ตามอัตรา 40(6) ใช้ได้เมื่อคุณให้บริการวิชาชีพแก่บริษัทจริง';
      },
      show: hasFee, change: function () { pnl.sync(); change(); }
    });
    var feeCapF = U.pctField({
      label: 'ค่าวิชาชีพไม่เกิน', min: 0, max: 1, step: 0.05,
      get: function () { return S.feeCapPct; }, set: function (v) { S.feeCapPct = v; },
      valueText: function () { return U.pct(S.feeCapPct) + ' ของรายได้งานวิชาชีพ'; },
      hint: 'สัดส่วนของค่างานแต่ละโปรเจกต์ที่จ่ายเป็นค่าวิชาชีพให้คุณ ควรสมเหตุสมผลกับงานที่คุณทำและลงนามจริง',
      show: function () { return hasFee() && S.ownerPayType === 'mix'; }, change: change
    });
    var payF = U.pctField({
      label: 'เอากำไรที่เหลือออกเป็นเงินปันผล', min: 0, max: 1, step: 0.05,
      get: function () { return S.payout; }, set: function (v) { S.payout = v; },
      valueText: function () { return U.pct(S.payout) + ' ของกำไรหลังภาษี'; },
      hint: function () {
        return S.payout < 0.995
          ? 'คิดภาษีเงินปันผล 10% เฉพาะส่วนที่จ่ายออก ส่วนที่เก็บไว้ในบริษัทยังไม่เสียภาษี แต่ก็ยังไม่ถึงมือคุณ เงินสดถึงมือจึงน้อยลง'
          : 'จ่ายกำไรหลังภาษีออกทั้งหมด เสียภาษีเงินปันผล 10% ของทั้งก้อน ลดลงเพื่อเก็บเงินไว้ในบริษัทและเลื่อนภาษีออกไป';
      },
      change: function () { pnl.sync(); change(); }
    });
    function canLoan() { return S.payout < 0.995; }
    var loanF = U.checkField({
      label: 'ดึงเงินที่ไม่ได้ปันผลออกเป็นเงินกู้ยืมกรรมการ',
      get: function () { return S.dirLoan; }, set: function (v) { S.dirLoan = v; },
      hint: 'บริษัทให้คุณกู้เงินส่วนที่เก็บไว้ทั้งก้อน ดอกเบี้ยคิดเฉพาะทางภาษี ไม่ต้องบันทึกบัญชีและไม่ต้องจ่ายจริง บริษัทเสียภาษีธุรกิจเฉพาะ 3.3% ของดอกเบี้ย และภาษีนิติบุคคลของดอกเบี้ยตามอัตราของบริษัท เงินกู้ต้องคืนบริษัท',
      show: canLoan, change: function () { pnl.sync(); change(); }
    });
    var rateF = U.moneyField({
      label: 'ดอกเบี้ยที่ใช้คิดภาษีต่อปี', unit: '% ต่อปี', small: true, min: 0, max: 100,
      get: function () { return S.loanRate * 100; }, set: function (v) { S.loanRate = v / 100; },
      fmt: function (v) { return (Math.round(v * 100) / 100).toString(); },
      hint: 'ดอกเบี้ยตามราคาตลาดที่สรรพากรใช้ประเมิน (มาตรา 65 ทวิ (4)) ค่าเริ่มต้น 1.5% สูงกว่าดอกเบี้ยเงินฝากประจำ ถ้าบริษัทมีเงินกู้ยืมที่เสียดอกเบี้ยอยู่ ต้องใช้อัตราสูงกว่าต้นทุนกู้ยืมนั้น',
      show: function () { return canLoan() && S.dirLoan; }, change: change
    });
    var costF = U.moneyField({
      label: 'ค่าทำบัญชีและสอบบัญชีของบริษัทต่อปี', small: true, max: Infinity,
      get: function () { return S.companyCost; }, set: function (v) { S.companyCost = v; },
      hint: 'รวมค่าทำบัญชี สอบบัญชี ยื่นแบบ และค่าธรรมเนียมรายปี ทางบุคคลธรรมดาไม่มีส่วนนี้', change: change
    });
    var refP = U.checkField({
      label: 'บุคคลธรรมดา: ขอคืนภาษีที่ถูกหักไว้เกิน',
      get: function () { return S.refundPersonal; }, set: function (v) { S.refundPersonal = v; },
      hint: 'ขอคืนตอนยื่น ภ.ง.ด.90 ได้ตามปกติ ถ้าไม่ขอคืน ส่วนที่ถูกหักเกินภาษีจริงนับเป็นต้นทุน', change: change
    });
    var refC = U.checkField({
      label: 'นิติบุคคล: บริษัทขอคืนภาษีที่ถูกหักไว้เกิน',
      get: function () { return S.refundCorp; }, set: function (v) { S.refundCorp = v; },
      hint: 'การขอคืนของบริษัทมักถูกเรียกตรวจและใช้เวลานาน หลายบริษัทจึงไม่ขอคืน ส่วนที่ถูกหักเกินภาษีจริงจึงเสียไปเปล่า ๆ ค่าเริ่มต้นจึงเป็นไม่ขอคืน', change: change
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

    pnl = U.panel($('c-controls'), 'ข้อมูลรายได้ของคุณ', [
      chips,
      { group: 'รายได้ต่อปี', items: [incomeList()] },
      allowF,
      { group: 'ถ้าจดบริษัท', items: [salMode, salF, payType, feeCapF, payF, loanF, rateF, costF] },
      { group: 'ภาษีที่ถูกหัก ณ ที่จ่าย', items: [refP, refC] },
      { details: 'ตั้งค่าเพิ่มเติม', items: [{ group: '', items: [divF, smeF] }] }
    ], [h('button', { type: 'button', class: 'btn ghost', text: 'กลับเป็นค่าเริ่มต้น', onclick: function () { reset(); pnl.sync(); change(); } })]);
  }

  // ---------- ค่าที่ใช้ซ้ำ (เส้นกราฟไม่ขึ้นกับรายได้รวมที่ย้ายเข้าบริษัท) ----------
  function curveKey() {
    var tot = movedTotal();
    return JSON.stringify(S, function (k, v) {
      if (k === 'uid') return undefined;
      if (v && typeof v === 'object' && v.kind && v.toCompany && v.kind !== 'salary') {
        return [v.kind, tot > 0 ? v.amount / tot : 0, v.amount > 0 ? lineExp(v) / v.amount : 0, v.whtShare];
      }
      return v;
    });
  }
  var beMemo = { key: null, val: null }, cvMemo = { key: null, val: null };
  function breakevens() {
    var k = curveKey();
    if (beMemo.key !== k) beMemo = { key: k, val: T.breakevens(S) };
    return beMemo.val;
  }
  var LADDER = [1e6, 2e6, 3e6, 5e6, 1e7, 2e7, 3e7, 5e7, 1e8, 2e8, 5e8, 1e9, 2e9, 5e9, 1e10, 2e10, 5e10, 1e11, 2e11, 5e11, 1e12];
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
    var X = r.params.revenue;
    var bes = breakevens();
    var L = pickMax(X, bes);
    var pts = curve(L, bes).slice();
    if (X > 0 && X < L) {
      var at = T.costAt(S, X), i = 0;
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
  function revWord(r) { return r.params.keptIncome > 0 ? 'รายได้ที่ย้ายเข้าบริษัท' : 'รายได้'; }

  function mainText(r) {
    var p;
    if (!moved().length) p = { parts: ['เลือกรายได้อย่างน้อย 1 ทาง', 'ให้ย้ายเข้าบริษัท'], c: null };
    else if (r.params.revenue <= 0) p = { parts: ['ใส่รายได้ต่อปี', 'เพื่อเริ่มเทียบ'], c: null };
    else if (Math.abs(r.saving) < 1000) p = { parts: ['สองทางเสียใกล้เคียงกัน ', 'ต่างกันไม่ถึง ', '1,000 บาทต่อปี'], c: null };
    else if (r.saving > 0) p = { parts: ['จดบริษัท', 'เสียน้อยกว่า ', b(r.saving) + ' บาทต่อปี'], c: COL.co };
    else p = { parts: ['ทำในนามบุคคลธรรมดา', 'เสียน้อยกว่า ', b(-r.saving) + ' บาทต่อปี'], c: COL.ind };
    p.t = p.parts.join('');
    return p;
  }

  function verdict(r, bes) {
    var co = r.company, m = mainText(r), sub = [], P = r.params;
    var rw = revWord(r);
    if (bes.length === 1) {
      sub.push('จุดคุ้มอยู่ที่' + rw + 'ประมาณ ', h('b', { text: b(U.roundTo(bes[0].x, 1000)) }), ' บาทต่อปี ',
        bes[0].to === 'company' ? 'สูงกว่านี้จดบริษัทคุ้มกว่า' : 'สูงกว่านี้บุคคลธรรมดาคุ้มกว่า');
    } else if (bes.length > 1) {
      sub.push('สองทางสลับกันถูกกว่า ' + bes.length + ' ครั้ง ที่' + rw + ' ' + bes.map(function (x) { return b(U.roundTo(x.x, 1000)); }).join(', ') + ' บาท');
    } else {
      sub.push(r.individual.routeCost <= co.routeCost
        ? 'ในช่วง' + rw + 'ไม่เกิน 30 ล้านบาท ทางบุคคลธรรมดาเสียน้อยกว่าตลอด'
        : 'ในช่วง' + rw + 'ไม่เกิน 30 ล้านบาท จดบริษัทเสียน้อยกว่าตลอด');
    }
    sub.push(' · ทางนิติบุคคลคิดรวมค่าทำบัญชีและสอบบัญชี ' + b(S.companyCost) + ' บาท และภาษีตอนเอาเงินออกจากบริษัทแล้ว');

    var act = null;
    if (co.profitBeforeOwner > 0 && P.revenue > 0) {
      var line = co.salary < 1
        ? ['ถ้าจด: ไม่ต้องจ่ายเงินเดือนให้ตัวเอง เอากำไรออกเป็นเงินปันผลเสียน้อยกว่า']
        : ['ถ้าจด: บริษัทจ่าย' + payWord(co) + 'คุณ' + (co.salaryMode !== 'manual' ? 'ประมาณ ' : ' '), h('b', { text: b(U.roundTo(co.salary / 12, 100)) }),
          ' บาทต่อเดือน ' + modeWord(co) + 'เป็นค่าใช้จ่ายของบริษัทและเป็นเงินได้ของคุณ'];
      // เก็บกำไรไว้ในบริษัท: ภาษีปันผลยังไม่เสีย แต่เงินสดถึงมือน้อยลง
      if (co.payType === 'mix' && co.salary >= 1) line = ['ถ้าจด: บริษัทจ่ายเงินเดือนคุณ' + (co.salaryMode !== 'manual' ? 'ประมาณ ' : ' '), h('b', { text: b(U.roundTo(co.ownerSal / 12, 100)) }),
        ' บาทต่อเดือน และค่าวิชาชีพ ', h('b', { text: b(U.roundTo(co.ownerFee, 1000)) }), ' บาทต่อปี ' + modeWord(co) + 'เป็นค่าใช้จ่ายของบริษัทและเป็นเงินได้ของคุณ'];
      if (co.loan > 0.5) line = line.concat([' · เงินสดถึงมือคุณปีนี้ ', h('b', { text: b(co.cash) }),
        ' บาท ในนั้นเป็นเงินกู้จากบริษัท ' + b(co.loan) + ' บาทที่ต้องคืน']);
      else if (co.retained > 0.5) line = line.concat([' · เงินสดถึงมือคุณปีนี้ ', h('b', { text: b(co.cash) }),
        ' บาท อีก ' + b(co.retained) + ' บาทยังอยู่ในบริษัท (ยังไม่เสียภาษีเงินปันผล)']);
      act = h('div', { class: 'v-act' }, [h('span', {}, line),
        h('button', { type: 'button', class: 'btn ghost', text: 'วางแผนเงินเดือนและปันผลต่อ', onclick: toPlan })]);
    }
    var act2 = null, cp = co.creditPlan;
    if (act && cp && cp.reached) {
      var d = cp.r.routeCost - co.routeCost;
      var t2 = cp.same
        ? ['แผนนี้เหลือกำไรให้บริษัทพอใช้ภาษีที่ถูกหัก ' + b(co.whtCorp) + ' บาทหมดแล้ว ไม่ต้องขอคืน']
        : ['แผนใช้เครดิตพอดี: '].concat(payText(cp.r), [' บริษัทเหลือกำไร ' + b(cp.keep) + ' บาท เสียภาษีนิติเท่าภาษีที่ถูกหัก ' + b(co.whtCorp) + ' บาท ไม่ต้องขอคืน · ต้นทุนรวม' +
          (Math.abs(d) < 0.5 ? 'เท่าแผนนี้' : (d > 0 ? 'มากกว่าแผนนี้ ' + b(d) : 'น้อยกว่าแผนนี้ ' + b(-d)) + ' บาท')]);
      var canUse = !cp.same;
      act2 = h('div', { class: 'v-act' }, [h('span', {}, t2), canUse ? h('button', { type: 'button', class: 'btn ghost', text: 'ใช้แผนนี้', onclick: function () {
        S.salaryMode = 'credit'; pnl.sync(); change(); window.App.say('compare', 'เปลี่ยนเป็นจ่ายแบบใช้เครดิตภาษีพอดีแล้ว');
      } }) : null]);
    }
    var ctx = [rw + ' ', h('b', { text: b(P.revenue) }), ' บาทต่อปี · ค่าใช้จ่ายจริงของส่วนนี้ ' + b(co.expense) + ' บาท'];
    if (P.keptIncome > 0) ctx.push(' · รายได้ที่คงไว้ในชื่อคุณ ' + b(P.keptIncome) + ' บาท');
    U.fill($('c-verdict'), [
      h('p', { class: 'v-ctx' }, ctx),
      h('p', { class: 'v-main' }, [m.c ? key(m.c) : null, U.chunks(m.parts)]),
      h('p', { class: 'v-sub' }, sub),
      act, act2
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
    var ind = r.individual, co = r.company, sp = co.split;
    var coNote = 'บริษัท ' + b(sp.corp) + ' + เอาเงินออก ' + b(sp.extract) + (sp.kept > 0.5 ? ' + รายได้ในชื่อคุณ ' + b(sp.kept) : '') + (sp.loan > 0.5 ? ' + ดอกเบี้ยกรรมการ ' + b(sp.loan) : '') + ' + ค่าบริษัท ' + b(co.companyCost);
    U.fill($('c-readout'), [
      ro(COL.ind, 'บุคคลธรรมดา', b(ind.routeCost), ind.whtForgone > 0.5 ? 'ภาษีเงินได้ + ภาษีถูกหักที่ไม่ขอคืน ' + b(ind.whtForgone) : 'ภาษีเงินได้บุคคลธรรมดา'),
      ro(COL.co, 'นิติบุคคล', b(co.routeCost), coNote),
      bes.length === 1 ? ro(null, 'จุดคุ้ม', b(U.roundTo(bes[0].x, 1000)), revWord(r) + 'ที่สองทางเสียเท่ากัน', 'ref')
        : bes.length > 1 ? ro(null, 'จุดคุ้มสุดท้าย', b(U.roundTo(bes[bes.length - 1].x, 1000)), 'สองทางสลับกัน ' + bes.length + ' จุด สูงกว่านี้' + (bes[bes.length - 1].to === 'company' ? 'จดบริษัท' : 'บุคคลธรรมดา') + 'คุ้มกว่าตลอด', 'ref') : null
    ]);
    U.keepUnits($('c-readout'));
  }

  function drawChart(r, bes, L, pts) {
    var ind = r.individual, co = r.company, X = r.params.revenue, rw = revWord(r);
    var maxY = 0;
    pts.forEach(function (p) { maxY = Math.max(maxY, p.individual, p.company); });
    var yAx = U.niceAxis(maxY * 1.04, 4);
    var narrow = ($('c-chart').clientWidth || 600) < 560;
    chart.render({
      height: function (w) { return w < 560 ? 280 : 340; },
      x: { max: L, ticks: U.ticksWithin(L, narrow ? 4 : 5), fmt: U.axis, title: rw + 'ต่อปี (บาท)' },
      y: { max: yAx.max, ticks: yAx.ticks, fmt: U.axis, title: 'ภาษีและต้นทุนต่อปี (บาท)' },
      series: [
        { name: 'บุคคลธรรมดา', color: COL.ind, pts: pts.map(function (p) { return [p.x, p.individual]; }), endLabel: 'บุคคลธรรมดา' },
        { name: 'นิติบุคคล', color: COL.co, pts: pts.map(function (p) { return [p.x, p.company]; }), endLabel: 'นิติบุคคล' }
      ],
      labelRoom: 96,
      wash: { a: 0, b: 1, colorA: COL.ind, colorB: COL.co, opacity: 0.12 },
      refs: bes.filter(function (x) { return x.x < L; }).map(function (x) { return { x: x.x, label: 'จุดคุ้ม ' + b(U.roundTo(x.x, 1000)) }; }),
      marker: {
        x: Math.min(X, L), pill: U.axis(X),
        valueText: rw + ' ' + b(X) + ' บาทต่อปี บุคคลธรรมดา ' + b(ind.routeCost) + ' นิติบุคคล ' + b(co.routeCost),
        dots: [{ y: ind.routeCost, color: COL.ind }, { y: co.routeCost, color: COL.co }]
      },
      gap: X > 0 ? { a: ind.routeCost, b: co.routeCost, label: 'ต่าง ' + b(Math.abs(r.saving)) } : null,
      snap: 10000, keyStep: 10000, bigStep: 100000,
      onSet: function (x) { if (moved().length) { setMovedTotal(x); change(); } },
      tooltip: function (x) {
        var c = T.costAt(S, x), d = c.individual - c.company;
        return {
          title: rw + ' ' + b(x) + ' บาทต่อปี',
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
      { id: 'div', name: co.deferredTax > 0.5 ? 'ภาษีเงินปันผล 10% (รวมส่วนที่ยังเก็บไว้ในบริษัท)' : 'ภาษีเงินปันผล 10%', color: COL.div },
      { id: 'wht', name: 'ภาษีถูกหัก ณ ที่จ่ายที่ไม่ได้ขอคืน', color: COL.wht },
      { id: 'loan', name: 'ภาษีจากดอกเบี้ยเงินกู้ยืมกรรมการ', color: COL.loan },
      { id: 'cost', name: 'ค่าทำบัญชีและสอบบัญชีของบริษัท', color: COL.cost }
    ];
    var byId = {};
    cats.forEach(function (c) { byId[c.id] = c; });
    function part(id, v) { return { name: byId[id].name, color: byId[id].color, value: v, id: id }; }
    var A = [part('pit', ind.parts.pit), part('wht', ind.parts.wht)];
    var B = [part('cit', citCo), part('div', co.parts.dividend + co.parts.later), part('pit', pitCo), part('wht', co.parts.wht), part('loan', co.parts.loan || 0), part('cost', co.companyCost)];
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
    $('c-bars-sub').textContent = 'ที่' + revWord(r) + ' ' + b(r.params.revenue) + ' บาทต่อปี ความยาวแท่งคือภาษีและต้นทุนทั้งปีของแต่ละทาง';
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
    var ind = r.individual, co = r.company, sp = co.split, P = r.params, rows = [];
    rows.push(tr(P.keptIncome > 0 ? 'รายได้ที่ย้ายเข้าบริษัทได้' : 'รายได้', [b(P.revenue), b(co.revenue)]));
    if (P.keptIncome > 0) rows.push(tr('รายได้ที่คงไว้ในชื่อคุณ', [b(P.keptIncome), b(P.keptIncome)]));
    rows.push(tr('หัก ค่าใช้จ่ายที่จ่ายออกไปจริง', [neg(ind.expense), neg(co.expense + co.keptExpense)]));
    rows.push(tr('หัก ค่าทำบัญชีและสอบบัญชีของบริษัท', ['–', neg(co.companyCost)]));
    rows.push(tr('หัก ภาษีของบริษัท', ['–', neg(sp.corp)]));
    if (sp.corp > 0.5) rows.push(how('วิธีคิด (นิติบุคคล): ' + corpHow(co)));
    rows.push(tr('หัก ภาษีตอนเอาเงินออกจากบริษัท', ['–', neg(sp.extract)]));
    if (sp.extract > 0.5) rows.push(how('วิธีคิด (นิติบุคคล): ' + ownerHow(co)));
    if (sp.loan > 0.005 || co.loan > 0.5) {
      rows.push(tr('หัก ภาษีจากดอกเบี้ยเงินกู้ยืมกรรมการ', ['–', neg(sp.loan)]));
      rows.push(how('วิธีคิด (นิติบุคคล): ' + loanHow(co)));
    }
    rows.push(tr('หัก ภาษีบุคคลธรรมดา' + (P.keptIncome > 0 ? ' (ทางนิติบุคคล: ของรายได้ในชื่อคุณ)' : ''), [neg(ind.totalTax), neg(sp.kept)]));
    if (ind.totalTax > 0.5 || ind.tax.assess > 0.5) rows.push(how('วิธีคิด (บุคคลธรรมดา): ' + pitHow(ind.tax, ind.allowances) + (ind.whtForgone > 0.5 ? ' + ภาษีหัก ณ ที่จ่ายที่ไม่ได้ขอคืน ' + b(ind.whtForgone) : '')));
    var keep = co.retained > 0.5;
    rows.push(tr(keep ? 'เหลือเป็นเงินของคุณ (รวมเงินที่ยังอยู่ในบริษัท)' : 'เหลือเป็นเงินของคุณ', [b(ind.wealth), b(co.wealth)], 'total'));
    var loaned = co.loan > 0.5;
    if (keep) rows.push(tr(loaned ? 'ในนั้นเป็นเงินสดถึงมือคุณปีนี้ (รวมเงินกู้จากบริษัท)' : 'ในนั้นเป็นเงินสดถึงมือคุณปีนี้', [b(ind.cash), b(co.cash)]));
    if (co.payType === 'mix') {
      if (co.ownerSal > 0.5) rows.push(tr('ในนั้นเป็นเงินเดือน 40(1) ที่บริษัทจ่ายคุณ', ['–', b(co.ownerSal)]));
      if (co.ownerFee > 0.5) rows.push(tr('ในนั้นเป็นค่าวิชาชีพ 40(6) ที่บริษัทจ่ายคุณ', ['–', b(co.ownerFee)]));
    } else if (co.salary > 0.5) rows.push(tr('ในนั้นเป็น' + payWord(co) + 'ที่บริษัทจ่ายคุณ', ['–', b(co.salary)]));
    if (co.dividend > 0.5) rows.push(tr('ในนั้นเป็นเงินปันผล', ['–', b(co.dividend)]));
    if (loaned) rows.push(tr('หัก หนี้เงินกู้ยืมที่ต้องคืนบริษัท', ['–', neg(co.loan)]));
    if (keep) rows.push(tr(loaned ? 'ในนั้นยังอยู่ในบริษัท (รวมลูกหนี้กรรมการ ' + b(co.loan) + ' ถ้าจ่ายเป็นปันผลภายหลังเสียอีก 10%)' : 'ในนั้นยังเก็บไว้ในบริษัท (ยังไม่ถึงมือ ถ้าจ่ายเป็นปันผลภายหลังเสียอีก 10%)', ['–', b(co.retained - co.deferredTax)]));
    U.fill($('c-summary'), tbl(['', 'บุคคลธรรมดา', 'นิติบุคคล'], rows));
  }

  // บรรทัดวิธีคิดใต้บรรทัดภาษี: ค่าใช้จ่ายที่ใช้คิดภาษีไม่เท่ากับเงินที่จ่ายจริง (บุคคลธรรมดาเลือกหักเหมาได้ถ้ามากกว่า)
  function modeWord(co) { return co.salaryMode === 'auto' ? 'ซึ่งภาษีรวมต่ำสุด ' : (co.salaryMode === 'credit' && co.creditPlan ? 'ซึ่งบริษัทเหลือกำไรพอใช้ภาษีที่ถูกหักหมด ' : ''); }
  /** ข้อความเงินที่จ่ายเจ้าของ แยกเงินเดือนและค่าวิชาชีพเมื่อจ่ายแบบผสม */
  function payText(co) {
    if (co.payType === 'mix') return ['จ่ายเงินเดือนคุณ ', h('b', { text: b(U.roundTo(co.ownerSal / 12, 100)) }), ' บาทต่อเดือน และค่าวิชาชีพ ', h('b', { text: b(U.roundTo(co.ownerFee, 1000)) }), ' บาทต่อปี'];
    return ['จ่าย' + payWord(co) + 'คุณ ', h('b', { text: b(U.roundTo(co.salary / 12, 100)) }), ' บาทต่อเดือน'];
  }
  function payWord(co) { return co.payType === '406' ? 'ค่าวิชาชีพ' : (co.payType === 'mix' ? 'เงินเดือนและค่าวิชาชีพ' : 'เงินเดือน'); }
  function how(text) {
    return h('tr', { class: 'how' }, h('td', { colspan: '3', text: text }));
  }
  /** เงินได้ − ค่าใช้จ่ายที่หักได้ − ลดหย่อน = เงินได้สุทธิ → ภาษี ของผลจาก personalTax */
  function pitHow(t, A) {
    var parts = [], one = t.rows.length + (t.inc1 > 0 ? 1 : 0) + (t.inc2 > 0 ? 1 : 0) + (t.inc6 > 0 ? 1 : 0) === 1;
    if (t.ded1 + t.ded2 > 0.5) parts.push('หักค่าใช้จ่าย' + (t.inc2 > 0 ? (t.inc1 > 0 ? ' 40(1) และ 40(2)' : ' 40(2)') : 'เงินเดือน') + ' ' + b(t.ded1 + t.ded2) + ' (50% ไม่เกิน 100,000)');
    t.rows.forEach(function (row) {
      if (!(row.ded > 0.5)) return;
      var K = T.KINDS[row.line.kind];
      var lab = row.method === 'flat' ? 'หักเหมา ' + U.pct(K.flat) : (K.flat > 0 ? 'หักตามจริง (มากกว่าเหมา ' + U.pct(K.flat) + ')' : 'หักตามจริง');
      parts.push((one ? '' : kindName(row.line.kind) + ' ') + lab + ' ' + b(row.ded));
    });
    if (t.ded6 > 0.5) parts.push('ค่าวิชาชีพ หักเหมา ' + b(t.ded6));
    var s = 'เงินได้ ' + b(t.assess);
    if (t.divIncluded > 0.5) s += ' (รวมปันผลและเครดิตภาษี ' + b(t.divIncluded) + ')';
    parts.forEach(function (p) { s += ' − ' + p; });
    if (A > 0.5) s += ' − ลดหย่อน ' + b(A);
    s += ' = เงินได้สุทธิ ' + b(t.net);
    if (t.usedMinTax) s += ' ภาษีตามขั้น ' + b(t.taxProgressive) + ' น้อยกว่า 0.5% ของเงินได้ที่ไม่ใช่เงินเดือน จึงเสีย ' + b(t.taxMin);
    else s += ' → ภาษีตามขั้น ' + b(t.taxProgressive);
    return s;
  }
  function corpHow(co) {
    var s = 'รายได้ ' + b(co.revenue) + ' − ค่าใช้จ่ายจริง ' + b(co.expense);
    if (co.companyCost > 0.5) s += ' − ค่าทำบัญชีและสอบบัญชี ' + b(co.companyCost);
    if (co.salary > 0.5) s += ' − ' + payWord(co) + 'ที่จ่ายคุณ ' + b(co.salary);
    s += ' = กำไร ' + b(co.taxable) + ' → ภาษีนิติบุคคล' + (co.sme ? 'อัตรา SME' : ' 20%') + ' ' + b(co.cit);
    if (co.whtForgoneCorp > 0.5) s += ' + ภาษีหัก ณ ที่จ่ายที่ไม่ได้ขอคืน ' + b(co.whtForgoneCorp);
    return s;
  }
  function rateText(r) { return (Math.round(r * 10000) / 100) + '%'; }
  function loanHow(co) {
    var s = 'ให้กู้ ' + b(co.loan) + ' × ' + rateText(co.loanRate) + ' = ดอกเบี้ย ' + b(co.loanInterest) + ' (คิดเฉพาะทางภาษี ไม่ได้บันทึกบัญชีและไม่ได้จ่ายจริง)';
    s += ' · ภาษีธุรกิจเฉพาะ 3.3% ของดอกเบี้ย ' + b(co.loanSbt);
    s += ' · ดอกเบี้ยหลังหักภาษีธุรกิจเฉพาะ ' + b(co.loanInterest - co.loanSbt) + ' บวกเป็นกำไรทางภาษี ภาษีนิติบุคคลเพิ่ม ' + b(co.loanCit) + (co.sme ? ' (อัตรา SME)' : ' (20%)');
    return s;
  }
  function ownerHow(co) {
    var o = co.owner, s = 'ภาษีบุคคลธรรมดาของคุณ: ' + pitHow(o.tax, co.allowances);
    if (o.credit > 0.5) s += ' − เครดิตภาษีเงินปันผล ' + b(o.credit);
    if (o.dividendTax > 0.5) s += ' + ภาษีปันผล ' + b(co.dividend) + ' × 10% = ' + b(o.dividendTax) + ' (เลือกไม่นำมารวมคำนวณ)';
    if (o.whtForgone > 0.5) s += ' + ภาษีหัก ณ ที่จ่ายที่ไม่ได้ขอคืน ' + b(o.whtForgone);
    if (co.deferredTax > 0.5) s += ' + ภาษีปันผลของกำไรที่เก็บไว้ ' + b(co.deferredTax);
    if (co.keptIncome > 0.5) s += ' (ส่วนที่เป็นภาษีของรายได้ในชื่อคุณแยกไปบรรทัดภาษีบุคคลธรรมดา)';
    return s;
  }

  function notes(r) {
    var ind = r.individual, co = r.company, P = r.params, out = [];
    if (!(P.revenue > 0)) { U.fill($('c-notes'), h('li', { text: 'ใส่รายได้ที่จะย้ายเข้าบริษัทเพื่อดูข้อสังเกต' })); return; }
    var it = ind.tax;
    if (it.inc2 > 0 && P.lines.some(function (l) { return l.kind === 'freelance' && l.toCompany; }) && it.inc1 + it.inc2 > 200000) {
      out.push('เงินได้ 40(2) หักค่าใช้จ่ายได้รวมกับเงินเดือนไม่เกิน 100,000 บาท ' + (it.ded2 < 0.5 ? 'ทางบุคคลธรรมดาหักไม่ได้เลยเพราะเงินเดือนใช้เพดานไปหมดแล้ว' : 'ทางบุคคลธรรมดาหักได้ ' + b(it.ded2) + ' บาท') + ' ถ้าจดบริษัท บริษัทหักค่าใช้จ่ายจริงได้');
    }
    it.rows.forEach(function (row) {
      var l = row.line;
      if (!l.toCompany) return;
      if (row.method === 'flat' && row.flatAmount > l.expense + 1) out.push(kindName(l.kind) + ': ทางบุคคลธรรมดาหักเหมา ' + b(row.ded) + ' บาท มากกว่าค่าใช้จ่ายจริง ' + b(l.expense) + ' บาท แต่บริษัทหักได้เฉพาะค่าใช้จ่ายจริง');
      else if (row.method === 'actual' && T.KINDS[l.kind].flat > 0) out.push(kindName(l.kind) + ': ค่าใช้จ่ายจริงมากกว่าอัตราเหมา ' + U.pct(T.KINDS[l.kind].flat) + ' ทางบุคคลธรรมดาจึงหักตามจริง');
    });
    if (ind.usedMinTax) out.push('ภาษีบุคคลธรรมดาคิดจากวิธีที่ 2 คือ 0.5% ของเงินได้ที่ไม่ใช่เงินเดือน ได้ ' + b(ind.taxMin) + ' บาท เพราะสูงกว่าวิธีเงินได้สุทธิ ' + b(ind.taxProgressive) + ' บาท');
    out.push('ทางบุคคลธรรมดา เงินได้สุทธิ ' + b(ind.net) + ' บาท เสียภาษีขั้นสูงสุด ' + U.pct(ind.topRate) +
      ' · ถ้าจดบริษัท เงินได้สุทธิของคุณ ' + b(co.owner.net) + ' บาท ขั้นสูงสุด ' + U.pct(co.owner.topRate));
    if (co.taxable > 0) {
      out.push(co.sme
        ? 'บริษัทได้อัตรา SME: กำไรสุทธิ 300,000 บาทแรกไม่เสียภาษี ส่วนที่เกินถึง 3 ล้านบาทเสีย 15% กำไรสุทธิ ' + b(co.taxable) + ' บาท เสีย ' + b(co.cit) + ' บาท'
        : 'บริษัทเสียภาษี 20% ของกำไรสุทธิ ' + (r.smeLost ? 'เพราะรายได้เกิน 30 ล้านบาท' : 'เพราะทุนชำระแล้วเกิน 5 ล้านบาท') + ' ได้ ' + b(co.cit) + ' บาท');
    }
    out.push('ภาษีตอนเอาเงินออกจากบริษัท ' + b(co.split.extract) + ' บาท คือภาษีบุคคลธรรมดาของเงินเดือนและเงินปันผลที่คุณรับจากบริษัท' + (co.deferredTax > 0.5 ? ' รวมภาษีเงินปันผล 10% ของกำไรที่ยังเก็บไว้' : ''));
    if (co.dividend > 0.5) {
      out.push(co.dividendMethod === 'credit'
        ? 'เงินปันผล ' + b(co.dividend) + ' บาท เลือกรวมคำนวณ ได้เครดิตภาษีเงินปันผล ' + b(co.owner.credit) + ' บาท เพราะเสียน้อยกว่าแบบจบที่ 10%'
        : 'เงินปันผล ' + b(co.dividend) + ' บาท ให้บริษัทหักภาษี 10% แล้วจบ ไม่ต้องนำมารวมคำนวณ');
    }
    if (co.retained > 0.5) out.push(co.deferredTax > 0.5
      ? 'เก็บกำไรไว้ในบริษัท ' + b(co.retained) + ' บาท นับภาษีเงินปันผลที่จะเสียตอนเอาออกไว้แล้ว ' + b(co.deferredTax) + ' บาท'
      : 'เงินที่เก็บไว้ในบริษัท ' + b(co.retained) + ' บาท ยังไม่ได้นับภาษีเงินปันผล ถ้าจ่ายภายหลังจะเสียอีกประมาณ ' + b(co.retained * 0.1) + ' บาท');
    if (co.loan > 0.5) {
      out.push('ให้กรรมการกู้ ' + b(co.loan) + ' บาท คิดดอกเบี้ยทางภาษี ' + rateText(co.loanRate) + ' ต่อปี บริษัทเสียภาษีธุรกิจเฉพาะ ' + b(co.loanSbt) + ' บาท และภาษีนิติบุคคลที่เพิ่มขึ้น ' + b(co.loanCit) + ' บาท รวม ' + b(co.loanSbt + co.loanCit) + ' บาทต่อปีตราบที่ยังกู้อยู่ ถ้าจ่ายก้อนนี้เป็นเงินปันผลแทน เสียภาษี 10% ครั้งเดียวประมาณ ' + b(co.loan * 0.1) + ' บาท และไม่เป็นหนี้');
      out.push('ดอกเบี้ยไม่ต้องบันทึกบัญชีและไม่ต้องจ่ายจริง แต่ต้องบวกดอกเบี้ยตามราคาตลาดเป็นรายได้ใน ภ.ง.ด.50 และยื่น ภ.ธ.40 เสียภาษีธุรกิจเฉพาะของดอกเบี้ยนั้น (มาตรา 65 ทวิ (4)) ยอดเงินกู้ยืมกรรมการแสดงเป็นลูกหนี้ในงบการเงินที่ผู้สอบบัญชีตรวจ');
    }
    if (ind.whtForgone > 0.5) out.push('ทางบุคคลธรรมดาถูกหักภาษีไว้เกินภาษีจริง ' + b(ind.whtForgone) + ' บาท ถ้าขอคืน ต้นทุนส่วนนี้จะหายไป');
    else if (ind.refundable > 0.5) out.push('ทางบุคคลธรรมดาถูกหักภาษีไว้เกินภาษีจริง ' + b(ind.refundable) + ' บาท ขอคืนได้ตอนยื่นแบบ');
    if (co.whtForgoneCorp > 0.5) out.push('บริษัทถูกหักภาษี ณ ที่จ่าย ' + b(co.whtCorp) + ' บาท มากกว่าภาษีที่ต้องเสีย ส่วนที่เกิน ' + b(co.whtForgoneCorp) + ' บาท เสียไปเปล่า ๆ เพราะไม่ขอคืน');
    if (co.creditPlan && co.creditPlan.reached) out.push('บริษัทไม่ขอคืนภาษีที่ถูกหัก ' + b(co.whtCorp) + ' บาท จึงควรเหลือกำไรสุทธิอย่างน้อย ' + b(co.creditPlan.keep) + ' บาท ให้ภาษีนิติบุคคลเท่าภาษีที่ถูกหักพอดี จ่ายคุณเกินกว่านั้นบริษัทไม่ได้ลดภาษีแล้ว และไม่ต้องขอคืนซึ่งมักถูกเรียกตรวจ');
    else if (co.whtCorp > co.cit + 0.5) out.push('บริษัทถูกหักภาษีไว้เกินภาษีจริง ' + b(co.whtCorp - co.cit) + ' บาท ตั้งไว้ว่าขอคืน ซึ่งมักถูกเรียกตรวจและได้คืนช้า');
    if (r.vat) out.push('รายได้เกิน 1.8 ล้านบาทต่อปี ต้องจดทะเบียนภาษีมูลค่าเพิ่มทั้งทางบุคคลธรรมดาและบริษัท เครื่องมือนี้ยังไม่ได้รวม VAT');
    U.fill($('c-notes'), out.map(function (t2) { return h('li', {}, U.phrase(t2)); }));
  }

  /** แถวเงินได้และค่าใช้จ่ายของภาษีบุคคลธรรมดา (ใช้ทั้งสองทาง) */
  function pitRows(t, ownerLabel) {
    var R = [];
    if (t.inc1 > 0) R.push(tr('เงินเดือน 40(1)' + (ownerLabel || ''), [b(t.inc1)]));
    if (t.inc2 > 0) R.push(tr('รับจ้างอิสระ 40(2)', [b(t.inc2)]));
    if (t.inc1 + t.inc2 > 0) R.push(tr('หัก ค่าใช้จ่าย 50% ของ 40(1) และ 40(2) รวมไม่เกิน 100,000', [neg(t.ded1 + t.ded2)]));
    t.rows.forEach(function (row) {
      var l = row.line, K = T.KINDS[l.kind];
      R.push(tr(kindName(l.kind), [b(l.amount)]));
      R.push(tr('หัก ค่าใช้จ่าย' + (row.method === 'flat' ? 'เหมา ' + U.pct(K.flat) : 'ตามจริง'), [neg(row.ded)]));
    });
    if (t.inc6 > 0) { R.push(tr('ค่าวิชาชีพจากบริษัท 40(6)', [b(t.inc6)])); R.push(tr('หัก ค่าใช้จ่ายเหมา', [neg(t.ded6)])); }
    if (t.divIncluded > 0) R.push(tr('เงินปันผลรวมเครดิตภาษีที่นำมารวมคำนวณ', [b(t.divIncluded)]));
    R.push(tr('หัก ค่าลดหย่อน', [neg(S.allowances)]));
    R.push(tr('เงินได้สุทธิ', [b(t.net)], 'sum'));
    R.push(tr('ภาษีวิธีที่ 1 อัตราก้าวหน้า', [b(t.taxProgressive)]));
    if (t.taxMin > 0) R.push(tr('ภาษีวิธีที่ 2 ร้อยละ 0.5 ของเงินได้ที่ไม่ใช่เงินเดือน', [b(t.taxMin)]));
    R.push(tr('ภาษีเงินได้บุคคลธรรมดา' + (t.taxMin > 0 ? ' (วิธีที่สูงกว่า)' : ''), [b(t.pit)]));
    return R;
  }

  function details(r) {
    var ind = r.individual, co = r.company, o = co.owner;
    var A = pitRows(ind.tax);
    if (ind.whtForgone > 0.5) A.push(tr('ภาษีถูกหัก ณ ที่จ่ายที่ไม่ได้ขอคืน', [b(ind.whtForgone)]));
    A.push(tr('รวมต้นทุนทางบุคคลธรรมดา', [b(ind.routeCost)], 'total'));

    var B = [];
    B.push(h('tr', { class: 'sec' }, h('th', { colspan: '2', scope: 'colgroup', text: 'บริษัท' })));
    B.push(tr('รายได้ที่ย้ายเข้าบริษัท', [b(co.revenue)]));
    B.push(tr('หัก ค่าใช้จ่ายจริง', [neg(co.expense)]));
    B.push(tr('หัก ค่าทำบัญชีและสอบบัญชี', [neg(co.companyCost)]));
    B.push(tr('กำไรก่อนจ่ายเจ้าของ', [b(co.profitBeforeOwner)], 'sum'));
    B.push(tr('หัก ' + payWord(co) + 'ที่จ่ายคุณ', [neg(co.salary)]));
    B.push(tr('กำไรสุทธิ', [b(co.profit)], 'sum'));
    B.push(tr('ภาษีเงินได้นิติบุคคล (' + (co.sme ? 'SME' : '20%') + ')', [b(co.cit)]));
    if (co.whtForgoneCorp > 0.5) B.push(tr('ภาษีถูกหักที่บริษัทไม่ได้ขอคืน', [b(co.whtForgoneCorp)]));
    B.push(tr('กำไรหลังภาษี', [b(co.afterTax)]));
    B.push(tr('เงินปันผลจ่าย (' + U.pct(co.payout) + ')', [b(co.dividend)]));
    if (co.retained > 0.5) B.push(tr('เก็บไว้ในบริษัท', [b(co.retained)]));
    B.push(h('tr', { class: 'sec' }, h('th', { colspan: '2', scope: 'colgroup', text: 'คุณ (เจ้าของ)' })));
    B = B.concat(pitRows(o.tax, co.ownerSal > 0 ? ' รวมจากบริษัท' : ''));
    if (o.credit > 0.5) B.push(tr('หัก เครดิตภาษีเงินปันผล', [neg(o.credit)]));
    if (o.dividendTax > 0.5) B.push(tr('ภาษีเงินปันผลหัก ณ ที่จ่าย 10%', [b(o.dividendTax)]));
    if (o.whtForgone > 0.5) B.push(tr('ภาษีถูกหักที่คุณไม่ได้ขอคืน', [b(o.whtForgone)]));
    if (co.deferredTax > 0.5) B.push(tr('ภาษีเงินปันผล 10% ของกำไรที่เก็บไว้ (เสียตอนเอาออก)', [b(co.deferredTax)]));
    B.push(tr('รวมภาษีทั้งบริษัทและคุณ', [b(co.totalTax)], 'sum'));
    B.push(tr('รวมต้นทุนทางนิติบุคคล (ภาษี + ค่าบริษัท)', [b(co.routeCost)], 'total'));

    U.fill($('c-detail-body'), [
      h('div', {}, [h('h3', {}, [h('span', { class: 'sw', style: { background: COL.ind } }), 'บุคคลธรรมดา']), h('div', { class: 'tbl-wrap' }, tbl(['รายการ', 'บาท'], A))]),
      h('div', {}, [h('h3', {}, [h('span', { class: 'sw', style: { background: COL.co } }), 'นิติบุคคล']), h('div', { class: 'tbl-wrap' }, tbl(['รายการ', 'บาท'], B))])
    ]);
  }

  function table(r, bes, L) {
    var X = r.params.revenue, xs = [];
    for (var i = 1; i <= 10; i++) xs.push(L * i / 10);
    xs.push(X);
    bes.forEach(function (x) { if (x.x < L) xs.push(U.roundTo(x.x, 1000)); });
    xs = xs.filter(function (x, j) { return x > 0 && xs.indexOf(x) === j; }).sort(function (a, c) { return a - c; });
    var rows = xs.map(function (x) {
      var c = T.costAt(S, x), d = c.individual - c.company;
      var who = Math.abs(d) < 1000 ? 'ใกล้เคียงกัน' : (d > 0 ? 'นิติบุคคล' : 'บุคคลธรรมดา');
      var isBe = bes.some(function (e) { return U.roundTo(e.x, 1000) === x; });
      var label = b(x) + (x === X ? ' (ตอนนี้)' : (isBe ? ' (จุดคุ้ม)' : ''));
      return h('tr', { class: x === X ? 'here' : null }, [
        h('th', { scope: 'row', class: 'n', text: label }),
        h('td', { class: 'n', text: b(c.individual) }), h('td', { class: 'n', text: b(c.company) }),
        h('td', { class: 'n', text: b(Math.abs(d)) }), h('td', { text: who })
      ]);
    });
    U.fill($('c-table'), tbl([revWord(r) + 'ต่อปี', 'บุคคลธรรมดา', 'นิติบุคคล (รวมค่าบริษัท)', 'ต่าง', 'ทางที่เสียน้อยกว่า'], rows));
  }

  function toPlan() {
    var r = T.compare(S), co = r.company;
    var kept = r.params.lines.filter(function (l) { return !l.toCompany; });
    var t = T.personalTax(kept.filter(function (l) { return l.kind !== 'salary'; }), {}, 0);
    window.App.toPlan({
      profitBefore: Math.max(0, Math.round(co.profitBeforeOwner)),
      salary: Math.min(U.roundTo(co.ownerSal, 12000), Math.max(0, Math.round(co.profitBeforeOwner))),
      profRevenue: co.ownerFee > 0.5 ? Math.round(r.params.feeRevenue) : 0,
      profPct: co.ownerFee > 0.5 && r.params.feeRevenue > 0 ? Math.round(co.ownerFee / r.params.feeRevenue * 1000) / 1000 : 0,
      profCapPct: co.payType === 'mix' ? S.feeCapPct : 1, profFlat: r.params.feeFlat === 0.6 ? 0.6 : 0.3,
      sme: co.sme, whtCorp: Math.round(co.whtCorp), refundCorp: S.refundCorp, lossCarry: 0,
      otherSalary: Math.round(co.otherSalary), otherIncome: Math.round(t.inc2 + t.incOther), otherIncomeExp: Math.round(t.ded2 + t.dedOther),
      allowances: S.allowances, otherWht: 0, refundPersonal: S.refundPersonal, rent: 0, interest: 0,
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

  /** ค่าที่กรอกทั้งหมดของแท็บนี้ สำหรับบันทึกเป็นงาน */
  function getState() { return JSON.parse(JSON.stringify(S, function (k, v) { return k === 'uid' ? undefined : v; })); }
  function setState(o) {
    reset();
    if (o) for (var k in DEF) if (k !== 'lines' && k !== 'countDeferred' && o[k] !== undefined) S[k] = o[k];
    if (o && o.lines && o.lines.length) { S.lines = copyLines(o.lines); shape += 1; }
    if (ready) { pnl.sync(); render(); }
  }

  window.CompareTab = { init: init, show: render, render: render, getState: getState, setState: setState };
})();
