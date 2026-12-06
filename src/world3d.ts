import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LAYOUT } from "./staging";

export type ActorKind = "flight" | "train";
export type AircraftDetail = {
  airline: string;
  reg: string;
  type: string;
  family: string;
  ageYears: string;
  liveryName: string | null;
  liveryAsset: string | null;
  gate: string;
  baggage: string;
  checkDoor: string;
  checkinTable: string;
  food: string;
  wifi: string;
  ontimeRate: string;
  avgDelay: string;
  cancelRate: string;
  distanceKm: number | null;
  reachExit: string;
  fromCity: string;
  toCity: string;
  fromCode: string;
  toCode: string;
  depPlan: string;
  arrPlan: string;
  depEst: string;
  arrAct: string;
  terminal: string;
};
export type ActorInfo = {
  id: string;
  kind: ActorKind;
  title: string;
  from: string;
  to: string;
  status: string;
  stage: string;
  meta: string;
  detail?: AircraftDetail;
};

type PathPoint = { x: number; y: number; z: number };

type Clip = {
  info: ActorInfo;
  object: THREE.Group;
  path: PathPoint[];
  duration: number;
  delay: number;
  loopGap: number;
};

function box(
  w: number,
  h: number,
  d: number,
  color: number,
  opts: { metal?: number; rough?: number; emissive?: number; eInt?: number } = {},
) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    metalness: opts.metal ?? 0.15,
    roughness: opts.rough ?? 0.7,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.eInt ?? 0,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function labelSprite(text: string, color = "#f8efe6", scaleX = 28, scaleY = 7) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 512, 128);
  g.font = "700 56px Syne, sans-serif";
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 256, 64);
  const tex = new THREE.CanvasTexture(c);
  const spr = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
  );
  spr.scale.set(scaleX, scaleY, 1);
  spr.center.set(0.5, 0);
  return spr;
}

function samplePath(points: PathPoint[], t: number) {
  const n = points.length - 1;
  const clamped = Math.max(0, Math.min(0.9999, t));
  const f = clamped * n;
  const i = Math.floor(f);
  const u = f - i;
  const a = points[i];
  const b = points[i + 1];
  const pos = new THREE.Vector3(
    a.x + (b.x - a.x) * u,
    a.y + (b.y - a.y) * u,
    a.z + (b.z - a.z) * u,
  );
  const dir = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
  if (dir.lengthSq() < 1e-6 && i > 0) {
    const p = points[i - 1];
    dir.set(a.x - p.x, a.y - p.y, a.z - p.z);
  }
  if (dir.lengthSq() > 1e-6) dir.normalize();
  else dir.set(0, 0, 1);
  return { pos, dir };
}

type LiveryPaint = {
  body: number;
  accent: number;
  tail: number;
  stripe?: number;
  textureUrl?: string | null;
  reg?: string;
};

const loader = new THREE.TextureLoader();

