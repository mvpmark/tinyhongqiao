import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, start, tick, action, note, left, flight, decode, display } from '../public/focus/timer.mjs';
const m=60000, t=Date.UTC(2026,11,7,9);
const launch=()=>start(blank(),{id:'flight-1',task:'写稿',focus:25,rest:5,now:t});
test('the clock crosses both calculated deadlines without relying on frames',()=>{
  const s=launch();
  assert.equal(left(s.session,t+10*m),15*m);
  const rest=tick(s,t+26*m);
  assert.equal(rest.session.phase,'rest');assert.equal(left(rest.session,t+26*m),4*m);
  assert.equal(rest.card.landedAt,t+25*m);
  const nextDay=tick(s,t+24*60*m);
  assert.equal(nextDay.session.phase,'done');assert.equal(nextDay.card.task,'写稿');
});
test('pause and resume shift the focus deadline but preserve elapsed progress',()=>{
  const paused=action(launch(),'pause',t+3*m);
  assert.equal(left(paused.session,t+60*m),22*m);
  const resume=action(paused,'resume',t+60*m);
  assert.equal(resume.session.deadline,t+82*m);
  assert.equal(tick(resume,t+83*m).session.phase,'rest');
});
test('refresh and a repeated tick do not duplicate records or erase a saved note',()=>{
  const rest=tick(launch(),t+25*m);
  const saved=note(rest,'flight-1','写开场');
  const roundTrip=decode(JSON.stringify(saved));
  assert.deepEqual(tick(roundTrip,t+60*m).card,saved.card);
  assert.equal(action(tick(roundTrip,t+60*m),'new',t+60*m).card.note,'写开场');
});
test('a cancelled flight does not record a false landing',()=>{
  const s=action(launch(),'cancel',t+4*m);
  assert.equal(s.session,null);assert.equal(s.card,null);
});
test('progress uses the same deadlines; display rounds remaining seconds up',()=>{
  const s=launch().session;
  assert.equal(flight(s,t).key,'takeoff');assert.equal(flight(s,t+2*m).key,'cruise');
  assert.equal(flight(s,t+25*m-5000).key,'landing');
  assert.equal(flight(tick(launch(),t+25*m).session,t+25*m).u,1);
  assert.equal(display(59001),'01:00');
});
