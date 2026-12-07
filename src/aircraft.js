import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from './env.js';
import { shadowMaterial } from './world.js';
import { paintLivery, paintFin, windowMask, AIRLINES } from './livery.js';

// ---------------------------------------------------------------------------
// Parametric airliners. Model space: ground at y=0, forward = -z, starboard = +x,
// origin at the nose gear contact point. Everything in metres.
// ---------------------------------------------------------------------------
const NB = { R: 1.98, h0: 3.55, nose: 5.6, tail: 11.2, wheel: 0.57, nwheel: 0.37, bogie: false, track: 7.6, wingY: -0.62 };
const WB = { wheel: 0.63, nwheel: 0.53, bogie: true, wingY: -0.62 };
export const TYPES = {
  A319: { ...NB, name: 'A319', L: 33.84, nG: 5.07, mG: 16.1,
    wing: { span: 34.1, le: 11.0, c0: 7.4, k: 0.34, ck: 4.2, ct: 1.55, sw: 27.5, dih: 5.5, tip: 'fence' },
    eng: { x: 5.75, r: 1.0, len: 4.3, fwd: 0.68, gap: 0.25 }, vt: { h: 6.2, c0: 5.9, ct: 1.9, sw: 40, back: 9.6 }, ht: { span: 12.45, c0: 3.7, ct: 1.4, sw: 32, back: 6.2 } },
  A320: { ...NB, name: 'A320', L: 37.57, nG: 5.07, mG: 17.71,
    wing: { span: 35.8, le: 12.6, c0: 7.4, k: 0.34, ck: 4.2, ct: 1.55, sw: 27.5, dih: 5.5, tip: 'sharklet' },
    eng: { x: 5.75, r: 1.0, len: 4.3, fwd: 0.68, gap: 0.25 }, vt: { h: 5.9, c0: 5.9, ct: 1.9, sw: 40, back: 9.6 }, ht: { span: 12.45, c0: 3.7, ct: 1.4, sw: 32, back: 6.2 } },
  A20N: { ...NB, name: 'A320neo', L: 37.57, nG: 5.07, mG: 17.71,
    wing: { span: 35.8, le: 12.6, c0: 7.4, k: 0.34, ck: 4.2, ct: 1.55, sw: 27.5, dih: 5.5, tip: 'sharklet' },
    eng: { x: 5.75, r: 1.16, len: 4.8, fwd: 0.78, gap: 0.12, neo: true }, vt: { h: 5.9, c0: 5.9, ct: 1.9, sw: 40, back: 9.6 }, ht: { span: 12.45, c0: 3.7, ct: 1.4, sw: 32, back: 6.2 } },
  A321: { ...NB, name: 'A321', L: 44.51, nG: 5.07, mG: 21.97,
    wing: { span: 35.8, le: 16.87, c0: 7.5, k: 0.34, ck: 4.3, ct: 1.55, sw: 27.5, dih: 5.5, tip: 'sharklet' },
    eng: { x: 5.75, r: 1.0, len: 4.3, fwd: 0.68, gap: 0.25 }, vt: { h: 5.9, c0: 5.9, ct: 1.9, sw: 40, back: 9.6 }, ht: { span: 12.45, c0: 3.7, ct: 1.4, sw: 32, back: 6.2 } },
  A21N: { ...NB, name: 'A321neo', L: 44.51, nG: 5.07, mG: 21.97,
    wing: { span: 35.8, le: 16.87, c0: 7.5, k: 0.34, ck: 4.3, ct: 1.55, sw: 27.5, dih: 5.5, tip: 'sharklet' },
    eng: { x: 5.75, r: 1.16, len: 4.8, fwd: 0.78, gap: 0.12, neo: true }, vt: { h: 5.9, c0: 5.9, ct: 1.9, sw: 40, back: 9.6 }, ht: { span: 12.45, c0: 3.7, ct: 1.4, sw: 32, back: 6.2 } },
  B738: { ...NB, name: '737-800', L: 39.47, R: 1.88, h0: 2.78, nose: 5.2, tail: 11.5, nG: 3.9, mG: 19.5, track: 5.72, wheel: 0.56, nwheel: 0.34,
    wing: { span: 34.3, le: 14.4, c0: 7.6, k: 0.36, ck: 4.4, ct: 1.25, sw: 27.5, dih: 6, tip: 'blended' },
    eng: { x: 4.9, r: 0.94, len: 4.1, fwd: 0.92, gap: -0.62, flat: true }, vt: { h: 7.2, c0: 6.6, ct: 1.6, sw: 37, back: 10.3, dorsal: true }, ht: { span: 14.35, c0: 3.9, ct: 1.3, sw: 32, back: 6.8 } },
  C919: { ...NB, name: 'C919', L: 38.9, nG: 5.2, mG: 19.2, nose: 5.9,
    wing: { span: 35.8, le: 14.3, c0: 7.6, k: 0.35, ck: 4.4, ct: 1.45, sw: 27, dih: 5, tip: 'winglet' },
    eng: { x: 5.9, r: 1.12, len: 4.7, fwd: 0.78, gap: 0.15, neo: true }, vt: { h: 6.4, c0: 6.2, ct: 2.0, sw: 38, back: 10.0 }, ht: { span: 13.2, c0: 3.8, ct: 1.4, sw: 31, back: 6.4 } },
  A333: { ...WB, name: 'A330-300', L: 63.66, R: 2.82, h0: 4.95, nose: 8.2, tail: 17.5, nG: 5.6, mG: 31.0, track: 10.7,
    wing: { span: 57.4, le: 24.4, c0: 12.5, k: 0.33, ck: 7.3, ct: 2.7, sw: 33.5, dih: 5.6, tip: 'a330' },
    eng: { x: 9.6, r: 1.5, len: 5.8, fwd: 0.7, gap: 0.35 }, vt: { h: 9.0, c0: 9.4, ct: 3.1, sw: 44, back: 15.0 }, ht: { span: 19.4, c0: 5.6, ct: 2.0, sw: 33, back: 10.6 } },
  B789: { ...WB, name: '787-9', L: 62.81, R: 2.94, h0: 5.05, nose: 8.0, tail: 16.5, nG: 5.6, mG: 31.2, track: 9.8,
    wing: { span: 60.1, le: 24.6, c0: 12.8, k: 0.32, ck: 7.5, ct: 1.5, sw: 34, dih: 6.5, tip: 'raked' },
    eng: { x: 9.9, r: 1.62, len: 6.0, fwd: 0.7, gap: 0.35, chevron: true }, vt: { h: 9.3, c0: 9.0, ct: 3.0, sw: 42, back: 14.6 }, ht: { span: 19.8, c0: 5.4, ct: 1.8, sw: 34, back: 10.2 } },
};

