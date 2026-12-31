'use strict';
/* ===== 教材阅读器扩展：文字复制 + AI 助手 ===== */

var RX = {
  selMode: false,
  selSpans: [],
  lpTimer: null,
  lpMoved: false,
  lpX0: 0, lpY0: 0,
  lpSpan: null,
  aiHist: [],
  aiQuote: '',
  aiBusy: false
};

function rx$(id){ return document.getElementById(id); }

/* ---------- 选区文字 ---------- */
function rxSelText(){
  var native = '';
  try{ native = String(window.getSelection ? window.getSelection().toString() : '').trim(); }catch(e){ native = ''; }
  if(native) return native;
  if(!RX.selSpans.length) return '';
  var arr = RX.selSpans.slice().sort(function(a, b){
    var ay = parseFloat(a.style.top) || 0, by = parseFloat(b.style.top) || 0;
    if(Math.abs(ay - by) > 6) return ay - by;
    return (parseFloat(a.style.left) || 0) - (parseFloat(b.style.left) || 0);
  });
  var out = '', lastY = null;
  for(var i = 0; i < arr.length; i++){
    var s = arr[i];
    var y = parseFloat(s.style.top) || 0;
    var h = parseFloat(s.style.height) || 14;
    if(lastY !== null && Math.abs(y - lastY) > h * 0.6) out += '\n';
    out += s.textContent;
    lastY = y;
  }
  return out.trim();
}

function rxClearSel(){
  for(var i = 0; i < RX.selSpans.length; i++) RX.selSpans[i].classList.remove('sel');
  RX.selSpans = [];
  RX.selMode = false;
  var b = rx$('selbar'); if(b) b.classList.remove('on');
}

function rxAddSel(s){
  if(RX.selSpans.indexOf(s) < 0){ RX.selSpans.push(s); s.classList.add('sel'); }
  RX.selMode = true;
  rxShowSelBar();
}

function rxShowSelBar(){
  var bar = rx$('selbar');
  if(!bar) return;
  var txt = rxSelText();
  var cnt = rx$('selcnt');
  if(cnt) cnt.textContent = txt.length + ' 字';
  if(!txt){ bar.classList.remove('on'); return; }
  var base = RX.selSpans.length ? RX.selSpans[RX.selSpans.length - 1] : null;
  var r = base ? base.getBoundingClientRect()
               : { left: window.innerWidth / 2, width: 0, top: 130, bottom: 150 };
  var x = Math.max(110, Math.min(window.innerWidth - 110, r.left + r.width / 2));
  var y = r.top - 10;
  if(y < 120) y = (r.bottom || 150) + 56;
  bar.style.left = x + 'px';
  bar.style.top = y + 'px';
  bar.classList.add('on');
}

/* ---------- 复制到系统剪贴板 ---------- */
function rxCopy(txt){
  txt = String(txt || '');
  if(!txt.replace(/\s/g, '')){ toast('没有可复制的内容'); return false; }
  var B = null;
  try{ B = window.AndroidPdf || null; }catch(e){ B = null; }
  if(B && typeof B.copyText === 'function'){
    try{
      var r = String(B.copyText(txt) || '');
      if(r.indexOf('OK') === 0){ toast('已复制 ' + txt.length + ' 字'); return true; }
    }catch(e){}
  }
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(txt).then(function(){
        toast('已复制 ' + txt.length + ' 字');
      }, function(){ rxCopyFallback(txt); });
      return true;
    }
  }catch(e){}
  return rxCopyFallback(txt);
}

function rxCopyFallback(txt){
  try{
    var ta = document.createElement('textarea');
    ta.value = txt;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, txt.length);
    var ok = false;
    try{ ok = document.execCommand('copy'); }catch(e){ ok = false; }
    ta.remove();
    toast(ok ? ('已复制 ' + txt.length + ' 字') : '复制失败，长按选中后手动复制');
    return ok;
  }catch(e){
    toast('复制失败：' + (e.message || e));
    return false;
  }
}

