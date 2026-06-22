#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const modulePath = path.join(root, "tools", "commercial-final-acceptance-report", "adb-device-state.cjs");

assert.equal(
  packageJson.scripts["test:commercial-final-adb-device-state"],
  "node tests/commercial-final-adb-device-state-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-adb-device-state/,
  "commercial gate must cover adb device state diagnostics.",
);
assert.ok(fs.existsSync(modulePath), "adb device state helper must exist.");

const {
  parseAdbDevicesOutput,
  summarizeAdbDeviceState,
} = require(modulePath);
const mojibakePattern = createVisibleMojibakePattern();

assert.deepEqual(parseAdbDevicesOutput([
  "List of devices attached",
  "",
].join("\n")), []);

assert.deepEqual(parseAdbDevicesOutput([
  "List of devices attached",
  "emulator-5554\tdevice",
  "R58M1234567 unauthorized",
  "offline-one\toffline",
  "recovery-one\trecovery",
].join("\n")), [
  { serial: "emulator-5554", state: "device", raw: "emulator-5554\tdevice" },
  { serial: "R58M1234567", state: "unauthorized", raw: "R58M1234567 unauthorized" },
  { serial: "offline-one", state: "offline", raw: "offline-one\toffline" },
  { serial: "recovery-one", state: "recovery", raw: "recovery-one\trecovery" },
]);

assert.deepEqual(summarizeAdbDeviceState({
  ok: true,
  stdout: "List of devices attached\n\n",
  stderr: "",
  command: "adb",
}), {
  adbAvailable: true,
  command: "adb",
  status: "no-devices",
  authorizedDevices: [],
  unauthorizedDevices: [],
  offlineDevices: [],
  otherDevices: [],
  rawOutput: "List of devices attached\n\n",
  error: "",
  recommendation: "连接 Android 设备或模拟器，开启 USB/ADB 调试并完成授权后，重新运行 V8 Android target evidence 采集。",
});

assert.deepEqual(
  summarizeAdbDeviceState({
    ok: true,
    stdout: "List of devices attached\n\n",
    stderr: "* daemon not running; starting now at tcp:5037\n* daemon started successfully\n",
    command: "adb",
  }),
  summarizeAdbDeviceState({
    ok: true,
    stdout: "List of devices attached\n\n",
    stderr: "",
    command: "adb",
  }),
  "adb daemon 启动日志不能污染成功状态的证据 JSON，否则 --check 会不稳定。",
);

assert.deepEqual(summarizeAdbDeviceState({
  ok: true,
  stdout: "List of devices attached\nR58M1234567\tunauthorized\n",
  stderr: "",
  command: "adb",
}).status, "unauthorized");

assert.deepEqual(summarizeAdbDeviceState({
  ok: true,
  stdout: "List of devices attached\nR58M1234567\toffline\n",
  stderr: "",
  command: "adb",
}).status, "offline");

const mixed = summarizeAdbDeviceState({
  ok: true,
  stdout: "List of devices attached\nemulator-5554\tdevice\nR58M1234567\tunauthorized\n",
  stderr: "",
  command: "adb",
});
assert.equal(mixed.status, "authorized");
assert.deepEqual(mixed.authorizedDevices, ["emulator-5554"]);
assert.deepEqual(mixed.unauthorizedDevices, ["R58M1234567"]);
assert.match(mixed.recommendation, /已发现已授权 Android 设备/);

const mumuOffline = summarizeAdbDeviceState({
  ok: true,
  stdout: "List of devices attached\nemulator-5554\toffline\n",
  stderr: "",
  command: "D:/soft/MuMu/MuMuPlayer/nx_device/12.0/shell/adb.exe",
});
assert.equal(mumuOffline.status, "offline");
assert.match(mumuOffline.recommendation, /offline/);
assert.match(mumuOffline.recommendation, /模拟器 ADB 调试/);
assert.match(mumuOffline.recommendation, /重启模拟器/);

const unavailable = summarizeAdbDeviceState({
  ok: false,
  stdout: "",
  stderr: "spawn adb ENOENT",
  command: "adb",
});
assert.equal(unavailable.adbAvailable, false);
assert.equal(unavailable.status, "adb-unavailable");
assert.match(unavailable.recommendation, /ADB_BIN/);

for (const state of [
  summarizeAdbDeviceState({ ok: false, stdout: "", stderr: "spawn adb ENOENT", command: "adb" }),
  summarizeAdbDeviceState({ ok: true, stdout: "List of devices attached\n\n", stderr: "", command: "adb" }),
  summarizeAdbDeviceState({ ok: true, stdout: "List of devices attached\nR58M1234567\tunauthorized\n", stderr: "", command: "adb" }),
  summarizeAdbDeviceState({ ok: true, stdout: "List of devices attached\nR58M1234567\toffline\n", stderr: "", command: "adb" }),
  summarizeAdbDeviceState({ ok: true, stdout: "List of devices attached\nrecovery-one\trecovery\n", stderr: "", command: "adb" }),
]) {
  assert.doesNotMatch(state.recommendation, mojibakePattern, "ADB recommendation must be readable Chinese.");
}

console.log("Commercial final adb device state regression passed.");
