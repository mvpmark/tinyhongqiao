import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shadowMaterial } from './world.js';
import { hazeify, emissiveMats } from './aircraft.js';
import { U } from './env.js';

// ---------------------------------------------------------------------------
// Procedural high-speed EMUs. Car frame: origin at floor centre, rail top y = 0, forward +z, up +y, +x = train left.
// One texture atlas per type: mid car in U 0..0.5, head car in U 0.5..1. V runs bottom centre -> +x side -> roof ridge (0.5)
// -> -x side -> bottom centre, with the vertical side wall getting most of the resolution.
// ---------------------------------------------------------------------------
export const HEAD_L = 26.5, MID_L = 25, BOGIE = 8.75;
const TEX_W = 2048, TEX_H = 384, FLOOR = 0.42, DK = '#1b2027', GLASS = '#0d141c';

const FAM = {
  hi: { H: 4.05, prof: [[0, .42], [1.05, .42], [1.42, .48], [1.60, .64], [1.68, 1.0], [1.68, 1.30], [1.68, 2.95], [1.60, 3.30], [1.38, 3.68], [.95, 3.92], [.45, 4.03], [0, 4.05]] },
  lo: { H: 3.70, prof: [[0, .42], [1.05, .42], [1.45, .48], [1.62, .64], [1.69, 1.0], [1.69, 1.30], [1.69, 2.75], [1.62, 3.05], [1.40, 3.38], [.95, 3.58], [.45, 3.68], [0, 3.70]] },
};

// we: width roll-off exponent, dr/dp: how far and how steeply the roofline drops towards the tip
export const SPEC = {
  'CR400AF': { zh: '复兴号 CR400AF', fam: 'hi', nose: { L: 9.5, we: 2.1, dr: 2.0, dp: 1.6 , rear: 0.40}, body: '#eef0f2', roof: '#d3d9df', skirt: '#39424f', win: [1.52, 2.56], ww: [1.5, 0.5],
    bands: [[0.98, 1.34, '#c8161d'], [1.40, 1.46, '#d9a441']] },
  'CR400BF': { zh: '复兴号 CR400BF', fam: 'hi', nose: { L: 9.5, we: 1.85, dr: 2.1, dp: 1.55 , rear: 0.40}, body: '#eef0f2', roof: '#d3d9df', skirt: '#39424f', win: [1.52, 2.56], ww: [1.5, 0.5],
    bands: [[0.98, 1.34, '#d8a33a'], [1.40, 1.46, '#8e1b20']] },
  'CR400AF-Z': { zh: '智能复兴号 CR400AF-Z', fam: 'hi', nose: { L: 9.5, we: 2.1, dr: 2.0, dp: 1.6 , rear: 0.40}, body: '#d9dee4', roof: '#c3cad2', skirt: '#333c49', win: [1.52, 2.56], ww: [1.5, 0.5],
    bands: [[0.98, 1.34, '#c8161d'], [1.40, 1.46, '#2d8fd5']] },
  'CR400BF-Z': { zh: '智能复兴号 CR400BF-Z', fam: 'hi', nose: { L: 9.5, we: 1.85, dr: 2.1, dp: 1.55 , rear: 0.40}, body: '#d9dee4', roof: '#c3cad2', skirt: '#333c49', win: [1.52, 2.56], ww: [1.5, 0.5],
    bands: [[0.98, 1.34, '#d8a33a'], [1.40, 1.46, '#2d8fd5']] },
  'CR300AF': { zh: '复兴号 CR300AF', fam: 'hi', nose: { L: 8.5, we: 2.3, dr: 1.9, dp: 1.6 , rear: 0.40}, body: '#f0f2f4', roof: '#d5dbe0', skirt: '#3a4350', win: [1.52, 2.56], ww: [1.5, 0.5],
    bands: [[0.98, 1.34, '#2d8fd5'], [1.40, 1.46, '#17408b']] },
  'CRH380A': { zh: '和谐号 CRH380A', fam: 'lo', nose: { L: 9.0, we: 1.8, dr: 1.9, dp: 1.5 , rear: 0.36}, body: '#eceff2', roof: '#d0d6dc', skirt: '#2a3550', win: [1.50, 2.52], ww: [1.92, 0.14],
    bands: [[0.95, 1.43, '#17408b']] },
  'CRH380B': { zh: '和谐号 CRH380B', fam: 'lo', nose: { L: 7.5, we: 2.6, dr: 1.6, dp: 1.7 , rear: 0.34}, body: '#eceff2', roof: '#d0d6dc', skirt: '#26365a', win: [1.50, 2.52], ww: [1.5, 0.5],
    bands: [[1.00, 1.07, '#1f56a8'], [1.15, 1.22, '#1f56a8']] },
  'CRH2A': { zh: '和谐号 CRH2A', fam: 'lo', nose: { L: 6.0, we: 3.0, dr: 1.3, dp: 1.8 , rear: 0.30}, body: '#eef0f2', roof: '#d3d9df', skirt: '#3a4350', win: [1.50, 2.52], ww: [1.4, 0.55],
    bands: [[1.00, 1.40, '#1c4e9d'], [1.46, 1.51, '#17408b']] },
};

