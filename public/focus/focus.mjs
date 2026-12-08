import { PUSH_SECONDS, cutFor, sourceTime, trafficAt } from './cut.mjs';
import { STORAGE, blank, decode, minutes, tick, start, action, note, left, display, validFlight, choose, elapsed, replayFrame } from './timer.mjs';
const $=id=>document.getElementById(id);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let state=blank(), unavailable=false, currentPhase='', drawnCard='', confirmation=null, chosen=null;
let board=null, drawVersion=0, drawing=false, replay=null, replayId='', failedReplay='', pending='', scene, mode;
let lastFrame=NaN, lastDraw=0, sourceModule, cuts=null, replayFrom=null, quiet=false;
const setText=(el,s)=>{if(el.textContent!==s)el.textContent=s;};
const route=f=>f.fn+' · 上海虹桥 → '+f.city;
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

const labels={parked:'停靠',push:'正在推出机位',start:'启动发动机',taxiOut:'滑向跑道',hold:'跑道外排队 · 等待放行',lineup:'进入跑道 · 对正',roll:'正在加速起飞',climb:'正在抬轮'};
const modes={
  focus:['专注中','飞机离地就休息。','做手头那一步就好。想少一点干扰，可以收起画面。','暂停专注'],
  paused:['已暂停','暂停一下，不丢进度。','可以从这一秒继续，也可以结束本次。','继续专注'],
  rest:['起飞完成','去休息一下。','也可以留一句下次接着做的事。','结束休息'],
  done:['航程记录','今天又往前走了一步。','可以换一班，或接着做同一件事。','换一件事']
};
function beginEnabled(){
  $('draw-flight').disabled=drawing;
  $('begin-flight').disabled=!(!drawing && chosen && replayId===chosen.id && replay);
}
function stats(now){
  const s=state.session, f=s?.flight ?? (!s?chosen:null), kind=s?.phase ?? 'setup';
  const point=s?.flight && replayId===s.flight.id ? replayFrame(replay.frames,sourceTime(cuts,elapsed(s,now)/1000)) : null;
  const label={ setup:'准备推出', focus:point?(labels[replay.phases[point[1]]]||'专注中'):'专注中',
    paused:'专注已暂停',rest:s?.flight?'已离地 · 休息中':'已完成 · 休息中',done:'本段专注已完成' }[kind];
  setText($('phase'),label);
  setText($('time'),s?display(left(s,now)):'05:00');
  $('flight-task').hidden=!s;
  if(s)setText($('flight-task'),s.task);
  $('flight-meta').hidden=!f;
  if(f){
    setText($('flight-route'),route(f));
    setText($('flight-window'),source(f)+(f.kind==='push5'?' · 压缩回放':''));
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
    if(kind==='setup'){quiet=false;replayFrom=null;}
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
  $('view-actions').hidden=!f||replayId!==f.id;
  $('watch-lift').hidden=!(s?.flight&&['rest','done'].includes(kind)&&replayId===f?.id);
  document.querySelector('.runway').hidden=quiet;
  setText($('quiet-view'),quiet?'展开画面':'收起画面');
  if(!f){
    $('idle-view').toggleAttribute('hidden',false);$('airport').hidden=true;$('airport-map').hidden=true;
    setText($('scene-status'),s?'上一版计时，不含机场回放':'正在准备一架飞机…');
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
    const edit=f.kind==='push5'?cutFor(data,f.seconds):null;
    scene.setAircraft(data.model);replay=data;cuts=edit;replayId=f.id;lastFrame=NaN;
  }catch(err){
    if(pending===f.id){failedReplay=f.id;throw err;}
  }finally{if(pending===f.id)pending='';}
}
function paint(ts,force=false){
  const s=state.session,f=s?.flight??(!s?chosen:null);
  if(!f||document.hidden||quiet)return;
  if(replayId!==f.id){
    $('idle-view').toggleAttribute('hidden',false);$('airport').hidden=true;$('airport-map').hidden=true;
    setText($('scene-status'),failedReplay===f.id?'机场回放暂不可用':'正在加载机场回放…');return;
  }
  $('idle-view').toggleAttribute('hidden',true);$('airport').hidden=mode!=='3d';$('airport-map').hidden=mode!=='map';
  let to=s?sourceTime(cuts,elapsed(s,Date.now())/1000):0;
  if(replayFrom!==null){
    to=Math.max(0,f.seconds-8)+(ts-replayFrom)/1000;
    if(ts-replayFrom>=10000)replayFrom=null;
  }
  const at=Math.min(replay.frames.at(-1)[0],to);
  if(!force&&(at===lastFrame||ts-lastDraw<(reduced.matches?220:55)))return;
  const frame=replayFrame(replay.frames,at);
  const traffic=frame[1]===4||frame[1]===5?trafficAt(replay,at):null;
  scene.draw(frame,traffic);lastFrame=at;lastDraw=ts;
  const badge=at===0?'已在机位 · 等你开工':replayFrom!==null?'回看原站起飞片段':
    frame[1]===4?(traffic?'跑道外等待 · 留意附近机流':'跑道外等待放行'):
    mode==='map'?'原站推演 · 俯视回放':'虹桥机场 3D · 推演回放';
  setText($('scene-status'),badge);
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
async function drawFlight(){
  const id=++drawVersion; drawing=true;beginEnabled();error();
  setText($('draw-flight'),'正在抽签…');
  try{
    if(!board){
      const b=await getJSON('push-board.json');
      const date=String(b.capturedAt||'').slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Array.isArray(b.rows))throw new Error('No timetable');
      board=b.rows.map(r=>({...r,date})).filter(validFlight);
    }
    const f=choose(board,chosen?.id||state.card?.flight?.id);
    if(!f)throw new Error('No departure');
    chosen=f;$('ticket').hidden=false;setText($('ticket-route'),route(f));
    setText($('ticket-window'),f.terminal+' 航站楼 · '+source(f));
    stats(Date.now());
    await loadReplay(f);
  }catch{
    if(id===drawVersion){chosen=null;$('ticket').hidden=true;error('没能加载这班的回放，请重新抽签。');}
  }finally{
    if(id===drawVersion){drawing=false;setText($('draw-flight'),chosen?'换一班':'重选航班');render();}
  }
}
$('draw-flight').addEventListener('click',drawFlight);
$('quiet-view').addEventListener('click',()=>{quiet=!quiet;render();});
$('watch-lift').addEventListener('click',()=>{replayFrom=performance.now();quiet=false;render();});
$('setup').addEventListener('submit',e=>{
  e.preventDefault();
  const task=$('task').value,rest=minutes($('rest-min').value,'rest'), journey=chosen;
  if(!task.trim()||!rest){error('写一个任务，并设置有效的休息时间。');return;}
  if(!journey||replayId!==journey.id)return;
  const now=Date.now();
  update(s=>start(tick(s,now),{id:crypto.randomUUID?.()??now+'-'+Math.random(),task,rest,journey,now}));
  if(state.session?.phase==='focus'){
    $('operate').focus({preventScroll:true});
    if(matchMedia('(max-width:790px)').matches)document.querySelector('.flight').scrollIntoView({block:'start'});
  }
});
$('operate').addEventListener('click',()=>{
  const id=state.session?.id, kind={focus:'pause',paused:'resume',rest:'skip',done:'new'}[state.session?.phase];
  if(!kind)return;
  if(kind==='new'){chosen=null;$('ticket').hidden=true;$('task').value='';}
  update(s=>s.session?.id===id?action(s,kind,Date.now()):s);
  if(kind==='new'&&!state.session)drawFlight();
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
  chosen=null;$('ticket').hidden=true;
  $('task').value=card.note?.slice(0,80)||card.task;$('task').focus();drawFlight();
});
addEventListener('storage',e=>{if(e.key===STORAGE||e.key===null)update(s=>tick(s,Date.now()));});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)update(s=>tick(s,Date.now()));});
addEventListener('pageshow',()=>update(s=>tick(s,Date.now())));
setInterval(check,180);
update(s=>tick(s,Date.now()));

if(!state.session)drawFlight();
