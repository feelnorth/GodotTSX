#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const validationSource = read("godot-js-bridge-demo/tests/headless_basketball_validation.gd");
const sceneSource = read("godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn");
const ballSceneSource = read("godot-js-bridge-demo/scenes/basketball/basketball_ball.tscn");
const tsSlotSource = read("godot-js-bridge-demo/scripts/ts/BasketballGameManager.ts");
const ballTsSlotSource = read("godot-js-bridge-demo/scripts/ts/BasketballBall.ts");
const parityRunnerSource = read("tests/run-godot-basketball-parity.cjs");
const windowsExportRunnerSource = read("tests/run-godot-windows-embedded-export.cjs");
const androidExportRunnerSource = read("tests/run-godot-android-embedded-export.cjs");
const webExportRunnerSource = read("tests/run-godot-web-export.cjs");
const courtTextureImportSource = read("godot-js-bridge-demo/assets/basketball/models/12_unity_runtime.png.import");
const courtFbxImportSource = read("godot-js-bridge-demo/assets/basketball/models/Basketball_Court.fbx.import");
const courtUnityMaterialSource = read("godot-js-bridge-demo/assets/basketball/materials/court_unity_runtime.tres");
const exportedMaterialValidationSource = read("godot-js-bridge-demo/tests/headless_exported_basketball_material_validation.gd");
const requiredResourceUidFiles = [
  "godot-js-bridge-demo/tests/headless_exported_basketball_material_validation.gd.uid",
];
const acceptedRuntimeCameraTransform =
  "transform = Transform3D(0.664435, 0.52978, -0.527124, 0, 0.705327, 0.708882, -0.747346, 0.471006, -0.468644, -1.26, 10.76, -7.29)";

