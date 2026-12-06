#!/usr/bin/env python3
"""Pull a timestamped SHA snapshot from VariFlight MCP. Never prints the key."""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

TZ = timezone(timedelta(hours=8))
MCP_URL = "https://c-gw.variflight.com/chat_message/mcp/api"
ROOT = Path(__file__).resolve().parents[1]
SNAP_DIR = ROOT / "snapshots"

# Do not call fare, trip, or train tools.
ALLOWED = {
    "getAirportFlightBoard",
    "getAirportOperationOverview",
    "getAirportWeatherBriefing",
    "getAirportInfoByCode",
    "getFlightStatus",
    "getFlightTrackLine",
    "getFlightByPaintName",
    "getFlightByAircraftNumber",
}


def load_key() -> str:
    path = os.environ.get("VARIFLIGHT_MCP_KEY_FILE")
    if path and Path(path).exists():
        return Path(path).read_text().strip()
    key = os.environ.get("VARIFLIGHT_MCP_KEY", "").strip()
    if key:
        return key
    raise SystemExit("Missing VARIFLIGHT_MCP_KEY or VARIFLIGHT_MCP_KEY_FILE")


def now_iso() -> str:
    return datetime.now(TZ).isoformat(timespec="seconds")


def parse_mcp(body: bytes):
    text = body.decode("utf-8", "replace")
    if "data:" in text:
        chunks = [line[5:].strip() for line in text.splitlines() if line.startswith("data:")]
        raw = "\n".join(chunks)
        return json.loads(raw) if raw else {"_raw": text[:4000]}
    try:
        return json.loads(text)
    except Exception:
        return {"_raw": text[:4000]}


def extract_payload(parsed: dict):
    if not isinstance(parsed, dict):
        return parsed
    if "error" in parsed:
        return parsed
    content = (parsed.get("result") or {}).get("content") or []
    texts = [c.get("text") or "" for c in content if isinstance(c, dict)]
    for t in texts:
        if "结果数据（JSON）：" in t:
            t = t.split("结果数据（JSON）：", 1)[1].strip()
        t = t.strip()
        if t.startswith("{") or t.startswith("["):
            try:
                return json.loads(t)
            except Exception:
                continue
    if texts:
        return {"texts": texts}
    return parsed.get("result", parsed)