// ---------- small geometry builder ----------
class G {
  constructor() { this.p = []; this.c = []; this.i = []; }
  v(x, y, z, col) { this.p.push(x, y, z); this.c.push(col.r, col.g, col.b); return this.p.length / 3 - 1; }
  t(a, b, c) { this.i.push(a, b, c); }
  geo(fix = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (fix && signedVolume(this.p, this.i) < 0) for (let k = 0; k < this.i.length; k += 3) { const t = this.i[k + 1]; this.i[k + 1] = this.i[k + 2]; this.i[k + 2] = t; }
    g.setIndex(this.i); g.computeVertexNormals();
    return g;
  }
}
function signedVolume(p, idx) {
  let v = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v;
}
// recentre before volume test so open/offset pieces still get a meaningful sign
function closedPiece(build) {
  const g = new G(); build(g);
  let cx = 0, cy = 0, cz = 0; const n = g.p.length / 3;
  for (let k = 0; k < n; k++) { cx += g.p[k * 3]; cy += g.p[k * 3 + 1]; cz += g.p[k * 3 + 2]; }
  cx /= n; cy /= n; cz /= n;
  const q = g.p.map((v, k) => v - [cx, cy, cz][k % 3]);
  if (signedVolume(q, g.i) < 0) for (let k = 0; k < g.i.length; k += 3) { const t = g.i[k + 1]; g.i[k + 1] = g.i[k + 2]; g.i[k + 2] = t; }
  return g.geo(false);
}

