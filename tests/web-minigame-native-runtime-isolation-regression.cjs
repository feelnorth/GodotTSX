#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

const exportScript = read("tests/run-godot-web-export.cjs");
const exportPresets = read("godot-js-bridge-demo/export_presets.cfg");
const singleScene = read("godot-js-bridge-demo/scenes/runtime_probe/runtime_probe.tscn");
const bodyScene = read("godot-js-bridge-demo/scenes/runtime_probe/probe_body.tscn");
const controllerSource = read("sample-game/runtime-probe/ProbeController.ts");

assert.ok(
  /variant\/extensions_support=true/.test(exportPresets) ||
    (/variant\/extensions_support=false/.test(exportPresets) &&
      /custom_template\/release="res:\/\/export_templates\/web_nothreads_release\.zip"/.test(exportPresets)),
  "Web export must enable GDExtension support or use the statically linked single-WASM Web template.",
);
assert.doesNotMatch(
  exportPresets,
  /exclude_filter="[^"]*addons\/godottsx_runtime\/godottsx_runtime\.gdextension/,
  "Web export must not exclude the GodotTSX runtime GDExtension manifest.",
);

assert.match(
  exportScript,
  /mainScene:\s*"res:\/\/scenes\/runtime_probe\/runtime_probe\.tscn"/,
  "Web export must use the same source scene as editor/native platforms.",
);
assert.match(
  exportScript,
  /GODOTTSX_WECHAT_PROFILE\s*\|\|\s*"runtime-probe"/,
  "Web mini-game export must default to the configured commercial profile.",
);

const wechatPackageScript = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
assert.match(
  wechatPackageScript,
  /GODOTTSX_MINIGAME_PROFILE\s*\|\|\s*miniGameProfile\.name/,
  "WeChat package generation must default to the configured project commercial profile.",
);
assert.match(
  wechatPackageScript,
  /assertCommercialMiniGameProfile\(resolvedMiniGameProfile\)/,
  "WeChat package generation must reject legacy visual/default profiles.",
);

const wechatPackageModule = loadWechatPackageModuleForTest(wechatPackageScript);
assert.throws(
  () => wechatPackageModule.resolveMiniGameProfile(null, { GODOTTSX_WECHAT_PROFILE: "default" }),
  /小游戏 profile 不匹配/,
);
const probeProfile = wechatPackageModule.resolveMiniGameProfile(null, { GODOTTSX_WECHAT_PROFILE: "runtime-probe" });
assert.equal(probeProfile.name, "runtime-probe");
assert.doesNotThrow(() => wechatPackageModule.assertCommercialMiniGameProfile(probeProfile));

assert.match(
  singleScene,
  /\[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="\."\]/,
  "Validation scene must keep the generic GodotTSXRuntime node.",
);
assert.match(
  singleScene,
  /\[node name="ProbeRuntimeService" type="Node3D" parent="\."\][\s\S]*script = ExtResource\("1_ts_controller"\)/,
  "Validation scene must mount gameplay through a TS script slot on a normal Godot node.",
);

assert.match(
  singleScene,
  /type="GodotTSXRuntime"[\s\S]*\[node name="ProbeRuntimeService" type="Node3D" parent="\."\][\s\S]*script = ExtResource\("1_ts_controller"\)/,
  "Web/mini-game must use the same direct TS script slot as editor/native platforms.",
);
assert.doesNotMatch(
  singleScene,
  /metadata\/godottsx_/,
  "Metadata TS anchors are not a commercial gameplay path.",
);
assert.match(
  bodyScene,
  /\[node name="ProbeBody" type="RigidBody3D" groups=\["probe_body"\]\][\s\S]*script = ExtResource\("1_ts_body"\)/,
  "Dynamic body prefab must keep the TS script slot for every platform.",
);
assert.doesNotMatch(
  controllerSource,
  /startBallBehaviour|usesHostManagedBallBehaviour|behaviourHost|runtimeKind/,
  "Probe TS must not contain mini-game-only lifecycle branching.",
);
assert.doesNotMatch(
  controllerSource,
  /probe_body_web/,
  "Probe TS must not load a Web-only no-script prefab.",
);
assert.equal(fs.existsSync(path.join(root, "godot-js-bridge-demo/scenes/runtime_probe/runtime_probe_web.tscn")), false);
assert.equal(fs.existsSync(path.join(root, "godot-js-bridge-demo/scenes/runtime_probe/probe_body_web.tscn")), false);

console.log("Web 小游戏原生 runtime 隔离回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function loadWechatPackageModuleForTest(source) {
  const packageScriptPath = path.join(root, "tools", "package-wechat-minigame", "package-wechat-minigame.cjs");
  const module = { exports: {} };
  const sandbox = {
    __dirname: path.join(root, "tools", "package-wechat-minigame"),
    Buffer,
    console,
    module,
    exports: module.exports,
    process: {
      env: {
        GODOTTSX_GODOT_PROJECT_PATH: path.join(root, "godot-js-bridge-demo"),
      },
      argv: [],
    },
    require: createRequire(packageScriptPath),
  };
  const testSource = source.replace(
    /\nmain\(\);\s*$/,
    "\nmodule.exports = { resolveMiniGameProfile, assertCommercialMiniGameProfile };\n",
  );
  const previousProjectPath = process.env.GODOTTSX_GODOT_PROJECT_PATH;
  process.env.GODOTTSX_GODOT_PROJECT_PATH = path.join(root, "godot-js-bridge-demo");
  try {
    vm.runInNewContext(testSource, sandbox, {
      filename: packageScriptPath,
    });
  } finally {
    if (previousProjectPath === undefined) {
      delete process.env.GODOTTSX_GODOT_PROJECT_PATH;
    } else {
      process.env.GODOTTSX_GODOT_PROJECT_PATH = previousProjectPath;
    }
  }
  return module.exports;
}
