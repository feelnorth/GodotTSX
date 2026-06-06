const assert = require("assert");
const fs = require("fs");
const { createRequire } = require("module");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const exportScript = read("tests/run-godot-web-export.cjs");
const exportPresets = read("godot-js-bridge-demo/export_presets.cfg");
const editorScene = read("godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn");
const webScenePath = "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn";
const webScene = read(webScenePath);

assert.match(
  exportPresets,
  /exclude_filter="[^"]*addons\/jsbradge_runtime\/jsbradge_runtime\.gdextension/,
  "Web export preset must exclude the native GDExtension config so Web/WASM does not try to load web.wasm32 native libraries.",
);

assert.match(
  exportScript,
  /mainScene:\s*"res:\/\/scenes\/basketball\/basketball_demo_web\.tscn"/,
  "Basketball Web export must use the Web-safe scene variant.",
);
assert.match(
  exportScript,
  /JSBRADGE_WECHAT_PROFILE\s*\|\|\s*"basketball"/,
  "Web mini-game export must default to the basketball commercial profile.",
);

const wechatPackageScript = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
assert.match(
  wechatPackageScript,
  /JSBRADGE_MINIGAME_PROFILE\s*\|\|\s*"basketball"/,
  "WeChat package generation must default to the basketball commercial profile.",
);
assert.match(
  wechatPackageScript,
  /assertCommercialMiniGameProfile\(miniGameProfile\)/,
  "WeChat commercial package generation must reject legacy visual/default profiles before writing package output.",
);

const wechatPackageModule = loadWechatPackageModuleForTest(wechatPackageScript);
const defaultProfile = wechatPackageModule.resolveMiniGameProfile(null, { JSBRADGE_WECHAT_PROFILE: "default" });
assert.throws(
  () => wechatPackageModule.assertCommercialMiniGameProfile(defaultProfile),
  /Commercial WeChat package profile is not allowed/,
);
const basketballProfile = wechatPackageModule.resolveMiniGameProfile(null, { JSBRADGE_WECHAT_PROFILE: "basketball" });
assert.doesNotThrow(() => wechatPackageModule.assertCommercialMiniGameProfile(basketballProfile));

assert.match(
  editorScene,
  /\[node name="JsBradgeRuntime" type="JsBradgeRuntime" parent="\."\]/,
  "Editor/native basketball scene must keep the native JsBradgeRuntime node.",
);
assert.match(
  editorScene,
  /res:\/\/addons\/jsbradge_runtime\/js_script_component\.gd/,
  "Editor/native basketball scene must keep the native script component.",
);

assert.doesNotMatch(
  webScene,
  /type="JsBradgeRuntime"|js_script_component\.gd|name="JsScriptComponent"/,
  "Web/minigame basketball scene must not reference native JsBradgeRuntime or JsScriptComponent.",
);
assert.match(
  webScene,
  /name="BridgeRuntime"|name="JSGameManagerHost"|js_class_name = "JSGameManager"/,
  "Web/minigame basketball scene must keep the platform-JS BridgeRuntime and JSGameManagerHost route.",
);
assert.match(
  webScene,
  /runtime_backend_path = NodePath\(""\)/,
  "Web/minigame basketball scene must leave runtime_backend_path empty so events go to the mini-game platform JS engine.",
);

console.log("Web mini-game native runtime isolation regression passed.");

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