// airfoil half-thickness (NACA 4-digit, closed trailing edge)
const afN = 12;
const AF = [];
for (let i = 0; i <= afN; i++) { const x = (1 - Math.cos(Math.PI * i / afN)) / 2; AF.push([x, 5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4) - 5 * 0.0021 * x]); }
function afLoop(st) {
  // st: {p:[x,y,z] leading edge, c chord (+z), t thickness ratio, n thickness dir}
  const pts = [];
  const add = (x, s) => pts.push([st.p[0] + st.n[0] * s * st.c * st.t, st.p[1] + st.n[1] * s * st.c * st.t + (st.camber || 0) * Math.sin(Math.PI * x) * st.c, st.p[2] + x * st.c]);
  for (let i = 0; i <= afN; i++) add(AF[i][0], Math.max(AF[i][1], 0));
  for (let i = afN - 1; i >= 1; i--) add(AF[i][0], -Math.max(AF[i][1], 0));
  return pts;
}
function loft(g, stations, col, mirror = false) {
  const loops = stations.map(afLoop).map(l => mirror ? l.map(p => [-p[0], p[1], p[2]]) : l);
  const m = loops[0].length; const base = [];
  for (const l of loops) { base.push(g.p.length / 3); for (const p of l) g.v(p[0], p[1], p[2], col); }
  for (let s = 0; s < loops.length - 1; s++) for (let j = 0; j < m; j++) {
    const a = base[s] + j, b = base[s] + (j + 1) % m, c = base[s + 1] + j, d = base[s + 1] + (j + 1) % m;
    g.t(a, c, b); g.t(b, c, d);
  }
  for (const k of [0, loops.length - 1]) { // caps
    const l = loops[k]; const cc = l.reduce((a, p) => [a[0] + p[0] / m, a[1] + p[1] / m, a[2] + p[2] / m], [0, 0, 0]);
    const ci = g.v(cc[0], cc[1], cc[2], col);
    for (let j = 0; j < m; j++) g.t(ci, base[k] + (j + 1) % m, base[k] + j);
  }
}
// pieces are built independently, oriented, then merged
function piece(fn) { return closedPiece(fn); }

function wingStations(T) {
  const W = T.wing, s = W.span / 2, y0 = T.h0 + T.wingY * T.R, tw = Math.tan(W.sw * Math.PI / 180), td = Math.tan(W.dih * Math.PI / 180);
  const st = (x, c, t, extra = {}) => ({ p: [x, y0 + x * td, W.le + x * tw - T.nG], c, t, n: [0, 1, 0], camber: 0.012, ...extra });
  const xk = s * W.k;
  const list = [st(0.2, W.c0, 0.15), st(xk, W.ck, 0.125)];
  const tipX = W.tip === 'raked' ? s * 0.9 : s - (['sharklet', 'blended', 'winglet', 'a330'].includes(W.tip) ? 0.25 : 0);
  list.push(st(tipX, W.ct * (W.tip === 'raked' ? 1.9 : 1), 0.10));
  if (W.tip === 'raked') { const x = s; list.push({ ...st(x, W.ct * 0.5, 0.08), p: [x, y0 + x * td + 0.1, W.le + tipX * tw - T.nG + (x - tipX) * Math.tan(55 * Math.PI / 180) + W.ct * 1.2] }); }
  return list;
}
function wingletStations(T, last) {
  const W = T.wing; if (!['sharklet', 'blended', 'winglet', 'a330'].includes(W.tip)) return null;
  const h = { sharklet: 2.43, blended: 2.4, winglet: 2.2, a330: 2.7 }[W.tip];
  const out = [];
  const N = 4;
  for (let i = 1; i <= N; i++) {
    const f = i / N; const ang = f * (W.tip === 'blended' ? 80 : 75) * Math.PI / 180;
    const R = W.tip === 'a330' ? 0.35 : 0.9;
    const dx = R * Math.sin(ang) * (i < N ? 1 : 1) + (W.tip === 'a330' ? 0.05 * f : 0);
    const dy = R * (1 - Math.cos(ang)) + Math.max(0, f - 0.5) * 2 * (h - R);
    const c = last.c * (1 - f * 0.62);
    out.push({ p: [last.p[0] + dx, last.p[1] + dy, last.p[2] + f * (last.c - c) * 0.95 + f * f * 0.6], c, t: 0.09, n: [-Math.sin(ang), Math.cos(ang), 0] });
  }
  return out;
}

