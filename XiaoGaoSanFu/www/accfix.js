/* ================= 统计口径自愈 =================
   现象：错题本里有题，但 answers 里没有对应的作答记录 →
   首页「累计已答」偏少、正确率被算成 100%、章节进度错位。
   成因：早期「从头重做」把 answers 整条删了，错误记录一起没了。

   本文件做一次「只补不覆盖」的对齐：
     ① 本机一条作答记录都没有 → 什么都不做（新装/清空后不灌任何数据）；
     ② 逐科比对 wrong 与 answers，找出「错题本里有、作答记录没有」的题；
     ③ 用内置基线快照 window.__ACC_SEED 把缺的答案补回去，同时把
        answers 里有、wrong 里缺的错误题补进错题本；
     ④ 补完 save() 并刷新首页 / 错题 / 我的。
   只增加缺失条目，不修改任何已有的作答结果与错误次数。 */
(function () {
  var DONE = '__accFix_v2';
  /* [安全阈值] 只有在「本机已经有一份成规模的刷题记录」且「错题本与作答记录
     明显对不上」时才补数据。新装机 + 随手答几题 绝不能触发灌档：
     旧版仅用 miss>=1 判断，重装后先答一题再重启就会被灌进 2748 条。 */
  var MIN_TOTAL = 1000;     /* 本机至少已有 1000 条作答记录（说明是成规模的历史存档） */
  var MIN_MISS  = 100;      /* 且至少 100 道错题缺作答记录，才算真的对不上 */

  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lss(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function countAll(A) {
    var total = 0, miss = 0, lostWrong = 0;
    Object.keys(A.S.user || {}).forEach(function (k) {
      var u = A.S.user[k] || {};
      var ans = u.answers || {}, wr = u.wrong || {};
      total += Object.keys(ans).length;
      Object.keys(wr).forEach(function (id) {
        if (!(ans[id] && ans[id].p)) miss++;
      });
      Object.keys(ans).forEach(function (id) {
        var a = ans[id];
        if (a && a.ok === false && !wr[id]) lostWrong++;
      });
    });
    return { total: total, miss: miss, lostWrong: lostWrong };
  }

  function fix() {
    var A = window.__APP;
    if (!A || !A.S || !A.save) { setTimeout(fix, 700); return; }
    if (ls(DONE) === '1') return;
    var seed = window.__ACC_SEED;
    if (!seed) { setTimeout(fix, 700); return; }

    var st = countAll(A);
    /* 本机没有任何作答记录：这是新装或刚清空，绝不灌数据 */
    if (st.total === 0) return;
    /* 记录规模太小 = 用户刚开始刷题，错题本与答案对不上是正常的，不动 */
    if (st.total < MIN_TOTAL) return;
    /* 缺口不明显 = 只是零星重做留下的痕迹，不动 */
    if (st.miss < MIN_MISS && st.lostWrong < MIN_MISS) { lss(DONE, '1'); return; }

    var addedAns = 0, addedWrong = 0;
    Object.keys(seed).forEach(function (k) {
      var s = seed[k] || {};
      var sa = s.a || {}, sw = s.w || {};
      var u = A.S.user[k] || (A.S.user[k] = { answers: {}, wrong: {}, fav: [], notes: {} });
      u.answers = u.answers || {};
      u.wrong = u.wrong || {};

      Object.keys(sa).forEach(function (id) {
        if (!(u.answers[id] && u.answers[id].p)) {
          var src = sa[id] || {};
          u.answers[id] = {
            p: src.p || '', ok: !!src.ok, t: src.t || 0, ch: '', sec: ''
          };
          addedAns++;
        }
      });
      Object.keys(sw).forEach(function (id) {
        if (!u.wrong[id]) {
          var w = sw[id] || {};
          u.wrong[id] = { c: w.c || 1, t: w.t || 0 };
          addedWrong++;
        }
      });
    });

    lss(DONE, '1');
    if (!addedAns && !addedWrong) return;
    try { A.save(); } catch (e) {}
    try { if (A.renderHome) A.renderHome(); } catch (e) {}
    try { if (A.renderWrong) A.renderWrong(); } catch (e) {}
    try { if (A.renderMine) A.renderMine(); } catch (e) {}
    try { A.toast('已补回 ' + addedAns + ' 条作答 / ' + addedWrong + ' 条错题，统计已校准'); } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(fix, 1100); });
  } else {
    setTimeout(fix, 1100);
  }
})();