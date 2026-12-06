// Schedule-driven airport simulation. Deterministic: same clock -> same state.
import { TYPES } from './aircraft.js';
import { makePath, samplePath, runwayIntervals } from './graph.js';

export const T0 = 16 * 3600 + 20 * 60;           // warm-up start
export const T_START = 16 * 3600 + 53 * 60 + 15; // snapshot time
export const T_END = 21 * 3600 + 10 * 60;
const D2R = Math.PI / 180;

export const hm = s => { if (!s) return null; const m = String(s).match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 3600 + +m[2] * 60 : null; };
export function fmt(sec, secs = false) { sec = ((sec % 86400) + 86400) % 86400; const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.floor(sec) % 60; return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + (secs ? ':' + String(s).padStart(2, '0') : ''); }
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

const FLEET = {
  MU: [['A320', 4], ['A321', 3], ['A20N', 2], ['B738', 3], ['A333', 1.2], ['B789', 0.6], ['C919', 0.8]],
  FM: [['B738', 1]], SC: [['B738', 1]], KN: [['B738', 1]],
  '9C': [['A20N', 3], ['A21N', 2], ['A320', 2]],
  HO: [['A320', 3], ['A21N', 2], ['A20N', 2], ['B789', 0.6]],
  CA: [['A320', 3], ['A321', 2], ['B738', 3], ['A333', 1]],
  CZ: [['A320', 3], ['A321', 2], ['A20N', 2], ['A333', 0.8], ['B789', 0.5]],
  MF: [['B738', 4], ['B789', 0.6]], HX: [['A333', 1], ['A320', 1]], ZH: [['A320', 2], ['B738', 2]],
  HU: [['B738', 3], ['B789', 1]], TV: [['A319', 1]], OZ: [['A321', 1], ['A333', 1]], BR: [['A321', 1], ['A333', 1]],
};
function pickType(al, key, detailType) {
  if (detailType) { if (/C919/.test(detailType)) return 'C919'; if (/A321.*N/.test(detailType)) return 'A21N'; if (/A321/.test(detailType)) return 'A321'; if (/A320.*N/.test(detailType)) return 'A20N'; if (/A320/.test(detailType)) return 'A320'; if (/737/.test(detailType)) return 'B738'; if (/787/.test(detailType)) return 'B789'; if (/A330/.test(detailType)) return 'A333'; }
  const w = FLEET[al] || [['A320', 1]]; const tot = w.reduce((a, b) => a + b[1], 0);
  let r = (hash(key) % 10000) / 10000 * tot; for (const [k, x] of w) { if ((r -= x) <= 0) return k; } return w[0][0];
}
// rough bearing (deg) from Shanghai for climb-out turns
const BEAR = { XIY: 295, HKG: 215, CGO: 305, CAN: 225, GMP: 55, PEK: 335, TFU: 275, SZX: 220, KWE: 250, CSX: 255, PKX: 335, NNG: 240, URC: 295, XMN: 210, KOW: 230, CKG: 270, CTU: 275, TYN: 315, TAO: 5, KMG: 255, TSN: 340, ZUH: 220, KHN: 245, WEH: 15, SWA: 215, WUH: 270, XFN: 285, JJN: 210, FOC: 200, TSA: 170, TNA: 335, YNT: 10, DLU: 260, SYX: 215, TCZ: 258, HND: 75, HET: 320, JGS: 240, KWL: 240, BHY: 235, LHW: 290 };

export const PHASE_ZH = { approach: '进近', rollout: '着陆滑跑', taxiIn: '滑入', parked: '停靠', push: '推出', start: '启动发动机', taxiOut: '滑出', hold: '跑道外等待', lineup: '对正跑道', roll: '起飞滑跑', climb: '爬升离场' };

