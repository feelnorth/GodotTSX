---
name: JsBradge
title: "JsBradge 项目"
tags: ["superpowers", "project", "godot", "typescript", "wechat-minigame", "binding"]
---

# JsBradge

## 项目目标

JsBradge 的最终目标是构建 Puerts/uLua 风格的商业化 Godot JS Binding：TypeScript/JavaScript 运行在小游戏宿主 JS VM 中，通过桥接层调用 Godot Web 侧 API，并支持微信、抖音等主流小游戏平台。

## 当前主线

- 不依赖 GodotJS/V8 作为脚本运行时。
- 不满足于窄业务命令桥。
- 主线采用 Puerts-style 商业桥接：先建立 JS 宿主 ABI/runtime、`Scope`、`ValueRef`、`ObjectMapper`、`ClassRegister`、Godot 类型注册和生成 wrapper，再推进小游戏平台验收。
- Puerts 源码和小游戏公开边界参考 `docs/project/puerts-minigame-source-audit.md`。
- 微信平台兼容层优先对齐 Puerts 公开边界，不探测、不包装微信内部 `Reporter`、`thirdErrorReport` 或 `errorReport`。
- 最终 Basketball 验收必须是 `godot-webgl-direct` 路线下的 Godot Renderer 直出，不能用小游戏 JS/canvas 重绘或 marker fallback 冒充。

## Superpowers 工作流

- 本项目不再使用 OSpec。
- 新需求先使用 Superpowers brainstorming，形成中文设计规格。
- 设计规格写入 `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`。
- 实现前使用 Superpowers writing-plans，计划写入 `docs/superpowers/plans/YYYY-MM-DD-<topic>.md`。
- 执行实现时优先使用 Superpowers subagent-driven-development；任务紧密耦合时使用 executing-plans。
- 声称完成前必须使用 verification-before-completion，并记录实际运行过的命令、exit code 和关键结构化证据。
- 分支收尾使用 finishing-a-development-branch。

## 分支策略

- 本次 OSpec 到 Superpowers 迁移完成后合并回 `main`。
- 合并后默认直接在 `main` 上开发，通过清晰提交记录管理演进。
- 只有高风险实验、大规模重构或需要长期隔离的工作才临时创建 `codex/*` 分支。

## 验收入口

- 静态检查：`npm run check`
- 主回归：`npm test`
- Godot Basketball headless：`npm run test:godot-basketball`
- 微信 Basketball 最终验收：`npm run test:wechat-basketball-final-acceptance`
- Superpowers 流程守卫：`npm run test:superpowers-workflow`

## 导航

- 项目知识：`docs/project/`
- Superpowers 设计规格：`docs/superpowers/specs/`
- Superpowers 实施计划：`docs/superpowers/plans/`
- Superpowers 历史快照：`docs/superpowers/history/`
- Puerts 参考源码：`puerts/`
