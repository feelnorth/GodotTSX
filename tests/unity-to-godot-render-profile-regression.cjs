#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const manifestBuilder = path.join(root, "tools", "puerts-basketball-reference", "build-reference-manifest.cjs");
const profileBuilder = path.join(root, "tools", "unity-to-godot-render-profile", "build-render-profile.cjs");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-unity-godot-profile-"));
const referenceDir = path.join(tempDir, "reference");
const profilePath = path.join(tempDir, "unity-basketball-render-profile.json");

run(manifestBuilder, ["--out", referenceDir], "reference manifest generation failed");
run(
  profileBuilder,
  [
    "--reference",
    path.join(referenceDir, "reference-manifest.json"),
    "--out",
    profilePath,
  ],
  "render profile generation failed",
);

assert.ok(fs.existsSync(profilePath), "render profile must be written.");
const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));

assert.strictEqual(profile.kind, "unity-to-godot-render-profile");
assert.strictEqual(profile.source.engine, "Unity Built-in");
assert.strictEqual(profile.source.colorSpace, "Gamma");
assert.strictEqual(profile.source.scene, "Puerts Unity 2_Basketball");
assert.strictEqual(profile.target.engine, "Godot 4 GL Compatibility");

assert.deepStrictEqual(profile.project.rendering.msaa3d, {
  godotSetting: "rendering/anti_aliasing/quality/msaa_3d",
  value: 3,
  reason: "Unity editor reference uses MSAA and the Godot frame probe is closest with Viewport.MSAA_8X.",
});

assert.deepStrictEqual(profile.environment.backgroundColor, [0.411765, 0.384314, 0.360784, 1]);
assert.deepStrictEqual(profile.environment.ambientProbeFloorColor, [
  0.118220739,
  0.190076739,
  0.340963334,
  1,
]);
assert.strictEqual(profile.environment.ambientSource, "UnityAmbientProbeFloorApproximation");

assert.deepStrictEqual(profile.court.material.sourceUnityColor, [1, 1, 1, 1]);
assert.deepStrictEqual(profile.court.material.godotAlbedoColor, [1.045, 1.205, 1.43, 1]);
assert.strictEqual(profile.court.material.compensationRule, "unity-built-in-gamma-standard-texture-v1");
assert.strictEqual(profile.court.material.texture, "res://assets/basketball/models/12_unity_runtime.png");
assert.strictEqual(profile.court.material.sourceUnityRoughness, 0.5);
assert.strictEqual(profile.court.material.sourceUnityMetallic, 0);
assert.strictEqual(profile.court.material.diffuseMode, 1);
assert.strictEqual(profile.court.material.roughness, 0.65);
assert.strictEqual(profile.court.material.metallic, 0.025);
assert.strictEqual(profile.court.material.metallicSpecular, 0.7);

assert.deepStrictEqual(profile.importedMaterials.untexturedGodotAlbedoScale, [0.8645, 0.8645, 0.836, 1]);
assert.strictEqual(
  profile.importedMaterials.compensationRule,
  "unity-built-in-gamma-standard-untextured-material-v1",
);

assert.deepStrictEqual(profile.directionalLight.sourceUnityQuaternion, [
  0.40821788,
  -0.23456968,
  0.10938163,
  0.8754261,
]);
assert.deepStrictEqual(profile.directionalLight.color, [1, 0.95686275, 0.8392157, 1]);
assert.strictEqual(profile.directionalLight.energy, 1);
assert.strictEqual(profile.directionalLight.shadowBias, 0.05);
assert.strictEqual(profile.directionalLight.shadowNormalBias, 0.4);
assert.strictEqual(profile.directionalLight.shadowBlur, 0.25);
assert.strictEqual(profile.directionalLight.shadowOpacity, 0.83);
assert.strictEqual(profile.directionalLight.lightAngularDistance, 0.8);
assert.strictEqual(profile.directionalLight.directionalShadowMaxDistance, 65);
assert.strictEqual(profile.directionalLight.compensationRule, "unity-soft-shadow-probe-v1");

const managerSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "scripts", "basketball", "basketball_game_manager.gd"),
  "utf8",
);
assert.match(
  managerSource,
  /UNITY_RENDER_PROFILE_PATH := "res:\/\/assets\/basketball\/render_profiles\/unity_basketball_render_profile\.json"/,
  "Basketball manager must load the generated Unity-to-Godot render profile.",
);
assert.match(
  managerSource,
  /_profile_color\("court\.material\.godotAlbedoColor"/,
  "Basketball manager must read the court material compensation from the render profile.",
);
assert.match(
  managerSource,
  /_profile_int\("court\.material\.diffuseMode"/,
  "Basketball manager must read the court diffuse shader compatibility mode from the render profile.",
);
assert.match(
  managerSource,
  /_profile_float\("court\.material\.metallicSpecular"/,
  "Basketball manager must read the court specular compatibility from the render profile.",
);
assert.match(
  managerSource,
  /_profile_float\("directionalLight\.directionalShadowMaxDistance"/,
  "Basketball manager must read directional shadow calibration from the render profile.",
);
assert.match(
  managerSource,
  /_profile_color\("importedMaterials\.untexturedGodotAlbedoScale"/,
  "Basketball manager must read untextured imported material compensation from the render profile.",
);

console.log("Unity-to-Godot render profile regression passed.");

function run(script, args, message) {
  const result = childProcess.spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.strictEqual(result.status, 0, message);
}
