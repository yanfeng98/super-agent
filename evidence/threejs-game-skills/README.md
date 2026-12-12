# threejs-game-skills：本次分析的捕获

分析对象是 <https://github.com/majidmanzarpour/threejs-game-skills>，本目录保存分析时实际跑出来的证据，用于支撑 [`threejs-game-skills-analysis.zh.md`](../../threejs-game-skills-analysis.zh.md) 第 3.3 与第 4 节。

## 怎么产生的

在 `/tmp/scaffold-test`（用上游 `skills/threejs-gameplay-systems/scripts/create_threejs_game.py` 从空目录生成）里：

```sh
npm install
npm run build
npx vite preview --host 127.0.0.1 --port 5188
node scripts/inspect-threejs-canvas.mjs --url http://127.0.0.1:5188 --state active-play --seed 42
node scripts/inspect-threejs-canvas.mjs --manifest artifacts/evidence.json --url http://127.0.0.1:5188 --seed 42
python3 <upstream>/skills/threejs-game-director/scripts/check_evidence.py . --manifest artifacts/evidence.json
```

`manifest.json` 是那次 manifest 捕获的声明（`runId: pass-1`，一条 desktop/active-play）。

## 读这份证据要注意什么

- 本机只有 SwiftShader 软件适配器，报告里 `gpu.softwareRendered` 为 `true`，inspector 已把它标成 `fps-invalid`。**像素指标与预算行有效，任何 FPS / 帧时读数无效。**
- 这是**上游脚手架**的画面，不是本仓库的产物；它证明的是"上游自带的验证装置能端到端跑通"，不是"本仓库也能渲染"。
- 同一张图在 `threejs-game-skills-analysis.zh.md` 第 3.3 节被引用，用于说明像素指标与上游打分卡的 1 分档自洽（熵 1.52 / 主色 0.702）。