function makeAirplane(kind: "A321" | "C919", paint: LiveryPaint) {
  const g = new THREE.Group();
  const fuseLen = kind === "C919" ? 22 : 21;
  const fuse = box(2.2, 2.2, fuseLen, paint.body, { metal: 0.35, rough: 0.35 });
  fuse.position.y = 1.4;
  g.add(fuse);

  // Side livery panels — official flightPic mapped onto fuselage flanks
  if (paint.textureUrl) {
    const tex = loader.load(paint.textureUrl);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const sideMat = new THREE.MeshStandardMaterial({
      map: tex,
      metalness: 0.15,
      roughness: 0.45,
      transparent: true,
    });
    const mkSide = (x: number, flip: boolean) => {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(fuseLen * 0.92, 2.05), sideMat.clone());
      if (flip) {
        panel.rotation.y = Math.PI;
        panel.scale.x = -1;
      }
      panel.position.set(x, 1.45, 0.2);
      panel.castShadow = true;
      g.add(panel);
    };
    mkSide(1.14, false);
    mkSide(-1.14, true);
  } else if (paint.stripe != null) {
    // Spring Airlines-style yellow belly stripe + green roof cheatline
    const stripe = box(2.28, 0.55, fuseLen * 0.9, paint.stripe, { metal: 0.2, rough: 0.4 });
    stripe.position.set(0, 1.05, 0.2);
    g.add(stripe);
    const cheat = box(2.28, 0.22, fuseLen * 0.88, paint.accent, { metal: 0.2, rough: 0.4 });
    cheat.position.set(0, 2.05, 0.2);
    g.add(cheat);
  }

  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(1.1, 3.2, 8),
    new THREE.MeshStandardMaterial({ color: paint.body, metalness: 0.35, roughness: 0.35 }),
  );
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.4, fuseLen / 2 + 0.6);
  nose.castShadow = true;
  g.add(nose);
  const wing = box(kind === "C919" ? 20 : 18.5, 0.28, 5.2, paint.accent, { metal: 0.2, rough: 0.45 });
  wing.position.set(0, 1.2, 1);
  g.add(wing);
  const tail = box(0.28, 3.4, 2.4, paint.tail, { metal: 0.2, rough: 0.45 });
  tail.position.set(0, 3.2, -fuseLen / 2 + 1.4);
  g.add(tail);
  // CE swallow cheat: red leading edge + blue trailing on special MU tails
  const tailFlash = box(0.32, 2.2, 1.1, paint.accent, { metal: 0.25, rough: 0.4, emissive: paint.accent, eInt: 0.15 });
  tailFlash.position.set(0, 3.4, -fuseLen / 2 + 1.6);
  g.add(tailFlash);
  const hstab = box(7.2, 0.22, 2, paint.body, { metal: 0.2, rough: 0.45 });
  hstab.position.set(0, 2.2, -fuseLen / 2 + 1.2);
  g.add(hstab);
  const engine = (x: number) => {
    const e = box(1.5, 1.5, 3.6, 0xc9d0d8, { metal: 0.6, rough: 0.3 });
    e.position.set(x, 0.55, 1.4);
    g.add(e);
  };
  engine(-5.4);
  engine(5.4);

  if (paint.reg) {
    const tag = labelSprite(paint.reg, "#1a2430", 10, 3.2);
    tag.position.set(0, 3.6, -2);
    g.add(tag);
  }

  g.traverse((o) => {
    o.userData.pick = true;
  });
  return g;
}

/** 京沪高铁复兴号涂装：瑞龙智行（智能）vs 红神龙（标准长编） */
type TrainLiveryId = "ruilong" | "hongshenlong";

type TrainPaint = {
  id: TrainLiveryId;
  /** 银灰色车体 */
  body: number;
  /** 窗带深灰 */
  windowBand: number;
  /** 腰线中国红 */
  red: number;
  /** 瑞龙智行才有的故宫红 / 祥龙金飘带 */
  palaceRed?: number;
  gold?: number;
  noseLong: boolean;
};

const TRAIN_PAINT: Record<TrainLiveryId, TrainPaint> = {
  // CR400AF-BS 瑞龙智行：银灰 + 中国红/故宫红/祥龙金飘带，长锐鼻
  ruilong: {
    id: "ruilong",
    body: 0xd8dde3,
    windowBand: 0x2a3038,
    red: 0xc8102e,
    palaceRed: 0x9b1b30,
    gold: 0xc9a227,
    noseLong: true,
  },
  // CR400AF-B 红神龙：银灰 + 直红腰线，无智能飘带
  hongshenlong: {
    id: "hongshenlong",
    body: 0xd5dadf,
    windowBand: 0x2a3038,
    red: 0xc8102e,
    noseLong: false,
  },
};