// ---------- cross-section ----------
function chaikin(pts, it) {
  for (let k = 0; k < it; k++) {
    const o = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      o.push([.75 * a[0] + .25 * b[0], .75 * a[1] + .25 * b[1]], [.25 * a[0] + .75 * b[0], .25 * a[1] + .75 * b[1]]);
    }
    o.push(pts[pts.length - 1]); pts = o;
  }
  return pts;
}
const ringCache = {};
function ringOf(key) {
  if (ringCache[key]) return ringCache[key];
  const fam = FAM[key], half = chaikin(fam.prof, 2), m = half.length, cum = new Float64Array(m);
  let acc = 0;
  for (let i = 1; i < m; i++) {
    const a = half[i - 1], b = half[i], ym = (a[1] + b[1]) / 2;
    acc += Math.hypot(b[0] - a[0], b[1] - a[1]) * (ym < 0.95 ? 0.25 : ym > fam.H - 1.0 ? 0.45 : 1);
    cum[i] = acc;
  }
  const vh = i => 0.5 * cum[i] / acc, pts = [];
  for (let i = 0; i < m; i++) pts.push({ x: half[i][0], y: half[i][1], v: vh(i) });
  for (let i = m - 2; i >= 0; i--) pts.push({ x: -half[i][0], y: half[i][1], v: 1 - vh(i) });
  const ys = [], vs = [];
  for (let i = 0; i < m; i++) { if (i && half[i][1] <= half[i - 1][1] + 1e-6) continue; ys.push(half[i][1]); vs.push(vh(i)); }
  const Vh = y => {
    if (y <= ys[0]) return vs[0];
    for (let i = 1; i < ys.length; i++) if (y <= ys[i]) return vs[i - 1] + (vs[i] - vs[i - 1]) * (y - ys[i - 1]) / (ys[i] - ys[i - 1]);
    return vs[vs.length - 1];
  };
  const X = y => { for (let i = 1; i < m; i++) if (half[i][1] > half[i - 1][1] + 1e-6 && y <= half[i][1]) return half[i - 1][0] + (half[i][0] - half[i - 1][0]) * (y - half[i - 1][1]) / (half[i][1] - half[i - 1][1]); return 0; };
  return (ringCache[key] = { pts, H: fam.H, Vh, X });
}

// ---------- geometry ----------
const noseShape = (nz, u, H) => ({
  ws: Math.max(0.11, Math.sqrt(Math.max(0, 1 - Math.pow(u, nz.we)))),
  yt: H - nz.dr * Math.pow(u, nz.dp) - 0.5 * Math.pow(u, 8),
  yb: FLOOR - 0.12 * u * u,
});
const SWATCH = [0.25, 0.004];
function darkUV(g) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, SWATCH[0], SWATCH[1]); return g; }

