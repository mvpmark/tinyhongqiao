import { STORAGE, blank, decode, minutes, tick, start, action, note, left, display, validFlight, choose, elapsed, replayFrame } from './timer.mjs';
const $=id=>document.getElementById(id);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let state=blank(), unavailable=false, currentPhase='', drawnCard='', confirmation=null, chosen=null;
let board=null, drawVersion=0, drawing=false, replay=null, replayId='', failedReplay='', pending='', scene, mode;
let lastFrame=NaN, lastDraw=0, sourceModule;
const setText=(el,s)=>{if(el.textContent!==s)el.textContent=s;};
const clock=t=>[Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t)%60].map(n=>String(n).padStart(2,'0')).join(':');
const route=f=>f.fn+' · 上海虹桥 → '+f.city;
const times=f=>'计划 '+clock(f.start).slice(0,5)+' · 模拟离地 '+clock(f.lift);
const source=f=>'飞常准 '+f.date+' 历史快照';

function load(){
  if(unavailable)return state;
  try{return decode(localStorage.getItem(STORAGE)||'null');}
  catch{unavailable=true;return state;}
}
function commit(next){
  state=next;
  if(!unavailable)try{localStorage.setItem(STORAGE,JSON.stringify(next));}catch{unavailable=true;}
}
function update(fn){
  const s=load(), next=fn(s);
  if(next!==s)commit(next);else state=s;
  render();
}
state=load();
$('rest-min').value=state.rest;