function trainSideTexture(paint: TrainPaint, isHead: boolean) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const g = c.getContext("2d")!;
  // silver-gray body
  g.fillStyle = `#${paint.body.toString(16).padStart(6, "0")}`;
  g.fillRect(0, 0, 1024, 256);
  // dark window band
  g.fillStyle = `#${paint.windowBand.toString(16).padStart(6, "0")}`;
  g.fillRect(0, 72, 1024, 58);
  // windows
  g.fillStyle = "#6a7a8c";
  for (let x = isHead ? 180 : 40; x < 980; x += 52) {
    g.fillRect(x, 80, 34, 42);
  }
  const red = `#${paint.red.toString(16).padStart(6, "0")}`;
  if (paint.id === "ruilong" && paint.palaceRed != null && paint.gold != null) {
    // 瑞龙智行：宽幅中国红 / 故宫红 / 祥龙金飘带（与红神龙直腰线明确区分）
    const palace = `#${paint.palaceRed.toString(16).padStart(6, "0")}`;
    const gold = `#${paint.gold.toString(16).padStart(6, "0")}`;
    const fillRibbon = (y0: number, amp: number, half: number, color: string) => {
      g.beginPath();
      for (let x = 0; x <= 1024; x += 6) {
        const y = y0 + Math.sin(x * 0.011 + 0.25) * amp + Math.sin(x * 0.0034 + 1.1) * amp * 0.45;
        if (x === 0) g.moveTo(x, y - half);
        else g.lineTo(x, y - half);
      }
      for (let x = 1024; x >= 0; x -= 6) {
        const y = y0 + Math.sin(x * 0.011 + 0.25) * amp + Math.sin(x * 0.0034 + 1.1) * amp * 0.45;
        g.lineTo(x, y + half);
      }
      g.closePath();
      g.fillStyle = color;
      g.fill();
    };
    fillRibbon(188, 26, 18, red);
    fillRibbon(198, 22, 12, palace);
    fillRibbon(210, 16, 8, gold);
  } else {
    // 红神龙：直红腰线
    g.fillStyle = red;
    g.fillRect(0, 176, 1024, 16);
  }
  // CR mark + 复兴号（烫金感）
  g.fillStyle = paint.gold != null ? `#${paint.gold.toString(16).padStart(6, "0")}` : red;
  g.font = "700 48px Syne, 'PingFang SC', sans-serif";
  g.fillText("CR", isHead ? 40 : 28, 56);
  g.font = "700 44px Syne, 'PingFang SC', sans-serif";
  g.fillStyle = paint.gold != null ? `#${paint.gold.toString(16).padStart(6, "0")}` : "#8a1a28";
  g.fillText("复兴号", isHead ? 130 : 110, 56);
  if (paint.id === "ruilong") {
    g.font = "700 34px Syne, 'PingFang SC', sans-serif";
    g.fillStyle = paint.gold != null ? `#${paint.gold.toString(16).padStart(6, "0")}` : "#8a1a28";
    g.fillText("瑞龙智行", isHead ? 300 : 280, 54);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeTrain(paint: TrainPaint) {
  const g = new THREE.Group();
  const bodyMat = () =>
    new THREE.MeshStandardMaterial({
      color: paint.body,
      metalness: 0.42,
      roughness: 0.32,
    });
  const car = (z: number, isHead = false) => {
    const len = isHead ? (paint.noseLong ? 11.4 : 10.2) : 9.4;
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, len), bodyMat());
    body.position.set(0, 1.5, z);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    // side livery panels
    const tex = trainSideTexture(paint, isHead);
    const sideMat = new THREE.MeshStandardMaterial({
      map: tex,
      metalness: 0.28,
      roughness: 0.38,
    });
    const mkSide = (x: number, flip: boolean) => {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.96, 2.35), sideMat.clone());
      if (flip) {
        panel.rotation.y = Math.PI;
        panel.scale.x = -1;
      }
      panel.position.set(x, 1.55, z);
      panel.castShadow = true;
      g.add(panel);
    };
    mkSide(1.62, false);
    mkSide(-1.62, true);
    // roof strip
    const roof = box(3.0, 0.18, len * 0.92, 0xc5ccd4, { metal: 0.35, rough: 0.4 });
    roof.position.set(0, 2.88, z);
    g.add(roof);
    if (isHead) {
      // longer/sharper nose for 瑞龙智行 AF-BS
      const noseLen = paint.noseLong ? 4.2 : 2.6;
      const nose = new THREE.Mesh(
        new THREE.ConeGeometry(1.45, noseLen, 10),
        new THREE.MeshStandardMaterial({ color: paint.body, metalness: 0.45, roughness: 0.28 }),
      );
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, 1.35, z + len / 2 + noseLen * 0.28);
      nose.castShadow = true;
      g.add(nose);
      // windshield dark
      const glass = box(2.6, 1.1, 0.2, 0x1a2430, { metal: 0.2, rough: 0.2 });
      glass.position.set(0, 2.0, z + len / 2 - 0.2);
      g.add(glass);
      // CR red nose tip flash
      const tip = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 8, 8),
        new THREE.MeshStandardMaterial({
          color: paint.red,
          metalness: 0.3,
          roughness: 0.4,
          emissive: paint.red,
          emissiveIntensity: 0.2,
        }),
      );
      tip.position.set(0, 1.2, z + len / 2 + noseLen * 0.55);
      g.add(tip);
    }
  };
  // 8 节紧凑编组（沙盘示意 17 节长编），车厢间隙尽量收掉
  const bodyLen = 9.4;
  const headLen = paint.noseLong ? 11.4 : 10.2;
  const gap = 0.12;
  const total = headLen + bodyLen * 7 + gap * 7;
  let zFront = total / 2;
  car(zFront - headLen / 2, true);
  zFront -= headLen + gap;
  for (let i = 0; i < 7; i++) {
    car(zFront - bodyLen / 2);
    zFront -= bodyLen + gap;
  }
  g.traverse((o) => {
    o.userData.pick = true;
  });
  return g;
}

