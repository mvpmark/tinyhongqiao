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
  const active = [], ready = [];
  function snap(r, p) {
    r.samples.push([round(sim.t - r.start), phases.indexOf(p.phase), ...[p.x,p.y,p.z,p.hd,p.pitch,p.roll,p.gear].map(round)]);
  }
  while (sim.t < T_END + TAIL) {
    sim.step(STEP);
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
  return rows;
}
