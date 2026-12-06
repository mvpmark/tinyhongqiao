# Tiny Hongqiao

微缩上海虹桥机场。打开就是傍晚的虹桥，到发大屏来自[飞常准](https://cmcp.variflight.com/)快照，可以跟着一班飞机从进近落到廊桥。

致敬 [Tiny SFO](https://tinysfo.com/)，但抓住虹桥自己的特点：空铁一体，T1 在东、T2 在西，西侧再接交通中心与火车站。飞机位置按航班动态推算，不称为实时 ADS-B。

## 当前进度

已入库第一批晚高峰快照（2026-12-06 16:53, Asia/Shanghai）：

- 虹桥进出港大屏、天气、运行概览
- 「跟一班」样本：春秋 9C8882 深圳→虹桥 T1（到达），东航 MU5142 天津→虹桥 T2（到达），东航 MU2160 虹桥 T2→西安（登机结束），含轨迹

本地预览会读取这些快照；线上不按访客轮询飞常准接口。免费档额度留给把快照做厚，并留一点以后刷新。

## 本地运行

```bash
npm install
npm run dev
```

## 航班数据

密钥只放服务端环境变量或本机 `VARIFLIGHT_MCP_KEY` / `VARIFLIGHT_MCP_KEY_FILE`，不要写入仓库或前端。

补快照（会消耗飞常准积分，请少用）：

```bash
export VARIFLIGHT_MCP_KEY=your-key
python3 scripts/fetch_snapshot.py
```

脚本只调用大屏、天气、运行概览、航班动态和航迹，不打票价、行程或火车类接口。

## 说明

数据来自飞常准，使用时请遵守其条款。首版沙盘是能认出来的简化示意，后续再加深站场精度。
