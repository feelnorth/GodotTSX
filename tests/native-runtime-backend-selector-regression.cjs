#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..");
const runtimeSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"), "utf8");
const embeddedValidation = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/tests/headless_embedded_js_runtime_validation.gd"),
  "utf8",
);
const editorValidation = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/tests/headless_editor_commercial_runtime_validation.gd"),
  "utf8",
);

for (const platform of ["windows", "android"]) {
  const defaultManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform });
  assert.equal(defaultManifest.kind, "native-embedded");
  assert.equal(defaultManifest.engine, "v8");
  assert.equal(defaultManifest.platform, platform);
  assert.equal(defaultManifest.availableEngines.includes("v8"), true);
}
assert.equal(
  runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows", engine: "v8" }).buildGate,
  "test:windows-v8-development-stage",
);

for (const platform of ["editor", "windows", "android", "ios", "macos"]) {
  const manifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform, engine: "quickjs-ng" });
  assert.equal(manifest.kind, "native-embedded");
  assert.equal(manifest.engine, "quickjs-ng");
  assert.equal(manifest.platform, platform);
  assert.deepEqual(manifest.availableEngines.includes("quickjs-ng"), true);
}

assert.throws(
  () => runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows", engine: "wechat-jsvm" }),
  /unsupported_native_engine/
);
assert.throws(
  () => runtimeBackend.createNativeRuntimeBackendManifest({ platform: "ios", engine: "v8" }),
  /unsupported_native_engine/
);

assert.match(runtimeSource, /select_runtime_backend/);
assert.match(runtimeSource, /normalize_requested_runtime_engine/);
assert.match(runtimeSource, /normalize_native_runtime_platform/);
assert.match(runtimeSource, /build_gate_for_runtime_backend/);
assert.match(runtimeSource, /artifact_kind_for_runtime_backend/);
assert.match(runtimeSource, /select_runtime_backend_instance/);
assert.match(runtimeSource, /make_backend_selection_diagnostic/);
assert.match(runtimeSource, /requested_runtime_engine/);
assert.match(runtimeSource, /native_runtime_platform/);
assert.match(runtimeSource, /backend_selection_error/);
assert.doesNotMatch(runtimeSource, /if \(requested_runtime_engine != "quickjs-ng"\)[\s\S]*?diagnostic\["code"\] = backend_selection_error;[\s\S]*?if \(requested_runtime_engine != "quickjs-ng"\)[\s\S]*?diagnostic\["code"\] = backend_selection_error;/);
assert.match(runtimeSource, /backend\["id"\]\s*=\s*String\(native_runtime_platform\) \+ String\("-"\) \+ selected_engine/);
assert.match(runtimeSource, /requestedEngine/);
assert.match(runtimeSource, /runtimePlatform/);
assert.match(runtimeSource, /availableEngines/);
assert.match(runtimeSource, /available_engines_for_runtime_platform/);
assert.match(runtimeSource, /runtime_engine_supported_for_platform/);
assert.match(runtimeSource, /available_engines\.push_back\("v8"\)/);
assert.match(runtimeSource, /available_engines\.push_back\("javascriptcore"\)/);
assert.match(runtimeSource, /available_engines\.push_back\("nodejs"\)/);
assert.match(runtimeSource, /selectionStatus/);
assert.match(runtimeSource, /selectionPolicy/);
assert.match(runtimeSource, /commercialSelectable/);
assert.match(runtimeSource, /target_evidence_gate_for_runtime_backend/);
assert.match(runtimeSource, /target_evidence_required_for_runtime_backend/);
assert.match(runtimeSource, /target_evidence_matches_runtime_backend/);
assert.match(runtimeSource, /target_evidence_status_for_runtime_backend/);
assert.match(runtimeSource, /targetEvidenceRequired/);
assert.match(runtimeSource, /targetEvidenceClosed/);
assert.match(runtimeSource, /targetEvidenceGate/);
assert.match(runtimeSource, /targetEvidenceStatus/);
assert.match(runtimeSource, /target_evidence_closed/);
assert.match(runtimeSource, /backend_commercial_selectable/);
assert.match(
  runtimeSource,
  /backend\["commercialSelectable"\]\s*=\s*backend_commercial_selectable\s*&&\s*target_evidence_closed\s*&&\s*backend_selection_error\.is_empty\(\)/,
);
assert.doesNotMatch(
  runtimeSource,
  /backend\["commercialSelectable"\]\s*=\s*bool\(Variant\(backend\.get\("commercialSelectable",\s*backend_selection_error\.is_empty\(\)\)\)\)/,
);
assert.doesNotMatch(runtimeSource, /backend\["id"\]\s*=\s*backend_selection_error\.is_empty\(\)\s*\?\s*String\("editor-quickjs-ng"\)/);
assert.match(runtimeSource, /artifactKind/);
assert.match(runtimeSource, /buildGate/);
assert.match(runtimeSource, /fallbackAllowed/);
assert.match(runtimeSource, /fallbackApplied/);
assert.match(runtimeSource, /native_engine_not_implemented/);
assert.match(runtimeSource, /unsupported_native_engine/);
assert.match(runtimeSource, /Requested unsupported native runtime engine for platform\./i);
assert.match(runtimeSource, /return "test:windows-v8-development-stage";/);

assert.match(embeddedValidation, /"v8"/);
assert.doesNotMatch(embeddedValidation, /"quickjs-ng"/);
assert.match(embeddedValidation, /test:windows-v8-development-stage/);

for (const validation of [embeddedValidation, editorValidation]) {
  assert.match(validation, /selectionPolicy/);
  assert.match(validation, /no-fallback/);
  assert.match(validation, /commercialSelectable/);
  assert.match(validation, /artifactKind/);
  assert.match(validation, /buildGate/);
  assert.match(validation, /fallbackAllowed/);
}

console.log("Native runtime backend selector regression passed.");
