# GDScript Runtime Convergence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将商业发布场景收敛为 TS 业务 + native/typed binding 运行时服务，禁止篮球发布链路依赖业务 GDScript。

**Architecture:** 先用门禁明确哪些 `.gd` 仍挂在发布场景，再把篮球场景服务迁到原生 `JsBradgeBasketballRuntimeService`，最后让 TS 脚本直接挂载发布节点并通过 typed binding 操作真实 Godot 对象。微信/抖音 Web 侧落到 Web typed ABI host，不能依赖 GDScript PAPI 热路径，也不能保留篮球业务 GDScript。

**Tech Stack:** TypeScript 5.6、Node.js CJS 测试工具、Godot 4.6 GDExtension C++、QuickJS-ng、V8、Godot Web/WASM、微信/抖音小游戏宿主、现有 `JsBradgeRuntime` typed binding。

---

## 文件结构

| 分组 | 文件 | 职责 |
| --- | --- | --- |
| 策略配置 | `tools/commercial-gdscript-boundary/commercial-scenes.json` | 定义商业发布场景、允许的 `.gd` 白名单、禁止脚本 |
| GDScript 边界门禁 | `tools/commercial-gdscript-boundary/scan-commercial-gdscript-boundary.cjs`、`tests/commercial-gdscript-boundary-regression.cjs` | 扫描 `.tscn` 是否挂载非白名单 `.gd` |
| TS 业务归属门禁 | `tests/basketball-business-ts-owned-regression.cjs` | 证明输入、发球、重生、计分属于 TS，而不是 GDScript |
| PAPI 热路径门禁 | `tests/no-papi-hotpath-commercial-scenes-regression.cjs` | 禁止商业发布场景用字符串 PAPI 热路径完成篮球业务 |
| 原生篮球服务 | `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h`、`native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp` | 提供球体创建、trigger 转发、真实物理对象服务 |
| 原生注册 | `native/jsbradge_runtime/godot/register_types.cpp`、`native/jsbradge_runtime/build/scons/runtime_sources.py` | 注册 `JsBradgeBasketballRuntimeService` 并加入构建 |
| TS 篮球业务 | `sample-game/puerts-basketball/JSGameManager.ts`、`sample-game/puerts-basketball/JSBallBehaviour.ts`、`sample-game/puerts-basketball/Base/godot.ts` | 继续承载输入、发球、重生、计分业务 |
| Godot TS 挂载脚本 | `godot-js-bridge-demo/scripts/ts/BasketballGameManager.ts` | Godot 编辑器/原生发布场景挂载 TS script slot |
| 商业场景 | `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`、`godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn` | 移除发布场景业务 `.gd`，改挂 native service 和 TS |
| Web typed ABI | `mini-game-host/shared-sdk/godot-typed-abi.js`、`wechat-host/`、`douyin-host/`、`web-wasm-side-module/` | 微信/抖音侧替代 GDScript PAPI 热路径 |
| 文档 | `docs/project/final-commercial-acceptance-index.md`、`docs/project/high-performance-runtime-commercial-acceptance.md` | 更新商业边界和验收索引 |
| 聚合脚本 | `package.json` | 新增并接入商业 GDScript 边界门禁 |

## Task 1: 发布场景 GDScript 边界门禁

**Files:**
- Create: `tools/commercial-gdscript-boundary/commercial-scenes.json`
- Create: `tools/commercial-gdscript-boundary/scan-commercial-gdscript-boundary.cjs`
- Create: `tests/commercial-gdscript-boundary-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写 RED 测试**

Create `tests/commercial-gdscript-boundary-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { scanCommercialGdscriptBoundary } = require("../tools/commercial-gdscript-boundary/scan-commercial-gdscript-boundary.cjs");

const root = path.resolve(__dirname, "..");
const policyPath = path.join(root, "tools/commercial-gdscript-boundary/commercial-scenes.json");
assert.ok(fs.existsSync(policyPath), "commercial scene policy must exist");

const report = scanCommercialGdscriptBoundary({ rootDir: root, policyPath });
assert.equal(report.schemaVersion, 1);
assert.equal(report.failed, false, JSON.stringify(report.violations, null, 2));
assert.ok(report.scenes.length >= 2, "wechat/douyin/native commercial scenes must be scanned");
for (const scene of report.scenes) {
  assert.ok(scene.path.endsWith(".tscn"));
  assert.equal(scene.releaseScene, true);
}

console.log("Commercial GDScript boundary regression passed.");
```

- [ ] **Step 2: 运行第一层 RED，确认扫描器尚未实现**

Run:

```powershell
node tests/commercial-gdscript-boundary-regression.cjs
```

Expected: FAIL，错误必须包含：

```text
Cannot find module '../tools/commercial-gdscript-boundary/scan-commercial-gdscript-boundary.cjs'
```

发布场景违规列表在 Step 6 验证。

- [ ] **Step 3: 新增策略文件**

Create `tools/commercial-gdscript-boundary/commercial-scenes.json`:

```json
{
  "schemaVersion": 1,
  "releaseScenes": [
    "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn",
    "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn"
  ],
  "allowedGdscriptPrefixes": [
    "res://addons/jsbradge_editor/",
    "res://tests/",
    "res://tools/"
  ],
  "allowedGdscriptFiles": [],
  "forbiddenGdscriptFiles": [
    "res://scripts/basketball/basketball_game_manager.gd",
    "res://scripts/bridge/bridge_runtime.gd",
    "res://scripts/bridge/web_papi_dispatcher.gd",
    "res://scripts/bridge/js_behaviour_host.gd",
    "res://scripts/bridge/editor_ts_host_client.gd",
    "res://scripts/bridge/native_target_smoke.gd",
    "res://addons/jsbradge_runtime/js_script_component.gd"
  ]
}
```

- [ ] **Step 4: 实现扫描器**

Create `tools/commercial-gdscript-boundary/scan-commercial-gdscript-boundary.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function normalizeResourcePath(value) {
  return String(value || "").replace(/\\/g, "/");
}

