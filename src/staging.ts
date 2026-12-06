/** Stage aircraft/trains from board status + terminal. Positions are inferred, not live ADS-B. */

export type Stage =
  | "进近"
  | "着陆滑跑"
  | "脱离"
  | "滑行"
  | "靠桥"
  | "停场"
  | "推出"
  | "起飞";

export type FlightKind = "arrival" | "departure";
export type Terminal = "T1" | "T2";

export type BoardFlight = {
  flightNumber: string;
  departure: string;
  arrival: string;
  flightStatus: string;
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

export type FollowPick = {
  kind: string;
  terminal: string;
  flightNumber: string;
  from: string;
  to: string;
  status: string;
  depTerminal?: string;
  arrTerminal?: string;
};

export type Vec3 = { x: number; y: number; z: number };

export type Plane = {
  id: string;
  flightNumber: string;
  kind: FlightKind;
  terminal: Terminal;
  stage: Stage;
  from: string;
  to: string;
  status: string;
  followable: boolean;
  /** Local world coords: +X east, +Y up, +Z south. */
  x: number;
  y: number;
  z: number;
  heading: number;
  color: string;
  performance?: PerformanceId;
};

export type TrainInfo = {
  trainNumber: string;
  from: string;
  to: string;
  arrPlan: string;
  platformHint?: string;
  kind: string;
};

export type PerformanceId = "takeoff-MU2160" | "landing-MU5142" | "taxi-9C8882" | "train-G19";

export type PathKey = {
  pos: Vec3;
  heading: number;
  t: number; // 0..1 cumulative
  label?: string;
};

/**
 * Layout roughly matching Hongqiao: dual N–S runways, T1 east, T2 west,
 * transport hub + railway further west of T2. Units are stylized meters.
 */
export const LAYOUT = {
  // Stylized but closer to SHA: two N–S runways, T1 east of the east runway,
  // T2 west of the west runway, then the transport hub and a larger Hongqiao railway station.
  runwayWestX: -72,
  runwayEastX: 72,
  runwayHalfLen: 250,
  runwayWidth: 18,
  t1: { x: 178, z: 8, w: 88, d: 196, h: 16 },
  t2: { x: -178, z: 0, w: 104, d: 236, h: 22 },
  hub: { x: -286, z: 16, w: 74, d: 96, h: 16 },
  railway: { x: -372, z: 0, w: 52, d: 280, h: 14 },
  trackX: -388, // G15
  platformX: -372, // G11, adjacent track
  tracks: [-412, -400, -388, -372, -356, -340] as const,
  box: { w: 980, d: 760, h: 8 },
} as const;

const FOLLOW_COLORS: Record<string, string> = {
  "9C8882": "#ffd36a",
  MU5142: "#7ec8e8",
  MU2160: "#b8a6ff",
  G19: "#ff9f7a",
};

function parseHHMM(s?: string): number | null {
  if (!s || !/^\d{1,2}:\d{2}/.test(s)) return null;
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}

function minutesAgo(actHour: string | undefined, capturedAt: string): number | null {
  const act = parseHHMM(actHour);
  if (act == null) return null;
  try {
    const d = new Date(capturedAt);
    const snap = d.getHours() * 60 + d.getMinutes();
    let diff = snap - act;
    if (diff < -12 * 60) diff += 24 * 60;
    return diff;
  } catch {
    return null;
  }
}

export function normalizeTerminal(raw?: string, fallback: Terminal = "T2"): Terminal {
  const t = (raw || "").toUpperCase();
  if (t.includes("1")) return "T1";
  if (t.includes("2")) return "T2";
  return fallback;
}

export function inferStage(
  kind: FlightKind,
  status: string,
  capturedAt: string,
  actHour?: string,
): Stage | null {
  const s = status || "";
  if (/取消|返航|备降|提前取消/.test(s)) return null;

  if (kind === "arrival") {
    if (/到达/.test(s)) {
      const ago = minutesAgo(actHour, capturedAt);
      if (ago != null) {
        if (ago <= 4) return "着陆滑跑";
        if (ago <= 8) return "脱离";
        if (ago <= 14) return "滑行";
        if (ago <= 35) return "靠桥";
        return "停场";
      }
      return "靠桥";
    }
    if (/起飞/.test(s)) return "进近";
    return null;
  }

  if (/起飞/.test(s) && !/登机/.test(s)) return "起飞";
  if (/登机结束/.test(s)) return "推出";
  if (/催促登机|正在登机|延误/.test(s)) return "靠桥";
  if (/计划/.test(s)) return "停场";
  return null;
}

function placePlane(
  terminal: Terminal,
  stage: Stage,
  index: number,
): { x: number; y: number; z: number; heading: number } {
  const term = terminal === "T1" ? LAYOUT.t1 : LAYOUT.t2;
  const apronX = terminal === "T1" ? term.x - term.w * 0.55 : term.x + term.w * 0.55;
  const runwayX = terminal === "T1" ? LAYOUT.runwayEastX : LAYOUT.runwayWestX;
  const t1 = terminal === "T1";
  const col = index % 2;
  const row = Math.floor(index / 2);

  switch (stage) {
    case "进近": {
      const side = t1 ? 1 : -1;
      return {
        x: runwayX + side * (18 + index * 5),
        y: 28 + index * 6,
        z: -LAYOUT.runwayHalfLen - 60 - index * 50,
        heading: 0,
      };
    }
    case "着陆滑跑":
      return {
        x: runwayX + (t1 ? 2 : -2),
        y: 2,
        z: -LAYOUT.runwayHalfLen + 30 + index * 40,
        heading: 0,
      };
    case "脱离":
      return {
        x: runwayX * 0.6 + apronX * 0.4 + (t1 ? 12 : -12) * index,
        y: 2,
        z: -40 + index * 28,
        heading: t1 ? -Math.PI / 2 : Math.PI / 2,
      };
    case "滑行":
      return {
        x: runwayX * 0.35 + apronX * 0.65 + (t1 ? -8 : 8) * col,
        y: 2,
        z: -10 + index * 26,
        heading: t1 ? -Math.PI / 2 : Math.PI / 2,
      };
    case "靠桥":
      return {
        x: apronX + (t1 ? -8 - col * 14 : 8 + col * 14),
        y: 2,
        z: -term.d * 0.35 + row * 24,
        heading: t1 ? Math.PI : 0,
      };
    case "停场":
      return {
        x: apronX + (t1 ? 14 + col * 12 : -14 - col * 12),
        y: 2,
        z: -term.d * 0.28 + row * 22,
        heading: t1 ? Math.PI * 0.9 : 0.15,
      };
    case "推出":
      return {
        x: apronX + (t1 ? -20 : 20) + col * 6,
        y: 2,
        z: 36 + index * 24,
        heading: t1 ? Math.PI + 0.35 : -0.35,
      };
    case "起飞":
      return {
        x: runwayX + (t1 ? 2 : -2),
        y: 2,
        z: 40 + index * 42,
        heading: 0,
      };
    default:
      return { x: apronX, y: 2, z: index * 18, heading: 0 };
  }
}

function accumulate(points: Array<Omit<PathKey, "t"> & { t?: number }>): PathKey[] {
  if (points.length === 0) return [];
  const dists = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1].pos;
    const b = points[i].pos;
    dists.push(dists[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  const total = dists[dists.length - 1] || 1;
  return points.map((p, i) => ({
    pos: p.pos,
    heading: p.heading,
    label: p.label,
    t: dists[i] / total,
  }));
}

/** MU2160 T2 departure: gate → taxi → roll → climb. */
export function pathTakeoffMU2160(): PathKey[] {
  const rw = LAYOUT.runwayWestX;
  const t2 = LAYOUT.t2;
  return accumulate([
    { pos: { x: t2.x + t2.w * 0.42, y: 2, z: 48 }, heading: Math.PI * 0.15, label: "靠桥" },
    { pos: { x: t2.x + t2.w * 0.55, y: 2, z: 90 }, heading: 0.4, label: "推出" },
    { pos: { x: rw - 18, y: 2, z: 150 }, heading: 0.9, label: "滑行" },
    { pos: { x: rw, y: 2, z: 170 }, heading: Math.PI, label: "对正" },
    { pos: { x: rw, y: 2, z: 80 }, heading: Math.PI, label: "滑跑" },
    { pos: { x: rw, y: 2, z: -20 }, heading: Math.PI, label: "抬轮" },
    { pos: { x: rw, y: 18, z: -90 }, heading: Math.PI, label: "起飞" },
    { pos: { x: rw - 8, y: 48, z: -180 }, heading: Math.PI, label: "离场" },
    { pos: { x: rw - 24, y: 78, z: -280 }, heading: Math.PI * 1.05, label: "爬升" },
  ]);
}

/** MU5142 T2 arrival: final → touchdown → taxi to T2. */
export function pathLandingMU5142(): PathKey[] {
  const rw = LAYOUT.runwayWestX;
  const t2 = LAYOUT.t2;
  return accumulate([
    { pos: { x: rw + 6, y: 55, z: -300 }, heading: 0, label: "进近" },
    { pos: { x: rw + 2, y: 28, z: -220 }, heading: 0, label: "短五边" },
    { pos: { x: rw, y: 8, z: -150 }, heading: 0, label: "接地前" },
    { pos: { x: rw, y: 2, z: -90 }, heading: 0, label: "接地" },
    { pos: { x: rw, y: 2, z: -10 }, heading: 0, label: "减速" },
    { pos: { x: rw - 16, y: 2, z: 40 }, heading: -0.6, label: "脱离" },
    { pos: { x: t2.x + t2.w * 0.5, y: 2, z: 20 }, heading: -Math.PI / 2, label: "滑行" },
    { pos: { x: t2.x + t2.w * 0.42, y: 2, z: -30 }, heading: Math.PI, label: "靠桥" },
  ]);
}

/** 9C8882 T1 arrival taxi across toward hub. */
export function pathTaxi9C8882(): PathKey[] {
  const t1 = LAYOUT.t1;
  const hub = LAYOUT.hub;
  return accumulate([
    { pos: { x: t1.x - t1.w * 0.5, y: 2, z: -40 }, heading: Math.PI, label: "T1靠桥" },
    { pos: { x: t1.x - t1.w * 0.7, y: 2, z: 10 }, heading: -Math.PI / 2, label: "推出" },
    { pos: { x: LAYOUT.runwayEastX + 20, y: 2, z: 30 }, heading: -Math.PI / 2, label: "滑行" },
    { pos: { x: 0, y: 2, z: 55 }, heading: -Math.PI / 2, label: "穿场" },
    { pos: { x: LAYOUT.runwayWestX - 20, y: 2, z: 40 }, heading: -Math.PI / 2, label: "西侧" },
    { pos: { x: hub.x + 30, y: 2, z: 28 }, heading: -Math.PI / 2, label: "往交通中心" },
    { pos: { x: hub.x + 8, y: 2, z: 10 }, heading: Math.PI, label: "交通中心" },
  ]);
}

/** G19 simulated arrival into Hongqiao Railway Station. */
export function pathTrainG19(): PathKey[] {
  const x = LAYOUT.trackX;
  return accumulate([
    { pos: { x, y: 1.5, z: -260 }, heading: 0, label: "进站接近" },
    { pos: { x, y: 1.5, z: -160 }, heading: 0, label: "减速" },
    { pos: { x, y: 1.5, z: -60 }, heading: 0, label: "进站" },
    { pos: { x, y: 1.5, z: -10 }, heading: 0, label: "靠站" },
    { pos: { x: LAYOUT.platformX - 4, y: 1.5, z: 8 }, heading: 0.15, label: "停稳" },
  ]);
}

export function performancePath(id: PerformanceId): PathKey[] {
  switch (id) {
    case "takeoff-MU2160":
      return pathTakeoffMU2160();
    case "landing-MU5142":
      return pathLandingMU5142();
    case "taxi-9C8882":
      return pathTaxi9C8882();
    case "train-G19":
      return pathTrainG19();
  }
}

export function samplePath(path: PathKey[], u: number): { pos: Vec3; heading: number; label: string } {
  const t = Math.max(0, Math.min(1, u));
  if (path.length === 0) return { pos: { x: 0, y: 2, z: 0 }, heading: 0, label: "" };
  if (t <= 0) return { pos: { ...path[0].pos }, heading: path[0].heading, label: path[0].label ?? "" };
  if (t >= 1) {
    const last = path[path.length - 1];
    return { pos: { ...last.pos }, heading: last.heading, label: last.label ?? "" };
  }
  let i = 0;
  while (i < path.length - 1 && path[i + 1].t < t) i++;
  const a = path[i];
  const b = path[i + 1];
  const span = Math.max(1e-6, b.t - a.t);
  const k = (t - a.t) / span;
  const ease = k * k * (3 - 2 * k);
  return {
    pos: {
      x: a.pos.x + (b.pos.x - a.pos.x) * ease,
      y: a.pos.y + (b.pos.y - a.pos.y) * ease,
      z: a.pos.z + (b.pos.z - a.pos.z) * ease,
    },
    heading: a.heading + shortestAngle(a.heading, b.heading) * ease,
    label: (ease < 0.5 ? a.label : b.label) ?? "",
  };
}

function shortestAngle(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function buildPlanes(opts: {
  arrivals: BoardFlight[];
  departures: BoardFlight[];
  follow: FollowPick[];
  capturedAt: string;
}): Plane[] {
  const { arrivals, departures, follow, capturedAt } = opts;
  const followNums = new Set(follow.map((f) => f.flightNumber));
  const planes: Plane[] = [];
  const used = new Set<string>();
  const stageIndex = new Map<string, number>();

  const nextIndex = (stage: Stage, terminal: Terminal) => {
    const key = `${stage}/${terminal}`;
    const i = stageIndex.get(key) ?? 0;
    stageIndex.set(key, i + 1);
    return i;
  };

  const CAP: Record<Stage, number> = {
    进近: 2,
    着陆滑跑: 1,
    脱离: 1,
    滑行: 1,
    靠桥: 3,
    停场: 2,
    推出: 1,
    起飞: 1,
  };

  const countAt = (stage: Stage, terminal: Terminal) =>
    planes.filter((p) => p.stage === stage && p.terminal === terminal).length;

  const performanceFor = (fn: string): PerformanceId | undefined => {
    if (fn === "MU2160") return "takeoff-MU2160";
    if (fn === "MU5142") return "landing-MU5142";
    if (fn === "9C8882") return "taxi-9C8882";
    return undefined;
  };

  const pushFromBoard = (f: BoardFlight, kind: FlightKind) => {
    if (used.has(f.flightNumber)) return;
    const terminal = normalizeTerminal(kind === "arrival" ? f.arrTerminal : f.depTerminal);
    const stage = inferStage(
      kind,
      f.flightStatus,
      capturedAt,
      kind === "arrival" ? f.arrActHour : f.depActHour,
    );
    if (!stage) return;
    if (!followNums.has(f.flightNumber) && countAt(stage, terminal) >= CAP[stage]) return;
    used.add(f.flightNumber);
    const pos = placePlane(terminal, stage, nextIndex(stage, terminal));
    planes.push({
      id: `${kind}-${f.flightNumber}`,
      flightNumber: f.flightNumber,
      kind,
      terminal,
      stage,
      from: f.departure,
      to: f.arrival,
      status: f.flightStatus,
      followable: followNums.has(f.flightNumber),
      ...pos,
      color: FOLLOW_COLORS[f.flightNumber] || (terminal === "T1" ? "#7ec8ff" : "#5ef2c4"),
      performance: performanceFor(f.flightNumber),
    });
  };

  for (const fp of follow) {
    const kind: FlightKind = fp.kind === "departure" ? "departure" : "arrival";
    const board =
      kind === "arrival"
        ? arrivals.find((a) => a.flightNumber === fp.flightNumber)
        : departures.find((d) => d.flightNumber === fp.flightNumber);
    const terminal = normalizeTerminal(
      fp.terminal || (kind === "arrival" ? fp.arrTerminal : fp.depTerminal),
    );
    const status = board?.flightStatus || fp.status;
    let stage =
      inferStage(
        kind,
        status,
        capturedAt,
        kind === "arrival" ? board?.arrActHour : board?.depActHour,
      ) || (kind === "arrival" ? "靠桥" : "推出");

    // Featured performances get a clear starting posture
    if (fp.flightNumber === "MU2160") stage = "推出";
    if (fp.flightNumber === "MU5142") stage = "进近";
    if (fp.flightNumber === "9C8882") stage = "靠桥";

    used.add(fp.flightNumber);
    const pos = placePlane(terminal, stage, nextIndex(stage, terminal));
    // Prefer path start for featured craft
    const perf = performanceFor(fp.flightNumber);
    const start = perf ? samplePath(performancePath(perf), 0) : null;
    planes.push({
      id: `follow-${fp.flightNumber}`,
      flightNumber: fp.flightNumber,
      kind,
      terminal,
      stage,
      from: board?.departure || fp.from,
      to: board?.arrival || fp.to,
      status,
      followable: true,
      x: start?.pos.x ?? pos.x,
      y: start?.pos.y ?? pos.y,
      z: start?.pos.z ?? pos.z,
      heading: start?.heading ?? pos.heading,
      color: FOLLOW_COLORS[fp.flightNumber] || (terminal === "T1" ? "#7ec8ff" : "#5ef2c4"),
      performance: perf,
    });
  }

  for (const f of arrivals) {
    if (/到达|起飞/.test(f.flightStatus || "")) pushFromBoard(f, "arrival");
  }
  for (const f of departures) {
    if (/登机|延误|起飞/.test(f.flightStatus || "")) pushFromBoard(f, "departure");
  }

  const followable = planes.filter((p) => p.followable);
  const ambient = planes.filter((p) => !p.followable).slice(0, 8);
  return [...followable, ...ambient];
}

export const PERFORMANCE_META: Record<
  PerformanceId,
  { title: string; kicker: string; subject: string; durationMs: number }
> = {
  "takeoff-MU2160": {
    title: "MU2160 起飞",
    kicker: "T2 出发 · 西安",
    subject: "MU2160",
    durationMs: 18000,
  },
  "landing-MU5142": {
    title: "MU5142 降落",
    kicker: "T2 到达 · 天津",
    subject: "MU5142",
    durationMs: 18000,
  },
  "taxi-9C8882": {
    title: "9C8882 滑行",
    kicker: "T1 到达 · 往交通中心",
    subject: "9C8882",
    durationMs: 16000,
  },
  "train-G19": {
    title: "G19 进站",
    kicker: "虹桥火车站 · 模拟",
    subject: "G19",
    durationMs: 14000,
  },
};
