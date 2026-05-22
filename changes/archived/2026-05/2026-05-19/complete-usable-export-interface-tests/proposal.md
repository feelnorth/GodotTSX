---
name: complete-usable-export-interface-tests
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - js-core
  - tools/generate-godot-api
  - godot-js-bridge-demo
  - wechat-host
  - sample-game
  - tests
  - docs/project
flags: []
---

# 完整商业可用与导出接口验收

## 背景

最终目标是做一套类似 uLua / Puerts 的商业化 Godot JS/TS 方案，用于 Godot 微信小游戏开发。当前项目已经完成商业可验证基线，但仍不足以称为完整商业可用：API 覆盖、场景/资源/生命周期、微信平台适配、生成绑定和导出接口验收都还不完整。

本 change 的关键顺序必须固定：

1. 先补齐商业功能面，直到开发者能用 JS/TS 完成大部分小游戏常见开发工作。
2. 再做业务级和平台级回归验证。
3. 最后才为每一个对外导出的接口补自动化接口测试。

不得提前把“写了接口测试”当作完成，也不得用局部 demo 代替商业化可用性。

## 项目上下文

- 项目概览：[docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈：[docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明：[docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图：[docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览：[docs/project/api-overview.md](../../../../../docs/project/api-overview.md)
- 商业化计划：[docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

## 目标

- 补齐 Godot JS SDK 的商业功能面：对象、节点、场景、资源、信号、单例、生命周期、错误和平台能力。
- 补齐 Godot dispatcher 合同，使 JS API 能映射到 Godot 原版工程。
- 补齐微信小游戏 host/platform adapter，使业务代码不直接依赖 Node/DOM。
- 增强生成器，使 `extension_api.json` 风格数据能生成类、继承、方法、属性、信号、单例、资源和返回值包装。
- 在功能完成后，为 `js-core/index.ts` 导出的每一个接口/函数/类补自动化接口测试。
- 所有验证通过后通知用户验收。

## 范围

**涉及：**

- JS SDK：`bridge-protocol`、`bridge-host`、`godot-api`、运行时入口和生成 API。
- Godot 侧：`bridge_runtime.gd` 的 dispatcher 操作面。
- 微信侧：WASM transport、生命周期、存储、输入、音频、资源路径适配。
- 示例：商业小游戏示例升级为可代表真实开发路径的样例。
- 测试：最终阶段覆盖每个导出接口。
- 文档：同步完整商业可用边界、验收说明和后续真实上架边界。

**不涉及：**

- 修改 Godot 引擎源码或实现真正原生 C++/WASM ABI。
- 替代微信开发者工具的真机审核流程。
- 宣称已完成所有 Godot 官方 API 的 100% 覆盖；但必须提供可接真实 `extension_api.json` 的生成管线和 coverage 机制。

## 验收标准

- [ ] JS SDK 功能面达到大部分小游戏开发可用：场景、节点、资源、信号、单例、生命周期、平台能力均有统一 API。
- [ ] Godot dispatcher 支持 SDK 所需操作，命令和错误合同稳定。
- [ ] 微信 host/platform adapter 能隔离微信 API、资源路径、存储、触摸、生命周期和音频入口。
- [ ] 生成器支持商业绑定必需能力：继承、类型映射、返回值包装、单例、默认参数/可选参数和 coverage report。
- [ ] 功能完成后，才开始编写导出接口测试。
- [ ] `js-core/index.ts` 导出的每一个接口/函数/类都有自动化接口测试或明确不可运行类型导出的静态检查。
- [ ] `npm run check`、`npm test`、接口测试、OSpec verify 和 archive readiness 全部通过。
