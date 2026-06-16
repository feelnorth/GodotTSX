#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const runner = path.join(root, "tools", "native-v8-target-evidence", "collect-android-device-evidence.cjs");
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");
const mojibakePattern = createVisibleMojibakePattern();

assert.equal(
  packageJson.scripts["collect:native-v8-android-device-evidence"],
  "node tools/native-v8-target-evidence/collect-android-device-evidence.cjs",
);
assert.ok(fs.existsSync(runner), "Android V8 device evidence runner must exist.");
const runnerSource = fs.readFileSync(runner, "utf8");
assert.match(runnerSource, /--install-timeout-ms/, "Android V8 runner must expose configurable APK install timeout.");
assert.doesNotMatch(runnerSource, /timeout:\s*180000,\s*label:\s*"adb_install"/, "Android V8 runner must not hard-code a 180s APK install timeout.");

const tmpBase = path.join(root, ".generated-checks", "native-v8-android-device-runner-fixtures");
fs.mkdirSync(tmpBase, { recursive: true });
const tmpRoot = fs.mkdtempSync(path.join(tmpBase, "case-"));
const project = path.join(tmpRoot, "android-v8-project");
const apk = path.join(project, "build", "android-embedded-js", "JsBradge.apk");
const runtimeArtifact = path.join(project, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so");
const sdkRoot = path.join(tmpRoot, "v8");
const includeDir = path.join(sdkRoot, "include");
const androidLibDir = path.join(sdkRoot, "android", "arm64-v8a");
const puertsBackendRoot = path.join(tmpRoot, "puerts-backend-v8", "v8_13.6.233.17");
const puertsIncludeDir = path.join(puertsBackendRoot, "Inc");
const puertsWindowsLibDir = path.join(puertsBackendRoot, "Lib", "Win64");
const puertsAndroidLibDir = path.join(puertsBackendRoot, "Lib", "Android", "arm64-v8a");
const defaultPuertsReportDir = path.join(tmpRoot, "default-puerts-report");
const outputDir = path.join(tmpRoot, "evidence");
const fakeAdb = path.join(tmpRoot, "fake-adb.cjs");

fs.mkdirSync(path.dirname(apk), { recursive: true });
fs.mkdirSync(path.dirname(runtimeArtifact), { recursive: true });
fs.mkdirSync(includeDir, { recursive: true });
fs.mkdirSync(androidLibDir, { recursive: true });
fs.mkdirSync(path.join(puertsIncludeDir, "libplatform"), { recursive: true });
fs.mkdirSync(puertsWindowsLibDir, { recursive: true });
fs.mkdirSync(puertsAndroidLibDir, { recursive: true });
writeElfFixture(runtimeArtifact, 0xb7);
writeZipFixture(apk, {
  "lib/arm64-v8a/libjsbradge_runtime.so": fs.readFileSync(runtimeArtifact),
  "assets/native-js/puerts-basketball/JSGameManager.js": Buffer.from("console.log('fixture');\n"),
});
fs.writeFileSync(path.join(includeDir, "v8.h"), "/* fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "libplatform.h"), "/* fixture libplatform.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "v8-inspector.h"), "/* fixture v8-inspector.h */\n", "utf8");
writeArElfFixture(path.join(androidLibDir, "libv8_monolith.a"), 0xb7);
fs.writeFileSync(path.join(puertsIncludeDir, "v8.h"), "/* puerts fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(puertsIncludeDir, "v8-inspector.h"), "/* puerts fixture v8-inspector.h */\n", "utf8");
fs.writeFileSync(path.join(puertsIncludeDir, "libplatform", "libplatform.h"), "/* puerts fixture libplatform.h */\n", "utf8");
writeCoffArchiveFixture(path.join(puertsWindowsLibDir, "wee8.lib"), 0x8664);
writeArElfFixture(path.join(puertsAndroidLibDir, "libwee8.a"), 0xb7);
writePuertsBackendBootstrapReport(defaultPuertsReportDir, puertsBackendRoot);
fs.writeFileSync(fakeAdb, fakeAdbSource(), "utf8");

const result = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", fakeAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", outputDir,
  "--package", "org.godotengine.jsbradge",
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(result.status, 0, result.stderr || result.stdout);

const evidencePath = path.join(outputDir, "android.json");
const logPath = path.join(outputDir, "logs", "android-v8-startup.log");
assert.ok(fs.existsSync(evidencePath), "runner must write android V8 evidence.");
assert.ok(fs.existsSync(logPath), "runner must persist captured startup log.");

const evidence = readJsonFrom(evidencePath);
assert.equal(evidence.platform, "android");
assert.equal(evidence.artifact.path, runtimeArtifact);
assert.equal(evidence.artifact.sha256, sha256File(runtimeArtifact));
assert.equal(evidence.apkRuntimeEntry.apkPath, apk);
assert.equal(evidence.apkRuntimeEntry.apkSha256, sha256File(apk));
assert.equal(evidence.apkRuntimeEntry.apkBytes, fs.statSync(apk).size);
assert.equal(evidence.apkRuntimeEntry.path, "lib/arm64-v8a/libjsbradge_runtime.so");
assert.equal(evidence.apkRuntimeEntry.sha256, sha256File(runtimeArtifact));
assert.equal(evidence.apkRuntimeEntry.artifactSha256, sha256File(runtimeArtifact));
assert.equal(evidence.apkRuntimeEntry.matchesRuntimeArtifact, true);
assert.equal(evidence.targetDevice.serial, "fixture-device");
assert.equal(evidence.targetDevice.primaryAbi, "arm64-v8a");
assert.equal(evidence.targetDevice.abiList, "arm64-v8a,armeabi-v7a,armeabi");
assert.equal(evidence.targetDevice.nativeBridge, "");
assert.equal(evidence.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(evidence.startupDiagnostics.runtimeBackend.runtimeKind, "embedded-js");
assert.equal(evidence.startupDiagnostics.dispatcherBackend, "native-cpp");
assert.equal(evidence.tsDispatchSmoke.ok, true);
assert.equal(evidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(evidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(evidence.papiDispatchSmoke.dispatcherBackend, "native-cpp");
assert.equal(evidence.papiDispatchSmoke.op, "papi.node.get");
assert.equal(evidence.papiDispatchSmoke.target, "BasketballController");
assert.equal(evidence.papiDispatchSmoke.result, "ok");
assert.equal(evidence.v8Sdk.targetArchitecture, "arm64-v8a");
assert.match(fs.readFileSync(logPath, "utf8"), /runtimeBackend=v8/);

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "reports"),
  },
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const delayedAdb = path.join(tmpRoot, "fake-adb-delayed-logcat.cjs");
const delayedOutputDir = path.join(tmpRoot, "delayed-evidence");
fs.writeFileSync(delayedAdb, fakeAdbDelayedLogcatSource(path.join(tmpRoot, "delayed-logcat-count.txt")), "utf8");
const delayedResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", delayedAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", delayedOutputDir,
  "--package", "org.godotengine.jsbradge",
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(delayedResult.status, 0, delayedResult.stderr || delayedResult.stdout);
assert.match(fs.readFileSync(path.join(delayedOutputDir, "logs", "android-v8-startup.log"), "utf8"), /runtimeBackend=v8/);
assert.match(
  fs.readFileSync(path.join(delayedOutputDir, "logs", "android-v8-startup.log"), "utf8"),
  /\[jsbradge-papi-dispatch-smoke\] ok=true dispatcherBackend=native-cpp op=papi\.node\.get target=BasketballController result=ok/,
  "Android V8 runner must wait for PAPI dispatch smoke before persisting target evidence.",
);

const largeLogcatAdb = path.join(tmpRoot, "fake-adb-large-logcat.cjs");
const largeLogcatOutputDir = path.join(tmpRoot, "large-logcat-evidence");
fs.writeFileSync(largeLogcatAdb, fakeAdbLargeLogcatSource(), "utf8");
const largeLogcatResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", largeLogcatAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", largeLogcatOutputDir,
  "--package", "org.godotengine.jsbradge",
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(largeLogcatResult.status, 0, largeLogcatResult.stderr || largeLogcatResult.stdout);
assert.match(fs.readFileSync(path.join(largeLogcatOutputDir, "logs", "android-v8-startup.log"), "utf8"), /runtimeBackend=v8/);

const delayedStorageAdb = path.join(tmpRoot, "fake-adb-delayed-storage.cjs");
const delayedStorageOutputDir = path.join(tmpRoot, "delayed-storage-evidence");
const delayedStorageCounterFile = path.join(tmpRoot, "delayed-storage-count.txt");
const delayedStorageEventsFile = path.join(tmpRoot, "delayed-storage-events.txt");
fs.writeFileSync(delayedStorageAdb, fakeAdbDelayedStorageMountSource(delayedStorageCounterFile, delayedStorageEventsFile), "utf8");
const delayedStorageResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", delayedStorageAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", delayedStorageOutputDir,
  "--package", "org.godotengine.jsbradge",
  "--storage-mount-attempts", "4",
  "--storage-mount-delay-ms", "1",
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(delayedStorageResult.status, 0, delayedStorageResult.stderr || delayedStorageResult.stdout);
assert.match(fs.readFileSync(path.join(delayedStorageOutputDir, "logs", "android-v8-startup.log"), "utf8"), /runtimeBackend=v8/);
assert.deepEqual(fs.readFileSync(delayedStorageEventsFile, "utf8").trim().split(/\r?\n/), [
  "dumpsys-mount-1",
  "dumpsys-mount-2",
  "dumpsys-mount-3",
  "install",
  "logcat-clear",
  "launch",
  "logcat-dump",
]);

const lockedUserAdb = path.join(tmpRoot, "fake-adb-locked-user-storage.cjs");
const lockedUserOutputDir = path.join(tmpRoot, "locked-user-evidence");
const lockedUserStateFile = path.join(tmpRoot, "locked-user-state.txt");
const lockedUserEventsFile = path.join(tmpRoot, "locked-user-events.txt");
fs.writeFileSync(lockedUserAdb, fakeAdbLockedUserStorageSource(lockedUserStateFile, lockedUserEventsFile), "utf8");
const lockedUserResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", lockedUserAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", lockedUserOutputDir,
  "--package", "org.godotengine.jsbradge",
  "--storage-mount-attempts", "4",
  "--storage-mount-delay-ms", "1",
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(lockedUserResult.status, 0, lockedUserResult.stderr || lockedUserResult.stdout);
assert.match(fs.readFileSync(path.join(lockedUserOutputDir, "logs", "android-v8-startup.log"), "utf8"), /runtimeBackend=v8/);
assert.deepEqual(fs.readFileSync(lockedUserEventsFile, "utf8").trim().split(/\r?\n/), [
  "unlock-user",
  "dumpsys-mount",
  "install",
  "logcat-clear",
  "launch",
  "logcat-dump",
]);

const defaultPuertsOutputDir = path.join(tmpRoot, "default-puerts-evidence");
const defaultPuertsResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", fakeAdb,
  "--output-dir", defaultPuertsOutputDir,
  "--package", "org.godotengine.jsbradge",
], {
  cwd: root,
  encoding: "utf8",
  env: createDefaultPuertsBackendEnv(defaultPuertsReportDir),
});
assert.equal(defaultPuertsResult.status, 0, defaultPuertsResult.stderr || defaultPuertsResult.stdout);
const defaultPuertsEvidence = readJsonFrom(path.join(defaultPuertsOutputDir, "android.json"));
assert.equal(defaultPuertsEvidence.v8Sdk.includeDir, puertsIncludeDir);
assert.equal(defaultPuertsEvidence.v8Sdk.libDir, puertsAndroidLibDir);
assert.deepEqual(defaultPuertsEvidence.v8Sdk.libs, ["wee8"]);
assert.equal(defaultPuertsEvidence.v8Sdk.provider, "puerts-backend-v8");
assert.match(defaultPuertsEvidence.buildCommand, /v8_backend_root=/);

const noDeviceAdb = path.join(tmpRoot, "fake-adb-no-device.cjs");
const noDeviceOutputDir = path.join(tmpRoot, "no-device-evidence");
fs.writeFileSync(noDeviceAdb, fakeAdbNoDeviceSource(), "utf8");
fs.mkdirSync(path.join(noDeviceOutputDir, "_diagnostics"), { recursive: true });
writeJsonFile(path.join(noDeviceOutputDir, "_diagnostics", "android-v8-device-abi-diagnostics.json"), {
  schemaVersion: 1,
  ok: false,
  reason: "android_v8_target_requires_arm64_runtime_capable_device_or_emulator",
  generatedAt: "2000-01-01T00:00:00.000Z",
  serial: "stale-emulator-5554",
  requiredRuntimeAbi: "arm64-v8a",
  deviceAbi: {
    primaryAbi: "x86_64",
    abiList: "x86_64,arm64-v8a,x86,armeabi-v7a,armeabi",
    nativeBridge: "libnb.so",
  },
});
const noDeviceResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", noDeviceAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", noDeviceOutputDir,
], {
  cwd: root,
  encoding: "utf8",
});
const noDeviceOutput = `${noDeviceResult.stdout}\n${noDeviceResult.stderr}`;
assert.notEqual(noDeviceResult.status, 0, "runner must fail when adb has no target device.");
assert.match(noDeviceOutput, /no_authorized_android_device/);
assert.match(noDeviceOutput, /ADB 状态=no-devices/);
assert.match(noDeviceOutput, /授权设备=无/);
assert.match(noDeviceOutput, /建议=连接 Android 设备/);
assert.doesNotMatch(noDeviceOutput, mojibakePattern);
const noDeviceDiagnosticJsonPath = path.join(noDeviceOutputDir, "_diagnostics", "android-device-diagnostics.json");
const noDeviceDiagnosticMarkdownPath = path.join(noDeviceOutputDir, "_diagnostics", "android-device-diagnostics.md");
assert.ok(fs.existsSync(noDeviceDiagnosticJsonPath), "runner must persist no-device diagnostics as JSON.");
assert.ok(fs.existsSync(noDeviceDiagnosticMarkdownPath), "runner must persist no-device diagnostics as Markdown.");
assertUtf8Bom(noDeviceDiagnosticMarkdownPath, "no-device diagnostics Markdown must keep Chinese readable under Windows PowerShell 5.1 default Get-Content.");
const noDeviceDiagnostic = readJsonFrom(noDeviceDiagnosticJsonPath);
const noDeviceDiagnosticMarkdown = fs.readFileSync(noDeviceDiagnosticMarkdownPath, "utf8");
assert.equal(noDeviceDiagnostic.schemaVersion, 1);
assert.equal(noDeviceDiagnostic.generatedBy, "tools/native-v8-target-evidence/collect-android-device-evidence.cjs");
assert.equal(noDeviceDiagnostic.ok, false);
assert.equal(noDeviceDiagnostic.reason, "no_authorized_android_device");
assert.equal(noDeviceDiagnostic.adbDeviceState.status, "no-devices");
assert.deepEqual(noDeviceDiagnostic.adbDeviceState.authorizedDevices, []);
assert.equal(noDeviceDiagnostic.nextCommand, "npm run collect:native-v8-android-device-evidence");
assert.match(noDeviceDiagnostic.nextAction, /连接 Android 设备/);
assert.doesNotMatch(noDeviceDiagnostic.nextAction, mojibakePattern);
assert.match(noDeviceDiagnosticMarkdown, /Android V8 target evidence/);
assert.match(noDeviceDiagnosticMarkdown, /设备诊断/);
assert.match(noDeviceDiagnosticMarkdown, /no-devices/);
assert.match(noDeviceDiagnosticMarkdown, /授权设备: 无/);
assert.match(noDeviceDiagnosticMarkdown, /建议: 连接 Android 设备/);
assert.match(noDeviceDiagnosticMarkdown, /npm run collect:native-v8-android-device-evidence/);
assert.doesNotMatch(noDeviceDiagnosticMarkdown, mojibakePattern);
assert.equal(
  fs.existsSync(path.join(noDeviceOutputDir, "_diagnostics", "android-v8-device-abi-diagnostics.json")),
  false,
  "runner must remove stale ABI diagnostics when adb currently has no authorized Android device.",
);

