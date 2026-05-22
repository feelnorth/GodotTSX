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
const outputPath = path.join(root, ".generated-checks", "godot-web-minigame-template.json");

const report = validateGodotWebMiniGameTemplate({
  runtimeJsPath: process.env.JSBRADGE_GODOT_RUNTIME_JS || defaultRuntimeJsPath,
  expectedGodotVersion: process.env.JSBRADGE_GODOT_TEMPLATE_VERSION || EXPECTED_GODOT_VERSION,
});

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Godot Web mini-game template validation passed: ${outputPath}`);
