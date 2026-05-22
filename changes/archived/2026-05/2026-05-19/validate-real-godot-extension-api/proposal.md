---
name: validate-real-godot-extension-api
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - tools/generate-godot-api
  - tests
  - package.json
  - .gitignore
  - docs/project
flags:
  - cross_module
  - multi_file_change
  - public_api_change
---

# 真实 Godot Extension API 生成验证

## 背景

前面的 change 已经证明了 demo 工程可以通过真实 Godot 4.6.2 headless 验证，但商业化方案还需要证明 Godot API 绑定不是只覆盖样例 fixture，而是能面对真实 Godot 发布包导出的 `extension_api.json`。

本 change 使用用户提供的 Godot 4.6.2 目录 `D:\soft\Godot_v4.6.2` 作为真实输入源。初始验证已经导出 `.godot-api-dumps\4.6.2\extension_api.json`，其中包含 1023 个 Godot 类、39 个单例、38 个内建类和 114 个 utility functions。该真实 API 直接暴露了生成器的商业化缺口：Godot 方法参数名可能是 TypeScript 关键字，例如 `class`、`default`、`interface`、`in`、`function` 和 `var`，导致生成后的 SDK 无法编译。

## 目标

- 加固 `tools/generate-godot-api/generate-godot-api.cjs`，让它能处理真实 Godot 4.6.2 API dump 中的关键字参数、重复/非法标识符和返回类型约束。
- 新增可重复的真实 API 生成验证脚本，优先使用 `GODOT_BIN`，未设置时尝试用户提供的 Godot 4.6.2 console 可执行文件。
- 将真实 API dump 和大体积临时生成物排除出源码跟踪，避免再次污染工程。
- 让验证链明确区分“真实 Godot API 生成和 TypeScript 编译通过”与“微信 WASM/导出链路已完成”，不对商业完成度过度声明。

## 范围

**涉及：**

- `tools/generate-godot-api/generate-godot-api.cjs`
- `tests/real-godot-api-generation.cjs`
- `package.json`
- `.gitignore`
- OSpec change 文档和项目 API/测试说明

**不涉及：**

- 微信开发者工具真机运行。
- Godot Web/WASM 导出模板改造。
- utility functions、global enums 和 builtin classes 的完整强类型封装。
- 运行时性能压测和内存泄漏长稳测试。

## 验收标准

- [ ] 可从真实 Godot 4.6.2 导出或复用 `extension_api.json`。
- [ ] 生成器面对真实 Godot 4.6.2 API 时不会产生 TypeScript 关键字参数语法错误。
- [ ] 真实 API 生成文件可以通过 `tsc --noEmit --strict --skipLibCheck` 编译。
- [ ] 现有样例 API 生成和 Node/Godot 回归测试仍然通过。
- [ ] OSpec verify 和 archive readiness 通过。
