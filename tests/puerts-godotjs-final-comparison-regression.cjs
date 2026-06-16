#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const comparisonPath = ".generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json";
const finalReportPath = ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json";

assert.equal(
  packageJson.scripts["generate:puerts-godotjs-final-comparison"],
  "node tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs",
);
assert.equal(
  packageJson.scripts["test:puerts-godotjs-final-comparison"],
  "npm run test:commercial-final-acceptance-report && node tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs && node tests/puerts-godotjs-final-comparison-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:puerts-godotjs-final-comparison/,
  "商业总门禁必须覆盖 Puerts/GodotJS 最终对比报告。",
);

const result = childProcess.spawnSync(process.execPath, [
  path.join(root, "tools", "commercial-final-acceptance-report", "generate-puerts-godotjs-comparison.cjs"),
], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr || result.stdout);

const comparison = readJson(comparisonPath);
const finalReport = readJson(finalReportPath);

assert.equal(comparison.schemaVersion, 1);
assert.equal(comparison.generatedBy, "tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs");
assert.equal(comparison.sources.finalReport, finalReportPath);
assert.equal(comparison.sources.nativeScriptLanguageCommercialReport, ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json");
assert.equal(comparison.sources.releasePackageManifest, ".generated-checks/commercial-release-package/jsbradge-commercial-release-manifest.json");
assert.equal(comparison.sources.packageSizeReport, ".generated-checks/commercial-package-size/commercial-package-size-report.json");

assert.equal(comparison.puerts.noMinigameBusinessRewrite.closed, true);
assert.equal(comparison.puerts.typescriptBusinessLogic.closed, true);
assert.equal(comparison.puerts.debuggingAndDiagnostics.closed, true);
assert.equal(comparison.puerts.releasePackage.closed, true);
assert.equal(comparison.godotjs.scriptLanguage.closed, true);
assert.equal(comparison.godotjs.editorRepl.closed, true);
assert.equal(comparison.godotjs.hotReload.closed, true);
assert.equal(comparison.godotjs.v8Inspector.closed, true);

const multiBackendClosed =
  finalReport.computedFinalClosureReadiness.gates.nativeV8TargetEvidence.closed === true &&
  finalReport.computedFinalClosureReadiness.gates.nativeJscTargetEvidence.closed === true &&
  finalReport.computedFinalClosureReadiness.gates.nativeTargetPlatformEvidence.closed === true;
assert.equal(comparison.puerts.runtimeBackends.closed, multiBackendClosed);
assert.equal(comparison.godotjs.multiBackendTargetEvidence.closed, multiBackendClosed);

const allComparisonItemsClosed = [
  ...Object.values(comparison.puerts),
  ...Object.values(comparison.godotjs),
].every(item => item.closed === true);
assert.equal(comparison.closed, allComparisonItemsClosed);
assert.equal(
  comparison.finalClaimAllowed,
  finalReport.conclusion.finalFullPlatformCommercialClosed === true &&
    finalReport.conclusion.finalBlockers.length === 0 &&
    allComparisonItemsClosed,
);
assert.deepEqual(comparison.blockers, finalReport.conclusion.finalBlockers);

assert.ok(finalReport.puertsGodotJsComparison, "最终商业报告必须引用 Puerts/GodotJS 对比报告。");
assert.equal(finalReport.puertsGodotJsComparison.path, comparisonPath);
assert.equal(finalReport.puertsGodotJsComparison.closed, comparison.closed);
assert.equal(finalReport.puertsGodotJsComparison.finalClaimAllowed, comparison.finalClaimAllowed);

console.log("Puerts/GodotJS 最终对比报告回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

