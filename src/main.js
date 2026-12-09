import './cm.js';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import osm from './data/osm.json';
import flights from './data/flights.gen.json';
import trainData from './data/trains.gen.json';
import { U, presetForClock, preset, applyPreset } from './env.js';
import { buildWorld } from './world.js';
import { buildStation } from './station.js';
import { Aircraft3D, FleetLights, emissiveMats } from './aircraft.js';
import { AIRLINE_NAMES } from './livery.js';
import { TaxiGraph } from './graph.js';
import { Plan, LINE_ZH } from './trainplan.js';
import { TrainFleet } from './trainmodel.js';
import { Sim, T0, T_START, T_END, fmt, PHASE_ZH } from './sim.js';

import { place, localized, airlines, phase, lines } from '../public/i18n.mjs';
const en = document.documentElement.lang === 'en';
const say = (cn, english) => en ? english : cn;
const locationName = value => place(value, en);
const report = value => localized(value, en);
const side = isArr => isArr ? say('自', 'From') : say('往', 'To');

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
const STATION = { t: new THREE.Vector3(-1700, 0, 150), c: new THREE.Vector3(-1250, 520, 960) };
camera.position.copy(HOME.c); controls.target.copy(HOME.t); controls.update();

const sun = new THREE.DirectionalLight(0xffffff, 2); scene.add(sun);
const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.5); scene.add(hemi);

const world = buildWorld(osm, scene);
const plan = new Plan(osm, trainData.entries);
const station = buildStation(osm, scene, world.lights.material, plan.net);
const graph = new TaxiGraph(osm, world);
const sim = new Sim(flights, osm, world, graph);
const fleet = new TrainFleet(scene);
fleet.prepare([...new Set(plan.services.map(s => s.type))]);
const fleetLights = new FleetLights(2200); scene.add(fleetLights.points);
window.__thq = { sim, graph, world, camera, controls, scene, station, plan, fleet };

// ---------- state ----------
let speed = 4, sky = 'auto', tv = false, showLabels = true, selected = null, selTrain = null, follow = false;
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
$('wx').textContent = `${report(W.type) || ''} ${W.temp ? W.temp + '°C' : ''} · ${say('风', 'Wind')} ${W.windDir || '—'}° ${W.wind ?? ''}${W.windUnit === '米/秒' ? 'm/s' : ''}${/CAVOK/.test(W.metar || '') ? ' · CAVOK' : ''}`;
$('ov').textContent = OV.status ? say(`执行 ${OV.status.executeNum} 班 · 准点率 ${OV.status.onTimeRate}%`, `${OV.status.executeNum} flights · ${OV.status.onTimeRate}% on time`) : '—';
const alName = c => (en ? airlines[c] : AIRLINE_NAMES[c]) || c || '';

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
// ---------- camera views ----------
const VIEWS = { air: HOME, rail: STATION };
let fly = null;
function setView(v) { for (const b of $('view').children) b.classList.toggle('on', b.dataset.v === v); }
function flyTo(to, dur = 1600, keepFollow = false) {
  if (!keepFollow) follow = false;
  tv = false; $('mode').children[0].classList.remove('on');
  fly = { t0: performance.now(), dur, ft: controls.target.clone(), fc: camera.position.clone(), to };
}
for (const b of $('view').children) b.onclick = () => { flyTo(VIEWS[b.dataset.v]); setView(b.dataset.v); };
const slider = $('slider');
const SL0 = T_START, SL1 = T_END;
slider.oninput = () => { $('tlab').textContent = fmt(SL0 + (SL1 - SL0) * slider.value); };
slider.onchange = () => { jump(SL0 + (SL1 - SL0) * slider.value); };
function jump(t) {
  $('ld').textContent = say('正在推演 ' + fmt(t) + ' 的场面…', 'Simulating ' + fmt(t) + '…'); $('loading').style.opacity = 1; $('loading').style.display = 'flex';
  setTimeout(() => {
    sim.reset(t); clearObjs(); select(null);
    $('loading').style.opacity = 0; setTimeout(() => $('loading').style.display = 'none', 600);
  }, 30);
}
function clearObjs() { for (const o of objs.values()) o.dispose(); objs.clear(); }

