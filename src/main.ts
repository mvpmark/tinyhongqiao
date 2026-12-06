import "./style.css";
import { buildPlanes, type BoardFlight, type FollowPick, type Plane } from "./staging";
import {
  createCamera,
  drawSandTable,
  hitTestPlane,
  updateFollowCamera,
  type Camera,
  type FollowFocus,
} from "./sandtable";

type SnapshotFile<T> = {
  capturedAt: string;
  tool: string;
  ok: boolean;
  data: T;
};
type BoardData = { kind?: string; items?: BoardFlight[] };
type IndexFile = { latest: string; batches: { id: string; capturedAt: string }[] };

const ROT = (-12 * Math.PI) / 180;

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `
  <canvas id="sand" aria-label="虹桥机场沙盘"></canvas>
  <div class="topbar">
    <div class="brand">
      <p class="en">Tiny Hongqiao</p>
      <h1>虹桥</h1>
      <p class="tag">傍晚的一座城市机场</p>
    </div>
    <div class="clock">
      <div class="time" id="clockTime">––:––</div>
      <div class="sub" id="meta">载入快照…</div>
    </div>
  </div>
  <div id="hint" class="hint">点进近 / 靠桥飞机，或下滑「跟一班」</div>
  <div class="follows" id="follows"></div>
  <div id="share-card" class="share-card hidden" hidden></div>
  <div id="backdrop" class="backdrop" hidden></div>
  <button type="button" class="sheet-toggle" id="sheetToggle">航班大屏</button>
  <aside class="sheet" id="side" aria-label="到发大屏">
    <div class="grab" aria-hidden="true"></div>
    <div id="sideBody"></div>
  </aside>
`;

const canvas = document.querySelector<HTMLCanvasElement>("#sand")!;
const side = document.querySelector<HTMLElement>("#side")!;
const sideBody = document.querySelector<HTMLElement>("#sideBody")!;
const meta = document.querySelector<HTMLElement>("#meta")!;
const clockTime = document.querySelector<HTMLElement>("#clockTime")!;
const followsEl = document.querySelector<HTMLElement>("#follows")!;
const shareCard = document.querySelector<HTMLElement>("#share-card")!;
const hint = document.querySelector<HTMLElement>("#hint")!;
const sheetToggle = document.querySelector<HTMLButtonElement>("#sheetToggle")!;
const backdrop = document.querySelector<HTMLElement>("#backdrop")!;

let sideMode: "dep" | "arr" = "arr";
let sheetOpen = false;
let departures: BoardFlight[] = [];
let arrivals: BoardFlight[] = [];
let capturedAt = "";
let follow: FollowPick[] = [];
let planes: Plane[] = [];
let cam: Camera = createCamera();
let focus: FollowFocus | null = null;
let hoverId: string | null = null;
let hintHidden = false;
let started = false;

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
  follow = (manifest.followPicks ?? []) as FollowPick[];
  planes = buildPlanes({ arrivals, departures, follow, capturedAt });

  const parsed = parseWhen(capturedAt);
  clockTime.textContent = parsed.time;
  meta.textContent = `${parsed.date} · SHA · 快照 · ${planes.length}架`;
  renderFollows();
  renderSide();

  const first = planes.find((p) => p.followable && p.kind === "arrival") || planes.find((p) => p.followable);
  if (first) cam = { x: first.x * 0.3, y: first.y * 0.15, zoom: 1.06 };
  if (!started) {
    started = true;
    loop();
  }
}

function parseWhen(iso: string) {
  try {
    const d = new Date(iso);
    const date = d.toLocaleDateString("zh-CN", {
      month: "numeric",
      day: "numeric",
      timeZone: "Asia/Shanghai",
    });
    const time = d.toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Shanghai",
    });
    return { date, time };
  } catch {
    return { date: iso, time: "" };
  }
}

function formatWhen(iso: string) {
  try {
    return (
      new Date(iso).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" }) +
      " (Asia/Shanghai)"
    );
  } catch {
    return iso;
  }
}

function statusClass(s: string) {
  if (/取消|返航|备降/.test(s)) return "bad";
  if (/延误|预警/.test(s)) return "warn";
  if (/到达|起飞|登机结束/.test(s)) return "good";
  return "";
}

function setSheet(open: boolean) {
  sheetOpen = open;
  side.classList.toggle("open", open);
  backdrop.hidden = !open;
  backdrop.classList.toggle("show", open);
  sheetToggle.textContent = open ? "收起大屏" : "航班大屏";
}

function renderFollows() {
  const cards = follow
    .map((f) => {
      const p = planes.find((pl) => pl.flightNumber === f.flightNumber);
      const kicker = f.kind === "arrival" ? `到达 ${f.terminal}` : `出发 ${f.terminal}`;
      return `<button class="chip" type="button" data-fn="${f.flightNumber}">
        <div class="kicker">跟一班 · ${kicker}</div>
        <div class="fn">${f.flightNumber}</div>
        <div class="route">${f.from} → ${f.to}<br>${f.status}${p ? ` · ${p.stage}` : ""}</div>
      </button>`;
    })
    .join("");
  followsEl.innerHTML = `<div class="label">Follow</div>${cards}`;
  followsEl.querySelectorAll<HTMLElement>("[data-fn]").forEach((el) => {
    el.addEventListener("click", () => {
      const fn = el.getAttribute("data-fn");
      if (fn) startFollow(fn);
    });
  });
}

