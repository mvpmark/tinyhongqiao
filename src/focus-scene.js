import './cm.js';
import * as THREE from 'three';
import osm from './data/osm.json';
import { buildWorld } from './world.js';
import { Aircraft3D } from './aircraft.js';
import { applyPreset, preset } from './env.js';

export function makeScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 5, 32000);
  const sun = new THREE.DirectionalLight(), hemi = new THREE.HemisphereLight();
  scene.add(sun, hemi);
  const world = buildWorld(osm, scene);
  applyPreset(preset('day'), { sun, hemi, scene, renderer });
  // Use the airport's daytime lighting for a legible focus camera.
  let aircraft, cfg, w, h;
  function setAircraft(model) {
    if (cfg === model) return;
    aircraft?.dispose();
    aircraft = new Aircraft3D(model.type, model.airline, model.special, model.reg);
    scene.add(aircraft.root); cfg = model;
  }
  function draw(frame) {
    if (!aircraft) return;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    if (w!==cw || h!==ch) {
      w=cw; h=ch; renderer.setSize(w,h,false);
      camera.aspect=w/h; camera.updateProjectionMatrix();
      world.lights.material.uniforms.uPix.value = h * renderer.getPixelRatio() / (2*Math.tan(camera.fov*Math.PI/360));
    }
    const [, , x,y,z,hd,pitch,roll,gear] = frame;
    aircraft.set(x,y,z,hd,pitch,roll,gear);
    const side = camera.aspect < 1.15 ? 130 : 155;
    const lead = frame[1] >= 6 ? 12 : 0;
    camera.position.set(x+side,y+125,z+175);
    camera.lookAt(x+Math.sin(hd)*lead,y+2,z-Math.cos(hd)*lead);
    renderer.render(scene,camera);
  }
  return { setAircraft, draw };
}

export function makeMap(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  return { setAircraft() {}, draw(f) {
    const w=canvas.clientWidth, h=canvas.clientHeight;
    if (!w || !h) return;
    canvas.width=w; canvas.height=h;
    const [, , x,y,z,hd] = f, scale=Math.min(w,h)/660;
    const point=n=>[(n[0]-x)*scale+w/2,(n[1]-z)*scale+h/2];
    ctx.fillStyle='#1b343a';ctx.fillRect(0,0,w,h);
    function line(nodes, ink, width, closed=false) {
      ctx.beginPath(); for (const [i,xy] of nodes.entries()) { const p=point(xy); i?ctx.lineTo(...p):ctx.moveTo(...p); }
      if (closed) { ctx.closePath();ctx.fillStyle=ink;ctx.fill(); }
      else { ctx.strokeStyle=ink;ctx.lineWidth=width;ctx.stroke(); }
    }
    for (const a of osm.aprons) line(a.ring,'#436165',0,true);
    for (const t of osm.taxiways) line(t.ids.map(i=>osm.nodes[i]),'#83a6a3',3);
    for (const r of osm.runways) line(r.ids.map(i=>osm.nodes[i]),'#a0b5af',12);
    ctx.translate(w/2,h/2);ctx.rotate(hd);ctx.scale(1+Math.min(y,50)/150,1+Math.min(y,50)/150);
    ctx.fillStyle='#ffe5a7';ctx.beginPath();ctx.moveTo(0,-20);ctx.lineTo(3,-11);ctx.lineTo(4,-2);ctx.lineTo(16,7);ctx.lineTo(16,11);ctx.lineTo(4,7);ctx.lineTo(2,13);ctx.lineTo(7,18);ctx.lineTo(-7,18);ctx.lineTo(-2,13);ctx.lineTo(-4,7);ctx.lineTo(-16,11);ctx.lineTo(-16,7);ctx.lineTo(-4,-2);ctx.lineTo(-3,-11);ctx.closePath();ctx.fill();
  } };
}
