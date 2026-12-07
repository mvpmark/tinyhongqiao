import { STORAGE, blank, decode, minutes, tick, start, action, note, left, display, flight } from './timer.mjs';
const $ = id => document.getElementById(id);
const isReduced = matchMedia('(prefers-reduced-motion: reduce)');
let state = blank(), unavailable = false, currentPhase = '', drawnCard = '', raf = 0;
try { state = decode(localStorage.getItem(STORAGE) || 'null'); } catch { unavailable = true; }
$('focus-min').value = state.focus; $('rest-min').value = state.rest;
const path = $('route'), length = path.getTotalLength(), sky = $('plane'), trail = $('trail');
function load() {
  if (unavailable) return state;
  try { return decode(localStorage.getItem(STORAGE) || 'null'); } catch { unavailable = true; return state; }
}
function commit(next) {
  state = next;
  if (!unavailable) try { localStorage.setItem(STORAGE,JSON.stringify(next)); } catch { unavailable=true; }
  $('storage-warning').hidden = !unavailable;
}
function update(fn) {
  const s = load();
  const changed = fn(s);
  if (changed !== s) commit(changed); else state = s;
  render();
}
function setText(el,text) { if(el.textContent!==text) el.textContent=text; }
function renderStats(now) {
  const s=state.session, kind=s?.phase ?? 'setup';
  const label = flight(s,now).label;
  const stageText={ setup:'准备起飞',focus:label,paused:'专注已暂停',rest:'已落地 · 休息中',done:'本段航程已完成' };
  setText($('phase'),stageText[kind]);
  if(!s) setText($('time'),display((minutes($('focus-min').value,'focus') ?? state.focus)*60000));
  else setText($('time'),display(left(s,now)));
  $('flight-task').hidden=!s;
  if(s) setText($('flight-task'),s.task);
  document.querySelector('.flight').dataset.phase=kind;
}
const modes={
 focus:['专注中','把注意力留给手头的事。','飞机会按时间推进，不用盯着画面。','暂停专注'],
 paused:['已暂停','暂停一下，不丢进度。','可以从当前位置继续，也可以结束本次。','继续专注'],
 rest:['已落地','休息一下。','离开屏幕一会儿，也可以留一句下次接着做的事。','结束休息'],
 done:['航程记录','这趟飞完了。','下一趟可以沿用同一个任务，接着做没做完的事。','开始下一趟'],
};
function render() {
  const now=Date.now(), s=state.session, c=state.card, kind=s?.phase ?? 'setup';
  $('storage-warning').hidden=!unavailable;
  if(kind!==currentPhase){
    const managedFocus=['operate','abort','abort-confirm','abort-back'].includes(document.activeElement?.id);
    $('setup').hidden=!!s; $('flight-actions').hidden=!s;
    $('confirm-end').hidden=true;
    $('abort').hidden=!['focus','paused'].includes(kind);
    if(s){
      const [a,b,c,d]=modes[kind];
      $('flight-kicker').textContent=a;$('action-title').textContent=b;
      $('action-description').textContent=c;$('operate').textContent=d;
    }
    if(managedFocus)(s?$('operate'):$('task')).focus({preventScroll:true});
    $('saved').textContent='';currentPhase=kind;
  }
  const canNote=!!c&&s?.id===c.id&&['rest','done'].includes(kind);
  $('card').hidden=!c; $('next-form').hidden=!canNote;
  $('continue').hidden=!c||!['setup','done'].includes(kind);
  if(c){
    setText($('card-title'),c.task);
    setText($('card-time'),new Date(c.landedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}));
    $('card-note').hidden=!c.note;
    setText($('card-note'),c.note?'下一步：'+c.note:'');
    if(drawnCard!==c.id||document.activeElement!==$('next-step')) $('next-step').value=c.note;
    drawnCard=c.id;
  }
  renderStats(now);draw(now);
}
let drawnU = -1, drawnStage = '';
function draw(now) {
  const f=flight(state.session,now);
  const u=isReduced.matches?Math.round(f.u*25)/25:f.u;
  if(Math.abs(u-drawnU)>.00006){
    drawnU=u;
    const pos=path.getPointAtLength(u*length), next=path.getPointAtLength(Math.min(length,u*length+1.5)), prev=path.getPointAtLength(Math.max(0,u*length-1.5));
    const angle=Math.atan2(next.y-prev.y,next.x-prev.x)*180/Math.PI;
    sky.setAttribute('transform','translate('+pos.x+' '+pos.y+') rotate('+angle+')');
    trail.setAttribute('stroke-dasharray',u+' 1');
  }
  if(drawnStage!==f.key){
    drawnStage=f.key;
    ['start','cruise','end'].forEach((n,i)=>{
      const on=i===0?['idle','takeoff'].includes(f.key):i===1?f.key==='cruise':['landing','arrived'].includes(f.key);
      const el=$('stage-'+n);el.classList.toggle('current',on);
      if(on)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
    });
  }
}
function loop() {
  raf=0;
  if(document.hidden||isReduced.matches||state.session?.phase!=='focus')return;
  draw(Date.now()); raf=requestAnimationFrame(loop);
}
function wakeLoop(){ if(!raf&&!document.hidden&&!isReduced.matches&&state.session?.phase==='focus')raf=requestAnimationFrame(loop); }
function check(){
  const now=Date.now();
  if(state.session&&['focus','rest'].includes(state.session.phase)&&now>=state.session.deadline)update(s=>tick(s,now));
  else {renderStats(now); if(isReduced.matches)draw(now);}
  wakeLoop();
}
$('setup').addEventListener('submit',e=>{
  e.preventDefault();
  const task=$('task').value, focus=minutes($('focus-min').value,'focus'),rest=minutes($('rest-min').value,'rest');
  $('setup-error').hidden=!!(task.trim()&&focus&&rest);
  if(!$('setup-error').hidden)return;
  const now=Date.now();
  update(s=>start(tick(s,now),{id:globalThis.crypto?.randomUUID?.()??now.toString(36)+'-'+Math.random().toString(36).slice(2),task,focus,rest,now}));
  if(state.session?.phase==='focus') $('operate').focus({preventScroll:true});
  wakeLoop();
});
$('focus-min').addEventListener('input',()=>renderStats(Date.now()));
$('operate').addEventListener('click',()=>{
  const type={focus:'pause',paused:'resume',rest:'skip',done:'new'}[state.session?.phase];
  if(type)update(s=>action(s,type,Date.now()));
  wakeLoop();
});
$('abort').addEventListener('click',()=>{$('confirm-end').hidden=false;$('abort-back').focus();});
$('abort-confirm').addEventListener('click',()=>update(s=>action(s,'cancel',Date.now())));
$('abort-back').addEventListener('click',()=>{$('confirm-end').hidden=true;$('abort').focus();});
$('next-form').addEventListener('submit',e=>{
  e.preventDefault();
  const id=state.card?.id,value=$('next-step').value;if(!id)return;
  update(s=>note(s,id,value));
  $('saved').textContent=state.card?.id===id?'已保存':'航程已在另一标签页更新';
});
$('continue').addEventListener('click',()=>{
  const card=state.card;if(!card)return;
  update(s=>action(s,'new',Date.now()));if(state.session)return;
  $('task').value=card.task;$('task').focus();
});
addEventListener('storage',e=>{if(e.key===STORAGE||e.key===null){update(s=>tick(s,Date.now()));wakeLoop();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){update(s=>tick(s,Date.now()));wakeLoop();}});
addEventListener('pageshow',()=>{update(s=>tick(s,Date.now()));wakeLoop();});
isReduced.addEventListener('change',()=>{draw(Date.now());wakeLoop();});
setInterval(check,200);
update(s=>tick(s,Date.now()));wakeLoop();
