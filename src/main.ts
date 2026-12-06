import "./style.css";
import {
  createCamera,
  drawSandTable,
  hitTestPlane,
  updateFollowCamera,
  type Camera,
  type FollowFocus,
} from "./sandtable";
import { buildPlanes, type BoardFlight, type FollowPick, type Plane } from "./staging";

type SnapshotFile<T> = {
  capturedAt: string;
  tool: string;
  ok: boolean;
  data: T;
};

type BoardData = { kind?: string; items?: BoardFlight[] };
type IndexFile = {
  latest: string;
  batches: { id: string; capturedAt: string }[];
};

const app = document.querySelector<HTMLDivElement>("#app")!;

app.innerHTML = `
  <canvas id="sand" aria-label="虹桥机场沙盘"></canvas>
  <div class="grain" aria-hidden="true"></div>
  <div class="brand">
    <p class="en">Tiny Hongqiao</p>
    <h1>虹桥</h1>
    <p class="tag">傍晚的一座城市机场</p>
  </div>
  <div class="clock">
    <div class="time" id="clockTime">––:––</div>
    <div class="sub" id="meta">正在载入快照…</div>
  </div>
  <div class="follows" id="follows"></div>
  <aside class="sheet" id="side"></aside>
`;

const canvas = document.querySelector<HTMLCanvasElement>("#sand")!;
const side = document.querySelector<HTMLElement>("#side")!;
const meta = document.querySelector<HTMLElement>("#meta")!;
const clockTime = document.querySelector<HTMLElement>("#clockTime")!;
const followsEl = document.querySelector<HTMLElement>("#follows")!;

let sideMode: "dep" | "arr" = "dep";
let departures: BoardFlight[] = [];
let arrivals: BoardFlight[] = [];
let capturedAt = "";
let follow: FollowPick[] = [];
let planes: Plane[] = [];
let cam: Camera = createCamera();
let focus: FollowFocus | null = null;
let hoverId: string | null = null;

async function load() {
  const index = (await fetch("/snapshots/index.json").then((r) => r.json())) as IndexFile;
  const id = index.latest;
  const [dep, arr, manifest] = await Promise.all([
    fetch(`/snapshots/${id}/board-departures.json`).then((r) => r.json()) as Promise<SnapshotFile<BoardData>>,
    fetch(`/snapshots/${id}/board-arrivals.json`).then((r) => r.json()) as Promise<SnapshotFile<BoardData>>,
    fetch(`/snapshots/${id}/manifest.json`).then((r) => r.json()),
  ]);
  departures = dep.data?.items ?? [];
  arrivals = arr.data?.items ?? [];
  capturedAt = dep.capturedAt || manifest.capturedAt;
  follow = manifest.followPicks ?? [];
  planes = buildPlanes({ arrivals, departures, follow, capturedAt });
  const parsed = parseWhen(capturedAt);
  clockTime.textContent = parsed.time;
  meta.textContent = `${parsed.date} · 上海虹桥 SHA · 快照`;
  renderFollows();
  renderSide();
}

function parseWhen(iso: string) {
  try {
    const d = new Date(iso);
    const date = d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", timeZone: "Asia/Shanghai" });
    const time = d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Shanghai" });
    return { date, time };
  } catch {
    return { date: iso, time: "" };
  }
}

function statusClass(s: string) {
  if (/取消|返航|备降/.test(s)) return "bad";
  if (/延误|预警/.test(s)) return "warn";
  if (/到达|起飞|登机结束/.test(s)) return "good";
  return "";
}

function followPlane(flightNumber: string) {
  const plane = planes.find((p) => p.flightNumber === flightNumber);
  if (!plane) return;
  focus = { plane, phase: "lock", startedAt: performance.now() };
}

function renderFollows() {
  const cards = follow
    .map((f) => {
      const kicker = f.kind === "arrival" ? `到达 ${f.terminal}` : `出发 ${f.terminal}`;
      return `<button class="chip" type="button" data-flight="${f.flightNumber}">
        <div class="kicker">跟一班 · ${kicker}</div>
        <div class="fn">${f.flightNumber}</div>
        <div class="route">${f.from} → ${f.to} · ${f.status}</div>
      </button>`;
    })
    .join("");
  followsEl.innerHTML = `<div class="label">Follow a flight</div>${cards}`;
  followsEl.querySelectorAll<HTMLButtonElement>("button[data-flight]").forEach((btn) => {
    btn.addEventListener("click", () => followPlane(btn.dataset.flight || ""));
  });
}

function renderSide() {
  const rows = sideMode === "dep" ? departures : arrivals;
  const list = rows
    .slice(0, 36)
    .map((f) => {
      const term = sideMode === "dep" ? f.depTerminal : f.arrTerminal;
      const time = sideMode === "dep" ? f.depPlanHour || f.depEstHour : f.arrPlanHour || f.arrEstHour;
      const place = sideMode === "dep" ? f.arrival : f.departure;
      const tClass = term === "T1" ? "t1" : "";
      return `<div class="row" data-flight="${f.flightNumber}">
        <div class="hh">${time ?? ""}</div>
        <div>
          <div class="fn">${f.flightNumber}</div>
          <div class="place">${place}</div>
        </div>
        <div class="meta">
          <span class="term ${tClass}">${term ?? ""}</span>
          <span class="status ${statusClass(f.flightStatus ?? "")}">${f.flightStatus ?? ""}</span>
        </div>
      </div>`;
    })
    .join("");

  side.innerHTML = `
    <div class="tabs">
      <button data-mode="dep" class="${sideMode === "dep" ? "active" : ""}">出发</button>
      <button data-mode="arr" class="${sideMode === "arr" ? "active" : ""}">到达</button>
    </div>
    <div class="board">${list}</div>
    <p class="legal">位置为根据航班动态推算，不称为实时 ADS-B。数据来自飞常准快照。</p>
  `;
  side.querySelectorAll<HTMLButtonElement>("button[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sideMode = btn.dataset.mode === "arr" ? "arr" : "dep";
      renderSide();
    });
  });
  side.querySelectorAll<HTMLElement>(".row[data-flight]").forEach((row) => {
    row.addEventListener("click", () => followPlane(row.dataset.flight || ""));
  });
}

function sizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
}

function paint(now: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const next = updateFollowCamera(cam, focus, now);
  cam = next.cam;
  focus = next.focus;
  drawSandTable({ ctx, w, h, planes, cam, focus, hoverId, now, showHud: false });
}

function loop(now: number) {
  paint(now);
  requestAnimationFrame(loop);
}

function clientToCanvas(ev: PointerEvent) {
  const rect = canvas.getBoundingClientRect();
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top, w: rect.width, h: rect.height };
}

canvas.addEventListener("pointermove", (ev) => {
  const { x, y, w, h } = clientToCanvas(ev);
  const rot = (-12 * Math.PI) / 180;
  hoverId = hitTestPlane(x, y, planes, w, h, cam, rot)?.id ?? null;
  canvas.style.cursor = hoverId ? "pointer" : "default";
});

canvas.addEventListener("pointerdown", (ev) => {
  const { x, y, w, h } = clientToCanvas(ev);
  const rot = (-12 * Math.PI) / 180;
  const hit = hitTestPlane(x, y, planes, w, h, cam, rot);
  if (hit) followPlane(hit.flightNumber);
});

window.addEventListener("resize", () => sizeCanvas());
sizeCanvas();
requestAnimationFrame(loop);
load().catch((err) => {
  meta.textContent = "快照载入失败";
  console.error(err);
});