function extractGdscriptResources(sceneText) {
  const result = [];
  const pattern = /\[ext_resource[^\]]*type="Script"[^\]]*path="([^"]+\.gd)"[^\]]*\]/g;
  let match = null;
  while ((match = pattern.exec(sceneText)) !== null) {
    result.push(normalizeResourcePath(match[1]));
  }
  return result;
}

function isAllowed(scriptPath, policy) {
  const normalized = normalizeResourcePath(scriptPath);
  if ((policy.allowedGdscriptFiles || []).includes(normalized)) {
    return true;
  }
  return (policy.allowedGdscriptPrefixes || []).some(prefix => normalized.startsWith(prefix));
}

function scanCommercialGdscriptBoundary({ rootDir, policyPath }) {
  const root = path.resolve(rootDir || process.cwd());
  const policy = readJson(policyPath || path.join(root, "tools/commercial-gdscript-boundary/commercial-scenes.json"));
  const scenes = [];
  const violations = [];

  for (const relativeScenePath of policy.releaseScenes || []) {
    const scenePath = path.resolve(root, relativeScenePath);
    const sceneText = fs.readFileSync(scenePath, "utf8");
    const scripts = extractGdscriptResources(sceneText);
    const scene = {
      path: normalizeResourcePath(relativeScenePath),
      releaseScene: true,
      gdscriptResources: scripts,
    };
    scenes.push(scene);
    for (const scriptPath of scripts) {
      if (!isAllowed(scriptPath, policy)) {
        violations.push({
          scene: scene.path,
          script: scriptPath,
          reason: (policy.forbiddenGdscriptFiles || []).includes(scriptPath)
            ? "forbidden-release-script"
            : "not-in-release-gdscript-allowlist",
        });
      }
    }
  }

  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-gdscript-boundary/scan-commercial-gdscript-boundary.cjs",
    failed: violations.length > 0,
    scenes,
    violations,
  };
}

module.exports = { scanCommercialGdscriptBoundary, extractGdscriptResources };

if (require.main === module) {
  const report = scanCommercialGdscriptBoundary({ rootDir: path.resolve(__dirname, "..", "..") });
  console.log(JSON.stringify(report, null, 2));
  if (report.failed) {
    process.exit(1);
  }
}
```

- [ ] **Step 5: 接入 npm 脚本**

Modify `package.json` scripts:

```json
{
  "test:commercial-gdscript-boundary": "node tests/commercial-gdscript-boundary-regression.cjs"
}
```

- [ ] **Step 6: 验证 RED 仍然是正确失败**

Run:

```powershell
npm.cmd run test:commercial-gdscript-boundary
```

Expected: FAIL，且失败列表只来自发布场景挂载的非白名单 `.gd`，至少包含：

```text
res://scripts/basketball/basketball_game_manager.gd
res://scripts/bridge/bridge_runtime.gd
res://scripts/bridge/web_papi_dispatcher.gd
res://addons/jsbradge_runtime/js_script_component.gd
```

- [ ] **Step 7: 提交门禁 RED 状态**

Run:

```powershell
git add tools/commercial-gdscript-boundary tests/commercial-gdscript-boundary-regression.cjs package.json
git commit -m "test: add commercial gdscript boundary gate"
```

## Task 2: 篮球 TS 业务归属门禁

**Files:**
- Create: `tests/basketball-business-ts-owned-regression.cjs`
- Create: `tests/no-papi-hotpath-commercial-scenes-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 TS 业务归属 RED 测试**

Create `tests/basketball-business-ts-owned-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const jsGameManager = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/JSGameManager.ts"), "utf8");
const jsBallBehaviour = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/JSBallBehaviour.ts"), "utf8");
const gdManager = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd"), "utf8");

for (const required of ["async Update", "async shootBall", "async spawnBall", "setTimeout", "power"]) {
  assert.ok(jsGameManager.includes(required), `JSGameManager.ts must own ${required}`);
}
for (const required of ["OnTriggerEnter", "record_prescore", "record_score"]) {
  assert.ok(jsBallBehaviour.includes(required), `JSBallBehaviour.ts must own ${required}`);
}

assert.doesNotMatch(gdManager, /func _input\(/, "commercial basketball manager must not own input");
assert.doesNotMatch(gdManager, /func release_press\(/, "commercial basketball manager must not own release power");
assert.doesNotMatch(gdManager, /func shoot_ball\(/, "commercial basketball manager must not own shooting");
assert.doesNotMatch(gdManager, /_respawn_remaining_sec/, "commercial basketball manager must not own respawn timing");

console.log("Basketball business TS ownership regression passed.");
```

- [x] **Step 2: 运行 RED，确认当前失败**

Run:

```powershell
node tests/basketball-business-ts-owned-regression.cjs
```

Expected: FAIL，至少命中 `func _input`、`func shoot_ball` 或 `_respawn_remaining_sec`。

- [ ] **Step 3: 写 PAPI 热路径 RED 测试**

