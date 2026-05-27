#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const validationSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "tests", "headless_basketball_validation.gd"),
  "utf8",
);
const parityRunnerSource = fs.readFileSync(
  path.join(root, "tests", "run-godot-basketball-parity.cjs"),
  "utf8",
);
const courtTextureImportSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "assets", "basketball", "models", "12_unity_runtime.png.import"),
  "utf8",
);

assert(
  !validationSource.includes('camera_snapshot.get("fov", reference_camera.get("fov", 0.0))'),
  "camera fov comparison must not default actual snapshot fov from the reference manifest",
);
assert(
  validationSource.includes('camera_snapshot.has("fov")'),
  "camera fov comparison must explicitly require snapshot fov to exist",
);
assert(
  validationSource.includes("is_visible_in_tree()"),
  "visible mesh checks must respect parent visibility",
);
assert(
  validationSource.includes("basketball_reference_manifest_file_exists") &&
    validationSource.includes("basketball_reference_manifest_json_parses") &&
    validationSource.includes("basketball_reference_manifest_has_required_fields"),
  "required manifest failures must report precise check names",
);
assert(
  parityRunnerSource.includes("cwd:") &&
    parityRunnerSource.includes("status:") &&
    parityRunnerSource.includes("signal:"),
  "parity runner child process failures must include cwd, status, and signal",
);
assert.match(
  courtTextureImportSource,
  /^mipmaps\/generate=true$/m,
  "Godot basketball court texture import must preserve Unity enableMipMap: 1.",
);

console.log("Godot basketball review regression checks passed.");