const x86NativeBridgeAdb = path.join(tmpRoot, "fake-adb-x86-native-bridge.cjs");
const x86NativeBridgeOutputDir = path.join(tmpRoot, "x86-native-bridge-evidence");
fs.writeFileSync(x86NativeBridgeAdb, fakeAdbX86NativeBridgeSource(), "utf8");
fs.mkdirSync(x86NativeBridgeOutputDir, { recursive: true });
writeJsonFile(path.join(x86NativeBridgeOutputDir, "android.json"), {
  schemaVersion: 1,
  platform: "android",
  stale: true,
});
const x86NativeBridgeResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", x86NativeBridgeAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", x86NativeBridgeOutputDir,
  "--package", "org.godotengine.jsbradge",
], {
  cwd: root,
  encoding: "utf8",
});
const x86NativeBridgeOutput = `${x86NativeBridgeResult.stdout}\n${x86NativeBridgeResult.stderr}`;
assert.equal(x86NativeBridgeResult.status, 0, x86NativeBridgeOutput);
const x86NativeBridgeEvidence = readJsonFrom(path.join(x86NativeBridgeOutputDir, "android.json"));
assert.equal(x86NativeBridgeEvidence.targetDevice.primaryAbi, "x86_64");
assert.equal(x86NativeBridgeEvidence.targetDevice.abiList, "x86_64,arm64-v8a,x86,armeabi-v7a,armeabi");
assert.equal(x86NativeBridgeEvidence.targetDevice.nativeBridge, "libnb.so");
assert.equal(x86NativeBridgeEvidence.apkRuntimeEntry.path, "lib/arm64-v8a/libjsbradge_runtime.so");
assert.equal(x86NativeBridgeEvidence.apkRuntimeEntry.matchesRuntimeArtifact, true);
assert.match(fs.readFileSync(path.join(x86NativeBridgeOutputDir, "logs", "android-v8-startup.log"), "utf8"), /runtimeBackend=v8/);
assert.equal(
  fs.existsSync(path.join(x86NativeBridgeOutputDir, "_diagnostics", "android-v8-device-abi-diagnostics.json")),
  false,
  "runner must not write ABI diagnostics when an emulator can run the arm64-v8a Android V8 runtime.",
);

