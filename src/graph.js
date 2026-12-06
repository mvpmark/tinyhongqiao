// Taxi network routing (directed-edge A*), path smoothing and speed profiles.
import { onRunway } from './world.js';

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

const TURN_MAX = Math.cos(100 * Math.PI / 180);

export class TaxiGraph {
  constructor(osm, world) {
    this.N = osm.nodes; this.world = world; this.runways = world.runways;
    const n = this.N.length; this.n = n;
    this.adj = Array.from({ length: n }, () => []);
    this.twNode = new Uint8Array(n);
    const add = (a, b, w, line) => this.adj[a].push({ v: b, w, line });
    for (const t of osm.taxiways) {
      for (let i = 0; i < t.ids.length - 1; i++) {
        const a = t.ids[i], b = t.ids[i + 1]; const L = this.d(a, b);
        add(a, b, L, -1); add(b, a, t.oneway ? L * 6 : L, -1);
        this.twNode[a] = this.twNode[b] = 1;
      }
    }
    osm.standLines.forEach((s, li) => {
      for (let i = 0; i < s.length - 1; i++) { const a = s[i], b = s[i + 1]; const L = this.d(a, b); add(a, b, L, li); add(b, a, L, li); }
    });
    this.standNode = new Uint8Array(n);
    for (const s of osm.stands) this.standNode[s.id] = 1;
    // runway centreline nodes
    this.rwy = new Int8Array(n).fill(-1); this.rwyA = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = this.N[i]; if (!p) continue;
      this.runways.forEach((r, ri) => {
        const dx = p[0] - r.S[0], dz = p[1] - r.S[1];
        const a = dx * r.u[0] + dz * r.u[1], b = -dx * r.u[1] + dz * r.u[0];
        if (Math.abs(b) < 4 && a > -10 && a < r.len + 10 && this.adj[i].length) { this.rwy[i] = ri; this.rwyA[i] = a; }
      });
    }
    this.lineOfStand = new Map();
    for (const s of world.stands) {
      const ids = new Set();
      osm.standLines.forEach((l, li) => { if (l[0] === s.node || l[l.length - 1] === s.node) ids.add(li); });
      this.lineOfStand.set(s.node, ids);
    }
  }
  d(a, b) { const p = this.N[a], q = this.N[b]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }
  dir(a, b) { const p = this.N[a], q = this.N[b]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; }

  // starts: [{node, dir:[dx,dz]|null, g}] ; goal(node, dirIn) -> extra cost (>=0) or -1 if not a goal
  route(starts, goal, opts = {}) {
    const { goalStand = -1, hp = null } = opts;
    const goalLines = goalStand >= 0 ? this.lineOfStand.get(goalStand) || new Set() : new Set();
    const K = this.n + 64;
    const g = new Map(), par = new Map(), dirOf = new Map();
    const heap = new Heap();
    const H = v => hp ? Math.hypot(this.N[v][0] - hp[0], this.N[v][1] - hp[1]) : 0;
    starts.forEach((s, i) => {
      const key = (this.n + i) * K + s.node; g.set(key, s.g || 0); dirOf.set(this.n + i, s.dir); heap.push((s.g || 0) + H(s.node), key);
    });
    let best = null, bestCost = Infinity, iter = 0;
    while (heap.size && iter++ < 200000) {
      const key = heap.pop(); const gk = g.get(key);
      const node = key % K, prev = (key - node) / K;
      if (gk + H(node) >= bestCost) break;
      const din = prev >= this.n ? dirOf.get(prev) : this.dir(prev, node);
      const gx = goal(node, din, prev);
      if (gx >= 0 && gk + gx < bestCost) { bestCost = gk + gx; best = key; }
      for (const e of this.adj[node]) {
        const v = e.v; if (v === prev) continue;
        if (this.standNode[v] && v !== goalStand) continue;
        const dv = this.dir(node, v);
        let turn = 0;
        if (din) { const c = din[0] * dv[0] + din[1] * dv[1]; if (c < TURN_MAX) continue; turn = Math.acos(Math.max(-1, Math.min(1, c))); }
        let w = e.w;
        if (e.line >= 0 && !goalLines.has(e.line)) w *= 4;
        if (this.rwy[v] >= 0 && this.rwy[node] === this.rwy[v]) w *= 30;
        else if (this.rwy[v] >= 0 && this.rwy[node] < 0) w += 400;
        w += turn * 18;
        const nk = node * K + v, ng = gk + w;
        if (ng < (g.get(nk) ?? Infinity)) { g.set(nk, ng); par.set(nk, key); heap.push(ng + H(v), nk); }
      }
    }
    if (best == null) return null;
    const nodes = []; let k = best, startIdx = -1;
    while (k != null) {
      const node = k % K, prev = (k - node) / K; nodes.push(node);
      if (prev >= this.n) { startIdx = prev - this.n; break; }
      k = par.get(k);
    }
    nodes.reverse();
    return { nodes, cost: bestCost, start: startIdx };
  }
}

