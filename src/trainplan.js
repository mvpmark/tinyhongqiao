// Hongqiao HSR station: turns 12306 timetable entries into physically routed, conflict-free train movements.
// Pure JS (no DOM / three) so it can be unit-tested in node.
import { RailNet, pathFrom, arcAtZ, polyCurvature } from './rails.js';

export const CAR = 25, NOSE = 26.5;
export const trainLength = n => 2 * NOSE + CAR * (n - 2);

const INF = 1e12;
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rnd = (s, k) => (hash(s + '#' + k) % 10000) / 10000;

// ---------- timetable entries ----------
const sec = (hm, day = 0) => { if (!hm) return null; const [h, m] = hm.split(':').map(Number); return day * 86400 + h * 3600 + m * 60; };
// fixture (12306 get-train-route-stations) -> compact entries around the hub
export function entriesFromFixture(fix, tLo, tHi, hub = '上海虹桥') {
  const out = [];
  for (const tr of fix.trains) {
    const i = tr.stops.findIndex(s => s[0] === hub); if (i < 0) continue;
    const [, arr, dep, day] = tr.stops[i], last = i === tr.stops.length - 1;
    const a = i > 0 ? sec(arr, day) : null, t = last ? null : sec(dep || arr, day);
    const ref = a ?? t; if (ref == null || ref < tLo || ref > tHi) continue;
    out.push({
      c: tr.code, f: tr.flags || [], o: tr.stops[0][0], d: tr.stops[tr.stops.length - 1][0],
      pv: tr.stops.slice(0, i).reverse().map(s => s[0]).slice(0, 6), nx: tr.stops.slice(i + 1).map(s => s[0]).slice(0, 6), a, t,
    });
  }
  return out.sort((x, y) => (x.a ?? x.t) - (y.a ?? y.t));
}

// ---------- which of the four lines a train uses ----------
const LINE = new Map();
const reg = (line, s) => s.trim().split(/\s+/).forEach(n => LINE.set(n, line));
reg('jh', `昆山南 苏州北 无锡东 常州北 丹阳北 镇江南 南京南 仙林 句容西 滁州 滁州北 定远 蚌埠南 宿州东 徐州东 枣庄 滕州东 曲阜东 泰安 济南西 德州东 沧州西 天津南 天津西 廊坊 北京南 北京西 北京朝阳 石家庄 保定东
  合肥南 合肥 六安 肥东 巢湖东 武汉 汉口 武昌 孝感北 麻城北 黄冈东 宜昌东 襄阳东 恩施 重庆北 重庆西 成都东 成都南 遂宁 南充北 郑州东 洛阳龙门 西安北 兰州西 商丘 开封北 许昌东 漯河西 太原南 青岛北 济南 烟台 威海 潍坊北 淄博
  淮安 宿迁 连云港 芜湖 马鞍山东 铜陵北 池州 安庆西 黄山北`);
reg('hn', `安亭西 安亭北 太仓 常熟 张家港 南通西 南通 如皋 海安 姜堰 泰州 江都 淮安东 盐城 观音机场 苏州 苏州园区 无锡 常州 丹阳 镇江 南京 惠山 阳山 戚墅堰 唯亭 花桥 昆山 阳澄湖 望亭 汤山 无锡新区 新丰 奔牛`);
reg('hk', `上海南 上海松江 松江南 金山北 嘉善南 嘉兴南 海宁西 桐乡 杭州东 杭州西 杭州南 余杭 德清 富阳西 桐庐 建德 大洋 兰溪东 千岛湖 绍兴北 诸暨 义乌 金华 金华南 永康南 丽水 衢州 常山 江山 上饶 玉山南 鹰潭北 宁波 余姚北 慈溪
  台州 温岭 乐清 温州南 温州 福鼎 宁德 福州 福州南 莆田 泉州 厦门北 厦门 漳州 龙岩 三明北 南平北 武夷山东 汕头 潮汕 惠州南 深圳北 深圳 广州南 东莞 韶关 清远 南昌西 南昌 九江 景德镇北 弋阳 长沙南 株洲西 衡阳东 郴州西 岳阳东 益阳 怀化南 贵阳北 凯里南 昆明南 曲靖北 桂林北 南宁东 柳州`);
