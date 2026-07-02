#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const outDir = path.join(root, "native/jsbradge_runtime/generated");

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const candidates = Array.isArray(report.ptrcallCandidates) ? report.ptrcallCandidates : [];

function writeIfChanged(filePath, content) {
  if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === content) {
    return false;
  }
  fs.writeFileSync(filePath, content, "utf8");
  return true;
}

const header = [
  "#pragma once",
  "",
  "#include \"../core/jsbradge_typed_binding_registry.h\"",
  "",
  "namespace godot {",
  "",
  "void register_generated_godot_ptrcall_bindings(JsBradgeTypedBindingRegistry &registry);",
  "",
  "} // namespace godot",
  "",
].join("\n");

const body = [
  "#include \"godot_ptrcall_bindings.h\"",
  "",
  "namespace godot {",
  "",
  "void register_generated_godot_ptrcall_bindings(JsBradgeTypedBindingRegistry &registry) {",
  "  // generated direct_call / ptrcall candidate registrations",
  ...candidates.map((item) => `  registry.mark_ptrcall_candidate(${JSON.stringify(item.member)});`),
  "}",
  "",
  "} // namespace godot",
  "",
].join("\n");

fs.mkdirSync(outDir, { recursive: true });
const headerChanged = writeIfChanged(path.join(outDir, "godot_ptrcall_bindings.h"), header);
const bodyChanged = writeIfChanged(path.join(outDir, "godot_ptrcall_bindings.cpp"), body);
console.log("Godot ptrcall bindings generated.");
if (!headerChanged && !bodyChanged) {
  console.log("Godot ptrcall bindings unchanged; preserved source mtimes.");
}