function addGround(scene: THREE.Scene) {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1600, 1400),
    new THREE.MeshStandardMaterial({ color: 0x2c1e1b, roughness: 0.95, metalness: 0.02 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const field = new THREE.Mesh(
    new THREE.PlaneGeometry(620, 720),
    new THREE.MeshStandardMaterial({ color: 0x3a3338, roughness: 0.9 }),
  );
  field.rotation.x = -Math.PI / 2;
  field.position.set(0, 0.04, 0);
  field.receiveShadow = true;
  scene.add(field);

  // 西侧枢纽与车站前的灰色路面
  const westApron = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 360),
    new THREE.MeshStandardMaterial({ color: 0x42444a, roughness: 0.88 }),
  );
  westApron.rotation.x = -Math.PI / 2;
  westApron.position.set(-300, 0.06, 0);
  westApron.receiveShadow = true;
  scene.add(westApron);
}

function addRunway(scene: THREE.Scene, x: number, southId: string, northId: string) {
  const half = LAYOUT.runwayHalfLen + 40;
  const strip = box(18, 0.18, half * 2, 0x4a4a50, { rough: 0.85 });
  strip.position.set(x, 0.12, 0);
  scene.add(strip);
  // 平行滑行道（内侧）
  const inner = Math.sign(x) === 0 ? -1 : -Math.sign(x);
  const twy = box(10, 0.12, half * 2 - 20, 0x45454c, { rough: 0.88 });
  twy.position.set(x + inner * 22, 0.1, 0);
  scene.add(twy);
  for (let z = -half + 14; z < half; z += 16) {
    const mark = box(0.85, 0.08, 7.5, 0xf2f2e8, { rough: 0.6 });
    mark.position.set(x, 0.22, z);
    scene.add(mark);
  }
  const edge = (dx: number) => {
    const e = box(0.4, 0.1, half * 2, 0xf2f2e8);
    e.position.set(x + dx, 0.22, 0);
    scene.add(e);
  };
  edge(-8.4);
  edge(8.4);
  const num = (text: string, z: number) => {
    const tag = labelSprite(text, "#f4f1ea", 18, 8);
    tag.position.set(x, 2.2, z);
    scene.add(tag);
  };
  num(southId, half - 22);
  num(northId, -(half - 22));
}

function addTaxiConnectors(scene: THREE.Scene) {
  const half = LAYOUT.runwayHalfLen - 30;
  for (const z of [-half * 0.7, -half * 0.25, half * 0.25, half * 0.7]) {
    const link = box(LAYOUT.runwayEastX - LAYOUT.runwayWestX - 28, 0.1, 9, 0x45454c, { rough: 0.88 });
    link.position.set(0, 0.09, z);
    scene.add(link);
  }
}

function addTerminal(
  scene: THREE.Scene,
  x: number,
  z: number,
  w: number,
  d: number,
  name: string,
  glow: number,
) {
  const towardRunway = x > 0 ? -1 : 1;
  const podium = box(w + 22, 1.2, d + 28, 0x2d2628, { rough: 0.9 });
  podium.position.set(x, 0.6, z);
  scene.add(podium);
  const hall = box(w, 15, d, 0x8a9aab, { metal: 0.4, rough: 0.24, emissive: glow, eInt: 0.16 });
  hall.position.set(x, 8.7, z);
  scene.add(hall);
  // 玻璃窗带，避免整栋是一块实心墙
  const glass = box(w + 0.3, 4.2, d * 0.92, 0x9ec4d8, { metal: 0.55, rough: 0.15, emissive: 0xffd2b0, eInt: 0.08 });
  glass.position.set(x, 10.2, z);
  scene.add(glass);
  const roof = box(w + 10, 1.2, d + 10, 0x5a4038, { rough: 0.58 });
  roof.position.set(x, 16.8, z);
  scene.add(roof);
  // 向跑道伸出的指廊 + 廊桥
  const fingers = 5;
  for (let i = 0; i < fingers; i++) {
    const oz = -d * 0.36 + (i * d * 0.72) / (fingers - 1);
    const pier = box(34, 6.5, 11, 0x7b8ea0, { metal: 0.38, rough: 0.28, emissive: glow, eInt: 0.1 });
    pier.position.set(x + towardRunway * (w / 2 + 16), 4.2, z + oz);
    scene.add(pier);
    const bridge = box(16, 1.1, 2.2, 0xb9c4ce, { metal: 0.45, rough: 0.3 });
    bridge.position.set(x + towardRunway * (w / 2 + 40), 3.6, z + oz);
    scene.add(bridge);
  }
  const tag = labelSprite(name, "#ffe7d2", 28, 8);
  tag.position.set(x, 20, z);
  scene.add(tag);
}

