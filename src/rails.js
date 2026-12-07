// Rail network built from OSM ways: split graph, turn-restricted router, platform tracks and polyline helpers.
// Pure JS (no DOM / three) so it can be unit-tested in node.

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v; const top = v[0]; const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      while (true) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

// ---------- polyline with arc length ----------
export class Poly {
  constructor(pts) {
    this.p = pts; const n = pts.length; this.cum = new Float64Array(n);
    for (let i = 1; i < n; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    this.L = this.cum[n - 1];
    const tan = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1; return [dx / d, dz / d]; };
    let j = 1; while (j < n - 1 && this.cum[j] < 3) j++;
    this.t0 = tan(pts[0], pts[j]);
    j = n - 2; while (j > 0 && this.L - this.cum[j] < 3) j--;
    this.t1 = tan(pts[j], pts[n - 1]);
    this._i = 0;
  }
  // position + unit tangent at arc length s (straight extrapolation beyond both ends)
  at(s, out = [0, 0, 0, 0]) {
    const p = this.p, cum = this.cum, n = p.length;
    if (s <= 0) { out[0] = p[0][0] + this.t0[0] * s; out[1] = p[0][1] + this.t0[1] * s; out[2] = this.t0[0]; out[3] = this.t0[1]; return out; }
    if (s >= this.L) { const d = s - this.L; out[0] = p[n - 1][0] + this.t1[0] * d; out[1] = p[n - 1][1] + this.t1[1] * d; out[2] = this.t1[0]; out[3] = this.t1[1]; return out; }
    let i = this._i; if (i >= n - 1 || cum[i] > s) i = 0;
    if (cum[i + 1] < s) { let lo = i, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; } i = lo; }
    this._i = i;
    const a = p[i], b = p[i + 1], seg = cum[i + 1] - cum[i] || 1, f = (s - cum[i]) / seg;
    const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
    out[0] = a[0] + dx * f; out[1] = a[1] + dz * f; out[2] = dx / d; out[3] = dz / d; return out;
  }
  // sub-polyline between arc lengths a..b (a<b), endpoints interpolated
  slice(a, b) {
    a = Math.max(0, a); b = Math.min(this.L, b);
    const o = [], q = this.at(a); o.push([q[0], q[1]]);
    for (let i = 0; i < this.p.length; i++) if (this.cum[i] > a + 0.01 && this.cum[i] < b - 0.01) o.push(this.p[i]);
    const e = this.at(b); o.push([e[0], e[1]]); return o;
  }
}

// ---------- rail graph ----------
const GRID = 0.5, MAX_TURN = Math.cos(62 * Math.PI / 180);
const lineName = r => r.name || '';

export class RailNet {
  constructor(osm) {
    const ways = osm.rail.filter(r => r.railway !== 'subway');
    const key = p => Math.round(p[0] / GRID) + ',' + Math.round(p[1] / GRID);
    const use = new Map();
    ways.forEach((r, wi) => r.p.forEach((p, i) => {
      const k = key(p); let u = use.get(k); if (!u) { u = { p, ways: new Set(), cnt: 0, end: false }; use.set(k, u); }
      u.ways.add(wi); u.cnt++; if (i === 0 || i === r.p.length - 1) u.end = true;
    }));
    const isNode = k => { const u = use.get(k); return u.ways.size > 1 || u.end || u.cnt > 1; };
    const nmap = new Map(); this.nodes = []; this.edges = [];
    const nodeOf = k => { let n = nmap.get(k); if (!n) { n = { id: this.nodes.length, p: use.get(k).p, e: [] }; nmap.set(k, n); this.nodes.push(n); } return n; };
    ways.forEach((r, wi) => {
      let st = 0;
      for (let i = 1; i < r.p.length; i++) {
        const k = key(r.p[i]);
        if (i === r.p.length - 1 || isNode(k)) {
          const a = nodeOf(key(r.p[st])), b = nodeOf(k);
          if (a !== b) {
            const pts = r.p.slice(st, i + 1), po = new Poly(pts);
            if (po.L > 0.5) {
              const e = { id: this.edges.length, a: a.id, b: b.id, poly: po, rpoly: new Poly(pts.slice().reverse()), L: po.L, name: lineName(r), service: r.service || '', layer: r.layer, bridge: r.bridge, tunnel: r.tunnel };
              this.edges.push(e); a.e.push(e.id); b.e.push(e.id);
            }
          }
          st = i;
        }
      }
    });
    this._cache = new Map();
    this.buildTracks();
  }