// fuselage half-heights at fraction t (top above centre, bottom below centre, half width)
function fusProfile(T, z) {
  const R = T.R, L = T.L;
  if (z < T.nose) {
    const s = z / T.nose, yTip = -0.32 * R;
    const g = Math.pow(1 - Math.pow(1 - s, 2.1), 0.5), gt = Math.pow(1 - Math.pow(1 - s, 2.6), 0.62);
    return { top: yTip + (R - yTip) * gt, bot: yTip - (R + yTip) * g, wid: R * Math.pow(1 - Math.pow(1 - s, 2.2), 0.52) };
  }
  if (z > L - T.tail) {
    const s = (z - (L - T.tail)) / T.tail;
    return { top: R - 0.66 * R * Math.pow(s, 1.9), bot: -R + 1.2 * R * Math.pow(s, 0.85), wid: R * (1 - 0.86 * Math.pow(s, 1.25)) };
  }
  return { top: R, bot: -R, wid: R };
}

function buildFuselage(T) {
  const zs = [];
  for (let i = 0; i <= 16; i++) zs.push(T.nose * Math.pow(i / 16, 1.6));
  for (let i = 1; i < 8; i++) zs.push(T.nose + (T.L - T.tail - T.nose) * i / 8);
  for (let i = 0; i <= 16; i++) zs.push(T.L - T.tail + T.tail * i / 16);
  const SEG = 32; const pos = [], uv = [], idx = [];
  zs.forEach((z, i) => {
    const f = fusProfile(T, z);
    const mid = (f.top + f.bot) / 2, half = (f.top - f.bot) / 2;
    for (let j = 0; j <= SEG; j++) {
      const th = j / SEG * Math.PI * 2;
      // slightly squared section
      const sx = Math.sin(th), cy = -Math.cos(th);
      pos.push(f.wid * sx, T.h0 + mid + half * cy, z - T.nG);
      uv.push(z / T.L, j / SEG);
    }
  });
  // tail cap
  const last = zs.length;
  const fz = fusProfile(T, T.L);
  for (let j = 0; j <= SEG; j++) { pos.push(0, T.h0 + (fz.top + fz.bot) / 2, T.L - T.nG + 0.05); uv.push(1, j / SEG); }
  for (let i = 0; i < last; i++) for (let j = 0; j < SEG; j++) {
    const a = i * (SEG + 1) + j, b = a + 1, c = a + SEG + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  // orient outward
  const cx = [0, T.h0, T.L / 2 - T.nG];
  const q = pos.map((v, k) => v - cx[k % 3]);
  if (signedVolume(q, idx) < 0) for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function lathe(profile, seg, col, r, len, at, g) {
  // profile [[radius, axial]] normalised; axis along +z starting at `at`
  const base = g.p.length / 3; const m = profile.length;
  for (let j = 0; j <= seg; j++) {
    const a = j / seg * Math.PI * 2;
    for (const [pr, pa] of profile) g.v(at[0] + Math.cos(a) * pr * r, at[1] + Math.sin(a) * pr * r, at[2] + pa * len, col);
  }
  for (let j = 0; j < seg; j++) for (let k = 0; k < m - 1; k++) {
    const a = base + j * m + k, b = a + 1, c = a + m, d = c + 1;
    g.t(a, c, b); g.t(b, c, d);
  }
}

const C = c => new THREE.Color(c);
function buildBody(T) {
  const grey = C('#d7dbe0'), dark = C('#2b2e33'), metal = C('#9fa5ab'), lgrey = C('#e4e7ea');
  const parts = [];
  const W = T.wing;
  // wings
  const ws = wingStations(T); const wl = wingletStations(T, ws[ws.length - 1]);
  for (const mir of [false, true]) {
    parts.push(piece(g => loft(g, ws, grey, mir)));
    if (wl) parts.push(piece(g => loft(g, [ws[ws.length - 1], ...wl], lgrey, mir)));
    if (W.tip === 'fence') parts.push(piece(g => { const t = ws[ws.length - 1]; loft(g, [{ ...t, c: t.c * 0.9, t: 0.06, n: [-1, 0, 0] }, { p: [t.p[0] + 0.02, t.p[1] + 0.75, t.p[2] + 0.2], c: 0.6, t: 0.06, n: [-1, 0, 0] }], lgrey, mir); }));
    // flap-track fairings
    for (const f of [0.3, 0.5, 0.68]) {
      const x = W.span / 2 * f, s = ws[0], k = ws[1], tip = ws[2];
      const a = f < W.k ? (x - s.p[0]) / (k.p[0] - s.p[0]) : (x - k.p[0]) / (tip.p[0] - k.p[0]);
      const A = f < W.k ? s : k, B = f < W.k ? k : tip;
      const le = A.p.map((v, i) => v + (B.p[i] - v) * a), c = A.c + (B.c - A.c) * a;
      parts.push(piece(g => loft(g, [{ p: [le[0] - 0.12, le[1] - 0.18, le[2] + c * 0.55], c: c * 0.75, t: 0.25, n: [0, 1, 0] }, { p: [le[0] + 0.12, le[1] - 0.18, le[2] + c * 0.55], c: c * 0.75, t: 0.25, n: [0, 1, 0] }], metal, mir)));
    }
  }
  // belly fairing
  parts.push(piece(g => {
    const z0 = W.le - T.nG - 1.0, z1 = W.le - T.nG + W.c0 + 1.4, y = T.h0 - T.R * 0.62;
    const st = [];
    for (let i = 0; i <= 6; i++) { const f = i / 6, z = z0 + (z1 - z0) * f, w = T.R * 0.98 * Math.pow(Math.sin(Math.PI * f), 0.35); st.push({ p: [-w, y - 0.25 * Math.sin(Math.PI * f), z], c: 0.001, w }); }
    const SEG = 10; const base = [];
    for (const s of st) { base.push(g.p.length / 3); for (let j = 0; j <= SEG; j++) { const a = Math.PI * j / SEG; g.v(-Math.cos(a) * s.w, s.p[1] - Math.sin(a) * 0.55 * T.R * (s.w / T.R), s.p[2], lgrey); } }
    for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < SEG; j++) { const a = base[i] + j, b = a + 1, c = base[i + 1] + j, d = c + 1; g.t(a, c, b); g.t(b, c, d); }
  }));
  // horizontal tail
  const H = T.ht, hz = T.L - H.back - T.nG, hy = T.h0 + 0.05 * T.R, tws = Math.tan(H.sw * Math.PI / 180), td = Math.tan(6 * Math.PI / 180);
  for (const mir of [false, true]) parts.push(piece(g => loft(g, [
    { p: [0.1, hy, hz], c: H.c0, t: 0.11, n: [0, 1, 0] },
    { p: [H.span / 2, hy + H.span / 2 * td, hz + H.span / 2 * tws], c: H.ct, t: 0.09, n: [0, 1, 0] }], grey, mir)));
  // engines (core cone, fan, pylon) — nacelle shell is separate (airline colour)
  const E = T.eng; const engs = [];
  for (const sx of [1, -1]) {
    const x = E.x * sx;
    const wy = T.h0 + T.wingY * T.R + E.x * Math.tan(W.dih * Math.PI / 180);
    const wle = W.le + E.x * Math.tan(W.sw * Math.PI / 180) - T.nG;
    const cy = wy - E.r - E.gap - (E.flat ? -E.r * 0.0 : 0) - (E.flat ? 0 : 0);
    const cyy = E.flat ? wy - E.r * 0.72 : cy;
    const z0 = wle - E.len * E.fwd;
    engs.push({ x, y: cyy, z: z0, wy, wle });
    const g = new G();
    lathe([[0.58, 0.88], [0.5, 1.1], [0.2, 1.27], [0.0, 1.3]], 14, C('#6f747a'), E.r, E.len, [x, cyy, z0], g);
    // fan face
    { const base = g.p.length / 3; const ci = g.v(x, cyy, z0 + E.len * 0.14, dark); for (let j = 0; j <= 16; j++) { const a = j / 16 * Math.PI * 2; g.v(x + Math.cos(a) * E.r * 0.86, cyy + Math.sin(a) * E.r * 0.86, z0 + E.len * 0.16, dark); } for (let j = 0; j < 16; j++) g.t(ci, base + 1 + j, base + 2 + j); }
    // spinner
    lathe([[0.0, 0.07], [0.18, 0.12], [0.26, 0.17]], 10, C('#cfd2d5'), E.r, E.len, [x, cyy, z0], g);
    parts.push(g.geo(false).toNonIndexed());
    // pylon
    parts.push(piece(gg => loft(gg, [
      { p: [x - 0.18, cyy + E.r * 0.55, z0 + E.len * 0.25], c: E.len * 0.85 + (wle - z0 - E.len * 0.85 + W.c0 * 0.45), t: 0.05, n: [1, 0, 0] },
      { p: [x - 0.18, wy + 0.1, z0 + E.len * 0.42], c: (wle - z0 - E.len * 0.42) + W.c0 * 0.4, t: 0.05, n: [1, 0, 0] }], lgrey)));
  }
  // vertical fin dorsal fillet (737)
  return { geo: mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p).map(p => { p.deleteAttribute('uv'); return p; })), engs };
}