Create `tests/no-papi-hotpath-commercial-scenes-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const commercialScenes = [
  "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn",
  "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn",
];

for (const scene of commercialScenes) {
  const text = fs.readFileSync(path.join(root, scene), "utf8");
  assert.doesNotMatch(text, /web_papi_dispatcher\.gd|bridge_runtime\.gd|js_behaviour_host\.gd/i, `${scene} must not mount GDScript PAPI hot path`);
}

for (const file of [
  "godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd",
  "godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd"
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /shoot_ball|record_score|record_prescore|linear_velocity/, `${file} must not contain basketball business shortcut`);
}

console.log("No PAPI hotpath commercial scene regression passed.");
```

- [ ] **Step 4: 运行 RED，确认当前失败**

Run:

```powershell
node tests/no-papi-hotpath-commercial-scenes-regression.cjs
```

Expected: FAIL，当前两个篮球发布场景仍挂载 GDScript bridge。

- [ ] **Step 5: 接入 npm 脚本**

Modify `package.json` scripts:

```json
{
  "test:basketball-business-ts-owned": "node tests/basketball-business-ts-owned-regression.cjs",
  "test:no-papi-hotpath-commercial-scenes": "node tests/no-papi-hotpath-commercial-scenes-regression.cjs"
}
```

- [ ] **Step 6: 提交 RED 门禁**

Run:

```powershell
git add tests/basketball-business-ts-owned-regression.cjs tests/no-papi-hotpath-commercial-scenes-regression.cjs package.json
git commit -m "test: add basketball ts ownership gates"
```

## Task 3: 原生篮球运行时服务

**Files:**
- Create: `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h`
- Create: `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp`
- Modify: `native/jsbradge_runtime/godot/register_types.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Create: `tests/native-basketball-runtime-service-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/native-basketball-runtime-service-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const headerPath = path.join(root, "native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h");
const sourcePath = path.join(root, "native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp");
assert.ok(fs.existsSync(headerPath), "native basketball service header must exist");
assert.ok(fs.existsSync(sourcePath), "native basketball service source must exist");

const header = fs.readFileSync(headerPath, "utf8");
const source = fs.readFileSync(sourcePath, "utf8");
assert.match(header, /class JsBradgeBasketballRuntimeService : public Node3D/);
for (const method of ["spawn_ball", "get_shot_velocity", "record_prescore", "record_score", "get_game_state", "get_commercial_scene_snapshot"]) {
  assert.match(header, new RegExp(method), `header must expose ${method}`);
  assert.match(source, new RegExp(`D_METHOD\\("${method}"`), `source must bind ${method}`);
}
assert.match(source, /RigidBody3D::create|memnew\(RigidBody3D\)/);
assert.match(source, /SphereShape3D/);
assert.match(source, /PhysicsMaterial/);

const registerTypes = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/register_types.cpp"), "utf8");
assert.match(registerTypes, /register_class<JsBradgeBasketballRuntimeService>/);
const runtimeSources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");
assert.match(runtimeSources, /gameplay\/jsbradge_basketball_runtime_service\.cpp/);

console.log("Native basketball runtime service regression passed.");
```

- [ ] **Step 2: 运行 RED，确认失败**

Run:

```powershell
node tests/native-basketball-runtime-service-regression.cjs
```

Expected: FAIL，因为 native service 文件尚不存在。

- [ ] **Step 3: 新增 header**

Create `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h`:

```cpp
#pragma once

#include <godot_cpp/classes/area3d.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/vector3.hpp>

namespace godot {

class JsBradgeBasketballRuntimeService : public Node3D {
  GDCLASS(JsBradgeBasketballRuntimeService, Node3D)

public:
  JsBradgeBasketballRuntimeService() = default;
  ~JsBradgeBasketballRuntimeService() override = default;

  void _ready() override;
  RigidBody3D *spawn_ball();
  Vector3 get_shot_velocity(double power) const;
  Dictionary get_game_state() const;
  Dictionary get_commercial_scene_snapshot() const;
  void record_prescore(Object *ball);
  void record_score(Object *ball);
  void reset_game();

  void set_ball_spawn_point_path(const NodePath &path);
  NodePath get_ball_spawn_point_path() const;
  void set_prescore_trigger_path(const NodePath &path);
  NodePath get_prescore_trigger_path() const;
  void set_scored_trigger_path(const NodePath &path);
  NodePath get_scored_trigger_path() const;

protected:
  static void _bind_methods();

private:
  NodePath ball_spawn_point_path = NodePath("../BallSpawnPoint");
  NodePath prescore_trigger_path = NodePath("../PrescoreTrigger");
  NodePath scored_trigger_path = NodePath("../ScoredTrigger");
  RigidBody3D *current_ball = nullptr;
  int64_t score = 0;
  Dictionary prescore_bodies;

  Node3D *resolve_node3d(const NodePath &path) const;
  bool is_current_scoring_ball(Object *ball) const;
  void attach_ball_visuals(RigidBody3D *ball) const;
};

} // namespace godot
```

- [ ] **Step 4: 新增 source**

Create `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp`:

```cpp
#include "jsbradge_basketball_runtime_service.h"

#include <godot_cpp/classes/box_shape3d.hpp>
#include <godot_cpp/classes/collision_shape3d.hpp>
#include <godot_cpp/classes/mesh_instance3d.hpp>
#include <godot_cpp/classes/physics_material.hpp>
#include <godot_cpp/classes/sphere_mesh.hpp>
#include <godot_cpp/classes/sphere_shape3d.hpp>
#include <godot_cpp/classes/standard_material3d.hpp>
#include <godot_cpp/core/class_db.hpp>