function undercarriage(len) {
  const parts = [];
  for (const z of [-BOGIE, BOGIE]) {
    for (const sx of [-1, 1]) for (const dz of [-1.25, 1.25]) {
      const w = new THREE.CylinderGeometry(0.46, 0.46, 0.14, 12); w.rotateZ(Math.PI / 2); w.translate(sx * 0.7175, 0.46, z + dz); parts.push(darkUV(w));
    }
    for (const dz of [-1.25, 1.25]) { const a = new THREE.CylinderGeometry(0.07, 0.07, 1.5, 6); a.rotateZ(Math.PI / 2); a.translate(0, 0.46, z + dz); parts.push(darkUV(a)); }
    const f = new THREE.BoxGeometry(2.2, 0.26, 2.9); f.translate(0, 0.52, z); parts.push(darkUV(f));
  }
  const eq = new THREE.BoxGeometry(2.5, 0.28, len * 0.4); eq.translate(0, 0.30, 0); parts.push(darkUV(eq));
  return parts;
}

export function buildCarGeometry(spec, head) {
  const R = ringOf(spec.fam), H = R.H, np = R.pts.length;
  const Lc = head ? HEAD_L : MID_L, zmin = -Lc / 2, zmax = Lc / 2, U0 = head ? 0.5 : 0;
  const Uz = z => U0 + 0.5 * (z - zmin) / Lc;
  const full = z => ({ z, ws: 1, yt: H, yb: FLOOR }), st = [full(zmin)];
  if (!head) st.push(full(zmax));
  else {
    const Ln = spec.nose.L, z0 = zmax - Ln, N = 30; st.push(full(z0));
    for (let k = 1; k <= N; k++) { const u = Math.sin(Math.PI / 2 * k / N); st.push({ z: z0 + Ln * u, ...noseShape(spec.nose, u, H) }); }
  }
  const pos = [], uv = [], idx = [];
  const place = (s, p) => pos.push(p.x * s.ws, s.yb + (p.y - FLOOR) / (H - FLOOR) * (s.yt - s.yb), s.z);
  for (const s of st) for (const p of R.pts) { place(s, p); uv.push(Uz(s.z), p.v); }
  for (let k = 0; k < st.length - 1; k++) for (let j = 0; j < np - 1; j++) {
    const a = k * np + j, b = a + 1, d = (k + 1) * np + j, c = d + 1; idx.push(a, b, d, b, c, d);
  }
  const cap = (s, dir, at) => {
    const cu = at ? at[0] : Uz(s.z), cv = at ? at[1] : SWATCH[1], base = pos.length / 3;
    pos.push(0, (s.yb + s.yt) / 2, s.z); uv.push(cu, cv);
    for (const p of R.pts) { place(s, p); uv.push(cu, cv); }
    for (let j = 0; j < np - 1; j++) dir > 0 ? idx.push(base, base + 1 + j, base + 2 + j) : idx.push(base, base + 2 + j, base + 1 + j);
  };
  cap(st[0], -1); cap(st[st.length - 1], 1, head ? [0.998, R.Vh(2.0)] : null);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return mergeGeometries([g, ...undercarriage(Lc)]);
}

