#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function validateJsBradgeBundleManifest({ root, manifestPath, manifest } = {}) {
  const resolvedRoot = path.resolve(root || process.cwd());
  const resolvedManifestPath = manifestPath ? path.resolve(manifestPath) : "";
  const loaded = manifest || readManifest(resolvedManifestPath);

  if (!loaded || typeof loaded !== "object" || Array.isArray(loaded)) {
    throw new Error("jsbradge_bundle_manifest_invalid");
  }
  if (loaded.owner !== "typescript") {
    throw new Error("jsbradge_bundle_owner_invalid");
  }
  if (!Array.isArray(loaded.scripts) || loaded.scripts.length === 0) {
    throw new Error("jsbradge_bundle_scripts_empty");
  }
  if (!Array.isArray(loaded.platforms) || !loaded.platforms.includes("wechat") || !loaded.platforms.includes("douyin")) {
    throw new Error("jsbradge_bundle_platforms_invalid");
  }

  for (const script of loaded.scripts) {
    if (!script || typeof script !== "object" || !script.className || !script.source) {
      throw new Error("jsbradge_bundle_script_invalid");
    }
    const sourcePath = resolveManifestPath(resolvedRoot, resolvedManifestPath, script.source);
    if (!fs.existsSync(sourcePath)) {
      throw new Error("jsbradge_bundle_script_not_found");
    }
  }

  return loaded;
}

function readManifest(manifestPath) {
  if (!manifestPath) throw new Error("jsbradge_bundle_manifest_path_missing");
  if (!fs.existsSync(manifestPath)) throw new Error("jsbradge_bundle_manifest_not_found");
  return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

function resolveManifestPath(root, manifestPath, value) {
  if (!value || typeof value !== "string") throw new Error("jsbradge_bundle_path_invalid");
  if (/^[A-Za-z]:[\\/]/.test(value) || path.isAbsolute(value)) return path.resolve(value);
  if (value.startsWith("res://")) {
    return path.resolve(path.resolve(root || process.cwd(), "godot-js-bridge-demo"), value.slice("res://".length));
  }
  if (manifestPath) return path.resolve(path.dirname(path.resolve(manifestPath)), value);
  return path.resolve(root || process.cwd(), value);
}

module.exports = { validateJsBradgeBundleManifest, resolveManifestPath };
