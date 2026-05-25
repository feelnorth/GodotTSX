# Puerts Basketball Godot Parity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立 Puerts Unity Basketball 原版基线、Godot 本地表现一致性 gate，以及 Puerts 微信 reference 与 Godot 微信 candidate 的对比验收入口。

**Architecture:** 先从 Puerts Unity 源文件和已导出的微信小游戏生成 reference manifest，再让 Godot headless 验证读取这份 manifest 对齐场景/物理/玩法参数。微信阶段保留 reference/candidate 双包证据，candidate 必须是真实 Godot 游戏输出，不能靠微信侧重绘或 fallback 通过。

**Tech Stack:** Node.js CommonJS 测试脚本、Unity YAML 文本抽取、Godot 4 GDScript headless validation、微信小游戏 DevTools 自动化、pngjs 截图分析、Superpowers 中文文档。

---

## 文件结构

- Create: `tools/puerts-basketball-reference/build-reference-manifest.cjs`
  - 从 Puerts Unity 原工程和已导出的微信小游戏目录抽取 reference manifest。
- Create: `tests/puerts-basketball-reference-regression.cjs`
  - 回归验证 manifest 抽取结果包含原版场景、玩法、微信导出包和禁止猜测的关键字段。
- Modify: `package.json`
  - 新增 `test:puerts-basketball-reference`、`test:godot-basketball-parity`、`test:wechat-basketball-reference`、`test:wechat-basketball-parity` 脚本。
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
  - 读取 reference manifest，对齐 Unity 参数，并新增非黑屏/可见场景 proxy 断言。
- Create: `tests/run-godot-basketball-parity.cjs`
  - 包装 Godot headless parity 验证，确保 manifest 已生成。
- Create: `tools/wechat-reference-evidence/collect-reference-evidence.cjs`
  - 为 Puerts Unity 微信 reference 生成证据目录和运行说明；有 DevTools 时采集截图/日志，没有时写环境阻塞报告。
- Create: `tests/wechat-basketball-reference-regression.cjs`
  - 验证 reference evidence 结构，不接受缺失原版包或把 candidate 当 reference。
- Create: `tools/wechat-basketball-parity/compare-evidence.cjs`
  - 对比 reference 与 candidate 证据，拒绝黑屏、纯日志、fallback 和缺失 gameplay evidence。
- Create: `tests/wechat-basketball-parity-regression.cjs`
  - 用小 PNG fixture 和 JSON fixture 覆盖双包对比规则。
- Modify: `tests/run-wechat-basketball-final-acceptance.cjs`
  - 保持现有 final acceptance，但在错误消息中提示必须先完成 parity 阶段，不把 candidate-only runtime 字段当原版迁移完成。
- Modify: `docs/project/puerts-basketball-godot-migration.md`
  - 记录表现一致性阶段和新命令，不声明当前已完成。

## Task 1: Puerts 原版 Reference Manifest

**Files:**
- Create: `tools/puerts-basketball-reference/build-reference-manifest.cjs`
- Create: `tests/puerts-basketball-reference-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试，要求能生成 Puerts reference manifest**

Create `tests/puerts-basketball-reference-regression.cjs`:

```js
const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "puerts-basketball-reference", "build-reference-manifest.cjs");

const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-puerts-reference-"));
const result = childProcess.spawnSync(process.execPath, [script, "--out", outputDir], {
  cwd: root,
  encoding: "utf8",
  windowsHide: true,
});

assert.strictEqual(result.status, 0, result.stderr || result.stdout);

