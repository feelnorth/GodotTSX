#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const scriptPath = path.join(
  root,
  "tools/engine-typed-host-build/build-windows-editor.cjs",
);
const provenancePath = path.join(
  root,
  ".generated-checks/engine-typed-host-build/windows-editor.provenance.json",
);

assert.ok(fs.existsSync(scriptPath), "Windows Engine Typed Host 构建脚本不存在");
const source = fs.readFileSync(scriptPath, "utf8");
for (const marker of [
  "custom_modules=",
  "d3d12=no",
  "platform=windows",
  "target=editor",
  "artifactSha256",
  "inputFingerprint",
  "verifyGodotCoreBaseline",
  "--check",
]) {
  assert.match(source, new RegExp(marker, "u"), `构建脚本缺少 ${marker}`);
}

const packageJson = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
assert.equal(
  packageJson.scripts["build:engine-typed-host-windows-editor"],
  "node tools/engine-typed-host-build/build-windows-editor.cjs",
);
assert.equal(
  packageJson.scripts["validate:engine-typed-host-windows-editor"],
  "node tools/engine-typed-host-build/build-windows-editor.cjs --check",
);
assert.ok(fs.existsSync(provenancePath), "Windows Engine Typed Host 新鲜度证据不存在");
const provenance = JSON.parse(fs.readFileSync(provenancePath, "utf8"));
assert.equal(provenance.schemaVersion, 1);
assert.equal(provenance.platform, "windows");
assert.equal(provenance.target, "editor");
assert.equal(provenance.arch, "x86_64");
assert.equal(provenance.d3d12, false);
assert.equal(
  provenance.godotSourceHead,
  "001aa128b1cd80dc4e47e823c360bccf45ed6bad",
);
assert.match(provenance.artifactSha256, /^[a-f0-9]{64}$/u);
assert.match(provenance.inputFingerprint, /^[a-f0-9]{64}$/u);

console.log("Windows Engine Typed Host 构建与新鲜度门禁通过。");