export class Sim {
  constructor(data, osm, world, graph) {
    this.data = data; this.osm = osm; this.world = world; this.g = graph;
    this.R = world.runways; this.ARR = 1; this.DEP = 0;
    this.stands = world.stands;
    this.buildFlights();
    // drop stands whose lead-in line cannot reach the departure runway in the taxi graph
    for (const st of this.stands) {
      const probe = { stand: st, T: TYPES.A320 };
      let ok = false; try { ok = !!this.departurePlan(probe); } catch { ok = false; }
      st.bad = !ok;
    }
  }

  buildFlights() {
    const D = this.data, det = D.details || {};
    const skip = s => /取消/.test(s || '');
    const arrs = D.arr.filter(a => !skip(a.flightStatus)).map(a => ({
      kind: 'arr', fn: a.flightNumber, al: a.airlineCode, term: a.arrTerminal || 'T2', city: a.departure, code: a.departureCode,
      status: a.flightStatus, desc: a.flightDesc || '', reg: a.aircraftNumber || '', t: hm(a.arrActHour) ?? hm(a.arrEstHour) ?? hm(a.arrPlanHour),
      plan: hm(a.arrPlanHour), est: hm(a.arrEstHour), act: hm(a.arrActHour), delay: a.delayData, det: det[a.flightNumber],
    })).filter(a => a.t != null).sort((a, b) => a.t - b.t);
    // arrival separation on the single landing runway
    let last = -1e9; for (const a of arrs) { a.tTD = Math.max(a.t, last + 100); last = a.tTD; }
    const deps = D.dep.filter(d => !skip(d.flightStatus)).map(d => ({
      kind: 'dep', fn: d.flightNumber, al: d.airlineCode, term: d.depTerminal || 'T2', city: d.arrival, code: d.arrivalCode,
      status: d.flightStatus, desc: d.flightDesc || '', reg: d.aircraftNumber || '', t: hm(d.depEstHour) ?? hm(d.depPlanHour),
      plan: hm(d.depPlanHour), est: hm(d.depEstHour), delay: d.delayData, det: det[d.flightNumber],
    })).filter(d => d.t != null).sort((a, b) => a.t - b.t);
    for (const d of deps) d.tPush = d.t - (d.term === 'T1' ? 13 : 10) * 60;
    // rotations: explicit by registration, then implicit by airline + terminal + livery
    for (const a of arrs) if (a.reg) { const d = deps.find(d => !d.prev && d.reg === a.reg && d.t > a.tTD + 25 * 60); if (d) { a.next = d; d.prev = a; } }
    for (const a of arrs) {
      if (a.next) continue;
      const d = deps.find(d => !d.prev && d.al === a.al && d.term === a.term && (!d.reg || !a.reg) && d.desc === a.desc && d.t >= a.tTD + 50 * 60 && d.t <= a.tTD + 150 * 60);
      if (d) { a.next = d; d.prev = a; }
    }
    this.arrs = arrs; this.deps = deps;
    this.allFlights = [...arrs, ...deps];
  }

  reset(t = T0) {
    this.t = T0; for (const f of this.allFlights) { f.flown = null; f.landed = null; } this.planes = []; this.nextId = 1; this.removed = [];
    for (const s of this.stands) s.occ = null;
    this.rw = this.R.map(() => ({ dep: null, arr: null, cross: new Set(), lastTO: -1e9, waitCross: 0 }));
    this.events = [];
    for (const a of this.arrs) this.events.push({ t: a.tTD - 200, f: () => this.spawnArrival(a) });
    for (const d of this.deps) if (!d.prev) this.events.push({ t: Math.max(T0, d.tPush - 100 * 60), f: () => this.spawnParked(d) });
    this.events.sort((a, b) => a.t - b.t); this.ev = 0;
    this.stats = { landed: 0, departed: 0 };
    this.advance(t - T0, 1);
  }
  advance(sec, dt = 0.5) {
    let left = sec;
    while (left > 1e-6) { const h = Math.min(dt, left); this.step(h); left -= h; }
  }