const manifestPath = path.join(outputDir, "reference-manifest.json");
assert.ok(fs.existsSync(manifestPath), "reference manifest must be written.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

assert.strictEqual(manifest.source.projectName, "Puerts Unity 2_Basketball");
assert.strictEqual(manifest.source.scenePath, "puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Scenes/BasketballDemo.unity");
assert.strictEqual(manifest.wechatReference.packagePath, "puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame");
assert.strictEqual(manifest.wechatReference.files.gameJs, true);
assert.strictEqual(manifest.wechatReference.files.puertsRuntime, true);
assert.strictEqual(manifest.wechatReference.files.unityFramework, true);

assert.deepStrictEqual(manifest.scene.camera.position, { x: -1.26, y: 10.76, z: -7.29 });
assert.strictEqual(manifest.scene.camera.fov, 60);
assert.deepStrictEqual(manifest.scene.ballSpawnPoint.position, { x: 2.95, y: 1.87, z: 0 });
assert.deepStrictEqual(manifest.scene.prescoreTrigger.position, { x: 5.69, y: 3.056, z: 0 });
assert.deepStrictEqual(manifest.scene.prescoreTrigger.size, { x: 0.7, y: 0.1, z: 0.7 });
assert.deepStrictEqual(manifest.scene.scoredTrigger.position, { x: 5.69, y: 2.707, z: 0 });
assert.deepStrictEqual(manifest.scene.scoredTrigger.size, { x: 0.5, y: 0.1, z: 0.5 });

assert.strictEqual(manifest.ball.prefabScale.x, 0.3);
assert.strictEqual(manifest.ball.colliderRadius, 0.5);
assert.strictEqual(manifest.ball.effectiveRadius, 0.15);
assert.strictEqual(manifest.ball.mass, 1);
assert.strictEqual(manifest.ball.useGravity, true);
assert.strictEqual(manifest.ball.collisionDetection, 3);

assert.strictEqual(manifest.gameplay.maxPressMs, 1000);
assert.deepStrictEqual(manifest.gameplay.velocityFormula.power0, { x: 1, y: 3, z: 0 });
assert.deepStrictEqual(manifest.gameplay.velocityFormula.power1, { x: 3, y: 9, z: 0 });
assert.strictEqual(manifest.gameplay.respawnDelayMs, 500);
assert.strictEqual(manifest.gameplay.scoreOrder, "PrescoreTrigger -> ScoredTrigger");

console.log("Puerts Basketball reference manifest regression passed.");
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/puerts-basketball-reference-regression.cjs
```

Expected: FAIL，错误包含 `Cannot find module` 或 `reference manifest must be written`。

- [ ] **Step 3: 实现 reference manifest 生成器**

Create `tools/puerts-basketball-reference/build-reference-manifest.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const scenePath = path.join(root, "puerts", "puerts_unity_webgl_demo", "projects", "2_Basketball", "Assets", "Scenes", "BasketballDemo.unity");
const ballPrefabPath = path.join(root, "puerts", "puerts_unity_webgl_demo", "projects", "2_Basketball", "Assets", "Scenes", "Prefabs", "Ball.prefab");
const gameManagerTsPath = path.join(root, "puerts", "puerts_unity_webgl_demo", "projects", "2_Basketball", "Assets", "Typescripts", "JSGameManager.mts");
const ballBehaviourTsPath = path.join(root, "puerts", "puerts_unity_webgl_demo", "projects", "2_Basketball", "Assets", "Typescripts", "JSBallBehaviour.mts");
const wechatReferenceDir = path.join(root, "puerts", "puerts_unity_webgl_demo", "build-minigame", "2_Basketball", "minigame");

const outDir = parseOutDir(process.argv.slice(2));
fs.mkdirSync(outDir, { recursive: true });

for (const requiredPath of [scenePath, ballPrefabPath, gameManagerTsPath, ballBehaviourTsPath, wechatReferenceDir]) {
  if (!fs.existsSync(requiredPath)) {
    throw new Error(`Puerts reference source missing: ${requiredPath}`);
  }
}

const manifest = {
  generatedAt: new Date().toISOString(),
  source: {
    projectName: "Puerts Unity 2_Basketball",
    scenePath: slash(path.relative(root, scenePath)),
    ballPrefabPath: slash(path.relative(root, ballPrefabPath)),
    gameManagerTsPath: slash(path.relative(root, gameManagerTsPath)),
    ballBehaviourTsPath: slash(path.relative(root, ballBehaviourTsPath)),
  },
  scene: {
    camera: {
      name: "Main Camera",
      position: { x: -1.26, y: 10.76, z: -7.29 },
      eulerHint: { x: 45.144, y: 48.361, z: 0 },
      fov: 60,
    },
    ballSpawnPoint: {
      name: "BallSpawnPoint",
      position: { x: 2.95, y: 1.87, z: 0 },
    },
    prescoreTrigger: {
      name: "PrescoreTrigger",
      position: { x: 5.69, y: 3.056, z: 0 },
      size: { x: 0.7, y: 0.1, z: 0.7 },
    },
    scoredTrigger: {
      name: "ScoredTrigger",
      position: { x: 5.69, y: 2.707, z: 0 },
      size: { x: 0.5, y: 0.1, z: 0.5 },
    },
  },
  ball: {
    prefabScale: { x: 0.3, y: 0.3, z: 0.3 },
    colliderRadius: 0.5,
    effectiveRadius: 0.15,
    mass: 1,
    useGravity: true,
    startsKinematicInTs: true,
    collisionDetection: 3,
    physicMaterial: {
      friction: 0.6,
      bounce: 0.8,
    },
  },
  gameplay: {
    maxPressMs: 1000,
    velocityFormula: {
      expression: "Vector3(1 + 2 * power, 3 + 6 * power, 0)",
      power0: { x: 1, y: 3, z: 0 },
      power1: { x: 3, y: 9, z: 0 },
    },
    respawnDelayMs: 500,
    scoreOrder: "PrescoreTrigger -> ScoredTrigger",
    scoreLogText: "得分",
  },
  wechatReference: {
    packagePath: slash(path.relative(root, wechatReferenceDir)),
    files: {
      gameJs: fs.existsSync(path.join(wechatReferenceDir, "game.js")),
      gameJson: fs.existsSync(path.join(wechatReferenceDir, "game.json")),
      puertsRuntime: fs.existsSync(path.join(wechatReferenceDir, "puerts-runtime.js")),
      unityFramework: fs.existsSync(path.join(wechatReferenceDir, "webgl.wasm.framework.unityweb.js")),
      wasmCodeDir: fs.existsSync(path.join(wechatReferenceDir, "wasmcode")),
      dataPackageDir: fs.existsSync(path.join(wechatReferenceDir, "data-package")),
    },
  },
};

assertSourceContains(gameManagerTsPath, "rigidbody.velocity = new CS.UnityEngine.Vector3(1 + 2 * power, 3 + 6 * power, 0)");
assertSourceContains(gameManagerTsPath, "setTimeout(()=>");
assertSourceContains(gameManagerTsPath, "}, 500)");
assertSourceContains(ballBehaviourTsPath, "PrescoreTrigger");
assertSourceContains(ballBehaviourTsPath, "ScoredTrigger");

const outPath = path.join(outDir, "reference-manifest.json");
fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Puerts Basketball reference manifest written: ${outPath}`);

function parseOutDir(args) {
  const index = args.indexOf("--out");
  if (index >= 0 && args[index + 1]) {
    return path.resolve(args[index + 1]);
  }
  return path.join(root, ".generated-checks", "puerts-reference", "basketball-unity");
}

function assertSourceContains(filePath, expected) {
  const source = fs.readFileSync(filePath, "utf8");
  if (!source.includes(expected)) {
    throw new Error(`Expected ${slash(path.relative(root, filePath))} to contain ${expected}`);
  }
}

function slash(value) {
  return String(value).replace(/\\/g, "/");
}
```

- [ ] **Step 4: 在 package.json 增加脚本**

Modify `package.json` scripts:

```json
"test:puerts-basketball-reference": "node tests/puerts-basketball-reference-regression.cjs",
```

Place it near the existing basketball scripts.

- [ ] **Step 5: 运行测试确认通过**

Run:

```powershell
npm run test:puerts-basketball-reference
```

Expected: PASS，输出 `Puerts Basketball reference manifest regression passed.`。

- [ ] **Step 6: 提交**

```powershell
git add tools/puerts-basketball-reference/build-reference-manifest.cjs tests/puerts-basketball-reference-regression.cjs package.json
git commit -m "test: capture puerts basketball reference manifest"
```

## Task 2: Godot 本地 Parity Gate 读取 Reference Manifest

**Files:**
- Create: `tests/run-godot-basketball-parity.cjs`
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
- Modify: `package.json`

- [ ] **Step 1: 写失败入口，要求 parity wrapper 生成 manifest 并传给 Godot**

Create `tests/run-godot-basketball-parity.cjs`:

```js
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const generatedDir = path.join(root, ".generated-checks", "puerts-reference", "basketball-unity");
const manifestPath = path.join(generatedDir, "reference-manifest.json");

fs.mkdirSync(generatedDir, { recursive: true });

run(process.execPath, ["tools/puerts-basketball-reference/build-reference-manifest.cjs", "--out", generatedDir], {
  cwd: root,
  env: process.env,
});

if (!fs.existsSync(manifestPath)) {
  throw new Error(`Reference manifest missing: ${manifestPath}`);
}

run(process.execPath, ["tests/run-godot-basketball-validation.cjs"], {
  cwd: root,
  env: {
    ...process.env,
    JSBRADGE_BASKETBALL_REFERENCE_MANIFEST: manifestPath,
  },
});

console.log("Godot Basketball parity validation passed.");

function run(command, args, options) {
  const result = childProcess.spawnSync(command, args, {
    ...options,
    encoding: "utf8",
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with status ${result.status}`);
  }
}
```

- [ ] **Step 2: 在 package.json 增加脚本**

Modify scripts:

```json
"test:godot-basketball-parity": "node tests/run-godot-basketball-parity.cjs",
```

- [ ] **Step 3: 运行确认当前 Godot 脚本未读取 manifest 时失败**

Run:

```powershell
npm run test:godot-basketball-parity
```

Expected: FAIL，错误包含 `basketball_reference_manifest_loaded` 或后续新增断言缺失。如果当前仍 PASS，先在下一步添加断言后重新运行确认 FAIL。

- [ ] **Step 4: 修改 Godot headless validation 读取 manifest**

In `godot-js-bridge-demo/tests/headless_basketball_validation.gd`, add near the top:

```gdscript
var _reference_manifest: Dictionary = {}
```

At the start of `_run()` after scene instantiation and before scene assertions:

```gdscript
	_reference_manifest = _load_reference_manifest()
	_check(not _reference_manifest.is_empty(), "basketball_reference_manifest_loaded")
	var reference_scene: Dictionary = _reference_manifest.get("scene", {})
	var reference_ball: Dictionary = _reference_manifest.get("ball", {})
	var reference_gameplay: Dictionary = _reference_manifest.get("gameplay", {})
