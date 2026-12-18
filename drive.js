/* drive.js — ซิงก์ผังลูกค้ากับ Google Drive ของผู้ใช้เอง
   ไฟล์เดียว "ผังลูกค้า.json" ในโฟลเดอร์ "บุคคล หรือ นิติบุคคล" ขอสิทธิ์ drive.file จึงเห็นเฉพาะไฟล์ที่เว็บนี้สร้าง
   เข้าสู่ระบบด้วย Google Identity Services (token ในหน่วยความจำ หมดอายุราว 1 ชั่วโมง กดซิงก์อีกครั้งเพื่อต่ออายุ)
   ไม่มีเซิร์ฟเวอร์ของเรา ข้อมูลวิ่งระหว่างเบราว์เซอร์กับ Google โดยตรง */
(function () {
  'use strict';
  // OAuth client แบบ Web application ต้องมี https://tpnaudit.github.io ใน Authorized JavaScript origins
  var CLIENT_ID = '';
  var SCOPE = 'https://www.googleapis.com/auth/drive.file';
  var FOLDER = 'บุคคล หรือ นิติบุคคล', NAME = 'ผังลูกค้า.json', LS = 'tc-drive';
  var API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files';

  var I = read(), tok = '', exp = 0, tc = null, busy = false, again = false, timer = null, state = I.on ? 'need' : 'off', msg = '';

  function read() { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } }
  function write() { try { localStorage.setItem(LS, JSON.stringify(I)); } catch (e) { /* ไม่เป็นไร */ } }
  function paint() { if (window.Jobs) window.Jobs.paintDrive(); }
  function hhmm(t) { return new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }); }

  function loadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    return new Promise(function (ok, bad) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok;
      s.onerror = function () { bad(new Error('โหลดหน้าเข้าสู่ระบบ Google ไม่ได้ ตรวจอินเทอร์เน็ต')); };
      document.head.appendChild(s);
    });
  }
  function token() {
    return loadGis().then(function () {
      return new Promise(function (ok, bad) {
        if (!tc) tc = google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPE, callback: function () {} });
        tc.callback = function (r) {
          if (r.error) return bad(new Error(r.error === 'access_denied' ? 'ไม่ได้อนุญาตให้เข้าถึง Drive' : r.error));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return bad(new Error('ต้องติ๊กอนุญาตให้เข้าถึงไฟล์ใน Drive'));
          tok = r.access_token; exp = Date.now() + (Number(r.expires_in) - 120) * 1000; ok();
        };
        tc.error_callback = function (e) { bad(new Error(e && e.type === 'popup_closed' ? 'ปิดหน้าต่างเข้าสู่ระบบก่อนเสร็จ' : 'เปิดหน้าต่างเข้าสู่ระบบ Google ไม่ได้ (เบราว์เซอร์อาจบล็อกป๊อปอัป)')); };
        tc.requestAccessToken({ prompt: I.on ? '' : 'consent', login_hint: I.email || undefined });
      });
    });
  }
  function live() { return tok && Date.now() < exp; }
  function api(url, opt) {
    opt = opt || {};
    opt.headers = opt.headers || {};
    opt.headers.Authorization = 'Bearer ' + tok;
    return fetch(url, opt).then(function (r) {
      if (r.status === 401) { tok = ''; throw new Error('การเข้าสู่ระบบหมดอายุ กดซิงก์อีกครั้ง'); }
      if (!r.ok) return r.text().then(function (t) { throw new Error('Google Drive ตอบ ' + r.status + (t ? ': ' + t.slice(0, 160) : '')); });
      return r;
    });
  }
  function json(url, opt) { return api(url, opt).then(function (r) { return r.json(); }); }
  function q(s) { return encodeURIComponent(s); }

  function folder() {
    if (I.folderId) {
      return json(API + '/' + I.folderId + '?fields=id,trashed').then(function (f) { if (f.trashed) throw 0; return f.id; })
        .catch(function () { I.folderId = ''; I.fileId = ''; return folder(); });
    }
    return json(API + '?spaces=drive&fields=files(id)&q=' + q("mimeType='application/vnd.google-apps.folder' and name='" + FOLDER + "' and trashed=false"))
      .then(function (l) {
        if (l.files.length) return l.files[0].id;
        return json(API + '?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }) }).then(function (f) { return f.id; });
      })
      .then(function (id) { I.folderId = id; write(); return id; });
  }
  function file(fid) {
    if (I.fileId) {
      return json(API + '/' + I.fileId + '?fields=id,trashed').then(function (f) { if (f.trashed) throw 0; return f.id; })
        .catch(function () { I.fileId = ''; return file(fid); });
    }
    return json(API + '?spaces=drive&fields=files(id)&orderBy=modifiedTime desc&q=' + q("name='" + NAME + "' and '" + fid + "' in parents and trashed=false"))
      .then(function (l) { I.fileId = l.files.length ? l.files[0].id : ''; write(); return I.fileId; });
  }
  function upload(fid, id, data) {
    var body = JSON.stringify(data);
    if (id) return json(UP + '/' + id + '?uploadType=media&fields=id', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: body });
    var b = 'tc' + Math.random().toString(36).slice(2);
    var meta = JSON.stringify({ name: NAME, parents: [fid], mimeType: 'application/json' });
    var multi = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + b + '\r\nContent-Type: application/json\r\n\r\n' + body + '\r\n--' + b + '--';
    return json(UP + '?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: multi })
      .then(function (f) { I.fileId = f.id; write(); return f; });
  }

  function syncNow(interactive) {
    if (!CLIENT_ID || !I.on) return Promise.resolve();
    if (busy) { again = true; return Promise.resolve(); }
    var start = live() ? Promise.resolve() : (interactive ? token() : Promise.reject(new Error('need')));
    busy = true; state = 'busy'; paint();
    return start.then(function () { return folder(); }).then(function (fid) {
      return file(fid).then(function (id) {
        var get = id ? json(API + '/' + id + '?alt=media') : Promise.resolve(null);
        return get.then(function (remote) {
          var m = window.Jobs.mergeRemote(remote);
          if (m.upload) return upload(fid, id, m.data);
        });
      });
    }).then(function () {
      I.at = Date.now(); write(); state = 'ok'; msg = '';
    }, function (e) {
      if (e && e.message === 'need') { state = 'need'; msg = ''; }
      else { state = live() ? 'err' : 'need'; msg = e && e.message || String(e); }
    }).then(function () {
      busy = false; paint();
      if (again) { again = false; queue(); }
    });
  }
  function queue() {
    if (!CLIENT_ID || !I.on) return;
    clearTimeout(timer);
    if (!live()) { state = 'need'; paint(); return; }
    timer = setTimeout(function () { syncNow(false); }, 2500);
  }
  function connect() {
    if (!CLIENT_ID) return;
    msg = ''; state = 'busy'; paint();
    token().then(function () {
      return json('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)').then(function (a) {
        I.on = true; I.email = a.user && a.user.emailAddress || ''; write();
      });
    }).then(function () { return syncNow(true); }, function (e) {
      state = I.on ? 'err' : 'off'; msg = e && e.message || String(e);
      paint();
      window.alert('เชื่อม Google Drive ไม่ได้: ' + msg);
    });
  }
  function disconnect() {
    if (tok && window.google && google.accounts) google.accounts.oauth2.revoke(tok, function () {});
    tok = ''; exp = 0; I = {}; write(); state = 'off'; msg = ''; paint();
  }
  function info() {
    var text = state === 'busy' ? 'กำลังซิงก์…'
      : state === 'ok' ? 'ซิงก์ล่าสุด ' + hhmm(I.at)
      : state === 'err' ? 'ซิงก์ไม่สำเร็จ: ' + msg
      : state === 'need' ? (msg ? msg + ' · ' : '') + 'กด "ซิงก์ตอนนี้" เพื่อดึงงานล่าสุดและส่งงานขึ้น Drive' + (I.at ? ' (ซิงก์ล่าสุด ' + new Date(I.at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' ' + hhmm(I.at) + ')' : '')
      : '';
    var short = state === 'busy' ? 'Drive: กำลังซิงก์…' : state === 'ok' ? 'Drive: ซิงก์แล้ว ' + hhmm(I.at) : state === 'err' ? 'Drive: ซิงก์ไม่สำเร็จ กดลองใหม่' : 'Drive: กดเพื่อซิงก์';
    return { ready: !!CLIENT_ID, on: !!I.on, email: I.email || '', folder: FOLDER, state: state, busy: busy, text: text, short: short };
  }

  window.Drive = { queue: queue, connect: connect, syncNow: syncNow, disconnect: disconnect, info: info };
})();
