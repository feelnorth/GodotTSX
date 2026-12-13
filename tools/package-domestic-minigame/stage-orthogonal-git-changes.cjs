#!/usr/bin/env node
"use strict";

// 跨平台小游戏（13 平台）+ HarmonyOS NEXT + GodotTSX Studio 编辑器导出面板正交文件暂存助手。
// 严格隔离另一个性能优化 AI 在 native/godottsx_runtime/* 与 bin/* 中未提交的改动，
// 支持 --print（仅列出正交改动路径）与 --stage（仅 git add 这批正交路径，待性能工作流收尾后统一提交）。

const childProcess = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");

const ORTHOGONAL_CROSS_PLATFORM_PATHS = Object.freeze([
  "godot-js-bridge-demo/addons/godottsx_editor/godottsx_debugger_panel.gd",
  "godot-js-bridge-demo/addons/godottsx_editor/godottsx_scripts_panel.gd",
  "godot-js-bridge-demo/addons/godottsx_editor/godottsx_tools_panel.gd",
  "godot-js-bridge-demo/addons/godottsx_editor/godottsx_trim_export_panel.gd",
  "godot-js-bridge-demo/addons/godottsx_editor/plugin.gd",
  "dist/js-core/hot-update.d.ts",
  "dist/js-core/hot-update.js",
  "js-core/hot-update.ts",
  "mini-game-host/platforms",
  "mini-game-host/shared-sdk/commercial-manifest.js",
  "mini-game-host/shared-sdk/platform-contract.js",
  "mini-game-host/shared-sdk/platform-registry.js",
  "mini-game-host/shared-sdk/runtime-backend.js",
  "ohos-host",
  "package.json",
  "tests/godottsx-editor-workbench-and-trim-regression.cjs",
  "tests/harmonyos-next-native-jsvm-regression.cjs",
  "tests/minigame-13platform-hotupdate-rollback-regression.cjs",
  "tests/minigame-profiles-rpk-cert-and-auditor-regression.cjs",
  "tests/minigame-remote-pck-cache-and-splash-regression.cjs",
  "tests/ts2cpp-v2-il2cpp-and-slot-shuffle-regression.cjs",
  "tests/validate-domestic-minigame-packages.cjs",
  "tools/godottsx-aot/aot-eligibility-and-gdclass-compiler.cjs",
  "tools/godottsx-aot/link-monolithic-native-runtime.cjs",
  "tools/godottsx-aot/ts2cpp-v2-extensions.cjs",
  "tools/godottsx-cli/godottsx-cli.cjs",
  "tools/minigame-project-config/export-profiles-store.cjs",
  "tools/minigame-project-config/minigame-project-config.cjs",
  "tools/package-alipay-minigame",
  "tools/package-bilibili-minigame",
  "tools/package-domestic-minigame",
  "tools/package-harmonyos-next",
  "tools/package-honor-minigame",
  "tools/package-huawei-minigame",
  "tools/package-kuaishou-minigame",
  "tools/package-meituan-minigame",
  "tools/package-oppo-minigame",
  "tools/package-qq-minigame",
  "tools/package-sample-minigame/package-sample-minigame.cjs",
  "tools/package-taobao-minigame",
  "tools/package-vivo-minigame",
  "tools/package-xiaomi-minigame",
  "wechat-host/godottsx-minigame-compat.js",
]);

if (require.main === module) {
  const mode = process.argv.includes("--stage") ? "stage" : "print";
  if (mode === "stage") {
    childProcess.execFileSync("git", ["add", "--", ...ORTHOGONAL_CROSS_PLATFORM_PATHS], {
      cwd: root,
      stdio: "inherit",
    });
    console.log(`已精确暂存 ${ORTHOGONAL_CROSS_PLATFORM_PATHS.length} 项跨平台小游戏 / HarmonyOS NEXT / Studio 面板正交改动（未触碰任何 V8 性能优化未提交文件）。`);
  } else {
    console.log(JSON.stringify({ count: ORTHOGONAL_CROSS_PLATFORM_PATHS.length, paths: ORTHOGONAL_CROSS_PLATFORM_PATHS }, null, 2));
  }
}

module.exports = {
  ORTHOGONAL_CROSS_PLATFORM_PATHS,
};
