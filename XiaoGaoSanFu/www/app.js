// 小高学三副 · 离线刷题引擎 v3
(()=>{
'use strict';

const META = window.QB_META || {subjects:[], total:0};
const DKEY = 'tm3';
const ARR = ['A','B','C','D'];
const $ = id => document.getElementById(id);

/* ================= 状态 ================= */
const S = {
  subj: (META.subjects[0]||{}).key || 'management',
  data: {},            // key -> 题目数组
  idx: {},             // key -> Map(id -> q)
  user: {},            // key -> {answers:{},wrong:{},fav:[],notes:{}}
  settings: {dark:false, eye:false, autoNext:true, examAutoNext:true, shuffleOpt:false, autoRemove:true, hideWrong:false, crossWrong:false, autoTts:false, fs:15, rate:1, voice:'phone', dailyGoal:500, examDays:0, examBase:''},
  searchScope:'cur',
  practice:null,
  exam:null,
  examCfg:{count:160, min:150, scope:'cur'},
  wrongFilter:'all',
  ovFilter:'all',
  lastPractice:null,
  lastBySubj:{}   /* 科目 -> 上次答题位置 {key,mode,items,index} */,
  log:{},        // 'YYYY-MM-DD' -> 当日答题数
  history:[],    // 考试历史
  blocked:{},    // 科目 -> 被屏蔽章节索引数组（章节练习/考试抽题都跳过）
  sets:[]        // 自选题库 [{id,name,items:[{k,i}],t}]
  ,customChap:{} // 科目 -> 自定义章节 [{title,from,to,made}]（from/to 为题库序号 n，非 i）
  ,chapSearch:{} // 科目 -> 上次搜索词（章节练习弹层用，退出再进保留）
};

const subjMeta = k => META.subjects.find(s=>s.key===k);
const subjName = k => (subjMeta(k)||{}).name || k;

let ttsMode = null;      // 朗读中：'q' 读题 | 'a' 读解析 | null
let ttsSeq = 0;          // 朗读序号，切题时作废旧朗读

function userOf(k){
  if(!S.user[k]) S.user[k] = {answers:{}, wrong:{}, fav:[], notes:{}};
  const u = S.user[k];
  if(!u.answers) u.answers = {};
  if(!u.wrong) u.wrong = {};
  if(!Array.isArray(u.fav)) u.fav = [];
  if(!u.notes) u.notes = {};
  return u;
}

/* ================= 存取 ================= */
let saveTimer = null;
/* ================= 考试续存（重启/退出后能继续） ================= */
const EXKEY = 'sfx_local_v1';
const XRKEY = 'sfx_real_v1';

function _lsGet(k){ try{ return localStorage.getItem(k); }catch(_){ return null; } }
function _lsSet(k,v){ try{ localStorage.setItem(k,v); return true; }catch(_){ return false; } }
function _lsDel(k){ try{ localStorage.removeItem(k); }catch(_){} }

function saveExamState(){
  const e = S.exam;
  if(!e || !e.running || !e.items || !e.items.length){ _lsDel(EXKEY); return; }
  _lsSet(EXKEY, JSON.stringify({
    items: e.items, index: e.index, answers: e.answers || {},
    left: e.left, elapsed: e.elapsed, countUp: !!e.countUp,
    unitTotal: e.unitTotal || e.items.length, scope: e.scope || 'cur',
    startAt: e.startAt || Date.now()
  }));
}
function clearExamState(){ _lsDel(EXKEY); }

function showResumeBox(title, sub, onGo, onDrop){
  if(document.getElementById('resume-mask')) return;
  const m = document.createElement('div');
  m.id = 'resume-mask';
  m.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:24px';
  const c = document.createElement('div');
  c.style.cssText = 'width:100%;max-width:340px;border-radius:18px;padding:22px 20px 16px;box-shadow:0 12px 40px rgba(0,0,0,.35);'
    + 'background:var(--card,#fff);color:var(--text,#1a1a1a);border:1px solid var(--line,rgba(0,0,0,.08));';
  const t = document.createElement('div');
  t.style.cssText = 'font-size:17px;font-weight:700;margin-bottom:10px;color:var(--text,#1a1a1a)';
  t.textContent = title;
  const s = document.createElement('div');
  s.style.cssText = 'font-size:13px;line-height:1.7;margin-bottom:18px;color:var(--sub,#666)';
  s.textContent = sub;
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:10px';
  const b1 = document.createElement('button');
  b1.textContent = '继续';
  b1.style.cssText = 'flex:1;padding:12px;border:none;border-radius:12px;font-size:15px;font-weight:600;background:var(--brand,#2f6fed);color:#fff';
  const b2 = document.createElement('button');
  b2.textContent = '放弃';
  b2.style.cssText = 'flex:1;padding:12px;border-radius:12px;font-size:15px;font-weight:600;background:transparent;border:1px solid var(--line,rgba(0,0,0,.12));color:var(--text,#1a1a1a)';
  b1.onclick = ()=>{ m.remove(); try{ onGo && onGo(); }catch(err){ console.warn(err); } };
  b2.onclick = ()=>{ m.remove(); try{ onDrop && onDrop(); }catch(err){ console.warn(err); } };
  row.appendChild(b1); row.appendChild(b2);
  c.appendChild(t); c.appendChild(s); c.appendChild(row);
  m.appendChild(c);
  document.body.appendChild(m);
}

async function resumeLocalExam(d){
  if(!d || !d.items || !d.items.length){ clearExamState(); return; }
  try{ if(window.__AUTOBAK) window.__AUTOBAK.snapshot('resumeExam'); }catch(_){}
  const ks = Array.from(new Set(d.items.map(x=>x.k)));
  for(const k of ks){ try{ await loadSubject(k); }catch(_){} }
  S.exam = {
    items: d.items, unitTotal: d.unitTotal || d.items.length, index: d.index || 0,
    answers: d.answers || {}, running: true, done: false,
    left: d.left, countUp: !!d.countUp, elapsed: d.elapsed || 0,
    timer: null, score: 0, scope: d.scope || 'cur', startAt: d.startAt || Date.now()
  };
  $('exam-setup').classList.add('hide');
  $('exam-doing').classList.remove('hide');
  $('exam-result').classList.add('hide');
  clearInterval(S.exam.timer);
  S.exam.timer = setInterval(tickExam, 1000);
  showView('exam');
  renderExam();
  window.scrollTo(0,0);
  saveExamState();
}

function tryResumeLocal(){
  const raw = _lsGet(EXKEY);
  if(!raw) return false;
  let d = null;
  try{ d = JSON.parse(raw); }catch(_){ clearExamState(); return false; }
  if(!d || !d.items || !d.items.length){ clearExamState(); return false; }
  const answered = Object.keys(d.answers || {}).length;
  const total = d.unitTotal || d.items.length;
  const show = d.countUp ? fmtTime(d.elapsed || 0) : fmtTime(d.left || 0);
  showResumeBox('继续上次的模拟考试',
    '上次未交卷 · 还剩 ' + show + ' · 已答 ' + answered + ' / ' + total + ' 题',
    ()=>{ resumeLocalExam(d); },
    ()=>{ clearExamState(); toast('已放弃上次考试'); });
  return true;
}

/* 把全局 lastPractice 收进「按科目」表：所有写 lastPractice 的地方都自动被收录 */
function syncLastBySubj(){
  const lp = S.lastPractice;
  if(!lp || !lp.key || !Array.isArray(lp.items) || !lp.items.length) return;
  if(!S.lastBySubj) S.lastBySubj = {};
  /* [BUGFIX] 以前只搬 key/mode/items/index/chap，把本轮重做状态（redoWrong/redone/review）
     丢了。首页「继续」读的是 lastBySubj，于是重做章节中途退出再继续，
     已答的题又变回历史作答 —— 现在整份带上。 */
  S.lastBySubj[lp.key] = {
    key:lp.key, mode:lp.mode, items:lp.items, index:lp.index||0, chap:lp.chap||'',
    redoWrong: !!lp.redoWrong,
    redone: lp.redone ? Object.assign({}, lp.redone) : undefined,
    review: lp.review ? Object.assign({}, lp.review) : undefined,
    ro: lp.ro
  };
}
function save(){
  clearTimeout(saveTimer);
  saveTimer = setTimeout(()=>{
    try{
      syncLastBySubj();
      localStorage.setItem(DKEY, JSON.stringify({
        v: 4, subj: S.subj, user: S.user, settings: S.settings,
        lastPractice: S.lastPractice, lastBySubj: S.lastBySubj,
        log: S.log, history: S.history, blocked: S.blocked,
        sets: S.sets, customChap: S.customChap, chapSearch: S.chapSearch
      }));
    }catch(e){
      console.warn('save fail', e);
      /* 配额超限：多半是笔记里图太多。提示用户去清理，而不是默默丢数据。 */
      const quota = (e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014));
      if(quota){
        let kb = 0;
        try{ Object.keys(S.user||{}).forEach(function(k){
          const nt = (S.user[k]||{}).notes || {};
          Object.keys(nt).forEach(function(id){ kb += noteBytes(nt[id]); });
        }); }catch(_){}
        toast('存储满了，保存失败。笔记图片共占约 ' + Math.round(kb*2/1024) + ' KB，先去删几张图');
      }else{
        toast('保存失败：' + ((e && e.message) || e));
      }
    }
  }, 220);
}
function loadStore(){
  try{
    const raw = localStorage.getItem(DKEY);
    if(!raw) return;
    const d = JSON.parse(raw);
    if(d.subj && subjMeta(d.subj)) S.subj = d.subj;
    if(d.user && typeof d.user === 'object') S.user = d.user;
    if(d.settings){
      Object.assign(S.settings, d.settings);
      if(!d.settings._goal10){
        if(typeof S.settings.dailyGoal==='number') S.settings.dailyGoal *= 10;
        S.settings._goal10 = true;
      }
    }
    if(d.lastPractice && d.lastPractice.items && d.lastPractice.items.length) S.lastPractice = d.lastPractice;
    if(d.lastBySubj && typeof d.lastBySubj==='object') S.lastBySubj = d.lastBySubj;
    if(!S.lastBySubj) S.lastBySubj = {};
    if(d.lastPractice && d.lastPractice.key && Array.isArray(d.lastPractice.items)
       && d.lastPractice.items.length && !S.lastBySubj[d.lastPractice.key]){
      S.lastBySubj[d.lastPractice.key] = {key:d.lastPractice.key, mode:d.lastPractice.mode,
        items:d.lastPractice.items, index:d.lastPractice.index||0};
    }
    if(d.log && typeof d.log === 'object') S.log = d.log;
    if(Array.isArray(d.history)) S.history = d.history;
    if(d.blocked && typeof d.blocked==='object') S.blocked = d.blocked;
    if(Array.isArray(d.sets)) S.sets = d.sets.filter(x=>x && Array.isArray(x.items));
    if(d.customChap && typeof d.customChap==='object') S.customChap = normCustomChap(d.customChap);
    if(d.chapSearch && typeof d.chapSearch==='object') S.chapSearch = d.chapSearch;
  }catch(e){ console.warn('load fail', e); }
}

/* ================= 自定义章节（章节练习里手动添加） =================
   customChap[key] = [{title,from,to}]，from/to 用的是题库序号 n（catalog 里同一套坐标）。
   与自带目录合并时，自定义章节排在目录尾部，但排序规则不分贵贱——没刷完的在上。 */
function normCustomChap(d){
  const out = {};
  Object.keys(d||{}).forEach(k=>{
    const arr = d[k];
    if(!Array.isArray(arr)) return;
    const clean = [];
    arr.forEach(x=>{
      if(!x) return;
      const title = String(x.title||'').trim();
      const from = parseInt(x.from,10), to = parseInt(x.to,10);
      if(!title) return;
      if(!(from>0) || !(to>=from)) return;
      clean.push({title:title, from:from, to:to});
    });
    if(clean.length) out[k] = clean;
  });
  return out;
}
function customChapOf(key){
  if(!S.customChap || typeof S.customChap!=='object') S.customChap = {};
  if(!Array.isArray(S.customChap[key])) S.customChap[key] = [];
  return S.customChap[key];
}
/* 把自定义章节拼到目录尾部，返回新数组（不修改 CAT 本身，避免污染重新加载后的数据） */
function mergedCatalog(key){
  const dirs = (catalogOf(key)||[]).slice();
  const cs = customChapOf(key);
  cs.forEach(c=>{
    dirs.push({
      title: c.title,
      count: (c.to - c.from + 1),
      sections: [{title: c.title, from: c.from, to: c.to, count: (c.to - c.from + 1)}],
      _custom: true,
      _key: key,
      _title: c.title,
      _from: c.from,
      _to: c.to
    });
  });
  return dirs;
}
function addCustomChapter(key, title, from, to){
  const cs = customChapOf(key);
  cs.push({title:title, from:from, to:to});
  return cs[cs.length-1];
}
/* 删掉一个自定义章节，按 title+from+to 三键定位（比下标稳） */
function delCustomChapter(key, title, from, to){
  const cs = customChapOf(key);
  for(let i=0;i<cs.length;i++){
    const c = cs[i];
    if(c.title===title && c.from===from && c.to===to){ cs.splice(i,1); return true; }
  }
  return false;
}

/* ================= 笔记手绘画板 v4 =================
   工具：选择 / 画笔 / 圆(罗盘) / 直线(坐标系+箭头) / 平行尺 / 弧线箭头 / 三角形 / 波浪 / 文字
   笔迹模型存几何参数，不存像素 —— 撤销无限、任意缩放不糊、随时重开续改。
   v4 新增：
     - 圆叠加 360° 罗盘刻度（1° 一格 = 360 条刻度线，每 10° 标一个放大数字 0°~350°，北 0°/东 90°/南 180°/西 270°，N/E/S/W 方位字，实时方位角）
     - 雷达标绘工具：拖出雷达盘（本船圆心 + 同心距离圈 + 360° 罗盘刻度 + 方位射线），盘内点按标目标（方位/距离/自动连航迹线），支持距离圈数/航迹线开关与选择编辑
     - 直线可显示垂直坐标系（X/Y 轴带刻度，45° 吸附）与三种箭头模式
     - 平行尺：先拖一根基准线，再点选/拖已有线段作为尺，复制平移等长平行线段（正交/自由平移切换）
     - 选择工具强化：选中高亮蓝框、明显控制手柄、提示条、可改颜色粗细/平移/拉手柄/删除 */
function openNoteSketch(onDone, initSk){
  const DPR = Math.min(window.devicePixelRatio || 1, 2.5);

  const wrap = document.createElement('div');
  wrap.className = 'sk-wrap';

  /* ===== 顶部工具条 ===== */
  const bar = document.createElement('div');
  bar.className = 'sk-bar';
  const btnUndo = document.createElement('button');
  btnUndo.className = 'sk-btn'; btnUndo.textContent = '\u21b6';
  const btnRedo = document.createElement('button');
  btnRedo.className = 'sk-btn'; btnRedo.textContent = '\u21b7';
  const btnDel = document.createElement('button');
  btnDel.className = 'sk-btn'; btnDel.textContent = '\u5220\u9664';
  btnDel.title = '删除选中的图形';
  const btnClear = document.createElement('button');
  btnClear.className = 'sk-btn'; btnClear.textContent = '\u2715';
  const btnCancel = document.createElement('button');
  btnCancel.className = 'sk-btn sk-cancel'; btnCancel.textContent = '取消';
  const btnOk = document.createElement('button');
  btnOk.className = 'sk-btn sk-ok'; btnOk.textContent = initSk ? '保存修改' : '插入笔记';
  bar.appendChild(btnUndo); bar.appendChild(btnRedo);
  bar.appendChild(btnDel); bar.appendChild(btnClear);
  bar.appendChild(btnCancel); bar.appendChild(btnOk);
  wrap.appendChild(bar);

  /* ===== 工具选择条（第二行） ===== */
  const toolBar = document.createElement('div');
  toolBar.className = 'sk-tools';
  const TOOLS = [
    { id:'sel',   label:'\u26cf 选择' },
    { id:'pen',   label:'\u270f\ufe0f 画笔' },
    { id:'circle',label:'\u25cb 圆' },
    { id:'line',  label:'\u2197 直线' },
    { id:'axis',  label:'\u2b95 坐标系' },
    { id:'ruler', label:'\u25a1 平行尺' },
    { id:'radar', label:'\u25ce 雷达标绘' },
    { id:'arc',   label:'\u27b6 弧线箭头' },
    { id:'tri',   label:'\u25b3 三角形' },
    { id:'wave',  label:'\u3030 波浪' },
    { id:'text',  label:'\u0041 文字' }
  ];
  let curTool = 'pen';
  const toolBtns = {};
  TOOLS.forEach(function(t){
    const b = document.createElement('button');
    b.className = 'sk-tool' + (t.id === 'pen' ? ' on' : '');
    b.textContent = t.label;
    b.onclick = function(){
      curTool = t.id;
      Object.keys(toolBtns).forEach(function(k){ toolBtns[k].classList.remove('on'); });
      b.classList.add('on');
      eraser = false; btnEraser.classList.remove('on');
      if(curTool !== 'sel') sel = -1;
      if(curTool !== 'ruler') ruler = null;
      if(curTool !== 'radar') radar = null;
      cv.style.cursor = (t.id === 'text') ? 'text' : (t.id === 'sel' ? 'default' : 'crosshair');
      syncOptions();
      redraw(); updBtns();
    };
    toolBtns[t.id] = b;
    toolBar.appendChild(b);
  });
  wrap.appendChild(toolBar);

  /* ===== 工具选项行（按当前工具切换显示） ===== */
  const optRow = document.createElement('div');
  optRow.className = 'sk-bendrow';
  optRow.style.display = 'none';
  wrap.appendChild(optRow);

  /* 弧线：弯度 + 箭头方向 */
  const arcOpt = document.createElement('div');
  arcOpt.className = 'sk-opt';
  arcOpt.appendChild(document.createTextNode('\u5f2f\u5ea6 '));
  const bendIn = document.createElement('input');
  bendIn.type = 'range'; bendIn.min = '-100'; bendIn.max = '100'; bendIn.value = '45';
  const bendVal = document.createElement('span');
  bendVal.textContent = '45';
  bendIn.oninput = function(){
    bend = parseInt(bendIn.value, 10) || 0;
    bendVal.textContent = bendIn.value;
    if(sel >= 0 && strokes[sel] && strokes[sel].type === 'arc'){
      strokes[sel].bend = bend; redoStack = []; redraw();
    }
  };
  arcOpt.appendChild(bendIn); arcOpt.appendChild(bendVal);
  arcOpt.appendChild(document.createTextNode('  \u7bad\u5934 '));
  const ARROWS = [
    { id:'end',  label:'\u5351\u5411' },
    { id:'both', label:'\u4e24\u7aef' },
    { id:'start',label:'\u53cd\u5411' }
  ];
  let arrowMode = 'both';
  const arrowBtns = {};
  ARROWS.forEach(function(a){
    const b = document.createElement('button');
    b.className = 'sk-ab' + (a.id === arrowMode ? ' on' : '');
    b.textContent = a.label;
    b.onclick = function(){
      arrowMode = a.id;
      ARROWS.forEach(function(x){ arrowBtns[x.id].classList.remove('on'); });
      b.classList.add('on');
      if(sel >= 0 && strokes[sel] && (strokes[sel].type === 'arc' || strokes[sel].type === 'line')){
        strokes[sel].arrow = arrowMode; redoStack = []; redraw();
      }
    };
    arrowBtns[a.id] = b;
    arcOpt.appendChild(b);
  });
  optRow.appendChild(arcOpt);

  /* 圆：罗盘开关 */
  const compassOpt = document.createElement('div');
  compassOpt.className = 'sk-opt';
  const btnCompass = document.createElement('button');
  btnCompass.className = 'sk-ab on';
  btnCompass.textContent = '\u7f57\u76d8 360\u00b0 / 1\u00b0';
  let compassOn = true;
  btnCompass.onclick = function(){
    compassOn = !compassOn;
    btnCompass.classList.toggle('on', compassOn);
    if(sel >= 0 && strokes[sel] && strokes[sel].type === 'circle'){
      strokes[sel].compass = compassOn; redoStack = []; redraw();
    }
  };
  compassOpt.appendChild(btnCompass);
  optRow.appendChild(compassOpt);

  /* 直线：箭头模式 */
  const lineOpt = document.createElement('div');
  lineOpt.className = 'sk-opt';
  lineOpt.appendChild(document.createTextNode('  \u7bad\u5934 '));
  const LARROWS = [
    { id:'none', label:'\u65e0' },
    { id:'end',  label:'\u5351\u5411' },
    { id:'both', label:'\u4e24\u7aef' }
  ];
  let lineArrow = 'end';
  const lineArrowBtns = {};
  LARROWS.forEach(function(a){
    const b = document.createElement('button');
    b.className = 'sk-ab' + (a.id === lineArrow ? ' on' : '');
    b.textContent = a.label;
    b.onclick = function(){
      lineArrow = a.id;
      LARROWS.forEach(function(x){ lineArrowBtns[x.id].classList.remove('on'); });
      b.classList.add('on');
      if(sel >= 0 && strokes[sel] && (strokes[sel].type === 'line' || strokes[sel].type === 'ruler')){
        strokes[sel].arrow = lineArrow; redoStack = []; redraw();
      }
    };
    lineArrowBtns[a.id] = b;
    lineOpt.appendChild(b);
  });
  optRow.appendChild(lineOpt);

  /* 平行尺：复制平移模式 */
  const rulerOpt = document.createElement('div');
  rulerOpt.className = 'sk-opt';
  const rulerTip = document.createElement('span');
  rulerTip.className = 'sk-tip';
  rulerTip.textContent = '\u70b9\u9009\u4e00\u6761\u7ebf\u6bb5\u53d6\u4e3a\u5c3a \u00b7 \u62d6\u52a8\u5373\u590d\u5236\u5e73\u79fb\u4e00\u6bb5\u7b49\u957f\u5e73\u884c\u7ebf\uff08\u53ef\u8fde\u7eed\uff09';
  rulerOpt.appendChild(rulerTip);
  const btnOrtho = document.createElement('button');
  btnOrtho.className = 'sk-ab on';
  btnOrtho.textContent = '\u6b63\u4ea4\u5e73\u79fb';
  let orthoOn = true;
  btnOrtho.onclick = function(){
    orthoOn = !orthoOn;
    btnOrtho.classList.toggle('on', orthoOn);
  };
  rulerOpt.appendChild(btnOrtho);
  const btnClearRuler = document.createElement('button');
  btnClearRuler.className = 'sk-ab';
  btnClearRuler.textContent = '\u6e05\u5c3a';
  btnClearRuler.onclick = function(){ ruler = null; redraw(); };
  rulerOpt.appendChild(btnClearRuler);
  optRow.appendChild(rulerOpt);

  /* 雷达标绘：距离圈 + 方位线 + 实时方位/距离读数 */
  const radarOpt = document.createElement('div');
  radarOpt.className = 'sk-opt';
  const radarTip = document.createElement('span');
  radarTip.className = 'sk-tip';
  radarTip.textContent = '\u62d6\u51fa\u96f7\u8fbe\u76d8\uff08\u4ee5\u672c\u8239\u4e3a\u5706\u5fc3\uff09\uff0c\u518d\u70b9\u76ee\u6807\u6807\u7b94\u65b9\u4f4d+\u8ddd\u79bb';
  radarOpt.appendChild(radarTip);
  const btnRings = document.createElement('button');
  btnRings.className = 'sk-ab';
  btnRings.textContent = '\u8ddd\u79bb\u5708 5';
  let radarRings = 5;
  const RINGS_OPT = [3, 4, 5, 6, 8];
  btnRings.onclick = function(){
    radarRings = RINGS_OPT[(RINGS_OPT.indexOf(radarRings) + 1) % RINGS_OPT.length];
    btnRings.textContent = '\u8ddd\u79bb\u5708 ' + radarRings;
    if(sel >= 0 && strokes[sel] && strokes[sel].type === 'radar'){
      strokes[sel].rings = radarRings; redoStack = []; redraw();
    }
  };
  radarOpt.appendChild(btnRings);
  const btnTrack = document.createElement('button');
  btnTrack.className = 'sk-ab on';
  btnTrack.textContent = '\u822a\u8ff9\u7ebf';
  let radarTrack = true;
  btnTrack.onclick = function(){
    radarTrack = !radarTrack;
    btnTrack.classList.toggle('on', radarTrack);
    if(sel >= 0 && strokes[sel] && strokes[sel].type === 'radar'){
      strokes[sel].track = radarTrack; redoStack = []; redraw();
    }
  };
  radarOpt.appendChild(btnTrack);
  optRow.appendChild(radarOpt);

  /* 坐标系工具提示条 */
  const axisOpt = document.createElement('div');
  axisOpt.className = 'sk-opt';
  const axisTip = document.createElement('span');
  axisTip.className = 'sk-tip';
  axisTip.textContent = '\u70b9\u4e00\u4e0b\u653e\u4e00\u4e2a\u5341\u5b57\u5750\u6807\u7cfb\uff08\u4e0a\u4e0b\u5de6\u53f3\u7b49\u957f\uff09\uff0c\u6309\u4f4f\u62d6\u52a8\u8c03\u957f\u5ea6';
  axisOpt.appendChild(axisTip);
  optRow.appendChild(axisOpt);

  /* 选择工具提示条 */
  const selOpt = document.createElement('div');
  selOpt.className = 'sk-opt';
  const selTip = document.createElement('span');
  selTip.className = 'sk-tip';
  selTip.textContent = '\u70b9\u9009\u56fe\u5f62\u9ad8\u4eae \u00b7 \u62d6\u52a8\u5e73\u79fb \u00b7 \u62d6\u767d\u8272\u624b\u67c4\u6539\u5f62 \u00b7 \u70b9\u989c\u8272/\u7c97\u7ec6\u53ef\u6539\u9009\u4e2d\u6837\u5f0f \u00b7 \u70b9\u300c\u5220\u9664\u300d\u79fb\u9664';
  selOpt.appendChild(selTip);
  optRow.appendChild(selOpt);

  function syncOptions(){
    arcOpt.style.display = 'none';
    compassOpt.style.display = 'none';
    lineOpt.style.display = 'none';
    rulerOpt.style.display = 'none';
    radarOpt.style.display = 'none';
    selOpt.style.display = 'none';
    axisOpt.style.display = 'none';
    if(curTool === 'arc') arcOpt.style.display = '';
    else if(curTool === 'circle') compassOpt.style.display = '';
    else if(curTool === 'line') lineOpt.style.display = '';
    else if(curTool === 'ruler') rulerOpt.style.display = '';
    else if(curTool === 'radar') radarOpt.style.display = '';
    else if(curTool === 'sel') selOpt.style.display = '';
    else if(curTool === 'axis') axisOpt.style.display = '';
    optRow.style.display = ['arc','circle','line','ruler','radar','sel','axis'].indexOf(curTool) >= 0 ? '' : 'none';
  }
  syncOptions();

  /* ===== 画布 ===== */
  const stage = document.createElement('div');
  stage.className = 'sk-stage';
  const cv = document.createElement('canvas');
  cv.className = 'sk-canvas';
  stage.appendChild(cv);
  wrap.appendChild(stage);

  /* ===== 底部：颜色 + 粗细 + 橡皮 ===== */
  const foot = document.createElement('div');
  foot.className = 'sk-foot';
  const COLORS = ['#1a1a1a', '#2b6cff', '#e5484d', '#12894a', '#e0a800', '#8b5cf6'];
  const SIZES = [2, 4, 7, 12];
  let curColor = COLORS[0];
  let curSize = SIZES[1];
  let eraser = false;
  let bend = 45;                 /* -100..100，弧线箭头弯曲度 */
  let sel = -1;                  /* 当前选中笔迹索引 */
  let ruler = null;              /* 平行尺：{x1,y1,x2,y2} 基准线段 */
  let dup = null;                /* 平行尺拖动中的等长副本 {x1,y1,x2,y2} */
  let radar = null;              /* 雷达标绘：当前激活的雷达盘 strokes 索引 */
  let bgImg = null;              /* 老图/拍照图作为底图 */

  const colorBox = document.createElement('div');
  colorBox.className = 'sk-colors';
  const colorBtns = COLORS.map(function(c, i){
    const b = document.createElement('button');
    b.className = 'sk-dot' + (i === 0 ? ' on' : '');
    b.style.background = c;
    b.onclick = function(){
      curColor = c; eraser = false;
      colorBtns.forEach(function(x){ x.classList.remove('on'); });
      b.classList.add('on');
      btnEraser.classList.remove('on');
      if(sel >= 0 && strokes[sel] && strokes[sel].type !== 'erase'){
        strokes[sel].color = c; redoStack = []; redraw();
      }
    };
    colorBox.appendChild(b);
    return b;
  });
  foot.appendChild(colorBox);

  const sizeBox = document.createElement('div');
  sizeBox.className = 'sk-sizes';
  const sizeBtns = SIZES.map(function(sz, i){
    const b = document.createElement('button');
    b.className = 'sk-sz' + (i === 1 ? ' on' : '');
    const dot = document.createElement('i');
    dot.style.width = (sz * 2 + 3) + 'px';
    dot.style.height = (sz * 2 + 3) + 'px';
    b.appendChild(dot);
    b.onclick = function(){
      curSize = sz;
      sizeBtns.forEach(function(x){ x.classList.remove('on'); });
      b.classList.add('on');
      if(sel >= 0 && strokes[sel] && strokes[sel].type !== 'erase'){
        strokes[sel].size = sz; redoStack = []; redraw();
      }
    };
    sizeBox.appendChild(b);
    return b;
  });
  foot.appendChild(sizeBox);

  const btnEraser = document.createElement('button');
  btnEraser.className = 'sk-btn sk-eraser';
  btnEraser.textContent = '\u26d4 \u6a61\u76ae';
  btnEraser.onclick = function(){
    sel = -1;
    eraser = !eraser;
    btnEraser.classList.toggle('on', eraser);
    if(eraser){
      colorBtns.forEach(function(x){ x.classList.remove('on'); });
      curTool = 'pen';
      Object.keys(toolBtns).forEach(function(k){ toolBtns[k].classList.remove('on'); });
      toolBtns.pen.classList.add('on');
    }else{
      colorBtns[0].classList.add('on'); curColor = COLORS[0];
    }
    syncOptions(); redraw(); updBtns();
  };
  foot.appendChild(btnEraser);
  wrap.appendChild(foot);

  document.body.appendChild(wrap);

  /* ===== 画布尺寸 ===== */
  const ctx = cv.getContext('2d');
  let W = 0, H = 0;
  function fitCanvas(){
    const r = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    cv.style.width = W + 'px';
    cv.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    redraw();
  }

  /* ===== 笔迹模型 =====
     free:  {pts:[{x,y}]}
     circle:{cx,cy,r,compass}
     line:  {x1,y1,x2,y2,arrow,axis}
     ruler: {x1,y1,x2,y2,arrow}   平行尺画出的线段
     arc:   {x1,y1,x2,y2,bend,arrow}
     tri:   {x1,y1,x2,y2}
     wave:  {x1,y1,ang,len,amp}
     text:  {x,y,txt,size}
     erase: {pts:[{x,y}]} */
  const strokes = [];
  let redoStack = [];
  let cur = null;

  function applyStyle(st){
    if(st.type === 'erase'){
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.fillStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = st.size * 3;
    }else{
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = st.color;
      ctx.fillStyle = st.color;
      ctx.lineWidth = st.size;
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  function arcCtrl(st){
    const dx = st.x2 - st.x1, dy = st.y2 - st.y1;
    const len = Math.sqrt(dx*dx + dy*dy) || 1;
    const k = (st.bend || 0) / 100;
    const mx = (st.x1 + st.x2) / 2, my = (st.y1 + st.y2) / 2;
    return { x: mx - (dy / len) * len * k * 0.55,
             y: my + (dx / len) * len * k * 0.55 };
  }

  function triVerts(st){
    const h = Math.abs(st.y2 - st.y1) || Math.abs(st.x2 - st.x1);
    const hw = Math.max(8, h * 0.6);
    return [ {x: st.x1, y: st.y1},
             {x: st.x2 + hw, y: st.y2},
             {x: st.x2 - hw, y: st.y2} ];
  }

  function drawArrowHead(x, y, tx, ty, size){
    const L = Math.max(9, size * 3.4);
    if(Math.hypot(tx, ty) < 0.001) return;
    const a = Math.atan2(ty, tx);
    const spread = 0.52;
    ctx.beginPath();
    ctx.moveTo(x - L * Math.cos(a - spread), y - L * Math.sin(a - spread));
    ctx.lineTo(x, y);
    ctx.lineTo(x - L * Math.cos(a + spread), y - L * Math.sin(a + spread));
    ctx.stroke();
  }

  /* 罗盘离屏缓存：1° 一格 = 360 条刻度线，每格一个数字 0~359，北 0° / 东 90° / 南 180° / 西 270° */
  const compassCache = {};
  function getCompassLayer(r, color){
    const cacheDpr = Math.min(DPR, 3);
    const key = Math.round(r) + '|' + color + '|' + cacheDpr;
    if(compassCache[key]) return compassCache[key];
    const N = 360;                     /* 1° 一格 = 360 条刻度线 */
    const rText = r + 12;              /* 数字环起点半径，紧贴刻度外沿 */
    const arc10 = 2 * Math.PI * rText / 36; /* 每 10° 的弧长 = 切线方向空间 */
    const fs = Math.max(9, Math.min(16, arc10 * 0.52)); /* 放大的清晰字号 */
    const rr = rText + fs * 1.5;       /* 数字中心半径，长边沿半径朝外 */
    const Rmax = rr + fs * 3.6 + 12;
    const half = Math.ceil(Rmax + 6);
    const oc = document.createElement('canvas');
    oc.width = Math.round(half * 2 * cacheDpr);
    oc.height = Math.round(half * 2 * cacheDpr);
    const ox = oc.getContext('2d');
    ox.setTransform(cacheDpr, 0, 0, cacheDpr, 0, 0);
    ox.translate(half, half);
    ox.strokeStyle = color;
    ox.fillStyle = color;

    /* 1° 刻度线 360 条；30° 长刻、10° 中刻、1° 细刻，与数字一一对应 */
    for(let i = 0; i < N; i++){
      const deg = i;
      const rad = (deg - 90) * Math.PI / 180;
      const isMajor = (deg % 30 === 0), isMid = (deg % 10 === 0);
      const len = isMajor ? 11 : (isMid ? 7 : 4);
      ox.strokeStyle = color;
      ox.lineWidth = isMajor ? 1.8 : (isMid ? 1.2 : 0.8);
      ox.beginPath();
      ox.moveTo(Math.cos(rad) * r, Math.sin(rad) * r);
      ox.lineTo(Math.cos(rad) * (r + len), Math.sin(rad) * (r + len));
      ox.stroke();
    }

    /* 每 10° 标一个数字（0°~350°，共 36 个），数字长边沿半径朝外，字号放大清晰 */
    ox.font = '700 ' + fs.toFixed(1) + 'px -apple-system,sans-serif';
    ox.textAlign = 'center';
    ox.textBaseline = 'middle';
    for(let i = 0; i < N; i++){
      const deg = i;
      if(deg % 10 !== 0) continue;
      const rad = (deg - 90) * Math.PI / 180;
      const x = Math.cos(rad) * rr, y = Math.sin(rad) * rr;
      ox.save();
      ox.translate(x, y);
      /* 数字长边沿半径朝外，字高沿切线；下半圈翻转保持正立 */
      let rot = rad;
      while(rot > Math.PI) rot -= Math.PI * 2;
      while(rot < -Math.PI) rot += Math.PI * 2;
      if(rot > Math.PI / 2 || rot < -Math.PI / 2) rot += Math.PI;
      ox.rotate(rot);
      ox.fillStyle = color;
      ox.fillText(String(deg), 0, 0);
      ox.restore();
    }

    /* 方位字 N/E/S/W 放最外圈 */
    const bfs = Math.max(10, Math.min(15, r * 0.14));
    ox.font = '700 ' + bfs + 'px -apple-system,sans-serif';
    ox.fillStyle = color;
    [['N',0],['E',90],['S',180],['W',270]].forEach(function(it){
      const rad = (it[1] - 90) * Math.PI / 180;
      ox.fillText(it[0], Math.cos(rad) * (Rmax - 8), Math.sin(rad) * (Rmax - 8));
    });
    /* 中心十字 */
    ox.strokeStyle = color; ox.lineWidth = 1;
    ox.beginPath();
    ox.moveTo(-7, 0); ox.lineTo(7, 0);
    ox.moveTo(0, -7); ox.lineTo(0, 7);
    ox.stroke();

    const obj = { cv: oc, half: half };
    const keys = Object.keys(compassCache);
    if(keys.length > 24) delete compassCache[keys[0]];
    compassCache[key] = obj;
    return obj;
  }

  function drawCompass(st){
    const r = st.r;
    if(r < 14) return;
    const color = st.color || '#1a1a1a';
    const lay = getCompassLayer(r, color);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(lay.cv, st.cx - lay.half, st.cy - lay.half, lay.half * 2, lay.half * 2);
    ctx.restore();
  }

  /* 雷达标绘：同心距离圈 + 方位刻度 + 目标点（方位/距离/航迹/CPA） */
  function drawRadar(st){
    const r = st.r;
    if(r < 20) return;
    const color = st.color || '#1a1a1a';
    const rings = st.rings || 5;
    const lw = Math.max(1, (st.size || 2) * 0.5);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;

    /* 外圈罗盘刻度 */
    const lay = getCompassLayer(r, color);
    ctx.drawImage(lay.cv, st.cx - lay.half, st.cy - lay.half, lay.half * 2, lay.half * 2);

    /* 同心距离圈（等距划分，标距离刻度 1..rings） */
    ctx.lineWidth = lw * 0.9;
    for(let i = 1; i < rings; i++){
      const rr = r * i / rings;
      ctx.beginPath();
      ctx.arc(st.cx, st.cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    /* 十字方位线（N-S / E-W）与 30° 辐射线 */
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = lw * 0.7;
    ctx.beginPath();
    ctx.moveTo(st.cx, st.cy - r); ctx.lineTo(st.cx, st.cy + r);
    ctx.moveTo(st.cx - r, st.cy); ctx.lineTo(st.cx + r, st.cy);
    ctx.stroke();
    for(let deg = 30; deg < 360; deg += 30){
      if(deg % 90 === 0) continue;
      const rad = (deg - 90) * Math.PI / 180;
      ctx.beginPath();
      ctx.moveTo(st.cx, st.cy);
      ctx.lineTo(st.cx + Math.cos(rad) * r, st.cy + Math.sin(rad) * r);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    /* 距离圈数字（沿北向半径标 1..rings，单位格） */
    ctx.font = '700 10px -apple-system,sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for(let i = 1; i <= rings; i++){
      const rr = r * i / rings;
      ctx.fillText(String(i), st.cx + 4, st.cy - rr);
    }
    /* 本船中心符号 */
    ctx.beginPath(); ctx.arc(st.cx, st.cy, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(st.cx, st.cy - 9); ctx.lineTo(st.cx - 4, st.cy + 5);
    ctx.lineTo(st.cx + 4, st.cy + 5); ctx.closePath(); ctx.stroke();

    /* 标绘目标：{brg 方位°, dist 距离格, t 序号, heading 航向°, speed 速度格} */
    const pts = st.pts || [];
    pts.forEach(function(t, idx){
      const rad = (t.brg - 90) * Math.PI / 180;
      const rr = r * Math.min(1, t.dist / rings);
      const x = st.cx + Math.cos(rad) * rr, y = st.cy + Math.sin(rad) * rr;
      const col = t.color || '#e5484d';
      /* 方位射线（中心→目标） */
      ctx.strokeStyle = col; ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(st.cx, st.cy); ctx.lineTo(x, y); ctx.stroke();
      ctx.setLineDash([]);
      /* 目标符号：圆圈 + 航向矢量 */
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
      if(t.heading != null && t.speed > 0){
        const hr = (t.heading - 90) * Math.PI / 180;
        const vl = Math.max(10, Math.min(60, t.speed * r / rings));
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(hr) * vl, y + Math.sin(hr) * vl); ctx.stroke();
        drawArrowHead(x + Math.cos(hr) * vl, y + Math.sin(hr) * vl, Math.cos(hr), Math.sin(hr), st.size || 2);
      }
      /* 标注：编号 / 方位 / 距离 */
      ctx.fillStyle = col;
      ctx.font = '700 10px -apple-system,sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText('T' + (idx + 1) + ' ' + Math.round(t.brg) + '\u00b0/' + t.dist.toFixed(1), x + 7, y - 4);
    });
    /* 航迹线：按顺序连接目标点，带方向箭头 */
    if(st.track !== false && pts.length >= 2){
      ctx.strokeStyle = '#2b6cff'; ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 3]);
      ctx.beginPath();
      pts.forEach(function(t, idx){
        const rad = (t.brg - 90) * Math.PI / 180;
        const rr = r * Math.min(1, t.dist / rings);
        const x = st.cx + Math.cos(rad) * rr, y = st.cy + Math.sin(rad) * rr;
        if(idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      /* 各段箭头 */
      for(let i = 1; i < pts.length; i++){
        const a = pts[i-1], b = pts[i];
        const ra = (a.brg - 90) * Math.PI / 180, rb = (b.brg - 90) * Math.PI / 180;
        const xa = st.cx + Math.cos(ra) * r * Math.min(1, a.dist / rings);
        const ya = st.cy + Math.sin(ra) * r * Math.min(1, a.dist / rings);
        const xb = st.cx + Math.cos(rb) * r * Math.min(1, b.dist / rings);
        const yb = st.cy + Math.sin(rb) * r * Math.min(1, b.dist / rings);
        const dx = xb - xa, dy = yb - ya, L = Math.hypot(dx, dy) || 1;
        drawArrowHead((xa + xb) / 2, (ya + yb) / 2, dx / L, dy / L, st.size || 2);
      }
    }
    ctx.restore();
  }

  function drawAxis(st){
    /* 以 (cx,cy) 为中心的十字坐标系：上下左右四臂等长 = st.len，带刻度与正向箭头 */
    const cx = st.cx, cy = st.cy, ext = Math.max(40, st.len || 90);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = st.color || '#1a1a1a';
    ctx.fillStyle = st.color || '#1a1a1a';
    ctx.lineWidth = Math.max(1, (st.size || 2) * 0.6);
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cx - ext, cy); ctx.lineTo(cx + ext, cy);
    ctx.moveTo(cx, cy - ext); ctx.lineTo(cx, cy + ext);
    ctx.stroke();
    ctx.setLineDash([]);
    /* 四臂正向箭头：X 右、Y 下；左/上为负方向 */
    drawArrowHead(cx + ext, cy, 1, 0, 2);
    drawArrowHead(cx, cy + ext, 0, 1, 2);
    /* 刻度：每 20px 一小格，100px 标数值，四向对称 */
    const step = 20;
    ctx.font = '10px -apple-system,sans-serif';
    for(let d = step; d <= ext - 8; d += step){
      const major = (d % 40 === 0);
      ctx.lineWidth = major ? 1.3 : 0.7;
      ctx.beginPath();
      ctx.moveTo(cx + d, cy - (major ? 5 : 3)); ctx.lineTo(cx + d, cy + (major ? 5 : 3));
      ctx.moveTo(cx - d, cy - (major ? 5 : 3)); ctx.lineTo(cx - d, cy + (major ? 5 : 3));
      ctx.moveTo(cx - (major ? 5 : 3), cy + d); ctx.lineTo(cx + (major ? 5 : 3), cy + d);
      ctx.moveTo(cx - (major ? 5 : 3), cy - d); ctx.lineTo(cx + (major ? 5 : 3), cy - d);
      ctx.stroke();
      if(major){
        const v = String(d / 40);
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(v, cx + d, cy + 7);
        ctx.fillText('-' + v, cx - d, cy + 7);
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText(v, cx - 7, cy + d);
        ctx.fillText('-' + v, cx - 7, cy - d);
      }    }
    /* 中心点 + X/Y 标签 */
    ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, Math.PI*2); ctx.fill();
    ctx.font = '700 12px -apple-system,sans-serif';
    ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.fillText('X', cx + ext, cy - 4);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('Y', cx - 4, cy + ext);
    ctx.restore();
  }

  function drawLineStroke(st){
    ctx.beginPath();
    ctx.moveTo(st.x1, st.y1);
    ctx.lineTo(st.x2, st.y2);
    ctx.stroke();
    const am = st.arrow || 'none';
    const dx = st.x2 - st.x1, dy = st.y2 - st.y1;
    const L = Math.hypot(dx, dy) || 1;
    if(am === 'end' || am === 'both')
      drawArrowHead(st.x2, st.y2, dx / L, dy / L, st.size);
    if(am === 'start' || am === 'both')
      drawArrowHead(st.x1, st.y1, -dx / L, -dy / L, st.size);
  }

  function drawStroke(st){
    if(!st) return;
    ctx.save();
    applyStyle(st);

    if(st.type === 'free'){
      const pts = st.pts || [];
      if(!pts.length){ ctx.restore(); return; }
      if(pts.length === 1){
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      }else{
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for(let i = 1; i < pts.length; i++){
          const p0 = pts[i - 1], p1 = pts[i];
          const mx = (p0.x + p1.x) / 2, my = (p0.y + p1.y) / 2;
          ctx.quadraticCurveTo(p0.x, p0.y, mx, my);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }

    }else if(st.type === 'circle'){
      if(st.r <= 0){ ctx.restore(); return; }
      ctx.beginPath();
      ctx.arc(st.cx, st.cy, st.r, 0, Math.PI * 2);
      ctx.stroke();
      if(st.compass !== false) drawCompass(st);

    }else if(st.type === 'radar'){
      drawRadar(st);

    }else if(st.type === 'line' || st.type === 'ruler'){
      drawLineStroke(st);

    }else if(st.type === 'axis'){
      drawAxis(st);

    }else if(st.type === 'arc'){
      const c = arcCtrl(st);
      ctx.beginPath();
      ctx.moveTo(st.x1, st.y1);
      ctx.quadraticCurveTo(c.x, c.y, st.x2, st.y2);
      ctx.stroke();
      const am = st.arrow || 'end';
      if(am === 'end' || am === 'both')
        drawArrowHead(st.x2, st.y2, st.x2 - c.x, st.y2 - c.y, st.size);
      if(am === 'start' || am === 'both')
        drawArrowHead(st.x1, st.y1, st.x1 - c.x, st.y1 - c.y, st.size);

    }else if(st.type === 'tri'){
      const v = triVerts(st);
      ctx.beginPath();
      ctx.moveTo(v[0].x, v[0].y);
      ctx.lineTo(v[1].x, v[1].y);
      ctx.lineTo(v[2].x, v[2].y);
      ctx.closePath();
      ctx.stroke();

    }else if(st.type === 'wave'){
      if(st.len <= 0){ ctx.restore(); return; }
      const steps = Math.max(24, Math.round(st.len / 4));
      const amp = st.amp || Math.max(3, st.size * 1.6);
      const cycles = Math.max(1, Math.round(st.len / (amp * 4)));
      const dx = Math.cos(st.ang), dy = Math.sin(st.ang);
      const nx = -dy, ny = dx;
      ctx.beginPath();
      for(let i = 0; i <= steps; i++){
        const t = i / steps;
        const along = st.len * t;
        const wave = Math.sin(t * Math.PI * 2 * cycles) * amp;
        const px = st.x1 + dx * along + nx * wave;
        const py = st.y1 + dy * along + ny * wave;
        if(i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

    }else if(st.type === 'text'){
      const fs = Math.max(14, st.size * 6);
      ctx.font = '600 ' + fs + 'px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textBaseline = 'top';
      const lines = String(st.txt || '').split('\n');
      lines.forEach(function(ln, i){
        ctx.fillText(ln, st.x, st.y + i * fs * 1.28);
      });

    }else if(st.type === 'erase'){
      const pts = st.pts || [];
      if(pts.length === 1){
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      }else if(pts.length > 1){
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for(let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /* 罗盘/坐标系的方位读数与平行尺辅助线 */
  function drawHelpers(){
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    /* 罗盘实时方位角：从当前画的圆指向拖拽点 */
    if((curTool === 'circle' && cur && cur.r > 20) ||
       (sel >= 0 && strokes[sel] && strokes[sel].type === 'circle' && strokes[sel].r > 20)){
      const c = (curTool === 'circle' && cur) ? cur : strokes[sel];
      const ref = (curTool === 'circle' && cur) ? {x:c.cx, y:c.cy - c.r} : {x:c.cx, y:c.cy - c.r};
      let deg = 0;
      if(curTool === 'circle' && cur){
        deg = Math.atan2(pointer.x - c.cx, -(pointer.y - c.cy)) * 180 / Math.PI;
      }
      if(deg < 0) deg += 360;
      const txt = Math.round(deg) + '\u00b0';
      ctx.font = '700 13px -apple-system,sans-serif';
      const tw = ctx.measureText(txt).width + 14;
      const bx = Math.max(6, Math.min(W - tw - 6, c.cx - tw / 2));
      const by = Math.max(6, c.cy - c.r - 52);
      ctx.fillStyle = 'rgba(43,108,255,.92)';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, tw, 24, 6) : ctx.rect(bx, by, tw, 24);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, bx + tw / 2, by + 12);
      /* 圆心朝指针的方位射线 */
      if(curTool === 'circle' && cur){
        const rad = (deg - 90) * Math.PI / 180;
        ctx.strokeStyle = '#2b6cff'; ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(c.cx, c.cy);
        ctx.lineTo(c.cx + Math.cos(rad) * (c.r + 10), c.cy + Math.sin(rad) * (c.r + 10));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    /* 平行尺基准线高亮 */
    if(ruler){
      ctx.strokeStyle = '#e0a800'; ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(ruler.x1, ruler.y1); ctx.lineTo(ruler.x2, ruler.y2);
      ctx.stroke();
      ctx.setLineDash([]);
      const deg = (Math.atan2(ruler.y2 - ruler.y1, ruler.x2 - ruler.x1) * 180 / Math.PI + 360) % 360;
      ctx.fillStyle = '#e0a800';
      ctx.font = '700 12px -apple-system,sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText('\u5c3a ' + (Math.round(deg * 2) / 2).toFixed(1) + '\u00b0', ruler.x2 + 6, ruler.y2 - 4);
      /* 拖动中的等长副本预览（蓝色虚线） */
      if(dup){
        ctx.strokeStyle = '#2b6cff'; ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(dup.x1, dup.y1); ctx.lineTo(dup.x2, dup.y2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  /* 选中笔迹的控制手柄 */
  function handlesOf(st){
    if(!st) return [];
    if(st.type === 'axis') return [
      {x:st.cx - st.len, y:st.cy}, {x:st.cx + st.len, y:st.cy},
      {x:st.cx, y:st.cy - st.len}, {x:st.cx, y:st.cy + st.len}];
    if(st.type === 'circle') return [{x:st.cx, y:st.cy}, {x:st.cx + st.r, y:st.cy}];
    if(st.type === 'radar') return [{x:st.cx, y:st.cy}, {x:st.cx + st.r, y:st.cy}];
    if(st.type === 'line' || st.type === 'ruler' || st.type === 'arc' || st.type === 'tri')
      return [{x:st.x1, y:st.y1}, {x:st.x2, y:st.y2}];
    if(st.type === 'wave') return [{x:st.x1, y:st.y1},
      {x:st.x1 + Math.cos(st.ang)*st.len, y:st.y1 + Math.sin(st.ang)*st.len}];
    if(st.type === 'text') return [{x:st.x, y:st.y}];
    return [];
  }

  function drawSelOverlay(){
    if(sel < 0 || !strokes[sel]) return;
    const st = strokes[sel];
    const hs = handlesOf(st);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#2b6cff';
    ctx.lineWidth = 1.6;
    if(st.type === 'free' || st.type === 'erase'){
      const pts = st.pts || [];
      if(pts.length > 1){
        ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
        for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }else{
      let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
      hs.forEach(function(p){ x0=Math.min(x0,p.x); y0=Math.min(y0,p.y); x1=Math.max(x1,p.x); y1=Math.max(y1,p.y); });
      if(st.type === 'circle' || st.type === 'radar'){
        ctx.beginPath(); ctx.arc(st.cx, st.cy, st.r + 16, 0, Math.PI*2); ctx.stroke();
      }else{
        ctx.strokeRect(x0-12, y0-12, (x1-x0)+24, (y1-y0)+24);
      }
    }
    ctx.setLineDash([]);
    hs.forEach(function(p){
      ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI*2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.strokeStyle = '#2b6cff'; ctx.lineWidth = 2.5; ctx.stroke();
    });
    ctx.restore();
  }

  function redraw(){
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    if(bgImg && bgImg.complete && bgImg.naturalWidth){
      const sc = Math.min(W / bgImg.naturalWidth, H / bgImg.naturalHeight);
      const bw = bgImg.naturalWidth * sc, bh = bgImg.naturalHeight * sc;
      ctx.drawImage(bgImg, (W - bw) / 2, (H - bh) / 2, bw, bh);
    }
    strokes.forEach(drawStroke);
    if(cur) drawStroke(cur);
    drawSelOverlay();
    drawHelpers();
  }

  /* ===== 坐标与命中测试 ===== */
  const pointer = {x:0, y:0};
  function pos(e){
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function dist(p, q){ return Math.hypot(p.x-q.x, p.y-q.y); }
  function distSeg(p, a, b){
    const dx=b.x-a.x, dy=b.y-a.y, l2=dx*dx+dy*dy;
    if(l2<1e-6) return dist(p,a);
    let t=((p.x-a.x)*dx+(p.y-a.y)*dy)/l2;
    t=Math.max(0,Math.min(1,t));
    return dist(p,{x:a.x+t*dx,y:a.y+t*dy});
  }
  function sampleStrokes(){
    return strokes.map(function(st){
      if(st.type === 'axis'){
        return [ {x:st.cx - st.len, y:st.cy}, {x:st.cx + st.len, y:st.cy},
                 {x:st.cx, y:st.cy - st.len}, {x:st.cx, y:st.cy + st.len} ];
      }
      if(st.type==='free'||st.type==='erase') return st.pts||[];
      if(st.type==='circle' || st.type==='radar'){
        const a=[];
        for(let i=0;i<=24;i++){ const t=i/24*Math.PI*2; a.push({x:st.cx+Math.cos(t)*st.r,y:st.cy+Math.sin(t)*st.r}); }
        return a;
      }
      if(st.type==='arc'){
        const c=arcCtrl(st), a=[];
        for(let i=0;i<=20;i++){ const t=i/20, u=1-t;
          a.push({x:u*u*st.x1+2*u*t*c.x+t*t*st.x2, y:u*u*st.y1+2*u*t*c.y+t*t*st.y2}); }
        return a;
      }
      if(st.type==='tri'){ const v=triVerts(st); return [v[0],v[1],v[2],v[0]]; }
      if(st.type==='line'||st.type==='ruler') return [{x:st.x1,y:st.y1},{x:st.x2,y:st.y2}];
      if(st.type==='wave'){
        const dx=Math.cos(st.ang),dy=Math.sin(st.ang),nx=-dy,ny=dx;
        const amp=st.amp||Math.max(3,st.size*1.6), steps=Math.max(24,Math.round(st.len/4));
        const cycles=Math.max(1,Math.round(st.len/(amp*4))), a=[];
        for(let i=0;i<=steps;i++){ const t=i/steps, along=st.len*t, w=Math.sin(t*Math.PI*2*cycles)*amp;
          a.push({x:st.x1+dx*along+nx*w,y:st.y1+dy*along+ny*w}); }
        return a;
      }
      if(st.type==='text'){
        const fs=Math.max(14,st.size*6), lines=String(st.txt||'').split('\n');
        let mw=0; lines.forEach(function(ln){ mw=Math.max(mw,ln.length*fs*0.8); });
        return [{x:st.x,y:st.y},{x:st.x+mw,y:st.y},{x:st.x+mw,y:st.y+lines.length*fs*1.28},{x:st.x,y:st.y+lines.length*fs*1.28}];
      }
      return [];
    });
  }
  function hitTest(p, tol){
    tol = tol || 16;
    const all = sampleStrokes();
    for(let i=strokes.length-1;i>=0;i--){
      const pts=all[i];
      if(!pts||!pts.length) continue;
      if(pts.length===1){ if(dist(p,pts[0])<=tol) return i; continue; }
      for(let j=1;j<pts.length;j++){
        if(distSeg(p,pts[j-1],pts[j])<=tol) return i;
      }
    }
    return -1;
  }
  function snapAngle(ang, step){
    if(!step) return ang;
    const rad = step * Math.PI / 180;
    return Math.round(ang / rad) * rad;
  }

  /* ===== 手势 ===== */
  let drawing = false;
  let act = null;   /* {kind:'move'|'handle'|'ruler', idx, h, start, orig} */

  cv.addEventListener('pointerdown', function(e){
    e.preventDefault();
    const p = pos(e);
    pointer.x = p.x; pointer.y = p.y;

    /* 坐标系工具：点一下放等臂十字，按住拖动按距离定臂长 */
    if(curTool === 'axis'){
      drawing = true;
      try{ cv.setPointerCapture(e.pointerId); }catch(_){}
      sel = -1;
      cur = { type:'axis', cx:p.x, cy:p.y, len:90, color:curColor, size:curSize };
      redoStack = []; redraw(); updBtns();
      return;
    }

    /* 平行尺：点已有线段 → 取为基准尺；有尺后拖动 → 复制等长平行线段 */
    if(curTool === 'ruler'){
      /* 有基准尺时：任意处按下拖动即复制平移一段 */
      if(ruler){
        act = {kind:'dup', start:p, orig:JSON.parse(JSON.stringify(ruler))};
        try{ cv.setPointerCapture(e.pointerId); }catch(_){}
        return;
      }
      /* 无基准尺：点已有线段取尺，或在空白处拖一根基准线 */
      const hit = hitTest(p, 20);
      if(hit >= 0 && (strokes[hit].type === 'line' || strokes[hit].type === 'ruler')){
        ruler = {x1:strokes[hit].x1, y1:strokes[hit].y1, x2:strokes[hit].x2, y2:strokes[hit].y2};
        toast('\u5df2\u53d6\u8be5\u7ebf\u4e3a\u5c3a\uff0c\u62d6\u52a8\u5373\u590d\u5236\u5e73\u79fb\u7b49\u957f\u7ebf\u6bb5');
        redraw(); return;
      }
      drawing = true;
      try{ cv.setPointerCapture(e.pointerId); }catch(_){}
      cur = { type:'ruler', x1:p.x, y1:p.y, x2:p.x, y2:p.y, arrow:lineArrow, color:curColor, size:curSize };
      redraw(); updBtns();
      return;
    }

    /* 雷达标绘：点已有雷达盘 → 激活它；盘内点按 → 标一个目标点（自动连航迹线）；空白拖动 → 新画雷达盘 */
    if(curTool === 'radar'){
      let ri = (radar != null && strokes[radar] && strokes[radar].type === 'radar') ? radar : -1;
      if(ri < 0){
        for(let i = strokes.length - 1; i >= 0; i--){
          if(strokes[i].type === 'radar'){ ri = i; break; }
        }
        radar = ri >= 0 ? ri : null;
      }
      if(ri >= 0){
        const rs = strokes[ri];
        const dd = dist(p, {x:rs.cx, y:rs.cy});
        if(dd <= rs.r + 14){
          /* 盘内点按 → 标目标（方位北0°顺时针，距离按距离圈换算） */
          const brg = (Math.atan2(p.x - rs.cx, -(p.y - rs.cy)) * 180 / Math.PI + 360) % 360;
          const rings = rs.rings || 5;
          const d = Math.min(rings, dd / rs.r * rings);
          rs.pts = rs.pts || [];
          rs.pts.push({ brg:brg, dist:d, color:'#e5484d' });
          redoStack = [];
          toast('\u76ee\u6807 T' + rs.pts.length + '  ' + Math.round(brg) + '\u00b0 / ' + d.toFixed(1) + '\u683c');
          redraw(); updBtns();
          return;
        }
      }
      /* 盘外：拖出一个新雷达盘 */
      drawing = true;
      try{ cv.setPointerCapture(e.pointerId); }catch(_){}
      cur = { type:'radar', cx:p.x, cy:p.y, r:0, rings:radarRings, track:radarTrack,
              pts:[], color:curColor, size:curSize };
      redoStack = [];
      redraw(); updBtns();
      return;
    }

    /* 选择工具：优先点中手柄，其次点中图形，空白取消 */
    if(curTool === 'sel'){
      if(sel >= 0 && strokes[sel]){
        const hs = handlesOf(strokes[sel]);
        for(let i=0;i<hs.length;i++){
          if(dist(p, hs[i]) <= 18){
            act = {kind:'handle', idx:sel, h:i, start:p, orig:JSON.parse(JSON.stringify(strokes[sel]))};
            try{ cv.setPointerCapture(e.pointerId); }catch(_){}
            return;
          }
        }
      }
      const hit = hitTest(p, 22);
      sel = hit;
      if(hit >= 0){
        act = {kind:'move', idx:hit, start:p, orig:JSON.parse(JSON.stringify(strokes[hit]))};
        try{ cv.setPointerCapture(e.pointerId); }catch(_){}
        if(strokes[hit].type==='circle' && strokes[hit].compass===undefined) strokes[hit].compass = compassOn;
      }
      /* 选中后同步选项行状态 */
      if(hit >= 0){
        const st = strokes[hit];
        if(st.type==='arc' && st.arrow && arrowBtns[st.arrow]){
          arrowMode = st.arrow;
          ARROWS.forEach(function(x){ arrowBtns[x.id].classList.remove('on'); });
          arrowBtns[st.arrow].classList.add('on');
          if(st.bend != null){ bend = st.bend; bendIn.value = String(bend); bendVal.textContent = String(bend); }
        }
        if(st.type==='circle' && st.compass !== undefined){
          compassOn = st.compass; btnCompass.classList.toggle('on', compassOn);
        }
        if(st.type==='radar'){
          radar = hit;
          if(st.rings != null){ radarRings = st.rings; btnRings.textContent = '\u8ddd\u79bb\u5708 ' + radarRings; }
          if(st.track != null){ radarTrack = st.track; btnTrack.classList.toggle('on', radarTrack); }
        }
        if((st.type==='line'||st.type==='ruler') && st.arrow && lineArrowBtns[st.arrow]){
          lineArrow = st.arrow;
          LARROWS.forEach(function(x){ lineArrowBtns[x.id].classList.remove('on'); });
          lineArrowBtns[st.arrow].classList.add('on');
        }
      }
      redraw(); updBtns();
      return;
    }

    /* 文字工具：点一下弹输入 */
    if(curTool === 'text'){
      askText(function(txt){
        if(!txt) return;
        strokes.push({ type:'text', x:p.x, y:p.y, txt:txt, color: curColor, size: curSize });
        redoStack = []; redraw(); updBtns();
      });
      return;
    }

    drawing = true;
    try{ cv.setPointerCapture(e.pointerId); }catch(_){}
    sel = -1;

    if(curTool === 'circle'){
      cur = { type:'circle', cx:p.x, cy:p.y, r:0, compass:compassOn, color:curColor, size:curSize };
    }else if(curTool === 'line'){
      cur = { type:'line', x1:p.x, y1:p.y, x2:p.x, y2:p.y, arrow:lineArrow, color:curColor, size:curSize };
    }else if(curTool === 'arc'){
      cur = { type:'arc', x1:p.x, y1:p.y, x2:p.x, y2:p.y, bend:bend, arrow:arrowMode, color:curColor, size:curSize };
    }else if(curTool === 'tri'){
      cur = { type:'tri', x1:p.x, y1:p.y, x2:p.x, y2:p.y, color:curColor, size:curSize };
    }else if(curTool === 'wave'){
      cur = { type:'wave', x1:p.x, y1:p.y, ang:0, len:0, amp:Math.max(3, curSize*1.6), color:curColor, size:curSize };
    }else if(eraser){
      cur = { type:'erase', size:curSize, pts:[p] };
    }else{
      cur = { type:'free', color:curColor, size:curSize, pts:[p] };
    }
    redoStack = [];
    redraw(); updBtns();
  }, { passive: false });

  cv.addEventListener('pointermove', function(e){
    const p = pos(e);
    pointer.x = p.x; pointer.y = p.y;
    if(act){
      e.preventDefault();
      const o = act.orig, dx = p.x - act.start.x, dy = p.y - act.start.y;
      if(act.kind === 'move'){
        if(o.type==='free'||o.type==='erase'){
          strokes[act.idx].pts = (o.pts||[]).map(function(q){ return {x:q.x+dx,y:q.y+dy}; });
        }else if(o.type==='circle' || o.type==='axis' || o.type==='radar'){
          strokes[act.idx].cx = o.cx + dx; strokes[act.idx].cy = o.cy + dy;
        }else if(o.type==='text'){
          strokes[act.idx].x = o.x + dx; strokes[act.idx].y = o.y + dy;
        }else if(o.type==='wave'){
          strokes[act.idx].x1 = o.x1 + dx; strokes[act.idx].y1 = o.y1 + dy;
        }else{
          ['x1','y1','x2','y2'].forEach(function(k){ if(o[k]!=null) strokes[act.idx][k]=o[k]+(k[0]==='x'?dx:dy); });
        }
      }else if(act.kind === 'dup'){
        /* 复制平移：副本与基准完全等长、同方向，按正交/自由平移定位起点 */
        const o = act.orig;
        const bdx = o.x2 - o.x1, bdy = o.y2 - o.y1;
        const dx = p.x - act.start.x, dy = p.y - act.start.y;
        const nx = -bdy, ny = bdx;
        const nl = Math.hypot(nx, ny) || 1;
        const proj = (dx * nx + dy * ny) / nl;   /* 沿基准法向的垂直平移量 */
        let sx, sy;
        if(orthoOn){
          sx = o.x1 + (nx / nl) * proj;
          sy = o.y1 + (ny / nl) * proj;
        }else{
          sx = o.x1 + dx;
          sy = o.y1 + dy;
        }
        dup = { x1:sx, y1:sy, x2:sx + bdx, y2:sy + bdy };
        redraw();
        return;
      }else if(act.kind === 'handle'){
        const st = strokes[act.idx];
        if((o.type==='circle' && act.h===1) || o.type==='axis' || (o.type==='radar' && act.h===1)){
          const cc = {x:o.cx, y:o.cy};
          const rad = (o.type==='axis') ? Math.max(Math.abs(p.x-o.cx), Math.abs(p.y-o.cy)) : dist(p, cc);
          if(o.type==='axis') st.len = Math.max(30, rad);
          else st.r = Math.max(2, rad);
        }else if(o.type==='text'){
          st.x = p.x; st.y = p.y;
        }else if(act.h===0){
          st.x1 = p.x; st.y1 = p.y;
          if(o.type==='wave'){
            const ddx=p.x-o.x2, ddy=p.y-o.y2;
            st.x2=o.x2; st.y2=o.y2; st.len=Math.hypot(ddx,ddy); st.ang=Math.atan2(ddy,ddx);
          }
        }else if(act.h===1){
          st.x2 = p.x; st.y2 = p.y;
          if(o.type==='wave'){
            const ddx=p.x-o.x1, ddy=p.y-o.y1;
            st.len=Math.hypot(ddx,ddy); st.ang=Math.atan2(ddy,ddx);
          }
        }
      }
      redraw();
      return;
    }
    if(!drawing || !cur) return;
    e.preventDefault();
    const evts = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];

    if(cur.type === 'circle' || cur.type === 'radar'){
      const dx = p.x - cur.cx, dy = p.y - cur.cy;
      cur.r = Math.sqrt(dx*dx + dy*dy);
      redraw();
    }else if(cur.type === 'axis'){
      cur.len = Math.max(40, Math.max(Math.abs(p.x - cur.cx), Math.abs(p.y - cur.cy)));
      redraw();
    }else if(cur.type === 'line' || cur.type === 'arc' || cur.type === 'tri'){
      cur.x2 = p.x; cur.y2 = p.y;
      redraw();
    }else if(cur.type === 'ruler'){
      /* 无基准尺：自由拖一根作为基准尺 */
      cur.x2 = p.x; cur.y2 = p.y;
      redraw();
    }else if(cur.type === 'wave'){
      const dx = p.x - cur.x1, dy = p.y - cur.y1;
      cur.len = Math.sqrt(dx*dx + dy*dy);
      cur.ang = Math.atan2(dy, dx);
      redraw();
    }else if(cur.type === 'free' || cur.type === 'erase'){
      evts.forEach(function(ev){ cur.pts.push(pos(ev)); });
      ctx.save(); applyStyle(cur);
      const n = cur.pts.length;
      if(n >= 2){
        const p0 = cur.pts[n-2], p1 = cur.pts[n-1];
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      }
      ctx.restore();
    }
  }, { passive: false });

  function endStroke(e){
    if(act){
      if(act.kind === 'dup' && dup){
        /* 落笔：生成一条与基准等长同向的平行线段副本 */
        strokes.push({ type:'ruler', x1:dup.x1, y1:dup.y1, x2:dup.x2, y2:dup.y2,
                       arrow:lineArrow, color:curColor, size:curSize });
        dup = null;
        redoStack = [];
      }
      act = null;
      updBtns();
      try{ if(e && e.pointerId != null) cv.releasePointerCapture(e.pointerId); }catch(_){}
      return;
    }
    if(!drawing) return;
    drawing = false;
    if(cur){
      const real = (cur.type === 'circle' || cur.type === 'radar') ? (cur.r > 20)
        : (cur.type === 'axis') ? true
        : (cur.type === 'line' || cur.type === 'ruler' || cur.type === 'arc' || cur.type === 'tri')
            ? (Math.hypot(cur.x2-cur.x1, cur.y2-cur.y1) > 6)
        : (cur.type === 'wave') ? (cur.len > 2)
        : (cur.pts && cur.pts.length > 0);
      if(real){
        strokes.push(cur);
        /* 平行尺拖出的第一根线自动设为基准尺，之后连续平移生成平行线 */
        if(cur.type === 'ruler') ruler = {x1:cur.x1, y1:cur.y1, x2:cur.x2, y2:cur.y2};
        if(cur.type === 'radar') radar = strokes.length - 1;
      }
      cur = null;
      redraw(); updBtns();
    }
    try{ if(e && e.pointerId != null) cv.releasePointerCapture(e.pointerId); }catch(_){}
  }
  cv.addEventListener('pointerup', endStroke);
  cv.addEventListener('pointercancel', endStroke);

  /* ===== 文字输入弹层 ===== */
  function askText(done){
    const m = document.createElement('div');
    m.className = 'sk-txt-mask';
    const box = document.createElement('div');
    box.className = 'sk-txt-box';
    const ti = document.createElement('textarea');
    ti.className = 'sk-txt-in';
    ti.placeholder = '\u8f93\u5165\u6587\u5b57\uff08\u53ef\u6362\u884c\uff09';
    ti.rows = 3;
    const row = document.createElement('div');
    row.className = 'sk-txt-row';
    const bNo = document.createElement('button');
    bNo.className = 'sk-btn'; bNo.textContent = '\u53d6\u6d88';
    const bOk = document.createElement('button');
    bOk.className = 'sk-btn sk-ok'; bOk.textContent = '\u653e\u5230\u753b\u5e03';
    row.appendChild(bNo); row.appendChild(bOk);
    box.appendChild(ti); box.appendChild(row);
    m.appendChild(box);
    document.body.appendChild(m);
    setTimeout(function(){ try{ ti.focus(); }catch(_){} }, 80);
    function close(v){ m.remove(); done(v); }
    bNo.onclick = function(){ close(''); };
    bOk.onclick = function(){ close(ti.value.trim()); };
    m.onclick = function(e){ if(e.target === m) close(''); };
  }

  /* ===== 撤销 / 重做 / 删除单个 / 清空 ===== */
  function updBtns(){
    btnUndo.disabled = !strokes.length;
    btnRedo.disabled = !redoStack.length;
    btnDel.disabled = sel < 0;
    btnClear.disabled = !strokes.length;
  }
  function delSel(){
    if(sel < 0 || !strokes[sel]) return;
    redoStack.push(strokes.splice(sel, 1)[0]);
    sel = -1; redraw(); updBtns();
  }
  btnDel.onclick = delSel;
  btnUndo.onclick = function(){
    if(!strokes.length) return;
    sel = -1;
    redoStack.push(strokes.pop()); redraw(); updBtns();
  };
  btnRedo.onclick = function(){
    if(!redoStack.length) return;
    sel = -1;
    strokes.push(redoStack.pop()); redraw(); updBtns();
  };
  btnClear.onclick = function(){
    if(!strokes.length) return;
    if(!confirm('\u6e05\u7a7a\u6574\u5f20\u753b\uff1f')) return;
    strokes.splice(0, strokes.length); redoStack = []; sel = -1; ruler = null;
    redraw(); updBtns();
  };
  updBtns();

  /* ===== 恢复已有几何模型（续改） ===== */
  if(initSk){
    if(initSk.bg){
      bgImg = new Image();
      bgImg.onload = function(){ redraw(); };
      bgImg.src = initSk.bg;
    }
    if(Array.isArray(initSk.strokes)){
      initSk.strokes.forEach(function(st){
        if(st && st.type && st.type !== 'erase') strokes.push(st);
      });
    }
    if(initSk.bend != null){ bend = initSk.bend; bendIn.value = String(bend); bendVal.textContent = String(bend); }
    if(initSk.arrow && arrowBtns[initSk.arrow]){
      arrowMode = initSk.arrow;
      ARROWS.forEach(function(x){ arrowBtns[x.id].classList.remove('on'); });
      arrowBtns[arrowMode].classList.add('on');
    }
    if(initSk.lineArrow && lineArrowBtns[initSk.lineArrow]){
      lineArrow = initSk.lineArrow;
      LARROWS.forEach(function(x){ lineArrowBtns[x.id].classList.remove('on'); });
      lineArrowBtns[initSk.lineArrow].classList.add('on');
    }
    if(initSk.compassOn != null){ compassOn = initSk.compassOn; btnCompass.classList.toggle('on', compassOn); }
    if(initSk.orthoOn != null){ orthoOn = initSk.orthoOn; btnOrtho.classList.toggle('on', orthoOn); }
    if(initSk.color){
      const ci = COLORS.indexOf(initSk.color);
      if(ci >= 0){ curColor = initSk.color; colorBtns.forEach(function(x){x.classList.remove('on');}); colorBtns[ci].classList.add('on'); }
    }
    if(initSk.size){ curSize = initSk.size; }
    redraw();
  }

  /* ===== 关闭 / 保存 ===== */
  function close(){
    try{ window.removeEventListener('resize', fitCanvas); }catch(_){}
    wrap.remove();
  }
  btnCancel.onclick = close;

  btnOk.onclick = function(){
    if(!strokes.length){ toast('\u8fd8\u6ca1\u753b\u4e1c\u897f'); return; }
    try{
      const MAX = 1000;
      const sc = Math.min(1, MAX / Math.max(W, H));
      const ow = Math.max(1, Math.round(W * sc)), oh = Math.max(1, Math.round(H * sc));
      const oc = document.createElement('canvas');
      oc.width = ow; oc.height = oh;
      const ox = oc.getContext('2d');
      ox.fillStyle = '#fff'; ox.fillRect(0, 0, ow, oh);
      ox.drawImage(cv, 0, 0, cv.width, cv.height, 0, 0, ow, oh);
      const dataUrl = oc.toDataURL('image/jpeg', 0.82);
      if(!dataUrl || dataUrl.length < 200){ toast('\u751f\u6210\u56fe\u7247\u5931\u8d25'); return; }
      const bytes = Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);
      /* 几何模型随图保存，供以后「续改」还原 */
      const sk = { v:4, w:W, h:H, bend:bend, arrow:arrowMode, lineArrow:lineArrow,
                   compassOn:compassOn, orthoOn:orthoOn,
                   color:curColor, size:curSize, strokes:strokes };
      if(bgImg) sk.bg = bgImg.src;
      close();
      try{ onDone && onDone(dataUrl, bytes, sk); }catch(e){ console.warn(e); }
    }catch(e){ toast('\u4fdd\u5b58\u5931\u8d25\uff1a' + ((e && e.message) || e)); }
  };

  window.addEventListener('resize', fitCanvas);
  requestAnimationFrame(function(){ requestAnimationFrame(fitCanvas); });
}

/* ================= 笔记图片大图预览（自带，不依赖 patch.js） =================
   复用一个遮罩，点任意位置或按返回关闭。 */
let _noteLbEl = null;
function openLightbox(src){
  if(!src) return;
  let el = _noteLbEl;
  if(!el){
    el = document.createElement('div');
    el.className = 'note-lb';
    el.innerHTML = '<img alt=""><div class="note-lb-x">✕</div>';
    document.body.appendChild(el);
    _noteLbEl = el;
    el.addEventListener('click', function(){ el.classList.remove('on'); });
  }
  const img = el.querySelector('img');
  if(img) img.src = src;
  el.classList.add('on');
}

/* ================= 笔记存取（兼容旧纯文本） =================
   notes 值两种形态：
     '旧格式：就一串纯文本'
     {t:'正文', at:时间戳毫秒}   新格式
   读统一走 noteText()，写统一走 noteSet(保留首次建笔记时间)。 */
function noteRaw(u, id, noteObj){
  return (u.notes || (u.notes = {}));
}
function noteText(v){
  if(v === null || v === undefined) return '';
  if(typeof v === 'string') return v;
  if(typeof v === 'object') return String(v.t || '');
  return String(v);
}
function noteAt(v){
  if(v && typeof v === 'object' && v.at) return v.at;
  return 0;
}
/* 图片附件：兼容三种存储形态
     旧：无图
     {t, at, img:[{d:'data:image/jpeg;base64,...', at:时间}]}
   返回统一数组，坏数据自动丢弃。 */
function noteImgs(v){
  if(!v || typeof v !== 'object') return [];
  const arr = v.img;
  if(!Array.isArray(arr)) return [];
  return arr.filter(function(x){ return x && typeof x.d === 'string' && x.d.indexOf('data:image/') === 0; }).map(function(x){ return x.sk ? {d:x.d, at:x.at, sk:x.sk} : {d:x.d, at:x.at}; });
}
/* 写入笔记：文字空但仍有图时不删，只清文字。文字和图都空才整条删。 */
function noteSet(u, id, text, imgs){
  if(!u.notes) u.notes = {};
  const t = String(text == null ? '' : text);
  const old = u.notes[id];
  const at = noteAt(old) || Date.now();
  const keepImgs = (imgs !== undefined && imgs !== null)
    ? imgs.filter(function(x){ return x && typeof x.d === 'string'; })
    : noteImgs(old).map(function(x){ return x.sk ? {d:x.d, at:x.at||at, sk:x.sk} : {d:x.d, at:x.at||at}; });
  if(!t.trim() && !keepImgs.length){ delete u.notes[id]; return false; }
  const obj = {t: t, at: at};
  if(keepImgs.length) obj.img = keepImgs;
  u.notes[id] = obj;
  return true;
}
/* 单张图压缩：长边 MAX、JPEG 质量 Q，回传完整 dataUrl。
   笔记图会进 localStorage，必须压到 100KB 量级，不能照搬原图。 */
function noteShrink(dataUrl, MAX, Q){
  MAX = MAX || 1000; Q = Q || 0.75;
  return new Promise(function(resolve){
    const img = new Image();
    img.onerror = function(){ resolve(''); };
    img.onload = function(){
      try{
        const w0 = img.naturalWidth || 0, h0 = img.naturalHeight || 0;
        if(!w0 || !h0){ resolve(''); return; }
        const sc = Math.min(1, MAX / Math.max(w0, h0));
        const cw = Math.max(1, Math.round(w0 * sc)), ch = Math.max(1, Math.round(h0 * sc));
        const cv = document.createElement('canvas');
        cv.width = cw; cv.height = ch;
        const cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch);
        cx.drawImage(img, 0, 0, cw, ch);
        resolve(cv.toDataURL('image/jpeg', Q));
      }catch(e){ resolve(''); }
    };
    img.src = dataUrl;
  });
}
/* 列表行里的缩略图条：最多 4 张，点开大图 */
function noteThumbStrip(imgs){
  if(!imgs || !imgs.length) return '';
  let h = '<div class="ni-strip">';
  imgs.slice(0, 4).forEach(function(im, i){
    const d = (typeof im === 'string') ? im : im.d;
    if(!d) return;
    h += '<img class="ni-simg" data-i="' + i + '" src="' + d + '" alt="">';
  });
  if(imgs.length > 4) h += '<span class="ni-more">+' + (imgs.length - 4) + '</span>';
  h += '</div>';
  return h;
}
/* 缩略图点击统一委托：文档级监听，列表反复重绘也不丢 */
(function bindThumbClick(){
  if(window.__noteThumbBound) return;
  window.__noteThumbBound = true;
  document.addEventListener('click', function(e){
    const t = e.target;
    if(!t || !t.classList || !t.classList.contains('ni-simg')) return;
    e.stopPropagation();
    openLightbox(t.getAttribute('src') || '');
  }, true);
})();

/* 取一个笔记对象的总字节估算：留给存储配额告警用 */
function noteBytes(v){
  let n = noteText(v).length;
  noteImgs(v).forEach(function(x){ n += x.d.length; });
  return n;
}


/* 统一时段文案：今天 / 昨天 / N天前 / 具体日期 */
function noteTimeText(at){
  if(!at) return '';
  const d = new Date(at);
  const now = new Date();
  const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const a0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((d0 - a0) / 86400000);
  const hm = String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
  if(diff === 0) return '今天 ' + hm;
  if(diff === 1) return '昨天 ' + hm;
  if(diff > 1 && diff < 30) return diff + ' 天前';
  return (d.getMonth()+1) + '月' + d.getDate() + '日';
}

/* ================= 数据加载 ================= */
const pending = {};
function loadSubject(key){
  if(S.data[key]){
    if(!S.idx[key]) buildIdx(key);
    return Promise.resolve(S.data[key]);
  }
  if(pending[key]) return pending[key];
  const meta = subjMeta(key);
  if(!meta) return Promise.reject(new Error('科目不存在'));
  pending[key] = new Promise((res, rej)=>{
    const sc = document.createElement('script');
    sc.src = meta.file;
    sc.onload = ()=>{
      const arr = window.QB && window.QB[key];
      if(!arr || !arr.length){ rej(new Error('题库为空: '+key)); return; }
      S.data[key] = arr;
      buildIdx(key);
      res(arr);
    };
    sc.onerror = ()=>rej(new Error('加载失败: '+meta.file));
    document.head.appendChild(sc);
  });
  return pending[key];
}
function buildIdx(key){
  const m = new Map();
  (S.data[key]||[]).forEach(q=>m.set(q.i, q));
  S.idx[key] = m;
}
function getQ(key, id){
  return (S.idx[key] && S.idx[key].get(id)) || null;
}
function book(key){ return S.data[key] || []; }
let CAT = null;
function loadCatalog(){
  return new Promise((res)=>{
    if(window.QB_DIR){ CAT = window.QB_DIR || {}; res(CAT); return; }
    const sc = document.createElement('script');
    sc.src = 'data/catalog.js';
    sc.onload = ()=>{ CAT = window.QB_DIR || {}; res(CAT); };
    sc.onerror = ()=>{ CAT = {}; res(CAT); };
    document.head.appendChild(sc);
  });
}
function catalogOf(key){ return (CAT && CAT[key]) || []; }

// 章节屏蔽：S.blocked[key] 存被屏蔽章节索引数组
function blockedOf(key){ return S.blocked[key] || []; }
function isBlockedChapter(key, chapIdx){ return blockedOf(key).indexOf(chapIdx) >= 0; }
// 题号 n 落在哪个章节（返回章节索引），未命中返回 -1
function chapterIndexOf(key, n){
  /* 用合并目录：自定义章节也要能被错题分组/进度/屏蔽识别 */
  const dirs = mergedCatalog(key);
  for(let i=0;i<dirs.length;i++){
    const ds = dirs[i].sections||[];
    for(const s of ds){ if(n>=s.from && n<=s.to) return i; }
  }
  return -1;
}
// 某题是否被屏蔽
function isQuestionBlocked(key, n){
  const ci = chapterIndexOf(key, n);
  return ci>=0 && isBlockedChapter(key, ci);
}

/* ================= 工具 ================= */
function esc(s){
  if(s===null||s===undefined) return '';
  return String(s).replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'"',"'":'&#39;'}[m]));
}
function rich(t){
  if(!t) return '';
  // 兼容两种图片标记：[[IMG:name]]（新题库）与 [img:name]（旧题库）
  return esc(t)
    .replace(/\[\[IMG:([^\]]+)\]\]/g, (m,p)=>
      '<img src="images/'+p.replace(/\s/g,'%20')+'" loading="lazy" decoding="async" alt="">')
    .replace(/\[img:([^\]]+)\]/g, (m,p)=>
      '<img src="images/'+p.replace(/\s/g,'%20')+'" loading="lazy" decoding="async" alt="">');
}
function plain(t){
  return String(t||'').replace(/\[\[IMG:[^\]]+\]\]/g,'[图]').replace(/\[img:[^\]]+\]/g,'[图]');
}
function pct(a,b){ return b ? Math.round(a/b*100) : 0; }
function shuffle(a){
  const x = a.slice();
  for(let i=x.length-1;i>0;i--){ const j = Math.floor(Math.random()*(i+1)); [x[i],x[j]]=[x[j],x[i]]; }
  return x;
}
function todayStart(){
  const d = new Date(); d.setHours(0,0,0,0); return d.getTime();
}
function dayKey(d){
  d = d || new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function logDay(n){
  const k = dayKey();
  S.log[k] = (S.log[k]||0) + (n||1);
}
let toastTimer = null;
function toast(msg){
  const el = $('toast');
  el.textContent = msg; el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>el.classList.remove('on'), 1800);
}
function fmtTime(sec){
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec/60), s = sec%60;
  return String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');
}

/* ================= 视图 ================= */
const VIEW_TITLE = {
  home:()=>subjName(S.subj),
  practice:()=> (S.practice && S.practice.mode==='chapter' && S.practice.chap) ? S.practice.chap : '练习',
  overview:()=>'题目总览',
  wrong:()=>'错题本', exam:()=>'模拟考试', mine:()=>'我的'
};

function closeMasks(){
  document.querySelectorAll('.mask').forEach(m=>m.remove());
}
function showView(name){
  // 离开刷题页 → 立即自动备份（不等 pagehide）
  try{
    var _pv = document.querySelector('.view.active');
    if(_pv && _pv.id === 'view-practice' && name !== 'practice' && window.__AUTOBAK){
      window.__AUTOBAK.now('leavePractice');
    }
  }catch(e){}
  // 真实考场若开着，切走前先收掉（防止两层页面叠加）
  try{
    const _xh = document.getElementById('xt-real');
    if(_xh && _xh.classList.contains('on')){
      const _xr = window.__XT && window.__XT.real && window.__XT.real();
      if(_xr && _xr.running) return;      // 考试进行中，不切走
      if(_xr && _xr.timer) clearInterval(_xr.timer);
      if(window.__XT && window.__XT.state) window.__XT.state.real = null;
      _xh.classList.remove('on');
    }
    document.body.classList.remove('xt-lock');
  }catch(e){}
  closeMasks();
  if(name!=='practice') stopSpeak();
  document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active', v.id==='view-'+name));
  document.querySelectorAll('#tabbar .tab-item').forEach(t=>t.classList.toggle('active', t.dataset.view===name));
  $('page-title').textContent = (VIEW_TITLE[name]||(()=>'小高学三副'))();
  $('btn-back').classList.toggle('on', name==='practice');
  document.body.classList.toggle('prac-on', name==='practice');
  if(name !== 'wrong'){ try{ killSelBar(); }catch(e){} }
  // 换科目：首页有科目条，练习页靠返回；其余页面才显示顶栏入口
  const actPages = ['overview','wrong','exam','mine'];
  $('btn-action').classList.toggle('off', !actPages.includes(name));

  if(name==='home') renderHome();
  if(name==='practice') renderPractice();
  if(name==='overview') renderOverview();
  if(name==='wrong') renderWrongAll();
  if(name==='exam') renderExam();
  if(name==='mine') renderMine();
  window.scrollTo(0,0);
}

/* ================= 首页 ================= */
async function switchSubject(key){
  if(!key || key === S.subj) return;
  if(S.exam && S.exam.running){ toast('考试进行中，先交卷'); return; }
  S.subj = key; save();
  try{ await loadSubject(key); }
  catch(e){ toast(e.message); return; }
  /* 切科只回首页：首页「继续上次」卡片会自动换成该科的记录 */
  showView('home');
}
/* 取某科的续答位置：优先用该科的练习序列，没有就按已答题重建一条 */
function getResumeFor(key){
  const lp = (S.lastBySubj || {})[key];
  if(lp && Array.isArray(lp.items) && lp.items.length && (lp.index||0) < lp.items.length) return lp;
  /* 兜底：该科有答题记录但没练习序列（搜索/错题散做进去的）→ 按已答题重建 */
  const u = userOf(key);
  /* [FIX] 题目 id 是 hash 字符串，以前 .map(x=>+x) 全变 NaN 被过滤掉，
     这条兜底恒返回 null（有记录也不给「继续」入口）。
     现在按题库原顺序取已答过的 id，用户能顺着继续。 */
  const b = book(key);
  const done = b.filter(q=>u.answers[q.i]).map(q=>q.i);
  if(!done.length){
    const ids = Object.keys(u.answers || {});
    if(!ids.length) return null;
    const its = ids.map(i=>({k:key, i}));
    if(!S.lastBySubj) S.lastBySubj = {};
    S.lastBySubj[key] = {key, mode:'sequence', items:its, index:0, rebuilt:true};
    return S.lastBySubj[key];
  }
  const items = done.map(i=>({k:key, i}));
  if(!S.lastBySubj) S.lastBySubj = {};
  S.lastBySubj[key] = {key, mode:'sequence', items, index:0, rebuilt:true};
  return S.lastBySubj[key];
}
function renderSubjectStrip(){
  const box = $('subj-strip'); box.replaceChildren();
  META.subjects.forEach(m=>{
    const u = userOf(m.key);
    const done = Object.keys(u.answers).length;
    const b = document.createElement('button');
    b.className = 'subj-chip' + (m.key===S.subj?' active':'');
    b.innerHTML = '<b>'+esc(m.name)+'</b><small>'+done+' / '+m.count+'</small>';
    b.onclick = ()=>switchSubject(m.key);
    box.appendChild(b);
  });
}

/* [防误触] 首页「继续」卡片 ✕ 的连点计数 */
let _rxN = 0, _rxT = null;
function _rxReset(){
  _rxN = 0; clearTimeout(_rxT); _rxT = null;
  try{
    const b = $('resume-x'); if(b){ b.textContent = '✕'; b.style.color = ''; }
    const m = document.getElementById('rx-mask'); if(m) m.remove();
  }catch(_){}
}
/* 主题化「再点 N 次」浮条：沿用 --card/--brand/--bad 变量，pointer-events:none 不挡点击 */
function _rxBox(n){
  const left = 3 - n;
  let m = document.getElementById('rx-mask');
  if(!m){
    m = document.createElement('div');
    m.id = 'rx-mask';
    /* 不拦截点击，否则第三次点不到 ✕ */
    m.style.cssText = 'position:fixed;left:50%;bottom:120px;transform:translateX(-50%);z-index:1001;'
      + 'pointer-events:none;width:calc(100% - 56px);max-width:320px;'
      + 'background:var(--card,#f3f8f5);color:var(--text,#1f2b23);'
      + 'border:1px solid var(--line,#c7d5cd);border-radius:14px;'
      + 'padding:13px 15px 12px;box-shadow:0 10px 30px rgba(10,17,29,.22);'
      + 'animation:fade .16s';
    const t = document.createElement('div');
    t.id = 'rx-t';
    t.style.cssText = 'font-size:14.5px;font-weight:700;margin-bottom:5px;color:var(--bad,#b0432f);text-align:center';
    const s = document.createElement('div');
    s.id = 'rx-s';
    s.style.cssText = 'font-size:12px;line-height:1.6;color:var(--sub,#50655c);margin-bottom:9px;text-align:center';
    const bar = document.createElement('div');
    bar.style.cssText = 'height:5px;border-radius:5px;background:var(--soft,#d2e3da);overflow:hidden';
    const fill = document.createElement('div');
    fill.id = 'rx-fill';
    fill.style.cssText = 'height:100%;width:0;border-radius:5px;background:var(--bad,#b0432f);transition:width .18s ease';
    bar.appendChild(fill);
    m.appendChild(t); m.appendChild(s); m.appendChild(bar);
    document.body.appendChild(m);
  }
  const t = document.getElementById('rx-t');
  const s = document.getElementById('rx-s');
  const f = document.getElementById('rx-fill');
  if(t) t.textContent = left === 1 ? '再点 1 次就清除' : '再点 ' + left + ' 次才清除';
  if(s) s.textContent = '防误触 · 连点 3 次才清掉「继续答题」的记录';
  if(f) f.style.width = (n / 3 * 100) + '%';
}
function renderHome(){
  renderSubjectStrip();
  const u = userOf(S.subj);
  const total = (subjMeta(S.subj)||{}).count || 0;
  const doneIds = Object.keys(u.answers);
  const done = doneIds.length;
  let right = 0;
  doneIds.forEach(id=>{ if(u.answers[id] && u.answers[id].ok) right++; });
  const wrongN = Object.keys(u.wrong).length;
  const favN = u.fav.length;

  $('home-count').textContent = total + ' 题';
  const progPct = Math.min(pct(done,total), 100);   // 封顶 100%，防止记录残留导致超 100
  $('st-prog').textContent = progPct+'%';
  $('st-bar').style.width = progPct+'%';
  $('st-acc').textContent = Math.min(pct(right,done),100)+'%';
  $('st-done').textContent = done+' / '+total;
  $('st-wf').textContent = wrongN+' / '+favN;

  // 今日速览
  if($('td-done')){
    const todayK = dayKey(), ts = todayStart();
    /* 今日口径改成「以作答记录为准」：
       S.log 只记当天点了几次，遇到老的「重做删记录」会虚高，
       和正确率的分子分母对不上（今日2题/只有1条记录 → 100%）。
       现在：分母用真实存在的今日作答记录，log 只在完全没有记录时兜底显示。 */
    let logDone = S.log[todayK] || 0, todayRight = 0, todayCnt = 0;
    META.subjects.forEach(m=>{
      const uu = S.user[m.key]; if(!uu || !uu.answers) return;
      Object.keys(uu.answers).forEach(id=>{
        const a = uu.answers[id];
        if(a && a.t && a.t >= ts){ todayCnt++; if(a.ok) todayRight++; }
      });
    });
    const todayDone = todayCnt;
    $('today-date').textContent = todayK.slice(5);
    $('td-done').textContent = todayDone || logDone;
    $('td-acc').textContent = todayCnt
      ? Math.min(pct(todayRight, todayCnt),100)+'%'
      : '—';
    /* 分母写出来，避免「只答了 1 题且答对」被误读成全库正确率 */
    const _lab = $('td-acc') && $('td-acc').nextElementSibling;
    if(_lab) _lab.textContent = todayCnt ? ('正确率 ' + todayRight + '/' + todayCnt) : '正确率';
    $('td-streak').textContent = streakDays();

    const goal = S.settings.dailyGoal||500;
    const goalBase = todayDone || logDone;
    const gpRaw = pct(goalBase, goal);           // 真实完成度，可能超 100
    const gp = Math.min(gpRaw, 100);             // 圆环与文字都封顶 100%
    $('td-goal').textContent = '目标 '+goal+' 题/天 · 已完成 '+goalBase+' 题'
      + (gpRaw > 100 ? '（超额 ' + (goalBase - goal) + ' 题）' : '');
    if($('tc-ring-pct')){
      $('tc-ring-pct').textContent = gp+'%';
      const C = 2*Math.PI*42;
      $('tc-ring-fg').style.strokeDasharray = C.toFixed(1);
      $('tc-ring-fg').style.strokeDashoffset = (C*(1-gp/100)).toFixed(1);
      $('tc-ring-fg').style.stroke = gpRaw>=100 ? 'var(--ok)' : 'var(--brand)';
    }
    const goalSet = $('td-goal-set');
    if(goalSet) goalSet.onclick = ()=>{
      sheet('每日目标',(card, mask)=>{
        [200,300,500,1000,2000].forEach(n=>{
          const b = document.createElement('button');
          b.className = 'subj-row' + (n===goal?' on':'');
          b.innerHTML = '<span>'+n+' 题 / 天</span><span class="ar">'+(n===goal?'✓':'›')+'</span>';
          b.onclick = ()=>{ S.settings.dailyGoal = n; save(); mask.remove(); renderHome(); toast('目标已设为 '+n+' 题/天'); };
          card.appendChild(b);
        });
      });
    };

    let weak = null;
    META.subjects.forEach(m=>{
      const uu = S.user[m.key]; if(!uu || !uu.answers) return;
      const ids = Object.keys(uu.answers);
      if(ids.length < 5) return;
      let r = 0; ids.forEach(id=>{ if(uu.answers[id] && uu.answers[id].ok) r++; });
      const rate = pct(r, ids.length);
      if(!weak || rate < weak.rate) weak = {name:m.name, key:m.key, rate, n:ids.length};
    });
    const weakEl = $('td-weak');
    if(weak && weak.rate < 80){
      weakEl.innerHTML = '最薄弱：<b>'+esc(weak.name)+'</b> 正确率 '+weak.rate+'%（已做 '+weak.n+' 题）<span class="weak-go">去攻克 ›</span>';
      weakEl.classList.add('tappable');
      weakEl.onclick = ()=>switchSubject(weak.key);
    }else if(weak){
      weakEl.innerHTML = '各科正确率都不错，继续保持！目前最低：<b>'+esc(weak.name)+'</b> '+weak.rate+'%';
      weakEl.classList.remove('tappable'); weakEl.onclick = null;
    }else{
      weakEl.innerHTML = '每个科目做满 5 题后，这里会提示你的薄弱科目';
      weakEl.classList.remove('tappable'); weakEl.onclick = null;
    }
  }

  // 继续上次
  const lp = getResumeFor(S.subj);
  const card = $('resume-card');
  try{ _rxReset(); }catch(_){}   /* 每次重渲染复位 ✕ 连点计数 */
  if(lp && lp.items && lp.items.length && (lp.index||0) < lp.items.length){
    card.style.display = 'flex';
    $('resume-t1').textContent = '继续「'+(lp.mode==='chapter' && lp.chap ? '章节练习 · '+lp.chap : MODE_NAME(lp.mode))+'」';
    $('resume-t2').textContent = subjName(lp.key)+' · 第 '+(lp.index+1)+' / '+lp.items.length+' 题';
    $('resume-go').onclick = ()=>resumePractice(lp);
    /* [防误触] ✕ 触控区放大到 40px：26px 在 560dpi 上约 1.3mm，手指点不中 */
    try{
      const xb = $('resume-x');
      if(xb){
        xb.style.width = '40px'; xb.style.height = '40px';
        xb.style.fontSize = '17px'; xb.style.marginLeft = '2px';
        xb.style.display = 'flex'; xb.style.alignItems = 'center'; xb.style.justifyContent = 'center';
      }
    }catch(_){}
    /* [防误触] 连点 3 次才清除；前两次出主题化浮条，2.5 秒不点自动收起 */
    $('resume-x').onclick = ()=>{
      _rxN++;
      clearTimeout(_rxT);
      if(_rxN < 3){
        _rxBox(_rxN);
        _rxT = setTimeout(_rxReset, 2500);
        return;
      }
      _rxReset();
      if(S.lastBySubj) delete S.lastBySubj[S.subj];
      S.lastPractice = null; save();
      card.style.display = 'none';
      toast('已清除本科目续答记录');
    };
  }else{
    card.style.display = 'none';
  }
}

const MODE_NAME = m=>({
  chapter:'章节练习', sequence:'顺序答题', search:'搜题答题', random:'随机答题', memorize:'背题模式', todo:'只做未做',
  wrong:'只做错题', favorite:'收藏夹', review:'逐题回顾', exam:'错题重刷'
}[m]||'练习');

function resumePractice(arg){
  /* [BUGFIX] 首页「继续」传进来的 lp 来自 lastBySubj，可能是 getResumeFor 的
     rebuilt 兜底对象（只有 {key,mode,items,index}），没有 chap/ro 等字段，
     这里统一按字段读，缺的给默认值，不要因为 undefined 把模式判断搞坏。 */
  const lp = arg || S.lastPractice;
  if(!lp || !lp.key || !Array.isArray(lp.items)) return;
  Promise.resolve(loadSubject(lp.key)).then(()=>{
    const items = lp.items.map(x=>{
      const q = getQ(x.k, x.i);
      return q ? {k:x.k, q} : null;
    }).filter(Boolean);
    if(!items.length){ toast('上次的题目找不到了'); return; }
    const maxIdx = items.length - 1;
    const idx = Math.max(0, Math.min(Number(lp.index) || 0, maxIdx));
    const isRedo = !!lp.redoWrong;
    S.practice = {
      key: lp.key, mode: lp.mode, items, index: idx,
      reveal: {}, order: {},
      review: (lp.mode==='wrong' || lp.mode==='review')
        ? Object.assign({}, lp.review || {}) : {},
      redone: isRedo ? Object.assign({}, lp.redone || {}) : undefined,
      redoWrong: isRedo,
      ro: lp.ro ? 1 : undefined,
      chap: lp.chap || ''
    };
    snapshotLast();
    save();
    showView('practice');
  }).catch(e=>toast(e.message));
}

/* ================= 搜索 ================= */
let searchTimer = null;
/* ================= 全局搜索 =================
   搜 题干 / 选项 / 解析 / 答案 / 题号 五个面。
   中文无空格也能搜：分词后若整词无命中，自动做 2-4 字滑动窗口的子串匹配。 */

/* 把题目拼成一个搜索用的字符串（带字段标签，方便分行高亮） */
function searchHaystack(q){
  /* 只有题干/选项/解析进全文索引。
     题号和答案不进来 —— 否则搜「B」会把半个题库拉出来。
     题号与答案走 runSearch 里的专用精确匹配。 */
  const parts = [];
  parts.push(q.q || '');
  (q.o || []).forEach(function(o){ if(o) parts.push(o); });
  if(q.e) parts.push(q.e);
  return parts.join('\n');
}

/* 题号专用匹配：支持「105」「第105题」「105题」「第 105 题」 */
function searchNumOf(kw){
  const t = String(kw || '').trim();
  let m = t.match(/^第?\s*(\d{1,5})\s*题?$/);
  if(m) return parseInt(m[1], 10);
  m = t.match(/^第\s*(\d{1,5})\s*题$/);
  if(m) return parseInt(m[1], 10);
  return 0;
}
/* 答案专用匹配：单个字母或字母组（A / AB / ABC） */
function searchAnsOf(kw){
  const t = String(kw || '').trim().toUpperCase().replace(/^答案/, '').trim();
  if(/^[A-D]{1,4}$/.test(t)) return t;
  return '';
}
/* 剥图片标记：只删标记本身，不吞正文。
   兼容 [[IMG:x]] 与 [img:x]，未闭合的也不留残渣。 */
function searchStrip(s){
  return String(s || '')
    .replace(/\[\[\s*IMG\s*:[^\]]*\]\]?/gi, ' ')
    .replace(/\[\s*img\s*:[^\]\n]{0,200}\]?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function runSearch(){
  const raw = $('inp-search').value;
  const kw = String(raw || '').trim();
  $('btn-clear').classList.toggle('on', !!kw);
  const box = $('search-results');
  const homeMain = $('home-main');
  if(!kw){ box.replaceChildren(); homeMain.classList.remove('hide'); S._searching = false; return; }

  homeMain.classList.add('hide');
  box.replaceChildren();
  const tip = document.createElement('div');
  tip.className = 'search-summary';
  tip.textContent = '搜索中…';
  box.appendChild(tip);

  const keys = S.searchScope === 'all' ? META.subjects.map(m => m.key) : [S.subj];
  try{
    for(const k of keys){ await loadSubject(k); }
  }catch(e){ tip.textContent = e.message; return; }

  /* ---- 分词 ----
     空格分隔的词 = 必须全部命中（AND）。
     中文无空格时整串当一个词，先精确子串匹配。 */
  const words = kw.toLowerCase().split(/\s+/).filter(Boolean);
  const lowerKw = kw.toLowerCase();
  const numQ = searchNumOf(kw);       /* 纯题号查询：只按题号精确命中 */
  const ansQ = searchAnsOf(kw);       /* 纯答案查询：只按答案精确命中 */

  const hits = [];
  keys.forEach(function(k){
    book(k).forEach(function(q){

      /* —— 专用通道一：题号 —— */
      if(numQ){
        if(q.n === numQ) hits.push({ k: k, q: q, why: 'num' });
        return;
      }
      /* —— 专用通道二：答案 —— */
      if(ansQ){
        if(String(q.a || '').toUpperCase() === ansQ) hits.push({ k: k, q: q, why: 'ans' });
        return;
      }

      const hay = searchStrip(searchHaystack(q)).toLowerCase();
      if(!hay) return;

      let ok = words.every(function(w){ return hay.indexOf(w) >= 0; });
      if(!ok && words.length > 1){
        ok = hay.indexOf(lowerKw.replace(/\s+/g, '')) >= 0;
      }
      if(ok) hits.push({ k: k, q: q });
    });
  });

  /* ---- 结果渲染 ---- */
  box.replaceChildren();
  const sum = document.createElement('div');
  sum.className = 'search-summary';
  sum.textContent = hits.length
    ? ('找到 ' + hits.length + ' 题' + (S.searchScope === 'all' ? ('（全部 ' + keys.length + ' 科）') : ('（' + subjName(S.subj) + '）')))
    : '没有匹配的题目，换个关键词试试';
  box.appendChild(sum);

  const LIMIT = 300;              /* 从 80 提到 300，长尾不再白丢 */
  let last = '', shown = 0;
  hits.forEach(function(h){
    if(shown >= LIMIT) return;
    const k = h.k, q = h.q;
    if(k !== last){
      last = k;
      const g = document.createElement('div');
      g.className = 'search-group';
      g.textContent = subjName(k) + ' · ' + hits.filter(function(x){ return x.k === k; }).length + ' 题';
      box.appendChild(g);
    }
    const btn = document.createElement('button');
    btn.className = 'search-result';

    /* 命中在选项/解析里时，把那一行也带出来，不然用户看不出为什么命中 */
    const stem = highlight(plain(q.q), words);
    let extra = '';
    const where = [];
    const optHit = (q.o || []).findIndex(function(o){
      const s = searchStrip(o).toLowerCase();
      return s && words.every(function(w){ return s.indexOf(w) >= 0; });
    });
    if(optHit >= 0) where.push('选项' + ARR[optHit]);
    const eStr = searchStrip(q.e).toLowerCase();
    if(q.e && words.every(function(w){ return eStr.indexOf(w) >= 0; })) where.push('解析');
    if(where.length){
      extra = '<div class="meta" style="color:var(--brand);opacity:.75">命中：' + where.join(' · ') + '</div>';
    }

    btn.innerHTML = stem +
      '<div class="meta">第 ' + q.n + ' 题 · 答案 ' + esc(q.a) + '</div>' + extra;
    btn.onclick = function(){
      const ids = hits.filter(function(x){ return x.k === k; }).map(function(x){ return x.q.i; });
      const at = ids.indexOf(q.i);
      openPractice(k, 'search', ids, at < 0 ? 0 : at);
    };
    box.appendChild(btn);
    shown++;
  });

  if(hits.length > shown){
    const more = document.createElement('div');
    more.className = 'search-summary';
    more.textContent = '仅显示前 ' + LIMIT + ' 条（共 ' + hits.length + ' 条），再加关键词缩小范围';
    box.appendChild(more);
  }
}

function highlight(text, words){
  let out = esc(text);
  words.forEach(w=>{
    if(!w) return;
    const re = new RegExp('('+w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','gi');
    out = out.replace(re, '<span class="kw">$1</span>');
  });
  return out;
}

/* ================= 练习 ================= */
/* [FIX] opts.redo = 本轮当作从头做（重做章节/重做错题）：
     直接在构造时写入 redoWrong，保证首次 renderPractice 就按「未答」渲染。
     以前靠 openPractice().then() 事后打标记，第一次渲染已经按全局 answers 置灰，
     用户点了重做看到的是所有选项都点不动 —— 就是反馈里说的「点重做没反应」。 */
async function openPractice(key, mode, ids, index, chapTitle, opts){
  if(S.exam && S.exam.running){ toast('考试进行中，先交卷'); return; }
  try{ if(window.__AUTOBAK) window.__AUTOBAK.snapshot('openPractice:'+mode); }catch(_){}
  try{ await loadSubject(key); }catch(e){ toast(e.message); return; }
  const items = ids.map(id=>{
    const q = getQ(key, id);
    return q ? {k:key, q} : null;
  }).filter(Boolean);
  if(!items.length){ toast('没有可练的题目'); return; }
  S.practice = {key, mode, items, index: Math.max(0, Math.min(index||0, items.length-1)), reveal:{}, order:{}, review:{}, chap: chapTitle || '', redoWrong: !!(opts && opts.redo), redone: (opts && opts.redo) ? {} : undefined};
  snapshotLast();
  save();
  showView('practice');
}
/* [NEW-2026-12-13] 把当前练习的「本轮状态」一并写进 lastPractice。
   以前只存 key/mode/items/index，重做章节或错题轮中途退出再「继续上次」，
   本轮记录（redone/review/redoWrong）全丢 → 已答的题又变未答、或反之。
   统一在 openPractice / nextQuestion / prevQuestion 用这一个函数落盘。 */
function snapshotLast(){
  const p = S.practice;
  if(!p){ S.lastPractice = null; return; }
  S.lastPractice = {
    key: p.key, mode: p.mode,
    items: p.items.map(x=>({k:x.k, i:x.q.i})),
    index: p.index, chap: p.chap || '',
    redoWrong: !!p.redoWrong,
    redone: p.redone ? Object.assign({}, p.redone) : undefined,
    review: p.review ? Object.assign({}, p.review) : undefined,
    ro: p.ro || undefined
  };
}

/* ================= 教材 PDF ================= */
/* window.QB_PDF 由 data/pdfmap.js 提供：{科目key: {章节标题: "科目目录/文件名.pdf"}} */
function pdfPathOf(key, chapTitle){
  const M = window.QB_PDF || {};
  const m = M[key];
  if(!m || !chapTitle) return '';
  return m[chapTitle] || '';
}
function pdfBridge(){
  try{ return window.AndroidPdf || null; }catch(_){ return null; }
}
function pdfReady(){
  const B = pdfBridge();
  if(B && typeof B.available === 'function'){
    try{ return !!B.available(); }catch(_){ return false; }
  }
  return false;
}
function openChapterPdf(key, chapTitle){
  const rel = pdfPathOf(key, chapTitle);
  if(!rel){ toast('本章暂无教材 PDF'); return; }
  if(!pdfBridge()){
    toast('当前环境不支持（请在 App 内打开）');
    return;
  }
  const url = 'reader.html?rel=' + encodeURIComponent(rel)
            + '&t=' + encodeURIComponent(chapTitle || '');
  location.href = url;
}

function openChapterSheet(key){
  const dirs = mergedCatalog(key);          /* 自带目录 + 自定义章节（尾部） */
  const list = book(key);
  const u = userOf(key);
  if(!dirs || !dirs.length){ toast('这科没有章节目录'); return; }

  /* —— 行构建 —— */
  const rows = [];
  dirs.forEach((d, di)=>{
    const ids=[];
    (d.sections||[]).forEach(s=>{
      for(let n=s.from;n<=s.to;n++){ const q=list[n-1]; if(q) ids.push(q.i); }
    });
    if(!ids.length) return;
    let done=0;
    ids.forEach(id=>{ const a=u.answers[id]; if(a && a.p) done++; });
    rows.push({d, di, ids, done, total:ids.length, finished:(done>=ids.length), row:null, refresh:null});
  });
  const byOrder = (a,b)=> a.finished===b.finished ? (a.di-b.di) : (a.finished?1:-1);
  rows.sort(byOrder);

  /* 当前正在练的章节名 */
  const curChap = (S.practice && S.practice.mode==='chapter' && S.practice.key===key && S.practice.chap)
    || (S.lastPractice && S.lastPractice.mode==='chapter' && S.lastPractice.key===key && S.lastPractice.chap) || '';

  sheet('章节练习 · '+subjName(key), (card, mask)=>{

    /* =====① 工具栏：搜索 + 添加章节 ===== */
    const bar = document.createElement('div');
    bar.className = 'chap-bar';

    const sw = document.createElement('div');
    sw.className = 'chap-search';
    const ic = document.createElement('span');
    ic.className = 'cs-ic'; ic.textContent = '🔍';
    const si = document.createElement('input');
    si.type = 'search';
    si.className = 'cs-input';
    si.placeholder = '搜索章节名…';
    si.autocomplete = 'off';
    si.autocorrect = 'off';
    si.autocapitalize = 'off';
    si.spellcheck = false;
    /* 不用 name / id：避免浏览器表单恢复与 WebView 状态缓存把上次搜的词填回来 */
    si.setAttribute('name', '');   /* 空 name：浏览器不会把它当表单字段恢复 */
    /* 搜索词持久化：每科目一份，退出弹层再进来自动回填 */
    if(!S.chapSearch || typeof S.chapSearch!=='object') S.chapSearch = {};
    si.value = S.chapSearch[key] || '';
    const sc = document.createElement('button');
    sc.className = 'cs-clear';
    sc.textContent = '✕';
    sc.title = '清空搜索';
    sw.appendChild(ic); sw.appendChild(si); sw.appendChild(sc);

    const addBtn = document.createElement('button');
    addBtn.className = 'chap-add';
    addBtn.innerHTML = '＋ 添加章节';
    addBtn.title = '按题号区间新建一个章节';

    bar.appendChild(sw); bar.appendChild(addBtn);
    card.appendChild(bar);

    /* 搜索结果提示 */
    const hit = document.createElement('div');
    hit.className = 'chap-hit';
    hit.style.display = 'none';
    card.appendChild(hit);

    const head = document.createElement('div');
    head.className = 'chap-sum';
    head.style.cssText = 'font-size:12px;color:var(--sub);margin:0 2px 10px;line-height:1.5';
    const cnt = ()=> rows.filter(x=>x.finished).length;
    const updHead = ()=>{ head.textContent = '未刷完 '+(rows.length-cnt())+' 节 在上 · 已刷完 '+cnt()+' 节 在下'; };
    updHead();
    card.appendChild(head);

    /* 空态提示 */
    const empty = document.createElement('div');
    empty.className = 'chap-empty';
    empty.textContent = '没找到匹配的章节';
    empty.style.display = 'none';
    card.appendChild(empty);

    function resort(){
      rows.sort(byOrder);
      rows.forEach(r=>{ if(r.row) card.appendChild(r.row); });
      updHead();
      applyFilter();
    }

    /* =====② 搜索过滤 ===== */
    let kw = S.chapSearch[key] || '';
    function applyFilter(){
      const k = kw.trim().toLowerCase();
      sw.classList.toggle('has-kw', !!k);
      let shown = 0, total = 0;
      rows.forEach(r=>{
        if(!r.row) return;
        total++;
        const t = String(r.d.title||'').toLowerCase();
        const ok = !k || t.indexOf(k) >= 0;
        r.row.style.display = ok ? '' : 'none';
        if(ok) shown++;
      });
      if(k){
        hit.style.display = '';
        hit.textContent = '搜索「'+kw.trim()+'」：命中 '+shown+' / '+total+' 章';
      }else{
        hit.style.display = 'none';
      }
      empty.style.display = (k && shown===0) ? '' : 'none';
      head.style.display = (k) ? 'none' : '';
    }
    let siTimer = null;
    si.oninput = ()=>{
      clearTimeout(siTimer);
      siTimer = setTimeout(()=>{
        kw = si.value || '';
        S.chapSearch[key] = kw;          /* 边打边存，退出弹层也不丢 */
        save();
        applyFilter();
      }, 120);
    };
    /* 失焦再存一次，防止防抖没跑完就关弹层 */
    si.onblur = ()=>{ kw = si.value || ''; S.chapSearch[key] = kw; save(); };
    sc.onclick = ()=>{ si.value = ''; kw = ''; S.chapSearch[key] = ''; save(); applyFilter(); si.focus(); };

    /* =====③ 逐行构建（保持原逻辑，只改标题源 + 自定义章节加删除按钮） ===== */
    rows.forEach(r=>{
      const d = r.d, di = r.di, ids = r.ids;
      const row=document.createElement('div');
      row.className='chap-row';
      const b=document.createElement('button');
      b.className='subj-row';
      const acts=document.createElement('div');
      acts.className='chap-acts';
      const sp=document.createElement('div');
      sp.className='sp';
      const pdf=document.createElement('button');
      pdf.className='chap-pdf';
      pdf.textContent='📖 教材';
      pdf.title='打开本章教材 PDF';
      const redo=document.createElement('button');
      redo.className='chap-redo';
      redo.textContent='↻ 重做';
      redo.title='本章重新做一轮（不清空记录）';
      const blk=document.createElement('button');
      blk.className='chap-block';
      const wr=document.createElement('button');
      wr.className='chap-wrong';

      function refreshRow(){
        let done=0, right=0;
        ids.forEach(id=>{
          const a=u.answers[id];
          if(a && a.p){ done++; if(a.ok) right++; }
        });
        const blocked = isBlockedChapter(key, di);
        const rate = done ? Math.round(right/done*100) : 0;
        const fin = done >= ids.length;
        const cur = !!curChap && d.title === curChap;
        r.done = done;
        const hasPdf = !!pdfPathOf(key, d.title);
        pdf.style.display = hasPdf ? '' : 'none';
        row.classList.toggle('blocked', blocked);
        row.classList.toggle('chap-finished', fin);
        row.classList.toggle('cur', cur);
        b.innerHTML='<span class="ct">'+(blocked?'🚫 ':(fin?'✔ ':(cur?'▶ ':'○ ')))+esc(d.title)+'<span class="sub">'+ids.length+' 题 · 已做 '+done+' · 正确率 '+rate+'%</span></span>'+
          '<span class="ar">'+(blocked?'已屏蔽':(fin?'已刷完':(cur?'进行中':(done?'继续':'未做'))))+' ›</span>';
        blk.classList.toggle('on', blocked);
        blk.textContent = blocked?'✓ 已屏蔽':'🚫 屏蔽';
        blk.title = blocked?'取消屏蔽':'屏蔽本章';

        let wnum = 0;
        ids.forEach(id=>{ if(u.wrong[id]) wnum++; });
        r.wnum = wnum;
        wr.classList.toggle('none', wnum === 0);
        wr.innerHTML = '✘ 错题回顾' + (wnum ? '<span class="n">'+wnum+'</span>' : '');
        wr.title = wnum ? ('回顾本章 '+wnum+' 道错题') : '本章暂无错题';

        if(fin !== r.finished){ r.finished = fin; setTimeout(resort, 0); }
      }
      function tap(el){ el.classList.remove('tap'); void el.offsetWidth; el.classList.add('tap'); setTimeout(()=>el.classList.remove('tap'), 260); }

      b.onclick=()=>{ if(isBlockedChapter(key, di)){ toast('本章已屏蔽，先取消屏蔽再练'); return; } mask.remove(); openPractice(key,'chapter',ids,0,d.title); };
      pdf.onclick=()=>{ tap(pdf); openChapterPdf(key, d.title); };
      blk.onclick=()=>{
        const arr = S.blocked[key] || (S.blocked[key]=[]);
        const at = arr.indexOf(di);
        const nowBlocked = at<0;
        if(at>=0) arr.splice(at,1); else arr.push(di);
        save();
        refreshRow(); tap(blk);
        toast(nowBlocked?('已屏蔽「'+d.title+'」，考试不再抽本章'):'已取消屏蔽');
      };
      redo.onclick=()=>{
        tap(redo);
        const pr = openPractice(key, 'chapter', ids, 0, d.title, {redo:true});
        Promise.resolve(pr).then(()=>{
          const np = S.practice;
          if(!np || np.mode!=='chapter' || np.key!==key || np.chap!==d.title) return;
          np.redoWrong = true;
          np.redone = {};
          snapshotLast();
          save();
          renderPractice();
        });
        mask.remove();
        toast('本章 '+ids.length+' 题，从头做一遍（统计不清零）');
      };
      wr.onclick=()=>{
        if(isBlockedChapter(key, di)){ toast('本章已屏蔽，先取消屏蔽'); return; }
        const wids = ids.filter(id=>u.wrong[id])
          .sort((a,b)=>((u.wrong[b].c||0)-(u.wrong[a].c||0)) || (a-b));
        if(!wids.length){
          const anyDone = ids.some(id=>u.answers[id]);
          toast(anyDone ? '本章错题都清掉了' : '本章还没做过题');
          return;
        }
        tap(wr); mask.remove();
        openPractice(key, 'review', wids, 0, d.title + ' · 错题回顾');
      };

      r.row = row; r.refresh = refreshRow;
      refreshRow();
      row.appendChild(b);
      acts.appendChild(sp);
      /* 自定义章节：额外一个删除按钮 */
      if(d._custom){
        const del = document.createElement('button');
        del.className = 'chap-del';
        del.textContent = '🗑 删除';
        del.title = '删除这个自定义章节';
        del.onclick = (e)=>{
          e.stopPropagation();
          if(!delCustomChapter(key, d._title, d._from, d._to)){ toast('没找到该章节'); return; }
          save();
          /* 从 rows 里拔掉并移除 DOM，重算头部 */
          const i = rows.indexOf(r);
          if(i >= 0) rows.splice(i, 1);
          row.remove();
          updHead(); applyFilter();
          toast('已删除自定义章节「'+d._title+'」');
        };
        acts.appendChild(del);
      }
      acts.appendChild(pdf);
      acts.appendChild(wr);
      acts.appendChild(redo);
      acts.appendChild(blk);
      row.appendChild(acts);
      card.appendChild(row);
    });

    /* =====④ 添加章节弹层 ===== */
    addBtn.onclick = ()=>{
      const total = book(key).length;
      sheet('添加章节', (c2, m2)=>{
        const tip = document.createElement('div');
        tip.style.cssText = 'font-size:12px;color:var(--sub);margin:0 2px 12px;line-height:1.6';
        tip.textContent = '按题号区间新建一章。题库共 ' + total + ' 题，序号 1 ~ ' + total + '。';
        c2.appendChild(tip);

        const tWrap = document.createElement('div');
        tWrap.className = 'form-row';
        const tLab = document.createElement('label');
        tLab.className = 'form-lab';
        tLab.textContent = '章节名';
        const tIn = document.createElement('input');
        tIn.type = 'text';
        tIn.className = 'form-input';
        tIn.placeholder = '例如：第一章 航海雷达';
        tWrap.appendChild(tLab); tWrap.appendChild(tIn);
        c2.appendChild(tWrap);

        const fWrap = document.createElement('div');
        fWrap.className = 'form-row';
        const fLab = document.createElement('label');
        fLab.className = 'form-lab';
        fLab.textContent = '起止题号';
        const fIn = document.createElement('input');
        fIn.type = 'number';
        fIn.className = 'form-input form-num';
        fIn.placeholder = '从';
        fIn.min = '1'; fIn.max = String(total);
        const dash = document.createElement('span');
        dash.textContent = '—';
        dash.style.cssText = 'color:var(--sub);padding:0 4px';
        const t2In = document.createElement('input');
        t2In.type = 'number';
        t2In.className = 'form-input form-num';
        t2In.placeholder = '到';
        t2In.min = '1'; t2In.max = String(total);
        fWrap.appendChild(fLab); fWrap.appendChild(fIn); fWrap.appendChild(dash); fWrap.appendChild(t2In);
        c2.appendChild(fWrap);

        const err = document.createElement('div');
        err.className = 'form-err';
        err.style.display = 'none';
        c2.appendChild(err);

        const ok = document.createElement('button');
        ok.className = 'btn btn-primary';
        ok.style.marginTop = '10px';
        ok.textContent = '添加';
        ok.onclick = ()=>{
          const ti = tIn.value.trim();
          const f = parseInt(fIn.value, 10);
          const t = parseInt(t2In.value, 10);
          const fail = (msg)=>{ err.textContent = msg; err.style.display = ''; return; };
          if(!ti){ return fail('章节名不能为空'); }
          if(!(f>0) || !(t>0)){ return fail('题号必须是正整数'); }
          if(t < f){ return fail('结束题号不能小于起始题号'); }
          if(t > total){ return fail('结束题号超出题库范围（共 '+total+' 题）'); }
          /* 同一标题 + 同一区间 → 拒重复 */
          const exist = customChapOf(key).some(c=>c.title===ti && c.from===f && c.to===t);
          if(exist){ return fail('已经有一个同名同区间的章节了'); }
          addCustomChapter(key, ti, f, t);
          save();
          m2.remove(); mask.remove();
          toast('已添加章节「'+ti+'」· '+f+'~'+t+' 题');
          openChapterSheet(key);
        };
        c2.appendChild(ok);
        setTimeout(()=>tIn.focus(), 120);
      });
    };

    /* 初始态：回填上次搜索词并应用过滤（点出去再点回来记录还在） */
    si.value = S.chapSearch[key] || '';
    kw = si.value;
    applyFilter();
  });
}

async function startMode(mode){
  const key = S.subj;
  try{ await loadSubject(key); }catch(e){ toast(e.message); return; }
  const all = book(key);
  const u = userOf(key);
  let ids;
  if(mode==='sequence' || mode==='memorize') ids = all.map(q=>q.i);
  else if(mode==='random') ids = shuffle(all.map(q=>q.i));
  else if(mode==='chapter'){ openChapterSheet(key); return; }
  else if(mode==='todo') ids = all.filter(q=>!u.answers[q.i]).map(q=>q.i);
  else if(mode==='wrong') ids = Object.keys(u.wrong).filter(id=>getQ(key,id))
      .sort((a,b)=>((u.wrong[b].c||0)-(u.wrong[a].c||0)));   // 错得多的优先练
  else if(mode==='favorite') ids = u.fav.filter(id=>getQ(key,id));
  else ids = all.map(q=>q.i);

  if(!ids.length){
    toast(mode==='todo'?'这科已经全做完了！':(mode==='wrong'?'还没有错题':(mode==='favorite'?'还没有收藏':'题库为空')));
    return;
  }
  openPractice(key, mode, ids, 0);
}

function curItem(){
  const p = S.practice;
  return p ? p.items[p.index] : null;
}
function pickedOf(item){
  const p = S.practice;
  if(!p) return '';
  /* review = 考试回顾 / 章节错题回顾；wrong = 只做错题模式。
     这两种「重做类」模式必须用本轮自己的选择记录，
     否则会读到上一轮的历史作答 → 选项被判定成已答、点不动。 */
  /* [FIX-2026-12-13] p.redoWrong 也必须走「本轮自己的记录」：
     章节「重做」把整轮标成 redoWrong 后，若仍读全局 answers，
     每题都判定成「已答」→ 选项全部置灰不可点 → 看起来就是「点重做没反应」。 */
  if(p.mode==='review' || p.mode==='wrong'){
    const rv = p.review || (p.review={});
    return rv[item.k+'|'+item.q.i] || '';
  }
  /* 本章重做：本轮作答单独记在 p.redone，历史记录一律不参与渲染 */
  if(p.redoWrong){
    const rr = p.redone || (p.redone={});
    return rr[item.k+'|'+item.q.i] || '';
  }
  /* 单题重做已下线：redoOne 分支保留只为兼容老存档里残留的字段 */
  if(p.redoOne && p.redoOne[item.q.i]) return '';
  return (userOf(item.k).answers[item.q.i]||{}).p || '';
}
/* [NEW-2026-12-13] 本轮作答记录（含对错），供统计条 / 题板 / 选项渲染统一取用 */
function ansRecOf(item){
  const p = S.practice;
  if(!p || !item) return null;
  const k = item.k, id = item.q.i;
  if(p.mode==='review' || p.mode==='wrong'){
    const s = (p.review || {})[k+'|'+id];
    return s ? {p:s, ok:s===item.q.a} : null;
  }
  if(p.redoWrong){
    const s = (p.redone || {})[k+'|'+id];
    return s ? {p:s, ok:s===item.q.a} : null;
  }
  if(p.redoOne && p.redoOne[id]) return null;
  const a = userOf(k).answers[id];
  return (a && a.p) ? a : null;
}
function optionOrder(item){
  const p = S.practice;
  const id = item.q.i;
  if(!S.settings.shuffleOpt) return ARR.slice();
  if(!p.order[id]) p.order[id] = shuffle(ARR);
  return p.order[id];
}


/* ================= 关联题（一组图 + 多个小题） ================= */
let GROUPS = {};

function buildGroups(key){
  const map = {};
  book(key).forEach(q=>{
    if(!q.g) return;
    (map[q.g] = map[q.g] || []).push(q);
  });
  const out = {};
  Object.keys(map).forEach(gid=>{
    const arr = map[gid].slice().sort((a,b)=>(a.gi||0)-(b.gi||0));
    if(arr.length < 2) return;
    const imgs = [];
    const stem = arr[0].q || '';
    const re = /\[\[IMG:([^\]]+)\]\]/g; let m;
    while((m = re.exec(stem))) if(imgs.indexOf(m[1]) < 0) imgs.push(m[1]);
    const ids = arr.map(x=>x.i);
    const firstN = Math.min.apply(null, arr.map(x=>x.n||999999));
    arr.forEach((q,i)=>{
      out[q.i] = {gid:gid, idx:i+1, total:arr.length, ids:ids, imgs:imgs, firstN:firstN};
    });
  });
  GROUPS[key] = out;
  return out;
}

function groupOf(key, qi){
  if(!GROUPS[key]) buildGroups(key);
  return GROUPS[key][qi] || null;
}
function richWithFig(t, imgs){
  if(!t) return '';
  return esc(t).replace(/\[img:([^\]]+)\]/g, (m, name)=>{
    const i = imgs ? imgs.indexOf(name) : -1;
    if(i < 0) return '';
    return '<span class="figref">图' + (i+1) + '</span>';
  });
}
/* ===== 答题栏抽屉：顶边抓手上下拖，调答题栏占屏比例；图栏留在上面照着看 ===== */
const ANS_H_KEY = '__ansSheetH';
function initAnsSheet(){
  const sheet = $('ans-sheet'), grip = $('ans-grip');
  if(!sheet || !grip || sheet.__bound) return;
  sheet.__bound = true;
  const root = document.documentElement;
  const vh = ()=> (window.innerHeight || document.documentElement.clientHeight || 800);
  const clamp = v=> Math.min(0.92, Math.max(0.22, v));
  const on = ()=> document.body.classList.contains('prac-fig');
  let ratio = 0.56;
  try{
    const s = parseFloat(localStorage.getItem(ANS_H_KEY));
    if(isFinite(s) && s > 0.1) ratio = clamp(s);
  }catch(_){}
  const apply = r=>{
    ratio = clamp(r);
    const h = (ratio*100).toFixed(2)+'vh';
    root.style.setProperty('--ans-h', h);
    /* CSS 变量万一没被解析，直接写行内高度兜底 */
    sheet.style.height = on() ? h : '';
  };
  apply(ratio);
  const save = ()=>{ try{ localStorage.setItem(ANS_H_KEY, ratio.toFixed(3)); }catch(_){} };

  let sy = 0, sh = 0, drag = false;
  const start = y=>{
    if(!on()) return false;
    drag = true; sy = y;
    sh = sheet.getBoundingClientRect().height || vh()*ratio;
    sheet.classList.add('ans-drag');
    return true;
  };
  const moveTo = y=>{
    if(!drag) return;
    apply((sh - (y - sy)) / vh());   /* 抓手在答题栏顶边：往上推 = 答题栏变高 */
  };
  const end = ()=>{
    if(!drag) return;
    drag = false; sheet.classList.remove('ans-drag'); save();
  };

  if(window.PointerEvent){
    grip.addEventListener('pointerdown', e=>{
      if(!start(e.clientY)) return;
      try{ grip.setPointerCapture(e.pointerId); }catch(_){}
      e.preventDefault();
    });
    /* 手指滑出抓手也要跟手：move/up 挂 window */
    window.addEventListener('pointermove', e=>{
      if(!drag) return;
      moveTo(e.clientY); e.preventDefault();
    }, { passive:false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }else{
    grip.addEventListener('touchstart', e=>{
      const t = e.touches[0];
      if(t && start(t.clientY)) e.preventDefault();
    }, { passive:false });
    window.addEventListener('touchmove', e=>{
      if(!drag) return;
      const t = e.touches[0];
      if(t){ moveTo(t.clientY); e.preventDefault(); }
    }, { passive:false });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    grip.addEventListener('mousedown', e=>{ if(start(e.clientY)) e.preventDefault(); });
    window.addEventListener('mousemove', e=>{ if(drag) moveTo(e.clientY); });
    window.addEventListener('mouseup', end);
  }
  /* 抓手不吃上层滑动切题手势 */
  ['touchstart','touchmove','touchend'].forEach(t=>{
    grip.addEventListener(t, e=>e.stopPropagation(), { passive:true });
  });
  /* 双击抓手复位 56% */
  let lastTap = 0;
  grip.addEventListener('touchend', ()=>{
    const t = Date.now();
    if(t - lastTap < 320 && !drag){ apply(0.56); save(); if(window.toast) toast('答题栏已复位'); }
    lastTap = t;
  });
  window.addEventListener('resize', ()=>{ apply(ratio); });
}
if(document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', initAnsSheet);
}else{
  setTimeout(initAnsSheet, 0);
}

function renderGroupUI(item, q, grp){
  const fig = $('p-fig');
  if(fig){
    fig.replaceChildren();
    if(grp && grp.imgs && grp.imgs.length){
      grp.imgs.forEach((name, i)=>{
        const f = document.createElement('figure');
        const im = document.createElement('img');
        im.src = 'images/' + name;
        im.alt = ''; im.loading = 'lazy'; im.style.cursor = 'zoom-in';
        // 放大由全局 click 监听处理，无需单独绑定
        const tg = document.createElement('span');
        tg.className = 'tag'; tg.textContent = '图' + (i+1);
        f.appendChild(im); f.appendChild(tg);
        fig.appendChild(f);
      });
    }
  }
  /* 有组图 → 答题栏切成底部抽屉（图栏在上照着看）；没图就恢复普通文档流 */
  document.body.classList.toggle('prac-fig', !!(fig && fig.querySelector('figure')));
  const dots = $('p-dots');
  if(dots){
    dots.replaceChildren();
    if(grp){
      const u = userOf(item.k);
      /* [BUGFIX] 组题小题点以前读全局 answers，重做轮会把历史对错涂上去，
     与本轮实际作答不符。改用 ansRecOf 统一口径（题取不到时才回落全局）。 */
      grp.ids.forEach((id, i)=>{
        const b = document.createElement('button');
        const q2 = getQ(item.k, id);
        const a = q2 ? ansRecOf({k:item.k, q:q2}) : (u.answers[id] || null);
        let cls = '';
        if(a) cls += a.ok ? ' ok' : ' bad';
        if((i+1) === grp.idx) cls += ' cur';
        b.className = cls.trim();
        b.textContent = i + 1;
        b.onclick = ()=>{
          const p2 = S.practice; if(!p2) return;
          const pos = p2.items.findIndex(x=>x.q.i === id);
          if(pos < 0){ toast('这组小题不在本次练习里'); return; }
          p2.index = pos; save(); renderPractice(); window.scrollTo(0,0);
        };
        dots.appendChild(b);
      });
    }
  }
}

function renderPractice(){
  const p = S.practice;
  if(!p){ showView('home'); return; }
  const item = curItem();
  if(!item){ showView('home'); return; }
  const q = item.q, u = userOf(item.k);

  $('prac-progress').textContent = (p.index+1)+' / '+p.items.length;
  $('prac-subject').textContent = subjName(item.k);
  /* 章节练习：顶栏下方常驻「当前章节」条，随时知道自己在哪一章 */
  const _chapBar = $('prac-chap');
  if(_chapBar){
    const _isChap = p.mode==='chapter' && !!p.chap;
    _chapBar.style.display = _isChap ? 'flex' : 'none';
    if(_isChap){
      const _cn = $('prac-chap-name');
      if(_cn){ _cn.textContent = p.chap; _cn.title = p.chap; }
      const _cno = $('prac-chap-no');
      if(_cno) _cno.textContent = '本章第 '+(p.index+1)+' / '+p.items.length+' 题';
    }
  }
  $('mode-toggle').textContent = p.mode==='memorize' ? '背题' : (p.mode==='review' ? (p.ro?'回顾':'错题练习') : '答题');
  $('mode-toggle').classList.toggle('mem', p.mode==='memorize');
  const _fill = $('p-fill');
  if(_fill) _fill.style.width = (p.items.length? ((p.index+1)/p.items.length*100):0).toFixed(1)+'%';
  let _rc = 0, _bc = 0;
  /* [FIX-2026-12-13] 统计跟着本轮口径走（重做轮读 p.redone，错题轮读 p.review），
     不然重做章节时头部数字还是上一轮的历史结果。 */
  p.items.forEach(it=>{ const a = ansRecOf(it); if(a){ a.ok ? _rc++ : _bc++; } });
  const _right = $('p-right');
  if(_right){
    /* 本轮正确率放在这里一次算完，别再让 patch.js 用 MutationObserver 事后补
       —— 两边各写一次会导致数字闪动 */
    const _tot = _rc + _bc;
    const _acc = _tot ? Math.round(_rc / _tot * 100) : 0;
    _right.textContent = '答对 ' + _rc + ' · 答错 ' + _bc + (_tot ? (' · 正确率 ' + _acc + '%') : '');
  }

  const grp = groupOf(item.k, q.i);
  $('q-no').textContent = grp ? ('关联题 '+grp.idx+'/'+grp.total) : ('第 '+q.n+' 题');
  renderGroupUI(item, q, grp);
  const badges = [];
  if(u.notes[q.i]) badges.push('<span class="badge">已有笔记</span>');
  if(u.fav.includes(q.i)) badges.push('<span class="badge">⭐ 收藏</span>');
  const wc = (u.wrong[q.i]||{}).c || 0;
  if(wc>1) badges.push('<span class="badge bad">错 '+wc+' 次</span>');
  $('q-badges').innerHTML = badges.join('');

  if(grp && q.sm){
    // 关联题：组图已在图区显示，题干只放小题问句
    const stemTxt = (q.q||'').replace(/\[\[IMG:[^\]]+\]\]/g,'').trim();
    $('prac-question').innerHTML =
      (stemTxt ? '<span class="gstem">'+esc(stemTxt)+'</span>' : '') +
      '<b>第 '+grp.idx+' 小题：</b>' + rich(q.sm);
  } else {
    $('prac-question').innerHTML = grp ? richWithFig(q.q, grp.imgs) : rich(q.q);
  }

  const picked = pickedOf(item);
  const memorize = p.mode==='memorize';
  const review = p.mode==='review';
  const answered = !!picked;
  const isRight = answered && picked===q.a;
  const order = optionOrder(item);

  const box = $('prac-options'); box.replaceChildren();
  order.forEach(letter=>{
    const idx = ARR.indexOf(letter);
    const btn = document.createElement('button');
    btn.className = 'option';
    let cls = '';
    if(memorize){
      if(letter===q.a) cls = ' correct';
    }else if(answered){
      if(letter===q.a) cls = ' correct';
      else if(letter===picked) cls = ' wrong';
      else cls = ' dim';
    }
    btn.className = 'option'+cls;
    btn.innerHTML = '<span class="letter">'+letter+'</span><span class="content">'+
      (rich(q.o[idx]||'') || '<span style="opacity:.5">—</span>')+'</span>';
    if(!answered && !memorize && !(review && p.ro)){
      btn.onclick = ()=>choose(letter);
    }
    box.appendChild(btn);
  });

  // 反馈区
  const fb = $('prac-feedback');
  /* 解析默认收起，只有点「解析」才展开；背题模式默认展开。
     判定统一走 analysisShown，避免切换与渲染两套口径。 */
  const showE = analysisShown(p, item);
  fb.className = 'answer-feedback';
  let head = '';
  if(memorize){
    head = '<div style="color:var(--brand)">正确答案 '+q.a+'（背题模式，不看选项直接记）</div>';
  }else if(review && !p.ro){
    head = '<div class="'+(isRight?'ok':'bad')+'">'+(answered
      ? (isRight ? '✔ 答对了' : '✘ 答案不对，正确答案 '+q.a+'（你选了 '+picked+'）')
      : '— 章节错题回顾')+'</div>';
  }else if(review){
    head = '<div class="'+(isRight?'ok':'bad')+'">'+(answered?(isRight?'✔ 你答对了':'✘ 你选了 '+picked+'，正确答案 '+q.a):'— 未作答，正确答案 '+q.a)+'</div>';
  }else if(answered){
    const _wc = (u.wrong[q.i]||{}).c||0;
    head = '<div class="'+(isRight?'ok':'bad')+'">'+(isRight?'✔ 回答正确':'✘ 回答错误，正确答案是 '+q.a+'（你选了 '+picked+'）'+(_wc>1?' · 这题已错 '+_wc+' 次':''))+'</div>';
  }
  /* 显隐完全交给 analysisShown：解析区存在 = 展开，不存在 = 收起。
     以前 showE 为真却渲染空内容时，按钮亮着画面不动，第一下点击看起来「没反应」。 */
  fb.innerHTML = head + (showE
    ? '<div class="e">'+(q.e ? rich(q.e) : '<span style="color:var(--text2)">这道题原题库为「视频讲解题」，没有文字解析。</span>')+
      '</div>'
    : '');
  fb.classList.toggle('ok', !!head && isRight && !memorize);
  fb.classList.toggle('bad', !!head && answered && !isRight && !memorize);

  $('btn-prev').disabled = p.index===0;
  const last = p.index===p.items.length-1;
  $('btn-next').textContent = last ? '完成本轮' : '下一题';
  $('btn-analysis').classList.toggle('on', !!showE);
  const _isFav = u.fav.includes(q.i);
  $('btn-fav').classList.toggle('on', _isFav);
  const _favSpan = $('btn-fav').querySelector('span');
  if(_favSpan) _favSpan.textContent = _isFav ? '已藏' : '收藏';
  /* [2026-12-13] 单题「重做」按钮已从工具条（index.html）整体移除，
     这里不再取 #btn-redo、也不再算 canRedo，省掉每渲染一次的两次 DOM 查询。 */
  /* 答题页工具条：按钮按当前可用性动态隐藏，避免一排灰死的图标 */
  const _hasNote = !!u.notes[q.i];
  const _bn = $('btn-note');
  if(_bn) _bn.classList.toggle('on', _hasNote);
  const _bnS = _bn && _bn.querySelector('span');
  if(_bnS) _bnS.textContent = _hasNote ? '有笔记' : '笔记';
  $('btn-speak').classList.toggle('on', ttsMode==='q');
  $('btn-speak-a').classList.toggle('on', ttsMode==='a');
  /* 题目讨论：每次渲染完题目就刷新评论块 */
  try{ if(window.QB_COMMENTS_UI) window.QB_COMMENTS_UI.render(); }catch(e){}
}

function choose(letter){
  const p = S.practice; if(!p) return;
  const item = curItem(); if(!item) return;
  if(p.mode==='memorize') return;
  const q = item.q, k = item.k, u = userOf(k);
  /* 考试交卷回顾：只读，不许改 */
  if(p.mode==='review' && p.ro) return;
  /* 错题练习模式：可以重新作答，且直接改写全局记录 —— 答对就出错题本，答错累加次数 */
  const isWrongDrill = p.mode==='review' && !p.ro;
  if(isWrongDrill){
    const rv = p.review || (p.review={});
    const kk = k+'|'+q.i;
    if(rv[kk]) return;                     /* 本题已答，等「下一题」 */
    rv[kk] = letter;
    /* 章节错题回顾 = 纯练习：答对答错都不动错题本，也不写全局作答记录
       —— 错题本只由正常答题流程维护，这里只做查漏补缺 */
    save();
    renderPractice();
    return;
  }
  /* 「只做错题」模式：本轮的选择另记在 p.review，
     同时把最新一次结果写回全局 answers —— 选项可点、统计也跟着更新。 */
  if(p.mode==='wrong'){
    const rv = p.review || (p.review={});
    const kk = k+'|'+q.i;
    if(rv[kk]) return;
    rv[kk] = letter;
  }
  /* [FIX-2026-12-13] 章节重做：本轮作答另记一份到 p.redone，
     渲染/判定都读它，全局 answers 只做覆盖写入，不再挡住作答。 */
  if(p.redoWrong){
    const rr = p.redone || (p.redone={});
    const kk2 = k+'|'+q.i;
    if(rr[kk2]) return;          /* 本题本轮已答，等「下一题」 */
    rr[kk2] = letter;
  }
  /* [说明] 重做轮（redoWrong）刻意不动错题本：
     错题本只由正常答题与错题练习维护，章节重做只是重排一轮练习。
     所以这里保持原语义 —— 只有非重做轮与错题练习才允许「答对移出」。 */
  const _canDropWrong = !!(S.settings.autoRemove
    && (p.mode==='wrong' || !p.redoWrong));
  /* [FIX] 「只做错题」模式也必须能重新作答：
     错题本里的题在 answers 里已经有一条（错的）记录，
     以前这里会被 p.redoWrong 挡住 → 点选项没反应。
     现在除了一键重做（redoWrong）之外，mode==='wrong' 也允许覆盖。 */
  const _canRedo = !!(p.redoWrong || p.mode==='wrong' || (p.redoOne && p.redoOne[q.i]));
  if(u.answers[q.i] && u.answers[q.i].p && !_canRedo) return;
  /* 新答一题先清掉上一题的解析折叠状态，答错时按默认规则自动展开 */
  if(p.hideE) delete p.hideE[q.i];
  const ok = letter===q.a;
  const _prevWrong = !!(u.answers[q.i] && !u.answers[q.i].ok);
  u.answers[q.i] = {p:letter, ok, t:Date.now(), ch:q.ch||'', sec:q.sec||''};
  if(p.redoOne) delete p.redoOne[q.i];   /* 单题重做只生效一次 */
  if(!_prevWrong) logDay(1);   /* 重做同一题不再重复计入今日题量 */
  if(!ok){
    const w = u.wrong[q.i] || {c:0,t:0};
    w.c = (w.c||0)+1; w.t = Date.now();
    u.wrong[q.i] = w;
  }else if(_canDropWrong){
    delete u.wrong[q.i];   /* 答对移出错题：错题练习与重做轮都生效 */
  }
  save();
  renderPractice();
  if(ok && S.settings.autoNext && p.mode!=='memorize'){
    const snapIndex = p.index, snapId = q.i;
    // 立刻跳，不等待（速度优先）
    if(!S.practice || S.practice.index!==snapIndex) return;
    const cur = S.practice.items[snapIndex];
    if(!cur || cur.q.i!==snapId) return;
    nextQuestion();
  }
  // 答完自动念解析（题目没被切走才念）
  if(S.settings.autoTts){
    const myId = q.i;
    setTimeout(()=>{
      if(!ttsSupported()) return;
      if(!$('view-practice').classList.contains('active')) return;
      const it = curItem();
      if(!it || it.q.i !== myId) return;
      if(ttsMode) return;
      speakAnalysis();
    }, 420);
  }
}

/* ================= 章节刷完：结算弹窗 ================= */
/* 按章节标题找章节索引（catalog 里的 title） */
function chapterIdxByTitle(key, title){
  const dirs = mergedCatalog(key) || [];
  for(let i=0;i<dirs.length;i++){
    if((dirs[i].title||'') === title) return i;
  }
  return -1;
}
/* 某章节的全部题目 id（按题号升序） */
function chapterIdsAt(key, ci){
  const dirs = mergedCatalog(key) || [];
  const d = dirs[ci];
  if(!d) return [];
  const list = book(key);
  const ids = [];
  (d.sections||[]).forEach(s=>{
    for(let n=s.from;n<=s.to;n++){ const q=list[n-1]; if(q) ids.push(q.i); }
  });
  return ids;
}
/* 找下一个可练章节：跳过被屏蔽的、跳过题库里没题的 */
function nextChapterOf(key, ci){
  const dirs = mergedCatalog(key) || [];
  for(let i=ci+1;i<dirs.length;i++){
    if(isBlockedChapter(key, i)) continue;
    const ids = chapterIdsAt(key, i);
    if(ids.length) return {ci:i, title:dirs[i].title||('第'+(i+1)+'章'), ids:ids};
  }
  return null;
}
/* 章节刷完的结算面板：正确率 / 错题 / 重新刷 / 下个章节 */
function openChapterFinish(){
  const p = S.practice;
  if(!p || p.mode!=='chapter' || !p.chap) return false;
  const key = p.key, chap = p.chap;
  const dirs = catalogOf(key) || [];
  const ci = chapterIdxByTitle(key, chap);
  const u = userOf(key);

  /* 本轮口径统计：重做轮读 p.redone，正常轮读全局 answers */
  let right = 0, wrong = 0;
  p.items.forEach(it=>{ const a = ansRecOf(it); if(a){ a.ok ? right++ : wrong++; } });
  const done = right + wrong;
  const acc = done ? Math.round(right / done * 100) : 0;
  const rest = p.items.length - done;

  /* 本章当前还在错题本里的题（跨轮累计，不是本轮） */
  const wids = p.items.filter(it=>u.wrong[it.q.i])
    .sort((a,b)=>((u.wrong[b.q.i].c||0)-(u.wrong[a.q.i].c||0)) || (a.q.n-b.q.n))
    .map(it=>it.q.i);

  const nx = ci >= 0 ? nextChapterOf(key, ci) : null;

  sheet('本章刷完了 · ' + chap, (card, mask)=>{
    /* 顶部四个数：本轮做了多少 / 对 / 错 / 正确率 */
    const sum = document.createElement('div');
    sum.className = 'board-sum';
    sum.style.marginBottom = '12px';
    sum.innerHTML =
      '<div><b>' + done + ' / ' + p.items.length + '</b><span>本轮已做</span></div>' +
      '<div><b style="color:var(--ok)">' + right + '</b><span>答对</span></div>' +
      '<div><b style="color:var(--bad)">' + wrong + '</b><span>答错</span></div>' +
      '<div><b>' + acc + '%</b><span>正确率</span></div>';
    card.appendChild(sum);

    /* 章节整体进度 + 错题提示 */
    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:12.5px;line-height:1.85;color:var(--sub);margin:0 2px 14px';
    let t = '本章共 ' + p.items.length + ' 题';
    t += (rest > 0 ? ('，本轮还差 <b style="color:var(--text)">' + rest + '</b> 题没做') : '，本轮全部过了一遍');
    t += wids.length
      ? ('。<br>错题本里本章还有 <b style="color:var(--bad)">' + wids.length + '</b> 道题没清掉，可以单独回顾。')
      : ('。<br>本章错题已清空 ✔');
    tip.innerHTML = t;
    card.appendChild(tip);

    const mk = (label, sub, cls, fn, style)=>{
      const b = document.createElement('button');
      b.className = 'btn ' + cls;
      b.style.cssText = 'width:100%;display:block;height:auto;padding:11px 13px;margin:0 0 9px;line-height:1.5;' + (style||'');
      b.innerHTML = '<b style="font-size:14.5px">' + label + '</b>' +
        (sub ? '<span style="display:block;font-size:11.5px;opacity:.72;margin-top:3px;font-weight:400">' + sub + '</span>' : '');
      b.onclick = ()=>{ mask.remove(); try{ fn(); }catch(e){ toast(e.message); } };
      card.appendChild(b);
      return b;
    };

    /* ① 重新刷本章（不清统计，本轮重新算） */
    mk('↻ 重新刷本章', '本章 ' + p.items.length + ' 题从头再做一遍，累计统计不清零',
      'btn-default', ()=>{
        openPractice(key, 'chapter', p.items.map(it=>it.q.i), 0, chap, {redo:true});
      });

    /* ② 下个章节：有下一章才给，跳过的章节在提示里说明 */
    if(nx){
      mk('下一章：' + nx.title, nx.ids.length + ' 题 · 顺序从第 1 题开始',
        'btn-primary', ()=>{
          openPractice(key, 'chapter', nx.ids, 0, nx.title);
        });
    }else{
      const no = document.createElement('div');
      no.style.cssText = 'font-size:12px;color:var(--sub);line-height:1.7;margin:2px 2px 10px';
      no.textContent = '本章是本科最后一章了（后面没有未屏蔽且有题的章节）。';
      card.appendChild(no);
    }

    /* ③ 错题回顾：本章错题本里还有题才给 */
    if(wids.length){
      mk('✘ 回顾本章错题（' + wids.length + ' 题）', '只做仍在错题本里的题，答对自动移出',
        'btn-default', ()=>{
          openPractice(key, 'review', wids, 0, chap + ' · 错题回顾');
        });
    }

    /* ④ 回首页 */
    mk('返回首页', '', 'btn-default', ()=>{
      S.lastPractice = null;
      if(S.lastBySubj) delete S.lastBySubj[key];
      save();
      showView('home');
    }, 'opacity:.92');
  });
  return true;
}

function nextQuestion(force){
  const p = S.practice; if(!p) return;
  const item = curItem(); if(!item) return;
  const answered = p.mode==='memorize' || !!pickedOf(item);
  if(!answered && !force){ toast('先选一个答案嘛'); return; }
  stopSpeak();
  if(p.index < p.items.length-1){
    p.index++;
    snapshotLast();
    save();
    renderPractice(); window.scrollTo(0,0);
  }else{
    let wcnt = 0;
    /* [BUGFIX] 重做轮/错题轮要用本轮口径统计，否则「完成本轮」时的错题数是上一轮的 */
    p.items.forEach(it=>{
      const a = ansRecOf(it);
      if(a && !a.ok) wcnt++;
    });
    /* 章节练习刷到最后一题：弹结算面板（正确率 / 错题 / 重刷 / 下一章） */
    if(p.mode==='chapter' && p.chap){
      snapshotLast();
      save();
      if(openChapterFinish()) return;
    }
    toast(wcnt ? ('本轮 '+p.items.length+' 题，错了 '+wcnt+' 题，记得复习错题') : ('本轮 '+p.items.length+' 题全对！厉害'));
    S.lastPractice = null; save();
    showView('home');
  }
}
function prevQuestion(){
  const p = S.practice; if(!p) return;
  if(p.index>0){
    stopSpeak();
    p.index--;
    snapshotLast();
    save(); renderPractice(); window.scrollTo(0,0);
  }
}
function stopSpeak(){
  if(typeof ttsNativeReset==='function') ttsNativeReset();
  if(ttsAudio){ try{ ttsAudio.onended=ttsAudio.onerror=null; ttsAudio.pause(); }catch(e){} ttsAudio=null; }
  if(hasNativeTTS()){ try{ window.AndroidTTS.stop(); }catch(e){} }
  try{ ttsBarHide(); }catch(_){}
  if(!ttsMode) return;
  ttsMode = null; ttsSeq++;
  if(ttsSupported()) window.speechSynthesis.cancel();
}

/* ================= 朗读跟随：逐字染色（读到的字加底色，当前字带下划线） ================= */
/* ================= 朗读跟随：整段亮底，只标「现在读的是这一块」 ================= */
let _ttsSents = [];       // 当前段可能横跨多个节点，这里是所有包裹块
let _ttsFrom = 0;         // 上一段末尾的绝对偏移，防止重复句子回到开头

function ttsKill(){ /* 段级高亮，没有节拍器 */ }
function ttsHostEl(mode){
  /* 题干、选项、解析分别是 #prac-question / #prac-options / #prac-feedback，
     三者父亲都是 #ans-body。只盯 #prac-question 的话选项和题号永远够不着 */
  return $('ans-body') || $('prac-feedback') || $('prac-question');
}
/* 读完的段落合并成纯文本节点，防止 span 越攒越多 */
function ttsFlatten(list){
  const arr = Array.isArray(list) ? list : (list ? [list] : []);
  arr.forEach(sent=>{
    if(!sent || !sent.isConnected) return;
    const t = sent.textContent || '';
    if(!t) return;
    sent.className = 'tts-sent read';
    sent.textContent = t;
  });
}
function ttsEndSegment(){
  ttsFlatten(_ttsSents);
  _ttsSents = [];
}
/* 停止/结束：上一段收成「已读」，标记清空 */
function ttsBarHide(){
  ttsEndSegment();
  _ttsFrom = 0;
}
function ttsFinishAll(){
  ttsBarHide();
}
/* 新一轮朗读前还原上次染色的 DOM，否则文本节点被拆碎后找不到整句 */
function ttsResetHost(mode){
  const host = ttsHostEl(mode);
  if(!host) return;
  let els = [];
  try{ els = Array.prototype.slice.call(host.querySelectorAll('.tts-sent, mark.tts-hit')); }catch(_){ return; }
  els.forEach(w=>{
    const p = w.parentNode;
    if(!p) return;
    while(w.firstChild) p.insertBefore(w.firstChild, w);
    p.removeChild(w);
  });
  try{ host.normalize(); }catch(_){}
}
/* stripForTTS 会吃掉「（ ）」「A．」「___」「[图]」，DOM 里还在。
   建丢弃位图，让这些字符对匹配透明 */
function ttsDropMap(str){
  const drop = new Array(str.length);
  for(let i = 0; i < str.length; i++) drop[i] = false;
  let m;
  const re = /\[图\]|[（(]\s*[)）]|_{2,}|[A-D]\s*[、.．]/g;
  while((m = re.exec(str))){
    for(let k = m.index; k < m.index + m[0].length; k++) drop[k] = true;
  }
  return drop;
}
function ttsLooseNorm(str){
  const s0 = String(str || '');
  const drop = ttsDropMap(s0);
  let out = '', prevSp = false;
  for(let i = 0; i < s0.length; i++){
    if(drop[i]) continue;
    const c = s0.charAt(i);
    if(c === ' ' || c === '\n' || c === '\r' || c === '\t'){
      if(!prevSp){ out += ' '; prevSp = true; }
    }else{ out += c; prevSp = false; }
  }
  return out.replace(/\s+/g, ' ').trim();
}
function ttsTextNodes(host){
  const out = [];
  try{
    const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, null);
    let n;
    while((n = w.nextNode())){
      if(n.nodeValue && n.nodeValue.trim()) out.push(n);
    }
  }catch(_){}
  return out;
}
/* 整卡拼成一条线：norm 是归一化长串，chars[i] 记它来自哪个节点的第几个字。
   节点之间插 \u0001 当哨兵，匹配时可跳过——「A」和「选项文字」分属两个 span 也能连起来 */
function ttsGlobalIndex(host){
  const nodes = ttsTextNodes(host);
  const chars = [];
  let norm = '', prevSp = false;
  nodes.forEach((n, ni)=>{
    const v = n.nodeValue || '';
    const drop = ttsDropMap(v);
    for(let i = 0; i < v.length; i++){
      if(drop[i]) continue;
      const c = v.charAt(i);
      if(c === ' ' || c === '\n' || c === '\r' || c === '\t'){
        if(prevSp) continue;
        prevSp = true;
        norm += ' ';
      }else{
        norm += c; prevSp = false;
      }
      chars.push({ n: ni, o: i });
    }
    norm += '\u0001';
    chars.push({ n: ni, o: -1 });
    prevSp = false;
  });
  return { nodes: nodes, norm: norm, chars: chars };
}
/* 允许跳过哨兵的 indexOf，返回 hay 里的 [start, end] */
function ttsFindLoose(hay, needle){
  const H = hay.length, N = needle.length;
  if(!N || N > H) return null;
  for(let i = 0; i <= H - N; i++){
    let j = 0, k = i;
    while(j < N && k < H){
      const c = hay.charAt(k);
      if(c === '\u0001'){ k++; continue; }
      if(c === needle.charAt(j)){ j++; k++; continue; }
      break;
    }
    if(j === N){
      let ks = i;
      while(ks < k && hay.charAt(ks) === '\u0001') ks++;
      return { start: ks, end: k - 1 };
    }
  }
  return null;
}
/* 命中区间可能横跨多个文本节点，逐节点切出来各包一层 */
function ttsWrapRange(idx, sPos, ePos){
  const groups = new Map();
  for(let k = sPos; k <= ePos && k < idx.chars.length; k++){
    const c = idx.chars[k];
    if(!c || c.o < 0) continue;
    const g = groups.get(c.n);
    if(!g) groups.set(c.n, { s: c.o, e: c.o });
    else{ if(c.o < g.s) g.s = c.o; if(c.o > g.e) g.e = c.o; }
  }
  const sents = [];
  Array.from(groups.keys()).sort((a, b) => a - b).forEach(ni=>{
    const g = groups.get(ni);
    const node = idx.nodes[ni];
    if(!node || !node.isConnected) return;
    let mid;
    try{
      mid = node.splitText(g.s);
      mid.splitText(g.e - g.s + 1);
    }catch(_){ return; }
    const wrap = document.createElement('span');
    wrap.className = 'tts-sent';
    wrap.appendChild(document.createTextNode(mid.nodeValue || ''));
    try{ mid.parentNode.replaceChild(wrap, mid); }catch(_){ return; }
    sents.push(wrap);
  });
  return sents;
}
function ttsPaintSegment(text, mode){
  const seg = String(text || '').trim();
  if(!seg) return;
  const host = ttsHostEl(mode);
  if(!host) return;
  const idx = ttsGlobalIndex(host);
  if(!idx.norm) return;
  const needles = [];
  const push = (x)=>{
    const t = ttsLooseNorm(x);
    if(t.length >= 4 && needles.indexOf(t) < 0) needles.push(t);
  };
  push(seg);
  /* 掐掉只在朗读时才加的前缀 */
  [/^第\s*\d+\s*题[。.．]?\s*/, /^正确答案\s*[A-Da-d]\s*[，,、.．]?\s*/,
   /^[A-D]\s*[，,、.．]\s*/, /^解析[。.．]?\s*/].forEach(re2=>{
    push(seg.replace(re2, ''));
  });
  push(seg.replace(/[。！？；.!?;\s]+$/g, ''));
  (function(){
    const parts = []; let b = '';
    for(let i = 0; i < seg.length; i++){
      b += seg.charAt(i);
      if('。！？；'.indexOf(seg.charAt(i)) >= 0){ parts.push(b); b = ''; }
    }
    if(b) parts.push(b);
    for(let k = 1; k < parts.length && k < 6; k++) push(parts.slice(k).join(''));
  })();
  for(let n = Math.min(seg.length, 28); n >= 6; n -= 3) push(seg.slice(0, n));
  for(let n = Math.min(seg.length, 40); n >= 10; n -= 5) push(seg.slice(Math.max(0, seg.length - n)));

  let hit = null;
  for(let i = 0; i < needles.length && !hit; i++){
    const m = ttsFindLoose(idx.norm, needles[i]);
    if(m && m.start >= (_ttsFrom - 3)) hit = m;
  }
  if(!hit){
    for(let i = 0; i < needles.length && !hit; i++){
      hit = ttsFindLoose(idx.norm, needles[i]);
    }
  }
  if(!hit) return;
  const sents = ttsWrapRange(idx, hit.start, hit.end);
  if(!sents || !sents.length) return;
  _ttsSents = sents;
  _ttsFrom = hit.end;
  if(sents[0] && sents[0].scrollIntoView){
    const rc = sents[0].getBoundingClientRect();
    if(rc.top < 130 || rc.bottom > window.innerHeight - 70){
      try{ sents[0].scrollIntoView({ block:'center', behavior:'smooth' }); }catch(_){}
    }
  }
}
/* 每段开始播时调一次：先把上一段收成已读，再点亮新的一段 */
function ttsMarkStep(i, total, text, mode){
  if(mode) ttsMode = mode;
  ttsEndSegment();
  ttsPaintSegment(text, mode);
}

/* ================= 弹层 ================= */
function sheet(title, build, opts){
  const mask = document.createElement('div');
  mask.className = 'mask' + (opts && opts.cls ? ' ' + opts.cls : '');
  const card = document.createElement('div');
  card.className = 'sheet' + (opts && opts.cardCls ? ' ' + opts.cardCls : '');
  const head = document.createElement('div');
  head.className = 'sheet-title';
  head.innerHTML = '<span>'+esc(title)+'</span>';
  const x = document.createElement('button');
  x.className = 'x'; x.textContent = '✕';
  x.onclick = ()=>mask.remove();
  head.appendChild(x);
  card.appendChild(head);
  build(card, mask);
  mask.appendChild(card);
  /* sticky=true：点遮罩不关，只能点 ✕ / 知道了 —— 讲解面板要留着题在背后对照，手滑扫到外面不该掉 */
  mask.onclick = e=>{ if(e.target===mask && !(opts && opts.sticky)) mask.remove(); };
  document.body.appendChild(mask);
  return mask;
}

function openBoard(){
  const p = S.practice; if(!p) return;
  sheet('题板 · '+(p.index+1)+' / '+p.items.length,(card, mask)=>{
    /* 顶部统计：本轮做了多少、对多少、错多少、正确率 */
    let r = 0, w = 0;
    p.items.forEach(it=>{
      const a = ansRecOf(it);
      if(a) a.ok ? r++ : w++;
    });
    const done = r + w, rest = p.items.length - done;
    const acc = done ? Math.round(r / done * 100) : 0;
    const sum = document.createElement('div');
    sum.className = 'board-sum';
    sum.innerHTML =
      '<div><b>' + done + '</b><span>已做</span></div>' +
      '<div><b style="color:var(--ok)">' + r + '</b><span>答对</span></div>' +
      '<div><b style="color:var(--bad)">' + w + '</b><span>答错</span></div>' +
      '<div><b>' + acc + '%</b><span>正确率</span></div>';
    card.appendChild(sum);

    /* 按章节分段：本轮题目跨章时，一眼看出哪章还没做 */
    const groups = [], byChap = {};
    p.items.forEach((it, idx)=>{
      let ci = -1, title = '';
      try{ ci = chapterIndexOf(it.k, it.q.n); }catch(e){ ci = -1; }
      const dirs = catalogOf(it.k) || [];
      title = (ci >= 0 && dirs[ci]) ? (dirs[ci].title || ('第' + (ci+1) + ' 章')) : '未归章';
      const gk = it.k + '|' + ci;
      if(!byChap[gk]){ byChap[gk] = {gk, title, items:[]}; groups.push(byChap[gk]); }
      byChap[gk].items.push({it, idx});
    });
    const multiSubj = new Set(p.items.map(x=>x.k)).size > 1;

    groups.forEach(g=>{
      let gr = 0, gw = 0;
      g.items.forEach(({it})=>{
        const a = ansRecOf(it);
        if(a) a.ok ? gr++ : gw++;
      });
      const gh = document.createElement('div');
      gh.className = 'board-chap';
      gh.innerHTML = '<b>' + (multiSubj ? esc(subjName(g.items[0].it.k)) + ' · ' : '') +
        esc(g.title) + '</b>' +
        '<span>' + (gr+gw) + '/' + g.items.length + ' 题' +
        (gw ? (' · 错 ' + gw) : '') + '</span>';
      card.appendChild(gh);

      const grid = document.createElement('div');
      grid.className = 'card-grid';
      g.items.forEach(({it, idx})=>{
        const a = ansRecOf(it);
        let cls = a ? (a.ok ? 'right' : 'wrong') : '';
        if(idx === p.index) cls += ' cur';
        const b = document.createElement('button');
        b.className = cls.trim();
        b.textContent = idx + 1;
        b.onclick = ()=>{ mask.remove(); p.index = idx; save(); renderPractice(); window.scrollTo(0,0); };
        grid.appendChild(b);
      });
      card.appendChild(grid);
    });

    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:12px;line-height:1.8;color:var(--sub);margin-top:14px';
    tip.textContent = '绿色=答对，红色=答错，灰=未做，描边=当前题。点题号直接跳。剩余 ' + rest + ' 题未做。';
    card.appendChild(tip);
  });
}

function openSetting(){
  sheet('设置',(card, mask)=>{
    const mk = (label, node)=>{
      const row = document.createElement('div'); row.className = 'set-row';
      const sp = document.createElement('span'); sp.textContent = label;
      row.appendChild(sp); row.appendChild(node); card.appendChild(row);
    };
    const seg = document.createElement('div'); seg.className = 'set-seg';
    [['小',13],['中',15],['大',18]].forEach(([t,v])=>{
      const b = document.createElement('button'); b.textContent = t;
      if(Math.abs((S.settings.fs||15)-v)<2) b.classList.add('on');
      b.onclick = ()=>{ S.settings.fs = v; save(); applySettings(); seg.querySelectorAll('button').forEach(x=>x.classList.remove('on')); b.classList.add('on'); };
      seg.appendChild(b);
    });
    mk('字号', seg);
    const sw = (label, key, cb)=>{
      const t = document.createElement('div'); t.className = 'tg'+(S.settings[key]?' on':'');
      t.onclick = ()=>{ S.settings[key] = !S.settings[key]; t.classList.toggle('on', S.settings[key]); save(); if(cb) cb(); };
      mk(label, t);
    };
    sw('随机选项','shuffleOpt',renderPractice);
    sw('答对自动下一题','autoNext');
    sw('答对移出错题','autoRemove');
    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:12px;color:var(--sub);margin-top:12px';
    tip.textContent = '设置自动保存，下次打开依旧生效。';
    card.appendChild(tip);
  });
}

/* 解析显隐：默认收起，点「解析」展开，再点收起。
   openAnalysis 的切换与 renderPractice 的渲染必须同源 —— 以前两边各写一套判定，
   切换算出的结果和实际渲染不一致，就会出现「点一下没反应」。
   状态只记在 p.reveal[q.i]（展开=真），hideE 仅用于彻底关掉自动展开的情况。 */
function analysisShown(p, item){
 if(!p || !item) return false;
  const q = item.q || {};
  /* [2026-12-13] 背题模式：解析默认就是展开的，题目讨论跟着一起出。
     只有用户手动点「解析」才按 hideE 收起，切题后重新展开。 */
  if(p.mode==='memorize') return !(p.hideE && p.hideE[q.i]);
  if(p.hideE && p.hideE[q.i]) return false;
  if(p.reveal && p.reveal[q.i]) return true;
  /* [NEW] 答错自动展开：本轮这题答错了，正确答案 / 解析 / 题目讨论一起出来。
     口径统一走 ansRecOf（重做轮读 p.redone，错题轮读 p.review，正常轮读全局 answers），
     不用再各写一套。手动收起过的题（hideE）仍优先，用户说了算。 */
  const rec = ansRecOf(item);
  if(rec && !rec.ok) return true;
  return false;
}

function openAnalysis(){
  const item = curItem(); if(!item) return;
  const p = S.practice, q = item.q;
  if(!p) return;
  if(!p.reveal) p.reveal = {};
  if(!p.hideE) p.hideE = {};
  const open = analysisShown(p, item);
  if(p.mode==='memorize'){
    /* 背题模式：展开态只由 hideE 决定（默认展开），单一开关避免双写打架 */
    if(open) p.hideE[q.i] = true;
    else delete p.hideE[q.i];
    p.reveal[q.i] = !open;
  }else{
    if(open){
      p.reveal[q.i] = false;
      p.hideE[q.i] = true;    /* 记住「本题不要自动展开」 */
    }else{
      p.reveal[q.i] = true;
      delete p.hideE[q.i];
    }
  }
  save();
  renderPractice();
}

/* [REMOVED] boot probe: it called Attach.pick at +2.5s and popped the file manager */

function openAIChat(){
  sheet('🤖 AI 学习顾问',(card, mask)=>{
    const log = document.createElement('div');
    log.className = 'ai-chat-log';
    log.innerHTML = '<div class="ai-msg ai">你好！我是你的航海考试学习顾问。想问考点、要记忆口诀、还是制定复习计划？随便问～</div>';
    /* 附件区：图片走多模态直发，文档抠成文字拼进提问 */
    var atts = [];
    const attBar = document.createElement('div');
    attBar.className = 'ai-att-bar';
    const form = document.createElement('div');
    form.className = 'ai-chat-form';

    const fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.className = 'ai-file';
    fileInput.multiple = true;
    fileInput.accept = 'image/*,.txt,.md,.csv,.json,.log,.docx,.pdf,.html,.xml';
    /* 这两个 input 只作为程序化触发用，不能按 .ai-file 那样铺满，否则会挡住面板点击 */
    fileInput.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px;top:0';
    /* 拍照直出：Android 上带 capture 的 input 会直接拉起相机，不经相册 */
    const camInput = document.createElement('input');
    camInput.type = 'file'; camInput.className = 'ai-file';
    camInput.accept = 'image/*';
    camInput.setAttribute('capture', 'environment');
    camInput.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px;top:0';

    const plus = document.createElement('button');
    plus.type = 'button'; plus.className = 'ai-plus'; plus.tabIndex = -1;
    plus.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';

var sysRow = document.createElement('div');
    sysRow.className = 'sysrow';
    sysRow.innerHTML = '<span class="ic">📷</span><span class="nm">拍张照直接问</span>';
    sysRow.appendChild(camInput);
    sysRow.onclick = function(){
      /* 优先走原生相机桥：WebView 的 file chooser 通道已废弃（会 NPE 崩进程） */
      if(window.Attach && typeof Attach.pickCamera === 'function'){
        try{ Attach.pickCamera(); return; }catch(e){}
      }
      try{ camInput.click(); }catch(e){ toast('打不开相机：' + (e.message || e)); }
    };
    var pickRow = document.createElement('div');
    pickRow.className = 'sysrow';
    pickRow.innerHTML = '<span class="ic">📱</span><span class="nm">从手机里选文件（相册 / 文件管理）</span>';
    pickRow.appendChild(fileInput);
    pickRow.onclick = function(){
      if(window.Attach && typeof Attach.pick === 'function'){
        try{ Attach.pick('__attachDone'); return; }catch(e){}
      }
      try{ fileInput.click(); }catch(e){ toast('打不开选择器：' + (e.message || e)); }
    };

    const plusWrap = document.createElement('div');
    plusWrap.className = 'ai-plus-wrap';
    plusWrap.appendChild(plus);

    const inp = document.createElement('input');
    inp.type='text'; inp.placeholder='问 AI 任何学习问题…'; inp.autocomplete='off';
    const send = document.createElement('button');
    send.className='btn btn-primary'; send.textContent='发送';
    form.appendChild(plusWrap); form.appendChild(inp); form.appendChild(send);
    card.appendChild(log); card.appendChild(attBar); card.appendChild(form);

    plus.onclick = function(){
      /* 走原生桥选文件：WebView 的 onShowFileChooser 在这台机器上收到 content:// 必崩，
         完全绕开它。 */
      if(window.Attach && typeof Attach.pick === 'function'){
        try{ Attach.pick('__attachDone'); return; }catch(e){}
      }
      try{ fileInput.click(); }catch(e){ toast('打不开选择器：' + (e.message || e)); }
    };
    /* 长按 + 才进备用面板：拍照 / 固定目录 */
    var _lpTimer = null;
    plus.addEventListener('touchstart', function(){
      _lpTimer = setTimeout(function(){
        _lpTimer = null;
        openAttachMenu();
      }, 550);
    }, {passive:true});
    plus.addEventListener('touchend', function(){ if(_lpTimer){ clearTimeout(_lpTimer); _lpTimer = null; } }, {passive:true});
    plus.addEventListener('touchmove', function(){ if(_lpTimer){ clearTimeout(_lpTimer); _lpTimer = null; } }, {passive:true});

    function b64ToU8(b64){
      var bin = atob(String(b64 || ''));
      var u8 = new Uint8Array(bin.length);
      for(var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i) & 255;
      return u8;
    }
    function mimeOf(name){
      var e = (String(name).match(/\.([a-z0-9]+)$/i) || [])[1] || '';
      e = e.toLowerCase();
      if(e === 'png') return 'image/png';
      if(e === 'webp') return 'image/webp';
      if(e === 'gif') return 'image/gif';
      if(e === 'bmp') return 'image/bmp';
      if(e === 'heic' || e === 'heif') return 'image/heic';
      return 'image/jpeg';
    }
    async function loadFromDir(name){
      var A = window.AIDir;
      var b64 = '';
      try{ b64 = A.readB64(name) || ''; }catch(e){ toast('读不出来：' + name); return null; }
      if(!b64){ toast('文件读不出来（太大或没权限）：' + name); return null; }
      var isImg = /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(name);
      if(isImg){
        return { kind:'image', name:name, dataUrl:'data:' + mimeOf(name) + ';base64,' + b64, busy:false };
      }
      var u8 = b64ToU8(b64);
      if(/\.docx$/i.test(name) || /\.pdf$/i.test(name)){
        var fake = { name: name, arrayBuffer: function(){ return Promise.resolve(u8.buffer); } };
        var got = await aiPickAttachment(fake);
        got.busy = false;
        return got;
      }
      if(/\.(txt|md|csv|json|log|html|xml)$/i.test(name)){
        var txt = '';
        try{ txt = new TextDecoder('utf-8').decode(u8); }catch(e){ txt = ''; }
        if(!txt.trim()){ toast('文件是空的：' + name); return null; }
        return { kind:'doc', name:name, text:txt, busy:false };
      }
      toast('这种文件读不出内容：' + name);
      return null;
    }
    /* [FIX] paintDir replaced: old one moved sysRow/pickRow into the hidden panel
       and AIDirBridge.list() had a reversed loop, so it always said "folder empty". */
    function openAttachMenu(){
      sheet('\u6dfb\u52a0\u9644\u4ef6', function(card, mask){
        var tip = document.createElement("div");
        tip.style.cssText = 'font-size:12.5px;color:var(--sub);line-height:1.7;margin-bottom:12px';
        tip.textContent = '\u9009\u7167\u7247\u6216\u6587\u6863\u7ed9 AI \u770b\u3002\u56fe\u7247\u9700\u8981\u81ea\u5e26 key \u7684\u901a\u9053\u3002';
        card.appendChild(tip);
        var wrap = document.createElement("div");
        wrap.style.cssText = 'display:flex;flex-direction:column;gap:8px';
        function mk(label, fn){
          var b = document.createElement("button");
          b.className = 'btn btn-default';
          b.textContent = label;
          b.onclick = function(){ try{ mask.remove(); }catch(e){} fn(); };
          wrap.appendChild(b);
        }
        mk('\ud83d\udcf7 \u62cd\u5f20\u7167', function(){
          if(window.Attach && typeof Attach.pickCamera === 'function'){
            try{ Attach.pickCamera(); return; }catch(e){}
          }
          try{ camInput.click(); }catch(e){ toast('\u6253\u4e0d\u5f00\u76f8\u673a\uff1a' + (e.message || e)); }
        });
        mk('\ud83d\udcf1 \u4ece\u624b\u673a\u91cc\u9009\u6587\u4ef6', function(){
          if(window.Attach && typeof Attach.pick === 'function'){
            try{ Attach.pick('__attachDone'); return; }catch(e){}
          }
          try{ fileInput.click(); }catch(e){ toast('\u6253\u4e0d\u5f00\u9009\u62e9\u5668\uff1a' + (e.message || e)); }
        });
        mk('\u53d6\u6d88', function(){});
        card.appendChild(wrap);
      });
    }

    function paintAtts(){
      attBar.innerHTML = '';
      if(!atts.length){ attBar.classList.remove('on'); return; }
      attBar.classList.add('on');
      atts.forEach(function(a, i){
        var chip = document.createElement('div');
        chip.className = 'ai-chip' + (a.busy ? ' busy' : '');
        if(a.kind === 'image' && a.dataUrl){
          var im = document.createElement('img'); im.src = a.dataUrl; chip.appendChild(im);
        }else{
          var ic = document.createElement('span');
          ic.textContent = a.kind === 'image' ? '🖼' : '📄';
          ic.style.cssText = 'font-size:15px';
          chip.appendChild(ic);
        }
        var nm = document.createElement('span');
        nm.className = 'nm';
        nm.textContent = a.name + (a.busy ? '（读取中）' : (a.text ? ' · ' + a.text.length + ' 字' : ''));
        chip.appendChild(nm);
        /* 免费通道不吃图：当场标出来，别让用户等到回复才发现 AI 没看见 */
        if(a.kind === 'image'){
          var c = aiConf();
          if(!(c.mode !== 'free' && c.key)){
            chip.classList.add('novis');
            var warn = document.createElement('span');
            warn.className = 'warn';
            warn.textContent = '免费通道看不了图·点我换模型';
            warn.onclick = function(ev){
              ev.stopPropagation();
              try{ aiConfigSheet(); }catch(_){}
            };
            chip.appendChild(warn);
          }
        }
        var x = document.createElement('span');
        x.className = 'x'; x.textContent = '×';
        x.onclick = function(){ atts.splice(i, 1); paintAtts(); };
        chip.appendChild(x);
        attBar.appendChild(chip);
      });
    }

    fileInput.onchange = async function(){
      var fs = Array.prototype.slice.call(fileInput.files || []);
      fileInput.value = '';
      await takeFiles(fs);
    };
    /* ---- 原生桥回调：Attach.pick 选完后原生 evaluateJavascript 调这些 ---- */
    window.__attachDoneCam = async function(dataUrl){
      if(!dataUrl) return;
      var slot = { kind:'image', name:'拍照.jpg', busy:true, dataUrl:dataUrl };
      atts.push(slot); paintAtts();
      try{
        slot.dataUrl = dataUrl.length > 900 * 1024 ? await shrinkImage(dataUrl) : dataUrl;
        slot.busy = false; slot.err = '';
      }catch(e){
        slot.busy = false; slot.err = String((e && e.message) || e);
      }
      paintAtts();
      if(slot.err) toast('拍照图' + slot.err);
    };
    window.__attachErr = function(msg){
      toast('附件：' + String(msg || '失败了'));
    };
    window.__attachDone = async function(list){
      if(!list || !list.length) return;
      var arr = list;
      if(typeof arr === 'string'){
        try{ arr = JSON.parse(arr); }catch(e){ return; }
      }
      if(!arr || !arr.length) return;
      for(var i = 0; i < arr.length; i++){
        var it = arr[i] || {};
        var nm = String(it.name || '文件');
        var mime = String(it.mime || '');
        var isImg = /^image\//i.test(mime) || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(nm);
        var slot = { kind: isImg ? 'image' : 'doc', name: nm, busy: true };
        atts.push(slot); paintAtts();
        try{
          var b64 = '';
          try{ b64 = String(Attach.readB64(String(it.uri || '')) || ''); }catch(e){ b64 = ''; }
          if(!b64) throw new Error('读不出文件内容');
          var u8 = b64ToU8(b64);
          if(isImg){
            slot.kind = 'image'; slot.name = nm;
            slot.dataUrl = 'data:' + (mime && /^image\//i.test(mime) ? mime : mimeOf(nm)) + ';base64,' + b64;
            /* 大图压一下，几十 MB 的 dataUrl 塞给模型会直接爆 */
            if(u8.length > 900 * 1024){
              slot.dataUrl = await shrinkImage(slot.dataUrl);
            }
            slot.busy = false;
          }else if(/\.(docx|pdf)$/i.test(nm)){
            var fake = { name: nm, arrayBuffer: function(){ return Promise.resolve(u8.buffer); } };
            var got = await aiPickAttachment(fake);
            slot.kind = got.kind; slot.text = got.text; slot.busy = false;
          }else{
            var txt = '';
            try{ txt = new TextDecoder('utf-8').decode(u8); }catch(e){ txt = ''; }
            if(!txt.trim()) throw new Error('文件是空的或不是文本');
            slot.kind = 'doc'; slot.text = txt; slot.busy = false;
          }
          slot.err = '';
        }catch(e){
          slot.busy = false; slot.err = String((e && e.message) || e);
        }
        paintAtts();
        if(slot.err) toast('「' + nm + '」' + slot.err);
      }
    };
    function shrinkImage(dataUrl){
      return new Promise(function(resolve){
        var img = new Image();
        img.onerror = function(){ resolve(dataUrl); };
        img.onload = function(){
          try{
            var MAX = 1400;
            var w = img.naturalWidth || MAX, h = img.naturalHeight || MAX;
            var sc = Math.min(1, MAX / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
            var cv = document.createElement('canvas');
            cv.width = cw; cv.height = ch;
            var cx = cv.getContext('2d');
            cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch);
            cx.drawImage(img, 0, 0, cw, ch);
            resolve(cv.toDataURL('image/jpeg', 0.8));
          }catch(e){ resolve(dataUrl); }
        };
        img.src = dataUrl;
      });
    }
    camInput.onchange = async function(){
      var fs = Array.prototype.slice.call(camInput.files || []);
      camInput.value = '';
      await takeFiles(fs);
    };
    async function takeFiles(fs){
      for(var i = 0; i < fs.length; i++){
        var f = fs[i];
        var isImg = /^image\//i.test(f.type || '') || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || '');
        var slot = { kind: isImg ? 'image' : 'doc', name: f.name || '文件', busy: true };
        atts.push(slot); paintAtts();
        try{
          var got = await aiPickAttachment(f);
          slot.kind = got.kind; slot.name = got.name;
          slot.dataUrl = got.dataUrl; slot.text = got.text;
          slot.busy = false; slot.err = '';
        }catch(e){
          slot.busy = false; slot.err = String((e && e.message) || e);
        }
        paintAtts();
        if(slot.err) toast('「' + (f.name || '文件') + '」' + slot.err);
      }
    }

    let busy = false;
    async function doSend(){
      const q0 = inp.value.trim();
      const ok = atts.filter(function(a){ return !a.busy && !a.err; });
      if((!q0 && !ok.length) || busy) return;
      if(atts.some(function(a){ return a.busy; })){ toast('附件还在读，等一秒'); return; }
      const q = q0 || '看看这个，帮我讲讲重点。';
      /* 免费通道不支持图片输入（实测上游 400 does not support image input）。带图就在本地拦住，
         不让它空转 45 秒再回一句莫名其妙的话。 */
      var _cf = aiConf();
      var _freeMode = !(_cf.mode !== 'free' && _cf.key);
      var _hasImg = ok.some(function(a){ return a.kind === 'image' && a.dataUrl; });
      if(_freeMode && _hasImg){
        busy = false;
        log.innerHTML += '<div class="ai-msg me">' + esc(q0 || '（附件）') + '</div>';
        log.innerHTML += '<div class="ai-msg ai">当前是内置免费通道，它只看文字，<b>看不到图片</b>。<br>' +
          '想让我读图（题目截图、教材照片、手写笔记），去「AI 设置」换成自己的模型 Key，支持看图的：<br>' +
          '· 智谱 <b>glm-4v-plus</b> / <b>glm-4.6</b><br>' +
          '· 通义 <b>qwen-vl-max</b><br>' +
          '· 硅基流动 <b>Qwen/Qwen2.5-VL-72B-Instruct</b><br>' +
          '· OpenAI <b>gpt-4o</b> / Gemini <b>gemini-2.0-flash</b><br><br>' +
          '纯文字的文件（txt / md / docx / pdf）免费通道照样能读，把图换成文字版本发我就行。</div>';
        log.scrollTop = log.scrollHeight;
        return;
      }
      busy = true; send.disabled=true; inp.value='';
      var bubble = esc(q0 || '（附件）');
      ok.forEach(function(a){
        if(a.kind === 'image' && a.dataUrl) bubble += '<div style="margin-top:6px"><img src="'+a.dataUrl+'" style="max-width:160px;border-radius:8px;display:block"></div>';
        else bubble += '<div style="margin-top:6px;font-size:11.5px;opacity:.9">📄 '+esc(a.name)+'</div>';
      });
      log.innerHTML += '<div class="ai-msg me">'+bubble+'</div>';
      const typing = document.createElement('div');
      typing.className='ai-msg ai'; typing.innerHTML='<span class="ai-spin"></span> 思考中…';
      log.appendChild(typing); log.scrollTop = log.scrollHeight;

      /* 图片走多模态直发；文档抠成文字拼进 prompt，任何通道都能吃 */
      var imgs = [], docTxt = '';
      ok.forEach(function(a){
        if(a.kind === 'image' && a.dataUrl){ imgs.push(a.dataUrl); return; }
        if(a.kind === 'doc' && a.text){
          var tx = String(a.text);
          if(tx.length > 20000) tx = tx.slice(0, 20000) + '\n……（后面太长截掉了）';
          docTxt += '\n\n【我上传的文件：' + a.name + '】\n' + tx;
        }
      });
      if(docTxt) docTxt += '\n\n（以上是我上传文件的全部可读内容，请结合它回答。）';

      const u = userOf(S.subj);
      const doneN = Object.keys(u.answers||{}).length;
      const wrongN = Object.keys(u.wrong||{}).length;
      const ctx = '你是航海船员适任考试（三副/二副，沿海航区）的辅导老师。学生当前科目：'+(subjName?subjName(S.subj):S.subj)+
        '，已做 '+doneN+' 题，错题 '+wrongN+' 道。请用中文、条理清晰、尽量详尽地回答：可分点、可举例、可给记忆口诀、可补规则条文与数值，不要只说结论，不要写客套话。\n';
      /* 自己的接口走流式：字一到就贴上去，顾问这边也不用干等整段生成完 */
      const onDelta = function(txt){
        typing.innerHTML = esc(txt).replace(/\n/g,'<br>');
        try{ log.scrollTop = log.scrollHeight; }catch(_){}
      };
      try{
        const t = await aiFetch(ctx + q + docTxt, onDelta, imgs);
        typing.innerHTML = esc(t).replace(/\n/g,'<br>');
      }catch(e){
        typing.innerHTML = '连接失败：'+esc(e.message)+'<br><small>检查网络再试一次</small>';
      }finally{
        busy=false; send.disabled=false;
        atts = atts.filter(function(a){ return false; });
        paintAtts();
        log.scrollTop=log.scrollHeight;
      }
    }
    send.onclick = doSend;
    inp.onkeydown = e=>{ if(e.key==='Enter'){ e.preventDefault(); doSend(); } };
    setTimeout(()=>inp.focus(),100);
  });
}

/* ================= AI 学习助手（免费 pollinations） ================= */
/* 讲解缓存：原来只存内存，退出 App 就没了 → 每次重进同一题都重新请求，白白烧掉 45 秒额度 */
const AI_CACHE_KEY = '__aiCacheV6';
const AI_CACHE = (function(){
  try{ return JSON.parse(localStorage.getItem(AI_CACHE_KEY) || '{}') || {}; }catch(e){ return {}; }
})();
let _aiCacheDirty = false;
let _aiCacheTimer = null;
function aiCacheSet(k, v){
  if(!k || !v) return;
  AI_CACHE[k] = v;
  _aiCacheDirty = true;
  clearTimeout(_aiCacheTimer);
  _aiCacheTimer = setTimeout(aiCacheFlush, 800);
}
function aiCacheFlush(){
  if(!_aiCacheDirty) return;
  _aiCacheDirty = false;
  try{
    var keys = Object.keys(AI_CACHE);
    if(keys.length > 150){                       // 只留最近 150 条，避免撑爆 localStorage
      keys.slice(0, keys.length - 150).forEach(function(k){ delete AI_CACHE[k]; });
    }
    localStorage.setItem(AI_CACHE_KEY, JSON.stringify(AI_CACHE));
  }catch(e){}
}
/* ---- 长讲解样式与渲染 ---- */
function aiStyle(){
  if(document.getElementById('__ai_long_style')) return;
  var st = document.createElement('style');
  st.id = '__ai_long_style';
  st.textContent =
    '.ai-text{font-size:14px;line-height:1.8;word-break:break-word}' +
    '.ai-body .ai-text>div{white-space:normal}' +
    '.ai-sec{font-weight:750;color:var(--brand);margin:13px 0 5px;font-size:13.5px;' +
    'border-left:3px solid var(--brand);padding-left:7px}' +
    '.ai-follow{display:flex;flex-direction:column;align-items:stretch;gap:10px;' +
    'margin:14px 0 0;padding:13px 0 0;border-top:1px solid var(--line);box-sizing:border-box}' +
    '.ai-input{display:block;width:auto;min-width:0;box-sizing:border-box;min-height:76px;max-height:140px;' +
    'resize:vertical;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--text);' +
    'padding:10px 12px;font-size:13.5px;line-height:1.6;font-family:inherit;outline:none}' +
    '.ai-input:focus{border-color:var(--brand)}' +
    '.ai-send{display:flex;align-items:center;justify-content:center;width:100%;min-width:0;' +
    'flex:0 0 auto;margin:0;height:54px;border-radius:13px;' +
    'font-size:16px;font-weight:750;letter-spacing:2px;box-sizing:border-box}' +
    '.ai-foot-row{display:flex;flex-direction:row;align-items:stretch;gap:9px;' +
    'margin:10px 0 0;padding:0;box-sizing:border-box;width:100%}' +
    '.ai-foot-row .btn{flex:1 1 0;width:0;min-width:0;height:50px;border-radius:13px;' +
    'font-size:15.5px;font-weight:700;letter-spacing:.5px;box-sizing:border-box}' +
    '.ai-foot{font-size:10.5px;color:var(--sub);margin-top:14px;padding-top:10px;border-top:1px dashed var(--line)}';
  document.head.appendChild(st);
}
/* 模型爱往回复里塞 markdown 和 LaTeX（**粗体**、\boxed{..}、$..$），在 WebView 里全变成了乱码符号。
   渲染前统一洗成纯文字，公式改成人类写法。 */
function sanitizeAIText(src) {
  var t = String(src == null ? '' : src);

  // 1) 代码围栏
  t = t.split('```').join('');

  // 2) LaTeX 结构与符号（BS 代表一个反斜杠）
  var BS = '\\';
  var T = { boxed: 1, text: 1, mathrm: 1, mathbf: 1, mathit: 1, mathsf: 1, operatorname: 1, displaystyle: 1 };

  // 2.1 \cmd{内容} → 内容
  Object.keys(T).forEach(function (cmd) {
    var re = new RegExp(BS + BS + cmd + '\\s*\\{([^{}]*)\\}', 'g');
    t = t.replace(re, '$1');
  });

  // 2.2 \frac{a}{b} → a/b
  t = t.replace(new RegExp(BS + BS + 'frac\\s*\\{([^{}]*)\\}\\s*\\{([^{}]*)\\}', 'g'), '$1/$2');

  // 2.3 \sqrt{x} → √(x)
  t = t.replace(new RegExp(BS + BS + 'sqrt\\s*\\{([^{}]*)\\}', 'g'), '√($1)');

  // 2.35 上标：30^\circ → 30°，x^2 → x²
  t = t.split('^' + BS + 'circ').join('°');
  t = t.split('^' + BS + 'degree').join('°');
  t = t.split('^' + BS + 'prime').join('′');
  var SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  t = t.replace(/\^\{?([0-9])\}?/g, function (m, d) { return SUP[d] || d; });
  t = t.split('^').join('');

  // 2.4 常用符号
  var SYM = {
    times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓',
    leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠',
    approx: '≈', equiv: '≡', infty: '∞',
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ',
    theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ',
    sigma: 'σ', omega: 'ω', Omega: 'Ω', varphi: 'φ', phi: 'φ',
    circ: '°', degree: '°', prime: '′', ldots: '…', cdots: '…',
    rightarrow: '→', to: '→', leftarrow: '←', leftrightarrow: '↔',
    sum: 'Σ', int: '∫', partial: '∂', nabla: '∇',
    quad: ' ', qquad: ' '
  };
  Object.keys(SYM).forEach(function (cmd) {
    t = t.split(BS + cmd).join(SYM[cmd]);
  });

  // 2.5 \left \right \! \, \; \: 一律去掉
  ['left', 'right', 'big', 'Big', 'bigg', 'Bigg', '!', ',', ';', ':', ' '].forEach(function (cmd) {
    t = t.split(BS + cmd).join('');
  });

  // 3) 剩下的 \word 清掉，再清掉孤立反斜杠
  t = t.replace(new RegExp(BS + BS + '[a-zA-Z]+', 'g'), '');
  t = t.split(BS).join('');

  // 4) 数学定界符
  t = t.split('$$').join('').split('$').join('');

  // 5) markdown 强调
  t = t.replace(/[*][*]([^*\n]+)[*][*]/g, '$1');   // **粗体**
  t = t.replace(/[_][_]([^_\n]+)[_][_]/g, '$1');   // __粗体__
  t = t.replace(/~~([^~\n]+)~~/g, '$1');           // ~~删除~~
  t = t.replace(/`([^`\n]+)`/g, '$1');             // `代码`

  // 6) 行首标记
  t = t.split('\n').map(function (ln) {
    var x = ln.replace(/^\s{0,3}#{1,6}\s*/, '');
    x = x.replace(/^\s{0,3}>\s?/, '');
    x = x.replace(/^\s{0,3}[-*+]\s+/, '· ');
    x = x.replace(/^\s*\|\s*/, '').replace(/\s*\|\s*$/, '');
    x = x.replace(/\s*\|\s*/g, ' · ');
    return x;
  }).join('\n');

  // 7) 收尾
  t = t.replace(/[*]{2,}/g, '');
  t = t.replace(/[ \t]{2,}/g, ' ');
  t = t.replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

function aiMarkup(txt){
  var out = [];
  String(sanitizeAIText(txt) || '').split(/\r?\n/).forEach(function(ln){
    var t = ln.trim();
    if(!t){ out.push('<div style="height:7px"></div>'); return; }
    var m = t.match(/^(?:#{1,4}\s*)?[【\[]([^】\]]{2,16})[】\]]\s*([\s\S]*)$/);
    if(m){
      out.push('<div class="ai-sec">' + esc(m[1]) + '</div>');
      if(m[2]) out.push('<div>' + esc(m[2]) + '</div>');
    } else {
      out.push('<div>' + esc(t) + '</div>');
    }
  });
  return out.join('');
}
/* ---- 题目上下文的统一拼装 ---- */
function aiQuestionFacts(q, picked){
  var opts = (q.o || []).map(function(o, i){ return ARR[i] + '. ' + plain(o); }).join('\n');
  var pickIdx = picked ? ARR.indexOf(picked) : -1;
  var pickTxt = plain((q.o || [])[pickIdx] || '');
  var pickedLine;
  if(!picked) pickedLine = '学生还没作答，请像上课一样完整讲透。';
  else if(picked === q.a) pickedLine = '学生选了 ' + picked + '（' + pickTxt + '），选项正确：请确认他的判断思路对在哪，再指出这题最容易错成什么样。';
  else pickedLine = '学生选了 ' + picked + '（' + pickTxt + '），这是错误选项：请专门讲清他这一步理解偏在哪。';
  var imgs = ((String(q.q || '') + ' ' + String(q.e || '')).match(/\[\[?IMG:/g) || []).length;
  var head = '';
  if(q.g && q.gt){
    head += '本题是气象传真图/海图关联组题的第 ' + q.gi + '/' + q.gt + ' 小题，' +
      q.gt + ' 个小题共用同一批附图。\n';
    var gstem = plain(String(q.q || '').replace(/\[\[?IMG:[^\]]+\]\]?/g, '')).trim();
    if(gstem) head += '组题说明：' + gstem + '\n';
  }
  if(imgs) head += '本题带 ' + imgs + ' 张图（文字里不可见，请按该类图的标准判读规范讲）。\n';
  head += '小题问句：' + plain(q.sm ? q.sm : q.q) + '\n';
  head += '选项：\n' + opts + '\n';
  head += '正确答案：' + q.a + '（' + plain((q.o || [])[ARR.indexOf(q.a)] || '') + '）\n';
  head += pickedLine + '\n';
  head += '原题库解析（供参考，可改写，不要照抄）：' + plain(q.e || '无') + '\n';
  return head;
}
function aiPrompt(q, picked, extra, mode){
  var p;
  if(mode === 'long'){
    p = '你是一位带过十几年航海船员适任考试的辅导老师（三副/二副，沿海航区题库，按现行《海船船员适任考试大纲》讲课）。讲课要求：专业、具体、有数字有规则，不写客套话。\n\n';
    p += '把下面这道真题讲透，输出 700~1000 字，必须按以下小标题逐段写全：\n';
    p += '【考点定位】属于教材哪一章、考哪个能力点、真题里出现频率\n';
    p += '【题干拆解】逐句解释题干给的条件和限制，点明命题人埋的坑\n';
    p += '【逐项排除】A、B、C、D 每一项都要讲清为什么对、为什么错，不许跳过任何一项\n';
    p += '【正确答案】' + q.a + ' 成立的完整依据：定义、公式、规则条文、数值来源\n';
    p += '【图判读】本题带图时写：图上该看哪里（气压系统与等压线走向、锋面性质与移动、大风警报区〔GW〕范围、海图图式、方位距离量取、潮汐与水深标注等），并给出这类图的标准判读步骤；无图就写「本题无图」\n';
    p += '【记忆口诀】一句好记的口诀，或一张对比小表\n';
    p += '【易混延伸】最易混的另一个考点、这道题常见的变体问法\n\n';
    p += '硬要求：不复述题干原文、不写「简洁」「仅供参考」、不省略选项、不中途收尾。\n\n';
  } else {
    p = '你是一位航海船员适任考试的辅导老师（三副/二副，沿海航区，按现行适任考试大纲）。学生要简短好记，不要长篇。\n\n';
    p += '严格按下面四段输出，每段独占一行，行首必须带【】标题，不要开场白、不要复述题干、不要额外总结：\n';
    p += '【考点】核心知识点，一句话点破（15~30 字）\n';
    p += '【答案&辨析】正确答案是 ' + q.a + '，一句话说清依据；然后把错的选项逐个点一句错在哪（每个错项一句话，标明高频陷阱）\n';
    p += '【避雷】最容易记混、最容易踩坑的地方（1~2 句，直接说哪些选项/数字/条件会搞反）\n';
    p += '【速记】一句口诀，8~16 字，短、压韵、好背\n\n';
    p += '硬要求：全文 250 字以内；四段标题原样照写（考点 / 答案&辨析 / 避雷 / 速记）；不写「仅供参考」「希望对你有帮助」之类的废话；不复述题干原文。\n\n';
  }
  p += aiQuestionFacts(q, picked);
  p += '\n输出格式禁令（必须遵守）：不要用 markdown；不要用 ** 加粗、# 标题、- 列表、| 表格；'
     + '不要写 LaTeX（禁止 \\boxed、\\text、\\frac、\\sqrt 与 $ 符号）；公式直接用普通文字写，如 KM = KB + BM；'
     + '不要写 \\circ，角度直接写 °。\n';
  if(extra) p += '\n额外要求：' + extra;
  return p;
}
function aiFollowPrompt(q, picked, hist, ask){
  var p = '你是航海船员适任考试辅导老师，正在给一名学生讲解一道选择题。学生已经听过一遍讲解，现在追问。请用中文、条理清晰、尽量详尽：可分点、可举例、可给口诀、可补规则条文，不要客套。\n\n';
  p += aiQuestionFacts(q, picked);
  if(hist) p += '\n此前讲解要点（供你接着讲，不要重复）：' + String(hist).slice(-800) + '\n';
  p += '\n学生追问：' + ask + '\n';
  p += '\n输出格式禁令：不要 markdown、不要 ** 加粗、不要 # 标题、不要 LaTeX（\\boxed/\\frac/\\sqrt/$ 全禁），'
     + '公式与角度用普通文字和符号写（如 KM = KB + BM、30°）。\n';
  return p;
}

const AI_MODELS = ['openai','mistral','openai-fast'];
/* 常用厂商预设：点一下自动填好接口地址 + 默认模型，用户只要粘 Key。
   全部是 OpenAI 兼容格式（POST /chat/completions，Bearer 鉴权），换谁都能用。 */
var AI_PRESETS = [
  { n:'DeepSeek',  url:'https://api.deepseek.com/chat/completions', model:'deepseek-chat', site:'platform.deepseek.com' },
  { n:'硅基流动',  url:'https://api.siliconflow.cn/v1/chat/completions', model:'Qwen/Qwen2.5-7B-Instruct', site:'cloud.siliconflow.cn' },
  { n:'智谱GLM',   url:'https://open.bigmodel.cn/api/paas/v4/chat/completions', model:'glm-4-flash', site:'open.bigmodel.cn' },
  { n:'OpenAI',    url:'https://api.openai.com/v1/chat/completions', model:'gpt-4o-mini', site:'platform.openai.com' },
  { n:'Kimi',      url:'https://api.moonshot.cn/v1/chat/completions', model:'moonshot-v1-8k', site:'platform.moonshot.cn' },
  { n:'通义百炼',  url:'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model:'qwen-turbo', site:'bailian.console.aliyun.com' },
  { n:'OpenRouter',url:'https://openrouter.ai/api/v1/chat/completions', model:'openai/gpt-4o-mini', site:'openrouter.ai' }
];
/* 把 HTTP 状态码翻译成人话，别再让用户对着 401 发呆 */
function aiExplainStatus(status, body){
  var b = String(body || '').slice(0, 160);
  var tail = b ? ('\n服务器说：' + b) : '';
  if(status === 401 || status === 403) return 'Key 不对或没权限（HTTP ' + status + '）' + tail;
  if(status === 404) return '接口地址不对（HTTP 404）——多半是路径没写全，末尾要是 /chat/completions' + tail;
  if(status === 400) return '请求被拒（HTTP 400）——大概率模型名填错了' + tail;
  if(status === 402) return '余额不足（HTTP 402）' + tail;
  if(status === 429) return '限流或余额不足（HTTP 429）' + tail;
  if(status >= 500) return '服务端挂了（HTTP ' + status + '），跟你的 Key 无关' + tail;
  return 'HTTP ' + status + tail;
}
let _aiQueue = Promise.resolve();
/* 免费通道的 45 秒额度是按 IP 算的，且重启后仍有效 → 把上次请求时间写进 localStorage，别靠内存 */
const AI_GAP_KEY = '__aiLastAsk';
const AI_MIN_GAP = 55000;
function aiLastAskGet(){ try{ return parseInt(localStorage.getItem(AI_GAP_KEY)||'0',10)||0; }catch(e){ return 0; } }
function aiLastAskSet(t){ try{ localStorage.setItem(AI_GAP_KEY, String(t)); }catch(e){} }
var _aiConfMem = null;
function aiConf(){
  if(_aiConfMem) return _aiConfMem;
  var o = {};
  try{ o = JSON.parse(localStorage.getItem('__aiConf') || '{}') || {}; }catch(e){ o = {}; }
  /* mode: free = 内置免费通道，own = 自己的接口；缺省走免费，谁快用谁自己切 */
  if(o.mode !== 'free' && o.mode !== 'own') o.mode = 'free';
  _aiConfMem = o;
  return o;
}
function aiSaveConf(o){
  o = o || {};
  if(o.mode !== 'free' && o.mode !== 'own') o.mode = 'free';
  _aiConfMem = o;
  try{ localStorage.setItem('__aiConf', JSON.stringify(o)); return true; }catch(e){ return false; }
}
function aiWaitSecs(body){
  var m = String(body || '').match(/wait\s+(\d+)\s*second/i);
  if(!m) m = String(body || '').match(/(\d+)\s*seconds?/i);
  return m ? Math.min(90, parseInt(m[1], 10) + 2) : 20;
}
function aiTimeoutSignal(ms){
  try{
    if(typeof AbortSignal !== 'undefined' && AbortSignal.timeout) return AbortSignal.timeout(ms);
  }catch(e){}
  var ctl = new AbortController();
  setTimeout(function(){ ctl.abort(); }, ms);
  return ctl.signal;
}
/* ---- 通道 1：原生桥（异步：postStart 起线程，poll 取结果），没有 CORS、没有预检 ---- */
function aiHasNative(){
  try{
    var b = window.AndroidHttp;
    return !!(b && typeof b.postStart === 'function' && typeof b.poll === 'function');
  }catch(e){ return false; }
}
function aiNativePost(url, auth, body, timeoutMs){
  return new Promise(function(resolve, reject){
    var b = window.AndroidHttp;
    try{ b.postStart(url, auth, body); }
    catch(e){ reject(new Error('原生通道起不来：' + (e.message || e))); return; }
    var t0 = Date.now();
    var limit = timeoutMs || 95000;
    var timer = setInterval(function(){
      var s = '';
      try{ s = b.poll(); }catch(e){ clearInterval(timer); reject(e); return; }
      if(s && String(s).length){
        clearInterval(timer);
        resolve(String(s));
      }else if(Date.now() - t0 > limit){
        clearInterval(timer);
        reject(new Error('原生通道超时（' + Math.round(limit/1000) + ' 秒没回）'));
      }
    }, 260);
  });
}
function aiIsAnthropic(url){
  return /\/anthropic(\/|$)/i.test(url) || /\/v1\/messages$/i.test(url) || /\/messages$/i.test(url);
}
/* 地址规范化：不乱加后缀，Anthropic 风格走 /v1/messages，OpenAI 风格走 /chat/completions */
function aiNormUrl(raw){
  var url = String(raw || '').trim();
  if(!url) return 'https://api.deepseek.com/chat/completions';
  if(!/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
  url = url.replace(/\/+$/, '');
  if(aiIsAnthropic(url)){
    if(/\/messages$/i.test(url)) return url;
    if(/\/anthropic$/i.test(url)) return url + '/v1/messages';
    return url;
  }
  if(/\/chat\/completions$/i.test(url)) return url;
  if(/\/v\d+$/i.test(url)) return url + '/chat/completions';
  return url + '/chat/completions';
}
/* 从对话地址反推模型清单地址 */
function aiModelsUrl(raw){
  var u = String(raw || '').trim();
  if(!u) return '';
  if(!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  u = u.replace(/\/+$/, '');
  u = u.replace(/\/(chat\/completions|completions|v1\/messages|messages)$/i, '');
  if(/\/anthropic$/i.test(u)) return u + '/v1/models';
  if(/\/v\d+$/i.test(u)) return u + '/models';
  return u + '/v1/models';
}
async function aiZhipu(prompt, conf, onDelta, images){
  conf = conf || {};
  var IMGS = (images && images.length) ? images.filter(function(d){ return /^data:/i.test(String(d)); }) : null;
  var url = aiNormUrl(conf.url);
  var anth = aiIsAnthropic(url);
  var model = String(conf.model || '').trim() || (anth ? 'spark-x2.6' : 'deepseek-chat');
  var keyTxt = String(conf.key || '').trim();
  var hdrs = anth
    ? { 'Content-Type':'application/json', 'x-api-key': keyTxt, 'anthropic-version':'2023-06-01' }
    : { 'Content-Type':'application/json', 'Authorization': 'Bearer ' + keyTxt };
  var auth = hdrs['Authorization'] || hdrs['x-api-key'];

  /* 图片走多模态：OpenAI 系用 image_url，Anthropic 用 image/base64 */
  function mkContent(){
    if(!IMGS || !IMGS.length) return prompt;
    var arr = [{ type: 'text', text: prompt }];
    IMGS.forEach(function(d){
      var mm = /^data:([^;,]+)[^,]*,(.*)$/.exec(String(d));
      if(!mm) return;
      if(anth){
        arr.push({ type: 'image', source: { type: 'base64', media_type: mm[1], data: mm[2] } });
      }else{
        arr.push({ type: 'image_url', image_url: { url: String(d) } });
      }
    });
    return arr;
  }
  function mkBody(noThink, stream){
    var o = anth ? {
      model: model,
      max_tokens: 4000,
      stream: !!stream,
      messages: [{ role: 'user', content: mkContent() }]
    } : {
      model: model,
      temperature: 0.6,
      max_tokens: 8000,
      stream: !!stream,
      messages: [{ role: 'user', content: mkContent() }]
    };
    /* 推理模型的思考链会吃掉 max_tokens，正文一个字都出不来（finish_reason=length）。
       重试时把各家关思考的开关全带上，能识别的就关掉。 */
    if(noThink && !anth){
      o.reasoning_effort = 'none';
      o.enable_thinking = false;
      o.chat_template_kwargs = { enable_thinking: false };
    }
    return JSON.stringify(o);
  }

  async function once(noThink, onStream){
    var useStream = !!onStream && !aiHasNative();
    var body = mkBody(noThink, useStream);
    if(aiHasNative()){
      var res = await aiNativePost(url, auth, body, 120000);
      var obj;
      try{ obj = JSON.parse(String(res)); }catch(e){ throw new Error('原生通道返回非法：' + String(res).slice(0, 120)); }
      if(obj && obj.__err) throw new Error(String(obj.__err).slice(0, 180));
      var st = obj && obj.__status ? parseInt(obj.__status, 10) : 200;
      var rb = obj && obj.__body != null ? String(obj.__body) : '';
      if(st < 200 || st >= 300) throw new Error(aiExplainStatus(st, rb));
      return aiPickText(rb);
    }
    /* ---- 通道 2：fetch（依赖服务商 CORS） ---- */
    var r;
    try{
      r = await fetch(url, {
        method:'POST',
        headers: hdrs,
        body: body,
        signal: aiTimeoutSignal(120000)
      });
    }catch(e){
      var msg = (e && e.message) || String(e);
      if(e && e.name === 'AbortError') throw new Error('请求超时（120 秒没回）');
      if(/Failed to fetch|NetworkError|Load failed/i.test(msg))
        throw new Error('连不上：这个厂商没开浏览器跨域（CORS）。换 DeepSeek / 硅基流动 / 通义 / Kimi / OpenRouter，或装带原生桥的版本');
      throw new Error('连不上：' + msg);
    }
    if(!r.ok){ var eb = await r.text().catch(function(){ return ''; }); throw new Error(aiExplainStatus(r.status, eb)); }
    /* 流式：边收边喂 onStream，正文第一句几秒就出来，不用干等整段生成完 */
    if(useStream && r.body && r.body.getReader){
      var ct = '';
      try{ ct = (r.headers && r.headers.get && r.headers.get('content-type')) || ''; }catch(_){}
      if(/event-stream/i.test(ct)){
        var reader = r.body.getReader(), dec = new TextDecoder('utf-8');
        var bufS = '', text = '', reason = '';
        for(;;){
          var step = await reader.read();
          if(step.done) break;
          bufS += dec.decode(step.value, { stream: true });
          var lines = bufS.split(/\r?\n/);
          bufS = lines.pop();
          for(var i = 0; i < lines.length; i++){
            var mm = lines[i].match(/^\s*data:\s*(.*)$/);
            if(!mm) continue;
            var pl = mm[1].trim();
            if(!pl || pl === '[DONE]') continue;
            var oj;
            try{ oj = JSON.parse(pl); }catch(_){ continue; }
            var dl = (oj.choices && oj.choices[0] && (oj.choices[0].delta || {})) || {};
            if(dl.content){ text += dl.content; try{ onStream(text); }catch(_){} }
            if(dl.reasoning_content) reason += dl.reasoning_content;
          }
        }
        if(String(text).trim()) return String(text).trim();
        if(String(reason).trim()) return '【模型只输出了思考过程，正文被截断】\n' + String(reason).trim();
        throw new Error('流式没有正文，模型把预算全花在思考上');
      }
    }
    var raw = await r.text().catch(function(){ return ''; });
    return aiPickText(raw);
  }

  var TRUNC = /^【模型只输出了思考过程/;
  var out;
  try{
    out = await once(false, onDelta);
  }catch(e){
    var m = String((e && e.message) || e);
    if(/思考过程|返回为空|预算|reasoning|流式/i.test(m)) return await once(true, null);
    throw e;
  }
  /* 正文被思考吃光 → 关掉思考再要一次；还不行就把思考内容交出去 */
  if(TRUNC.test(out)){
    try{
      var out2 = await once(true, null);
      if(!TRUNC.test(out2)) return out2;
    }catch(_){}
  }
  return out;
}
/* 从各家可能的返回结构里抠出正文 */
function aiPickText(raw){
  var s = String(raw == null ? '' : raw);
  /* 有的中转站无视 stream:false 硬吐 SSE，先按流式拼一遍 */
  if(/^\s*data:\s*\{/m.test(s) || /\ndata:\s*\{/.test(s)){
    var buf = '', rs0 = '', saw = false;
    s.split(/\r?\n/).forEach(function(line){
      var m = line.match(/^\s*data:\s*(.*)$/);
      if(!m) return;
      var payload = m[1].trim();
      if(!payload || payload === '[DONE]') return;
      var o;
      try{ o = JSON.parse(payload); }catch(_){ return; }
      saw = true;
      var d = (o.choices && o.choices[0] && (o.choices[0].delta || {})) || {};
      if(d.content) buf += d.content;
      if(d.reasoning_content) rs0 += d.reasoning_content;
    });
    if(buf.trim()) return buf.trim();
    if(rs0.trim()) return '【模型只输出了思考过程，正文被 max_tokens 截断】\n' + rs0.trim();
    if(saw) throw new Error('流式返回里没有正文，模型把预算全用在思考上了；把 max_tokens 调大或换非推理模型');
  }
  var j;
  try{ j = JSON.parse(s); }catch(e){ throw new Error('返回不是 JSON：' + s.slice(0, 140)); }
  if(j && j.error) throw new Error('模型报错：' + String(j.error.message || JSON.stringify(j.error)).slice(0, 140));
  var t = '';
  if(j && j.choices && j.choices[0]){
    var c = j.choices[0];
    var msg = c.message || c.delta || {};
    t = msg.content || c.text || '';
    var rc = msg.reasoning_content || msg.reasoning || '';
    /* 推理模型：思考预算吃满，正文还没开始 —— 把思考内容吐出来，别只报"为空" */
    if(!String(t).trim() && String(rc).trim()){
      t = '【模型只输出了思考过程，正文被 max_tokens 截断】\n' + String(rc).trim();
    }
  }
  if(!t && j && j.candidates && j.candidates[0] && j.candidates[0].content)
    t = (j.candidates[0].content.parts || []).map(function(p){ return p.text || ''; }).join('');
  if(!t && j && j.content && j.content[0] && j.content[0].text) t = j.content[0].text;
  if(!String(t).trim()) throw new Error('模型返回为空：' + s.slice(0, 160));
  return String(t).trim();
}
/* ================= 附件解析：图片压成 dataURL、文档抠成纯文本 ================= */
function aiInflateRaw(bytes){
  if(typeof DecompressionStream === 'undefined') return Promise.reject(new Error('这版 WebView 不带解压，换 .txt 或截图'));
  var s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(s).arrayBuffer().then(function(b){ return new Uint8Array(b); });
}
function aiInflateZlib(bytes){
  if(typeof DecompressionStream === 'undefined') return Promise.reject(new Error('这版 WebView 不带解压'));
  var s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Response(s).arrayBuffer().then(function(b){ return new Uint8Array(b); });
}
function aiReadImage(file){
  return new Promise(function(resolve, reject){
    var fr = new FileReader();
    fr.onerror = function(){ reject(new Error('图片读不出来')); };
    fr.onload = function(){
      var img = new Image();
      img.onerror = function(){ reject(new Error('这张图打不开')); };
      img.onload = function(){
        var MAX = 1280;
        var w = img.naturalWidth || img.width || MAX;
        var h = img.naturalHeight || img.height || MAX;
        var sc = Math.min(1, MAX / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
        var cv = document.createElement('canvas');
        cv.width = cw; cv.height = ch;
        var cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch);
        cx.drawImage(img, 0, 0, cw, ch);
        var url = '';
        try{ url = cv.toDataURL('image/jpeg', 0.82); }catch(_){ url = String(fr.result || ''); }
        if(!url) { reject(new Error('图片转不出来')); return; }
        resolve({ kind:'image', name: file.name || '图片', dataUrl: url, w: cw, h: ch });
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function aiReadTextFile(file){
  return new Promise(function(resolve, reject){
    var fr = new FileReader();
    fr.onerror = function(){ reject(new Error('文件读不出来')); };
    fr.onload = function(){ resolve(String(fr.result || '')); };
    fr.readAsText(file, 'utf-8');
  });
}
function aiXmlToText(xml){
  var s = String(xml || '');
  s = s.replace(/<w:tab[^>]*\/>/g, '\t');
  s = s.replace(/<w:br[^>]*\/>/g, '\n');
  s = s.replace(/<\/w:p>/g, '\n');
  s = s.replace(/<[^>]+>/g, '');
  var ENT = [['&'+'lt;','<'],['&'+'gt;','>'],['&'+'quot;','"'],['&'+'apos;',"'"],['&'+'amp;','&']];
  for(var ei = 0; ei < ENT.length; ei++){ s = s.split(ENT[ei][0]).join(ENT[ei][1]); }
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}
async function aiDocxText(file){
  var u8 = new Uint8Array(await file.arrayBuffer());
  var dv = new DataView(u8.buffer);
  var eocd = -1;
  for(var i = u8.length - 22; i >= 0 && i > u8.length - 70000; i--){
    if(dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
  }
  if(eocd < 0) throw new Error('不是标准 docx');
  var cnt = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true);
  var p = off, hit = null;
  for(var k = 0; k < cnt; k++){
    if(dv.getUint32(p, true) !== 0x02014b50) break;
    var nlen = dv.getUint16(p + 28, true);
    var elen = dv.getUint16(p + 30, true);
    var clen = dv.getUint16(p + 32, true);
    var nm = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    if(nm === 'word/document.xml'){
      hit = { method: dv.getUint16(p + 10, true), lho: dv.getUint32(p + 42, true) };
      break;
    }
    p += 46 + nlen + elen + clen;
  }
  if(!hit) throw new Error('docx 里没找到正文');
  var lp = hit.lho;
  if(dv.getUint32(lp, true) !== 0x04034b50) throw new Error('docx 结构损坏');
  var lnl = dv.getUint16(lp + 26, true), lel = dv.getUint16(lp + 28, true);
  var csize = dv.getUint32(lp + 18, true);
  var dstart = lp + 30 + lnl + lel;
  var comp = u8.subarray(dstart, dstart + csize);
  var plain = (hit.method === 0) ? comp : await aiInflateRaw(comp);
  var txt = aiXmlToText(new TextDecoder('utf-8').decode(plain));
  if(!txt) throw new Error('docx 正文是空的');
  return txt;
}
async function aiPdfText(file){
  var u8 = new Uint8Array(await file.arrayBuffer());
  var raw = new TextDecoder('iso-8859-1').decode(u8);
  var pieces = [], pos = 0, guard = 0;
  while(guard++ < 400){
    var s = raw.indexOf('stream', pos);
    if(s < 0) break;
    var q = s + 6;
    if(raw.substr(q, 2) === '\r\n') q += 2;
    else if(raw[q] === '\n' || raw[q] === '\r') q += 1;
    var e = raw.indexOf('endstream', q);
    if(e < 0) break;
    pos = e + 9;
    var chunk = u8.subarray(q, e);
    var txt = '';
    try{
      txt = new TextDecoder('utf-8', { fatal: false }).decode(await aiInflateZlib(chunk));
    }catch(_){ txt = raw.slice(q, e); }
    if(!/(Tj|TJ)\b/.test(txt)) continue;
    var piece = '', re = /\((?:\\.|[^\\()])*\)/g, mm;
    while((mm = re.exec(txt))){
      piece += mm[0].slice(1, -1)
        .replace(/\\([nrtbf()\\])/g, function(_, c){ return ({ n:'\n', r:'\r', t:'\t', b:'\b', f:'\f' })[c] || c; })
        .replace(/\\([0-7]{1,3})/g, function(_, o){ return String.fromCharCode(parseInt(o, 8)); });
    }
    if(piece.trim()) pieces.push(piece.trim());
  }
  var out = pieces.join('\n').replace(/[ \t]{3,}/g, ' ').trim();
  if(out.replace(/\s/g, '').length < 20) throw new Error('这 PDF 的字是图形或特殊编码，抠不出文字，截个图发更靠谱');
  return out;
}
async function aiPickAttachment(file){
  var name = file.name || '文件';
  var mt = String(file.type || '');
  if(/^image\//i.test(mt) || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(name)) return await aiReadImage(file);
  if(/\.docx$/i.test(name)) return { kind:'doc', name:name, text: await aiDocxText(file) };
  if(/\.pdf$/i.test(name))  return { kind:'doc', name:name, text: await aiPdfText(file) };
  if(/\.doc$/i.test(name))  throw new Error('老式 .doc 读不了，用 Word 另存成 .docx 再传');
  if(/\.(xlsx|xls)$/i.test(name)) throw new Error('表格请另存为 .csv 再传');
  if(/\.(zip|rar|7z|apk|mp4|mp3)$/i.test(name)) throw new Error('这种文件读不出文字，换成图片或文本');
  var txt = await aiReadTextFile(file);
  if(!txt.trim()) throw new Error('文件是空的');
  return { kind:'doc', name:name, text: txt };
}
/* ================= 免费通道：多源故障转移 ================= */
/* 免费源池：按优先级排列，任一失败就切下一个。
   设计原则：
   1) /openai 是 Pollinations 唯一还活着的 JSON 接口，GET / 已基本 402
   2) 每个失败都记入熔断表，10 分钟内不再重试，避免每次都白等
   3) 指数退避：1s → 2s → 4s，最多 3 轮
   4) 402/429 限流不等于坏了，只降权不熔断 */
var AI_FREE_SOURCES = [
  {
    id: 'pol-openai-fast',
    kind: 'openai',
    url: 'https://text.pollinations.ai/openai',
    model: 'openai-fast',
    weight: 100
  },
  {
    id: 'pol-openai',
    kind: 'openai',
    url: 'https://text.pollinations.ai/openai',
    model: 'openai',
    weight: 80
  },
  {
    id: 'pol-plain',
    kind: 'plain',
    url: 'https://text.pollinations.ai/',
    model: '',
    weight: 60
  }
];

/* 熔断表：{ sourceId: 到期时间戳 } */
var AI_BREAK_KEY = '__aiBreaks';
function aiBreaks(){
  try{ return JSON.parse(localStorage.getItem(AI_BREAK_KEY) || '{}') || {}; }catch(e){ return {}; }
}
function aiBreakSet(id, ms){
  try{
    var o = aiBreaks(); o[id] = Date.now() + ms;
    localStorage.setItem(AI_BREAK_KEY, JSON.stringify(o));
  }catch(e){}
}
function aiBreakGet(id){
  var o = aiBreaks(), t = o[id] || 0;
  return t > Date.now() ? t - Date.now() : 0;
}

/* 从各种错误体里尽量抽出“还需等几秒” */
function aiWaitSecs(body){
  var m = String(body || '').match(/wait\s+(\d+)\s*second/i);
  if(!m) m = String(body || '').match(/(\d+)\s*seconds?/i);
  if(!m) m = String(body || '').match(/retry[_\s-]*after[^\d]*(\d+)/i);
  return m ? Math.min(120, parseInt(m[1], 10) + 2) : 0;
}

/* 单个源发一次请求。返回 {ok, text} 或抛错，错里带 status / wait */
async function aiTrySource(src, prompt, timeoutMs){
  var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var timer = ctl ? setTimeout(function(){ try{ ctl.abort(); }catch(_){} }, timeoutMs) : null;
  try{
    var r, t;
    if(src.kind === 'openai'){
      r = await fetch(src.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: src.model, messages: [{ role: 'user', content: prompt }] }),
        signal: ctl ? ctl.signal : undefined
      });
    }else{
      r = await fetch(src.url + encodeURIComponent(prompt), {
        method: 'GET',
        signal: ctl ? ctl.signal : undefined
      });
    }
    if(timer){ clearTimeout(timer); timer = null; }

    if(!r.ok){
      var body = await r.text().catch(function(){ return ''; });
      var e = new Error('HTTP ' + r.status);
      e.status = r.status;
      e.wait = aiWaitSecs(body);
      throw e;
    }

    if(src.kind === 'openai'){
      var j = await r.json();
      if(j && j.error){
        var e2 = new Error(String(j.error.message || j.error).slice(0, 120));
        e2.status = 429; e2.wait = aiWaitSecs(JSON.stringify(j));
        throw e2;
      }
      var txt = j && j.choices && j.choices[0] && j.choices[0].message
              && j.choices[0].message.content;
      if(!txt || !String(txt).trim()) throw new Error('空回复');
      return String(txt).trim();
    }

    var plain = await r.text();
    if(!plain || !String(plain).trim()) throw new Error('空回复');
    if(/^\s*\{/.test(plain)){
      try{
        var jj = JSON.parse(plain);
        var t2 = jj.choices && jj.choices[0] && jj.choices[0].message && jj.choices[0].message.content;
        if(t2) return String(t2).trim();
        if(jj.error) throw new Error(String(jj.error).slice(0, 80));
      }catch(_){}
    }
    return String(plain).trim();
  }finally{
    if(timer) clearTimeout(timer);
  }
}

/* 主入口：遍历源池 + 多轮重试 */
async function aiFreeFetch(prompt, onDelta){
  var order = AI_FREE_SOURCES.slice().sort(function(a, b){ return b.weight - a.weight; });
  var lastErr = null, rateLimited = false;

  for(var round = 0; round < 3; round++){
    var anyTried = false;

    for(var i = 0; i < order.length; i++){
      var src = order[i];
      var brk = aiBreakGet(src.id);
      if(brk > 0) continue;      /* 熔断中，直接跳 */
      anyTried = true;
      try{
        var out = await aiTrySource(src, prompt, 60000);
        if(out){
          /* 成功：清熔断 + 提权 */
          aiBreakSet(src.id, 0);
          src.weight = Math.min(200, src.weight + 5);
          return out;
        }
      }catch(e){
        lastErr = e;
        var st = e && e.status;
        if(st === 402 || st === 429){
          rateLimited = true;
          /* 限流：短熔断，按服务器给的等待时间或 30s */
          aiBreakSet(src.id, Math.max((e.wait ? e.wait : 45), 45) * 1000);
        }else if(st >= 500 || st === 0 || st === undefined){
          /* 服务端故障 / 网络错：长熔断 10 分钟 */
          aiBreakSet(src.id, 180000);
        }else{
          /* 400 等：这个源对这个 prompt 不感冒，短熔断 2 分钟 */
          aiBreakSet(src.id, 120000);
        }
      }
    }

    /* 本轮全废：还有下一轮就退回退避 */
    if(round < 2){
      var backoff = [3, 8][round] || 8;
      if(anyTried) backoff = backoff;
      try{ if(window.__aiWaitNotify) window.__aiWaitNotify(backoff); }catch(_){}
      await new Promise(function(res){ setTimeout(res, backoff * 1000); });
      /* 清短熔断，给下一轮机会 */
      var o = aiBreaks();
      var now = Date.now();
      Object.keys(o).forEach(function(k){
        if(o[k] - now < 120000) delete o[k];
      });
      try{ localStorage.setItem(AI_BREAK_KEY, JSON.stringify(o)); }catch(_){}
    }
  }

  if(rateLimited) throw new Error('免费通道全局限流中，已自动重试 3 轮。\n建议：等 1~2 分钟再点，或长按「AI」填入自己的模型 Key（智谱 glm-4-flash 永久免费）');
  throw new Error((lastErr && lastErr.message) || '免费通道暂不可用，已自动重试 3 轮。建议换自己的 Key。');
}


async function aiFetch(prompt, onDelta, images){
  var conf = aiConf();
  var __t0 = Date.now();
  /* 自己的接口：不排队、不吃 45 秒门槛，有多少并发给多少并发，越快越好 */
  if(conf.mode !== 'free' && conf.key){
    try{
      var __o = await aiZhipu(prompt, conf, onDelta, images);
      window.__aiLastMs = Date.now() - __t0;
      return __o;
    }catch(__e1){
      window.__aiLastMs = -1;
      throw __e1;
    }
  }
  /* 内置免费通道不吃图片输入（实测上游直接 400 does not support image input），
     把情况写进提示词，让模型自己第一句就跟用户讲清楚，别假装看了 */
  if(images && images.length){
    prompt = prompt + '\n\n【我上传了 ' + images.length + ' 张图片，但当前是内置免费通道，看不了图。请第一句就告诉我：去「AI 设置」换成自己的模型（能看图的有 gpt-4o / qwen-vl-max / glm-4v / gemini-2.0-flash）再发一次。然后先按文字部分尽力回答。】';
  }
  /* 免费通道：多源故障转移 + 熔断 + 指数退避，不再卡 55 秒硬门槛 */
  var run = async function(){
    aiLastAskSet(Date.now());
    return await aiFreeFetch(prompt, onDelta);
  };
  var result = _aiQueue.then(run, run);
  _aiQueue = result.catch(function(){});
  try{
    var __out = await result;
    window.__aiLastMs = Date.now() - __t0;
    return __out;
  }catch(__e){
    window.__aiLastMs = -1;
    throw __e;
  }
}
function aiConfigSheet(){
  aiStyle();
  var conf = aiConf();
  sheet('⚙️ AI 模型设置',(card, mask)=>{
    var tip = document.createElement('div');
    tip.style.cssText = 'font-size:12px;line-height:1.7;color:var(--sub);margin-bottom:10px';
    tip.innerHTML = '一个通用 OpenAI 接口配置，谁家都能填。<br>' +
      '留空 = 内置免费通道（多源自动切换，失败自动重试 3 轮）；填地址 + 模型 + Key = 直连你自己的模型，不排队、讲得长、还能看图。免费通道已不稳定，推荐填 Key（智谱 glm-4-flash 永久免费）。';
    card.appendChild(tip);

    /* 跨域自检：探一个确定不返回 CORS 头的地址（智谱 401 但能拿到响应就说明跨域没被拦） */
    var corsBox = document.createElement('div');
    corsBox.style.cssText = 'font-size:11px;line-height:1.6;color:var(--sub);margin-bottom:10px';
    corsBox.textContent = '跨域检测中…';
    card.appendChild(corsBox);
    (async function(){
      try{
        await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
          method:'POST', headers:{'Content-Type':'application/json'}, body:'{"model":"glm-4-flash"}'
        });
        corsBox.style.color = '#2e9e5b';
        corsBox.textContent = '✅ 跨域已放开：任何厂商、任何接口地址都能直连，只填地址 + 模型 + Key';
      }catch(e){
        var m = String((e && e.message) || e);
        if(/Failed to fetch|Load failed|NetworkError/i.test(m)){
          corsBox.style.color = '#e05555';
          corsBox.textContent = '⚠️ 跨域被浏览器拦：只能连放行跨域的厂商（DeepSeek / 硅基流动 / 通义 / OpenRouter），其它要走原生通道';
        }else{
          corsBox.textContent = '跨域正常（服务器已响应：' + m.slice(0, 50) + '）';
        }
      }
    })();

    var iKey = document.createElement('input');
    iKey.type = 'text'; iKey.placeholder = '模型 Key';
    iKey.value = conf.key || '';
    iKey.style.cssText = 'width:100%;height:44px;border-radius:11px;border:1px solid var(--line);background:var(--bg);color:var(--text);padding:0 11px;font-size:13px;margin-bottom:9px';
    var iModel = document.createElement('input');
    iModel.type = 'text'; iModel.placeholder = '模型名（点「拉取」，或手填 deepseek-chat）';
    iModel.value = conf.model || '';
    iModel.style.cssText = iKey.style.cssText + ';margin-bottom:0;flex:1;min-width:0';
    var iUrl = document.createElement('input');
    iUrl.type = 'text'; iUrl.placeholder = '接口地址（如 https://api.deepseek.com/chat/completions）';
    iUrl.value = conf.url || '';
    iUrl.style.cssText = iKey.style.cssText;

    /* 模式切换：内置免费 / 自己的接口 */
    var mode = conf.mode || (conf.key ? 'own' : 'free');
    var seg = document.createElement('div');
    seg.style.cssText = 'display:flex;gap:8px;margin-bottom:10px';
    var bFree = document.createElement('button');
    var bOwn = document.createElement('button');
    [bFree, bOwn].forEach(function(b){
      b.className = 'btn';
      b.style.cssText = 'flex:1;height:40px;font-size:13px;border-radius:11px';
      seg.appendChild(b);
    });
    bFree.textContent = '内置免费通道';
    bOwn.textContent = '自己的接口';
    card.appendChild(seg);

    /* 模型拉取 */
    var pull = document.createElement('button');
    pull.className = 'btn btn-default';
    pull.textContent = '拉取';
    pull.style.cssText = 'flex:0 0 auto;height:44px;padding:0 13px;font-size:12px';
    var mList = document.createElement('div');
    mList.style.cssText = 'display:none;max-height:190px;overflow:auto;border:1px solid var(--line);border-radius:11px;margin-bottom:9px;padding:4px;background:var(--bg)';

    function paintMode(){
      bFree.className = 'btn ' + (mode === 'free' ? 'btn-primary' : 'btn-default');
      bOwn.className = 'btn ' + (mode === 'own' ? 'btn-primary' : 'btn-default');
      var off = (mode === 'free');
      [iUrl, iModel, iKey, pull].forEach(function(el){
        el.disabled = off;
        el.style.opacity = off ? 0.45 : 1;
      });
    }
    bFree.onclick = function(){ mode = 'free'; paintMode(); };
    bOwn.onclick = function(){ mode = 'own'; paintMode(); };

    pull.onclick = async function(){
      var u = iUrl.value.trim(), k = iKey.value.trim();
      if(!u){ toast('先填接口地址'); return; }
      var mu = aiModelsUrl(u);
      var old = ((pull.textContent === '拉取' || /^\d+ 个$/.test(pull.textContent)) ? '拉取' : pull.textContent);
      pull.disabled = true; pull.textContent = '拉取中';
      mList.style.display = 'none';
      try{
        var anth = aiIsAnthropic(u);
        var h = anth
          ? { 'x-api-key': k, 'anthropic-version': '2023-06-01' }
          : { 'Authorization': 'Bearer ' + k };
        var r = await fetch(mu, { headers: h });
        var raw = await r.text();
        if(!r.ok) throw new Error('HTTP ' + r.status + ' ' + String(raw).slice(0, 100));
        var j = JSON.parse(raw);
        var arr = j.data || j.models || j.result || j.list || [];
        var ids = arr.map(function(x){
          return typeof x === 'string' ? x : (x.id || x.name || x.model || '');
        }).filter(Boolean);
        if(!ids.length) throw new Error('返回里没有模型字段');
        mList.innerHTML = '';
        ids.slice(0, 300).forEach(function(id){
          var b = document.createElement('div');
          b.textContent = id;
          b.style.cssText = 'padding:9px 10px;font-size:12px;border-radius:8px;cursor:pointer;word-break:break-all';
          b.onclick = function(){
            iModel.value = id;
            mList.style.display = 'none';
            try{ toast('已选 ' + id); }catch(_){}
          };
          mList.appendChild(b);
        });
        mList.style.display = 'block';
        pull.textContent = ids.length + ' 个';
        setTimeout(function(){ pull.textContent = '拉取'; }, 2000);
      }catch(e){
        pull.textContent = old;
        toast('拉取失败：' + String((e && e.message) || e).slice(0, 80));
      }finally{
        pull.disabled = (mode === 'free');
        if(pull.textContent === '拉取中') pull.textContent = '拉取';
      }
    };

    var mRow = document.createElement('div');
    mRow.style.cssText = 'display:flex;gap:8px;align-items:stretch;margin-bottom:9px';
    mRow.appendChild(iModel); mRow.appendChild(pull);

    var hint = document.createElement('div');
    hint.style.cssText = 'font-size:11px;line-height:1.6;color:var(--sub);margin-top:2px';
    hint.innerHTML = '只填域名也行，会自动补 /chat/completions。' +
      '支持任何 OpenAI 兼容接口（DeepSeek / 硅基流动 / 通义 / Kimi / OpenAI / OpenRouter / 自建中转站）。';
    card.appendChild(iUrl); card.appendChild(mRow); card.appendChild(mList); card.appendChild(iKey); card.appendChild(hint);
    paintMode();

    var row = document.createElement('div');
    row.className = 'pfoot'; row.style.marginTop = '12px';
    var ok = document.createElement('button'); ok.className = 'btn btn-primary'; ok.textContent = '保存';
    var test = document.createElement('button'); test.className = 'btn btn-default'; test.textContent = '测一下';
    var cancel = document.createElement('button'); cancel.className = 'btn btn-default'; cancel.textContent = '取消';
    cancel.onclick = ()=>mask.remove();
    ok.onclick = ()=>{
      var k = iKey.value.trim();
      aiSaveConf({ mode: mode, key: k, model: iModel.value.trim(), url: iUrl.value.trim() });
      if(mode === 'free' || !k) toast('已切到内置免费通道');
      else toast('已切到自己的模型：' + (iModel.value.trim() || '默认模型'));
      mask.remove();
    };
    var resBox = document.createElement('div');
    resBox.style.cssText = 'display:none;font-size:12px;line-height:1.65;margin-top:10px;padding:10px 11px;border-radius:11px;border:1px solid var(--line);background:var(--bg);color:var(--text);white-space:pre-wrap;word-break:break-all;max-height:200px;overflow:auto';
    function showRes(ok, text){
      resBox.style.display = 'block';
      resBox.style.borderColor = ok ? '#2e9e5b' : '#e05555';
      resBox.textContent = text;
    }
    test.onclick = async ()=>{
      var k = iKey.value.trim();
      if(!k){ showRes(false, '先填 Key 再测。\n留空保存就是继续用免费通道。'); return; }
      var c = { mode: 'own', key: k, model: iModel.value.trim(), url: iUrl.value.trim() };
      test.disabled = true; test.textContent = '测试中…';
      showRes(true, '正在请求 ' + (c.url || '(默认地址)') + ' …');
      try{
        var t = await aiZhipu('用一句话说明你是哪个模型。', c);
        showRes(true, '✅ 通了\n模型回复：' + String(t).slice(0, 300));
      }catch(e){
        showRes(false, '❌ 没通\n' + String((e && e.message) || e) + '\n\n排查顺序：\n1. Key 是不是复制全了（前后别带空格）\n2. 模型名对不对（点上面厂商按钮会自动填）\n3. 该账号有没有余额 / 有没有开通这个模型\n4. 地址末尾要是 /chat/completions');
      }
      finally{ test.disabled = false; test.textContent = '测一下'; }
    };
    row.appendChild(test); row.appendChild(cancel); row.appendChild(ok);
    card.appendChild(row);
    card.appendChild(resBox);
  });
}
function askAITeach(opts){
  const longMode = !!(opts && opts.long);
  const item = curItem(); if(!item) return;
const q = item.q, picked = pickedOf(item);
   /* 缓存必须按通道隔离：免费通道生成的短答案不能冒充自有模型的答案 */
   const _chan = (function(){ var c = aiConf(); return (c.mode !== 'free' && c.key) ? 'own' : 'free'; })();
   const key = item.k + '|' + q.i + '|' + (longMode ? 'long' : 'short4') + '|' + _chan;
  aiStyle();
  sheet('🤖 AI 老师讲解',(card, mask)=>{
    /* 顶部抓手：上下拖直接调面板高度，比例记进 localStorage；双击回默认 80%。
       上手柄而不是让用户猜——题在背后露多少，自己拖一下最准。 */
    (function(){
      const GRIP_KEY = '__aiSheetH';
      const vh = ()=> (window.innerHeight || document.documentElement.clientHeight || 800);
      const clamp = v=> Math.min(0.95, Math.max(0.40, v));
      let ratio = 0.80;
      try{
        const saved = parseFloat(localStorage.getItem(GRIP_KEY));
        if(isFinite(saved) && saved > 0.2) ratio = clamp(saved);
      }catch(_){}
      const apply = r=>{
        ratio = clamp(r);
        card.style.height = (ratio*100).toFixed(2)+'vh';
        card.style.maxHeight = card.style.height;
      };
      const grip = document.createElement('div');
      grip.className = 'ai-grip';
      grip.innerHTML = '<i></i>';
      card.insertBefore(grip, card.firstChild);
      apply(ratio);

      let sy = 0, sh = 0, dragging = false;
      grip.addEventListener('pointerdown', e=>{
        dragging = true; sy = e.clientY;
        sh = card.getBoundingClientRect().height;
        card.classList.add('dragging');
        try{ grip.setPointerCapture(e.pointerId); }catch(_){}
        e.preventDefault();
      });
      grip.addEventListener('pointermove', e=>{
        if(!dragging) return;
        apply((sh + (sy - e.clientY)) / vh());   /* 往上拖 = 变高 */
        e.preventDefault();
      });
      const endDrag = e=>{
        if(!dragging) return;
        dragging = false;
        card.classList.remove('dragging');
        try{ grip.releasePointerCapture(e.pointerId); }catch(_){}
        try{ localStorage.setItem(GRIP_KEY, ratio.toFixed(3)); }catch(_){}
      };
      grip.addEventListener('pointerup', endDrag);
      grip.addEventListener('pointercancel', endDrag);
      grip.addEventListener('dblclick', ()=>{
        apply(0.80);
        try{ localStorage.setItem(GRIP_KEY, '0.800'); }catch(_){}
        toast('面板高度已复位');
      });
    })();

    const body = document.createElement('div'); body.className = 'ai-body';
    const box = document.createElement('div'); box.className = 'ai-text';
    /* 追问区：多行输入框占满宽度，下面一行追问按钮，再下一行朗读/知道了 */
    const follow = document.createElement('div'); follow.className = 'ai-follow';
    const fin = document.createElement('textarea');
    fin.rows = 3;
    fin.autocomplete = 'off';
    fin.placeholder = '听不懂就追问，例如「A 为什么不对」「KM 和 GM 什么区别」';
    fin.className = 'ai-input';

    const fbtn = document.createElement('button');
    fbtn.className = 'btn btn-primary ai-send';
    fbtn.textContent = '追问';
    const row = document.createElement('div'); row.className = 'ai-foot-row';
    const spk = document.createElement('button'); spk.className = 'btn btn-default'; spk.textContent = '朗读';
    const close = document.createElement('button'); close.className = 'btn btn-default'; close.textContent = '知道了';
    close.onclick = ()=>mask.remove();
    row.appendChild(spk); row.appendChild(close);
    follow.appendChild(fin); follow.appendChild(fbtn);

    body.appendChild(box); body.appendChild(follow);
    card.appendChild(body); card.appendChild(row);

    let full = '', busy = false;
    /* 免费通道每分钟只给一次，排队时把剩余秒数写在面板上，而不是让人以为网络坏了 */
    let _waitLeft = 0, _waitTimer = null;
    window.__aiWaitNotify = function(sec){
      if(!sec || sec <= 0) return;
      _waitLeft = sec;
      clearInterval(_waitTimer);
      const draw = function(){
        if(_waitLeft <= 0){ clearInterval(_waitTimer); return; }
        if(busy && !full){
          box.innerHTML = '<div class="ai-loading"><span class="ai-spin"></span>免费通道排队中…<small>还差 ' 
            + _waitLeft + ' 秒（免费额度约 45 秒/次，按 IP 算，与型号无关）<br>不想等：长按左上角「AI」填自己的模型 Key</small></div>';
        }
        _waitLeft--;
      };
      draw();
      _waitTimer = setInterval(draw, 1000);
    };
    function chanTag(){
      var c = aiConf();
      var t = (window.__aiLastMs > 0) ? (' · ' + (window.__aiLastMs / 1000).toFixed(1) + ' 秒') : '';
      if(c.mode !== 'free' && c.key){
        var host = String(c.url || '默认地址').replace(/^https?:\/\//i, '').split('/')[0];
        return '⚡ 自己的模型：' + (c.model || '默认') + ' · ' + host + t;
      }
      return '🐢 内置免费通道（约 45 秒一次）' + t;
    }
    function paint(){
      box.innerHTML = aiMarkup(full) + '<div class="ai-foot"><span>' + esc(chanTag()) + '</span></div>';
      box.setAttribute('data-aitxt', full);
      spk.classList.toggle('on', ttsMode === 'ai');
      /* 底栏挂一键切换：不用进设置 */
      var foot = box.querySelector('.ai-foot');
      if(foot){
        var c0 = aiConf();
        var sw = document.createElement('button');
        sw.className = 'btn btn-default';
        sw.style.cssText = 'margin-left:8px;padding:1px 9px;font-size:11px;height:23px;border-radius:7px;vertical-align:middle';
        sw.textContent = (c0.mode !== 'free' && c0.key) ? '换免费' : '换自己的';
        sw.onclick = function(ev){
          if(ev){ ev.stopPropagation(); ev.preventDefault(); }
          var c = aiConf();
          var next = (c.mode !== 'free' && c.key) ? 'free' : 'own';
          if(next === 'own' && !c.key){ toast('先到「设置 → AI 模型设置」里填 Key'); return; }
          aiSaveConf({ mode: next, key: c.key, model: c.model, url: c.url });
          toast(next === 'free' ? '已切到免费通道，关掉重开生效' : '已切到自己的模型，关掉重开生效');
          paint();
        };
        foot.appendChild(sw);
      }
    }
    function push(txt){
      full += (full ? '\n\n' : '') + txt;
      paint();
    }
    spk.onclick = ()=>{
      if(ttsMode === 'ai'){ stopSpeak(); setTimeout(()=>spk.classList.remove('on'), 200); return; }
      if(!full){ toast('还没有可朗读的内容'); return; }
      if(!ttsSupported() && !hasNativeTTS()){ toast('这台设备没有可用的 TTS 引擎'); return; }
      ttsSay(full, 'ai');
      setTimeout(()=>spk.classList.toggle('on', ttsMode === 'ai'), 300);
    };
    function lock(on){
      fbtn.disabled = !!on;
    }
    async function run(extra, quiet, mode){
      if(busy) return; busy = true; lock(true);
      if(!quiet) box.innerHTML = '<div class="ai-loading"><span class="ai-spin"></span>AI 老师正在逐条拆解…<small>' + esc(chanTag()) + '</small></div>';
      /* 自己的接口走流式：字一到就先铺上去，别让人对着转圈干等 */
      var onDelta = function(txt){
        box.innerHTML = '<div style="white-space:pre-wrap;font-size:14px;line-height:1.8">' + esc(txt) + '</div>';
        try{ box.scrollTop = box.scrollHeight; }catch(_){}
      };
      try{
        const t = await aiFetch(aiPrompt(q, picked, extra || '', mode || (longMode ? 'long' : 'short')), onDelta);
        if(t) push(t);
      }catch(e){
        const msg = String(e && e.message || '');
        const isQuota = msg.indexOf('限流') >= 0 || msg.indexOf('RATE') >= 0 || msg.indexOf('429') >= 0 || msg.indexOf('402') >= 0;
        var onOwnNow = (function(){ var c = aiConf(); return c.mode !== 'free' && !!c.key; })();
        if(!full){
          box.innerHTML = isQuota
            ? '<div class="ai-err">' + (onOwnNow ? '接口限流或余额不足' : '免费通道额度用完了') + '<small>' +
              (onOwnNow
                ? esc(msg) + '<br>点底部「换免费」先用免费通道顶着。'
                : '这是免费公共接口的硬限制（IP 每分钟一次），不是你的网络问题。<br>两条路：① 等 45 秒关掉重开；② 设置里填自己的 Key，或点底部「换自己的」。') +
              '</small></div>'
            : '<div class="ai-err">AI 请求失败：' + esc(msg) + '<small>' + esc(chanTag()) + '</small></div>';
        } else toast(isQuota ? '额度用完，稍等再试' : ('AI 没连上：' + msg));
      }finally{ busy = false; lock(false); }
    }
    async function doFollow(){
      const ask = fin.value.trim();
      if(!ask || busy) return;
      fin.value = ''; try{ fin.blur(); }catch(_){}
      busy = true; lock(true);
      full += '\n\n【追问】' + ask;
      paint();
      var pre = full;
      var onDelta2 = function(txt){
        box.innerHTML = aiMarkup(pre) + '<div style="white-space:pre-wrap;font-size:14px;line-height:1.8">' + esc(txt) + '</div>';
        try{ box.scrollTop = box.scrollHeight; }catch(_){}
      };
      try{
        const t = await aiFetch(aiFollowPrompt(q, picked, full, ask), onDelta2);
        if(t) push(t);
      }catch(e){
        push('（这次没连上 AI：' + e.message + '，稍后再试）');
      }finally{ busy = false; lock(false); }
    }
    fbtn.onclick = doFollow;
    fin.onkeydown = e=>{
      if(e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); doFollow(); }
    };

    if(AI_CACHE[key]){ full = AI_CACHE[key]; paint(); }
    else run('', false, longMode ? 'long' : 'short');
    const _save = ()=>{ if(full) aiCacheSet(key, full); };
    card.addEventListener('click', _save, { once: true });
    const _origClose = close.onclick;
    close.onclick = ()=>{ _save(); clearInterval(_waitTimer); window.__aiWaitNotify = null; _origClose(); };
    const _origMask = mask;
    mask.addEventListener('click', (e)=>{ if(e.target === _origMask) _save(); }, { once: true });
  }, { cls:'mask-ai', cardCls:'sheet-ai', sticky:true });
}
function openNote(){
  const item = curItem(); if(!item) return;
  const u = userOf(item.k);
  const QID = item.q.i;
  const oldAt = noteAt(u.notes[QID]);
  /* 弹层内的本地图片副本：点保存才回写，中途取消不留脏数据 */
  let imgs = noteImgs(u.notes[QID]).map(function(x){ return x.sk ? {d:x.d, at:x.at||0, sk:x.sk} : {d:x.d, at:x.at||0}; });
  let dirtyImg = false;

  sheet('笔记 · 第 '+item.q.n+' 题',(card, mask)=>{
    /* ① 题干预览 */
    const qPrev = document.createElement('div');
    qPrev.className = 'note-qprev';
    /* 题干完整显示，不截断、不丢图；关联题同时带上组干与小题 */
    qPrev.innerHTML = '<b>题目</b>' + rich(item.q.q || '') + (item.q.sm ? ('<span style="color:var(--text)"> / ' + rich(item.q.sm) + '</span>') : '');
    card.appendChild(qPrev);

    /* ② 编辑区 */
    const ta = document.createElement('textarea');
    ta.className = 'note-in';
    ta.placeholder = '记下自己的理解、易错点、口诀…';
    ta.value = noteText(u.notes[QID]);
    card.appendChild(ta);

    /* ③ 字数时间条 */
    const meta = document.createElement('div');
    meta.className = 'note-meta';
    const statEl = document.createElement('span');
    statEl.className = 'nm-stat';
    const atEl = document.createElement('span');
    atEl.className = 'nm-at';
    atEl.textContent = oldAt ? ('创建于 ' + noteTimeText(oldAt)) : '';
    const upd = ()=>{ statEl.textContent = ta.value.length + ' 字'; };
    meta.appendChild(statEl); meta.appendChild(atEl);
    card.appendChild(meta);
    upd();
    ta.oninput = upd;

    /* ④ 手绘区：缩略图网格 + 画板按钮 */
    const imgBox = document.createElement('div');
    imgBox.className = 'note-imgs';
    card.appendChild(imgBox);

    const imgBar = document.createElement('div');
    imgBar.className = 'note-imgbar';
    const btnDraw = document.createElement('button');
    btnDraw.className = 'ni-btn ni-btn-main';
    btnDraw.innerHTML = '✏️ 手绘画图';
    const imgTips = document.createElement('span');
    imgTips.className = 'ni-tips';
    imgBar.appendChild(btnDraw); imgBar.appendChild(imgTips);
    card.appendChild(imgBar);

    function paintImgs(){
      imgBox.replaceChildren();
      if(!imgs.length){ imgBox.style.display = 'none'; imgTips.textContent = '可手绘示意图 / 公式草稿'; return; }
      imgBox.style.display = '';
      imgTips.textContent = imgs.length + ' 张';
      imgs.forEach(function(im, idx){
        const cell = document.createElement('div');
        cell.className = 'ni-cell';
        const im2 = document.createElement('img');
        im2.src = im.d;
        im2.className = 'ni-thumb';
        im2.onclick = function(){ openLightbox(im.d); };
        const editBtn = document.createElement('button');
        editBtn.className = 'ni-edit';
        editBtn.textContent = '续改';
        editBtn.onclick = function(ev){
          ev.stopPropagation();
          if(imgs.length >= 6){ toast('一条笔记最多 6 张图'); return; }
          if(typeof openNoteSketch !== 'function'){ toast('画板没加载'); return; }
          openNoteSketch(function(dataUrl, bytes, sk){
            imgs[idx].d = dataUrl;
            imgs[idx].sk = sk;
            dirtyImg = true;
            paintImgs();
            toast('已保存修改');
          }, im.sk || {bg: im.d});
        };
        const x = document.createElement('button');
        x.className = 'ni-x';
        x.textContent = '✕';
        x.onclick = function(ev){
          ev.stopPropagation();
          if(!confirm('删掉这张图？')) return;
          imgs.splice(idx, 1);
          dirtyImg = true;
          paintImgs();
        };
        cell.appendChild(im2); cell.appendChild(editBtn); cell.appendChild(x);
        imgBox.appendChild(cell);
      });
    }
    paintImgs();

    /* 加图统一入口：已压好的 dataUrl 直接入队 */
    function addImage(dataUrl, bytes, sk){
      if(!dataUrl) return;
      if(imgs.length >= 6){ toast('一条笔记最多 6 张图'); return; }
      const slot = {d: dataUrl, at: Date.now()};
      if(sk) slot.sk = sk;
      imgs.push(slot);
      dirtyImg = true;
      paintImgs();
      toast('已加入笔记' + (bytes ? ('（' + Math.round(bytes/1024) + ' KB）') : ''));
    }

    /* 打开画板：画完回传 dataUrl */
    btnDraw.onclick = function(){
      if(imgs.length >= 6){ toast('一条笔记最多 6 张图，删一张再画'); return; }
      if(typeof openNoteSketch !== 'function'){ toast('画板没加载'); return; }
      openNoteSketch(function(dataUrl, bytes, sk){
        addImage(dataUrl, bytes, sk);
      });
    };

    /* ⑤ 快捷模板 */
    const tpl = document.createElement('div');
    tpl.className = 'note-tpl';
    [['易错点','易错点：'],['口诀','口诀：'],['对比','与第 X 题对比：'],['关键词','关键词：']].forEach(function(p){
      const b = document.createElement('button');
      b.className = 'nt-btn';
      b.textContent = p[0];
      b.onclick = function(){
        const pre = (ta.value && !/\n$/.test(ta.value)) ? '\n' : '';
        ta.value += pre + p[1];
        ta.focus();
        try{ ta.selectionStart = ta.selectionEnd = ta.value.length; }catch(e){}
        upd();
      };
      tpl.appendChild(b);
    });
    card.appendChild(tpl);

    /* ⑥ 底部操作条 */
    const row = document.createElement('div');
    row.className = 'pfoot';
    row.style.marginTop = '12px';
    const del = document.createElement('button');
    del.className = 'btn btn-default'; del.textContent = '删除';
    if(!noteText(u.notes[QID]) && !imgs.length) del.disabled = true;
    const ok = document.createElement('button');
    ok.className = 'btn btn-primary'; ok.textContent = '保存';

    del.onclick = function(){
      delete u.notes[QID];
      save();
      try{ delete window.__noteCamDone; }catch(e){}
      mask.remove(); renderPractice();
      try{ renderMine(); }catch(e){}
      toast('笔记已删除');
    };
    ok.onclick = function(){
      const had = noteText(u.notes[QID]) || noteImgs(u.notes[QID]).length;
      const kept = imgs.map(function(x){ return x.sk ? {d:x.d, at:x.at, sk:x.sk} : {d:x.d, at:x.at}; });
      const okWrite = noteSet(u, QID, ta.value, kept);
      save();
      try{ delete window.__noteCamDone; }catch(e){}
      mask.remove(); renderPractice();
      try{ renderMine(); }catch(e){}
      if(!okWrite) toast('笔记已清空');
      else toast(had ? '笔记已更新' : '笔记已保存');
    };
    row.appendChild(del); row.appendChild(ok);
    card.appendChild(row);

    /* 弹层关闭时清掉相机回调，避免串到别处 */
    const _oldX = card.querySelector('.sheet-title .x');
    if(_oldX){
      const _orig = _oldX.onclick;
      _oldX.onclick = function(){ try{ delete window.__noteCamDone; }catch(e){} if(_oldX) {} _orig && _orig(); };
    }
    setTimeout(function(){ try{ ta.focus(); }catch(e){} }, 150);
  });
}

function toggleFav(){
  const item = curItem(); if(!item) return;
  const u = userOf(item.k);
  const i = u.fav.indexOf(item.q.i);
  if(i>-1){ u.fav.splice(i,1); toast('已取消收藏'); }
  else { u.fav.push(item.q.i); toast('已收藏 ⭐'); }
  save(); renderPractice();
}

/* ---- 朗读 ---- */
function stripForTTS(t){
  return plain(t||'')
    .replace(/\[图\]/g,' ')
    .replace(/^\s*\d+\s*[、.．]\s*/,'')   // 去掉题干开头的题号
    .replace(/[A-D][、.．]/g,' ')
    .replace(/[（(]\s*[)）]/g,' ')
    .replace(/_{2,}/g,'填空')
    .replace(/\s+/g,' ')
    .trim();
}
/* ---- 朗读：调用系统 TTS 引擎 ---- */
let ttsVoice = null;
function ttsSupported(){
  return ('speechSynthesis' in window) && (typeof window.SpeechSynthesisUtterance === 'function');
}
function pickZhVoice(){
  if(ttsVoice) return ttsVoice;
  if(!ttsSupported()) return null;
  const vs = window.speechSynthesis.getVoices() || [];
  if(!vs.length) return null;      // 还没加载好，先用系统默认
  ttsVoice = vs.find(v=>/^zh[-_]?(CN|Hans)/i.test(v.lang))
          || vs.find(v=>/^zh/i.test(v.lang))
          || null;
  return ttsVoice;
}
// 长解析必须切段，否则部分安卓 WebView 只念第一句
function ttsChunks(text, max){
  /* 换行是硬边界：「第 3 题。」跟题干必须分成两段，否则拼在一起 DOM 里永远对不上 */
  const src = String(text||'').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').trim();
  if(!src) return [];
  const out = [];
  src.split('\n').forEach(line=>{
    const L = String(line || '').trim();
    if(!L) return;
    const parts = L.replace(/([。！？；!?;])/g,'$1\u0001').split('\u0001').filter(Boolean);
    let buf = '';
    parts.forEach(p=>{
      if(buf && (buf+p).length > max){ out.push(buf); buf = p; }
      else buf += p;
    });
    if(buf) out.push(buf);
  });
  const fin = [];
  out.forEach(s=>{
    if(s.length <= max*2){ fin.push(s); return; }
    for(let i=0;i<s.length;i+=max) fin.push(s.slice(i, i+max));
  });
  return fin;
}
/* ---- 朗读：优先 ZipVoice 清纯女声（本地服务），失败回退系统 TTS ---- */
 const TTS_SERVER = 'http://127.0.0.1:8849';
 let ttsAudio = null;          // 当前播放的 Audio
 let ttsEngine = 'zipvoice';   // native | zipvoice | system
function hasNativeTTS(){ return !!(window.AndroidTTS && window.AndroidTTS.available && window.AndroidTTS.available()); }
  // ---- 原生 TTS 分段队列 ----
  // Talkify 这类联网引擎对单次长文本会合成到中途断掉且不回回调，
  // 所以必须切段、逐段喂，上一段 onDone 后再发下一段。
  let ttsQueue = [], ttsQI = 0, ttsQRate = 1, ttsQTimer = null, ttsQDead = 0;
  function ttsNativeReset(){
    ttsQueue = []; ttsQI = 0; ttsQDead = 0;
    if(ttsQTimer){ clearTimeout(ttsQTimer); ttsQTimer = null; }
  }
  function ttsNativeFinish(){
    ttsNativeReset();
    try{ ttsFinishAll(); }catch(_){}
    if(ttsMode){ ttsMode = null; if($('view-practice').classList.contains('active')) renderPractice(); }
  }
  function ttsNativeNext(){
    if(ttsQTimer){ clearTimeout(ttsQTimer); ttsQTimer = null; }
    if(ttsQI >= ttsQueue.length){ ttsNativeFinish(); return; }
    const seg = ttsQueue[ttsQI++];
    if(!seg){ ttsNativeNext(); return; }
    try{ ttsMarkStep(ttsQI, ttsQueue.length, seg, ttsMode); }catch(_){}
    try{ window.AndroidTTS.speak(seg, ttsQRate); }
    catch(e){ ttsNativeNext(); return; }
    // 看门狗：引擎完全不回回调时兜底推进
    const est = Math.max(6000, Math.round(seg.length * 400 / Math.max(0.5, ttsQRate)) + 5000);
    ttsQTimer = setTimeout(()=>{
      ttsQTimer = null;
      if(ttsQI >= ttsQueue.length){ ttsNativeFinish(); return; }
      ttsQDead++;
      if(ttsQDead >= 3){ ttsNativeFinish(); toast('朗读引擎没响应，已停在这儿'); return; }
      ttsNativeNext();
    }, est);
  }
  // APK 原生 TTS 播完回调（由 MainActivity 注入）
  window.__ttsEnded = function(){
    if(!ttsQueue.length){ if(ttsMode){ ttsMode = null; if($('view-practice').classList.contains('active')) renderPractice(); } return; }
    ttsQDead = 0;
    if(ttsQI < ttsQueue.length){ ttsNativeNext(); return; }
    ttsNativeFinish();
  };

 // 用 APK 原生 TextToSpeech 朗读（分段队列）
 function ttsNative(text, mode){
   ttsNativeReset();
   const chunks = ttsChunks(text, 48);
   if(!chunks.length){ ttsMode = null; renderPractice(); return; }
   ttsMode = mode; ttsEngine = 'native';
   ttsQueue = chunks; ttsQI = 0;
   renderPractice();
   ttsNativeNext();
 }

 // 探测 ZipVoice 服务是否就绪（带超时）
// 系统 TTS（原逻辑，保留作回退）
function ttsSaySystem(text, mode){
  if(!ttsSupported()){ ttsFallback(text); ttsMode=null; return; }
  const syn = window.speechSynthesis;
  const chunks = ttsChunks(text, 48);
  if(!chunks.length) return;
  syn.cancel();
  const seq = ++ttsSeq;
  ttsMode = mode; ttsEngine = 'system';
  const voice = pickZhVoice();
  const rate = +S.settings.rate || 1;
  chunks.forEach((c, i)=>{
    const u = new SpeechSynthesisUtterance(c);
    u.lang = 'zh-CN';
    if(voice) u.voice = voice;
    u.rate = rate; u.pitch = 1; u.volume = 1;
    u.onstart = ()=>{ if(seq === ttsSeq){ try{ ttsMarkStep(i+1, chunks.length, c, mode); }catch(_){} } };
    if(i === chunks.length-1){
      u.onend = u.onerror = ()=>{
        if(seq !== ttsSeq) return;
        ttsMode = null;
        try{ ttsFinishAll(); }catch(_){}
        if($('view-practice').classList.contains('active')) renderPractice();
      };
    }
    syn.speak(u);
  });
  renderPractice();
}

// 统一入口：按用户选择的语音引擎分流
//   voice='qingchun' → APK 内置 ZipVoice 清纯女声（失败回退手机语音）
//   voice='phone'    → 手机自带 TextToSpeech
async function ttsSay(text, mode){
  stopSpeak();
  ttsResetHost(mode);
  const seq = ++ttsSeq;
  ttsMode = mode;
  /* [FIX] 念解析不再强制展开解析面板：
     以前这里把 p.reveal[q.i] 打成 true，配合「答完自动读解析」，
     每答一题解析就被自动展开，用户看到的就是「默认展开」。
     朗读是后台行为，不需要面板可见；染色高亮找不到落点就算了。 */
  renderPractice();
  if(hasNativeTTS()){
    if(seq !== ttsSeq) return;
    ttsNative(text, mode);
    return;
  }
  if(seq !== ttsSeq) return;
  ttsSaySystem(text, mode);
}
function ttsFallback(text){
  const t = String(text||'');
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(t)
      .then(()=>toast('这个浏览器没有 TTS，文字已复制，可用系统朗读'))
      .catch(()=>toast('这个浏览器不支持朗读，换 Chrome 试试'));
  }else{
    toast('这个浏览器不支持朗读，换 Chrome 试试');
  }
}
async function speak(){
  const item = curItem(); if(!item) return;
  if(ttsMode === 'q'){ stopSpeak(); renderPractice(); return; }
  const q = item.q;
  const picked = pickedOf(item);
  let text = '第 '+q.n+' 题。\n'+stripForTTS(q.q);
  // 朗读顺序必须跟屏幕一致（打乱选项后按 optionOrder 的实际顺序读）
  const speakOrder = optionOrder(item);
  speakOrder.forEach(letter=>{
    const idx = ARR.indexOf(letter);
    if(idx>=0 && q.o[idx]) text += '\n'+letter+'，'+stripForTTS(q.o[idx]);
  });
  if(picked || (S.practice && S.practice.mode==='memorize')) text += '\n正确答案 '+q.a;
  if(!ttsSupported() && !hasNativeTTS()){ ttsFallback(text); return; }
  ttsSay(text, 'q');
}
async function speakAnalysis(){
  const item = curItem(); if(!item) return;
  if(ttsMode === 'a'){ stopSpeak(); renderPractice(); return; }
  const q = item.q;
  const ai = ARR.indexOf(q.a);
  const rightTxt = ai >= 0 && q.o[ai] ? stripForTTS(q.o[ai]) : '';
  let text = '正确答案 '+q.a+(rightTxt ? '，'+rightTxt : '')+'。\n解析。\n';
  text += q.e ? stripForTTS(q.e) : '这道题暂无解析。';
  if(!ttsSupported() && !hasNativeTTS()){ ttsFallback(text); return; }
  ttsSay(text, 'a');
}
/* ---- 单题「重做本题」已下线（工具条按钮移除）----
   入口没有了，redoQuestion / doRedoConfirm / p.redoOne 一并删除。
   整轮重做走章节行的「↻ 重做」，重复作答靠 p.redoWrong 放行。 */

/* ================= 题目总览 ================= */
function qStatus(k, q){
  const u = userOf(k);
  const a = u.answers[q.i];
  if(!a || !a.p) return 'todo';
  return a.ok ? 'right' : 'wrong';
}
function renderCatalog(key, list){
  const box = $('ov-catalog'); if(!box) return;
  box.replaceChildren();
  const dirs = catalogOf(key);
  console.log('[CAT] key='+key+' dirs='+(dirs?dirs.length:0)+' list='+list.length);
  if(!dirs.length){ box.style.display='none'; return; }
  box.style.display='block';

  const byId = {};
  list.forEach(q=>{ byId[q.i] = q; });

  const t = document.createElement('div');
  t.className = 'sec-title';
  t.textContent = '📚 教材目录 · '+subjName(key)+'（'+dirs.length+' 节）';
  box.appendChild(t);

  dirs.forEach(d=>{
    const recs = [];
    (d.sections||[]).forEach(s=>{
      for(let n=s.from; n<=s.to; n++){
        const q = list[n-1];
        if(q) recs.push(q);
      }
    });
    if(!recs.length) return;

    const ch = document.createElement('div');
    ch.className = 'cat-ch';
    const chh = document.createElement('div');
    chh.className = 'cat-ch-h';
    chh.innerHTML = '<span class="cat-caret">▾</span><b>'+esc(d.title)+'</b><small>'+recs.length+' 题</small>';
    chh.onclick = ()=>ch.classList.toggle('closed');
    ch.appendChild(chh);

    const cb = document.createElement('div');
    cb.className = 'cat-ch-b';
    const r = document.createElement('button');
    r.className = 'cat-sec';
    r.innerHTML = '<span>开始练习本节</span><small>'+recs.length+' 题</small>';
    r.onclick = ()=>{ openPractice(key, 'sequence', recs.map(x=>x.i), 0); };
    cb.appendChild(r);
    ch.appendChild(cb);
    box.appendChild(ch);
  });
}
function renderOverview(){
  const key = S.subj;
  if(!S.data[key]){
    loadSubject(key).then(renderOverview).catch(e=>toast(e.message));
    return;
  }
  const list = book(key);
  // 教材目录移到「章节练习」里展示；总览只显示一道一道题
  const ovc = $('ov-catalog'); if(ovc) ovc.style.display='none';
  const u = userOf(key);
  const R = {};
  list.forEach(q=>{ const s=qStatus(key,q); R[s]=(R[s]||0)+1; });
  const counts = {
    all: list.length,
    todo: R.todo||0,
    right: R.right||0,
    wrong: R.wrong||0,
    fav: u.fav.length
  };
  const label = {all:'全部', todo:'未做', right:'答对', wrong:'答错', fav:'收藏'};

  const fbox = $('ov-filters'); fbox.replaceChildren();
  Object.keys(counts).forEach(k=>{
    const b = document.createElement('button');
    b.textContent = label[k]+' '+counts[k];
    b.className = S.ovFilter===k ? 'active' : '';
    b.onclick = ()=>{ S.ovFilter = k; renderOverview(); };
    fbox.appendChild(b);
  });

  const grid = $('ov-grid'); grid.replaceChildren();
  const shown = list.filter(q=>{
    const s = qStatus(key,q);
    if(S.ovFilter==='all') return true;
    if(S.ovFilter==='todo') return s==='todo';
    if(S.ovFilter==='fav') return u.fav.includes(q.i);
    return s===S.ovFilter;
  });
  $('ov-empty').classList.toggle('hide', shown.length>0);

  shown.forEach(q=>{
    const s = qStatus(key,q);
    const b = document.createElement('button');
    b.className = (s==='right'?'right':(s==='wrong'?'wrong':'')) + (u.fav.includes(q.i)?' fav':'');
    b.innerHTML = esc(q.n)+'<small>'+(s==='right'?'对':(s==='wrong'?'错':'未'))+'</small>';
    b.onclick = ()=>{
      const ids = list.map(x=>x.i);
      openPractice(key, 'sequence', ids, ids.indexOf(q.i));
    };
    grid.appendChild(b);
  });
}

/* [FIX] 批量「从头重做」不再删除作答记录。
   旧实现把 answers 整条删掉，导致：
     ① 这些题从「累计已答」里消失；
     ② 首页正确率 = 剩余(只含答对的)记录 / 总数 → 虚高到 100%；
     ③ 章节进度、错题统计全部错位。
   现在改成：记录原样保留，只把本轮练习标成 redoWrong，
   choose() 见到 redoWrong 就允许直接覆盖本题的最新一次作答。 */
function resetAnswersOf(items){
  return items.length;
}

/* ================= 错题本 ================= */
/* ================= 错题勾选 + 自选题库 ================= */
let wrongSelecting = false;      // 勾选模式开没开
let wrongSel = new Set();        // 已勾： '科目key|题id'
let wrongListCache = [];         // 当前过滤后的错题清单
function setKeyOf(x){ return x.k + '|' + x.q.i; }
function ensureSets(){ if(!Array.isArray(S.sets)) S.sets = []; return S.sets; }
function setById(id){ return ensureSets().filter(s=>s.id===id)[0] || null; }
function newSetId(){ return 'set' + Date.now().toString(36) + Math.random().toString(36).slice(2,6); }
function killSelBar(){
  const b = document.getElementById('wrong-selbar'); if(b) b.remove();
  const v = document.getElementById('view-wrong'); if(v) v.style.paddingBottom = '';
}
function selectedWrongItems(){
  const out = [];
  (wrongListCache||[]).forEach(x=>{ if(wrongSel.has(setKeyOf(x))) out.push({k:x.k, i:x.q.i}); });
  return out;
}
function renderSelBar(){
  killSelBar();
  if(!wrongSelecting) return;
  const bar = document.createElement('div');
  bar.id = 'wrong-selbar';
  bar.className = 'sel-bar';
  const n = document.createElement('span');
  n.className = 'n';
  n.textContent = '已选 ' + wrongSel.size + ' 题';
  const allOn = wrongListCache.length > 0 && wrongListCache.every(x=>wrongSel.has(setKeyOf(x)));
  const allBtn = document.createElement('button');
  allBtn.textContent = allOn ? '全不选' : '全选';
  allBtn.onclick = ()=>{
    if(allOn) wrongSel.clear();
    else wrongListCache.forEach(x=>wrongSel.add(setKeyOf(x)));
    const box = document.getElementById('wrong-list');
    if(box) box.querySelectorAll('.wrong-row').forEach(r=>{
      const pk = r.querySelector('.wrong-pick');
      const on = pk && pk.dataset.k && wrongSel.has(pk.dataset.k);
      if(pk){ pk.classList.toggle('on', !!on); pk.textContent = on ? '✓' : ''; }
      r.classList.toggle('picked', !!on);
    });
    renderSelBar();
  };
  const addBtn = document.createElement('button');
  addBtn.className = 'primary';
  addBtn.textContent = '加入题库';
  addBtn.disabled = wrongSel.size === 0;
  addBtn.onclick = ()=>{
    if(!wrongSel.size){ toast('先勾选题目'); return; }
    openSetsSheet(selectedWrongItems());
  };
  const quit = document.createElement('button');
  quit.textContent = '退出';
  quit.onclick = ()=>{ wrongSelecting = false; wrongSel.clear(); renderWrong(); };
  bar.appendChild(n); bar.appendChild(allBtn); bar.appendChild(addBtn); bar.appendChild(quit);
  document.body.appendChild(bar);
  const v = document.getElementById('view-wrong');
  if(v) v.style.paddingBottom = '124px';
}
function toggleWrongPick(x, row, pk){
  const kk = setKeyOf(x);
  if(wrongSel.has(kk)) wrongSel.delete(kk); else wrongSel.add(kk);
  const on = wrongSel.has(kk);
  if(pk){ pk.classList.toggle('on', on); pk.textContent = on ? '✓' : ''; pk.dataset.k = kk; }
  if(row) row.classList.toggle('picked', on);
  renderSelBar();
}
/* 错题页顶部两个入口 */
function buildWrongTools(){
  const wrap = document.createElement('div');
  wrap.className = 'wact';
  const selBtn = document.createElement('button');
  selBtn.className = 'btn btn-default';
  selBtn.textContent = wrongSelecting ? '退出勾选' : '☑ 勾选选题';
  selBtn.onclick = ()=>{ wrongSelecting = !wrongSelecting; wrongSel.clear(); renderWrong(); };
  const setBtn = document.createElement('button');
  setBtn.className = 'btn btn-default';
  setBtn.textContent = '📚 自选题库 ' + ensureSets().length;
  setBtn.onclick = ()=>openSetsSheet(wrongSelecting ? selectedWrongItems() : []);
  /* 导出：题干 / 选项 / 答案 / 解析 全量备份，勾了题就只导勾选的 */
  const expBtn = document.createElement('button');
  expBtn.className = 'btn btn-default';
  expBtn.textContent = '⬇ 导出错题';
  expBtn.onclick = ()=>openExportSheet();
  wrap.appendChild(selBtn); wrap.appendChild(setBtn); wrap.appendChild(expBtn);
  return wrap;
}
/* 弹层里输入名字 */
function askName(title, defVal, cb){
  sheet(title, (card, mask)=>{
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = defVal || '';
    inp.placeholder = '给这个题库起个名字';
    inp.style.cssText = 'width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;padding:11px;font-size:15px;background:var(--bg);color:var(--text)';
    const ok = document.createElement('button');
    ok.className = 'btn btn-primary';
    ok.textContent = '确定';
    ok.onclick = ()=>{
      const v = (inp.value || '').trim();
      if(!v){ toast('名字不能空'); return; }
      mask.remove();
      cb(v);
    };
    card.appendChild(inp); card.appendChild(ok);
    setTimeout(()=>{ inp.focus(); inp.select(); }, 130);
  });
}
/* 自选题库管理：新建 / 加入 / 改名 / 删除 / 练习 */
function openSetsSheet(items){
  const sel = items || [];
  sheet('自选题库', (card, mask)=>{
    const sets = ensureSets();
    if(!sets.length){
      const e = document.createElement('div');
      e.style.cssText = 'font-size:12.5px;color:var(--sub);line-height:1.75;padding:2px 2px 12px';
      e.textContent = '还没有自选题库。在错题页点「勾选选题」，勾好再把题存进来，就能攒成自己的题库。';
      card.appendChild(e);
    }
    sets.forEach(st=>{
      const row = document.createElement('div');
      row.className = 'set-row';
      const nm = document.createElement('button');
      nm.className = 'nm';
      nm.innerHTML = esc(st.name) + '<span class="sub">' + st.items.length + ' 题</span>';
      nm.onclick = ()=>{ mask.remove(); practiceSet(st.id); };
      row.appendChild(nm);

      if(sel.length){
        const add = document.createElement('button');
        add.className = 'op';
        add.textContent = '＋加入';
        add.onclick = ()=>{
          const has = {};
          st.items.forEach(x=>{ has[x.k + '|' + x.i] = 1; });
          let n = 0;
          sel.forEach(x=>{
            const kk = x.k + '|' + x.i;
            if(!has[kk]){ st.items.push({k:x.k, i:x.i}); has[kk] = 1; n++; }
          });
          st.t = Date.now();
          save();
          mask.remove();
          toast(n ? ('已加入 ' + n + ' 题到「' + st.name + '」') : '这些题已经在里面了');
          wrongSel.clear(); wrongSelecting = false; renderWrong();
          openSetsSheet();
        };
        row.appendChild(add);
      }

      const rn = document.createElement('button');
      rn.className = 'op';
      rn.textContent = '改名';
      rn.onclick = ()=>{
        mask.remove();
        askName('重命名题库', st.name, (v)=>{
          st.name = v; st.t = Date.now(); save();
          toast('已改名：' + v);
          openSetsSheet(sel);
        });
      };
      row.appendChild(rn);

      const del = document.createElement('button');
      del.className = 'op del';
      del.textContent = '删除';
      del.onclick = ()=>{
        const arr = ensureSets();
        const i = arr.indexOf(st);
        if(i >= 0) arr.splice(i, 1);
        save();
        mask.remove();
        toast('已删除「' + st.name + '」');
        openSetsSheet(sel);
      };
      row.appendChild(del);

      card.appendChild(row);
    });

    const addBtn = document.createElement('button');
    addBtn.className = 'btn btn-primary';
    addBtn.textContent = sel.length ? ('＋ 新建并加入 ' + sel.length + ' 题') : '＋ 新建空题库';
    addBtn.onclick = ()=>{
      mask.remove();
      askName('新建自选题库', '我的错题集 ' + (ensureSets().length + 1), (v)=>{
        const st = {id:newSetId(), name:v, items:sel.map(x=>({k:x.k, i:x.i})), t:Date.now()};
        ensureSets().push(st);
        save();
        toast('已新建「' + v + '」' + (st.items.length ? ('，' + st.items.length + ' 题') : ''));
        wrongSel.clear(); wrongSelecting = false; renderWrong();
        openSetsSheet();
      });
    };
    card.appendChild(addBtn);
  });
}
/* 练一个自选题库 */
async function practiceSet(id){
  const st = setById(id);
  if(!st || !st.items.length){ toast('这个题库还没有题'); return; }
  const need = [];
  st.items.forEach(x=>{ if(!S.data[x.k] && need.indexOf(x.k) < 0) need.push(x.k); });
  if(need.length){
    toast('正在加载题库…');
    try{ await Promise.all(need.map(k=>loadSubject(k).catch(()=>{}))); }catch(e){}
  }
  const items = st.items.map(x=>{
    const q = getQ(x.k, x.i);
    return q ? {k:x.k, q} : null;
  }).filter(Boolean);
  if(!items.length){ toast('题目标不到了，题库可能更新过'); return; }
  S.practice = {key:items[0].k, mode:'wrong', items, index:0, reveal:{}, order:{}, review:{}, redoWrong:true};
  snapshotLast();
  save();
  showView('practice');
  toast('开始练「' + st.name + '」' + items.length + ' 题');
}
/* [NEW] 错题本章节折叠状态
   v2 语义：默认收起。存储里【存在】该 key = 已展开；【不存在】= 收起。
   这样新装/新科目进来天然是收起的，不需要预先写一堆标记。 */
const WFOLD_KEY = 'wr_fold_v2';
function wrongFoldAll(){
  try{ return JSON.parse(localStorage.getItem(WFOLD_KEY) || '{}') || {}; }catch(e){ return {}; }
}
function wrongFoldGet(gk){ return !wrongFoldAll()[gk]; }   /* true = 收起（默认） */
function wrongFoldSet(gk, v){                              /* v=true 表示收起 */
  const m = wrongFoldAll();
  if(v) delete m[gk]; else m[gk] = 1;
  try{ localStorage.setItem(WFOLD_KEY, JSON.stringify(m)); }catch(e){}
}
function wrongFoldClear(){
  try{ localStorage.removeItem(WFOLD_KEY); }catch(e){}
}
function wrongFoldOpenAll(){
  const m = {};
  const keys2 = (S.settings.crossWrong ? META.subjects.map(x=>x.key) : [S.subj]);
  keys2.forEach(k=>{
    (catalogOf(k)||[]).forEach((d,i)=>{ m[k+'|'+i] = 1; });
    m[k+'|-1'] = 1;
  });
  try{ localStorage.setItem(WFOLD_KEY, JSON.stringify(m)); }catch(e){}
}
function renderWrong(){
  /* [FIX] 章节目录没就绪时先拉一次，否则错题全堆进「未归章」 */
  if(!CAT){ CAT = {}; loadCatalog().then(function(){ CAT = window.QB_DIR || {}; renderWrong(); }).catch(function(){ CAT = {}; renderWrong(); }); return; }
  const key = S.subj;
  if(!S.data[key]){
    loadSubject(key).then(renderWrong).catch(e=>toast(e.message));
    return;
  }
  const u = userOf(key);
  $('sw-auto').classList.toggle('on', S.settings.autoRemove);
  $('sw-hide').classList.toggle('on', S.settings.hideWrong);
  $('sw-cross').classList.toggle('on', S.settings.crossWrong);
  document.querySelectorAll('#wrong-seg button').forEach(b=>b.classList.toggle('active', b.dataset.f===S.wrongFilter));

  // 跨科：把其它科目也拉进来
  if(S.settings.crossWrong){
    const others = META.subjects.map(m=>m.key).filter(k=>k!==key && !S.data[k]);
    if(others.length){
      Promise.all(others.map(k=>loadSubject(k))).then(renderWrong).catch(()=>{});
    }
  }

  const t0 = todayStart();
  const keys = S.settings.crossWrong ? META.subjects.map(m=>m.key).filter(k=>S.data[k]) : [key];
  let list = [];
  keys.forEach(k=>{
    const uu = userOf(k);
    book(k).forEach(q=>{
      if(uu.wrong[q.i]) list.push({k, q});
    });
  });
  if(S.wrongFilter==='high') list = list.filter(x=>(userOf(x.k).wrong[x.q.i]||{}).c>=3);
  if(S.wrongFilter==='today') list = list.filter(x=>((userOf(x.k).wrong[x.q.i]||{}).t||0)>=t0);
  if(S.settings.hideWrong) list = list.filter(x=>!((userOf(x.k).answers[x.q.i]||{}).ok));
  list.sort((a,b)=>((userOf(b.k).wrong[b.q.i]||{}).c||0)-((userOf(a.k).wrong[a.q.i]||{}).c||0) || a.q.n-b.q.n);

  /* [NEW] 错题本改成按章节分组，每组可折叠。
     折叠状态存 localStorage，重开 App 不忘。跨科时按「科目 · 章节」。 */
  const gmap = {}, gorder = [];
  keys.forEach(function(k){
    const dirs = catalogOf(k) || [];
    for(let i=0;i<dirs.length;i++){
      const gk = k + '|' + i;
      gmap[gk] = {k:k, gk:gk, title:(dirs[i].title || ('第' + (i+1) + ' 章')), items:[]};
      gorder.push(gk);
    }
    const gk0 = k + '|-1';
    gmap[gk0] = {k:k, gk:gk0, title:'其他（未归章）', items:[]};
    gorder.push(gk0);
  });
  list.forEach(function(x){
    let ci = -1;
    try{ ci = chapterIndexOf(x.k, x.q.n); }catch(e){ ci = -1; }
    let g = gmap[x.k + '|' + ci] || gmap[x.k + '|-1'];
    if(g) g.items.push(x);
  });
  const grouped = gorder.map(function(gk){ return gmap[gk]; })
                       .filter(function(g){ return g && g.items.length; });
  if(S.settings.crossWrong || keys.length > 1){
    grouped.forEach(function(g){ g.prefix = subjName(g.k) + ' · '; });
  } else {
    grouped.forEach(function(g){ g.prefix = ''; });
  }
  wrongListCache = list;
  renderSelBar();
  const box = $('wrong-list'); box.replaceChildren();
  $('wrong-empty').classList.toggle('hide', list.length>0);
  const act = $('wrong-actions'); act.replaceChildren();

  if(list.length){
    const btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.style.marginBottom = '10px';
    btn.textContent = '一键重做全部错题（'+list.length+' 题）';
    btn.onclick = ()=>{
      /* 390 题一次性清空是不可撤销操作，必须二次确认（confirm 在 WebView 里恒为 false，用 sheet） */
      sheet('重做全部错题？', (card2, mask2)=>{
        const t2 = document.createElement('div');
        t2.style.cssText = 'font-size:13px;line-height:1.85;color:var(--sub);margin-bottom:14px';
        t2.innerHTML = '本轮会把 <b style="color:var(--text)">' + list.length + '</b> 题排成一轮从头做一遍。' +
                       '累计已答、正确率、章节进度这些统计<b style="color:var(--text)">不会清零</b>，' +
                       '重做完只会用最新一次的作答覆盖本题旧记录。';
        card2.appendChild(t2);
        const rr = document.createElement('div');
        rr.className = 'pfoot';
        const c2 = document.createElement('button');
        c2.className = 'btn btn-default'; c2.textContent = '取消';
        c2.onclick = ()=>mask2.remove();
        const y2 = document.createElement('button');
        y2.className = 'btn btn-primary'; y2.textContent = '确定重做';
        y2.onclick = ()=>{
          mask2.remove();
          const cnt = resetAnswersOf(list);
          renderWrong();
          const mixed = S.settings.crossWrong;
          if(mixed){
            const items = list.map(x=>{
              const q = getQ(x.k, x.q.i);
              return q ? {k:x.k, q} : null;
            }).filter(Boolean);
            S.practice = {key:S.subj, mode:'wrong', items, index:0, reveal:{}, order:{}, review:{}, redoWrong:true};
            snapshotLast();
            save(); showView('practice');
          }else{
            // [BUGFIX] openPractice 是异步的，紧跟着同步读 S.practice 读到的是旧值，
            // 以前这里给上一轮的对象打 redoWrong，本轮却没打上 → 错题全显示「已答」点不动。
            openPractice(key, 'wrong', list.map(x=>x.q.i), 0, '', {redo:true});
          }
          toast('已排好「'+list.length+' 题」，从头重做（统计不清零）');
        };
        rr.appendChild(c2); rr.appendChild(y2);
        card2.appendChild(rr);
      });
    };
    act.appendChild(btn);
    act.appendChild(buildWrongTools());
  }

  function renderWrongItem(x, realIdx){
    const q = x.q;
    const uu = userOf(x.k);
    const w = uu.wrong[q.i] || {};
    const a = uu.answers[q.i] || {};
    const row = document.createElement('div');
    row.className = 'wrong-row';
    let pk = null;
    const b = document.createElement('button');
    b.className = 'wrong-item';
    b.innerHTML = '<div class="q">'+esc(plain(q.q).slice(0,120))+'</div>'+
      '<div class="m"><span>'+esc(subjName(x.k))+' 第 '+q.n+' 题</span><span>错 <b>'+(w.c||1)+'</b> 次 · 答案 '+esc(q.a)+(a.p?' · 你选 '+esc(a.p):'')+'</span></div>';
    b.onclick = ()=>{
      if(wrongSelecting){ toggleWrongPick(x, row, pk); return; }
      if(S.settings.crossWrong){
        const items = list.map(y=>{
          const qq = getQ(y.k, y.q.i);
          return qq ? {k:y.k, q:qq} : null;
        }).filter(Boolean);
        S.practice = {key:S.subj, mode:'wrong', items, index:realIdx, reveal:{}, order:{}, review:{}, redoWrong:true};
        snapshotLast();
        showView('practice');
      }else{
        // [BUGFIX] 同上：异步 openPractice 之后同步打标会打到旧对象上
        openPractice(key, 'wrong', list.map(y=>y.q.i), realIdx, '', {redo:true});
      }
    };
    row.appendChild(b);
    // 勾选模式：右侧出现选择块，点题目本体或点块都算勾
    if(wrongSelecting){
      const kk = setKeyOf(x);
      pk = document.createElement('button');
      pk.className = 'wrong-pick' + (wrongSel.has(kk) ? ' on' : '');
      pk.textContent = wrongSel.has(kk) ? '✓' : '';
      pk.dataset.k = kk;
      pk.onclick = (e)=>{ e.stopPropagation(); toggleWrongPick(x, row, pk); };
      row.appendChild(pk);
      row.classList.toggle('picked', wrongSel.has(kk));
    }
    return row;
  }
  grouped.forEach(function(g){
    const gk = g.gk;
    const folded = wrongSelecting ? false : wrongFoldGet(gk);
    const h = document.createElement('div');
    h.className = 'wrong-chap-h' + (folded ? ' folded' : '');
    /* 右列：题数 + 该章节累计答错次数（按 wrong.c 求和） */
    let errSum = 0;
    g.items.forEach(function(y){
      const ww = (userOf(y.k).wrong || {})[y.q.i];
      if(ww) errSum += (ww.c || 1);
    });
    h.innerHTML =
      '<span class="wch-t">' + (folded ? '\u25b8' : '\u25be') + '</span>' +
      '<b>\ud83d\udcd5 ' + esc(g.prefix + g.title) + '</b>' +
      '<span class="wch-n">' + g.items.length + ' \u9898 \u00b7 \u9519 ' + errSum + ' \u6b21</span>';

    /* 折叠时不再放按钮（左侧箭头已表达），整行点击即展开；
       展开时右侧补「练这堆」，与题数同列右对齐 */
    if(!folded){
      const pr = document.createElement('button');
      pr.className = 'wrong-grp-practice';
      pr.textContent = '\u7ec3\u8fd9\u5806';
      pr.onclick = function(ev){
        if(ev) ev.stopPropagation();
        const items = g.items.map(function(y){
          const qq = getQ(y.k, y.q.i);
          return qq ? {k:y.k, q:qq} : null;
        }).filter(Boolean);
        if(!items.length){ toast('\u8fd9\u7ec4\u6ca1\u9898'); return; }
        resetAnswersOf(items);
        S.practice = {key:S.subj, mode:'wrong', items, index:0, reveal:{}, order:{}, review:{}, redoWrong:true};
        snapshotLast();
        save(); showView('practice');
        toast('\u300c' + g.title + '\u300d\u5171 ' + items.length + ' \u9898\uff0c\u5df2\u91cd\u7f6e\u4ece\u5934\u505a');
      };
      h.appendChild(pr);
    }

    /* 点标题条本体 = 折叠 / 展开 */
    h.onclick = function(ev){
      if(wrongSelecting) return;
      if(ev && ev.target && ev.target.closest && ev.target.closest('.wrong-grp-practice')) return;
      wrongFoldSet(gk, !wrongFoldGet(gk));
      renderWrong();
    };

    box.appendChild(h);
    if(!folded){
      g.items.forEach(function(x){ box.appendChild(renderWrongItem(x, list.indexOf(x))); });
    }
  });
  box.appendChild(document.createElement('div'));
}

/* ================= 错题导出：题干 + 选项 + 答案 + 解析，一题不漏 ================= */
function expStamp(){
  const d = new Date(), p = n => String(n).padStart(2,'0');
  return d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes())+p(d.getSeconds());
}
function expHumanTime(){
  const d = new Date(), p = n => String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());
}
function expSafeName(x){
  return String(x||'').replace(/[\\/:*?"<>|\r\n\t]/g,'_').trim().slice(0,60) || '错题本';
}
/* 一题拆成结构化块，TXT / MD / HTML 三个渲染器共用 */
function expBuildRow(x, idx){
  const q = x.q;
  const uu = userOf(x.k);
  const w = uu.wrong[q.i] || {};
  const a = uu.answers[q.i] || {};
  const opts = [];
  ARR.forEach((L, k)=>{
    if(q.o && q.o[k]) opts.push({ letter: L, text: String(q.o[k]) });
  });
  const notes = (uu.notes && uu.notes[q.i]) ? String(uu.notes[q.i]) : '';
  return {
    no: idx + 1,
    subject: subjName(x.k),
    qno: q.n,
    id: q.i,
    times: w.c || 1,
    last: w.t ? new Date(w.t).toLocaleString() : '',
    stem: String(q.q || ''),
    opts: opts,
    right: String(q.a || ''),
    mine: a.p ? String(a.p) : '',
    ok: !!a.ok,
    analysis: String(q.e || ''),
    favorite: (uu.fav || []).indexOf(q.i) >= 0,
    notes: notes
  };
}
/* ---- TXT ---- */
function expRenderTxt(rows, meta){
  const L = [];
  L.push('小高学三副 · 错题本（题干 / 选项 / 答案 / 解析 全量导出）');
  L.push('导出时间：' + meta.time);
  L.push('题量：' + rows.length + ' 题' + (meta.scope ? '　范围：' + meta.scope : ''));
  L.push('='.repeat(46));
  L.push('');
  rows.forEach(r=>{
    L.push('【' + r.no + '】' + r.subject + ' · 第 ' + r.qno + ' 题' + (r.id ? '（' + r.id + '）' : ''));
    L.push('错误次数：' + r.times + ' 次' + (r.last ? '　最近：' + r.last : '') + (r.favorite ? '　★已收藏' : ''));
    L.push('');
    L.push('题干：');
    L.push(plain(r.stem));
    L.push('');
    if(r.opts.length){
      L.push('选项：');
      r.opts.forEach(o=>{
        L.push('  ' + o.letter + '. ' + plain(o.text));
      });
      L.push('');
    }
    L.push('正确答案：' + r.right);
    if(r.mine) L.push('你的答案：' + r.mine + (r.ok ? '（已改对）' : ''));
    L.push('');
    L.push('解析：');
    L.push(r.analysis ? plain(r.analysis) : '（题库中暂无解析）');
    if(r.notes){
      L.push('');
      L.push('我的笔记：');
      L.push(r.notes);
    }
    L.push('');
    L.push('-'.repeat(46));
    L.push('');
  });
  return L.join('\n');
}
/* ---- Markdown ---- */
function expRenderMd(rows, meta){
  const L = [];
  L.push('# 小高学三副 · 错题本');
  L.push('');
  L.push('- 导出时间：' + meta.time);
  L.push('- 题量：**' + rows.length + ' 题**' + (meta.scope ? '（' + meta.scope + '）' : ''));
  L.push('');
  L.push('---');
  L.push('');
  rows.forEach(r=>{
    L.push('## ' + r.no + '. ' + r.subject + ' · 第 ' + r.qno + ' 题');
    L.push('');
    L.push('> 错 ' + r.times + ' 次' + (r.last ? ' · 最近 ' + r.last : '') + (r.favorite ? ' · ★收藏' : ''));
    L.push('');
    L.push('**题干**');
    L.push('');
    L.push(expMdBody(r.stem));
    L.push('');
    if(r.opts.length){
      r.opts.forEach(o=>{
        const hit = r.right.indexOf(o.letter) >= 0;
        L.push('- ' + (hit ? '**' : '') + o.letter + '. ' + expMdBody(o.text).replace(/\n/g,' ') + (hit ? ' ✔**' : ''));
      });
      L.push('');
    }
    L.push('- 正确答案：**' + r.right + '**');
    if(r.mine) L.push('- 你的答案：' + r.mine + (r.ok ? '（已改对）' : ''));
    L.push('');
    L.push('**解析**');
    L.push('');
    L.push(r.analysis ? expMdBody(r.analysis) : '_题库中暂无解析_');
    if(r.notes){
      L.push('');
      L.push('**我的笔记**');
      L.push('');
      L.push(expMdBody(r.notes));
    }
    L.push('');
    L.push('---');
    L.push('');
  });
  return L.join('\n');
}
/* Markdown 里图片标记换成标准语法 */
function expMdBody(t){
  return plain(t)
    .split('\n')
    .map(line0=>line0)
    .join('\n')
    .replace(/\[图\]/g, '_（见原题配图）_');
}
/* ---- HTML（单文件，图片内嵌 base64，拷走就能看） ---- */
function expRenderHtml(rows, meta, imgMap){
  const E = x => esc(x).replace(/\n/g, '<br>');
  const bodyOf = (t)=>{
    let h = esc(String(t||''));
    h = h.replace(/\[\[IMG:([^\]]+)\]\]/g, (m,p)=>{
      const u = imgMap && imgMap[p];
      return u ? '<img class="fig" src="' + u + '" alt="">' : '<span class="figmiss">[图：' + p + ']</span>';
    });
    h = h.replace(/\[img:([^\]]+)\]/g, (m,p)=>{
      const u = imgMap && imgMap[p];
      return u ? '<img class="fig" src="' + u + '" alt="">' : '<span class="figmiss">[图：' + p + ']</span>';
    });
    return h.replace(/\n/g, '<br>');
  };
  const css = [
    'body{margin:0;padding:22px 16px 60px;background:#f4f6f9;color:#1b2331;',
    'font:15px/1.75 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}',
    '.wrap{max-width:820px;margin:0 auto}',
    'h1{font-size:19px;margin:0 0 6px}',
    '.meta{font-size:12.5px;color:#65718a;line-height:1.9;padding-bottom:12px;border-bottom:1px solid #dde3ec;margin-bottom:16px}',
    '.q{background:#fff;border:1px solid #e3e8f0;border-radius:13px;padding:15px 16px 13px;margin:0 0 14px;',
    'box-shadow:0 2px 10px -8px rgba(20,40,80,.4)}',
    '.q h2{font-size:14.5px;margin:0 0 4px;color:#0f2748}',
    '.q h2 .no{color:#2b6cff;font-weight:800;margin-right:6px}',
    '.tag{font-size:11.5px;color:#7a879f;margin:0 0 10px}',
    '.sec{margin-top:11px}',
    '.sec b{display:block;font-size:12px;color:#5c6a84;letter-spacing:.5px;margin-bottom:3px;font-weight:700}',
    '.stem{font-size:15px;line-height:1.85}',
    'ol.opts{list-style:none;margin:4px 0 0;padding:0}',
    'ol.opts li{padding:5px 9px;border-radius:8px;margin:0 0 4px;background:#f6f8fb;font-size:14.5px;line-height:1.7}',
    'ol.opts li.hit{background:#e8f6ec;box-shadow:inset 0 0 0 1px #b6e0c2}',
    'ol.opts li.hit .lt{color:#12894a}',
    'ol.opts .lt{font-weight:800;color:#4a5a76;margin-right:7px}',
    '.ansline{font-size:14.5px;margin-top:2px}',
    '.ansline .k{color:#5c6a84;font-size:12px;margin-right:6px}',
    '.ansline .v{font-weight:800;color:#12894a;font-size:15px}',
    '.ansline .v.bad{color:#c9342f}',
    '.ana{background:#fbfcfe;border-left:3px solid #2b6cff;border-radius:0 9px 9px 0;',
    'padding:9px 12px;font-size:14.5px;line-height:1.85}',
    '.note{background:#fffbe9;border-left:3px solid #e0a800;border-radius:0 9px 9px 0;',
    'padding:9px 12px;font-size:14px;line-height:1.8}',
    '.fig{display:block;max-width:100%;height:auto;border-radius:9px;margin:8px 0;background:#fff}',
    '.figmiss{display:inline-block;font-size:12px;color:#b0642a;background:#fff2e4;',
    'border-radius:6px;padding:1px 7px}',
    '.empty{font-size:13px;color:#98a3b8}'
  ].join('');
  const cards = rows.map(r=>{
    const optHtml = r.opts.length
      ? '<ol class="opts">' + r.opts.map(o=>{
          const hit = r.right.indexOf(o.letter) >= 0;
          return '<li' + (hit ? ' class="hit"' : '') + '><span class="lt">' + o.letter +
                 '</span>' + bodyOf(o.text) + '</li>';
        }).join('') + '</ol>'
      : '';
    const mineHtml = r.mine
      ? '<div class="ansline"><span class="k">你的答案</span><span class="v' +
        (r.ok ? '' : ' bad') + '">' + esc(r.mine) + '</span>' +
        (r.ok ? ' <span style="font-size:12px;color:#7a879f">（已改对）</span>' : '') + '</div>'
      : '';
    return '<div class="q">' +
      '<h2><span class="no">' + r.no + '</span>' + esc(r.subject) + ' · 第 ' + esc(String(r.qno)) + ' 题</h2>' +
      '<div class="tag">错 ' + r.times + ' 次' + (r.last ? ' · 最近 ' + esc(r.last) : '') +
      (r.favorite ? ' · ★收藏' : '') + '</div>' +
      '<div class="sec"><b>题干</b><div class="stem">' + bodyOf(r.stem) + '</div></div>' +
      (optHtml ? '<div class="sec"><b>选项</b>' + optHtml + '</div>' : '') +
      '<div class="sec"><div class="ansline"><span class="k">正确答案</span><span class="v">' +
      esc(r.right) + '</span></div>' + mineHtml + '</div>' +
      '<div class="sec"><b>解析</b><div class="ana">' +
      (r.analysis ? bodyOf(r.analysis) : '<span class="empty">题库中暂无解析</span>') + '</div></div>' +
      (r.notes ? '<div class="sec"><b>我的笔记</b><div class="note">' + bodyOf(r.notes) + '</div></div>' : '') +
      '</div>';
  }).join('');
  return '<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>小高学三副 · 错题本</title><style>' + css + '</style></head><body><div class="wrap">' +
    '<h1>小高学三副 · 错题本</h1>' +
    '<div class="meta">导出时间：' + esc(meta.time) + '<br>题量：' + rows.length + ' 题' +
    (meta.scope ? '<br>范围：' + esc(meta.scope) : '') + '</div>' +
    cards + '</div></body></html>';
}
/* 把用到的图片读成 base64，失败就留占位 */
function expCollectImgs(rows){
  const names = [];
  rows.forEach(r=>{
    const all = r.stem + '\n' + r.opts.map(o=>o.text).join('\n') + '\n' + r.analysis;
    let m;
    const re = /\[\[?img:([^\]]+)\]\]?/gi;
    while((m = re.exec(all))){
      if(names.indexOf(m[1]) < 0) names.push(m[1]);
    }
  });
  return names;
}
function expLoadImg(name){
  return new Promise(resolve=>{
    const url = 'images/' + String(name).replace(/\s/g, '%20');
    const done = b64 => resolve({ name: name, b64: b64 });
    try{
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'blob';
      xhr.onload = ()=>{
        if(xhr.status === 200 || xhr.status === 0){
          const b = xhr.response;
          if(!b){ done(null); return; }
          const fr = new FileReader();
          fr.onload = ()=>done(fr.result);
          fr.onerror = ()=>done(null);
          fr.readAsDataURL(b);
        }else done(null);
      };
      xhr.onerror = ()=>done(null);
      xhr.send();
    }catch(e){ done(null); }
  });
}
/* 统一落盘：主路原生桥 → 次路 a[download] → 兜底弹窗给人复制 */
function expSave(name, text, mime, fallbackTitle){
  if(hasFileBridge()){
    try{
      const ok = (typeof AndroidFile.saveTextOverwrite === 'function')
        ? AndroidFile.saveTextOverwrite(name, text)
        : AndroidFile.saveText(name, text);
      if(ok){ toast('已导出：' + name); return true; }
    }catch(e){}
  }
  try{
    const blob = new Blob([text], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
    toast('已导出：' + name);
    return true;
  }catch(e){}
  sheet(fallbackTitle || '导出内容（长按全选复制）', (card, mask)=>{
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'width:100%;height:260px;box-sizing:border-box;border:1px solid var(--line);' +
      'border-radius:10px;padding:9px;font-size:11.5px;background:var(--bg);color:var(--text);' +
      'font-family:monospace;line-height:1.6';
    const cp = document.createElement('button');
    cp.className = 'btn btn-primary';
    cp.textContent = '全选';
    cp.onclick = ()=>{ ta.focus(); ta.select(); try{ document.execCommand('copy'); toast('已复制'); }catch(e){} };
    card.appendChild(ta); card.appendChild(cp);
  });
  return true;
}
/* 主流程：list 是 [{k,q}]，fmt 是 txt / md / html */
function exportWrong(list, fmt){
  if(!list || !list.length){ toast('没有错题可导'); return; }
  const rows = list.map(expBuildRow);
  const scopeParts = [];
  const cnt = {};
  rows.forEach(r=>{ cnt[r.times] = (cnt[r.times] || 0) + 1; });
  Object.keys(cnt).map(Number).sort((a, b)=>b - a).forEach(c=>{
    scopeParts.push('错 ' + c + ' 次 ' + cnt[c] + ' 题');
  });
  const meta = { time: expHumanTime(), scope: scopeParts.join(' · ') };
  const base = '错题本_' + expSafeName(subjName(S.subj)) + '_' + expStamp();

  if(fmt === 'html'){
    const names = expCollectImgs(rows);
    toast('正在打包 ' + names.length + ' 张配图…');
    Promise.all(names.map(expLoadImg)).then(arr=>{
      const imgMap = {};
      arr.forEach(o=>{ if(o && o.b64) imgMap[o.name] = o.b64; });
      const html = expRenderHtml(rows, meta, imgMap);
      expSave(base + '.html', html, 'text/html;charset=utf-8', '导出内容（长按全选复制）');
    });
    return;
  }
  if(fmt === 'md'){
    expSave(base + '.md', expRenderMd(rows, meta), 'text/markdown;charset=utf-8');
    return;
  }
  expSave(base + '.txt', expRenderTxt(rows, meta), 'text/plain;charset=utf-8');
}
/* 导出入口弹层：先选范围，再选格式 */
function openExportSheet(){
  const all = (wrongListCache || []).slice();
  const picked = selectedWrongItems();
  const useSel = picked.length > 0;
  const list = useSel
    ? all.filter(x=>picked.some(p=>p.k === x.k && p.i === x.q.i))
    : all;
  if(!all.length){ toast('当前没有错题'); return; }
  sheet('导出错题', (card, mask)=>{
    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:12.5px;color:var(--sub);line-height:1.8;margin-bottom:12px';
    tip.textContent = '将导出 ' + list.length + ' 题：题干、全部选项、正确答案、你的答案、解析、笔记，一题不落。'
      + (useSel ? '（已按勾选筛选，勾了 ' + picked.length + ' 题）' : '（当前筛选下的全部错题）');
    card.appendChild(tip);
    const mk = (label, sub, fmt)=>{
      const b = document.createElement('button');
      b.className = 'btn btn-default';
      b.style.cssText = 'width:100%;text-align:left;height:auto;padding:11px 13px;margin-bottom:9px;' +
        'display:block;line-height:1.5';
      b.innerHTML = '<b style="font-size:14px">' + label + '</b>' +
        '<span style="display:block;font-size:11.5px;color:var(--sub);margin-top:3px">' + sub + '</span>';
      b.onclick = ()=>{ mask.remove(); setTimeout(()=>exportWrong(list, fmt), 60); };
      card.appendChild(b);
    };
    mk('TXT 纯文本', '一行一项，最省体积，任何设备都能打开、能直接粘进聊天框', 'txt');
    mk('Markdown', '带标题层级与选项加粗，适合丢进笔记软件或喂给 AI 复习', 'md');
    mk('HTML 图文单页', '配图直接内嵌进文件，双击就能看原始题面，最完整', 'html');
  });
}

/* ================= 模拟考试 ================= */
function bindChips(){
  $('chip-count').querySelectorAll('button').forEach(b=>{
    b.onclick = ()=>{
      $('chip-count').querySelectorAll('button').forEach(x=>x.classList.remove('active'));
      b.classList.add('active'); S.examCfg.count = +b.dataset.v;
    };
  });
  $('chip-time').querySelectorAll('button').forEach(b=>{
    b.onclick = ()=>{
      $('chip-time').querySelectorAll('button').forEach(x=>x.classList.remove('active'));
      b.classList.add('active'); S.examCfg.min = +b.dataset.v;
    };
  });
  $('chip-scope').querySelectorAll('button').forEach(b=>{
    b.onclick = ()=>{
      $('chip-scope').querySelectorAll('button').forEach(x=>x.classList.remove('active'));
      b.classList.add('active'); S.examCfg.scope = b.dataset.v;
      updateExamTip();
    };
  });
}
function updateExamTip(){
  const sc = S.examCfg.scope;
  const u = userOf(S.subj);
  let n = 0, label = '';
  if(sc==='cur'){
    n = (subjMeta(S.subj)||{}).count||0;
    label = subjName(S.subj)+'全题库';
  }else if(sc==='wrong'){
    n = Object.keys(u.wrong).length;
    label = '本科错题';
  }else if(sc==='todo'){
    /* 只做未做：本科题库里还没有作答记录的题（含关联组，下面按单元折算） */
    const b = book(S.subj);
    n = b.length ? b.filter(q=>!u.answers[q.i]).length : Math.max(0, ((subjMeta(S.subj)||{}).count||0) - Object.keys(u.answers||{}).length);
    label = '本科未做';
  }else{
    n = (subjMeta(S.subj)||{}).count||0;
    label = subjName(S.subj)+'全题库';
  }
  const c = S.examCfg.count===0 ? n : Math.min(S.examCfg.count, n);
  $('exam-tip').textContent = label+'可用 '+n+' 题，本次出 '+c+' 题，'+
    (S.examCfg.min?('限时 '+S.examCfg.min+' 分钟'):'不限时');
}

async function startExam(){
  if(S.exam && S.exam.running){ toast('考试进行中'); return; }
  try{ if(window.__AUTOBAK) window.__AUTOBAK.snapshot('startExam'); }catch(_){}
  const cfg = S.examCfg;
  let units = [];   // 抽题单元：单题=1单元；关联组(同 q.g)=整组1单元
  try{
    await loadCatalog();   // 确保章节目录就绪，屏蔽过滤才准确
    const collectUnits = (k)=>{
      const arr = book(k);
      const local = [], mapG = {};
      arr.forEach(q=>{
        if(q.g){
          let u = mapG[q.g];
          if(!u){ u = {k:k, g:q.g, ids:[]}; mapG[q.g] = u; local.push(u); }
          u.ids.push({i:q.i, gi:q.gi||0, n:q.n||0});
        }else{
          local.push({k:k, g:null, ids:[{i:q.i, gi:0, n:q.n||0}]});
        }
      });
      local.forEach(u=>{ if(u.ids.length>1) u.ids.sort((a,b)=>a.gi-b.gi); });
      local.forEach(u=>units.push(u));
    };
    /* 出题范围三选项：只做未做 / 只做错题 / 本科全题库
       —— 一律锁定在当前科目（S.subj）内出题，不再有四科混合与收藏题。 */
    if(cfg.scope==='wrong'){
      await loadSubject(S.subj);
      const u = userOf(S.subj);
      Object.keys(u.wrong).filter(id=>getQ(S.subj,id))
        .sort((a,b)=>((u.wrong[b].c||0)-(u.wrong[a].c||0)))
        .forEach(id=>{
          units.push({k:S.subj, g:null, ids:[{i:id, gi:0, n:(getQ(S.subj,id)||{}).n||0}]});
        });
    }else if(cfg.scope==='todo'){
      await loadSubject(S.subj);
      const u = userOf(S.subj);
      collectUnits(S.subj);
      /* 单元内只要还有一道小题没作答过，整单元就进池
         —— 关联组共用一张图，缺一块就没法做，所以按整组带进去。 */
      units = units.filter(un=>un.ids.some(x=>!(u.answers||{})[x.i]));
    }else{
      /* 本科全题库（含老存档里的 all / fav，一律兜到这里） */
      await loadSubject(S.subj);
      collectUnits(S.subj);
    }
  }catch(e){ toast(e.message); return; }

  // 屏蔽章节：整单元过滤（组内任一题被屏蔽 → 整组不进池，保证组完整）
  const unitBefore = units.length;
  units = units.filter(u=>u.ids.every(x=>{
    const q = getQ(u.k, x.i);
    return q && !isQuestionBlocked(u.k, q.n);
  }));
  const blockedCnt = unitBefore - units.length;
  if(!units.length){ toast('这个范围没有题（可能被章节屏蔽全滤掉了）'); return; }
  const picked = shuffle(units);
  const n = cfg.count===0 ? picked.length : Math.min(cfg.count, picked.length);
  const drawnUnits = picked.slice(0,n);
  // 展开为小题序列；每项记录所属单元序号 u（组内题 u 相同）
  const items = [];
  drawnUnits.forEach((u, ui)=>{
    u.ids.forEach(x=>{ items.push({k:u.k, i:x.i, u:ui}); });
  });
  if(blockedCnt) toast('已按章节屏蔽排除 '+blockedCnt+' 题');
  S.exam = {
    items, unitTotal: drawnUnits.length, index:0, answers:{}, running:true, done:false,
    left: cfg.min? cfg.min*60 : 0, countUp: !cfg.min,
    elapsed:0, timer:null, score:0, scope:cfg.scope
  };
  $('exam-setup').classList.remove('hide');
  $('exam-setup').classList.add('hide');
  $('exam-doing').classList.remove('hide');
  $('exam-result').classList.add('hide');

  clearInterval(S.exam.timer);
  S.exam.timer = setInterval(tickExam, 1000);
  renderExam();
  saveExamState();
}

function tickExam(){
  const e = S.exam; if(!e || !e.running) return;
  e.elapsed++;
  if(e.countUp){ e.left = e.elapsed; }
  else{
    e.left--;
    if(e.left<=0){ e.left = 0; finishExam(true); return; }
  }
  const t = $('exam-timer');
  if(t) t.textContent = fmtTime(e.left);
}

let examNextTimer = null;
function examAutoAdvance(){
  const e = S.exam;
  if(!e || !e.running || !S.settings.examAutoNext) return;
  clearTimeout(examNextTimer);
  // 立刻跳，不等待（速度优先）
  if(e.index < e.items.length - 1) examNext();
}
function examNext(){
  const e = S.exam;
  if(!e || !e.running) return;
  if(e.index >= e.items.length-1){ toast('已经是最后一题，交卷吧'); return; }
  e.index++;
  renderExam(); window.scrollTo(0,0);
}
function examKey(it){ return it.k+'|'+it.i; }
function examCur(){ const e=S.exam; return e? e.items[e.index] : null; }

/* ===== 倒计时：可自改 + 自动重算 ===== */
function todayStr(){
  const d=new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function examTargetDate(){
  // 优先用考试日期锚点；没有则按今天+examDays 推算
  if(S.settings.examBase && /^\d{4}-\d{2}-\d{2}$/.test(S.settings.examBase)){
    const p=S.settings.examBase.split('-').map(Number);
    return new Date(p[0],p[1]-1,p[2]);
  }
  const d=new Date(); d.setHours(0,0,0,0);
  d.setDate(d.getDate() + (Number(S.settings.examDays)||0));
  return d;
}
function daysUntilExam(){
  const t=examTargetDate();
  const n=new Date(); n.setHours(0,0,0,0);
  return Math.ceil((t-n)/86400000);
}
function updateCountdown(){
  const row=$('ec-days-row'), de=$('ec-days');
  if(!de && !row) return;
  const base = String(S.settings.examBase||'');
  const set = /^\d{4}-\d{2}-\d{2}$/.test(base);
  // 没设日期就不编数字：直接显示待设置，不再凭空跳个 130
  if(!set){
    if(row) row.innerHTML = '还没设置考试日期，点这里设置 ›';
    return;
  }
  const n=daysUntilExam();
  let tail = ' 天 ›';
  if(n===0) tail = ' 天（就是今天）›';
  else if(n<0) tail = ' 天（已过）›';
  if(row) row.innerHTML = '距离考试还有 <b id="ec-days">'+(n>0?n:0)+'</b>'+tail;
  else de.textContent = String(n>=0? n : 0);
}
function openExamDaySetting(){
  const t=examTargetDate();
  sheet('设置考试倒计时',(card,mask)=>{
    const wrap=document.createElement('div');
    wrap.style.cssText='display:flex;flex-direction:column;gap:14px';
    // 方式一：直接填天数
    const row1=document.createElement('div');
    row1.innerHTML='<div style="font-size:12.5px;color:var(--sub);margin-bottom:6px">距考试天数（从今天起算）</div>'
      +'<input id="ecd-days" type="number" min="0" value="'+(Number(S.settings.examDays)||'')+'" '
      +'style="width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--text);font-size:15px">';
    // 方式二：直接填考试日期
    const row2=document.createElement('div');
    row2.innerHTML='<div style="font-size:12.5px;color:var(--sub);margin-bottom:6px">或直接选考试日期</div>'
      +'<input id="ecd-date" type="date" value="'+todayStr()+'" '
      +'style="width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--text);font-size:15px">';
    const tip=document.createElement('div');
    tip.style.cssText='font-size:11px;color:var(--sub);line-height:1.6';
    tip.textContent='小提示：填天数后会自动按今天重新计时；若填了考试日期，则以日期为准，每天自动递减。';
    const btn=document.createElement('button');
    btn.className='btn btn-primary';
    btn.style.cssText='width:100%;margin-top:4px';
    btn.textContent='保存并重新计时';
    btn.onclick=()=>{
      const dayVal=$('ecd-days').value.trim();
      const dateVal=$('ecd-date').value.trim();
      if(dateVal && /^\d{4}-\d{2}-\d{2}$/.test(dateVal)){
        S.settings.examBase=dateVal;
        const dd=new Date(dateVal+'T00:00:00');
        if(!isNaN(dd.getTime())){
          const n=new Date(); n.setHours(0,0,0,0);
          S.settings.examDays=Math.max(0,Math.round((dd-n)/86400000));
        }
      } else if(dayVal!==''){
        const n=Math.max(0,parseInt(dayVal,10)||0);
        S.settings.examDays=n;
        // 锚定为目标日期，之后逐日递减，才是真正的“重新计时”
        const d=new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate()+n);
        S.settings.examBase = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
      }
      save(); updateCountdown(); mask.remove();
      toast('倒计时已设为 '+daysUntilExam()+' 天');
    };
    wrap.appendChild(row1); wrap.appendChild(row2); wrap.appendChild(tip); wrap.appendChild(btn);
    card.appendChild(wrap);
  });
}
function updateExamHero(){
  const hs = S.history.slice().reverse();
  const recent = hs.slice(0,5);
  const avg = recent.length ? Math.round(recent.reduce((s,h)=>s+(h.total? h.right/h.total*100:0),0)/recent.length*10)/10 : 0;
  const se = $('ec-score'); if(se) se.textContent = avg ? avg.toFixed(1) : '—';
  const pl = (typeof passLineOf === 'function') ? passLineOf(S.subj) : 90;
  const pass = hs.filter(h=>h.total && (h.right/h.total*100) >= pl).length;
  const pe = $('ec-pass'); if(pe) pe.textContent = pass;
  const u = userOf(S.subj);
  const we = $('ec-wrong'); if(we) we.textContent = Object.keys(u.wrong).length;
  // 距考试天数：examBase(考试日期) + examDays，改后自动重算
  updateCountdown();
}
function renderExam(){
  const e = S.exam;
  if(!e || e.done){
    $('exam-setup').classList.toggle('hide', !!(e&&e.done));
    $('exam-doing').classList.add('hide');
    $('exam-result').classList.toggle('hide', !(e&&e.done));
    if(e && e.done) renderExamResult();
    else { updateExamTip(); updateExamHero(); }
    return;
  }
  if(!e.running){ $('exam-setup').classList.remove('hide'); $('exam-doing').classList.add('hide'); $('exam-result').classList.add('hide'); updateExamTip(); updateExamHero(); return; }

  $('exam-setup').classList.add('hide');
  $('exam-doing').classList.remove('hide');
  $('exam-result').classList.add('hide');

  const it = examCur(); if(!it) return;
  const q = getQ(it.k, it.i); if(!q) return;
  const grp = groupOf(it.k, q.i);
  $('exam-prog').textContent = '第 '+((it.u||0)+1)+' / '+(e.unitTotal||e.items.length)+' 题';
  $('exam-timer').textContent = fmtTime(e.left);
  $('exam-no').textContent = (grp? '关联题 '+grp.idx+'/'+grp.total : '第 '+q.n+' 题')+' · '+subjName(it.k);
  $('exam-badges').innerHTML = '';
  if(grp && q.sm){
    const st=(q.q||'').replace(/\[\[IMG:[^\]]+\]\]/g,'').trim();
    $('exam-question').innerHTML=(st?'<span class="gstem">'+esc(st)+'</span>':'')+'<b>第 '+grp.idx+' 小题：</b>'+rich(q.sm);
  } else {
    $('exam-question').innerHTML = rich(q.q);
  }

  // 关联题组图（第16章传真图）：考试页也显示
  let efig = $('exam-fig');
  if(!efig){
    efig = document.createElement('div');
    efig.id = 'exam-fig'; efig.className = 'gfig';
    $('exam-question').parentNode.insertBefore(efig, $('exam-question'));
  }
  efig.replaceChildren();
  if(grp && grp.imgs && grp.imgs.length){
    grp.imgs.forEach((name, i)=>{
      const f = document.createElement('figure');
      const im = document.createElement('img');
      im.src = 'images/' + name; im.alt=''; im.loading='lazy'; im.style.cursor='zoom-in';
      const tg = document.createElement('span'); tg.className='tag'; tg.textContent='图'+(i+1);
      f.appendChild(im); f.appendChild(tg); efig.appendChild(f);
    });
  }

  // 关联题 1~10 小题切换（本地模拟，仅气象传真图组）
  let edots = $('exam-dots');
  if(!edots){
    edots = document.createElement('div');
    edots.id = 'exam-dots'; edots.className = 'gdots';
    $('exam-options').parentNode.insertBefore(edots, $('exam-options'));
  }
  edots.replaceChildren();
  if(grp){
    grp.ids.forEach((gid, gi)=>{
      const pos = e.items.findIndex(x=>x.i===gid);
      if(pos < 0) return;
      const b = document.createElement('button');
      const answered = !!e.answers[examKey(e.items[pos])];
      if((gi+1)===grp.idx) b.className = 'cur';
      else if(answered) b.className = 'ans';
      b.textContent = gi+1;
      b.onclick = ()=>{ e.index = pos; renderExam(); window.scrollTo(0,0); };
      edots.appendChild(b);
    });
  }
  const picked = e.answers[examKey(it)];
  const box = $('exam-options'); box.replaceChildren();
  ARR.forEach((letter,idx)=>{
    const b = document.createElement('button');
    b.className = 'option'+(picked===letter?' picked':'');
    b.innerHTML = '<span class="letter">'+letter+'</span><span class="content">'+
      (rich(q.o[idx]||'')||'<span style="opacity:.5">—</span>')+'</span>';
    b.onclick = ()=>{
      if(!S.exam || !S.exam.running) return;
      const kk = examKey(it);
      if(e.answers[kk]===letter) delete e.answers[kk];
      else e.answers[kk] = letter;
      renderExam();
      examAutoAdvance();
    };
    box.appendChild(b);
  });
  $('exam-prev').disabled = e.index===0;
  $('exam-next').textContent = e.index===e.items.length-1 ? '最后一题' : '下一题';
}

function openAnswerCard(){
  const e = S.exam; if(!e) return;
  // 按“题位(单元)”聚合：关联组10小题=1格
  const umap = {};
  e.items.forEach((it, idx)=>{
    const ui = it.u||0;
    if(!umap[ui]) umap[ui] = {first:idx, idxList:[]};
    umap[ui].idxList.push(idx);
  });
  const ukeys = Object.keys(umap).map(Number).sort((a,b)=>a-b);
  const totalUnits = ukeys.length;
  let answeredUnits = 0;
  ukeys.forEach(ui=>{
    if(umap[ui].idxList.some(idx=>e.answers[examKey(e.items[idx])])) answeredUnits++;
  });
  sheet('答题卡 · 已答 '+answeredUnits+' / '+totalUnits,(card, mask)=>{
    const grid = document.createElement('div');
    grid.className = 'card-grid';
    ukeys.forEach((ui, order)=>{
      const u = umap[ui];
      const last = u.idxList[u.idxList.length-1];
      const isCur = (e.index>=u.first && e.index<=last);
      const anyAns = u.idxList.some(idx=>e.answers[examKey(e.items[idx])]);
      const b = document.createElement('button');
      b.className = (anyAns?'ans':'') + (isCur?' cur':'');
      b.textContent = order+1;
      b.onclick = ()=>{ e.index = u.first; mask.remove(); renderExam(); window.scrollTo(0,0); };
      grid.appendChild(b);
    });
    card.appendChild(grid);
    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:12px;color:var(--sub);margin-top:12px';
    tip.textContent = '蓝色=已作答，描边=当前题。点题号直接跳（含多小问的题算一格）。';
    card.appendChild(tip);
  });
}

function finishExam(auto){
  const e = S.exam; if(!e || !e.running) return;
  clearInterval(e.timer);
  clearExamState();
  e.running = false; e.done = true;

  let right = 0, wrong = 0, blank = 0;
  const ustat = {};   // 单元 -> {total, correct, answered}
  e.items.forEach(it=>{
    const q = getQ(it.k, it.i); if(!q) return;
    const ui = it.u||0;
    if(!ustat[ui]) ustat[ui] = {total:0, correct:0, answered:0};
    ustat[ui].total++;
    const kk = examKey(it);
    const p = e.answers[kk];
    const u = userOf(it.k);
    if(p){
      ustat[ui].answered++;
      const ok = p===q.a;
      u.answers[q.i] = {p, ok, t:Date.now(), ch:q.ch||'', sec:q.sec||''};
      if(ok){ ustat[ui].correct++; if(S.settings.autoRemove) delete u.wrong[q.i]; }
      else{
        const w = u.wrong[q.i] || {c:0,t:0};
        w.c=(w.c||0)+1; w.t=Date.now(); u.wrong[q.i]=w;
      }
    }
  });
  // 一个关联组=1题：组内全对→该题对；全未答→该题空；否则→该题错
  Object.keys(ustat).forEach(ui=>{
    const s = ustat[ui];
    if(s.answered===0){ blank++; }
    else if(s.correct===s.total){ right++; }
    else { wrong++; }
  });
  const _unitTotal = Object.keys(ustat).length;
  e.score = right; e.stat = {right, wrong, blank, total:_unitTotal};
  S.lastPractice = null;

  // 记录考试历史 + 当日刷题量
  logDay(right + wrong);
  /* 历史记录连题目明细一起存 —— 点进去能重做错题。
     每场 160 题约 6~9KB，localStorage 撑不住 2000 场，
     所以：最近 80 场留明细，更早的只留统计数字（照样能看分数、能删）。 */
  const _detail = {
    items: e.items.map(it=>({k:it.k, i:it.i, u:it.u||0})),
    ans: Object.assign({}, e.answers||{}),
    dur: e.elapsed||0
  };
  S.history.push({
    t: Date.now(),
    scope: e.scope,
    name: (e.scope==='all' ? '四科混合' : subjName(S.subj)),
    right, total: (e.stat? e.stat.total : e.items.length),
    used: e.elapsed,
    items: _detail.items,
    ans: _detail.ans,
    stat: {right, wrong, blank, total:_unitTotal},
    subj: S.subj
  });
  /* 只给最近 80 场保留明细，老的剥掉，防止 localStorage 写爆 */
  if(S.history.length > 80){
    const cut = S.history.length - 80;
    for(let _i=0; _i<cut; _i++){
      const h = S.history[_i];
      if(h && h.items){ delete h.items; delete h.ans; delete h.stat; }
    }
  }
  if(S.history.length > 2000) S.history = S.history.slice(-2000);   // 只为防爆，2000 场以内全留

  save();
  toast(auto?'时间到，已自动交卷':'已交卷');
  renderExam();
}

function examPerScore(total){
  // 每题分值：满分 100 均摊到题数（160 题 = 0.625 分/题）
  const n = total || 1;
  return 100 / n;
}
function examScoreOf(right, total){
  // 得分 = 答对数 × 每题分值，保留一位小数
  return Math.round(right * examPerScore(total) * 10) / 10;
}
function examPerStr(total){
  const per = examPerScore(total);
  return String(Math.round(per * 1000) / 1000);
}
function renderExamResult(){
  const e = S.exam;
  const st = e.stat || {right:e.score||0, wrong:0, blank:0, total:e.items.length};
  const total = st.total || 1;
  const score = examScoreOf(st.right, total);
  const passLine = (typeof passLineOf === 'function') ? passLineOf(S.subj) : 90;
  $('exam-score').textContent = score + ' 分';
  $('exam-rate').textContent = st.right + ' / ' + total + ' 题答对 · 每题 ' + examPerStr(total) + ' 分 · 满分 100'
    + (score >= passLine
        ? ' · 已达合格线 ' + passLine + ' 分 🎉'
        : ' · 距合格线 ' + passLine + ' 分还差 ' + (Math.round((passLine - score) * 10) / 10) + ' 分');
  $('r-total').textContent = st.total;
  $('r-right').textContent = st.right;
  $('r-wrong').textContent = st.wrong;
  $('r-blank').textContent = st.blank;
  $('r-time').textContent = fmtTime(e.elapsed);
  $('r-acc').textContent = Math.min(pct(st.right, st.total),100)+'%';
}

function reviewExam(){
  const e = S.exam; if(!e) return;
  const items = e.items.map(it=>{
    const q = getQ(it.k, it.i);
    return q ? {k:it.k, q} : null;
  }).filter(Boolean);
  S.practice = {key:S.subj, mode:'review', items, index:0, reveal:{}, order:{}, review:e.answers, ro:1};
  snapshotLast();
  showView('practice');
}

/* ================= 我的 ================= */
function streakDays(){
  let n = 0;
  const d = new Date();
  // 今天没做题就从昨天算起，避免早晚差一天
  if(!S.log[dayKey(d)]) d.setDate(d.getDate()-1);
  while(true){
    if(S.log[dayKey(d)]){ n++; d.setDate(d.getDate()-1); }
    else break;
  }
  return n;
}
function dayCountMap(){
  const m = {};
  Object.keys(S.user).forEach(k=>{
    const a = (S.user[k]||{}).answers || {};
    Object.keys(a).forEach(id=>{
      const t = (a[id]||{}).t; if(!t) return;
      const kk = dayKey(new Date(t));
      m[kk] = (m[kk]||0) + 1;
    });
  });
  Object.keys(S.log||{}).forEach(k=>{ m[k] = Math.max(m[k]||0, S.log[k]||0); });
  return m;
}
function renderHeat(){
  const box = $('heat'); if(!box) return;
  box.replaceChildren();
  const today = new Date(); today.setHours(0,0,0,0);
  // 最后一格固定为本周日，往前 6 周 = 42 格，行行齐整
  const end = new Date(today);
  end.setDate(end.getDate() + (6 - ((today.getDay()+6)%7)));
  const start = new Date(end);
  start.setDate(start.getDate() - 41);
  const counts = dayCountMap();
  const todayK = dayKey();
  const vals = [];
  for(let i=0;i<42;i++){
    const d = new Date(start);
    d.setDate(start.getDate()+i);
    const k = dayKey(d);
    vals.push({d, k, n: counts[k]||0, future: d>today});
  }
  const max = Math.max(1, ...vals.map(v=>v.n));
  vals.forEach(v=>{
    const i = document.createElement('i');
    if(v.future){
      i.className = 'fu';
    }else{
      const lv = v.n===0 ? 0 : Math.min(4, 1 + Math.floor((v.n/max)*3.99));
      if(lv) i.className = 'h'+lv;
    }
    if(v.k===todayK) i.classList.add('today');
    i.title = v.k+' · '+(v.future ? '还没到' : v.n+' 题');
    box.appendChild(i);
  });
  const st = streakDays();
  const todayN = counts[todayK]||0;
  $('streak-txt').textContent = '连续 '+st+' 天 · 今日 '+todayN+' 题';
}
/* 单场考试的错题列表：按单元（关联组）聚合，取组内是否有错 */
function histWrongIds(h){
  if(!h || !h.items || !Array.isArray(h.items)) return [];
  const ans = h.ans || {};
  const byUnit = {};
  h.items.forEach(it=>{
    const ui = it.u||0;
    (byUnit[ui] = byUnit[ui] || []).push(it);
  });
  const out = [];
  Object.keys(byUnit).forEach(ui=>{
    const grp = byUnit[ui];
    let anyAns = false, allOk = true;
    grp.forEach(it=>{
      const p = ans[it.k+'|'+it.i];
      if(p){ anyAns = true; if(p !== (getQ(it.k,it.i)||{}).a) allOk = false; }
      else { allOk = false; }
    });
    if(!anyAns || !allOk){
      grp.forEach(it=>out.push(it));
    }
  });
  return out;
}

/* 从历史记录点进去：只练这场错/空的题 */
function retryHistWrong(idx){
  const h = S.history[idx];
  if(!h){ toast('记录不存在'); return; }
  if(!h.items || !h.items.length){
    toast('这场考试没有存题目明细，只能自己回错题本练');
    return;
  }
  if(S.exam && S.exam.running){ toast('考试进行中，先交卷'); return; }
  const need = [];
  h.items.forEach(x=>{ if(!S.data[x.k] && need.indexOf(x.k)<0) need.push(x.k); });
  Promise.all(need.map(k=>loadSubject(k).catch(()=>{}))).then(()=>{
    const wrongIts = histWrongIds(h);
    const items = wrongIts.map(x=>{
      const q = getQ(x.k, x.i);
      return q ? {k:x.k, q} : null;
    }).filter(Boolean);
    if(!items.length){ toast('这场全对，没有错题'); return; }
    /* [FIX] 不再删除旧作答记录。mode:'wrong' 已经在 choose() 里放行，
       重做后会用最新一次结果覆盖本题记录，累计已答/正确率不会被抹掉。 */
    S.practice = {key:items[0].k, mode:'wrong', items, index:0, reveal:{}, order:{}, review:{}, redoWrong:true};
    snapshotLast();
    save();
    showView('practice');
    toast('这场错了 '+items.length+' 题，重做一遍');
  });
}

/* 从考试历史查看本场全部题目：正确答案 + 你的作答 + 判定（按关联题组） */
function histReviewAll(idx){
  const h = S.history[idx];
  if(!h || !h.items || !h.items.length){ toast('这场考试没存题目明细'); return; }
  const need = [];
  h.items.forEach(x=>{ if(!S.data[x.k] && need.indexOf(x.k)<0) need.push(x.k); });
  Promise.all(need.map(k=>loadSubject(k).catch(()=>{}))).then(()=>{
    const ans = h.ans || {};
    const grpMap = new Map();
    h.items.forEach(it=>{
      const ui = it.u||0;
      if(!grpMap.has(ui)) grpMap.set(ui, []);
      grpMap.get(ui).push(it);
    });
    sheet('全部题目与答案 · '+(h.name||'模拟考试'), (card, mask)=>{
      const tip = document.createElement('div');
      tip.style.cssText='font-size:12px;color:var(--sub);margin-bottom:10px';
      tip.textContent='按原题顺序：✔ 答对 / ✘ 答错 / — 未答；绿色为正确答案';
      card.appendChild(tip);
      const wrap = document.createElement('div');
      wrap.style.cssText='max-height:62vh;overflow:auto';
      let gi = 0;
      grpMap.forEach((grp)=>{
        gi++;
        let anyAns = false, allOk = true;
        grp.forEach(it=>{
          const p = ans[it.k+'|'+it.i];
          const q = getQ(it.k, it.i);
          if(p){ anyAns = true; if(!q || p !== q.a) allOk = false; }
          else allOk = false;
        });
        const status = !anyAns ? '— 未答' : (allOk ? '✔ 答对' : '✘ 答错 / 漏答');
        const cls = allOk && anyAns ? 'ok' : 'bad';
        const blk = document.createElement('div');
        blk.style.cssText='border-top:1px solid var(--line);padding:10px 0;font-size:13px;line-height:1.7';
        let html = '<div style="font-weight:700;margin-bottom:4px">第 '+gi+' 题 <span class="'+cls+'" style="font-weight:600;margin-left:6px">'+status+'</span></div>';
        grp.forEach(it=>{
          const q = getQ(it.k, it.i);
          if(!q){ html += '<div style="color:var(--sub)">题目未加载（'+esc(subjName(it.k))+' #'+esc(it.i)+'）</div>'; return; }
          const p = ans[it.k+'|'+it.i];
          const stemTxt = (q.q||'').replace(/\[\[IMG:[^\]]+\]\]/g,'').trim();
          const qhtml = q.sm ? ((stemTxt ? rich(stemTxt)+' / ' : '') + rich(q.sm)) : rich(q.q||'');
          const optTxt = (L)=>{ const oi = ARR.indexOf(L); return oi>=0 ? rich(q.o[oi]||'') : ''; };
          const okOne = !!p && p===q.a;
          html += '<div style="margin:6px 0;padding:7px 9px;background:var(--soft);border-radius:8px">';
          html += '<div>'+(q.sm?'<b>小题：</b>':'')+qhtml+'</div>';
          html += '<div>你的答案：<b style="color:'+(okOne?'#18a058':'#e54545')+'">'+(p?esc(p)+' '+optTxt(p):'未答')+'</b></div>';
          html += '<div>正确答案：<b style="color:var(--brand)">'+esc(q.a)+' '+optTxt(q.a)+'</b></div>';
          html += '</div>';
        });
        blk.innerHTML = html;
        wrap.appendChild(blk);
      });
      card.appendChild(wrap);
      const b=document.createElement('button');
      b.className='btn btn-default'; b.textContent='关闭';
      b.style.cssText='display:block;width:100%;margin-top:12px';
      b.onclick=()=>mask.remove();
      card.appendChild(b);
    }, {sticky:true});
  });
}

/* 删一场考试记录 */
function delHist(idx, after){
  const h = S.history[idx];
  if(!h) return;
  const d = new Date(h.t);
  sheet('删掉这场考试记录？', (card, mask)=>{
    const p = document.createElement('div');
    p.style.cssText = 'font-size:13.5px;color:var(--text2);line-height:1.8;margin-bottom:16px';
    p.textContent = (h.name||'模拟考试')+' · '+d.toLocaleString()+' · '+h.right+'/'+h.total+'.\n'+
      '删了就从「最近考试」里消失，答题卡和错题本不受影响。';
    const row = document.createElement('div');
    row.className = 'pfoot';
    const no = document.createElement('button');
    no.className='btn btn-default'; no.textContent='算了';
    no.onclick = ()=>mask.remove();
    const yes = document.createElement('button');
    yes.className='btn btn-primary'; yes.textContent='删掉';
    yes.style.background='var(--bad)'; yes.style.boxShadow='none';
    yes.onclick = ()=>{ S.history.splice(idx,1); save(); mask.remove(); toast('已删除'); after&&after(); };
    row.appendChild(no); row.appendChild(yes);
    card.appendChild(p); card.appendChild(row);
  });
}

/* 一键清空全部考试记录（不影响答题/错题本） */
function clearAllHistory(){
  const n = (S.history||[]).length;
  if(!n){ toast('本来就没记录'); return; }
  sheet('清空全部考试记录？', (card, mask)=>{
    const p = document.createElement('div');
    p.style.cssText = 'font-size:13.5px;color:var(--text2);line-height:1.8;margin-bottom:16px';
    p.textContent = '会把 '+n+' 场考试记录全部删掉。'+'\n'+
      '答题记录、错题本、笔记、收藏都不受影响，只是「最近考试」列表清空。';
    const row = document.createElement('div');
    row.className = 'pfoot';
    const no = document.createElement('button');
    no.className='btn btn-default'; no.textContent='算了';
    no.onclick = ()=>mask.remove();
    const yes = document.createElement('button');
    yes.className='btn btn-primary'; yes.textContent='全部清空';
    yes.style.background='var(--bad)'; yes.style.boxShadow='none';
    yes.onclick = ()=>{ S.history = []; save(); mask.remove(); toast('已清空 '+n+' 场'); renderHistory(); };
    row.appendChild(no); row.appendChild(yes);
    card.appendChild(p); card.appendChild(row);
  });
}
function renderHistory(){
  const box = $('hist-list'); if(!box) return;
  box.replaceChildren();
  const h = S.history.slice().reverse();
  $('hist-count').textContent = h.length ? '（'+h.length+' 场）' : '';
  const _clr = $('hist-clear');
  if(_clr){
    _clr.style.display = h.length ? '' : 'none';
    _clr.onclick = (ev)=>{
      ev.stopPropagation();
      clearAllHistory();
    };
  }
  if(!h.length){
    const e = document.createElement('div');
    e.className = 'hist-item';
    e.style.color = 'var(--sub)';
    e.textContent = '还没考过试，去「考试」那边来一场吧。';
    box.appendChild(e);
    return;
  }
  h.forEach((x, ri)=>{
    /* ri 是倒序下标，真实下标要换回来 */
    const idx = S.history.length - 1 - ri;
    const d = new Date(x.t);
    const p = pct(x.right, x.total);
    const hasDetail = !!(x.items && x.items.length);
    const wcount = hasDetail ? Math.max(0, (x.stat&&x.stat.wrong||0) + (x.stat&&x.stat.blank||0)) : 0;

    const row = document.createElement('div');
    row.className = 'hist-item hist-row';
    row.innerHTML = '<div class="l"><div>'+esc(x.name||'模拟考试')+' · '+x.total+' 题'+
        (hasDetail ? '<span class="hist-tag">可重做</span>' : '') + '</div>'+
      '<div class="t">'+d.toLocaleString()+' · 用时 '+fmtTime(x.used||0)+' · 得分 '+examScoreOf(x.right, x.total)+' 分（正确率 '+p+'%）'+
        (hasDetail && wcount ? ' · 错漏 '+wcount+' 题' : '') + '</div></div>'+
      '<div class="s">'+x.right+'/'+x.total+'</div>';

    /* 点整行 = 查看这场全部题目与答案，并可选重做错题 */
    row.onclick = ()=>{
      if(!hasDetail){ toast('这场考试没存题目明细（旧版记录），只能看分数'); return; }
      const wrongIts = histWrongIds(x);
      const wc = wrongIts.length;
      sheet('这场考试', (card, mask)=>{
        const info = document.createElement('div');
        info.style.cssText='font-size:13px;color:var(--text2);line-height:1.9;margin-bottom:14px';
        const st = x.stat || {};
        info.innerHTML = '<div>'+(x.name||'模拟考试')+' · '+d.toLocaleString()+'</div>'+
          '<div>得分 <b style="color:var(--brand)">'+examScoreOf(x.right,x.total)+' 分</b> · '+
          '答对 '+(st.right!=null?st.right:x.right)+' 错 '+(st.wrong||0)+' 空 '+(st.blank||0)+'</div>'+
          '<div>'+(wc ? ('错漏共 '+wc+' 题，重做会把它们的旧作答清掉') : '这场全对，没有错题可重做')+'</div>';
        card.appendChild(info);
        const mk = (txt, cls, fn)=>{
          const b=document.createElement('button'); b.className=cls; b.textContent=txt;
          b.style.cssText='display:block;width:100%;margin:8px 0';
          b.onclick=fn; card.appendChild(b); return b;
        };
        mk('查看全部题目与正确答案（'+x.items.length+' 题）', 'btn btn-primary', ()=>{ mask.remove(); histReviewAll(idx); });
        if(wc) mk('重做这场错题（'+wc+' 题）', 'btn btn-default', ()=>{ mask.remove(); retryHistWrong(idx); });
        mk('只看不回，删掉这条', 'btn btn-default', ()=>{ mask.remove(); delHist(idx, renderHistory); });
      });
    };

    /* 右侧分数块长按也删 —— 比进二级菜单快 */
    const sEl = row.querySelector('.s');
    if(sEl){
      let tmr=null;
      sEl.oncontextmenu = ev=>{ ev.preventDefault(); delHist(idx, renderHistory); };
    }
    box.appendChild(row);
  });
}

/* [NEW] 笔记科目分组的折叠状态
   v2 语义：默认收起。存储里【存在】该 key = 已展开；【不存在】= 收起。 */
const NFOLD_KEY = 'note_fold_v2';
function noteFoldAll(){
  try{ return JSON.parse(localStorage.getItem(NFOLD_KEY) || '{}') || {}; }catch(e){ return {}; }
}
function noteFoldGet(gk){ return !noteFoldAll()[gk]; }   /* true = 收起（默认） */
function noteFoldSet(gk, v){                             /* v=true 表示收起 */
  const m = noteFoldAll();
  if(v) delete m[gk]; else m[gk] = 1;
  try{ localStorage.setItem(NFOLD_KEY, JSON.stringify(m)); }catch(e){}
}
function noteFoldClear(){
  try{ localStorage.removeItem(NFOLD_KEY); }catch(e){}
}
function noteFoldOpenAll(){
  const m = {};
  Object.keys(S.user || {}).forEach(function(k){
    if(Object.keys((S.user[k]||{}).notes || {}).length) m['note|' + k] = 1;
  });
  try{ localStorage.setItem(NFOLD_KEY, JSON.stringify(m)); }catch(e){}
}
function renderMine(){
  const key = S.subj;
  /* [FIX] 「累计已答 / 总正确率」改成全科口径：
     以前只统计当前科目，但标题写的是「累计」，导致换科就变、和首页进度条对不上。 */
  let doneAll = 0, rightAll = 0, today = 0;
  const t0 = todayStart();
  Object.keys(S.user || {}).forEach(k=>{
    const uu = S.user[k] || {};
    const ans = uu.answers || {};
    Object.keys(ans).forEach(id=>{
      const a = ans[id] || {};
      doneAll++;
      if(a.ok) rightAll++;
      if((a.t || 0) >= t0) today++;
    });
  });
  const u = userOf(key);

  $('m-done').textContent = doneAll;
  $('m-acc').textContent = doneAll ? Math.min(pct(rightAll, doneAll),100)+'%' : '—';
  $('m-today').textContent = today;
  let wrongAll = 0;
  Object.keys(S.user).forEach(k=>{ wrongAll += Object.keys(S.user[k].wrong||{}).length; });
  $('m-wrong').textContent = wrongAll;

  $('sw-autonext').classList.toggle('on', S.settings.autoNext);
  $('sw-examauto').classList.toggle('on', S.settings.examAutoNext);
  $('sw-shuffleopt').classList.toggle('on', S.settings.shuffleOpt);
  $('sw-autotts').classList.toggle('on', S.settings.autoTts);
  $('fs-row').querySelectorAll('button').forEach(b=>b.classList.toggle('active', +b.dataset.fs===S.settings.fs));
  $('rate-row').querySelectorAll('button').forEach(b=>b.classList.toggle('active', +b.dataset.rate===+S.settings.rate));
  /* [清理] voice-row 语音切换行已从 index.html 移除，这里的同步与绑定一并删掉，
     留着只是每次渲染都跑两遍 querySelector 的空判。 */

  renderThemePicker();
  renderHeat();
  renderHistory();

  /* [NEW] 笔记：先把所有有笔记的科目全部加载，再分科分组渲染。
     旧版直接 getQ(k,id)，没加载过的科目 S.idx[k] 为 undefined，
     于是跨科笔记全部误报「题目已不在题库」。 */
    const box = $('notes-list');
    if(box){
      /* [NEW] 笔记搜索：输入框有值时，按 笔记正文 / 题干 / 题号 / 章节名 匹配，
         跨科目全部拉平成一个命中列表，逐条高亮；清空输入即恢复原来的分科分组视图。 */
      const nsKey = String(S.noteSearch||'').trim().toLowerCase();
      /* 笔记搜索的范围提示：固定当前科目，旁边给一个切科按钮 */
      try{
        const bar = document.querySelector('.note-search-bar');
        if(bar && !bar.__subjTag){
          const tag = document.createElement('button');
          tag.__subjTag = true;
          tag.className = 'ns-subj';
          tag.style.cssText = 'flex:0 0 auto;height:30px;padding:0 10px;border-radius:9px;' +
            'border:1px solid var(--line);background:var(--bg);color:var(--brand,#2b6cff);' +
            'font-size:12px;font-weight:650;white-space:nowrap';
          tag.onclick = function(){
            const list = (META.subjects || []).map(function(m){ return m.key; });
            const i = list.indexOf(S.subj);
            const nx = list[(i + 1) % list.length];
            S.subj = nx; try{ save(); }catch(e){}
            try{ renderMine(); }catch(e){}
            try{ if(typeof renderHome === 'function') renderHome(); }catch(e){}
            toast('笔记搜索已切到：' + subjName(nx));
          };
          bar.appendChild(tag);
          bar.__subjTag = tag;
        }
        if(bar && bar.__subjTag){ bar.__subjTag.textContent = '本科：' + subjName(key) + ' ⇄'; }
      }catch(e){}
      /* 1) 先筛出带笔记的科目 */
    const perSubj = {};
    Object.keys(S.user || {}).forEach(function(k){
      const nt = (S.user[k] || {}).notes || {};
      const ids = Object.keys(nt).filter(function(id){ return noteText(nt[id]).trim() || noteImgs(nt[id]).length; });
      if(ids.length) perSubj[k] = ids;
    });
    const subjKeys = Object.keys(perSubj);
    /* 2) 只要有一科没加载，先拉起来再重画（避再次误报） */
    const missing = subjKeys.filter(function(k){ return !S.idx[k]; });
    if(missing.length){
      box.innerHTML = '<div class="note-item" style="color:var(--sub)">正在整理笔记…</div>';
      Promise.all(missing.map(function(k){
        return loadSubject(k).catch(function(){ return null; });
      })).then(function(){ renderMine(); }).catch(function(){ renderMine(); });
      return;
    }
    box.replaceChildren();
    /* 3) 收集笔记，按科目分组 */
    const total0 = subjKeys.reduce(function(a,k){ return a + perSubj[k].length; }, 0);
    $('note-count').textContent = total0 ? '（' + total0 + ' 条）' : '';
    if(!total0){
      const e = document.createElement('div');
      e.className = 'note-item';
      e.style.color = 'var(--sub)';
      e.textContent = '还没有笔记，做题时点「笔记」就能记。';
      box.appendChild(e);
      return;
    }

    /* [NEW] 搜索态：命中就不走分科分组，整片拉平渲染 */
    if(nsKey){
      const orderS = (META.subjects || []).map(function(m){ return m.key; });
      const hits = [];
      /* 笔记搜索只看当前科目，与「导出当前科目」口径一致 */
      Object.keys(perSubj).forEach(function(k){
        if(k !== key) return;
        const dirs = catalogOf(k) || [];
        perSubj[k].forEach(function(id){
          const q = getQ(k, id);
          const txt = noteText(S.user[k].notes[id]);
          const n = q ? q.n : null;
          let ci = -1, cn = '';
          if(n != null){ try{ ci = chapterIndexOf(k, n); }catch(e){ ci = -1; } }
          if(ci >= 0 && dirs[ci]) cn = (dirs[ci].title || ('第' + (ci + 1) + ' 章'));
          const hay = (txt + '\n' + (q ? (q.q || '') : '') + '\n' + (q ? ('第' + n + '题 第' + n + ' 题') : '') + '\n' + cn).toLowerCase();
          if(hay.indexOf(nsKey) < 0) return;
          hits.push({k:k, id:id, q:q, txt:txt, n:n, ci:ci, cn:cn,
            imgs:noteImgs(S.user[k].notes[id]),
            ord:orderS.indexOf(k)});
        });
      });
      hits.sort(function(a, b){
        if(a.ord !== b.ord) return a.ord - b.ord;
        if(a.ci !== b.ci) return a.ci - b.ci;
        return (a.n || 1e9) - (b.n || 1e9);
      });
      const subjTotal = (perSubj[key] || []).length;
      $('note-count').textContent = '（' + subjName(key) + ' 命中 ' + hits.length + ' / ' + subjTotal + ' 条）';
      if(!hits.length){
        const e2 = document.createElement('div');
        e2.className = 'note-item';
        e2.style.color = 'var(--sub)';
        e2.textContent = '「' + subjName(key) + '」里没有匹配「' + nsKey + '」的笔记。换个词，或切到别的科目再搜。';
        box.appendChild(e2);
        return;
      }
      const hi = function(s){
        const raw = esc(String(s || ''));
        if(!nsKey) return raw;
        try{
          const re = new RegExp('(' + nsKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
          return raw.replace(re, '<mark style="background:rgba(255,209,26,.45);color:inherit;border-radius:3px;padding:0 1px">$1</mark>');
        }catch(e){ return raw; }
      };
      hits.forEach(function(x){
        const b = document.createElement('button');
        b.className = 'note-item';
        const tt = x.q ? ('第 ' + x.n + ' 题') : esc(x.id);
        b.innerHTML = '<div class="t">' + esc(subjName(x.k)) + ' · ' + tt +
          (x.cn ? (' · ' + esc(x.cn)) : '') + '</div>' + hi(x.txt) + noteThumbStrip(x.imgs || []);
        if(!x.q){ b.classList.add('lost'); b.title = '题目已不在当前题库'; }
        b.onclick = function(){
          if(!x.q){ toast('这条笔记的题目已不在题库，笔记内容仍保留'); return; }
          const arr = book(x.k);
          const idx = arr.findIndex(function(y){ return y.i === x.q.i; });
          openPractice(x.k, 'sequence', arr.map(function(y){ return y.i; }), idx < 0 ? 0 : idx);
        };
        box.appendChild(b);
      });
      return;
    }

    /* 科目排序：当前科目在前，其余按 META 顺序 */
    const order = (META.subjects || []).map(function(m){ return m.key; });
    subjKeys.sort(function(a, b){
      if(a === key) return -1;
      if(b === key) return 1;
      return order.indexOf(a) - order.indexOf(b);
    });

    subjKeys.forEach(function(k){
      const ids = perSubj[k].slice();
      /* 章节归属：同章的笔记集中在一起，顺序按章序 + 题号 */
      const dirs = catalogOf(k) || [];
      ids.sort(function(i1, i2){
        const q1 = getQ(k, i1), q2 = getQ(k, i2);
        const n1 = q1 ? q1.n : 1e9, n2 = q2 ? q2.n : 1e9;
        let c1 = -1, c2 = -1;
        try{ c1 = chapterIndexOf(k, n1); }catch(e){}
        try{ c2 = chapterIndexOf(k, n2); }catch(e){}
        if(c1 !== c2) return c1 - c2;
        return n1 - n2;
      });

      /* 分组头（可折叠） */
      const gk = 'note|' + k;
      const folded = noteFoldGet(gk);
      const head = document.createElement('div');
      head.className = 'note-subj' + (folded ? ' folded' : '');
      head.innerHTML =
        '<span class="ns-t">' + (folded ? '\u25b8' : '\u25be') + '</span>' +
        '<b>' + esc(subjName(k)) + '</b>' +
        '<span class="ns-n">' + ids.length + ' 条</span>';
      head.onclick = function(){
        noteFoldSet(gk, !noteFoldGet(gk));
        renderMine();
      };
      box.appendChild(head);
      if(folded) return;

      let lastChap = null;
      ids.forEach(function(id){
        const q = getQ(k, id);
        const n = q ? q.n : null;
        let ci = -1;
        if(n != null){ try{ ci = chapterIndexOf(k, n); }catch(e){ ci = -1; } }
        /* 每章再插一条章名小标 */
        if(ci !== lastChap){
          lastChap = ci;
          const ch = document.createElement('div');
          ch.className = 'note-chap';
          ch.textContent = ci >= 0 && dirs[ci]
            ? (dirs[ci].title || ('第' + (ci + 1) + ' 章'))
            : '未归章';
          box.appendChild(ch);
        }
        const b = document.createElement('button');
        b.className = 'note-item';
        const head2 = q ? ('第 ' + q.n + ' 题') : esc(id);
        const _dv = S.user[k].notes[id];
        const _dt = noteText(_dv), _da = noteAt(_dv);
        const _im = noteImgs(_dv);
        b.innerHTML = '<div class="t">' + head2 +
          (_im.length ? '<span class="ni-cam">📷 ' + _im.length + '</span>' : '') +
          (_da ? '<span class="ni-at">' + esc(noteTimeText(_da)) + '</span>' : '') +
          '</div>' + esc(_dt) + noteThumbStrip(_im);
        if(!q){
          /* 真正丢失的题才标红，点开不报错只提示 */
          b.classList.add('lost');
          b.title = '题目已不在当前题库';
        }
        b.onclick = function(){
          if(!q){ toast('这条笔记的题目已不在题库，笔记内容仍保留'); return; }
          const arr = book(k);
          const idx = arr.findIndex(function(x){ return x.i === q.i; });
          openPractice(k, 'sequence', arr.map(function(x){ return x.i; }), idx < 0 ? 0 : idx);
        };
        box.appendChild(b);
      });
    });
    return;
  }
}
/* ================= 错题页三 tab：错题本 / 收藏夹 / 笔记 ================= */
let wrongTab = 'wrong';
function wrongTabApply(){
  const map = {wrong:'pane-wrong', fav:'pane-fav', note:'pane-note'};
  Object.keys(map).forEach(function(t){
    const el = $(map[t]); if(el) el.classList.toggle('hide', t !== wrongTab);
  });
  const bar = $('wtab');
  if(bar) bar.querySelectorAll('button').forEach(function(b){
    b.classList.toggle('on', b.dataset.t === wrongTab);
  });
}
function renderWrongAll(){
  wrongTabApply();
  if(wrongTab === 'wrong') renderWrong();
  else if(wrongTab === 'fav') renderFavPane();
  else renderWrongNotePane();
}
/* 收藏夹：当前科目，勾了「看四科」时并入其它科目 */
function renderFavPane(){
  const box = $('fav-list'); if(!box) return;
  const key = S.subj;
  const keys = S.settings.crossWrong
    ? META.subjects.map(m=>m.key).filter(k=>S.data[k] || S.user[k])
    : [key];
  const rows = [];
  keys.forEach(function(k){
    const uu = userOf(k);
    (uu.fav || []).forEach(function(id){
      const q = getQ(k, id);
      if(q) rows.push({k:k, q:q});
    });
  });
  box.replaceChildren();
  const emp = $('fav-empty'); if(emp) emp.classList.toggle('hide', rows.length > 0);
  if(!rows.length) return;
  const gmap = {}, gorder = [];
  keys.forEach(function(k){
    const dirs = catalogOf(k) || [];
    for(let i=0;i<dirs.length;i++){
      const gk = 'fav|' + k + '|' + i;
      gmap[gk] = {k:k, gk:gk, title:(dirs[i].title || ('第' + (i+1) + ' 章')), items:[]};
      gorder.push(gk);
    }
    const gk0 = 'fav|' + k + '|-1';
    gmap[gk0] = {k:k, gk:gk0, title:'其他（未归章）', items:[]};
    gorder.push(gk0);
  });
  rows.forEach(function(x){
    let ci = -1;
    try{ ci = chapterIndexOf(x.k, x.q.n); }catch(e){ ci = -1; }
    const g = gmap['fav|' + x.k + '|' + ci] || gmap['fav|' + x.k + '|-1'];
    if(g) g.items.push(x);
  });
  const grouped = gorder.map(function(gk){ return gmap[gk]; })
                       .filter(function(g){ return g && g.items.length; });
  grouped.forEach(function(g){
    const folded = wrongFoldGet(g.gk);
    const h = document.createElement('div');
    h.className = 'wrong-chap-h' + (folded ? ' folded' : '');
    h.innerHTML = '<span class="wch-t">' + (folded ? '\u25b8' : '\u25be') + '</span>' +
      '<b>\u2b50 ' + esc((keys.length > 1 ? subjName(g.k) + ' · ' : '') + g.title) + '</b>' +
      '<span class="wch-n">' + g.items.length + ' 题</span>';
    h.onclick = function(){ wrongFoldSet(g.gk, !wrongFoldGet(g.gk)); renderFavPane(); };
    box.appendChild(h);
    if(folded) return;
    g.items.forEach(function(x, gi){
      const uu = userOf(x.k);
      const a = uu.answers[x.q.i] || {};
      const b = document.createElement('button');
      b.className = 'wrong-item';
      b.innerHTML = '<div class="q">' + esc(plain(x.q.q).slice(0,120)) + '</div>' +
        '<div class="m"><span>' + esc(subjName(x.k)) + ' 第 ' + x.q.n + ' 题</span>' +
        '<span>答案 ' + esc(x.q.a) + (a.p ? ' · 你选 ' + esc(a.p) : ' · 未做') + '</span></div>';
      b.onclick = function(){
        const items = rows.map(function(y){
          const qq = getQ(y.k, y.q.i);
          return qq ? {k:y.k, q:qq} : null;
        }).filter(Boolean);
        if(!items.length) return;
        S.practice = {key:S.subj, mode:'favorite', items:items, index:gi, reveal:{}, order:{}};
        snapshotLast();
        save(); showView('practice');
      };
      box.appendChild(b);
    });
  });
}
/* 笔记 tab：与「我的 → 我的笔记」同源渲染，落在独立容器，互不覆盖 */
function renderWrongNotePane(){
  const box = $('wnote-list'); if(!box) return;
  const perSubj = {};
  Object.keys(S.user || {}).forEach(function(k){
    const nt = (S.user[k] || {}).notes || {};
    const ids = Object.keys(nt).filter(function(id){ return noteText(nt[id]).trim() || noteImgs(nt[id]).length; });
    if(ids.length) perSubj[k] = ids;
  });
  const subjKeys = Object.keys(perSubj);
  box.replaceChildren();
  if(!subjKeys.length){
    const e = document.createElement('div');
    e.className = 'note-item'; e.style.color = 'var(--sub)';
    e.textContent = '还没有笔记，做题时点「笔记」就能记。';
    box.appendChild(e);
    return;
  }
  const missing = subjKeys.filter(function(k){ return !S.idx[k]; });
  if(missing.length){
    box.innerHTML = '<div class="note-item" style="color:var(--sub)">正在整理笔记…</div>';
    Promise.all(missing.map(function(k){ return loadSubject(k).catch(function(){ return null; }); }))
      .then(function(){ renderWrongNotePane(); }).catch(function(){ renderWrongNotePane(); });
    return;
  }
  const order = (META.subjects || []).map(function(m){ return m.key; });
  subjKeys.sort(function(a, b){ return order.indexOf(a) - order.indexOf(b); });
  subjKeys.forEach(function(k){
    const dirs = catalogOf(k) || [];
    const ids = perSubj[k].slice();
    ids.sort(function(i1, i2){
      const q1 = getQ(k, i1), q2 = getQ(k, i2);
      const n1 = q1 ? q1.n : 1e9, n2 = q2 ? q2.n : 1e9;
      let c1 = -1, c2 = -1;
      try{ c1 = chapterIndexOf(k, n1); }catch(e){}
      try{ c2 = chapterIndexOf(k, n2); }catch(e){}
      if(c1 !== c2) return c1 - c2;
      return n1 - n2;
    });
    const gk = 'note|' + k;
    const folded = noteFoldGet(gk);
    const head = document.createElement('div');
    head.className = 'note-subj' + (folded ? ' folded' : '');
    head.innerHTML = '<span class="ns-t">' + (folded ? '\u25b8' : '\u25be') + '</span>' +
      '<b>' + esc(subjName(k)) + '</b>' +
      '<span class="ns-n">' + ids.length + ' 条</span>';
    head.onclick = function(){ noteFoldSet(gk, !noteFoldGet(gk)); renderWrongNotePane(); };
    box.appendChild(head);
    if(folded) return;
    let lastChap = null;
    ids.forEach(function(id){
      const q = getQ(k, id);
      const n = q ? q.n : null;
      let ci = -1;
      if(n != null){ try{ ci = chapterIndexOf(k, n); }catch(e){ ci = -1; } }
      if(ci !== lastChap){
        lastChap = ci;
        const ch = document.createElement('div');
        ch.className = 'note-chap';
        ch.textContent = ci >= 0 && dirs[ci]
          ? (dirs[ci].title || ('第' + (ci + 1) + ' 章')) : '未归章';
        box.appendChild(ch);
      }
      const b = document.createElement('button');
      b.className = 'note-item';
      const _dv2 = S.user[k].notes[id];
      const _dt2 = noteText(_dv2), _da2 = noteAt(_dv2);
      const _im2 = noteImgs(_dv2);
      b.innerHTML = '<div class="t">' + (q ? ('第 ' + q.n + ' 题') : esc(id)) +
        (_im2.length ? '<span class="ni-cam">📷 ' + _im2.length + '</span>' : '') +
        (_da2 ? '<span class="ni-at">' + esc(noteTimeText(_da2)) + '</span>' : '') +
        '</div>' + esc(_dt2) + noteThumbStrip(_im2);
      if(!q) b.classList.add('lost');
      b.onclick = function(){
        if(!q){ toast('这条笔记的题目已不在题库，笔记内容仍保留'); return; }
        const arr = book(k);
        const idx = arr.findIndex(function(x){ return x.i === q.i; });
        openPractice(k, 'sequence', arr.map(function(x){ return x.i; }), idx < 0 ? 0 : idx);
      };
      box.appendChild(b);
    });
  });
}

/* ================= 笔记导出：科目 → 章节 分组，题号 + 题干 + 答案 + 笔记 ================= */
function noteCollectAll(){
  const out = [];
  Object.keys(S.user || {}).forEach(function(k){
    const nt = (S.user[k] || {}).notes || {};
    Object.keys(nt).forEach(function(id){
      const v = nt[id];
      const t = noteText(v);
      const im = noteImgs(v);
      /* 有字或有图都算一条笔记；只拍了图不写字的不能丢 */
      if((t && t.trim()) || im.length) out.push({k:k, i:id, text:t, at:noteAt(v), imgs:im});
    });
  });
  return out;
}
/* 按 科目 → 章节 分组，组内按题号升序 */
/* 只收集指定科目的笔记；keys 空 = 全部 */
function noteCollectKeys(keys){
  const all = noteCollectAll();
  if(!keys || !keys.length) return all;
  return all.filter(function(x){ return keys.indexOf(x.k) >= 0; });
}
/* 有笔记的科目列表（带条数） */
function noteSubjectList(){
  const all = noteCollectAll();
  const order = (META.subjects || []).map(function(m){ return m.key; });
  const cnt = {};
  all.forEach(function(x){ cnt[x.k] = (cnt[x.k] || 0) + 1; });
  return Object.keys(cnt).sort(function(a,b){ return order.indexOf(a) - order.indexOf(b); })
    .map(function(k){ return { k:k, name: subjName(k), count: cnt[k] }; });
}
function noteGroupAll(list){
  const order = (META.subjects || []).map(function(m){ return m.key; });
  const byK = {};
  list.forEach(function(x){ (byK[x.k] = byK[x.k] || []).push(x); });
  const groups = [];
  Object.keys(byK).sort(function(a, b){ return order.indexOf(a) - order.indexOf(b); })
  .forEach(function(k){
    const dirs = catalogOf(k) || [];
    const arr = byK[k].map(function(x){
      const q = getQ(k, x.i);
      const n = q ? q.n : 1e9;
      let ci = -1;
      if(q){ try{ ci = chapterIndexOf(k, n); }catch(e){ ci = -1; } }
      return {k:k, id:x.i, q:q, n:n, ci:ci, note:x.text, at:x.at||0, imgs:x.imgs||[]};
    });
    arr.sort(function(a, b){ return a.ci - b.ci || a.n - b.n; });
    let cur = null;
    arr.forEach(function(x){
      if(!cur || cur.ci !== x.ci){
        cur = {
          k:k, ci:x.ci, items:[],
          title: x.ci >= 0 && dirs[x.ci] ? (dirs[x.ci].title || ('第' + (x.ci + 1) + ' 章')) : '未归章'
        };
        groups.push(cur);
      }
      cur.items.push(x);
    });
  });
  return groups;
}
/* ---- TXT ---- */
function noteRenderTxt(groups, meta){
  const L = [];
  L.push('小高学三副 · 我的笔记（按科目 / 章节整理）');
  L.push('导出时间：' + meta.time);
  L.push('笔记总数：' + meta.count + ' 条');
  L.push('='.repeat(46));
  L.push('');
  let lastK = null, no = 0;
  groups.forEach(function(g){
    if(g.k !== lastK){
      lastK = g.k;
      L.push('');
      L.push('■ ' + subjName(g.k));
      L.push('');
    }
    L.push('【' + g.title + '】');
    L.push('');
    g.items.forEach(function(x){
      no++;
      L.push(no + '. ' + (x.q ? ('第 ' + x.n + ' 题') : ('题号缺失 ' + x.id)));
      if(x.q){
        L.push('   题干：' + plain(x.q.q).replace(/\n/g, ' '));
        const opts = [];
        (x.q.o || []).forEach(function(o, i){
          if(o) opts.push(ARR[i] + '. ' + plain(o).replace(/\n/g, ' '));
        });
        if(opts.length) L.push('   选项：' + opts.join('　'));
        L.push('   答案：' + (x.q.a || ''));
      }
      L.push('   笔记：' + (x.note || ''));
      if(x.imgs && x.imgs.length){
        L.push('   配图：' + x.imgs.length + ' 张（见 HTML 或 JSON 备份）');
      }
      L.push('');
    });
    L.push('-'.repeat(46));
    L.push('');
  });
  return L.join('\n');
}
/* ---- Markdown ---- */
function noteRenderMd(groups, meta){
  const L = [];
  L.push('# 小高学三副 · 我的笔记');
  L.push('');
  L.push('- 导出时间：' + meta.time);
  L.push('- 笔记总数：**' + meta.count + ' 条**');
  L.push('');
  L.push('---');
  L.push('');
  let lastK = null, no = 0;
  groups.forEach(function(g){
    if(g.k !== lastK){
      lastK = g.k;
      L.push('');
      L.push('## ' + subjName(g.k));
      L.push('');
    }
    L.push('### ' + g.title + '　（' + g.items.length + ' 条）');
    L.push('');
    g.items.forEach(function(x){
      no++;
      L.push('#### ' + no + '. ' + (x.q ? ('第 ' + x.n + ' 题') : ('题号缺失 ' + x.id)));
      L.push('');
      if(x.q){
        L.push('> ' + plain(x.q.q).replace(/\n/g, ' '));
        L.push('');
        (x.q.o || []).forEach(function(o, i){
          if(o) L.push('- ' + (x.q.a === ARR[i] ? '**' : '') + ARR[i] + '. ' +
            plain(o).replace(/\n/g, ' ') + (x.q.a === ARR[i] ? ' ✔**' : ''));
        });
        L.push('');
        L.push('- 答案：**' + (x.q.a || '') + '**');
        L.push('');
      }
      L.push('**笔记**');
      L.push('');
      L.push(x.note || '');
      L.push('');
      if(x.imgs && x.imgs.length){
        L.push('**配图**（' + x.imgs.length + ' 张，需与 JSON 备份一起使用）');
        L.push('');
        x.imgs.forEach(function(im, ii){
          L.push('- 图' + (ii+1) + '：at ' + (im.at ? new Date(im.at).toLocaleString('zh-CN') : '未记录'));
        });
        L.push('');
      }
    });
  });
  return L.join('\n');
}
/* ---- HTML 图文单页 ---- */
function noteRenderHtml(groups, meta, imgMap){
  const bodyOf = function(t){
    let h = esc(String(t || ''));
    const put = function(m, p){
      const u = imgMap && imgMap[p];
      return u ? '<img class="fig" src="' + u + '" alt="">'
               : '<span class="figmiss">[图：' + p + ']</span>';
    };
    h = h.replace(/\[\[IMG:([^\]]+)\]\]/g, put).replace(/\[img:([^\]]+)\]/g, put);
    return h.replace(/\n/g, '<br>');
  };
  const css = [
    'body{margin:0;padding:22px 16px 60px;background:#f4f6f9;color:#1b2331;',
    'font:15px/1.75 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}',
    '.wrap{max-width:820px;margin:0 auto}',
    'h1{font-size:19px;margin:0 0 6px}',
    '.meta{font-size:12.5px;color:#65718a;line-height:1.9;padding-bottom:12px;border-bottom:1px solid #dde3ec;margin-bottom:16px}',
    'h2{font-size:16px;margin:26px 0 8px;padding:9px 12px;background:#0f2748;color:#fff;border-radius:10px}',
    'h3{font-size:13.5px;margin:16px 0 8px;color:#2b6cff;border-left:3px solid #2b6cff;padding-left:8px}',
    '.q{background:#fff;border:1px solid #e3e8f0;border-radius:13px;padding:14px 16px 12px;margin:0 0 12px}',
    '.q .hd{font-size:13px;color:#5c6a84;font-weight:700;margin:0 0 6px}',
    '.stem{font-size:14.5px;line-height:1.85;margin:0 0 8px}',
    'ol.opts{list-style:none;margin:4px 0 8px;padding:0}',
    'ol.opts li{padding:5px 9px;border-radius:8px;margin:0 0 4px;background:#f6f8fb;font-size:14px;line-height:1.7}',
    'ol.opts li.hit{background:#e8f6ec;box-shadow:inset 0 0 0 1px #b6e0c2}',
    'ol.opts .lt{font-weight:800;color:#4a5a76;margin-right:7px}',
    '.ans{font-size:14px;color:#12894a;font-weight:800;margin:0 0 8px}',
    '.note{background:#fffbe9;border-left:3px solid #e0a800;border-radius:0 9px 9px 0;',
    'padding:9px 12px;font-size:14px;line-height:1.8}',
    '.fig{display:block;max-width:100%;height:auto;border-radius:9px;margin:8px 0;background:#fff}',
    '.figmiss{display:inline-block;font-size:12px;color:#b0642a;background:#fff2e4;border-radius:6px;padding:1px 7px}'
  ].join('');
  let lastK = null, out = [];
  groups.forEach(function(g){
    if(g.k !== lastK){
      lastK = g.k;
      out.push('<h2>' + esc(subjName(g.k)) + '</h2>');
    }
    out.push('<h3>' + esc(g.title) + '　（' + g.items.length + ' 条）</h3>');
    g.items.forEach(function(x){
      const optsHtml = x.q ? '<ol class="opts">' + (x.q.o || []).map(function(o, i){
        if(!o) return '';
        const hit = x.q.a === ARR[i];
        return '<li' + (hit ? ' class="hit"' : '') + '><span class="lt">' + ARR[i] +
          '</span>' + bodyOf(o) + '</li>';
      }).join('') + '</ol>' : '';
      out.push('<div class="q">' +
        '<div class="hd">' + (x.q ? ('第 ' + x.n + ' 题') : ('题号缺失 ' + esc(x.id))) + '</div>' +
        (x.q ? '<div class="stem">' + bodyOf(x.q.q) + '</div>' : '') +
        optsHtml +
        (x.q ? '<div class="ans">答案 ' + esc(x.q.a) + '</div>' : '') +
        '<div class="note">' + bodyOf(x.note) +
          ((x.imgs && x.imgs.length) ? x.imgs.map(function(im){
            return '<img class="fig" src="' + im.d + '" alt="">';
          }).join('') : '') +
        '</div>' +
        '</div>');
    });
  });
  return '<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>小高学三副 · 我的笔记</title><style>' + css + '</style></head><body><div class="wrap">' +
    '<h1>小高学三副 · 我的笔记</h1>' +
    '<div class="meta">导出时间：' + esc(meta.time) + '<br>笔记总数：' + meta.count + ' 条</div>' +
    out.join('') + '</div></body></html>';
}
function noteCollectImgs(groups){
  const names = [];
  groups.forEach(function(g){
    g.items.forEach(function(x){
      const all = (x.note || '') + '\n' + (x.q ? (x.q.q + '\n' + (x.q.o || []).join('\n')) : '');
      let m;
      const re = /\[\[?img:([^\]]+)\]\]?/gi;
      while((m = re.exec(all))){
        if(names.indexOf(m[1]) < 0) names.push(m[1]);
      }
    });
  });
  return names;
}
/* 主流程：fmt = txt / md / html / epub；keys = 选中科目（空=全部） */
function exportNotes(fmt, keys){
  const list = noteCollectKeys(keys);
  if(!list.length){ toast('还没有笔记可导'); return; }
  if(!CAT){ loadCatalog().then(function(){ exportNotes(fmt, keys); }).catch(function(){ exportNotes(fmt, keys); }); return; }
  const meta = { time: expHumanTime(), count: list.length };
  const groups = noteGroupAll(list);
  const scopeTag = (keys && keys.length === 1) ? ('_' + expSafeName(subjName(keys[0]))) : (keys && keys.length ? '_多科' : '');
  const base = '我的笔记' + scopeTag + '_' + expStamp();
  if(fmt === 'pdf'){ noteExportPdfGroups(groups, meta, base, keys); return; }
  if(fmt === 'epub'){ noteExportEpub(groups, meta, base); return; }
  if(fmt === 'html'){
    const names = noteCollectImgs(groups);
    toast('正在打包 ' + names.length + ' 张配图…');
    Promise.all(names.map(expLoadImg)).then(function(arr){
      const imgMap = {};
      arr.forEach(function(o){ if(o && o.b64) imgMap[o.name] = o.b64; });
      expSave(base + '.html', noteRenderHtml(groups, meta, imgMap),
        'text/html;charset=utf-8', '笔记导出内容');
    });
    return;
  }
  if(fmt === 'md'){
    expSave(base + '.md', noteRenderMd(groups, meta), 'text/markdown;charset=utf-8', '笔记导出内容');
    return;
  }
  expSave(base + '.txt', noteRenderTxt(groups, meta), 'text/plain;charset=utf-8', '笔记导出内容');
}
/* ================= EPUB 3 导出（纯前端打 zip，不联网、不依赖库） ================= */
function nbUtf8(s){
  const out = [];
  for(let i=0;i<s.length;i++){
    let c = s.charCodeAt(i);
    if(c < 0x80) out.push(c);
    else if(c < 0x800){ out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F)); }
    else if(c >= 0xD800 && c < 0xDC00){
      const c2 = s.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
      out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
    }
    else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
  }
  return new Uint8Array(out);
}
function nbB64Bytes(b64){
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) u[i] = bin.charCodeAt(i) & 0xFF;
  return u;
}
const nbCRC = (function(){
  const T = new Uint32Array(256);
  for(let n=0;n<256;n++){
    let c = n;
    for(let k=0;k<8;k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    T[n] = c >>> 0;
  }
  return function(bytes){
    let c = 0xFFFFFFFF;
    for(let i=0;i<bytes.length;i++) c = T[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };
})();
function nbZip(files){
  const now = new Date();
  const dtime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
  const ddate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  const chunks = [], central = [];
  let off = 0;
  const w2 = (b, v) => { b.push(v & 0xFF, (v >>> 8) & 0xFF); };
  const w4 = (b, v) => { b.push(v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF); };
  files.forEach(function(f){
    const name = nbUtf8(f.name);
    const data = f.data;
    const crc = nbCRC(data);
    const local = [];
    w4(local, 0x04034b50); w2(local, 20); w2(local, 0x0800); w2(local, 0);
    w2(local, dtime); w2(local, ddate);
    w4(local, crc); w4(local, data.length); w4(local, data.length);
    w2(local, name.length); w2(local, 0);
    chunks.push(new Uint8Array(local), name, data);
    const cen = [];
    w4(cen, 0x02014b50); w2(cen, 20); w2(cen, 20); w2(cen, 0x0800); w2(cen, 0);
    w2(cen, dtime); w2(cen, ddate);
    w4(cen, crc); w4(cen, data.length); w4(cen, data.length);
    w2(cen, name.length); w2(cen, 0); w2(cen, 0); w2(cen, 0); w2(cen, 0);
    w4(cen, 0); w4(cen, off);
    central.push(new Uint8Array(cen), name);
    off += local.length + name.length + data.length;
  });
  let cenSize = 0;
  central.forEach(function(c){ cenSize += c.length; });
  const end = [];
  w4(end, 0x06054b50); w2(end, 0); w2(end, 0);
  w2(end, files.length); w2(end, files.length);
  w4(end, cenSize); w4(end, off); w2(end, 0);
  const all = chunks.concat(central, [new Uint8Array(end)]);
  let total = 0; all.forEach(function(c){ total += c.length; });
  const out = new Uint8Array(total);
  let p = 0;
  all.forEach(function(c){ out.set(c, p); p += c.length; });
  return out;
}
function nbB64(u8){
  let s = '';
  const CH = 0x8000;
  for(let i=0;i<u8.length;i+=CH){
    s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i+CH, u8.length)));
  }
  return btoa(s);
}
const EPUB_CSS = [
  'body{font-family:-apple-system,"PingFang SC","Noto Sans CJK SC",sans-serif;',
  'line-height:1.75;margin:0;padding:0 4px;color:#1b2331}',
  'h2{font-size:1.05em;color:#2b6cff;margin:1.4em 0 .5em;page-break-after:avoid}',
  '.q{margin:0 0 1.2em;padding:.7em .8em;background:#f6f8fb;border-radius:8px}',
  '.q .hd{font-size:.92em;color:#4a5a76;font-weight:700;margin:0 0 .35em}',
  '.stem{font-size:1em;margin:0 0 .5em}',
  'ol.opts{list-style:none;margin:.2em 0 .5em;padding:0}',
  'ol.opts li{padding:.25em .5em;margin:0 0 .2em;border-radius:5px;background:#fff}',
  'ol.opts li.hit{background:#e8f6ec;font-weight:600}',
  'ol.opts .lt{font-weight:800;color:#4a5a76;margin-right:.4em}',
  '.ans{color:#12894a;font-weight:700;margin:0 0 .35em}',
  '.note{background:#fffbe9;border-left:3px solid #e0a800;padding:.45em .65em;border-radius:0 6px 6px 0}',
  '.fig{display:block;max-width:100%;height:auto;margin:.5em 0}',
  '.figmiss{font-size:.85em;color:#b0642a}'
].join('');
/* 单科 → 一本 EPUB。groups 只含该科目；imgMap: 题库图名 → dataURL */
function noteBuildEpub(singleK, groups, meta, imgMap){
  const title = '小高学三副 · ' + subjName(singleK) + ' 笔记';
  const uid = 'urn:xgsf:notes:' + encodeURIComponent(singleK) + ':' + Date.now();
  const files = [];
  const imgs = [];
  const imgIdx = {};
  const bodyOf = function(t){
    let h = esc(String(t || ''));
    const put = function(m, p){
      if(!p) return m;
      if(imgIdx[p] === undefined){
        const b64 = imgMap && imgMap[p];
        if(b64 && b64.indexOf('data:image/') === 0){
          const mime = b64.slice(5, b64.indexOf(';')).toLowerCase();
          const ext = mime.indexOf('gif') >= 0 ? 'gif' : (mime.indexOf('jpeg') >= 0 ? 'jpg' : 'png');
          const nm = 'q' + (imgs.length + 1) + '.' + ext;
          imgIdx[p] = nm;
          imgs.push({ href: nm, data: nbB64Bytes(b64.slice(b64.indexOf(',') + 1)) });
        }else{
          imgIdx[p] = '';
        }
      }
      return imgIdx[p] ? '<img class="fig" src="' + imgIdx[p] + '" alt=""/>'
                       : '<span class="figmiss">[图：' + esc(p) + ']</span>';
    };
    h = h.replace(/\[\[IMG:([^\]]+)\]\]/g, put).replace(/\[img:([^\]]+)\]/g, put);
    return h.replace(/\n/g, '<br/>');
  };
  const inlineImgs = [];
  const xhtmlHead = function(t){
    return '<?xml version="1.0" encoding="utf-8"?>' + String.fromCharCode(10) +
      '<!DOCTYPE html>' + String.fromCharCode(10) +
      '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" ' +
      'xml:lang="zh-CN" lang="zh-CN"><head><meta charset="utf-8"/><title>' + esc(t) + '</title>' +
      '<link rel="stylesheet" type="text/css" href="style.css"/></head><body>';
  };
  const chaps = [];
  let no = 0;
  groups.forEach(function(g){
    no++;
    const fn = 'chap' + no + '.xhtml';
    const inner = ['<h2>' + esc(g.title) + '　<span style="font-size:.8em;color:#65718a">' + g.items.length + ' 条</span></h2>'];
    g.items.forEach(function(x){
      const inlineHrefs = [];
      (x.imgs || []).forEach(function(im){
        const dv = im && im.d ? String(im.d) : '';
        if(dv.indexOf('data:image/') !== 0) return;
        const mime = dv.slice(5, dv.indexOf(';')).toLowerCase();
        const ext = mime.indexOf('gif') >= 0 ? 'gif' : (mime.indexOf('jpeg') >= 0 ? 'jpg' : 'png');
        const nm = 'n' + (inlineImgs.length + 1) + '.' + ext;
        inlineImgs.push({ href: nm, data: nbB64Bytes(dv.slice(dv.indexOf(',') + 1)) });
        inlineHrefs.push(nm);
      });
      const optsHtml = x.q ? '<ol class="opts">' + (x.q.o || []).map(function(o, i){
        if(!o) return '';
        const hit = x.q.a === ARR[i];
        return '<li' + (hit ? ' class="hit"' : '') + '><span class="lt">' + ARR[i] + '</span>' + bodyOf(o) + '</li>';
      }).join('') + '</ol>' : '';
      inner.push('<div class="q">' +
        '<div class="hd">' + (x.q ? ('第 ' + x.n + ' 题') : ('题号缺失 ' + esc(x.id))) + '</div>' +
        (x.q ? '<div class="stem">' + bodyOf(x.q.q) + '</div>' : '') +
        optsHtml +
        (x.q ? '<div class="ans">答案 ' + esc(x.q.a) + '</div>' : '') +
        '<div class="note">' + bodyOf(x.note) +
          (inlineHrefs.length ? inlineHrefs.map(function(h){ return '<img class="fig" src="' + h + '" alt=""/>'; }).join('') : '') +
        '</div></div>');
    });
    files.push({ name: 'OEBPS/' + fn, data: nbUtf8(xhtmlHead(g.title) + inner.join(String.fromCharCode(10)) + '</body></html>') });
    chaps.push({ fn: fn, title: g.title || ('第 ' + no + ' 节') });
  });
  imgs.concat(inlineImgs).forEach(function(it){ files.push({ name: 'OEBPS/' + it.href, data: it.data }); });
  files.push({ name: 'OEBPS/style.css', data: nbUtf8(EPUB_CSS) });
  files.push({ name: 'OEBPS/cover.xhtml', data: nbUtf8(xhtmlHead('封面') +
    '<div style="text-align:center;margin-top:22%"><h1>' + esc(title) + '</h1>' +
    '<p>共 ' + meta.count + ' 条笔记 · ' + chaps.length + ' 个章节</p>' +
    '<p>导出于 ' + esc(meta.time) + '</p></div></body></html>') });
  const navLis = chaps.map(function(c){ return '<li><a href="' + c.fn + '">' + esc(c.title) + '</a></li>'; }).join('');
  files.push({ name: 'OEBPS/nav.xhtml', data: nbUtf8(
    '<?xml version="1.0" encoding="utf-8"?>' + String.fromCharCode(10) +
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><meta charset="utf-8"/><title>目录</title></head><body>' +
    '<nav epub:type="toc" id="toc"><ol>' + navLis + '</ol></nav></body></html>') });
  const ncxLis = chaps.map(function(c, idx){ return '<navPoint id="np' + (idx+1) + '" playOrder="' + (idx+1) + '"><navLabel><text>' + esc(c.title) + '</text></navLabel><content src="' + c.fn + '"/></navPoint>'; }).join(String.fromCharCode(10));
  files.push({ name: 'OEBPS/toc.ncx', data: nbUtf8(
    '<?xml version="1.0" encoding="utf-8"?>' + String.fromCharCode(10) +
    '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head>' +
    '<meta name="dtb:uid" content="' + esc(uid) + '"/><meta name="dtb:depth" content="1"/>' +
    '<meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>' +
    '<docTitle><text>' + esc(title) + '</text></docTitle><navMap>' + ncxLis + '</navMap></ncx>') });
  files.push({ name: 'OEBPS/toc.xhtml', data: nbUtf8(
    '<?xml version="1.0" encoding="utf-8"?>' + String.fromCharCode(10) +
    '<html xmlns="http://www.w3.org/1999/xhtml"><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>' +
    '<title>' + esc(title) + ' · 目录</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body><h1>目录</h1><ol>' + navLis + '</ol></body></html>') });
  const manParts = ['<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
                    '<item id="tocpage" href="toc.xhtml" media-type="application/xhtml+xml"/>',
                    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
                    '<item id="css" href="style.css" media-type="text/css"/>',
                    '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'];
  chaps.forEach(function(c, i){ manParts.push('<item id="c' + (i+1) + '" href="' + c.fn + '" media-type="application/xhtml+xml"/>'); });
  const mimeOf = function(h){ return /\.gif$/i.test(h) ? 'image/gif' : (/(\.jpg|\.jpeg)$/i.test(h) ? 'image/jpeg' : 'image/png'); };
  imgs.forEach(function(it, i){ manParts.push('<item id="i' + (i+1) + '" href="' + it.href + '" media-type="' + mimeOf(it.href) + '"/>'); });
  inlineImgs.forEach(function(it, i){ manParts.push('<item id="ni' + (i+1) + '" href="' + it.href + '" media-type="' + mimeOf(it.href) + '"/>'); });
  const spine = ['<itemref idref="tocpage"/>', '<itemref idref="cover"/>'].concat(chaps.map(function(c, i){ return '<itemref idref="c' + (i+1) + '"/>'; })).join('');
  const opf = '<?xml version="1.0" encoding="utf-8"?>' +
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    '<dc:identifier id="bookid">' + uid + '</dc:identifier>' +
    '<dc:title>' + esc(title) + '</dc:title>' +
    '<dc:language>zh-CN</dc:language>' +
    '<dc:creator>小高学三副</dc:creator>' +
    '<dc:description>共 ' + meta.count + ' 条笔记，导出于 ' + esc(meta.time) + '</dc:description>' +
    '<meta property="dcterms:modified">' + (new Date()).toISOString().replace(/\.\d+Z$/, 'Z') + '</meta>' +
    '</metadata><manifest>' + manParts.join('') + '</manifest>' +
    '<spine toc="ncx">' + spine + '</spine>' +
    '<guide><reference type="toc" title="目录" href="toc.xhtml"/></guide></package>';
  files.push({ name: 'OEBPS/content.opf', data: nbUtf8(opf) });
  files.splice(0, 0, { name: 'META-INF/container.xml', data: nbUtf8(
    '<?xml version="1.0" encoding="utf-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
    '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>') });
  files.unshift({ name: 'mimetype', data: nbUtf8('application/epub+zip') });
  return files;
}

/* ============ PDF 导出模块开始 ============ */
/* ================= PDF 导出（纯前端 PDF 1.5 + 内嵌 TrueType） ================= */
const PDF_FONT_CANDIDATES = ['font_pdf.ttf', 'assets/font_pdf.ttf', './font_pdf.ttf', '../assets/font_pdf.ttf'];
const PDF_FONT_NAME = 'XGSFPdfFont';
const PDF_UPM = 1000;
const PDF_ASCENT = 1000;
const PDF_DESCENT = -200;
const PDF_PAGE_W = 595;
const PDF_PAGE_H = 842;
const PDF_MARGIN = 46;
const PDF_BODY_SIZE = 10.5;

let __pdfFontCache = null;

function pdfU8ToStr(u8){
  let s = '';
  const CH = 0x8000;
  for(let i = 0; i < u8.length; i += CH){
    s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + CH, u8.length)));
  }
  return s;
}

function pdfStrToU8(s){
  const u8 = new Uint8Array(s.length);
  for(let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i) & 0xFF;
  return u8;
}

function pdfU16(b, o){ return (b[o] << 8) | b[o+1]; }
function pdfU32(b, o){ return ((b[o] << 24) | (b[o+1] << 16) | (b[o+2] << 8) | b[o+3]) >>> 0; }

function pdfParseSfnt(buf){
  const u8 = new Uint8Array(buf);
  const numTables = pdfU16(u8, 4);
  const tables = {};
  for(let i = 0; i < numTables; i++){
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(u8[rec], u8[rec+1], u8[rec+2], u8[rec+3]);
    tables[tag] = { off: pdfU32(u8, rec + 8), len: pdfU32(u8, rec + 12) };
  }
  return { u8: u8, tables: tables };
}

function pdfParseCmap4(u8, off){
  const segX2 = pdfU16(u8, off + 6);
  const seg = segX2 >> 1;
  const endO = off + 14;
  const startO = endO + segX2 + 2;
  const deltaO = startO + segX2;
  const rangeO = deltaO + segX2;
  const map = new Map();
  for(let i = 0; i < seg; i++){
    const end = pdfU16(u8, endO + i * 2);
    const start = pdfU16(u8, startO + i * 2);
    const delta = pdfU16(u8, deltaO + i * 2);
    const ro = pdfU16(u8, rangeO + i * 2);
    if(start === 0xFFFF && end === 0xFFFF) continue;
    for(let c = start; c <= end && c !== 0x10000; c++){
      let gid;
      if(ro === 0){
        gid = (c + delta) & 0xFFFF;
      }else{
        const gi = rangeO + i * 2 + ro + (c - start) * 2;
        if(gi + 1 >= u8.length) continue;
        gid = pdfU16(u8, gi);
        if(gid !== 0) gid = (gid + delta) & 0xFFFF;
      }
      if(gid) map.set(c, gid);
    }
  }
  return map;
}

/* 字体二进制读取：XHR 优先（WebView file:// 下 fetch 常被拦），多路径回退 */
/* 字体二进制：内嵌 base64 优先（零网络依赖），文件读取兜底 */
function pdfGetFontBuffer(){
  try{
    if(window.__PDF_FONT_B64 && window.__PDF_FONT_B64.length > 1024){
      const b64 = window.__PDF_FONT_B64;
      const bin = atob(b64);
      const n = bin.length;
      const u8 = new Uint8Array(n);
      for(let i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
      return Promise.resolve(u8.buffer);
    }
  }catch(e){}
  return pdfFetchArrayBuffer(PDF_FONT_CANDIDATES);
}

function pdfFetchArrayBuffer(paths){
  return new Promise(function(resolve, reject){
    let i = 0;
    const tried = [];
    function next(){
      if(i >= paths.length){
        reject(new Error('字体读取失败：' + tried.join(' / ')));
        return;
      }
      const url = paths[i++];
      tried.push(url);
      try{
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.responseType = 'arraybuffer';
        xhr.onload = function(){
          const st = xhr.status;
          if((st === 200 || st === 0) && xhr.response && xhr.response.byteLength > 1024){
            resolve(xhr.response);
          }else{
            next();
          }
        };
        xhr.onerror = function(){ next(); };
        xhr.ontimeout = function(){ next(); };
        xhr.send();
      }catch(e){ next(); }
    }
    next();
  });
}

function pdfLoadFont(){
  if(__pdfFontCache) return Promise.resolve(__pdfFontCache);
  return pdfGetFontBuffer().then(function(buf){
    const sf = pdfParseSfnt(buf);
    if(!sf.tables.cmap) throw new Error('字体缺少 cmap');
    const cm = sf.tables.cmap.off;
    const nSub = pdfU16(sf.u8, cm + 2);
    let best = -1;
    for(let i = 0; i < nSub; i++){
      const rec = cm + 4 + i * 8;
      const pid = pdfU16(sf.u8, rec);
      const eid = pdfU16(sf.u8, rec + 2);
      const sub = pdfU32(sf.u8, rec + 4);
      const fmt = pdfU16(sf.u8, cm + sub);
      if(fmt !== 4) continue;
      if(pid === 3 && eid === 1) best = cm + sub;
      else if(best < 0 && pid === 0) best = cm + sub;
    }
    if(best < 0) throw new Error('字体无 format4 cmap');
    const gmap = pdfParseCmap4(sf.u8, best);
    const units = pdfU16(sf.u8, sf.tables.head.off + 18);
    const hhea = sf.tables.hhea.off;
    const nH = pdfU16(sf.u8, hhea + 34);
    const hmO = sf.tables.hmtx.off;
    const widthCache = new Map();

    function gidOf(cp){ return gmap.get(cp) || 0; }
    function widthOf(gid){
      if(widthCache.has(gid)) return widthCache.get(gid);
      let w;
      if(gid < nH) w = pdfU16(sf.u8, hmO + gid * 4);
      else if(nH > 0) w = pdfU16(sf.u8, hmO + (nH - 1) * 4);
      else w = units;
      widthCache.set(gid, w);
      return w;
    }
    __pdfFontCache = {
      bytes: new Uint8Array(buf),
      gidOf: gidOf,
      widthOf: widthOf,
      units: units || PDF_UPM
    };
    return __pdfFontCache;
  });
}

/* ---------- PDF 字节构建器 ---------- */
function PdfBuilder(){
  this.objs = [];      // [{num, data:Uint8Array}]
  this.chunks = [];
}

PdfBuilder.prototype.addObj = function(bytes){
  this.objs.push(bytes);
  return this.objs.length;   // 1-based
};

PdfBuilder.prototype.addText = function(str){
  return this.addObj(pdfStrToU8(str));
};

PdfBuilder.prototype.addStream = function(dictStr, dataU8, compress){
  let payload = dataU8;
  let extra = '';
  if(compress !== false){
    payload = pdfZlib(dataU8);
    extra = ' /Filter /FlateDecode';
  }
  const d = dictStr.replace(/\s*>>\s*$/, '') + extra + ' /Length ' + payload.length + ' >>';
  const head = pdfStrToU8(d + '\nstream\n');
  const tail = pdfStrToU8('\nendstream');
  const out = new Uint8Array(head.length + payload.length + tail.length);
  out.set(head, 0);
  out.set(payload, head.length);
  out.set(tail, head.length + payload.length);
  return this.addObj(out);
};

PdfBuilder.prototype.finish = function(rootNum){
  const parts = [];
  let total = 0;
  function push(u8){ parts.push(u8); total += u8.length; }

  push(pdfStrToU8('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n'));

  const offsets = [];
  for(let i = 0; i < this.objs.length; i++){
    offsets.push(total);
    push(pdfStrToU8((i + 1) + ' 0 obj\n'));
    push(this.objs[i]);
    push(pdfStrToU8('\nendobj\n'));
  }

  const xrefOff = total;
  const n = this.objs.length + 1;
  let xref = 'xref\n0 ' + n + '\n';
  xref += '0000000000 65535 f \n';
  for(let i = 0; i < offsets.length; i++){
    xref += ('0000000000' + offsets[i]).slice(-10) + ' 00000 n \n';
  }
  xref += 'trailer\n<< /Size ' + n + ' /Root ' + rootNum + ' 0 R >>\n';
  xref += 'startxref\n' + xrefOff + '\n%%EOF\n';
  push(pdfStrToU8(xref));

  const out = new Uint8Array(total);
  let p = 0;
  for(let i = 0; i < parts.length; i++){ out.set(parts[i], p); p += parts[i].length; }
  return out;
};

/* ---------- zlib（PDF 需要 zlib 封装，不是 raw deflate） ---------- */
function pdfZlib(dataU8){
  const raw = pdfDeflateRaw(dataU8);
  // 造 zlib header + adler32
  const out = new Uint8Array(raw.length + 6);
  out[0] = 0x78; out[1] = 0x9C;
  out.set(raw, 2);
  const ad = pdfAdler32(dataU8);
  out[out.length - 4] = (ad >>> 24) & 0xFF;
  out[out.length - 3] = (ad >>> 16) & 0xFF;
  out[out.length - 2] = (ad >>> 8) & 0xFF;
  out[out.length - 1] = ad & 0xFF;
  return out;
}

function pdfAdler32(u8){
  let a = 1, b = 0;
  for(let i = 0; i < u8.length; i++){
    a = (a + u8[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/* 纯 JS deflate（固定 Huffman，无压缩块 + stored 块回退） */
function pdfDeflateRaw(u8){
  // 使用 stored 块（BTYPE=00），不压缩但完全合法
  const MAXB = 65535;
  const blocks = Math.max(1, Math.ceil(u8.length / MAXB));
  const out = new Uint8Array(2 + blocks * 5 + u8.length);
  let p = 0;
  // 单个 block，BFINAL 由最后一块置位
  for(let bi = 0; bi < blocks; bi++){
    const start = bi * MAXB;
    const len = Math.min(MAXB, u8.length - start);
    out[p++] = (bi === blocks - 1) ? 0x01 : 0x00;
    out[p++] = len & 0xFF;
    out[p++] = (len >>> 8) & 0xFF;
    out[p++] = (~len) & 0xFF;
    out[p++] = ((~len) >>> 8) & 0xFF;
    out.set(u8.subarray(start, start + len), p);
    p += len;
  }
  return out.subarray(0, p);
}

/* ---------- 排版 ---------- */
function pdfMeasure(font, str, size){
  let w = 0;
  for(let i = 0; i < str.length; i++){
    const gid = font.gidOf(str.charCodeAt(i));
    w += font.widthOf(gid) || font.units;
  }
  return w * size / font.units;
}

function pdfWrapLine(font, str, size, maxW){
  if(!str) return [''];
  const out = [];
  let cur = '';
  let curW = 0;
  const unit = size / font.units;
  for(let i = 0; i < str.length; i++){
    const ch = str[i];
    const gid = font.gidOf(str.charCodeAt(i));
    let cw = (font.widthOf(gid) || font.units) * unit;
    if(!gid){
      // 字体缺字：仍然计数，但按 0.5 宽度
      cw = size * 0.5;
    }
    if(curW + cw > maxW && cur.length){
      out.push(cur);
      cur = ch;
      curW = cw;
    }else{
      cur += ch;
      curW += cw;
    }
  }
  if(cur) out.push(cur);
  return out.length ? out : [''];
}

/* 把文本转成 PDF 字符串（Identity-H：2字节大端 GID） */
function pdfHexText(font, str){
  let s = '';
  for(let i = 0; i < str.length; i++){
    const gid = font.gidOf(str.charCodeAt(i)) || 0;
    s += ('0000' + gid.toString(16).toUpperCase()).slice(-4);
  }
  return s;
}

/* 把 HTML/纯文本清洗成纯文字行 */
function pdfPlain(str){
  let t = String(str == null ? '' : str);
  t = t.replace(/<br\s*\/?>/gi, '\n');
  t = t.replace(/<\/(div|p|li|h[1-6])>/gi, '\n');
  t = t.replace(/<[^>]+>/g, '');
  t = t.replace(/&nbsp;/g, ' ');
  t = t.replace(/&amp;/g, '&');
  t = t.replace(/&lt;/g, '<');
  t = t.replace(/&gt;/g, '>');
  t = t.replace(/&quot;/g, '"');
  t = t.replace(/&#(\d+);/g, function(m, d){ return String.fromCharCode(parseInt(d, 10)); });
  return t;
}


function pdfBuildToUnicode(usedGid){
  const items = [];
  usedGid.forEach(function(cp, gid){ items.push([gid, cp]); });
  items.sort(function(a, b){ return a[0] - b[0]; });
  const L = [];
  L.push('/CIDInit /ProcSet findresource begin');
  L.push('12 dict begin');
  L.push('begincmap');
  L.push('/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def');
  L.push('/CMapName /Adobe-Identity-UCS def');
  L.push('/CMapType 2 def');
  L.push('1 begincodespacerange');
  L.push('<0000> <FFFF>');
  L.push('endcodespacerange');
  for(let i = 0; i < items.length; i += 100){
    const chunk = items.slice(i, i + 100);
    L.push(chunk.length + ' beginbfchar');
    for(let j = 0; j < chunk.length; j++){
      const g = chunk[j][0], c = chunk[j][1];
      L.push('<' + ('0000' + g.toString(16).toUpperCase()).slice(-4) + '> <' +
             ('0000' + c.toString(16).toUpperCase()).slice(-4) + '>');
    }
    L.push('endbfchar');
  }
  L.push('endcmap');
  L.push('CMapName currentdict /CMap defineresource pop');
  L.push('end');
  L.push('end');
  return L.join('\n');
}

/* 页面内容流 */
function pdfPageContent(page, font){
  const L = [];
  const its = page.items;
  let lastColor = null;
  for(let i = 0; i < its.length; i++){
    const it = its[i];
    if(it.kind === 'text'){
      const col = it.color || [0.11, 0.14, 0.19];
      L.push('BT');
      L.push(col[0].toFixed(3) + ' ' + col[1].toFixed(3) + ' ' + col[2].toFixed(3) + ' rg');
      L.push('/F1 ' + it.size.toFixed(2) + ' Tf');
      L.push('1 0 0 1 ' + it.x.toFixed(2) + ' ' + it.y.toFixed(2) + ' Tm');
      const hex = pdfHexText(font, it.text);
      if(hex) L.push('<' + hex + '> Tj');
      L.push('ET');
    }else if(it.kind === 'rule'){
      L.push('0.85 0.88 0.92 RG');
      L.push('0.6 w');
      L.push(it.x1.toFixed(2) + ' ' + it.y.toFixed(2) + ' m ' + it.x2.toFixed(2) + ' ' + it.y.toFixed(2) + ' l S');
    }else if(it.kind === 'image'){
      L.push('q');
      L.push(it.w.toFixed(2) + ' 0 0 ' + it.h.toFixed(2) + ' ' + it.x.toFixed(2) + ' ' + it.y.toFixed(2) + ' cm');
      L.push('/' + it.name + ' Do');
      L.push('Q');
    }
  }
  return L.join('\n');
}

/* 页面 XObject 资源字典 */
function pdfXObjectDict(page, imgNames){
  const used = {};
  const its = page.items;
  for(let i = 0; i < its.length; i++){
    if(its[i].kind === 'image') used[its[i].name] = true;
  }
  const keys = Object.keys(used);
  if(!keys.length) return '';
  const parts = keys.map(function(k){ return '/' + k + ' ' + imgNames[k] + ' 0 R'; });
  return ' /XObject << ' + parts.join(' ') + ' >>';
}

const PDF_W_ARRAY = '[ 1 [224 323 474 555 555 921 680 278 338 338 467 555 278 347 278 392 555 555 555 555 555 555 555 555 555 555 278 278 555 555 555 474 946 608 657 638 688 589 552 689 728 293 535 646 543 812 723 742 633 742 635 596 599 721 575 878 573 531 603 338 392 338 555 559 606 563 618 510 620 554 325 564 607 275 275 552 284 926 610 606 620 620 388 468 377 607 521 802 498 521 475 338 270 338 555 555] 98 [606 370] 102 [563 563 554 554 554 275 275 606 606] 112 [607 607 607 563 554 554 275 606 607 563 275 606 607 607 607 607 607 600] 131 [608 657 557 656 589 603 728 742 293 646 575 812 723 595 742 721 633 601 599 531 803 573 780 758 625 631 540 594 501 473 604 583 292 551 552 628 528 481 597 654 613 609 514 569 760 536 769 782 589 608 648 657 557 712 589 898 620 733 733 648 704 812 728 742 721 633 638 599 575 818 573 718 668 966 976 805 891 648 638 1014 650 563 608 567 459 594 554 760 510 631 631 556 593 707 629 606 618 620 510 514 521 820 498 619 572 837 845 665 753 548 510 825 574 554] 250 [278 474] 254 [997] ]';


/* 页眉页脚层 */
function pdfShellLayer(font, pageNo, totalPg, shell){
  const L = [];
  const topY = PDF_PAGE_H - PDF_MARGIN + 18;
  const botY = PDF_MARGIN - 18;
  const left = PDF_MARGIN;
  const right = PDF_PAGE_W - PDF_MARGIN;
  const grey = [0.55, 0.58, 0.63];

  function txt(str, x, y, size, col){
    col = col || grey;
    const hex = pdfHexText(font, str);
    if(!hex) return;
    L.push('BT');
    L.push(col[0].toFixed(3) + ' ' + col[1].toFixed(3) + ' ' + col[2].toFixed(3) + ' rg');
    L.push('/F1 ' + size.toFixed(2) + ' Tf');
    L.push('1 0 0 1 ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' Tm');
    L.push('<' + hex + '> Tj');
    L.push('ET');
  }

  if(shell.title){
    txt(shell.title, left, topY, 8);
    L.push('0.85 0.88 0.92 RG');
    L.push('0.5 w');
    L.push(left.toFixed(2) + ' ' + (topY - 6).toFixed(2) + ' m ' + right.toFixed(2) + ' ' + (topY - 6).toFixed(2) + ' l S');
  }

  if(pageNo > 1){
    txt('第 ' + pageNo + ' / ' + totalPg + ' 页', left, botY, 8, grey);
    if(shell.foot){
      const w = pdfMeasure(font, shell.foot, 8);
      txt(shell.foot, right - w, botY, 8, grey);
    }
  }
  return L.join('\n');
}

/* ---------- 页面构建：两遍法，先占号再回填 ---------- */
function pdfCompose(font, pages, imgStore, shell){
  const b = new PdfBuilder();

  // 1) 字体相关对象
  const fontFileId = b.addStream('<<', font.bytes, true);
  const fontDescId = b.addText(
    '<< /Type /FontDescriptor /FontName /' + PDF_FONT_NAME +
    ' /Flags 4 /FontBBox [0 ' + PDF_DESCENT + ' 1000 1000]' +
    ' /ItalicAngle 0 /Ascent ' + PDF_ASCENT + ' /Descent ' + PDF_DESCENT +
    ' /CapHeight 700 /StemV 80 /FontFile2 ' + fontFileId + ' 0 R >>'
  );
  const cidFontId = b.addText(
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /' + PDF_FONT_NAME +
    ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>' +
    ' /FontDescriptor ' + fontDescId + ' 0 R /DW 1000 /W ' + PDF_W_ARRAY + ' /CIDToGIDMap /Identity >>'
  );

  // 2) ToUnicode
  const usedGid = new Map();
  for(let pi = 0; pi < pages.length; pi++){
    const its = pages[pi].items;
    for(let i = 0; i < its.length; i++){
      if(its[i].kind !== 'text') continue;
      const t = its[i].text;
      for(let j = 0; j < t.length; j++){
        const cp = t.charCodeAt(j);
        const g = font.gidOf(cp);
        if(g && !usedGid.has(g)) usedGid.set(g, cp);
      }
    }
  }
  const tuId = b.addStream('<<', pdfStrToU8(pdfBuildToUnicode(usedGid)), true);
  const fontId = b.addText(
    '<< /Type /Font /Subtype /Type0 /BaseFont /' + PDF_FONT_NAME +
    ' /Encoding /Identity-H /DescendantFonts [' + cidFontId + ' 0 R]' +
    ' /ToUnicode ' + tuId + ' 0 R >>'
  );

  // 3) 图片 XObject（提前注册）
  const imgIds = {};
  const names = Object.keys(imgStore || {});
  for(let i = 0; i < names.length; i++){
    const nm = names[i];
    const im = imgStore[nm];
    if(!im || !im.data || !im.data.length) continue;
    const dict = '<< /Type /XObject /Subtype /Image /Width ' + im.w +
                 ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8' +
                 ' /Filter /DCTDecode';
    imgIds[nm] = b.addStream(dict, im.data, false);
  }

  // 4) 页面对象（先占号）
  const pageIds = [];
  for(let pi = 0; pi < pages.length; pi++) pageIds.push(b.addObj(new Uint8Array(0)));
  const pagesId = b.addObj(new Uint8Array(0));
  const catalogId = b.addObj(new Uint8Array(0));

  // 5) 回填
  const totalPg = pages.length;
  for(let pi = 0; pi < pages.length; pi++){
    const page = pages[pi];
    let content = pdfPageContent(page, font);
    if(shell && (shell.title || shell.foot)){
      content = pdfShellLayer(font, pi + 1, totalPg, shell) + '\n' + content;
    }
    const cid = b.addStream('<<', pdfStrToU8(content), true);
    let xobj = '';
    const used = {};
    for(let i = 0; i < page.items.length; i++){
      const it = page.items[i];
      if(it.kind === 'image' && imgIds[it.name]) used[it.name] = imgIds[it.name];
    }
    const uks = Object.keys(used);
    if(uks.length){
      xobj = ' /XObject << ' + uks.map(function(k){ return '/' + k + ' ' + used[k] + ' 0 R'; }).join(' ') + ' >>';
    }
    const pdata = '<< /Type /Page /Parent ' + pagesId + ' 0 R' +
      ' /MediaBox [0 0 ' + PDF_PAGE_W + ' ' + PDF_PAGE_H + ']' +
      ' /Resources << /Font << /F1 ' + fontId + ' 0 R >>' + xobj + ' >>' +
      ' /Contents ' + cid + ' 0 R >>';
    b.objs[pageIds[pi] - 1] = pdfStrToU8(pdata);
  }

  const kids = pageIds.map(function(x){ return x + ' 0 R'; }).join(' ');
  b.objs[pagesId - 1] = pdfStrToU8('<< /Type /Pages /Kids [' + kids + '] /Count ' + pageIds.length + ' >>');
  b.objs[catalogId - 1] = pdfStrToU8('<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>');

  return { bytes: b.finish(catalogId), pageCount: pageIds.length };
}


/* ---------- 页面构建 ---------- */
function pdfBuildPages(font, blocks, imgStore){
  const maxW = PDF_PAGE_W - PDF_MARGIN * 2;
  const bottom = PDF_MARGIN;
  const pages = [];
  let cur = { items: [], y: PDF_PAGE_H - PDF_MARGIN };

  function newPage(){
    pages.push(cur);
    cur = { items: [], y: PDF_PAGE_H - PDF_MARGIN };
  }
  function ensure(h){
    if(cur.y - h < bottom) newPage();
  }

  for(let bi = 0; bi < blocks.length; bi++){
    const b = blocks[bi];
    if(b.type === 'title'){
      const size = b.size || 17;
      const lh = size * 1.5;
      ensure(lh);
      const xs = pdfWrapLine(font, b.text, size, maxW);
      for(let i = 0; i < xs.length; i++){
        ensure(lh);
        cur.y -= lh;
        cur.items.push({ kind: 'text', x: PDF_MARGIN, y: cur.y, size: size, text: xs[i], bold: true });
      }
      cur.y -= 6;
    }else if(b.type === 'head'){
      // 章节另起一页（首章除外）
      if(b.newPage && cur.items.length > 0) newPage();
      const size = b.size || 12.5;
      const lh = size * 1.75;
      ensure(lh * 2);
      cur.y -= 8;
      const xs = pdfWrapLine(font, b.text, size, maxW);
      for(let i = 0; i < xs.length; i++){
        ensure(lh);
        cur.y -= lh;
        cur.items.push({ kind: 'text', x: PDF_MARGIN, y: cur.y, size: size, text: xs[i], bold: true });
      }
    }else if(b.type === 'para'){
      const size = b.size || PDF_BODY_SIZE;
      const lh = size * (b.lineHeight || 1.62);
      const src = String(b.text || '').split('\n');
      for(let si = 0; si < src.length; si++){
        const xs = pdfWrapLine(font, src[si], size, maxW - (b.indent || 0));
        for(let i = 0; i < xs.length; i++){
          ensure(lh);
          cur.y -= lh;
          cur.items.push({ kind: 'text', x: PDF_MARGIN + (b.indent || 0), y: cur.y, size: size, text: xs[i], color: b.color });
        }
      }
    }else if(b.type === 'gap'){
      cur.y -= (b.h || 6);
    }else if(b.type === 'rule'){
      ensure(6);
      cur.y -= 5;
      cur.items.push({ kind: 'rule', x1: PDF_MARGIN, x2: PDF_PAGE_W - PDF_MARGIN, y: cur.y });
      cur.y -= 2;
    }else if(b.type === 'image'){
      const im = imgStore && imgStore[b.name];
      if(!im || !im.w || !im.h) continue;
      const avail = maxW - (b.indent || 0);
      const maxH = PDF_PAGE_H - PDF_MARGIN * 2 - 40;
      let iw = Math.min(avail, im.w * 0.72);
      let ih = im.h * (iw / im.w);
      if(ih > maxH){ ih = maxH; iw = im.w * (ih / im.h); }
      ensure(ih + 6);
      cur.y -= 3;
      cur.y -= ih;
      cur.items.push({ kind: 'image', name: b.name, x: PDF_MARGIN + (b.indent || 0), y: cur.y, w: iw, h: ih });
      cur.y -= 4;
    }
  }
  pages.push(cur);
  return pages;
}



/* ---------- 笔记 → PDF ---------- */
function pdfNoteBlocks(k, groups, meta, imgKey){
  const blocks = [];
  const subj = subjName(k);
  imgKey = imgKey || {};

  /* 从一段文本里拆出 [[img:xx]] 引用，返回 { text: 去标记后的文字, imgs: [已注册的XObject名] } */
  const pickImgs = function(raw, sink){
    let t = String(raw == null ? '' : raw);
    const found = [];
    const re = /\[\[?img:([^\]]+)\]\]?/gi;
    t = t.replace(re, function(m, nm){
      const xk = imgKey[nm];
      if(xk && found.indexOf(xk) < 0) found.push(xk);
      return ' ';
    });
    if(found.length && sink) for(let i = 0; i < found.length; i++) sink.push(found[i]);
    return t;
  };

  blocks.push({ type: 'title', text: '小高学三副 · ' + subj + ' 笔记', size: 18 });
  blocks.push({ type: 'para', text: '共 ' + meta.count + ' 条 · 导出于 ' + meta.time, size: 9.5, color: [0.42, 0.46, 0.53] });
  blocks.push({ type: 'gap', h: 4 });
  blocks.push({ type: 'rule' });

  for(let gi = 0; gi < groups.length; gi++){
    const g = groups[gi];
    blocks.push({ type: 'head', text: g.title || ('第 ' + (gi + 1) + ' 节'), newPage: gi > 0 });
    const items = g.items || [];
    for(let ii = 0; ii < items.length; ii++){
      const x = items[ii];
      const head = x.q ? ('第 ' + x.n + ' 题') : ('题号 ' + (x.id || '?'));
      blocks.push({ type: 'para', text: head, size: 10.5, color: [0.17, 0.42, 1.0] });

      if(x.q && x.q.q){
        const sink = [];
        const qt = pdfPlain(pickImgs(x.q.q, sink));
        if(qt.trim()) blocks.push({ type: 'para', text: '题干：' + qt.trim() });
        for(let si = 0; si < sink.length; si++) blocks.push({ type: 'image', name: sink[si], w: 1, h: 1 });
      }
      if(x.q && x.q.o && x.q.o.length){
        for(let oi = 0; oi < x.q.o.length; oi++){
          const o = x.q.o[oi];
          if(!o) continue;
          const letter = ARR[oi] || ('第' + oi);
          const hit = x.q.a === letter;
          const sink = [];
          const ot = pdfPlain(pickImgs(o, sink));
          blocks.push({
            type: 'para',
            text: letter + '. ' + ot.trim() + (hit ? '  ◀ 正确' : ''),
            indent: 12,
            color: hit ? [0.07, 0.54, 0.29] : null
          });
          for(let si = 0; si < sink.length; si++) blocks.push({ type: 'image', name: sink[si], w: 1, h: 1, indent: 12 });
        }
      }
      if(x.q && x.q.a){
        blocks.push({ type: 'para', text: '答案：' + x.q.a, color: [0.07, 0.54, 0.29] });
      }
      if(x.note){
        const sink = [];
        const nt = pdfPlain(pickImgs(x.note, sink)).trim();
        if(nt) blocks.push({ type: 'para', text: '笔记：' + nt, color: [0.42, 0.30, 0.02] });
        for(let si = 0; si < sink.length; si++) blocks.push({ type: 'image', name: sink[si], w: 1, h: 1 });
      }
      blocks.push({ type: 'gap', h: 7 });
    }
  }
  return blocks;
}

/* 把 dataURL 图片转成 JPEG 字节（PDF 只支持 DCTDecode 的 JPEG） */
function pdfImgToJpeg(dataUrl){
  return new Promise(function(resolve){
    if(!dataUrl || dataUrl.indexOf('data:image/') !== 0){ resolve(null); return; }
    const img = new Image();
    img.onload = function(){
      try{
        const MAXW = 1000;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if(!w || !h){ resolve(null); return; }
        if(w > MAXW){
          h = Math.round(h * MAXW / w);
          w = MAXW;
        }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const cx = cv.getContext('2d');
        cx.fillStyle = '#ffffff';
        cx.fillRect(0, 0, w, h);
        cx.drawImage(img, 0, 0, w, h);
        const url = cv.toDataURL('image/jpeg', 0.82);
        const b64 = url.slice(url.indexOf(',') + 1);
        resolve({ w: w, h: h, data: nbB64Bytes(b64) });
      }catch(e){ resolve(null); }
    };
    img.onerror = function(){ resolve(null); };
    img.src = dataUrl;
  });
}


/* 多科目 PDF：每科一本，串行生成（避免同时开多份 canvas/字体） */
function noteExportPdfGroups(groups, meta, base, keys){
  // groups 来自 noteGroupAll，已含 q/n/note/ci/title，直接按 k 拆科目
  const order = (META.subjects || []).map(function(m){ return m.key; });
  const byK = {};
  groups.forEach(function(g){
    const k = g.k || (keys && keys[0]) || S.subj;
    (byK[k] = byK[k] || []).push(g);
  });
  const ks = Object.keys(byK).sort(function(a, b){ return order.indexOf(a) - order.indexOf(b); });
  if(!ks.length){ toast('没有可导出的科目'); return; }

  let totalImgs = 0;
  ks.forEach(function(k){ totalImgs += noteCollectImgs(byK[k]).length; });
  toast('正在生成 PDF（' + ks.length + ' 本' + (totalImgs ? ' / ' + totalImgs + ' 张图' : '') + '）…');

  let idx = 0;
  let done = 0;

  function nextBook(){
    if(idx >= ks.length){
      toast('PDF 已全部导出（' + done + ' 本）');
      return;
    }
    const k = ks[idx++];
    const g2 = byK[k];
    const cnt = g2.reduce(function(a, g){ return a + (g.items ? g.items.length : 0); }, 0);
    const nm = base + (ks.length > 1 ? ('_' + expSafeName(subjName(k))) : '') + '.pdf';

    pdfOneBook(k, g2, { count: cnt, time: meta.time }, nm).then(function(ok){
      if(ok) done++;
      setTimeout(nextBook, 240);
    }).catch(function(e){
      toast('「' + subjName(k) + '」PDF 失败：' + (e && e.message ? e.message : e));
      setTimeout(nextBook, 240);
    });
  }
  nextBook();
}

/* 单本科目 → 一份 PDF */
function pdfOneBook(k, groups, meta, outName){
  const names = noteCollectImgs(groups);
  const loadAll = names.length
    ? Promise.all(names.map(function(nm){ return expLoadImg(nm).catch(function(){ return null; }); }))
    : Promise.resolve([]);

  return loadAll.then(function(arr){
    const rawMap = {};
    arr.forEach(function(o){ if(o && o.b64) rawMap[o.name] = o.b64; });

    const keys = Object.keys(rawMap);
    let i = 0;
    const imgStore = {};
    const nameKey = {};

    function nextImg(){
      if(i >= keys.length) return Promise.resolve();
      const nm = keys[i++];
      return pdfImgToJpeg(rawMap[nm]).then(function(im){
        if(im && im.data && im.data.length){
          const xk = 'Im' + (Object.keys(imgStore).length + 1);
          imgStore[xk] = im;
          nameKey[nm] = xk;
        }
        return nextImg();
      });
    }

    return nextImg().then(function(){
      const blocks = pdfNoteBlocks(k, groups, meta, nameKey);
      return pdfLoadFont().then(function(font){
        const pages = pdfBuildPages(font, blocks, imgStore);
        const res = pdfCompose(font, pages, imgStore, {
          title: '小高学三副 · ' + subjName(k) + ' 笔记',
          foot: meta.time
        });
        const b64 = nbB64(res.bytes);
        return expSaveBinary(outName, b64, '笔记 PDF', null);
      });
    });
  });
}

/* 导出入口：本科 PDF（含配图） */
function noteExportPdfCurrent(){
  const k = S.subj;
  const list = noteCollectKeys([k]);
  if(!list.length){ toast('「' + subjName(k) + '」还没有笔记'); return; }

  // 必须走 noteGroupAll：它会补上 q / n / note / id / ci 等字段
  const groups = noteGroupAll(list);
  const cnt = list.length;
  const now = new Date();
  const pad = function(n){ return (n < 10 ? '0' : '') + n; };
  const timeStr = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) +
                  ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());

  // 1) 收集笔记中引用的图片名
  const names = noteCollectImgs(groups);
  toast('正在生成 PDF（' + cnt + ' 条' + (names.length ? ' / ' + names.length + ' 张图' : '') + '）…');

  // 2) 并发加载图片并转 JPEG
  const loadAll = names.length
    ? Promise.all(names.map(function(nm){ return expLoadImg(nm).catch(function(){ return null; }); }))
    : Promise.resolve([]);

  loadAll.then(function(arr){
    const rawMap = {};
    arr.forEach(function(o){ if(o && o.b64) rawMap[o.name] = o.b64; });

    // 逐张转 JPEG（串行，避免同时开太多 canvas）
    const keys = Object.keys(rawMap);
    let idx = 0;
    const imgStore = {};
    const nameKey = {};

    function nextImg(){
      if(idx >= keys.length) return Promise.resolve();
      const nm = keys[idx++];
      return pdfImgToJpeg(rawMap[nm]).then(function(im){
        if(im && im.data && im.data.length){
          const xk = 'Im' + (Object.keys(imgStore).length + 1);
          imgStore[xk] = im;
          nameKey[nm] = xk;
        }
        return nextImg();
      });
    }

    return nextImg().then(function(){
      const blocks = pdfNoteBlocks(k, groups, { count: cnt, time: timeStr }, nameKey);
      return pdfLoadFont().then(function(font){
        const pages = pdfBuildPages(font, blocks, imgStore);
        const res = pdfCompose(font, pages, imgStore, { title: '小高学三副 · ' + subjName(k) + ' 笔记', foot: timeStr });
        return { res: res, imgs: Object.keys(imgStore).length };
      });
    });
  }).then(function(out){
    const res = out.res;
    const b64 = nbB64(res.bytes);
    const name = '我的笔记_' + expSafeName(subjName(k)) + '.pdf';
    const ok = expSaveBinary(name, b64, '笔记 PDF', null);
    if(ok){
      toast('PDF 已导出：' + name + '（' + res.pageCount + ' 页' +
            (out.imgs ? ' / ' + out.imgs + ' 张图' : '') + '）');
    }
  }).catch(function(e){
    toast('PDF 生成失败：' + (e && e.message ? e.message : e));
  });
}


/* ============ PDF 导出模块结束 ============ */

/* 二进制落盘：先走原生桥（saveText 传 base64），失败回退 a[download] */
function expSaveBinary(name, b64, title, next){
  let ok = false;
  if(hasFileBridge()){
    // ① 原生二进制接口 saveBytes(name, base64) —— 正确写字节
    try{
      if(typeof AndroidFile.saveBytes === 'function'){
        ok = !!AndroidFile.saveBytes(name, b64);
      }
    }catch(e){ ok = false; }
    // ② 退到 saveText（会把 base64 当文本写，仅供应急）
    if(!ok){
      try{
        ok = (typeof AndroidFile.saveTextOverwrite === 'function')
          ? AndroidFile.saveTextOverwrite(name, b64)
          : AndroidFile.saveText(name, b64);
      }catch(e){ ok = false; }
    }
  }
  if(!ok){
    try{
      const blob = new Blob([nbB64Bytes(b64)], { type: 'application/epub+zip' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function(){ URL.revokeObjectURL(a.href); }, 4000);
      ok = true;
    }catch(e){ ok = false; }
  }
  toast(ok ? ('已导出：' + name) : ('导出失败：' + name));
  if(typeof next === 'function') setTimeout(next, 260);
  return ok;
}
/* EPUB 主出口：一科一本 */
function noteExportEpub(groups, meta, base){
  const order = (META.subjects || []).map(function(m){ return m.key; });
  const keys = [];
  groups.forEach(function(g){ if(keys.indexOf(g.k) < 0) keys.push(g.k); });
  keys.sort(function(a, b){ return order.indexOf(a) - order.indexOf(b); });
  if(!keys.length){ toast('还没有笔记'); return; }
  const names = noteCollectImgs(groups);
  toast('正在打包 EPUB（' + keys.length + ' 本 / ' + names.length + ' 张题库图）…');
  Promise.all(names.map(expLoadImg)).then(function(arr){
    const imgMap = {};
    arr.forEach(function(o){ if(o && o.b64) imgMap[o.name] = o.b64; });
    const outs = [];
    keys.forEach(function(k){
      const g2 = groups.filter(function(g){ return g.k === k; });
      const cnt = g2.reduce(function(a, g){ return a + g.items.length; }, 0);
      try{
        const zip = nbZip(noteBuildEpub(k, g2, { time: meta.time, count: cnt }, imgMap));
        outs.push({ name: base + (keys.length > 1 ? ('_' + expSafeName(subjName(k))) : '') + '.epub', b64: nbB64(zip) });
      }catch(e){ toast('EPUB 打包失败：' + (e && e.message ? e.message : e)); }
    });
    let i = 0;
    const step = function(){ if(i >= outs.length) return; const o = outs[i++]; expSaveBinary(o.name, o.b64, '笔记 EPUB', step); };
    step();
  }).catch(function(e){ toast('EPUB 导出失败：' + (e && e.message ? e.message : e)); });
}

/* 导出入口 A：全科目可选（默认全选）+ 格式，含 EPUB */
function openNoteExportSheet(){
  openNoteExportSheetChoice();
}
/* 导出入口 B：带科目勾选面板 */
function openNoteExportSheetChoice(){
  const list = noteCollectAll();
  if(!list.length){ toast('还没有笔记'); return; }
  const subs = noteSubjectList();
  const picked = {};
  subs.forEach(function(s){ picked[s.k] = true; });
  const cntOf = function(k){ const f = subs.filter(function(s){ return s.k === k; })[0]; return f ? f.count : 0; };
  const totalOf = function(keys){ return keys.reduce(function(a, k){ return a + cntOf(k); }, 0); };
  sheet('导出笔记', function(card, mask){
    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:12.5px;color:var(--sub);line-height:1.8;margin-bottom:10px';
    tip.textContent = '先勾科目，再选格式。EPUB 按科目拆册，一科一本；TXT / Markdown / HTML 会合成一个文件。';
    card.appendChild(tip);
    const ptitle = document.createElement('div');
    ptitle.style.cssText = 'font-size:12.5px;color:var(--sub);margin:0 0 6px;font-weight:650';
    ptitle.textContent = '选择科目（可多选）';
    card.appendChild(ptitle);
    const box = document.createElement('div');
    box.style.cssText = 'max-height:36vh;overflow:auto;margin-bottom:8px;padding-right:2px';
    card.appendChild(box);
    const cntTip = document.createElement('div');
    cntTip.style.cssText = 'font-size:12px;color:var(--sub);margin:2px 0 10px';
    card.appendChild(cntTip);
    const btns = {};
    const selKeys = function(){
      return subs.filter(function(s){ return picked[s.k]; }).map(function(s){ return s.k; });
    };
    const syncCnt = function(){
      const ks = selKeys();
      cntTip.textContent = ks.length ? ('已选 ' + ks.length + ' 科 / ' + totalOf(ks) + ' 条笔记') : '未选科目';
    };
    const allBtn = document.createElement('button');
    allBtn.style.cssText = 'display:block;width:100%;text-align:left;height:auto;padding:8px 11px;margin-bottom:6px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:12.5px';
    box.appendChild(allBtn);
    const syncAllBtn = function(){
      const on = subs.filter(function(s){ return picked[s.k]; }).length;
      allBtn.textContent = (on === subs.length ? '☑ 全选' : (on ? '◪ 部分选中' : '☐ 全选')) + '（共 ' + subs.length + ' 科 / ' + list.length + ' 条）';
    };
    subs.forEach(function(s){
      const b = document.createElement('button');
      b.style.cssText = 'display:block;width:100%;text-align:left;height:auto;padding:9px 11px;margin-bottom:7px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:13px;line-height:1.4';
      const paint = function(){
        const on = !!picked[s.k];
        b.style.borderColor = on ? 'var(--brand,#2b6cff)' : 'var(--line)';
        b.style.background = on ? 'rgba(43,108,255,.10)' : 'var(--bg)';
        b.innerHTML = (on ? '☑ ' : '☐ ') + '<b>' + esc(s.name) + '</b>' + '<span style="float:right;font-size:11.5px;color:var(--sub)">' + s.count + ' 条</span>';
      };
      b.onclick = function(){
        picked[s.k] = !picked[s.k];
        paint();
        syncAllBtn();
        syncCnt();
      };
      paint();
      btns[s.k] = { el: b, paint: paint };
      box.appendChild(b);
    });
    allBtn.onclick = function(){
      const on = subs.filter(function(s){ return picked[s.k]; }).length !== subs.length;
      subs.forEach(function(s){ picked[s.k] = on; btns[s.k].paint(); });
      syncAllBtn();
      syncCnt();
    };
    syncAllBtn();
    syncCnt();
    const mk = function(label, sub, fmt){
      const b = document.createElement('button');
      b.className = 'btn btn-default';
      b.style.cssText = 'width:100%;text-align:left;height:auto;padding:11px 13px;margin-bottom:9px;display:block;line-height:1.5';
      b.innerHTML = '<b style="font-size:14px">' + label + '</b>' + '<span style="display:block;font-size:11.5px;color:var(--sub);margin-top:3px">' + sub + '</span>';
      b.onclick = function(){
        const ks = selKeys();
        if(!ks.length){ toast('先选至少一门科目'); return; }
        mask.remove();
        setTimeout(function(){ exportNotes(fmt, ks); }, 60);
      };
      card.appendChild(b);
    };
    mk('EPUB 电子书', '每科一本，按章节成书，配图内嵌，任何阅读器都能开', 'epub');
    mk('PDF 文档', '每科一本 A4 排版，中文内嵌不变形，配图自动嵌入', 'pdf');
    mk('TXT 纯文本', '合成一本，最省体积，打印最稳', 'txt');
    mk('Markdown', '合成一本，带标题层级，适合喂 AI / 笔记软件', 'md');
    mk('HTML 图文单页', '合成一个文件，配图内嵌，双击就看', 'html');
  });
}
/* 导出入口 C：只导当前科目 */
function openNoteExportCurrent(){
  const k = S.subj;
  const list = noteCollectKeys([k]);
  if(!list.length){ toast('「' + subjName(k) + '」还没有笔记'); return; }
  sheet('导出「' + subjName(k) + '」（' + list.length + ' 条）', function(card, mask){
    const mk = function(label, sub, fmt){
      const b = document.createElement('button');
      b.className = 'btn btn-default';
      b.style.cssText = 'width:100%;text-align:left;height:auto;padding:11px 13px;margin-bottom:9px;' +
        'display:block;line-height:1.5';
      b.innerHTML = '<b style="font-size:14px">' + label + '</b>' +
        '<span style="display:block;font-size:11.5px;color:var(--sub);margin-top:3px">' + sub + '</span>';
      b.onclick = function(){ mask.remove(); setTimeout(function(){ exportNotes(fmt, [k]); }, 60); };
      card.appendChild(b);
    };
    mk('EPUB 电子书', '只含本科，按章节成书', 'epub');
    mk('PDF 文档', '只含本科，A4 排版，配图内嵌', 'pdf');
    mk('TXT 纯文本', '只含本科', 'txt');
    mk('Markdown', '只含本科', 'md');
    mk('HTML 图文单页', '只含本科', 'html');
  });
}
/* ================= 错题页 tab / 笔记导出 / 收藏夹 绑定 ================= */
function bindWrongPage(){
  const bar = $('wtab');
  if(bar && !bar.__bound){
    bar.__bound = true;
    bar.querySelectorAll('button').forEach(function(b){
      b.onclick = function(){ wrongTab = b.dataset.t || 'wrong'; renderWrongAll(); };
    });
  }
  const link = function(id, fn){
    const el = $(id);
    if(el && !el.__bound){ el.__bound = true; el.onclick = fn; }
  };
  /* 错题页 → 笔记 tab 的导出 / 折叠 */
  /* 笔记本 tab：先选科目（默认全选）再选格式；另有只导当前科目的快捷入口 */
  link('wnote-export', function(){ openNoteExportSheetChoice(); });
  link('wnote-export-cur', function(){ openNoteExportCurrent(); });
  link('wnote-foldall', function(){ noteFoldClear(); renderWrongNotePane(); toast('笔记已全部收起'); });
  link('wnote-openall', function(){ noteFoldOpenAll(); renderWrongNotePane(); toast('笔记已全部展开'); });
  /* 错题页 → 收藏夹 tab */
  link('fav-all', function(){
    const rows = [];
    const keys = S.settings.crossWrong
      ? META.subjects.map(m=>m.key).filter(k=>S.data[k] || S.user[k]) : [S.subj];
    keys.forEach(function(k){
      (userOf(k).fav || []).forEach(function(id){
        const q = getQ(k, id);
        if(q) rows.push({k:k, q:q});
      });
    });
    if(!rows.length){ toast('收藏夹是空的'); return; }
    S.practice = {key:S.subj, mode:'favorite', items:rows, index:0, reveal:{}, order:{}};
    snapshotLast();
    save(); showView('practice');
  });
  link('fav-export', function(){ exportFav(); });
  /* 我的 → 我的笔记 的导出按钮 */
  link('mnote-export', function(){ openNoteExportSheetChoice(); });
  link('mnote-epub', function(){ noteExportPdfCurrent(); });
  link('mnote-html', function(){ exportNotes('html'); });
}
/* 收藏夹导出：复用错题导出的三套渲染器，行数据补 collect 字段 */
function exportFav(){
  const keys = S.settings.crossWrong
    ? META.subjects.map(m=>m.key).filter(k=>S.data[k] || S.user[k]) : [S.subj];
  const list = [];
  keys.forEach(function(k){
    (userOf(k).fav || []).forEach(function(id){
      const q = getQ(k, id);
      if(q) list.push({k:k, q:q});
    });
  });
  if(!list.length){ toast('收藏夹是空的'); return; }
  const rows = list.map(expBuildRow);
  const meta = { time: expHumanTime(), scope: '收藏 ' + list.length + ' 题' };
  const base = '收藏夹_' + expStamp();
  sheet('导出收藏夹', function(card, mask){
    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:12.5px;color:var(--sub);line-height:1.8;margin-bottom:12px';
    tip.textContent = '共 ' + list.length + ' 题：题干、全部选项、正确答案、解析、笔记，一题不落。';
    card.appendChild(tip);
    const mk = function(label, sub, fmt){
      const b = document.createElement('button');
      b.className = 'btn btn-default';
      b.style.cssText = 'width:100%;text-align:left;height:auto;padding:11px 13px;margin-bottom:9px;' +
        'display:block;line-height:1.5';
      b.innerHTML = '<b style="font-size:14px">' + label + '</b>' +
        '<span style="display:block;font-size:11.5px;color:var(--sub);margin-top:3px">' + sub + '</span>';
      b.onclick = function(){
        mask.remove();
        setTimeout(function(){
          if(fmt === 'html'){
            const names = expCollectImgs(rows);
            toast('正在打包 ' + names.length + ' 张配图…');
            Promise.all(names.map(expLoadImg)).then(function(arr){
              const imgMap = {};
              arr.forEach(function(o){ if(o && o.b64) imgMap[o.name] = o.b64; });
              expSave(base + '.html', expRenderHtml(rows, meta, imgMap),
                'text/html;charset=utf-8', '收藏导出内容');
            });
          }else if(fmt === 'md'){
            expSave(base + '.md', expRenderMd(rows, meta), 'text/markdown;charset=utf-8', '收藏导出内容');
          }else{
            expSave(base + '.txt', expRenderTxt(rows, meta), 'text/plain;charset=utf-8', '收藏导出内容');
          }
        }, 60);
      };
      card.appendChild(b);
    };
    mk('TXT 纯文本', '一行一项，最省体积，任何设备都能打开', 'txt');
    mk('Markdown', '带标题层级与选项加粗，适合丢进笔记软件', 'md');
    mk('HTML 图文单页', '配图直接内嵌进文件，双击就能看原始题面', 'html');
  });
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindWrongPage);
else bindWrongPage();
setTimeout(bindWrongPage, 500);
/* ================= 备份 ================= */
/* 原生文件桥：AndroidFile.saveText / listBackups / readText，走 MediaStore 落盘到 Download，免权限弹窗 */
function hasFileBridge(){
  try{ return !!(window.AndroidFile && AndroidFile.saveText); }catch(e){ return false; }
}
/* 本地导入兜底：没有原生桥时，用 textarea 粘贴 JSON */
function importByPaste(){
  sheet('粘贴备份内容', (card, mask)=>{
    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:12px;color:var(--sub);line-height:1.6;margin-bottom:8px';
    tip.textContent = '把导出的 json 全文粘到下面，点「导入」即可。设备文件选择器不可用时用这条路。';
    const ta = document.createElement('textarea');
    ta.placeholder = '粘贴 { "app":"小高学三副", ... } 全文';
    ta.style.cssText = 'width:100%;height:180px;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;padding:9px;font-size:12px;background:var(--bg);color:var(--text);font-family:monospace';
    const ok = document.createElement('button');
    ok.className = 'btn btn-primary';
    ok.style.marginTop = '10px';
    ok.textContent = '导入';
    ok.onclick = ()=>{
      const txt = ta.value.trim();
      if(!txt){ toast('内容为空'); return; }
      try{
        applyBackup(txt);
        mask.remove();
      }catch(err){ toast('格式不对：'+err.message); }
    };
    card.appendChild(tip); card.appendChild(ta); card.appendChild(ok);
    setTimeout(()=>ta.focus(), 120);
  });
}
/* 统一的备份应用逻辑 */
function applyBackup(text){
  const d = JSON.parse(text);
  if(!d || typeof d.user!=='object' || !d.user) throw new Error('格式不对');
  // 所有科目的答题记录 / 错题 / 笔记
  S.user = d.user;
  if(d.settings){
    Object.assign(S.settings, d.settings);
    if(!d.settings._goal10){ if(typeof S.settings.dailyGoal==='number') S.settings.dailyGoal *= 10; S.settings._goal10 = true; }
  }
  if(d.log && typeof d.log==='object') S.log = d.log;
  // 所有考试记录，不截断
  if(Array.isArray(d.history)) S.history = d.history;
  if(d.blocked && typeof d.blocked==='object') S.blocked = d.blocked;
  if(d.lastPractice && typeof d.lastPractice==='object') S.lastPractice = d.lastPractice;
  if(d.lastBySubj && typeof d.lastBySubj==='object') S.lastBySubj = d.lastBySubj;
  if(!S.lastBySubj) S.lastBySubj = {};
  if(d.lastPractice && d.lastPractice.key && Array.isArray(d.lastPractice.items)
     && d.lastPractice.items.length){
    S.lastBySubj[d.lastPractice.key] = {key:d.lastPractice.key, mode:d.lastPractice.mode,
      items:d.lastPractice.items, index:d.lastPractice.index||0};
  }
  if(Array.isArray(d.sets)) S.sets = d.sets.filter(x=>x && Array.isArray(x.items));
  if(d.customChap && typeof d.customChap==='object') S.customChap = normCustomChap(d.customChap);
  if(d.chapSearch && typeof d.chapSearch==='object') S.chapSearch = d.chapSearch;
  applySettings();
  if(d.subj && subjMeta(d.subj)) S.subj = d.subj;
  save();
  const st = backupStats();
  toast('导入成功：' + backupSummary(st));
  try{ renderMine(); }catch(e){}
  try{ renderHistory(); }catch(e){}
  try{ updateExamHero(); }catch(e){}
  showView('home');
}
/* 备份内容统计：用于核对导出的到底有多少东西 */
function backupStats(){
  const per = {}; let ans = 0, wrong = 0, notes = 0, imgTotal = 0, bytesTotal = 0;
  Object.keys(S.user||{}).forEach(k=>{
    const u = S.user[k] || {};
    const a = Object.keys(u.answers||{}).length;
    const w = Object.keys(u.wrong||{}).length;
    const n = Object.keys(u.notes||{}).length;
    ans += a; wrong += w; notes += n;
    /* 笔记配图：张数与字节估算，备份前让人心里有数 */
    let imgs = 0, nbytes = 0;
    try{ Object.keys(u.notes||{}).forEach(function(id){
      const v = u.notes[id];
      const im = noteImgs(v);
      imgs += im.length;
      nbytes += noteBytes(v);
    }); }catch(_){}
    imgTotal += imgs; bytesTotal += nbytes;
    if(a || w || n) per[k] = {answers:a, wrong:w, notes:n, imgs:imgs};
  });
  return {
    subjects: Object.keys(per).length,
    answers: ans, wrong: wrong, notes: notes,
    noteImgs: imgTotal, noteBytes: bytesTotal,
    exams: (S.history||[]).length,
    per: per
  };
}
function backupSummary(st){
  return st.subjects + ' 科 · 答题 ' + st.answers + ' 条 · 错题 ' + st.wrong
    + ' 条 · 笔记 ' + st.notes + ' 条'
    + (st.noteImgs ? '（含配图 ' + st.noteImgs + ' 张，约 ' + Math.round((st.noteBytes||0)/1024) + ' KB）' : '')
    + ' · 考试 ' + st.exams + ' 场'
    + (st.chapters ? ' · 章节 ' + st.chapters + ' 章' : '');
}
/* 每科每章：题量 / 已做 / 答对 / 答错 / 正确率 */
function chapterStatsOf(key){
  const u = S.user[key] || {};
  const ans = u.answers || {};
  const map = {};
  const cell = (ch)=>{
    if(!map[ch]) map[ch] = {ch:ch, total:0, answered:0, right:0, wrong:0, rate:0};
    return map[ch];
  };
  // ① 答题记录聚合（优先用记录里固化的章，老数据回查题库）
  Object.keys(ans).forEach(id=>{
    const a = ans[id] || {};
    let ch = a.ch;
    if(!ch){ const q = getQ(key, id); ch = (q && q.ch) || '未分章'; }
    const m = cell(ch);
    if(a.p){ m.answered++; if(a.ok) m.right++; else m.wrong++; }
  });
  // ② 题库已加载时补全每章题量
  try{
    if(S.idx[key]){
      book(key).forEach(q=>{ cell((q && q.ch) || '未分章').total++; });
    }
  }catch(e){}
  const arr = Object.keys(map).map(k=>{
    const m = map[k];
    m.rate = m.answered ? Math.round(m.right / m.answered * 1000) / 10 : 0;
    return m;
  });
  arr.sort((a,b)=>String(a.ch).localeCompare(String(b.ch), 'zh'));
  return arr;
}
/* 全科目章节统计（备份用） */
function allChapterStats(){
  const out = {};
  let chapters = 0;
  (META.subjects||[]).forEach(m=>{
    const arr = chapterStatsOf(m.key);
    if(!arr.length) return;
    out[m.key] = {name: m.name, chapters: arr};
    chapters += arr.length;
  });
  return {map: out, count: chapters};
}
/* ================= 备份内容组装 ================= */
function buildBackupPayload(){
  const st = backupStats();
  let cs = {map:{}, count:0};
  try{ cs = allChapterStats(); }catch(e){}
  st.chapters = cs.count;
  return {
    app:'小高学三副', v:5, at:new Date().toISOString(),
    subj:S.subj, user:S.user, history:S.history,
    log:S.log, settings:S.settings, lastPractice:S.lastPractice, blocked:S.blocked, sets:S.sets,
    customChap:S.customChap, chapSearch:S.chapSearch,
    chapters: cs.map, stats: st
  };
}
/* ================= 自动备份：退出程序 / 退出刷题都落盘 ================= */
var AUTObakName = '小高学三副.json';
var _autoBakAt = 0, _autoBakTimer = null;

function autoBackupNow(reason){
  /* [BAK2] 写盘交给 __AUTOBAK.autosave：weight 守卫 + 轮转槽 + 不降级 */
  try{ if(window.__AUTOBAK && window.__AUTOBAK.autosave) return window.__AUTOBAK.autosave(reason); }catch(_e){}
  try{
    if(!hasFileBridge()) return false;
    var json = JSON.stringify(buildBackupPayload(), null, 0);
    var ok = false;
    if(typeof AndroidFile.saveTextOverwrite === 'function'){
      ok = AndroidFile.saveTextOverwrite(AUTObakName, json);
    }else{
      ok = AndroidFile.saveText(AUTObakName, json);
    }
    if(ok){
      _autoBakAt = Date.now();
      try{ localStorage.setItem('__autoBakAt', String(_autoBakAt)); }catch(e){}
    }
    return !!ok;
  }catch(e){ return false; }
}

window.__AUTOBAK = {
  snapshot: function(reason){
    var now = Date.now();
    if(now - _autoBakAt < 30000) return false;   // 30 秒内不重复写
    clearTimeout(_autoBakTimer);
    _autoBakTimer = setTimeout(function(){ autoBackupNow(reason||''); }, 500);
    return true;
  },
  now: autoBackupNow
};

/* 三路兜底：切后台 / 页面隐藏 / 进程退出 */
document.addEventListener('visibilitychange', function(){
  if(document.visibilityState === 'hidden') autoBackupNow('hidden');
});
window.addEventListener('pagehide', function(){ autoBackupNow('pagehide'); });
window.addEventListener('beforeunload', function(){ autoBackupNow('beforeunload'); });

async function exportData(){
  // 先把各科题库拉起来，否则没加载过的科目算不出章节名和每章题量
  try{
    const need = (META.subjects || []).filter(m => !S.idx[m.key]);
    if(need.length){
      toast('正在整理各科章节…');
      await Promise.all(need.map(m => loadSubject(m.key).catch(()=>{})));
    }
  }catch(e){}
  const payloadObj = buildBackupPayload();
  const json = JSON.stringify(payloadObj, null, 0);
  const st = payloadObj.stats || backupStats();
  const d = new Date();
  const _d2 = new Date();
  const _p2 = n => String(n).padStart(2, '0');
  const name = '小高学三副_导出_' + _d2.getFullYear() + _p2(_d2.getMonth() + 1) + _p2(_d2.getDate())
             + '-' + _p2(_d2.getHours()) + _p2(_d2.getMinutes()) + _p2(_d2.getSeconds()) + '.json';

  // 主路：原生桥写盘到 Download
  if(hasFileBridge()){
    try{
      // 固定名导出走覆盖写，否则 FileBridge.saveText 会自动加时间戳 / (1) 副本
      const ok = (typeof AndroidFile.saveTextOverwrite === 'function')
        ? AndroidFile.saveTextOverwrite(name, json)
        : AndroidFile.saveText(name, json);
      if(ok){
        const kb = Math.round(json.length/1024);
        toast('已导出：'+name+'（'+kb+' KB'+(st.noteImgs ? '，含配图 '+st.noteImgs+' 张' : '')+'）');
        return;
      }
    }catch(e){}
  }
  // 次路：a[download]（部分 WebView 支持）
  try{
    const blob = new Blob([json],{type:'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
    toast('已导出：'+backupSummary(st));
    return;
  }catch(e){}
  // 兜底：直接显示内容让用户复制
  sheet('备份内容（长按全选复制）', (card, mask)=>{
    const ta = document.createElement('textarea');
    ta.value = json;
    ta.style.cssText = 'width:100%;height:220px;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;padding:9px;font-size:11px;background:var(--bg);color:var(--text);font-family:monospace';
    const cp = document.createElement('button');
    cp.className = 'btn btn-primary';
    cp.style.marginTop = '10px';
    cp.textContent = '全选复制';
    cp.onclick = ()=>{ ta.select(); ta.setSelectionRange(0, 999999); try{ document.execCommand('copy'); toast('已复制'); }catch(e){ toast('请长按手动复制'); } };
    card.appendChild(ta); card.appendChild(cp);
    setTimeout(()=>{ ta.focus(); ta.setSelectionRange(0,0); }, 120);
  });
}
/* 从固定名的自动备份文件恢复 */
function restoreAutoBackup(){
  if(!hasFileBridge()){ toast('这台设备没有文件桥，用“导入备份”手动选文件'); return; }
  var arr = [];
  try{ arr = JSON.parse(AndroidFile.listBackups()||'[]'); }catch(e){ arr = []; }
  var hit = arr.filter(function(f){
    var n = String((f && f.name) || '');
    return n === AUTObakName || n.indexOf('自动备份') >= 0 || n.indexOf('小高学三副') >= 0;
  });
  hit.sort(function(a,b){ return (b.time||0)-(a.time||0); });
  if(!hit.length){ toast('还没有自动备份（退出一次就会生成）'); return; }
  var f = hit[0];
  var dt = new Date(f.time||Date.now());
  sheet('恢复自动备份', function(card, mask){
    var tip = document.createElement('div');
    tip.style.cssText = 'font-size:12.5px;color:var(--sub);margin-bottom:12px;line-height:1.7';
    tip.textContent = '文件：' + f.name + '\n时间：' + dt.toLocaleString() + '\n大小：' + (f.size/1024).toFixed(1) + ' KB';
    card.appendChild(tip);
    var ok = document.createElement('button');
    ok.className = 'btn btn-primary'; ok.textContent = '用这份覆盖当前进度';
    ok.onclick = function(){
      try{
        var t = AndroidFile.readText(f.path);
        if(!t){ toast('读不到文件'); return; }
        applyBackup(t); mask.remove();
      }catch(err){ toast('恢复失败：'+err.message); }
    };
    card.appendChild(ok);
  });
}
function importData(){
  // 主路：原生桥列 Download 里的备份文件
  if(hasFileBridge()){
    let arr = [];
    try{ arr = JSON.parse(AndroidFile.listBackups()||'[]'); }catch(e){ arr = []; }
    sheet('导入备份', (card, mask)=>{
      if(arr.length){
        const tip = document.createElement('div');
        tip.style.cssText = 'font-size:12px;color:var(--sub);margin-bottom:8px';
        tip.textContent = 'Download 里找到 '+arr.length+' 个备份，点一个导入：';
        card.appendChild(tip);
        arr.sort((a,b)=>b.time-a.time).forEach(f=>{
          const b = document.createElement('button');
          b.className = 'menu-item';
          const dt = new Date(f.time);
          b.innerHTML = '<span class="ico">📄</span>'+esc(f.name)+'<span class="sub">'+(f.size/1024).toFixed(1)+' KB · '+dt.toLocaleDateString()+'</span>';
          b.onclick = ()=>{
            try{
              const t = AndroidFile.readText(f.path);
              if(!t){ toast('读不到文件'); return; }
              applyBackup(t);
              mask.remove();
            }catch(err){ toast('导入失败：'+err.message); }
          };
          card.appendChild(b);
        });
      }else{
        const tip = document.createElement('div');
        tip.style.cssText = 'font-size:12px;color:var(--sub);margin-bottom:10px';
        tip.textContent = 'Download 里没找到备份文件。可以粘贴导入。';
        card.appendChild(tip);
      }
      const pb = document.createElement('button');
      pb.className = 'btn btn-default';
      pb.style.marginTop = '8px';
      pb.textContent = '粘贴 JSON 导入';
      pb.onclick = ()=>{ mask.remove(); importByPaste(); };
      card.appendChild(pb);
    });
    return;
  }
  // 次路：input[type=file]
  try{
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = e=>{
      const f = e.target.files && e.target.files[0];
      if(!f) return;
      const rd = new FileReader();
      rd.onload = ev=>{ try{ applyBackup(ev.target.result); }catch(err){ toast('文件格式不正确：'+err.message); } };
      rd.readAsText(f);
    };
    inp.click();
  }catch(e){ importByPaste(); }
}
function clearData(){
  sheet('清除全部数据',(card, mask)=>{
    const p = document.createElement('div');
    p.style.cssText = 'font-size:13.5px;color:var(--text2);line-height:1.8;margin-bottom:16px';
    p.textContent = '会清掉全部答题记录、错题、收藏、笔记和「继续上次」的进度，无法恢复。题库本身不受影响。';
    const row = document.createElement('div');
    row.className = 'pfoot';
    const no = document.createElement('button');
    no.className = 'btn btn-default'; no.textContent = '算了';
    no.onclick = ()=>mask.remove();
    const yes = document.createElement('button');
    yes.className = 'btn btn-primary'; yes.textContent = '确认清除';
    yes.style.background = 'var(--bad)'; yes.style.boxShadow='none';
    yes.onclick = ()=>{
      /* [BAK2] 清空前先把满数据落一份，否则清完备份也被权重守卫拒写，
       * 用户就真的回不来了。这里强制写主文件（跳守卫）。 */
      try{
        if(window.__AUTOBAK && window.__AUTOBAK.forceSave) window.__AUTOBAK.forceSave('beforeClear');
      }catch(_e){}
      S.user = {}; userOf(S.subj);
      S.lastPractice = null; S.exam = null;
      S.log = {}; S.history = [];
      save(); mask.remove(); toast('已清除'); showView('mine');
    };
    row.appendChild(no); row.appendChild(yes);
    card.appendChild(p); card.appendChild(row);
  });
}

/* ================= 设置 ================= */
/* 六套主题：light 白 / sepia 米黄 / dark 深蓝 / ink 墨夜 / oled 纯黑 / warm 暖灰 */
const THEMES = [
  {id:'green', name:'青瓷', bg:'#dae4de', card:'#f3f8f5', brand:'#2a6350', fill:'#2a6350', text:'#1f2b23', dark:false},
  {id:'paper', name:'米白', bg:'#e8e0d0', card:'#f8f3e8', brand:'#7f5620', fill:'#7f5620', text:'#2c261d', dark:false},
  {id:'dark',  name:'深空蓝', bg:'#12161c', card:'#1a2027', brand:'#6ea8e0', fill:'#3f6ea8', text:'#e3e7ec', dark:true},
  {id:'jade',  name:'墨玉', bg:'#0e1913', card:'#16241e', brand:'#7ec9ac', fill:'#2b6350', text:'#e3ebe5', dark:true}
];
function themeMeta(id){
  return THEMES.find(t=>t.id===id) || THEMES[0];
}
/* 旧数据迁移：dark/eye 两开关 -> 单值 theme */
function migrateTheme(){
  // 旧主题 id 全部收敛到三套：绿 / 米黄 / 夜间
  const MAP = {green:'green', paper:'paper', dark:'dark', jade:'jade', chart:'green',
               light:'green', sepia:'paper', eye:'green',
               ink:'dark', oled:'dark', warm:'dark'};
  const cur = S.settings.theme;
  if(cur && MAP[cur]) S.settings.theme = MAP[cur];
  else if(!cur) S.settings.theme = S.settings.dark ? 'dark' : 'green';
  else S.settings.theme = 'green';
  // 合法主题直通（新增套不会被打回绿）
  if(cur && THEMES.some(t=>t.id===cur)) S.settings.theme = cur;
  // 主题自带配色，旧「护眼叠加」开关不再参与，避免两套颜色打架
  S.settings.eye = false;
}
function applySettings(){
  migrateTheme();
  const t = themeMeta(S.settings.theme);
  document.documentElement.dataset.theme = t.id;
  document.documentElement.dataset.eye = S.settings.eye ? '1' : '0';
  // 同步主题背景色到原生层（下次冷启动 window/WebView 首帧即用此色）
  try{
    document.documentElement.style.background = t.bg;
    if(document.body) document.body.style.background = t.bg;
    const sbv = getComputedStyle(document.documentElement).getPropertyValue('--sb').trim() || t.bg;
    if(window.AndroidFile && typeof AndroidFile.saveBgColor === 'function'){
      AndroidFile.saveBgColor(sbv);
    }
  }catch(e){}
  document.documentElement.style.setProperty('--fs', S.settings.fs+'px');
  document.documentElement.style.setProperty('--fsq', (S.settings.fs+1)+'px');
  const mt = document.querySelector('meta[name=theme-color]');
  // 状态栏颜色 = 顶栏背景色(--card)，做到完全一体
  const sbVar = getComputedStyle(document.documentElement).getPropertyValue('--sb').trim();
  let sbColor = sbVar || t.card;
  let sbLight = !t.dark;
  if(S.settings.eye && !t.dark){ sbColor = '#f4f9f1'; sbLight = true; }
  if(mt) mt.setAttribute('content', sbColor);
  try{
    if(window.AndroidTTS && typeof window.AndroidTTS.setStatusBar==='function'){
      let ci = parseInt('ff'+sbColor.slice(1),16);
      if(ci > 0x7fffffff) ci -= 0x100000000;   // 转有符号int，避免桥接传参溢出
      window.AndroidTTS.setStatusBar(ci, sbLight);
    }
  }catch(e){}
}
/* 渲染主题色卡 */
function renderThemePicker(){
  const box = $('theme-picker');
  if(!box) return;
  box.replaceChildren();
  THEMES.forEach(t=>{
    const b = document.createElement('button');
    b.className = 'theme-card' + (S.settings.theme===t.id ? ' on' : '');
    b.innerHTML = '<div class="swatch" style="background:'+t.card+'">'
      + '<span class="dot a" style="background:'+(t.fill||t.brand)+'"></span>'
      + '<span class="dot b" style="background:'+t.bg+';box-shadow:0 0 0 1px '+t.brand+'66"></span>'
      + '</div><div class="nm">'+t.name+'</div><span class="tick">✓</span>';
    b.onclick = ()=>{
      S.settings.theme = t.id;
      // 切到深色系顺手关掉旧护眼叠加，避免两套逻辑打架
      if(t.dark) S.settings.eye = false;
      S.settings.dark = !!t.dark;
      applySettings(); save(); renderThemePicker();
      toast('已切换到「'+t.name+'」');
    };
    box.appendChild(b);
  });
}

/* ================= 事件 ================= */
function bindAll(){
  $('btn-back').onclick = ()=>showView('home');
  $('btn-action').onclick = ()=>openSubjectSheet();

  document.querySelectorAll('.menu-item').forEach(b=>{
    b.onclick = ()=>startMode(b.dataset.mode);
  });
  document.querySelectorAll('#tabbar .tab-item').forEach(t=>{
    t.onclick = ()=>{
      const v = t.dataset.view;
      if(v==='exam' && S.exam && S.exam.running){ showView('exam'); return; }
      if(v==='practice'){ return; }
      showView(v);
    };
  });

  $('btn-clear').onclick = ()=>{ $('inp-search').value=''; runSearch(); };
  $('inp-search').oninput = ()=>{
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 200);
  };
  $('inp-search').onkeydown = e=>{
    if(e.key==='Enter'){ clearTimeout(searchTimer); runSearch(); e.target.blur(); }
  };

  /* [NEW] 我的笔记 → 笔记搜索框：输入即筛（节流 200ms），清空恢复分科分组 */
  try{
    const _nsInp = $('inp-note-search'), _nsClr = $('btn-note-clear');
    if(_nsInp){
      let _nsTimer = null;
      _nsInp.oninput = ()=>{
        clearTimeout(_nsTimer);
        _nsTimer = setTimeout(()=>{
          S.noteSearch = _nsInp.value;
          if(_nsClr) _nsClr.classList.toggle('on', !!_nsInp.value);
          try{ renderMine(); }catch(e){}
        }, 200);
      };
      _nsInp.onkeydown = e=>{
        if(e.key==='Enter'){ clearTimeout(_nsTimer); S.noteSearch = _nsInp.value; if(_nsClr) _nsClr.classList.toggle('on', !!_nsInp.value); renderMine(); e.target.blur(); }
      };
      if(_nsClr){
        _nsClr.onclick = ()=>{
          _nsInp.value = ''; S.noteSearch = '';
          _nsClr.classList.remove('on');
          renderMine();
        };
      }
      /* 重进页面时把搜索态还原到输入框 */
      if(S.noteSearch){ _nsInp.value = S.noteSearch; if(_nsClr) _nsClr.classList.add('on'); }
    }
  }catch(e){}
  $('btn-scope').onclick = ()=>{
    S.searchScope = S.searchScope==='cur' ? 'all' : 'cur';
    $('btn-scope').textContent = S.searchScope==='cur' ? '本科' : '四科';
    if($('inp-search').value.trim()) runSearch();
  };

  /* 点顶栏进度（1 / 10）直接开题板看全貌，比跳去总览更符合刷题时的意图 */
  $('prac-progress').onclick = ()=>openBoard();
  const _pb = $('p-back'); if(_pb) _pb.onclick = ()=>showView('home');
  const _ps = $('p-set'); if(_ps) _ps.onclick = openSetting;
  const _bb = $('btn-board'); if(_bb) _bb.onclick = openBoard;
  $('mode-toggle').onclick = ()=>{
    const p = S.practice; if(!p) return;
    if(p.mode==='review'){ toast('回顾模式只看看'); return; }
    p.mode = p.mode==='memorize' ? 'sequence' : 'memorize';
    /* [2026-12-13] 切进背题模式时清掉手动收起标记，保证解析和题目讨论默认都展开；
       切回答题模式则按原规则回落成收起。 */
    if(p.mode==='memorize'){ p.hideE = {}; }
    renderPractice();
  };
  $('btn-prev').onclick = prevQuestion;
  $('btn-next').onclick = nextQuestion;
$('btn-analysis').onclick = openAnalysis;
   $('btn-ai').onclick = askAITeach;
   $('btn-fav').onclick = toggleFav;
  $('btn-note').onclick = openNote;
  /* [清理] 单题重做按钮已从工具条移除，绑定容错即可 */
  $('btn-speak').onclick = speak;
  $('btn-speak-a').onclick = speakAnalysis;

  /* [NEW] 错题本全部收起 / 展开（默认收起：存储空 = 全收起） */
  try{
    const _wa = $('wfold-all'), _wo = $('wfold-open');
    if(_wa) _wa.onclick = ()=>{
      wrongFoldClear();
      renderWrong(); toast('已全部收起');
    };
    if(_wo) _wo.onclick = ()=>{
      wrongFoldOpenAll();
      renderWrong(); toast('已全部展开');
    };
  }catch(e){}
  /* [NEW] 笔记分组全部收起 / 展开（默认收起） */
  try{
    const _na = $('nfold-all'), _no = $('nfold-open');
    if(_na) _na.onclick = ()=>{
      noteFoldClear();
      renderMine(); toast('笔记已全部收起');
    };
    if(_no) _no.onclick = ()=>{
      noteFoldOpenAll();
      renderMine(); toast('笔记已全部展开');
    };
  }catch(e){}
  $('wrong-seg').querySelectorAll('button').forEach(b=>{
    b.onclick = ()=>{ S.wrongFilter = b.dataset.f; renderWrong(); };
  });
  $('sw-auto').onclick = ()=>{ S.settings.autoRemove = !S.settings.autoRemove; save(); renderWrong(); };
  $('sw-hide').onclick = ()=>{ S.settings.hideWrong = !S.settings.hideWrong; save(); renderWrong(); };
  $('sw-cross').onclick = ()=>{ S.settings.crossWrong = !S.settings.crossWrong; save(); renderWrong(); };

  $('btn-start-exam').onclick = startExam;
  // 易考通风格：点"成绩单"跳到历史；点本地模拟考试卡片展开/收起配置
  if($('ec-grade-btn')) $('ec-grade-btn').onclick = ()=>{ showView('mine'); setTimeout(()=>{ const h=$('hist-list'); if(h) h.scrollIntoView({behavior:'smooth'}); },120); };
  ['exam-card-pred','exam-card-local'].forEach(id=>{
    const c=$(id); if(!c) return;
    c.style.cursor='pointer';
  });
  if($('exam-card-local')) $('exam-card-local').onclick = (e)=>{
    if(e.target.id==='btn-start-exam') return;
    const p=$('exam-config-panel'); if(p) p.classList.toggle('hide');
  };
  $('exam-prev').onclick = ()=>{ if(S.exam && S.exam.index>0){ S.exam.index--; renderExam(); window.scrollTo(0,0); } };
    $('exam-next').onclick = examNext;
  $('exam-card-btn').onclick = openAnswerCard;
  $('exam-finish').onclick = ()=>{
    const e = S.exam; if(!e) return;
    closeMasks();
    const blank = e.items.filter(it=>!e.answers[examKey(it)]).length;
    if(blank){
      sheet('还有 '+blank+' 题没答',(card, mask)=>{
        const p = document.createElement('div');
        p.style.cssText='font-size:13.5px;color:var(--text2);margin-bottom:16px';
        p.textContent = '未作答的题会按 0 分算。确定现在交卷？';
        const row = document.createElement('div');
        row.className = 'pfoot';
        const no = document.createElement('button');
        no.className='btn btn-default'; no.textContent='继续答题';
        no.onclick=()=>mask.remove();
        const yes = document.createElement('button');
        yes.className='btn btn-primary'; yes.textContent='交卷';
        yes.onclick=()=>{ mask.remove(); finishExam(false); };
        row.appendChild(no); row.appendChild(yes);
        card.appendChild(p); card.appendChild(row);
      });
    }else finishExam(false);
  };
  $('exam-review').onclick = reviewExam;
  $('exam-again').onclick = ()=>{
    S.exam = null;
    $('exam-result').classList.add('hide');
    $('exam-setup').classList.remove('hide');
    updateExamTip();
  };
  $('exam-back').onclick = ()=>{ S.exam = null; showView('home'); };

  $('sw-autonext').onclick = ()=>{ S.settings.autoNext = !S.settings.autoNext; save(); renderMine(); };
  $('sw-shuffleopt').onclick = ()=>{ S.settings.shuffleOpt = !S.settings.shuffleOpt; save(); renderMine(); };
  $('sw-autotts').onclick = ()=>{
    S.settings.autoTts = !S.settings.autoTts;
    if(S.settings.autoTts && !ttsSupported()) toast('这台设备没有可用的 TTS 引擎');
    save(); renderMine();
  };
  $('fs-row').querySelectorAll('button').forEach(b=>{
    b.onclick = ()=>{ S.settings.fs = +b.dataset.fs; applySettings(); save(); renderMine(); };
  });
  $('rate-row').querySelectorAll('button').forEach(b=>{
    b.onclick = ()=>{
      S.settings.rate = +b.dataset.rate;
      save(); renderMine();
      if(ttsMode){ stopSpeak(); renderPractice(); }   // 改语速时停掉正在念的
      toast('语速 '+(+b.dataset.rate).toFixed(1)+'×');
    };
  });
  /* [清理] voice-row 语音切换已下线，绑定一并删除 */
$('m-ai-chat').onclick = openAIChat;
try{ var _mac=document.getElementById('m-ai-cfg'); if(_mac) _mac.onclick = aiConfigSheet; }catch(_){}
  /* [FIX] m-autobak 交给 autobak.js 的完整面板，不再被这里抢掉 */
  $('m-export').onclick = exportData;
  $('m-import').onclick = importData;
  $('m-clear').onclick = clearData;

  // 键盘快捷键（电脑上也顺手）
  document.addEventListener('keydown', e=>{
    const tag = (e.target.tagName||'').toLowerCase();
    if(tag==='input' || tag==='textarea') return;
    const k = e.key.toLowerCase();
    const inPrac = $('view-practice').classList.contains('active');
    const inExam = $('view-exam').classList.contains('active') && S.exam && S.exam.running;

    if(inPrac){
      if(['a','b','c','d','1','2','3','4'].includes(k)){
        const idx = ['a','b','c','d'].includes(k) ? ['a','b','c','d'].indexOf(k) : (+k-1);
        const opts = [...document.querySelectorAll('#prac-options .option')];
        const letter = ARR[idx];
        const target = opts.find(o=>o.querySelector('.letter')?.textContent===letter);
        if(target && target.onclick){ e.preventDefault(); target.onclick(); }
      }else if(k==='arrowright'){ e.preventDefault(); nextQuestion(); }
      else if(k==='arrowleft'){ e.preventDefault(); prevQuestion(); }
      else if(k===' '){ e.preventDefault(); nextQuestion(); }
      else if(k==='enter'){ e.preventDefault(); openAnalysis(); }
      else if(k==='r'){ e.preventDefault(); speak(); }
      else if(k==='t'){ e.preventDefault(); speakAnalysis(); }
    }
    if(inExam){
      if(['a','b','c','d','1','2','3','4'].includes(k)){
        const idx = ['a','b','c','d'].includes(k) ? ['a','b','c','d'].indexOf(k) : (+k-1);
        const opts = [...document.querySelectorAll('#exam-options .option')];
        if(opts[idx] && opts[idx].onclick){ e.preventDefault(); opts[idx].click(); }
      }else if(k==='arrowright'){ e.preventDefault(); $('exam-next').click(); }
      else if(k==='arrowleft'){ e.preventDefault(); $('exam-prev').click(); }
    }
  });

  // 左右滑动切题
  let touchX = 0, touchY = 0, touchT = 0;
  const pracView = $('view-practice');
  pracView.addEventListener('touchstart', e=>{
    const t = e.changedTouches[0];
    touchX = t.clientX; touchY = t.clientY; touchT = Date.now();
  }, {passive:true});
  pracView.addEventListener('touchend', e=>{
    const t = e.changedTouches[0];
    const dx = t.clientX - touchX, dy = t.clientY - touchY;
    if(Date.now()-touchT > 600) return;      // 长按不算
    if(Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx)*0.8) return;  // 不够横
    const p = S.practice; if(!p) return;
    if(dx < 0) nextQuestion(true);             // 左滑下一题（免答题）
    else prevQuestion();                       // 右滑上一题
  }, {passive:true});

  // 考试页滑动：滑图区=跳过整道题(整组10小题)；滑答题区=组内切小题(划10次算切一题)
  const examDoing = $('exam-doing');
  if(examDoing){
    let ex0 = 0, ey0 = 0, et0 = 0, onFig = false;
    examDoing.addEventListener('touchstart', e=>{
      const t = e.changedTouches[0];
      ex0 = t.clientX; ey0 = t.clientY; et0 = Date.now();
      const fig = $('exam-fig');
      onFig = !!(fig && (e.target === fig || fig.contains(e.target)));
    }, {passive:true});
    examDoing.addEventListener('touchend', e=>{
      const t = e.changedTouches[0];
      const dx = t.clientX - ex0, dy = t.clientY - ey0;
      if(Date.now()-et0 > 600) return;
      if(Math.abs(dx) < 55 || Math.abs(dy) > Math.abs(dx)*0.9) return;
      const ex = S.exam; if(!ex || !ex.running) return;
      const dir = dx < 0 ? 1 : -1;
      if(onFig){
        // 跳过整道题（到相邻题位首小题）
        const cur = ex.items[ex.index]; if(!cur) return;
        const cu = cur.u || 0; let target = -1;
        if(dir > 0){ for(let i=ex.index+1;i<ex.items.length;i++){ if((ex.items[i].u||0)>cu){ target=i; break; } } }
        else { for(let i=ex.index-1;i>=0;i--){ if((ex.items[i].u||0)<cu){ let tu=ex.items[i].u||0; let j=i; while(j>0 && (ex.items[j-1].u||0)===tu) j--; target=j; break; } } }
        if(target>=0){ ex.index = target; renderExam(); window.scrollTo(0,0); }
      } else {
        if(dir > 0){ if(ex.index < ex.items.length-1) ex.index++; else return; }
        else { if(ex.index > 0) ex.index--; else return; }
        renderExam(); window.scrollTo(0,0);
      }
    }, {passive:true});
  }

  // 图片放大已迁移到独立补丁 patch.js（本段旧实现与新查看器冲突，移除）
}

function openSubjectSheet(){
  sheet('选择科目',(card, mask)=>{
    META.subjects.forEach(m=>{
      const u = userOf(m.key);
      const done = Object.keys(u.answers).length;
      const b = document.createElement('button');
      b.className = 'subj-row';
      if(m.key===S.subj) b.classList.add('on');
      b.innerHTML = '<span>'+esc(m.name)+'<span class="sub">'+m.count+' 题</span></span>'+
        '<span class="ar">'+done+' / '+m.count+' ›</span>';
      b.onclick = ()=>{ mask.remove(); switchSubject(m.key); };
      card.appendChild(b);
    });
  });
}

/* ================= 对外接口（扩展层用，不影响原有逻辑） ================= */
window.__APP = {
  S, ARR, $, esc, rich, plain, pct, shuffle, toast, sheet, showView,
  /* [BAK2] 备份自动恢复所需 */
  applyBackup, backupStats, backupSummary, applySettings, renderMine, renderHome, renderHistory,
  subjMeta, subjName, userOf, loadSubject, book, getQ, save, fmtTime,
  examKey, renderExam, startExam, finishExam, renderPractice, openPractice, examScoreOf, examPerScore,
  loadCatalog, catalogOf, mergedCatalog, customChapOf, addCustomChapter, delCustomChapter, normCustomChap,
  noteText, noteAt, noteImgs, noteSet, noteShrink, noteBytes, noteTimeText, noteThumbStrip, openLightbox, openNote, openNoteSketch,
  META, todayStart, dayKey, logDay, streakDays,
  histWrongIds, retryHistWrong, delHist, clearAllHistory,
  analysisShown, openAnalysis,
  ttsSupported, ttsSay, stopSpeak, hasNativeTTS,
  /* 笔记导出（分科 / EPUB） */
  openNoteExportSheetChoice, openNoteExportCurrent, noteCollectKeys, noteSubjectList, noteExportEpub, expSaveBinary
};

/* ================= 启动 ================= */
function boot(){
  loadStore();
  try{ syncLastBySubj(); }catch(_){}   /* 旧存档补一次分科目表 */
  applySettings();
  bindAll();
  bindChips();
  userOf(S.subj);
  loadCatalog().then(()=>loadSubject(S.subj)).then(()=>{
    showView('home');
    /* [FIX] 不再开机自动弹"继续上次考试"：只留首页的「继续上次」卡片，用户自己点。
       以前这里一进 App 就弹 resume 框，看起来像"直接跳走了"。 */
    try{ renderHome(); }catch(_){}
  }).catch(e=>{
    toast(e.message);
    showView('home');
  });

  // 考试续存心跳：每3秒落一次，切后台/关闭时立刻落
  try{
    setInterval(()=>{ if(document.hidden) return; const ex=S.exam, xt=S.xt&&S.xt.real; if((ex&&ex.running)||(xt&&xt.running)){ saveExamState(); if(typeof saveRealState==='function') saveRealState(); } }, 3000);
    document.addEventListener('visibilitychange', ()=>{
      if(document.hidden){ saveExamState(); if(typeof saveRealState === 'function') saveRealState(); }
    });
    window.addEventListener('pagehide', ()=>{
      saveExamState(); if(typeof saveRealState === 'function') saveRealState();
    });
  }catch(err){ console.warn('resume timer fail', err); }
  // 全局刷新统计
  window.addEventListener('pageshow', ()=>{ if(S.practice) renderPractice(); });
  // 系统 TTS：语音列表常常异步就绪
  if(ttsSupported()){
    try{
      window.speechSynthesis.onvoiceschanged = ()=>{ ttsVoice = null; pickZhVoice(); };
      pickZhVoice();
    }catch(e){}
  }
}

if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
else boot();


/* ===== 倒计时点击绑定 ===== */
// 用捕获阶段监听：先于卡片自身的 onclick(展开配置面板) 拿到事件
document.addEventListener('click', function(ev){
  const row = $('ec-days-row');
  if(!row) return;
  const t = ev.target;
  if(t===row || (t.closest && t.closest('.ec-days'))){
    ev.stopPropagation();   // 阻止冒泡到 .exam-card-local，避免同时展开配置面板
    ev.preventDefault();
    openExamDaySetting();
  }
}, true);   // true = 捕获阶段

})();


/* ================= 长按 AI 按钮 → 模型设置（修复：长按不再弹系统复制菜单） ================= */
(function(){
  var holdTimer = null, fired = false, sx = 0, sy = 0;

  function openCfg(){
    if(fired) return;
    fired = true;
    clearTimeout(holdTimer);
    try{ if(navigator.vibrate) navigator.vibrate(18); }catch(e){}
    try{ aiConfigSheet(); }catch(e){ try{ toast('打不开设置：'+e.message); }catch(e2){} }
    setTimeout(function(){ fired = false; }, 900);
  }

  function bind(){
    var b = document.getElementById('btn-ai');
    if(!b || b.__aiCfgBound2) return;
    b.__aiCfgBound2 = true;

    // ① 上下文菜单（部分 WebView 长按直接给菜单）
    b.addEventListener('contextmenu', function(e){ e.preventDefault(); e.stopPropagation(); openCfg(); }, false);

    // ② 触摸：按下计时 600ms，手指移动超 12px 取消
    b.addEventListener('touchstart', function(e){
      fired = false;
      var t0 = e.touches && e.touches[0];
      sx = t0 ? t0.clientX : 0; sy = t0 ? t0.clientY : 0;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(openCfg, 600);
    }, {passive:true});

    b.addEventListener('touchmove', function(e){
      var t0 = e.touches && e.touches[0];
      if(!t0) return;
      if(Math.abs(t0.clientX - sx) > 12 || Math.abs(t0.clientY - sy) > 12){
        clearTimeout(holdTimer);
      }
    }, {passive:true});

    b.addEventListener('touchend', function(e){
      clearTimeout(holdTimer);
      if(fired){ e.preventDefault && e.preventDefault(); }
    });
    b.addEventListener('touchcancel', function(){ clearTimeout(holdTimer); });

    // ③ 鼠标长按（模拟器/电脑）
    b.addEventListener('mousedown', function(){ clearTimeout(holdTimer); holdTimer = setTimeout(openCfg, 600); });
    b.addEventListener('mouseup', function(){ clearTimeout(holdTimer); });
    b.addEventListener('mouseleave', function(){ clearTimeout(holdTimer); });
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
  /* [FIX] 1.5s 轮询改为 DOMContentLoaded 后延时一次 + 低频 5s，减少卡顿 */
  setTimeout(bind, 400);
  /* [ECO] 移除 5 秒空转轮询：按钮是静态 DOM，绑定一次即可 */
})();