const upEl = $('up');
function updateHUD() {
  $('clock').innerHTML = fmt(sim.t, true) + '<small>' + say('北京时间', 'UTC+8') + '</small>';
  const ph = {}; for (const p of sim.planes) ph[p.phase] = (ph[p.phase] || 0) + 1;
  const air = (ph.approach || 0) + (ph.climb || 0), mov = (ph.taxiIn || 0) + (ph.taxiOut || 0) + (ph.push || 0) + (ph.hold || 0) + (ph.rollout || 0) + (ph.roll || 0) + (ph.lineup || 0) + (ph.start || 0);
  $('cnt').textContent = say(`空中 ${air} · 滑行 ${mov} · 停机 ${ph.parked || 0}`, `Air ${air} · Moving ${mov} · At stand ${ph.parked || 0}`);
  if (!document.activeElement || document.activeElement !== slider) {
    slider.value = Math.max(0, Math.min(1, (sim.t - SL0) / (SL1 - SL0))); $('tlab').textContent = fmt(sim.t);
  }
  const up = sim.upcoming(6);
  updateTrainHUD();
  upEl.innerHTML = up.map(f => `<div class="f" data-fn="${f.fn}"><span class="tag ${f.kind === 'arr' ? 'a' : 'd'}">${f.kind === 'arr' ? say('进','A') : say('出','D')}</span><b>${f.fn}</b><i>${side(f.kind === 'arr')} ${locationName(f.city) || ''} · ${f.term}</i><span class="t">${fmt(f.t)}</span></div>`).join('');
}
// high-speed rail: sorted arrival / departure events from the plan
const tEvents = [];
for (const s of plan.services) { if (s.a != null) tEvents.push({ s, k: 'a', t: s.tArr }); if (s.t != null) tEvents.push({ s, k: 'd', t: s.tDep }); }
tEvents.sort((a, b) => a.t - b.t);
const tupEl = $('tup');
function updateTrainHUD() {
  let stand = 0, move = 0;
  for (let i = 0; i < fleet.n; i++) { if (fleet.items[i].phase === 2) stand++; else move++; }
  $('tcnt').textContent = say(`在站 ${stand} · 进出站 ${move}`, `At platform ${stand} · Moving ${move}`);
  const i0 = tEvents.findIndex(e => e.t >= sim.t - 15), list = i0 < 0 ? [] : tEvents.slice(i0, i0 + 4);
  tupEl.innerHTML = list.map(e => `<div class="f" data-id="${e.s.id}"><span class="tag ${e.k === 'a' ? 'ta' : 'td'}">${e.k === 'a' ? say('到','A') : say('发','D')}</span><b>${e.s.code}</b><i>${side(e.k === 'a')} ${locationName(e.k === 'a' ? e.s.o : e.s.d)} · ${say(e.s.track + ' 道', 'Track ' + e.s.track)}</i><span class="t">${fmt(e.t)}</span></div>`).join('');
}
tupEl.onclick = e => {
  const f = e.target.closest('.f'); if (!f) return;
  const s = plan.services.find(x => x.id === +f.dataset.id), it = s && trainItem(s);
  if (!it) { flyTo(STATION); setView('rail'); return; }
  selectTrain(s); follow = true; focusTrain(it);
};
upEl.onclick = e => { const f = e.target.closest('.f'); if (!f) return; const p = sim.planes.find(p => p.arr?.fn === f.dataset.fn || p.dep?.fn === f.dataset.fn); if (p) { select(p); follow = true; } };

