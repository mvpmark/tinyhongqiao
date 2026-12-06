import './cm.js';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import osm from './data/osm.json';
import flights from './data/flights.gen.json';
import { U, presetForClock, preset, applyPreset } from './env.js';
import { buildWorld } from './world.js';
import { Aircraft3D, FleetLights, emissiveMats } from './aircraft.js';
import { AIRLINE_NAMES } from './livery.js';
import { TaxiGraph } from './graph.js';
import { Sim, T0, T_START, T_END, fmt, PHASE_ZH } from './sim.js';

const $ = id => document.getElementById(id);
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(24, 1, 8, 80000);
const controls = new MapControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.screenSpacePanning = false;
controls.maxPolarAngle = 1.2; controls.minDistance = 90; controls.maxDistance = 9000;
controls.zoomToCursor = true;
const HOME = { t: new THREE.Vector3(-230, 0, 120), c: new THREE.Vector3(1950, 2350, 3350) };
camera.position.copy(HOME.c); controls.target.copy(HOME.t); controls.update();

const sun = new THREE.DirectionalLight(0xffffff, 2); scene.add(sun);
const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.5); scene.add(hemi);

const world = buildWorld(osm, scene);
const graph = new TaxiGraph(osm, world);
const sim = new Sim(flights, osm, world, graph);
const fleetLights = new FleetLights(1600); scene.add(fleetLights.points);
window.__thq = { sim, graph, world, camera, controls };

// ---------- state ----------
let speed = 4, sky = 'auto', tv = false, showLabels = true, selected = null, follow = false;
const objs = new Map();

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  const uPix = h * renderer.getPixelRatio() / (2 * Math.tan(camera.fov * Math.PI / 360));
  world.lights.material.uniforms.uPix.value = uPix; fleetLights.mat.uniforms.uPix.value = uPix;
}
addEventListener('resize', resize); resize();

// ---------- HUD ----------
const W = flights.weather || {}, OV = flights.overview || {};
$('wx').textContent = `${W.type || ''} ${W.temp ? W.temp + '°C' : ''} · 风 ${W.windDir || '—'}° ${W.wind ?? ''}${W.windUnit === '米/秒' ? 'm/s' : ''}${/CAVOK/.test(W.metar || '') ? ' · CAVOK' : ''}`;
$('ov').textContent = OV.status ? `执行 ${OV.status.executeNum} 班 · 准点率 ${OV.status.onTimeRate}%` : '—';
const alName = c => AIRLINE_NAMES[c] || c || '';

function setSky(v) {
  sky = v; for (const b of $('sky').children) b.classList.toggle('on', b.dataset.v === v);
}
let lastPresetKey = '';
function updateSky() {
  const p = sky === 'auto' ? presetForClock(sim.t) : preset(sky);
  const key = JSON.stringify(p);
  if (key !== lastPresetKey) {
    lastPresetKey = key; applyPreset(p, { sun, hemi, scene, renderer });
    // apron floodlighting keeps aircraft liveries readable after dark
    hemi.color.set(p.amb).lerp(new THREE.Color('#b8c2dc'), p.night * 0.75); hemi.intensity = 1.6 + p.night * 1.4;
    document.body.classList.toggle('night', p.night > 0.6);
  }
  for (const m of emissiveMats) m.emissiveIntensity = U.uNight.value * 1.3;
  for (const m of world.labelMat) m.opacity = 1 - U.uNight.value * 0.5;
}

for (const b of $('spd').children) b.onclick = () => { speed = +b.dataset.v; for (const c of $('spd').children) c.classList.toggle('on', c === b); };
for (const b of $('sky').children) b.onclick = () => setSky(b.dataset.v);
$('mode').children[0].onclick = e => { tv = !tv; e.target.classList.toggle('on', tv); if (tv) { tvPick(); } else { follow = false; } };
$('mode').children[1].onclick = e => { showLabels = !showLabels; e.target.classList.toggle('on', showLabels); };
const slider = $('slider');
const SL0 = T_START, SL1 = T_END;
slider.oninput = () => { $('tlab').textContent = fmt(SL0 + (SL1 - SL0) * slider.value); };
slider.onchange = () => { jump(SL0 + (SL1 - SL0) * slider.value); };
function jump(t) {
  $('ld').textContent = '正在推演 ' + fmt(t) + ' 的场面…'; $('loading').style.opacity = 1; $('loading').style.display = 'flex';
  setTimeout(() => {
    sim.reset(t); clearObjs(); select(null);
    $('loading').style.opacity = 0; setTimeout(() => $('loading').style.display = 'none', 600);
  }, 30);
}
function clearObjs() { for (const o of objs.values()) o.dispose(); objs.clear(); }

