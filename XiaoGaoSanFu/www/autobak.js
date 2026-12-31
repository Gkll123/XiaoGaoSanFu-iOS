/* ============================================================
 * autobak.js v3 —— 不覆盖 / 不降级 / 轮转历史 / 卸载重装自动找回
 * 关键：Android 11+ 上 listBackups 只返回「本应用拥有」的 MediaStore 行，
 *       卸载重装后旧文件 owner 变 NULL → 查不到。所以这里改成
 *       「按候选文件名逐个 readText 探测」（File 直读，需 MANAGE_EXTERNAL_STORAGE）
 *       + listBackups 双路，任何一路命中都能合并恢复。
 * ============================================================ */
(function () {
  'use strict';
/* [SEED] 打包时内置的最全快照，Download 全读不到时兵底 */
/* [SEED][REMOVED] 内置快照已删除：新装机不该自带任何答题记录 */


  var MAIN  = '小高学三副_存档1.json';
  var SPRE  = '小高学三副_存档';
  var SLOTS = 3;
  var CFG   = '__autobak_cfg';
  var CACHE = '__autobak_fw';
  var DIR   = '/storage/emulated/0/Download/';
  var DIR2  = '/sdcard/Download/';
  /* 游戏存档模式：3 个固定槽位轮转覆盖，文件名永远不变，永远只有 3 个文件 */
  function slotNames() { var a = []; for (var i = 1; i <= SLOTS; i++) a.push(SPRE + i + '.json'); return a; }
  var lastJson = null, writing = false;
  var lastSaveAt = 0;                     /* [ECO] 自动备份最小间隔 5 分钟 */
  var MIN_GAP_MS = 5 * 60 * 1000;

  function cfg() { try { return JSON.parse(localStorage.getItem(CFG) || '{}') || {}; } catch (e) { return {}; } }
  function setCfg(o) { try { localStorage.setItem(CFG, JSON.stringify(o || {})); } catch (e) {} }
  function fcache() { try { return JSON.parse(localStorage.getItem(CACHE) || '{}') || {}; } catch (e) { return {}; } }
  function setFcache(o) { try { localStorage.setItem(CACHE, JSON.stringify(o || {})); } catch (e) {} }
  function enabled() { return cfg().on !== false; }

  var AF = function () { try { return window.AndroidFile || null; } catch (e) { return null; } };

  function writeFile(name, json) {
    var b = AF(); if (!b) return false;
    try {
      if (typeof b.saveTextOverwrite === 'function') return !!b.saveTextOverwrite(name, json);
      return !!b.saveText(name, json);
    } catch (e) { return false; }
  }

  function readPath(p) {
    var b = AF(); if (!b || typeof b.readText !== 'function') return null;
    try { return b.readText(p); } catch (e) { return null; }
  }

  function listAll() {
    var b = AF(); if (!b || typeof b.listBackups !== 'function') return [];
    try {
      var arr = JSON.parse(b.listBackups() || '[]') || [];
      return arr.filter(function (f) {
        var n = String((f && f.name) || '');
        return n.indexOf('小高学三副') === 0 && /\.json$/i.test(n);
      }).sort(function (a, b2) { return (a.time || 0) - (b2.time || 0); });
    } catch (e) { return []; }
  }

  function candidates() {
    var out = slotNames();
    /* 兼容旧命名（历史遗留、迁移后仍可合并） */
    out.push('小高学三副.json');
    for (var j = 1; j <= 10; j++) out.push('小高学三副_h' + j + '.json');
    for (var i = 1; i <= 30; i++) out.push('小高学三副 (' + i + ').json');
    return out;
  }

  /* ---------------- 权重 ---------------- */
  function weightOfUser(user) {
    var ans = 0, wr = 0, nt = 0, fv = 0;
    Object.keys(user || {}).forEach(function (k) {
      var u = user[k] || {};
      ans += Object.keys(u.answers || {}).length;
      wr  += Object.keys(u.wrong   || {}).length;
      nt  += Object.keys(u.notes   || {}).length;
      fv  += (u.fav || []).length;
    });
    return { ans: ans, wr: wr, nt: nt, fv: fv };
  }
  function weightOfPayload(d) {
    if (!d || !d.user) return 0;
    var c = weightOfUser(d.user);
    return c.ans + c.wr + c.nt + c.fv + ((d.history || []).length * 5);
  }
  function weightOfState(S) {
    var c = weightOfUser(S.user);
    return c.ans + c.wr + c.nt + c.fv + ((S.history || []).length * 5);
  }

  /* 收集：listBackups 路 + 文件名直读路，按 name|at 去重 */
  function collectAll() {
    var items = [], seen = {};

    function push(name, text, mtime) {
      if (!text) return;
      var d = null;
      try { d = JSON.parse(text); } catch (e) { return; }
      if (!d || !d.user) return;
      var at = Date.parse(d.at) || mtime || 0;
      var k = name + '|' + at;
      if (seen[k]) return;
      seen[k] = 1;
      items.push({ name: name, d: d, at: at, w: weightOfPayload(d) });
    }

    listAll().forEach(function (f) {
      if (f.path) push(f.name, readPath(f.path), f.time || 0);
    });
    candidates().forEach(function (n) {
      push(n, readPath(DIR + n), 0);
      push(n, readPath(DIR2 + n), 0);
    });

    items.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    return items;
  }

  function canReadDir() {
    var cs = candidates();
    for (var i = 0; i < cs.length; i++) {
      if (readPath(DIR + cs[i]) || readPath(DIR2 + cs[i])) return true;
    }
    return false;
  }

  function bestWeight(files) {
    var cache = fcache(), best = 0, dirty = false;
    files.forEach(function (f) {
      var n = f.name, key = n + '|' + f.size + '|' + f.time;
      if (cache[n] && cache[n].key === key) { if (cache[n].w > best) best = cache[n].w; return; }
      var t = f.path ? readPath(f.path) : null;
      if (!t) return;
      var w = 0;
      try { w = weightOfPayload(JSON.parse(t)); } catch (e) {}
      cache[n] = { key: key, w: w }; dirty = true;
      if (w > best) best = w;
    });
    if (dirty) setFcache(cache);
    return best;
  }

  function buildPayload(A, why) {
    var S = A.S;
    var c = weightOfUser(S.user);
    return {
      app: '小高学三副', v: 7, auto: true, why: why || '',
      at: new Date().toISOString(),
      subj: S.subj, user: S.user, history: S.history, log: S.log,
      settings: S.settings, lastPractice: S.lastPractice,
      blocked: S.blocked, sets: S.sets,
      stats: { answers: c.ans, wrong: c.wr, notes: c.nt, fav: c.fv, exams: (S.history || []).length }
    };
  }

/* 游戏存档模型：永远只有 SLOTS 个文件。
     选槽规则：不存在的槽优先 → 否则写「最旧」的那一槽（按 mtime）。
     每次都是覆盖写，文件名固定，数量恒定。 */
  function pickSlot() {
    /* 不使用 listBackups：它优先走 MediaStore，而我们的写入走 File 直写，
       MediaStore 里查不到行 → 永远是空 → 槽位判断失效。这里直接读文件探测。 */
    var best = null, bestT = Infinity;
    slotNames().forEach(function (n) {
      var t = -1;                                  /* 读不到 → 不存在 → 最优先 */
      var txt = readPath(DIR + n) || readPath(DIR2 + n);
      if (txt) {
        try { t = Date.parse(JSON.parse(txt).at) || 0; } catch (e) { t = 0; }
      } else {
        t = -1;
      }
      if (t < bestT) { bestT = t; best = n; }
    });
    return best || MAIN;
  }
  /* ============================================================
   * autosave —— 游戏存档模式
   *  1  本机 weight 为 0 且盘上已有非空备份 → 拒写（防止清库后把存档洗白）
   *  2  否则一律写「最旧槽」，覆盖。永远不新增文件。
   * ============================================================ */
  function autosave(why) {
    if (writing) return false;
    if (!enabled()) return false;
    var A = window.__APP; if (!A || !A.S) return false;
    var json;
    try { json = JSON.stringify(buildPayload(A, why)); } catch (e) { return false; }
    if (json === lastJson) return true;
    var nowMs = Date.now();
    if (why !== 'manual' && why !== 'pagehide' && why !== 'beforeunload' && why !== 'hidden') {
      if (nowMs - lastSaveAt < MIN_GAP_MS) return false;   /* [ECO] 5 分钟内不重复写盘 */
    }
    lastSaveAt = nowMs;
    var me = weightOfState(A.S);
    var files = listAll();
    var best = bestWeight(files);
    if (best === 0) {
      collectAll().forEach(function (it) { if (it.w > best) best = it.w; });
    }
    if (me === 0 && best > 0) {
      var c0 = cfg(); c0.blockedAt = Date.now(); setCfg(c0);
      lastJson = json;
      return true;
    }
    writing = true;
    var ok = false;
    try {
      var slot = pickSlot();
      ok = writeFile(slot, json);
      if (ok) {
        lastJson = json; setFcache({});
        var c = cfg(); c.lastSlot = slot; c.lastWriteAt = Date.now(); c.lastWriteW = me; setCfg(c);
      }
    } finally { writing = false; }
    return ok;
  }

  /* ---------------- 合并 ---------------- */
  function hkey(h) {
    try { return JSON.stringify([h && h.k, h && h.i, h && h.at, h && h.score]); } catch (e) { return 'r' + Math.random(); }
  }
  function mergeInto(base, d) {
    if (!base) base = { app: '小高学三副', v: 7, user: {}, history: [], log: {}, settings: {}, blocked: {}, sets: [] };
    if (!d) return base;

    base.user = base.user || {};
    Object.keys(d.user || {}).forEach(function (k) {
      var nu = d.user[k] || {};
      var u = base.user[k] || (base.user[k] = { answers: {}, wrong: {}, fav: [], notes: {} });
      u.answers = Object.assign({}, u.answers || {}, nu.answers || {});
      u.wrong   = Object.assign({}, u.wrong   || {}, nu.wrong   || {});
      u.notes   = Object.assign({}, u.notes   || {}, nu.notes   || {});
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
    base.blocked  = Object.assign({}, base.blocked  || {}, d.blocked  || {});

    var ss = (base.sets || []).slice(), sn = {};
    ss.forEach(function (x) { if (x && x.name) sn[x.name] = 1; });
    (d.sets || []).forEach(function (x) {
      if (x && Array.isArray(x.items) && !sn[x.name]) { sn[x.name] = 1; ss.push(x); }
    });
    base.sets = ss;

    if (d.subj) base.subj = d.subj;
    if (d.lastPractice && (!base.lastPractice || (d.lastPractice.at || 0) > (base.lastPractice.at || 0)))
      base.lastPractice = d.lastPractice;
    return base;
  }

  function mergedFrom(items) {
    var m = null, used = [];
    items.forEach(function (it) { if (it.w > 0) { m = mergeInto(m, it.d); used.push(it.name); } });
    return { data: m, used: used };
  }
  function applyMerged(m) {
    var A = window.__APP; if (!A || !A.applyBackup) return false;
    try { A.applyBackup(JSON.stringify(m)); return true; } catch (e) { console.warn('restore fail', e); return false; }
  }

  function restoreNow() {
    var items = collectAll();
    if (!items.length) {
      return {
        ok: false,
        msg: canReadDir()
          ? 'Download 里没有备份文件'
          : '没读到备份：设置→应用→小高学三副→权限→所有文件访问权限→允许'
      };
    }
    var r = mergedFrom(items);
    if (!r.data) return { ok: false, msg: '备份都是空的' };
    var ok = applyMerged(r.data);
    return { ok: ok, msg: ok ? ('已合并 ' + r.used.length + ' 份备份恢复') : '恢复失败' };
  }

  function autoRestore() {
    if (!enabled()) return;
    var c = cfg();
    if (c.autoRestore !== true) return;   /* [FIX] 默认不自动合并，需用户手动开 */
    var A = window.__APP; if (!A || !A.S) return;
    if (weightOfState(A.S) > 0) return;

    var items = collectAll();
    if (items.length) {
      var r = mergedFrom(items);
      if (r.data && applyMerged(r.data)) {
        var cc = cfg(); cc.restoredAt = Date.now(); cc.restoredFrom = r.used.slice(-3).join(','); setCfg(cc);
        try { A.toast('已从备份自动恢复：' + r.used.length + ' 份合并'); } catch (e) {}
        return;
      }
    }
    /* 兜底：Download 一个都读不到时，读 APK 内置 seed（打包那一刻的最全快照） */
    trySeed(A);
  }

  var seedTried = true;
  function trySeed(A) { /* [FIX] seed 兜底已禁用：不再自动灌任何旧数据 */ }
  /* ---------------- 面板 ---------------- */
  function statusText() {
    var c = cfg();
    var t = c.lastWriteAt || c.histAt || 0;
    if (!t) return '还没备份过';
    var d = new Date(t), p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
           p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) +
           (c.lastSlot ? ' → ' + c.lastSlot : '');
  }

  function bindMine() {
    var A = window.__APP;
    var btn = document.getElementById('m-autobak');
    if (!btn || !A) return;
    btn.onclick = function () {
      var c = cfg(), on = c.on !== false, ar = c.autoRestore === true;
      A.sheet('自动备份', function (card, mask) {
        var items = collectAll();
        var totalW = 0, sum = weightOfUser(A.S.user);
        items.forEach(function (it) { if (it.w > totalW) totalW = it.w; });

        var tip = document.createElement('div');
        tip.style.cssText = 'font-size:12.5px;line-height:1.9;color:var(--sub);margin-bottom:14px';
        tip.innerHTML =
          '备份落在 <b style="color:var(--text)">Download/</b>，卸载 App 不会删。<br>' +
          '游戏存档模式：固定 <b style="color:var(--brand)">3 个存档位</b>轮转覆盖，永远只有 3 个文件。<br>' +
          '本机数据为 0 时<b style="color:var(--brand)">不会覆盖</b>已有存档。<br><br>' +
          '现有存档：<b style="color:var(--brand)">' + items.length + ' / ' + SLOTS + ' 位</b>　最胖一份权重：<b>' + totalW + '</b><br>' +
          '本机当前：答题 <b>' + sum.ans + '</b> · 错题 <b>' + sum.wr + '</b> · 笔记 <b>' + sum.nt + '</b> · 收藏 <b>' + sum.fv + '</b><br>' +
          '上次写入：<b style="color:var(--brand)">' + statusText() + '</b>' +
          (c.restoredAt ? ('<br>上次自动恢复：' + new Date(c.restoredAt).toLocaleString() + '（' + (c.restoredFrom || '') + '）') : '');

        var row = document.createElement('div');
        row.className = 'pfoot';

        var b1 = document.createElement('button');
        b1.className = 'btn ' + (on ? 'btn-primary' : 'btn-default');
        b1.textContent = on ? '自动备份：开' : '自动备份：关';
        b1.onclick = function () {
          var cc = cfg(); cc.on = !(cc.on !== false); setCfg(cc);
          b1.textContent = cc.on ? '自动备份：开' : '自动备份：关';
          b1.className = 'btn ' + (cc.on ? 'btn-primary' : 'btn-default');
          A.toast(cc.on ? '已开启自动备份' : '已关闭自动备份');
        };

        var b2 = document.createElement('button');
        b2.className = 'btn btn-default';
        b2.textContent = '启动自动恢复：' + (ar ? '开' : '关');
        b2.onclick = function () {
          var cc = cfg(); cc.autoRestore = !(cc.autoRestore === true); setCfg(cc);
          b2.textContent = '启动自动恢复：' + (cc.autoRestore === true ? '开' : '关');
          A.toast(cc.autoRestore === true ? '重装后会自动找回' : '重装后不自动找回，需手动导入');
        };

        var b3 = document.createElement('button');
        b3.className = 'btn btn-primary';
        b3.textContent = '立即备份';
        b3.onclick = function () {
          lastJson = null;
          var ok = autosave('manual');
          A.toast(ok ? '已写入备份' : '写入失败（检查存储权限）');
        };

        var b4 = document.createElement('button');
        b4.className = 'btn btn-default';
        b4.textContent = '从备份恢复（合并）';
        b4.onclick = function () {
          var r = restoreNow();
          A.toast(r.msg);
          if (r.ok) mask.remove();
        };

        row.appendChild(b1); row.appendChild(b2);
        var row2 = document.createElement('div');
        row2.className = 'pfoot'; row2.style.marginTop = '8px';
        row2.appendChild(b3); row2.appendChild(b4);

        card.appendChild(tip); card.appendChild(row); card.appendChild(row2);
      });
    };
  }

  window.__AUTOBAK = {
    autosave: autosave,
    now: autosave,
    forceSave: function (why) {
      var A = window.__APP; if (!A || !A.S) return false;
      if (weightOfState(A.S) === 0) return false;
      var json;
      try { json = JSON.stringify(buildPayload(A, why || 'force')); } catch (e) { return false; }
      var ok = writeFile(pickSlot(), json);
      if (ok) { lastJson = json; setFcache({}); }
      return ok;
    },
    snapshot: function (why) { setTimeout(function () { try { autosave(why); } catch (e) {} }, 60); },
    write: function (A, why) { return autosave(why || 'manual'); },
    restore: restoreNow,
    collectAll: collectAll,
    statusText: statusText,
    file: MAIN
  };

  function waitApp(fn, n) {
    if (window.__APP && window.__APP.META) return fn(window.__APP);
    if ((n || 0) > 300) return;
    setTimeout(function () { waitApp(fn, (n || 0) + 1); }, 50);
  }
  waitApp(function () {
    bindMine();
    setTimeout(function () { try { autoRestore(); } catch (e) { console.warn(e); } }, 900);
  });
  /* [ECO] 移除每 4 秒空转轮询：按钮是静态元素，挂载一次即可 */
})();