namespace godot {

namespace {
constexpr double BALL_RADIUS = 0.15;
constexpr double BALL_BOUNCE = 0.8;
constexpr double BALL_FRICTION = 0.6;
}

void JsBradgeBasketballRuntimeService::_bind_methods() {
  ClassDB::bind_method(D_METHOD("spawn_ball"), &JsBradgeBasketballRuntimeService::spawn_ball);
  ClassDB::bind_method(D_METHOD("get_shot_velocity", "power"), &JsBradgeBasketballRuntimeService::get_shot_velocity);
  ClassDB::bind_method(D_METHOD("get_game_state"), &JsBradgeBasketballRuntimeService::get_game_state);
  ClassDB::bind_method(D_METHOD("get_commercial_scene_snapshot"), &JsBradgeBasketballRuntimeService::get_commercial_scene_snapshot);
  ClassDB::bind_method(D_METHOD("record_prescore", "ball"), &JsBradgeBasketballRuntimeService::record_prescore);
  ClassDB::bind_method(D_METHOD("record_score", "ball"), &JsBradgeBasketballRuntimeService::record_score);
  ClassDB::bind_method(D_METHOD("reset_game"), &JsBradgeBasketballRuntimeService::reset_game);
  ClassDB::bind_method(D_METHOD("set_ball_spawn_point_path", "path"), &JsBradgeBasketballRuntimeService::set_ball_spawn_point_path);
  ClassDB::bind_method(D_METHOD("get_ball_spawn_point_path"), &JsBradgeBasketballRuntimeService::get_ball_spawn_point_path);
  ClassDB::bind_method(D_METHOD("set_prescore_trigger_path", "path"), &JsBradgeBasketballRuntimeService::set_prescore_trigger_path);
  ClassDB::bind_method(D_METHOD("get_prescore_trigger_path"), &JsBradgeBasketballRuntimeService::get_prescore_trigger_path);
  ClassDB::bind_method(D_METHOD("set_scored_trigger_path", "path"), &JsBradgeBasketballRuntimeService::set_scored_trigger_path);
  ClassDB::bind_method(D_METHOD("get_scored_trigger_path"), &JsBradgeBasketballRuntimeService::get_scored_trigger_path);
  ADD_PROPERTY(PropertyInfo(Variant::NODE_PATH, "ball_spawn_point_path"), "set_ball_spawn_point_path", "get_ball_spawn_point_path");
  ADD_PROPERTY(PropertyInfo(Variant::NODE_PATH, "prescore_trigger_path"), "set_prescore_trigger_path", "get_prescore_trigger_path");
  ADD_PROPERTY(PropertyInfo(Variant::NODE_PATH, "scored_trigger_path"), "set_scored_trigger_path", "get_scored_trigger_path");
}

void JsBradgeBasketballRuntimeService::_ready() {}

RigidBody3D *JsBradgeBasketballRuntimeService::spawn_ball() {
  current_ball = memnew(RigidBody3D);
  current_ball->set_name("BasketballBall");
  current_ball->set_mass(1.0);
  current_ball->set_gravity_scale(1.0);
  current_ball->set_contact_monitor(true);
  current_ball->set_max_contacts_reported(4);
  current_ball->set_freeze_enabled(true);
  current_ball->add_to_group("basketball_ball");

  Ref<PhysicsMaterial> material;
  material.instantiate();
  material->set_bounce(BALL_BOUNCE);
  material->set_friction(BALL_FRICTION);
  current_ball->set_physics_material_override(material);

  attach_ball_visuals(current_ball);
  get_parent()->add_child(current_ball);
  Node3D *spawn_point = resolve_node3d(ball_spawn_point_path);
  if (spawn_point != nullptr) {
    current_ball->set_global_position(spawn_point->get_global_position());
  }
  return current_ball;
}

Vector3 JsBradgeBasketballRuntimeService::get_shot_velocity(double power) const {
  const double clamped = CLAMP(power, 0.0, 1.0);
  const double horizontal_speed = 1.0 + 2.0 * clamped;
  const double vertical_speed = 3.0 + 6.0 * clamped;
  Node3D *spawn_point = resolve_node3d(ball_spawn_point_path);
  Node3D *target = resolve_node3d(scored_trigger_path);
  Vector3 direction = Vector3(1.0, 0.0, 0.0);
  if (spawn_point != nullptr && target != nullptr) {
    Vector3 delta = target->get_global_position() - spawn_point->get_global_position();
    Vector3 horizontal = Vector3(delta.x, 0.0, delta.z);
    if (horizontal.length_squared() > 0.0001) {
      direction = horizontal.normalized();
    }
  }
  return Vector3(direction.x * horizontal_speed, vertical_speed, direction.z * horizontal_speed);
}

Dictionary JsBradgeBasketballRuntimeService::get_game_state() const {
  Dictionary state;
  state["score"] = score;
  state["hasBall"] = current_ball != nullptr && is_instance_valid(current_ball);
  state["ballFrozen"] = current_ball != nullptr ? current_ball->is_freeze_enabled() : true;
  state["ballPosition"] = current_ball != nullptr ? current_ball->get_global_position() : Vector3();
  state["ballVelocity"] = current_ball != nullptr ? current_ball->get_linear_velocity() : Vector3();
  return state;
}

Dictionary JsBradgeBasketballRuntimeService::get_commercial_scene_snapshot() const {
  Dictionary snapshot;
  snapshot["profile"] = "basketball-commercial-native-service";
  snapshot["godotOwnsSceneAndPhysics"] = true;
  snapshot["businessLogicOwner"] = "typescript";
  snapshot["hasBall"] = current_ball != nullptr && is_instance_valid(current_ball);
  snapshot["score"] = score;
  return snapshot;
}

void JsBradgeBasketballRuntimeService::record_prescore(Object *ball) {
  if (!is_current_scoring_ball(ball)) {
    return;
  }
  prescore_bodies[ball->get_instance_id()] = true;
}

void JsBradgeBasketballRuntimeService::record_score(Object *ball) {
  if (!is_current_scoring_ball(ball)) {
    return;
  }
  const Variant key = ball->get_instance_id();
  if (bool(prescore_bodies.get(key, false))) {
    score += 1;
    prescore_bodies.erase(key);
  }
}

void JsBradgeBasketballRuntimeService::reset_game() {
  score = 0;
  prescore_bodies.clear();
  current_ball = nullptr;
}

void JsBradgeBasketballRuntimeService::set_ball_spawn_point_path(const NodePath &path) { ball_spawn_point_path = path; }
NodePath JsBradgeBasketballRuntimeService::get_ball_spawn_point_path() const { return ball_spawn_point_path; }
void JsBradgeBasketballRuntimeService::set_prescore_trigger_path(const NodePath &path) { prescore_trigger_path = path; }
NodePath JsBradgeBasketballRuntimeService::get_prescore_trigger_path() const { return prescore_trigger_path; }
void JsBradgeBasketballRuntimeService::set_scored_trigger_path(const NodePath &path) { scored_trigger_path = path; }
NodePath JsBradgeBasketballRuntimeService::get_scored_trigger_path() const { return scored_trigger_path; }

Node3D *JsBradgeBasketballRuntimeService::resolve_node3d(const NodePath &path) const {
  return Object::cast_to<Node3D>(get_node_or_null(path));
}

bool JsBradgeBasketballRuntimeService::is_current_scoring_ball(Object *ball) const {
  return ball != nullptr && current_ball != nullptr && ball == current_ball && is_instance_valid(ball);
}

void JsBradgeBasketballRuntimeService::attach_ball_visuals(RigidBody3D *ball) const {
  MeshInstance3D *mesh_instance = memnew(MeshInstance3D);
  mesh_instance->set_name("BallMesh");
  Ref<SphereMesh> sphere;
  sphere.instantiate();
  sphere->set_radius(BALL_RADIUS);
  sphere->set_height(BALL_RADIUS * 2.0);
  mesh_instance->set_mesh(sphere);
  ball->add_child(mesh_instance);

  CollisionShape3D *collision = memnew(CollisionShape3D);
  collision->set_name("BallCollision");
  Ref<SphereShape3D> shape;
  shape.instantiate();
  shape->set_radius(BALL_RADIUS);
  collision->set_shape(shape);
  ball->add_child(collision);
}

} // namespace godot
```

- [ ] **Step 5: 注册 native class**

Modify `native/jsbradge_runtime/godot/register_types.cpp`:

```cpp
#include "jsbradge_basketball_runtime_service.h"
```

In `initialize_jsbradge_runtime_module()` after `ClassDB::register_class<JsBradgeRuntime>();`:

```cpp
ClassDB::register_class<JsBradgeBasketballRuntimeService>();
```

- [ ] **Step 6: 加入 SCons 源码和 include**

Modify `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "gameplay/jsbradge_basketball_runtime_service.cpp",
    "core/jsbradge_typed_call_frame.cpp",
    "core/jsbradge_typed_return.cpp",
    "core/jsbradge_typed_binding_registry.cpp",
    "core/jsbradge_typed_handles.cpp",
    "core/jsbradge_typed_value_codec.cpp",
    "generated/godot_typed_bindings.cpp",
    "core/native_godot_object_store.cpp",
    "core/native_godot_variant_codec.cpp",
    "core/unsupported_native_runtime_backend.cpp",
]
```

Add include dir:

```python
def get_include_dirs():
    return [
        "include",
        "include/jsbradge",
        "core",
        "godot",
        "gameplay",
        "backends/quickjs",
        "backends/v8",
        "backends/javascriptcore",
        QUICKJS_DIR,
    ]