const upEl = $('up');
function updateHUD() {
  $('clock').innerHTML = fmt(sim.t, true) + '<small>北京时间</small>';
  const ph = {}; for (const p of sim.planes) ph[p.phase] = (ph[p.phase] || 0) + 1;
  const air = (ph.approach || 0) + (ph.climb || 0), mov = (ph.taxiIn || 0) + (ph.taxiOut || 0) + (ph.push || 0) + (ph.hold || 0) + (ph.rollout || 0) + (ph.roll || 0) + (ph.lineup || 0) + (ph.start || 0);
  $('cnt').textContent = `空中 ${air} · 滑行 ${mov} · 停机 ${ph.parked || 0}`;
  if (!document.activeElement || document.activeElement !== slider) {
    slider.value = Math.max(0, Math.min(1, (sim.t - SL0) / (SL1 - SL0))); $('tlab').textContent = fmt(sim.t);
  }
  const up = sim.upcoming(6);
  upEl.innerHTML = up.map(f => `<div class="f" data-fn="${f.fn}"><span class="tag ${f.kind === 'arr' ? 'a' : 'd'}">${f.kind === 'arr' ? '进' : '出'}</span><b>${f.fn}</b><i>${f.kind === 'arr' ? '自' : '往'} ${f.city || ''} · ${f.term}</i><span class="t">${fmt(f.t)}</span></div>`).join('');
}
upEl.onclick = e => { const f = e.target.closest('.f'); if (!f) return; const p = sim.planes.find(p => p.arr?.fn === f.dataset.fn || p.dep?.fn === f.dataset.fn); if (p) { select(p); follow = true; } };

// ---------- detail card ----------
const card = $('card');
function select(p) {
  selected = p; follow = !!p && follow;
  if (!p) { card.style.display = 'none'; return; }
  card.style.display = 'block'; renderCard(true);
}
let cardKey = '';
function renderCard(force) {
  const p = selected; if (!p) return;
  const f = p.flight; const det = f.det || (f === p.arr ? p.dep?.det : p.arr?.det);
  const isArr = f.kind === 'arr';
  const key = p.id + p.phase + f.fn + (follow ? 1 : 0);
  if (!force && key === cardKey) { const s = card.querySelector('.spd'); if (s) s.textContent = spdTxt(p); return; }
  cardKey = key;
  const from = isArr ? f.city : '上海虹桥', to = isArr ? '上海虹桥' : f.city;
  const sched = isArr ? `计划 ${fmt(f.plan)}${f.act ? ' · 实际 ' + fmt(f.act) : f.est ? ' · 预计 ' + fmt(f.est) : ''}` : `计划 ${fmt(f.plan)}${f.est ? ' · 预计 ' + fmt(f.est) : ''}`;
  const img = det?.liveryAsset ? det.liveryAsset.replace('.png', '-prev.jpg') : null;
  const nxt = isArr && p.dep ? `<div class="row"><span class="k">后续航班</span><b>${p.dep.fn} 往 ${p.dep.city} ${fmt(p.dep.t)}</b></div>` : '';
  card.innerHTML = `
    <div class="hd"><div><div class="fn">${f.fn}</div><div class="al">${alName(f.al)}${p.reg ? ' · ' + p.reg.replace(/^B(?!-)/, 'B-') : ''}</div></div><button class="x">×</button></div>
    <div class="route"><span>${from}</span><span class="ar"></span><span>${to}</span></div>
    <div class="ph"><b>${PHASE_ZH[p.phase] || p.phase}</b><span class="spd">${spdTxt(p)}</span></div>
    ${img ? `<img src="${img}" alt="${det.liveryName || ''}">` : ''}
    <div class="kv">
      <div class="row"><span class="k">${isArr ? '到达' : '起飞'}</span><b>${sched}</b></div>
      <div class="row"><span class="k">机型</span><b>${det?.type || p.T.name}${det?.type ? '' : '（机型示意）'}</b></div>
      <div class="row"><span class="k">航站楼 / 机位</span><b>${f.term}${p.stand ? ' · ' + p.stand.ref : (p.lastStand ? ' · ' + p.lastStand : '')}</b></div>
      ${p.special ? `<div class="row"><span class="k">涂装</span><b>${p.special}</b></div>` : ''}
      ${det?.ageYears ? `<div class="row"><span class="k">机龄</span><b>${det.ageYears} 年</b></div>` : ''}
      ${det?.ontimeRate ? `<div class="row"><span class="k">历史准点率</span><b>${det.ontimeRate}</b></div>` : ''}
      <div class="row"><span class="k">状态（快照）</span><b>${f.status || '—'}${delayTxt(f.delay)}</b></div>
      ${nxt}
    </div>
    <div class="btns"><button class="btn fol ${follow ? 'on' : ''}">${follow ? '取消跟随' : '跟随'}</button></div>
    ${!det ? '<div class="note">外观按航司随机分配机型，仅作示意。</div>' : ''}`;
  card.querySelector('.x').onclick = () => select(null);
  card.querySelector('.fol').onclick = () => { follow = !follow; tv = false; $('mode').children[0].classList.remove('on'); renderCard(true); };
}
function delayTxt(d) { const n = parseInt(d, 10); if (!n) return ''; return n > 0 ? ` · 延误 ${n} 分` : ` · 提前 ${-n} 分`; }
function spdTxt(p) {
  const kt = Math.round(p.v * 1.944);
  if (p.phase === 'parked') return p.dep && p.flight === p.dep ? `推出 ≈ ${fmt(p.dep.tPush)}` : '';
  if (p.phase === 'approach') return `${kt} kt · ${Math.round(p.y * 3.28)} ft · ${Math.max(0, Math.round(p.tTD - sim.t))} s 后接地`;
  if (p.phase === 'climb') return `${kt} kt · ${Math.round(p.y * 3.28)} ft`;
  return `${kt} kt`;
}

