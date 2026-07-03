#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "commercial-package-size");
const reportPath = path.join(outputDir, "commercial-package-size-report.json");
const androidV8Evidence = readOptionalJson(".generated-checks/native-v8-target-evidence/input/android.json");

const quickjsApk = firstExisting([
  "godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk",
  ".generated-checks/native-runtime-variant/android-quickjs-manual-project/build/android-quickjs-manual/JsBradge-quickjs-manual.apk",
  ".generated-checks/native-runtime-variant/android-default-manual-project/build/android-default-manual/JsBradge.apk",
]);
const v8Apk = firstExisting([
  androidV8Evidence?.apkRuntimeEntry?.apkPath,
  ".generated-checks/native-runtime-variant/android-v8-manual-project/build/android-embedded-js/JsBradge.apk",
  ".generated-checks/native-runtime-variant/android-v8-project/build/android-embedded-js/JsBradge.apk",
  ".generated-checks/native-runtime-variant/android-v8-manual-project/build/android-v8-manual/JsBradge-v8-manual.apk",
]);
const quickjsRuntime = firstExisting([
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so",
]);
const v8Runtime = firstExisting([
  androidV8Evidence?.artifact?.path,
  ".generated-checks/native-runtime-variant/android-v8-manual-project/addons/jsbradge_runtime/bin/android/release/x86_64/libjsbradge_runtime.so",
  ".generated-checks/native-runtime-variant/android-v8-project/addons/jsbradge_runtime/bin/android/release/x86_64/libjsbradge_runtime.so",
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release-v8/x86_64/libjsbradge_runtime.so",
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release-v8/arm64/libjsbradge_runtime.so",
]);
const android = {
  quickjs: {
    apkPath: quickjsApk,
    apkBytes: fileSize(quickjsApk),
    nativeRuntimePath: quickjsRuntime,
    nativeRuntimeBytes: fileSize(quickjsRuntime),
  },
  v8: {
    apkPath: v8Apk,
    apkBytes: fileSize(v8Apk),
    nativeRuntimePath: v8Runtime,
    nativeRuntimeBytes: fileSize(v8Runtime),
  },
};
android.comparison = createAndroidComparison(android);

const report = {
  schemaVersion: 1,
  kind: "commercial-package-size-report",
  generatedBy: "tools/commercial-package-size-report/generate-report.cjs",
  android,
  strategy: {
    quickjsDefaultRuntime: true,
    v8OptionalPerformancePackage: true,
    jscAppleSystemRuntime: true,
    noHardcodedRuntimeSizeOrdering: true,
    packageSizeOrdering: "measured-per-build",
  },
  commercialUse: {
    claimScope: "package-size-evidence",
    notComparableToPuertsUntilSameDeviceBenchmark: true,
  },
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Commercial package size report generated: ${path.relative(root, reportPath)}`);

function createAndroidComparison(androidReport) {
  const runtimeByteDelta = androidReport.v8.nativeRuntimeBytes - androidReport.quickjs.nativeRuntimeBytes;
  const apkByteDelta = androidReport.v8.apkBytes - androidReport.quickjs.apkBytes;
  return {
    runtimeByteDelta,
    apkByteDelta,
    v8RuntimeLargerThanQuickjs: runtimeByteDelta > 0,
    v8ApkLargerThanQuickjs: apkByteDelta > 0,
    quickjsRuntimeSmallerThanV8: runtimeByteDelta > 0,
    quickjsApkSmallerThanV8: apkByteDelta > 0,
    source: androidV8Evidence ? "android-v8-target-evidence-plus-current-quickjs-artifact" : "current-artifacts",
    conclusion: "measurement-based-no-hardcoded-runtime-size-ordering",
  };
}

function readOptionalJson(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
}

function firstExisting(candidates) {
  const usableCandidates = candidates.filter(candidate => typeof candidate === "string" && candidate.length > 0);
  const found = usableCandidates.find(candidate => fs.existsSync(resolveCandidatePath(candidate)));
  if (!found) {
    throw new Error(`Missing commercial package size input. Candidates: ${usableCandidates.join(", ")}`);
  }
  return normalizeReportPath(found);
}

function fileSize(reportValue) {
  const absolutePath = resolveCandidatePath(reportValue);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Commercial package size input does not exist: ${reportValue}`);
  }
  return fs.statSync(absolutePath).size;
}

function resolveCandidatePath(candidate) {
  if (path.isAbsolute(candidate)) {
    return path.resolve(candidate);
  }
  return path.resolve(root, candidate);
}

function normalizeReportPath(candidate) {
  const absolutePath = resolveCandidatePath(candidate);
  const relativePath = path.relative(root, absolutePath);
  if (!relativePath.startsWith("..") && !path.isAbsolute(relativePath)) {
    return toPosixPath(relativePath);
  }
  return absolutePath;
}

function toPosixPath(value) {
  return value.split(path.sep).join("/");
}
