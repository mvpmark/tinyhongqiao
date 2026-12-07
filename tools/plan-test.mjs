// node tools/plan-test.mjs [fixture.json]  — builds the train plan and checks it
import fs from 'fs';
import { Plan, entriesFromFixture } from '../src/trainplan.js';
const osm = JSON.parse(fs.readFileSync(new URL('../src/data/osm.json', import.meta.url), 'utf8'));
const fix = JSON.parse(fs.readFileSync(process.argv[2] || new URL('../snapshots/12306-2026-12-13/trains.json', import.meta.url), 'utf8'));
const T0 = 16 * 3600 + 20 * 60, T_START = 16 * 3600 + 53 * 60 + 15, T_END = 21 * 3600 + 10 * 60;
const entries = entriesFromFixture(fix, 15.5 * 3600, 21.8 * 3600);
let t0 = performance.now();
const plan = new Plan(osm, entries);
console.log('entries', entries.length, 'plan ms', (performance.now() - t0).toFixed(0));
console.log('stats', JSON.stringify(plan.stats));
const fmt = s => { s = Math.round(s); const h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60, x = s % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`; };
const kinds = {}, tracks = {};
for (const s of plan.services) { kinds[s.kind] = (kinds[s.kind] || 0) + 1; tracks[s.track] = (tracks[s.track] || 0) + 1; }
console.log('kinds', JSON.stringify(kinds), 'tracks', JSON.stringify(tracks));
for (const s of plan.services.slice(0, 80)) console.log(s.code.padEnd(6), s.kind, s.type.padEnd(9), s.n, 'T' + String(s.track).padEnd(2), s.lineA || '-', '>', s.lineD || '-', s.rev ? 'REV' : '   ', 'en', s.entry, 'ex', s.exit, 'A0', fmt(s.tA0), 'arr', fmt(s.tArr), 'dep', fmt(s.tDep), 'B1', fmt(s.tB1), 'sh', s.shiftArr, s.shiftDep);

// physical check: sample car centres; two different trains whose car bodies (3.36 m wide) touch are an overlap, unless the two
// pieces of track lie on different levels (flyovers) or the pair is just two neighbouring tracks passing with < 0.4 m clearance
let worst = 1e9, hits = 0, flyover = 0, maxAct = 0; const out = {}; const seen = new Set();
const layerOf = (s, phase, sc) => { const P = phase === 3 ? s.geo.B : s.geo.A, sp = P.spans.find(q => sc >= q.a && sc <= q.b) || P.spans[sc < 0 ? 0 : P.spans.length - 1]; return { eid: sp.eid, layer: +plan.net.edges[sp.eid].layer || 0 }; };
const LIM = +process.env.LIM || 3.0;
for (let t = T_START - 600; t <= T_END; t += 2) {
  const act = [];
  for (const s of plan.services) {
    plan.state(s, t, out); if (out.phase === 0 || out.phase === 4) continue;
    const cars = [];
    for (let k = 0; k < s.n; k++) { const sc = out.s - (k + 0.5) * s.L / s.n; if (sc < 0 || sc > out.path.L) continue; /* still inside the depot / already gone */ const p = out.path.at(sc); cars.push([p[0], p[1], sc]); }
    act.push({ s, cars, ph: out.phase, z: out.path.at(out.s)[1] });
  }
  maxAct = Math.max(maxAct, act.length);
  for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
    const A = act[i], B = act[j]; let m = 1e9, ia = 0, ib = 0;
    if (!A.cars.length || !B.cars.length) continue;
    for (let x = 0; x < A.cars.length; x++) for (let y = 0; y < B.cars.length; y++) { const d = Math.hypot(A.cars[x][0] - B.cars[y][0], A.cars[x][1] - B.cars[y][1]); if (d < m) { m = d; ia = x; ib = y; } }
    if (m >= 5) continue;
    const la = layerOf(A.s, A.ph, A.cars[ia][2]), lb = layerOf(B.s, B.ph, B.cars[ib][2]);
    if (la.layer !== lb.layer) { flyover++; continue; }
    worst = Math.min(worst, m);
    if (m < LIM) { hits++; const k = A.s.code + '/' + B.s.code; if (!seen.has(k)) { seen.add(k); console.log('OVERLAP', k, fmt(t), 'dist', m.toFixed(2), 'z', A.z.toFixed(0), B.z.toFixed(0), 'T', A.s.track, B.s.track, 'edges', 'e' + la.eid, 'e' + lb.eid, 'ph', A.ph, B.ph, 'car', ia, ib); } }
  }
}
console.log('max active', maxAct, 'min car distance (same level)', worst.toFixed(2), 'overlap samples', hits, 'flyover passes ignored', flyover);
