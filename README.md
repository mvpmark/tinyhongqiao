# 微缩虹桥 · Tiny Hongqiao

上海虹桥国际机场（ZSSS）的 3D 微缩模拟，灵感来自 [tinysfo.com](https://tinysfo.com/)。

在线体验：https://tinyhongqiao.vercel.app

- **场面布局**：跑道、滑行道、机位、航站楼取自 OpenStreetMap，局部简化
- **航班**：用 `snapshots/` 中飞常准（VariFlight）快照数据驱动约 200 个进离港航班；北向运行，36R 着陆、36L 起飞
- **飞机**：A320 系列、737、787、A330、A350 等机型均为程序化建模，含起落架、襟翼、发动机及夜间航行灯、频闪灯、着陆灯
- **涂装**：程序化绘制各航司涂装，`public/liveries/` 中的东航涂装用于指定航班
- **交互**：拖动或缩放视角，点击飞机查看详情并跟随；支持 1–60× 倍速、时间轴拖动、昼夜切换，以及自动巡游模式（快捷键 `H` 回到全景，`Esc` 取消选择）

## 开发

```bash
npm install
npm run build        # 生成 dist/
npx serve dist       # 或任意静态服务器
```

`build.mjs` 会从 `snapshots/` 生成 `src/data/flights.gen.json`，再用 esbuild 打包 `src/main.js`。
`osm/extract.py` 将 Overpass 导出的 `.osm` 文件转换为 `src/data/osm.json`；原始 `.osm` 文件未入库。

## 代码结构

| 文件 | 说明 |
|---|---|
| `src/world.js` | 场面、航站楼、廊桥、灯光 |
| `src/aircraft.js` | 程序化飞机模型 |
| `src/livery.js` | 涂装贴图 |
| `src/graph.js` | 滑行路网与寻路 |
| `src/sim.js` | 时刻表驱动的确定性模拟：进近、着陆、滑行、推出、起飞 |
| `src/main.js` | 渲染、相机、HUD、标签、交互 |

## 数据与致谢

- 航班数据：飞常准 VariFlight（快照，仅作演示）
- 地图数据 © [OpenStreetMap](https://www.openstreetmap.org/copyright) 贡献者（ODbL）
- 除有明确数据的航班外，机型与涂装均为示意