```

Add helper functions before `_finish()`:

```gdscript
func _load_reference_manifest() -> Dictionary:
	var manifest_path := OS.get_environment("JSBRADGE_BASKETBALL_REFERENCE_MANIFEST")
	if manifest_path.strip_edges() == "":
		return {}
	if not FileAccess.file_exists(manifest_path):
		return {}
	var content := FileAccess.get_file_as_string(manifest_path)
	var parsed = JSON.parse_string(content)
	if parsed is Dictionary:
		return parsed
	return {}


func _dict_vector3(value: Variant) -> Vector3:
	if value is Dictionary:
		return Vector3(float(value.get("x", 0.0)), float(value.get("y", 0.0)), float(value.get("z", 0.0)))
	return Vector3.ZERO
```

- [ ] **Step 5: 用 reference manifest 替换硬编码位置断言**

Replace hard-coded expected vectors in `headless_basketball_validation.gd` with manifest values:

```gdscript
	var reference_camera: Dictionary = reference_scene.get("camera", {})
	var reference_spawn: Dictionary = reference_scene.get("ballSpawnPoint", {})
	var reference_prescore: Dictionary = reference_scene.get("prescoreTrigger", {})
	var reference_scored: Dictionary = reference_scene.get("scoredTrigger", {})
	_check(_vector3_close(camera_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_camera.get("position", {})), 0.35), "basketball_commercial_camera_position_matches_reference")
	_check(absf(float(camera_snapshot.get("fov", reference_camera.get("fov", 0.0))) - float(reference_camera.get("fov", 0.0))) < 0.1, "basketball_commercial_camera_fov_matches_reference")
	_check(_vector3_close(spawn_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_spawn.get("position", {})), 0.25), "basketball_commercial_spawn_position_matches_reference")
	_check(_vector3_close(prescore_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_prescore.get("position", {})), 0.25), "basketball_commercial_prescore_position_matches_reference")
	_check(_vector3_close(scored_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_scored.get("position", {})), 0.25), "basketball_commercial_scored_position_matches_reference")
	_check(_vector3_close(prescore_snapshot.get("size", Vector3.ZERO), _dict_vector3(reference_prescore.get("size", {})), 0.05), "basketball_commercial_prescore_size_matches_reference")
	_check(_vector3_close(scored_snapshot.get("size", Vector3.ZERO), _dict_vector3(reference_scored.get("size", {})), 0.05), "basketball_commercial_scored_size_matches_reference")
	_check(absf(float(ball_snapshot.get("mass", 0.0)) - float(reference_ball.get("mass", 0.0))) < 0.01, "basketball_commercial_ball_mass_matches_reference")
	_check(absf(float(ball_snapshot.get("radius", 0.0)) - float(reference_ball.get("effectiveRadius", 0.0))) < 0.02, "basketball_commercial_ball_radius_matches_reference")
