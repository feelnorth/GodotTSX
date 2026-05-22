---
feature: automate-wechat-runtime-log-fixes
created: 2026-05-19
status: passed
---

## 评审范围

- Change: `automate-wechat-runtime-log-fixes`
- Mode: `full`
- Affects: `wechat-host`、`tools/package-wechat-minigame`、`tests`、`docs`

## Review Checklist

- [x] 实现符合 proposal 的目标和范围。
- [x] DevTools 自动化真正通过 `--auto-port`/automator 与 HTTP 回传收集模拟器运行时信号。
- [x] 只读宿主属性修复不会把日志系统变成新的崩溃来源。
- [x] 失败报告足够让下一轮无需用户截图即可定位。
- [x] 回归测试覆盖静态包、sandbox、TypeScript、Wasm 诊断和 DevTools runtime smoke。

## Findings

- [x] P0 resolved：替换为不含 Wasm EH section 的 Godot Web export template 并重新导出后，当前微信 DevTools runtime smoke 已连续两次启动到 `godot-started`，报告中 `godot/index.wasm.hasExceptionSection=false`，无 fatal runtime error。
- [x] P1 resolved：DevTools `auto` 偶发只接通 automator 但未编译执行 `game.js`。脚本已在连接后自动重写 `project.config.json` 与 `game.js` 触发文件监听编译，并在 0 日志等待期间定时重触发；报告记录 `compileTriggers`，DevTools 本地日志可看到 `compile onFileChange`。
- [x] P1 tracked：远程 `.wasm` 仍不作为默认商业路径。实测 `WXWebAssembly.instantiate` 不接受 `http:` 或 `wxfile:` 路径，因此打包器默认只远程 `.pck`，`.wasm` 保留包内；代码包大小、分包或裁剪仍是后续商业发布课题。
- [x] P2 tracked：DevTools 模拟器当前有 WebGL2 unsupported warning。该 warning 不阻塞本 change 的运行时日志与 Godot 启动验证，但真实项目仍需真机 WebGL、音频、输入、文件系统和性能验收。

## Decision

- [x] 当前 change 的“自动抓日志、自动触发编译、逐层定位并跑通本机 DevTools runtime smoke”能力可以归档。
- [x] 完整商业上线仍需后续 change 覆盖真机、上传审核、资源分发、WebGL/audio/input/file-system parity 与性能压测。
