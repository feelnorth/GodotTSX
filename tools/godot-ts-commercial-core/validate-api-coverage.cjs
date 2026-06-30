#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const exposure = JSON.parse(
  fs.readFileSync(path.join(root, "tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json"), "utf8"),
);
const reportPath = path.join(root, ".generated/godot-typed-bindings/godot-typed-binding-report.json");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

const requiredClasses = ["Object", "Node", "Node3D", "RigidBody3D", "Resource", "PackedScene", "ResourceLoader"];
const missing = requiredClasses.filter((name) => !exposure.classes[name]);

const result = {
  schemaVersion: 1,
  ok: missing.length === 0 && report.failClosed === true && report.generatedClasses >= requiredClasses.length,
  missing,
  generatedClasses: report.generatedClasses,
  generatedMethods: report.generatedMethods,
  generatedProperties: report.generatedProperties,
  generatedSignals: report.generatedSignals,
};

fs.mkdirSync(path.join(root, ".generated/godot-typed-bindings"), { recursive: true });
fs.writeFileSync(
  path.join(root, ".generated/godot-typed-bindings/godot-typed-api-coverage.json"),
  `${JSON.stringify(result, null, 2)}\n`,
  "utf8",
);

if (!result.ok) {
  console.error(JSON.stringify(result, null, 2));
  process.exit(1);
}

console.log("Godot TS generated API coverage passed.");