// ---------- labels ----------
const labelsEl = $('labels'); const pool = [];
const v3 = new THREE.Vector3();
let screenPts = [];
function updateLabels() {
  screenPts = [];
  const w = innerWidth, h = innerHeight; let n = 0;
  const camD = camera.position.distanceTo(controls.target);
  for (const p of sim.planes) {
    const o = objs.get(p.id); if (!o) continue;
    v3.set(p.x, p.y + p.T.h0 + p.T.vt.h + 2, p.z);
    const d = v3.distanceTo(camera.position);
    v3.project(camera);
    if (v3.z > 1 || v3.x < -1.1 || v3.x > 1.1 || v3.y < -1.1 || v3.y > 1.1) continue;
    const sx = (v3.x + 1) / 2 * w, sy = (1 - v3.y) / 2 * h;
    screenPts.push({ p, sx, sy });
    if (!showLabels && p !== selected) continue;
    const parked = p.phase === 'parked' || p.phase === 'start';
    if (parked && d > 2600 && p !== selected) continue;
    if (d > 16000 && p !== selected) continue;
    let el = pool[n]; if (!el) { el = document.createElement('div'); el.className = 'lb'; labelsEl.appendChild(el); pool[n] = el; }
    n++;
    const fn = p.flight.fn, txt = parked ? fn : `${fn}<small>${p.T.name}</small>`;
    if (el._t !== txt) { el.innerHTML = txt; el._t = txt; }
    const cls = 'lb' + (p === selected ? ' sel' : '') + (p.phase === 'approach' || p.phase === 'climb' ? ' air' : '');
    if (el.className !== cls) el.className = cls;
    const sc = parked ? 0.85 : 1;
    el.style.transform = `translate(${(sx - 6).toFixed(1)}px,${(sy - 26).toFixed(1)}px) scale(${sc})`;
    el.style.display = 'block'; el.style.opacity = parked && p !== selected ? 0.8 : 1;
  }
  for (let i = n; i < pool.length; i++) pool[i].style.display = 'none';
}

// picking
let down = null;
canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  let best = null, bd = 34;
  for (const s of screenPts) { const d = Math.hypot(s.sx - e.clientX, s.sy + 18 - e.clientY); if (d < bd) { bd = d; best = s.p; } }
  if (best) { select(best); } else if (selected) select(null);
});
canvas.addEventListener('pointerdown', () => { if (tv) { tv = false; $('mode').children[0].classList.remove('on'); follow = false; } }, { capture: true });
canvas.addEventListener('wheel', () => { if (tv) { tv = false; $('mode').children[0].classList.remove('on'); } }, { passive: true });

// ---------- TV mode ----------
let tvUntil = 0;
function tvPick() {
  const score = p => p.phase === 'roll' ? 9 : p.phase === 'rollout' ? 8 : p.phase === 'approach' && p.tTD - sim.t < 60 ? 7 : p.phase === 'push' ? 5 : p.phase === 'taxiOut' || p.phase === 'taxiIn' ? 4 : p.phase === 'climb' && p.y < 300 ? 3 : p.phase === 'hold' || p.phase === 'lineup' ? 3 : 0;
  const c = sim.planes.filter(p => score(p) > 0 && p !== selected).sort((a, b) => score(b) - score(a));
  if (c.length) {
    select(c[0]); follow = true;
    const dist = 420 + Math.random() * 380, az = Math.random() * Math.PI * 2, el = 0.35 + Math.random() * 0.35;
    const t = new THREE.Vector3(c[0].x, c[0].y, c[0].z);
    controls.target.copy(t);
    camera.position.set(t.x + Math.cos(az) * Math.cos(el) * dist, t.y + Math.sin(el) * dist, t.z + Math.sin(az) * Math.cos(el) * dist);
  }
  tvUntil = performance.now() + 22000;
}

