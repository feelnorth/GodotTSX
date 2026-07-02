# 原生 Direct Call 覆盖实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**目标：** 将阶段 4 的高性能证据从少量 profile 热点扩展为可审计的全量 native direct call 覆盖统计，并保留 ptrcall/profile 热点作为独立口径。

**架构：** `godot-typed-fast-path` analyzer 从全量 Godot API registry 中输出 `nativeDirectCallMembers`、`nativeDirectPropertyMembers` 和 `profilePtrcallCandidates`。最终审计报告展示 direct call 覆盖深度、profile 热点数量和 utility native fast path 数量，避免把 5 个热点误读为全部高性能能力。

**技术栈：** Node.js CJS 工具链、Godot 4 GDExtension C++ 生成产物、TypeScript generated facade、Superpowers TDD 门禁。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tests/godot-native-direct-call-coverage-regression.cjs` | 断言 analyzer 报告包含 direct call 覆盖统计，且 profile ptrcall 与全量 direct call 分离 |
| `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 输出 direct call 覆盖统计和 profile 热点统计 |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 将 direct call 覆盖写入最终中文审计 |
| `tests/full-commercial-framework-final-audit-regression.cjs` | 防止审计报告退回只展示 5 个 ptrcall 热点的旧口径 |
| `package.json` | 增加 `test:godot-native-direct-call-coverage` 门禁，并纳入高性能聚合 |
| `docs/project/full-commercial-framework-final-audit.md` | 生成后的最终审计证据 |

## Task 1: Direct Call 覆盖统计门禁

- [ ] **Step 1: 写 RED 测试**

创建 `tests/godot-native-direct-call-coverage-regression.cjs`，断言 `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json` 包含：

```js
assert.ok(report.nativeDirectCallMembers.length >= 8000);
assert.ok(report.nativeDirectCallMembers.some((item) => item.member === "RigidBody3D.apply_central_impulse"));
assert.ok(report.nativeDirectPropertyMembers.some((item) => item.member === "Node3D.position"));
assert.ok(report.profilePtrcallCandidates.some((item) => item.member === "RigidBody3D.apply_central_impulse"));
assert.ok(report.profilePtrcallCandidates.length < report.nativeDirectCallMembers.length);
```

- [ ] **Step 2: 确认 RED**

Run:

```powershell
node tests/godot-native-direct-call-coverage-regression.cjs
```

Expected: FAIL，提示 `nativeDirectCallMembers` 不存在。

- [ ] **Step 3: 扩展 analyzer**

修改 `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`：

- `directSafe` method 同时写入 `nativeDirectCallMembers`。
- direct property 写入 `nativeDirectPropertyMembers`。
- 现有 `ptrcallCandidates` 保持兼容，但新增同内容别名 `profilePtrcallCandidates`，明确它只是 profile 热点。

- [ ] **Step 4: GREEN 验证**

Run:

```powershell
npm.cmd run generate:godot-typed-fast-path
node tests/godot-native-direct-call-coverage-regression.cjs
npm.cmd run test:godot-typed-fast-path-analyzer
```

Expected: PASS。

## Task 2: 最终审计报告口径修正

- [ ] **Step 1: 写 RED 测试**

更新 `tests/full-commercial-framework-final-audit-regression.cjs`，断言审计报告包含：

```text
nativeDirectCallMembers=
nativeDirectPropertyMembers=
profilePtrcallCandidates=
```

同时保留 `ptrcallCandidates=` 兼容字段，但必须解释为 profile/hot member 候选，不能作为完整 direct call 覆盖结论。

- [ ] **Step 2: 确认 RED**

Run:

```powershell
node tests/full-commercial-framework-final-audit-regression.cjs
```

Expected: FAIL，报告尚未包含 direct call 覆盖口径。

- [ ] **Step 3: 修改审计生成器**

在 `tools/full-commercial-framework-audit/generate-final-audit.cjs` 读取：

```js
const nativeDirectCallMembers = Array.isArray(fastPath.nativeDirectCallMembers) ? fastPath.nativeDirectCallMembers.length : 0;
const nativeDirectPropertyMembers = Array.isArray(fastPath.nativeDirectPropertyMembers) ? fastPath.nativeDirectPropertyMembers.length : 0;
const profilePtrcallCandidates = Array.isArray(fastPath.profilePtrcallCandidates) ? fastPath.profilePtrcallCandidates.length : ptrcallCount;
```

并将阶段 4 文案改为中文直述 direct call 覆盖、profile ptrcall 和 utility native fast path 的边界。

- [ ] **Step 4: GREEN 验证**

Run:

```powershell
npm.cmd run generate:full-commercial-framework-final-audit
node tests/full-commercial-framework-final-audit-regression.cjs
```

Expected: PASS。

## Task 3: 聚合门禁与提交

- [ ] **Step 1: package 脚本**

在 `package.json` 增加：

```json
"test:godot-native-direct-call-coverage": "npm run generate:godot-typed-fast-path && node tests/godot-native-direct-call-coverage-regression.cjs"
```

并纳入 `test:high-performance-commercial-next`。

- [ ] **Step 2: 验证**

Run:

```powershell
npm.cmd run test:godot-native-direct-call-coverage
npm.cmd run test:godot-ptrcall-bindings
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
git diff --check
```

Expected: 全部 PASS。

- [ ] **Step 3: 提交推送**

Run:

```powershell
git add docs/superpowers/plans/2026-07-03-native-direct-call-coverage.md tests/godot-native-direct-call-coverage-regression.cjs tools/godot-typed-fast-path/analyze-typed-fast-path.cjs tools/full-commercial-framework-audit/generate-final-audit.cjs tests/full-commercial-framework-final-audit-regression.cjs package.json docs/project/full-commercial-framework-final-audit.md .generated/godot-typed-fast-path/godot-typed-fast-path-report.json native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json
git commit -m "test: audit native direct call coverage"
git push
```
