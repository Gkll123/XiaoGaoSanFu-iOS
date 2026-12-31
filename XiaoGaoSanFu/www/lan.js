/* ============================================================
 * lan.js v3 —— 主动探测 + 直连口令 + 离线共享包 + 左滑删已收录
 * 依赖：window.AndroidLan（LanBridge）、window.AndroidFile（FileBridge）、window.__APP
 * 保留原 publish/collect/entries 全部能力，新增：
 *   1) 主动探测：直接 HTTP 扫本网段 /ping，不靠 UDP 广播（热点 AP 隔离也探得到）
 *   2) 直连/口令：填对方地址或 SANFU:// 口令，一步 ping + /pull 合并
 *   3) 离线共享包：导出 Download/小高学三副_共享包.json，互传/微信/蓝牙发给对方导入
 *   4) 已收录记录左滑（或点一下）删除，可一键恢复
 * ============================================================ */
(function () {
  'use strict';
  var CFG = '__lan_cfg', HID = '__lan_hidden';
  var B = null;
  function bridge() { if (B) return B; try { B = window.AndroidLan || null; } catch (e) { B = null; } return B; }
  function hasNative() { return !!bridge(); }
  function cfg() { try { return JSON.parse(localStorage.getItem(CFG) || '{}') || {}; } catch (e) { return {}; } }
  function setCfg(o) { try { localStorage.setItem(CFG, JSON.stringify(o || {})); } catch (e) {} }
  function hidden() { try { return JSON.parse(localStorage.getItem(HID) || '[]') || []; } catch (e) { return []; } }
  function setHidden(a) { try { localStorage.setItem(HID, JSON.stringify(a || [])); } catch (e) {} }
  function fileBridge() { try { return window.AndroidFile || null; } catch (e) { return null; } }
  function app() { try { return window.__APP || null; } catch (e) { return null; } }
  function toast(m) { var A = app(); try { if (A && A.toast) A.toast(m); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function $(id) { return document.getElementById(id); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtTime(t) { if (!t) return '-'; var d = new Date(t); return (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }

  /* ---------------- 记录组装 / 合并 ---------------- */
  function payloadOf() {
    var A = app(); if (!A || !A.S) return null;
    var S = A.S, ans = 0, wr = 0, nt = 0, fv = 0;
    Object.keys(S.user || {}).forEach(function (k) {
      var u = S.user[k] || {};
      ans += Object.keys(u.answers || {}).length;
      wr += Object.keys(u.wrong || {}).length;
      nt += Object.keys(u.notes || {}).length;
      fv += (u.fav || []).length;
    });
    return {
      app: '小高学三副', v: 7, at: new Date().toISOString(), subj: S.subj,
      user: S.user, history: S.history, log: S.log, settings: S.settings,
      lastPractice: S.lastPractice, blocked: S.blocked, sets: S.sets,
      stats: { answers: ans, wrong: wr, notes: nt, fav: fv, exams: (S.history || []).length }
    };
  }
  function weightOf(user) {
    var ans = 0, wr = 0;
    Object.keys(user || {}).forEach(function (k) { var u = user[k] || {}; ans += Object.keys(u.answers || {}).length; wr += Object.keys(u.wrong || {}).length; });
    return ans + wr;
  }
  function hkey(h) { try { return JSON.stringify([h && h.k, h && h.i, h && h.at, h && h.score]); } catch (e) { return 'r' + Math.random(); } }
  function mergeInto(base, d) {
    if (!base) base = { app: '小高学三副', v: 7, user: {}, history: [], log: {}, settings: {}, blocked: {}, sets: [] };
    if (!d) return base;
    base.user = base.user || {};
    Object.keys(d.user || {}).forEach(function (k) {
      var nu = d.user[k] || {}, u = base.user[k] || (base.user[k] = { answers: {}, wrong: {}, fav: [], notes: {} });
      u.answers = Object.assign({}, u.answers || {}, nu.answers || {});
      u.wrong = Object.assign({}, u.wrong || {}, nu.wrong || {});
      u.notes = Object.assign({}, u.notes || {}, nu.notes || {});
      var fav = (u.fav || []).slice();
      (nu.fav || []).forEach(function (id) { if (fav.indexOf(id) < 0) fav.push(id); });
      u.fav = fav;
    });
    var seen = {}, hh = [];
    (base.history || []).forEach(function (h) { var k = hkey(h); if (!seen[k]) { seen[k] = 1; hh.push(h); } });
    (d.history || []).forEach(function (h) { var k = hkey(h); if (!seen[k]) { seen[k] = 1; hh.push(h); } });
    hh.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    base.history = hh;
    base.log = base.log || {};
    Object.keys(d.log || {}).forEach(function (k) {
      var v = d.log[k], o = base.log[k];
      if (typeof v === 'number') base.log[k] = Math.max(typeof o === 'number' ? o : 0, v);
      else if (o == null) base.log[k] = v;
    });
    base.settings = Object.assign({}, base.settings || {}, d.settings || {});
    base.blocked = Object.assign({}, base.blocked || {}, d.blocked || {});
    var ss = (base.sets || []).slice(), sn = {};
    ss.forEach(function (x) { if (x && x.name) sn[x.name] = 1; });
    (d.sets || []).forEach(function (x) { if (x && Array.isArray(x.items) && !sn[x.name]) { sn[x.name] = 1; ss.push(x); } });
    base.sets = ss;
    if (d.subj) base.subj = d.subj;
    if (d.lastPractice && (!base.lastPractice || (d.lastPractice.at || 0) > (base.lastPractice.at || 0))) base.lastPractice = d.lastPractice;
    return base;
  }
  function mergeWithLocal(pay) {
    var A = app(); if (!A || !A.applyBackup) return false;
    var local = payloadOf(); if (!local) return false;
    try { A.applyBackup(JSON.stringify(mergeInto(JSON.parse(JSON.stringify(local)), pay))); return true; } catch (e) { return false; }
  }

  /* ---------------- 左滑删除已收录 ---------------- */
  function deleteEntry(entry) {
    if (!entry || !entry.devId) return;
    var h = hidden();
    if (h.indexOf(String(entry.devId)) < 0) h.push(String(entry.devId));
    setHidden(h);
    toast('已删除收录：' + (entry.name || entry.devId));
    var wrap = $('lan-panel'); if (wrap) refreshEntries(wrap);
  }
  function bindSwipeDelete(row, entry) {
    var x0 = null, y0 = null, moved = false;
    row.style.position = 'relative'; row.style.overflow = 'hidden';
    var del = document.createElement('div');
    del.textContent = '删除';
    del.style.cssText = 'position:absolute;right:0;top:0;bottom:0;width:72px;background:var(--bad,#e74c3c);color:#fff;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;transform:translateX(100%);transition:transform .16s';
    var front = document.createElement('div');
    front.style.cssText = 'position:relative;z-index:1;background:var(--card);transition:transform .16s';
    while (row.firstChild) front.appendChild(row.firstChild);
    row.appendChild(del); row.appendChild(front);
    function openDel() { front.style.transform = 'translateX(-72px)'; del.style.transform = 'translateX(0)'; del.onclick = function () { deleteEntry(entry); }; }
    row.addEventListener('touchstart', function (e) { if (e.touches.length !== 1) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; moved = false; }, { passive: true });
    row.addEventListener('touchmove', function (e) {
      if (x0 == null || e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return;
      moved = true;
      var t = Math.max(-72, Math.min(0, dx));
      front.style.transform = 'translateX(' + t + 'px)';
      del.style.transform = 'translateX(' + (t <= -60 ? '0' : (100 + t) + '%') + ')';
    }, { passive: true });
    row.addEventListener('touchend', function (e) {
      if (x0 == null) return;
      var dx = (e.changedTouches[0] ? e.changedTouches[0].clientX : x0) - x0;
      x0 = null;
      if (dx <= -48) openDel();
      else { front.style.transform = 'translateX(0)'; del.style.transform = 'translateX(100%)'; }
    }, { passive: true });
    front.onclick = function () { if (moved) return; openDel(); };
  }

  /* ---------------- 离线共享包（完全不依赖网络） ---------------- */
  var SHARE_FILE = '小高学三副_共享包.json';
  var SHARE_PATH = '/sdcard/Download/' + SHARE_FILE;
  function exportSharePack() {
    var F = fileBridge();
    if (!F || typeof F.saveTextOverwrite !== 'function') { toast('文件桥不可用'); return; }
    var p = payloadOf(); if (!p) { toast('本机数据未就绪'); return; }
    var info = {}; try { info = JSON.parse(bridge().info() || '{}'); } catch (e) {}
    var pack = { kind: 'sanfu-share-pack', v: 1, at: Date.now(), from: info.name || info.devId || '本机', payload: p };
    var ok = false;
    try { ok = !!F.saveTextOverwrite(SHARE_FILE, JSON.stringify(pack)); } catch (e) {}
    toast(ok ? ('已导出 Download/' + SHARE_FILE + '，用互传/微信/蓝牙发给对方') : '导出失败，检查存储权限');
  }
  function importSharePack() {
    var F = fileBridge();
    if (!F || typeof F.readText !== 'function') { toast('文件桥不可用'); return; }
    var raw = '';
    try { raw = F.readText(SHARE_PATH) || ''; } catch (e) {}
    if (!raw) {
      try {
        var list = JSON.parse(F.listBackups() || '[]') || [];
        for (var i = 0; i < list.length; i++) {
          if (String(list[i].name || '').indexOf('共享包') >= 0) { raw = F.readText(list[i].path || list[i].uri || SHARE_PATH) || ''; break; }
        }
      } catch (e) {}
    }
    if (!raw) { toast('Download 里没找到 ' + SHARE_FILE + '，先让对方导出并传过来'); return; }
    var obj; try { obj = JSON.parse(raw); } catch (e) { toast('共享包格式不对'); return; }
    var pay = obj && obj.payload ? obj.payload : obj;
    if (!pay || !pay.user) { toast('共享包内容不完整'); return; }
    toast(mergeWithLocal(pay) ? ('已合并共享包：' + (obj.from || '对方') + ' 的记录') : '合并失败');
  }

  /* ---------------- HTTP 小工具 ---------------- */
  function fetchJson(url, method, body, timeoutMs) {
    return new Promise(function (resolve) {
      var xhr = new XMLHttpRequest(), done = false;
      var t = setTimeout(function () { if (!done) { done = true; try { xhr.abort(); } catch (e) {} resolve(null); } }, timeoutMs || 1800);
      xhr.onreadystatechange = function () {
        if (done || xhr.readyState !== 4) return;
        done = true; clearTimeout(t);
        if (xhr.status !== 200 && xhr.status !== 0) { resolve(null); return; }
        try { resolve(JSON.parse(xhr.responseText)); } catch (e) { resolve(null); }
      };
      xhr.onerror = xhr.ontimeout = function () { if (!done) { done = true; clearTimeout(t); resolve(null); } };
      try { xhr.open(method || 'GET', url, true); xhr.send(body || null); } catch (e) { clearTimeout(t); resolve(null); }
    });
  }
  function parseUrl(raw) {
    var u = /^SANFU:\/\//i.test(raw) ? raw.replace(/^SANFU:\/\//i, 'http://') : raw;
    if (!/^http:\/\//i.test(u)) u = 'http://' + u;
    u = u.replace(/\/+$/, '');
    var mm = /^https?:\/\/([^:/]+)(?::(\d+))?/.exec(u);
    if (!mm) return null;
    return { ip: mm[1], port: parseInt(mm[2] || '38080', 10), base: u };
  }
  function pullFromUrl(base, ip, port, name) {
    return fetchJson(base + '/pull', 'GET', null, 4000).then(function (pull) {
      var n = 0, mine = '';
      try { mine = bridge().devId(); } catch (e) {}
      if (pull && pull.ok) {
        (pull.entries || []).forEach(function (e) {
          if (e && e.devId !== mine && e.payload && e.payload.user) { if (mergeWithLocal(e.payload)) n++; }
        });
      }
      return n;
    });
  }

  /* ---------------- 主动探测：HTTP 扫本网段，不靠 UDP 广播 ---------------- */
  function activeProbe(done) {
    var B = bridge(); if (!B) { done([]); return; }
    var known = []; try { known = JSON.parse(B.peers() || '[]'); } catch (e) {}
    var info = {}; try { info = JSON.parse(B.info() || '{}'); } catch (e) {}
    var selfIp = String(info.ip || '');
    var ips = [], m = /^(\d+\.\d+\.\d+)\.(\d+)$/.exec(selfIp);
    if (m) { for (var i = 1; i <= 254; i++) ips.push(m[1] + '.' + i); }
    ['192.168.43.1', '192.168.137.1', '172.20.10.1', '192.168.4.1'].forEach(function (x) { if (ips.indexOf(x) < 0) ips.push(x); });
    known.forEach(function (p) { if (p && p.ip && ips.indexOf(p.ip) < 0) ips.push(p.ip); });
    ips = ips.slice(0, 80);
    var found = [], left = ips.length, finished = false;
    function finish() { if (!finished) { finished = true; done(found); } }
    if (!left) { finish(); return; }
    ips.forEach(function (ip) {
      fetchJson('http://' + ip + ':38080/ping', 'GET', null, 420).then(function (g) {
        if (g && g.app === 'sanfu-lan') {
          try { B.addPeer(ip, g.port || 38080, g.name || ip); } catch (e) {}
          found.push({ ip: ip, port: g.port || 38080, name: g.name || ip, devId: g.devId || '', group: g.group || '', entries: g.entries || 0 });
        }
      }).then(function () { if (--left <= 0) finish(); });
    });
    setTimeout(finish, 4500);
  }

  /* ---------------- 直连 / 口令 ---------------- */
  function directConnect() {
    var A = app(); if (!A || !A.sheet) return;
    A.sheet('直连设备', function (card, m2) {
      var box = document.createElement('div');
      box.style.cssText = 'font-size:13px;line-height:1.8';
      var info = {}; try { info = JSON.parse(bridge().info() || '{}'); } catch (e) {}
      var code = 'SANFU://' + (info.ip || '127.0.0.1') + ':' + (info.port || 38080) + '?g=' + encodeURIComponent(info.group || 'default');
      box.innerHTML =
        '<div style="color:var(--sub);margin-bottom:10px">两台手机连同一个热点/Wi-Fi 即可。把「我的直连口令」发给对方，或填对方发来的地址。</div>' +
        '<div style="margin-bottom:9px"><b>我的直连口令</b><div style="font-family:monospace;font-size:12px;color:var(--brand);word-break:break-all;padding:8px;background:var(--bg);border:1px solid var(--line);border-radius:8px;margin-top:4px" id="lan-code">' + esc(code) + '</div></div>' +
        '<div style="margin-bottom:9px"><b>对方地址 / 口令</b><input id="lan-remote" style="width:100%;height:38px;box-sizing:border-box;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:0 10px;color:var(--text);font-size:13px" placeholder="http://192.168.43.2:38080/ 或 SANFU://192.168.43.2:38080"></div>' +
        '<button class="btn btn-primary" id="lan-go" style="width:100%;height:40px">连接并合并</button>';
      card.appendChild(box);
      box.querySelector('#lan-go').onclick = function () {
        var raw = (box.querySelector('#lan-remote').value || '').trim();
        if (!raw) { toast('先填对方地址'); return; }
        var u = parseUrl(raw);
        if (!u) { toast('地址格式不对'); return; }
        fetchJson(u.base + '/ping', 'GET', null, 1800).then(function (ping) {
          if (!ping || ping.app !== 'sanfu-lan') { toast('连不上对方，确认两台机在同一热点且对方已开启共享'); return; }
          try { bridge().addPeer(u.ip, ping.port || u.port, ping.name || u.ip); } catch (e) {}
          return pullFromUrl(u.base, u.ip, ping.port || u.port, ping.name).then(function (n) {
            toast('直连成功：合并 ' + n + ' 份');
            if (m2 && m2.remove) m2.remove();
            openPanel();
          });
        });
      };
    });
  }

  /* ---------------- 面板 ---------------- */
  var busy = false;
  function openPanel() {
    var A = app(); if (!A || !A.sheet) { toast('界面未就绪'); return; }
    A.sheet('共享刷题记录', function (card, mask) { card.innerHTML = ''; card.appendChild(renderPanel(mask)); });
  }
  function renderPanel(mask) {
    var wrap = document.createElement('div'); wrap.id = 'lan-panel';
    if (!hasNative()) { wrap.innerHTML = '<div class="lan-warn">当前环境未注入局域网原生桥。</div>'; return wrap; }
    var info = {}; try { info = JSON.parse(bridge().info() || '{}'); } catch (e) {}
    wrap.innerHTML =
      '<style>' +
      '#lan-panel{font-size:13.5px}' +
      '#lan-panel .lan-box{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:11px}' +
      '#lan-panel .lan-h{font-size:12px;color:var(--sub);margin-bottom:7px;letter-spacing:.3px}' +
      '#lan-panel .lan-row{display:flex;align-items:center;gap:9px;margin-bottom:8px}' +
      '#lan-panel .lan-row:last-child{margin-bottom:0}' +
      '#lan-panel .lan-k{flex-shrink:0;width:64px;color:var(--sub);font-size:12.5px}' +
      '#lan-panel input{flex:1;min-width:0;height:38px;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:0 11px;color:var(--text);font-size:13.5px}' +
      '#lan-panel .lan-btn{height:42px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--text);font-size:13.5px;font-weight:600;padding:0 14px;display:flex;align-items:center;justify-content:center;gap:6px}' +
      '#lan-panel .lan-btn.pri{background:var(--brand);color:var(--bg);border-color:transparent;flex:1}' +
      '#lan-panel .lan-btn.dan{color:var(--bad)}' +
      '#lan-panel .lan-btn:active{opacity:.82}' +
      '#lan-panel .lan-btns{display:flex;gap:9px;margin-top:10px}' +
      '#lan-panel .lan-url{font-family:ui-monospace,monospace;font-size:12.5px;color:var(--brand);word-break:break-all}' +
      '#lan-panel .lan-on{color:var(--ok)}#lan-panel .lan-off{color:var(--sub)}' +
      '#lan-panel .lan-list{max-height:34vh;overflow-y:auto;-webkit-overflow-scrolling:touch}' +
      '#lan-panel .lan-item{display:flex;align-items:center;gap:9px;padding:9px 2px;border-bottom:1px solid var(--line)}' +
      '#lan-panel .lan-item .nm{flex:1;min-width:0}' +
      '#lan-panel .lan-item .nm b{display:block;font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '#lan-panel .lan-item .nm small{display:block;font-size:11px;color:var(--sub);margin-top:1px}' +
      '#lan-panel .lan-item .go{flex-shrink:0;height:30px;padding:0 11px;border-radius:8px;background:var(--soft);border:1px solid var(--softline);color:var(--brand);font-size:12px;font-weight:650}' +
      '#lan-panel .lan-empty{color:var(--sub);font-size:12.5px;padding:10px 2px;text-align:center}' +
      '#lan-panel .lan-warn{background:rgba(229,72,77,.12);border:1px solid rgba(229,72,77,.35);color:#ff9a9d;border-radius:11px;padding:14px;font-size:13px;line-height:1.7}' +
      '#lan-panel .lan-tip{font-size:11.5px;color:var(--sub);line-height:1.6;margin-top:8px}' +
      '</style>' +
      '<div class="lan-box"><div class="lan-h">共享服务</div>' +
      '<div class="lan-row"><span class="lan-k">状态</span><span id="lan-st" class="' + (info.running ? 'lan-on' : 'lan-off') + '">' + (info.running ? '● 已开启' : '○ 未开启') + '</span></div>' +
      '<div class="lan-row"><span class="lan-k">地址</span><span class="lan-url" id="lan-url">' + (info.running ? ('http://' + esc(info.ip) + ':' + info.port + '/') : '—') + '</span></div>' +
      '<div class="lan-row"><span class="lan-k">分组</span><input id="lan-group" value="' + esc(info.group || 'default') + '" placeholder="同组才能互相看见"></div>' +
      '<div class="lan-row"><span class="lan-k">设备名</span><input id="lan-name" value="' + esc(info.name || '') + '" placeholder="给这台机起个名"></div>' +
      '<div class="lan-btns"><button class="lan-btn pri" id="lan-toggle">' + (info.running ? '停止共享' : '开启共享') + '</button>' +
      '<button class="lan-btn" id="lan-direct" style="flex:0 0 auto">直连/口令</button></div>' +
      '<div class="lan-tip">同一热点：两边都开共享 → 点「主动探测」或「直连/口令」填对方地址。热点 AP 隔离时用下方「共享包」最稳。</div></div>' +
      '<div class="lan-box"><div class="lan-h">发现设备</div>' +
      '<div class="lan-list" id="lan-peers"><div class="lan-empty">还没扫描</div></div>' +
      '<div class="lan-btns"><button class="lan-btn pri" id="lan-scan">主动探测</button>' +
      '<button class="lan-btn dan" id="lan-clearpeer" style="flex:0 0 auto">清空</button></div></div>' +
      '<div class="lan-box"><div class="lan-h">同步</div><div class="lan-btns" style="margin-top:0">' +
      '<button class="lan-btn pri" id="lan-push">推送我的记录</button>' +
      '<button class="lan-btn pri" id="lan-pull">拉取并合并</button></div>' +
      '<div class="lan-btns"><button class="lan-btn" id="lan-export" style="flex:1">导出共享包</button>' +
      '<button class="lan-btn" id="lan-import" style="flex:1">导入共享包</button></div>' +
      '<div class="lan-tip">热点隔离连不上：导出共享包 → 用互传/微信/蓝牙发给对方 → 对方点「导入共享包」，完全不依赖网络。同题取并集，不覆盖更全进度。</div></div>' +
      '<div class="lan-box"><div class="lan-h">已收录记录 <span id="lan-cnt" style="color:var(--sub)"></span></div>' +
      '<div class="lan-list" id="lan-entries"><div class="lan-empty">—</div></div>' +
      '<div class="lan-tip">左滑（或点一下）任意一条 → 点「删除」把它从已收录列表移除，不影响本机答题数据。</div>' +
      '<div id="lan-restore" style="margin-top:8px"></div></div>';
    setTimeout(function () { bindPanel(wrap, mask); refreshEntries(wrap); }, 0);
    return wrap;
  }
  function bindPanel(wrap, mask) {
    var g = function (id) { return wrap.querySelector('#' + id); };
    function reopen() { if (mask && mask.remove) mask.remove(); openPanel(); }
    var tg = g('lan-toggle');
    if (tg) tg.onclick = function () {
      if (busy) return;
      var info = {}; try { info = JSON.parse(bridge().info() || '{}'); } catch (e) {}
      busy = true; tg.disabled = true;
      setTimeout(function () {
        try {
          if (info.running) { bridge().stop(); toast('已停止共享'); }
          else { var r = JSON.parse(bridge().start() || '{}'); if (r.ok) toast('已开启：http://' + r.ip + ':' + r.port + '/'); else toast('开启失败：' + (r.error || '未知')); }
        } catch (e) { toast('操作异常：' + e.message); }
        busy = false; reopen();
      }, 30);
    };
    var grp = g('lan-group'), nm = g('lan-name');
    function saveMeta() { try { if (grp && grp.value.trim()) bridge().setGroup(grp.value.trim()); if (nm && nm.value.trim()) bridge().setDevName(nm.value.trim()); } catch (e) {} }
    if (grp) grp.onchange = function () { saveMeta(); toast('分组：' + grp.value.trim()); };
    if (nm) nm.onchange = function () { saveMeta(); toast('设备名已改'); };
    var dr = g('lan-direct'); if (dr) dr.onclick = directConnect;
    var sc = g('lan-scan');
    if (sc) sc.onclick = function () {
      if (busy) return;
      busy = true; sc.disabled = true; sc.textContent = '探测中…';
      activeProbe(function (arr) {
        busy = false; sc.disabled = false; sc.textContent = '主动探测';
        renderPeers(wrap, arr.length ? arr : (function () { var a = []; try { a = JSON.parse(bridge().peers() || '[]'); } catch (e) {} return a; })());
        toast(arr.length ? ('发现 ' + arr.length + ' 台') : '没探到，两台都开共享后用「直连/口令」填地址');
      });
    };
    var cl = g('lan-clearpeer'); if (cl) cl.onclick = function () { try { bridge().dropPeers(); } catch (e) {} renderPeers(wrap, []); };
    var pu = g('lan-push');
    if (pu) pu.onclick = function () {
      if (busy) return;
      var p = payloadOf(); if (!p) { toast('本体数据未就绪'); return; }
      if (weightOf(p.user) === 0) toast('本机还没有答题记录');
      busy = true; pu.disabled = true;
      setTimeout(function () {
        var r = {}; try { r = JSON.parse(bridge().publish(JSON.stringify(p)) || '{}'); } catch (e) { r = { ok: false, error: e.message }; }
        busy = false; pu.disabled = false;
        if (r.ok) toast('已推送：成功 ' + (r.sent || 0) + ' / 失败 ' + (r.failed || 0));
        else toast('推送失败：' + (r.error || '未知'));
        refreshEntries(wrap);
      }, 30);
    };
    var ex = g('lan-export'); if (ex) ex.onclick = exportSharePack;
    var im = g('lan-import'); if (im) im.onclick = importSharePack;
    var pl = g('lan-pull');
    if (pl) pl.onclick = function () {
      if (busy) return;
      busy = true; pl.disabled = true;
      setTimeout(function () {
        var r = {}; try { r = JSON.parse(bridge().collect() || '{}'); } catch (e) { r = { ok: false, error: e.message }; }
        busy = false; pl.disabled = false;
        if (r.ok) toast('已拉取：新 ' + (r.got || 0) + ' / 失败 ' + (r.failed || 0));
        else toast('拉取失败：' + (r.error || '未知'));
        refreshEntries(wrap);
      }, 30);
    };
  }
  function renderPeers(wrap, arr) {
    var box = wrap.querySelector('#lan-peers'); if (!box) return;
    if (!arr || !arr.length) { box.innerHTML = '<div class="lan-empty">未发现设备</div>'; return; }
    box.innerHTML = '';
    arr.forEach(function (p) {
      var row = document.createElement('div'); row.className = 'lan-item';
      row.innerHTML = '<div class="nm"><b>' + esc(p.name || p.ip) + '</b><small>' + esc(p.ip) + ':' + (p.port || 38080) + '</small></div><button class="go">直拉</button>';
      row.querySelector('.go').onclick = function () {
        if (busy) return; busy = true; toast('正在直连 ' + (p.name || p.ip) + '…');
        var base = 'http://' + p.ip + ':' + (p.port || 38080);
        pullFromUrl(base, p.ip, p.port || 38080, p.name).then(function (n) {
          busy = false; toast(n ? ('直拉合并 ' + n + ' 份') : '对方没有可合并的记录');
          var w = $('lan-panel'); if (w) refreshEntries(w);
        });
      };
      box.appendChild(row);
    });
  }
  function refreshEntries(wrap) {
    var box = wrap.querySelector('#lan-entries'), cnt = wrap.querySelector('#lan-cnt'); if (!box) return;
    var arr = []; try { arr = JSON.parse(bridge().entries() || '[]'); } catch (e) {}
    var myId = ''; try { myId = bridge().devId(); } catch (e) {}
    var hid = hidden();
    arr = arr.filter(function (e) { return e && e.devId && hid.indexOf(String(e.devId)) < 0; });
    if (cnt) cnt.textContent = (arr.length ? ('共 ' + arr.length + ' 台') : '') + (hid.length ? (' · 已删 ' + hid.length) : '');
    if (!arr.length) box.innerHTML = '<div class="lan-empty">' + (hid.length ? '已全部删除' : '还没有记录') + '</div>';
    else box.innerHTML = '';
    arr.forEach(function (e) {
      var pay = e.payload || {}, st = pay.stats || {}, ansN = st.answers;
      if (typeof ansN !== 'number') {
        ansN = 0;
        Object.keys(pay.user || {}).forEach(function (k) { ansN += Object.keys((pay.user[k] || {}).answers || {}).length; });
      }
      var isMe = e.devId === myId;
      var row = document.createElement('div'); row.className = 'lan-item';
      row.innerHTML = '<div class="nm"><b>' + esc(e.name || '设备') + (isMe ? ' <span style="color:var(--brand);font-size:11px">本机</span>' : '') + '</b><small>' + fmtTime(e.at) + ' · ' + ansN + ' 题</small></div>' + (isMe ? '' : '<button class="go">合并</button>');
      if (!isMe) row.querySelector('.go').onclick = function () { mergeOne(e, wrap); };
      bindSwipeDelete(row, e);
      box.appendChild(row);
    });
    var rb = wrap.querySelector('#lan-restore');
    if (rb) {
      rb.innerHTML = '';
      if (hid.length) {
        var b = document.createElement('button');
        b.className = 'lan-btn'; b.style.cssText = 'width:100%;height:34px;font-size:12px';
        b.textContent = '恢复已删除的 ' + hid.length + ' 条';
        b.onclick = function () { setHidden([]); refreshEntries(wrap); toast('已恢复全部收录'); };
        rb.appendChild(b);
      }
    }
  }
  function mergeOne(entry, wrap) {
    var A = app(); if (!A || !A.applyBackup) { toast('本体接口缺失'); return; }
    if (!entry.payload || !entry.payload.user) { toast('这份记录不完整'); return; }
    toast(mergeWithLocal(entry.payload) ? ('已合并：' + (entry.name || '设备')) : '合并失败');
    if (wrap && wrap.parentNode) { /* 保持面板，刷新收录 */ refreshEntries(wrap); }
  }
  function bindEntry() {
    var btn = $('m-lan'); if (btn) btn.onclick = openPanel;
    var badge = $('lan-badge');
    if (badge) { try { if (bridge()) { var info = JSON.parse(bridge().info() || '{}'); badge.textContent = info.running ? ('● ' + info.port) : '›'; badge.style.color = info.running ? 'var(--ok)' : ''; } } catch (e) {} }
  }
  function boot() { var tries = 0; (function wait() { if (window.__APP) { bindEntry(); return; } if (++tries > 200) { bindEntry(); return; } setTimeout(wait, 50); })(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.__LAN = { open: openPanel, payload: payloadOf, merge: mergeInto, available: hasNative };
})();