assert(
  validationSource.includes("basketball_reference_manifest_file_exists") &&
    validationSource.includes("basketball_reference_manifest_json_parses") &&
    validationSource.includes("basketball_reference_manifest_has_required_fields"),
  "required manifest failures must report precise check names",
);
assert(
  validationSource.includes("basketball_ts_script_slot_attached"),
  "headless basketball validation must inspect the TS script slot.",
);
assert(
  validationSource.includes("basketball_no_native_gameplay_service_class"),
  "headless basketball validation must prove the sample is not mounted as a native gameplay service.",
);
assert(
  validationSource.includes("basketball_ball_ts_script_attached"),
  "headless basketball validation must inspect the TS ball behaviour resource.",
);
assert(
  !/get_game_state|spawn_ball|get_shot_velocity|record_prescore|record_score|JsBradgeBasketballRuntimeService/.test(validationSource),
  "headless validation must not call or require legacy native basketball gameplay helpers.",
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
  /basketball_game_manager\.gd|bridge_runtime\.gd|js_behaviour_host\.gd|editor_ts_host_client\.gd|js_script_component\.gd|JsBradgeBasketballRuntimeService/,
  "native commercial basketball scene must not mount legacy GDScript gameplay or native gameplay service paths.",
);
assert.match(
  sceneSource,
  /\[node name="BasketballRuntimeService" type="Node3D" parent="\."\][\s\S]*script = ExtResource\("1_ts_game"\)/,
  "native commercial basketball scene must mount TS script slot directly on a plain Godot node.",
);
assert.match(
  sceneSource,
  /type="Script" path="res:\/\/scripts\/ts\/BasketballGameManager\.ts"[\s\S]*\[node name="BasketballRuntimeService" type="Node3D" parent="\."\][\s\S]*script = ExtResource\("1_ts_game"\)/,
  "Web commercial basketball export must use the same direct TS script slot as native/editor.",
);
assert.doesNotMatch(sceneSource, /metadata\/jsbradge_/);
assert.ok(
  sceneSource.includes(acceptedRuntimeCameraTransform),
  "native commercial basketball scene must preserve the Unity reference camera transform after removing GDScript gameplay.",
);
assert.ok(
  !fs.existsSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn")),
  "commercial basketball must not keep a Web-only scene with duplicated camera or gameplay data.",
);
assert.ok(
    validationSource.includes("-camera.global_transform.basis.z.normalized()") &&
    validationSource.includes("camera.global_transform.basis.y.normalized()") &&
    validationSource.includes("basketball_camera_roll_uses_world_up") &&
    validationSource.includes("basketball_direct_camera_keeps_play_area_in_front") &&
    validationSource.includes("basketball_direct_camera_projects_play_area_inside_viewport") &&
    validationSource.includes("basketball_camera_places_hoop_right_of_shooting_midpoint") &&
    validationSource.includes("basketball_camera_frames_spawn_for_unity_reference") &&
    validationSource.includes("basketball_camera_frames_hoop_for_unity_reference") &&
    validationSource.includes("basketball_camera_frames_shooting_midpoint_for_unity_reference"),
  "headless validation must use Godot Camera3D -Z forward and reject cameras that put the play area behind the camera or outside the Unity reference composition.",
);
assert.doesNotMatch(
  sceneSource,
  /basketball_game_manager\.gd|bridge_runtime\.gd|js_behaviour_host\.gd|editor_ts_host_client\.gd|js_script_component\.gd|JsBradgeBasketballRuntimeService/,
  "Commercial basketball scene must not mount legacy GDScript gameplay or native gameplay service paths.",
);
assert.match(
  ballSceneSource,
  /\[node name="BasketballBall" type="RigidBody3D" groups=\["basketball_ball"\]\][\s\S]*script = ExtResource\("1_ts_ball"\)/,
  "basketball ball prefab must be a Godot resource with TS behaviour.",
);
assert.match(
  tsSlotSource,
  /@jsbradge manifest res:\/\/native-js\/puerts-basketball\/jsbradge\.bundle\.json/,
  "native commercial basketball TS slot must use the Godot native-js bundle, not a relative sample-game manifest.",
);
assert.match(
  ballTsSlotSource,
  /@jsbradge manifest res:\/\/native-js\/puerts-basketball\/jsbradge\.bundle\.json/,
  "native commercial basketball ball TS slot must use the Godot native-js bundle.",
);
assert.ok(
  !fs.existsSync(path.join(root, "native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp")),
  "generic native runtime must not contain a basketball gameplay service source.",
);
assert.ok(
  !fs.existsSync(path.join(root, "native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h")),
  "generic native runtime must not contain a basketball gameplay service header.",
);
assert.match(
  exportedMaterialValidationSource,
  /exported_basketball_court_texture_uses_unity_runtime_png/,
  "exported basketball material validation must check the Unity court texture after exported scene remapping.",
);
assert.match(
  courtFbxImportSource,
  /"Material\.002"[\s\S]*"use_external\/path": "res:\/\/assets\/basketball\/materials\/court_unity_runtime\.tres"/,
  "Basketball_Court.fbx import must remap the court material to a stable external Unity runtime material.",
);
assert.match(
  courtUnityMaterialSource,
  /albedo_texture = ExtResource\("1_court_texture"\)/,
  "Unity court material must bind the real imported court texture at import/resource level.",
);
assert.match(
  windowsExportRunnerSource,
  /headless_exported_basketball_material_validation\.gd/,
  "Windows export gate must validate exported basketball material remapping.",
);
assert.match(
  androidExportRunnerSource,
  /headless_exported_basketball_material_validation\.gd/,
  "Android export gate must validate exported basketball material remapping.",
);
assert.match(
  exportedMaterialValidationSource,
  /JSBRADGE_EXPORTED_BASKETBALL_SCENE_BASENAME/,
  "exported basketball material validation must support native and Web basketball exported scenes.",
);
assert.match(
  webExportRunnerSource,
  /headless_exported_basketball_material_validation\.gd/,
  "Web export gate must validate exported basketball material remapping before WeChat/Douyin packaging.",
);
assert.match(
  webExportRunnerSource,
  /basketball_demo/,
  "Web export material validation must target the single basketball acceptance scene.",
);
assert.ok(
  windowsExportRunnerSource.includes("/Missing \\.uid file/"),
  "Windows export gate must reject missing Godot resource UID warnings.",
);
assert.ok(
  androidExportRunnerSource.includes("/Missing \\.uid file/"),
  "Android export gate must reject missing Godot resource UID warnings.",
);
assert.ok(
  webExportRunnerSource.includes("/Missing \\.uid file/"),
  "Web export gate must reject missing Godot resource UID warnings.",
);
for (const relativePath of requiredResourceUidFiles) {
  assert.ok(fs.existsSync(path.join(root, relativePath)), `required Godot resource UID file is missing: ${relativePath}`);
}

console.log("Godot basketball review regression checks passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