// thin bar between two points of the y-z plane
function bar(parts, y0, z0, y1, z1, th) {
  const L = Math.hypot(y1 - y0, z1 - z0), g = new THREE.BoxGeometry(th, L, th);
  g.rotateX(Math.atan2(z1 - z0, y1 - y0)); g.translate(0, (y0 + y1) / 2, (z0 + z1) / 2); parts.push(g);
}
export function buildPantograph(H) {
  const parts = [], ht = 5.3 - H, z = 4;
  for (const sx of [-0.8, 0.8]) { const g = new THREE.BoxGeometry(0.16, 0.34, 0.16); g.translate(sx, H + 0.17, z); parts.push(g); }
  { const g = new THREE.BoxGeometry(1.9, 0.08, 0.55); g.translate(0, H + 0.38, z); parts.push(g); }
  bar(parts, H + 0.4, z - 0.3, H + ht * 0.55, z + 0.95, 0.09);
  bar(parts, H + ht * 0.55, z + 0.95, H + ht, z - 0.1, 0.08);
  { const g = new THREE.BoxGeometry(1.95, 0.07, 0.14); g.translate(0, H + ht, z - 0.1); parts.push(g); }
  for (const sx of [-0.95, 0.95]) { const g = new THREE.BoxGeometry(0.05, 0.14, 0.34); g.translate(sx, H + ht + 0.02, z - 0.1); parts.push(g); }
  return mergeGeometries(parts);
}

