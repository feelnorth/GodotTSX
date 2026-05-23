# OSpec 到 Superpowers 流程迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将项目流程从 OSpec 完整迁移到 Superpowers，保留关键历史证据，删除旧运行结构，并在迁移后合并回 `main`。

**Architecture:** 先新增自动化验证器，让旧 OSpec 流程指令回流能被测试拦截；再生成 Superpowers 历史快照承接 active change 结论；随后改写项目 AI 入口和项目文档；最后安全删除 `.ospec/` 与 `changes/`，跑全量验证并合并回 `main`。迁移过程中每个阶段单独提交，方便审阅和回退。

**Tech Stack:** Node.js CommonJS 验证脚本、npm scripts、Markdown 中文文档、PowerShell 安全删除命令、Git 本地合并。

---

## 文件边界

- `tools/validate-superpowers-workflow/validate-superpowers-workflow.cjs`：新增 Superpowers 流程迁移验证器。
- `tests/superpowers-workflow-regression.cjs`：新增回归入口，供 npm script 调用。
- `package.json`：新增 `test:superpowers-workflow`。
- `docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md`：新增迁移历史快照，承接旧 active change 的最终状态和 Gate 证据。
- `SKILL.md`：改写为中文 Superpowers 项目指南。
- `for-ai/README.md`：新增精简 AI 协作入口。
- `for-ai/superpowers-workflow.md`：新增 Superpowers 工作流说明。
- `for-ai/ai-guide.md`、`for-ai/development-guide.md`、`for-ai/execution-protocol.md`、`for-ai/naming-conventions.md`、`for-ai/skill-conventions.md`、`for-ai/workflow-conventions.md`：删除旧 OSpec 母版规则。
- `docs/project/tech-stack.md`：替换 OSpec 技术栈描述。
- `docs/project/puerts-style-implementation-plan.md`：替换旧 `changes/active` 关联。
- `godot-js-bridge-demo/README.md`：移除“后续 OSpec change”描述。
- `SKILL.index.json`：改为 Superpowers 项目索引，不再引用旧 change。
- `.ospec/`：删除。
- `changes/`：删除。

## Task 1: 新增 Superpowers 流程验证器

**Files:**
- Create: `tools/validate-superpowers-workflow/validate-superpowers-workflow.cjs`
- Create: `tests/superpowers-workflow-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写入验证器**

Create `tools/validate-superpowers-workflow/validate-superpowers-workflow.cjs`:

```javascript
#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const snapshotPath = path.join(root, "docs", "superpowers", "history", "2026-05-23-puerts-webgl-a-stage-snapshot.md");

const forbiddenCurrentFlowPatterns = [
  /ospec\s+verify/i,
  /ospec\s+archive/i,
  /ospec\s+index/i,
  /ospec\s+plugins/i,
  /OSpec\s+change/i,
  /changes[\\/]active/i,
  /\.ospec[\\/]/i,
  /新增能力必须通过\s+OSpec/i,
];

const activeFlowRoots = [
  "SKILL.md",
  "SKILL.index.json",
  "package.json",
  "for-ai",
  "docs/project",
  "godot-js-bridge-demo/README.md",
];

