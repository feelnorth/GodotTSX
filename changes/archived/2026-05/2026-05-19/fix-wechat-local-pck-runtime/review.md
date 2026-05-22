---
feature: fix-wechat-local-pck-runtime
created: 2026-05-19
status: passed
---

## 评审范围

- `package.json`
- `tests/run-wechat-devtools-open.cjs`
- `tests/validate-wechat-minigame-package.cjs`
- `README.md`
- `SKILL.md`
- `tests/SKILL.md`
- `docs/project/module-map.md`
- `docs/project/architecture.md`
- `docs/project/wechat-js-bridge-plan.md`

## Findings

- [x] P1 resolved：`test:wechat-devtools-open` 之前会先跑本地 `.pck` 包结构验证，导致手动打开时落到 `wx.readFile(godot/index.pck)` 并被微信白名单拦截。现在 open smoke 先跑 `test:wechat-remote-assets`，留下 remote `.pck` 包。
- [x] P1 resolved：open smoke 没有断言 `.pck` 必须 remote。现在脚本会拒绝本地 `.pck` 包，断言包内没有 `godot/index.pck`，并确认 `game.js` 包含远程 URL。
- [x] P2 resolved：包验证没有检查 `game.js` 的 remote asset map 是否真的写入 manifest 中的 remote URL。现在 remote 模式会逐项校验 `__jsbradgeRemoteGodotAssets`。
- [x] P2 resolved：文档中“standalone 包可手动打开”的表述容易误导。已改为本地 `.pck` 包只用于结构回归，DevTools runtime/manual 验收必须用 remote `.pck`。

## Decision

- [x] 可以进入归档流程。当前手动验收包已经恢复为真实 AppID + remote `.pck` 状态。
