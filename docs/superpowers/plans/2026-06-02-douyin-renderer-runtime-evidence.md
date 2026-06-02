# 抖音 Renderer Runtime 证据 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为抖音小游戏补齐 Renderer runtime 证据入口，区分“SDK/API 与包结构已闭合”和“目标平台真实 Renderer 仍未闭合”。

**Architecture:** 复用微信侧 `buildRendererRuntimeReport` 的日志归纳模型，但新增抖音专用 gate，要求真实证据必须来自 `douyin` 平台、`godot-webgl-direct`、Godot 已启动、WebGL 有能力/画布日志、没有 fallback/业务重绘。当前机器没有抖音开发者工具 CLI，因此工具必须能明确输出 blocked 状态，不能用静态包验收冒充 runtime 通过。

**Tech Stack:** Node.js CommonJS 回归测试、Godot Web 导出包、抖音小游戏包、Superpowers TDD/执行计划。

---

### Task 1: 抖音 Runtime 证据报告工具

**Files:**
- Create: `tools/douyin-runtime-report/douyin-runtime-report.cjs`
- Create: `tests/douyin-runtime-report-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试**

测试覆盖通过证据、缺少 Godot 启动、fallback 被接受、平台不匹配四种情况。

- [ ] **Step 2: 运行红灯**

Run: `node tests/douyin-runtime-report-regression.cjs`

Expected: FAIL，提示 `tools/douyin-runtime-report/douyin-runtime-report.cjs` 不存在。

- [ ] **Step 3: 实现报告工具**

新增 `buildDouyinRendererRuntimeGate()`，内部调用微信通用 renderer report，并增加抖音商业 gate 字段。

- [ ] **Step 4: 运行绿灯**

Run: `node tests/douyin-runtime-report-regression.cjs`

Expected: PASS。

### Task 2: 抖音 Runtime Evidence 命令

**Files:**
- Create: `tests/run-douyin-renderer-runtime-evidence.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试**

命令支持 `DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE=<json>`，读取真实 IDE/真机导出的 runtime log 并执行 gate。未提供证据文件时，写出 `.generated-checks/douyin-renderer-runtime-evidence.json`，状态为 `blocked`，原因是缺少真实抖音 runtime 证据。

- [ ] **Step 2: 实现命令**

命令先执行 `package:douyin-minigame` 和 `validate-douyin-minigame-package`，再读取证据文件或写 blocked 报告。提供证据文件时必须 gate 通过，否则退出非 0。

- [ ] **Step 3: 验证命令**

Run: `node tests/run-douyin-renderer-runtime-evidence.cjs --allow-blocked`

Expected: PASS，并生成 blocked 报告。

### Task 3: 商业矩阵与跨平台验收口径

**Files:**
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`
- Modify: `tests/cross-platform-commercial-acceptance.cjs`

- [ ] **Step 1: 增加矩阵测试**

矩阵必须包含 `test:douyin-renderer-runtime-evidence`，并继续声明最终商业闭合未闭合。

- [ ] **Step 2: 更新生成器并重新生成文档**

抖音 Renderer 行继续保持 `renderer-investigating`，说明改为“已具备证据入口；本机缺少真实抖音 runtime 证据时保持未闭合”。

- [ ] **Step 3: 运行门禁**

Run:

```bash
npm run test:douyin-renderer-runtime-evidence -- --allow-blocked
npm run test:mini-game-platform-commercial-matrix
npm run test:cross-platform-commercial-acceptance
git diff --check
```

Expected: 全部 PASS，且没有把整个商业级方案标记为完成。