function main() {
  const failures = [];

  if (fs.existsSync(path.join(root, ".ospec"))) {
    failures.push("旧 OSpec 运行目录仍存在: .ospec");
  }
  if (fs.existsSync(path.join(root, "changes"))) {
    failures.push("旧 OSpec change 目录仍存在: changes");
  }
  if (!fs.existsSync(snapshotPath)) {
    failures.push(`缺少 Superpowers 历史快照: ${relative(snapshotPath)}`);
  } else {
    const snapshot = fs.readFileSync(snapshotPath, "utf8");
    for (const requiredText of [
      "Puerts Basketball A 阶段",
      "Gate 4",
      "godot-webgl-direct",
      "markerFallbackAccepted=false",
      "未完成事项",
    ]) {
      if (!snapshot.includes(requiredText)) {
        failures.push(`历史快照缺少关键内容: ${requiredText}`);
      }
    }
  }

  const skillPath = path.join(root, "SKILL.md");
  if (!fs.existsSync(skillPath)) {
    failures.push("缺少项目入口 SKILL.md");
  } else {
    const skill = fs.readFileSync(skillPath, "utf8");
    for (const requiredText of [
      "Superpowers",
      "默认直接在 `main`",
      "不再使用 OSpec",
      "godot-webgl-direct",
    ]) {
      if (!skill.includes(requiredText)) {
        failures.push(`SKILL.md 缺少 Superpowers 迁移要求: ${requiredText}`);
      }
    }
  }

  for (const filePath of collectActiveFlowFiles()) {
    const text = fs.readFileSync(filePath, "utf8");
    for (const pattern of forbiddenCurrentFlowPatterns) {
      if (pattern.test(text)) {
        failures.push(`${relative(filePath)} 仍包含旧流程指令: ${pattern}`);
      }
    }
  }

  assert.strictEqual(
    failures.length,
    0,
    `Superpowers workflow validation failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}`,
  );

  console.log("Superpowers workflow validation passed.");
}

function collectActiveFlowFiles() {
  const files = [];
  for (const entry of activeFlowRoots) {
    const target = path.join(root, entry);
    if (!fs.existsSync(target)) {
      continue;
    }
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      collectFiles(target, files);
    } else {
      files.push(target);
    }
  }
  return files.filter((file) => {
    const normalized = file.replace(/\\/g, "/");
    return normalized.endsWith(".md") || normalized.endsWith(".json");
  });
}

function collectFiles(dir, files) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(entryPath, files);
    } else {
      files.push(entryPath);
    }
  }
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

if (require.main === module) {
  main();
}

module.exports = {
  main,
};
```

- [ ] **Step 2: 写入测试入口**

Create `tests/superpowers-workflow-regression.cjs`:

```javascript
"use strict";

const { main } = require("../tools/validate-superpowers-workflow/validate-superpowers-workflow.cjs");

main();
```

- [ ] **Step 3: 增加 npm script**

Modify `package.json` scripts:

```json
"test:superpowers-workflow": "node tests/superpowers-workflow-regression.cjs"
```

- [ ] **Step 4: 运行测试确认当前失败**

Run:

```powershell
npm run test:superpowers-workflow
```

Expected: FAIL。失败信息至少包含 `.ospec`、`changes`、缺少历史快照或旧流程指令。

- [ ] **Step 5: Commit**

Run:

```powershell
git add tools/validate-superpowers-workflow tests/superpowers-workflow-regression.cjs package.json
git commit -m "test: add superpowers workflow guard"
```

Expected: 提交只包含验证器、测试入口和 npm script。

## Task 2: 迁移关键历史到 Superpowers 快照

**Files:**
- Create: `docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md`

- [ ] **Step 1: 创建历史快照文档**

Create `docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md`:

```markdown
# Puerts WebGL / Godot WebGL Direct A 阶段历史快照

## 来源

本快照迁移自旧 OSpec active change `align-godot-bridge-with-puerts-webgl` 的最终状态。旧 OSpec 运行结构在迁移完成后删除，后续流程以 Superpowers 文档为准。

## 最终结论

Puerts Basketball A 阶段已经以 `godot-webgl-direct` 路线通过 Gate 3 和 Gate 4 自动化验收。最终验收要求 Godot Renderer 直接输出到小游戏 canvas，不能用小游戏 JS/canvas 重绘或 marker fallback 冒充直出结果。

## 关键提交

- `81da71b feat: pass basketball direct renderer gate`
- `50a870c docs: record basketball final acceptance`
- `88fc09c docs: record direct renderer full verification`
- `8cb22e9 docs: design superpowers workflow migration`

## Gate 1 验证

- `npm run check`：exit code `0`
- `npm test`：exit code `0`
- `npm run test:puerts-basketball-port`：exit code `0`
- `npm run test:godot-basketball`：exit code `0`

## Gate 2 验证