function buildNacelles(T, engs) {
  const E = T.eng; const g = new G(); const w = C('#ffffff');
  for (const e of engs) {
    const prof = E.chevron
      ? [[0.84, 0.25], [0.86, 0.03], [0.95, 0], [1.0, 0.05], [1.03, 0.25], [1.0, 0.58], [0.9, 0.82], [0.78, 0.94], [0.74, 0.96]]
      : E.neo ? [[0.85, 0.22], [0.87, 0.03], [0.96, 0], [1.0, 0.06], [1.02, 0.3], [0.99, 0.6], [0.88, 0.84], [0.72, 0.95]]
        : [[0.84, 0.25], [0.86, 0.04], [0.95, 0], [1.0, 0.06], [1.03, 0.26], [1.0, 0.55], [0.9, 0.78], [0.66, 0.9]];
    lathe(prof, 22, w, E.r, E.len, [e.x, e.y, e.z], g);
  }
  const geo = g.geo(false);
  if (E.flat) { // 737 "hamster pouch": flatten the bottom of the intake
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) for (const e of engs) if (Math.abs(p.getX(i) - e.x) < E.r * 1.2) { const dy = p.getY(i) - e.y; if (dy < -E.r * 0.72) p.setY(i, e.y - E.r * 0.72 - (dy + E.r * 0.72) * 0.25); }
    geo.computeVertexNormals();
  }
  return geo;
}

