#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const reportPath = ".generated-checks/commercial-package-size/commercial-package-size-report.json";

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

assert.equal(report.schemaVersion, 1);
assert.equal(report.kind, "commercial-package-size-report");
assert.ok(report.android.quickjs.apkBytes > 0, "QuickJS Android APK 字节数必须大于 0。");
assert.ok(report.android.v8.apkBytes > 0, "V8 Android APK 字节数必须大于 0。");
assert.ok(report.android.quickjs.nativeRuntimeBytes > 0, "QuickJS Android runtime 字节数必须大于 0。");
assert.ok(report.android.v8.nativeRuntimeBytes > 0, "V8 Android runtime 字节数必须大于 0。");
assert.ok(
  report.android.v8.nativeRuntimeBytes > report.android.quickjs.nativeRuntimeBytes,
  "V8 runtime 体积必须大于 QuickJS runtime，报告需要体现高性能包体积代价。",
);
assert.equal(report.strategy.quickjsDefaultSmallPackage, true);
assert.equal(report.strategy.v8OptionalPerformancePackage, true);
assert.equal(report.strategy.jscAppleSystemRuntime, true);
assert.equal(report.commercialUse.claimScope, "package-size-evidence");
assert.equal(report.commercialUse.notComparableToPuertsUntilSameDeviceBenchmark, true);

console.log("商业包体积报告回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