- `npm run test:wechat-godot-template-gate`：exit code `0`
- 覆盖 Godot Web/WASM export、微信小游戏打包、WASM 兼容诊断和 Godot Web 小游戏模板校验。
- 模板经验：微信 WebGL uniform 限制会同时影响 `SceneShaderGLES3` 和 `CanvasShaderGLES3`，因此 Godot Web 小游戏模板需要 shader source profile 裁剪。

## Gate 3 验证

- `npm run test:wechat-basketball-direct-diagnostic`：exit code `0`
- 最新复验记录：`Puerts Basketball WeChat runtime gate passed: 1589 log(s)`
- 关键条件：`rendererRuntimeReport.renderStrategy=godot-webgl-direct`、`profileName=basketball`、`godotStarted=true`、`godotRenderBlocked=false`、`directVisualPresent=true`、`shaderFailures=[]`、`programLinkFailures=[]`。

## Gate 4 验证

- `npm run test:wechat-basketball-final-acceptance`：exit code `0`
- 最终报告：`status=passed`、`received=1580`、`fatalCount=0`、`abortRejectionCount=0`、`papiBasketballSmokePassedCount=2`。
- Renderer 报告：`godotRenderBlocked=false`、`blockedReason=null`、`webglVersion=webgl1`、`directVisualPresent=true`。
- 截图证据：`visualMode=godot-direct`、`markerFallbackAccepted=false`、`orangeMarkerPixels=484`、`lightCyanDirectPixels=345`、`courtFieldDirectPixels=38092`。

## 已落地能力

- Puerts-style `papi.*` ABI、`Scope`、`ValueRef`、`ObjectMapper`、`ClassRegister` 和生成 wrapper 基线。
- Godot GDScript dispatcher 覆盖对象创建、属性、方法、资源、场景、单例、信号和扩展 Variant。
- 微信小游戏包支持 `headless-canvas-validation`、`godot-webgl-direct` 和 `custom-renderer` 策略。
- Puerts Basketball TS 迁移入口、Godot `JsBehaviourHost` 等价层和 Godot 3D Basketball 场景基线。
- Godot Renderer 直出验证锚点与 `DirectVisualOverlay`，用于微信截图 gate 识别真实 Godot 输出。

## 未完成事项

- Basketball 相机、比例、篮筐碰撞、球 prefab 参数和触发器位置仍需继续对齐 Puerts Unity 示例。
- 真机证据包仍需在设备上采集并用 `npm run validate:wechat-device-evidence` 校验。
- 抖音和其他小游戏平台属于后续独立阶段。
- 全导出接口自动化测试需要等商业功能完整后统一生成。
- 若后续继续强化 Renderer 路线，必须保持 Godot Renderer 直出原则，不能退回小游戏 JS/canvas 重绘。
```

- [ ] **Step 2: 运行验证器确认仍因旧结构失败**

Run:

```powershell
npm run test:superpowers-workflow
```

Expected: FAIL。历史快照相关错误消失，但 `.ospec`、`changes` 和旧文档引用仍失败。

- [ ] **Step 3: Commit**

Run:

```powershell
git add docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md
git commit -m "docs: migrate ospec history snapshot"
```

Expected: 提交只包含历史快照。

## Task 3: 改写项目 AI 入口为 Superpowers

**Files:**
- Modify: `SKILL.md`
- Modify: `SKILL.index.json`
- Create: `for-ai/README.md`
- Create: `for-ai/superpowers-workflow.md`
- Delete: `for-ai/ai-guide.md`
- Delete: `for-ai/development-guide.md`
- Delete: `for-ai/execution-protocol.md`
- Delete: `for-ai/naming-conventions.md`
- Delete: `for-ai/skill-conventions.md`
- Delete: `for-ai/workflow-conventions.md`

- [ ] **Step 1: 改写 SKILL.md**

Replace `SKILL.md` with:

```markdown
---
name: JsBradge
title: "JsBradge 项目"
tags: ["superpowers", "project", "godot", "typescript", "wechat-minigame", "binding"]
---

# JsBradge

## 项目目标

JsBradge 的最终目标是构建 Puerts/uLua 风格的商业化 Godot JS Binding：TypeScript/JavaScript 运行在小游戏宿主 JS VM 中，通过桥接层调用 Godot Web 侧 API，并支持微信、抖音等主流小游戏平台。

