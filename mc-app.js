'use strict';

const skills = ['observe','upright','reverse','transfer'];
const route = ['m','w','c','s','p'].flatMap(suit =>
 Array.from({length:suit==='m'?22:14},(_,i)=>suit+String(i+(suit==='m'?0:1)).padStart(2,'0')));
const sequence = ['guide',...route,'pair','triple'];
const firstOpen = completed => sequence.find(id=>!completed.includes(id)) ?? null;
function startCard(id, completed, lesson){
 if(id!==firstOpen(completed)||lesson.id!==id)throw Error('请先学完当前内容');
 return {id,page:0,skill:0,attempt:0,choice:null,submitted:false,passed:[]};
}
function currentQuestion(state,lesson){
 const original=lesson.questions[skills[state.skill]]?.[state.attempt];
 if(!original)return null;
 const shift=(state.round??0)%original.choices.length;
 if(!shift)return original;
 return {...original,answer:(original.answer-shift+original.choices.length)%original.choices.length,choices:[...original.choices.slice(shift),...original.choices.slice(0,shift)]};
}
function transition(state,lesson,event){
 if(state.id!==lesson.id)throw Error('当前课程和进度不一致');
 const q=currentQuestion(state,lesson);
 switch(event.type){
 case 'read':
  if(state.page>=3)throw Error('请先提交本题');
  return {...state,page:state.page+1};
 case 'relearn':
  if(state.page!==5)throw Error('请先完成当前题');
  return {...state,page:3,attempt:0,round:(state.round??0)+1,submitted:false,choice:null};
 case 'select':
  if(state.page!==3||state.submitted||!q||!Number.isInteger(event.choice)||event.choice<0||event.choice>=q.choices.length)throw Error('无法选择');
  return {...state,choice:event.choice};
 case 'submit':
  if(state.page!==3||state.submitted||state.choice===null||!q)throw Error('请先选一个答案');
  return {...state,submitted:true};
 case 'continue':
  if(state.page!==3||!state.submitted||!q)throw Error('请先提交');
  if(state.choice!==q.answer){
   if(!lesson.questions[skills[state.skill]][state.attempt+1])return {...state,page:5};
   return {...state,attempt:state.attempt+1,submitted:false,choice:null};
  }
  return {...state,page:state.skill===skills.length-1?4:3,passed:[...state.passed,skills[state.skill]],skill:state.skill+1,round:0,attempt:0,choice:null,submitted:false};
 default:throw Error('未知操作');
 }
}
function resumeAfterNewQuestions(state,lesson){
 if(state.page!==5||!lesson.questions[skills[state.skill]]?.[state.attempt+1])return state;
 return {...state,page:3,attempt:state.attempt+1,submitted:false,choice:null};
}
function canGraduate(state){
 return state.page===4&&skills.every((skill,index)=>state.passed[index]===skill);
}


const day=86400000;
const shanghaiDay=(time,offset)=>Math.floor((time+8*3600000)/day)*day-8*3600000+offset*day;
const emptySession=()=>({completed:[],active:null,history:{},reviews:{},review:null});
function nextUnused(lesson,history,skill){
 return lesson.questions[skill].find(q=>!Object.hasOwn(history,q.id));
}
function dueReviews(session,lessons,now){
 return Object.keys(session.reviews).filter(id=>{
  const r=session.reviews[id];
  return r.due<=now&&session.completed.includes(id)&&r.round<2&&skills.some(skill=>nextUnused(lessons[id],session.history,skill));
 }).sort((a,b)=>session.reviews[a].due-session.reviews[b].due);
}
function applyEvent(previous,lessons,event,now=Date.now()){
 const s=structuredClone(previous);
 if(event.type==='open-review'){
  if(s.review||!dueReviews(s,lessons,now).includes(event.id))throw Error('本轮复习未到期');
  const lesson=lessons[event.id],plan=s.reviews[event.id];
  const skill=[...new Set([...(plan.weak||[]),'transfer','reverse','upright','observe'])].find(k=>nextUnused(lesson,s.history,k));
  const q=nextUnused(lesson,s.history,skill);
  s.review={id:event.id,skill,qid:q.id,choice:null,submitted:false};
  return s;
 }
 if(s.review){
  const r=s.review,q=lessons[r.id].questions[r.skill].find(q=>q.id===r.qid);
  if(event.type==='select'&&!r.submitted&&Number.isInteger(event.choice)&&event.choice>=0&&event.choice<3)r.choice=event.choice;
  else if(event.type==='submit'&&!r.submitted&&r.choice!==null){r.submitted=true;s.history[q.id]={id:r.id,skill:r.skill,choice:r.choice,ok:q.answer===r.choice,at:now};}
  else if(event.type==='continue'&&r.submitted){
   const plan=s.reviews[r.id];
   if(q.answer===r.choice){plan.round++;plan.due=plan.round===1?Math.max(shanghaiDay(plan.completedAt,7),shanghaiDay(now,1)):now;plan.weak=plan.weak.filter(x=>x!==r.skill);s.review=null;}
   else{
    plan.weak=[r.skill,...plan.weak.filter(x=>x!==r.skill)];plan.due=shanghaiDay(now,1);
    const next=nextUnused(lessons[r.id],s.history,r.skill);
    s.review=next?{id:r.id,skill:r.skill,qid:next.id,choice:null,submitted:false}:null;
   }
  }else throw Error('请按当前复习题继续');
  return s;
 }
 const id=firstOpen(s.completed);
 if(!id)throw Error('课程已完成');
 const lesson=lessons[id],active=resumeAfterNewQuestions(s.active??startCard(id,s.completed,lesson),lesson);
 if(event.type==='graduate'){
  if(!canGraduate(active))throw Error('本课尚未通过');
  s.completed.push(id);s.active=null;
  if(/^[mwcsp]\d\d$/.test(id)){
   const weak=[...new Set(Object.values(s.history).filter(h=>h.id===id&&!h.ok).map(h=>h.skill))];
   s.reviews[id]={completedAt:now,round:0,due:shanghaiDay(now,1),weak};
  }
  return s;
 }
 if(event.type==='submit'){
  const q=currentQuestion(active,lesson);
  const key=q&&(active.round?q.id+'@'+active.round:q.id);
  if(key&&Object.hasOwn(s.history,key))throw Error('本题已经提交');
  s.active=transition(active,lesson,event);
  s.history[key]={id,qid:q.id,round:active.round??0,skill:skills[active.skill],choice:active.choice,ok:active.choice===q.answer,at:now};
 }else s.active=transition(active,lesson,event);
 return s;
}



