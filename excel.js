/* excel.js — ดาวน์โหลดงานเป็น Excel และเปิดงานกลับจากไฟล์ Excel
   ตัวเลขในไฟล์มาจากตารางบนจอชุดเดียวกัน จึงตรงกับที่เห็นทุกตัว
   ชีต _data (ซ่อน) เก็บค่าที่กรอกไว้ เปิดไฟล์นี้กลับเข้ามาเป็นงานเดิมได้ */
(function () {
  'use strict';
  var U = window.UI, $ = U.$;
  var C = { deep: 'FF0E5E6F', tint: 'FFEEF7F8', line: 'FFDBE5E8', ctl: 'FF7B9098', muted: 'FF5D6B73', ink: 'FF1D2B33' };
  var FONT = 'Tahoma';

  function lib() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    return new Promise(function (ok, bad) {
      var s = document.createElement('script');
      s.src = 'lib/exceljs.min.js';
      s.onload = function () { ok(window.ExcelJS); };
      s.onerror = function () { bad(new Error('โหลดตัวสร้าง Excel ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง')); };
      document.head.appendChild(s);
    });
  }

  // ---------- อ่านจากจอ ----------
  function txt(el) { return (el.textContent || '').replace(/\s+/g, ' ').trim(); }
  /** "1,100,000" → 1100000 · "(165,000)" → -165000 · "15%" → 0.15 · อย่างอื่นคืน null */
  function num(t) {
    var m = /^(\()?(-|−)?([\d,]+(?:\.\d+)?)(\))?(%)?$/.exec(t);
    if (!m || /^,|,,|,$/.test(m[3])) return null;
    var v = parseFloat(m[3].replace(/,/g, ''));
    if ((m[1] && m[4]) || m[2]) v = -v;
    return m[5] ? { v: v / 100, pct: true, dp: (m[3].split('.')[1] || '').length } : { v: v, dp: (m[3].split('.')[1] || '').length };
  }
  function tableRows(t) {
    var out = [];
    Array.prototype.forEach.call(t.rows, function (tr) {
      var cells = Array.prototype.map.call(tr.cells, function (c) { return { t: txt(c), head: c.tagName === 'TH', span: +c.colSpan || 1 }; });
      out.push({ cells: cells, head: tr.parentNode.tagName === 'THEAD', cls: tr.className || '' });
    });
    return out;
  }
  function inHidden(el, stop) {
    for (var e = el; e && e !== stop; e = e.parentElement) if (e.hidden) return true;
    return false;
  }
  /** ช่องกรอกทั้งหมดในแผงควบคุม: [กลุ่ม, ชื่อช่อง, ค่า] */
  function fields(host) {
    var rows = [];
    Array.prototype.forEach.call(host.querySelectorAll('.field'), function (f) {
      if (inHidden(f, host)) return;
      var lab = f.querySelector(':scope > .f-label, :scope > .f-top > .f-label, :scope > .f-check .f-label');
      if (!lab) return;
      var v = '', inc = f.closest('.inc'), grpEl = f.closest('.grp'), g = '';
      var sel = f.querySelector('select'), cb = f.querySelector('input[type=checkbox]'), seg = f.querySelector('.seg [aria-pressed=true]');
      var val = f.querySelector('.f-val'), tx = f.querySelector('input[type=text]');
      if (f.querySelector('.chips')) return;
      if (sel) v = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : '';
      else if (cb) v = cb.checked ? 'ใช่' : 'ไม่ใช่';
      else if (seg) v = txt(seg);
      else if (val) v = txt(val);
      else if (tx) { v = tx.value; var unit = f.querySelector('.f-unit'); if (unit && unit.textContent !== 'บาท') v += ' ' + unit.textContent; }
      if (inc) { var first = inc.querySelector('.f-label'); g = first ? txt(first) : ''; if (first === lab) return rows.push([g, 'ประเภท', v]); }
      else if (grpEl) { var hd = grpEl.querySelector(':scope > h3'); g = hd ? txt(hd) : ''; if (!g && f.closest('details')) g = txt(f.closest('details').querySelector('summary')); }
      rows.push([g, txt(lab), v]);
    });
    return rows;
  }
  /** หัวข้อ ตาราง ข้อสังเกต ตามลำดับบนจอ */
  function blocks(root) {
    var out = [];
    Array.prototype.forEach.call(root.querySelectorAll('h2, h3, table, dl.kv, ul.notes > li, p.sub, .ro'), function (el) {
      if (el.closest('svg, .controls, .legend, .sbars, .chart, summary')) return;
      if (el.tagName === 'H2') out.push({ k: 'h2', t: txt(el) });
      else if (el.tagName === 'H3') out.push({ k: 'h3', t: txt(el) });
      else if (el.tagName === 'TABLE') out.push({ k: 'table', rows: tableRows(el) });
      else if (el.tagName === 'DL') {
        var rows = [], dts = el.querySelectorAll('dt');
        Array.prototype.forEach.call(dts, function (dt) { var dd = dt.nextElementSibling; rows.push({ cells: [{ t: txt(dt), head: true }, { t: dd ? txt(dd) : '' }], cls: '' }); });
        out.push({ k: 'table', rows: rows });
      } else if (el.tagName === 'LI') out.push({ k: 'note', t: txt(el) });
      else if (el.classList.contains('ro')) {
        var n = el.querySelector('.ro-name'), v = el.querySelector('.ro-val'), no = el.querySelector('.ro-note');
        out.push({ k: 'table', rows: [{ cells: [{ t: n ? txt(n) : '', head: true }, { t: v ? txt(v).replace(/\s*บาท$/, '') : '' }, { t: no ? txt(no) : '', span: 9 }], cls: '' }] });
      } else if (txt(el)) out.push({ k: 'text', t: txt(el) });
    });
    return out;
  }
  function verdictLines(panel) {
    var v = panel.querySelector('.verdict');
    if (!v) return [];
    return Array.prototype.map.call(v.querySelectorAll('.v-ctx, .v-main, .v-sub, .v-act > span'), function (p) {
      return { k: p.classList.contains('v-main') ? 'big' : 'text', t: txt(p) };
    }).filter(function (b) { return b.t; });
  }

  /** เปิดทุกแท็บ (และตารางที่ซ่อนอยู่) ชั่วคราวเพื่ออ่านตัวเลข แล้วคืนจอเหมือนเดิม ทำในรอบเดียวจึงไม่กระพริบ */
  function capture() {
    var panels = ['p-compare', 'p-plan', 'p-chunk'], hidden = ['c-table', 'o-table'];
    var was = panels.map(function (id) { return $(id).hidden; }), wasT = hidden.map(function (id) { return $(id).hidden; });
    var out = {};
    try {
      panels.forEach(function (id) { $(id).hidden = false; });
      hidden.forEach(function (id) { $(id).hidden = false; });
      window.CompareTab.render();
      window.OwnerTab.plan.show();
      window.OwnerTab.chunk.show();
      var pc = $('p-compare');
      out.c = {
        verdict: verdictLines(pc),
        inputs: fields($('c-controls')),
        readout: blocks($('c-readout')),
        summary: blocks($('c-summary')),
        notes: blocks(pc.querySelector('#c-notes').closest('.card')),
        detail: blocks($('c-detail-body')),
        ladder: blocks($('c-table'))
      };
      ['plan', 'chunk'].forEach(function (k) {
        var p = $(k === 'plan' ? 'p-plan' : 'p-chunk');
        var rest = [];
        Array.prototype.forEach.call(p.querySelectorAll('.card:not(.controls)'), function (card) { rest = rest.concat(blocks(card)); });
        out[k] = { verdict: verdictLines(p), inputs: fields($(k === 'plan' ? 'o-controls' : 'k-controls')), rest: rest };
      });
    } finally {
      panels.forEach(function (id, i) { $(id).hidden = was[i]; });
      hidden.forEach(function (id, i) { $(id).hidden = wasT[i]; });
      var t = location.hash.slice(1);
      window.App.show(/^(compare|plan|chunk)$/.test(t) ? t : 'compare', { keepHash: true });
    }
    return out;
  }

  // ---------- เขียน Excel ----------
  function Sheet(wb, name, title, meta, widths) {
    var ws = wb.addWorksheet(name, {
      views: [{ showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
      headerFooter: { oddFooter: '&L&8' + 'บุคคล หรือ นิติบุคคล · CPA ตัวอ้วน' + '&R&8หน้า &P / &N' }
    });
    ws.columns = widths.map(function (w) { return { width: w }; });
    var self = { ws: ws, r: 1, n: widths.length };
    var t = ws.getCell(1, 1);
    t.value = title; t.font = { name: FONT, size: 14, bold: true, color: { argb: C.deep } };
    ws.getRow(1).height = 24;
    self.r = 2;
    if (meta) { var m = ws.getCell(2, 1); m.value = meta; m.font = { name: FONT, size: 9, color: { argb: C.muted } }; self.r = 3; }
    self.r += 1;
    return self;
  }
  function font(o) { var f = { name: FONT, size: 10, color: { argb: C.ink } }; for (var k in o) f[k] = o[k]; return f; }
  function put(cell, t, opts) {
    opts = opts || {};
    var n = opts.text ? null : num(t);
    if (n) {
      cell.value = n.v;
      cell.numFmt = n.pct ? (n.dp ? '0.' + '0'.repeat(n.dp) + '%' : '0%') : (n.dp ? '#,##0.' + '0'.repeat(n.dp) + ';(#,##0.' + '0'.repeat(n.dp) + ')' : '#,##0;(#,##0)');
      cell.alignment = { horizontal: 'right', vertical: 'top' };
    } else {
      cell.value = t === '–' ? '–' : t;
      cell.alignment = { horizontal: t === '–' ? 'right' : 'left', vertical: 'top', wrapText: true };
    }
    cell.font = font(opts.font || {});
  }
  function line(S, t, f, wrap) {
    var c = S.ws.getCell(S.r, 1);
    c.value = t; c.font = font(f || {});
    if (wrap !== false) {
      S.ws.mergeCells(S.r, 1, S.r, S.n);
      c.alignment = { wrapText: true, vertical: 'top' };
      var chars = 0; for (var i = 1; i <= S.n; i++) chars += S.ws.getColumn(i).width || 10;
      S.ws.getRow(S.r).height = Math.max(15, Math.ceil(String(t).length / (chars * 1.05)) * 15);
    }
    S.r += 1;
  }
  function head(S, t, lvl) {
    if (S.r > 4) S.r += 1;
    line(S, t, { size: lvl === 2 ? 12 : 10.5, bold: true, color: { argb: C.deep } }, false);
  }
  function table(S, rows) {
    rows.forEach(function (row) {
      var col = 1, isSec = /\bsec\b/.test(row.cls), isTot = /\btotal\b/.test(row.cls), isSum = /\bsum\b/.test(row.cls), isHow = /\bhow\b/.test(row.cls);
      row.cells.forEach(function (c, i) {
        var cell = S.ws.getCell(S.r, col);
        var bold = row.head || isSec || isTot || isSum || (c.head && i > 0 && !row.head && false);
        put(cell, c.t, { text: row.head || isSec, font: row.head ? { bold: true, color: { argb: 'FFFFFFFF' } } : isSec ? { bold: true, color: { argb: C.deep } } : { bold: bold } });
        if (row.head) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.deep } }; cell.alignment = { horizontal: i ? 'right' : 'left', vertical: 'middle', wrapText: true }; }
        if (isTot) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.tint } };
        cell.border = isSec ? { bottom: { style: 'thin', color: { argb: C.ctl } } }
          : isSum ? { top: { style: 'thin', color: { argb: C.ctl } }, bottom: { style: 'hair', color: { argb: C.line } } }
          : { bottom: { style: 'hair', color: { argb: C.line } } };
        var span = Math.min(c.span || 1, S.n - col + 1);
        if (span > 1) S.ws.mergeCells(S.r, col, S.r, col + span - 1);
        if (isHow) {
          // บรรทัดวิธีคิดใต้บรรทัดภาษี: ตัวเล็ก สีจาง ตัดบรรทัดตามความกว้างที่รวมช่อง
          cell.font = font({ size: 9, color: { argb: C.muted } });
          cell.alignment = { wrapText: true, vertical: 'top', indent: 1 };
          var w = 0; for (var k = col; k < col + span; k++) w += S.ws.getColumn(k).width || 10;
          S.ws.getRow(S.r).height = Math.max(15, Math.ceil(String(c.t).length / (w * 1.15)) * 13);
        }
        col += span;
      });
      S.r += 1;
    });
    S.r += 1;
  }
  function inputs(S, rows) {
    var last = null;
    rows.forEach(function (r) {
      if (r[0] !== last && r[0]) { var g = S.ws.getCell(S.r, 1); g.value = r[0]; g.font = font({ bold: true, color: { argb: C.deep } }); S.r += 1; }
      last = r[0];
      var a = S.ws.getCell(S.r, 1), b = S.ws.getCell(S.r, 2);
      a.value = '   ' + r[1]; a.font = font({}); a.alignment = { wrapText: true, vertical: 'top' };
      var n = num(r[2].replace(/\s*บาท$/, ''));
      if (n && !/%/.test(r[2])) { b.value = n.v; b.numFmt = '#,##0'; b.alignment = { horizontal: 'right' }; }
      else { b.value = r[2]; b.alignment = { horizontal: 'right', wrapText: true }; }
      b.font = font({ bold: true });
      a.border = b.border = { bottom: { style: 'hair', color: { argb: C.line } } };
      if (S.n >= 3) S.ws.mergeCells(S.r, 2, S.r, 3);
      S.r += 1;
    });
    S.r += 1;
  }
  function dump(S, list) {
    var inNotes = false;
    list.forEach(function (b) {
      if (b.k === 'h2') { head(S, b.t, 2); inNotes = false; }
      else if (b.k === 'h3') head(S, b.t, 3);
      else if (b.k === 'table') table(S, b.rows);
      else if (b.k === 'note') { line(S, '•  ' + b.t); inNotes = true; }
      else if (b.k === 'big') line(S, b.t, { size: 12, bold: true, color: { argb: C.deep } });
      else line(S, b.t, { color: { argb: C.muted } });
    });
    if (inNotes) S.r += 1;
  }

  function fileName(d) {
    var dt = new Date(), ymd = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
    var parts = [d.client && d.client.name, d.job && d.job.name].filter(Boolean);
    var base = (parts.length ? parts.join(' - ') : 'บุคคล หรือ นิติบุคคล') + ' ' + ymd;
    return base.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) + '.xlsx';
  }

  function build(d) {
    return lib().then(function (X) {
      var cap = capture();
      var wb = new X.Workbook();
      wb.creator = 'บุคคล หรือ นิติบุคคล · CPA ตัวอ้วน';
      wb.created = new Date();
      var who = [d.client ? 'ลูกค้า ' + d.client.name : '', d.job ? 'งาน ' + d.job.name : ''].filter(Boolean).join(' · ');
      var meta = (who ? who + ' · ' : '') + 'ปีภาษี 2569 · พิมพ์ ' + new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ตัวเลขประมาณเพื่อวางแผน ไม่ใช่คำแนะนำทางภาษีเฉพาะราย';

      var s1 = Sheet(wb, 'สรุป', 'จดบริษัทคุ้มไหม', meta, [44, 18, 18, 30]);
      head(s1, 'ผลสรุป', 2); dump(s1, cap.c.verdict); s1.r += 1;
      head(s1, 'ภาษีต่อปีของแต่ละทาง', 3); dump(s1, cap.c.readout);
      dump(s1, cap.c.summary.length ? [{ k: 'h2', t: 'เงินทั้งปีของเจ้าของ' }].concat(cap.c.summary) : []);
      head(s1, 'ข้อมูลที่กรอก', 2); inputs(s1, cap.c.inputs);
      dump(s1, cap.c.notes);

      var s2 = Sheet(wb, 'วิธีคิดภาษี', 'วิธีคิดทีละบรรทัด', meta, [52, 20, 20]);
      dump(s2, cap.c.detail);

      var s3 = Sheet(wb, 'ตามระดับรายได้', 'ภาษีต่อปีของแต่ละทาง ตามระดับรายได้', meta, [22, 18, 18, 18, 18, 18]);
      dump(s3, cap.c.readout.concat(cap.c.ladder));

      if (!window.OwnerTab.isDefault()) {
        var s4 = Sheet(wb, 'เงินเดือนและปันผล', 'โยกเงินเจ้าของกับบริษัท', meta, [44, 18, 18, 18, 18, 18, 18]);
        head(s4, 'ผลสรุป', 2); dump(s4, cap.plan.verdict); s4.r += 1;
        head(s4, 'ข้อมูลที่กรอก', 2); inputs(s4, cap.plan.inputs);
        dump(s4, cap.plan.rest);
        var s5 = Sheet(wb, 'เอาเงินก้อนออก', 'เอาเงินก้อนออกทางไหน', meta, [44, 18, 18, 18, 18, 18, 18]);
        head(s5, 'ผลสรุป', 2); dump(s5, cap.chunk.verdict); s5.r += 1;
        head(s5, 'ข้อมูลที่กรอก', 2); inputs(s5, cap.chunk.inputs);
        dump(s5, cap.chunk.rest);
      }

      var raw = wb.addWorksheet('_data', { state: 'veryHidden' });
      var js = JSON.stringify({ app: 'tax-compare', v: 1, client: d.client, job: d.job, state: d.state });
      raw.getCell(1, 1).value = 'tax-compare-job';
      for (var i = 0, r = 2; i < js.length; i += 30000, r++) raw.getCell(r, 1).value = js.slice(i, i + 30000);
      return wb;
    });
  }

  function download(d) {
    return build(d).then(function (wb) { return wb.xlsx.writeBuffer(); }).then(function (buf) {
      var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName(d);
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    });
  }

  function read(file) {
    return lib().then(function (X) {
      return file.arrayBuffer().then(function (buf) {
        var wb = new X.Workbook();
        return wb.xlsx.load(buf).then(function () {
          var ws = wb.getWorksheet('_data');
          if (!ws || ws.getCell(1, 1).value !== 'tax-compare-job') return null;
          var s = '';
          for (var r = 2; ws.getCell(r, 1).value; r++) s += ws.getCell(r, 1).value;
          var d = JSON.parse(s);
          return d && d.app === 'tax-compare' ? d : null;
        });
      });
    });
  }

  window.Excel = { download: download, read: read, build: build, capture: capture };
})();
