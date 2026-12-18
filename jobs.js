/* jobs.js — ผังลูกค้า: ลูกค้าหลายราย แต่ละรายมีหลายงาน
   เก็บในเครื่อง (localStorage ของเบราว์เซอร์นี้) และซิงก์ Google Drive ได้ (drive.js)
   งานหนึ่งงาน = ค่าที่กรอกทั้ง 3 แท็บ เปิดงานแล้วแก้ตัวเลข ระบบบันทึกให้เอง */
(function () {
  'use strict';
  var U = window.UI, h = U.h, $ = U.$;
  var KEY = 'tc-store-v1', CUR = 'tc-current-job';

  var store = load(), cur = null, saveTimer = null, quiet = 0, savedAt = 0, view = 'list', q = '';

  // ---------- ข้อมูล ----------
  function now() { return Date.now(); }
  function newId(p) { return p + now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.clients && s.jobs) return s;
    } catch (e) { /* เริ่มใหม่ */ }
    return { v: 1, clients: [], jobs: [] };
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(store)); }
    catch (e) { flash('บันทึกในเครื่องไม่ได้ พื้นที่ของเบราว์เซอร์เต็ม ลองลบงานที่ไม่ใช้ หรือดาวน์โหลดเป็น Excel เก็บไว้'); }
    if (window.Drive) window.Drive.queue();
  }
  var collator = new Intl.Collator('th');
  function clients() {
    return store.clients.filter(function (c) { return !c.deleted; }).sort(function (a, b) { return collator.compare(a.name, b.name); });
  }
  function jobsOf(cid) {
    return store.jobs.filter(function (j) { return !j.deleted && j.clientId === cid; }).sort(function (a, b) { return b.updated - a.updated; });
  }
  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function client(id) { var c = find(store.clients, id); return c && !c.deleted ? c : null; }
  function job(id) { var j = find(store.jobs, id); return j && !j.deleted ? j : null; }
  function clientByName(name) {
    var n = name.trim().toLowerCase();
    return clients().filter(function (c) { return c.name.trim().toLowerCase() === n; })[0] || null;
  }
  function addClient(name, note) {
    var c = { id: newId('c'), name: name.trim(), note: (note || '').trim(), created: now(), updated: now() };
    store.clients.push(c);
    return c;
  }

  function activeTab() { var t = location.hash.slice(1); return /^(compare|plan|chunk)$/.test(t) ? t : 'compare'; }
  function snapshot() { return { compare: window.CompareTab.getState(), owner: window.OwnerTab.getState(), tab: activeTab() }; }
  function headline() { var v = document.querySelector('#c-verdict .v-main'); return v ? v.textContent.replace(/\s+/g, ' ').trim() : ''; }
  function apply(st) {
    quiet += 1;
    try {
      window.CompareTab.setState(st && st.compare);
      window.OwnerTab.setState(st && st.owner);
      window.App.show(st && st.tab || 'compare');
    } finally { quiet -= 1; }
  }

  // ---------- บันทึกอัตโนมัติ ----------
  function touch() {
    if (quiet || !cur) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveCurrent, 700);
    paintBar('กำลังบันทึก…');
  }
  function saveCurrent() {
    clearTimeout(saveTimer);
    var j = job(cur);
    if (!j) return;
    j.state = snapshot();
    j.summary = headline();
    j.updated = now();
    savedAt = j.updated;
    persist();
    paintBar();
  }
  function open(id) {
    var j = job(id);
    if (!j) return;
    if (cur && cur !== id) saveCurrent();
    cur = id;
    try { localStorage.setItem(CUR, id); } catch (e) { /* ไม่เป็นไร */ }
    apply(j.state);
    savedAt = j.updated;
    paintBar();
  }
  function close() {
    if (cur) saveCurrent();
    cur = null;
    try { localStorage.removeItem(CUR); } catch (e) { /* ไม่เป็นไร */ }
    paintBar();
  }

  // ---------- แถบงานปัจจุบัน ----------
  function fmtDate(t) { return new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function fmtTime(t) { return new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }); }
  function when(t) {
    var d = new Date(t), n = new Date();
    return d.toDateString() === n.toDateString() ? 'วันนี้ ' + fmtTime(t) : fmtDate(t) + ' ' + fmtTime(t);
  }
  function paintBar(state) {
    var j = cur && job(cur), c = j && client(j.clientId), host = $('jb-cur');
    if (j && c) {
      U.fill(host, [
        h('span', { class: 'jb-k', text: 'ลูกค้า' }), h('b', { text: c.name }),
        h('span', { class: 'jb-k', text: 'งาน' }), h('b', { text: j.name }),
        h('span', { class: 'jb-st', text: state || 'บันทึกแล้ว ' + when(savedAt || j.updated) }),
        h('button', { type: 'button', class: 'link-btn sm', text: 'ปิดงานนี้', onclick: close })
      ]);
    } else {
      U.fill(host, [h('span', { class: 'jb-none', text: 'ตัวเลขบนจอยังไม่ได้บันทึกเป็นงานของลูกค้า' })]);
    }
    $('jb-save').hidden = !!j;
    $('jb-new').hidden = !j;
  }

  // ---------- หน้าต่างผังลูกค้า ----------
  var dlg = $('jobs-dlg'), body = $('jobs-body');
  function show(v, arg) {
    view = v || 'list';
    render(arg);
    if (!dlg.open) dlg.showModal();
  }
  function render(arg) {
    $('jobs-drive').hidden = view !== 'list';
    if (view === 'save') return renderSave(arg || {});
    if (view === 'ask') return renderAsk(arg);
    renderList();
  }
  function flash(msg) {
    var el = $('jobs-msg');
    el.textContent = msg;
    el.hidden = !msg;
  }

  function renderList() {
    var list = clients();
    var term = q.trim().toLowerCase();
    var shown = list.filter(function (c) {
      if (!term) return true;
      if ((c.name + ' ' + (c.note || '')).toLowerCase().indexOf(term) >= 0) return true;
      return jobsOf(c.id).some(function (j) { return j.name.toLowerCase().indexOf(term) >= 0; });
    });
    var search = h('input', { type: 'search', class: 'jb-search', placeholder: 'ค้นหาลูกค้าหรือชื่องาน', 'aria-label': 'ค้นหาลูกค้าหรือชื่องาน', value: q });
    search.addEventListener('input', function () { q = search.value; var pos = search.selectionStart; renderList(); var s = body.querySelector('.jb-search'); s.focus(); s.setSelectionRange(pos, pos); });
    var tools = h('div', { class: 'jd-tools' }, [
      search,
      h('button', { type: 'button', class: 'btn sm', text: 'เพิ่มลูกค้า', onclick: function () {
        ask({ title: 'เพิ่มลูกค้า', label: 'ชื่อลูกค้า', hint: 'ชื่อคนหรือชื่อกิจการที่มาปรึกษา', value: '', ok: 'เพิ่มลูกค้า', done: function (v) {
          if (clientByName(v)) return 'มีลูกค้าชื่อนี้อยู่แล้ว';
          addClient(v); persist(); show('list');
        } });
      } }),
      h('button', { type: 'button', class: 'btn ghost sm', text: 'เปิดไฟล์ Excel', onclick: function () { $('jobs-file').click(); } })
    ]);
    var items = shown.map(clientBlock);
    var empty = !list.length
      ? h('div', { class: 'jd-empty' }, [
        h('p', { class: 'jd-empty-t', text: 'ยังไม่มีลูกค้า' }),
        h('p', { text: 'กด "เพิ่มลูกค้า" หรือกรอกตัวเลขบนจอแล้วกด "บันทึกเป็นงาน" ลูกค้าหนึ่งรายเก็บได้หลายงาน เช่น ปีนี้ ปีหน้า หรือแผนแบบต่าง ๆ' })
      ])
      : (!shown.length ? h('p', { class: 'jd-none', text: 'ไม่พบ "' + q + '"' }) : null);
    U.fill(body, [tools, empty, h('div', { class: 'jd-list' }, items)]);
    paintDrive();
  }

  function clientBlock(c) {
    var js = jobsOf(c.id);
    var head = h('div', { class: 'jc-head' }, [
      h('div', {}, [
        h('h3', { class: 'jc-name', text: c.name }),
        h('p', { class: 'jc-meta', text: js.length + ' งาน' + (c.note ? ' · ' + c.note : '') })
      ]),
      h('div', { class: 'jc-act' }, [
        h('button', { type: 'button', class: 'btn sm', text: 'งานใหม่', 'aria-label': 'งานใหม่ของ ' + c.name, onclick: function () { newJob(c.id); } }),
        h('button', { type: 'button', class: 'link-btn sm', text: 'แก้ชื่อ', 'aria-label': 'แก้ชื่อลูกค้า ' + c.name, onclick: function () {
          ask({ title: 'แก้ชื่อลูกค้า', label: 'ชื่อลูกค้า', value: c.name, note: c.note, ok: 'บันทึก', done: function (v, note) {
            var o = clientByName(v);
            if (o && o.id !== c.id) return 'มีลูกค้าชื่อนี้อยู่แล้ว';
            c.name = v.trim(); c.note = (note || '').trim(); c.updated = now(); persist(); paintBar(); show('list');
          } });
        } }),
        h('button', { type: 'button', class: 'link-btn sm danger', text: 'ลบ', 'aria-label': 'ลบลูกค้า ' + c.name, onclick: function () {
          if (!window.confirm('ลบลูกค้า "' + c.name + '" และงานทั้งหมด ' + js.length + ' งาน?\nลบแล้วกู้คืนไม่ได้ ถ้ายังอยากเก็บ ให้ดาวน์โหลดเป็น Excel ก่อน')) return;
          var t = now();
          c.deleted = true; c.updated = t;
          js.forEach(function (j) { j.deleted = true; j.state = null; j.updated = t; if (j.id === cur) close(); });
          persist(); renderList();
        } })
      ])
    ]);
    var rows = js.map(function (j) {
      var isCur = j.id === cur;
      return h('li', { class: 'jj' + (isCur ? ' cur' : '') }, [
        h('div', { class: 'jj-main' }, [
          h('p', { class: 'jj-name' }, [j.name, isCur ? h('span', { class: 'tag', text: 'เปิดอยู่' }) : null]),
          h('p', { class: 'jj-sum', text: (j.summary ? j.summary + ' · ' : '') + 'แก้ล่าสุด ' + when(j.updated) })
        ]),
        h('div', { class: 'jj-act' }, [
          isCur ? null : h('button', { type: 'button', class: 'btn ghost sm', text: 'เปิด', 'aria-label': 'เปิดงาน ' + j.name, onclick: function () { open(j.id); dlg.close(); } }),
          h('button', { type: 'button', class: 'link-btn sm', text: 'Excel', 'aria-label': 'ดาวน์โหลด Excel งาน ' + j.name, onclick: function () { open(j.id); dlg.close(); exportXlsx(); } }),
          h('button', { type: 'button', class: 'link-btn sm', text: 'ทำสำเนา', 'aria-label': 'ทำสำเนางาน ' + j.name, onclick: function () {
            if (j.id === cur) saveCurrent();
            var copy = JSON.parse(JSON.stringify(j));
            copy.id = newId('j'); copy.name = j.name + ' (สำเนา)'; copy.created = copy.updated = now();
            store.jobs.push(copy); persist(); renderList();
          } }),
          h('button', { type: 'button', class: 'link-btn sm', text: 'แก้ชื่อ', 'aria-label': 'แก้ชื่องาน ' + j.name, onclick: function () {
            ask({ title: 'แก้ชื่องาน', label: 'ชื่องาน', value: j.name, ok: 'บันทึก', done: function (v) {
              j.name = v.trim(); j.updated = now(); persist(); paintBar(); show('list');
            } });
          } }),
          h('button', { type: 'button', class: 'link-btn sm danger', text: 'ลบ', 'aria-label': 'ลบงาน ' + j.name, onclick: function () {
            if (!window.confirm('ลบงาน "' + j.name + '" ของ ' + c.name + '?\nลบแล้วกู้คืนไม่ได้')) return;
            if (j.id === cur) close();
            j.deleted = true; j.state = null; j.updated = now(); persist(); renderList();
          } })
        ])
      ]);
    });
    return h('section', { class: 'jc', 'aria-label': c.name }, [head, rows.length ? h('ul', { class: 'jj-list' }, rows) : h('p', { class: 'jd-none', text: 'ยังไม่มีงาน กด "งานใหม่" เพื่อเริ่ม' })]);
  }

  function defaultJobName() { return 'วางแผนภาษี ' + fmtDate(now()); }
  function newJob(cid) {
    if (cur) saveCurrent();
    var j = { id: newId('j'), clientId: cid, name: defaultJobName(), created: now(), updated: now(), state: null, summary: '' };
    store.jobs.push(j);
    cur = null;
    apply(null);
    cur = j.id;
    try { localStorage.setItem(CUR, j.id); } catch (e) { /* ไม่เป็นไร */ }
    saveCurrent();
    dlg.close();
    window.App.say('compare', 'เปิดงานใหม่ของ ' + client(cid).name + ' แล้ว ตัวเลขกลับเป็นค่าเริ่มต้น');
  }

  /** บันทึกตัวเลขบนจอเป็นงานของลูกค้า */
  function renderSave(o) {
    var list = clients();
    var sel = h('select', { id: 'js-client' }, [h('option', { value: '', text: list.length ? '— เลือกลูกค้า —' : '— ยังไม่มีลูกค้า —' })]
      .concat(list.map(function (c) { return h('option', { value: c.id, text: c.name }); }))
      .concat([h('option', { value: '+', text: '+ ลูกค้าใหม่' })]));
    sel.value = o.clientId || (list.length ? '' : '+');
    var nameIn = h('input', { id: 'js-new', type: 'text', autocomplete: 'off', placeholder: 'ชื่อคนหรือชื่อกิจการ' });
    var newWrap = h('div', { class: 'field' }, [h('label', { class: 'f-label', for: 'js-new', text: 'ชื่อลูกค้าใหม่' }), nameIn]);
    var jobIn = h('input', { id: 'js-job', type: 'text', autocomplete: 'off', value: o.jobName || defaultJobName() });
    var err = h('p', { class: 'jd-err', role: 'alert' });
    function sync() { newWrap.hidden = sel.value !== '+'; }
    sel.addEventListener('change', function () { sync(); if (sel.value === '+') nameIn.focus(); });
    sync();
    var form = h('form', { class: 'jd-form' }, [
      h('h3', { text: 'บันทึกตัวเลขบนจอเป็นงาน' }),
      h('p', { class: 'sub', text: 'เก็บค่าที่กรอกทั้ง 3 แท็บ หลังบันทึกแล้ว แก้ตัวเลขต่อได้เลย ระบบบันทึกให้เอง' }),
      h('div', { class: 'field' }, [h('label', { class: 'f-label', for: 'js-client', text: 'ลูกค้า' }), sel]),
      newWrap,
      h('div', { class: 'field' }, [h('label', { class: 'f-label', for: 'js-job', text: 'ชื่องาน' }), jobIn]),
      err,
      h('div', { class: 'jd-foot' }, [
        h('button', { type: 'submit', class: 'btn', text: 'บันทึก' }),
        h('button', { type: 'button', class: 'btn ghost', text: 'ยกเลิก', onclick: function () { o.back ? show('list') : dlg.close(); } })
      ])
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var cid = sel.value, c;
      if (!cid) { err.textContent = 'เลือกลูกค้า หรือเลือก "+ ลูกค้าใหม่"'; sel.focus(); return; }
      if (cid === '+') {
        var nm = nameIn.value.trim();
        if (!nm) { err.textContent = 'ใส่ชื่อลูกค้าใหม่'; nameIn.focus(); return; }
        c = clientByName(nm) || addClient(nm);
      } else c = client(cid);
      var jn = jobIn.value.trim() || defaultJobName();
      var j = { id: newId('j'), clientId: c.id, name: jn, created: now(), updated: now(), state: null, summary: '' };
      store.jobs.push(j);
      cur = j.id;
      try { localStorage.setItem(CUR, j.id); } catch (e2) { /* ไม่เป็นไร */ }
      saveCurrent();
      dlg.close();
      window.App.say(activeTab(), 'บันทึกเป็นงาน ' + jn + ' ของ ' + c.name + ' แล้ว');
    });
    U.fill(body, [form]);
    (sel.value === '+' ? nameIn : sel).focus();
  }

  /** กล่องถามข้อความบรรทัดเดียว (แทน prompt ของเบราว์เซอร์) */
  function ask(o) { show('ask', o); }
  function renderAsk(o) {
    var input = h('input', { id: 'ja-in', type: 'text', autocomplete: 'off', value: o.value || '' });
    var noteIn = o.note !== undefined ? h('input', { id: 'ja-note', type: 'text', autocomplete: 'off', value: o.note || '', placeholder: 'เช่น เบอร์โทร ใครแนะนำมา' }) : null;
    var err = h('p', { class: 'jd-err', role: 'alert' });
    var form = h('form', { class: 'jd-form' }, [
      h('h3', { text: o.title }),
      h('div', { class: 'field' }, [h('label', { class: 'f-label', for: 'ja-in', text: o.label }), input, o.hint ? h('p', { class: 'f-hint', text: o.hint }) : null]),
      noteIn ? h('div', { class: 'field' }, [h('label', { class: 'f-label', for: 'ja-note', text: 'หมายเหตุ' }), noteIn]) : null,
      err,
      h('div', { class: 'jd-foot' }, [
        h('button', { type: 'submit', class: 'btn', text: o.ok || 'ตกลง' }),
        h('button', { type: 'button', class: 'btn ghost', text: 'ยกเลิก', onclick: function () { show('list'); } })
      ])
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = input.value.trim();
      if (!v) { err.textContent = 'ใส่' + o.label; input.focus(); return; }
      var bad = o.done(v, noteIn ? noteIn.value : undefined);
      if (bad) { err.textContent = bad; input.focus(); }
    });
    U.fill(body, [form]);
    input.focus();
    input.select();
  }

  // ---------- Excel ----------
  function exportXlsx() {
    if (cur) saveCurrent();
    var j = cur && job(cur), c = j && client(j.clientId);
    var btn = $('jb-xlsx');
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = 'กำลังสร้าง Excel…';
    window.Excel.download({
      client: c ? { id: c.id, name: c.name, note: c.note || '' } : null,
      job: j ? { id: j.id, name: j.name, created: j.created, updated: j.updated } : null,
      state: snapshot()
    }).then(function () {
      window.App.say(activeTab(), 'ดาวน์โหลด Excel แล้ว');
    }, function (e) {
      window.alert('สร้าง Excel ไม่ได้: ' + (e && e.message || e));
    }).then(function () { btn.disabled = false; btn.textContent = old; });
  }

  function importXlsx(file) {
    window.Excel.read(file).then(function (d) {
      if (!d || !d.state) throw new Error('ไฟล์นี้ไม่ได้สร้างจากเครื่องมือนี้ หรือไม่มีข้อมูลงานอยู่ในไฟล์');
      var c = (d.client && client(d.client.id)) || (d.client && clientByName(d.client.name));
      if (!c) {
        var nm = d.client && d.client.name;
        if (!nm) nm = window.prompt('ไฟล์นี้ยังไม่ได้ผูกกับลูกค้า ใส่ชื่อลูกค้าที่จะเก็บงานนี้', '') || '';
        if (!nm.trim()) return;
        c = clientByName(nm) || addClient(nm, d.client && d.client.note);
        if (d.client && d.client.id && !find(store.clients, d.client.id)) c.id = d.client.id;
      }
      var j = d.job && find(store.jobs, d.job.id);
      if (j && !j.deleted) {
        if (!window.confirm('มีงาน "' + j.name + '" อยู่แล้ว (แก้ล่าสุด ' + when(j.updated) + ')\nแทนที่ด้วยตัวเลขจากไฟล์ Excel นี้?')) return;
      } else {
        j = { id: d.job && d.job.id && !find(store.jobs, d.job.id) ? d.job.id : newId('j'), created: now() };
        store.jobs.push(j);
      }
      j.deleted = false;
      j.clientId = c.id;
      j.name = (d.job && d.job.name) || ('จากไฟล์ Excel ' + fmtDate(now()));
      j.state = d.state;
      j.updated = now();
      persist();
      cur = null;
      open(j.id);
      saveCurrent();
      if (dlg.open) dlg.close();
      window.App.say(activeTab(), 'เปิดงานจากไฟล์ Excel แล้ว');
    }).catch(function (e) { window.alert('เปิดไฟล์ไม่ได้: ' + (e && e.message || e)); });
  }

  // ---------- Drive ----------
  function paintDrive() {
    var host = $('jobs-drive');
    if (!host || !window.Drive) return;
    var d = window.Drive.info();
    var kids = [h('h3', { text: 'ซิงก์ Google Drive' })];
    if (!d.ready) {
      kids.push(h('p', { class: 'sub', text: 'ยังไม่ได้ตั้งค่าการเชื่อม Google Drive ของเว็บนี้ งานเก็บอยู่ในเบราว์เซอร์นี้เท่านั้น ดาวน์โหลดเป็น Excel เก็บไว้ได้' }));
    } else if (!d.on) {
      kids.push(h('p', { class: 'sub', text: 'งานเก็บอยู่ในเบราว์เซอร์นี้เท่านั้น เชื่อม Drive แล้วผังลูกค้าจะเก็บในโฟลเดอร์ "' + d.folder + '" ของ Drive คุณ และเปิดจากเครื่องอื่นได้' }));
      kids.push(h('button', { type: 'button', class: 'btn ghost sm', text: 'เชื่อม Google Drive', onclick: function () { window.Drive.connect(); } }));
    } else {
      kids.push(h('p', { class: 'sub' }, [d.email ? 'เชื่อมกับ ' + d.email + ' · ' : '', d.text]));
      kids.push(h('div', { class: 'jd-row' }, [
        h('button', { type: 'button', class: 'btn ghost sm', text: 'ซิงก์ตอนนี้', disabled: d.busy ? 'disabled' : null, onclick: function () { window.Drive.syncNow(true); } }),
        h('button', { type: 'button', class: 'link-btn sm', text: 'เลิกเชื่อม', onclick: function () {
          if (window.confirm('เลิกเชื่อม Google Drive? งานในเครื่องนี้และใน Drive ยังอยู่ครบ')) window.Drive.disconnect();
        } })
      ]));
    }
    U.fill(host, kids);
  }
  function paintDriveBar() {
    var el = $('jb-drive');
    if (!window.Drive) { el.hidden = true; return; }
    var d = window.Drive.info();
    el.hidden = !d.ready;
    el.textContent = !d.on ? 'ซิงก์ Google Drive' : d.short;
    el.classList.toggle('warn', d.on && d.state === 'err');
  }

  /** รวมผังลูกค้าจาก Drive เข้ากับในเครื่อง: รายการเดียวกันใช้ฉบับที่แก้ล่าสุด รายการที่ลบแล้วก็นับ */
  function mergeRemote(remote) {
    var localNewer = false, changedCur = false;
    ['clients', 'jobs'].forEach(function (k) {
      var mine = {}, theirs = {};
      store[k].forEach(function (x) { mine[x.id] = x; });
      ((remote && remote[k]) || []).forEach(function (x) {
        theirs[x.id] = x;
        var m = mine[x.id];
        if (!m) { store[k].push(x); if (k === 'jobs' && x.id === cur) changedCur = true; }
        else if ((x.updated || 0) > (m.updated || 0)) {
          store[k][store[k].indexOf(m)] = x;
          if (k === 'jobs' && x.id === cur) changedCur = true;
        }
      });
      store[k].forEach(function (x) { var t = theirs[x.id]; if (!t || (x.updated || 0) > (t.updated || 0)) localNewer = true; });
    });
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* แจ้งตอนบันทึกครั้งหน้า */ }
    if (changedCur) {
      var j = job(cur);
      if (j) { apply(j.state); savedAt = j.updated; } else close();
    }
    paintBar();
    if (dlg.open && view === 'list') renderList();
    return { upload: localNewer || !remote, data: store };
  }

  // ---------- เริ่ม ----------
  $('jb-list').addEventListener('click', function () { flash(''); show('list'); });
  $('jb-save').addEventListener('click', function () { flash(''); show('save'); });
  $('jb-new').addEventListener('click', function () {
    var j = cur && job(cur);
    if (j) newJob(j.clientId);
  });
  $('jb-xlsx').addEventListener('click', exportXlsx);
  $('jb-drive').addEventListener('click', function () {
    var d = window.Drive.info();
    if (!d.on) { flash(''); show('list'); window.Drive.connect(); } else window.Drive.syncNow(true);
  });
  $('jobs-close').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  $('jobs-file').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (f) importXlsx(f);
  });
  window.addEventListener('beforeunload', function () { if (saveTimer) saveCurrent(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && saveTimer) saveCurrent(); });

  window.Jobs = {
    touch: touch, mergeRemote: mergeRemote, data: function () { return store; },
    paintDrive: function () { paintDriveBar(); if (dlg.open && view === 'list') paintDrive(); },
    current: function () { var j = cur && job(cur); return j ? { job: j, client: client(j.clientId) } : null; }
  };

  var last = null;
  try { last = localStorage.getItem(CUR); } catch (e) { /* ไม่เป็นไร */ }
  if (last && job(last)) open(last); else paintBar();
  paintDriveBar();
})();
