---
name: commercial-verifiable-project-completion
status: archived
created: 2026-05-18T00:00:00.000Z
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

# 商业可验证项目收口

## 背景

用户目标不是做一个窄桥 demo，而是验证一套接近 Puerts/uLua 的 Godot JS/TS 商业绑定方案：业务 JS/TS 运行在微信小游戏 JS VM，通过适配层调用 Godot Web 侧 API，支撑大部分小游戏开发常见逻辑。

前序 change 已经建立了 JS SDK、GDScript dispatcher 和微信 host skeleton，但仍存在两个问题：

- “完成”口径偏窄，容易把局部回归通过误判为商业项目完成。
- 生成 API 还没有证明能用 Godot 继承链支撑真实业务写法，例如 `ColorRectApi` 需要拿到 `Control.size`、`Control.gui_input` 等父类能力。

## 项目上下文

- 项目概览：[docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈：[docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明：[docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图：[docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览：[docs/project/api-overview.md](../../../../../docs/project/api-overview.md)
- 商业化计划：[docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

## 目标

- 把项目收口为“商业可验证基线”，而不是“局部 demo 已完成”。
- 让示例游戏业务代码使用生成 API 编写 UI、节点、属性和输入信号逻辑。
- 让生成器支持 Godot 继承链展开，并提供不冲突的业务友好 setter。
- 让回归测试覆盖生成器、JS SDK、Godot dispatcher、微信 host 和商业示例。
- 更新项目文档和 OSpec change 文档，明确当前已完成能力与后续生产化边界。

## 范围

**涉及：**

- `tools/generate-godot-api/`：继承链成员展开、安全 setter 别名。
- `js-core/generated/`：重新生成 Godot API 类。
- `sample-game/`：商业示例使用生成 API。
- `tests/`：补充生成器和商业验收回归。
- `docs/project/`、`README.md`、`SKILL.md`：同步商业可验证口径。

**不涉及：**

- 真实微信开发者工具或真机运行。
- 真实 Godot Web WASM 导出模板接入。
- 全量 Godot ClassDB 覆盖、枚举、默认参数、重载和 coverage report。
- 生产级对象生命周期、资源缓存、音频、分包和审核策略。

这些内容属于后续商业化里程碑，但本 change 必须给它们留下明确计划和验证入口。

## 验收标准

- [x] 生成 API 能展开 Godot 继承链，派生类可获得父类属性、方法和信号。
- [x] 生成 API 在不与手写便捷方法冲突时提供 `setX(value)` setter。
- [x] 商业示例使用生成 API 创建节点、设置文本/颜色/位置/尺寸并连接输入信号。
- [x] 回归测试覆盖 `npm run check`、`npm test`、生成器回归和商业验收。
- [x] README 与项目文档明确“商业可验证基线”和“尚未完成的生产化边界”。
- [x] OSpec index、verify 和 archive readiness 通过。