// ---------- livery ----------
const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); const c = k => Math.max(0, Math.min(255, Math.round(((n >> k) & 255) * f))); return `rgb(${c(16)},${c(8)},${c(0)})`; };
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export function paintTrain(spec, emi) {
  const S = emi ? 0.5 : 1, W = TEX_W * S, Hh = TEX_H * S, R = ringOf(spec.fam), H = R.H, sh = H - 1.0;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d');
  g.fillStyle = emi ? '#000' : DK; g.fillRect(0, 0, W, Hh);
  for (const head of [false, true]) {
    const Lc = head ? HEAD_L : MID_L, ppm = W / 2 / Lc, X0 = head ? W / 2 : 0, Ln = head ? spec.nose.L : 0, a0 = Lc - Ln;
    for (const side of [-1, 1]) {
      const Y = h => side < 0 ? Hh * (1 - R.Vh(h)) : Hh * R.Vh(h), X = a => X0 + a * ppm;
      const rect = (a, b, h0, h1, col) => { const y0 = Y(h0), y1 = Y(h1); g.fillStyle = col; g.fillRect(X(a), Math.min(y0, y1), X(b) - X(a), Math.abs(y1 - y0)); };
      const poly = (pts, col) => { g.fillStyle = col; g.beginPath(); pts.forEach(([a, h], i) => i ? g.lineTo(X(a), Y(h)) : g.moveTo(X(a), Y(h))); g.closePath(); g.fill(); };
      const rr = (a, b, h0, h1, r, col) => {
        const x0 = X(a), x1 = X(b), ya = Y(h0), yb = Y(h1), y0 = Math.min(ya, yb), y1 = Math.max(ya, yb), q = Math.min(r * ppm, (x1 - x0) / 2, (y1 - y0) / 2);
        g.fillStyle = col; g.beginPath(); g.moveTo(x0 + q, y0); g.arcTo(x1, y0, x1, y1, q); g.arcTo(x1, y1, x0, y1, q); g.arcTo(x0, y1, x0, y0, q); g.arcTo(x0, y0, x1, y0, q); g.closePath(); g.fill();
      };
      const text = (str, a, h, size, col) => {
        g.save(); g.translate(X(a), Y(h)); if (side > 0) g.rotate(Math.PI);
        g.scale(1, Math.abs(Y(h + 0.5) - Y(h - 0.5)) / ppm); g.font = `bold ${size * ppm}px "Helvetica Neue", Arial, sans-serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col; g.fillText(str, 0, 0); g.restore();
      };
      g.save(); g.beginPath(); g.rect(X0, side < 0 ? Hh / 2 : 0, W / 2, Hh / 2); g.clip();
      const lit = (a, b, h0, h1, r, k) => { g.globalAlpha = 0.6 + 0.4 * hash(Math.round(a * 10) + (head ? 977 : 0), k); rr(a, b, h0, h1, r, '#fff0d0'); g.globalAlpha = 1; };
      const windows = (xa, xb) => {
        const [ww, gap] = spec.ww, n = Math.floor((xb - xa + gap) / (ww + gap)), st = xa + ((xb - xa + gap) - n * (ww + gap)) / 2;
        for (let i = 0; i < n; i++) { const a = st + i * (ww + gap); emi ? lit(a, a + ww, spec.win[0], spec.win[1], 0.14, i) : rr(a, a + ww, spec.win[0], spec.win[1], 0.14, GLASS); }
      };
      const door = a => {
        if (emi) { lit(a - 0.26, a + 0.26, 1.85, 2.7, 0.08, 3); return; }
        rect(a - 0.72, a + 0.72, 0.98, 2.9, shade(spec.body, 0.9));
        rect(a - 0.74, a - 0.70, 0.98, 2.9, '#6b7480'); rect(a + 0.70, a + 0.74, 0.98, 2.9, '#6b7480');
        rr(a - 0.26, a + 0.26, 1.85, 2.7, 0.08, GLASS);
      };
      if (!emi) {
        rect(0, Lc, 0, H + 0.3, spec.body);
        rect(0, Lc, sh, H + 0.3, spec.roof);
        if (head) rect(a0 - 0.3, Lc, sh, H + 0.3, spec.body);
        for (const [h0, h1, c] of spec.bands) rect(0, Lc, h0, h1, c);
        rect(0, Lc, 0.60, 0.95, spec.skirt); rect(0, Lc, 0, 0.60, DK);
        for (const a of head ? [3.0] : [3.0, Lc - 8.0]) { rect(a, a + 5.0, H - 0.58, H + 0.3, shade(spec.roof, 0.88)); rect(a + 0.15, a + 4.85, H - 0.50, H - 0.46, shade(spec.roof, 0.7)); }
      }
      const xb = head ? a0 - 1.6 : Lc - 3.4;
      windows(3.4, xb); door(2.3); if (!head) door(Lc - 2.3);
      if (head && !emi) {
        // windshield and cab side window are laid out in nose space (u along the nose, f = fraction of body height)
        const A = u => a0 + u * Ln, hr = f => FLOOR + f * (H - FLOOR), rear = spec.nose.rear;
        poly([[0.95, .50], [0.80, .53], [0.62, .57], [rear + .03, .60], [rear + .09, .85], [rear + .16, 1.0], [0.95, 1.0]].map(([u, f]) => [A(u), hr(f)]), GLASS);
        poly([[rear - .03, .57], [rear - .28, .50], [rear - .31, .74], [rear - .03, .86]].map(([u, f]) => [A(u), hr(f)]), GLASS);
        rr(A(0.86), A(0.97), hr(.30), hr(.41), 0.12, '#e3e8ee'); rr(A(0.88), A(0.955), hr(.32), hr(.39), 0.06, '#9fb2c6');
        rect(A(0.93), Lc, 0.60, 0.98, spec.skirt);
      }
      if (!emi) {
        // gangway bands (dark rubber hoods) at the joined ends
        const gw = '#262c34'; rect(0, 0.4, 0.5, H + 0.3, gw); if (!head) rect(Lc - 0.4, Lc, 0.5, H + 0.3, gw);
        text(spec.zh.replace(/^.*? /, ''), head ? 7.5 : Lc * 0.70, 0.78, 0.24, '#c9d0d9');
      }
      g.restore();
    }
  }
  return cv;
}

function tex(canvas) { const t = new THREE.CanvasTexture(canvas); t.flipY = false; t.anisotropy = 8; return t; }

// ---------- instanced kit per type ----------
const CAP_MID = 480, CAP_HEAD = 80;
function makeKit(type) {
  const spec = SPEC[type], R = ringOf(spec.fam);
  const mat = hazeify(new THREE.MeshStandardMaterial({ map: tex(paintTrain(spec, false)), color: new THREE.Color(1.3, 1.3, 1.3), roughness: 0.38, metalness: 0.1, emissive: 0xffd49a, emissiveMap: tex(paintTrain(spec, true)), emissiveIntensity: U.uNight.value * 1.3 }), 0.95);
  emissiveMats.push(mat);
  const gh = buildCarGeometry(spec, true), gm = buildCarGeometry(spec, false), gp = buildPantograph(R.H);
  const inst = (geo, material, cap) => { const m = new THREE.InstancedMesh(geo, material, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.visible = false; return m; };
  const shadow = mesh => {
    const m = new THREE.InstancedMesh(mesh.geometry, shadowMaterial(0.9), mesh.instanceMatrix.count);
    m.material.vertexShader = m.material.vertexShader.replace('vec4 wp = modelMatrix*vec4(position,1.);', 'vec4 wp = modelMatrix*instanceMatrix*vec4(position,1.);');
    m.instanceMatrix = mesh.instanceMatrix; m.renderOrder = -55; m.frustumCulled = false; m.count = 0; m.visible = false; return m;
  };
  const head = inst(gh, mat, CAP_HEAD), mid = inst(gm, mat, CAP_MID);
  const pm = hazeify(new THREE.MeshStandardMaterial({ color: '#3b434c', roughness: 0.6, metalness: 0.3 }), 0.95);
  const pan = inst(gp, pm, CAP_HEAD);
  const meshes = [head, mid, pan, shadow(head), shadow(mid)];
  // lamp spot on the nose surface (car frame), just proud of the skin
  const nz = spec.nose, u = 0.915, f = 0.35, ns = noseShape(nz, u, R.H);
  const lamp = [R.X(FLOOR + f * (R.H - FLOOR)) * ns.ws, ns.yb + f * (ns.yt - ns.yb), HEAD_L / 2 - nz.L + nz.L * u + 0.07];
  return { spec, head, mid, pan, meshes, nh: 0, nm: 0, np: 0, H: R.H, lamp };
}

// write a yaw matrix (column-major) into an instance array
function put(arr, i, c, s, x, y, z, flip) {
  const o = i * 16;
  if (flip) { arr[o] = -c; arr[o + 2] = s; arr[o + 8] = -s; arr[o + 10] = -c; } else { arr[o] = c; arr[o + 2] = -s; arr[o + 8] = s; arr[o + 10] = c; }
  arr[o + 1] = 0; arr[o + 3] = 0; arr[o + 4] = 0; arr[o + 5] = 1; arr[o + 6] = 0; arr[o + 7] = 0; arr[o + 9] = 0; arr[o + 11] = 0;
  arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
}
function setM4(m, c, s, x, y, z, flip) {
  const e = m.elements;
  if (flip) { e[0] = -c; e[2] = s; e[8] = -s; e[10] = -c; } else { e[0] = c; e[2] = -s; e[8] = s; e[10] = c; }
  e[1] = 0; e[3] = 0; e[4] = 0; e[5] = 1; e[6] = 0; e[7] = 0; e[9] = 0; e[11] = 0; e[12] = x; e[13] = y; e[14] = z; e[15] = 1;
}

export class TrainFleet {
  constructor(scene) {
    this.group = new THREE.Group(); this.group.name = 'trains'; scene.add(this.group);
    this.kits = {}; this.items = []; this.n = 0; this._st = {}; this.p1 = [0, 0, 0, 0]; this.p2 = [0, 0, 0, 0];
  }
  kit(type) {
    let k = this.kits[type];
    if (!k) { k = this.kits[type] = makeKit(type); for (const m of k.meshes) this.group.add(m); }
    return k;
  }
  prepare(types) { for (const t of types) this.kit(t); }
  update(plan, t, far = 3600) {
    for (const k of Object.values(this.kits)) k.nh = k.nm = k.np = 0;
    const p1 = this.p1, p2 = this.p2, st = this._st; let n = 0;
    for (const s of plan.services) {
      if (t < s.tA0 || t > s.tB1) continue;
      plan.state(s, t, st);
      if (!st.phase || st.phase === 4) continue;
      const kit = this.kit(s.type), path = st.path, PL = path.L, hs = st.s, N = s.n, rev3 = st.phase === 3 && s.rev;
      const it = this.items[n] || (this.items[n] = { svc: null, phase: 0, v: 0, x: 0, z: 0, hx: 0, hz: 0, tx: 0, tz: 1, hvis: false, tvis: false, mHead: new THREE.Matrix4(), mTail: new THREE.Matrix4() });
      n++; it.svc = s; it.phase = st.phase; it.v = st.v; it.hvis = it.tvis = false;
      const hd = path.at(hs, p1); it.hx = hd[0]; it.hz = hd[1]; it.tx = hd[2]; it.tz = hd[3];
      const cd = path.at(Math.min(Math.max(hs - s.L / 2, 0), PL), p2); it.x = cd[0]; it.z = cd[1];
      const physN = N - 3, pans = N > 8 ? [N / 2 - 3, physN] : [physN];
      for (let k = 0; k < N; k++) {
        const sc = k === 0 ? hs - HEAD_L / 2 : k === N - 1 ? hs - s.L + HEAD_L / 2 : hs - 14 - 25 * k;
        if (sc < 0 || sc > PL) continue;
        const a = path.at(sc + BOGIE, p1), b = path.at(sc - BOGIE, p2);
        const dx = a[0] - b[0], dz = a[1] - b[1], l = Math.hypot(dx, dz) || 1, c = dz / l, sn = dx / l, px = (a[0] + b[0]) / 2, pz = (a[1] + b[1]) / 2;
        if (Math.abs(px - -450) + Math.abs(pz - -150) > far * 1.6) continue;
        if (k === 0 || k === N - 1) {
          if (kit.nh >= CAP_HEAD) continue;
          put(kit.head.instanceMatrix.array, kit.nh++, c, sn, px, 0, pz, k === N - 1);
          if (k === 0) { setM4(it.mHead, c, sn, px, 0, pz, false); it.hvis = true; } else { setM4(it.mTail, c, sn, px, 0, pz, true); it.tvis = true; }
        } else {
          if (kit.nm >= CAP_MID) continue;
          put(kit.mid.instanceMatrix.array, kit.nm++, c, sn, px, 0, pz, false);
          const phys = rev3 ? N - 1 - k : k;
          if (pans.includes(phys) && kit.np < CAP_HEAD) put(kit.pan.instanceMatrix.array, kit.np++, c, sn, px, 0, pz, false);
        }
      }
    }
    this.n = n;
    for (const k of Object.values(this.kits)) {
      for (const [m, c] of [[k.head, k.nh], [k.mid, k.nm], [k.pan, k.np]]) { m.count = c; m.visible = c > 0; if (c) m.instanceMatrix.needsUpdate = true; }
      k.meshes[3].count = k.nh; k.meshes[3].visible = k.nh > 0; k.meshes[4].count = k.nm; k.meshes[4].visible = k.nm > 0;
    }
  }
  // head lamps (white) and marker lamps (red) as additive points; k = brightness
  lights(fl, k) {
    const w = [k, k * 0.96, k * 0.84], r = [k * 0.85, k * 0.04, k * 0.04];
    for (let i = 0; i < this.n; i++) {
      const it = this.items[i], [lx, ly, lz] = this.kits[it.svc.type].lamp;
      if (it.hvis) { fl.add(it.mHead, [lx, ly, lz], w, 2.0); fl.add(it.mHead, [-lx, ly, lz], w, 2.0); }
      if (it.tvis) { fl.add(it.mTail, [lx, ly, lz], r, 1.3); fl.add(it.mTail, [-lx, ly, lz], r, 1.3); }
    }
  }
}