## 当前主线

- 不依赖 GodotJS/V8 作为脚本运行时。
- 不满足于窄业务命令桥。
- 主线采用 Puerts-style 商业桥接：先建立 JS 宿主 ABI/runtime、`Scope`、`ValueRef`、`ObjectMapper`、`ClassRegister`、Godot 类型注册和生成 wrapper，再推进小游戏平台验收。
- Puerts 源码和小游戏公开边界参考 `docs/project/puerts-minigame-source-audit.md`。
- 微信平台兼容层优先对齐 Puerts 公开边界，不探测、不包装微信内部 `Reporter`、`thirdErrorReport` 或 `errorReport`。
- 最终 Basketball 验收必须是 Godot Renderer 直出，不能用小游戏 JS/canvas 重绘或 marker fallback 冒充。

## Superpowers 工作流

- 本项目不再使用 OSpec。
- 新需求先使用 Superpowers brainstorming，形成中文设计规格。
- 设计规格写入 `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`。
- 实现前使用 Superpowers writing-plans，计划写入 `docs/superpowers/plans/YYYY-MM-DD-<topic>.md`。
- 执行实现时优先使用 Superpowers subagent-driven-development；任务紧密耦合时使用 executing-plans。
- 声称完成前必须使用 verification-before-completion，并记录实际运行过的命令、exit code 和关键结构化证据。
- 分支收尾使用 finishing-a-development-branch。

## 分支策略

- 本次 OSpec 到 Superpowers 迁移完成后合并回 `main`。
- 合并后默认直接在 `main` 上开发，通过清晰提交记录管理演进。
- 只有高风险实验、大规模重构或需要长期隔离的工作才临时创建 `codex/*` 分支。

## 验收入口

- 静态检查：`npm run check`
- 主回归：`npm test`
- Godot Basketball headless：`npm run test:godot-basketball`
- 微信 Basketball 最终验收：`npm run test:wechat-basketball-final-acceptance`
- Superpowers 流程守卫：`npm run test:superpowers-workflow`

## 导航

- 项目知识：`docs/project/`
- Superpowers 设计规格：`docs/superpowers/specs/`
- Superpowers 实施计划：`docs/superpowers/plans/`
- Superpowers 历史快照：`docs/superpowers/history/`
- Puerts 参考源码：`puerts/`
```

- [ ] **Step 2: 替换 for-ai 文档**

Delete:

```text
for-ai/ai-guide.md
for-ai/development-guide.md
for-ai/execution-protocol.md
for-ai/naming-conventions.md
for-ai/skill-conventions.md
for-ai/workflow-conventions.md
```

Create `for-ai/README.md`:

```markdown
# AI 协作入口

本目录只保留项目级 AI 协作补充说明。主流程以根目录 `SKILL.md` 和 `docs/superpowers/` 为准。

## 当前规则

- 文档默认使用中文。
- 新需求先进入 Superpowers brainstorming。
- 设计通过后写 Superpowers implementation plan。
- 实现完成前必须运行实际验证命令，不用推测结果代替证据。
- 单人项目默认在 `main` 上开发；只有高风险实验才临时开 `codex/*` 分支。
```

Create `for-ai/superpowers-workflow.md`:

```markdown
# Superpowers 工作流

## 需求到实现

1. 使用 brainstorming 澄清目标、边界和验收标准。
2. 将设计写入 `docs/superpowers/specs/`。
3. 用户 review 设计通过后，使用 writing-plans 写入 `docs/superpowers/plans/`。
4. 执行计划时按任务提交，保持验证记录和代码提交对应。

## 验证要求

- 声称完成前必须运行能证明该结论的命令。
- 关键命令包括 `npm run check`、`npm test`、`npm run test:godot-basketball`、`npm run test:wechat-basketball-final-acceptance`。
- 涉及流程迁移时必须运行 `npm run test:superpowers-workflow`。

## 项目原则

