import { PUSH_SECONDS } from './cut.mjs';
export const STORAGE = 'tinyhongqiao.focus.v1';
const MIN = 60000;
const WINDOW = { focus: [1, 120], rest: [1, 60] };
export function minutes(value, kind) {
  const n = Number(value), [lo, hi] = WINDOW[kind];
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
}
export const blank = () => ({ version: 1, session: null, card: null, focus:25, rest:5 });
const finite = n => typeof n === 'number' && Number.isFinite(n);
export function validFlight(f) {
  return !!f && /^[a-f0-9]{16}$/.test(f.id) && typeof f.fn==='string' && typeof f.city==='string' &&
    [f.start,f.lift,f.seconds].every(finite) && f.start>=0 && f.lift<86400 && f.lift-f.start===f.seconds &&
    f.seconds>=60 && f.seconds<=40*60 && typeof f.date==='string';
}
export function choose(rows, previous, random=Math.random) {
  const other=rows.filter(f=>f.id!==previous);
  const pool=other.length?other:rows;
  return pool[Math.floor(random()*pool.length)] ?? null;
}
export function elapsed(s,now) {
  if (s.phase==='rest') return s.focusMs+Math.max(0,s.restMs-left(s,now));
  if (s.phase==='done') return s.focusMs+9000;
  return s.focusMs-left(s,now);
}
export function replayFrame(frames, at) {
  let a=0,b=frames.length-1;
  if (at>=frames[b][0]) return frames[b];
  if (at<=frames[0][0]) return frames[0];
  while(b-a>1) { const m=(a+b)>>1; if(frames[m][0]<=at)a=m;else b=m; }
  const f=frames[a],g=frames[b], k=(at-f[0])/(g[0]-f[0]);
  const angle=d=>d-Math.round(d/(2*Math.PI))*2*Math.PI;
  return [at,f[1],...f.slice(2).map((v,i)=>v+k*(i===3?angle(g[i+2]-v):g[i+2]-v))];
}
export function decode(raw) {
  const o = JSON.parse(raw);
  if (!o || o.version !== 1) return blank();
  const next = blank(), s = o.session, c = o.card;
  next.focus = minutes(o.focus, 'focus') ?? 25;
  next.rest = minutes(o.rest, 'rest') ?? 5;
  if (s && typeof s.id === 'string' && typeof s.task === 'string' &&
      ['focus','paused','rest','done'].includes(s.phase) &&
      [s.deadline, s.focusMs, s.restMs].every(finite) &&
      (!s.flight || (validFlight(s.flight) && s.focusMs===(s.flight.kind==='push5'?PUSH_SECONDS:s.flight.seconds)*1000)) &&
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
      { id:s.id, task:s.task, note:'', landedAt:s.deadline, focusMs:s.focusMs, flight:s.flight || null };
    return { ...state, card, session:{ ...s, deadline, phase:now >= deadline ? 'done' : 'rest' } };
  }
  return { ...state, session:{ ...s, phase:'done' } };
}
export function start(state,{ id, task, focus, rest, now, journey }) {
  if (state.session && state.session.phase !== 'done') return state;
  const f=minutes(focus,'focus'), r=minutes(rest,'rest');
  const ms=validFlight(journey)?(journey.kind==='push5'?PUSH_SECONDS:journey.seconds)*1000:!journey&&f?f*MIN:0;
  if (!ms || !r || !task.trim()) return state;
  return { ...state, focus:f??state.focus, rest:r, session:{ id, task:task.trim().slice(0,80), phase:'focus',
    focusMs:ms,restMs:r*MIN,deadline:now+ms,flight:journey||null } };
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
