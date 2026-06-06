# Commercial MiniGame Resource No Default Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 商业微信/抖音小游戏打包时，TS 业务资源缺失或编译后为空必须硬失败，不能生成默认 visual 资源。

**Architecture:** `buildMiniGameJsResources` 保留非商业开发模式的默认资源行为；新增 `commercial: true` 路径，商业模式下缺少 sourceDir 或没有 JS 输出立即抛错。微信/抖音打包工具显式传入 `commercial: true`，测试覆盖 RED/GREEN。

**Tech Stack:** Node.js CommonJS 工具、`node:assert` 回归测试、现有 npm 门禁。

---

### Task 1: 商业资源构建器门禁

**Files:**
- Modify: `tests/commercial-package-boundary-regression.cjs`
- Modify: `tools/build-minigame-js-resources/build-minigame-js-resources.cjs`

- [ ] **Step 1: Write the failing test**

在 `tests/commercial-package-boundary-regression.cjs` 中引入 `buildMiniGameJsResources`，新增断言：

```js
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

assert.throws(
  () => buildMiniGameJsResources({
    root,
    sourceDir: path.join(tempRoot, "missing-commercial-resources"),
    outputDir: path.join(tempRoot, "commercial-output"),
    commercial: true,
  }),
  /Commercial mini-game JS resources source directory is missing/,
);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:commercial-boundary`

Expected: FAIL，因为当前构建器会写入默认 visual resource。

- [ ] **Step 3: Write minimal implementation**

在 `buildMiniGameJsResources` 中读取 `options.commercial === true`。当 sourceDir 不存在或 `resources.length === 0` 时，商业模式抛错；非商业模式保持原行为。

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:commercial-boundary`

Expected: PASS。

### Task 2: 微信/抖音打包接入商业模式

**Files:**
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tests/validate-douyin-minigame-package.cjs`

- [ ] **Step 1: Write failing package assertions**

在微信/抖音包校验里断言 `jsbradge.minigame-resources.json` 包含：

```js
commercial: true
defaultResourceGenerated: false
```

- [ ] **Step 2: Run package validation to verify it fails**

Run: `node tests/validate-wechat-minigame-package.cjs`

Expected: FAIL，manifest 尚无这些字段。

- [ ] **Step 3: Pass commercial option and write manifest fields**

微信/抖音打包调用 `buildMiniGameJsResources({ ..., commercial: true })`，构建器在 manifest 中写入 `commercial` 与 `defaultResourceGenerated`。

- [ ] **Step 4: Rebuild and validate packages**

Run:

```powershell
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
```

Expected: PASS。

### Task 3: 总门禁

**Files:**
- No source changes unless verification finds a regression.

- [ ] **Step 1: Run commercial gate**

Run: `npm run test:commercial`

Expected: PASS。

- [ ] **Step 2: Commit and final current-state gate**

Run:

```powershell
git add tests/commercial-package-boundary-regression.cjs tools/build-minigame-js-resources/build-minigame-js-resources.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs tools/package-douyin-minigame/package-douyin-minigame.cjs tests/validate-wechat-minigame-package.cjs tests/validate-douyin-minigame-package.cjs docs/superpowers/plans/2026-06-06-commercial-minigame-resource-no-default.md
git commit -m "test: forbid default minigame resources in commercial packages"
npm run test:commercial-final-current-state
git push origin main:master
```

Expected: commit 成功，最终当前状态门禁 PASS，推送成功。