  newPlane(f) {
    const al = f.al in FLEET ? f.al : (f.al || '_');
    const reg = f.reg || f.next?.reg || f.prev?.reg || '';
    const type = pickType(f.al, reg || f.fn, f.det?.type || f.next?.det?.type || f.prev?.det?.type);
    const T = TYPES[type];
    const p = { id: this.nextId++, type, T, al, reg, special: f.desc, arr: f.kind === 'arr' ? f : f.prev || null, dep: f.kind === 'dep' ? f : f.next || null,
      x: 0, y: 0, z: 0, hd: 0, pitch: 0, roll: 0, gear: 1, v: 0, s: 0, phase: 'parked', path: null, ivI: 0, granted: new Set(), stuck: 0, ignoreUntil: -1, lights: {}, engines: false, born: this.t };
    p.flight = f;
    p.half = T.wing.span / 2;
    this.planes.push(p);
    return p;
  }
  chooseStand(term, key, prefer) {
    if (prefer) { const s = this.stands.find(s => s.ref === prefer && !s.occ && !s.bad); if (s) return s; }
    let c = this.stands.filter(s => !s.occ && !s.bad && s.term === term);
    if (!c.length) c = this.stands.filter(s => !s.occ && !s.bad);
    if (!c.length) return null;
    c.sort((a, b) => (b.contact - a.contact) || ((hash(key + a.ref) % 1000) - (hash(key + b.ref) % 1000)));
    // keep contact stands mostly, but allow some remote ones
    const nC = c.filter(s => s.contact).length;
    const pool = nC > 6 ? c.slice(0, Math.min(nC, 12)) : c.slice(0, 6);
    return pool[hash(key) % pool.length];
  }
  spawnParked(d) {
    const p = this.newPlane(d);
    const s = this.chooseStand(d.term, d.fn, d.det?.gate);
    if (!s) { this.planes.pop(); return; }
    this.park(p, s); p.dep = d; p.parkedAt = this.t - 3600; p.flight = d;
  }
  park(p, s) {
    p.stand = s; s.occ = p.id; p.phase = 'parked'; p.x = s.p[0]; p.z = s.p[1]; p.hd = s.hd; p.y = 0; p.v = 0; p.pitch = 0; p.gear = 1; p.path = null; p.parkedAt = this.t;
    p.engines = false;
    if (p.arr && p.flight === p.arr) { this.stats.landed++; }
  }
  spawnArrival(a) {
    const p = this.newPlane(a); p.phase = 'approach'; p.tTD = a.tTD; p.engines = true;
    const s = this.chooseStand(a.term, a.fn, a.det?.gate);
    if (s) { p.stand = s; s.occ = p.id; }
    const r = this.R[this.ARR]; p.rwy = r;
    p.tdA = r.disp + 380;
    this.updateApproach(p);
  }
  updateApproach(p) {
    const r = p.rwy, tau = p.tTD - this.t, d = Math.max(0, 70 * tau);
    const a = p.tdA - d;
    p.x = r.S[0] + r.u[0] * a; p.z = r.S[1] + r.u[1] * a;
    p.y = d > 400 ? d * Math.tan(3 * D2R) : 21 * Math.pow(d / 400, 1.6);
    p.hd = Math.atan2(r.u[0], -r.u[1]); p.v = 70;
    p.pitch = d > 500 ? 2.5 * D2R : (2.5 + 2.5 * (1 - d / 500)) * D2R;
    p.gear = d > 9000 ? 0 : Math.min(1, (9000 - d) / 1200);
    p.roll = 0;
  }

