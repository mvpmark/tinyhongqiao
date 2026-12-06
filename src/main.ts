import "./style.css";

type Flight = {
  flightNumber: string;
  departure: string;
  arrival: string;
  flightStatus: string;
  delayData?: string;
  departureCode: string;
  arrivalCode: string;
  depTerminal?: string;
  arrTerminal?: string;
  depPlanHour?: string;
  arrPlanHour?: string;
  depEstHour?: string;
  arrEstHour?: string;
  depActHour?: string;
  arrActHour?: string;
  airlineCode?: string;
};

type SnapshotFile<T> = {
  capturedAt: string;
  tool: string;
  ok: boolean;
  data: T;
};

type BoardData = { kind?: string; items?: Flight[] };
type IndexFile = {
  latest: string;
  batches: { id: string; capturedAt: string }[];
};

const app = document.querySelector<HTMLDivElement>("#app")!;

app.innerHTML = `
  <header>
    <h1>Tiny Hongqiao <span>微缩上海虹桥机场</span></h1>
    <div class="meta" id="meta">正在载入快照…</div>
  </header>
  <canvas id="sand" aria-label="虹桥机场沙盘"></canvas>
  <aside id="side"></aside>
  <div id="footer">航班位置为根据航班动态推算，不称为实时 ADS-B。数据来自飞常准快照，额度用尽时继续展示最近一次成功样本。</div>
`;

const canvas = document.querySelector<HTMLCanvasElement>("#sand")!;
const side = document.querySelector<HTMLElement>("#side")!;
const meta = document.querySelector<HTMLElement>("#meta")!;

let sideMode: "dep" | "arr" = "dep";
let departures: Flight[] = [];
let arrivals: Flight[] = [];
let capturedAt = "";
let follow: { kind: string; terminal: string; flightNumber: string; from: string; to: string; status: string }[] = [];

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
  const when = formatWhen(capturedAt);
  meta.textContent = `快照 ${when} · 上海虹桥 SHA · 出发 ${departures.length} / 到达 ${arrivals.length}`;
  renderSide();
  drawSand();
}

function formatWhen(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" }) + " (Asia/Shanghai)";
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

function renderSide() {
  const rows = sideMode === "dep" ? departures : arrivals;
  const board = rows
    .slice(0, 40)
    .map((f) => {
      const term = sideMode === "dep" ? f.depTerminal : f.arrTerminal;
      const time = sideMode === "dep" ? f.depPlanHour || f.depEstHour : f.arrPlanHour || f.arrEstHour;
      const place = sideMode === "dep" ? f.arrival : f.departure;
      const tClass = term === "T1" ? "t1" : "";
      return `<tr>
        <td>${time ?? ""}</td>
        <td>${f.flightNumber}</td>
        <td>${place}</td>
        <td><span class="term ${tClass}">${term ?? ""}</span></td>
        <td><span class="status ${statusClass(f.flightStatus ?? "")}">${f.flightStatus ?? ""}</span></td>
      </tr>`;
    })
    .join("");

  const cards = follow
    .map(
      (f) => `<div class="card">
        <div class="fn">${f.flightNumber} · ${f.terminal}</div>
        <div class="route">${f.from} → ${f.to} · ${f.status} · ${f.kind === "arrival" ? "到达" : "出发"}样本</div>
      </div>`,
    )
    .join("");

  side.innerHTML = `
    <div class="tabs">
      <button data-mode="dep" class="${sideMode === "dep" ? "active" : ""}">出发</button>
      <button data-mode="arr" class="${sideMode === "arr" ? "active" : ""}">到达</button>
    </div>
    <div class="board">
      <table>
        <thead><tr><th>时间</th><th>航班</th><th>${sideMode === "dep" ? "目的地" : "始发地"}</th><th>航站楼</th><th>状态</th></tr></thead>
        <tbody>${board}</tbody>
      </table>
    </div>
    <section class="follow">
      <h2>跟一班 · 本批样本</h2>
      <div class="cards">${cards}</div>
    </section>
    <p class="note">首版先用带时间戳的快照把大屏和跟机跑起来。线上不按访客轮询飞常准接口。</p>
  `;
  side.querySelectorAll<HTMLButtonElement>("button[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sideMode = btn.dataset.mode === "arr" ? "arr" : "dep";
      renderSide();
    });
  });
}

function drawSand() {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = rect.width;
  const h = rect.height;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#3a2218");
  g.addColorStop(0.45, "#1a1418");
  g.addColorStop(1, "#0b0d12");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Simplified Hongqiao: runways north-south between terminals, T1 east, T2 west, transport center further west.
  const cx = w * 0.46;
  const cy = h * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-12 * Math.PI) / 180);

  const runway = (x: number) => {
    ctx.fillStyle = "rgba(80, 78, 74, 0.95)";
    ctx.fillRect(x - 10, -h * 0.32, 20, h * 0.64);
    ctx.fillStyle = "rgba(240, 220, 170, 0.45)";
    for (let y = -h * 0.3; y < h * 0.3; y += 22) ctx.fillRect(x - 1.2, y, 2.4, 10);
  };
  runway(-18);
  runway(18);

  // T2 west (warm glass)
  roundGlass(ctx, -w * 0.28, -h * 0.16, w * 0.16, h * 0.32, "#f0c17a", "T2");
  // Transport center further west
  roundGlass(ctx, -w * 0.42, -h * 0.07, w * 0.1, h * 0.14, "#d9c4a0", "交通中心");
  // Distant railway
  ctx.fillStyle = "rgba(180, 190, 200, 0.25)";
  ctx.fillRect(-w * 0.52, -h * 0.12, 8, h * 0.24);
  ctx.fillStyle = "rgba(200, 210, 220, 0.4)";
  ctx.font = "11px sans-serif";
  ctx.fillText("虹桥火车站", -w * 0.52, -h * 0.14);
  // T1 east
  roundGlass(ctx, w * 0.12, -h * 0.14, w * 0.14, h * 0.28, "#7ec8e8", "T1");

  ctx.restore();
  ctx.fillStyle = "rgba(243, 230, 212, 0.7)";
  ctx.font = "12px sans-serif";
  ctx.fillText("傍晚沙盘（简化示意）· 西侧交通中心，东侧 T1，跑道在两楼之间", 16, h - 16);
}

function roundGlass(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  label: string,
) {
  ctx.fillStyle = "rgba(40, 28, 22, 0.85)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  const r = 8;
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const glow = ctx.createLinearGradient(x, y, x, y + h);
  glow.addColorStop(0, color + "55");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = "13px sans-serif";
  ctx.fillText(label, x + 10, y + 20);
}

window.addEventListener("resize", () => drawSand());
load().catch((err) => {
  meta.textContent = "快照载入失败";
  console.error(err);
});
