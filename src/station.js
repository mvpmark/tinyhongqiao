import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, HAZE_GLSL, NOISE_GLSL } from './env.js';
import { hazeify } from './aircraft.js';
import { pointInPoly, shadowMaterial, STATION_PLATFORMS, STATION_BUILDINGS } from './world.js';

// ---------------------------------------------------------------------------
// Railway layer + Hongqiao station furniture built from OSM: shader track bed (ballast, sleepers, rails),
// the 16 island platforms, translucent platform canopies / hall roof, columns, track numbers and night lamps.
// ---------------------------------------------------------------------------
const PLAT_H = 1.25, ROOF = { 68: 12.5, 162: 12.5, 107: 21 };

const trackVS = /* glsl */`
attribute vec2 tr;
varying vec2 vT; varying vec3 vWp;
void main(){ vT = tr; vec4 wp = modelMatrix*vec4(position,1.); vWp = wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }`;
const trackFS = /* glsl */`
uniform vec3 uTint;
varying vec2 vT; varying vec3 vWp;
${NOISE_GLSL}
${HAZE_GLSL}
void main(){
  float aa = max(fwidth(vT.x), fwidth(vT.y));              // metres per pixel
  float fine = 1.0 - smoothstep(0.10, 0.42, aa);
  float mid = 1.0 - smoothstep(0.45, 1.8, aa);
  float far = smoothstep(0.7, 2.6, aa);
  float at = abs(vT.y);
  float n = fbm(vWp.xz*0.035), m = fbm(vWp.xz*0.18+11.);
  vec3 c = vec3(0.725, 0.678, 0.627) * (1.0 + 0.4*((n-0.5)*0.35 + (m-0.5)*0.18));
  float f = fract(vT.x/0.65);
  float sl = smoothstep(0.17, 0.22, f) * smoothstep(0.64, 0.59, f) * smoothstep(1.42, 1.32, at);
  c = mix(c, vec3(0.60, 0.575, 0.55), sl*fine*0.85);
  float rw = max(0.075, aa*0.9);
  float r = smoothstep(rw+aa, rw, abs(at-0.7175));
  c = mix(c, vec3(0.27, 0.26, 0.255), r*(0.3+0.7*mid));
  c = mix(c, vec3(0.43, 0.385, 0.345), far*smoothstep(1.15, 0.45, at)*0.9);
  c *= uTint;
  gl_FragColor = vec4(mix(c, uHaze, hazeAmt(vWp)), 1.0);
}`;
function trackMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: trackVS, fragmentShader: trackFS,
    uniforms: { uTint: U.uTint, uHaze: U.uHaze, uHazeC: U.uHazeC, uHazeR: U.uHazeR },
    depthWrite: false, depthTest: false,
  });
}