// ---------- detail card ----------
const card = $('card');
function select(p) {
  selected = p; selTrain = null; follow = !!p && follow;
  if (!p) { card.style.display = 'none'; return; }
  card.style.display = 'block'; renderCard(true);
}
function selectTrain(s) {
  selected = null; selTrain = s; follow = !!s && follow;
  if (!s) { card.style.display = 'none'; return; }
  card.style.display = 'block'; renderTrainCard(true);
}
const trainItem = s => { for (let i = 0; i < fleet.n; i++) if (fleet.items[i].svc === s) return fleet.items[i]; return null; };
// bring the camera to a train that is far from the current view
function focusTrain(it) {
  if (Math.hypot(camera.position.x - it.x, camera.position.z - it.z) < 1500) return;
  const a = Math.atan2(it.tz, it.tx) + 0.9, d = 420;
  flyTo({ t: new THREE.Vector3(it.x, 0, it.z), c: new THREE.Vector3(it.x + Math.cos(a) * d * 0.9, d * 0.55, it.z + Math.sin(a) * d * 0.9) }, 1400, true);
  setView('');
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
  const sched = isArr ? `${say('计划','Sched.')} ${fmt(f.plan)}${f.act ? say(' · 实际 ', ' · Actual ') + fmt(f.act) : f.est ? say(' · 预计 ', ' · Est. ') + fmt(f.est) : ''}` : `${say('计划','Sched.')} ${fmt(f.plan)}${f.est ? say(' · 预计 ', ' · Est. ') + fmt(f.est) : ''}`;
  const img = det?.liveryAsset ? det.liveryAsset.replace('.png', '-prev.jpg') : null;
  const nxt = isArr && p.dep ? `<div class="row"><span class="k">${say('后续航班','Next flight')}</span><b>${p.dep.fn} ${side(false)} ${locationName(p.dep.city)} ${fmt(p.dep.t)}</b></div>` : '';
  card.innerHTML = `
    <div class="hd"><div><div class="fn">${f.fn}</div><div class="al">${alName(f.al)}${p.reg ? ' · ' + p.reg.replace(/^B(?!-)/, 'B-') : ''}</div></div><button class="x">×</button></div>
    <div class="route"><span>${locationName(from)}</span><span class="ar"></span><span>${locationName(to)}</span></div>
    <div class="ph"><b>${(en ? phase[p.phase] : PHASE_ZH[p.phase]) || p.phase}</b><span class="spd">${spdTxt(p)}</span></div>
    ${img ? `<img src="${img}" alt="${report(det.liveryName) || ''}">` : ''}
    <div class="kv">
      <div class="row"><span class="k">${isArr ? say('到达','Arrival') : say('起飞','Departure')}</span><b>${sched}</b></div>
      <div class="row"><span class="k">${say('机型','Aircraft type')}</span><b>${det?.type || p.T.name}${det?.type ? '' : say('（机型示意）',' (illustrative)')}</b></div>
      <div class="row"><span class="k">${say('航站楼 / 机位','Terminal / Stand')}</span><b>${f.term}${p.stand ? ' · ' + p.stand.ref : (p.lastStand ? ' · ' + p.lastStand : '')}</b></div>
      ${p.special ? `<div class="row"><span class="k">${say('涂装','Livery')}</span><b>${report(p.special)}</b></div>` : ''}
      ${det?.ageYears ? `<div class="row"><span class="k">${say('机龄','Aircraft age')}</span><b>${det.ageYears}${say(' 年',' years')}</b></div>` : ''}
      ${det?.ontimeRate ? `<div class="row"><span class="k">${say('历史准点率','Historical on-time rate')}</span><b>${det.ontimeRate}</b></div>` : ''}
      <div class="row"><span class="k">${say('状态（快照）','Snapshot status')}</span><b>${report(f.status) || '—'}${delayTxt(f.delay)}</b></div>
      ${nxt}
    </div>
    <div class="btns"><button class="btn fol ${follow ? 'on' : ''}">${follow ? say('取消跟随','Stop following') : say('跟随','Follow')}</button></div>
    ${!det ? '<div class="note">' + say('外观按航司随机分配机型，仅作示意。','Aircraft appearance is illustrative.') + '</div>' : ''}`;
  card.querySelector('.x').onclick = () => select(null);
  card.querySelector('.fol').onclick = () => { follow = !follow; tv = false; $('mode').children[0].classList.remove('on'); renderCard(true); };
}
function delayTxt(d) { const n = parseInt(d, 10); if (!n) return ''; return n > 0 ? say(` · 延误 ${n} 分`, ` · ${n} min late`) : say(` · 提前 ${-n} 分`, ` · ${-n} min early`); }
function spdTxt(p) {
  const kt = Math.round(p.v * 1.944);
  if (p.phase === 'parked') return p.dep && p.flight === p.dep ? `${say('推出','Pushback')} ≈ ${fmt(p.dep.tPush)}` : '';
  if (p.phase === 'approach') return `${kt} kt · ${Math.round(p.y * 3.28)} ft · ${Math.max(0, Math.round(p.tTD - sim.t))} s ${say('后接地','to touchdown')}`;
  if (p.phase === 'climb') return `${kt} kt · ${Math.round(p.y * 3.28)} ft`;
  return `${kt} kt`;
}