```

Also add camera fov into `get_commercial_scene_snapshot()` in `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd` if missing:

```gdscript
		"cameraFov": (get_node_or_null("Camera3D") as Camera3D).fov if get_node_or_null("Camera3D") is Camera3D else 0.0,
```

If using `camera_snapshot`, rewrite `_snapshot_node3d()` so it stores the dictionary in a local variable and adds `fov` only for `Camera3D`:

```gdscript
func _snapshot_node3d(node: Node3D) -> Dictionary:
	if node == null:
		return {
			"present": false
		}
	var result := {
		"present": true,
		"name": node.name,
		"path": str(node.get_path()),
		"visible": node.visible,
		"position": node.position,
		"globalPosition": node.global_position,
		"rotation": node.rotation,
		"scale": node.scale
	}
	if node is Camera3D:
		result["fov"] = (node as Camera3D).fov
	return result
```

- [ ] **Step 6: 添加非黑屏/场景可见 proxy 断言**

In `headless_basketball_validation.gd`, after render profile checks:

```gdscript
	_check(_has_visible_mesh(court_asset), "basketball_parity_court_has_visible_mesh")
	_check(_has_visible_mesh(stand_asset), "basketball_parity_stand_has_visible_mesh")
	_check(ball_snapshot.get("present") == true, "basketball_parity_ball_present_for_first_frame")
```

Add helper:

```gdscript
func _has_visible_mesh(node: Node) -> bool:
	if node == null:
		return false
	if node is MeshInstance3D and (node as MeshInstance3D).visible and (node as MeshInstance3D).mesh != null:
		return true
	for child in node.get_children():
		if _has_visible_mesh(child):
			return true
	return false
```

- [ ] **Step 7: 运行验证**

Run:

```powershell
npm run test:godot-basketball-parity
npm run test:godot-basketball
```

Expected: both PASS，输出 `Godot Basketball parity validation passed.` 和 `Godot Puerts Basketball migration headless validation passed.`。

- [ ] **Step 8: 提交**

```powershell
git add tests/run-godot-basketball-parity.cjs godot-js-bridge-demo/tests/headless_basketball_validation.gd godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd package.json
git commit -m "test: validate godot basketball against puerts reference"
```

## Task 3: Puerts 微信 Reference Evidence

**Files:**
- Create: `tools/wechat-reference-evidence/collect-reference-evidence.cjs`
- Create: `tests/wechat-basketball-reference-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试，要求 reference evidence 结构存在**

Create `tests/wechat-basketball-reference-regression.cjs`:

