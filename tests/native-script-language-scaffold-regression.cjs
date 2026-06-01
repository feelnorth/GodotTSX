#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const extensionApi = JSON.parse(
  fs.readFileSync(path.join(root, "godot-js-bridge-demo", "extension_api.json"), "utf8"),
);

function classByName(name) {
  return extensionApi.classes.find((cls) => cls.name === name);
}

function methodNames(name) {
  const cls = classByName(name);
  assert.ok(cls, `Godot extension_api.json must expose ${name}.`);
  return new Set((cls.methods || []).map((method) => method.name));
}

for (const [className, requiredMethods] of Object.entries({
  ScriptLanguageExtension: ["_get_name", "_get_extension", "_get_recognized_extensions", "_create_script", "_validate"],
  ScriptExtension: ["_can_instantiate", "_instance_create", "_get_source_code", "_set_source_code", "_get_language"],
  ResourceFormatLoader: ["_get_recognized_extensions", "_handles_type", "_get_resource_type", "_load"],
})) {
  const methods = methodNames(className);
  for (const method of requiredMethods) {
    assert.ok(methods.has(method), `${className} must expose ${method}.`);
  }
}

console.log("Native TS/JS ScriptLanguage API feasibility regression passed.");
