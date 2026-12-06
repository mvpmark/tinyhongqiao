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

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function placePlane(
  flightNumber: string,
  terminal: Terminal,
  stage: Stage,
  _kind: FlightKind,
  slot: number,
): { x: number; y: number; heading: number } {
  const term = terminal === "T1" ? LAYOUT.t1 : LAYOUT.t2;
  const apronX = terminal === "T1" ? term.x - term.w * 0.55 : term.x + term.w * 0.55;
  const runwayX = terminal === "T1" ? LAYOUT.runwayEastX : LAYOUT.runwayWestX;
  const h = hash(flightNumber + stage);
  const jitterY = ((h % 17) - 8) * 7;
  const lane = (h % 5) - 2;

  switch (stage) {
    case "进近": {
      // North approach over eastern/western approach path
      const side = terminal === "T1" ? 1 : -1;
      return {
        x: runwayX + side * 8,
        y: -LAYOUT.runwayHalfLen - 40 - (slot % 4) * 28,
        heading: Math.PI / 2, // nose south
      };
    }
    case "着陆滑跑":
      return {
        x: runwayX + lane * 2,
        y: -80 + (slot % 5) * 28 + jitterY * 0.2,
        heading: Math.PI / 2,
      };
    case "脱离":
      return {
        x: (runwayX + apronX) * 0.55,
        y: -40 + (slot % 6) * 22 + jitterY * 0.15,
        heading: terminal === "T1" ? 0.3 : Math.PI - 0.3,
      };
    case "滑行":
      return {
        x: (runwayX + apronX) * 0.75,
        y: -20 + (slot % 7) * 20 + jitterY * 0.2,
        heading: terminal === "T1" ? 0.15 : Math.PI - 0.15,
      };
    case "靠桥":
      return {
        x: apronX + (terminal === "T1" ? -6 : 6) + lane * 3,
        y: -term.h * 0.32 + (slot % 8) * (term.h * 0.08) + jitterY * 0.1,
        heading: terminal === "T1" ? Math.PI : 0,
      };
    case "停场":
      return {
        x: apronX + (terminal === "T1" ? 14 : -14) + lane * 4,
        y: -term.h * 0.28 + (slot % 9) * (term.h * 0.07),
        heading: terminal === "T1" ? Math.PI * 0.85 : 0.2,
      };
    case "推出":
      return {
        x: apronX + (terminal === "T1" ? -18 : 18),
        y: -10 + (slot % 5) * 18,
        heading: terminal === "T1" ? Math.PI + 0.4 : -0.4,
      };
    case "起飞":
      return {
        x: runwayX + lane * 2,
        y: 40 + (slot % 4) * 30,
        heading: Math.PI / 2,
      };
    default:
      return { x: apronX, y: jitterY, heading: 0 };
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
  let slot = 0;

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
    // Keep sand-table light: skip most idle 计划 parked
    if (stage === "停场" && !followNums.has(f.flightNumber) && planes.filter((p) => p.stage === "停场").length >= 6) {
      return;
    }
    used.add(f.flightNumber);
    const pos = placePlane(f.flightNumber, terminal, stage, kind, slot++);
    planes.push({
      id: `${kind}-${f.flightNumber}`,
      flightNumber: f.flightNumber,
      kind,
      terminal,
      stage,
      from: f.departure,
      to: f.arrival,
      status: f.flightStatus,
      followable: followNums.has(f.flightNumber) || stage === "进近" || stage === "着陆滑跑" || stage === "靠桥" || stage === "推出",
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
    const pos = placePlane(fp.flightNumber, terminal, stage, kind, slot++);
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

  // Cap ambient planes for mobile perf; always keep followables
  const followable = planes.filter((p) => p.followable);
  const ambient = planes.filter((p) => !p.followable).slice(0, 18);
  return [...followable, ...ambient];
}

export function stageLabel(stage: Stage): string {
  return stage;
}