function renderSide() {
  const rows = sideMode === "dep" ? departures : arrivals;
  const list = rows
    .slice(0, 40)
    .map((f) => {
      const term = sideMode === "dep" ? f.depTerminal : f.arrTerminal;
      const time = sideMode === "dep" ? f.depPlanHour || f.depEstHour : f.arrPlanHour || f.arrEstHour;
      const place = sideMode === "dep" ? f.arrival : f.departure;
      const tClass = term === "T1" ? "t1" : "";
      const followable =
        !!planes.find((p) => p.flightNumber === f.flightNumber)?.followable ||
        follow.some((fp) => fp.flightNumber === f.flightNumber);
      return `<div class="row ${followable ? "followable" : ""}" data-fn="${f.flightNumber}" tabindex="0">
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

  sideBody.innerHTML = `
    <div class="tabs">
      <button type="button" data-mode="arr" class="${sideMode === "arr" ? "active" : ""}">到达</button>
      <button type="button" data-mode="dep" class="${sideMode === "dep" ? "active" : ""}">出发</button>
    </div>
    <div class="board">${list}</div>
    <p class="legal">位置根据航班动态推算，不称为实时 ADS-B。数据来自飞常准快照；音效默认静音。灵感致敬 Tiny SFO，布局按虹桥空铁一体重做。</p>
  `;

  sideBody.querySelectorAll<HTMLButtonElement>("button[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sideMode = btn.dataset.mode === "dep" ? "dep" : "arr";
      renderSide();
    });
  });
  sideBody.querySelectorAll<HTMLElement>("[data-fn]").forEach((el) => {
    const go = () => {
      const fn = el.getAttribute("data-fn");
      if (!fn) return;
      startFollow(fn);
      if (window.matchMedia("(max-width: 899px)").matches) setSheet(false);
    };
    el.addEventListener("click", go);
    el.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        go();
      }
    });
  });
}

function startFollow(flightNumber: string) {
  const plane = planes.find((p) => p.flightNumber === flightNumber);
  if (!plane) {
    meta.textContent = `沙盘上没有 ${flightNumber}`;
    return;
  }
  focus = { plane, phase: "lock", startedAt: performance.now() };
  showShareCard(plane);
  hideHint();
  // keep follow chips visible; hide only when share card would overlap on mobile
  if (window.matchMedia("(max-width: 899px)").matches) {
    followsEl.style.opacity = "0";
    followsEl.style.pointerEvents = "none";
  }
}

function showShareCard(p: Plane) {
  shareCard.hidden = false;
  shareCard.classList.remove("hidden");
  shareCard.innerHTML = `
    <div class="share-kicker">这一班 · 收藏卡</div>
    <div class="share-fn">${p.flightNumber}</div>
    <div class="share-route">${p.from} → ${p.to}</div>
    <div class="share-meta">
      <span>${p.terminal}</span>
      <span>${p.status}</span>
      <span>${p.stage}</span>
    </div>
    <div class="share-time">快照 ${formatWhen(capturedAt)}</div>
    <button type="button" class="share-close">收起</button>
  `;
  shareCard.querySelector(".share-close")?.addEventListener("click", (e) => {
    e.stopPropagation();
    shareCard.classList.add("hidden");
    shareCard.hidden = true;
    followsEl.style.opacity = "";
    followsEl.style.pointerEvents = "";
  });
}

function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  hint.classList.add("fade");
  setTimeout(() => {
    hint.hidden = true;
  }, 500);
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: rect.width, h: rect.height };
}

function loop() {
  const sized = resizeCanvas();
  if (sized) {
    const now = performance.now();
    const updated = updateFollowCamera(cam, focus, now);
    cam = updated.cam;
    focus = updated.focus;
    drawSandTable({
      ctx: sized.ctx,
      w: sized.w,
      h: sized.h,
      planes,
      cam,
      focus,
      hoverId,
      now,
      rot: ROT,
    });
  }
  requestAnimationFrame(loop);
}

function canvasLocal(ev: PointerEvent | MouseEvent) {
  const rect = canvas.getBoundingClientRect();
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top, w: rect.width, h: rect.height };
}

canvas.addEventListener("pointermove", (ev) => {
  const { x, y, w, h } = canvasLocal(ev);
  const hit = hitTestPlane(x, y, planes, w, h, cam, ROT);
  hoverId = hit?.id ?? null;
  canvas.style.cursor = hit ? "pointer" : "default";
});
canvas.addEventListener("pointerleave", () => {
  hoverId = null;
  canvas.style.cursor = "default";
});
canvas.addEventListener("click", (ev) => {
  const { x, y, w, h } = canvasLocal(ev);
  const hit = hitTestPlane(x, y, planes, w, h, cam, ROT);
  if (hit) startFollow(hit.flightNumber);
});

sheetToggle.addEventListener("click", () => setSheet(!sheetOpen));
backdrop.addEventListener("click", () => setSheet(false));
setTimeout(() => hideHint(), 10000);

load().catch((err) => {
  meta.textContent = "快照载入失败";
  console.error(err);
});