const TRAIN_PH = en ? { 1: 'Arriving', 2: 'At platform', 3: 'Departing' } : { 1: '进站', 2: '停靠站台', 3: '出站' };
const trainFam = t => /^CRH/.test(t) ? say('和谐号','Hexie') : /-Z$/.test(t) ? say('智能复兴号','Smart Fuxing') : say('复兴号','Fuxing');
const lineZh = k => (en ? lines[k] : LINE_ZH[k]) || '—';
function trainPhase(s, ph) {
  if (ph === 1 && s.kind === 'orig') return say('出库入线','Leaving depot');
  if (ph === 3 && s.kind === 'term') return say('出站回库','Returning to depot');
  return TRAIN_PH[ph] || '—';
}
function trainSpd(s, it) {
  if (!it) return '';
  if (it.phase === 2) return s.kind === 'term' ? say(`约 ${fmt(s.tDep)} 回库`, `Depot ≈ ${fmt(s.tDep)}`) : `${say('发车','Dep.')} ${fmt(s.tDep)}`;
  return `${Math.round(it.v * 3.6)} km/h`;
}
function renderTrainCard(force) {
  const s = selTrain; if (!s) return;
  const it = trainItem(s), ph = it ? it.phase : 0;
  const key = 'T' + s.id + ph + (follow ? 1 : 0);
  if (!force && key === cardKey) { const e = card.querySelector('.spd'); if (e) e.textContent = trainSpd(s, it); return; }
  cardKey = key;
  const from = s.kind === 'orig' ? '上海虹桥' : s.o, to = s.kind === 'term' ? '上海虹桥' : s.d;
  const min = v => `${v > 0 ? '+' : '−'}${Math.max(1, Math.round(Math.abs(v) / 60))} ${say('分','min')}`;
  const adj = [s.shiftArr && Math.abs(s.shiftArr) >= 30 ? `${say('到站','Arr.')} ${min(s.shiftArr)}` : '', s.shiftDep && Math.abs(s.shiftDep) >= 30 ? `${say('发车','Dep.')} ${min(s.shiftDep)}` : ''].filter(Boolean).join(' · ');
  const line = s.kind === 'term' ? lineZh(s.lineA) : s.kind === 'orig' ? lineZh(s.lineD) : s.lineA === s.lineD ? lineZh(s.lineA) : `${lineZh(s.lineA)} → ${lineZh(s.lineD)}`;
  card.innerHTML = `
    <div class="hd"><div><div class="fn">${s.code}</div><div class="al">${trainFam(s.type)} ${s.type} · ${s.n} ${say('辆编组','cars')}</div></div><button class="x">×</button></div>
    <div class="route tr"><span>${locationName(from)}</span><span class="ar"></span><span>${locationName(to)}</span></div>
    <div class="ph"><b>${trainPhase(s, ph)}</b><span class="spd">${trainSpd(s, it)}</span></div>
    <div class="kv">
      <div class="row"><span class="k">${say('到站','Arrival')}</span><b>${s.a != null ? fmt(s.a) : say('始发','Origin')}</b></div>
      <div class="row"><span class="k">${say('发车','Departure')}</span><b>${s.t != null ? fmt(s.t) : say('终到','Terminus')}</b></div>
      <div class="row"><span class="k">${say('股道 / 站台','Track / Platform')}</span><b>${say(s.track + ' 道', 'Track ' + s.track)} · ${say(s.platform + ' 站台','Platform ' + s.platform)}</b></div>
      <div class="row"><span class="k">${say('车型 / 长度','Type / Length')}</span><b>${s.type} · ${Math.round(s.L)} m</b></div>
      <div class="row"><span class="k">${say('进出站线路','Rail corridor')}</span><b>${line}</b></div>
      ${s.flags.length ? `<div class="row"><span class="k">${say('标识','Service notes')}</span><b>${s.flags.slice(0, 3).map(report).join(' · ')}</b></div>` : ''}
      <div class="row"><span class="k">${say('状态','Schedule')}</span><b>${adj ? say('推演调整 ', 'Sim. adjustment: ') + adj : say('按 12306 时刻','From 12306 timetable')}</b></div>
    </div>
    <div class="btns"><button class="btn fol ${follow ? 'on' : ''}">${follow ? say('取消跟随','Stop following') : say('跟随','Follow')}</button></div>
    <div class="note">${say('股道、站台、车型与编组为示意推演；时刻取自 12306 周日时刻表。','Track, platform, train type and consist are illustrative. Times are based on a 12306 Sunday timetable.')}</div>`;
  card.querySelector('.x').onclick = () => selectTrain(null);
  card.querySelector('.fol').onclick = () => { follow = !follow; tv = false; $('mode').children[0].classList.remove('on'); renderTrainCard(true); };
}