// ---------- plane objects & lights ----------
function syncObjs() {
  const live = new Set();
  for (const p of sim.planes) {
    live.add(p.id);
    let o = objs.get(p.id);
    if (!o) { o = new Aircraft3D(p.type, p.al, p.special, p.reg); objs.set(p.id, o); scene.add(o.root); }
    o.set(p.x, p.y, p.z, p.hd, p.pitch, p.roll, p.gear);
  }
  for (const [id, o] of objs) if (!live.has(id)) { o.dispose(); objs.delete(id); if (selected && selected.id === id) select(null); }
}
const RED = [1, 0.08, 0.06], GRN = [0.1, 1, 0.3], WHT = [1, 1, 1], LAND = [1, 0.93, 0.78];
function updateLights(now) {
  fleetLights.begin();
  const nf = U.uNight.value, k = 0.45 + 0.55 * nf, tt = now / 1000;
  for (const p of sim.planes) {
    const o = objs.get(p.id); if (!o) continue;
    const m = o.inner.matrixWorld, L = o.lightsLocal, ph = p.phase;
    fleetLights.add(m, L.navL, RED, 1.3 * k); fleetLights.add(m, L.navR, GRN, 1.3 * k);
    fleetLights.add(m, L.tail, WHT, 1.0 * k);
    if (ph !== 'parked' || p.engines) {
      const b = (tt * 1.1 + p.id * 0.37) % 1 < 0.12;
      if (b) { fleetLights.add(m, L.bTop, RED, 2.4 * k); fleetLights.add(m, L.bBot, RED, 2.4 * k); }
    }
    const fast = ph === 'approach' || ph === 'rollout' || ph === 'roll' || ph === 'climb' || ph === 'lineup';
    if (fast) {
      const s = (tt * 0.9 + p.id * 0.21) % 1; if (s < 0.05 || (s > 0.13 && s < 0.18)) { fleetLights.add(m, L.navL, WHT, 3.2 * k); fleetLights.add(m, L.navR, WHT, 3.2 * k); }
    }
    if (ph === 'approach' || ph === 'roll' || ph === 'rollout' || ph === 'lineup' || (ph === 'climb' && p.y < 600)) { fleetLights.add(m, L.landL, LAND, 4.5 * k); fleetLights.add(m, L.landR, LAND, 4.5 * k); }
    if (ph === 'taxiIn' || ph === 'taxiOut' || ph === 'hold' || ph === 'rollout') fleetLights.add(m, L.taxi, LAND, 3.0 * k);
  }
  fleetLights.end();
}

// ---------- loop ----------
sim.reset(T_START);
let last = performance.now(), hudT = 0;
const prevT = new THREE.Vector3();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  U.uTime.value = now / 1000;
  sim.advance(dt * speed, speed > 15 ? 1 : 0.5);
  if (sim.t > T_END) { sim.reset(T_START); clearObjs(); select(null); }
  updateSky();
  syncObjs();
  if (tv && now > tvUntil) tvPick();
  if (selected && (selected.gone || !sim.planes.includes(selected))) { select(null); if (tv) tvPick(); }
  if (follow && selected) {
    prevT.copy(controls.target);
    const tx = selected.x, ty = selected.y, tz = selected.z;
    const a = 1 - Math.exp(-dt * 6);
    controls.target.x += (tx - controls.target.x) * a; controls.target.y += (ty - controls.target.y) * a; controls.target.z += (tz - controls.target.z) * a;
    camera.position.add(prevT.sub(controls.target).negate());
  }
  controls.update();
  scene.updateMatrixWorld();
  updateLights(now);
  renderer.render(scene, camera);
  updateLabels();
  if (now - hudT > 250) { hudT = now; updateHUD(); if (selected) renderCard(false); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(t => { last = t; frame(t); $('loading').style.opacity = 0; setTimeout(() => $('loading').style.display = 'none', 700); });
addEventListener('keydown', e => {
  if (e.key === 'Escape') select(null);
  if (e.key === 'h') { follow = false; camera.position.copy(HOME.c); controls.target.copy(HOME.t); }
});