class McpClient:
    def __init__(self, key: str):
        self.key = key
        self.session = None
        self.call_count = 0

    def post(self, payload: dict):
        import time
        data = json.dumps(payload).encode()
        headers = {
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if self.session:
            headers["mcp-session-id"] = self.session
        last_err = None
        for attempt in range(3):
            req = urllib.request.Request(MCP_URL, data=data, headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=45) as r:
                    if not self.session:
                        self.session = r.headers.get("Mcp-Session-Id") or r.headers.get("mcp-session-id")
                    return r.status, parse_mcp(r.read())
            except urllib.error.HTTPError as e:
                return e.code, parse_mcp(e.read())
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                last_err = e
                time.sleep(1.5 * (attempt + 1))
                continue
        raise last_err

    def initialize(self):
        status, parsed = self.post(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "capabilities": {},
                    "clientInfo": {"name": "tinyhongqiao-snapshot", "version": "0.1"},
                },
            }
        )
        if status >= 400 or (isinstance(parsed, dict) and parsed.get("error")):
            raise SystemExit(f"initialize failed: status={status} error={parsed.get('error') if isinstance(parsed, dict) else 'yes'}")
        self.post({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def tools_list(self) -> dict:
        self.call_count += 1
        _, parsed = self.post({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        tools = ((parsed.get("result") or {}).get("tools") or []) if isinstance(parsed, dict) else []
        schemas = {}
        for t in tools:
            name = t.get("name")
            if name:
                schemas[name] = {
                    "description": (t.get("description") or "")[:500],
                    "inputSchema": t.get("inputSchema") or t.get("input_schema") or {},
                }
        return schemas

    def call(self, name: str, arguments: dict):
        if name not in ALLOWED:
            raise SystemExit(f"refusing to call {name}")
        self.call_count += 1
        status, parsed = self.post(
            {
                "jsonrpc": "2.0",
                "id": 10 + self.call_count,
                "method": "tools/call",
                "params": {"name": name, "arguments": arguments},
            }
        )
        if isinstance(parsed, dict) and parsed.get("error"):
            return {"ok": False, "status": status, "error": parsed["error"], "tool": name, "arguments": arguments}
        return {
            "ok": True,
            "status": status,
            "tool": name,
            "arguments": arguments,
            "data": extract_payload(parsed),
        }


def pick_field(item: dict, *keys, default=""):
    for k in keys:
        if item.get(k) not in (None, ""):
            return item[k]
    return default


def board_items(payload) -> list:
    if isinstance(payload, dict):
        if isinstance(payload.get("items"), list):
            return payload["items"]
        if isinstance(payload.get("data"), dict) and isinstance(payload["data"].get("items"), list):
            return payload["data"]["items"]
        if isinstance(payload.get("data"), list):
            return payload["data"]
    if isinstance(payload, list):
        return payload
    return []


def rank_arrival(item: dict) -> tuple:
    status = pick_field(item, "flightStatus")
    prefer = ["到达", "降落", "在着陆", "正在降落", "落地", "起飞", "登机结束", "正在登机", "催促登机", "计划"]
    try:
        idx = next(i for i, s in enumerate(prefer) if s in status)
    except StopIteration:
        idx = 99
    return (idx, pick_field(item, "arrEstHour", "arrPlanHour", "arrActHour"))


def rank_departure(item: dict) -> tuple:
    status = pick_field(item, "flightStatus")
    prefer = ["起飞", "推出", "滑行", "登机结束", "正在登机", "催促登机", "延误预警", "计划"]
    try:
        idx = next(i for i, s in enumerate(prefer) if s in status)
    except StopIteration:
        idx = 99
    return (idx, pick_field(item, "depEstHour", "depPlanHour", "depActHour"))


def pick_follow(dep_items: list, arr_items: list) -> list:
    def term(item, side):
        if side == "arr":
            return pick_field(item, "arrTerminal")
        return pick_field(item, "depTerminal")

    arr_t1 = [i for i in arr_items if pick_field(i, "arrivalCode") == "SHA" and term(i, "arr") == "T1"]
    arr_t2 = [i for i in arr_items if pick_field(i, "arrivalCode") == "SHA" and term(i, "arr") == "T2"]
    deps = [i for i in dep_items if pick_field(i, "departureCode") == "SHA"]
    arr_t1.sort(key=rank_arrival)
    arr_t2.sort(key=rank_arrival)
    deps.sort(key=rank_departure)

    chosen = []
    seen = set()

    def add(kind, terminal, item):
        if not item:
            return
        fn = pick_field(item, "flightNumber")
        if not fn or fn in seen:
            return
        seen.add(fn)
        chosen.append({"kind": kind, "terminal": terminal, "item": item})

    add("arrival", "T1", arr_t1[0] if arr_t1 else None)
    add("arrival", "T2", arr_t2[0] if arr_t2 else None)
    # Prefer a T2 departure, fallback to any SHA departure not already chosen.
    t2_deps = [i for i in deps if term(i, "dep") == "T2"]
    t1_deps = [i for i in deps if term(i, "dep") == "T1"]
    add("departure", "T2", t2_deps[0] if t2_deps else None)
    if not any(c["kind"] == "departure" for c in chosen):
        add("departure", "T1", t1_deps[0] if t1_deps else None)
    return chosen


def flight_date(item: dict) -> str:
    date = pick_field(item, "depDate", "arrDate", "flightDate")
    return date or datetime.now(TZ).strftime("%Y-%m-%d")


def flight_args(item: dict, schemas: dict, tool: str) -> dict:
    fn = pick_field(item, "flightNumber")
    date = flight_date(item)
    dep = pick_field(item, "departureCode")
    arr = pick_field(item, "arrivalCode")
    if tool == "getFlightTrackLine":
        # 轨迹类型 0=航班；不要用 1（火车）
        return {"flightStr": f"{fn}_{dep}_{arr}_{date}_0"}
    if tool == "getFlightStatus":
        args = {"date": date}
        if fn:
            args["fnum"] = fn
        if dep:
            args["dep"] = dep
        if arr:
            args["arr"] = arr
        return args
    props = ((schemas.get(tool) or {}).get("inputSchema") or {}).get("properties") or {}
    keys = set(props)
    mapping = {
        "flightNumber": fn,
        "flightNo": fn,
        "fnum": fn,
        "date": date,
        "dep": dep,
        "arr": arr,
    }
    return {k: v for k, v in mapping.items() if k in keys and v not in (None, "")}


def overview_args(schemas: dict) -> dict:
    return {"local": "SHA", "out": "2"}


def stamp_slug(iso: str) -> str:
    # 2026-12-06T16:52:40+08:00 -> 2026-12-06T1652-0800
    dt = datetime.fromisoformat(iso)
    return dt.strftime("%Y-%m-%dT%H%M") + dt.strftime("%z").replace("+", "-")


def write_json(path: Path, obj: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n")


def summarize_board(items: list, side: str) -> dict:
    key = "depTerminal" if side == "dep" else "arrTerminal"
    terms, statuses = {}, {}
    for i in items:
        t = pick_field(i, key) or "?"
        s = pick_field(i, "flightStatus") or "?"
        terms[t] = terms.get(t, 0) + 1
        statuses[s] = statuses.get(s, 0) + 1
    return {"count": len(items), "terminals": terms, "statuses": statuses}


def main():
    key = load_key()
    resume = os.environ.get("SNAPSHOT_BATCH")
    if resume:
        slug = resume
        batch_dir = SNAP_DIR / slug
        if not batch_dir.exists():
            raise SystemExit(f"batch not found: {slug}")
        existing_manifest = batch_dir / "manifest.json"
        weather_existing = batch_dir / "weather.json"
        if weather_existing.exists():
            try:
                captured_at = json.loads(weather_existing.read_text()).get("capturedAt") or now_iso()
            except Exception:
                captured_at = now_iso()
        else:
            captured_at = now_iso()
        print(f"resuming batch {slug}", flush=True)
    else:
        captured_at = now_iso()
        slug = stamp_slug(captured_at)
        batch_dir = SNAP_DIR / slug
        batch_dir.mkdir(parents=True, exist_ok=True)

    schema_path = SNAP_DIR / "mcp-tool-schemas.json"
    client = McpClient(key)
    client.initialize()
    if schema_path.exists():
        schemas = json.loads(schema_path.read_text())
        print("reusing saved tool schemas", flush=True)
    else:
        schemas = client.tools_list()
        write_json(schema_path, {k: v for k, v in schemas.items() if k in ALLOWED})

    results = {"capturedAt": captured_at, "airport": "SHA", "zone": "Asia/Shanghai", "calls": []}

    def load_existing(filename):
        path = batch_dir / filename
        if not path.exists():
            return None
        try:
            obj = json.loads(path.read_text())
        except Exception:
            return None
        if obj.get("ok") and obj.get("data") is not None:
            results["calls"].append({"tool": obj.get("tool"), "ok": True, "file": filename, "arguments": obj.get("arguments"), "reused": True})
            print(f"{obj.get('tool')}: reused {filename}", flush=True)
            return {"ok": True, "arguments": obj.get("arguments"), "data": obj.get("data")}
        return None

    def record(name, res, filename):
        wrapped = {
            "capturedAt": captured_at,
            "airport": "SHA",
            "source": "variflight-mcp",
            "tool": name,
            "ok": res.get("ok"),
            "arguments": res.get("arguments"),
            "data": res.get("data") if res.get("ok") else None,
            "error": res.get("error"),
        }
        write_json(batch_dir / filename, wrapped)
        results["calls"].append({"tool": name, "ok": res.get("ok"), "file": filename, "arguments": res.get("arguments")})
        print(f"{name}: {'ok' if res.get('ok') else 'FAIL'}", flush=True)
        return res

    weather = load_existing("weather.json") or record(
        "getAirportWeatherBriefing",
        client.call("getAirportWeatherBriefing", {"airportCode": "SHA"}),
        "weather.json",
    )

    overview = load_existing("overview.json") or record(
        "getAirportOperationOverview",
        client.call("getAirportOperationOverview", overview_args(schemas)),
        "overview.json",
    )

    dep = load_existing("board-departures.json") or record(
        "getAirportFlightBoard",
        client.call("getAirportFlightBoard", {"local": "SHA", "out": "0"}),
        "board-departures.json",
    )
    arr = load_existing("board-arrivals.json") or record(
        "getAirportFlightBoard",
        client.call("getAirportFlightBoard", {"local": "SHA", "out": "1"}),
        "board-arrivals.json",
    )

    dep_items = board_items((dep.get("data") if dep.get("ok") else None) or {})
    arr_items = board_items((arr.get("data") if arr.get("ok") else None) or {})
    results["departures"] = summarize_board(dep_items, "dep")
    results["arrivals"] = summarize_board(arr_items, "arr")

    follow = pick_follow(dep_items, arr_items)
    results["followPicks"] = []
    for i, pick in enumerate(follow, start=1):
        item = pick["item"]
        fn = pick_field(item, "flightNumber")
        brief = {
            "kind": pick["kind"],
            "terminal": pick["terminal"],
            "flightNumber": fn,
            "from": pick_field(item, "departure", "departureCode"),
            "to": pick_field(item, "arrival", "arrivalCode"),
            "status": pick_field(item, "flightStatus"),
            "depTerminal": pick_field(item, "depTerminal"),
            "arrTerminal": pick_field(item, "arrTerminal"),
        }
        status_name = f"follow-{i}-{fn}-status.json"
        track_name = f"follow-{i}-{fn}-track.json"
        status_res = load_existing(status_name) or record(
            "getFlightStatus",
            client.call("getFlightStatus", flight_args(item, schemas, "getFlightStatus")),
            status_name,
        )
        track_res = load_existing(track_name) or record(
            "getFlightTrackLine",
            client.call("getFlightTrackLine", flight_args(item, schemas, "getFlightTrackLine")),
            track_name,
        )
        # Special livery: only if status/track mentions a paint name.
        brief["statusOk"] = bool(status_res.get("ok"))
        brief["trackOk"] = bool(track_res.get("ok"))
        results["followPicks"].append(brief)
        print(f"follow {pick['kind']} {pick['terminal']} {fn} {brief['status']}", flush=True)

    results["mcpCalls"] = client.call_count
    write_json(batch_dir / "manifest.json", results)

    index_path = SNAP_DIR / "index.json"
    index = {"batches": []}
    if index_path.exists():
        try:
            index = json.loads(index_path.read_text())
        except Exception:
            index = {"batches": []}
    index.setdefault("batches", [])
    index["batches"] = [b for b in index["batches"] if b.get("id") != slug]
    index["batches"].append(
        {
            "id": slug,
            "capturedAt": captured_at,
            "path": f"snapshots/{slug}",
            "departures": results.get("departures"),
            "arrivals": results.get("arrivals"),
            "followPicks": results.get("followPicks"),
            "mcpCalls": client.call_count,
        }
    )
    index["latest"] = slug
    write_json(index_path, index)
    print(f"saved snapshots/{slug} calls={client.call_count}", flush=True)


if __name__ == "__main__":
    main()
