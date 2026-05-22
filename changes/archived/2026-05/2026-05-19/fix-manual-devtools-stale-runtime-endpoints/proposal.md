---
name: fix-manual-devtools-stale-runtime-endpoints
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - wechat-host
  - tests
  - docs
flags:
  - multi_file_change
  - integration_change
---

## 背景

上一轮 DevTools runtime smoke 通过时，脚本会临时启动本地 HTTP server，并把生成包里的 `.pck` 远程地址和 `/runtime-log` 指向 `127.0.0.1:<port>`。测试结束后 server 会关闭，但 `godot-js-bridge-demo/build/wechatgame` 仍保留这个测试态包。用户手动打开微信开发者工具时，会看到 `ERR_CONNECTION_REFUSED`，因为 DevTools 正在访问已经关闭的测试 server。

截图还暴露了另一个真实 bug：`console.warn` 包装使用 `Array.prototype.map(normalizeRuntimeLogArg)`，`map` 会额外传入 index 和 array，导致 `normalizeRuntimeLogArg` 把数组当成 `WeakSet` 使用并抛出 `visited.has is not a function`。

## 项目上下文

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)

**关联模块技能：**
- [SKILL.md](../../../../../SKILL.md)

## 目标

- DevTools runtime smoke 运行结束后，默认把 `build/wechatgame` 恢复为可手动打开的 standalone 包，不再残留临时 `127.0.0.1:<port>` runtime log endpoint 或本地 `.pck` CDN。
- 保留调试选项，必要时仍可通过环境变量保留测试态包。
- 修复 adapter console 包装的日志归一化异常，确保警告日志不会制造新的 TypeError。

## 范围

**涉及：**
- `tests/run-wechat-devtools-runtime-log.cjs`
- `wechat-host/wechat-godot-adapter.js`
- `tests/validate-wechat-minigame-package.cjs`
- 项目说明与 OSpec 文档

**不涉及：**
- 真机运行、上传审核、WebGL2 warning、音频/输入/文件系统完整兼容。
- 改变 runtime smoke 本身使用临时本地 HTTP server 的策略。

## 验收标准

- [ ] `console.warn` / `console.error` 包装不会因为多参数日志抛 `visited.has is not a function`。
- [ ] `npm run test:wechat-devtools-runtime-log` 通过后，`godot-js-bridge-demo/build/wechatgame/jsbradge.package.json` 中 `runtimeLogEndpoint` 为 `null`。
- [ ] 默认无外部远程资源时，`godot-js-bridge-demo/build/wechatgame/godot/index.pck` 存在，手动打开 DevTools 不再访问上次测试的 `127.0.0.1:<port>/assets/godot/index.pck`。
- [ ] 回归命令通过，并更新 OSpec 验证记录。
