---
name: verify-godot-web-export-smoke
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - godot-js-bridge-demo
  - tests
  - package.json
  - docs/project
flags:
  - cross_module
  - multi_file_change
---

# Godot Web/WASM 导出冒烟验证

## 背景

用户已经在 Godot 4.6.2 中安装了 export templates。此前项目只能做 Godot headless 和 JS/TS 侧合同验证，还不能证明 demo 能被 Godot 真正导出成 Web/WASM 产物。本 change 补上这一环：为 `godot-js-bridge-demo` 添加 Web export preset，并用命令行导出验证 `.html/.js/.wasm/.pck` 文件真实产生。

## 目标

- 为 demo 增加 Godot Web 导出预设。
- 新增 `npm run test:godot-web-export`，使用用户提供的 Godot 4.6.2 console 可执行文件或 `GODOT_BIN`。
- 验证本机 export templates 存在，并通过 Godot CLI 真实导出 Web/WASM。
- 将导出产物排除源码跟踪。

## 范围

**涉及：**

- `godot-js-bridge-demo/export_presets.cfg`
- `tests/run-godot-web-export.cjs`
- `package.json`
- `.gitignore`
- README 和测试文档

**不涉及：**

- 微信开发者工具真机运行。
- Godot Web 导出模板改造成微信小游戏包。
- CDN/分包/资源下载策略。

## 验收标准

- [ ] `npm run test:godot-web-export` 可以调用 Godot 4.6.2 执行 `--export-release Web`。
- [ ] 导出目录包含 `index.html`、`index.js`、`index.wasm`、`index.pck`。
- [ ] 现有 Godot headless 和 Node 回归不受影响。
- [ ] OSpec 验证和归档检查通过。