  // ---------------- path building ----------------
  attrs(id, extra = {}) {
    const q = this.g.N[id]; const apron = this.world.inApron(q);
    return { x: q[0], z: q[1], vmax: apron ? 5.5 : 9, R: apron ? 22 : 38, dec: 0.7, acc: 0.5, ...extra };
  }
  arrivalPath(p) {
    const r = p.rwy, g = this.g, stand = p.stand;
    const aMin = p.tdA + (68 * 68 - 13 * 13) / (2 * 2.3);
    const east = [-r.u[1], r.u[0]];
    const side = stand ? Math.sign((stand.p[0] - r.S[0]) * east[0] + (stand.p[1] - r.S[1]) * east[1]) : -1;
    const cands = [];
    for (let i = 0; i < g.n; i++) {
      if (g.rwy[i] !== this.ARR || g.rwyA[i] < aMin || g.rwyA[i] > r.len - 150) continue;
      const ok = g.adj[i].some(e => { const d = g.dir(i, e.v); const lat = d[0] * east[0] + d[1] * east[1]; return g.rwy[e.v] !== this.ARR && d[0] * r.u[0] + d[1] * r.u[1] > -0.17 && lat * side > 0.2; });
      if (ok) cands.push(i);
    }
    cands.sort((a, b) => g.rwyA[a] - g.rwyA[b]);
    const use = cands.slice(0, 4);
    let res = null;
    if (stand && use.length) res = g.route(use.map(n => ({ node: n, dir: r.u, g: (g.rwyA[n] - aMin) * 0.6 })), n => n === stand.node ? 0 : -1, { goalStand: stand.node, hp: stand.p });
    const td = [r.S[0] + r.u[0] * p.tdA, r.S[1] + r.u[1] * p.tdA];
    const pts = [{ x: td[0], z: td[1], vmax: 70, R: 10, dec: 2.3, acc: 0 }];
    if (!res) {
      const ex = use[0] ?? null;
      if (ex != null) pts.push(this.attrs(ex, { vmax: 70, R: 140, dec: 2.3, latK: 1.4 }));
      else pts.push({ x: r.S[0] + r.u[0] * (r.len - 200), z: r.S[1] + r.u[1] * (r.len - 200), vmax: 5, R: 10, dec: 2.3 });
      p.lost = true;
    } else {
      res.nodes.forEach((n, i) => {
        if (i === 0) pts.push(this.attrs(n, { vmax: 70, R: 140, dec: 2.3, latK: 1.4 }));
        else pts.push(this.attrs(n, i >= res.nodes.length - 4 ? { vmax: 3.5, dec: 0.5 } : {}));
      });
    }
    const P = makePath(pts, { v0: 68, vEnd: 0 });
    P.iv = runwayIntervals(P, this.R);
    return P;
  }
  departurePlan(p) {
    const g = this.g, s = p.stand, r = this.R[this.DEP];
    const line = s.line; const J = line[0];
    const back = line[1];
    const nbrs = g.adj[J].filter(e => e.v !== back && !g.standNode[e.v]).map(e => e.v);
    const starts = nbrs.length ? nbrs.map(n => ({ node: J, dir: g.dir(n, J), g: 0, n })) : [{ node: J, dir: null, g: 0, n: -1 }];
    const goal = (n, din) => {
      if (g.rwy[n] !== this.DEP || g.rwyA[n] > 900) return -1;
      if (din && din[0] * r.u[0] + din[1] * r.u[1] < -0.3) return -1;
      return g.rwyA[n] * 0.8;
    };
    const res = g.route(starts, goal, { hp: r.S });
    if (!res) return null;
    const st = starts[res.start];
    // pushback: stand -> J -> 40 m toward n
    const push = [];
    for (let i = line.length - 1; i >= 0; i--) push.push(this.attrs(line[i], { vmax: 1.4, R: 16, dec: 0.35, acc: 0.25 }));
    let P2 = null;
    if (st.n >= 0) {
      const a = g.N[J], b = g.N[st.n]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const k = Math.min(1, Math.min(38, L * 0.8) / L);
      P2 = { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, vmax: 1.4, R: 16, dec: 0.35, acc: 0.25 };
      push.push(P2);
    }
    const pushPath = makePath(push, { reverse: true, vEnd: 0 });
    const pts = [];
    if (P2) pts.push({ ...P2, vmax: 5, R: 20 });
    res.nodes.forEach(n => pts.push(this.attrs(n)));
    const last = res.nodes[res.nodes.length - 1]; const aL = g.rwyA[last];
    pts[pts.length - 1].R = 25; pts[pts.length - 1].vmax = 4;
    const lu = aL + 70;
    pts.push({ x: r.S[0] + r.u[0] * lu, z: r.S[1] + r.u[1] * lu, vmax: 4, R: 10, dec: 0.6 });
    const taxi = makePath(pts, { v0: 0, vEnd: 0 });
    taxi.iv = runwayIntervals(taxi, this.R);
    return { pushPath, taxi, lineupA: lu };
  }