// track bed: one quad per segment carrying (arc length, lateral offset) for the fragment shader
export function buildTrackBed(osm) {
  const P = [], T = [];
  for (const r of osm.rail) {
    if (r.tunnel === 'yes' || r.railway === 'subway') continue;
    const pts = r.p, n = pts.length; if (n < 2) continue;
    const nrm = [], len = [];
    for (let i = 0; i < n - 1; i++) {
      const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L = Math.hypot(dx, dz) || 1;
      len.push(L); nrm.push([-dz / L, dx / L]);
    }
    const off = [];
    for (let i = 0; i < n; i++) {
      const a = nrm[Math.max(0, i - 1)], b = nrm[Math.min(n - 2, i)];
      let x = a[0] + b[0], z = a[1] + b[1]; const l = Math.hypot(x, z);
      if (l < 0.2) { x = b[0]; z = b[1]; } else { x /= l; z /= l; }
      const k = Math.min(2, 1 / Math.max(0.5, x * b[0] + z * b[1]));
      off.push([x * k, z * k]);
    }
    let s = 0; const hw = 2.1;
    for (let i = 0; i < n - 1; i++) {
      const a = pts[i], b = pts[i + 1], oa = off[i], ob = off[i + 1], s1 = s + len[i];
      const v = [
        [a[0] + oa[0] * hw, a[1] + oa[1] * hw, s, hw], [b[0] + ob[0] * hw, b[1] + ob[1] * hw, s1, hw],
        [b[0] - ob[0] * hw, b[1] - ob[1] * hw, s1, -hw], [a[0] - oa[0] * hw, a[1] - oa[1] * hw, s, -hw],
      ];
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(v[k][0], 0, v[k][1]); T.push(v[k][2], v[k][3]); }
      s = s1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('tr', new THREE.Float32BufferAttribute(T, 2));
  const m = new THREE.Mesh(g, trackMaterial()); m.renderOrder = -87; m.frustumCulled = false; m.matrixAutoUpdate = false;
  return m;
}

// ---------- helpers ----------
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const open = ring => { const r = ring.slice(); if (r.length > 1 && same(r[0], r[r.length - 1])) r.pop(); return r; };
function colorize(geo, colorOf) {
  geo = geo.index ? geo.toNonIndexed() : geo; geo.computeVertexNormals();
  const n = geo.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const c = colorOf(geo.attributes.normal.getY(i)); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k);
  return geo;
}
const solidCol = hex => { const c = new THREE.Color(hex); return () => c; };
function box(cx, cy, cz, sx, sy, sz, rotY, hex) {
  const g = new THREE.BoxGeometry(sx, sy, sz); g.rotateY(rotY); g.translate(cx, cy, cz); return colorize(g, solidCol(hex));
}
function numberAtlas() {
  const c = document.createElement('canvas'); c.width = 768; c.height = 640; const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 30; i++) {
    const x = (i % 6) * 128, y = Math.floor(i / 6) * 128;
    g.fillStyle = '#1d4f91'; g.beginPath(); g.roundRect(x + 8, y + 8, 112, 112, 16); g.fill();
    g.fillStyle = '#fff'; g.font = `700 ${i < 9 ? 84 : 70}px "Helvetica Neue", Arial, sans-serif`; g.fillText(String(i + 1), x + 64, y + 68);
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}

