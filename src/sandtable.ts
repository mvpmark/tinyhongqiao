import { LAYOUT, type Plane, type Terminal } from "./staging";

export type Camera = { x: number; y: number; zoom: number };

export type FollowFocus = {
  plane: Plane;
  phase: "lock" | "to-hub" | "settled";
  startedAt: number;
};

const DEFAULT_CAM: Camera = { x: -36, y: 8, zoom: 0.92 };

export function createCamera(): Camera {
  return { ...DEFAULT_CAM };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function hexAlpha(hex: string, a: number): string {
  if (hex.startsWith("#") && hex.length === 7) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
  }
  return hex;
}

function drawWetRunway(ctx: CanvasRenderingContext2D, x: number, halfLen: number, t: number) {
  const w = 18;
  const asphalt = ctx.createLinearGradient(x - w, 0, x + w, 0);
  asphalt.addColorStop(0, "rgba(18, 22, 34, 0.7)");
  asphalt.addColorStop(0.5, "rgba(36, 42, 58, 0.96)");
  asphalt.addColorStop(1, "rgba(18, 22, 34, 0.7)");
  ctx.fillStyle = asphalt;
  ctx.fillRect(x - w / 2, -halfLen, w, halfLen * 2);

  const pulse = 0.1 + Math.sin(t * 0.0011 + x) * 0.035;
  const sheen = ctx.createLinearGradient(x - w / 2, -halfLen, x + w / 2, halfLen);
  sheen.addColorStop(0, `rgba(140, 170, 255, ${pulse * 0.35})`);
  sheen.addColorStop(0.5, `rgba(94, 242, 196, ${pulse})`);
  sheen.addColorStop(1, `rgba(180, 166, 255, ${pulse * 0.4})`);
  ctx.fillStyle = sheen;
  ctx.fillRect(x - w / 2 + 2, -halfLen, w - 4, halfLen * 2);

  ctx.fillStyle = "rgba(210, 224, 255, 0.42)";
  for (let y = -halfLen + 12; y < halfLen; y += 24) ctx.fillRect(x - 1.1, y, 2.2, 10);

  ctx.fillStyle = "rgba(94, 242, 196, 0.55)";
  for (let y = -halfLen + 8; y < halfLen; y += 36) {
    ctx.beginPath();
    ctx.arc(x - w / 2 + 2, y, 1.3, 0, Math.PI * 2);
    ctx.arc(x + w / 2 - 2, y, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawGlassTerminal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  label: string,
  t: number,
) {
  ctx.fillStyle = "rgba(94, 242, 196, 0.05)";
  ctx.beginPath();
  ctx.ellipse(x, y + h * 0.42, w * 0.7, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  const left = x - w / 2;
  const top = y - h / 2;
  roundRect(ctx, left, top, w, h, 12);
  ctx.fillStyle = "rgba(10, 14, 26, 0.9)";
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  const panes = 5;
  for (let i = 0; i < panes; i++) {
    const px = left + 8 + (i * (w - 16)) / panes;
    const pw = (w - 16) / panes - 3;
    const glow = ctx.createLinearGradient(px, top, px, top + h);
    const flicker = 0.28 + Math.sin(t * 0.001 + i * 1.5) * 0.06;
    glow.addColorStop(0, hexAlpha(color, flicker));
    glow.addColorStop(0.55, hexAlpha(color, 0.1));
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    roundRect(ctx, px, top + 6, pw, h - 12, 4);
    ctx.fill();
  }

  ctx.fillStyle = color;
  ctx.font = "700 13px Syne, sans-serif";
  ctx.fillText(label, left + 12, top + 22);
}

function drawPlaneIcon(
  ctx: CanvasRenderingContext2D,
  p: Plane,
  highlight: boolean,
  t: number,
  named = false,
) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.heading);
  const pulse = highlight ? 1.12 + Math.sin(t * 0.006) * 0.06 : 1;
  ctx.scale(pulse, pulse);

  if (highlight) {
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fillStyle = hexAlpha(p.color, 0.2);
    ctx.fill();
  }

  ctx.fillStyle = p.color;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(-6, -3.4);
  ctx.lineTo(-8, -1);
  ctx.lineTo(-8, 1);
  ctx.lineTo(-6, 3.4);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(2, 0);
  ctx.lineTo(-2, -9);
  ctx.lineTo(-4, -9);
  ctx.lineTo(-1, 0);
  ctx.lineTo(-4, 9);
  ctx.lineTo(-2, 9);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(-10, -4);
  ctx.lineTo(-9, 0);
  ctx.lineTo(-10, 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  if (highlight || named) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = highlight ? "#fff4e8" : "rgba(248,230,214,0.72)";
    ctx.font = highlight ? "700 11px Syne, sans-serif" : "10px Syne, sans-serif";
    ctx.fillText(p.flightNumber, p.x, p.y - 14);
    if (highlight) {
      ctx.fillStyle = "rgba(255,176,138,0.92)";
      ctx.font = "9px Syne, sans-serif";
      ctx.fillText(p.stage, p.x, p.y + 18);
    }
    ctx.restore();
  }
}

function worldFromScreen(
  sx: number,
  sy: number,
  w: number,
  h: number,
  cam: Camera,
  rot: number,
): { x: number; y: number } {
  const scale = (cam.zoom * Math.min(w, h)) / 520;
  let x = sx - w / 2;
  let y = sy - h / 2;
  x /= scale;
  y /= scale;
  const c = Math.cos(-rot);
  const s = Math.sin(-rot);
  const rx = x * c - y * s;
  const ry = x * s + y * c;
  return { x: rx + cam.x, y: ry + cam.y };
}

export function hitTestPlane(
  sx: number,
  sy: number,
  planes: Plane[],
  w: number,
  h: number,
  cam: Camera,
  rot: number,
): Plane | null {
  const pt = worldFromScreen(sx, sy, w, h, cam, rot);
  let best: Plane | null = null;
  let bestD = 18;
  for (const p of planes) {
    const d = Math.hypot(p.x - pt.x, p.y - pt.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function hubTarget(terminal: Terminal): Camera {
  if (terminal === "T1") return { x: LAYOUT.hub.x + 10, y: LAYOUT.hub.y, zoom: 1.35 };
  return { x: LAYOUT.hub.x - 4, y: LAYOUT.hub.y, zoom: 1.4 };
}

export function cameraForPlane(p: Plane): Camera {
  return { x: p.x, y: p.y, zoom: 1.55 };
}

function lerpCam(a: Camera, b: Camera, t: number): Camera {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    zoom: a.zoom + (b.zoom - a.zoom) * t,
  };
}

export function updateFollowCamera(
  cam: Camera,
  focus: FollowFocus | null,
  now: number,
): { cam: Camera; focus: FollowFocus | null } {
  if (!focus) return { cam, focus };
  const elapsed = now - focus.startedAt;
  const p = focus.plane;

  if (focus.phase === "lock") {
    cam = lerpCam(cam, cameraForPlane(p), 0.08);
    if (elapsed > 2200 && (p.stage === "靠桥" || p.stage === "停场" || p.stage === "推出")) {
      return { cam, focus: { ...focus, phase: "to-hub", startedAt: now } };
    }
    if (elapsed > 4500) return { cam, focus: { ...focus, phase: "to-hub", startedAt: now } };
    return { cam, focus };
  }

  if (focus.phase === "to-hub") {
    if (p.terminal === "T1" && elapsed < 1400) {
      cam = lerpCam(cam, { x: 0, y: p.y * 0.25, zoom: 1.25 }, 0.06);
      return { cam, focus };
    }
    cam = lerpCam(cam, hubTarget(p.terminal), 0.05);
    if (elapsed > 3200) return { cam, focus: { ...focus, phase: "settled", startedAt: now } };
    return { cam, focus };
  }

  cam = lerpCam(cam, hubTarget(p.terminal), 0.03);
  return { cam, focus };
}

export function drawSandTable(opts: {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  planes: Plane[];
  cam: Camera;
  focus: FollowFocus | null;
  hoverId: string | null;
  now: number;
  rot?: number;
}) {
  const { ctx, w, h, planes, cam, focus, hoverId, now } = opts;
  const rot = opts.rot ?? (-12 * Math.PI) / 180;

  // dusk sky over the current night-glass table — peach horizon, keep UI accents
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#f4c3a3");
  sky.addColorStop(0.28, "#e8896c");
  sky.addColorStop(0.58, "#8a4a55");
  sky.addColorStop(1, "#2a1816");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.68, h * 0.16, 6, w * 0.55, h * 0.4, w * 0.58);
  glow.addColorStop(0, "rgba(255, 210, 160, 0.42)");
  glow.addColorStop(0.4, "rgba(255, 140, 110, 0.12)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  const scale = (cam.zoom * Math.min(w, h)) / 520;
  ctx.translate(w / 2, h / 2);
  ctx.scale(scale, scale);
  ctx.rotate(rot);
  ctx.translate(-cam.x, -cam.y);

  ctx.fillStyle = "rgba(24, 16, 22, 0.9)";
  roundRect(ctx, -280, -240, 560, 480, 24);
  ctx.fill();

  ctx.strokeStyle = "rgba(168, 190, 255, 0.1)";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(LAYOUT.t2.x + LAYOUT.t2.w / 2, -80);
  ctx.lineTo(LAYOUT.runwayWestX - 14, -40);
  ctx.lineTo(LAYOUT.runwayEastX + 14, -20);
  ctx.lineTo(LAYOUT.t1.x - LAYOUT.t1.w / 2, -60);
  ctx.stroke();

  drawWetRunway(ctx, LAYOUT.runwayWestX, LAYOUT.runwayHalfLen, now);
  drawWetRunway(ctx, LAYOUT.runwayEastX, LAYOUT.runwayHalfLen, now);

  ctx.fillStyle = "rgba(170, 185, 210, 0.16)";
  roundRect(
    ctx,
    LAYOUT.railway.x - LAYOUT.railway.w / 2,
    LAYOUT.railway.y - LAYOUT.railway.h / 2,
    LAYOUT.railway.w,
    LAYOUT.railway.h,
    4,
  );
  ctx.fill();
  ctx.fillStyle = "rgba(190, 205, 230, 0.5)";
  ctx.font = "10px Syne, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("虹桥火车站", LAYOUT.railway.x, LAYOUT.railway.y - LAYOUT.railway.h / 2 - 8);

  drawGlassTerminal(ctx, LAYOUT.hub.x, LAYOUT.hub.y, LAYOUT.hub.w, LAYOUT.hub.h, "#c8d0ff", "交通中心", now);
  drawGlassTerminal(ctx, LAYOUT.t2.x, LAYOUT.t2.y, LAYOUT.t2.w, LAYOUT.t2.h, "#5ef2c4", "T2", now);
  drawGlassTerminal(ctx, LAYOUT.t1.x, LAYOUT.t1.y, LAYOUT.t1.w, LAYOUT.t1.h, "#7ec8ff", "T1", now);

  const ordered = [...planes].sort((a, b) => {
    const ah = a.id === hoverId || a.id === focus?.plane.id ? 1 : 0;
    const bh = b.id === hoverId || b.id === focus?.plane.id ? 1 : 0;
    return ah - bh;
  });
  for (const p of ordered) {
    const active = p.id === hoverId || p.id === focus?.plane.id;
    drawPlaneIcon(ctx, p, active, now, p.followable && !active);
  }

  ctx.restore();

  ctx.fillStyle = "rgba(248, 230, 214, 0.78)";
  ctx.font = "11px Syne, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("位置根据航班动态推算 · 傍晚沙盘 · T1 东 / T2 西 / 交通中心更西", 14, h - 14);
}