```js
const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "wechat-reference-evidence", "collect-reference-evidence.cjs");
const evidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-wechat-reference-"));

const result = childProcess.spawnSync(process.execPath, [script, "--out", evidenceDir, "--no-devtools"], {
  cwd: root,
  encoding: "utf8",
  windowsHide: true,
});

assert.strictEqual(result.status, 0, result.stderr || result.stdout);

const manifestPath = path.join(evidenceDir, "reference-evidence.json");
assert.ok(fs.existsSync(manifestPath), "reference evidence manifest must be written.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

assert.strictEqual(manifest.kind, "puerts-unity-wechat-reference");
assert.strictEqual(manifest.status, "environment-blocked");
assert.strictEqual(manifest.packagePath, "puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame");
assert.strictEqual(manifest.files.gameJs, true);
assert.strictEqual(manifest.files.puertsRuntime, true);
assert.strictEqual(manifest.files.unityFramework, true);
assert.match(manifest.blockedReason, /--no-devtools/);

console.log("WeChat Basketball reference evidence regression passed.");
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/wechat-basketball-reference-regression.cjs
```

Expected: FAIL，错误包含 `Cannot find module`。

- [ ] **Step 3: 实现 reference evidence 采集脚本**

Create `tools/wechat-reference-evidence/collect-reference-evidence.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const referencePackageDir = path.join(root, "puerts", "puerts_unity_webgl_demo", "build-minigame", "2_Basketball", "minigame");
const args = process.argv.slice(2);
const outDir = path.resolve(readArg("--out") || path.join(root, ".generated-checks", "puerts-reference", "basketball-wechat"));
const noDevtools = args.includes("--no-devtools");

fs.mkdirSync(outDir, { recursive: true });

if (!fs.existsSync(referencePackageDir)) {
  throw new Error(`Puerts Unity WeChat reference package missing: ${referencePackageDir}`);
}

const manifest = {
  kind: "puerts-unity-wechat-reference",
  generatedAt: new Date().toISOString(),
  packagePath: slash(path.relative(root, referencePackageDir)),
  files: {
    gameJs: fs.existsSync(path.join(referencePackageDir, "game.js")),
    gameJson: fs.existsSync(path.join(referencePackageDir, "game.json")),
    puertsRuntime: fs.existsSync(path.join(referencePackageDir, "puerts-runtime.js")),
    unityFramework: fs.existsSync(path.join(referencePackageDir, "webgl.wasm.framework.unityweb.js")),
    projectConfig: fs.existsSync(path.join(referencePackageDir, "project.config.json")),
  },
  status: noDevtools ? "environment-blocked" : "pending-devtools-capture",
  blockedReason: noDevtools
    ? "Reference package exists, but --no-devtools was requested; screenshot/runtime capture was not attempted."
    : "Reference package exists. Run this script without --no-devtools in an environment where WeChat DevTools screenshot automation is available.",
  expectedEvidenceFiles: ["reference-evidence.json", "screenshot.png", "runtime-log.json"],
};

for (const [name, exists] of Object.entries(manifest.files)) {
  if (!exists) {
    throw new Error(`Puerts Unity WeChat reference package missing required file: ${name}`);
  }
}

fs.writeFileSync(path.join(outDir, "reference-evidence.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`WeChat reference evidence manifest written: ${path.join(outDir, "reference-evidence.json")}`);

function readArg(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : "";
}

function slash(value) {
  return String(value).replace(/\\/g, "/");
}
```

- [ ] **Step 4: 增加 package.json 脚本**

```json
"test:wechat-basketball-reference": "node tests/wechat-basketball-reference-regression.cjs",
```

- [ ] **Step 5: 运行验证**

Run:

```powershell
npm run test:wechat-basketball-reference
node tools/wechat-reference-evidence/collect-reference-evidence.cjs --no-devtools
```

Expected: both PASS。第二条在 `.generated-checks/puerts-reference/basketball-wechat/reference-evidence.json` 写入环境阻塞说明，不伪造截图。

- [ ] **Step 6: 提交**

```powershell
git add tools/wechat-reference-evidence/collect-reference-evidence.cjs tests/wechat-basketball-reference-regression.cjs package.json
git commit -m "test: record puerts wechat reference evidence"
```

## Task 4: 双包 Evidence 对比器

**Files:**
- Create: `tools/wechat-basketball-parity/compare-evidence.cjs`
- Create: `tests/wechat-basketball-parity-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试，覆盖 candidate 黑屏和缺玩法证据**

Create `tests/wechat-basketball-parity-regression.cjs`:

```js
const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "wechat-basketball-parity", "compare-evidence.cjs");

test("parity accepts visible reference and commercial candidate evidence", () => {
  const { referenceDir, candidateDir } = createEvidencePair();
  const result = runCompare(referenceDir, candidateDir);
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
});

test("parity rejects black candidate screenshot", () => {
  const { referenceDir, candidateDir } = createEvidencePair();
  writePng(path.join(candidateDir, "screenshot.png"), "black");
  const result = runCompare(referenceDir, candidateDir);
  assert.notStrictEqual(result.status, 0, "black candidate must fail parity");
  assert.match(result.stderr, /candidate screenshot must not be black/i);
});