const invalidApkProject = path.join(tmpRoot, "invalid-apk-project");
const invalidApk = path.join(invalidApkProject, "build", "android-embedded-js", "JsBradge.apk");
const invalidRuntimeArtifact = path.join(invalidApkProject, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so");
fs.mkdirSync(path.dirname(invalidApk), { recursive: true });
fs.mkdirSync(path.dirname(invalidRuntimeArtifact), { recursive: true });
writeZipFixture(invalidApk, {
  "assets/native-js/puerts-basketball/JSGameManager.js": Buffer.from("console.log('fixture');\n"),
});
writeElfFixture(invalidRuntimeArtifact, 0xb7);
const invalidApkResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", invalidApkProject,
  "--adb", process.execPath,
  "--adb-arg", fakeAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", path.join(tmpRoot, "invalid-apk-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(invalidApkResult.status, 0, "runner must reject APKs that do not contain the Android runtime library.");
assert.match(`${invalidApkResult.stdout}\n${invalidApkResult.stderr}`, /android_v8_apk_runtime_missing|lib\/arm64-v8a\/libjsbradge_runtime\.so/);

const mismatchedApkProject = path.join(tmpRoot, "mismatched-apk-project");
const mismatchedApk = path.join(mismatchedApkProject, "build", "android-embedded-js", "JsBradge.apk");
const mismatchedRuntimeArtifact = path.join(mismatchedApkProject, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so");
fs.mkdirSync(path.dirname(mismatchedApk), { recursive: true });
fs.mkdirSync(path.dirname(mismatchedRuntimeArtifact), { recursive: true });
writeElfFixture(mismatchedRuntimeArtifact, 0xb7);
writeZipFixture(mismatchedApk, {
  "lib/arm64-v8a/libjsbradge_runtime.so": Buffer.from("different runtime in apk\n"),
});
const mismatchedApkResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", mismatchedApkProject,
  "--adb", process.execPath,
  "--adb-arg", fakeAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", path.join(tmpRoot, "mismatched-apk-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(mismatchedApkResult.status, 0, "runner must reject APKs whose packaged runtime differs from the staged runtime artifact.");
assert.match(`${mismatchedApkResult.stdout}\n${mismatchedApkResult.stderr}`, /android_v8_apk_runtime_mismatch|lib\/arm64-v8a\/libjsbradge_runtime\.so/);

console.log("原生 V8 Android 设备证据 runner 回归门禁通过。");

function fakeAdbSource() {
  return `#!/usr/bin/env node
"use strict";
const args = process.argv.slice(2);
if (args[0] === "devices") {
  console.log("List of devices attached\\nfixture-device\\tdevice\\n");
  process.exit(0);
}
if (args[0] === "-s") {
  args.splice(0, 2);
}
if (args[0] === "shell" && args[1] === "getprop") {
  if (args[2] === "ro.product.cpu.abi") console.log("arm64-v8a");
  else if (args[2] === "ro.product.cpu.abilist") console.log("arm64-v8a,armeabi-v7a,armeabi");
  else if (args[2] === "ro.dalvik.vm.native.bridge") console.log("");
  else console.log("");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "dumpsys" && args[2] === "mount") {
  console.log("VolumeInfo{emulated;0}: type=EMULATED diskId=null partGuid=null mountFlags=PRIMARY|VISIBLE mountUserId=0 state=MOUNTED");
  console.log("Primary storage UUID: null");
  process.exit(0);
}
if (args[0] === "install" && args[1] === "-r") {
  console.log("Success");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-c") {
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "cmd" && args[2] === "package" && args[3] === "resolve-activity") {
  console.log("priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true");
  console.log("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "am" && args[2] === "start") {
  if (!args.includes("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher")) {
    console.error("missing_launcher_component:" + args.join(" "));
    process.exit(3);
  }
  console.log("Starting: Intent { cmp=org.godotengine.jsbradge/com.godot.game.GodotAppLauncher }");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-d") {
  console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp v8=enabled");
  console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
  console.log("[jsbradge-papi-dispatch-smoke] ok=true dispatcherBackend=native-cpp op=papi.node.get target=BasketballController result=ok");
  process.exit(0);
}
console.error("unexpected adb args: " + args.join(" "));
process.exit(2);
`;
}

function fakeAdbNoDeviceSource() {
  return `#!/usr/bin/env node
"use strict";
if (process.argv.slice(2)[0] === "devices") {
  console.log("List of devices attached\\n\\n");
  process.exit(0);
}
process.exit(2);
`;
}

function fakeAdbX86NativeBridgeSource() {
  return `#!/usr/bin/env node
"use strict";
const args = process.argv.slice(2);
if (args[0] === "devices") {
  console.log("List of devices attached\\nfixture-device\\tdevice\\n");
  process.exit(0);
}
if (args[0] === "-s") {
  args.splice(0, 2);
}
if (args[0] === "shell" && args[1] === "getprop") {
  if (args[2] === "ro.product.cpu.abi") console.log("x86_64");
  else if (args[2] === "ro.product.cpu.abilist") console.log("x86_64,arm64-v8a,x86,armeabi-v7a,armeabi");
  else if (args[2] === "ro.dalvik.vm.native.bridge") console.log("libnb.so");
  else console.log("");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "dumpsys" && args[2] === "mount") {
  console.log("VolumeInfo{emulated;0}: type=EMULATED diskId=null partGuid=null mountFlags=PRIMARY|VISIBLE mountUserId=0 state=MOUNTED");
  console.log("Primary storage UUID: null");
  process.exit(0);
}
if (args[0] === "install" && args[1] === "-r") {
  console.log("Success");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-c") {
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "cmd" && args[2] === "package" && args[3] === "resolve-activity") {
  console.log("priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true");
  console.log("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "am" && args[2] === "start") {
  if (!args.includes("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher")) {
    console.error("missing_launcher_component:" + args.join(" "));
    process.exit(3);
  }
  console.log("Starting: Intent { cmp=org.godotengine.jsbradge/com.godot.game.GodotAppLauncher }");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-d") {
  console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp v8=enabled");
  console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
  console.log("[jsbradge-papi-dispatch-smoke] ok=true dispatcherBackend=native-cpp op=papi.node.get target=BasketballController result=ok");
  process.exit(0);
}
console.error("unexpected adb args: " + args.join(" "));
process.exit(2);
`;
}

function fakeAdbDelayedLogcatSource(counterFile) {
  return `#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "devices") {
  console.log("List of devices attached\\nfixture-device\\tdevice\\n");
  process.exit(0);
}
if (args[0] === "-s") {
  args.splice(0, 2);
}
if (args[0] === "shell" && args[1] === "getprop") {
  if (args[2] === "ro.product.cpu.abi") console.log("arm64-v8a");
  else if (args[2] === "ro.product.cpu.abilist") console.log("arm64-v8a,armeabi-v7a,armeabi");
  else if (args[2] === "ro.dalvik.vm.native.bridge") console.log("");
  else console.log("");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "dumpsys" && args[2] === "mount") {
  console.log("VolumeInfo{emulated;0}: type=EMULATED diskId=null partGuid=null mountFlags=PRIMARY|VISIBLE mountUserId=0 state=MOUNTED");
  console.log("Primary storage UUID: null");
  process.exit(0);
}
if (args[0] === "install" && args[1] === "-r") {
  console.log("Success");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-c") {
  fs.writeFileSync(${JSON.stringify(counterFile)}, "0", "utf8");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "cmd" && args[2] === "package" && args[3] === "resolve-activity") {
  console.log("priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true");
  console.log("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "am" && args[2] === "start") {
  if (!args.includes("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher")) {
    console.error("missing_launcher_component:" + args.join(" "));
    process.exit(3);
  }
  console.log("Starting: Intent { cmp=org.godotengine.jsbradge/com.godot.game.GodotAppLauncher }");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-d") {
  const count = fs.existsSync(${JSON.stringify(counterFile)})
    ? Number(fs.readFileSync(${JSON.stringify(counterFile)}, "utf8") || "0") + 1
    : 1;
  fs.writeFileSync(${JSON.stringify(counterFile)}, String(count), "utf8");
  if (count >= 10) {
    console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp v8=enabled");
    console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
    console.log("[jsbradge-papi-dispatch-smoke] ok=true dispatcherBackend=native-cpp op=papi.node.get target=BasketballController result=ok");
  } else if (count >= 5) {
    console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp v8=enabled");
    console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
  } else {
    console.log("GodotActivity: starting");
  }
  process.exit(0);
}
console.error("unexpected adb args: " + args.join(" "));
process.exit(2);
`;
}

function fakeAdbLargeLogcatSource() {
  return `#!/usr/bin/env node
"use strict";
const args = process.argv.slice(2);
if (args[0] === "devices") {
  console.log("List of devices attached\\nfixture-device\\tdevice\\n");
  process.exit(0);
}
if (args[0] === "-s") {
  args.splice(0, 2);
}
if (args[0] === "shell" && args[1] === "getprop") {
  if (args[2] === "ro.product.cpu.abi") console.log("arm64-v8a");
  else if (args[2] === "ro.product.cpu.abilist") console.log("arm64-v8a,armeabi-v7a,armeabi");
  else if (args[2] === "ro.dalvik.vm.native.bridge") console.log("");
  else console.log("");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "dumpsys" && args[2] === "mount") {
  console.log("VolumeInfo{emulated;0}: type=EMULATED diskId=null partGuid=null mountFlags=PRIMARY|VISIBLE mountUserId=0 state=MOUNTED");
  console.log("Primary storage UUID: null");
  process.exit(0);
}
if (args[0] === "install" && args[1] === "-r") {
  console.log("Success");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-c") {
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "cmd" && args[2] === "package" && args[3] === "resolve-activity") {
  console.log("priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true");
  console.log("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "am" && args[2] === "start") {
  if (!args.includes("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher")) {
    console.error("missing_launcher_component:" + args.join(" "));
    process.exit(3);
  }
  console.log("Starting: Intent { cmp=org.godotengine.jsbradge/com.godot.game.GodotAppLauncher }");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-d") {
  process.stdout.write("GodotActivity: noisy startup log\\n".repeat(70000));
  console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp v8=enabled");
  console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
  console.log("[jsbradge-papi-dispatch-smoke] ok=true dispatcherBackend=native-cpp op=papi.node.get target=BasketballController result=ok");
  process.exit(0);
}
console.error("unexpected adb args: " + args.join(" "));
process.exit(2);
`;
}

function fakeAdbDelayedStorageMountSource(counterFile, eventsFile) {
  return `#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const args = process.argv.slice(2);
function appendEvent(event) {
  fs.appendFileSync(${JSON.stringify(eventsFile)}, event + "\\n", "utf8");
}
if (args[0] === "devices") {
  console.log("List of devices attached\\nfixture-device\\tdevice\\n");
  process.exit(0);
}
if (args[0] === "-s") {
  args.splice(0, 2);
}
if (args[0] === "shell" && args[1] === "getprop") {
  if (args[2] === "ro.product.cpu.abi") console.log("arm64-v8a");
  else if (args[2] === "ro.product.cpu.abilist") console.log("arm64-v8a,armeabi-v7a,armeabi");
  else if (args[2] === "ro.dalvik.vm.native.bridge") console.log("");
  else console.log("");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "dumpsys" && args[2] === "mount") {
  const count = fs.existsSync(${JSON.stringify(counterFile)})
    ? Number(fs.readFileSync(${JSON.stringify(counterFile)}, "utf8") || "0") + 1
    : 1;
  fs.writeFileSync(${JSON.stringify(counterFile)}, String(count), "utf8");
  appendEvent("dumpsys-mount-" + count);
  const state = count >= 3 ? "MOUNTED" : "UNMOUNTED";
  console.log("VolumeInfo{emulated;0}:");
  console.log("  type=EMULATED diskId=null partGuid=null mountFlags=PRIMARY|VISIBLE mountUserId=0 state=" + state + " ");
  console.log("  path=/storage/emulated internalPath=/data/media ");
  console.log("Primary storage UUID: null");
  process.exit(0);
}
if (args[0] === "install" && args[1] === "-r") {
  const count = fs.existsSync(${JSON.stringify(counterFile)})
    ? Number(fs.readFileSync(${JSON.stringify(counterFile)}, "utf8") || "0")
    : 0;
  if (count < 3) {
    console.error("install_before_storage_mounted:" + count);
    process.exit(3);
  }
  appendEvent("install");
  console.log("Success");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-c") {
  appendEvent("logcat-clear");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "cmd" && args[2] === "package" && args[3] === "resolve-activity") {
  console.log("priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true");
  console.log("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "am" && args[2] === "start") {
  if (!args.includes("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher")) {
    console.error("missing_launcher_component:" + args.join(" "));
    process.exit(3);
  }
  appendEvent("launch");
  console.log("Starting: Intent { cmp=org.godotengine.jsbradge/com.godot.game.GodotAppLauncher }");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-d") {
  appendEvent("logcat-dump");
  console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp v8=enabled");
  console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
  console.log("[jsbradge-papi-dispatch-smoke] ok=true dispatcherBackend=native-cpp op=papi.node.get target=BasketballController result=ok");
  process.exit(0);
}
console.error("unexpected adb args: " + args.join(" "));
process.exit(2);
`;
}

function fakeAdbLockedUserStorageSource(stateFile, eventsFile) {
  return `#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const args = process.argv.slice(2);
function appendEvent(event) {
  fs.appendFileSync(${JSON.stringify(eventsFile)}, event + "\\n", "utf8");
}
if (args[0] === "devices") {
  console.log("List of devices attached\\nfixture-device\\tdevice\\n");
  process.exit(0);
}
if (args[0] === "-s") {
  args.splice(0, 2);
}
if (args[0] === "shell" && args[1] === "getprop") {
  if (args[2] === "ro.product.cpu.abi") console.log("arm64-v8a");
  else if (args[2] === "ro.product.cpu.abilist") console.log("arm64-v8a,armeabi-v7a,armeabi");
  else if (args[2] === "ro.dalvik.vm.native.bridge") console.log("");
  else console.log("");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "cmd" && args[2] === "activity" && args[3] === "unlock-user") {
  fs.writeFileSync(${JSON.stringify(stateFile)}, "unlocked", "utf8");
  appendEvent("unlock-user");
  console.log("Success: user unlocked");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "dumpsys" && args[2] === "mount") {
  appendEvent("dumpsys-mount");
  const unlocked = fs.existsSync(${JSON.stringify(stateFile)}) && fs.readFileSync(${JSON.stringify(stateFile)}, "utf8") === "unlocked";
  if (!unlocked) {
    console.log("Disks:\\n\\nVolumes:\\n\\nRecords:\\n\\nPrimary storage UUID: null\\n\\nLocal unlocked users: [0]\\nSystem unlocked users: []");
    process.exit(0);
  }
  console.log("VolumeInfo{emulated;0}:");
  console.log("  type=EMULATED diskId=null partGuid=null mountFlags=PRIMARY|VISIBLE mountUserId=0 state=MOUNTED ");
  console.log("  path=/storage/emulated internalPath=/data/media ");
  console.log("Primary storage UUID: null");
  console.log("Local unlocked users: [0]");
  console.log("System unlocked users: [0]");
  process.exit(0);
}
if (args[0] === "install" && args[1] === "-r") {
  const unlocked = fs.existsSync(${JSON.stringify(stateFile)}) && fs.readFileSync(${JSON.stringify(stateFile)}, "utf8") === "unlocked";
  if (!unlocked) {
    console.error("install_before_user_unlocked");
    process.exit(4);
  }
  appendEvent("install");
  console.log("Success");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-c") {
  appendEvent("logcat-clear");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "cmd" && args[2] === "package" && args[3] === "resolve-activity") {
  console.log("priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true");
  console.log("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher");
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "am" && args[2] === "start") {
  if (!args.includes("org.godotengine.jsbradge/com.godot.game.GodotAppLauncher")) {
    console.error("missing_launcher_component:" + args.join(" "));
    process.exit(3);
  }
  appendEvent("launch");
  console.log("Starting: Intent { cmp=org.godotengine.jsbradge/com.godot.game.GodotAppLauncher }");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-d") {
  appendEvent("logcat-dump");
  console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp v8=enabled");
  console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
  console.log("[jsbradge-papi-dispatch-smoke] ok=true dispatcherBackend=native-cpp op=papi.node.get target=BasketballController result=ok");
  process.exit(0);
}
console.error("unexpected adb args: " + args.join(" "));
process.exit(2);
`;
}

function readJson(relativePath) {
  return readJsonFrom(path.join(root, relativePath));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assertUtf8Bom(filePath, message) {
  const buffer = fs.readFileSync(filePath);
  assert.equal(buffer[0], 0xef, message);
  assert.equal(buffer[1], 0xbb, message);
  assert.equal(buffer[2], 0xbf, message);
}

function writeJsonFile(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function writeZipFixture(file, entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const nameBuffer = Buffer.from(name, "utf8");
    const data = Buffer.isBuffer(content) ? content : Buffer.from(String(content));
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuffer, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  fs.writeFileSync(file, Buffer.concat([...localParts, centralDirectory, end]));
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeElfFixture(file, machine) {
  const buffer = Buffer.alloc(64);
  buffer.writeUInt8(0x7f, 0);
  buffer.write("ELF", 1, "ascii");
  buffer.writeUInt8(2, 4);
  buffer.writeUInt8(1, 5);
  buffer.writeUInt16LE(machine, 18);
  fs.writeFileSync(file, buffer);
}

function writeArElfFixture(file, machine) {
  const elf = Buffer.alloc(64);
  elf.writeUInt8(0x7f, 0);
  elf.write("ELF", 1, "ascii");
  elf.writeUInt8(2, 4);
  elf.writeUInt8(1, 5);
  elf.writeUInt16LE(machine, 18);
  const name = Buffer.from("v8.o/           ");
  const header = Buffer.alloc(60, " ");
  name.copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(elf.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, elf]));
}

function writeCoffArchiveFixture(file, machine) {
  const coff = Buffer.alloc(20);
  coff.writeUInt16LE(machine, 0);
  coff.writeUInt16LE(1, 2);
  const name = Buffer.from("v8.obj/         ");
  const header = Buffer.alloc(60, " ");
  name.copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(coff.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, coff]));
}

function writePuertsBackendBootstrapReport(reportDir, backendRoot) {
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, "puerts-v8-backend-bootstrap.json"), `${JSON.stringify({
    schemaVersion: 1,
    generatedBy: "tests/native-v8-android-device-evidence-runner-regression.cjs",
    provider: "puerts-backend-v8",
    version: "13.6.233.17",
    packageName: "v8_13.6.233.17",
    backendRoot,
    ready: true,
  }, null, 2)}\n`, "utf8");
}

function createDefaultPuertsBackendEnv(reportDir) {
  return {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: reportDir,
    JSBRADGE_V8_BACKEND_ROOT: "",
    JSBRADGE_V8_INCLUDE_DIR: "",
    JSBRADGE_V8_WINDOWS_LIB_DIR: "",
    JSBRADGE_V8_ANDROID_LIB_DIR: "",
    JSBRADGE_V8_LIBS: "",
  };
}