reg('hs', `练塘 汾湖 苏州南 盛泽 南浔 湖州东 湖州 长兴 安吉 宣城 宁国`);
export const SIDE = { jh: 'N', hn: 'N', hk: 'S', hs: 'S' };
export const LINE_ZH = { jh: '京沪高铁', hn: '沪宁城际', hk: '沪杭高铁', hs: '沪苏湖高铁' };
// 昆山南 / 安亭 are shared by the 京沪 and 沪宁 corridors, so they only decide when no later station does
const SHARED = new Set(['昆山南', '安亭北', '安亭西']);
export const classify = names => {
  let weak = null;
  for (const n of names) { const l = LINE.get(n); if (!l) continue; if (!SHARED.has(n)) return l; weak = weak || l; }
  return weak;
};

// ---------- vehicle type and consist (illustrative, derived deterministically from the train code) ----------
export function pickType(code, flags) {
  const g = code[0], r = rnd(code, 'type'), smart = flags.includes('智能动车组'), fx = flags.includes('复兴号');
  if (g === 'G') {
    if (smart) return { type: r < 0.5 ? 'CR400AF-Z' : 'CR400BF-Z', n: 16 };
    if (fx) return r < 0.4 ? { type: 'CR400AF', n: r < 0.1 ? 8 : 16 } : r < 0.8 ? { type: 'CR400BF', n: r < 0.5 ? 8 : 16 } : { type: 'CR300AF', n: 8 };
    return r < 0.4 ? { type: 'CRH380A', n: 16 } : r < 0.6 ? { type: 'CRH380B', n: 16 } : r < 0.75 ? { type: 'CRH380B', n: 8 } : { type: 'CRH2A', n: 8 };
  }
  if (g === 'D') return fx ? { type: 'CR300AF', n: 8 } : { type: r < 0.6 ? 'CRH2A' : 'CRH380A', n: 8 };
  return r < 0.5 ? { type: 'CRH2A', n: 8 } : { type: 'CRH380A', n: 8 };
}

// ---------- speed profile ----------
const V_FAR = 44, V_THROAT = 20, V_PLAT = 12, V_MIN = 7, A_ACC = 0.5, A_DEC = 0.6, A_LAT = 0.6, DS = 4;
const zoneCap = z => (z > -100 && z < 440 ? V_PLAT : z > -900 && z < 1200 ? V_THROAT : V_FAR);

// head speed over arcs s0..s1 of `path`; v0 = start speed, v1 = end speed (Infinity = free). T = seconds since start.
function makeProfile(path, s0, s1, v0, v1) {
  const n = Math.max(3, Math.ceil((s1 - s0) / DS) + 1), step = (s1 - s0) / (n - 1);
  const S = new Float64Array(n), V = new Float64Array(n), T = new Float64Array(n), tmp = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const s = s0 + i * step; S[i] = s;
    let c = zoneCap(path.at(s, tmp)[1]);
    const k = polyCurvature(path, s, 20); if (k > 1e-4) c = Math.min(c, Math.max(V_MIN, Math.sqrt(A_LAT / k)));
    V[i] = c;
  }
  V[0] = Math.min(v0, V[0]);
  for (let i = 0; i < n - 1; i++) V[i + 1] = Math.min(V[i + 1], Math.sqrt(V[i] * V[i] + 2 * A_ACC * step));
  if (v1 < Infinity) V[n - 1] = Math.min(V[n - 1], v1);
  for (let i = n - 2; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] * V[i + 1] + 2 * A_DEC * step));
  if (v0 === 0) V[0] = 0;
  for (let i = 0; i < n - 1; i++) T[i + 1] = T[i] + 2 * step / Math.max(V[i] + V[i + 1], 0.5);
  return { S, V, T, n, step, dur: T[n - 1] };
}
// head arc and speed `tau` seconds after the profile start
function profAt(p, tau, out) {
  const { S, V, T, n } = p;
  if (tau <= 0) { out[0] = S[0]; out[1] = V[0]; return out; }
  if (tau >= T[n - 1]) { out[0] = S[n - 1]; out[1] = V[n - 1]; return out; }
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= tau) lo = m; else hi = m; }
  const dt = tau - T[lo], a = (V[lo + 1] * V[lo + 1] - V[lo] * V[lo]) / (2 * p.step);
  out[0] = S[lo] + V[lo] * dt + 0.5 * a * dt * dt; out[1] = V[lo] + a * dt; return out;
}
// time since profile start at which the head reaches arc s
function tAtS(p, s) {
  const { S, T, n } = p;
  if (s <= S[0]) return 0; if (s >= S[n - 1]) return T[n - 1];
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
  return T[lo] + (T[lo + 1] - T[lo]) * (s - S[lo]) / (S[lo + 1] - S[lo]);
}