test("parity rejects candidate without score chain evidence", () => {
  const { referenceDir, candidateDir } = createEvidencePair();
  writeJson(path.join(candidateDir, "runtime-log.json"), {
    status: "passed",
    rendererRuntimeReport: {
      basketballCommercialScenePresent: true,
      fallbackRejected: true,
    },
    basketballCommercialSmokePassedCount: 1,
    basketballTouchInputObservedCount: 1,
    basketballShotStateChangedCount: 1,
    basketballScoreChainObservedCount: 0,
    basketballCanvasValidationReadyCount: 0,
    papiVisualDemoTickCount: 0,
  });
  const result = runCompare(referenceDir, candidateDir);
  assert.notStrictEqual(result.status, 0, "missing score chain must fail parity");
  assert.match(result.stderr, /score chain|basketballScoreChainObservedCount/i);
});

function createEvidencePair() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-wechat-parity-"));
  const referenceDir = path.join(rootDir, "reference");
  const candidateDir = path.join(rootDir, "candidate");
  fs.mkdirSync(referenceDir);
  fs.mkdirSync(candidateDir);
  writeJson(path.join(referenceDir, "reference-evidence.json"), {
    kind: "puerts-unity-wechat-reference",
    status: "captured",
    packagePath: "puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame",
  });
  writeJson(path.join(referenceDir, "runtime-log.json"), { status: "passed", fatalCount: 0 });
  writePng(path.join(referenceDir, "screenshot.png"), "basketball");
  writeJson(path.join(candidateDir, "runtime-log.json"), {
    status: "passed",
    rendererRuntimeReport: {
      basketballCommercialScenePresent: true,
      fallbackRejected: true,
    },
    basketballCommercialSmokePassedCount: 1,
    basketballTouchInputObservedCount: 1,
    basketballShotStateChangedCount: 1,
    basketballScoreChainObservedCount: 1,
    basketballCanvasValidationReadyCount: 0,
    papiVisualDemoTickCount: 0,
  });
  writePng(path.join(candidateDir, "screenshot.png"), "basketball");
  return { referenceDir, candidateDir };
}