function addHub(scene: THREE.Scene) {
  const { x, z, w, d } = LAYOUT.hub;
  const hall = box(w, 11, d, 0x9aa0a8, { metal: 0.3, rough: 0.38, emissive: 0xffc8a0, eInt: 0.1 });
  hall.position.set(x, 5.8, z);
  scene.add(hall);
  const roof = box(w + 12, 0.9, d + 14, 0x5a3f38, { rough: 0.55 });
  roof.position.set(x, 11.6, z);
  scene.add(roof);
  // T2 → 交通中心 → 火车站 的连廊
  const toT2 = box(40, 5, 10, 0x8e97a2, { metal: 0.32, rough: 0.35 });
  toT2.position.set((x + LAYOUT.t2.x) / 2, 6, z - 6);
  scene.add(toT2);
  const toRail = box(36, 5, 10, 0x8e97a2, { metal: 0.32, rough: 0.35 });
  toRail.position.set((x + LAYOUT.railway.x) / 2, 6, z - 4);
  scene.add(toRail);
  const tag = labelSprite("交通中心", "#f0d2b8", 32, 8);
  tag.position.set(x, 15, z);
  scene.add(tag);
}

function addStation(scene: THREE.Scene) {
  const tracks = LAYOUT.tracks;
  const mid = (tracks[0] + tracks[tracks.length - 1]) / 2;
  const span = tracks[tracks.length - 1] - tracks[0] + 24;

  // 东侧候车大厅，靠交通中心一侧，不覆盖股道
  const hallX = tracks[tracks.length - 1] + 28;
  const hall = box(22, 16, 120, 0xc2ccd6, { metal: 0.28, rough: 0.36, emissive: 0xffe0c0, eInt: 0.08 });
  hall.position.set(hallX, 8.2, 36);
  scene.add(hall);
  const hallRoof = box(28, 1.0, 130, 0x8a6e62, { rough: 0.55 });
  hallRoof.position.set(hallX, 16.6, 36);
  scene.add(hallRoof);
  const facade = box(0.6, 10, 100, 0xa9c7d8, { metal: 0.5, rough: 0.18, emissive: 0xffd8b8, eInt: 0.1 });
  facade.position.set(hallX - 11.2, 9, 36);
  scene.add(facade);

  for (let i = 0; i < tracks.length; i++) {
    const tx = tracks[i];
    const track = box(3.2, 0.2, 320, 0x2a2a2e, { rough: 0.8 });
    track.position.set(tx, 0.2, 0);
    scene.add(track);
    for (const dx of [-0.8, 0.8]) {
      const rail = box(0.18, 0.16, 320, 0x9aa3aa, { metal: 0.7, rough: 0.35 });
      rail.position.set(tx + dx, 0.36, 0);
      scene.add(rail);
    }
    if (i < tracks.length - 1) {
      const plat = box(Math.abs(tracks[i + 1] - tx) - 4.2, 0.7, 230, 0xcfc6bb, { rough: 0.7 });
      plat.position.set((tx + tracks[i + 1]) / 2, 0.55, 0);
      scene.add(plat);
    }
  }

  // 高而镂空的宽雨棚，覆盖多股道
  const colH = 20;
  for (let z = -120; z <= 120; z += 20) {
    for (const cx of [tracks[0] - 8, tracks[tracks.length - 1] + 8]) {
      const col = box(1.4, colH, 1.4, 0x8a7a72, { metal: 0.25, rough: 0.55 });
      col.position.set(cx, colH / 2 + 0.2, z);
      scene.add(col);
    }
    const beam = box(span, 0.7, 1.5, 0x8a6e62, { rough: 0.5 });
    beam.position.set(mid, colH + 0.4, z);
    scene.add(beam);
    for (const tx of tracks) {
      const slat = box(8, 0.32, 8, 0x9a7b6c, { rough: 0.55 });
      slat.position.set(tx, colH + 0.9, z);
      scene.add(slat);
    }
  }

  const tag = labelSprite("虹桥火车站", "#fff4e8", 52, 11);
  tag.position.set(mid, colH + 6, 0);
  scene.add(tag);
}

