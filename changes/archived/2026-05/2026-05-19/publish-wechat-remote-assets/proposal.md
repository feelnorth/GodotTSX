---
name: publish-wechat-remote-assets
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - tools
  - tests
  - docs
flags:
  - multi_file_change
---

## 背景

微信小游戏包已经能把 Godot `.pck` 标记为远程资源并从代码包排除，但此前缺少一条可复用的发布链路：生成包后开发者仍要手动把远程资源放到静态目录/CDN，并且没有自动校验 URL 实际可下载、文件大小和内容 hash 是否与 Godot Web 导出一致。

用户提供了本机 nginx 热更目录 `E:\work\hotupdate`，实际服务入口为 `http://127.0.0.1:8999/hotupdate/`。本次 change 用它补齐“发布远程资源 -> URL 下载校验 -> DevTools runtime 使用外部远程资源”的闭环。

## 项目上下文

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- 商业化计划: [docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

**关联模块技能：**
- [SKILL.md](../../../../../SKILL.md)
- [tests/SKILL.md](../../../../../tests/SKILL.md)

## 目标

- 新增远程 Godot 资源发布器，读取 `jsbradge.package.json` 中的 remote 资源并复制到指定静态目录。
- 生成远程资源发布 manifest，记录输出路径、远程 URL、size 和 sha256。
- 新增自动化下载校验，确保 nginx/CDN URL 返回的资源与本地导出资源一致。
- 让 DevTools runtime smoke 在使用外部远程资源时能先发布资源，并继续可靠触发编译。

## 范围

**涉及：**
- `tools/publish-wechat-remote-assets/`
- `tests/validate-wechat-remote-assets.cjs`
- `tests/run-wechat-devtools-runtime-log.cjs`
- `tests/run-wechat-devtools-preview.cjs`
- `package.json`
- 项目 README、模块地图、测试说明和商业化计划文档

**不涉及：**
- 微信合法域名配置、HTTPS 证书、上传/审核、真机扫码验收。
- 远程 `.wasm` 作为 runtime 主链路的商业化承诺；当前 `.wasm` 仍默认保留包内。

## 验收标准

- [ ] `npm run test:wechat-remote-assets` 能发布远程 `.pck` 到 `E:\work\hotupdate\jsbradge\godot-js-bridge-demo` 并通过 nginx URL 下载校验。
- [ ] 设置外部远程资源环境变量后，`npm run test:wechat-devtools-runtime-log` 能启动到 `godot-started` 且无 fatal。
- [ ] 常规 `npm run check`、`npm test`、`npm run diagnose:wechat-wasm -- --strict` 通过。
- [ ] 相关文档、技能索引、OSpec verification/review 已同步。
