import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cutFor, sourceTime, trafficAt } from '../public/focus/cut.mjs';
import { replayFrame } from '../public/focus/timer.mjs';
const read=name=>JSON.parse(readFileSync(new URL('../dist/focus/replays/'+name,import.meta.url)));
test('each built flight starts with visible push, has original queue traffic, and leaves exactly at 5:00',()=>{
  const {rows}=read('push-board.json');
  assert.equal(rows.length,3);
  assert.equal(new Set(rows.map(r=>r.airport)).size,3);
  for(const r of rows){
    const d=read(r.id+'.json'), cuts=cutFor(d,r.seconds);
    for(let i=1;i<cuts.length;i++) assert.ok(cuts[i][0]>cuts[i-1][0]&&cuts[i][1]>cuts[i-1][1]);
    const at=t=>replayFrame(d.frames,sourceTime(cuts,t));
    assert.equal(d.phases[at(0)[1]],'push');
    assert.ok(Math.hypot(at(3)[2]-at(0)[2],at(3)[4]-at(0)[4])>1);
    assert.ok(at(299.5)[3]===0);
    assert.ok(at(300)[3]>0);
    assert.ok(at(304)[3]>at(300)[3]);
    const holdEnd=cuts.filter(c=>d.phases[replayFrame(d.frames,c[1]-0.01)[1]]==='hold');
    assert.ok(holdEnd.length);
    for(const e of holdEnd)assert.ok(e[0]-cuts[cuts.indexOf(e)-1][0]<=9.000001);
    assert.ok(d.nearby.some(row=>d.phases[replayFrame(d.frames,row[0])[1]]==='hold'&&trafficAt(d,row[0])));
  }
});