// ---------- platforms ----------
const CLR = 1.8;                                              // platform edge to track centre line (m)
const trackX = (net, n, z) => { for (const eid of net.tracks[n].chain) { const x = net.xAtZ(eid, z); if (x != null) return x; } return null; };
function xSpan(ring, z) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if ((a[1] - z) * (b[1] - z) <= 0 && a[1] !== b[1]) { const x = a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]); if (x < lo) lo = x; if (x > hi) hi = x; }
  }
  return [lo, hi];
}
const median = a => { const t = a.slice().sort((p, q) => p - q); return t[t.length >> 1]; };
// The OSM outlines sit 2-5 m away from the track centre lines, so the track-facing platform edges are re-cut from the tracks
// themselves (the trains run on those same lines): island platforms become the strip between their two tracks.
function platformFrame(net, pl) {
  let ring = open(pl.ring), z0 = Infinity, z1 = -Infinity;
  for (const p of ring) { z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const N = Math.max(2, Math.ceil((z1 - z0) / 6)), zs = Array.from({ length: N + 1 }, (_, i) => z0 + (z1 - z0) * i / N);
  const clampZ = z => Math.min(z1 - 1, Math.max(z0 + 1, z));
  const two = pl.refs.length === 2, eastSide = !two && pl.refs[0] === 30;
  let xe, xw;
  if (two) {
    const e = Math.min(...pl.refs), w = Math.max(...pl.refs);
    xe = zs.map(z => { const t = trackX(net, e, z); return t == null ? xSpan(ring, clampZ(z))[1] : t - CLR; });
    xw = zs.map(z => { const t = trackX(net, w, z); return t == null ? xSpan(ring, clampZ(z))[0] : t + CLR; });
    ring = [...zs.map((z, i) => [xe[i], z]), ...zs.map((z, i) => [xw[i], z]).reverse()];
  } else {
    const tn = pl.refs[0];
    const d = zs.slice(1, -1).map(z => { const t = trackX(net, tn, z), [lo, hi] = xSpan(ring, z); return t == null ? NaN : eastSide ? t - CLR - hi : t + CLR - lo; }).filter(Number.isFinite);
    const dx = d.length ? median(d) : 0;
    ring = ring.map(p => [p[0] + dx, p[1]]);
    xe = zs.map(z => xSpan(ring, clampZ(z))[1]); xw = zs.map(z => xSpan(ring, clampZ(z))[0]);
  }
  const at = (arr, z) => { const f = Math.min(N, Math.max(0, (z - z0) / (z1 - z0) * N)), i = Math.min(N - 1, Math.floor(f)); return arr[i] + (arr[i + 1] - arr[i]) * (f - i); };
  return { ring, zs, xe, xw, z0, z1, eFace: two || eastSide, wFace: two || !eastSide, xeAt: z => at(xe, z), xwAt: z => at(xw, z) };
}
// flat ribbon (x ± hw) following an x(z) profile
function ribbon(zs, xs, hw, y, hex) {
  const P = [], Nn = [], C = [], c = new THREE.Color(hex);
  const v = (x, z) => { P.push(x, y, z); Nn.push(0, 1, 0); C.push(c.r, c.g, c.b); };
  for (let i = 0; i < zs.length - 1; i++) {
    v(xs[i] - hw, zs[i]); v(xs[i + 1] - hw, zs[i + 1]); v(xs[i] + hw, zs[i]);
    v(xs[i] + hw, zs[i]); v(xs[i + 1] - hw, zs[i + 1]); v(xs[i + 1] + hw, zs[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return g;
}

// ---------- station ----------
export function buildStation(osm, scene, lightsMat, net) {
  const group = new THREE.Group(); group.name = 'station'; scene.add(group);
  group.add(buildTrackBed(osm));

  const roofs = STATION_BUILDINGS.map(i => ({ i, ring: osm.buildings[i].ring, h: ROOF[i] }));
  const roofAt = p => { for (const r of roofs) if (pointInPoly(p, r.ring)) return r.h; return 0; };

  const solids = [], lamps = [], decals = [];
  const platforms = STATION_PLATFORMS.map(i => {
    const pl = osm.platforms[i], refs = (pl.tags.ref || '').split(';').map(Number);
    const rec = { i, refs, name: pl.tags.name, tags: pl.tags, ring: pl.ring };
    return Object.assign(rec, platformFrame(net, rec));
  });

  for (const pl of platforms) {
    const shape = new THREE.Shape(pl.ring.map(p => new THREE.Vector2(p[0], -p[1])));
    const g = new THREE.ExtrudeGeometry(shape, { depth: PLAT_H, bevelEnabled: false }); g.rotateX(-Math.PI / 2);
    const top = new THREE.Color('#dcd9d1'), side = new THREE.Color('#aba9a3');
    solids.push(colorize(g, ny => ny > 0.5 ? top : side));

    // safety line along every edge that faces a track
    const yl = PLAT_H + 0.012;
    if (pl.eFace) solids.push(ribbon(pl.zs, pl.xe.map(x => x - 1.0), 0.25, yl, '#e3bd3a'));
    if (pl.wFace) solids.push(ribbon(pl.zs, pl.xw.map(x => x + 1.0), 0.25, yl, '#e3bd3a'));
    // track number plates at both ends, on the platform next to the track they name (smaller number = east edge)
    const place = (no, east) => { for (const z of [pl.z0 + 12, pl.z1 - 12]) decals.push({ no, p: [east ? pl.xeAt(z) - 3.0 : pl.xwAt(z) + 3.0, z] }); };
    if (pl.refs.length === 2) { place(Math.min(...pl.refs), true); place(Math.max(...pl.refs), false); }
    else place(pl.refs[0], pl.refs[0] === 30);

    // columns, beams along the centre line and canopy lamps
    const cols = [];
    for (let z = pl.z0 + 14; z < pl.z1 - 8; z += 36) {
      const x = (pl.xeAt(z) + pl.xwAt(z)) / 2, h = roofAt([x, z]); if (!h) continue;
      cols.push({ x, z, h });
      solids.push(box(x, (h - 1.2 + PLAT_H) / 2, z, 0.7, h - 1.2 - PLAT_H, 0.7, 0, '#cfd2d6'));
    }
    for (let k = 0; k + 1 < cols.length; k++) {
      const a = cols[k], b = cols[k + 1]; if (a.h !== b.h || b.z - a.z > 40) continue;
      solids.push(box((a.x + b.x) / 2, a.h - 0.25, (a.z + b.z) / 2, 0.7, 0.9, Math.hypot(b.x - a.x, b.z - a.z), Math.atan2(b.x - a.x, b.z - a.z), '#d3d6da'));
    }
    for (let z = pl.z0 + 10; z < pl.z1 - 4; z += 27) {
      const x = (pl.xeAt(z) + pl.xwAt(z)) / 2, h = roofAt([x, z]); if (!h) continue;
      lamps.push([x, h - 1.6, z]);
    }
  }

  // roofs: translucent glazing with a rim fascia
  const glass = [], hallGlass = [], rimGeos = [];
  for (const r of roofs) {
    const ring = open(r.ring);
    const sh = new THREE.Shape(ring.map(p => new THREE.Vector2(p[0], -p[1])));
    const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); g.translate(0, r.h, 0); (r.i === 107 ? hallGlass : glass).push(g);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
      const q = new THREE.BoxGeometry(L, 1.1, 0.4); q.rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0])); q.translate((a[0] + b[0]) / 2, r.h - 0.3, (a[1] + b[1]) / 2);
      rimGeos.push(colorize(q, solidCol('#e4e7ea')));
    }
  }

  const stdMat = hazeify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0 }), 0.95);
  const solidMesh = new THREE.Mesh(mergeGeometries([...solids, ...rimGeos]), stdMat); solidMesh.matrixAutoUpdate = false; group.add(solidMesh);
  for (const [list, opacity] of [[glass, 0.22], [hallGlass, 0.36]]) {
    if (!list.length) continue;
    const mat = hazeify(new THREE.MeshStandardMaterial({ color: '#dce8ea', roughness: 0.35, metalness: 0.0, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }), 0.95);
    const geo = mergeGeometries(list);
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 3; mesh.matrixAutoUpdate = false; group.add(mesh);
    const sh = new THREE.Mesh(geo, shadowMaterial(opacity * 1.0)); sh.renderOrder = -60; sh.frustumCulled = false; sh.matrixAutoUpdate = false; group.add(sh);
  }

  // track-number plates
  {
    const P = [], UV = [], tex = numberAtlas();
    for (const d of decals) {
      const k = d.no - 1, u0 = (k % 6) / 6, v0 = 1 - (Math.floor(k / 6) + 1) / 5, du = 1 / 6, dv = 1 / 5, h = 1.15, y = PLAT_H + 0.04;
      const x = d.p[0], z = d.p[1];
      const q = [[x - h, z + h, u0, v0], [x + h, z + h, u0 + du, v0], [x + h, z - h, u0 + du, v0 + dv], [x - h, z - h, u0, v0 + dv]];
      for (const i of [0, 1, 2, 0, 2, 3]) { P.push(q[i][0], y, q[i][1]); UV.push(q[i][2], q[i][3]); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    const m = new THREE.Mesh(g, hazeify(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0.95));
    m.renderOrder = 2; m.matrixAutoUpdate = false; group.add(m);
  }

  // night lamps under the canopies (shares the airport's point-light material)
  let lights = null;
  if (lamps.length && lightsMat) {
    const pos = new Float32Array(lamps.length * 3), col = new Float32Array(lamps.length * 3), sz = new Float32Array(lamps.length), kd = new Float32Array(lamps.length * 2);
    const c = new THREE.Color('#fff0d6');
    lamps.forEach((l, i) => { pos.set(l, i * 3); col.set([c.r, c.g, c.b], i * 3); sz[i] = 5; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('lcol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('lsize', new THREE.BufferAttribute(sz, 1)); g.setAttribute('lkind', new THREE.BufferAttribute(kd, 2));
    lights = new THREE.Points(g, lightsMat); lights.frustumCulled = false; lights.renderOrder = 5; group.add(lights);
  }

  return { group, platforms, platformH: PLAT_H };
}