// ---------- occupancy (block sections + junction nodes) ----------
const BLK = 250, MARGIN = 15, FOUL = 90, CLOSE = 2.2;
// head runs over prof starting at absolute time t0; body trails L behind the head
function moveOcc(out, path, prof, t0, L) {
  const S0 = prof.S[0], S1 = prof.S[prof.n - 1], tEnd = t0 + prof.dur;
  const tOf = s => (s <= S0 ? t0 : s >= S1 ? tEnd : t0 + tAtS(prof, s));
  for (const sp of path.spans) {
    const len = sp.b - sp.a, dir = sp.st & 1;
    for (let m = 0; m * BLK < len; m++) {
      const f0 = m * BLK, f1 = Math.min(len, f0 + BLK), lo = dir ? len - f1 : f0, hi = dir ? len - f0 : f1;
      const gs = sp.a + lo, ge = sp.a + hi;
      if (ge + L <= S0 + 0.01 || gs > S1 + 0.01) continue;
      out.push(['e' + sp.eid + ':' + m, tOf(gs), ge + L >= S1 ? tEnd : tOf(ge + L)]);
    }
  }
  for (let k = 0; k < path.spans.length - 1; k++) {
    const arc = path.spans[k].b; if (arc > S1 + 0.01 || arc + L + FOUL <= S0 + 0.01) continue;
    out.push(['n' + path.spans[k].to, tOf(arc), arc + L + FOUL >= S1 ? tEnd : tOf(arc + L + FOUL)]);
  }
}
// Track pieces that lie on top of each other without being linked (doubled OSM ways) must share one reservation key;
// crossings at an angle (flyovers) and neighbouring parallel tracks stay separate, pieces that merely meet at a switch are
// covered by the junction keys and their fouling margin.
function blockAliases(net) {
  const parent = new Map(), nB = e => Math.max(1, Math.ceil(e.L / BLK));
  const find = k => { let r = k; while (parent.get(r) !== r) r = parent.get(r); return r; };
  for (const e of net.edges) for (let m = 0; m < nB(e); m++) { const k = 'e' + e.id + ':' + m; parent.set(k, k); }
  const grid = new Map(), cell = (x, z) => Math.floor(x / CLOSE) + ',' + Math.floor(z / CLOSE);
  for (const e of net.edges) for (let s = 0; ; s = Math.min(e.L, s + 4)) {
    const p = e.poly.at(s), c = cell(p[0], p[1]); let a = grid.get(c); if (!a) grid.set(c, a = []);
    a.push({ e, s, x: p[0], z: p[1], tx: p[2], tz: p[3], m: Math.min(Math.floor(s / BLK), nB(e) - 1) });
    if (s >= e.L) break;
  }
  const dn = (e, s, n) => (e.a === n ? s : e.L - s);
  const hits = new Map();
  for (const [c, A] of grid) {
    const [cx, cz] = c.split(',').map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const B = grid.get((cx + dx) + ',' + (cz + dz)); if (!B) continue;
      for (const p of A) for (const q of B) {
        if (p.e.id >= q.e.id || Math.hypot(p.x - q.x, p.z - q.z) >= CLOSE || Math.abs(p.tx * q.tx + p.tz * q.tz) < 0.97 || (+p.e.layer || 0) !== (+q.e.layer || 0)) continue;
        const shared = [p.e.a, p.e.b].filter(n => n === q.e.a || n === q.e.b);
        if (shared.some(n => dn(p.e, p.s, n) < FOUL || dn(q.e, q.s, n) < FOUL)) continue;
        const k = 'e' + p.e.id + ':' + p.m + '|e' + q.e.id + ':' + q.m; hits.set(k, (hits.get(k) || 0) + 1);
      }
    }
  }
  let unions = 0;
  for (const [k, n] of hits) {
    if (n < 4) continue;
    const [a, b] = k.split('|'), ra = find(a), rb = find(b);
    if (ra !== rb) { parent.set(ra, rb); unions++; }
  }
  return { root: k => (parent.has(k) ? find(k) : k), unions };
}

