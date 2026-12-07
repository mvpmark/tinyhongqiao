import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, HAZE_GLSL, NOISE_GLSL } from './env.js';

// ---------------------------------------------------------------------------
// Flat (ground-plane) layers: one merged, non-indexed mesh per draw order.
// They never write depth, so they composite like painted map layers and can
// never z-fight; real 3D objects are drawn afterwards with depth.
// ---------------------------------------------------------------------------
const flatVS = /* glsl */`
attribute vec4 col;
varying vec4 vCol; varying vec3 vWp;
void main(){ vCol = col; vec4 wp = modelMatrix*vec4(position,1.); vWp = wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }`;
const flatFS = /* glsl */`
uniform vec3 uTint; uniform float uNight;
varying vec4 vCol; varying vec3 vWp;
${NOISE_GLSL}
${HAZE_GLSL}
void main(){
  vec3 c = vCol.rgb;
  float g = vCol.a;
  if (g > 0.0) {
    float n = fbm(vWp.xz*0.035);
    float m = fbm(vWp.xz*0.18+11.);
    float pat = smoothstep(0.45,0.75,fbm(vWp.xz*0.012+3.)); // dry patches
    c *= 1.0 + g*((n-0.5)*0.35 + (m-0.5)*0.18);
    c = mix(c, c*vec3(1.12,1.06,0.86), pat*g*0.55);
  }
  c *= uTint;
  gl_FragColor = vec4(mix(c, uHaze, hazeAmt(vWp)), 1.0);
}`;

export function flatMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: flatVS, fragmentShader: flatFS,
    uniforms: { uTint: U.uTint, uNight: U.uNight, uHaze: U.uHaze, uHazeC: U.uHazeC, uHazeR: U.uHazeR },
    depthWrite: false, depthTest: false,
  });
}

class Flat {
  constructor() { this.p = []; this.c = []; }
  _col(color, grain) { const k = new THREE.Color(color); return [k.r, k.g, k.b, grain || 0]; }
  tri(a, b, c, col) {
    this.p.push(a[0], 0, a[1], b[0], 0, b[1], c[0], 0, c[1]);
    for (let i = 0; i < 3; i++) this.c.push(...col);
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  poly(ring, holes, color, grain) {
    const col = this._col(color, grain);
    const clean = r => { const o = r.map(p => new THREE.Vector2(p[0], p[1])); if (o.length > 1 && o[0].equals(o[o.length - 1])) o.pop(); return o; };
    const c = clean(ring); if (c.length < 3) return;
    const hs = (holes || []).map(clean).filter(h => h.length >= 3);
    let faces;
    try { faces = THREE.ShapeUtils.triangulateShape(c, hs); } catch { return; }
    const all = c.concat(...hs);
    for (const f of faces) this.tri([all[f[0]].x, all[f[0]].y], [all[f[1]].x, all[f[1]].y], [all[f[2]].x, all[f[2]].y], col);
  }
  disc(p, r, color, grain, seg = 10) {
    const col = Array.isArray(color) ? color : this._col(color, grain);
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
      this.tri(p, [p[0] + Math.cos(a1) * r, p[1] + Math.sin(a1) * r], [p[0] + Math.cos(a0) * r, p[1] + Math.sin(a0) * r], col);
    }
  }
  ribbon(pts, w, color, grain, joins = true) {
    const col = this._col(color, grain); const h = w / 2;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 1e-3) continue;
      const nx = -dz / L * h, nz = dx / L * h;
      this.quad([a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz], col);
    }
    if (joins && w > 1.5) for (let i = 0; i < pts.length; i++) {
      if (i > 0 && i < pts.length - 1) {
        const a = pts[i - 1], b = pts[i], c = pts[i + 1];
        const t = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]));
        if (Math.min(t, Math.PI * 2 - t) < 0.12) continue;
      }
      this.disc(pts[i], h, col, 0, w > 12 ? 12 : 8);
    }
  }
  // rectangle in a local frame: origin o, unit dir u (along), across v
  rect(o, u, a0, a1, b0, b1, color, grain) {
    const v = [-u[1], u[0]];
    const P = (a, b) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b];
    this.quad(P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1), this._col(color, grain));
  }
  dashed(pts, w, color, dash, gap) {
    // walk polyline and emit dash segments
    let carry = 0, on = true; const col = color;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-3) continue;
      const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      let s = 0;
      while (s < L) {
        const len = (on ? dash : gap) - carry; const e = Math.min(L, s + len);
        if (on) this.rect(a, u, s, e, -w / 2, w / 2, col);
        if (s + len <= L) { carry = 0; on = !on; } else carry += e - s;
        s = e;
      }
    }
  }
  mesh(order) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('col', new THREE.Float32BufferAttribute(this.c, 4));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, flatMaterial());
    m.renderOrder = order; m.frustumCulled = false; m.matrixAutoUpdate = false;
    return m;
  }
}

// ---------------------------------------------------------------------------
export function pointInPoly(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if (((zi > p[1]) !== (zj > p[1])) && (p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}
const polyArea = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
function bbox(r) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } return [x0, x1, z0, z1]; }
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// OSM features drawn by station.js instead of the generic layers (HSR island platforms, canopy and station-hall footprints)
export const STATION_PLATFORMS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
export const STATION_BUILDINGS = [68, 107, 162];

