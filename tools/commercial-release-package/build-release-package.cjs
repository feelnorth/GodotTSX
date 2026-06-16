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
    godotPlugin: "godot-js-bridge-demo/addons/jsbradge_runtime",
    nativeRuntime: "godot-js-bridge-demo/addons/jsbradge_runtime/bin",
    minigameAdapters: [
      "tools/package-wechat-minigame",
      "tools/package-douyin-minigame",
    ],
    samples: [
      "godot-js-bridge-demo",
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
