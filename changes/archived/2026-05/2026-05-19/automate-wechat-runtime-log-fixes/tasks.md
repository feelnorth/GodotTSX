---
feature: automate-wechat-runtime-log-fixes
created: 2026-05-19
optional_steps:
  - code_review
---

## 上下文引用

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)

**模块技能：**
- [SKILL.md](../../../../../SKILL.md)

## 任务清单

- [x] 建立 `automate-wechat-runtime-log-fixes` active change，明确 DevTools 自动抓日志边界。
- [x] 修复微信小游戏 adapter 对只读 canvas/DOM-like 属性的写入策略。
- [x] 在生成的 `game.js` 中加入启动早期日志、异常捕获和运行时日志缓冲。
- [x] 将 DevTools runtime smoke 改为 `--auto-port`/`miniprogram-automator` 自动化通道。
- [x] 失败时输出可诊断报告，包括内存日志、HTTP 回传、automator console/exception、DevTools 本地日志片段。
- [x] 更新静态包验证，覆盖早期日志、只读 canvas 与 runtime log endpoint。
- [x] 追加微信 `WXWebAssembly` 桥接、Godot runtime wasm hook、远程 `.pck`/包内 `.wasm` 打包策略，并在报告中识别 Godot 4.6.2 Wasm EH 阻塞。
- [x] 新增 `npm run diagnose:wechat-wasm`，自动扫描导出 wasm 与本机 Godot Web 模板 zip 的 Wasm EH section，并沉淀自定义模板候选补丁。
- [x] 引入不含 Wasm EH 的 Godot Web export template 后重新导出，确认当前微信 runtime smoke 使用的 `index.wasm` 不含 exception section。
- [x] 在 DevTools runtime smoke 中增加连接后项目编译触发：自动重写 `project.config.json` 与 `game.js`，并在 0 日志等待时定时重触发，避免 DevTools `auto` 偶发不执行 `game.js`。
- [x] 更新 `README.md`、`docs/project/module-map.md`、`docs/project/overview.md`、`SKILL.md`。
- [x] 重新生成 `SKILL.index.json`。
- [x] 执行项目回归与 DevTools runtime smoke，并更新 `verification.md`。
- [x] 完成 code review 记录、`ospec verify` 与 archive check。
