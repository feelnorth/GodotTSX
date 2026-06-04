#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");

function resolveGodotResourcePath(value, manifestPath) {
  const source = String(value || "");
  if (source.startsWith("res://")) {
    return path.join(root, "godot-js-bridge-demo", source.slice("res://".length));
  }
  if (path.isAbsolute(source)) return source;
  return path.join(path.dirname(manifestPath), source);
}

function validateManifest(manifest, manifestPath) {
  const errors = [];
  if (!manifest || typeof manifest !== "object") errors.push("manifest must be object");
  if (!manifest.entry) errors.push("manifest.entry is required");
  if (manifest.businessLogicOwner !== "typescript") errors.push("businessLogicOwner must be typescript");
  if (manifest.runtimeContract !== "jsbradge-jsenv-v1") errors.push("runtimeContract must be jsbradge-jsenv-v1");
  if (!Array.isArray(manifest.scripts) || manifest.scripts.length === 0) errors.push("manifest.scripts is required");
  const entryPath = path.join(path.dirname(manifestPath), manifest.entry || "");
  if (manifest.entry && !fs.existsSync(entryPath)) errors.push(`entry missing:${entryPath}`);
  return errors;
}

function validateScriptMetadata(source) {
  const errors = [];
  for (const token of ["@jsbradge class", "@jsbradge manifest", "@jsbradge runtime", "@jsbradge owner typescript"]) {
    if (!source.includes(token)) errors.push(`script metadata missing:${token}`);
  }
  return errors;
}

function main(argv) {
  const manifestPath = path.resolve(argv[2] || "sample-game/editor-commercial-flow/jsbradge.bundle.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const errors = validateManifest(manifest, manifestPath);
  for (const script of manifest.scripts || []) {
    const sourcePath = resolveGodotResourcePath(script.source, manifestPath);
    if (!fs.existsSync(sourcePath)) {
      errors.push(`script missing:${sourcePath}`);
      continue;
    }
    errors.push(...validateScriptMetadata(fs.readFileSync(sourcePath, "utf8")));
  }
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
    return;
  }
  console.log("commercial_authoring_validation_passed");
}

if (require.main === module) main(process.argv);
module.exports = { resolveGodotResourcePath, validateManifest, validateScriptMetadata };