function addParkedAircraft(scene: THREE.Scene) {
  const parked: Array<{ kind: "A321" | "C919"; x: number; z: number; rot: number; paint: LiveryPaint }> = [
    { kind: "A321", x: LAYOUT.t2.x + LAYOUT.t2.w * 0.55 + 48, z: -100, rot: 0, paint: { body: 0xf7f9fc, accent: 0x2f6fb5, tail: 0xffffff } },
    { kind: "A321", x: LAYOUT.t2.x + LAYOUT.t2.w * 0.55 + 48, z: -62, rot: 0, paint: { body: 0xf7f9fc, accent: 0xc41e3a, tail: 0xffffff } },
    { kind: "C919", x: LAYOUT.t2.x + LAYOUT.t2.w * 0.55 + 48, z: 88, rot: 0, paint: { body: 0xf7f9fc, accent: 0x2f6fb5, tail: 0xffffff } },
    { kind: "A321", x: LAYOUT.t2.x + LAYOUT.t2.w * 0.55 + 48, z: 130, rot: 0, paint: { body: 0xf7f9fc, accent: 0x2f6fb5, tail: 0xffffff } },
    { kind: "A321", x: LAYOUT.t1.x - LAYOUT.t1.w * 0.55 - 48, z: -90, rot: Math.PI, paint: { body: 0xffffff, accent: 0x1a8f4a, tail: 0xffd000, stripe: 0xffd000 } },
    { kind: "A321", x: LAYOUT.t1.x - LAYOUT.t1.w * 0.55 - 48, z: -55, rot: Math.PI, paint: { body: 0xffffff, accent: 0x1a8f4a, tail: 0xffd000, stripe: 0xffd000 } },
    { kind: "A321", x: LAYOUT.t1.x - LAYOUT.t1.w * 0.55 - 48, z: 50, rot: Math.PI, paint: { body: 0xf7f9fc, accent: 0x2f6fb5, tail: 0xffffff } },
  ];
  for (const p0 of parked) {
    const a = makeAirplane(p0.kind, p0.paint);
    a.position.set(p0.x, 0, p0.z);
    a.rotation.y = p0.rot;
    a.traverse((o) => {
      o.userData.pick = false;
    });
    scene.add(a);
  }
}

export type World3D = {
  resize: () => void;
  tick: (now: number) => void;
  pick: (cx: number, cy: number) => string | null;
  follow: (id: string | null) => void;
  following: () => string | null;
  actors: () => ActorInfo[];
  stageOf: (id: string) => string;
  attachDetails: (map: Record<string, AircraftDetail>) => void;
};

