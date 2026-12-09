// Generate the English airport page from the same markup and styles as Chinese.
const english = [
  ['lang="zh-CN"', 'lang="en"'],
  ['<title>微缩虹桥 · Tiny Hongqiao</title>', '<title>Tiny Hongqiao · Airport & High-Speed Rail</title>'],
  ['上海虹桥机场与虹桥高铁站的 3D 微缩模型：按飞常准航班时刻模拟飞机进近、着陆、滑行与起飞，按 12306 列车时刻模拟动车组进站、停靠与出站。', 'Explore a miniature 3D Shanghai Hongqiao. Follow planes and high-speed trains in a simulation based on flight snapshots and rail timetables.'],
  ['<h1>微缩虹桥<span>TINY HONGQIAO</span></h1>', '<h1>Tiny Hongqiao</h1>'],
  ['href="/en/" lang="en" hreflang="en">English', 'href="/" lang="zh-CN" hreflang="zh-CN">中文'],
  ['href="/focus/"', 'href="/en/focus/"'],
  ['✈ 专注航班', '✈ Focus Flight'],
  ['上海虹桥机场 ZSSS · 虹桥高铁站 · 航班与列车时刻驱动的 3D 模拟', 'Shanghai Hongqiao Airport (ZSSS) & High-Speed Rail · Timetable simulation, not live'],
  ['北京时间', 'UTC+8'],
  ['>天气<', '>Weather<'], ['>跑道<','>Runways<'],
  ['北向运行 · 36R 着陆 / 36L 起飞','North flow · Arr 36R / Dep 36L'],
  ['>机场<','>Airport<'], ['>高铁站<','>Rail station<'], ['>今日<','>Snapshot<'],
  ['>自动<','>Auto<'],['>白天<','>Day<'],['>黄昏<','>Dusk<'],['>夜晚<','>Night<'],
  ['>巡游<','>Tour<'], ['>标签<','>Labels<'],
  ['航班数据：飞常准 VariFlight 快照 2026-12-06 16:53 · 列车时刻：12306 周日时刻表（2026-12-13）· 站台、车型、编组与机型涂装为程序化示意 · 地图数据 © OpenStreetMap 贡献者', 'VariFlight snapshot: Dec 6, 2026, 16:53 · 12306 timetable: Dec 13, 2026 · Aircraft and train movements are simulated · Map © OpenStreetMap contributors'],
  ['<b>微缩虹桥</b>','<b>Tiny Hongqiao</b>'],
  ['正在搭建机场与高铁站…','Building the airport and railway station…'],
  ['打开专注航班 ↗','Open Focus Flight ↗'],
  ['src="./app.js"','src="/app.js"'],
  ['aria-label="模拟时间"','aria-label="Simulation time"']
];
export function englishAirportPage(html) {
  for (const [original, translated] of english) {
    if (!html.includes(original)) throw new Error('Missing airport localization source: ' + original);
    html = html.replaceAll(original, translated);
  }
  return html;
}