const labels={parked:'停靠',push:'推出',start:'启动发动机',taxiOut:'滑行',hold:'等待放行',lineup:'对正跑道',roll:'起飞滑跑',climb:'已离地'};
const modes={
  focus:['专注中','飞机离地就休息。','跟着这班飞机的历史时钟走，不用盯着画面。','暂停专注'],
  paused:['已暂停','暂停一下，不丢进度。','可以从这一秒继续，也可以结束本次。','继续专注'],
  rest:['起飞完成','去休息一下。','也可以留一句下次接着做的事。','结束休息'],
  done:['航程记录','今天又往前走了一步。','可以换一班，或接着做同一件事。','开始下一趟']
};
function beginEnabled(){
  $('draw-flight').disabled=drawing;
  $('begin-flight').disabled=!(!drawing && chosen && replayId===chosen.id && replay);
}
function stats(now){
  const s=state.session, f=s?.flight ?? (!s?chosen:null), kind=s?.phase ?? 'setup';
  const point=s?.flight && replayId===s.flight.id ? replayFrame(replay.frames,elapsed(s,now)/1000) : null;
  const label={ setup:chosen?'待开始':'待抽航班', focus:point?(labels[replay.phases[point[1]]]||'专注中'):'专注中',
    paused:'专注已暂停',rest:s?.flight?'已离地 · 休息中':'已完成 · 休息中',done:'本段专注已完成' }[kind];
  setText($('phase'),label);
  setText($('time'),s?display(left(s,now)):chosen?display(chosen.seconds*1000):'--:--');
  $('flight-task').hidden=!s;
  if(s)setText($('flight-task'),s.task);
  $('flight-meta').hidden=!f;
  if(f){
    setText($('flight-route'),route(f));
    setText($('flight-window'),(s ? '沙盘 '+clock(f.start+Math.min(f.seconds,elapsed(s,now)/1000))+' · ' : '')+source(f));
  }
  document.querySelector('.flight').dataset.phase=kind;
}
function render(){
  const s=state.session,c=state.card,kind=s?.phase ?? 'setup',k=kind+'|'+(s?.id||'');
  $('storage-warning').hidden=!unavailable;
  if(k!==currentPhase){
    const managed=['operate','abort','abort-confirm','abort-back'].includes(document.activeElement?.id);
    $('setup').hidden=!!s;$('flight-actions').hidden=!s;
    $('confirm-end').hidden=true;confirmation=null;
    $('abort').hidden=!['focus','paused'].includes(kind);
    if(s){
      const [a,b,c,d]=modes[kind];
      setText($('flight-kicker'),a);setText($('action-title'),s.flight?b:(kind==='focus'?'上一版计时继续。':b));
      setText($('action-description'),s.flight||kind!=='focus'?c:'旧航程可继续计时；下一趟开始使用真实时刻表。');
      setText($('operate'),d);
    }
    if(managed)(s?$('operate'):$('task')).focus({preventScroll:true});
    setText($('saved'),'');currentPhase=k;
  }
  const canNote=!!c&&s?.id===c.id&&['rest','done'].includes(kind);
  $('card').hidden=!c;$('next-form').hidden=!canNote;$('continue').hidden=!c||!['setup','done'].includes(kind);
  if(c){
    setText($('card-title'),c.task);
    setText($('card-time'),(c.flight?c.flight.fn+' · ':'')+new Date(c.landedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}));
    $('card-note').hidden=!c.note;
    setText($('card-note'),c.note?'下一步：'+c.note:'');
    if(drawnCard!==c.id||document.activeElement!==$('next-step'))$('next-step').value=c.note;
    drawnCard=c.id;
  }
  const f=s?.flight??(!s?chosen:null);
  if(f && replayId!==f.id && failedReplay!==f.id && pending!==f.id)loadReplay(f).then(render).catch(()=>render());
  if(!f){
    $('idle-view').toggleAttribute('hidden',false);$('airport').hidden=true;$('airport-map').hidden=true;
    setText($('scene-status'),s?'上一版计时，不含机场回放':'抽一班，看看它从哪里出发');
  }
  beginEnabled();stats(Date.now());paint(performance.now(),true);
}
async function getJSON(p){
  const response=await fetch('/focus/replays/'+p,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('Replay unavailable');
  return response.json();
}
async function loadReplay(f){
  if(pending===f.id)return;
  pending=f.id; failedReplay='';
  try{
    const [data,mod]=await Promise.all([getJSON(f.id+'.json'), sourceModule ??= import('./scene.js').catch(err=>{sourceModule=null;throw err;})]);
    if(pending!==f.id)return;
    if(!Array.isArray(data.frames) || data.frames.length<2 || !data.model ||
      !data.frames.some(r=>r[0]===f.seconds&&data.phases[r[1]]==='climb'&&r[3]>0))throw new Error('Liftoff not in replay');
    if(!scene){
      try{scene=mod.makeScene($('airport'));mode='3d';}catch{scene=mod.makeMap($('airport-map'));mode='map';}
    }
    scene.setAircraft(data.model);replay=data;replayId=f.id;lastFrame=NaN;
  }catch(err){
    if(pending===f.id){failedReplay=f.id;throw err;}
  }finally{if(pending===f.id)pending='';}
}
function paint(ts,force=false){
  const s=state.session,f=s?.flight??(!s?chosen:null);
  if(!f||document.hidden)return;
  if(replayId!==f.id){
    $('idle-view').toggleAttribute('hidden',false);$('airport').hidden=true;$('airport-map').hidden=true;
    setText($('scene-status'),failedReplay===f.id?'机场回放暂不可用':'正在加载机场回放…');return;
  }
  $('idle-view').toggleAttribute('hidden',true);$('airport').hidden=mode!=='3d';$('airport-map').hidden=mode!=='map';
  const to=s?elapsed(s,Date.now())/1000:0, max=replay.frames.at(-1)[0];
  const at=Math.min(max,reduced.matches&&to<f.seconds?Math.floor(to/5)*5:to);
  if(!force&&(at===lastFrame||ts-lastDraw<(reduced.matches?180:65)))return;
  const frame=replayFrame(replay.frames,at);
  scene.draw(frame);lastFrame=at;lastDraw=ts;
  setText($('scene-status'),mode==='map'?'原站推演 · 俯视回放':'原站 3D 推演 · 跟机镜头');
}
function loop(ts){paint(ts);requestAnimationFrame(loop);}
requestAnimationFrame(loop);
addEventListener('resize',()=>paint(performance.now(),true));
function check(){
  if(document.hidden)return;
  const now=Date.now();
  if(state.session&&['focus','rest'].includes(state.session.phase)&&now>=state.session.deadline)update(s=>tick(s,now));
  else stats(now);
}
function error(message=''){setText($('setup-error'),message);$('setup-error').hidden=!message;}
$('draw-flight').addEventListener('click',async()=>{
  const id=++drawVersion; drawing=true;beginEnabled();error();
  setText($('draw-flight'),'正在抽签…');
  try{
    if(!board){
      const b=await getJSON('board.json');
      const date=String(b.capturedAt||'').slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Array.isArray(b.rows))throw new Error('No timetable');
      board=b.rows.map(r=>({...r,date})).filter(validFlight);
    }
    const f=choose(board,chosen?.id||state.card?.flight?.id);
    if(!f)throw new Error('No departure');
    chosen=f;$('ticket').hidden=false;setText($('ticket-route'),route(f));
    setText($('ticket-window'),times(f)+' · 专注 '+display(f.seconds*1000));
    stats(Date.now());
    await loadReplay(f);
  }catch{
    if(id===drawVersion){chosen=null;$('ticket').hidden=true;error('没能加载这班的回放，请重新抽签。');}
  }finally{
    if(id===drawVersion){drawing=false;setText($('draw-flight'),chosen?'换一班':'随机抽一班');render();}
  }
});
$('setup').addEventListener('submit',e=>{
  e.preventDefault();
  const task=$('task').value,rest=minutes($('rest-min').value,'rest'), journey=chosen;
  if(!task.trim()||!rest){error('写一个任务，并设置有效的休息时间。');return;}
  if(!journey||replayId!==journey.id)return;
  const now=Date.now();
  update(s=>start(tick(s,now),{id:crypto.randomUUID?.()??now+'-'+Math.random(),task,rest,journey,now}));
  if(state.session?.phase==='focus')$('operate').focus({preventScroll:true});
});
$('operate').addEventListener('click',()=>{
  const id=state.session?.id, kind={focus:'pause',paused:'resume',rest:'skip',done:'new'}[state.session?.phase];
  if(!kind)return;
  if(kind==='new'){chosen=null;$('ticket').hidden=true;setText($('draw-flight'),'随机抽一班');}
  update(s=>s.session?.id===id?action(s,kind,Date.now()):s);
});
$('abort').addEventListener('click',()=>{
  confirmation=state.session?.id;$('confirm-end').hidden=false;$('abort-back').focus();
});
$('abort-confirm').addEventListener('click',()=>{
  const id=confirmation;$('confirm-end').hidden=true;confirmation=null;
  update(s=>s.session?.id===id?action(s,'cancel',Date.now()):s);
});
$('abort-back').addEventListener('click',()=>{confirmation=null;$('confirm-end').hidden=true;$('abort').focus();});
$('next-form').addEventListener('submit',e=>{
  e.preventDefault();
  const id=state.card?.id,value=$('next-step').value;if(!id)return;
  update(s=>note(s,id,value));
  setText($('saved'),state.card?.id!==id?'航程已在另一标签页更新':unavailable?'未保存到浏览器':'已保存');
});
$('continue').addEventListener('click',()=>{
  const card=state.card;if(!card)return;
  update(s=>action(s,'new',Date.now()));if(state.session)return;
  chosen=null;$('ticket').hidden=true;setText($('draw-flight'),'随机抽一班');render();
  $('task').value=card.task;$('task').focus();
});
addEventListener('storage',e=>{if(e.key===STORAGE||e.key===null)update(s=>tick(s,Date.now()));});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)update(s=>tick(s,Date.now()));});
addEventListener('pageshow',()=>update(s=>tick(s,Date.now())));
setInterval(check,180);
update(s=>tick(s,Date.now()));
