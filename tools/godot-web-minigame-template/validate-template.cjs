#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const {
  EXPECTED_GODOT_VERSION,
  validateGodotWebMiniGameTemplate,
} = require("./godot-web-minigame-template.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultRuntimeJsPath = path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "godot", "index.js");
const webExportMetadataPath = path.join(
  root,
  "godot-js-bridge-demo",
  "build",
  "wechatgame",
  "godot",
  "jsbradge.web-export.json",
);
const outputPath = path.join(root, ".generated-checks", "godot-web-minigame-template.json");
const metadata = fs.existsSync(webExportMetadataPath)
  ? JSON.parse(fs.readFileSync(webExportMetadataPath, "utf8"))
  : null;

const report = validateGodotWebMiniGameTemplate({
  runtimeJsPath: process.env.JSBRADGE_GODOT_RUNTIME_JS || defaultRuntimeJsPath,
  expectedGodotVersion:
    process.env.JSBRADGE_GODOT_TEMPLATE_VERSION ||
    (metadata && metadata.template && metadata.template.godotVersion) ||
    EXPECTED_GODOT_VERSION,
});
report.webExportMetadata = metadata;

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Godot Web mini-game template validation passed: ${outputPath}`);
