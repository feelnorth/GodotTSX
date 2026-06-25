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
const editorScene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn");
const webScene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn");

assert.match(
  exportPresets,
  /variant\/extensions_support=true/,
  "Web 导出必须启用 GDExtension support，供 C++ typed ABI runtime 使用。",
);
assert.doesNotMatch(
  exportPresets,
  /exclude_filter="[^"]*addons\/jsbradge_runtime\/jsbradge_runtime\.gdextension/,
  "Web 导出不能排除 JsBradge runtime GDExtension manifest。",
);

assert.match(
  exportScript,
  /mainScene:\s*"res:\/\/scenes\/basketball\/basketball_demo_web\.tscn"/,
  "篮球 Web 导出必须使用 Web 商业场景变体。",
);
assert.match(
  exportScript,
  /JSBRADGE_WECHAT_PROFILE\s*\|\|\s*"basketball"/,
  "Web 小游戏导出必须默认使用篮球商业 profile。",
);

const wechatPackageScript = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
const wechatBasketballPackageScript = read("tests/run-wechat-basketball-package.cjs");
assert.match(
  wechatPackageScript,
  /JSBRADGE_MINIGAME_PROFILE\s*\|\|\s*"basketball"/,
  "微信包生成必须默认使用篮球商业 profile。",
);
assert.match(
  wechatPackageScript,
  /assertCommercialMiniGameProfile\(miniGameProfile\)/,
  "微信商业包生成必须拒绝旧 visual/default profile。",
);
assert.match(
  wechatBasketballPackageScript,
  /assertRemoteAssetOutputDirWritable\(\);[\s\S]*runNode\("tests\/run-godot-web-export\.cjs"/,
  "微信篮球商业包必须先检查远程资源目录可写，再执行 Godot Web 导出。",
);

const wechatPackageModule = loadWechatPackageModuleForTest(wechatPackageScript);
assert.throws(
  () => wechatPackageModule.resolveMiniGameProfile(null, { JSBRADGE_WECHAT_PROFILE: "default" }),
  /Invalid JSBRADGE_WECHAT_PROFILE: default/,
);
const basketballProfile = wechatPackageModule.resolveMiniGameProfile(null, { JSBRADGE_WECHAT_PROFILE: "basketball" });
assert.doesNotThrow(() => wechatPackageModule.assertCommercialMiniGameProfile(basketballProfile));

assert.match(
  editorScene,
  /\[node name="JsBradgeRuntime" type="JsBradgeRuntime" parent="\."\]/,
  "编辑器/原生篮球场景必须保留 JsBradgeRuntime 节点。",
);
assert.match(
  editorScene,
  /type="JsBradgeBasketballRuntimeService"[\s\S]*script = ExtResource\("1_ts_game"\)/,
  "编辑器/原生篮球场景必须通过 TS script slot 挂载 C++ 篮球 runtime service。",
);

assert.doesNotMatch(
  webScene,
  /\.gd"|js_script_component\.gd|name="JsScriptComponent"|name="JSGameManagerHost"|name="WebPapiDispatcher"/,
  "Web/小游戏篮球场景不能挂 GDScript、内嵌 JS runtime 组件或旧 Web PAPI host。",
);
assert.match(
  webScene,
  /type="JsBradgeRuntime"[\s\S]*type="JsBradgeBasketballRuntimeService"/,
  "Web/小游戏篮球场景必须保留 C++ runtime service，由小游戏 JS VM 通过 typed ABI 驱动。",
);
assert.match(
  webScene,
  /ball_spawn_point_path = NodePath\("\.\.\/BallSpawnPoint"\)[\s\S]*prescore_trigger_path = NodePath\("\.\.\/PrescoreTrigger"\)[\s\S]*scored_trigger_path = NodePath\("\.\.\/ScoredTrigger"\)/,
  "Web/小游戏篮球场景必须暴露 C++ service 的商业篮球节点路径。",
);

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
      env: {},
      argv: [],
    },
    require: createRequire(packageScriptPath),
  };
  const testSource = source.replace(
    /\nmain\(\);\s*$/,
    "\nmodule.exports = { resolveMiniGameProfile, assertCommercialMiniGameProfile };\n",
  );
  vm.runInNewContext(testSource, sandbox, {
    filename: packageScriptPath,
  });
  return module.exports;
}