```

- [ ] **Step 7: 接入 npm 脚本并验证**

Modify `package.json`:

```json
{
  "test:native-basketball-runtime-service": "node tests/native-basketball-runtime-service-regression.cjs"
}
```

Run:

```powershell
npm.cmd run test:native-basketball-runtime-service
npm.cmd run test:native-runtime-build-toolchain
```

Expected: PASS。

- [ ] **Step 8: 重建 Windows/Android runtime artifacts**

Run:

```powershell
.tools\py-scons\Scripts\python.exe -m SCons -C native/jsbradge_runtime platform=windows target=template_release
.tools\py-scons\Scripts\python.exe -m SCons -C native/jsbradge_runtime platform=windows target=template_debug
.tools\py-scons\Scripts\python.exe -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release "ANDROID_HOME=C:\Users\Administrator\AppData\Local\Android\Sdk" ndk_version=28.1.13356709
.tools\py-scons\Scripts\python.exe -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 "v8_backend_root=E:\project\cocos\workspace\godot\JsBradge\.third_party_cache\puerts-backend-v8\v8_13.6.233.17" "ANDROID_HOME=C:\Users\Administrator\AppData\Local\Android\Sdk" ndk_version=28.1.13356709
```

Expected: 全部 exit code 0。

- [ ] **Step 9: 提交**

Run:

```powershell
git add native/jsbradge_runtime tests/native-basketball-runtime-service-regression.cjs package.json godot-js-bridge-demo/addons/jsbradge_runtime/bin
git commit -m "feat: add native basketball runtime service"
```

## Task 4: 原生发布场景改为 TS script slot + native service

**Files:**
- Create: `godot-js-bridge-demo/scripts/ts/BasketballGameManager.ts`
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`
- Modify: `tests/run-godot-basketball-validation.cjs`
- Modify: `tests/run-godot-basketball-parity.cjs`
- Modify: `package.json`