/* ---------- 取页面纯文字（优先 OCR 原始数据，未渲染的页也能取到） ---------- */
function rxPageText(no){
  var op = OCRDATA && OCRDATA.pages && OCRDATA.pages[no - 1];
  if(op && op.lines && op.lines.length){
    var ls = op.lines.slice().sort(function(a, b){
      if(Math.abs(a.y - b.y) > Math.max(a.h, b.h) * 0.6) return a.y - b.y;
      return a.x - b.x;
    });
    var o = '', ly = null;
    for(var i = 0; i < ls.length; i++){
      var l = ls[i];
      if(ly !== null && Math.abs(l.y - ly) > Math.max(l.h, 4) * 0.6) o += '\n';
      o += l.t;
      ly = l.y;
    }
    return o.trim();
  }
  var rec = pages[no - 1];
  if(!rec || !rec.items || !rec.items.length) return '';
  var arr = rec.items.slice().sort(function(a, b){
    if(Math.abs(a.y - b.y) > Math.max(a.h, b.h) * 0.6) return a.y - b.y;
    return a.x - b.x;
  });
  var out = '', lastY = null;
  for(var j = 0; j < arr.length; j++){
    var it = arr[j];
    if(lastY !== null && Math.abs(it.y - lastY) > Math.max(it.h, 4) * 0.6) out += '\n';
    out += it.text;
    lastY = it.y;
  }
  return out.trim();
}

function rxChapterText(){
  var parts = [];
  for(var p = 1; p <= numPages; p++){
    var t = rxPageText(p);
    if(t) parts.push('【第 ' + p + ' 页】\n' + t);
  }
  return parts.join('\n\n');
}

/* ---------- AI 通道：读 app.js 存的同一份配置 ---------- */
function rxAiConf(){
  var o = {};
  try{ o = JSON.parse(localStorage.getItem('__aiConf') || '{}') || {}; }catch(e){ o = {}; }
  if(o.mode !== 'free' && o.mode !== 'own') o.mode = 'free';
  return o;
}