// standing train with head at arc sh
function staticOcc(out, path, sh, L, lo, hi) {
  const t = sh - L;
  for (const sp of path.spans) {
    const len = sp.b - sp.a, dir = sp.st & 1;
    for (let m = 0; m * BLK < len; m++) {
      const f0 = m * BLK, f1 = Math.min(len, f0 + BLK), a = dir ? len - f1 : f0, b = dir ? len - f0 : f1;
      if (sp.a + b <= t || sp.a + a >= sh) continue;
      out.push(['e' + sp.eid + ':' + m, lo, hi]);
    }
  }
  for (let k = 0; k < path.spans.length - 1; k++) { const arc = path.spans[k].b; if (arc > t - FOUL && arc < sh) out.push(['n' + path.spans[k].to, lo, hi]); }
}

// ---------- the planner ----------
const END_XY = {
  jh: { in: [-2748.7, -3618.6], out: [-2753.7, -3617.2] }, hn: { in: [-2646.3, -3480.6], out: [-2648.8, -3475.2] },
  hk: { in: [-245.8, 5393.7], out: [-241.6, 5391.5] }, hs: { in: [-1464.3, 3109.9], out: [-1460.2, 3108.3] },
};
const DEPOT_XY = [[-3047.9, -3970.5], [-2591, -3490.1], [-2258, -3159], [-3052.1, -3967.6], [-2354.8, -3251.7]];
// when a line pair has no physical route to any platform, another line of the same side is used (the far end is out of sight anyway)
const ALT = { jh: ['hn'], hn: ['jh'], hk: ['hs'], hs: ['hk'] };
const STOP_PAD = 18, MIN_DWELL = 120, MIN_REV_DWELL = 240;

export class Plan {
  constructor(osm, entries) {
    const net = this.net = new RailNet(osm);
    this.ends = {};
    for (const k in END_XY) this.ends[k] = { in: net.nearestNode(...END_XY[k].in, 30), out: net.nearestNode(...END_XY[k].out, 30) };
    this.depots = DEPOT_XY.map(p => net.nearestNode(p[0], p[1], 30));
    this.plat = this.platforms(osm.platforms);
    this.alias = blockAliases(net);
    this.geoCache = new Map(); this.occ = new Map(); this.free = new Array(31).fill(-INF);
    this.stats = { svc: 0, shifted: 0, forced: 0, unknownLine: [] };
    this.services = this.plan(entries);
  }

