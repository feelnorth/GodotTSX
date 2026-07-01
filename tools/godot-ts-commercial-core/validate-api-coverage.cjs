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

const requiredClasses = [
  "Object",
  "Node",
  "Node3D",
  "Camera3D",
  "MeshInstance3D",
  "PhysicsBody3D",
  "RigidBody3D",
  "CharacterBody3D",
  "RayCast3D",
  "Area3D",
  "CanvasItem",
  "Control",
  "Label",
  "Button",
  "Node2D",
  "Sprite2D",
  "ColorRect",
  "Resource",
  "Texture2D",
  "CompressedTexture2D",
  "PackedScene",
  "Material",
  "StandardMaterial3D",
  "ResourceLoader",
  "Engine",
  "ProjectSettings",
  "Input",
  "Time",
];
const minimumMethods = 35;
const minimumProperties = 25;
const minimumSignals = 8;
const missing = requiredClasses.filter((name) => !exposure.classes[name]);
const manifestPath = path.join(root, "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const manifest = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
  : { classes: {} };

let typedFastPathMembers = 0;
let variantSlowPathMembers = 0;
let unsupportedMembers = 0;
for (const cls of Object.values(manifest.classes || {})) {
  for (const bucketName of ["methods", "properties", "signals"]) {
    for (const member of Object.values(cls[bucketName] || {})) {
      if (member.path === "variant-slow-path") {
        variantSlowPathMembers += 1;
      } else if (member.path === "unsupported") {
        unsupportedMembers += 1;
      } else {
        typedFastPathMembers += 1;
      }
    }
  }
}

const result = {
  schemaVersion: 1,
  ok:
    missing.length === 0 &&
    report.failClosed === true &&
    report.generatedClasses >= requiredClasses.length &&
    report.generatedMethods >= minimumMethods &&
    report.generatedProperties >= minimumProperties &&
    report.generatedSignals >= minimumSignals &&
    unsupportedMembers === 0,
  missing,
  minimumMethods,
  minimumProperties,
  minimumSignals,
  generatedClasses: report.generatedClasses,
  generatedMethods: report.generatedMethods,
  generatedProperties: report.generatedProperties,
  generatedSignals: report.generatedSignals,
  typedFastPathMembers,
  variantSlowPathMembers,
  unsupportedMembers,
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