// ---------- labels ----------
const labelsEl = $('labels'); const pool = [];
const v3 = new THREE.Vector3();
let screenPts = [];
const placeEl = document.createElement('div'); placeEl.className = 'lb place'; placeEl.textContent = locationName('上海虹桥站'); labelsEl.appendChild(placeEl);
const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
function updateLabels() {
  screenPts = [];
  const w = innerWidth, h = innerHeight; let n = 0;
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
  // trains: label at the consist centre, picking along head-centre-tail; labels are thinned out where they would overlap
  const placed = [], order = [];
  for (let i = 0; i < fleet.n; i++) order.push(fleet.items[i]);
  order.sort((a, b) => (b.svc === selTrain) - (a.svc === selTrain) || (b.phase !== 2) - (a.phase !== 2));
  for (const it of order) {
    const sel = it.svc === selTrain;
    v3.set(it.x, 7, it.z); const d = v3.distanceTo(camera.position); v3.project(camera);
    const behind = v3.z > 1, cx = (v3.x + 1) / 2 * w, cy = (1 - v3.y) / 2 * h;
    if (!behind && cx > -60 && cx < w + 60 && cy > -60 && cy < h + 60) {
      const hx = it.hx, hz = it.hz, tx = 2 * it.x - hx, tz = 2 * it.z - hz, pts = [];
      for (const [x, z] of [[hx, hz], [tx, tz]]) { v3.set(x, 3, z).project(camera); pts.push((v3.x + 1) / 2 * w, (1 - v3.y) / 2 * h); }
      screenPts.push({ t: it.svc, cx, cy, hx: pts[0], hy: pts[1], tx: pts[2], ty: pts[3] });
    }
    if (behind || (!showLabels && !sel) || (d > 4300 && !sel)) continue;
    if (cx < -60 || cx > w + 60 || cy < -60 || cy > h + 60) continue;
    if (!sel && placed.some(q => Math.abs(q[0] - cx) < 70 && Math.abs(q[1] - cy) < 24)) continue;
    placed.push([cx, cy]);
    let el = pool[n]; if (!el) { el = document.createElement('div'); el.className = 'lb'; labelsEl.appendChild(el); pool[n] = el; }
    n++;
    const txt = `${it.svc.code}<small>${it.svc.type}</small>`;
    if (el._t !== txt) { el.innerHTML = txt; el._t = txt; }
    const cls = 'lb tr' + (sel ? ' sel' : '') + (it.phase === 2 ? ' stop' : '');
    if (el.className !== cls) el.className = cls;
    el.style.transform = `translate(${(cx - 6).toFixed(1)}px,${(cy - 24).toFixed(1)}px)`;
    el.style.display = 'block'; el.style.opacity = 1;
  }
  for (let i = n; i < pool.length; i++) pool[i].style.display = 'none';
  // station name tag
  v3.set(-1700, 24, 150); const pd = v3.distanceTo(camera.position); v3.project(camera);
  const pv = showLabels && v3.z < 1 && pd > 650 && pd < 7000 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05;
  placeEl.style.display = pv ? 'block' : 'none';
  if (pv) placeEl.style.transform = `translate(${((v3.x + 1) / 2 * w - 34).toFixed(1)}px,${((1 - v3.y) / 2 * h - 26).toFixed(1)}px)`;
}

// picking
let down = null;
canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  let best = null, bt = null, bd = 34;
  for (const s of screenPts) {
    if (s.t) {
      const d = 2 * Math.min(segDist(e.clientX, e.clientY, s.hx, s.hy, s.cx, s.cy), segDist(e.clientX, e.clientY, s.cx, s.cy, s.tx, s.ty));
      if (d < bd) { bd = d; bt = s.t; best = null; }
    } else {
      const d = Math.hypot(s.sx - e.clientX, s.sy + 18 - e.clientY); if (d < bd) { bd = d; best = s.p; bt = null; }
    }
  }
  if (bt) selectTrain(bt); else if (best) select(best); else if (selected || selTrain) select(null);
});
canvas.addEventListener('pointerdown', () => { if (tv) { tv = false; $('mode').children[0].classList.remove('on'); follow = false; } }, { capture: true });
canvas.addEventListener('wheel', () => { if (tv) { tv = false; $('mode').children[0].classList.remove('on'); } }, { passive: true });

