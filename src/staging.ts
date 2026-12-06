/** Stage & place aircraft from board status + terminal. Positions are inferred, not live ADS-B. */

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
  /** Local world coords (pre-rotation). */
  x: number;
  y: number;
  heading: number;
  color: string;
};

/** Layout in local units: T1 east, T2 west, dual N–S runways between, hub further west. */
export const LAYOUT = {
  runwayWestX: -22,
  runwayEastX: 22,
  runwayHalfLen: 210,
  t1: { x: 118, y: 0, w: 78, h: 150 },
  t2: { x: -118, y: 0, w: 86, h: 170 },
  hub: { x: -198, y: 8, w: 52, h: 78 },
  railway: { x: -248, y: 0, w: 14, h: 130 },
} as const;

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

/** Infer sand-table stage from board status. Never claim live ADS-B. */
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
    // Still at origin — skip sand-table clutter
    return null;
  }

  // departure from SHA
  if (/起飞/.test(s) && !/登机/.test(s)) return "起飞";
  if (/登机结束/.test(s)) return "推出";
  if (/催促登机|正在登机|延误/.test(s)) return "靠桥";
  if (/计划/.test(s)) return "停场";
  return null;
}

function placePlane(
  _flightNumber: string,
  terminal: Terminal,
  stage: Stage,
  _kind: FlightKind,
  index: number,
): { x: number; y: number; heading: number } {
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
        x: runwayX + side * (16 + index * 4),
        y: -LAYOUT.runwayHalfLen - 52 - index * 58,
        heading: Math.PI / 2,
      };
    }
    case "着陆滑跑":
      return {
        x: runwayX + (t1 ? 3 : -3),
        y: -LAYOUT.runwayHalfLen + 24 + index * 44,
        heading: Math.PI / 2,
      };
    case "脱离":
      return {
        x: (runwayX * 0.65 + apronX * 0.35) + (t1 ? 14 : -14) * index,
        y: -50 + index * 30,
        heading: t1 ? 0.3 : Math.PI - 0.3,
      };
    case "滑行":
      return {
        x: (runwayX * 0.4 + apronX * 0.6) + (t1 ? -10 : 10) * col,
        y: -20 + index * 28,
        heading: t1 ? 0.15 : Math.PI - 0.15,
      };
    case "靠桥":
      return {
        x: apronX + (t1 ? -10 - col * 16 : 10 + col * 16),
        y: -term.h * 0.38 + row * 26,
        heading: t1 ? Math.PI : 0,
      };
    case "停场":
      return {
        x: apronX + (t1 ? 16 + col * 14 : -16 - col * 14),
        y: -term.h * 0.3 + row * 24,
        heading: t1 ? Math.PI * 0.85 : 0.2,
      };
    case "推出":
      return {
        x: apronX + (t1 ? -22 : 22) + col * 8,
        y: 40 + index * 28,
        heading: t1 ? Math.PI + 0.4 : -0.4,
      };
    case "起飞":
      return {
        x: runwayX + (t1 ? 3 : -3),
        y: 36 + index * 48,
        heading: Math.PI / 2,
      };
    default:
      return { x: apronX, y: index * 20, heading: 0 };
  }
}

const FOLLOW_COLORS: Record<string, string> = {
  "9C8882": "#ffd36a",
  MU5142: "#7ec8e8",
  MU2160: "#b8a6ff",
};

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

  // Per-terminal caps so the table reads as a layout, not a pile.
  const CAP: Record<Stage, number> = {
    进近: 3,
    着陆滑跑: 1,
    脱离: 2,
    滑行: 2,
    靠桥: 5,
    停场: 3,
    推出: 2,
    起飞: 2,
  };

  const countAt = (stage: Stage, terminal: Terminal) =>
    planes.filter((p) => p.stage === stage && p.terminal === terminal).length;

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
    const pos = placePlane(f.flightNumber, terminal, stage, kind, nextIndex(stage, terminal));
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
    });
  };

  // Prefer follow picks first so they get clean slots
  for (const fp of follow) {
    const kind: FlightKind = fp.kind === "departure" ? "departure" : "arrival";
    const board =
      kind === "arrival"
        ? arrivals.find((a) => a.flightNumber === fp.flightNumber)
        : departures.find((d) => d.flightNumber === fp.flightNumber);
    const terminal = normalizeTerminal(fp.terminal || (kind === "arrival" ? fp.arrTerminal : fp.depTerminal));
    const status = board?.flightStatus || fp.status;
    const stage =
      inferStage(
        kind,
        status,
        capturedAt,
        kind === "arrival" ? board?.arrActHour : board?.depActHour,
      ) || (kind === "arrival" ? "靠桥" : "推出");
    used.add(fp.flightNumber);
    const pos = placePlane(fp.flightNumber, terminal, stage, kind, nextIndex(stage, terminal));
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
      ...pos,
      color: FOLLOW_COLORS[fp.flightNumber] || (terminal === "T1" ? "#7ec8ff" : "#5ef2c4"),
    });
  }

  // Active arrivals: arrived + inbound
  for (const f of arrivals) {
    if (/到达|起飞/.test(f.flightStatus || "")) pushFromBoard(f, "arrival");
  }
  // Active departures: boarding / push
  for (const f of departures) {
    if (/登机|延误|起飞/.test(f.flightStatus || "")) pushFromBoard(f, "departure");
  }

  const followable = planes.filter((p) => p.followable);
  const ambient = planes.filter((p) => !p.followable).slice(0, 16);
  return [...followable, ...ambient];
}

export function stageLabel(stage: Stage): string {
  return stage;
}
