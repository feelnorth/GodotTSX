#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "commercial-package-size");
const reportPath = path.join(outputDir, "commercial-package-size-report.json");

const quickjsApk = firstExisting([
  "godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk",
  ".generated-checks/native-runtime-variant/android-quickjs-manual-project/build/android-quickjs-manual/JsBradge-quickjs-manual.apk",
  ".generated-checks/native-runtime-variant/android-default-manual-project/build/android-default-manual/JsBradge.apk",
]);
const v8Apk = firstExisting([
  ".generated-checks/native-runtime-variant/android-v8-manual-project/build/android-v8-manual/JsBradge-v8-manual.apk",
]);
const quickjsRuntime = "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so";
const v8Runtime = "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release-v8/arm64/libjsbradge_runtime.so";

const report = {
  schemaVersion: 1,
  kind: "commercial-package-size-report",
  generatedBy: "tools/commercial-package-size-report/generate-report.cjs",
  android: {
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
  },
  strategy: {
    quickjsDefaultSmallPackage: true,
    v8OptionalPerformancePackage: true,
    jscAppleSystemRuntime: true,
  },
  commercialUse: {
    claimScope: "package-size-evidence",
    notComparableToPuertsUntilSameDeviceBenchmark: true,
  },
};

if (report.android.v8.nativeRuntimeBytes <= report.android.quickjs.nativeRuntimeBytes) {
  throw new Error("商业包体积报告要求 V8 runtime 字节数大于 QuickJS runtime 字节数。");
}

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`商业包体积报告已生成：${path.relative(root, reportPath)}`);

function firstExisting(candidates) {
  const found = candidates.find(relativePath => fs.existsSync(path.join(root, relativePath)));
  if (!found) {
    throw new Error(`缺少商业包体积输入文件，候选路径：${candidates.join(", ")}`);
  }
  return found;
}

function fileSize(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`商业包体积输入文件不存在：${relativePath}`);
  }
  return fs.statSync(absolutePath).size;
}