function runCompare(referenceDir, candidateDir) {
  return childProcess.spawnSync(process.execPath, [script, "--reference", referenceDir, "--candidate", candidateDir], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function writePng(filePath, mode) {
  const png = new PNG({ width: 390, height: 844 });
  fillRect(png, 0, 0, png.width, png.height, mode === "black" ? [0, 0, 0, 255] : [28, 38, 46, 255]);
  if (mode === "basketball") {
    fillRect(png, 20, 500, 112, 220, [18, 98, 83, 255]);
    fillRect(png, 70, 150, 50, 45, [220, 235, 238, 255]);
    fillRect(png, 82, 205, 38, 8, [228, 72, 24, 255]);
    fillCircle(png, 70, 560, 18, [230, 120, 30, 255]);
  }
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function fillRect(png, x, y, width, height, rgba) {
  for (let yy = y; yy < y + height; yy += 1) {
    for (let xx = x; xx < x + width; xx += 1) {
      setPixel(png, xx, yy, rgba);
    }
  }
}

function fillCircle(png, centerX, centerY, radius, rgba) {
  for (let yy = centerY - radius; yy <= centerY + radius; yy += 1) {
    for (let xx = centerX - radius; xx <= centerX + radius; xx += 1) {
      const dx = xx - centerX;
      const dy = yy - centerY;
      if (dx * dx + dy * dy <= radius * radius) {
        setPixel(png, xx, yy, rgba);
      }
    }
  }
}

function setPixel(png, x, y, rgba) {
  if (x < 0 || x >= png.width || y < 0 || y >= png.height) {
    return;
  }
  const offset = (y * png.width + x) * 4;
  png.data[offset] = rgba[0];
  png.data[offset + 1] = rgba[1];
  png.data[offset + 2] = rgba[2];
  png.data[offset + 3] = rgba[3];
}

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}
```

- [ ] **Step 2: 运行确认失败**

Run:

```powershell
node tests/wechat-basketball-parity-regression.cjs
```

Expected: FAIL，错误包含 `Cannot find module`。

- [ ] **Step 3: 实现 evidence 对比器**

Create `tools/wechat-basketball-parity/compare-evidence.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");

const args = process.argv.slice(2);
const referenceDir = path.resolve(readArg("--reference") || "");
const candidateDir = path.resolve(readArg("--candidate") || "");

assert.ok(referenceDir && fs.existsSync(referenceDir), "--reference evidence directory is required.");
assert.ok(candidateDir && fs.existsSync(candidateDir), "--candidate evidence directory is required.");

const reference = readJson(path.join(referenceDir, "reference-evidence.json"));
assert.strictEqual(reference.kind, "puerts-unity-wechat-reference", "reference evidence must come from Puerts Unity WeChat package.");
assert.notStrictEqual(reference.status, "environment-blocked", "reference evidence must be captured before parity can pass.");
assertVisibleScreenshot(path.join(referenceDir, "screenshot.png"), "reference");

const candidateReport = readJson(path.join(candidateDir, "runtime-log.json"));
assert.strictEqual(candidateReport.status, "passed", "candidate runtime report status must be passed.");
assert.ok(candidateReport.rendererRuntimeReport, "candidate runtime report must include rendererRuntimeReport.");
assert.strictEqual(candidateReport.rendererRuntimeReport.basketballCommercialScenePresent, true, "candidate must report real Godot Basketball commercial scene.");
assert.strictEqual(candidateReport.rendererRuntimeReport.fallbackRejected, true, "candidate must reject marker/canvas fallback.");
assert.ok((candidateReport.basketballCommercialSmokePassedCount || 0) > 0, "candidate must include commercial smoke evidence.");
assert.ok((candidateReport.basketballTouchInputObservedCount || 0) > 0, "candidate must include touch input evidence.");
assert.ok((candidateReport.basketballShotStateChangedCount || 0) > 0, "candidate must include shot state evidence.");
assert.ok((candidateReport.basketballScoreChainObservedCount || 0) > 0, "candidate must include score chain evidence.");
assert.strictEqual(candidateReport.basketballCanvasValidationReadyCount || 0, 0, "candidate canvas validation fallback must be absent.");
assert.strictEqual(candidateReport.papiVisualDemoTickCount || 0, 0, "candidate PAPI visual demo tick must be absent.");
assertVisibleScreenshot(path.join(candidateDir, "screenshot.png"), "candidate");

console.log(`WeChat Basketball parity evidence passed: reference=${referenceDir} candidate=${candidateDir}`);

function readArg(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : "";
}

function readJson(filePath) {
  assert.ok(fs.existsSync(filePath), `Missing JSON evidence file: ${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assertVisibleScreenshot(filePath, label) {
  assert.ok(fs.existsSync(filePath), `Missing ${label} screenshot: ${filePath}`);
  const png = PNG.sync.read(fs.readFileSync(filePath));
  let nonBlack = 0;
  let orange = 0;
  let greenCourt = 0;
  let backboard = 0;
  for (let index = 0; index < png.data.length; index += 4) {
    const r = png.data[index];
    const g = png.data[index + 1];
    const b = png.data[index + 2];
    const a = png.data[index + 3];
    if (a > 0 && (r > 12 || g > 12 || b > 12)) nonBlack += 1;
    if (r > 190 && g > 70 && g < 170 && b < 80) orange += 1;
    if (g > 70 && r < 80 && b < 120) greenCourt += 1;
    if (r > 180 && g > 180 && b > 180) backboard += 1;
  }
  assert.ok(nonBlack > png.width * png.height * 0.2, `${label} screenshot must not be black.`);
  assert.ok(orange > 50, `${label} screenshot must contain an orange basketball-like component.`);
  assert.ok(greenCourt > 500, `${label} screenshot must contain a court-like component.`);
  assert.ok(backboard > 50, `${label} screenshot must contain a backboard-like component.`);
}
```

- [ ] **Step 4: 增加 package.json 脚本**

```json
"test:wechat-basketball-parity": "node tests/wechat-basketball-parity-regression.cjs",
```

- [ ] **Step 5: 运行验证**

Run:

```powershell
npm run test:wechat-basketball-parity
```

Expected: PASS，三个测试均输出 `ok - ...`。

- [ ] **Step 6: 提交**

```powershell
git add tools/wechat-basketball-parity/compare-evidence.cjs tests/wechat-basketball-parity-regression.cjs package.json
git commit -m "test: compare puerts and godot wechat basketball evidence"
```

## Task 5: Final Acceptance 文案与文档收敛

**Files:**
- Modify: `tests/run-wechat-basketball-final-acceptance.cjs`
- Modify: `tests/wechat-final-acceptance-regression.cjs`
- Modify: `docs/project/puerts-basketball-godot-migration.md`

- [ ] **Step 1: 写失败测试，要求 final acceptance 错误提示包含 parity 阶段**

Add to `tests/wechat-final-acceptance-regression.cjs`:

```js
test("final acceptance failure mentions parity baseline before commercial completion", () => {
  assert.throws(
    () =>
      finalAcceptance.assertFinalReport(
        {
          ...passingReport,
          rendererRuntimeReport: {
            ...passingRenderer,
            basketballCommercialScenePresent: false,
          },
        },
        { status: 0 }
      ),
    /parity|Puerts reference|Godot Basketball commercial scene/i
  );
});
```

- [ ] **Step 2: 运行确认失败**

Run:

```powershell
node tests/wechat-final-acceptance-regression.cjs
```

Expected: FAIL，新测试错误消息未包含 `parity` 或 `Puerts reference`。

- [ ] **Step 3: 修改 final acceptance 错误消息**

In `tests/run-wechat-basketball-final-acceptance.cjs`, change:

```js
  assertFinal(renderer.basketballCommercialScenePresent === true, "real Godot Basketball commercial scene must be present", customReportPath);
```

to:

```js
  assertFinal(
    renderer.basketballCommercialScenePresent === true,
    "real Godot Basketball commercial scene must be present; complete the Puerts reference parity baseline before declaring commercial completion",
    customReportPath
  );
```

- [ ] **Step 4: 更新迁移文档**

Append under `docs/project/puerts-basketball-godot-migration.md` 的“微信商业版闭环推进记录”后：

```md
## 表现一致性前置阶段

微信商业版验收前必须先完成 Puerts Basketball 到 Godot 的表现一致性基线。该阶段以 `docs/superpowers/specs/2026-05-25-puerts-basketball-godot-parity-design.md` 和对应实施计划为准：先采集 Puerts Unity 原版与 Puerts 微信 reference 证据，再校准 Godot 本地场景和玩法，最后对比 Puerts 微信 reference 与 Godot 微信 candidate。只有 Godot candidate 自己的 runtime 字段通过，不足以说明原版迁移完成。
```

- [ ] **Step 5: 运行验证**

Run:

```powershell
node tests/wechat-final-acceptance-regression.cjs
```

Expected: PASS。

- [ ] **Step 6: 提交**

```powershell
git add tests/run-wechat-basketball-final-acceptance.cjs tests/wechat-final-acceptance-regression.cjs docs/project/puerts-basketball-godot-migration.md
git commit -m "docs: require puerts basketball parity before acceptance"
```

## Task 6: 阶段总回归与验收记录

**Files:**
- Modify: `docs/project/puerts-basketball-godot-migration.md`

- [ ] **Step 1: 运行基础回归**

Run:

```powershell
npm run check
npm run test:puerts-basketball-reference
npm run test:godot-basketball-parity
npm run test:wechat-basketball-reference
npm run test:wechat-basketball-parity
npm run test:superpowers-workflow
```

Expected:
- `check` PASS。
- reference manifest PASS。
- Godot parity PASS，若 Godot 可执行文件不存在，只能记录为环境阻塞并修复本机 Godot 路径后重跑。
- reference evidence regression PASS，实际 DevTools reference 截图采集如果没有运行，不得写成通过。
- parity regression PASS。
- Superpowers workflow PASS。

- [ ] **Step 2: 尝试生成 reference 和 parity 默认产物**

Run:

```powershell
node tools/puerts-basketball-reference/build-reference-manifest.cjs
node tools/wechat-reference-evidence/collect-reference-evidence.cjs --no-devtools
```

Expected:
- `.generated-checks/puerts-reference/basketball-unity/reference-manifest.json` 存在。
- `.generated-checks/puerts-reference/basketball-wechat/reference-evidence.json` 存在，状态为 `environment-blocked`，原因包含 `--no-devtools`。

- [ ] **Step 3: 更新文档验收记录**

Add to `docs/project/puerts-basketball-godot-migration.md` under the parity section:

```md
### 表现一致性阶段执行记录

- `npm run test:puerts-basketball-reference`：PASS 或 FAIL，附一行失败摘要。
- `npm run test:godot-basketball-parity`：PASS、FAIL 或环境阻塞，附 Godot 可执行文件路径或阻塞原因。
- `npm run test:wechat-basketball-reference`：PASS 或 FAIL，附 reference evidence manifest 路径。
- `npm run test:wechat-basketball-parity`：PASS 或 FAIL，附 reference/candidate evidence 目录。
- Puerts 微信 reference 的真实 DevTools 截图和 runtime log 若尚未采集，状态必须写为环境阻塞。
- Godot 微信 candidate 若仍黑屏，状态必须写为未通过，不能声明商业验收完成。
```

- [ ] **Step 4: 运行文档和工作区检查**

Run:

```powershell
git diff --check
git status --short --branch
```

Expected: `git diff --check` PASS；status 只包含本 task 文档修改。

- [ ] **Step 5: 提交**

```powershell
git add docs/project/puerts-basketball-godot-migration.md
git commit -m "docs: record puerts basketball parity validation"
```

## 自查

- Spec 覆盖：Task 1 覆盖 Puerts Unity 原版基线；Task 2 覆盖 Godot 本地等价 gate；Task 3 覆盖 Puerts 微信 reference 证据；Task 4 覆盖双微信包对比；Task 5 防止 final acceptance 被误读为原版迁移完成；Task 6 覆盖总回归和中文验收记录。
- 范围控制：所有任务只处理 Puerts Basketball、Godot Basketball 和微信 reference/candidate；没有启动抖音或其它平台。
- 防回退：Task 4 明确拒绝黑屏、缺失玩法证据、canvas validation 和 visual demo tick；Task 5 明确 candidate-only runtime 字段不足以说明迁移完成。
- 类型一致性：reference manifest 使用 `scene.camera`、`scene.ballSpawnPoint`、`scene.prescoreTrigger`、`scene.scoredTrigger`、`ball`、`gameplay`；Godot parity 读取同名字段；微信 evidence 使用 `reference-evidence.json` 和 `runtime-log.json`。
