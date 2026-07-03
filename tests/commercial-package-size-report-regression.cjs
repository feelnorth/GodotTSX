#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const reportPath = ".generated-checks/commercial-package-size/commercial-package-size-report.json";
const androidV8EvidencePath = ".generated-checks/native-v8-target-evidence/input/android.json";

assert.equal(
  packageJson.scripts["generate:commercial-package-size-report"],
  "node tools/commercial-package-size-report/generate-report.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-package-size-report"],
  "node tools/commercial-package-size-report/generate-report.cjs && node tests/commercial-package-size-report-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-package-size-report/,
  "商业总门禁必须覆盖包体积报告。",
);

assert.ok(fs.existsSync(path.join(root, reportPath)), "商业包体积报告必须先由生成器写入。");
const report = readJson(reportPath);
const androidV8Evidence = fs.existsSync(path.join(root, androidV8EvidencePath))
  ? readJson(androidV8EvidencePath)
  : null;

assert.equal(report.schemaVersion, 1);
assert.equal(report.kind, "commercial-package-size-report");
assert.ok(report.android.quickjs.apkBytes > 0, "QuickJS Android APK 字节数必须大于 0。");
assert.ok(report.android.v8.apkBytes > 0, "V8 Android APK 字节数必须大于 0。");
assert.ok(report.android.quickjs.nativeRuntimeBytes > 0, "QuickJS Android runtime 字节数必须大于 0。");
assert.ok(report.android.v8.nativeRuntimeBytes > 0, "V8 Android runtime 字节数必须大于 0。");
assert.equal(
  report.android.comparison.runtimeByteDelta,
  report.android.v8.nativeRuntimeBytes - report.android.quickjs.nativeRuntimeBytes,
  "包体积报告必须记录 V8 runtime 与 QuickJS runtime 的真实字节差值。",
);
assert.equal(
  report.android.comparison.apkByteDelta,
  report.android.v8.apkBytes - report.android.quickjs.apkBytes,
  "包体积报告必须记录 V8 APK 与 QuickJS APK 的真实字节差值。",
);
assert.equal(
  report.android.comparison.v8RuntimeLargerThanQuickjs,
  report.android.comparison.runtimeByteDelta > 0,
  "V8 runtime 是否更大必须由真实字节差值推导，不能写死。",
);
assert.equal(
  report.android.comparison.v8ApkLargerThanQuickjs,
  report.android.comparison.apkByteDelta > 0,
  "V8 APK 是否更大必须由真实字节差值推导，不能写死。",
);
assert.equal(report.strategy.quickjsDefaultRuntime, true);
assert.equal(report.strategy.noHardcodedRuntimeSizeOrdering, true);
if (androidV8Evidence?.apkRuntimeEntry?.apkPath) {
  assert.equal(
    resolveReportPath(report.android.v8.apkPath),
    path.resolve(androidV8Evidence.apkRuntimeEntry.apkPath),
    "V8 APK path must come from current Android V8 target evidence.",
  );
}
if (androidV8Evidence?.artifact?.path) {
  assert.equal(
    resolveReportPath(report.android.v8.nativeRuntimePath),
    path.resolve(androidV8Evidence.artifact.path),
    "V8 runtime path must come from current Android V8 target evidence.",
  );
}
assert.equal(report.strategy.v8OptionalPerformancePackage, true);
assert.equal(report.strategy.jscAppleSystemRuntime, true);
assert.equal(report.commercialUse.claimScope, "package-size-evidence");
assert.equal(report.commercialUse.notComparableToPuertsUntilSameDeviceBenchmark, true);

console.log("商业包体积报告回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function resolveReportPath(reportValue) {
  if (path.isAbsolute(reportValue)) {
    return path.resolve(reportValue);
  }
  return path.resolve(root, reportValue);
}
