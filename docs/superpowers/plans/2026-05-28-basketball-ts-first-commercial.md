# Basketball TS-first Commercial Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Basketball 微信商业验收主链路由 Puerts-style TypeScript 驱动，Godot 只做真实场景/物理/PAPI 宿主，微信侧只做平台适配。

**Architecture:** 先用防回退测试钉住边界，再把 `tools/package-wechat-minigame` 中 Basketball runtime smoke 的直接 `shoot_ball`、`record_prescore`、`record_score` shortcut 改成 TS behaviour host 的 touch/update/trigger 链路。TS 层增加结构化业务事件，Godot headless 继续验证真实场景和 PAPI 服务，但文案与断言区分“PAPI 服务可用”和“TS 商业玩法链路通过”。

**Tech Stack:** Node.js 回归测试、TypeScript Puerts-style behaviour、Godot 4 GDScript headless validation、微信小游戏 packaging runtime、Superpowers 中文文档。

---

## 文件结构

- Modify: `tests/validate-wechat-minigame-package.cjs`
  - 增加 Basketball commercial package 防回退断言，禁止 runtime smoke 直接调用 Godot `shoot_ball` 和直接调用 score shortcut。
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  - 移除 Basketball runtime smoke 的 `shoot_ball`、`record_prescore`、`record_score` shortcut，改为 touch/update/trigger 事件驱动 TS behaviour。
  - 增加 TS-first runtime evidence 日志。
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
  - 给 `GodotBasketballContext` 增加可选 `recordEvent`，供 TS 业务层输出结构化证据。
- Modify: `sample-game/puerts-basketball/JSGameManager.ts`
  - 在 TS 发球和重生时输出 `basketball-ts-shot`、`basketball-ts-respawn-scheduled`、`basketball-ts-ball-spawned`。
- Modify: `sample-game/puerts-basketball/JSBallBehaviour.ts`
  - 在 TS 预得分和得分链路输出 `basketball-ts-prescore`、`basketball-ts-score`。
- Modify: `tests/puerts-basketball-port-regression.mjs`
  - 增加 TS 业务事件回归，证明发球、重生、得分证据来自 TS behaviour。
- Modify: `tests/run-wechat-devtools-runtime-log.cjs`
  - 统计并要求 TS-first 事件计数。
- Modify: `tests/run-wechat-basketball-final-acceptance.cjs`
  - final acceptance 增加 TS-first 事件门槛。
- Modify: `tests/wechat-final-acceptance-regression.cjs`
  - 增加缺失 TS-first 事件时失败的回归测试。
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
  - 调整断言命名/覆盖，明确 `shoot_ball` 只是 PAPI 服务能力，不作为 commercial TS-first 玩法证据。
- Modify: `docs/project/puerts-basketball-godot-migration.md`
  - 记录 TS-first 切片状态和验收命令。

## Task 1: 防回退测试禁止微信 runtime 玩法 shortcut

**Files:**
- Modify: `tests/validate-wechat-minigame-package.cjs`

- [ ] **Step 1: 写失败测试，扫描生成的 `game.js`**

在 `tests/validate-wechat-minigame-package.cjs` 中找到读取 `game.js` 或 package manifest 的区域，新增一个 Basketball commercial policy 断言函数。如果文件中已有 `assertBasketball...` 结构，把下面函数放在同一区域，并从主流程调用：

```js
function assertBasketballTsFirstRuntime(gameJs, manifest) {
  const profileName = manifest && manifest.profile && manifest.profile.name;
  if (profileName !== "basketball") {
    return;
  }
  const policy = manifest.profile.commercialPolicy || {};
  assert.strictEqual(policy.puertsTsOwnsBusinessLogic, true, "Basketball commercial profile must declare TS-owned business logic.");
  assert.doesNotMatch(
    gameJs,
    /method:\s*["']shoot_ball["']/,
    "Basketball WeChat runtime smoke must not call Godot shoot_ball directly; use TS touch/update behaviour instead.",
  );
  assert.doesNotMatch(
    gameJs,
    /method:\s*["']record_prescore["']/,
    "Basketball WeChat runtime smoke must not call record_prescore directly; use JSBallBehaviour trigger events instead.",
  );
  assert.doesNotMatch(
    gameJs,
    /method:\s*["']record_score["']/,
    "Basketball WeChat runtime smoke must not call record_score directly; use JSBallBehaviour trigger events instead.",
  );
}
```

