import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, start, tick, action, note, left, decode, display, choose, elapsed, replayFrame } from '../public/focus/timer.mjs';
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
const fixture={id:'ab1234567890ffff',fn:'TEST',city:'Test',start:65000,lift:65090.5,seconds:90.5,date:'2026-12-06'};
test('scheduled time anchors the first frame; simulated liftoff ends focus',()=>{
  const pack=start(blank(),{id:'replay-1',task:'写一页',journey:fixture,rest:5,now:t});
  assert.equal(pack.session.deadline,t+90500);
  assert.equal(display(left(pack.session,t)),'01:31');
  assert.equal(elapsed(pack.session,t),0);
  assert.equal(tick(pack,t+90499).session.phase,'focus');
  const live=tick(pack,t+90500);
  assert.equal(live.session.phase,'rest');
  assert.equal(elapsed(live.session,t+90500),90500);
  assert.equal(elapsed(live.session,t+92500),92500);
  assert.deepEqual(decode(JSON.stringify(live)),live);
  assert.deepEqual(live.card.flight,fixture);
});
test('shuffle avoids immediate repeats; browser interpolation crosses north correctly',()=>{
  assert.equal(choose([fixture,{...fixture,id:'b'}],fixture.id,()=>0).id,'b');
  const result=replayFrame([[0,6,10,0,2,3.13,0,0,1],[2,7,20,1,2,-3.13,0,0,1]],1);
  assert.equal(result[2],15);
  assert.ok(Math.abs(result[5]-Math.PI)<.001);
});

test('the push pilot keeps five minutes even when the historical segment differs',()=>{
  const r={...fixture,kind:'push5'};
  const s=start(blank(),{id:'push',task:'写简介',journey:r,rest:5,now:t});
  assert.equal(s.session.deadline,t+300000);
  assert.deepEqual(decode(JSON.stringify(s)),s);
  assert.equal(tick(s,t+299999).session.phase,'focus');
  assert.equal(tick(s,t+300000).session.phase,'rest');
});
