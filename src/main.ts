import "./style.css";
import {
  buildPlanes,
  type BoardFlight,
  type FollowPick,
  type Plane,
} from "./staging";
import { createWorld, type ActorInfo, type AircraftDetail } from "./world3d";

type SnapshotFile<T> = {
  capturedAt: string;
  tool: string;
  ok: boolean;
  data: T;
};
type BoardData = { kind?: string; items?: BoardFlight[] };
type IndexFile = { latest: string; batches: { id: string; capturedAt: string }[] };
type AircraftDetailsFile = {
  capturedAt: string;
  items: Record<string, AircraftDetail & { flightNumber?: string; role?: string; status?: string }>;
};

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `
  <canvas id="sand" aria-label="虹桥机场三维沙盘"></canvas>
  <div class="topbar">
    <div class="brand">
      <p class="en">Tiny Hongqiao</p>
      <h1>虹桥</h1>
      <p class="tag">傍晚沙盘 · 机场 + 火车站</p>
    </div>
    <div class="clock">
      <div class="time" id="clockTime">––:––</div>
      <div class="sub" id="meta">载入快照…</div>
    </div>
  </div>
  <div id="hint" class="hint">点下面四场表演：起飞 · 降落 · 滑行 · 火车进站</div>
  <div class="stage-pill" id="stagePill" hidden></div>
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
const stagePill = document.querySelector<HTMLElement>("#stagePill")!;
const sheetToggle = document.querySelector<HTMLButtonElement>("#sheetToggle")!;
const backdrop = document.querySelector<HTMLElement>("#backdrop")!;

const world = createWorld(canvas);

let sideMode: "dep" | "arr" = "arr";
let sheetOpen = false;
let departures: BoardFlight[] = [];
let arrivals: BoardFlight[] = [];
let capturedAt = "";
let follow: FollowPick[] = [];
let planes: Plane[] = [];
let hintHidden = false;
let started = false;

const PERF_ORDER = ["MU2160", "MU5142", "9C8882", "G15"] as const;

async function load() {
  const index = (await fetch("/snapshots/index.json").then((r) => r.json())) as IndexFile;
  const id = index.latest;
  const [dep, arr, manifest, acDetails] = await Promise.all([
    fetch(`/snapshots/${id}/board-departures.json`).then((r) => r.json()) as Promise<SnapshotFile<BoardData>>,
    fetch(`/snapshots/${id}/board-arrivals.json`).then((r) => r.json()) as Promise<SnapshotFile<BoardData>>,
    fetch(`/snapshots/${id}/manifest.json`).then((r) => r.json()),
    fetch(`/snapshots/${id}/aircraft-details.json`).then((r) => r.json()) as Promise<AircraftDetailsFile>,
  ]);
  departures = dep.data?.items ?? [];
  arrivals = arr.data?.items ?? [];
  capturedAt = dep.capturedAt || manifest.capturedAt;
  follow = (manifest.followPicks ?? []) as FollowPick[];
  planes = buildPlanes({ arrivals, departures, follow, capturedAt });
  const detailMap: Record<string, AircraftDetail> = {};
  for (const [fn, raw] of Object.entries(acDetails.items ?? {})) {
    detailMap[fn] = {
      airline: raw.airline,
      reg: raw.reg,
      type: raw.type,
      family: raw.family,
      ageYears: raw.ageYears,
      liveryName: raw.liveryName,
      liveryAsset: raw.liveryAsset,
      gate: raw.gate,
      baggage: raw.baggage,
      checkDoor: raw.checkDoor,
      checkinTable: raw.checkinTable,
      food: raw.food,
      wifi: raw.wifi,
      ontimeRate: raw.ontimeRate,
      avgDelay: raw.avgDelay,
      cancelRate: raw.cancelRate,
      distanceKm: raw.distanceKm ?? null,
      reachExit: raw.reachExit,
      fromCity: raw.fromCity,
      toCity: raw.toCity,
      fromCode: raw.fromCode,
      toCode: raw.toCode,
      depPlan: raw.depPlan,
      arrPlan: raw.arrPlan,
      depEst: raw.depEst,
      arrAct: raw.arrAct,
      terminal: raw.terminal,
    };
  }
  world.attachDetails(detailMap);

  const parsed = parseWhen(capturedAt);
  clockTime.textContent = parsed.time;
  meta.textContent = `${parsed.date} · SHA · 快照 · 傍晚沙盘`;
  renderFollows();
  renderSide();

  if (!started) {
    started = true;
    const loop = (now: number) => {
      world.tick(now);
      const idFollow = world.following();
      if (idFollow) {
        const st = world.stageOf(idFollow);
        const actor = world.actors().find((a) => a.id === idFollow);
        stagePill.hidden = false;
        stagePill.textContent = actor
          ? `${actor.id} · ${actor.title} · ${st || actor.stage}`
          : idFollow;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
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

function actorCardCopy(a: ActorInfo): { kicker: string; title: string; route: string } {
  if (a.kind === "train") {
    const livery =
      a.id === "G15"
        ? "CR400AF-BS · 瑞龙智行"
        : a.id === "G11"
          ? "CR400AF-B · 红神龙"
          : "复兴号";
    return {
      kicker: a.id === "G15" ? "火车进站 · 模拟 · 瑞龙智行" : "火车 · 模拟",
      title: `${a.id} ${a.title}`,
      route: `${a.from} → ${a.to}<br>${a.status}<br>模拟 · ${livery}`,
    };
  }
  const plane = planes.find((p) => p.flightNumber === a.id);
  const d = a.detail;
  const kicker =
    a.id === "MU2160"
      ? "起飞 · 闪耀中国红"
      : a.id === "MU5142"
        ? "降落 · 云锦东方"
        : a.id === "9C8882"
          ? "滑行 · 春秋黄绿"
          : a.title;
  const liveryLine = d
    ? `${d.airline} · ${d.liveryName || "标准涂装"} · ${d.type} ${d.reg}`
    : a.meta;
  return {
    kicker,
    title: `${a.id} ${a.title}`,
    route: plane
      ? `${plane.from} → ${plane.to}<br>${liveryLine}`
      : `${a.from} → ${a.to}<br>${liveryLine}`,
  };
}

function renderFollows() {
  const actors = world.actors();
  const ordered = PERF_ORDER.map((id) => actors.find((a) => a.id === id)).filter(
    (a): a is ActorInfo => !!a,
  );
  const cards = ordered
    .map((a) => {
      const c = actorCardCopy(a);
      return `<button class="chip" type="button" data-actor="${a.id}">
        <div class="kicker">${c.kicker}</div>
        <div class="fn">${c.title}</div>
        <div class="route">${c.route}</div>
      </button>`;
    })
    .join("");
  followsEl.innerHTML = `<div class="label">四场表演</div>${cards}`;
  followsEl.querySelectorAll<HTMLElement>("[data-actor]").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.getAttribute("data-actor");
      if (id) startFollow(id);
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
    <p class="legal">位置根据航班动态推算，不称为实时 ADS-B。火车为公开时刻表模拟，非 12306。数据来自飞常准快照；灵感致敬 Tiny SFO，布局按虹桥空铁一体重做。</p>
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
      if (PERF_ORDER.includes(fn as (typeof PERF_ORDER)[number])) startFollow(fn);
      else {
        const plane = planes.find((p) => p.flightNumber === fn);
        if (plane) showShareCardFromPlane(plane);
      }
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

function startFollow(id: string) {
  world.follow(id);
  hideHint();
  const actor = world.actors().find((a) => a.id === id);
  if (actor) showShareCard(actor);
  stagePill.hidden = false;
  if (window.matchMedia("(max-width: 899px)").matches) {
    followsEl.style.opacity = "0";
    followsEl.style.pointerEvents = "none";
  }
}

function hhmm(iso: string) {
  if (!iso) return "";
  const m = iso.match(/(\d{2}:\d{2})/);
  return m ? m[1] : iso;
}

function showShareCard(a: ActorInfo) {
  shareCard.hidden = false;
  shareCard.classList.remove("hidden");
  const isTrain = a.kind === "train";
  const d = a.detail;
  if (isTrain || !d) {
    const trainLivery =
      a.id === "G15"
        ? { model: "CR400AF-BS", name: "瑞龙智行", note: "17 编 · 智能动车组 · 模拟常见担当" }
        : a.id === "G11"
          ? { model: "CR400AF-B", name: "红神龙", note: "17 编 · 标准长编 · 模拟常见担当" }
          : { model: "复兴号", name: "模拟", note: "公开时刻表模拟" };
    shareCard.innerHTML = isTrain
      ? `
      <div class="share-kicker">这一班 · 火车 · 模拟</div>
      <div class="share-fn">${a.id}</div>
      <div class="share-route">${a.from} → ${a.to}</div>
      <div class="share-livery spring">模拟 · ${trainLivery.model} · ${trainLivery.name}<br>${trainLivery.note}</div>
      <div class="share-meta">
        <span>${a.title}</span>
        <span>${a.status}</span>
        <span>${world.stageOf(a.id) || a.stage}</span>
        <span>${trainLivery.model}</span>
        <span>${trainLivery.name}</span>
      </div>
      <div class="share-time">${a.meta} · 非 12306 实时 · 车型按公开观测模拟</div>
      <button type="button" class="share-close">收起</button>
    `
      : `
      <div class="share-kicker">这一班 · 收藏卡</div>
      <div class="share-fn">${a.id}</div>
      <div class="share-route">${a.from} → ${a.to}</div>
      <div class="share-meta">
        <span>${a.title}</span>
        <span>${a.status}</span>
        <span>${world.stageOf(a.id) || a.stage}</span>
      </div>
      <div class="share-time">快照 ${formatWhen(capturedAt)} · 位置根据航班动态推算</div>
      <button type="button" class="share-close">收起</button>
    `;
  } else {
    const livery = d.liveryName || "标准涂装";
    const pic = d.liveryAsset
      ? `<img class="share-livery" src="${d.liveryAsset}" alt="${livery}" width="750" height="282" />`
      : `<div class="share-livery spring">春秋标准黄绿涂装 · ${d.type} · ${d.reg}</div>`;
    const chips = [
      d.airline,
      livery,
      d.type,
      d.reg,
      d.ageYears ? `机龄 ${d.ageYears} 年` : "",
      d.terminal,
      d.gate ? `登机口 ${d.gate}` : "",
      d.baggage ? `行李转盘 ${d.baggage}` : "",
      d.ontimeRate ? `准点 ${d.ontimeRate}` : "",
      d.avgDelay ? `平均延误 ${d.avgDelay}` : "",
      d.food && d.food !== "--" ? d.food : "",
      d.wifi ? `Wi‑Fi ${d.wifi}` : "",
      d.distanceKm != null ? `${d.distanceKm} km` : "",
    ].filter(Boolean);
    shareCard.innerHTML = `
      <div class="share-kicker">这一班 · 收藏卡 · 飞常准涂装</div>
      <div class="share-fn">${a.id}</div>
      <div class="share-route">${d.fromCity} ${d.fromCode} → ${d.toCity} ${d.toCode}</div>
      ${pic}
      <div class="share-meta">${chips.map((c) => `<span>${c}</span>`).join("")}</div>
      <div class="share-grid">
        <div><b>状态</b>${a.status}<br>${world.stageOf(a.id) || a.stage}</div>
        <div><b>时刻</b>计 ${hhmm(d.depPlan)} / ${hhmm(d.arrPlan)}${d.depEst ? `<br>估 ${hhmm(d.depEst)}` : ""}${d.arrAct ? `<br>实际到 ${hhmm(d.arrAct)}` : ""}</div>
        <div><b>值机</b>${d.checkinTable || "—"}<br>${d.checkDoor || ""}</div>
        <div><b>到达</b>${d.reachExit || "—"}${d.baggage ? `<br>转盘 ${d.baggage}` : ""}</div>
      </div>
      <div class="share-time">快照 ${formatWhen(capturedAt)} · 位置根据航班动态推算 · 涂装来自飞常准快照本地图</div>
      <button type="button" class="share-close">收起</button>
    `;
  }
  shareCard.querySelector(".share-close")?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeShare();
  });
}

function showShareCardFromPlane(p: Plane) {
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
    <div class="share-time">快照 ${formatWhen(capturedAt)} · 位置根据航班动态推算</div>
    <button type="button" class="share-close">收起</button>
  `;
  shareCard.querySelector(".share-close")?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeShare();
  });
}

function closeShare() {
  shareCard.classList.add("hidden");
  shareCard.hidden = true;
  followsEl.style.opacity = "";
  followsEl.style.pointerEvents = "";
}

function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  hint.classList.add("fade");
  setTimeout(() => {
    hint.hidden = true;
  }, 500);
}

canvas.addEventListener("pointermove", (ev) => {
  const hit = world.pick(ev.clientX, ev.clientY);
  canvas.style.cursor = hit ? "pointer" : "grab";
});
canvas.addEventListener("click", (ev) => {
  const hit = world.pick(ev.clientX, ev.clientY);
  if (hit) startFollow(hit);
});

sheetToggle.addEventListener("click", () => setSheet(!sheetOpen));
backdrop.addEventListener("click", () => setSheet(false));
window.addEventListener("resize", () => world.resize());
setTimeout(() => hideHint(), 12000);

load().catch((err) => {
  meta.textContent = "快照载入失败";
  console.error(err);
});
