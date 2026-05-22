---
feature: automate-wechat-runtime-log-fixes
created: 2026-05-19
status: passed
optional_steps:
  - code_review
passed_optional_steps:
  - code_review
---

## 自动验证

- [x] `node --check wechat-host/wechat-godot-adapter.js`
- [x] `node --check tools/package-wechat-minigame/package-wechat-minigame.cjs`
- [x] `node --check tests/run-wechat-devtools-runtime-log.cjs`
- [x] `node --check tests/validate-wechat-minigame-package.cjs`
- [x] `npm run test:wechat-minigame-package`
- [x] `npm run diagnose:wechat-wasm -- --strict`
- [x] `npm run check`
- [x] `npm test`
- [x] `npm run test:wechat-devtools-runtime-log`
- [x] `npm run test:wechat-devtools-runtime-log` 复跑
- [x] 重新生成 `SKILL.index.json`
- [x] `ospec verify changes/active/automate-wechat-runtime-log-fixes`

## DevTools Runtime Smoke 结果

- 两次 runtime smoke 均通过，输出均为 `WeChat DevTools runtime log smoke passed: 15 log(s), no fatal runtime error.`
- 报告文件：`.generated-checks/wechat-devtools-runtime-log.json`
- 关键日志链路：`game-entry`、`webassembly-bridge-installed`、`adapter-installed`、`adapter-required`、`godot-webassembly-bridge-installed`、`godot-runtime-required`、`engine-created`、`webassembly-instantiate-path`、`godot-started`。
- DevTools 编译触发记录：`compileTriggers` 显示 `post-connect` 阶段已自动触发 `project.config.json` 与 `game.js`；DevTools 本地日志出现 `compile onFileChange` 与 `Compiling game.js suceess`。
- Wasm 检查：当前包内 `godot/index.wasm` 的 `hasExceptionSection` 为 `false`，runtime smoke 不再被 Wasm EH section 阻塞。
- 仍存在 warning 级信号：当前 DevTools 模拟器报告 WebGL2 不支持、`document.title` 跳过、`createObjectURL` fallback、请求 abort 被降级为 `wx.onUnhandledRejection.abort`；这些未触发 fatal。

## 项目联动检查

- [x] 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- [x] 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- [x] 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- [x] 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- [x] API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)
- [x] 模块技能已回看并更新。

## 需求验收

- [x] 模拟器日志不再依赖用户截图，可以由 CLI smoke 自动采集。
- [x] 只读 canvas/DOM-like 宿主属性不会导致 adapter 启动失败。
- [x] 失败报告足够定位下一轮模拟器报错。
- [x] DevTools `auto` 偶发不编译/不执行 `game.js` 时，脚本会自动触发项目文件变更并记录触发明细。
- [x] 当前本机 Godot 4.6.2 微信 runtime smoke 已能启动到 `godot-started` 且无 fatal runtime error。

## 结果

- [x] 可以归档。
