#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const validationSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "tests", "headless_basketball_validation.gd"),
  "utf8",
);
const sceneSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "scenes", "basketball", "basketball_demo.tscn"),
  "utf8",
);
const tsSlotSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "scripts", "ts", "BasketballGameManager.ts"),
  "utf8",
);
const nativeServiceSource = fs.readFileSync(
  path.join(root, "native", "jsbradge_runtime", "gameplay", "jsbradge_basketball_runtime_service.cpp"),
  "utf8",
);
const parityRunnerSource = fs.readFileSync(
  path.join(root, "tests", "run-godot-basketball-parity.cjs"),
  "utf8",
);
const courtTextureImportSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "assets", "basketball", "models", "12_unity_runtime.png.import"),
  "utf8",
);

assert(
  !validationSource.includes('camera_snapshot.get("fov", reference_camera.get("fov", 0.0))'),
  "camera fov comparison must not default actual snapshot fov from the reference manifest",
);
assert(
  validationSource.includes('camera_snapshot.has("fov")'),
  "camera fov comparison must explicitly require snapshot fov to exist",
);
assert(
  validationSource.includes("is_visible_in_tree()"),
  "visible mesh checks must respect parent visibility",
);
assert(
  validationSource.includes("basketball_reference_manifest_file_exists") &&
    validationSource.includes("basketball_reference_manifest_json_parses") &&
    validationSource.includes("basketball_reference_manifest_has_required_fields"),
  "required manifest failures must report precise check names",
);
assert(
  validationSource.includes("BasketballRuntimeService"),
  "headless basketball validation must inspect the native basketball runtime service.",
);
assert(
  validationSource.includes("basketball_ts_input_scene_reloaded"),
  "headless basketball validation must isolate TS input gameplay in a fresh scene after native service direct checks.",
);
assert(
  validationSource.includes("basketball_previous_shot_ball_collides_with_unity_court"),
  "headless basketball validation must prove the TS-fired old ball collides with the Unity mesh collider path.",
);
assert(
  !validationSource.includes("EditorTsHostClient") && !validationSource.includes("basketball_editor_ts_host"),
  "native commercial basketball validation must not depend on the old EditorTsHostClient path.",
);
assert(
  parityRunnerSource.includes("cwd:") &&
    parityRunnerSource.includes("status:") &&
    parityRunnerSource.includes("signal:"),
  "parity runner child process failures must include cwd, status, and signal",
);
assert.match(
  courtTextureImportSource,
  /^mipmaps\/generate=true$/m,
  "Godot basketball court texture import must preserve Unity enableMipMap: 1.",
);
assert.doesNotMatch(
  sceneSource,
  /basketball_game_manager\.gd|bridge_runtime\.gd|js_behaviour_host\.gd|editor_ts_host_client\.gd|js_script_component\.gd/,
  "native commercial basketball scene must not mount the legacy GDScript gameplay or bridge host path.",
);
assert.match(
  sceneSource,
  /type="JsBradgeBasketballRuntimeService"[\s\S]*script = ExtResource\("1_ts_game"\)/,
  "native commercial basketball scene must mount TS script slot directly on JsBradgeBasketballRuntimeService.",
);
assert.match(
  tsSlotSource,
  /@jsbradge manifest res:\/\/native-js\/puerts-basketball\/jsbradge\.bundle\.json/,
  "native commercial basketball TS slot must use the Godot native-js bundle, not a relative sample-game manifest.",
);
assert.match(
  nativeServiceSource,
  /RigidBody3D \*JsBradgeBasketballRuntimeService::spawn_ball\(\) \{\s*ensure_unity_scene_metadata\(\);\s*ensure_unity_mesh_colliders\(\);/s,
  "native basketball service must create Unity mesh colliders before TS Start creates a gameplay ball.",
);

console.log("Godot basketball review regression checks passed.");
