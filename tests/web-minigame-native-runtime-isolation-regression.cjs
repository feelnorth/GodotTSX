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
  /variant\/extensions_support=true/,
  "Web export preset 必须为商业 Web/WASM dispatcher 启用 GDExtension support。",
);
assert.doesNotMatch(
  exportPresets,
  /exclude_filter="[^"]*addons\/jsbradge_runtime\/jsbradge_runtime\.gdextension/,
  "Web export preset 不能排除 JsBradge runtime GDExtension manifest。",
);

assert.match(
  exportScript,
  /mainScene:\s*"res:\/\/scenes\/basketball\/basketball_demo_web\.tscn"/,
  "篮球 Web 导出必须使用 Web 安全场景变体。",
);
assert.match(
  exportScript,
  /JSBRADGE_WECHAT_PROFILE\s*\|\|\s*"basketball"/,
  "Web 小游戏导出必须默认使用篮球商业 profile。",
);
assert.doesNotMatch(
  exportScript,
  /Missing godot-js-bridge-demo\/export_presets\.cfg|Missing Godot 4\.6\.2 export templates|Godot executable not found|Missing exported file|Exported file is empty|Godot Web\/WASM export smoke validation passed|Restored godot-js-bridge-demo\/project\.godot|Invalid JSBRADGE_WECHAT_PROFILE|Invalid Godot main scene resource path|Godot main scene does not exist|Unable to find run\/main_scene/i,
  "Godot Web/WASM 导出门禁的用户可见诊断和完成输出必须使用中文。",
);

const wechatPackageScript = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
assert.match(
  wechatPackageScript,
  /JSBRADGE_MINIGAME_PROFILE\s*\|\|\s*"basketball"/,
  "微信包生成必须默认使用篮球商业 profile。",
);
assert.match(
  wechatPackageScript,
  /assertCommercialMiniGameProfile\(miniGameProfile\)/,
  "微信商业包生成必须在写入输出前拒绝旧 visual/default profile。",
);
const wechatBasketballPackageScript = read("tests/run-wechat-basketball-package.cjs");
assert.match(
  wechatBasketballPackageScript,
  /"E:\\\\work\\\\hotupdate\\\\jsbradge\\\\godot-js-bridge-demo"/,
  "微信篮球商业包脚本默认必须发布到本机 8999 nginx 实际服务目录，避免开发工具继续加载旧 PCK。",
);
assert.match(
  wechatBasketballPackageScript,
  /"http:\/\/127\.0\.0\.1:8999\/hotupdate\/jsbradge\/godot-js-bridge-demo"/,
  "微信篮球商业包脚本默认必须使用本机 8999 nginx hotupdate 地址。",
);
assert.match(
  wechatBasketballPackageScript,
  /assertDownloadedRemoteAssetsMatchPackage\(\)/,
  "微信篮球商业包脚本必须下载 manifest 中的 remoteUrl 并校验实际返回的 size/hash。",
);
assert.match(
  wechatBasketballPackageScript,
  /downloadAsset\(asset\.remoteUrl\)/,
  "微信篮球商业包脚本必须校验微信开发工具实际会下载到的远程资源。",
);
assert.match(
  wechatBasketballPackageScript,
  /assertRemoteAssetOutputDirWritable\(\);[\s\S]*runNode\("tests\/run-godot-web-export\.cjs"/,
  "微信篮球商业包脚本必须在 Godot 导出前检查远程资源发布目录可写。",
);
assert.doesNotMatch(
  wechatBasketballPackageScript,
  /Puerts Basketball WeChat package profile validation passed|Basketball WeChat package must contain|Published remote asset|Missing published remote asset|Refusing to access path outside expected directory/i,
  "微信篮球商业包检查脚本的用户可见诊断和完成输出必须使用中文。",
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
  "编辑器/原生篮球场景必须保留原生 JsBradgeRuntime 节点。",
);
assert.match(
  editorScene,
  /res:\/\/addons\/jsbradge_runtime\/js_script_component\.gd/,
  "编辑器/原生篮球场景必须保留原生脚本组件。",
);

assert.doesNotMatch(
  webScene,
  /js_script_component\.gd|name="JsScriptComponent"/,
  "Web/小游戏篮球场景不能通过内嵌原生 JS runtime 运行业务 TS。",
);
assert.match(
  webScene,
  /type="JsBradgeRuntime"|name="WebPapiDispatcher"|web_papi_dispatcher\.gd/,
  "Web/小游戏篮球场景必须通过 Web/WASM C++ dispatcher 路由 PAPI。",
);
assert.match(
  webScene,
  /name="JSGameManagerHost"|js_class_name = "JSGameManager"/,
  "Web/小游戏篮球场景必须保留平台 JS 的 JSGameManagerHost 路径。",
);
assert.match(
  webScene,
  /runtime_backend_path = NodePath\(""\)/,
  "Web/小游戏篮球场景必须保持 runtime_backend_path 为空，让事件进入小游戏平台 JS 引擎。",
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
