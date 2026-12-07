// 通过 12306 MCP（12306-mcp，stdio）抓取「上海虹桥站」当日全部到发列车及经停时刻。
//
//   npm i --no-save 12306-mcp @modelcontextprotocol/sdk
//   node tools/fetch12306.mjs 2026-12-13
//
// 用到的 MCP 工具：get-station-code-by-names / get-tickets / get-train-route-stations
// 做法：以一批枢纽站做「种子」，双向查询 虹桥↔X，凡是以虹桥为起点或终点的车次都收进来；
// 只对「虹桥到/发时刻落在仿真时段附近」的车次取完整经停表。请求带节流，12306 限流时自动退避，
// 全部结果缓存到 cache.json，可随时中断、重跑续传。
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATE = process.argv[2] || '2026-12-13';
const ROUTES_ONLY = process.argv.includes('--routes-only');            // 跳过虹桥↔X 种子查询，直接补全经停表
const GAP = +(process.env.GAP_MS || 1100);                            // 相邻请求最小间隔
const OUT = path.join(ROOT, 'snapshots', `12306-${DATE}`);
const HUB = { name: '上海虹桥', code: 'AOH' };
fs.mkdirSync(OUT, { recursive: true });

const SEEDS = `昆山南 苏州北 苏州 苏州园区 无锡东 无锡 常州北 常州 丹阳北 丹阳 镇江南 镇江 南京南 南京 仙林 句容西 滁州 滁州北 定远 蚌埠南 宿州东 徐州东 枣庄 滕州东 曲阜东 泰安 济南西 德州东 沧州西 天津南 天津西 廊坊 北京南 北京西 北京朝阳 石家庄 保定东 淮安东 盐城 连云港 青岛北 济南 烟台 威海 潍坊北 淄博
合肥南 合肥 六安 肥东 巢湖东 武汉 汉口 武昌 孝感北 麻城北 黄冈东 宜昌东 襄阳东 恩施 重庆北 重庆西 成都东 成都南 遂宁 南充北 郑州东 洛阳龙门 西安北 兰州西 商丘 开封北 许昌东 漯河西 太原南
松江南 金山北 嘉善南 嘉兴南 海宁西 桐乡 杭州东 杭州西 杭州南 余杭 德清 练塘 南浔 湖州东 湖州 安吉 长兴 绍兴北 诸暨 义乌 金华 金华南 永康南 丽水 衢州 常山 江山 上饶 玉山南 鹰潭北
宁波 余姚北 慈溪 台州 温岭 乐清 温州南 温州 福鼎 宁德 福州 福州南 莆田 泉州 厦门北 厦门 漳州 龙岩 三明北 南平北 武夷山东 汕头 潮汕 惠州南 深圳北 深圳 广州南 东莞 韶关 清远
南昌西 南昌 九江 景德镇北 弋阳 长沙南 株洲西 衡阳东 郴州西 岳阳东 益阳 怀化南 贵阳北 凯里南 昆明南 曲靖北 桂林北 南宁东 柳州 黄山北 池州 铜陵北 芜湖 马鞍山东 安庆西 宣城 宁国 淮安 宿迁`
  .split(/\s+/).filter(Boolean);

const env = { ...process.env };
for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'NODE_USE_ENV_PROXY']) delete env[k];
const transport = new StdioClientTransport({ command: 'node', args: [path.join(ROOT, 'node_modules/12306-mcp/build/index.js')], env, stderr: 'pipe' });
const client = new Client({ name: 'tiny-hongqiao', version: '1.0' });
await client.connect(transport);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const W0 = 14 * 60 + 30, W1 = 22 * 60 + 45;           // 仿真时段 16:20–21:10 前后各留余量
const hm = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

// ---- 缓存 ----
const CACHE = path.join(OUT, 'cache.json');
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : { codes: {}, tickets: {}, routes: {} };
const save = () => fs.writeFileSync(CACHE, JSON.stringify(cache));
// 之前整理好的 trains.json 也当作缓存使用
const prev = path.join(OUT, 'trains.json');
if (fs.existsSync(prev)) for (const t of JSON.parse(fs.readFileSync(prev, 'utf8')).trains) cache.routes[t.code] ??= t.stops;

let lastCall = 0;
async function raw(name, args) {
  const wait = GAP - (Date.now() - lastCall); if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  try { const r = await client.callTool({ name, arguments: args }); return r.content?.[0]?.text ?? ''; }
  catch (e) { return 'Error: ' + e; }
}
// 12306 限流时会返回 “Cannot read properties…” / “未查询到对应车次”。用一个已知好的查询探测，等恢复再继续
let probeKind = 'tickets';
async function healthy() {
  if (probeKind === 'route') {
    const t = await raw('get-train-route-stations', { trainCode: 'G7592', departDate: DATE, format: 'json' });
    return t.startsWith('[') && t.length > 100;
  }
  const t = await raw('get-tickets', { date: DATE, fromStation: 'AOH', toStation: 'HGH', format: 'json' });
  return t.startsWith('[') && t.length > 100;
}
async function waitHealthy() {
  for (let i = 0; i < 90; i++) {
    await sleep(Math.min(20000 + i * 5000, 90000));            // 先等，再探测：探测本身也会占用限流额度
    if (await healthy()) return true;
    console.log(`  … 12306 限流中，${i + 1}/90 次探测失败`);
  }
  throw new Error('12306 长时间不可用');
}
async function call(name, args) {
  for (let i = 0; i < 4; i++) {
    const t = await raw(name, args);
    if (!/^Error|很抱歉|Cannot read/.test(t)) return { text: t };
    if (/很抱歉/.test(t) && name === 'get-train-route-stations' && await healthy()) return { err: t, notFound: true };
    await waitHealthy();
  }
  return { err: 'giving up' };
}

