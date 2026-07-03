#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const tool = path.join(root, "tools", "native-runtime-variant", "generate-staging-report.cjs");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-runtime-variant-report-"));
const stagingProject = path.join(tmpRoot, "android-v8-project");
const outputDir = path.join(tmpRoot, "report");
const v8TargetEvidenceReportPath = path.join(tmpRoot, "native-v8-target-evidence-report.json");
const runtimeArtifact = path.join(stagingProject, "addons", "jsbradge_runtime", "bin", "android", "release", "x86_64", "libjsbradge_runtime.so");
const apk = path.join(stagingProject, "build", "android-embedded-js", "JsBradge.apk");
const selectionManifest = path.join(stagingProject, "addons", "jsbradge_runtime", "native-runtime-selection.json");

assert.equal(
  packageJson.scripts["test:native-runtime-variant-staging-report"],
  "node tools/native-runtime-variant/generate-staging-report.cjs && node tools/native-runtime-variant/generate-staging-report.cjs --check && node tests/native-runtime-variant-staging-report-regression.cjs",
);

fs.mkdirSync(path.dirname(runtimeArtifact), { recursive: true });
fs.mkdirSync(path.dirname(apk), { recursive: true });
fs.writeFileSync(runtimeArtifact, "android v8 runtime\n");
writeZipWithStoredEntry(apk, "lib/x86_64/libjsbradge_runtime.so", fs.readFileSync(runtimeArtifact));
fs.writeFileSync(selectionManifest, JSON.stringify({
  schemaVersion: 1,
  generatedBy: "tools/native-runtime-variant/stage-native-runtime-variant.cjs",
  platform: "android",
  engine: "v8",
  configuration: "release",
  arch: "x86_64",
  selectionPolicy: "no-fallback",
  fallbackAllowed: false,
  fallbackApplied: false,
  sourceArtifact: "addons/jsbradge_runtime/bin/android/release-v8/x86_64/libjsbradge_runtime.so",
  activeArtifact: "addons/jsbradge_runtime/bin/android/release/x86_64/libjsbradge_runtime.so",
  gdextension: "addons/jsbradge_runtime/jsbradge_runtime.gdextension",
  sha256: sha256File(runtimeArtifact),
}, null, 2));
fs.writeFileSync(v8TargetEvidenceReportPath, JSON.stringify({
  schemaVersion: 1,
  generatedBy: "tests/native-runtime-variant-staging-report-regression.cjs",
  finalV8TargetEvidenceClosed: true,
  platforms: {
    android: {
      platform: "android",
      closed: true,
      artifact: {
        kind: "gdextension-shared-object",
        path: runtimeArtifact,
        sha256: sha256File(runtimeArtifact),
      },
      apkRuntimeEntry: {
        apkPath: apk,
        apkSha256: sha256File(apk),
        path: "lib/x86_64/libjsbradge_runtime.so",
        sha256: sha256File(runtimeArtifact),
        artifactSha256: sha256File(runtimeArtifact),
        matchesRuntimeArtifact: true,
      },
      startupDiagnostics: {
        launchMode: "target-launch",
        runtimeBackend: {
          engine: "v8",
          runtimeKind: "embedded-js",
        },
      },
      tsDispatchSmoke: {
        ok: true,
        event: "basketball-shoot",
        observedTsHandler: "BasketballController.onPointerPressed",
      },
    },
  },
}, null, 2));

const result = childProcess.spawnSync(process.execPath, [
  tool,
  "--project", stagingProject,
  "--output-dir", outputDir,
  "--v8-target-evidence-report", v8TargetEvidenceReportPath,
], { cwd: root, encoding: "utf8" });

