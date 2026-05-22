---
feature: package-wechat-minigame-from-web-export
created: 2026-05-19
status: passed
---

# Code Review

## Checklist

- [x] 生成器只读 `build/web`，只写 `build/wechatgame`。
- [x] 生成器会检查必需 Web 导出产物并给出明确错误。
- [x] 微信小游戏包不复制 `index.html`。
- [x] `game.js` 不依赖 Node.js 或 DOM 原生环境。
- [x] adapter 仅提供最小兼容层，不假装完成微信真机兼容。
- [x] 文档没有声称已经通过微信开发者工具。

## Findings

- [x] P1：首次验证发现 `build/wechatgame` 会被下一次 Godot Web 导出打入 PCK；已通过 `exclude_filter="build/**"` 和导出脚本预清理修复。
- [x] P2：旧 `wechat-host` DOM 禁用规则误伤专用 Godot Web adapter；已把禁令限定在业务 host，adapter 由包验证脚本单独覆盖。

## Decision

- [x] 可以进入验证 / 归档流程。