  // directed state helpers: st = edge*2 + dir  (dir 0 = a->b, 1 = b->a)
  poly(st) { const e = this.edges[st >> 1]; return (st & 1) ? e.rpoly : e.poly; }
  from(st) { const e = this.edges[st >> 1]; return (st & 1) ? e.b : e.a; }
  to(st) { const e = this.edges[st >> 1]; return (st & 1) ? e.a : e.b; }
  nearestNode(x, z, maxD = 40) {
    let best = -1, bd = maxD;
    for (const n of this.nodes) { const d = Math.hypot(n.p[0] - x, n.p[1] - z); if (d < bd) { bd = d; best = n.id; } }
    return best;
  }
  next(st, maxTurn = MAX_TURN) {
    const key = st + ':' + maxTurn, c = this._cache.get(key); if (c) return c;
    const n = this.to(st), t = this.poly(st).t1, out = [];
    for (const eid of this.nodes[n].e) {
      if (eid === st >> 1) continue;
      for (const d of [0, 1]) {
        const s2 = eid * 2 + d; if (this.from(s2) !== n) continue;
        const t2 = this.poly(s2).t0;
        if (t[0] * t2[0] + t[1] * t2[1] >= maxTurn) out.push(s2);
      }
    }
    this._cache.set(key, out); return out;
  }
  // Dijkstra over directed states. start: array of states; goal(st)->bool. Returns state list or null.
  route(starts, goal, o = {}) {
    const maxTurn = o.maxTurn ?? MAX_TURN, cost = o.cost || (() => 1), ban = o.ban;
    const g = new Map(), prev = new Map(), h = new Heap();
    for (const s of starts) { g.set(s, 0); h.push(0, s); }
    const done = new Set();
    while (h.size) {
      const s = h.pop(); if (done.has(s)) continue; done.add(s);
      if (goal(s)) { const out = [s]; let c = s; while (prev.has(c)) { c = prev.get(c); out.push(c); } return out.reverse(); }
      for (const s2 of this.next(s, maxTurn)) {
        if (ban && ban.has(s2 >> 1)) continue;
        const e2 = this.edges[s2 >> 1];
        const t = this.poly(s).t1, t2 = this.poly(s2).t0, turn = 1 - (t[0] * t2[0] + t[1] * t2[1]);
        const ng = g.get(s) + e2.L * cost(e2) + 30 * turn;
        if (ng < (g.get(s2) ?? Infinity)) { g.set(s2, ng); prev.set(s2, s); h.push(ng, s2); }
      }
    }
    return null;
  }