function publicView(s,lessons,now=Date.now()){
 const id=s.review?.id??firstOpen(s.completed);
 const lesson=id?lessons[id]:null;
 const active=s.review?null:(s.active?resumeAfterNewQuestions(s.active,lesson):lesson?startCard(id,s.completed,lesson):null);
 const review=s.review;
 const page=review?3:active?.page;
 const fullQuestion=review?lesson.questions[review.skill].find(q=>q.id===review.qid):active&&page===3?currentQuestion(active,lesson):null;
 const submitted=review?.submitted??active?.submitted??false;
 const choice=review?.choice??active?.choice??null;
 const q=fullQuestion?{id:fullQuestion.id,orientation:fullQuestion.orientation??null,prompt:fullQuestion.prompt,choices:fullQuestion.choices.map(c=>submitted?c:{text:c.text}),...(submitted?{answer:fullQuestion.answer}:{})}:null;
 const material=lesson?Object.fromEntries(Object.entries(lesson).filter(([key])=>key!=='questions')):null;
 const hasFresh=review?lesson.questions[review.skill].some(item=>!Object.hasOwn(s.history,item.id)):!!lesson?.questions[skills[active?.skill]]?.[active.attempt+1];
 return {id,material,page,hasFresh,skill:review?.skill??skills[active?.skill],choice,submitted,q,review:!!review,learned:s.completed.filter(x=>/^[mwcsp]\d\d$/.test(x)).length,completed:s.completed.length,due:dueReviews(s,lessons,now).map(id=>({id,name:lessons[id].title})),held:page===5};
}

const frame = document.querySelector('#mc');
const startup = document.querySelector('#startup');
const cssSources = /url\(['"](\/[^'"]+)['"]\)/g;
const bundledStyles = mcContent.css.replace(cssSources, (_, path) => `url("${mcContent.media[path]}")`);
const frameRoutes = new Set(['/', '/course', '/notes', '/me', '/?view=library', '/?view=practice']);
const referenceHosts = new Set([
  'chatgpt.com', 'en.wikisource.org', 'github.com', 'labyrinthos.co', 'sacred-texts.com',
  'unesacra.com', 'www.gutenberg.org', 'www.learntarot.com', 'www.llewellyn.com', 'www.metmuseum.org',
]);
let generation, currentDraw, drawHistory;
let offlineMessage = '正在准备离线内容…';
let backupURL;
let restored = false;
let updateReady = false;
let reloadForUpdate = false;

window.mcAsset = path => mcContent.media[path.split('?')[0]] ?? '';
window.mcContentData = () => structuredClone(mcContent.content);

window.mcReadRecord = async () => {
  const { state, stateRevision } = await mcStorage.read();
  return { state, stateRevision };
};

window.mcWriteRecord = async (state, expectedRevision) => {
  if (!mcStorage.recordState(state)) throw new Error('无法识别这份记录。');
  const next = await mcStorage.change(generation, data => {
    if (expectedRevision !== data.stateRevision) throw new Error('另一窗口已保存新记录。请先复制尚未保存的文字，再重新打开。');
    data.state = structuredClone(state);
    data.stateRevision += 1;
  });
  return next.stateRevision;
};