  // per-track platform z extents from the OSM platform polygons ("a-b" serves tracks a and b)
  platforms(list) {
    const pl = [];
    list.slice(0, 16).forEach((p, i) => {
      const nums = ((p.tags && (p.tags.name || p.tags.ref)) || '').match(/\d+/g) || [];
      let z0 = Infinity, z1 = -Infinity; for (const q of p.ring) { z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
      for (const n of nums) pl[+n] = { z0, z1, name: nums.length > 1 ? nums.join('-') : nums[0], i };
    });
    return pl;
  }

  startStates(node) { return this.net.nodes[node].e.map(eid => eid * 2 + (this.net.edges[eid].a === node ? 0 : 1)); }

  // entry / exit node for a place key ('jh' | 'hn' | 'hk' | 'hs' | 'D0'..'D4')
  place(key, entering) {
    if (key[0] === 'D') return this.depots[+key.slice(1)];
    return this.ends[key][entering ? 'in' : 'out'];
  }

  // route + speed profiles for one (entry, exit, track, consist) combination; null when infeasible
  geometry(g) {
    const key = `${g.arr}|${g.dep}|${g.no}|${g.n}`; if (this.geoCache.has(key)) return this.geoCache.get(key);
    const r = this.buildGeometry(g); this.geoCache.set(key, r); return r;
  }
  buildGeometry(g) {
    const { net } = this, L = trainLength(g.n), pl = this.plat[g.no]; if (!pl) return null;
    const south = g.dirArr === 'S', zStop = south ? pl.z1 - STOP_PAD : pl.z0 + STOP_PAD;
    const eid = net.trackEdgeAt(g.no, zStop); if (eid < 0) return null;
    const e = net.edges[eid], p = e.poly.p, up = p[p.length - 1][1] > p[0][1];
    const goal = eid * 2 + (south === up ? 0 : 1), la = arcAtZ(net.poly(goal), zStop); if (la == null) return null;
    const nodeIn = this.place(g.arr, true), nodeOut = this.place(g.dep, false);
    const rA = net.route(this.startStates(nodeIn), s => s === goal); if (!rA) return null;
    const v0 = g.arr[0] === 'D' ? 0 : V_FAR, vEnd = g.dep[0] === 'D' ? 0 : Infinity;
    const toOut = s => net.to(s) === nodeOut;
    if (g.dirArr === g.dirDep) {
      const rD = net.route([goal], toOut); if (!rD) return null;
      const A = pathFrom(net, rA.concat(rD.slice(1))), sStop = A.spans[rA.length - 1].a + la;
      return { L, A, B: A, sStop, sB0: sStop, rev: false, pa: makeProfile(A.poly, 0, sStop, v0, 0), pb: makeProfile(A.poly, sStop, A.L, 0, vEnd) };
    }
    // reversal: the old tail becomes the new head and the train backs out along the reversed arrival path
    const A = pathFrom(net, rA), k = rA.length - 1, sStop = A.spans[k].a + la, sTail = sStop - L;
    let j = k; while (j > 0 && A.spans[j].a > sTail) j--;
    const back = []; for (let i = k; i > j; i--) back.push(A.states[i] ^ 1);
    const rB = net.route([A.states[j] ^ 1], toOut); if (!rB) return null;
    const B = pathFrom(net, back.concat(rB), A.spans[k].b - A.spans[k].a - la);
    return { L, A, B, sStop, sB0: L, rev: true, pa: makeProfile(A.poly, 0, sStop, v0, 0), pb: makeProfile(B.poly, L, B.L, 0, vEnd) };
  }

  // block reservations of one (geometry, arrival, departure) option; the movement parts are cached relative to their start
  occupancy(geo, tArr, tDep) {
    if (!geo.oa) {
      geo.oa = []; moveOcc(geo.oa, geo.A, geo.pa, 0, geo.L);
      geo.ob = []; moveOcc(geo.ob, geo.B, geo.pb, 0, geo.L);
      geo.os = []; staticOcc(geo.os, geo.A, geo.sStop, geo.L, 0, 0);
      for (const o of [geo.oa, geo.ob, geo.os]) for (const r of o) r[0] = this.alias.root(r[0]);
    }
    const out = [], ta = tArr - geo.pa.dur;
    for (const [k, lo, hi] of geo.oa) out.push([k, lo + ta, hi + ta]);
    for (const [k] of geo.os) out.push([k, tArr, tDep]);
    for (const [k, lo, hi] of geo.ob) out.push([k, lo + tDep, hi + tDep]);
    return out;
  }
  conflicts(iv) {
    for (const [k, lo, hi] of iv) {
      const l = this.occ.get(k); if (!l) continue;
      for (let i = 0; i < l.length; i += 2) if (lo < l[i + 1] + MARGIN && l[i] < hi + MARGIN) return true;
    }
    return false;
  }
  // total seconds of overlap with already reserved blocks (used to pick the least bad option when nothing is free)
  overlap(iv) {
    let sum = 0;
    for (const [k, lo, hi] of iv) {
      const l = this.occ.get(k); if (!l) continue;
      for (let i = 0; i < l.length; i += 2) { const o = Math.min(hi, l[i + 1]) - Math.max(lo, l[i]); if (o > -MARGIN) sum += o + MARGIN; }
    }
    return sum;
  }
  commit(iv) { for (const [k, lo, hi] of iv) { let l = this.occ.get(k); if (!l) this.occ.set(k, l = []); l.push(lo, hi); } }

  plan(entries) {
    const list = [];
    for (const e of entries) {
      const s = this.describe(e); if (s) list.push(s);
    }
    // platform tracks that few kinds of service can use (the 沪宁↔沪杭 through trains) are kept free for them
    const dem = new Array(31).fill(0);
    for (const s of list) {
      s.cands = this.candidates(s); s.nt = new Set(s.cands.map(c => c.no)).size;
      for (const no of new Set(s.cands.map(c => c.no))) dem[no] += 1 / s.nt;
    }
    const top = Math.max(...dem, 1); this.dem = dem.map(d => d / top);
    list.sort((x, y) => (x.nt <= 3 ? 0 : 1) - (y.nt <= 3 ? 0 : 1) || x.nomArr - y.nomArr || x.id - y.id);
    for (const s of list) { this.place1(s); delete s.cands; }
    this.stats.svc = list.length;
    list.sort((x, y) => x.tArr - y.tArr);
    return list;
  }

  // every feasible (track, entry, exit) combination for a service
  candidates(s) {
    const depotOrder = [0, 1, 2, 3, 4].sort((a, b) => hash(s.code + a) - hash(s.code + b));
    const arrKeys = s.kind === 'orig' ? depotOrder.map(i => 'D' + i) : [s.lineA, ...ALT[s.lineA]];
    const depKeys = s.kind === 'term' ? depotOrder.map(i => 'D' + i) : [s.lineD, ...ALT[s.lineD]];
    const out = [];
    for (const [ak, dk] of this.pairsFor(s, arrKeys, depKeys)) for (let no = 1; no <= 30; no++) {
      const geo = this.geometry({ arr: ak, dep: dk, no, n: s.n, dirArr: s.dirArr, dirDep: s.dirDep }); if (geo) out.push({ no, ak, dk, geo });
    }
    return out;
  }

  describe(e) {
    const arrives = e.a != null, departs = e.t != null; if (!arrives && !departs) return null;
    const known = (a, b) => classify(a) || classify(b);
    let lineA = arrives ? known(e.pv, [e.o]) : null, lineD = departs ? known(e.nx, [e.d]) : null;
    if (arrives && !lineA) { lineA = lineD ? (SIDE[lineD] === 'N' ? 'hk' : 'jh') : 'jh'; this.stats.unknownLine.push(e.pv[0] || e.o); }
    if (departs && !lineD) { lineD = lineA ? (SIDE[lineA] === 'N' ? 'hk' : 'jh') : 'hk'; this.stats.unknownLine.push(e.nx[0] || e.d); }
    const { type, n } = pickType(e.c, e.f);
    const kind = arrives && departs ? 'thru' : arrives ? 'term' : 'orig';
    const dirArr = !arrives ? 'S' : SIDE[lineA] === 'N' ? 'S' : 'N';       // travel direction on arrival (S = towards +z)
    const dirDep = !departs ? 'N' : SIDE[lineD] === 'N' ? 'N' : 'S';
    return {
      id: hash(e.c) % 100000, code: e.c, flags: e.f, o: e.o, d: e.d, kind, type, n, L: trainLength(n), a: e.a, t: e.t,
      lineA, lineD, dirArr, dirDep, rev: dirArr !== dirDep, nomArr: e.a ?? e.t - 1500,
      tArr: 0, tDep: 0, track: 0, shiftArr: 0, shiftDep: 0,
    };
  }

  // (tArr, tDep) options, cheapest first. Shifts are the timetable adjustments the planner may make (positive = late, as in real
  // operation); the standing time of terminating services and the preparation of originating ones are not timetable items.
  variants(s) {
    const v = [], seen = new Set(), minDwell = s.rev ? MIN_REV_DWELL : MIN_DWELL;
    const add = (a, d) => { const k = a + '|' + d; if (!seen.has(k)) { seen.add(k); v.push([a, d]); } };
    const late = [0, 30, 60, 90, 120, 150, 180, 240, 300, 360, 450, 600, 780, 960];
    const both = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, 180, 240, 300, 360, 450, 600, 780, 960];
    if (s.kind === 'thru') {
      const a = s.a, t = Math.max(s.t, a + minDwell), a0 = s.rev ? Math.min(a, t - MIN_REV_DWELL) : a, cand = [];
      for (const dA of [0, -30, -60, -120, -180, -240, ...late.slice(1)]) for (const dD of late) cand.push([dA, dD]);
      cand.sort((x, y) => (Math.abs(x[0]) + x[1]) - (Math.abs(y[0]) + y[1]) || Math.abs(x[0]) - Math.abs(y[0]));
      for (const [dA, dD] of cand) { const ta = a0 + dA; add(ta, Math.max(t + dD, ta + minDwell)); }
    } else if (s.kind === 'term') {
      const dw = Math.max(minDwell, 540 + Math.round(rnd(s.code, 'dw') * 300));
      for (const dA of both) for (let d = 0; d <= 1800; d += 60) add(s.a + dA, s.a + dA + dw + d);
    } else {
      const pr = 1200 + Math.round(rnd(s.code, 'pr') * 900);
      for (const dD of late) {
        const t = s.t + dD;
        add(t - pr, t);
        for (let d = 120; d <= 1500; d += 120) { add(t - pr - d, t); if (pr - d >= 600) add(t - pr + d, t); }
      }
    }
    return v;
  }