// ---------------------------------------------------------------------------
// Buildings: custom lambert-ish shader with procedural windows that light up at night.
// ---------------------------------------------------------------------------
const bVS = /* glsl */`
attribute vec3 col; attribute float win;
varying vec3 vCol; varying vec3 vN; varying vec3 vWp; varying float vWin;
void main(){ vCol=col; vWin=win; vN=normalize(mat3(modelMatrix)*normal); vec4 wp=modelMatrix*vec4(position,1.); vWp=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`;
const bFS = /* glsl */`
uniform vec3 uSunDir, uSunCol, uAmb; uniform float uNight;
varying vec3 vCol; varying vec3 vN; varying vec3 vWp; varying float vWin;
${HAZE_GLSL}
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
void main(){
  vec3 n = normalize(vN);
  float d = max(dot(n,uSunDir),0.);
  vec3 c = vCol*(uAmb + uSunCol*d*0.9);
  if (vWin > 0.5 && abs(n.y) < 0.5) {
    float along = abs(n.x) > abs(n.z) ? vWp.z : vWp.x;
    float fh = vWin > 1.5 ? 4.2 : 3.1;           // storey height
    float cw = vWin > 1.5 ? 2.2 : 3.4;           // window pitch
    vec2 cell = vec2(along/cw, vWp.y/fh);
    vec2 f = fract(cell);
    float isWin = step(0.22,f.x)*step(f.x,0.78)*step(0.3,f.y)*step(f.y,0.78);
    if (vWin > 1.5) isWin = step(0.08,f.x)*step(0.2,f.y)*step(f.y,0.92);
    if (vWp.y < 1.5) isWin = 0.;
    c = mix(c, c*0.62 + vec3(0.02,0.04,0.07), isWin*(1.-uNight)*0.8);
    float lit = step(h21(floor(cell)+floor(vWp.xz*0.01)), vWin > 1.5 ? 0.85 : 0.42);
    c = mix(c, vec3(1.0,0.78,0.48)*(0.8+0.4*h21(floor(cell)*1.7)), isWin*lit*uNight);
  }
  if (n.y > 0.5) c *= 1.06;
  gl_FragColor = vec4(mix(c, uHaze, hazeAmt(vWp)), 1.);
}`;
export function buildingMaterial() {
  return new THREE.ShaderMaterial({ vertexShader: bVS, fragmentShader: bFS,
    uniforms: { uSunDir: U.uSunDir, uSunCol: U.uSunCol, uAmb: U.uAmb, uNight: U.uNight, uHaze: U.uHaze, uHazeC: U.uHazeC, uHazeR: U.uHazeR } });
}

// Planar projected shadow (shared by buildings and aircraft). Stencil prevents double-darkening.
const sVS = /* glsl */`
uniform vec3 uShadowDir; uniform float uLift;
varying float vH; varying vec3 vWp;
void main(){
  vec4 wp = modelMatrix*vec4(position,1.);
  vH = wp.y;
  wp.xyz -= uShadowDir * (wp.y / uShadowDir.y);
  wp.y = uLift;
  vWp = wp.xyz;
  gl_Position = projectionMatrix*viewMatrix*wp;
}`;
const sFS = /* glsl */`
uniform float uShadowA; uniform float uFade;
varying float vH; varying vec3 vWp;
${HAZE_GLSL}
void main(){ gl_FragColor = vec4(0.05,0.06,0.12, uShadowA*uFade*(1.-hazeAmt(vWp))); }`;
export function shadowMaterial(fade = 1) {
  const m = new THREE.ShaderMaterial({
    vertexShader: sVS, fragmentShader: sFS, transparent: true, depthWrite: false, depthTest: true,
    uniforms: { uShadowDir: U.uShadowDir, uShadowA: U.uShadowA, uFade: { value: fade }, uLift: { value: 0 }, uHaze: U.uHaze, uHazeC: U.uHazeC, uHazeR: U.uHazeR },
  });
  m.stencilWrite = true; m.stencilRef = 1; m.stencilFunc = THREE.NotEqualStencilFunc;
  m.stencilZPass = THREE.ReplaceStencilOp; m.stencilFail = THREE.KeepStencilOp; m.stencilZFail = THREE.ReplaceStencilOp;
  return m;
}

class Solid {
  constructor() { this.geos = []; }
  add(geo, color, win = 0) {
    geo = geo.index ? geo.toNonIndexed() : geo;
    const n = geo.attributes.position.count; const c = new THREE.Color(color);
    const col = new Float32Array(n * 3), w = new Float32Array(n);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; w[i] = win; }
    geo.setAttribute('col', new THREE.BufferAttribute(col, 3)); geo.setAttribute('win', new THREE.BufferAttribute(w, 1));
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'col', 'win'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    this.geos.push(geo);
  }
  // extruded footprint; wall & roof colors
  prism(ring, h, wall, roof, win = 0, base = 0) {
    const r = ring.slice(); if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
    if (r.length < 3) return;
    const shape = new THREE.Shape(r.map(p => new THREE.Vector2(p[0], -p[1])));
    const g = new THREE.ExtrudeGeometry(shape, { depth: h - base, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); g.translate(0, base, 0);
    // colour roof vs walls via normals
    const ng = g.toNonIndexed(); ng.computeVertexNormals();
    const n = ng.attributes.position.count; const cw = new THREE.Color(wall), cr = new THREE.Color(roof);
    const col = new Float32Array(n * 3), w = new Float32Array(n);
    for (let i = 0; i < n; i++) { const up = ng.attributes.normal.getY(i) > 0.5; const c = up ? cr : cw; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; w[i] = up ? 0 : win; }
    ng.setAttribute('col', new THREE.BufferAttribute(col, 3)); ng.setAttribute('win', new THREE.BufferAttribute(w, 1));
    ng.deleteAttribute('uv');
    this.geos.push(ng);
  }
  box(cx, cy, cz, sx, sy, sz, rotY, color, win = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz); g.rotateY(rotY); g.translate(cx, cy, cz); this.add(g, color, win);
  }
  cyl(cx, cy, cz, r, h, color, seg = 12) { const g = new THREE.CylinderGeometry(r, r, h, seg); g.translate(cx, cy, cz); this.add(g, color); }
  geometry() { return this.geos.length ? mergeGeometries(this.geos) : null; }
}