- [x] **Step 1: 写场景 RED 测试**

Create `tests/commercial-release-scenes-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeScene = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"), "utf8");

assert.match(nativeScene, /type="JsBradgeBasketballRuntimeService"/);
assert.match(nativeScene, /path="res:\/\/scripts\/ts\/BasketballGameManager\.ts"/);
assert.doesNotMatch(nativeScene, /basketball_game_manager\.gd|bridge_runtime\.gd|js_behaviour_host\.gd|js_script_component\.gd/);

console.log("Commercial release scenes regression passed.");
```

- [x] **Step 2: 运行 RED，确认当前失败**

Run:

```powershell
node tests/commercial-release-scenes-regression.cjs
```

Expected: FAIL，因为 `basketball_demo.tscn` 仍挂载 GDScript。

- [x] **Step 3: 新增 TS script slot wrapper**

Create `godot-js-bridge-demo/scripts/ts/BasketballGameManager.ts`:

```ts
// @jsbradge class JSGameManager
// @jsbradge manifest res://../sample-game/puerts-basketball/jsbradge.bundle.json
// @jsbradge runtime ../JsBradgeRuntime
// @jsbradge autoProcess true
// @jsbradge owner typescript

export { JSGameManager } from "../../../sample-game/puerts-basketball/JSGameManager";
```

- [x] **Step 4: 修改原生篮球场景**

Modify `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`:

```ini
[ext_resource type="Script" path="res://scripts/ts/BasketballGameManager.ts" id="1_ts_game"]
```

Remove these ext_resource lines:

```ini
[ext_resource type="Script" path="res://scripts/basketball/basketball_game_manager.gd" id="1_game"]
[ext_resource type="Script" path="res://scripts/bridge/bridge_runtime.gd" id="2_bridge"]
[ext_resource type="Script" path="res://scripts/bridge/js_behaviour_host.gd" id="3_js_host"]
[ext_resource type="Script" path="res://scripts/bridge/editor_ts_host_client.gd" id="7_editor_ts_host"]
[ext_resource type="Script" path="res://addons/jsbradge_runtime/js_script_component.gd" id="8_js_script_component"]
```

Replace root and runtime nodes:

```ini
[node name="BasketballDemo" type="Node3D"]

[node name="JsBradgeRuntime" type="JsBradgeRuntime" parent="."]

[node name="BasketballRuntimeService" type="JsBradgeBasketballRuntimeService" parent="."]
ball_spawn_point_path = NodePath("../BallSpawnPoint")
prescore_trigger_path = NodePath("../PrescoreTrigger")
scored_trigger_path = NodePath("../ScoredTrigger")

[node name="TSGameManager" type="Node3D" parent="."]
script = ExtResource("1_ts_game")
```

- [x] **Step 5: 验证原生场景门禁**

Run:

```powershell
node tests/commercial-release-scenes-regression.cjs
npm.cmd run test:commercial-gdscript-boundary
```

Expected: `node tests/commercial-release-scenes-regression.cjs` PASS；`npm.cmd run test:commercial-gdscript-boundary` FAIL，且失败列表只剩 `basketball_demo_web.tscn` 中的 `.gd` 违规，留给 Task 6。

- [x] **Step 6: 运行 Godot 本地篮球验收**

Run:

```powershell
npm.cmd run test:godot-basketball
npm.cmd run test:godot-basketball-parity
```

Expected: PASS，日志中包含 TS behaviour 启动和篮球发射证据。

- [x] **Step 7: 提交**

Run:

```powershell
git add godot-js-bridge-demo/scripts/ts/BasketballGameManager.ts godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn tests/commercial-release-scenes-regression.cjs tests package.json
git commit -m "feat: move native basketball scene to ts script slot"
```

## Task 5: 移除篮球 GDScript 业务服务

**Files:**
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
- Modify: `tests/basketball-business-ts-owned-regression.cjs`
- Modify: `tests/godot-basketball-review-regression.cjs`

- [x] **Step 1: 收紧 RED 测试**

Update `tests/basketball-business-ts-owned-regression.cjs` to also require:

```js
assert.doesNotMatch(gdManager, /func spawn_ball\(/, "GDScript must not own ball spawning in commercial runtime");
assert.doesNotMatch(gdManager, /func get_shot_velocity\(/, "GDScript must not own shot velocity in commercial runtime");
assert.doesNotMatch(gdManager, /func record_score\(/, "GDScript must not own score mutation in commercial runtime");
```

Run:

```powershell
npm.cmd run test:basketball-business-ts-owned
```

Expected: FAIL。

- [x] **Step 2: 将旧 GDScript 标记为开发辅助并从发布路径断开**

Replace `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd` with this dev-only guard:

```gdscript
extends Node3D
class_name BasketballGameManagerDevOnly

func _ready() -> void:
	push_error("basketball_gdscript_manager_dev_only_not_for_commercial_release")
```

Do not delete this file in this task. The boundary gate proves commercial release scenes no longer mount it; keeping the guard makes accidental reuse visible in editor/dev scenes.

- [x] **Step 3: 验证业务归属**

Run:

```powershell
npm.cmd run test:basketball-business-ts-owned
npm.cmd run test:commercial-gdscript-boundary
```

Expected: PASS for native scene; Web scene result remains owned by Task 6.

- [x] **Step 4: 提交**

Run:

```powershell
git add godot-js-bridge-demo/scripts/basketball tests package.json
git commit -m "refactor: remove basketball business from gdscript"
```

