---
feature: fix-manual-devtools-stale-runtime-endpoints
created: 2026-05-19
status: passed
---

## 评审范围

- `wechat-host/wechat-godot-adapter.js`
- `tests/validate-wechat-minigame-package.cjs`
- `tests/run-wechat-devtools-runtime-log.cjs`
- `README.md`
- `SKILL.md`
- `docs/project/module-map.md`

## Findings

- [x] P1 resolved：手动打开 DevTools 时看到的 `127.0.0.1:<port>/runtime-log` 与远程 `.pck` 连接失败，是 runtime smoke 临时测试 server 关闭后残留测试态包导致。脚本已在收尾阶段恢复 standalone 包，报告记录 `postRunPackage.restored=true`。
- [x] P1 resolved：`console.warn` 多参数日志触发 `visited.has is not a function`，根因是 `Array.map(normalizeRuntimeLogArg)` 把 index/array 传入归一化函数。已改为显式单参数包装，并新增 sandbox 回归。
- [x] P2 resolved：`App.enableLog` 在 DevTools 启动状态不稳定时可能超时。该能力只是 automator console 旁路日志，已降级为 best-effort，不再阻塞 HTTP runtime log 主链路。

## Decision

- [x] 可以归档。当前包已恢复为手动可打开的 standalone 状态，runtime smoke 与常规回归均通过。