主流程里应读取：

```js
const gameJs = fs.readFileSync(path.join(packageDir, "game.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "jsbradge.package.json"), "utf8"));
assertBasketballTsFirstRuntime(gameJs, manifest);
```

如果变量名不同，沿用现有变量名，不新增重复读取。

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:wechat-basketball-package
```

Expected: FAIL，错误包含 `must not call Godot shoot_ball directly`。这是红灯，证明当前测试抓到了微信 runtime shortcut。

- [ ] **Step 3: 提交前不改实现**

此任务只负责红灯测试，不提交。进入 Task 2 后一起改到绿灯。

## Task 2: 微信 runtime smoke 改为 TS behaviour 链路

**Files:**
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`

- [ ] **Step 1: 修改 `runBasketballPapiRuntimeSmoke()`，移除直接发球和直接计分**

在 `createBasketballPapiSmokeSource()` 生成的 runtime 字符串中，删除这三段直接玩法调用：

```js
callPapiSmoke("papi.object.call", {
  target: handles.manager,
  method: "shoot_ball",
  args: [0.75]
});
```

```js
callPapiSmoke("papi.object.call", {
  target: handles.manager,
  method: "record_prescore",
  args: [spawnedBall]
});
callPapiSmoke("papi.object.call", {
  target: handles.manager,
  method: "record_score",
  args: [spawnedBall]
});
```

保留 `papi.node.get`、`get_game_state`、`get_render_profile_snapshot`，它们属于状态读取和 PAPI 服务验证。

- [ ] **Step 2: 增加通过 TS touch/update 发球的 helper**

在 `runBasketballTouchInputSmoke(handles)` 中，让它返回 shot 前后的 state，而不是只记录 touch 事件。把函数结尾改成：

```js
      .then(function assertSecondUpdate(result) {
        assertBehaviourUpdateResult(result, "second touch update");
        const shotState = callPapiSmoke("papi.object.call", {
          target: handles.manager,
          method: "get_game_state",
          args: []
        });
        const velocity = shotState && shotState.ballVelocity;
        if (!shotState || shotState.ballFrozen !== false || !velocity || velocity.__godotType !== "Vector3" || Number(velocity.y || 0) <= 3) {
          throw new Error("Basketball TS touch/update chain did not launch the current ball.");
        }
        recordRuntimeLog("info", "basketball-touch-input-observed", {
          profile: "basketball",
          source: "wechat-touch-to-puerts-host"
        });
        recordRuntimeLog("info", "basketball-shot-state-changed", {
          profile: "basketball",
          source: "puerts-ts-behaviour",
          ballFrozen: shotState.ballFrozen,
          ballVelocity: velocity
        });
        return shotState;
      });
```

- [ ] **Step 3: 增加通过 TS trigger_enter 计分的 helper**

在 `createBasketballPapiSmokeSource()` 的 runtime 字符串中，新增 helper：