// ---------- path construction ----------
// pts: [{x,z,vmax,R,dec,acc}] -> resampled path with speed profile
export function makePath(input, { v0 = 0, vEnd = 0, reverse = false, latA = 1.0, step = 2 } = {}) {
  const pts = [];
  for (const p of input) { const q = pts[pts.length - 1]; if (q && Math.hypot(p.x - q.x, p.z - q.z) < 0.6) { q.vmax = Math.min(q.vmax, p.vmax); continue; } pts.push({ ...p }); }
  if (pts.length < 2) { const p = pts[0] || input[0]; pts.length = 0; pts.push({ ...p }, { ...p, x: p.x + 0.01 }); }
  // fillet corners
  const f = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.z - a.z), l2 = Math.hypot(c.x - b.x, c.z - b.z);
    const u1 = [(b.x - a.x) / l1, (b.z - a.z) / l1], u2 = [(c.x - b.x) / l2, (c.z - b.z) / l2];
    const th = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
    if (th < 0.035) { f.push(b); continue; }
    const tR = (b.R || 30) * Math.tan(th / 2);
    const t = Math.min(tR, 0.49 * l1, 0.49 * l2);
    const Reff = t / Math.tan(th / 2);
    const vc = Math.max(1.2, Math.sqrt(latA * Reff) * (b.latK || 1));
    const p0 = [b.x - u1[0] * t, b.z - u1[1] * t], p2 = [b.x + u2[0] * t, b.z + u2[1] * t];
    const k = Math.max(2, Math.ceil(th / 0.09));
    for (let j = 0; j <= k; j++) {
      const s = j / k, m = 1 - s;
      f.push({ ...b, x: m * m * p0[0] + 2 * m * s * b.x + s * s * p2[0], z: m * m * p0[1] + 2 * m * s * b.z + s * s * p2[1], vmax: Math.min(b.vmax, vc) });
    }
  }
  f.push(pts[pts.length - 1]);
  // cumulative length
  const cum = [0];
  for (let i = 1; i < f.length; i++) cum.push(cum[i - 1] + Math.hypot(f[i].x - f[i - 1].x, f[i].z - f[i - 1].z));
  const len = cum[cum.length - 1];
  const n = Math.max(2, Math.ceil(len / step) + 1), ds = len / (n - 1);
  const X = new Float32Array(n), Z = new Float32Array(n), V = new Float32Array(n), HD = new Float32Array(n), DEC = new Float32Array(n), ACC = new Float32Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = i * ds;
    while (j < f.length - 2 && cum[j + 1] < s) j++;
    const seg = cum[j + 1] - cum[j] || 1; const t = Math.min(1, Math.max(0, (s - cum[j]) / seg));
    const A = f[j], B = f[j + 1];
    X[i] = A.x + (B.x - A.x) * t; Z[i] = A.z + (B.z - A.z) * t;
    V[i] = Math.min(A.vmax, B.vmax); DEC[i] = Math.min(A.dec ?? 0.7, B.dec ?? 0.7); ACC[i] = A.acc ?? 0.5;
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let h = Math.atan2(X[b] - X[a], -(Z[b] - Z[a]));
    if (reverse) h += Math.PI;
    HD[i] = h;
  }
  // speed profile
  V[0] = Math.min(V[0], v0); 
  for (let i = 1; i < n; i++) V[i] = Math.min(V[i], Math.sqrt(V[i - 1] ** 2 + 2 * ACC[i] * ds));
  V[n - 1] = Math.min(V[n - 1], vEnd);
  for (let i = n - 2; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] ** 2 + 2 * DEC[i] * ds));
  if (v0 > 0) V[0] = Math.max(V[0], Math.min(v0, V[1] + 0.5));
  return { X, Z, V, HD, n, ds, len, reverse, iv: [] };
}

export function samplePath(P, s, out) {
  const f = Math.max(0, Math.min(P.n - 1.0001, s / P.ds)); const i = Math.floor(f), t = f - i;
  out.x = P.X[i] + (P.X[i + 1] - P.X[i]) * t; out.z = P.Z[i] + (P.Z[i + 1] - P.Z[i]) * t;
  let h0 = P.HD[i], h1 = P.HD[i + 1]; let dh = h1 - h0; dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI;
  out.hd = h0 + dh * t; out.v = P.V[i] + (P.V[i + 1] - P.V[i]) * t;
  return out;
}

// runway-zone intervals along a path
export function runwayIntervals(P, runways, margin = 60) {
  const iv = [];
  runways.forEach((r, ri) => {
    let s0 = -1;
    for (let i = 0; i < P.n; i++) {
      const inside = onRunway(r, [P.X[i], P.Z[i]], r.width / 2 + margin);
      if (inside && s0 < 0) s0 = i * P.ds;
      if ((!inside || i === P.n - 1) && s0 >= 0) { iv.push({ ri, s0, s1: inside ? P.len : i * P.ds, end: inside }); s0 = -1; }
    }
  });
  return iv.sort((a, b) => a.s0 - b.s0);
}