## Task 6: 微信/抖音 Web 发布场景去 GDScript PAPI 热路径

**Files:**
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn`
- Modify: `mini-game-host/shared-sdk/godot-typed-abi.js`
- Modify: `wechat-host/`
- Modify: `douyin-host/`
- Create: `tests/web-commercial-gdscript-free-runtime-regression.cjs`
- Modify: `tests/wechat-basketball-parity-regression.cjs`
- Modify: `tests/douyin-host-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/web-commercial-gdscript-free-runtime-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const webScene = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn"), "utf8");
assert.doesNotMatch(webScene, /\.gd"/, "web commercial release scene must not mount GDScript");
assert.match(webScene, /type="Node3D"/);

const typedAbi = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");
assert.match(typedAbi, /registerCommercialSceneObject/);
assert.match(typedAbi, /dispatchTypedBasketballCommand/);
assert.doesNotMatch(typedAbi, /shoot_ball|record_score|record_prescore/, "host typed ABI must not implement basketball business shortcuts");

console.log("Web commercial gdscript-free runtime regression passed.");
```

- [ ] **Step 2: 运行 RED，确认当前失败**

Run:

```powershell
node tests/web-commercial-gdscript-free-runtime-regression.cjs
```

Expected: FAIL，因为 `basketball_demo_web.tscn` 仍挂载 `.gd`。

- [x] **Step 3: 为 Web typed ABI 增加对象注册协议**

In `mini-game-host/shared-sdk/godot-typed-abi.js`, add:

```js
function registerCommercialSceneObject(registry, handle, descriptor) {
  if (!registry || typeof registry !== "object") {
    throw new Error("JSB_TYPED_ABI_REGISTRY_REQUIRED");
  }
  registry[handle] = {
    handle,
    className: descriptor.className || "Object",
    nodePath: descriptor.nodePath || "",
    methods: descriptor.methods || {},
    properties: descriptor.properties || {},
  };
  return registry[handle];
}

function dispatchTypedBasketballCommand(registry, command) {
  if (!command || typeof command !== "object") {
    return { ok: false, errorCode: "typed_command_invalid" };
  }
  const target = registry && registry[command.target];
  if (!target) {
    return { ok: false, errorCode: "typed_target_missing" };
  }
  return {
    ok: true,
    dispatcherContract: "web-wasm-typed-abi",
    target: target.handle,
    methodId: command.methodId || 0,
  };
}

module.exports = {
  TypedAbiBufferPool,
  beginTypedBatch,
  commitTypedBatch,
  createTypedAbiBridge,
  decodeTypedMethodResult,
  encodeTypedMethodCall,
  registerCommercialSceneObject,
  dispatchTypedBasketballCommand,
};
```

`mini-game-host/shared-sdk/godot-typed-abi.js` is CommonJS. Replace the existing file-end `module.exports` object with the full object above; do not add a second `module.exports`.

- [x] **Step 4: 修改 Web 场景**

Modify `godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn`:

Remove these lines:

```ini
[ext_resource type="Script" path="res://scripts/basketball/basketball_game_manager.gd" id="1_game"]
[ext_resource type="Script" path="res://scripts/bridge/web_papi_dispatcher.gd" id="2_web_dispatcher"]
[ext_resource type="Script" path="res://scripts/bridge/js_behaviour_host.gd" id="3_js_host"]
[ext_resource type="Script" path="res://scripts/bridge/editor_ts_host_client.gd" id="7_editor_ts_host"]
script = ExtResource("1_game")
script = ExtResource("2_web_dispatcher")
script = ExtResource("7_editor_ts_host")
script = ExtResource("3_js_host")
```

Keep only Godot scene resources, models, camera, light, triggers and data nodes.

- [x] **Step 5: 接入小游戏 host typed command**

Update WeChat/Douyin host startup code to register:

```js
registerCommercialSceneObject(runtimeRegistry, "basketball_manager", {
  className: "JsBradgeBasketballRuntimeService",
  nodePath: "/root/BasketballDemo/BasketballRuntimeService",
  methods: {
    spawn_ball: 5001,
    get_shot_velocity: 5002,
    record_prescore: 5003,
    record_score: 5004,
  },
});
```

The host must only forward typed commands into Godot/Web runtime. It must not implement scoring, velocity or respawn logic.

- [x] **Step 6: 验证 Web 门禁**

Run:

```powershell
npm.cmd run test:web-commercial-gdscript-free-runtime
npm.cmd run test:no-papi-hotpath-commercial-scenes
npm.cmd run test:commercial-gdscript-boundary
npm.cmd run test:wechat-basketball-parity
npm.cmd run test:douyin-host
```

Expected: PASS。

- [x] **Step 7: 提交**

Run:

```powershell
git add godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn mini-game-host wechat-host douyin-host tests package.json
git commit -m "feat: remove gdscript bridge from web commercial scene"
```

## Task 7: 商业发布聚合门禁

**Files:**
- Modify: `package.json`
- Modify: `docs/project/final-commercial-acceptance-index.md`
- Modify: `docs/project/high-performance-runtime-commercial-acceptance.md`
- Create: `tests/gdscript-runtime-convergence-docs-regression.cjs`

- [ ] **Step 1: 写文档门禁测试**

Create `tests/gdscript-runtime-convergence-docs-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const index = fs.readFileSync(path.join(root, "docs/project/final-commercial-acceptance-index.md"), "utf8");
const acceptance = fs.readFileSync(path.join(root, "docs/project/high-performance-runtime-commercial-acceptance.md"), "utf8");

for (const required of [
  "test:commercial-gdscript-boundary",
  "test:basketball-business-ts-owned",
  "test:no-papi-hotpath-commercial-scenes"
]) {
  assert.ok(index.includes(required) || acceptance.includes(required), `docs must mention ${required}`);
}
assert.ok(index.includes("发布场景业务逻辑不写 GDScript"));

console.log("GDScript runtime convergence docs regression passed.");
```

- [ ] **Step 2: 运行 RED，确认文档尚未接入**

Run:

```powershell
node tests/gdscript-runtime-convergence-docs-regression.cjs
```

Expected: FAIL。

- [ ] **Step 3: 更新 package 聚合脚本**

Modify `package.json`:

```json
{
  "test:gdscript-runtime-convergence": "npm run test:commercial-gdscript-boundary && npm run test:basketball-business-ts-owned && npm run test:no-papi-hotpath-commercial-scenes && npm run test:web-commercial-gdscript-free-runtime && node tests/gdscript-runtime-convergence-docs-regression.cjs"
}
```

Add `npm run test:gdscript-runtime-convergence` into `test:commercial`.

- [ ] **Step 4: 更新中文验收文档**

Add to `docs/project/high-performance-runtime-commercial-acceptance.md`:

```text
GDScript 运行时代码收敛要求：
1. 商业发布场景业务逻辑不写 GDScript。
2. GDScript 仅允许作为测试、工具、编辑器插件或非发布辅助脚本。
3. 篮球输入、蓄力、发球、重生、计分必须由 TypeScript behaviour 链路驱动。
4. 高频商业路径不得依赖 GDScript PAPI 字符串分发。
```

Add to `docs/project/final-commercial-acceptance-index.md`:

```text
- `npm.cmd run test:gdscript-runtime-convergence`
```

- [ ] **Step 5: 验证聚合门禁**

Run:

```powershell
npm.cmd run test:gdscript-runtime-convergence
npm.cmd run test:commercial-source-chinese-readability
```

Expected: PASS。

- [ ] **Step 6: 提交**

Run:

```powershell
git add package.json docs/project/final-commercial-acceptance-index.md docs/project/high-performance-runtime-commercial-acceptance.md tests/gdscript-runtime-convergence-docs-regression.cjs
git commit -m "test: enforce gdscript runtime convergence gate"
```

## Task 8: 四端重建与最终验收包

**Files:**
- Modify: `docs/project/final-commercial-acceptance-index.md`
- Modify: `.generated-checks/native-v8-target-evidence/input/windows.json` only if evidence collector updates tracked input
- Modify: `.generated-checks/native-v8-target-evidence/input/android.json` only if evidence collector updates tracked input

- [ ] **Step 1: 重新构建微信包**

Run:

```powershell
npm.cmd run test:wechat-minigame-package
```

Expected: exit code 0。微信开发工具人工验收：无报错，篮球点击发射。

- [ ] **Step 2: 重新构建抖音包**

Run:

```powershell
npm.cmd run test:douyin-minigame-package
```

Expected: exit code 0。抖音开发工具人工验收：无报错，篮球点击发射。

- [ ] **Step 3: 重新构建 Windows V8 包**

Run:

```powershell
npm.cmd run test:godot-windows-embedded-export
```

Expected: exit code 0。Windows 人工验收：无报错，篮球点击发射。

- [ ] **Step 4: 重新构建 Android V8 包**

Run:

```powershell
npm.cmd run test:godot-android-embedded-export
```

Expected: exit code 0。Android 模拟器或真机人工验收：无报错，篮球点击发射。

- [ ] **Step 5: 刷新 V8 证据**

Run:

```powershell
npm.cmd run validate:native-v8-target-evidence-closed
```

Expected: 输出“原生 V8 目标证据已闭合”。

- [ ] **Step 6: 运行最终自动门禁**

Run:

```powershell
npm.cmd run test:gdscript-runtime-convergence
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:high-performance-runtime-commercial
npm.cmd run validate:native-v8-target-evidence-closed
git diff --check
```

Expected: 全部 exit code 0。

- [ ] **Step 7: 提交验收文档更新**

Run:

```powershell
git status --short
git add docs/project/final-commercial-acceptance-index.md
git diff --name-only -- .generated-checks/native-v8-target-evidence/input/windows.json .generated-checks/native-v8-target-evidence/input/android.json | ForEach-Object { git add -- $_ }
git diff --cached --quiet
if ($LASTEXITCODE -eq 0) { Write-Host "no tracked acceptance evidence changes to commit"; exit 0 }
git commit -m "docs: refresh gdscript convergence acceptance evidence"
```

## 最终完成检查

执行完成后必须满足：

- `rg -n "\.gd\"|\.gd" godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn` 无商业违规输出。
- `npm.cmd run test:gdscript-runtime-convergence` PASS。
- `npm.cmd run test:high-performance-commercial-next` PASS。
- `npm.cmd run test:high-performance-runtime-commercial` PASS。
- `npm.cmd run validate:native-v8-target-evidence-closed` PASS。
- 微信、抖音、Windows、Android 四端人工验收篮球点击发射正常。

## 执行顺序

必须依次执行：

1. Task 1：先加 GDScript 边界门禁，确认当前失败点。
2. Task 2：加 TS 业务归属和 PAPI 热路径门禁。
3. Task 3：实现原生篮球运行时服务。
4. Task 4：原生发布场景切到 TS script slot + native service。
5. Task 5：移除旧 GDScript 篮球业务。
6. Task 6：微信/抖音 Web 发布场景去 GDScript PAPI 热路径。
7. Task 7：接入聚合门禁和文档。
8. Task 8：重建四端并做最终验收。
