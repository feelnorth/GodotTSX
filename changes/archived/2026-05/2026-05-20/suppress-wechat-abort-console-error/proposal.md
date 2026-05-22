---
name: suppress-wechat-abort-console-error
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - wechat-host/wechat-godot-adapter.js
  - tests/validate-wechat-minigame-package.cjs
  - tests/run-wechat-devtools-runtime-log.cjs
flags: []
---

## 背景

微信开发者工具模拟器中，Godot Web runtime 已能启动到 `godot-started`，但运行期日志仍捕获到 `AbortError: The user aborted a request.`。该错误来自 Godot Web runtime 的 fetch 释放路径：`GodotFetch.free()` 会对已完成的 `response` 调用 `response.abort()`。微信宿主若使用原生 `fetch` / `Response`，该 abort 行为会以未处理 promise rejection 的形式出现在 DevTools 控制台，影响商业化验收时的“无红错启动”体验。

## 项目上下文

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)

**关联模块技能：**
- 项目根说明: [SKILL.md](../../../../../SKILL.md)
- 测试说明: [tests/SKILL.md](../../../../../tests/SKILL.md)

**关联 API / 计划文档：**
- 商业化计划: [docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

## 目标

- 微信小游戏 adapter 在微信宿主内稳定接管 Godot 的 `fetch` 路径，避免微信原生 `Response.abort()` 产生未处理 `AbortError`。
- `MiniResponse` 对齐 Godot Web runtime 的释放调用，提供安全的 `abort()` 空实现。
- `wx.onUnhandledRejection` 对已知 abort 类拒绝静默处理，对真实异常仍记录为 error。
- DevTools 运行期日志烟测将 abort rejection 计为回归失败，防止该问题再次进入“通过但控制台有报错”的状态。

## 范围

**涉及：**
- 微信小游戏 Godot adapter 的 `fetch` / `Response` / `wx.onUnhandledRejection` 兼容行为。
- 微信包沙箱验证和真实 DevTools runtime log 验证。
- 项目根说明、测试说明和 OSpec change 文档同步。

**不涉及：**
- Godot Web 模板源码或引擎侧 `GodotFetch.free()` 生成逻辑修改。
- 真机 WebGL、音频、输入、上传审核、HTTPS 域名白名单和性能验证。
- 全量商业 API 绑定范围扩展。

## 验收标准

- [x] 微信小游戏包 adapter 沙箱验证中，即使宿主已有 `fetch`，也会被 JsBradge adapter fetch 接管。
- [x] `MiniResponse.abort()` 可被 Godot runtime 安全调用，不产生 rejected promise。
- [x] abort 类 `wx.onUnhandledRejection` 不再写入运行期日志，非 abort 异常仍按 error 记录。
- [x] `npm test` 主回归通过。
- [x] `npm run test:wechat-devtools-runtime-log` 在本机微信开发者工具中通过，且 `abortRejectionCount = 0`、`fatalCount = 0`。
