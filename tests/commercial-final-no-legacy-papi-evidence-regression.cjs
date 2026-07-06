#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const finalEvidenceSourceFiles = [
  "tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs",
  "tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs",
  "tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs",
  "tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs",
  "tools/commercial-final-acceptance-report/assert-final-evidence-package.cjs",
  "tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs",
];

const forbiddenFinalEvidencePatterns = [
  /inspectNativeGodotPapiDispatcher/,
  /inspectWebWasmCppDispatcher/,
  /native-godot-papi-dispatcher/,
  /web-wasm-cpp-dispatcher/,
  /papiDispatchSmoke/,
  /PAPI dispatch smoke/,
  /papi\.node\.get/,
  /dispatcherBackend=web-wasm-cpp/,
  /web-wasm-papi-runtime-evidence/,
  /papi-smoke-passed/,
];

for (const relativePath of finalEvidenceSourceFiles) {
  const source = read(relativePath);
  for (const pattern of forbiddenFinalEvidencePatterns) {
    assert.doesNotMatch(
      source,
      pattern,
      `${relativePath} must not keep legacy PAPI evidence entry points in the final commercial evidence layer.`,
    );
  }
}

for (const legacyTool of [
  "tools/commercial-final-acceptance-report/papi-dispatch-smoke-contract.cjs",
  "tools/commercial-final-acceptance-report/assert-web-wasm-papi-runtime-evidence.cjs",
]) {
  assert.equal(
    fs.existsSync(path.join(root, legacyTool)),
    false,
    `${legacyTool} must be removed from the final commercial evidence toolchain.`,
  );
}

const packageJson = JSON.parse(read("package.json"));
assert.ok(
  packageJson.scripts["test:commercial-final-no-legacy-papi-evidence"],
  "package.json must expose the final commercial no legacy PAPI evidence gate.",
);
assert.match(
  packageJson.scripts["test:commercial-no-papi-hotpath"],
  /test:commercial-final-no-legacy-papi-evidence/,
  "commercial no-PAPI hotpath gate must include the final evidence layer guard.",
);

console.log("商业最终证据层 legacy PAPI 禁入门禁通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
