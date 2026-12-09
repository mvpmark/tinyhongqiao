import fs from 'fs';
import path from 'path';
import * as esbuild from 'esbuild';
import { englishAirportPage } from './tools/localize-html.mjs';
import { browserLanguagePage } from './tools/browser-language.mjs';
import { writeFocusReplays } from './tools/focus-replays.mjs';
import { entriesFromFixture } from './src/trainplan.js';

const root = path.dirname(new URL(import.meta.url).pathname);
const out = path.join(root, 'dist');
const watch = process.argv.includes('--watch');

// ---- flight data from the latest VariFlight MCP snapshot ----
function readJSON(p) { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); }
function buildFlights() {
  const index = readJSON('snapshots/index.json');
  const batch = index.batches[index.batches.length - 1];
  const dir = batch.path.replace(/^\/?/, '');
  const j = f => { try { return readJSON(path.join(dir, f)); } catch { return null; } };
  const keepD = ['flightNumber','arrival','arrivalCode','flightStatus','delayData','depTerminal','depPlanHour','depEstHour','depActHour','airlineCode','flightDesc','aircraftNumber'];
  const keepA = ['flightNumber','departure','departureCode','flightStatus','delayData','arrTerminal','arrPlanHour','arrEstHour','arrActHour','airlineCode','flightDesc','aircraftNumber','depActHour'];
  const pick = (o, ks) => Object.fromEntries(ks.filter(k => o[k] !== undefined && o[k] !== '').map(k => [k, o[k]]));
  const dep = j('board-departures.json').data.items.map(x => pick(x, keepD));
  const arr = j('board-arrivals.json').data.items.map(x => pick(x, keepA));
  const details = (j('aircraft-details.json') || {}).items || {};
  const tracks = {};
  for (const f of fs.readdirSync(path.join(root, dir))) {
    const m = f.match(/^follow-\d+-(.+)-track\.json$/);
    if (!m) continue;
    const t = j(f); const c = t?.data?.items?.[0]?.coordinates;
    if (c) tracks[m[1]] = c.split(';').filter(Boolean).map(s => s.split(',').map(Number));
  }
  const w = j('weather.json')?.data?.item || {};
  const row = w.latestWeather?.rows?.[0] || {};
  const g = w.genericWeather || {};
  const weather = { metar: row.wob, type: row.wtype || g.desc, temp: row.wtemperature || g.temper, windDir: row.wwinddirection, wind: row.wwind, windUnit: row.wwindunit, visib: row.wvisib, high: g.high, low: g.low, pm25: g.pm25, quality: g.quality,
    taf: (w.airportReports?.reports || []).find(r => r.type === 'taf')?.origin };
  const ov = j('overview.json')?.data?.item || {};
  const overview = { status: ov.statusInfo, delay: ov.abnormalDelayChart && { delayNum: ov.abnormalDelayChart.delayNum, onTimeNum: ov.abnormalDelayChart.onTimeNum }, airlines: (ov.airlineTopChart?.data || []).slice(0, 6).map(a => ({ name: a.name, total: a.totalNum, act: a.actNum })) };
  let trains = [];
  for (const f of ['trains.json']) { const t = j(f); if (t?.items) trains = t.items; }
  try { const t2 = readJSON('snapshots/trains/hongqiao-arrivals-2026-12-06.json'); if (t2?.items) trains = trains.concat(t2.items.filter(x => !trains.some(y => y.number === x.number))); } catch {}
  return { capturedAt: batch.capturedAt, batchId: batch.id, dep, arr, details, tracks, weather, overview, trains };
}

// ---- Hongqiao HSR timetable from the 12306 MCP fixture, trimmed to the simulated window (the raw route cache stays out of the bundle) ----
function buildTrains() {
  const fix = readJSON('snapshots/12306-2026-12-13/trains.json');
  return { source: fix.source, date: fix.date, entries: entriesFromFixture(fix, 15.5 * 3600, 21.8 * 3600) };
}

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(root, 'src/data'), { recursive: true });
const flightData = buildFlights();
fs.writeFileSync(path.join(root, 'src/data/flights.gen.json'), JSON.stringify(flightData));
fs.writeFileSync(path.join(root, 'src/data/trains.gen.json'), JSON.stringify(buildTrains()));
copyDir(path.join(root, 'public'), out);
const replays = writeFocusReplays(flightData, readJSON('src/data/osm.json'), path.join(out,'focus','replays'));
console.log('Focus departures with simulated liftoff:', replays.length);
const airportPage = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
const airportEnglish = englishAirportPage(airportPage);
fs.writeFileSync(path.join(out, 'index.html'), browserLanguagePage(airportPage, airportEnglish));
fs.mkdirSync(path.join(out, 'en', 'focus'), { recursive: true });
fs.writeFileSync(path.join(out, 'en', 'index.html'), airportEnglish);

const focusChinese = path.join(out, 'focus', 'index.html');
const focusEnglish = path.join(out, 'focus', 'index.en.html');
const focusEn = fs.readFileSync(focusEnglish, 'utf8');
fs.writeFileSync(focusChinese, browserLanguagePage(fs.readFileSync(focusChinese, 'utf8'), focusEn));
fs.renameSync(focusEnglish, path.join(out, 'en', 'focus', 'index.html'));


const opts = {
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true, minify: !watch, format: 'esm', target: 'es2022',
  outfile: path.join(out, 'app.js'), loader: { '.json': 'json' }, logLevel: 'info',
};
if (watch) { const ctx = await esbuild.context(opts); await ctx.watch(); }
else await esbuild.build(opts);

const focusOpts = { ...opts, entryPoints:[path.join(root,'src/focus-scene.js')], outfile:path.join(out,'focus','scene.js') };
if (watch) { const ctx = await esbuild.context(focusOpts); await ctx.watch(); }
else await esbuild.build(focusOpts);