// ---- 1. 站名 → 电报码 ----
async function resolve(names) {
  const need = names.filter(n => !(n in cache.codes));
  for (let i = 0; i < need.length; i += 25) {
    const r = await call('get-station-code-by-names', { stationNames: need.slice(i, i + 25).join('|') });
    if (r.err) { console.log('resolve err', r.err); continue; }
    let o; try { o = JSON.parse(r.text); } catch { continue; }
    for (const n of need.slice(i, i + 25)) cache.codes[n] = o[n]?.station_code ?? null;
  }
  save();
}
console.log('seed stations', SEEDS.length);
await resolve(SEEDS);
console.log('unresolved:', SEEDS.filter(n => !cache.codes[n]).join(' '));

// ---- 2. 虹桥 ↔ X 双向查询 ----
let n = 0;
for (const name of ROUTES_ONLY ? [] : SEEDS) {
  const code = cache.codes[name]; if (!code || code === HUB.code) continue;
  for (const [from, to] of [[HUB.code, code], [code, HUB.code]]) {
    const key = from + '>' + to; if (cache.tickets[key]) continue;
    const r = await call('get-tickets', { date: DATE, fromStation: from, toStation: to, format: 'json' });
    if (r.err) { console.log('  ! tickets', key, r.err.slice(0, 60)); continue; }
    let rows; try { rows = JSON.parse(r.text); } catch { continue; }
    cache.tickets[key] = rows.filter(t => t.from_station_telecode === HUB.code || t.to_station_telecode === HUB.code)
      .map(t => ({ code: t.start_train_code, no: t.train_no, from: t.from_station_telecode, to: t.to_station_telecode, dep: t.start_time, arr: t.arrive_time, fl: t.dw_flag || [] }));
  }
  if (++n % 10 === 0) { save(); console.log(`  tickets ${n}/${SEEDS.length}`); }
}
save();

// ---- 3. 车次汇总 & 经停表 ----
const trains = new Map();
for (const rows of Object.values(cache.tickets)) for (const t of rows) {
  const k = t.no; if (!trains.has(k)) trains.set(k, { code: t.code, train_no: t.no, flags: [], q: {} });
  const o = trains.get(k);
  if (t.from === HUB.code) o.q.dep = t.dep;
  if (t.to === HUB.code) o.q.arr = t.arr;
  for (const f of t.fl) if (!o.flags.includes(f)) o.flags.push(f);
}
const inWin = t => { const m = hm(t.q.dep || t.q.arr); return m >= W0 && m <= W1; };
const want = [...new Set([...trains.values()].filter(inWin).map(t => t.code))];
console.log(`trains ${trains.size}, in window ${want.length}`);
let done = 0;
probeKind = 'route';
for (const c of want) {
  if (cache.routes[c]) continue;
  const r = await call('get-train-route-stations', { trainCode: c, departDate: DATE, format: 'json' });
  if (r.err) { cache.routes[c] = null; if (!r.notFound) console.log('  ! route', c, r.err); }
  else { try { cache.routes[c] = JSON.parse(r.text); } catch { cache.routes[c] = null; } }
  if (++done % 10 === 0) { save(); console.log(`  routes ${done}/${want.length}`); }
}
save();

// ---- 4. 整理输出 ----
const out = [];
let bad = 0;
for (const t of trains.values()) {
  if (!inWin(t)) continue;
  const st = cache.routes[t.code];
  if (!st || !st.length) { bad++; continue; }
  // 缓存里可能已是整理后的格式
  const stops = Array.isArray(st[0]) ? st : st.map(s => [s.station_name, s.arrive_time === '----' ? null : s.arrive_time, s.start_time, /次日/.test(s.arrive_day_str || '') ? 1 : /第三日/.test(s.arrive_day_str || '') ? 2 : 0]);
  if (!stops.some(s => s[0] === HUB.name)) { bad++; continue; }
  out.push({ code: t.code, train_no: t.train_no, flags: t.flags, q: t.q, stops });
}
out.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
const doc = { source: `12306-mcp (get-tickets / get-train-route-stations), ${new Date().toISOString()}`, date: DATE, hub: HUB, window: ['14:30', '22:45'], count: out.length, trains: out };
fs.writeFileSync(path.join(OUT, 'trains.json'), JSON.stringify(doc));
console.log(`done: ${out.length} trains (dropped ${bad}) → ${path.relative(ROOT, OUT)}/trains.json`);
process.exit(0);
