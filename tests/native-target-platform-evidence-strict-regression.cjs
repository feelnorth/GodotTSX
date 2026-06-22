#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const currentHead = gitHead();
const packageJson = readJson("package.json");
const strictGate = path.join(root, "tools", "native-target-platform-evidence", "assert-evidence-closed.cjs");

assert.equal(
  packageJson.scripts["validate:native-target-platform-evidence-closed"],
  "node tools/native-target-platform-evidence/assert-evidence-closed.cjs",
);
assert.ok(fs.existsSync(strictGate), "native target platform strict evidence gate must exist.");

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-target-strict-"));
const emptyEvidenceDir = path.join(tmpRoot, "empty-evidence");
const strictReportDir = path.join(tmpRoot, "strict-reports");
fs.mkdirSync(emptyEvidenceDir, { recursive: true });

const currentResult = runStrictGate({
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: emptyEvidenceDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: strictReportDir,
});
assert.notEqual(currentResult.status, 0, "strict native target evidence gate must fail without iOS/macOS evidence.");
const currentOutput = `${currentResult.stdout}\n${currentResult.stderr}`;
assert.doesNotMatch(currentOutput, /Native target platform evidence is not closed/i);
assert.match(currentOutput, /原生目标平台证据未闭合/);
assert.match(currentOutput, /ios/);
assert.match(currentOutput, /macos/);

const evidenceDir = path.join(tmpRoot, "evidence");
fs.mkdirSync(evidenceDir, { recursive: true });
const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-typed-binding";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
const typedBindingSmokeLine = "[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok";
const startupLogPath = path.join(tmpRoot, "target-startup.log");
fs.writeFileSync(startupLogPath, `${startupSummaryLine}\n${tsSmokeLine}\n${typedBindingSmokeLine}\n`, "utf8");
const iosArtifactPath = path.join(tmpRoot, "JsBradge.ipa");
const macosArtifactPath = path.join(tmpRoot, "JsBradge.zip");
writeZipFixture(iosArtifactPath, [
  ["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)],
]);
writeZipFixture(macosArtifactPath, [
  ["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])],
]);
const iosArtifactSha256 = sha256File(iosArtifactPath);
const macosArtifactSha256 = sha256File(macosArtifactPath);

writeJson(path.join(evidenceDir, "ios.json"), evidence({
  platform: "ios",
  artifactKind: "ipa",
  exportCommand: "npm run test:godot-ios-embedded-export",
  targetArchitecture: "arm64",
  artifactPath: iosArtifactPath,
  artifactSha256: iosArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  deviceKind: "physical-device",
  model: "iPhone fixture",
  osVersion: "iOS 18.0",
  runner: "macOS runner fixture",
}));
writeJson(path.join(evidenceDir, "macos.json"), evidence({
  platform: "macos",
  artifactKind: "zip",
  exportCommand: "npm run test:godot-macos-embedded-export",
  targetArchitecture: "universal",
  artifactPath: macosArtifactPath,
  artifactSha256: macosArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  deviceKind: "target-machine",
  model: "Mac fixture",
  osVersion: "macOS 15.0",
  runner: "macOS runner fixture",
}));

const closedResult = runStrictGate({
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: evidenceDir,
  JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: strictReportDir,
});
assert.equal(closedResult.status, 0, closedResult.stderr || closedResult.stdout);
assert.match(closedResult.stdout, /原生目标平台证据已闭合/);

console.log("原生目标平台严格证据回归门禁通过。");

function evidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    exportCommand: options.exportCommand,
    targetArchitecture: options.targetArchitecture,
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    packagedExecutable: packagedExecutable(options.platform),
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "quickjs-ng",
        runtimeKind: "embedded-js",
      },
      dispatcherBackend: "native-typed-binding",
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    typedBindingSmoke: {
      ok: true,
      dispatcherContract: "native-typed-binding",
      objectStore: "ok",
      target: "BasketballController",
      result: "ok",
    },
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    manualDevice: {
      deviceKind: options.deviceKind,
      model: options.model,
      osVersion: options.osVersion,
      runner: options.runner,
    },
    targetLaunch: {
      command: process.execPath,
      args: [`--jsbradge-${options.platform}-target-fixture`],
      cwd: tmpRoot,
      timeoutMs: options.platform === "ios" ? 120000 : 60000,
    },
    sourceAudit: {
      schemaVersion: 1,
      collectedBy: "tools/native-target-platform-evidence/collect-evidence.cjs",
      collectedAt: "2026-06-09T00:00:00.000Z",
      collectorCommand: "node tools/native-target-platform-evidence/collect-evidence.cjs",
      artifactSha256: sha256File(options.artifactPath),
      startupLogSha256: sha256File(options.startupLogPath),
      startupLogBytes: fs.statSync(options.startupLogPath).size,
      sourceCommit: currentHead,
    },
  };
}

function packagedExecutable(platform) {
  const bytes = platform === "ios"
    ? machoThin(0x0100000c)
    : machoFat([0x01000007, 0x0100000c]);
  return {
    path: platform === "ios" ? "Payload/JsBradge.app/JsBradge" : "JsBradge.app/Contents/MacOS/JsBradge",
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    sizeBytes: bytes.length,
    architectures: platform === "ios" ? ["arm64"] : ["x64", "arm64"],
  };
}

function runStrictGate(env) {
  return childProcess.spawnSync(process.execPath, [strictGate], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
    },
  });
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function gitHead() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
}

function writeZipFixture(filePath, entries) {
  const chunks = [];
  for (const [name, data] of entries) {
    const nameBuffer = Buffer.from(name);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt32LE(0, 10);
    header.writeUInt32LE(0, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBuffer.length, 26);
    header.writeUInt16LE(0, 28);
    chunks.push(header, nameBuffer, data);
  }
  fs.writeFileSync(filePath, Buffer.concat(chunks));
}

function machoThin(cpuType) {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32LE(0xfeedfacf, 0);
  buffer.writeUInt32LE(cpuType, 4);
  return buffer;
}

function machoFat(cpuTypes) {
  const header = Buffer.alloc(8 + cpuTypes.length * 20);
  header.writeUInt32BE(0xcafebabe, 0);
  header.writeUInt32BE(cpuTypes.length, 4);
  for (let index = 0; index < cpuTypes.length; index += 1) {
    const offset = 8 + index * 20;
    header.writeUInt32BE(cpuTypes[index], offset);
    header.writeUInt32BE(0, offset + 4);
    header.writeUInt32BE(0, offset + 8);
    header.writeUInt32BE(0, offset + 12);
    header.writeUInt32BE(0, offset + 16);
  }
  return header;
}
