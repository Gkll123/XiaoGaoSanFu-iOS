'use strict';

/* ========== 基础 ========== */
var Q = new URLSearchParams(location.search);
var REL = Q.get('rel') || '';
var TITLE = Q.get('t') || '';

var pdfDoc = null, numPages = 0, scale = 1, baseW = 612;
var pages = [];            /* {no, el, items, rendered, task} */
var OCRDATA = null;
var curPage = 1;
var queue = [], qi = 0, paused = false;
var rate = 1.0;
var RATES = [1.0, 1.25, 1.5, 0.75, 2.0];
var DPR = Math.min(window.devicePixelRatio || 2, 2.5);
var MAX_LIVE = 6;          /* 同时保留 canvas 的页数上限，超出的释放回白底 */

function $(id){ return document.getElementById(id); }

function toast(m){
  var d = document.createElement('div');
  d.textContent = m;
  d.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);'
    + 'background:rgba(0,0,0,.88);color:#fff;padding:10px 16px;border-radius:11px;'
    + 'font-size:13px;z-index:99;max-width:78vw;text-align:center;line-height:1.5';
  document.body.appendChild(d);
  setTimeout(function(){ d.remove(); }, 1700);
}

function bridge(){ try { return window.AndroidPdf || null; } catch(e){ return null; } }
function tts(){ try { return window.AndroidTTS || null; } catch(e){ return null; } }
function b64ToBytes(b64){
  var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
  for(var i=0;i<n;i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ========== 主题：默认跟随 App 主界面；夜间模式可覆盖 ========== */
var APP_THEMES = ['green','paper','dark','jade'];
var THEME_MAP = {  /* 旧主题名收敛，与 app.js 的 migrateTheme 保持一致 */
  green:'green', paper:'paper', dark:'dark', jade:'jade',
  light:'green', sepia:'paper', eye:'green',
  ink:'dark', oled:'dark', warm:'dark'
};
var NIGHT_KEY = 'rdnight';

function appTheme(){
  var t = '';
  try {
    var raw = localStorage.getItem('tm3');
    if(raw){
      var d = JSON.parse(raw);
      t = (d && d.settings && d.settings.theme) || '';
    }
  } catch(e){ t = ''; }
  t = THEME_MAP[t] || t;
  if(APP_THEMES.indexOf(t) < 0) t = 'green';   /* 与 App 缺省主题一致 */
  return t;
}

function nightOn(){
  try { return localStorage.getItem(NIGHT_KEY) === '1'; } catch(e){ return false; }
}
function setNight(v){
  try { localStorage.setItem(NIGHT_KEY, v ? '1' : '0'); } catch(e){}
}

/* 夜间 = App 的 dark 主题色 + 画布反相；日间 = 直接跟随 App 主题 */
function applyTheme(){
  var n = nightOn();
  var t = n ? 'dark' : appTheme();
  document.documentElement.dataset.theme = t;
  document.documentElement.dataset.night = n ? '1' : '0';
  var btn = $('night');
  if(btn) btn.textContent = n ? '☀' : '☾';
}

/* 页面从后台回到前台时重读一次，App 里换了主题切回来立即生效 */
document.addEventListener('visibilitychange', function(){
  if(!document.hidden) applyTheme();
});
window.addEventListener('focus', applyTheme);

/* ========== 断点记忆（按文件路径存，与主题互不干扰） ========== */
function posKey(){ return 'rdpos:' + REL; }
function savePos(){
  try { localStorage.setItem(posKey(), String(curPage)); } catch(e){}
}
function loadPos(){
  try {
    var v = parseInt(localStorage.getItem(posKey()) || '1', 10);
    return (v >= 1 && v <= numPages) ? v : 1;
  } catch(e){ return 1; }
}

/* ========== 载入 PDF ========== */
function loadPdf(){
  $('ttl').textContent = TITLE || REL;
  var B = bridge();
  if(!B){ $('loadtxt').textContent = '请在 App 内打开'; return; }
  if(!REL){ $('loadtxt').textContent = '没拿到教材路径'; return; }

  $('loadtxt').textContent = '正在读取文件…';
  var root = '';
  try { root = B.root() || ''; } catch(e){ root = ''; }
  var full = (root ? root + '/' : '') + REL;
  var fileUrl = 'file://' + encodeURI(full);

  function viaBridge(){
    var b64 = '';
    try { b64 = B.readBase64(REL) || ''; } catch(e){ b64 = ''; }
    if(!b64){
      var dbg = '';
      try { dbg = ' | root=' + root + ' | size=' + B.sizeOf(REL) + ' | rel=' + REL; } catch(e2){ dbg = ' | err=' + e2; }
      $('loadtxt').textContent = '读不到教材：' + REL + dbg;
      return;
    }
    parse(b64ToBytes(b64));
  }

  function parse(bytes){
    $('loadtxt').textContent = '正在解析 PDF…';
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdfjs/pdf.worker.min.js';
    pdfjsLib.getDocument({ data: bytes }).promise.then(function(doc){
      pdfDoc = doc;
      numPages = doc.numPages;
      return loadOcrSidecar();
    }).then(function(){
      return initLayout();
    }).then(function(){
      $('load').style.display = 'none';
      layoutDone = true;
      onScroll();
      checkFill();
    }).catch(function(e){
      $('loadtxt').textContent = '解析失败：' + (e && e.message ? e.message : e);
    });
  }

  try{
    var xhr = new XMLHttpRequest();
    xhr.open('GET', fileUrl, true);
    xhr.responseType = 'arraybuffer';
    xhr.onload = function(){
      var st = xhr.status;
      if((st === 200 || st === 0) && xhr.response && xhr.response.byteLength > 4){
        var head = new Uint8Array(xhr.response, 0, 4);
        if(head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46){
          parse(new Uint8Array(xhr.response));
          return;
        }
      }
      viaBridge();
    };
    xhr.onerror = function(){ viaBridge(); };
    xhr.ontimeout = function(){ viaBridge(); };
    xhr.send();
  }catch(e){
    viaBridge();
  }
}

/* 扫描版 PDF 没有文字层，改读同名 .ocr.json
   打包版优先读 assets/ocr/<pdf基名>.json；读不到再回落到 PDF 同目录的外置 sidecar */
function ocrKeyOf(rel){
  var q = String(rel || '');
  var i = q.lastIndexOf('/');
  var base = i >= 0 ? q.slice(i + 1) : q;
  base = base.replace(/\.pdf$/i, '');
  return base;
}
function ocrAssetOf(base){
  var M = window.OCRMAP || null;
  if(M && M[base]) return M[base];
  var m = /^(\d+)_[^_]+_([0-9a-f]{8})$/.exec(base);
  return m ? (m[1] + '_' + m[2]) : null;
}
function xhrText(url){
  return new Promise(function(resolve){
    var req = new XMLHttpRequest();
    try { req.open('GET', url, true); } catch(e){ resolve(null); return; }
    req.onload = function(){
      if(req.status === 200 || req.status === 0) resolve(req.responseText || null);
      else resolve(null);
    };
    req.onerror = function(){ resolve(null); };
    req.ontimeout = function(){ resolve(null); };
    req.send();
  });
}
function loadOcrSidecar(){
  var base = ocrKeyOf(REL);
  var tries = [];
  var ak = ocrAssetOf(base);
  if(ak) tries.push('ocr/' + ak + '.json');
  var root = '';
  try { root = bridge().root() || ''; } catch(e){}
  var full = (root ? root + '/' : '') + REL;
  tries.push('file://' + encodeURI(full + '.ocr.json'));
  var k = 0;
  function next(){
    if(k >= tries.length){ OCRDATA = null; return Promise.resolve(); }
    var url = tries[k++];
    return xhrText(url).then(function(txt){
      if(txt){
        try {
          var d = JSON.parse(txt);
          if(d && d.pages && d.pages.length){ OCRDATA = d; return null; }
        } catch(e){}
      }
      return next();
    });
  }
  return Promise.resolve().then(next);
}
/* ========== 布局：先算好每页占位高度，canvas 懒渲染 ========== */
var layoutDone = false;

function initLayout(){
  return pdfDoc.getPage(1).then(function(p){
    var vp0 = p.getViewport({ scale: 1 });
    baseW = vp0.width || 612;
    var vw = document.documentElement.clientWidth || 360;
    /* 左右各留 6px 呼吸位，扫描件铺满屏宽 */
    scale = (vw - 12) / baseW;

    var doc = $('doc');
    doc.innerHTML = '';
    pages = [];

    /* 先建全部占位框（同步，很快），高度按第一页比例估 */
    var ratio = (vp0.height || 792) / baseW;
    for(var i=1;i<=numPages;i++){
      var box = document.createElement('div');
      box.className = 'pgbox';
      box.style.width = Math.round(baseW * scale) + 'px';
      box.style.height = Math.round(baseW * scale * ratio) + 'px';
      box.dataset.no = String(i);

      var ph = document.createElement('div');
      ph.className = 'ph';
      ph.textContent = i;
      box.appendChild(ph);

      doc.appendChild(box);
      pages.push({ no:i, el:box, items:[], rendered:false, task:null, ph:ph });
    }

    /* 逐页校正真实高度（不同页可能有横竖混排） */
    var seq = Promise.resolve();
    for(var k=1;k<=numPages;k++){
      (function(no){
        seq = seq.then(function(){
          return pdfDoc.getPage(no).then(function(pg){
            var vp = pg.getViewport({ scale: scale });
            var rec = pages[no-1];
            rec.vp = vp;
            rec.w = vp.width;
            rec.h = vp.height;
            rec.el.style.width = vp.width + 'px';
            rec.el.style.height = vp.height + 'px';
          }).catch(function(){});
        });
      })(k);
    }

    return seq.then(function(){
      curPage = loadPos();
      updatePg();
      gotoPage(curPage, true);
      /* 首屏附近先渲染 */
      renderAround(curPage);
    });
  });
}

/* ========== 单页渲染 ========== */
function renderPage(rec){
  if(rec.rendered || rec.task) return rec.task || Promise.resolve();
  var no = rec.no;
  rec.task = pdfDoc.getPage(no).then(function(page){
    var vp = page.getViewport({ scale: scale });
    rec.w = vp.width; rec.h = vp.height;
    rec.el.style.width = vp.width + 'px';
    rec.el.style.height = vp.height + 'px';

    var cv = document.createElement('canvas');
    cv.width = Math.floor(vp.width * DPR);
    cv.height = Math.floor(vp.height * DPR);
    cv.style.width = vp.width + 'px';
    cv.style.height = vp.height + 'px';
    var ctx = cv.getContext('2d', { alpha:false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.scale(DPR, DPR);

    var tl = document.createElement('div');
    tl.className = 'tl';
    rec.tl = tl;
    rec.cv = cv;

    rec.el.insertBefore(cv, rec.el.firstChild);
    rec.el.appendChild(tl);

    return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function(){
      var ocrPage = OCRDATA && OCRDATA.pages && OCRDATA.pages[no - 1];
      if(ocrPage && ocrPage.lines && ocrPage.lines.length){
        buildTextLayerFromOcr(rec, vp, ocrPage, tl);
        return null;
      }
      return page.getTextContent().then(function(tc){
        buildTextLayer(rec, vp, tc, tl);
      });
    }).then(function(){
      rec.rendered = true;
      rec.el.classList.add('ready');
      if(rec.ph){ rec.ph.remove(); rec.ph = null; }
      page.cleanup && page.cleanup();
    });
  }).catch(function(){
    rec.task = null;
  });
  return rec.task;
}

/* 释放远端 canvas，只留白底占位，控制内存 */
function releasePage(rec){
  if(!rec.rendered || !rec.cv) return;
  rec.cv.width = 0; rec.cv.height = 0;
  if(rec.cv.parentNode) rec.cv.parentNode.removeChild(rec.cv);
  if(rec.tl && rec.tl.parentNode) rec.tl.parentNode.removeChild(rec.tl);
  rec.cv = null; rec.tl = null;
  rec.items = [];
  rec.rendered = false;
  rec.task = null;
  var ph = document.createElement('div');
  ph.className = 'ph';
  ph.textContent = rec.no;
  rec.ph = ph;
  rec.el.appendChild(ph);
}

function visibleRange(){
  var wrap = $('wrap');
  var top = wrap.scrollTop, h = wrap.clientHeight;
  var out = [];
  for(var i=0;i<pages.length;i++){
    var el = pages[i].el;
    var t = el.offsetTop, b = t + el.offsetHeight;
    if(b >= top - h * 0.6 && t <= top + h * 1.6) out.push(pages[i]);
  }
  return out;
}

function renderAround(no){
  /* 当前页 + 前后各一页优先 */
  [no, no+1, no-1, no+2, no-2].forEach(function(n){
    if(n >= 1 && n <= numPages && pages[n-1]) renderPage(pages[n-1]);
  });
  /* 其余可见的补上 */
  visibleRange().forEach(function(r){ renderPage(r); });
  /* 回收远端 */
  var live = pages.filter(function(r){ return r.rendered; });
  if(live.length > MAX_LIVE){
    var keep = {};
    keep[no] = 1; keep[no+1] = 1; keep[no-1] = 1;
    for(var i=0;i<live.length && pages.filter(function(r){return r.rendered;}).length > MAX_LIVE;i++){
      var r = live[i];
      if(keep[r.no]) continue;
      var d = Math.abs(r.no - no);
      if(d >= 4) releasePage(r);
    }
  }
}

/* 滚到底补渲染：防止快速滑动出现空白 */
function checkFill(){
  var wrap = $('wrap');
  var nearBottom = wrap.scrollTop + wrap.clientHeight > wrap.scrollHeight - wrap.clientHeight * 0.35;
  if(nearBottom){
    for(var i=0;i<pages.length;i++){
      if(!pages[i].rendered && !pages[i].task){
        renderPage(pages[i]);
        if(i > curPage + 6) break;
      }
    }
  }
}

/* ========== 文字层 ========== */
function buildTextLayerFromOcr(rec, vp, ocrPage, tl){
  var frag = document.createDocumentFragment();
  var bx = vp.width / (ocrPage.w || vp.width);
  var by = vp.height / (ocrPage.h || vp.height);

  ocrPage.lines.forEach(function(ln, idx){
    var str = ln.t;
    if(!str || !str.trim()) return;
    var x = ln.x * bx;
    var y = ln.y * by;
    var w = ln.w * bx;
    var h = ln.h * by;
    if(!(h > 0)) return;

    var span = document.createElement('span');
    span.textContent = str;
    span.style.left = x + 'px';
    span.style.top = y + 'px';
    span.style.fontSize = h + 'px';
    span.style.display = 'block';
    span.style.width = Math.max(w, h * 0.8) + 'px';
    span.style.height = h + 'px';
    /* 高度放宽 22%，扫描件行距紧，给点余量好点中 */
    span.style.paddingBottom = '0px';
    span.dataset.i = String(idx);
    frag.appendChild(span);

    rec.items.push({ idx:idx, text:str, span:span, x:x, y:y, h:h, w:w });
  });

  tl.appendChild(frag);
  bindLayerTap(rec, tl);
}

function buildTextLayer(rec, vp, tc, tl){
  var util = pdfjsLib.Util;
  var styles = tc.styles || {};
  var frag = document.createDocumentFragment();

  tc.items.forEach(function(it, idx){
    var str = it.str;
    if(!str || !str.trim()) return;
    var tx = util.transform(vp.transform, it.transform);
    var angle = Math.atan2(tx[1], tx[0]);
    var fs = Math.hypot(tx[2], tx[3]);
    if(!(fs > 0)) fs = 12;

    var span = document.createElement('span');
    span.textContent = str;
    span.style.left = tx[4] + 'px';
    span.style.top = (tx[5] - fs) + 'px';
    span.style.fontSize = fs + 'px';
    span.style.lineHeight = '1';
    span.style.height = fs + 'px';
    span.style.fontFamily = (styles[it.fontName] && styles[it.fontName].fontFamily) || 'sans-serif';
    if(angle) span.style.transform = 'rotate(' + angle + 'rad)';
    span.dataset.i = String(idx);
    frag.appendChild(span);

    rec.items.push({ idx:idx, text:str, span:span, x:tx[4], y:tx[5], h:fs });
  });

  tl.appendChild(frag);
  bindLayerTap(rec, tl);
}

function bindLayerTap(rec, tl){
  tl.addEventListener('click', function(ev){
    var s = ev.target;
    if(!s || s.tagName !== 'SPAN') return;
    /* 选区模式：点一下加进来，不触发朗读 */
    if(window.__RX && window.__RX.selMode){
      if(window.__rxAddSel) window.__rxAddSel(s);
      ev.stopPropagation();
      return;
    }
    startFrom(rec.no, parseInt(s.dataset.i, 10));
  });
  if(window.__rxBindLayer) window.__rxBindLayer(tl);
}

/* ========== 朗读 ========== */
function buildQueue(fromPage, fromIdx){
  var all = [];
  for(var p = fromPage; p <= numPages; p++){
    var rec = pages[p-1];
    if(!rec || !rec.rendered || !rec.items.length) continue;

    var rows = {};
    rec.items.forEach(function(it){
      var key = Math.round(it.y / Math.max(it.h * 0.6, 4));
      (rows[key] || (rows[key] = [])).push(it);
    });
    var keys = Object.keys(rows).map(Number).sort(function(a,b){ return a-b; });
    keys.forEach(function(kk){
      var line = rows[kk].sort(function(a,b){ return a.x - b.x; });
      var text = line.map(function(o){ return o.text; }).join('')
        .replace(/\s+/g,' ').trim();
      if(!text) return;
      all.push({
        page: p,
        text: text,
        spans: line.map(function(o){ return o.span; }),
        firstIdx: line[0].idx
      });
    });
  }

  var startAt = all.length;
  if(fromIdx <= 0){
    for(var i2=0;i2<all.length;i2++){
      if(all[i2].page >= fromPage){ startAt = i2; break; }
    }
  } else {
    for(var i3=0;i3<all.length;i3++){
      if(all[i3].page === fromPage && all[i3].firstIdx >= fromIdx){ startAt = i3; break; }
      if(all[i3].page > fromPage){ startAt = i3; break; }
    }
    if(startAt > 0 && all[startAt-1] && all[startAt-1].page === fromPage) startAt--;
  }
  return all.slice(startAt);
}

function clearSay(){
  var els = document.querySelectorAll('.tl span.say');
  for(var i=0;i<els.length;i++) els[i].classList.remove('say');
}

function speakNext(){
  if(paused) return;
  if(qi >= queue.length){
    clearSay(); stopAll();
    toast('本章读完了');
    return;
  }
  var cur = queue[qi];
  clearSay();
  (cur.spans || []).forEach(function(s){ if(s) s.classList.add('say'); });

  /* 朗读跟随：整段亮底 + 滚到可见，只在脱离视野时才滚 */
  var rec = pages[cur.page-1];
  if(rec && cur.spans && cur.spans[0] && rec.rendered){
    var wrap = $('wrap');
    var sr = cur.spans[0].getBoundingClientRect();
    var wr = wrap.getBoundingClientRect();
    var padTop = 90, padBot = 110;
    if(sr.top < wr.top + padTop || sr.bottom > wr.bottom - padBot){
      try { cur.spans[0].scrollIntoView({ block:'center', behavior:'smooth' }); } catch(e){}
    }
  }

  if(rec && !rec.rendered) renderPage(rec);
  renderAround(cur.page);

  curPage = cur.page; updatePg();

  var T = tts();
  if(!T){ toast('没有可用的语音引擎'); stopAll(); return; }

  var txt = cur.text.replace(/[\u0000-\u001f]/g,'');
  try { T.speak(txt, rate); } catch(e){}

  var ms = Math.max(1100, Math.round(txt.length / (4.6 * rate) * 1000) + 420);
  qi++;
  window.__ttsTimer = setTimeout(speakNext, ms);
}

function stopAll(){
  if(window.__ttsTimer){ clearTimeout(window.__ttsTimer); window.__ttsTimer = null; }
  var T = tts();
  if(T && T.stop){ try { T.stop(); } catch(e){} }
  clearSay();
  paused = false;
  $('play').textContent = '▶ 朗读';
  $('play').classList.remove('on');
}

function startFrom(pageNo, idx){
  stopAll();
  /* 从当前页往后，按需逐页补渲染，避免整本一次性抽文字 */
  queue = buildQueue(pageNo, idx || 0);
  qi = 0;
  if(!queue.length){
    /* 该页还没渲染完，等一下重试一次 */
    var rec = pages[pageNo-1];
    if(rec && !rec.rendered){
      toast('这页还在渲染，稍后再点');
      renderPage(rec);
      return;
    }
    toast('这页没有文字层（扫描件），文字识别完成后再点');
    return;
  }
  $('play').textContent = '❙❙ 暂停';
  $('play').classList.add('on');
  speakNext();
}

/* ========== 导航 ========== */
function pageAtScroll(){
  var wrap = $('wrap');
  var mid = wrap.scrollTop + wrap.clientHeight * 0.35;
  var best = 1;
  for(var i=0;i<pages.length;i++){
    if(pages[i].el.offsetTop <= mid) best = pages[i].no; else break;
  }
  return best;
}

function updatePg(){
  $('pg').textContent = curPage + ' / ' + (numPages || '-');
  var pct = numPages ? Math.round(curPage / numPages * 100) : 0;
  $('pct').textContent = pct + '%';
  var bar = document.querySelector('#prog i');
  if(bar) bar.style.width = pct + '%';
}

function gotoPage(no, instant){
  if(no < 1) no = 1;
  if(no > numPages) no = numPages;
  var rec = pages[no-1];
  if(!rec) return;
  var target = rec.el.offsetTop - 8;
  if(instant){
    $('wrap').scrollTop = target;
  } else {
    try { $('wrap').scrollTo({ top: target, behavior:'smooth' }); }
    catch(e){ $('wrap').scrollTop = target; }
  }
  curPage = no;
  updatePg();
  savePos();
  renderAround(no);
}

/* ========== 交互 ========== */
var lastScroll = 0, chromeHidden = false, chromeTimer = null;

function setChrome(hidden){
  if(chromeHidden === hidden) return;
  chromeHidden = hidden;
  $('bar').classList.toggle('up', hidden);
  $('ctrl').classList.toggle('up', hidden);
}

function onScroll(){
  var wrap = $('wrap');
  var y = wrap.scrollTop;
  var dy = y - lastScroll;
  lastScroll = y;

  curPage = pageAtScroll();
  updatePg();
  savePos();
  renderAround(curPage);

  if(dy > 6 && y > 90) setChrome(true);
  else if(dy < -6) setChrome(false);

  if(chromeTimer){ clearTimeout(chromeTimer); chromeTimer = null; }
  chromeTimer = setTimeout(checkFill, 160);
}

$('wrap').addEventListener('scroll', onScroll, { passive:true });

/* 点空白处切换工具栏 */
$('wrap').addEventListener('click', function(ev){
  var s = ev.target;
  if(s && s.tagName === 'SPAN') return;
  setChrome(!chromeHidden);
});

/* 底部：翻页 */
$('prev').onclick = function(){ gotoPage(curPage - 1); };
$('next').onclick = function(){ gotoPage(curPage + 1); };

/* 页码 → 跳转面板 */
$('pg').onclick = function(){
  $('jumpin').value = String(curPage);
  $('jump').classList.add('on');
  setTimeout(function(){ try { $('jumpin').focus(); $('jumpin').select(); } catch(e){} }, 60);
};
$('jumpc').onclick = function(){ $('jump').classList.remove('on'); };
$('jump').onclick = function(ev){ if(ev.target === $('jump')) $('jump').classList.remove('on'); };
$('jumpgo').onclick = function(){
  var v = parseInt($('jumpin').value, 10);
  $('jump').classList.remove('on');
  if(!(v >= 1)) return;
  if(v > numPages) v = numPages;
  gotoPage(v);
};
$('jumpin').addEventListener('keydown', function(ev){
  if(ev.key === 'Enter'){ $('jumpgo').click(); }
});

/* 夜间模式开关：只切主题与画布反相，不影响阅读位置 */
$('night').onclick = function(){
  setNight(!nightOn());
  applyTheme();
};

/* 朗读按钮 */
$('play').onclick = function(){
  if(!queue.length){
    startFrom(curPage, 0);
    return;
  }
  if(paused){
    paused = false;
    $('play').textContent = '❙❙ 暂停';
    speakNext();
  } else {
    paused = true;
    if(window.__ttsTimer){ clearTimeout(window.__ttsTimer); window.__ttsTimer = null; }
    var T = tts();
    if(T && T.stop){ try { T.stop(); } catch(e){} }
    $('play').textContent = '▶ 继续';
  }
};

/* 语速 */
$('rate').onclick = function(){
  var i = RATES.indexOf(rate);
  rate = RATES[(i + 1) % RATES.length];
  $('rate').textContent = rate.toFixed(2).replace(/0$/,'') + '×';
  if(queue.length && !paused){
    if(window.__ttsTimer){ clearTimeout(window.__ttsTimer); window.__ttsTimer = null; }
    qi = Math.max(0, qi - 1);
    speakNext();
  }
};

/* 返回 */
$('bk').onclick = function(){
  stopAll();
  try { window.AndroidPdf.back ? window.AndroidPdf.back() : history.back(); }
  catch(e){ history.back(); }
};

/* 双指缩放：拖动时只改盒子尺寸（即时响应），松手再重渲 */
var pinch = { on:false, d0:0, s0:1 };
var scaleTimer = null, pendingScale = null;

function dist(t){
  var dx = t[0].clientX - t[1].clientX;
  var dy = t[0].clientY - t[1].clientY;
  return Math.hypot(dx, dy);
}

/* 按 scale 重排所有占位框：宽 = baseW*scale，高 = 宽 * 该页原始高宽比 */
function relayoutBoxes(ns){
  var w = baseW * ns;
  for(var i=0;i<pages.length;i++){
    var r = pages[i];
    var ar = (r.vp && r.vp.width) ? (r.vp.height / r.vp.width)
             : ((r.el.offsetWidth) ? (r.el.offsetHeight / r.el.offsetWidth) : 1.29);
    r.el.style.width = Math.round(w) + 'px';
    r.el.style.height = Math.round(w * ar) + 'px';
  }
}

/* 拖动过程：只缩放盒子，不重渲，保证跟手 */
function previewScale(ns){
  pendingScale = Math.max(0.55, Math.min(ns, 3.2));
  if(scaleTimer) return;
  scaleTimer = setTimeout(function(){
    scaleTimer = null;
    if(pendingScale && Math.abs(pendingScale - scale) > 0.015){
      scale = pendingScale;
      relayoutBoxes(scale);
    }
  }, 60);
}

/* 松手：按最终 scale 坍掉所有 canvas，重渲当前视野 */
function commitScale(){
  pendingScale = null;
  if(scaleTimer){ clearTimeout(scaleTimer); scaleTimer = null; }
  relayoutBoxes(scale);
  pages.forEach(function(r){ if(r.rendered || r.task) releasePage(r); });
  var no = pageAtScroll();
  curPage = no;
  updatePg();
  savePos();
  renderAround(no);
}

$('wrap').addEventListener('touchstart', function(ev){
  if(ev.touches.length === 2){
    pinch.on = true;
    pinch.d0 = dist(ev.touches);
    pinch.s0 = scale;
  }
}, { passive:true });

$('wrap').addEventListener('touchmove', function(ev){
  if(pinch.on && ev.touches.length === 2){
    ev.preventDefault();
    var d = dist(ev.touches);
    if(pinch.d0 > 0) previewScale(pinch.s0 * (d / pinch.d0));
  }
}, { passive:false });

$('wrap').addEventListener('touchend', function(ev){
  if(ev.touches.length < 2 && pinch.on){
    pinch.on = false;
    commitScale();
  }
}, { passive:true });

$('wrap').addEventListener('touchcancel', function(){
  if(pinch.on){ pinch.on = false; commitScale(); }
}, { passive:true });

/* 键盘（外接/调试） */
document.addEventListener('keydown', function(ev){
  if(ev.key === 'ArrowDown' || ev.key === 'PageDown'){ gotoPage(curPage + 1); ev.preventDefault(); }
  else if(ev.key === 'ArrowUp' || ev.key === 'PageUp'){ gotoPage(curPage - 1); ev.preventDefault(); }
});

/* 启动 */
applyTheme();
loadPdf();