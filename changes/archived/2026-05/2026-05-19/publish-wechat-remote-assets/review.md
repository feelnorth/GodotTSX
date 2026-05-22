---
feature: publish-wechat-remote-assets
created: 2026-05-19
status: passed
---

## 评审范围

- `tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs`
- `tests/validate-wechat-remote-assets.cjs`
- `tests/run-wechat-devtools-runtime-log.cjs`
- `tests/run-wechat-devtools-preview.cjs`
- `package.json`
- `README.md`
- `SKILL.md`
- `docs/project/module-map.md`
- `docs/project/architecture.md`
- `docs/project/wechat-js-bridge-plan.md`
- `tests/SKILL.md`

## Findings

- [x] P1 resolved：远程资源发布前缺少“生成包 manifest -> 静态目录 -> URL 下载 hash 校验”的自动化闭环。已新增发布脚本和 `test:wechat-remote-assets`，并在本机 nginx 目录完成下载校验。
- [x] P1 resolved：外部远程资源模式下 DevTools runtime smoke 只收到 `automator.enable-log-timeout` 这类控制日志时，不会继续重触发编译，容易等待超时。已改为“没有运行时信号”就继续触发 compile nonce。
- [x] P2 resolved：runtime smoke 使用外部远程资源时需要保证 nginx 目录里的资源与最新 Godot Web export 一致。已在设置 `WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR` 时启动前自动发布资源，并在报告中记录 `remoteAssetPublish`。
- [x] P2 resolved：DevTools preview 对 remote wasm 的断言和当前默认策略不一致。已按 `manifest.wechat.remoteWasmEnabled` 判断是否要求 `godot/index.wasm` remote。

## Decision

- [x] 可以进入归档流程。当前变更没有把本机 HTTP nginx 误声明为生产 CDN/真机通过，边界已在 README、计划文档和 verification 中保留。
