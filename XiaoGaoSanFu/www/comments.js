/* ============================================================
 * comments.js —— 题目评论（易考通社区评论本地化）
 * 依赖：app.js 暴露的 window.__APP（S / $ / esc / sheet / toast / rich）
 * 数据：assets/data/comments/<subject>.json
 *       { questionId: [ {id,u,av,c,t,l,rt,p?,ru?}, ... ] }
 *       顶层带 p 的是楼中楼回复，p = 父评论 id
 * 显示位置：题目卡片下方的 .answer-feedback 之后，独立一块
 * ============================================================ */
(function () {
  'use strict';

  var BASE = 'data/comments/';
  var $ = function (id) { return document.getElementById(id); };
  var A = function () { try { return window.__APP || null; } catch (e) { return null; } };

  function esc(s) {
    var a = A();
    if (a && a.esc) return a.esc(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '"');
  }

  /* 评论缓存：{ subject: { qid: [...] } }，只加载一次 */
  var store = {};
  var loading = {};

  function load(subject) {
    if (store[subject]) return Promise.resolve(store[subject]);
    if (loading[subject]) return loading[subject];
    loading[subject] = new Promise(function (res) {
      var sc = document.createElement('script');
      sc.src = BASE + subject + '.js';
      sc.onload = function () {
        var d = (window.QB_COMMENTS && window.QB_COMMENTS[subject]) || {};
        store[subject] = d;
        res(d);
      };
      sc.onerror = function () {
        store[subject] = {};
        res({});
      };
      document.head.appendChild(sc);
    });
    return loading[subject];
  }

  function fmtTime(t) {
    if (!t) return '';
    /* '2026-11-15 11:59:15' -> '11-15 11:59' */
    var m = String(t).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return String(t);
    return m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5];
  }

  /* 头像：网络图在离线包里有失败风险，用首字母色块兜底 */
  function avatar(name) {
    var n = String(name || '?').trim();
    var ch = n.slice(0, 1) || '?';
    /* 名字转色相，保证同一人色号稳定 */
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 360;
    return '<i class="cmt-av" style="background:hsl(' + h + ',42%,52%)">' + esc(ch) + '</i>';
  }

  /* 把一批评论（顶层 + 其楼中楼）渲染成 DOM 片段 */
  function renderList(list) {
    var box = document.createElement('div');
    box.className = 'cmt-list';

    var top = list.filter(function (c) { return !c.p; });
    var byParent = {};
    list.forEach(function (c) {
      if (c.p) {
        (byParent[c.p] = byParent[c.p] || []).push(c);
      }
    });
    /* 顶层按点赞降序，同赞按时间正序 */
    top.sort(function (a, b) {
      var d = (b.l || 0) - (a.l || 0);
      if (d) return d;
      return String(a.t || '').localeCompare(String(b.t || ''));
    });

    if (!top.length) {
      var e = document.createElement('div');
      e.className = 'cmt-empty';
      e.textContent = '这道题暂时没人留言。';
      box.appendChild(e);
      return box;
    }

    top.forEach(function (c) {
      var item = document.createElement('div');
      item.className = 'cmt-item';
      var kids = byParent[c.id] || [];
      var html = '';
      html += '<div class="cmt-hd">' + avatar(c.u) +
        '<b class="cmt-name">' + esc(c.u || '匿名') + '</b>' +
        '<span class="cmt-time">' + esc(fmtTime(c.t)) + '</span>' +
        (c.l > 0 ? '<span class="cmt-like">&#128077; ' + c.l + '</span>' : '') +
        '</div>';
      html += '<div class="cmt-body">' + esc(c.c || '').replace(/\n/g, '<br>') + '</div>';
      if (kids.length) {
        html += '<div class="cmt-sub">';
        kids.sort(function (a, b) { return String(a.t || '').localeCompare(String(b.t || '')); });
        kids.forEach(function (r) {
          html += '<div class="cmt-reply">' +
            '<b>' + esc(r.u || '匿名') + '</b>' +
            (r.ru ? '<span class="cmt-at"> 回复 ' + esc(r.ru) + '</span>' : '') +
            '<span class="cmt-time">' + esc(fmtTime(r.t)) + '</span>' +
            '<div class="cmt-reply-body">' + esc(r.c || '').replace(/\n/g, '<br>') + '</div>' +
            '</div>';
        });
        html += '</div>';
      }
      item.innerHTML = html;
      box.appendChild(item);
    });
    return box;
  }

  /* 解析区当前是否可见：直接复用 app.js 的 analysisShown，
   保证「解析」与「题目讨论」同一开关、同一口径（以前两边各写一套，
   点「解析」时解析收了讨论不收，看起来就是第一下没反应）。 */
  function analysisVisible(p, k, qid) {
    var a = A();
    if (!p) return false;
    if (a && typeof a.analysisShown === 'function') {
      var item0 = (p.items && p.items[p.index]) || null;
      if (!item0) return false;
      try { return !!a.analysisShown(p, item0); } catch (e) {}
    }
    if (p.hideE && p.hideE[qid]) return false;      /* 手动收起优先 */
    if (p.mode === 'memorize') return true;
    if (p.mode === 'review') return true;
    if (p.reveal && p.reveal[qid]) return true;
    if (!a || !a.S) return false;
    var item = (p.items && p.items[p.index]) || null;
    var q = (item && item.q) || {};
    /* 「只做错题」模式本轮的选择记在 p.review 里，
       不能拿全局 answers 的旧记录判断（那会把讨论块提前放出来） */
    if (p.mode === 'wrong') {
      var rv = (p.review || {})[k + '|' + qid] || '';
      if (!rv) return false;
      return rv !== q.a;
    }
    var u = ((a.S.user || {})[k]) || {};
    var ans = ((u.answers || {})[qid]) || {};
    var picked = ans.p || '';
    if (!picked) return false;
    return picked !== q.a;   /* 答错时解析自动展开 */
  }

  /* 主入口：按当前题渲染评论块。renderPractice 尾部调用 */
  function render() {
    var a = A(); if (!a || !a.S) return;
    var p = a.S.practice; if (!p) return;
    var host = $('q-comments');
    if (!host) return;
    var item = (p.items && p.items[p.index]) || null;
    if (!item) { host.innerHTML = ''; host.style.display = 'none'; return; }
    var qid = item.q && item.q.i;
    var subj = item.k;
    if (!qid || !subj) { host.innerHTML = ''; host.style.display = 'none'; return; }

    /* 题目讨论跟着「解析」一起收放：解析没展开时整块隐藏 */
    if (!analysisVisible(p, subj, qid)) {
      host.innerHTML = '';
      host.style.display = 'none';
      return;
    }

    host.style.display = '';
    host.innerHTML = '<div class="cmt-hdline"><b>题目讨论</b>' +
      '<span class="cmt-count" id="cmt-count">加载中…</span></div>' +
      '<div id="cmt-slot"><div class="cmt-empty">正在取评论…</div></div>';

    load(subj).then(function (map) {
      /* 切题了就别回填旧内容 */
      var p2 = a.S.practice;
      if (!p2) return;
      var it2 = p2.items[p2.index];
      if (!it2 || it2.q.i !== qid) return;
      var list = map[qid] || [];
      var slot = $('cmt-slot');
      var cnt = $('cmt-count');
      if (!slot) return;
      slot.innerHTML = '';
      if (cnt) cnt.textContent = list.length ? (list.length + ' 条') : '暂无';
      slot.appendChild(renderList(list));
    });
  }

  /* 把评论块插到 .answer-feedback 后面（只插一次） */
  /* [FIX] 以前插在 #prac-feedback 后面，把工具条和下一题按钮都往下顶。
     现在固定装进 #q-comments-slot，也就是「上一题 / 下一题」下面。 */
  function mount() {
    var slot = document.getElementById('q-comments-slot');
    if (!slot) return;
    var d = document.getElementById('q-comments');
    if (d) {
      if (d.parentNode !== slot) slot.appendChild(d);
      return;
    }
    d = document.createElement('div');
    d.id = 'q-comments';
    d.className = 'q-comments';
    d.style.display = 'none';
    slot.appendChild(d);
  }
  /* 样式：跟随主题变量，深浅色都自动适配 */
  function style() {
    if ($('q-comments-css')) return;
    var st = document.createElement('style');
    st.id = 'q-comments-css';
    st.textContent = [
      '.q-comments{margin:14px 0 6px;padding:12px 14px;background:var(--card);',
      'border:1px solid var(--line);border-radius:14px;font-size:14px;color:var(--text)}',
      '.cmt-hdline{display:flex;align-items:baseline;justify-content:space-between;',
      'margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--line)}',
      '.cmt-hdline b{font-size:15px;color:var(--brand)}',
      '.cmt-count{font-size:12px;color:var(--sub)}',
      '.cmt-item{padding:9px 0;border-bottom:1px dashed var(--line)}',
      '.cmt-item:last-child{border-bottom:none;padding-bottom:0}',
      '.cmt-hd{display:flex;align-items:center;gap:7px;margin-bottom:5px}',
      '.cmt-av{width:22px;height:22px;border-radius:50%;color:#fff;font-style:normal;',
      'font-size:12px;line-height:22px;text-align:center;flex:0 0 22px}',
      '.cmt-name{font-size:13px;color:var(--text2);font-weight:600}',
      '.cmt-time{font-size:11px;color:var(--sub);margin-left:auto}',
      '.cmt-like{font-size:11px;color:var(--sub);margin-left:6px}',
      '.cmt-body{font-size:14px;line-height:1.62;color:var(--text);word-break:break-word}',
      '.cmt-sub{margin:8px 0 0 29px;padding-left:10px;border-left:2px solid var(--softline)}',
      '.cmt-reply{font-size:13px;line-height:1.55;padding:5px 0;color:var(--text2)}',
      '.cmt-reply b{color:var(--brand);font-weight:600}',
      '.cmt-at{color:var(--sub);font-size:12px}',
      '.cmt-reply .cmt-time{margin-left:6px;float:none}',
      '.cmt-reply-body{margin-top:2px;color:var(--text2);word-break:break-word}',
      '.cmt-empty{font-size:13px;color:var(--sub);padding:6px 0}'
    ].join('');
    document.head.appendChild(st);
  }

  function init() {
    style();
    mount();
  }

  /* app.js 的 renderPractice 每渲染一次就调一次 */
  var origRender = null;
  function hook() {
    var a = A(); if (!a) return;
    if (origRender) return;
    origRender = a.renderPractice;
    if (typeof origRender !== 'function') return;
    a.renderPractice = function () {
      var r = origRender.apply(this, arguments);
      try { init(); render(); } catch (e) { }
      return r;
    };
    /* app.js 自己内部的函数引用是闭包内的，改 __APP 上那份不生效，
       所以同时监听 DOM 变化兜底（题目区一变就重渲染评论） */
    var fb = $('prac-feedback');
    if (fb && window.MutationObserver) {
      new MutationObserver(function () {
        try { init(); render(); } catch (e) { }
      }).observe(fb, { childList: true, subtree: true, characterData: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 300); });
  } else {
    setTimeout(hook, 300);
  }

  window.QB_COMMENTS_UI = { render: render, load: load };
})();