function buildFin(T) {
  const V = T.vt, z0 = T.L - V.back - T.nG;
  const f = fusProfile(T, T.L - V.back + V.c0 * 0.5);
  const y0 = T.h0 + f.top - 0.35, tw = Math.tan(V.sw * Math.PI / 180);
  const st = [
    { p: [0, y0 - 0.4, z0], c: V.c0, t: 0.11, n: [1, 0, 0] },
    { p: [0, y0 + V.h, z0 + V.h * tw], c: V.ct, t: 0.09, n: [1, 0, 0] },
  ];
  const geo = piece(g => loft(g, st, C('#ffffff')));
  // UV from the fin's side projection
  const p = geo.attributes.position; const uv = new Float32Array(p.count * 2);
  const zmin = z0, zmax = z0 + V.h * tw + V.ct;
  for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getZ(i) - zmin) / (zmax - zmin); uv[i * 2 + 1] = THREE.MathUtils.clamp((p.getY(i) - y0) / V.h, 0, 1); }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.deleteAttribute('color');
  const meta = { zmin, zmax, h: V.h, tw, c0: V.c0, ct: V.ct };
  // dorsal fillet for 737 (part of fin so it takes the fin colour)
  return { geo, meta, y0 };
}

function buildGear(T) {
  const tyre = C('#25272a'), strut = C('#c3c8cd'), hub = C('#8d9399');
  const parts = [];
  const cyl = (r, h, x, y, z, col, axis = 'y', seg = 12) => {
    const g = new THREE.CylinderGeometry(r, r, h, seg); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2);
    g.translate(x, y, z); const n = g.attributes.position.count; const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); parts.push(g.toNonIndexed());
  };
  const belly = T.h0 - T.R * 0.85;
  // nose gear
  cyl(0.11, belly - T.nwheel, 0, (belly + T.nwheel) / 2, 0, strut);
  for (const s of [-1, 1]) { cyl(T.nwheel, 0.26, s * 0.3, T.nwheel, 0, tyre, 'x', 14); cyl(T.nwheel * 0.5, 0.28, s * 0.3, T.nwheel, 0, hub, 'x', 8); }
  // mains
  const mz = T.mG - T.nG; const wingY = T.h0 + T.wingY * T.R;
  for (const s of [-1, 1]) {
    const x = s * T.track / 2;
    cyl(0.17, wingY - T.wheel, x, (wingY + T.wheel) / 2, mz, strut);
    const zs = T.bogie ? [-0.75, 0.75] : [0];
    if (T.bogie) cyl(0.12, 1.8, x, T.wheel, mz, strut, 'z');
    for (const dz of zs) for (const dx of [-0.48, 0.48]) { cyl(T.wheel, 0.38, x + dx, T.wheel, mz + dz, tyre, 'x', 16); cyl(T.wheel * 0.55, 0.4, x + dx, T.wheel, mz + dz, hub, 'x', 8); }
  }
  // wing-body centre gear for none; door panels omitted
  return mergeGeometries(parts);
}

