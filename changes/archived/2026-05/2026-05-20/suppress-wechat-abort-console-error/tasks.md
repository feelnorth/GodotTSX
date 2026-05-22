---
feature: suppress-wechat-abort-console-error
created: 2026-05-19
optional_steps: []
---

## 上下文引用

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)
- 商业化计划: [docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

**模块技能：**
- [SKILL.md](../../../../../SKILL.md)
- [tests/SKILL.md](../../../../../tests/SKILL.md)

## 任务清单

- [x] 补全 proposal，明确 abort rejection 的来源、边界和验收标准
- [x] 修改微信小游戏 adapter，使宿主 `fetch` 始终进入 JsBradge 兼容层
- [x] 为 `MiniResponse` 增加安全 `abort()`，兼容 Godot Web runtime 的 fetch 释放路径
- [x] 调整 `wx.onUnhandledRejection`，静默处理已知 abort 类拒绝并保留真实异常记录
- [x] 扩展微信包沙箱验证，覆盖宿主原生 `fetch` 被接管、abort 不记日志、非 abort 仍记 error
- [x] 扩展 DevTools runtime log 验证，出现 abort rejection 时直接失败
- [x] 强化 DevTools runtime log 抓取：按本次 `runStartedAt` 过滤本地日志，避免旧日志污染 `likelyFailure`
- [x] 将 project window `cliPort` 10 秒超时从默认 fail-fast 改为诊断记录，并继续等待后续 runtime 信号
- [x] 增加 DevTools 自动化重启记录、automator 端口轮换和远程 wasm 抓错报告字段
- [x] 回滚远程 wasm ArrayBuffer 优先方案：经微信 DevTools 探针确认，`WXWebAssembly.instantiate` 只接受包内 `.wasm/.wasm.br` 路径
- [x] 增加独立微信 wasm 实例化探针，覆盖包内 `.wasm/.wasm.br`、HTTP URL、`wx.request` ArrayBuffer、`wx.downloadFile` 临时路径和 `wx.saveFile` 路径
- [x] 调整微信 wasm bridge，使 Godot 主 wasm 在微信 runtime 中优先使用包内 `godot/index.wasm` 路径，`.pck` 继续走远程资源
- [x] 修复手动验收包中的运行时日志回传红错：`wx.request` 日志回传失败静默处理，最终验收包不保留临时 runtime log endpoint
- [x] 禁用微信 `alert` fallback 弹窗，WebGL2 检测提示仅进入 warning 日志，不再阻塞手动验收界面
- [x] Patch Godot Web runtime 的 `GodotFetch.free` 释放路径，避免调用微信原生/DevTools Response abort 产生红色 `AbortError`
- [x] 扩展 DevTools 本地日志扫描，将 `AbortError` / `MiniProgramError` / `The user aborted a request` 计入自动化失败
- [x] 更新涉及模块的 `SKILL.md`
- [x] 重新生成 `SKILL.index.json`
- [x] 修复 DevTools 自动化中 project window 未上报 client `cliPort` 的阻断问题
- [x] 重新执行 DevTools runtime log，确认进入 Godot runtime 并捕获 `adapter-installed` / `godot-started`
- [x] 执行验证并更新 `verification.md`