// ---------------------------------------------------------------------------
function textTexture(lines, w = 128, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const lh = h / lines.length;
  lines.forEach((t, i) => { x.font = `bold ${lh * 0.92}px "DIN Condensed","Arial Narrow",Arial,sans-serif`; x.fillText(t, w / 2, lh * (i + 0.5)); });
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 8; return tex;
}

export function buildWorld(osm, scene) {
  const N = osm.nodes;
  const group = new THREE.Group(); scene.add(group);
  const aerodrome = osm.aerodrome[0];
  const inAerodrome = p => pointInPoly(p, aerodrome);
  const aprons = osm.aprons.map(a => a.ring);
  const inApron = p => aprons.some(r => pointInPoly(p, r));

  // ---- base & land ----
  const base = new Flat();
  base.quad([-30000, -30000], [30000, -30000], [30000, 30000], [-30000, 30000], base._col('#dcd5c8', 0.6));
  const LU = { residential: '#ddd3c4', commercial: '#d8cfc6', retail: '#dccfc4', industrial: '#d3cec6', construction: '#d8ccb3', railway: '#d0c8bc' };
  for (const l of osm.landuse) base.poly(l.ring, l.holes, LU[l.tags.landuse] || '#d8d0c4', 0.5);
  group.add(base.mesh(-100));

  const green = new Flat();
  green.poly(aerodrome, [], '#b4c792', 1.0);
  for (const g of osm.green) {
    const t = g.tags; const c = t.landuse === 'farmland' ? '#c3cc93' : (t.landuse === 'forest' || t.natural === 'wood') ? '#93b178' : t.leisure === 'pitch' ? '#9cc47d' : '#a8c287';
    green.poly(g.ring, g.holes, c, 0.9);
  }
  for (const p of osm.parking) green.poly(p.ring, p.holes, '#cdc9c1', 0.3);
  osm.platforms.forEach((p, i) => { if (!STATION_PLATFORMS.includes(i)) green.poly(p.ring, p.holes, '#d9d5cd', 0.2); });
  group.add(green.mesh(-95));

  const water = new Flat();
  for (const w of osm.water) water.poly(w.ring, w.holes, '#8fbccd', 0.25);
  for (const w of osm.waterways) {
    const W = parseFloat(w.width) || { river: 34, canal: 20, stream: 7, drain: 5, ditch: 3 }[w.waterway] || 4;
    water.ribbon(w.p, W, '#8fbccd', 0.25);
  }
  group.add(water.mesh(-92));

  // ---- roads & rail ----
  const roads = new Flat(), roadsTop = new Flat();
  const RW = { motorway: 24, trunk: 21, primary: 16, secondary: 13, tertiary: 10, motorway_link: 8, trunk_link: 8, primary_link: 8, residential: 6, unclassified: 6, service: 4.5 };
  const rank = { motorway: 0, trunk: 1, motorway_link: 2, trunk_link: 2, primary: 3, primary_link: 3, secondary: 4, tertiary: 5, residential: 6, unclassified: 6, service: 7 };
  const rs = osm.roads.filter(r => r.tunnel !== 'yes' && !(r.layer && +r.layer < 0)).sort((a, b) => rank[b.highway] - rank[a.highway]);
  const roadLights = [];
  for (const r of rs) {
    const w = RW[r.highway] || 5; const mid = r.p[Math.floor(r.p.length / 2)];
    const airside = inAerodrome(mid);
    const elevated = r.bridge === 'yes' || (+r.layer > 0);
    const F = elevated ? roadsTop : roads;
    if (airside) { if (r.highway === 'service') F.ribbon(r.p, 6, '#9d9a92', 0.2); continue; }
    if (w >= 8) F.ribbon(r.p, w + 3, elevated ? '#a39d92' : '#c8c0b3', 0);
    F.ribbon(r.p, w, w >= 13 ? '#f7f4ee' : '#f1ede5', 0.15);
    if (w >= 10) roadLights.push(r.p);
  }
  group.add(roads.mesh(-88));
  group.add(roadsTop.mesh(-86));

  // ---- aprons / taxiways / runways ----
  const apron = new Flat();
  for (const a of osm.aprons) apron.poly(a.ring, a.holes, '#e3d6b9', 0.55);
  group.add(apron.mesh(-80));

  const taxiOnApron = osm.taxiways.map(t => { const pts = t.ids.map(i => N[i]); const k = pts.filter(inApron).length; return k / pts.length > 0.6; });
  const tw = new Flat(), twShoulder = new Flat();
  osm.taxiways.forEach((t, i) => {
    if (taxiOnApron[i]) return;
    const pts = t.ids.map(id => N[id]);
    twShoulder.ribbon(pts, 33, '#c9c2a6', 0.5);
  });
  osm.taxiways.forEach((t, i) => {
    if (taxiOnApron[i]) return;
    tw.ribbon(t.ids.map(id => N[id]), 23, '#85878a', 0.35);
  });
  group.add(twShoulder.mesh(-78));
  group.add(tw.mesh(-77));

  // runways
  const runways = osm.runways.map(r => {
    let a = N[r.ids[0]], b = N[r.ids[r.ids.length - 1]];
    if (a[1] < b[1]) [a, b] = [b, a];                       // a = south end
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    return { ref: r.ref, width: r.width, S: a, Nn: b, u, len: L, ids: r.ids };
  }).sort((p, q) => p.S[0] - q.S[0]);                       // west first
  runways[0].name = '36L'; runways[0].nameN = '18R'; runways[0].disp = 150; runways[0].asphalt = '#6c6f71';
  runways[1].name = '36R'; runways[1].nameN = '18L'; runways[1].disp = 100; runways[1].asphalt = '#5d6063';
  const rwy = new Flat(), mark = new Flat();
  const WHITE = '#f3f2ec', YEL = '#e9b92c';
  const labels = [];
  for (const r of runways) {
    const w = r.width, h = w / 2;
    rwy.rect(r.S, r.u, -60, r.len + 60, -h - 9, h + 9, '#bdb69c', 0.4);
    rwy.rect(r.S, r.u, -60, r.len + 60, -h - 7.5, h + 7.5, '#9a9890', 0.3);
    rwy.rect(r.S, r.u, -60, r.len + 60, -h, h, r.asphalt, 0.45);
    // tyre marks in the touchdown zones
    for (const [a0, a1] of [[r.disp + 280, r.disp + 1000], [r.len - r.disp - 1000, r.len - r.disp - 280]])
      for (const b of [-3.5, 3.5]) mark.rect(r.S, r.u, a0, a1, b - 2.2, b + 2.2, '#3f4245', 0.8);
    const W = (a0, a1, b0, b1, c = WHITE) => mark.rect(r.S, r.u, a0, a1, b0, b1, c);
    const end = (sgn, a) => (sgn > 0 ? a : r.len - a);       // distance from chosen end
    for (const sgn of [1, -1]) {
      const A = (x0, x1) => sgn > 0 ? [x0, x1] : [r.len - x1, r.len - x0];
      const B = b => sgn > 0 ? b : -b;
      const R = (x0, x1, b0, b1) => { const [p, q] = A(x0, x1); W(p, q, Math.min(B(b0), B(b1)), Math.max(B(b0), B(b1))); };
      const d = r.disp;
      // displaced-threshold arrows
      for (let x = 20; x < d - 25; x += 40) { R(x, x + 22, -0.6, 0.6); R(x + 22, x + 30, -0.6, 0.6); }
      R(d - 1.5, d + 1.5, -h + 1, h - 1);                     // threshold bar
      const n = w >= 59 ? 16 : 12, sw = 1.8, sp = (w - 6) / n;
      for (let i = 0; i < n; i++) { const b = -h + 3 + sp * (i + 0.5); if (Math.abs(b) < 2.5) continue; R(d + 6, d + 36, b - sw / 2, b + sw / 2); }
      for (const b of [-h + 1.5, h - 1.5]) R(0, r.len, b - 0.5, b + 0.5);
      for (const [x, bars] of [[150, 3], [300, 3], [600, 2], [750, 2], [900, 1]]) for (let k = 0; k < bars; k++) for (const s of [1, -1]) { const b0 = 9 + k * 3.3; R(d + x, d + x + 22.5, s * b0, s * (b0 + 1.8)); }
      for (const s of [1, -1]) R(d + 400, d + 450, s * 10, s * 18);
      // designation (texture quad)
      const label = sgn > 0 ? r.name : r.nameN;
      const num = label.slice(0, 2), let_ = label.slice(2);
      const tex = textTexture([num, let_]);
      const [p0, p1] = A(d + 48, d + 48 + 36);
      const mid = (p0 + p1) / 2; const c = [r.S[0] + r.u[0] * mid, r.S[1] + r.u[1] * mid];
      labels.push({ tex, c, ang: Math.atan2(r.u[0], -r.u[1]) + (sgn > 0 ? 0 : Math.PI), w: 18, l: 36 });
    }
    // centreline dashes
    mark.dashed([[r.S[0] + r.u[0] * (r.disp + 110), r.S[1] + r.u[1] * (r.disp + 110)], [r.S[0] + r.u[0] * (r.len - r.disp - 110), r.S[1] + r.u[1] * (r.len - r.disp - 110)]], 1.2, mark._col(WHITE), 30, 20);
  }
  group.add(rwy.mesh(-74));

  // taxiway markings
  for (let i = 0; i < osm.taxiways.length; i++) {
    const pts = osm.taxiways[i].ids.map(id => N[id]);
    // trim the bit that lies on a runway so the yellow line stops at the runway edge
    mark.ribbon(pts.filter(p => !runways.some(r => onRunway(r, p, r.width / 2 + 2))), taxiOnApron[i] ? 0.7 : 0.8, YEL, 0, false);
  }
  for (const s of osm.standLines) mark.ribbon(s.map(id => N[id]), 0.55, YEL, 0, false);
  // apron edge lines (subtle)
  for (const a of osm.aprons) mark.ribbon(a.ring, 0.6, '#cfae4a', 0, false);
  // holding position markings
  const nbr = new Map();
  const link = (a, b) => { (nbr.get(a) || nbr.set(a, []).get(a)).push(b); };
  for (const t of osm.taxiways) for (let i = 0; i < t.ids.length - 1; i++) { link(t.ids[i], t.ids[i + 1]); link(t.ids[i + 1], t.ids[i]); }
  for (const hId of osm.holds) {
    const nb = nbr.get(hId); if (!nb) continue;
    const p = N[hId], q = N[nb[0]]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    // orient so dashed lines face the nearest runway
    let toR = 1;
    const rr = runways.reduce((m, r) => { const d = distToRunway(r, p); return d < m.d ? { r, d } : m; }, { d: 1e9 }).r;
    if (rr) { const pr = distToRunway(rr, [p[0] + u[0] * 5, p[1] + u[1] * 5]); toR = pr < distToRunway(rr, p) ? 1 : -1; }
    for (const [o, dash] of [[-2.4, 0], [-1.2, 0], [1.2, 1], [2.4, 1]]) {
      const off = o * toR;
      const v = [-u[1], u[0]];
      const a = [p[0] + u[0] * off - v[0] * 11.5, p[1] + u[1] * off - v[1] * 11.5], b = [p[0] + u[0] * off + v[0] * 11.5, p[1] + u[1] * off + v[1] * 11.5];
      if (dash) mark.dashed([a, b], 0.5, mark._col(YEL), 1.5, 1.2); else mark.ribbon([a, b], 0.5, YEL, 0, false);
    }
  }
  group.add(mark.mesh(-72));

  const labelMat = [];
  for (const l of labels) {
    const m = new THREE.MeshBasicMaterial({ map: l.tex, transparent: true, depthWrite: false, depthTest: true, color: 0xf3f2ec });
    labelMat.push(m);
    const g = new THREE.PlaneGeometry(l.w, l.l); g.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(g, m); mesh.position.set(l.c[0], 0, l.c[1]); mesh.rotation.y = -l.ang; mesh.renderOrder = -71;
    group.add(mesh);
  }

  // ---- buildings ----
  const solid = new Solid();
  const shadowSolid = [];
  for (const [bi, b] of osm.buildings.entries()) {
    const t = b.tags; const area = polyArea(b.ring); if (area < 25) continue;
    let h = parseFloat(t.height) || (t['building:levels'] ? +t['building:levels'] * 3.3 : 0);
    if (!h) h = area > 6000 ? 16 + rnd() * 10 : area > 1500 ? 12 + rnd() * 14 : 8 + rnd() * 10;
    h = Math.min(h, 140);
    const kind = t.building;
    const wallC = kind === 'residential' || kind === 'apartments' ? new THREE.Color().setHSL(0.08 + rnd() * 0.04, 0.18 + rnd() * 0.12, 0.8 + rnd() * 0.08)
      : kind === 'industrial' || kind === 'warehouse' ? new THREE.Color().setHSL(0.58, 0.06, 0.8 + rnd() * 0.06)
        : new THREE.Color().setHSL(0.55 + rnd() * 0.08, 0.08 + rnd() * 0.1, 0.72 + rnd() * 0.12);
    const roofC = wallC.clone().offsetHSL(0, -0.05, 0.06);
    const win = kind === 'industrial' || kind === 'warehouse' || kind === 'roof' ? 0 : (h > 40 ? 2 : 1);
    if (STATION_BUILDINGS.includes(bi)) continue;
    solid.prism(b.ring, h, wallC, roofC, win, t.min_height ? +t.min_height : 0);
  }
  // terminals, hangars
  for (const t of osm.terminals) {
    const nm = t.tags.name || '';
    const h = nm.includes('2') ? 26 : nm.includes('1') ? 20 : 12;
    solid.prism(t.ring, h, '#93a8b8', '#eef0f1', 2);
    // roof skylight ribs on T2
    if (nm.includes('2号')) {
      const [x0, x1, z0, z1] = bbox(t.ring);
      for (let z = z0 + 20; z < z1 - 10; z += 38) {
        for (let x = x0; x < x1; x += 12) { const c = [x + 6, z]; if (pointInPoly(c, t.ring)) solid.box(c[0], h + 0.4, c[1], 12.2, 0.8, 3.2, 0, '#c9d4dc'); }
      }
    }
  }
  for (const t of osm.hangars) solid.prism(t.ring, 28, '#e3e5e6', '#c7ced4', 0);

  // ---- stands, jet bridges ----
  const standNodeSet = new Map(osm.stands.map(s => [s.id, s.ref]));
  const leadIns = new Map();
  for (const line of osm.standLines) {
    const a = line[0], b = line[line.length - 1];
    if (standNodeSet.has(b)) leadIns.set(b, line.slice());
    else if (standNodeSet.has(a)) leadIns.set(a, line.slice().reverse());
  }
  const gates = osm.gates.map(g => g.p);
  const stands = [];
  for (const s of osm.stands) {
    const line = leadIns.get(s.id); if (!line || line.length < 2) continue;
    const p = N[s.id];
    // heading from the last ~25 m of the lead-in
    let k = line.length - 2; while (k > 0 && Math.hypot(N[line[k]][0] - p[0], N[line[k]][1] - p[1]) < 20) k--;
    const q = N[line[k]]; const hd = Math.atan2(p[0] - q[0], -(p[1] - q[1]));
    const f = [Math.sin(hd), -Math.cos(hd)], left = [f[1], -f[0]];
    const door = [p[0] + f[0] * 1.2 + left[0] * 3.2, p[1] + f[1] * 1.2 + left[1] * 3.2];
    let best = null, bd = 1e9;
    for (const g of gates) { const d = Math.hypot(g[0] - door[0], g[1] - door[1]); if (d < bd) { bd = d; best = g; } }
    const contact = best && bd < 62 && bd > 6;
    const term = p[0] > 150 ? 'T1' : 'T2';
    stands.push({ ref: s.ref, node: s.id, p, hd, line, term, contact, gate: contact ? best : null });
    if (contact) {
      const g = best;
      // rotunda near terminal, tunnel to cab
      solid.cyl(g[0], 3.2, g[1], 2.6, 6.4, '#d9dcde');
      const dx = door[0] - g[0], dz = door[1] - g[1], L = Math.hypot(dx, dz);
      const ang = Math.atan2(dx, dz);
      const cx = (g[0] + door[0]) / 2, cz = (g[1] + door[1]) / 2;
      solid.box(cx, 4.7, cz, 3.0, 2.8, L - 1, ang, '#c6ccd1');
      solid.box(cx, 6.15, cz, 3.2, 0.15, L - 1, ang, '#e8eaec');
      const sx = g[0] + dx * 0.72, sz = g[1] + dz * 0.72;
      solid.box(sx, 1.65, sz, 0.6, 3.3, 0.6, ang, '#8f969c');
      solid.box(sx, 0.4, sz, 3.4, 0.8, 1.2, ang, '#5d6266');
      solid.box(door[0] - dx / L * 1.3, 4.7, door[1] - dz / L * 1.3, 3.8, 3.2, 2.6, ang, '#b4bcc3');
    }
  }

  // apron furniture: light masts, GSE parked along apron edges
  const masts = [];
  for (const a of osm.aprons) {
    const [x0, x1, z0, z1] = bbox(a.ring);
    for (let x = x0 + 60; x < x1; x += 150) for (let z = z0 + 60; z < z1; z += 150) {
      const p = [x + (rnd() - 0.5) * 40, z + (rnd() - 0.5) * 40];
      if (!pointInPoly(p, a.ring)) continue;
      if (stands.some(s => Math.hypot(s.p[0] - p[0], s.p[1] - p[1]) < 45)) continue;
      if (osm.taxiways.some((t, i) => i % 3 === 0 && false)) continue;
      masts.push(p);
      solid.cyl(p[0], 15, p[1], 0.35, 30, '#9aa1a6', 6);
      solid.box(p[0], 30.2, p[1], 3.2, 0.8, 1.6, 0, '#c9cfd3');
    }
  }

  // control tower (Hongqiao tower stands between T2 and the runways' south area; stylised)
  const towerP = [-460, 660];
  solid.cyl(towerP[0], 40, towerP[1], 4.2, 80, '#e6e7e8', 16);
  { const g = new THREE.CylinderGeometry(9, 6.5, 9, 16); g.translate(towerP[0], 84, towerP[1]); solid.add(g, '#5e7486', 2); }
  { const g = new THREE.CylinderGeometry(7, 9.2, 3, 16); g.translate(towerP[0], 90, towerP[1]); solid.add(g, '#eef0f2'); }
  solid.cyl(towerP[0], 96, towerP[1], 0.5, 10, '#d33', 6);

  const bgeo = solid.geometry();
  const bmesh = new THREE.Mesh(bgeo, buildingMaterial()); bmesh.matrixAutoUpdate = false; group.add(bmesh);
  const bshadow = new THREE.Mesh(bgeo, shadowMaterial()); bshadow.renderOrder = -60; bshadow.frustumCulled = false; bshadow.matrixAutoUpdate = false; group.add(bshadow);

  // ---- trees ----
  const treePts = [];
  for (const g of osm.green) {
    if (inAerodrome(g.ring[0])) continue;
    const area = polyArea(g.ring); const n = Math.min(400, Math.floor(area / 700));
    const [x0, x1, z0, z1] = bbox(g.ring);
    for (let i = 0, tries = 0; i < n && tries < n * 4; tries++) { const p = [x0 + rnd() * (x1 - x0), z0 + rnd() * (z1 - z0)]; if (pointInPoly(p, g.ring)) { treePts.push(p); i++; } }
  }
  for (const r of rs) {
    const w = RW[r.highway] || 5; if (w < 10 || r.bridge === 'yes') continue;
    if (inAerodrome(r.p[0])) continue;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
      const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], v = [-u[1], u[0]];
      for (let s = 8; s < L; s += 22) for (const sd of [1, -1]) treePts.push([a[0] + u[0] * s + v[0] * sd * (w / 2 + 5), a[1] + u[1] * s + v[1] * sd * (w / 2 + 5)]);
    }
  }
  const trunk = new THREE.CylinderGeometry(0.35, 0.5, 4, 5); trunk.translate(0, 2, 0);
  const crown = new THREE.IcosahedronGeometry(3.6, 0); crown.scale(1, 1.15, 1); crown.translate(0, 6.2, 0);
  const tg = mergeGeometries([trunk.toNonIndexed(), crown.toNonIndexed()]);
  { const n = tg.attributes.position.count, col = new Float32Array(n * 3), tc = new THREE.Color('#7a6a58'), cc = new THREE.Color('#ffffff');
    const nt = trunk.toNonIndexed().attributes.position.count;
    for (let i = 0; i < n; i++) { const c = i < nt ? tc : cc; col.set([c.r, c.g, c.b], i * 3); }
    tg.setAttribute('color', new THREE.BufferAttribute(col, 3)); tg.computeVertexNormals(); }
  const tmat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const maxT = Math.min(treePts.length, 9000);
  const trees = new THREE.InstancedMesh(tg, tmat, maxT);
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), cTree = new THREE.Color();
  for (let i = 0; i < maxT; i++) {
    const p = treePts[i]; const s = 0.7 + rnd() * 0.7;
    q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28); s3.set(s, s * (0.85 + rnd() * 0.4), s);
    m4.compose(new THREE.Vector3(p[0], 0, p[1]), q4, s3); trees.setMatrixAt(i, m4);
    trees.setColorAt(i, cTree.setHSL(0.22 + rnd() * 0.08, 0.32 + rnd() * 0.15, 0.36 + rnd() * 0.12));
  }
  trees.instanceMatrix.needsUpdate = true; trees.frustumCulled = false; group.add(trees);
  const treeShadow = new THREE.InstancedMesh(tg, shadowMaterial(0.8), maxT);
  treeShadow.instanceMatrix = trees.instanceMatrix; treeShadow.renderOrder = -60; treeShadow.frustumCulled = false; treeShadow.count = maxT;
  // instancing in the shadow shader
  treeShadow.material.vertexShader = treeShadow.material.vertexShader.replace('vec4 wp = modelMatrix*vec4(position,1.);', 'vec4 wp = modelMatrix*instanceMatrix*vec4(position,1.);');
  group.add(treeShadow);

  // ---- night lights (single Points draw) ----
  const L = { p: [], c: [], s: [], k: [] }; // k: x=kind(0 steady,1 rabbit,2 flash) y=phase
  const addL = (x, y, z, col, size, kind = 0, phase = 0) => { const c = new THREE.Color(col); L.p.push(x, y, z); L.c.push(c.r, c.g, c.b); L.s.push(size); L.k.push(kind, phase); };
  for (const r of runways) {
    const h = r.width / 2 + 1.5; const v = [-r.u[1], r.u[0]];
    const P = (a, b) => [r.S[0] + r.u[0] * a + v[0] * b, r.S[1] + r.u[1] * a + v[1] * b];
    for (let a = 0; a <= r.len; a += 60) for (const b of [-h, h]) { const p = P(a, b); const yel = a > r.len - 600 || a < 600; addL(p[0], 0.6, p[1], a > r.len - 600 ? '#ffd27a' : '#fff3dc', 7); if (yel && false) break; }
    for (let a = r.disp + 60; a <= r.len - r.disp; a += 30) { const p = P(a, 0); addL(p[0], 0.3, p[1], a > r.len - 900 ? '#ff6a5a' : '#fff8ee', 5); }
    for (let b = -h; b <= h; b += 3.5) { let p = P(r.disp, b); addL(p[0], 0.5, p[1], '#4dff8a', 6); p = P(r.len - r.disp, b); addL(p[0], 0.5, p[1], '#4dff8a', 6); p = P(0, b); addL(p[0], 0.5, p[1], '#ff3b3b', 6); p = P(r.len, b); addL(p[0], 0.5, p[1], '#ff3b3b', 6); }
    // approach lighting systems at both ends with sequenced flashers
    for (const sgn of [1, -1]) {
      const base = sgn > 0 ? 0 : r.len; const dirA = -sgn;
      for (let d = 30; d <= 900; d += 30) {
        const a = base + dirA * d; const pc = P(a, 0);
        for (let b = -3; b <= 3; b += 1.5) { const p = P(a, b); addL(p[0], 1.5, p[1], '#fff1d0', 6); }
        if (d % 150 === 0) for (let b = -15; b <= 15; b += 2.5) { const p = P(a, b); addL(p[0], 1.5, p[1], '#fff1d0', 6); }
        if (d >= 300) addL(pc[0], 2.5, pc[1], '#ffffff', 16, 1, d / 900);
      }
    }
  }
  // taxiway centreline lights (green) on main taxiways, edge blue on apron edges
  osm.taxiways.forEach((t, i) => {
    if (taxiOnApron[i]) return;
    const pts = t.ids.map(id => N[id]);
    let acc = 0;
    for (let j = 0; j < pts.length - 1; j++) {
      const a = pts[j], b = pts[j + 1]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = (30 - acc) % 30; s < len; s += 30) { const p = [a[0] + (b[0] - a[0]) * s / len, a[1] + (b[1] - a[1]) * s / len]; if (runways.some(r => onRunway(r, p, r.width / 2))) continue; addL(p[0], 0.3, p[1], '#3dff7a', 4); }
      acc = (acc + len) % 30;
    }
  });
  for (const r of roadLights) {
    for (let j = 0; j < r.length - 1; j++) {
      const a = r[j], b = r[j + 1]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = 10; s < len; s += 45) addL(a[0] + (b[0] - a[0]) * s / len, 9, a[1] + (b[1] - a[1]) * s / len, '#ffb36a', 7);
    }
  }
  for (const m of masts) addL(m[0], 30.5, m[1], '#ffe2b0', 14);
  addL(towerP[0], 101, towerP[1], '#ff2020', 10, 2, 0);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(L.p, 3));
  lg.setAttribute('lcol', new THREE.Float32BufferAttribute(L.c, 3));
  lg.setAttribute('lsize', new THREE.Float32BufferAttribute(L.s, 1));
  lg.setAttribute('lkind', new THREE.Float32BufferAttribute(L.k, 2));
  const lights = new THREE.Points(lg, groundLightMaterial());
  lights.frustumCulled = false; lights.renderOrder = 5; group.add(lights);

  // apron flood pools (additive)
  const pool = new Flat();
  for (const m of masts) pool.disc(m, 95, '#ffffff', 0, 20);
  const poolMesh = pool.mesh(-70);
  poolMesh.material = new THREE.ShaderMaterial({
    vertexShader: /* glsl */`attribute vec4 col; varying vec3 vWp; void main(){ vec4 wp=modelMatrix*vec4(position,1.); vWp=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: /* glsl */`uniform float uNight; varying vec3 vWp; uniform vec3 uC[1]; void main(){ gl_FragColor=vec4(1.0,0.72,0.42, 0.0); }`,
    uniforms: { uNight: U.uNight }, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
  });
  // per-pool radial falloff using centre attribute
  {
    const pos = poolMesh.geometry.attributes.position; const n = pos.count; const ctr = new Float32Array(n * 2);
    for (let i = 0; i < n; i += 60) { const c = [pos.getX(i), pos.getZ(i)]; for (let k = 0; k < 60; k++) { ctr[(i + k) * 2] = c[0]; ctr[(i + k) * 2 + 1] = c[1]; } }
    poolMesh.geometry.setAttribute('ctr', new THREE.BufferAttribute(ctr, 2));
    poolMesh.material.vertexShader = `attribute vec2 ctr; varying vec2 vC; varying vec3 vWp; void main(){ vC=ctr; vec4 wp=modelMatrix*vec4(position,1.); vWp=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`;
    poolMesh.material.fragmentShader = `uniform float uNight; varying vec2 vC; varying vec3 vWp; void main(){ float d=length(vWp.xz-vC)/95.; float a=pow(max(1.-d,0.),2.)*0.22*uNight; gl_FragColor=vec4(vec3(1.0,0.74,0.45)*a,1.); }`;
  }
  group.add(poolMesh);

  return { group, runways, stands, inApron, taxiOnApron, towerP, lights, labelMat };
}

function groundLightMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */`
      attribute vec3 lcol; attribute float lsize; attribute vec2 lkind;
      uniform float uNight, uTime, uPix;
      varying vec3 vC; varying float vA;
      ${HAZE_GLSL}
      void main(){
        vec4 mv = modelViewMatrix*vec4(position,1.);
        float a = uNight;
        if (lkind.x > 0.5 && lkind.x < 1.5) { float t = fract(uTime*0.5 - lkind.y*0.5); a *= smoothstep(0.06,0.0,abs(t-0.1))*1.6 + 0.0; }
        if (lkind.x > 1.5) { a = max(a, 0.6) * step(0.5, fract(uTime*0.7)); }
        vec4 wp = modelMatrix*vec4(position,1.);
        a *= 1.0 - hazeAmt(wp.xyz);
        vC = lcol; vA = a;
        float ps = lsize * uPix / -mv.z; ps = ps > 7.0 ? 7.0 + (ps - 7.0) * 0.3 : ps;
        gl_PointSize = clamp(ps, 1.5, 22.0) * step(0.01, a);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying float vA;
      void main(){ vec2 d = gl_PointCoord-0.5; float r = length(d)*2.; float g = exp(-r*r*5.) ; if (g<0.02) discard; gl_FragColor = vec4(vC*(g*1.4+smoothstep(0.35,0.,r)*0.8)*vA, 1.); }`,
    uniforms: { uNight: U.uNight, uTime: U.uTime, uPix: { value: 800 }, uHaze: U.uHaze, uHazeC: U.uHazeC, uHazeR: U.uHazeR },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

export function onRunway(r, p, halfW) {
  const dx = p[0] - r.S[0], dz = p[1] - r.S[1];
  const a = dx * r.u[0] + dz * r.u[1]; const b = -dx * r.u[1] + dz * r.u[0];
  return a > -5 && a < r.len + 5 && Math.abs(b) <= halfW;
}
export function distToRunway(r, p) {
  const dx = p[0] - r.S[0], dz = p[1] - r.S[1];
  const a = dx * r.u[0] + dz * r.u[1]; const b = -dx * r.u[1] + dz * r.u[0];
  const da = a < 0 ? -a : a > r.len ? a - r.len : 0;
  return Math.hypot(da, b);
}
