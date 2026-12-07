#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const sourceRoot = path.join(root, "native", "godottsx_benchmark_evidence");
const sourceDescriptor = path.join(sourceRoot, "godottsx_benchmark_evidence.gdextension");
const sourceLibrary = path.join(
  sourceRoot,
  "bin",
  "windows",
  "release",
  "godottsx_benchmark_evidence.dll",
);
const resourcePath =
  "res://addons/godottsx_benchmark_evidence/godottsx_benchmark_evidence.gdextension";

function stageBenchmarkEvidenceExtension(projectDir) {
  const resolvedProjectDir = path.resolve(projectDir);
  assert.equal(fs.statSync(sourceDescriptor).isFile(), true, "Evidence descriptor missing");
  assert.equal(
    fs.statSync(sourceLibrary).isFile(),
    true,
    "Evidence DLL missing; run npm.cmd run build:windows-benchmark-evidence-extension",
  );
  const addonRoot = path.join(
    resolvedProjectDir,
    "addons",
    "godottsx_benchmark_evidence",
  );
  const targetDescriptor = path.join(
    addonRoot,
    "godottsx_benchmark_evidence.gdextension",
  );
  const targetLibrary = path.join(
    addonRoot,
    "bin",
    "windows",
    "release",
    "godottsx_benchmark_evidence.dll",
  );
  fs.mkdirSync(path.dirname(targetLibrary), { recursive: true });
  fs.copyFileSync(sourceDescriptor, targetDescriptor);
  fs.copyFileSync(sourceLibrary, targetLibrary);
  const extensionListPath = path.join(resolvedProjectDir, ".godot", "extension_list.cfg");
  fs.mkdirSync(path.dirname(extensionListPath), { recursive: true });
  const existing = fs.existsSync(extensionListPath)
    ? fs.readFileSync(extensionListPath, "utf8").replace(/^\uFEFF/u, "")
    : "";
  const resources = existing.split(/\r?\n/u).map(value => value.trim()).filter(Boolean);
  resources.push(resourcePath);
  fs.writeFileSync(
    extensionListPath,
    `${[...new Set(resources)].sort().join("\n")}\n`,
    "utf8",
  );
  return Object.freeze({
    descriptorPath: targetDescriptor,
    libraryPath: targetLibrary,
    resourcePath,
  });
}

module.exports = {
  stageBenchmarkEvidenceExtension,
};
