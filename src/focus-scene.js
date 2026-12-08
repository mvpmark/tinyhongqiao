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
  let aircraft, cfg, w, h, groupZoom=0, dx=0, dz=0;
  const surrounding=new Map();
  function setAircraft(model) {
    if (cfg === model) return;
    aircraft?.dispose();
    for(const o of surrounding.values())o.dispose();surrounding.clear();
    aircraft = new Aircraft3D(model.type, model.airline, model.special, model.reg);
    scene.add(aircraft.root); cfg = model;
  }
  function draw(frame, traffic) {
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
    let nearby;
    if(traffic){
      const key=traffic.model;
      if(!surrounding.has(key)){
        const other=new Aircraft3D(key.type,key.airline,key.special,key.reg);
        surrounding.set(key,other);scene.add(other.root);
      }
      nearby=surrounding.get(key);nearby.set(...traffic.values);
    }
    for(const o of surrounding.values())o.root.visible=o===nearby;
    const wide=frame[1]===4||frame[1]===5?1:0;
    groupZoom+=(wide-groupZoom)*.16;
    const side = camera.aspect < 1.15 ? 130 : 155;
    dx+=((traffic?(traffic.values[0]-x)*.38:0)-dx)*.18;
    dz+=((traffic?(traffic.values[2]-z)*.38:0)-dz)*.18;
    const lead = frame[1] >= 6 ? 12 : 0;
    camera.position.set(x+dx+side+220*groupZoom,y+125+235*groupZoom,z+dz+175+180*groupZoom);
    camera.lookAt(x+dx+Math.sin(hd)*lead,y+2,z+dz-Math.cos(hd)*lead);
    renderer.render(scene,camera);
  }
  return { setAircraft, draw };
}

export function makeMap(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  return { setAircraft() {}, draw(f,traffic) {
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
    if(traffic){const [ox, ,oz]=traffic.values;const [px,py]=point([ox,oz]);ctx.fillStyle='#c7e9dc';ctx.beginPath();ctx.arc(px,py,5,0,2*Math.PI);ctx.fill();}
    ctx.translate(w/2,h/2);ctx.rotate(hd);ctx.scale(1+Math.min(y,50)/150,1+Math.min(y,50)/150);
    ctx.fillStyle='#ffe5a7';ctx.beginPath();ctx.moveTo(0,-20);ctx.lineTo(3,-11);ctx.lineTo(4,-2);ctx.lineTo(16,7);ctx.lineTo(16,11);ctx.lineTo(4,7);ctx.lineTo(2,13);ctx.lineTo(7,18);ctx.lineTo(-7,18);ctx.lineTo(-2,13);ctx.lineTo(-4,7);ctx.lineTo(-16,11);ctx.lineTo(-16,7);ctx.lineTo(-4,-2);ctx.lineTo(-3,-11);ctx.closePath();ctx.fill();
  } };
}
