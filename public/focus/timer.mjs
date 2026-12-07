export const STORAGE = 'tinyhongqiao.focus.v1';
const MIN = 60000;
const WINDOW = { focus: [1, 120], rest: [1, 60] };
export function minutes(value, kind) {
  const n = Number(value), [lo, hi] = WINDOW[kind];
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
}
export const blank = () => ({ version: 1, session: null, card: null, focus:25, rest:5 });
const finite = n => typeof n === 'number' && Number.isFinite(n);
export function decode(raw) {
  const o = JSON.parse(raw);
  if (!o || o.version !== 1) return blank();
  const next = blank(), s = o.session, c = o.card;
  next.focus = minutes(o.focus, 'focus') ?? 25;
  next.rest = minutes(o.rest, 'rest') ?? 5;
  if (s && typeof s.id === 'string' && typeof s.task === 'string' &&
      ['focus','paused','rest','done'].includes(s.phase) &&
      [s.deadline, s.focusMs, s.restMs].every(finite) &&
      s.focusMs >= MIN && s.focusMs <= 120*MIN && s.restMs >= MIN && s.restMs <= 60*MIN &&
      (s.phase !== 'paused' || (finite(s.remaining) && s.remaining > 0 && s.remaining <= s.focusMs))) next.session = s;
  if (c && typeof c.id === 'string' && typeof c.task === 'string' &&
      typeof c.note === 'string' && finite(c.landedAt)) next.card = c;
  return next;
}
export function tick(state, now) {
  const s = state.session;
  if (!s || now < s.deadline || s.phase === 'paused' || s.phase === 'done') return state;
  if (s.phase === 'focus') {
    const deadline = s.deadline + s.restMs;
    const card = state.card?.id === s.id ? state.card :
      { id:s.id, task:s.task, note:'', landedAt:s.deadline, focusMs:s.focusMs };
    return { ...state, card, session:{ ...s, deadline, phase:now >= deadline ? 'done' : 'rest' } };
  }
  return { ...state, session:{ ...s, phase:'done' } };
}
export function start(state,{ id, task, focus, rest, now }) {
  if (state.session && state.session.phase !== 'done') return state;
  const f=minutes(focus,'focus'), r=minutes(rest,'rest');
  if (!f || !r || !task.trim()) return state;
  return { ...state, focus:f, rest:r, session:{ id, task:task.trim().slice(0,80), phase:'focus',
    focusMs:f*MIN,restMs:r*MIN,deadline:now+f*MIN } };
}
export function action(state, kind, now) {
  const o=tick(state,now), s=o.session;
  if (!s) return o;
  if (kind==='pause' && s.phase==='focus') return {...o,session:{...s,phase:'paused',remaining:Math.min(s.focusMs,s.deadline-now)}};
  if (kind==='resume' && s.phase==='paused') return {...o,session:{...s,phase:'focus',deadline:now+s.remaining,remaining:null}};
  if (kind==='cancel' && ['focus','paused'].includes(s.phase)) return {...o,session:null};
  if (kind==='skip' && s.phase==='rest') return {...o,session:{...s,phase:'done',deadline:now}};
  if (kind==='new' && s.phase==='done') return {...o,session:null};
  return o;
}
export function note(state,id,value) {
  return state.card?.id===id ? {...state,card:{...state.card,note:value.trim().slice(0,140)}} : state;
}
export function left(s,now) {
  if (!s || s.phase==='done') return 0;
  if (s.phase==='paused') return s.remaining;
  return Math.min(s.phase==='rest'?s.restMs:s.focusMs,Math.max(0,s.deadline-now));
}
export function display(ms){
  const n=Math.ceil(ms/1000);
  return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
}
function clamp(n){ return Math.max(0,Math.min(1,n)); }
const mix=(a,b,k)=>a+(b-a)*k;
export function flight(s,now) {
  if(!s) return { label:'待起飞', key:'idle', u:0 };
  if(['rest','done'].includes(s.phase))return { label:'已抵达', key:'arrived', u:1 };
  const rem=left(s,now), elapsed=s.focusMs-rem;
  const key=elapsed<10000?'takeoff':rem<12000?'landing':'cruise';
  const labels={takeoff:'滑行与起飞',cruise:'巡航中',landing:'下降与进近'};
  const u=key==='takeoff'?mix(0,.21,clamp(elapsed/10000)):key==='landing'?mix(.83,1,clamp(1-rem/12000)):mix(.21,.83,clamp((elapsed-10000)/(s.focusMs-22000)));
  return { label:s.phase==='paused'?'专注已暂停':labels[key],key,u };
}
