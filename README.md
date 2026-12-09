# 微缩虹桥 · Tiny Hongqiao

[English README](README.en.md) · [体验网站](https://tinyhongqiao.vercel.app/) · [飞机番茄钟](https://tinyhongqiao.vercel.app/focus/)

首页和专注页会按浏览器语言自动切换，也可以手动切换并保存选择。

上海虹桥枢纽（虹桥国际机场 ZSSS + 虹桥高铁站）的 3D 微缩模拟，灵感来自 [tinysfo.com](https://tinysfo.com/)。飞机和列车都按真实时刻表在沙盘里起降、进出站。

在线体验：https://tinyhongqiao.vercel.app

## 功能

- **机场**：跑道、滑行道、机位、航站楼取自 OpenStreetMap，局部简化。用 `snapshots/` 中飞常准（VariFlight）快照驱动约 200 个进离港航班；北向运行，36R 着陆、36L 起飞。
- **飞机**：A320 系列、737、787、A330、A350 等机型均为程序化建模，含起落架、襟翼、发动机及夜间航行灯、频闪灯、着陆灯；各航司涂装程序化绘制，`public/liveries/` 中的东航涂装用于指定航班。
- **高铁站**：按 OSM 中的真实线路还原虹桥站 30 股道、16 座站台，以及雨棚、候车大厅。站台边缘按股道中心线重新裁切，列车紧贴站台停靠。
- **列车**：约 200 趟虹桥始发、终到或通过的动车组，按 12306 时刻表经京沪高铁、沪宁城际、沪杭高铁、沪苏湖高铁的真实线形进站、停靠、出站。8 种车型：CR400AF、CR400BF（含智能型 -Z）、CR300AF、CRH380A、CRH380B、CRH2A，8 辆或 16 辆编组，带涂装贴图、受电弓、转向架和夜间车灯。
- **交互**：拖动或缩放视角；点击飞机或列车查看详情并跟随；1–60× 倍速、时间轴、昼夜切换、「机场 / 高铁站」视角切换，以及自动巡游（飞机与列车轮流出镜）。快捷键：`H` 回到机场全景，`T` 飞到高铁站，`Esc` 取消选择。

## 开发

```bash
npm install
npm run build        # 生成 dist/
npx serve dist       # 或任意静态服务器
node tools/e2e.mjs   # 快捷键、点选列车、巡游模式的端到端检查（需先在 :8765 起一个 dist 静态服务）
```

`build.mjs` 会从 `snapshots/` 生成 `src/data/flights.gen.json` 和 `src/data/trains.gen.json`，再用 esbuild 打包 `src/main.js`。
`osm/extract.py` 将 Overpass 导出的 `.osm` 文件转换为 `src/data/osm.json`；原始 `.osm` 文件未入库。

### 更新列车时刻

```bash
npm i --no-save 12306-mcp @modelcontextprotocol/sdk
node tools/fetch12306.mjs 2026-12-13     # 通过 12306 MCP 抓取虹桥站当日到发车次及经停时刻
node tools/plan-test.mjs                 # 检查股道分配与列车是否重叠
```

结果写入 `snapshots/12306-<日期>/trains.json`（中间缓存 `cache.json` 不入库）。12306 只能查询未来日期，因此用与飞常准快照同为周日的 2026-12-13 时刻表，对应仿真时段 16:20–21:10。

## 代码结构

| 文件 | 说明 |
|---|---|
| `src/world.js` | 场面、航站楼、廊桥、灯光 |
| `src/aircraft.js` | 程序化飞机模型 |
| `src/livery.js` | 涂装贴图 |
| `src/graph.js` | 滑行路网与寻路 |
| `src/sim.js` | 时刻表驱动的确定性模拟：进近、着陆、滑行、推出、起飞 |
| `src/rails.js` | 由 OSM 铁路线构建拆分路网、带转向限制的寻路、站台股道与折线工具 |
| `src/trainplan.js` | 列车推演：12306 时刻 → 股道分配、进出站路径、速度曲线、冲突回避 |
| `src/trainmodel.js` | 动车组程序化模型与涂装、实例化渲染 |
| `src/station.js` | 站场：股道、站台、雨棚、立柱、灯具 |
| `src/main.js` | 渲染、相机、HUD、标签、交互 |

## 数据与致谢

- 航班数据：飞常准 VariFlight（快照，仅作演示）
- 列车数据：12306（经 [12306-mcp](https://mcpmarket.com/zh/server/12306-1)），周日时刻表
- 地图数据 © [OpenStreetMap](https://www.openstreetmap.org/copyright) 贡献者（ODbL）
- 12306 不提供股道、站台、车型和编组，这些均为按车次确定性推演的示意；为避免同股道冲突，个别车次的到发时刻在卡片中标注「推演调整」。除有明确数据的航班外，机型与涂装同样是示意。

### 虹桥专注航班

首页提供独立的 `/focus/`。开页随机分配三条精选的虹桥出港回放，写下一件小事后按「推出机位」直接开始 5 分钟。依次看到推出、滑行、跑道外等待和起飞。压缩等候时间，最后的对正、滑跑和离地按原推演速度播，离地时切入休息。可收起画面或结束后回看起飞。可保存一句下一步，下次直接带入。

构建沿用原 `Sim`、虹桥机场底图、滑行图和机模。精选航班保存其完整推出到离地的轨迹及部分近处机流；首页沙盘不变。数据为飞常准历史快照，运动及排队来自程序推演，不是实况。不支持 WebGL 时使用同一推演轨迹的俯视回放。旧版计时与航程卡保持兼容，任务只存于本机。页面挂起不保证到点提醒。运行 `npm run build && node --test tests/focus*.test.mjs`。