  // ----- platform tracks -----
  buildTracks() {
    const z = 200, rows = [];
    for (const e of this.edges) {
      const p = e.poly.p;
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1];
        if ((a[1] - z) * (b[1] - z) <= 0 && a[1] !== b[1]) {
          const x = a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]);
          if (x > -1950 && x < -1450 && !e.tunnel) rows.push({ x, e });
          break;
        }
      }
    }
    rows.sort((a, b) => b.x - a.x);
    this.tracks = [null];
    rows.forEach((r, i) => {
      const chain = this.trackChain(r.e);
      this.tracks.push({ no: i + 1, x200: r.x, e0: r.e.id, chain });
    });
  }
  // edges that make up one platform track: walk from the edge at z=200 both ways, preferring same-name / straightest
  trackChain(e0) {
    const chain = [e0.id], name = e0.name;
    const walk = (st) => {
      for (let k = 0; k < 6; k++) {
        const opts = this.next(st, Math.cos(25 * Math.PI / 180)); if (!opts.length) return;
        let pick = opts.find(s => this.edges[s >> 1].name === name && name && /虹桥站/.test(name));
        if (!pick) {
          let bd = -2; const t = this.poly(st).t1;
          for (const s of opts) { const t2 = this.poly(s).t0, d = t[0] * t2[0] + t[1] * t2[1]; if (d > bd) { bd = d; pick = s; } }
        }
        if (chain.includes(pick >> 1)) return;
        const q = this.poly(pick);
        if (Math.abs(q.p[q.p.length - 1][1] - q.p[0][1]) < 30) return;
        chain.push(pick >> 1); st = pick;
        const zz = q.p[q.p.length - 1][1]; if (Math.abs(zz - 200) > 700) return;
      }
    };
    walk(e0.id * 2); walk(e0.id * 2 + 1);
    return chain;
  }
  // edge of platform track `no` that covers height z, found by walking straight along the track from its z=200 edge
  trackEdgeAt(no, z) {
    const t = this.tracks[no], e0 = this.edges[t.e0], sgn = z > 200 ? 1 : -1;
    const pe = e => e.poly.p, covers = e => { const p = pe(e); let lo = Infinity, hi = -Infinity; for (const q of p) { lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1]); } return z >= lo && z <= hi; };
    if (covers(e0)) return e0.id;
    let st = e0.id * 2; { const p = e0.poly.p; if ((p[p.length - 1][1] - p[0][1]) * sgn < 0) st ^= 1; }
    for (let k = 0; k < 8; k++) {
      let best = -1, bd = Math.cos(14 * Math.PI / 180); const t1 = this.poly(st).t1;
      for (const s2 of this.next(st, bd)) { const t2 = this.poly(s2).t0; if (t2[1] * sgn <= 0) continue; const d = t1[0] * t2[0] + t1[1] * t2[1]; if (d > bd) { bd = d; best = s2; } }
      if (best < 0) return -1;
      st = best; if (covers(this.edges[st >> 1])) return st >> 1;
    }
    return -1;
  }
  // x on a polyline chain at height z (first crossing)
  xAtZ(eid, z) {
    const p = this.edges[eid].poly.p;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      if ((a[1] - z) * (b[1] - z) <= 0 && a[1] !== b[1]) return a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]);
    }
    return null;
  }
}

// ---------- geometry helpers ----------
export function polyCurvature(poly, s, h = 14) {
  const a = poly.at(s - h), b = poly.at(s), c = poly.at(s + h);
  const t1x = b[0] - a[0], t1z = b[1] - a[1], t2x = c[0] - b[0], t2z = c[1] - b[1];
  const l1 = Math.hypot(t1x, t1z) || 1, l2 = Math.hypot(t2x, t2z) || 1;
  const cr = (t1x * t2z - t1z * t2x) / (l1 * l2), dt = (t1x * t2x + t1z * t2z) / (l1 * l2);
  const ang = Math.atan2(Math.abs(cr), dt);
  return ang / h; // 1/R
}

// ---------- path helpers ----------
// Concatenate directed states into one polyline. a0 trims the start of the first state.
// spans[k] = { st, eid, a, b, from, to } with arcs measured on the result (a < 0 for a trimmed first state).
export function pathFrom(net, states, a0 = 0) {
  const pts = [], idx = [];
  states.forEach((st, i) => {
    const po = net.poly(st), sl = i === 0 && a0 > 0 ? po.slice(a0, po.L) : po.p;
    let i0 = -1, i1 = -1;
    sl.forEach((q, j) => {
      const l = pts[pts.length - 1];
      if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.02) pts.push([q[0], q[1]]);
      if (j === 0) i0 = pts.length - 1;
      i1 = pts.length - 1;
    });
    idx.push([i0, i1]);
  });
  const poly = new Poly(pts);
  const spans = states.map((st, i) => {
    const a = poly.cum[idx[i][0]] - (i === 0 ? a0 : 0), b = poly.cum[idx[i][1]];
    return { st, eid: st >> 1, a, b, from: net.from(st), to: net.to(st) };
  });
  return { states, spans, poly, L: poly.L };
}

// first arc where the polyline crosses height z (null when it never does)
export function arcAtZ(poly, z) {
  const p = poly.p;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i][1], b = p[i + 1][1];
    if (a !== b && (a - z) * (b - z) <= 0) return poly.cum[i] + (z - a) / (b - a) * (poly.cum[i + 1] - poly.cum[i]);
  }
  return null;
}
