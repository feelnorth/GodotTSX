---
name: plan-wechat-js-bridge-demo
status: archived
created: 2026-05-18T00:00:00.000Z
affects:
  - docs/project
  - SKILL.md
  - README.md
flags:
  - architecture_change
  - multi_phase
---

## 背景

需要在独立目录 `E:\project\cocos\workspace\godot\JsBradge` 中验证 Godot 原版 Web / 微信小游戏 JS 窄桥方案，避免污染既有 `fl-framework/examples/godot` 模板目录。

## 目标

- 完成 `JsBradge` 中文 OSpec 初始化。
- 修正 OSpec 生成文档中的中文编码内容。
- 制定按 change 串行推进的详细实施计划。
- 明确每个 change 的回归门槛：前一个 change 验证通过后再开启下一个。

## 范围

**涉及：**

- 项目根 README 与 `SKILL.md`。
- `docs/project/*` 项目知识层。
- `docs/project/wechat-js-bridge-plan.md` 总实施计划。
- 本 change 的任务、状态和验证记录。

**不涉及：**

- 不在本 change 中实现 Godot 工程骨架。
- 不在本 change 中实现 TS/JS 业务 bundle。
- 不在本 change 中实现 GDScript 桥接执行器。

## 验收标准

- [ ] 旧 `fl-framework/examples/godot` 已恢复到只保留原有 `godot-start-template`。
- [ ] `JsBradge` 已完成中文 OSpec 初始化，必备文件齐全。
- [ ] 项目知识层为干净中文，并描述原版 Godot/GDScript + 标准 JS 窄桥路线。
- [ ] 总实施计划已拆成串行 change，并写明每个 change 的回归门槛。
- [ ] `SKILL.index.json` 已重新生成。
- [ ] `ospec verify` 通过。
