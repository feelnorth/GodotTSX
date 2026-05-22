---
feature: fix-wechat-readonly-navigator
created: 2026-05-19
status: verifying
optional_steps:
  - code_review
passed_optional_steps:
  - code_review
---

## 自动验证

- [x] `npm run test:wechat-minigame-package` 通过
- [x] `npm run check` 通过
- [x] `npm test` 通过
- [x] `npm run test:wechat-devtools-open` 通过
- [x] `$env:WECHAT_MINIGAME_APPID="wxddc7f3a7f1c5a60e"; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL="https://cdn.example.com/jsbradge/godot-js-bridge-demo"; npm run test:wechat-devtools-preview` 通过
- [x] 索引已重新生成
- [x] spec-check 通过

## 项目联动检查

- [x] 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- [x] 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- [x] 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- [x] 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- [x] API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)

- [x] 相关模块技能已回看

- [x] 相关 API / 设计 / 计划文档已回看

## 需求验收

- [x] 只读 `window.navigator` getter 沙箱不再抛 `Cannot set property navigator`。
- [x] 只读 `location`、`screen`、`devicePixelRatio` 等全局字段不会中断 adapter 安装。
- [x] 明确未覆盖后续 Godot Web runtime 的 WebGL、音频、远程资源合法域名和真机运行问题。

## 结果

- [x] 可以归档