// ---------- TV mode ----------
let tvUntil = 0, tvWantTrain = false;
// moving trains whose head is inside the station throat are the interesting ones
function tvPickTrain() {
  const c = [];
  for (let i = 0; i < fleet.n; i++) {
    const it = fleet.items[i];
    if ((it.phase === 1 || it.phase === 3) && it.v > 2 && it.svc !== selTrain && it.hx > -2150 && it.hx < -1450 && it.hz > -160 && it.hz < 520) c.push(it);
  }
  if (!c.length) return false;
  const it = c[Math.floor(Math.random() * c.length)];
  selectTrain(it.svc); follow = true; fly = null;
  const dist = 300 + Math.random() * 240, az = Math.random() * Math.PI * 2, el = 0.28 + Math.random() * 0.3;
  const t = new THREE.Vector3(it.x, 3, it.z);
  controls.target.copy(t);
  camera.position.set(t.x + Math.cos(az) * Math.cos(el) * dist, t.y + Math.sin(el) * dist, t.z + Math.sin(az) * Math.cos(el) * dist);
  return true;
}
// alternates aircraft and trains; when no train is moving through the station throat yet,
// a short aircraft stint fills in and the train is retried right after
function tvPick() {
  const now = performance.now();
  if (tvWantTrain && tvPickTrain()) { tvWantTrain = false; tvUntil = now + 18000; return; }
  const score = p => p.phase === 'roll' ? 9 : p.phase === 'rollout' ? 8 : p.phase === 'approach' && p.tTD - sim.t < 60 ? 7 : p.phase === 'push' ? 5 : p.phase === 'taxiOut' || p.phase === 'taxiIn' ? 4 : p.phase === 'climb' && p.y < 300 ? 3 : p.phase === 'hold' || p.phase === 'lineup' ? 3 : 0;
  const c = sim.planes.filter(p => score(p) > 0 && p !== selected).sort((a, b) => score(b) - score(a));
  if (!c.length) {
    if (!tvWantTrain && tvPickTrain()) { tvUntil = now + 18000; return; }
    tvUntil = now + 3000; return;
  }
  select(c[0]); follow = true; fly = null;
  const dist = 420 + Math.random() * 380, az = Math.random() * Math.PI * 2, el = 0.35 + Math.random() * 0.35;
  const t = new THREE.Vector3(c[0].x, c[0].y, c[0].z);
  controls.target.copy(t);
  camera.position.set(t.x + Math.cos(az) * Math.cos(el) * dist, t.y + Math.sin(el) * dist, t.z + Math.sin(az) * Math.cos(el) * dist);
  tvUntil = now + (tvWantTrain ? 7000 : 22000);
  tvWantTrain = true;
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
  fleet.lights(fleetLights, k);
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
  fleet.update(plan, sim.t);
  const it = selTrain ? trainItem(selTrain) : null;
  if (selTrain && !it) { selectTrain(null); if (tv) tvPick(); }
  if (fly) {
    const k = Math.min(1, (now - fly.t0) / fly.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    controls.target.lerpVectors(fly.ft, fly.to.t, e); camera.position.lerpVectors(fly.fc, fly.to.c, e);
    if (k >= 1) fly = null;
  } else if (follow && (selected || it)) {
    prevT.copy(controls.target);
    const tx = selected ? selected.x : it.x, ty = selected ? selected.y : 3, tz = selected ? selected.z : it.z;
    const a = 1 - Math.exp(-dt * 6);
    controls.target.x += (tx - controls.target.x) * a; controls.target.y += (ty - controls.target.y) * a; controls.target.z += (tz - controls.target.z) * a;
    camera.position.add(prevT.sub(controls.target).negate());
  }
  controls.update();
  scene.updateMatrixWorld();
  updateLights(now);
  renderer.render(scene, camera);
  updateLabels();
  if (now - hudT > 250) { hudT = now; updateHUD(); if (selected) renderCard(false); else if (selTrain) renderTrainCard(false); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(t => { last = t; frame(t); $('loading').style.opacity = 0; setTimeout(() => $('loading').style.display = 'none', 700); });
controls.addEventListener('start', () => { fly = null; });
addEventListener('keydown', e => {
  if (e.key === 'Escape') select(null);
  if (e.key === 'h') { flyTo(HOME); setView('air'); }
  if (e.key === 't') { flyTo(STATION); setView('rail'); }
});