```js
  function runBasketballTsScoreSmoke(handles, beforeScore) {
    const behaviourHost = root.__jsbradgeGodotJsBehaviourHost;
    if (!behaviourHost || typeof behaviourHost.dispatchEvent !== "function") {
      throw new Error("Basketball behaviour host is missing for score smoke.");
    }
    const ballHandle = findBasketballBallBehaviourHandle();
    if (!ballHandle) {
      throw new Error("Basketball score smoke could not find a JSBallBehaviour instance.");
    }
    return Promise.resolve()
      .then(function dispatchPrescoreTrigger() {
        return behaviourHost.dispatchEvent({
          type: "godot.behaviour.trigger_enter",
          payload: {
            handle: ballHandle,
            other: { __godotType: "ObjectRef", handle: "prescore_trigger", className: "Area3D" }
          }
        });
      })
      .then(function dispatchScoreTrigger() {
        return behaviourHost.dispatchEvent({
          type: "godot.behaviour.trigger_enter",
          payload: {
            handle: ballHandle,
            other: { __godotType: "ObjectRef", handle: "scored_trigger", className: "Area3D" }
          }
        });
      })
      .then(function assertScoreChain() {
        const scoredState = callPapiSmoke("papi.object.call", {
          target: handles.manager,
          method: "get_game_state",
          args: []
        });
        const afterScore = scoredState && scoredState.score;
        if (
          !scoredState ||
          typeof beforeScore !== "number" ||
          !Number.isFinite(beforeScore) ||
          typeof afterScore !== "number" ||
          !Number.isFinite(afterScore) ||
          afterScore <= beforeScore
        ) {
          throw new Error("Basketball TS trigger chain did not increase score.");
        }
        recordRuntimeLog("info", "basketball-score-chain-observed", {
          profile: "basketball",
          source: "puerts-ts-behaviour",
          ballHandle: ballHandle,
          beforeScore: beforeScore,
          afterScore: afterScore
        });
        return scoredState;
      });
  }

  function findBasketballBallBehaviourHandle() {
    const behaviourHost = root.__jsbradgeGodotJsBehaviourHost;
    const snapshot = behaviourHost && behaviourHost.snapshot;
    const handles = snapshot && Array.isArray(snapshot.handles) ? snapshot.handles : [];
    for (const handle of handles) {
      const text = String(handle || "");
      if (text !== "basketball_manager" && text.indexOf("basketball_ball_") === 0) {
        return text;
      }
    }
    for (const handle of handles) {
      const text = String(handle || "");
      if (text !== "basketball_manager" && text.toLowerCase().indexOf("ball") >= 0) {
        return text;
      }
    }
    return "";
  }
```

- [ ] **Step 4: 串联 TS touch 和 TS score smoke**

把 `runBasketballPapiRuntimeSmoke()` 中原来的 `return runBasketballTouchInputSmoke(handles).then(function finishBasketballSmoke() { ... })` 改成：

```js
      const renderProfile = callPapiSmoke("papi.object.call", {
        target: handles.manager,
        method: "get_render_profile_snapshot",
        args: []
      });

      return runBasketballTouchInputSmoke(handles)
        .then(function runScoreSmoke(shotState) {
          const beforeScore = initialState.score;
          return runBasketballTsScoreSmoke(handles, beforeScore).then(function finishBasketballSmoke(scoredState) {
            const velocity = shotState && shotState.ballVelocity;
            recordRuntimeLog("info", "basketball-commercial-smoke-passed", {
              profile: "basketball",
              source: "puerts-ts-first",
              managerHandle: handles.manager,
              initialState: initialState,
              shotState: shotState,
              scoredState: scoredState,
              renderProfile: renderProfile
            });
            root.__jsbradgePapiSmoke = {
              status: "passed",
              profile: "basketball",
              completedAt: Date.now(),
              operations: 5,
              managerHandle: handles.manager,
              ballVelocity: velocity,
              tsFirst: true
            };
            recordRuntimeLog("info", "papi-basketball-smoke-passed", root.__jsbradgePapiSmoke);
            recordRuntimeLog("info", "papi-smoke-passed", root.__jsbradgePapiSmoke);
          });
        });
```

- [ ] **Step 5: 运行 package gate 确认转绿**

Run:

```powershell
npm run test:wechat-basketball-package
```

Expected: PASS，并且 `tests/validate-wechat-minigame-package.cjs` 不再发现 `method: "shoot_ball"`、`method: "record_prescore"`、`method: "record_score"`。

- [ ] **Step 6: 提交**

```powershell
git add tests/validate-wechat-minigame-package.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs
git commit -m "test: require ts-first basketball wechat smoke"
```

## Task 3: TS 业务事件证据

**Files:**
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
- Modify: `sample-game/puerts-basketball/JSGameManager.ts`
- Modify: `sample-game/puerts-basketball/JSBallBehaviour.ts`
- Modify: `tests/puerts-basketball-port-regression.mjs`

- [ ] **Step 1: 写失败测试，要求 TS 输出业务事件**

在 `tests/puerts-basketball-port-regression.mjs` 的 `context` 中增加事件数组：

```js
const businessEvents = [];
```

把 `context` 扩展为：

```js
const context = {
  bridge,
  input: { mouseDown: false, mouseUp: false, touchCount: 0 },
  now: () => currentNow,
  setTimeout(callback, ms) {
    scheduled.push({ callback, ms });
    return scheduled.length;
  },
  recordEvent(type, detail) {
    businessEvents.push({ type, detail });
  },
};
```