  // ---------------- runway control ----------------
  nextArrivalTau(ri) {
    let m = 1e9; for (const p of this.planes) if (p.phase === 'approach' && p.rwy === this.R[ri]) m = Math.min(m, p.tTD - this.t); return m;
  }
  request(p, iv) {
    const st = this.rw[iv.ri];
    if (iv.end) {
      // line-up on the departure runway
      if (st.dep || st.arr || st.cross.size || st.waitCross > 0) return false;
      if (this.t < st.lastTO + 60) return false;
      st.dep = p; return true;
    }
    if (iv.s0 <= 1) { if (iv.ri === this.ARR) { st.arr = p; return true; } }
    if (st.dep || st.arr) return false;
    if (iv.ri === this.ARR && this.nextArrivalTau(iv.ri) < 90) return false;
    st.cross.add(p); return true;
  }
  release(p, iv) {
    const st = this.rw[iv.ri];
    if (st.arr === p) st.arr = null;
    st.cross.delete(p);
  }

  // ---------------- main step ----------------
  step(dt) {
    this.t += dt;
    while (this.ev < this.events.length && this.events[this.ev].t <= this.t) this.events[this.ev++].f();
    for (const st of this.rw) st.waitCross = 0;
    const ground = this.planes.filter(p => p.phase !== 'approach' && p.phase !== 'climb');
    const moving = ground.filter(p => p.path && (p.phase === 'rollout' || p.phase === 'taxiIn' || p.phase === 'taxiOut' || p.phase === 'push' || p.phase === 'hold'));
    // conflict detection
    const block = new Map();
    for (const p of moving) {
      if (p.phase === 'rollout' || this.t < p.ignoreUntil) continue;
      const P = p.path; const look = Math.min(P.len, p.s + 70 + p.v * 8);
      let best = Infinity, by = null;
      for (const q of ground) {
        if (q === p) continue;
        const dx = q.x - p.x, dz = q.z - p.z; if (dx * dx + dz * dz > (look - p.s + 80) ** 2) continue;
        const fq = [Math.sin(q.hd), -Math.cos(q.hd)];
        const ax = q.x + fq[0] * q.T.nG, az = q.z + fq[1] * q.T.nG;
        const bx = q.x - fq[0] * (q.T.L - q.T.nG), bz = q.z - fq[1] * (q.T.L - q.T.nG);
        const i0 = Math.ceil((p.s + 1) / P.ds), i1 = Math.floor(look / P.ds);
        for (let i = i0; i <= i1; i++) {
          const d = segDist(P.X[i], P.Z[i], ax, az, bx, bz);
          if (d < 7.5) { const sStop = i * P.ds - (P.reverse ? p.T.L - p.T.nG : p.T.nG) - 6; if (sStop < best) { best = sStop; by = q; } break; }
        }
      }
      if (by) block.set(p, { s: best, by });
    }
    for (const [p, b] of block) {
      const o = block.get(b.by);
      if (o && o.by === p && p.id < b.by.id) block.delete(p);
    }
    for (const p of this.planes) this.update(p, dt, block.get(p));
    this.planes = this.planes.filter(p => !p.gone);
  }