// ---------- materials with haze ----------
export function hazeify(m, scale = 1.45) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uHaze: U.uHaze, uHazeC: U.uHazeC, uHazeR: U.uHazeR });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWpH;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 hp_ = vec4(transformed,1.);\n#ifdef USE_INSTANCING\nhp_ = instanceMatrix*hp_;\n#endif\nvWpH = (modelMatrix*hp_).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWpH; uniform vec3 uHaze; uniform vec2 uHazeC; uniform vec2 uHazeR;`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
{ vec2 d = (vWpH.xz - uHazeC) / (uHazeR*${scale.toFixed(2)}); float h = smoothstep(0.8, 1.15, length(d)); gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, h); }`);
  };
  m.customProgramCacheKey = () => 'haze' + scale;
  return m;
}

// ---------- factory ----------
const geoCache = {}, matCache = {};
export const emissiveMats = [];
function typeGeo(key) {
  if (geoCache[key]) return geoCache[key];
  const T = TYPES[key];
  const fus = buildFuselage(T);
  const body = buildBody(T);
  const nac = buildNacelles(T, body.engs);
  const fin = buildFin(T);
  const gear = buildGear(T);
  const strip = g => { const c = g.index ? g.toNonIndexed() : g.clone(); for (const k of Object.keys(c.attributes)) if (k !== 'position') c.deleteAttribute(k); return c; };
  const shadow = mergeGeometries([strip(fus), strip(body.geo), strip(nac), strip(fin.geo)]);
  const gearShadow = strip(gear);
  const ws = wingStations(T); const tip = ws[ws.length - 1];
  const wl = wingletStations(T, tip);
  const tipP = wl ? wl[0].p : tip.p;
  const lights = {
    navL: [-tipP[0], tipP[1] + 0.1, tipP[2] + 0.2], navR: [tipP[0], tipP[1] + 0.1, tipP[2] + 0.2],
    tail: [0, T.h0 + 0.3 * T.R, T.L - T.nG + 0.2],
    bTop: [0, T.h0 + T.R + 0.15, T.wing.le - T.nG + T.wing.c0 * 0.4], bBot: [0, T.h0 - T.R - 0.15, T.wing.le - T.nG + T.wing.c0 * 0.3],
    landL: [-(T.R + 1.2), T.h0 + T.wingY * T.R - 0.2, T.wing.le - T.nG + (T.R + 1.2) * Math.tan(T.wing.sw * Math.PI / 180) + 0.3],
    landR: [(T.R + 1.2), T.h0 + T.wingY * T.R - 0.2, T.wing.le - T.nG + (T.R + 1.2) * Math.tan(T.wing.sw * Math.PI / 180) + 0.3],
    taxi: [0, T.nwheel * 2.3, -0.3],
  };
  return (geoCache[key] = { T, fus, body: body.geo, nac, fin, gear, shadow, gearShadow, lights, mask: null });
}
function maskTex(key) {
  const tg = typeGeo(key);
  if (!tg.mask) { tg.mask = new THREE.CanvasTexture(windowMask(tg.T)); tg.mask.flipY = false; tg.mask.anisotropy = 4; }
  return tg.mask;
}
const bodyMat = hazeify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }));
const gearMat = hazeify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
function fusMat(key, al, special, reg) {
  const k = key + '|' + al + '|' + (special || '') + '|' + (special ? reg : '');
  if (matCache[k]) return matCache[k];
  const T = TYPES[key];
  const tex = new THREE.CanvasTexture(paintLivery(T, al, special, reg)); tex.flipY = false; tex.anisotropy = 8;
  const m = hazeify(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.08, emissive: 0xffd49a, emissiveMap: maskTex(key), emissiveIntensity: 0 }));
  emissiveMats.push(m);
  return (matCache[k] = m);
}
function finMat(key, al, special) {
  const k = 'fin|' + key + '|' + al + '|' + (special || '');
  if (matCache[k]) return matCache[k];
  const tg = typeGeo(key);
  const tex = new THREE.CanvasTexture(paintFin(tg.fin.meta, al, special)); tex.anisotropy = 8;
  return (matCache[k] = hazeify(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.08 })));
}
function nacMat(al, special) {
  const k = 'nac|' + al + '|' + (special || '');
  if (matCache[k]) return matCache[k];
  const a = AIRLINES[al] || AIRLINES._;
  return (matCache[k] = hazeify(new THREE.MeshStandardMaterial({ color: special && /天合/.test(special) ? '#c9cdd2' : a.eng, roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide })));
}
let shadowMat = null, shadowMatAir = null;

export class Aircraft3D {
  constructor(key, airline, special, reg) {
    const tg = typeGeo(key); this.tg = tg; this.T = tg.T;
    this.root = new THREE.Group();
    this.pivot = new THREE.Group(); this.pivot.position.set(0, 0, tg.T.mG - tg.T.nG);
    this.inner = new THREE.Group(); this.inner.position.set(0, 0, -(tg.T.mG - tg.T.nG));
    this.root.add(this.pivot); this.pivot.add(this.inner);
    const fm = fusMat(key, airline, special, reg);
    this.meshes = [
      new THREE.Mesh(tg.fus, fm), new THREE.Mesh(tg.body, bodyMat), new THREE.Mesh(tg.nac, nacMat(airline, special)),
      new THREE.Mesh(tg.fin.geo, finMat(key, airline, special)),
    ];
    this.gear = new THREE.Mesh(tg.gear, gearMat);
    for (const m of this.meshes) this.inner.add(m);
    this.inner.add(this.gear);
    shadowMat ||= shadowMaterial(1);
    this.shadow = new THREE.Mesh(tg.shadow, shadowMat); this.shadow.renderOrder = -55; this.shadow.frustumCulled = false;
    this.gearShadow = new THREE.Mesh(tg.gearShadow, shadowMat); this.gearShadow.renderOrder = -55; this.gearShadow.frustumCulled = false;
    this.inner.add(this.shadow, this.gearShadow);
    this.lightsLocal = tg.lights;
    this.root.rotation.order = 'YXZ';
  }
  set(x, y, z, hd, pitch = 0, roll = 0, gear = 1) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = -hd;
    this.pivot.rotation.x = pitch; this.pivot.rotation.z = -roll;
    const gv = gear > 0.02; this.gear.visible = gv; this.gearShadow.visible = gv;
    if (gv && gear < 1) { this.gear.scale.y = gear; } else this.gear.scale.y = 1;
  }
  dispose() { this.root.removeFromParent(); }
}

// ---------- aircraft lights (one Points draw for the whole fleet) ----------
export class FleetLights {
  constructor(max = 1400) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.size = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('lsize', new THREE.BufferAttribute(this.size, 1));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */`
        attribute vec3 color; attribute float lsize; varying vec3 vC; uniform float uPix;
        void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
          gl_PointSize = clamp(lsize*uPix/-mv.z, 0.0, 46.0) * step(0.001, lsize); }`,
      fragmentShader: /* glsl */`
        varying vec3 vC;
        void main(){ vec2 d = gl_PointCoord-0.5; float r = length(d)*2.; if(r>1.) discard;
          float core = smoothstep(0.35,0.0,r), halo = pow(1.-r,2.2)*0.55;
          gl_FragColor = vec4(vC*(core+halo) + vec3(core*0.5), 1.); }`,
      uniforms: { uPix: { value: 800 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 6;
    this.n = 0; this.v = new THREE.Vector3();
  }
  begin() { this.n = 0; }
  add(m, p, c, s) {
    if (this.n >= this.max) return;
    const v = this.v.set(p[0], p[1], p[2]).applyMatrix4(m), i = this.n++;
    this.pos[i * 3] = v.x; this.pos[i * 3 + 1] = v.y; this.pos[i * 3 + 2] = v.z;
    this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2]; this.size[i] = s;
  }
  end() {
    for (let i = this.n; i < this.max; i++) this.size[i] = 0;
    this.geo.setDrawRange(0, this.max);
    for (const k of ['position', 'color', 'lsize']) this.geo.attributes[k].needsUpdate = true;
  }
}