在发球、调度重生和 trigger 测试后新增断言：

```js
assert.ok(businessEvents.some(event => event.type === "basketball-ts-shot"), "TS shot event must be recorded.");
assert.ok(businessEvents.some(event => event.type === "basketball-ts-respawn-scheduled"), "TS respawn schedule event must be recorded.");
assert.ok(businessEvents.some(event => event.type === "basketball-ts-ball-spawned"), "TS ball spawn event must be recorded.");
assert.ok(businessEvents.some(event => event.type === "basketball-ts-prescore"), "TS prescore event must be recorded.");
assert.ok(businessEvents.some(event => event.type === "basketball-ts-score"), "TS score event must be recorded.");
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:puerts-basketball-port
```

Expected: FAIL，错误包含 `TS shot event must be recorded`。

- [ ] **Step 3: 扩展 TS context 类型**

在 `sample-game/puerts-basketball/Base/godot.ts` 的 `GodotBasketballContext` 中增加可选方法：

```ts
  readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
```

在 `createDefaultBasketballContext()` 中不需要实现它，保持可选。

- [ ] **Step 4: 在 `JSGameManager` 中记录 spawn、shot、respawn**

在 `JSGameManager` class 中增加 helper：

```ts
  protected recordEvent(type: string, detail?: Record<string, unknown>): void {
    if (typeof this.context.recordEvent === "function") {
      this.context.recordEvent(type, detail as never);
    }
  }
```

在 `spawnBall()` 末尾增加：

```ts
    this.recordEvent("basketball-ts-ball-spawned", {
      ball: this.currentBall.toVariant(),
    });
```

在 `shootBall(power)` 设置 velocity 后增加：

```ts
    this.recordEvent("basketball-ts-shot", {
      power,
      velocity: vector3(1 + 2 * power, 3 + 6 * power, 0),
      ball: this.currentBall.toVariant(),
    });
```

在 `setTimeout` 前增加：

```ts
    this.recordEvent("basketball-ts-respawn-scheduled", {
      delayMs: 500,
    });
```

- [ ] **Step 5: 在 `JSBallBehaviour` 中记录 prescore/score**

在 `JSBallBehaviour` 中增加：

```ts
  protected recordEvent(type: string, detail?: Record<string, unknown>): void {
    const context = JSGameManager.instance?.contextForEvents();
    if (context && typeof context.recordEvent === "function") {
      context.recordEvent(type, detail as never);
    }
  }
```

同时在 `JSGameManager` 增加公开方法：

```ts
  contextForEvents(): GodotBasketballContext {
    return this.context;
  }
```

在 `record_prescore` 调用后增加：

```ts
      this.recordEvent("basketball-ts-prescore", {
        ball: this._mb.toVariant(),
        trigger: trigger.toVariant(),
      });
```

在 `record_score` 调用后增加：

```ts
      this.recordEvent("basketball-ts-score", {
        ball: this._mb.toVariant(),
        trigger: trigger.toVariant(),
      });
```

- [ ] **Step 6: 运行 TS port 回归**

Run:

```powershell
npm run test:puerts-basketball-port
```

Expected: PASS，输出 `Puerts Basketball Godot TS port regression passed.`。

- [ ] **Step 7: 提交**

```powershell
git add sample-game/puerts-basketball/Base/godot.ts sample-game/puerts-basketball/JSGameManager.ts sample-game/puerts-basketball/JSBallBehaviour.ts tests/puerts-basketball-port-regression.mjs
git commit -m "feat: record basketball ts business events"
```

## Task 4: 微信 runtime 收集 TS-first 事件

**Files:**
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/run-wechat-devtools-runtime-log.cjs`
- Modify: `tests/run-wechat-basketball-final-acceptance.cjs`
- Modify: `tests/wechat-final-acceptance-regression.cjs`

- [ ] **Step 1: 在 package runtime context 中接入 `recordEvent`**

在 `createGodotJsBehaviourContext(bridge)` 返回对象中增加：

```js
      recordEvent: function recordBasketballTsEvent(type, detail) {
        recordRuntimeLog("info", String(type || "basketball-ts-event"), {
          profile: root.__jsbradgeMiniGameProfile && root.__jsbradgeMiniGameProfile.name,
          source: "puerts-ts-behaviour",
          detail: normalizeRuntimeLogValue(detail)
        });
      }