export function createWorld(canvas: HTMLCanvasElement): World3D {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc56b58);
  scene.fog = new THREE.Fog(0xc56b58, 520, 1600);

  const camera = new THREE.PerspectiveCamera(42, 1, 1, 2800);
  // 开场对准空铁西侧：T2、交通中心和火车站都能看清列车
  camera.position.set(70, 150, 340);
  camera.lookAt(-220, 0, 0);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const hemi = new THREE.HemisphereLight(0xffd5b8, 0x2a1816, 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffc9a0, 1.35);
  sun.position.set(-180, 140, 80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -420;
  sun.shadow.camera.right = 420;
  sun.shadow.camera.top = 420;
  sun.shadow.camera.bottom = -420;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x7ec8ff, 0.18);
  fill.position.set(160, 80, -40);
  scene.add(fill);

  addGround(scene);
  addRunway(scene, LAYOUT.runwayWestX, "36L", "18R");
  addRunway(scene, LAYOUT.runwayEastX, "36R", "18L");
  addTaxiConnectors(scene);
  addTerminal(scene, LAYOUT.t1.x, LAYOUT.t1.z, LAYOUT.t1.w, LAYOUT.t1.d, "T1", 0xf0b48a);
  addTerminal(scene, LAYOUT.t2.x, LAYOUT.t2.z, LAYOUT.t2.w, LAYOUT.t2.d, "T2", 0xe8c9a0);
  addHub(scene);
  addStation(scene);
  addParkedAircraft(scene);

  const east = LAYOUT.runwayEastX;
  const west = LAYOUT.runwayWestX;
  const north = -(LAYOUT.runwayHalfLen + 20);
  const south = LAYOUT.runwayHalfLen + 10;
  const t1Gate = { x: LAYOUT.t1.x - LAYOUT.t1.w * 0.55 - 48, z: -28 };
  const t2Gate = { x: LAYOUT.t2.x + LAYOUT.t2.w * 0.55 + 48, z: -20 };
  const t2Push = { x: LAYOUT.t2.x + LAYOUT.t2.w * 0.55 + 48, z: 36 };
  const trackX = LAYOUT.trackX;

  const p9c = makeAirplane("A321", {
    body: 0xffffff,
    accent: 0x1a8f4a,
    tail: 0xffd000,
    stripe: 0xffd000,
    reg: "B324Y",
  });
  const p5142 = makeAirplane("A321", {
    body: 0xf7f9fc,
    accent: 0x2f6fb5,
    tail: 0xffffff,
    textureUrl: "/liveries/MU5142-b8860.png",
    reg: "B8860",
  });
  const p2160 = makeAirplane("C919", {
    body: 0xf7f9fc,
    accent: 0xc41e3a,
    tail: 0xffffff,
    textureUrl: "/liveries/MU2160-b657t.png",
    reg: "B657T",
  });
  const g15 = makeTrain(TRAIN_PAINT.ruilong);
  const g11 = makeTrain(TRAIN_PAINT.hongshenlong);
  scene.add(p9c, p5142, p2160, g15, g11);

  const clips: Clip[] = [
    {
      info: {
        id: "9C8882",
        kind: "flight",
        title: "滑行",
        from: "深圳宝安",
        to: "上海虹桥 T1 → 交通中心",
        status: "到达 16:28",
        stage: "滑行",
        meta: "春秋航空 · A321-253NX · B324Y · 标准黄绿涂装",
      },
      object: p9c,
      duration: 20000,
      delay: 0,
      loopGap: 5000,
      path: [
        { x: t1Gate.x, y: 1.2, z: t1Gate.z },
        { x: t1Gate.x - 10, y: 1.2, z: 18 },
        { x: east + 22, y: 1.2, z: 36 },
        { x: 0, y: 1.2, z: 52 },
        { x: west - 22, y: 1.2, z: 40 },
        { x: LAYOUT.hub.x + 28, y: 1.2, z: 24 },
        { x: LAYOUT.hub.x + 6, y: 1.2, z: 8 },
      ],
    },
    {
      info: {
        id: "MU5142",
        kind: "flight",
        title: "降落",
        from: "天津滨海",
        to: "上海虹桥 T2",
        status: "到达 16:24",
        stage: "进近",
        meta: "东航 · 云锦东方 · A321-211 · B8860",
      },
      object: p5142,
      duration: 20000,
      delay: 2500,
      loopGap: 4500,
      path: [
        { x: west + 4, y: 52, z: north - 220 },
        { x: west + 2, y: 26, z: north - 90 },
        { x: west, y: 8, z: north - 20 },
        { x: west, y: 1.2, z: north + 50 },
        { x: west, y: 1.2, z: -20 },
        { x: west - 18, y: 1.2, z: 24 },
        { x: t2Gate.x + 20, y: 1.2, z: 4 },
        { x: t2Gate.x, y: 1.2, z: t2Gate.z },
      ],
    },
    {
      info: {
        id: "MU2160",
        kind: "flight",
        title: "起飞",
        from: "上海虹桥 T2",
        to: "西安咸阳",
        status: "计划 16:55 · 预计 17:03",
        stage: "推出",
        meta: "东航 · 闪耀中国红 · C919-700 · B657T",
      },
      object: p2160,
      duration: 24000,
      delay: 2000,
      loopGap: 6000,
      path: [
        { x: t2Push.x, y: 1.2, z: t2Push.z },
        { x: t2Push.x + 16, y: 1.2, z: t2Push.z + 16 },
        { x: west - 16, y: 1.2, z: 40 },
        { x: west, y: 1.2, z: 20 },
        { x: west, y: 1.2, z: 90 },
        { x: west, y: 8, z: south + 20 },
        { x: west, y: 28, z: south + 110 },
        { x: west, y: 56, z: south + 220 },
      ],
    },
    {
      info: {
        id: "G15",
        kind: "train",
        title: "进站",
        from: "北京南",
        to: "上海虹桥",
        status: "到达 16:38",
        stage: "进站",
        meta: "模拟 · CR400AF-BS · 瑞龙智行 · 去哪儿 2026-12-07",
      },
      object: g15,
      duration: 16000,
      delay: 800,
      loopGap: 7000,
      path: [
        { x: trackX, y: 0.9, z: -150 },
        { x: trackX, y: 0.9, z: -40 },
        { x: trackX, y: 0.9, z: 12 },
      ],
    },
    {
      info: {
        id: "G11",
        kind: "train",
        title: "停站",
        from: "北京南",
        to: "上海虹桥",
        status: "到达 14:39",
        stage: "停站",
        meta: "模拟 · CR400AF-B · 红神龙 · 去哪儿 2026-11-27",
      },
      object: g11,
      duration: 8000,
      delay: 0,
      loopGap: 0,
      path: [
        { x: LAYOUT.platformX, y: 0.9, z: 10 },
        { x: LAYOUT.platformX, y: 0.9, z: 10 },
      ],
    },
  ];

  for (const c of clips) {
    c.object.userData.id = c.info.id;
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(-220, 4, 0);
  controls.maxPolarAngle = 1.35;
  controls.minDistance = 36;
  controls.maxDistance = 780;

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let followId: string | null = null;
  const arrivedHold = new Set<string>();
  const stages = new Map<string, string>();

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };

  const progressOf = (clip: Clip, now: number) => {
    const t = now - clip.delay;
    if (t < 0) return 0;
    const span = clip.duration + clip.loopGap;
    if (span <= 0) return 1;
    const cycle = t % span;
    return Math.max(0, Math.min(1, cycle / clip.duration));
  };

  const stageFor = (clip: Clip, u: number) => {
    if (clip.info.kind === "train") return u >= 0.92 ? "停站" : "进站";
    if (clip.info.id === "9C8882") {
      if (u < 0.2) return "T1靠桥";
      if (u < 0.78) return "穿场滑行";
      return "交通中心";
    }
    if (clip.info.id === "MU5142") {
      if (u < 0.35) return "进近";
      if (u < 0.55) return "接地";
      if (u < 0.82) return "滑行";
      return "靠桥";
    }
    if (u < 0.22) return "推出";
    if (u < 0.55) return "滑行";
    if (u < 0.78) return "起飞滑跑";
    return "爬升";
  };

  const tick = (now: number) => {
    for (const clip of clips) {
      let u = progressOf(clip, now);
      if (clip.info.id === "G15") {
        if (u >= 0.92) arrivedHold.add("G15");
        if (followId === "G15" && arrivedHold.has("G15")) u = 1;
        if (followId !== "G15") arrivedHold.delete("G15");
      }
      const { pos, dir } = samplePath(clip.path, u);
      clip.object.position.copy(pos);
      const look = pos.clone().add(dir);
      clip.object.lookAt(look);
      const st = stageFor(clip, u);
      stages.set(clip.info.id, st);
      clip.info.stage = st;
    }

    if (followId) {
      const clip = clips.find((c) => c.info.id === followId);
      if (clip) {
        const behind = clip.object.position.clone();
        const back = new THREE.Vector3(0, 0, -1).applyQuaternion(clip.object.quaternion);
        if (clip.info.kind === "train") {
          // 从东侧看 G15，并把邻线停着的 G11 一起框进画面；停稳后不再跟着循环拉出站外
          const other = clips.find((c) => c.info.id === "G11")?.object.position;
          const mid = clip.object.position.clone();
          if (other && clip.info.id === "G15") mid.lerp(other, 0.38);
          behind.copy(mid);
          behind.add(back.multiplyScalar(48));
          behind.x += 62;
          behind.y = mid.y + 15;
          camera.position.lerp(behind, 0.08);
          const tgt = mid.clone();
          tgt.y += 2.6;
          tgt.x += 4;
          controls.target.lerp(tgt, 0.1);
        } else {
          behind.add(back.multiplyScalar(48));
          behind.y += 22;
          camera.position.lerp(behind, 0.06);
          const tgt = clip.object.position.clone();
          tgt.y += 4;
          controls.target.lerp(tgt, 0.08);
        }
      }
    }
    controls.update();
    renderer.render(scene, camera);
  };

  const pick = (cx: number, cy: number) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((cx - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((cy - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(clips.map((c) => c.object), true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o) {
        if (typeof o.userData.id === "string") return o.userData.id as string;
        o = o.parent;
      }
    }
    return null;
  };

  const follow = (id: string | null) => {
    followId = id;
    controls.enablePan = !id;
  };

  resize();

  const attachDetails = (map: Record<string, AircraftDetail>) => {
    for (const c of clips) {
      const d = map[c.info.id];
      if (d) c.info.detail = d;
    }
  };

  return {
    resize,
    tick,
    pick,
    follow,
    following: () => followId,
    actors: () => clips.map((c) => ({ ...c.info, stage: stages.get(c.info.id) ?? c.info.stage })),
    stageOf: (id) => stages.get(id) ?? "",
    attachDetails,
  };
}
