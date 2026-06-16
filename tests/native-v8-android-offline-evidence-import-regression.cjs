#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const importer = path.join(root, "tools", "native-v8-target-evidence", "import-android-device-evidence.cjs");
const packageJson = require(path.join(root, "package.json"));

assert.equal(
  packageJson.scripts["import:native-v8-android-device-evidence"],
  "node tools/native-v8-target-evidence/import-android-device-evidence.cjs",
);
assert.equal(
  packageJson.scripts["test:native-v8-android-offline-evidence-import"],
  "node tests/native-v8-android-offline-evidence-import-regression.cjs",
);
assert.ok(fs.existsSync(importer), "Android V8 offline evidence importer must exist");

const tmp = path.join(root, ".generated-checks", "native-v8-android-offline-import-fixture");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

const deviceInfo = path.join(tmp, "device.json");
fs.writeFileSync(deviceInfo, JSON.stringify({
  serial: "manual-arm64-device",
  primaryAbi: "arm64-v8a",
  abiList: "arm64-v8a,armeabi-v7a",
  nativeBridge: "",
  model: "manual-device",
  androidVersion: "14",
}, null, 2));

const emulatorDeviceInfo = path.join(tmp, "emulator-device.json");
fs.writeFileSync(emulatorDeviceInfo, JSON.stringify({
  serial: "mumu-native-bridge",
  primaryAbi: "x86_64",
  abiList: "x86_64,arm64-v8a",
  nativeBridge: "libnb.so",
}, null, 2));

const badDeviceInfo = path.join(tmp, "bad-device.json");
fs.writeFileSync(badDeviceInfo, JSON.stringify({
  serial: "x86-only-emulator",
  primaryAbi: "x86_64",
  abiList: "x86_64,x86",
  nativeBridge: "libnb.so",
}, null, 2));

const missingArgs = childProcess.spawnSync(process.execPath, [importer], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(missingArgs.status, 0);
assert.match(`${missingArgs.stdout}${missingArgs.stderr}`, /--device-info/);

const acceptNativeBridgeEmulatorUntilMissingLog = childProcess.spawnSync(process.execPath, [
  importer,
  "--device-info", emulatorDeviceInfo,
  "--startup-log", path.join(tmp, "missing.log"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(acceptNativeBridgeEmulatorUntilMissingLog.status, 0);
assert.match(`${acceptNativeBridgeEmulatorUntilMissingLog.stdout}${acceptNativeBridgeEmulatorUntilMissingLog.stderr}`, /--startup-log/);
assert.doesNotMatch(`${acceptNativeBridgeEmulatorUntilMissingLog.stdout}${acceptNativeBridgeEmulatorUntilMissingLog.stderr}`, /native bridge/i);

const rejectMissingArm64RuntimeAbi = childProcess.spawnSync(process.execPath, [
  importer,
  "--device-info", badDeviceInfo,
  "--startup-log", path.join(tmp, "missing.log"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(rejectMissingArm64RuntimeAbi.status, 0);
assert.match(`${rejectMissingArm64RuntimeAbi.stdout}${rejectMissingArm64RuntimeAbi.stderr}`, /android_offline_evidence_abi_list_missing_arm64-v8a/);

console.log("Android V8 offline evidence import regression passed.");