- Puerts 方案是小游戏平台迁移的参考主线。
- 最终渲染验收必须坚持 Godot Renderer 直出。
- 不能用小游戏 JS/canvas 重绘冒充 Godot Renderer 输出。
```

- [ ] **Step 3: 替换 SKILL.index.json**

Replace `SKILL.index.json` with:

```json
{
  "version": "2.0",
  "generated": "2026-05-23T00:00:00.000Z",
  "workflow": "superpowers",
  "defaultBranch": "main",
  "entrypoints": {
    "project": "SKILL.md",
    "aiGuide": "for-ai/README.md",
    "workflow": "for-ai/superpowers-workflow.md"
  },
  "superpowers": {
    "specs": [
      "docs/superpowers/specs/2026-05-22-godot-renderer-first-puerts-basketball-design.md",
      "docs/superpowers/specs/2026-05-23-replace-ospec-with-superpowers-design.md"
    ],
    "plans": [
      "docs/superpowers/plans/2026-05-22-godot-webgl-direct-puerts-basketball.md",
      "docs/superpowers/plans/2026-05-23-replace-ospec-with-superpowers.md"
    ],
    "history": [
      "docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md"
    ]
  }
}
```

- [ ] **Step 4: 运行流程验证确认仍因旧结构失败**

Run:

```powershell
npm run test:superpowers-workflow
```

Expected: FAIL。`SKILL.md`、`for-ai`、`SKILL.index.json` 相关错误消失，但 `.ospec`、`changes` 或项目文档旧引用仍失败。

- [ ] **Step 5: Commit**

Run:

```powershell
git add SKILL.md SKILL.index.json for-ai
git commit -m "docs: switch ai guidance to superpowers"
```

Expected: 提交包含项目 AI 入口迁移。

## Task 4: 清理项目文档中的旧流程引用

**Files:**
- Modify: `docs/project/tech-stack.md`
- Modify: `docs/project/puerts-style-implementation-plan.md`
- Modify: `godot-js-bridge-demo/README.md`

- [ ] **Step 1: 更新技术栈文档**

In `docs/project/tech-stack.md`, replace the old process bullet with:

```markdown
- Superpowers：中文设计规格、实施计划、执行验证和分支收尾流程。
```

- [ ] **Step 2: 更新 Puerts 实施计划头部**

In `docs/project/puerts-style-implementation-plan.md`, replace the old associated-change header with:

```markdown
> 关联 Superpowers 规格: `docs/superpowers/specs/2026-05-22-godot-renderer-first-puerts-basketball-design.md`
> 关联 Superpowers 计划: `docs/superpowers/plans/2026-05-22-godot-webgl-direct-puerts-basketball.md`
> 创建日期: 2026-05-21
> 状态: A 阶段 Gate 4 已通过，后续事项见 Superpowers 历史快照
```

- [ ] **Step 3: 更新 Godot demo README**

In `godot-js-bridge-demo/README.md`, replace the current phase paragraph with:

```markdown
当前工程已经承载 Puerts-style Godot bridge、Basketball 3D 验收场景和微信小游戏导出验证。后续协议、平台扩展和渲染能力继续通过 Superpowers 规格与实施计划推进。
```

- [ ] **Step 4: 运行流程验证确认只剩旧目录失败**

Run:

```powershell
npm run test:superpowers-workflow
```

Expected: FAIL。失败项只剩 `.ospec` 和 `changes` 目录存在。

- [ ] **Step 5: Commit**

Run:

```powershell
git add docs/project/tech-stack.md docs/project/puerts-style-implementation-plan.md godot-js-bridge-demo/README.md
git commit -m "docs: remove active ospec references"
```

Expected: 提交只包含项目文档引用清理。

## Task 5: 删除旧 OSpec 运行结构

**Files:**
- Delete: `.ospec/`
- Delete: `changes/`

- [ ] **Step 1: 安全确认删除目标**

Run:

```powershell
$root = (Resolve-Path ".").Path
$targets = @((Resolve-Path ".ospec").Path, (Resolve-Path "changes").Path)
foreach ($target in $targets) {
  if (-not $target.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to delete outside repo: $target"
  }
  Write-Host "delete target verified: $target"
}
```

Expected: 输出两个位于仓库内的绝对路径。

- [ ] **Step 2: 删除旧目录**

Run:

```powershell
$root = (Resolve-Path ".").Path
$targets = @((Resolve-Path ".ospec").Path, (Resolve-Path "changes").Path)
foreach ($target in $targets) {
  if (-not $target.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to delete outside repo: $target"
  }
}
foreach ($target in $targets) {
  Remove-Item -LiteralPath $target -Recurse -Force
}
```

Expected: `.ospec/` 和 `changes/` 从工作树移除。

- [ ] **Step 3: 运行流程验证确认通过**

Run:

```powershell
npm run test:superpowers-workflow
```

Expected: PASS，输出 `Superpowers workflow validation passed.`

- [ ] **Step 4: Commit**

Run:

```powershell
git add -A .ospec changes
git commit -m "chore: remove ospec workflow directories"
```

Expected: 提交删除旧 OSpec 运行结构。

## Task 6: 全量验证迁移结果

**Files:**
- Read: `SKILL.md`
- Read: `docs/superpowers/history/2026-05-23-puerts-webgl-a-stage-snapshot.md`
- Read: `.generated-checks/wechat-devtools-runtime-log.json`

- [ ] **Step 1: 运行旧流程指令扫描**

Run:

```powershell
rg -n "ospec verify|ospec archive|ospec index|ospec plugins|OSpec change|changes/active|changes\\active|\\.ospec/" SKILL.md SKILL.index.json for-ai docs/project godot-js-bridge-demo package.json
```

Expected: 无输出，exit code `1`。如果出现输出，必须修正文档后重跑。

- [ ] **Step 2: 运行流程守卫**

Run:

```powershell
npm run test:superpowers-workflow
```

Expected: exit code `0`。

- [ ] **Step 3: 运行核心静态与主回归**

Run:

```powershell
npm run check
npm test
```

Expected: 两条命令 exit code 均为 `0`。

- [ ] **Step 4: 运行 Godot Basketball headless 验证**

Run:

```powershell
npm run test:godot-basketball
```

Expected: exit code `0`，输出 `Godot Puerts Basketball migration headless validation passed.`

- [ ] **Step 5: 运行微信 Basketball 最终验收**

Run:

```powershell
npm run test:wechat-basketball-final-acceptance
```

Expected: exit code `0`，输出 `Puerts Basketball final WeChat direct-renderer acceptance passed.`

- [ ] **Step 6: 确认工作树干净**

Run:

```powershell
git status --short --branch
```

Expected: 只显示当前分支名，没有未提交文件。

## Task 7: 合并回 main 并切换后续开发主线

**Files:**
- Git branch state only

- [ ] **Step 1: 确认当前分支和待合并提交**

Run:

```powershell
git branch --show-current
git log --oneline main..HEAD
```

Expected: 当前分支为 `codex/godot-webgl-direct-puerts-basketball`，输出包含本轮迁移提交和 Basketball Gate 提交。

- [ ] **Step 2: 切换到 main**

Run:

```powershell
git checkout main
```

Expected: 成功切换到 `main`。

- [ ] **Step 3: 合并迁移分支**

Run:

```powershell
git merge codex/godot-webgl-direct-puerts-basketball
```

Expected: merge 成功，保留提交历史。

- [ ] **Step 4: 在 main 上运行合并后验证**

Run:

```powershell
npm run test:superpowers-workflow
npm run check
npm test
```

Expected: 三条命令 exit code 均为 `0`。

- [ ] **Step 5: 删除本地迁移分支**

Run:

```powershell
git branch -d codex/godot-webgl-direct-puerts-basketball
```

Expected: 分支删除成功。后续默认在 `main` 上开发。

## 自检

- Spec 覆盖：本计划覆盖 Superpowers 唯一流程、历史快照、旧目录删除、文档引用清理、验证命令和合并回 `main`。
- 占位符扫描：计划中没有未展开的占位任务；每个代码/文档创建步骤都给出了目标内容。
- 类型一致性：验证脚本、npm script 和验收命令名称在所有任务中保持一致，统一使用 `test:superpowers-workflow`。