  update(p, dt, blk) {
    const t = this.t;
    switch (p.phase) {
      case 'approach':
        if (t >= p.tTD) {
          p.path = this.arrivalPath(p); p.s = 0; p.v = 68; p.phase = 'rollout'; p.flight.landed = t; p.ivI = 0; p.tdT = t; p.y = 0; p.gear = 1;
          for (const iv of p.path.iv) if (iv.s0 <= 1) { this.request(p, iv); p.granted.add(iv); }
          this.follow(p, dt, blk);
        } else this.updateApproach(p);
        break;
      case 'parked':
        if (p.dep && t >= p.dep.tPush && (!p.arr || p.flight !== p.dep || true) && t >= (p.parkedAt || 0) + 25 * 60) {
          if (p.flight !== p.dep) { p.flight = p.dep; }
          if (!p.plan) { p.plan = this.departurePlan(p); if (!p.plan) { this.stats.noPlan = (this.stats.noPlan || 0) + 1; console.warn('no departure plan', p.dep.fn, p.stand && p.stand.ref); p.gone = true; if (p.stand) p.stand.occ = null; return; } }
          // wait until the tug path is clear of moving traffic
          const P = p.plan.pushPath;
          for (const q of this.planes) {
            if (q === p || !(q.phase === 'taxiIn' || q.phase === 'taxiOut' || q.phase === 'push')) continue;
            for (let i = 0; i < P.n; i += 4) if (Math.hypot(P.X[i] - q.x, P.Z[i] - q.z) < 55) return;
          }
          p.path = P; p.s = 0; p.v = 0; p.phase = 'push'; p.ivI = 0; p.engines = true; p.granted = new Set();
        }
        break;
      case 'push': case 'rollout': case 'taxiIn': case 'taxiOut': case 'hold':
        this.follow(p, dt, blk); break;
      case 'start':
        if (t >= p.tStart) { p.path = p.plan.taxi; p.s = 0; p.v = 0; p.phase = 'taxiOut'; p.ivI = 0; p.granted = new Set(); }
        break;
      case 'lineup':
        p.v = 0;
        if (t >= this.rw[this.DEP].lastTO + 90 && t >= p.luT + 8) { p.phase = 'roll'; this.rw[this.DEP].lastTO = t; p.rollA = p.plan.lineupA; p.v = 0; p.t0 = t; }
        break;
      case 'roll': case 'climb': this.fly(p, dt); break;
    }
  }

