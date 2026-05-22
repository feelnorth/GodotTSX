---
name: add-js-core-bridge-protocol
status: archived
created: 2026-05-18T00:00:00.000Z
affects:
  - js-core
  - tests
  - package.json
flags:
  - multi_file_change
  - public_api_change
---

## 背景

原版 Godot 工程骨架已经完成。下一步需要建立标准 TS/JS 业务核心和窄桥协议，证明业务层可以脱离 GodotJS/V8、Node 和 DOM，在小游戏宿主 JS VM 中运行。

## 目标

- 定义桥接命令、响应和 host 接口。
- 实现一个最小业务 runtime，能发出状态、开屏、生成玩家、移动玩家和日志命令。
- 添加 TypeScript 构建和 Node 回归测试。
- 静态检查 `js-core` 不引用 Node、DOM 或 Godot API。

## 范围

**涉及：**

- `js-core/**`
- `tsconfig.json`
- `tests/js-core-regression.mjs`
- 根 `package.json`

**不涉及：**

- 不改 Godot GDScript 执行器实现。
- 不实现微信真实 `wx` API。
- 不做打包器或平台发布模板。

## 验收标准

- [ ] `tsc -p tsconfig.json` 通过。
- [ ] JS core 回归测试通过。
- [ ] 静态检查确认 `js-core` 无 Node/DOM/Godot 运行时依赖。
- [ ] OSpec verify 通过。
