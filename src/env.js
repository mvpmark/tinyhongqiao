import './cm.js';
import * as THREE from 'three';

// Shared lighting / atmosphere state. Every custom shader reads these uniforms,
// so a sky change re-tints the whole diorama in one place.
export const U = {
  uTint: { value: new THREE.Color(1, 1, 1) },       // multiplier for flat ground layers
  uSunDir: { value: new THREE.Vector3(-0.45, 0.75, 0.5).normalize() },
  uSunCol: { value: new THREE.Color(1, 0.97, 0.9) },
  uAmb: { value: new THREE.Color(0.55, 0.58, 0.62) },
  uNight: { value: 0 },                              // 0 day .. 1 night
  uHaze: { value: new THREE.Color('#e9e4d8') },
  uHazeC: { value: new THREE.Vector2(-450, -150) },  // diorama centre (x,z)
  uHazeR: { value: new THREE.Vector2(2350, 2750) },  // ellipse radii
  uShadowDir: { value: new THREE.Vector3(-0.45, 0.9, 0.5).normalize() },
  uShadowA: { value: 0.28 },
  uTime: { value: 0 },
};

export const HAZE_GLSL = /* glsl */`
uniform vec3 uHaze; uniform vec2 uHazeC; uniform vec2 uHazeR;
float hazeAmt(vec3 wp){
  vec2 d = (wp.xz - uHazeC) / uHazeR;
  float r = length(d);
  return smoothstep(0.86, 1.08, r);
}`;

export const NOISE_GLSL = /* glsl */`
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ return vnoise(p)*.55 + vnoise(p*2.13+7.)*.3 + vnoise(p*4.7+3.)*.15; }`;

// Presets: sun elevation/azimuth and palette.
const PRESETS = {
  day:   { el: 48, az: 215, sun: '#fff6e8', sunI: 1.0, amb: '#9aa3ad', tint: '#ffffff', haze: '#e9e4d8', night: 0, shadow: 0.30 },
  dusk:  { el: 14, az: 245, sun: '#ffb877', sunI: 0.9, amb: '#8b8aa6', tint: '#f3d9c4', haze: '#e4c3ad', night: 0.25, shadow: 0.24 },
  night: { el: 35, az: 160, sun: '#8fa5d6', sunI: 0.22, amb: '#2a3552', tint: '#4a5878', haze: '#0d1424', night: 1, shadow: 0.10 },
};
const tmp = new THREE.Color(), tmp2 = new THREE.Color();
function lerpPreset(a, b, t) {
  const o = {};
  for (const k of Object.keys(a)) {
    if (typeof a[k] === 'number') o[k] = a[k] + (b[k] - a[k]) * t;
    else o[k] = '#' + tmp.set(a[k]).lerp(tmp2.set(b[k]), t).getHexString();
  }
  return o;
}

// Auto mode: Shanghai, 6 Dec — sunset ≈16:53, civil dusk ends ≈17:20, sunrise ≈06:40.
export function presetForClock(sec) {
  const h = sec / 3600;
  if (h >= 7.5 && h <= 16.2) return PRESETS.day;
  if (h > 16.2 && h <= 16.9) return lerpPreset(PRESETS.day, PRESETS.dusk, (h - 16.2) / 0.7);
  if (h > 16.9 && h <= 17.55) return lerpPreset(PRESETS.dusk, PRESETS.night, (h - 16.9) / 0.65);
  if (h > 6.4 && h < 7.5) return lerpPreset(PRESETS.night, PRESETS.day, (h - 6.4) / 1.1);
  return PRESETS.night;
}
export function preset(name) { return PRESETS[name]; }

export function applyPreset(p, { sun, hemi, scene, renderer }) {
  const el = THREE.MathUtils.degToRad(p.el), az = THREE.MathUtils.degToRad(p.az);
  // azimuth measured from north, clockwise; north = -z
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  U.uSunDir.value.copy(dir);
  // keep shadows readable: clamp how flat the projection can get
  const sd = dir.clone(); sd.y = Math.max(sd.y, 0.55); sd.normalize();
  U.uShadowDir.value.copy(sd);
  U.uSunCol.value.set(p.sun).multiplyScalar(p.sunI);
  U.uAmb.value.set(p.amb);
  U.uTint.value.set(p.tint);
  U.uHaze.value.set(p.haze);
  U.uNight.value = p.night;
  U.uShadowA.value = p.shadow;
  sun.position.copy(dir).multiplyScalar(1000);
  sun.color.set(p.sun); sun.intensity = p.sunI * 2.2;
  hemi.color.set(p.amb); hemi.groundColor.set(p.amb).multiplyScalar(0.55); hemi.intensity = 1.6;
  scene.background = U.uHaze.value;
  renderer.toneMappingExposure = 1;
}
