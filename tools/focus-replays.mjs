// Bake isolated focus replays using the exact airport simulation and taxi network.
// The node-only canvas stub is for runway label textures; it does not affect geometry or motion.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Scene } from 'three';
import { buildWorld } from '../src/world.js';
import { TaxiGraph } from '../src/graph.js';
import { Sim, T0, T_START, T_END } from '../src/sim.js';

const STEP = 0.5;
const SAMPLE = 2;
const TAIL = 9;
const phases = ['parked','push','start','taxiOut','hold','lineup','roll','climb'];
const round = n => Math.round(n * 1000) / 1000;

export function writeFocusReplays(flights, osm, dir) {
  const prevDocument = globalThis.document;
  let world;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => ({ fillText() {} }) }) };
    world = buildWorld(osm, new Scene());
  } finally {
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
  const sim = new Sim(flights, osm, world, new TaxiGraph(osm, world));
  sim.reset(T0);
  const flightsByTime = new Map(), seen = new Set();
  for (const d of sim.deps) {
    if (d.plan == null || d.plan < T_START || d.plan >= T_END || !d.fn || !d.city) continue;
    const key = d.fn + '-' + d.plan;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!flightsByTime.has(d.plan)) flightsByTime.set(d.plan, []);
    flightsByTime.get(d.plan).push({ key, d, start: d.plan, samples: [] });
  }
  const active = [], ready = [], featured = [], take = new Map(), recorded = new Set();
  const eligible = new Set([...flightsByTime.values()].flat().map(r=>r.d));
  const model = p => ({type:p.type, airline:p.al, special:p.special, reg:p.reg});
  const coords = p => [p.x,p.y,p.z,p.hd,p.pitch,p.roll,p.gear].map(round);
  function recordFeatured() {
    const candidates=sim.planes.filter(p=>p.phase==='push'&&p.dep&&eligible.has(p.dep)&&p.flight===p.dep&&!recorded.has(p.dep));
    for(const p of candidates){
      recorded.add(p.dep);
      take.set(p.id,{d:p.dep, start:sim.t, frames:[], model:model(p), traffic:{}, nearby:[], hold:0});
    }
    for(const [key,r] of take){
      const p=sim.planes.find(p=>p.id===key);
      if(!p||sim.t-r.start>45*60){take.delete(key);continue;}
      const t=round(sim.t-r.start);
      const liftNow=p.phase==='climb'&&p.y>0&&!r.liftAt;
      if(liftNow)r.liftAt=sim.t;
      if(p.phase==='hold')r.hold+=STEP;
      if(t%1===0||liftNow||p.phase!==r.phase){
        r.frames.push([t,phases.indexOf(p.phase),...coords(p)]);
        if(p.phase==='hold'||p.phase==='lineup'){
          const q=sim.planes.filter(q=>q.id!==p.id&&['roll','rollout','taxiOut','hold','climb','lineup'].includes(q.phase)
            &&q.y<18&&Math.hypot(q.x-p.x,q.z-p.z)<470).sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))[0];
          if(q){
            r.traffic[q.id]??=model(q);
            r.nearby.push([t,q.id,...coords(q)]);
          }
        }
      }
      r.phase=p.phase;
      if(r.liftAt&&sim.t>=r.liftAt+TAIL){ featured.push(r); take.delete(key); }
    }
  }
  function snap(r, p) {
    r.samples.push([round(sim.t - r.start), phases.indexOf(p.phase), ...[p.x,p.y,p.z,p.hd,p.pitch,p.roll,p.gear].map(round)]);
  }
  while (sim.t < T_END + TAIL) {
    sim.step(STEP);
    recordFeatured();
    for (const r of flightsByTime.get(sim.t) || []) active.push(r);
    for (let i = active.length - 1; i >= 0; i--) {
      const r = active[i], elapsed = sim.t - r.start;
      const p = sim.planes.find(p => p.dep === r.d && p.flight === r.d);
      const invalid = elapsed > 40*60 || (!r.model && (!p || !phases.includes(p.phase) || p.phase === 'climb')) || (!p && !r.liftAt);
      if (invalid) { active.splice(i, 1); continue; }
      if (!r.model) r.model = { type:p.type, airline:p.al, special:p.special, reg:p.reg };
      const liftNow = p?.phase === 'climb' && p.y > 0 && !r.liftAt;
      if (liftNow) r.liftAt = sim.t;
      if (p && (elapsed % SAMPLE === 0 || liftNow || p.phase !== r.lastPhase)) snap(r, p);
      r.lastPhase = p?.phase;
      if ((r.liftAt && sim.t >= r.liftAt + TAIL) || sim.t >= T_END + TAIL) {
        if (r.liftAt && r.liftAt <= T_END && r.liftAt-r.start >= 60 && r.samples.length > 2) ready.push(r);
        active.splice(i, 1);
      }
    }
  }
  if (!ready.length) throw new Error('No playable focus departures in this timetable');
  fs.mkdirSync(dir, { recursive: true });
  const rows = ready.sort((a,b)=>a.start-b.start).map(r => {
    const data = JSON.stringify({ phases, frames:r.samples, model:r.model });
    const id = createHash('sha256').update(data).digest('hex').slice(0,16), sd = r.liftAt-r.start;
    fs.writeFileSync(path.join(dir,id+'.json'),data);
    return { id, fn:r.d.fn, city:r.d.city, airport:r.d.code || '', terminal:r.d.term, start:r.start, lift:r.liftAt, seconds:sd };
  });
  fs.writeFileSync(path.join(dir,'board.json'),JSON.stringify({capturedAt:flights.capturedAt, rows}));
  // Choose three distinct destinations with a visible hold in the original simulation.
  const matches=featured.filter(r=>r.hold>=8&&r.nearby.length>=4&&r.frames.some(f=>f[1]===3)&&r.frames.some(f=>f[1]===6))
    .sort((a,b)=>Math.abs(a.liftAt-a.start-350)-Math.abs(b.liftAt-b.start-350));
  const shortlist=[];
  for(const r of matches){
    if(shortlist.some(x=>x.d.code===r.d.code))continue;
    shortlist.push(r);
    if(shortlist.length===3)break;
  }
  if(shortlist.length!==3)throw new Error('Three replayable push / queue / lift stories required');
  const quickRows=shortlist.map(r=>{
    const seconds=r.liftAt-r.start;
    const data = JSON.stringify({phases,frames:r.frames,model:r.model,traffic:r.traffic,nearby:r.nearby});
    const id=createHash('sha256').update(data).digest('hex').slice(0,16);
    fs.writeFileSync(path.join(dir,id+'.json'),data);
    return {id,fn:r.d.fn,city:r.d.city,airport:r.d.code||'',terminal:r.d.term,
      start:r.start,lift:r.liftAt,seconds,kind:'push5'};
  });
  fs.writeFileSync(path.join(dir,'push-board.json'),JSON.stringify({capturedAt:flights.capturedAt,rows:quickRows}));
  return rows;
}