  follow(p, dt, blk) {
    const P = p.path; let sStop = P.len; let runwayHold = false;
    // runway intervals
    for (let k = 0; k < P.iv.length; k++) {
      const iv = P.iv[k];
      const tail = P.reverse ? p.T.nG : p.T.L - p.T.nG;
      if (p.granted.has(iv)) { if (p.s > iv.s1 + tail + 5 && !iv.end) { this.release(p, iv); p.granted.delete(iv); iv.done = true; } continue; }
      if (iv.done) continue;
      const lead = P.reverse ? p.T.L - p.T.nG : p.T.nG;
      if (p.s + lead > iv.s0 + 1) continue; // already inside (should not happen)
      if (iv.s0 - p.s < 160) {
        if (this.request(p, iv)) { p.granted.add(iv); continue; }
        if (!iv.end) this.rw[iv.ri].waitCross++;
        sStop = Math.min(sStop, iv.s0 - lead - 3); runwayHold = true;
      }
      break;
    }
    let blocked = false;
    if (blk && blk.s < sStop) { sStop = Math.max(p.s, blk.s); blocked = true; }
    const pr = samplePath(P, p.s, TMP);
    const vStop = Math.sqrt(2 * 1.0 * Math.max(0, sStop - p.s));
    const vt = Math.min(pr.v + 0.05, vStop);
    const dec = p.phase === 'rollout' ? 3 : 1.6;
    if (p.v < vt) p.v = Math.min(vt, p.v + (p.phase === 'push' ? 0.25 : 0.6) * dt); else p.v = Math.max(vt, p.v - dec * dt);
    if (sStop - p.s < 0.05 && p.v < 0.3) p.v = 0;
    p.s = Math.min(P.len, p.s + p.v * dt);
    samplePath(P, p.s, TMP); p.x = TMP.x; p.z = TMP.z; p.hd = TMP.hd;
    if (p.phase === 'rollout') { p.pitch = Math.max(0, 5 * D2R * (1 - (this.t - p.tdT) / 4)); if (p.v < 16) p.phase = 'taxiIn'; }
    else p.pitch = 0;
    if (p.phase === 'taxiOut' || p.phase === 'hold') p.phase = (runwayHold && p.v < 0.5) ? 'hold' : 'taxiOut';
    // deadlock breaker
    if (blocked && p.v < 0.1) { p.stuck += dt; if (p.stuck > 90) { p.ignoreUntil = this.t + 20; p.stuck = 0; } } else p.stuck = 0;
    if (p.s >= P.len - 0.05 && p.v < 0.2) this.arrive(p);
  }
  arrive(p) {
    if (p.phase === 'push') { p.phase = 'start'; p.tStart = this.t + 40; if (p.stand) { p.stand.occ = null; p.stand = null; } return; }
    if (p.phase === 'taxiOut' || p.phase === 'hold') { p.phase = 'lineup'; p.luT = this.t; return; }
    if (p.phase === 'taxiIn' || p.phase === 'rollout') {
      for (const iv of p.granted) this.release(p, iv);
      if (p.stand) this.park(p, p.stand); else p.gone = true;
      p.engines = false; p.offT = this.t;
    }
  }
  fly(p, dt) {
    const r = this.R[this.DEP];
    if (p.phase === 'roll') {
      p.v += (p.v < 72 ? 2.2 : 1.8) * dt; p.rollA += p.v * dt;
      p.x = r.S[0] + r.u[0] * p.rollA; p.z = r.S[1] + r.u[1] * p.rollA; p.hd = Math.atan2(r.u[0], -r.u[1]);
      if (p.v > 69) p.pitch = Math.min(8 * D2R, p.pitch + 3 * D2R * dt);
      if (p.v > 76) { p.phase = 'climb'; p.tLift = this.t; p.vs = 0; this.stats.departed++; if (p.dep) p.dep.flown = this.t; p.turnTo = ((BEAR[p.dep?.code] ?? (hash(p.dep?.fn) % 360)) * D2R); }
      return;
    }
    const tl = this.t - p.tLift;
    p.v = Math.min(88, p.v + 1.2 * dt); p.vs = Math.min(11, p.vs + 3 * dt); p.y += p.vs * dt;
    p.pitch += (Math.min(12, 8 + tl * 0.3) * D2R - p.pitch) * Math.min(1, dt);
    p.gear = tl < 6 ? 1 : Math.max(0, 1 - (tl - 6) / 8);
    if (p.y > 25 && this.rw[this.DEP].dep === p) this.rw[this.DEP].dep = null;
    if (p.y > 180) {
      let dh = p.turnTo - p.hd; dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI;
      const rate = Math.sign(dh) * Math.min(Math.abs(dh), 2.2 * D2R * dt * 1.0);
      p.hd += rate; const bankT = Math.abs(dh) > 0.05 ? Math.sign(dh) * 22 * D2R : 0;
      p.roll += (bankT - p.roll) * Math.min(1, dt * 0.6);
    }
    p.x += Math.sin(p.hd) * p.v * dt; p.z += -Math.cos(p.hd) * p.v * dt;
    if (Math.hypot(p.x, p.z) > 16000 || p.y > 2200) p.gone = true;
  }

  // ---------------- queries for UI ----------------
  upcoming(n = 6) {
    const t = this.t, out = [];
    for (const a of this.arrs) if (!a.landed && a.tTD > t - 60) out.push({ kind: 'arr', fn: a.fn, al: a.al, city: a.city, t: a.tTD, term: a.term });
    for (const d of this.deps) if (!d.flown && d.t > t - 1800) out.push({ kind: 'dep', fn: d.fn, al: d.al, city: d.city, t: d.t, term: d.term });
    return out.sort((a, b) => a.t - b.t).slice(0, n);
  }
}
const TMP = { x: 0, z: 0, hd: 0, v: 0 };
function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az; const L = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / L));
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}
