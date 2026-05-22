---
name: automate-wechat-runtime-log-fixes
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - wechat-host
  - tools/package-wechat-minigame
  - tests
  - docs
flags:
  - multi_file_change
  - integration_change
---

## 背景

微信开发者工具模拟器里已经暴露出多处运行时兼容问题，例如 `navigator` 只读、`canvas.clientWidth/clientHeight` 只读。之前只能等用户打开 DevTools 后截图反馈，迭代效率太低，也容易漏掉模拟器启动早期的异常。

本 change 要把“CLI 打开 DevTools 后自动抓运行时日志”做成项目内可复用能力，并同步修复当前只读 canvas 属性错误。

## 项目上下文

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)

**关联模块技能：**
- [SKILL.md](../../../../../SKILL.md)

**关联实现：**
- `wechat-host/wechat-godot-adapter.js`
- `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- `tests/run-wechat-devtools-runtime-log.cjs`
- `tests/validate-wechat-minigame-package.cjs`

## 目标

- DevTools 自动化脚本能打开微信小游戏工程、启用 automator 通道，并自动收集 console、exception、内存缓冲与本地回传日志。
- 运行时日志在启动早期就可记录，即使 adapter 或 Godot runtime 抛错，也能在 `.generated-checks/wechat-devtools-runtime-log.json` 里看到诊断信息。
- 当前 `Cannot set property clientWidth ... only a getter` 这类只读宿主属性不再导致 adapter 崩溃。

## 范围

**涉及：**
- 微信小游戏 adapter 的只读属性安全写入与运行时日志缓冲。
- 微信小游戏打包入口的启动阶段日志与异常捕获。
- DevTools CLI/automator 自动化 smoke 测试。
- 静态包验证和项目文档同步。

**不涉及：**
- 真机扫码、上传审核、CDN 真实资源可达性、WebGL 性能、音频和输入完整商业验收。
- 重新设计 Godot API 绑定层或补齐全部 Puerts/uLua 等价能力。

## 验收标准

- [ ] `canvas.clientWidth/clientHeight` 只读宿主对象不会让 adapter 崩溃。
- [ ] `npm run test:wechat-minigame-package` 通过。
- [ ] 设置真实 AppID 与远程资源 URL 后，`npm run test:wechat-devtools-runtime-log` 能自动打开 DevTools、收集运行时日志并生成报告。
- [ ] 运行时报告在失败时也会保留日志、CLI 输出、最近 DevTools 日志片段和当前包入口摘要。
- [ ] `SKILL.md`、`SKILL.index.json`、相关项目文档与本次变更保持一致。
