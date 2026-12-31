/* ============================================================
 * yesterday.js —— 「昨天错题回顾」
 *   1) 错题本筛选条里加一个「昨天错题」按钮（错题内添加）
 *   2) 自动建一个自选题库「昨天错题回顾」，内容 = 昨天(0:00~24:00)
 *      新增/最后错过的题（wrong[id].t 落在昨天）
 *   —— 只读取现有 S.user[..].wrong，不改任何作答数据。
 * ============================================================ */
(function () {
  'use strict';

  function withApp(fn, tries) {
    if (window.__APP) return fn(window.__APP);
    if ((tries || 0) > 240) return;
    setTimeout(function () { withApp(fn, (tries || 0) + 1); }, 50);
  }

  withApp(function (A) {
    var S = A.S, META = A.META, userOf = A.userOf, save = A.save,
        $ = function (id) { return document.getElementById(id); },
        toast = A.toast;

    var FLAG = '__ydayBtn__';

    function ydayRange() {
      var d = new Date();
      d.setHours(0, 0, 0, 0);
      var start = d.getTime() - 86400000;      /* 昨天 0:00 */
      return { start: start, end: start + 86400000 };  /* 昨天 24:00 */
    }

    /* 收集昨天错过的题：[{k, q, c, t}] */
    function ydayItems() {
      var r = ydayRange(), out = [];
      (META.subjects || []).forEach(function (m) {
        var k = m.key;
        if (!S.data[k]) return;                 /* 没加载过的科目先跳过 */
        var u = S.user[k]; if (!u || !u.wrong) return;
        Object.keys(u.wrong).forEach(function (id) {
          var w = u.wrong[id] || {};
          var t = w.t || 0;
          if (t < r.start || t >= r.end) return;
          var q = A.getQ(k, id);
          if (q) out.push({ k: k, q: q, c: w.c || 1, t: t });
        });
      });
      out.sort(function (a, b) { return (b.c || 0) - (a.c || 0) || (b.t || 0) - (a.t || 0); });
      return out;
    }

    /* ---------- 1) 在 #wrong-seg 里插一个「昨天错题」按钮 ---------- */
    function ensureYdayBtn() {
      var seg = $('wrong-seg');
      if (!seg || seg.querySelector('button[data-f="yday"]')) return;
      var b = document.createElement('button');
      b.dataset.f = 'yday';
      b.textContent = '昨天错题';
      b.className = '';
      b[FLAG] = true;
      b.onclick = function () {
        /* 直接跑我们自己的渲染，接管整个列表 */
        S.wrongFilter = 'yday';
        renderYday();
        if (A.toast) toast('已筛出「昨天错题」');
      };
      seg.appendChild(b);
    }

    /* ---------- 2) 「昨天错题」列表渲染（复用 #wrong-list） ---------- */
    function renderYday() {
      var box = $('wrong-list'); if (!box) return;
      var items = ydayItems();
      var seg = $('wrong-seg');
      if (seg) seg.querySelectorAll('button').forEach(function (x) {
        x.classList.toggle('active', x.dataset.f === 'yday');
      });
      box.replaceChildren();
      var emp = $('wrong-empty');
      if (emp) emp.classList.toggle('hide', items.length > 0);
      var act = $('wrong-actions');
      if (act) {
        act.replaceChildren();
        if (items.length) {
          var go = document.createElement('button');
          go.className = 'btn btn-primary';
          go.style.marginBottom = '10px';
          go.textContent = '回顾昨天错题（' + items.length + ' 题）';
          go.onclick = function () {
            S.practice = {
              key: items[0].k, mode: 'wrong',
              items: items.map(function (x) { return { k: x.k, q: x.q }; }),
              index: 0, reveal: {}, order: {}, review: {}, redoWrong: true
            };
            try { if (A.snapshotLast) A.snapshotLast(); } catch (_) {}
            save(); A.showView('practice');
            toast('开始「昨天错题回顾」' + items.length + ' 题');
          };
          act.appendChild(go);
        }
      }
      items.forEach(function (x, i) {
        var q = x.q;
        var row = document.createElement('div');
        row.className = 'wrong-row';
        var btn = document.createElement('button');
        btn.className = 'wrong-item';
        btn.innerHTML = '<div class="q">' + (A.esc ? A.esc(A.plain(q.q).slice(0, 120)) : '') + '</div>' +
          '<div class="m"><span>' + (A.subjName(x.k)) + ' 第 ' + q.n + ' 题</span>' +
          '<span>错 <b>' + (x.c || 1) + '</b> 次 · 答案 ' + (A.esc ? A.esc(q.a) : q.a) + '</span></div>';
        btn.onclick = function () {
          S.practice = {
            key: x.k, mode: 'wrong',
            items: items.map(function (y) { return { k: y.k, q: y.q }; }),
            index: i, reveal: {}, order: {}, review: {}, redoWrong: true
          };
          try { if (A.snapshotLast) A.snapshotLast(); } catch (_) {}
          save(); A.showView('practice');
        };
        row.appendChild(btn);
        box.appendChild(row);
      });
    }

    /* ---------- 3) 自动把「昨天错题」存成自选题库 ---------- */
    function ensureYdaySet() {
      var items = ydayItems();
      if (!items.length) return;
      if (!Array.isArray(S.sets)) S.sets = [];
      var name = '昨天错题回顾';
      var exists = S.sets.filter(function (s) { return s && s.name === name; })[0];
      var ids = items.map(function (x) { return x.k + '|' + x.q.i; });
      if (exists) {
        var same = exists.items && exists.items.length === items.length &&
          exists.items.every(function (it) { return ids.indexOf(it.k + '|' + it.i) >= 0; });
        if (same) return;                 /* 已经是最新，不动 */
        exists.items = items.map(function (x) { return { k: x.k, i: x.q.i }; });
        exists.t = Date.now();
      } else {
        S.sets.push({
          id: 'set' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          name: name,
          items: items.map(function (x) { return { k: x.k, i: x.q.i }; }),
          t: Date.now()
        });
      }
      save();
    }

    /* ---------- 4) 启动 + 视图切换时挂载 ---------- */
    function hook() {
      ensureYdayBtn();
      ensureYdaySet();
    }

    /* 每次切到错题页就补一次按钮 & 题库（数据可能变） */
    var proto = window.__ydayHookInstalled;
    if (!proto) {
      window.__ydayHookInstalled = true;
      var oldShow = A.showView;
      /* showView 是模块内函数，不能替换 __APP.showView（它是拷贝）。
         所以我们自己监听 hashchange/点击，并定时补按钮。 */
      /* [ECO] 去掉 1.2s 空转轮询：改为事件驱动，只在切到错题页/点底栏时补一次按钮 */
      document.addEventListener('click', function (ev) {
        try {
          var t = ev.target;
          if (t && t.closest) {
            if (t.closest('#wrong-seg') || t.closest('[data-v="wrong"]') || t.closest('#tabbar')) {
              setTimeout(ensureYdayBtn, 120);
            }
          }
        } catch (e) {}
      }, true);
      window.addEventListener('hashchange', function () { setTimeout(ensureYdayBtn, 120); });
      var _wtab = document.getElementById('wtab');
      if (_wtab) _wtab.addEventListener('click', function () { setTimeout(ensureYdayBtn, 100); });
    }

    /* 首次挂载 */
    setTimeout(hook, 600);
    setTimeout(ensureYdaySet, 2500);
  });
})();