  // entry/exit pairs worth trying: the timetable's own lines when some platform can be reached, otherwise a same-side alternative
  pairsFor(s, arrKeys, depKeys) {
    const rank = (k, list) => (k[0] === 'D' ? 0 : list.indexOf(k)), ok = [];
    for (const ak of arrKeys) for (const dk of depKeys) {
      let any = false;
      for (let no = 1; no <= 30 && !any; no++) any = !!this.geometry({ arr: ak, dep: dk, no, n: s.n, dirArr: s.dirArr, dirDep: s.dirDep });
      if (any) ok.push([ak, dk, rank(ak, arrKeys) + rank(dk, depKeys)]);
    }
    const best = Math.min(...ok.map(p => p[2]));
    return ok.filter(p => p[2] === best).map(p => [p[0], p[1]]);
  }

  place1(s) {
    const cands = s.cands || this.candidates(s), variants = this.variants(s);
    const SCARCE = 1500;
    let best = null;
    for (let vi = 0; vi < variants.length && !best; vi++) {
      const [tArr, tDep] = variants[vi];
      const key = new Map(); for (const c of cands) if (!key.has(c.no)) key.set(c.no, Math.max(this.free[c.no], tArr - 5400) + SCARCE * this.dem[c.no] + rnd(s.code, 't' + c.no) * 40);
      const order = cands.slice().sort((x, y) => key.get(x.no) - key.get(y.no));
      for (const c of order) {
        const iv = this.occupancy(c.geo, tArr, tDep);
        if (this.conflicts(iv)) continue;
        best = { ...c, iv, tArr, tDep, vi }; break;
      }
    }
    if (!best && cands.length) { // nothing free: take the least overlapping of the cheapest options and count it
      let low = Infinity;
      for (let vi = 0; vi < Math.min(variants.length, 40); vi++) for (const c of cands) {
        const [tArr, tDep] = variants[vi], iv = this.occupancy(c.geo, tArr, tDep), o = this.overlap(iv);
        if (o < low) { low = o; best = { ...c, iv, tArr, tDep, vi: -1 }; }
      }
      this.stats.forced++;
    }
    if (!best) { s.track = 0; return; }
    this.commit(best.iv);
    s.track = best.no; s.platform = this.plat[best.no].name; s.geo = best.geo; s.forced = best.vi < 0;
    s.tArr = best.tArr; s.tDep = best.tDep;
    s.shiftArr = s.a != null ? best.tArr - s.a : 0; s.shiftDep = s.t != null ? best.tDep - s.t : 0;
    s.tA0 = best.tArr - best.geo.pa.dur; s.tB1 = best.tDep + best.geo.pb.dur;
    s.entry = best.ak; s.exit = best.dk;
    this.free[best.no] = best.tDep;
    if (s.shiftArr || s.shiftDep) this.stats.shifted++;
  }

  // head arc / speed of service s at time t. phase: 0 not yet there, 1 arriving, 2 standing, 3 departing, 4 gone
  state(s, t, out = {}) {
    const geo = s.geo, tmp = this._tmp || (this._tmp = [0, 0]);
    if (!geo || t < s.tA0) { out.phase = 0; return out; }
    if (t > s.tB1) { out.phase = 4; return out; }
    if (t <= s.tArr) { profAt(geo.pa, t - s.tA0, tmp); out.phase = 1; out.path = geo.A.poly; out.s = tmp[0]; out.v = tmp[1]; return out; }
    if (t <= s.tDep) { out.phase = 2; out.path = geo.A.poly; out.s = geo.sStop; out.v = 0; return out; }
    profAt(geo.pb, t - s.tDep, tmp); out.phase = 3; out.path = geo.B.poly; out.s = tmp[0]; out.v = tmp[1]; return out;
  }
}
