#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");
const json = (file) => JSON.parse(read(file));

const packageJson = json("package.json");
assert.match(packageJson.scripts["generate:godot-ts-commercial-core-final-audit"] || "", /write-final-audit\.cjs/);
assert.match(packageJson.scripts["test:godot-ts-commercial-core-final"] || "", /godot-ts-commercial-core-final-regression\.cjs/);

const status = json(".generated/godot-ts-commercial-core/current-status.json");
assert.equal(status.closed, true);

const coverage = json(".generated/godot-typed-bindings/godot-typed-api-coverage.json");
assert.ok(coverage.generatedClasses >= 900, `expected full Godot API class coverage, got ${coverage.generatedClasses}`);
assert.ok(coverage.generatedMethods >= 15000, `expected full Godot API method coverage, got ${coverage.generatedMethods}`);
assert.ok(coverage.generatedProperties >= 4000, `expected full Godot API property coverage, got ${coverage.generatedProperties}`);
assert.ok(coverage.generatedSignals >= 400, `expected full Godot API signal coverage, got ${coverage.generatedSignals}`);
assert.ok(coverage.typedFastPathMembers >= 8000, `expected broad typed fast path coverage, got ${coverage.typedFastPathMembers}`);
assert.ok(coverage.variantSlowPathMembers >= 10000, `expected generic variant fallback coverage, got ${coverage.variantSlowPathMembers}`);
assert.equal(coverage.unsupportedMembers, 0);

const audit = read("docs/project/godot-ts-commercial-core-final-audit.md");
for (const token of [
  "TS new Godot class",
  "Native Object Store",
  "Generated Godot API",
  "Mini-game typed object model",
  "Worker 与 async module",
  "Basketball sample through generic API",
  "Starter authoring flow",
  "GodotJS performance evidence",
  "Full API Registry",
  "fast path profile",
]) {
  assert.match(audit, new RegExp(token));
}
assert.match(audit, /性能声明必须来自真实同机样本/);
assert.match(audit, new RegExp(`generatedClasses:\\s*${coverage.generatedClasses}`));
assert.match(audit, new RegExp(`typedFastPathMembers:\\s*${coverage.typedFastPathMembers}`));
assert.match(audit, new RegExp(`variantSlowPathMembers:\\s*${coverage.variantSlowPathMembers}`));
assert.match(audit, /unsupportedMembers:\s*0/);
assert.doesNotMatch(audit, /generatedClasses:\s*31/);
assert.doesNotMatch(audit, /typedFastPathMembers:\s*67/);
assert.doesNotMatch(audit, /variantSlowPathMembers:\s*17/);
assert.doesNotMatch(audit, /通过 exposure 配置驱动/);
assert.doesNotMatch(audit, /finalFullPlatformCommercialClosed\s*=\s*true/);
assert.doesNotMatch(audit, /finalBlockers\s*=\s*\[\]/);

const manual = read("docs/project/godot-ts-commercial-core-manual-acceptance.md");
for (const target of ["编辑器", "Windows", "Android", "微信", "抖音"]) {
  assert.match(manual, new RegExp(target));
}
assert.match(manual, /npm\.cmd run test:full-commercial-framework/);
assert.match(manual, /npm\.cmd run test:worker-async-module-commercial/);
assert.match(manual, /npm\.cmd run test:wechat-minigame-package/);
assert.match(manual, /npm\.cmd run test:douyin-minigame-package/);
assert.match(manual, /npm\.cmd run test:godot-windows-embedded-export/);
assert.match(manual, /npm\.cmd run test:godot-android-embedded-export/);

const godotJsGapAudit = read("docs/project/godotjs-full-commercial-gap-audit.md");
for (const token of [
  "Full API Registry",
  "Godot 全 API 覆盖",
  `generatedClasses=${coverage.generatedClasses}`,
  `typedFastPathMembers=${coverage.typedFastPathMembers}`,
  `variantSlowPathMembers=${coverage.variantSlowPathMembers}`,
  "unsupportedMembers=0",
]) {
  assert.match(godotJsGapAudit, new RegExp(token));
}
assert.doesNotMatch(godotJsGapAudit, /generatedClasses=31/);
assert.doesNotMatch(godotJsGapAudit, /typedFastPathMembers=67/);

console.log("Godot TS commercial core final regression passed.");