const courseData = data => ({ revision: data.revision, view: publicView(data.session, mcContent.lessons) });
window.mcReadCourse = async () => courseData(await mcStorage.read());
window.mcCourseEvent = async (revision, event) => {
  const data = await mcStorage.change(generation, draft => {
    if (revision !== draft.revision) throw new Error('学习进度已在另一窗口更新。');
    draft.session = applyEvent(draft.session, mcContent.lessons, event);
    draft.revision += 1;
  });
  return courseData(data);
};

window.mcReadDraw = () => structuredClone(currentDraw);
window.mcDrawHistory = () => structuredClone(drawHistory);
window.mcSaveDraw = async draw => {
  const nextDraw = structuredClone(draw);
  if (!mcStorage.validDraw(nextDraw)) throw new Error('无法保存这局抽牌。');
  currentDraw = nextDraw;
  const data = await mcStorage.change(generation, draft => {
    draft.currentDraw = nextDraw;
    if (nextDraw.phase === 'reveal' && nextDraw.savedId) draft.draws[nextDraw.savedId] = nextDraw;
  });
  drawHistory = data.draws;
};

window.mcMakeBackup = async () => {
  const text = await mcStorage.backup();
  if (backupURL) URL.revokeObjectURL(backupURL);
  backupURL = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  return backupURL;
};

window.mcValidateBackup = async file => {
  let parsed;
  try { parsed = JSON.parse(await file.text()); }
  catch (_) { throw new Error('无法读取这个 JSON 备份文件。'); }
  return mcStorage.unwrap(parsed);
};

function useData(data) {
  generation = data.generation;
  currentDraw = data.currentDraw;
  drawHistory = data.draws;
}

window.mcRestore = async backup => {
  publicView(backup.session, mcContent.lessons);
  useData(await mcStorage.restore(backup));
  restored = true;
  window.mcOpen('/me');
};

window.mcTakeRestoreNotice = () => {
  const changed = restored;
  restored = false;
  return changed;
};

window.mcCopy = text => navigator.clipboard.writeText(text);

function openReference(href) {
  let url;
  try { url = new URL(href); } catch (_) { return; }
  if (url.protocol === 'https:' && referenceHosts.has(url.hostname) && !url.username && !url.password && !url.port) {
    window.open(url.href, '_blank', 'noopener,noreferrer');
  }
}

function initializeFrame() {
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || link.hasAttribute('download')) return;
    event.preventDefault();
    const href = link.getAttribute('href');
    if (href.startsWith('/')) parent.mcOpen(href);
    else parent.mcOpenReference(href);
  });
}

window.mcOpenReference = openReference;
window.mcOfflineMessage = () => offlineMessage;
window.mcUpdateReady = () => updateReady;
window.mcApplyUpdate = async () => {
  await mcStorage.read();
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.waiting) return;
  reloadForUpdate = true;
  registration.waiting.postMessage('apply-maison-cerise-update');
};
window.mcOpen = route => {
  if (!frameRoutes.has(route)) return;
  const studying = route === '/course';
  const rules = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; base-uri \'none\'; form-action \'none\'">';
  const init = `window.__mcRoute=${JSON.stringify(route)};(${initializeFrame.toString()})();\n`;
  const doc = (studying ? mcContent.course : mcContent.index).replace('<head>', () => `<head>${rules}<style>${bundledStyles}\n[hidden]{display:none!important}</style>`);
  frame.srcdoc = doc.replace('%%SCRIPTS%%', () => `<script>${init}${studying ? mcContent.study : mcContent.app}</script>`);
};
window.mcReloadCourse = () => window.mcOpen('/course');

function updateOfflineMessage(text, canUpdate = false) {
  offlineMessage = text;
  updateReady = canUpdate;
  const label = frame.contentDocument?.querySelector('[data-offline-status]');
  if (label) label.textContent = text;
  const button = frame.contentDocument?.querySelector('[data-action="apply-update"]');
  if (button) button.hidden = !canUpdate;
}

async function prepareOffline() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    updateOfflineMessage('通过 HTTPS 打开后才可准备离线内容。');
    return;
  }
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    function showStatus() {
      if (registration.waiting) updateOfflineMessage('新版已准备好。', true);
      else if (navigator.serviceWorker.controller) updateOfflineMessage('离线内容已就绪');
      else if (!registration.installing && !registration.active) updateOfflineMessage('离线内容下载失败。请联网后重新打开。');
    }
    function watchInstall() {
      registration.installing?.addEventListener('statechange', showStatus);
      showStatus();
    }
    registration.addEventListener('updatefound', watchInstall);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadForUpdate) location.reload();
      else showStatus();
    });
    watchInstall();
  } catch (_) {
    updateOfflineMessage(navigator.serviceWorker.controller ? '离线内容已就绪' : '离线内容下载失败。请联网后重新打开。');
  }
}

(async () => {
  try {
    useData(await mcStorage.initialize());
    frame.hidden = false;
    startup.hidden = true;
    window.mcOpen('/');
    void prepareOffline();
  } catch (_) {
    startup.textContent = '暂时无法读取本机记录。请重新打开 Maison Cerise 后再试。';
  }
})();
