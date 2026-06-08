# Puerts 严格商业实现计划闭合记录

更新时间：2026-06-09

## 结论

本计划对应的是“严格对标 Puerts 的微信/抖音/Windows/Android 当前商业边界收敛”，不是最终全平台商业闭合声明。

当前已经闭合的范围：

- 小游戏平台层只做宿主适配，不写游戏业务逻辑，不重绘 Godot 游戏画面。
- 微信和抖音小游戏包走 Godot WebGL direct 与宿主 JS VM，不打入 QuickJS/V8/JSC 等原生 JS 引擎产物。
- 平台触摸输入不再 direct touch -> TS behaviour host，TS 侧通过 Godot Input facade/PAPI 读取输入语义。
- `BehaviourHost` 保持生命周期和 PAPI dispatch 职责，不再把 `context.input` 作为商业玩法输入通道。
- 篮球示例使用同源 TS 业务逻辑驱动 Godot 场景/物理，不在微信或抖音侧写篮球业务逻辑。
- 商业边界扫描器会拒绝 fallback 渲染、headless 结果冒充、业务 canvas 重绘、小游戏包原生 JS 引擎产物等风险路径。
- SDK/Puerts 对齐矩阵区分真实实现、Godot 替代、平台不支持、方法表覆盖和待实现，方法表覆盖不能冒充商业完成。

当前仍不声明闭合的范围：

- iOS/macOS 平台真实构建与运行证据。
- V8 Windows/Android 目标证据。
- JavaScriptCore iOS/macOS 目标证据。
- V8/JSC 依赖和目标运行门禁的最终闭合。

最终商业级闭合仍以 `npm run validate:commercial-final-closure` 为准。该命令在上述外部证据未补齐前允许失败，但失败项必须只剩外部证据阻断，不能再混入实现缺口或 claim consistency 问题。

## 已闭合任务映射

| 原计划任务 | 当前状态 | 证据边界 |
| --- | --- | --- |
| 商业边界扫描器 | 已闭合 | `tools/commercial-boundary/scan-commercial-boundary.cjs` 与 `npm run test:commercial-boundary` |
| 微信/抖音 direct input 与 fallback 封锁 | 已闭合 | `npm run test:wechat-commercial-final-acceptance`、`npm run test:douyin-commercial-final-acceptance` |
| Godot Input facade API | 已闭合 | `npm run test:commercial` 综合门禁覆盖 API 生成、TS bundle 与 PAPI 调用链 |
| Godot dispatcher 输入语义 | 已闭合 | `npm run test:commercial` 与平台最终验收脚本覆盖 |
| 移除 BehaviourHost 输入状态职责 | 已闭合 | `npm run test:commercial-boundary` 和 TS authoring/篮球回归覆盖 |
| 篮球 TS 改用 Godot Input facade | 已闭合 | 微信/抖音/Windows/Android 篮球人工验收记录与自动包验收覆盖 |
| SDK 语义矩阵状态模型 | 已闭合 | Puerts gap matrix、mini-game platform matrix 与 `npm run test:commercial` 覆盖 |
| SDK facade 语义测试补强 | 已闭合 | `npm run test:commercial` 覆盖 |
| 同源 TS bundle 与运行时后端门禁 | 当前平台闭合，最终外部证据未闭合 | Windows/Android/微信/抖音已覆盖；V8/JSC 与 iOS/macOS 仍由最终闭合门禁阻断 |
| 最终商业 release report 严格闭合 | 已建立门禁，不声明最终通过 | `npm run validate:commercial-final-closure` 是唯一最终闭合判据 |
| 全量回归与文档更新 | 已闭合当前计划 | 本文件与 `docs/project/superpowers-open-plan-status.md` 记录边界 |
| Completion review gate | 已闭合当前计划边界 | 不通知最终全平台验收，只通知当前可人工验收边界 |

## 本轮验证命令

2026-06-09 已运行并取得退出码 0 的命令：

```bash
npm run test:commercial-boundary
npm run test:wechat-commercial-final-acceptance
npm run test:douyin-commercial-final-acceptance
npm run test:commercial
```

提交前还必须复跑：

```bash
npm run test:project-doc-status
npm run test:commercial
npm run test:commercial-final-current-state
npm run validate:commercial-final-closure
```

`npm run validate:commercial-final-closure` 的预期边界是：若 V8/JSC、iOS/macOS 外部证据仍未提供，则该命令失败是允许状态；但失败报告必须保持 claim consistency 为真，并且不能出现当前计划范围内的微信、抖音、Windows、Android、TS 输入链路、商业包边界或 fallback 路径缺口。

## 人工验收边界

当前可以让用户验收的是：

- 微信小游戏篮球包：Godot 渲染、点击投篮、TS 业务逻辑、宿主 VM、无平台业务重绘。
- 抖音小游戏篮球包：Godot 渲染、点击投篮、TS 业务逻辑、宿主 VM、无平台业务重绘。
- Windows 导出：同源 TS 业务逻辑与内嵌 JS runtime 链路。
- Android APK：同源 TS 业务逻辑与内嵌 JS runtime 链路。
- Godot 编辑器 TS 挂载和调试开发流：按既有编辑器开发验收文档执行。

当前不能让用户验收为最终全平台商业闭合的是：

- iOS 真机或模拟器。
- macOS runner。
- V8/JSC 后端真实目标证据。

## 后续处理

本计划从“可继续收敛”移动到“当前已闭合计划”。剩余开放计划只允许保留真实外部证据阻断，不允许用静态扫描、文档声明或示例包验收冒充最终平台闭合。