```

- [ ] **Step 2: 扩展 runtime log 统计**

在 `tests/run-wechat-devtools-runtime-log.cjs` 中找到：

```js
const basketballShotStateLogs = logs.filter(entry => entry && entry.source === "basketball-shot-state-changed");
const basketballScoreChainLogs = logs.filter(entry => entry && entry.source === "basketball-score-chain-observed");
```

附近新增：

```js
const basketballTsShotLogs = logs.filter(entry => entry && entry.source === "basketball-ts-shot");
const basketballTsPrescoreLogs = logs.filter(entry => entry && entry.source === "basketball-ts-prescore");
const basketballTsScoreLogs = logs.filter(entry => entry && entry.source === "basketball-ts-score");
```

在 result 字段中新增：

```js
result.basketballTsShotCount = basketballTsShotLogs.length;
result.basketballTsPrescoreCount = basketballTsPrescoreLogs.length;
result.basketballTsScoreCount = basketballTsScoreLogs.length;
```

在 basketball profile gate 中新增：

```js
if (isBasketballProfile() && basketballTsShotLogs.length === 0) {
  throw new Error(`WeChat simulator did not report basketball-ts-shot. See ${outputPath}`);
}
if (isBasketballProfile() && basketballTsPrescoreLogs.length === 0) {
  throw new Error(`WeChat simulator did not report basketball-ts-prescore. See ${outputPath}`);
}
if (isBasketballProfile() && basketballTsScoreLogs.length === 0) {
  throw new Error(`WeChat simulator did not report basketball-ts-score. See ${outputPath}`);
}
```

- [ ] **Step 3: final acceptance 增加 TS-first 门槛**

在 `tests/run-wechat-basketball-final-acceptance.cjs` 的 `assertFinalReport` 中增加：

```js
assertFinal((report.basketballTsShotCount || 0) > 0, "Basketball shot must be driven by Puerts TS behaviour", customReportPath);
assertFinal((report.basketballTsPrescoreCount || 0) > 0, "Basketball prescore must be driven by Puerts TS behaviour", customReportPath);
assertFinal((report.basketballTsScoreCount || 0) > 0, "Basketball score must be driven by Puerts TS behaviour", customReportPath);
```

- [ ] **Step 4: final acceptance regression 加红灯**

在 `tests/wechat-final-acceptance-regression.cjs` 的 passing report fixture 中增加：

```js
basketballTsShotCount: 1,
basketballTsPrescoreCount: 1,
basketballTsScoreCount: 1,
```

新增测试：

```js
test("final acceptance fails without TS-first basketball events", () => {
  const result = runFinalAcceptance({
    ...passingReport,
    basketballTsShotCount: 0,
  });
  assert.notStrictEqual(result.status, 0, "missing TS shot evidence must fail.");
  assert.match(result.stderr, /Puerts TS behaviour|basketballTsShotCount|TS/i);
});
```

- [ ] **Step 5: 运行回归**

Run:

```powershell
node tests/wechat-final-acceptance-regression.cjs
npm run test:wechat-basketball-package
```

Expected: both PASS。

- [ ] **Step 6: 提交**

```powershell
git add tools/package-wechat-minigame/package-wechat-minigame.cjs tests/run-wechat-devtools-runtime-log.cjs tests/run-wechat-basketball-final-acceptance.cjs tests/wechat-final-acceptance-regression.cjs
git commit -m "test: require basketball ts-first runtime evidence"
```

## Task 5: Godot 验证文案与文档收敛

**Files:**
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
- Modify: `docs/project/puerts-basketball-godot-migration.md`

- [ ] **Step 1: 调整 Godot headless 断言命名**

在 `godot-js-bridge-demo/tests/headless_basketball_validation.gd` 中保留 `shoot_ball` PAPI 服务验证，但把断言名从容易被理解成 commercial 玩法证据的名称改为 PAPI 服务名称。例如：

```gdscript
_check(shoot_result.get("ok") == true, "basketball_papi_service_shoot_ball_callable_for_local_validation")
```

把 velocity 断言命名为：

```gdscript
_check(state.get("ballFrozen") == false, "basketball_papi_service_shoot_ball_unfreezes_ball_for_local_validation")
_check(state.get("ballVelocity", {}).get("__godotType") == "Vector3", "basketball_papi_service_velocity_encoded")
_check(float(state.get("ballVelocity", {}).get("y", 0.0)) > 3.0, "basketball_papi_service_velocity_power_applied")
```

不要删除本地验证能力。

- [ ] **Step 2: 更新迁移文档**

在 `docs/project/puerts-basketball-godot-migration.md` 增加章节：

```md
## TS-first 商业玩法切片