function rxNormUrl(raw){
  var url = String(raw || '').trim();
  if(!url) return 'https://api.deepseek.com/chat/completions';
  if(!/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
  url = url.replace(/\/+$/, '');
  if(/\/anthropic(\/|$)/i.test(url) || /\/v1\/messages$/i.test(url) || /\/messages$/i.test(url)) return url;
  if(/\/chat\/completions$/i.test(url)) return url;
  if(/\/v\d+$/i.test(url)) return url + '/chat/completions';
  return url + '/chat/completions';
}

function rxTimeoutSignal(ms){
  try{ if(AbortSignal && AbortSignal.timeout) return AbortSignal.timeout(ms); }catch(e){}
  var c = new AbortController();
  setTimeout(function(){ c.abort(); }, ms);
  return c.signal;
}

function rxPickText(raw){
  var s = String(raw == null ? '' : raw);
  if(/^\s*data:\s*\{/m.test(s) || /\ndata:\s*\{/.test(s)){
    var buf = '', rs = '', saw = false;
    s.split(/\r?\n/).forEach(function(line){
      var m = line.match(/^\s*data:\s*(.*)$/);
      if(!m) return;
      var p = m[1].trim();
      if(!p || p === '[DONE]') return;
      var o; try{ o = JSON.parse(p); }catch(e){ return; }
      saw = true;
      var d = (o.choices && o.choices[0] && (o.choices[0].delta || {})) || {};
      if(d.content) buf += d.content;
      if(d.reasoning_content) rs += d.reasoning_content;
    });
    if(buf.trim()) return buf.trim();
    if(rs.trim()) return rs.trim();
    if(saw) throw new Error('模型把预算花在思考上，没出正文');
  }
  var j; try{ j = JSON.parse(s); }catch(e){ throw new Error('返回不是 JSON：' + s.slice(0, 140)); }
  if(j && j.error) throw new Error('模型报错：' + String(j.error.message || JSON.stringify(j.error)).slice(0, 160));
  var t = '';
  if(j && j.choices && j.choices[0]){
    var c = j.choices[0], msg = c.message || c.delta || {};
    t = msg.content || c.text || '';
    if(!String(t).trim() && msg.reasoning_content) t = msg.reasoning_content;
  }
  if(!t && j && j.candidates && j.candidates[0] && j.candidates[0].content)
    t = (j.candidates[0].content.parts || []).map(function(p){ return p.text || ''; }).join('');
  if(!t && j && j.content && j.content[0] && j.content[0].text) t = j.content[0].text;
  if(!String(t).trim()) throw new Error('模型返回为空：' + s.slice(0, 140));
  return String(t).trim();
}

/* 自己的接口（OpenAI 兼容 + Anthropic 兼容），流式回调 */
async function rxAskOwn(prompt, conf, onDelta){
  var url = rxNormUrl(conf.url);
  var anth = /\/anthropic(\/|$)/i.test(url) || /\/v1\/messages$/i.test(url) || /\/messages$/i.test(url);
  var model = String(conf.model || '').trim() || (anth ? 'claude-3-5-sonnet' : 'deepseek-chat');
  var key = String(conf.key || '').trim();
  var hdrs = anth
    ? { 'Content-Type':'application/json', 'x-api-key': key, 'anthropic-version':'2023-06-01' }
    : { 'Content-Type':'application/json', 'Authorization':'Bearer ' + key };
  var body = anth
    ? { model: model, max_tokens: 4000, stream: true, messages: [{ role:'user', content: prompt }] }
    : { model: model, temperature: 0.6, max_tokens: 8000, stream: true, messages: [{ role:'user', content: prompt }] };

  var r;
  try{
    r = await fetch(url, { method:'POST', headers: hdrs, body: JSON.stringify(body), signal: rxTimeoutSignal(120000) });
  }catch(e){
    var m = String((e && e.message) || e);
    if(e && e.name === 'AbortError') throw new Error('请求超时（120 秒没回）');
    if(/Failed to fetch|NetworkError|Load failed|CORS/i.test(m)) throw new Error('连不上：这个厂商没开跨域。换 DeepSeek / 硅基流动 / 通义 / Kimi / OpenRouter');
    throw new Error('连不上：' + m);
  }
  if(!r.ok){
    var eb = await r.text().catch(function(){ return ''; });
    throw new Error('HTTP ' + r.status + '：' + String(eb).slice(0, 160));
  }
  var ct = '';
  try{ ct = (r.headers.get('content-type') || ''); }catch(e){}
  if(/event-stream/i.test(ct) && r.body && r.body.getReader){
    var reader = r.body.getReader(), dec = new TextDecoder('utf-8');
    var buf = '', text = '', reason = '';
    for(;;){
      var st = await reader.read();
      if(st.done) break;
      buf += dec.decode(st.value, { stream:true });
      var lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for(var i = 0; i < lines.length; i++){
        var mm = lines[i].match(/^\s*data:\s*(.*)$/);
        if(!mm) continue;
        var pl = mm[1].trim();
        if(!pl || pl === '[DONE]') continue;
        var oj; try{ oj = JSON.parse(pl); }catch(e){ continue; }
        var dl = (oj.choices && oj.choices[0] && (oj.choices[0].delta || {})) || {};
        if(dl.content){ text += dl.content; if(onDelta) { try{ onDelta(text); }catch(e){} } }
        if(dl.reasoning_content) reason += dl.reasoning_content;
        if(oj.type === 'content_block_delta' && oj.delta && oj.delta.text){
          text += oj.delta.text; if(onDelta) { try{ onDelta(text); }catch(e){} }
        }
      }
    }
    if(String(text).trim()) return String(text).trim();
    if(String(reason).trim()) return String(reason).trim();
  }
  var raw = await r.text().catch(function(){ return ''; });
  return rxPickText(raw);
}

/* 内置免费通道（与 app.js 同源，45 秒一道闸） */
var RX_GAP_KEY = '__aiLastAsk';
var RX_MIN_GAP = 45000;
function rxLastAsk(){ try{ return parseInt(localStorage.getItem(RX_GAP_KEY) || '0', 10) || 0; }catch(e){ return 0; } }
function rxSetLastAsk(t){ try{ localStorage.setItem(RX_GAP_KEY, String(t)); }catch(e){} }

async function rxAskFree(prompt, onDelta){
  var wait = Math.max(0, RX_MIN_GAP - (Date.now() - rxLastAsk()));
  if(wait > 0){
    var left = Math.ceil(wait / 1000);
    for(var s = left; s > 0; s--){
      if(onDelta) { try{ onDelta('（免费通道限速，' + s + ' 秒后自动发送…）'); }catch(e){} }
      await new Promise(function(res){ setTimeout(res, 1000); });
    }
  }
  rxSetLastAsk(Date.now());
  var mods = ['openai', 'mistral', 'openai-fast'];
  var lastErr = null;
  for(var a = 0; a < 2; a++){
    try{
      var r = await fetch('https://text.pollinations.ai/', {
        method:'POST',
        headers:{ 'Content-Type':'application/json' },
        body: JSON.stringify({ messages: [{ role:'user', content: prompt }], model: mods[a % mods.length] }),
        signal: rxTimeoutSignal(70000)
      });
      if(r.status === 402 || r.status === 429 || r.status === 502 || r.status === 503){
        lastErr = '限流';
        continue;
      }
      if(!r.ok) throw new Error('HTTP ' + r.status);
      var t = await r.text();
      if(!String(t).trim()) throw new Error('空回复');
      return String(t).trim();
    }catch(e){
      lastErr = (e && e.name === 'AbortError') ? '超时' : ((e && e.message) || '连接失败');
      if(a === 0) await new Promise(function(res){ setTimeout(res, 3000); });
    }
  }
  throw new Error('免费通道' + (lastErr || '失败') + '（约 45 秒一次，可去 App 的 AI 设置填自己的 Key）');
}

function rxAsk(prompt, onDelta){
  var conf = rxAiConf();
  if(conf.mode !== 'free' && conf.key) return rxAskOwn(prompt, conf, onDelta);
  return rxAskFree(prompt, onDelta);
}

/* ---------- AI 面板 ---------- */
function rxAiBubble(kind, txt){
  var log = rx$('aiplog');
  if(!log) return null;
  var d = document.createElement('div');
  d.className = 'aim ' + kind;
  d.textContent = txt;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}

function rxAiOpen(quote){
  var p = rx$('aip');
  if(!p) return;
  RX.aiQuote = String(quote || '').trim();
  var log = rx$('aiplog');
  if(log && !log.children.length){
    rxAiBubble('ai', '我是教材助手。你可以：\n· 长按任意一行选中 → 点「🤖 问 AI」\n· 长按页面空白 → 复制本页 / 就本页提问\n· 或直接在下面输入问题');
  }
  if(RX.aiQuote && log){
    var q = document.createElement('div');
    q.className = 'aim quote';
    q.textContent = RX.aiQuote.length > 400
      ? RX.aiQuote.slice(0, 400) + '…（共 ' + RX.aiQuote.length + ' 字）'
      : RX.aiQuote;
    log.appendChild(q);
    log.scrollTop = log.scrollHeight;
  }
  p.classList.add('on');
  setTimeout(function(){
    var t = rx$('aipq');
    if(t && !RX.aiQuote) { try{ t.focus(); }catch(e){} }
  }, 300);
}

function rxAiClose(){
  var p = rx$('aip');
  if(p) p.classList.remove('on');
  try{ var t = rx$('aipq'); if(t) t.blur(); }catch(e){}
}

async function rxAiSend(){
  if(RX.aiBusy) return;
  var inp = rx$('aipq');
  var q0 = inp ? inp.value.trim() : '';
  var quote = RX.aiQuote;
  if(!q0 && !quote){ toast('说点什么再发'); return; }

  var ctx = '';
  if(quote) ctx += '【教材原文】\n' + quote + '\n\n';
  ctx += '【学生问题】\n' + (q0 || '请把上面这段教材讲明白：它在说什么、关键点在哪、考试怎么考。');

  RX.aiBusy = true;
  var send = rx$('aipsend');
  if(send) send.disabled = true;
  if(inp) inp.value = '';
  RX.aiQuote = '';

  rxAiBubble('me', q0 || '（就这段提问）');
  var bubble = rxAiBubble('ai', '思考中…');
  var sp = document.createElement('span');
  sp.className = 'aispin';
  if(bubble){ bubble.textContent = ''; bubble.appendChild(sp); bubble.appendChild(document.createTextNode(' 思考中…')); }

  var sys = '你是航海船员适任考试（三副/二副，沿海航区）的辅导老师，正在帮学生读教材。'
    + '当前章节：' + (TITLE || REL || '未命名') + '，第 ' + curPage + ' / ' + numPages + ' 页。\n'
    + '要求：用中文，条理清晰，可分点、可举例、可给记忆口诀、可补规则条文与数值；'
    + '不要客套话，不要复述原文，不要写 markdown 加粗与 LaTeX。\n\n';

  var prompt = sys + ctx;
  try{
    var out = await rxAsk(prompt, function(txt){
      if(bubble) bubble.textContent = txt;
      var lg = rx$('aiplog'); if(lg) lg.scrollTop = lg.scrollHeight;
    });
    if(bubble) bubble.textContent = out;
    RX.aiHist.push({ q: q0, a: out });
    if(RX.aiHist.length > 20) RX.aiHist.shift();
  }catch(e){
    if(bubble) bubble.textContent = '出错了：' + ((e && e.message) || e);
  }finally{
    RX.aiBusy = false;
    if(send) send.disabled = false;
    var lg2 = rx$('aiplog'); if(lg2) lg2.scrollTop = lg2.scrollHeight;
  }
}

/* ---------- 长按页面空白：页面菜单 ---------- */
var RX_PM = { timer: null, moved: false, x: 0, y: 0 };

function rxHidePageMenu(){
  var m = rx$('pagemenu');
  if(m) m.classList.remove('on');
}

function rxShowPageMenu(x, y){
  var m = rx$('pagemenu');
  if(!m) return;
  m.classList.add('on');
  var w = 196, h = 150;
  var left = Math.max(8, Math.min(x, window.innerWidth - w - 8));
  var top = Math.max(64, Math.min(y, window.innerHeight - h - 20));
  m.style.left = left + 'px';
  m.style.top = top + 'px';
}

function rxBindPageLongPress(){
  var wrap = rx$('wrap');
  if(!wrap) return;
  wrap.addEventListener('touchstart', function(ev){
    if(ev.touches.length !== 1) return;
    var t = ev.target;
    if(t && t.tagName === 'SPAN') return;      /* 文字行交给选区逻辑 */
    RX_PM.moved = false;
    RX_PM.x = ev.touches[0].clientX;
    RX_PM.y = ev.touches[0].clientY;
    clearTimeout(RX_PM.timer);
    RX_PM.timer = setTimeout(function(){
      if(RX_PM.moved) return;
      rxShowPageMenu(RX_PM.x, RX_PM.y - 40);
      try{ if(navigator.vibrate) navigator.vibrate(14); }catch(e){}
    }, 700);
  }, { passive:true });

  wrap.addEventListener('touchmove', function(ev){
    if(ev.touches.length !== 1) return;
    var dx = ev.touches[0].clientX - RX_PM.x;
    var dy = ev.touches[0].clientY - RX_PM.y;
    if(Math.abs(dx) > 10 || Math.abs(dy) > 10){
      RX_PM.moved = true;
      clearTimeout(RX_PM.timer);
    }
  }, { passive:true });

  wrap.addEventListener('touchend', function(){ clearTimeout(RX_PM.timer); }, { passive:true });
  wrap.addEventListener('touchcancel', function(){ clearTimeout(RX_PM.timer); }, { passive:true });

  document.addEventListener('touchstart', function(ev){
    var m = rx$('pagemenu');
    if(m && m.classList.contains('on') && !m.contains(ev.target)) rxHidePageMenu();
    var b = rx$('selbar');
    if(b && b.classList.contains('on') && !b.contains(ev.target)){
      var t = ev.target;
      if(!(t && t.tagName === 'SPAN')) rxClearSel();
    }
  }, { passive:true });
}

/* ---------- 事件绑定 ---------- */
function rxBindUI(){
  var b;

  b = rx$('selcopy'); if(b) b.onclick = function(){ rxCopy(rxSelText()); };
  b = rx$('selai'); if(b) b.onclick = function(){
    var t = rxSelText();
    rxClearSel();
    rxAiOpen(t);
  };

  b = rx$('ai'); if(b) b.onclick = function(){ rxAiOpen(''); };
  b = rx$('aipclose'); if(b) b.onclick = rxAiClose;
  b = rx$('aipclear'); if(b) b.onclick = function(){
    var log = rx$('aiplog'); if(log) log.innerHTML = '';
    RX.aiHist = []; RX.aiQuote = '';
    toast('对话已清空');
  };
  b = rx$('aipsend'); if(b) b.onclick = rxAiSend;

  var q = rx$('aipq');
  if(q){
    q.addEventListener('input', function(){
      q.style.height = 'auto';
      q.style.height = Math.min(q.scrollHeight, 104) + 'px';
    });
    q.addEventListener('keydown', function(ev){
      if(ev.key === 'Enter' && !ev.shiftKey){ ev.preventDefault(); rxAiSend(); }
    });
  }

  b = rx$('pmcopy'); if(b) b.onclick = function(){
    rxHidePageMenu();
    rxCopy(rxPageText(curPage));
  };
  b = rx$('pmai'); if(b) b.onclick = function(){
    rxHidePageMenu();
    var t = rxPageText(curPage);
    if(!t){ toast('本页没有文字层（可能是插图页）'); return; }
    rxAiOpen(t);
  };
  b = rx$('pmall'); if(b) b.onclick = function(){
    rxHidePageMenu();
    var all = rxChapterText();
    if(!all){ toast('整章还没有文字层，先翻一遍让页面渲染'); return; }
    rxCopy(all);
  };

  rxBindPageLongPress();
}

/* ---------- 挂载 ---------- */
function rxInit(){
  if(typeof pages === 'undefined' || !pages || !pages.length){ setTimeout(rxInit, 400); return; }
  rxBindUI();
  window.__RX = RX;
  window.__rxAddSel = rxAddSel;
  window.__rxBindLayer = rxBindLayer;
  window.__rxCopy = rxCopy;
  window.__rxAiOpen = rxAiOpen;
  window.__rxPageText = rxPageText;
  window.__rxChapterText = rxChapterText;
  window.__rxClearSel = rxClearSel;
}

/* 每个新建的文字层都要挂长按选中 */
function rxBindLayer(tl){
  if(!tl) return;
  tl.addEventListener('touchstart', function(ev){
    if(ev.touches.length !== 1) return;
    RX.lpMoved = false;
    RX.lpSpan = null;
    RX.lpX0 = ev.touches[0].clientX;
    RX.lpY0 = ev.touches[0].clientY;
    var s = ev.target;
    if(s && s.tagName === 'SPAN') RX.lpSpan = s;
    clearTimeout(RX.lpTimer);
    RX.lpTimer = setTimeout(function(){
      if(RX.lpMoved || !RX.lpSpan) return;
      if(!RX.selMode) rxClearSel();
      rxAddSel(RX.lpSpan);
      try{ if(navigator.vibrate) navigator.vibrate(12); }catch(e){}
    }, 600);
  }, { passive:true });

  tl.addEventListener('touchmove', function(ev){
    if(ev.touches.length !== 1) return;
    var dx = ev.touches[0].clientX - RX.lpX0;
    var dy = ev.touches[0].clientY - RX.lpY0;
    /* 系统拖选也不该被长按抢走：一动就取消 */
    if(Math.abs(dx) > 8 || Math.abs(dy) > 8){
      RX.lpMoved = true;
      clearTimeout(RX.lpTimer);
    }
  }, { passive:true });

  tl.addEventListener('touchend', function(){ clearTimeout(RX.lpTimer); }, { passive:true });
  tl.addEventListener('touchcancel', function(){ clearTimeout(RX.lpTimer); }, { passive:true });

  /* 松开鼠标/手指后，浏览器原生拖选也更新一下工具条 */
  document.addEventListener('selectionchange', function(){
    if(RX.selMode) return;
    var t = '';
    try{ t = String(window.getSelection().toString()); }catch(e){ t = ''; }
    if(t.trim()){
      RX.selMode = true;
      rxShowSelBar();
    }
  });
}

if(document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', rxInit);
}else{
  rxInit();
}
