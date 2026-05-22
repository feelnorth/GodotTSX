---
name: add-wechat-style-host-adapter
status: archived
created: 2026-05-18T00:00:00.000Z
affects:
  - wechat-host
  - tests
  - docs
flags:
  - multi_file_change
  - api_change_doc
---

## 背景

TS 业务 core 和 Godot GDScript 桥接执行器已经分别完成。最后需要补一个微信小游戏风格 host，证明业务 runtime 可以通过标准 JS transport 把命令序列化给 Godot 桥接入口。

## 目标

- 提供 `wechat-host` 示例入口和 `wx` mock。
- 用 JSON 命令模拟小游戏 JS VM 到 Godot 桥接层的调用。
- 更新 README 和文档，说明运行、验证和后续接真机的边界。
- 跑最终全量回归。

## 范围

**涉及：**

- `wechat-host/**`
- `tests/wechat-host-regression.mjs`
- `README.md`
- `docs/project/*`
- `package.json`

**不涉及：**

- 不接真实微信开发者工具。
- 不做 Godot Web 导出模板改造。
- 不实现真实 `wx` 下载、缓存、音频、分包。

## 验收标准

- [ ] 微信风格 host 能驱动 demo runtime 并向 bridge 发送 JSON 命令。
- [ ] mock `wx.onShow/onHide/storage` 可被测试覆盖。
- [ ] 文档说明当前能力和下一步真机接入边界。
- [ ] 全量回归和 OSpec verify 通过。