Basketball commercial profile 的玩法验收以 `sample-game/puerts-basketball` 中的 Puerts-style TypeScript 为准。Godot `BasketballGameManager.gd` 保留真实场景、物理、PAPI 服务和本地验证入口，但微信商业验收不得用 `shoot_ball`、`record_prescore`、`record_score` 的平台/runtime shortcut 冒充 TS 玩法链路。

本阶段新增的 runtime 证据包括：
- `basketball-ts-shot`
- `basketball-ts-prescore`
- `basketball-ts-score`

微信 final acceptance 需要同时满足真实 Godot 3D 场景可见、TS touch/update 发球、TS trigger score 链路、无 fatal/error、无 canvas/marker/direct visual fallback。
```

- [ ] **Step 3: 运行本地 Godot 验证**

Run:

```powershell
npm run test:godot-basketball
npm run test:godot-basketball-parity
```

Expected: both PASS。

- [ ] **Step 4: 提交**

```powershell
git add godot-js-bridge-demo/tests/headless_basketball_validation.gd docs/project/puerts-basketball-godot-migration.md
git commit -m "docs: clarify basketball ts-first validation boundary"
```

## Task 6: 端到端验证与推送

**Files:**
- No source changes expected after this task unless verification finds a defect.

- [ ] **Step 1: 运行核心回归**

Run:

```powershell
npm run test:puerts-basketball-port
npm run test:godot-basketball
npm run test:godot-basketball-parity
npm run test:wechat-basketball-package
npm run test:wechat-basketball-parity
node tests/wechat-final-acceptance-regression.cjs
```

Expected: all PASS。

- [ ] **Step 2: 运行微信 runtime gate**

Run:

```powershell
$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'
$env:WECHAT_DEVTOOLS_VISUAL_MODE='godot-basketball-commercial'
$env:WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS='0'
$env:WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS='0'
$env:WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT='1'
$env:WECHAT_RUNTIME_POST_SMOKE_STABLE_WAIT_MS='8000'
$env:WECHAT_RUNTIME_LOG_WAIT_MS='180000'
$env:WECHAT_AUTOMATOR_LAUNCH_ATTEMPTS='2'
npm run test:wechat-basketball-runtime-log
```

Expected: PASS，报告包含：
- `status=passed`
- `fatalCount=0`
- `errors=0`
- `basketballTsShotCount > 0`
- `basketballTsPrescoreCount > 0`
- `basketballTsScoreCount > 0`

- [ ] **Step 3: 检查生成截图**

Open or inspect:

```powershell
Get-Item .generated-checks/wechat-devtools-console-runtime.png
```

Expected: 文件存在，截图中微信开发者工具模拟器显示真实 Godot Basketball 场景，不是黑屏或 marker/fallback。

- [ ] **Step 4: 清理与 diff 检查**

Run:

```powershell
git diff --check
git status --short --branch
```

Expected: `git diff --check` 无输出；工作区只包含本阶段预期提交后的干净状态，或只有 ignored `.generated-checks` 产物。

- [ ] **Step 5: 推送**

Run:

```powershell
git push origin main:master
```

Expected: push succeeds。

## 自查

- Spec coverage: Task 1/2 覆盖微信 runtime shortcut 防回退和 TS behaviour 链路；Task 3 覆盖 TS 业务事件；Task 4 覆盖 runtime/final acceptance 证据；Task 5 覆盖 Godot 本地验证边界和中文文档；Task 6 覆盖端到端验收和推送。
- Placeholder scan: 本计划不包含占位项；每个任务都有文件、步骤、命令和期望结果。
- Type consistency: TS context 使用 `recordEvent(type, detail)`；runtime log 使用 `basketball-ts-shot`、`basketball-ts-prescore`、`basketball-ts-score`；最终报告字段使用 `basketballTsShotCount`、`basketballTsPrescoreCount`、`basketballTsScoreCount`。
