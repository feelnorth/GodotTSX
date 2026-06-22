#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "commercial-release-package");
const manifestPath = path.join(outputDir, "jsbradge-commercial-release-manifest.json");

const manifest = {
  schemaVersion: 1,
  packageName: "JsBradge",
  releaseType: "commercial-sdk",
  artifacts: {
    jsSdk: {
      entry: "dist/js-core/index.js",
      types: "dist/js-core/index.d.ts",
      sourceEntrypoints: [
        "js-core/index.ts",
        "js-core/runtime.ts",
        "js-core/godot-typed-api.ts",
        "js-core/behaviour-runtime.ts",
        "js-core/platform.ts",
        "js-core/generated/godot.typed.ids.ts",
        "js-core/generated/godot.typed.generated.ts",
      ],
    },
    godotPlugin: "godot-js-bridge-demo/addons/jsbradge_runtime",
    nativeRuntime: "godot-js-bridge-demo/addons/jsbradge_runtime/bin",
    minigameAdapters: [
      "tools/package-wechat-minigame",
      "tools/package-douyin-minigame",
    ],
    minigameAdapterEntrypoints: [
      "tools/package-wechat-minigame/package-wechat-minigame.cjs",
      "tools/package-douyin-minigame/package-douyin-minigame.cjs",
    ],
    samples: [],
    sampleProjects: [
      {
        name: "godot-js-bridge-demo",
        includes: [
          "godot-js-bridge-demo/project.godot",
          "godot-js-bridge-demo/export_presets.cfg",
          "godot-js-bridge-demo/scenes/basketball",
          "godot-js-bridge-demo/assets/basketball",
          "godot-js-bridge-demo/native-js/puerts-basketball/JSGameManager.js",
          "godot-js-bridge-demo/native-js/puerts-basketball/JSBallBehaviour.js",
          "godot-js-bridge-demo/native-js/puerts-basketball/entry.js",
          "godot-js-bridge-demo/native-js/puerts-basketball/Base/base.js",
        ],
        excludes: [
          "godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd",
          "godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd",
          "godot-js-bridge-demo/native-js/puerts-basketball/Base/godot.js",
        ],
      },
    ],
  },
  legacyExcluded: {
    papi: [
      "native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp",
      "native/jsbradge_runtime/core/native_godot_papi_dispatcher.h",
      "js-core/godot-papi-runtime.ts",
      "js-core/godot-api.ts",
      "js-core/generated/godot.generated.ts",
      "tools/web-wasm-papi-performance",
      "tests/native-godot-papi-dispatcher-regression.cjs",
      "tests/web-wasm-cpp-dispatcher-regression.cjs",
    ],
  },
  docs: {
    overview: "docs/product/README.md",
    runtimeBackends: "docs/product/runtime-backends.md",
    godotEditorWorkflow: "docs/product/godot-editor-workflow.md",
    minigameExport: "docs/product/minigame-export.md",
    nativePlatforms: "docs/product/native-platforms.md",
    debugging: "docs/product/debugging.md",
    performanceAndSize: "docs/product/performance-and-size.md",
    releaseChecklist: "docs/product/release-checklist.md",
  },
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(`商业发布包 manifest 已生成：${path.relative(root, manifestPath)}`);