assert.equal(result.status, 0, result.stderr || result.stdout);
const reportPath = path.join(outputDir, "native-runtime-variant-staging-report.json");
const markdownPath = path.join(outputDir, "native-runtime-variant-staging-report.md");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const markdown = fs.readFileSync(markdownPath, "utf8");

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-runtime-variant/generate-staging-report.cjs");
assert.equal(report.finalTargetLaunchClosed, true);
assert.deepEqual(report.blockingEvidence, []);
assert.equal(report.platforms.android.engine, "v8");
assert.equal(report.platforms.android.stagingProjectReady, true);
assert.equal(report.platforms.android.apk.exists, true);
assert.equal(report.platforms.android.apk.sha256, sha256File(apk));
assert.equal(report.platforms.android.selectionManifest.arch, "x86_64");
assert.equal(report.platforms.android.apkRuntimeEntry.path, "lib/x86_64/libjsbradge_runtime.so");
assert.equal(report.platforms.android.apkRuntimeEntry.exists, true);
assert.equal(report.platforms.android.apkRuntimeEntry.sizeBytes, fs.statSync(runtimeArtifact).size);
assert.equal(report.platforms.android.apkRuntimeEntry.sha256, sha256File(runtimeArtifact));
assert.equal(report.platforms.android.apkRuntimeEntry.matchesRuntimeArtifact, true);
assert.equal(report.platforms.android.runtimeArtifact.exists, true);
assert.equal(report.platforms.android.runtimeArtifact.sha256, sha256File(runtimeArtifact));
assert.equal(report.platforms.android.selectionManifest.selectionPolicy, "no-fallback");
assert.equal(report.platforms.android.selectionManifest.fallbackAllowed, false);
assert.equal(report.platforms.android.selectionManifest.fallbackApplied, false);
assert.equal(report.platforms.android.targetLaunchClosed, true);
assert.deepEqual(report.platforms.android.remainingEvidence, []);
assert.equal(report.platforms.android.targetEvidence.closed, true);
assert.equal(report.platforms.android.targetEvidence.reportPath, path.relative(root, v8TargetEvidenceReportPath).replace(/\\/g, "/"));
assert.equal(report.platforms.android.targetEvidence.tsDispatchSmoke.ok, true);
assert.match(markdown, /Android V8 staging/);
assert.match(markdown, /# Native Runtime Variant Staging 证据报告/);
assert.match(markdown, /最终目标启动闭合：是/);
assert.match(markdown, /仍缺：无/);
assert.doesNotMatch(markdown, createVisibleMojibakePattern(), "原生运行时变体暂存报告必须保持可读中文。");

const evidenceDefaultOutputDir = path.join(tmpRoot, "report-from-evidence-default-project");
const evidenceDefaultProjectResult = childProcess.spawnSync(process.execPath, [
  tool,
  "--output-dir", evidenceDefaultOutputDir,
  "--v8-target-evidence-report", v8TargetEvidenceReportPath,
], { cwd: root, encoding: "utf8" });
assert.equal(evidenceDefaultProjectResult.status, 0, evidenceDefaultProjectResult.stderr || evidenceDefaultProjectResult.stdout);
const evidenceDefaultProjectReport = JSON.parse(fs.readFileSync(
  path.join(evidenceDefaultOutputDir, "native-runtime-variant-staging-report.json"),
  "utf8",
));
assert.equal(
  evidenceDefaultProjectReport.platforms.android.project,
  reportPathValue(stagingProject),
  "default Android V8 staging project must be derived from target evidence when available.",
);
assert.equal(evidenceDefaultProjectReport.platforms.android.targetLaunchClosed, true);

console.log("Native runtime variant staging report regression passed.");

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function writeZipWithStoredEntry(filePath, entryName, content) {
  const name = Buffer.from(entryName, "utf8");
  const data = Buffer.from(content);
  const crc = crc32(data);
  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(0, 8);
  localHeader.writeUInt16LE(0, 10);
  localHeader.writeUInt16LE(0, 12);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(data.length, 18);
  localHeader.writeUInt32LE(data.length, 22);
  localHeader.writeUInt16LE(name.length, 26);
  localHeader.writeUInt16LE(0, 28);

  const centralDirectory = Buffer.alloc(46);
  centralDirectory.writeUInt32LE(0x02014b50, 0);
  centralDirectory.writeUInt16LE(20, 4);
  centralDirectory.writeUInt16LE(20, 6);
  centralDirectory.writeUInt16LE(0, 8);
  centralDirectory.writeUInt16LE(0, 10);
  centralDirectory.writeUInt16LE(0, 12);
  centralDirectory.writeUInt16LE(0, 14);
  centralDirectory.writeUInt32LE(crc, 16);
  centralDirectory.writeUInt32LE(data.length, 20);
  centralDirectory.writeUInt32LE(data.length, 24);
  centralDirectory.writeUInt16LE(name.length, 28);
  centralDirectory.writeUInt16LE(0, 30);
  centralDirectory.writeUInt16LE(0, 32);
  centralDirectory.writeUInt16LE(0, 34);
  centralDirectory.writeUInt16LE(0, 36);
  centralDirectory.writeUInt32LE(0, 38);
  centralDirectory.writeUInt32LE(0, 42);

  const centralDirectoryOffset = localHeader.length + name.length + data.length;
  const centralDirectorySize = centralDirectory.length + name.length;
  const endOfCentralDirectory = Buffer.alloc(22);
  endOfCentralDirectory.writeUInt32LE(0x06054b50, 0);
  endOfCentralDirectory.writeUInt16LE(0, 4);
  endOfCentralDirectory.writeUInt16LE(0, 6);
  endOfCentralDirectory.writeUInt16LE(1, 8);
  endOfCentralDirectory.writeUInt16LE(1, 10);
  endOfCentralDirectory.writeUInt32LE(centralDirectorySize, 12);
  endOfCentralDirectory.writeUInt32LE(centralDirectoryOffset, 16);
  endOfCentralDirectory.writeUInt16LE(0, 20);

  fs.writeFileSync(filePath, Buffer.concat([
    localHeader,
    name,
    data,
    centralDirectory,
    name,
    endOfCentralDirectory,
  ]));
}

function reportPathValue(filePath) {
  const resolved = path.resolve(filePath);
  const relativePath = path.relative(root, resolved);
  return (!relativePath.startsWith("..") && !path.isAbsolute(relativePath) ? relativePath : resolved).replace(/\\/g, "/");
}

function crc32(buffer) {
  const table = crc32.table || (crc32.table = Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    }
    return value >>> 0;
  }));
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
