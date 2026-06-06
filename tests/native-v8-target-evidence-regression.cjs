#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");
const templateJsonPath = "docs/project/native-v8-target-evidence-template.json";
const templateMarkdownPath = "docs/project/native-v8-target-evidence.md";
const reportJsonPath = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json";
const reportMarkdownPath = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.md";

assert.equal(
  packageJson.scripts["validate:native-v8-target-evidence"],
  "node tools/native-v8-target-evidence/validate-evidence.cjs",
);
assert.equal(
  packageJson.scripts["test:native-v8-target-evidence"],
  "node tools/native-v8-target-evidence/validate-evidence.cjs --template-check && node tests/native-v8-target-evidence-regression.cjs && node tests/native-v8-target-evidence-collector-regression.cjs && node tests/native-v8-target-evidence-strict-regression.cjs",
);
assert.ok(fs.existsSync(validator), "native V8 target evidence validator must exist.");
assert.ok(fs.existsSync(path.join(root, templateJsonPath)), "native V8 target evidence JSON template must exist.");
assert.ok(fs.existsSync(path.join(root, templateMarkdownPath)), "native V8 target evidence documentation must exist.");

const template = readJson(templateJsonPath);
assert.equal(template.schemaVersion, 1);
assert.equal(template.templateOnly, true);
assert.deepEqual(template.platformsRequiredForV8Closure, ["windows", "android"]);
assert.ok(template.requiredFields.includes("v8Sdk.includeDir"));
assert.ok(template.requiredFields.includes("startupDiagnostics.runtimeBackend.engine"));

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-v8-target-evidence-"));
const v8IncludeDir = path.join(tmpRoot, "v8", "include");
const v8LibDir = path.join(tmpRoot, "v8", "lib");
fs.mkdirSync(v8IncludeDir, { recursive: true });
fs.mkdirSync(v8LibDir, { recursive: true });
fs.writeFileSync(path.join(v8IncludeDir, "v8.h"), "/* v8 header */\n", "utf8");
fs.writeFileSync(path.join(v8IncludeDir, "libplatform.h"), "/* libplatform header */\n", "utf8");
fs.writeFileSync(path.join(v8LibDir, "v8_monolith.lib"), "fixture v8 lib\n", "utf8");

const artifactPath = path.join(tmpRoot, "jsbradge_runtime.dll");
fs.writeFileSync(artifactPath, "fixture native v8 artifact", "utf8");
const artifactSha256 = sha256File(artifactPath);
const startupLogPath = path.join(tmpRoot, "jsbradge-v8-startup.log");
const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js v8=enabled";
fs.writeFileSync(startupLogPath, `target launch\n${startupSummaryLine}\n`, "utf8");

const evidenceDir = path.join(tmpRoot, "valid");
fs.mkdirSync(evidenceDir);
writeJson(path.join(evidenceDir, "windows.json"), v8Evidence({
  platform: "windows",
  artifactKind: "gdextension-dynamic-library",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\lib v8_libs=v8_monolith",
  artifactPath,
  artifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir,
  v8Libs: ["v8_monolith"],
}));
writeJson(path.join(evidenceDir, "android.json"), v8Evidence({
  platform: "android",
  artifactKind: "gdextension-shared-object",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
  artifactPath,
  artifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir,
  v8Libs: ["v8_monolith"],
}));

const validResult = runValidator([evidenceDir]);
assert.equal(validResult.status, 0, validResult.stderr || validResult.stdout);
const report = readJson(reportJsonPath);
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-v8-target-evidence/validate-evidence.cjs");
assert.equal(report.finalV8TargetEvidenceClosed, true);
assert.equal(report.platforms.windows.closed, true);
assert.equal(report.platforms.android.closed, true);
assert.equal(report.platforms.windows.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(report.platforms.android.tsDispatchSmoke.ok, true);

const markdown = fs.readFileSync(path.join(root, reportMarkdownPath), "utf8");
assert.match(markdown, /# V8 目标运行证据包校验报告/);
assert.match(markdown, /Windows/);
assert.match(markdown, /Android/);
assert.match(markdown, /runtimeBackend=v8/);
assert.doesNotMatch(markdown, /templateOnly.*已闭合|quickjs-ng.*已闭合/);

assertRejected("template evidence cannot close V8 validation", { ...v8Evidence({ platform: "windows", artifactKind: "gdextension-dynamic-library", buildCommand: "x", artifactPath, artifactSha256, startupLogPath, startupSummaryLine, v8IncludeDir, v8LibDir, v8Libs: ["v8_monolith"] }), templateOnly: true });
assertRejected("V8 startup must use v8 engine", mutateValid({ startupDiagnostics: { launchMode: "target-launch", runtimeBackend: { engine: "quickjs-ng", runtimeKind: "embedded-js" } } }));
assertRejected("V8 SDK include dir must exist", mutateValid({ v8Sdk: { includeDir: path.join(tmpRoot, "missing"), libDir: v8LibDir, libs: ["v8_monolith"] } }));
assertRejected("V8 SDK headers are required", (() => {
  const badInclude = path.join(tmpRoot, "bad-include");
  fs.mkdirSync(badInclude);
  return mutateValid({ v8Sdk: { includeDir: badInclude, libDir: v8LibDir, libs: ["v8_monolith"] } });
})());
assertRejected("V8 artifact hash is required", mutateValid({ artifact: { path: artifactPath, sha256: "" } }));
assertRejected("V8 TS dispatch smoke is required", mutateValid({ tsDispatchSmoke: { ok: false, event: "", observedTsHandler: "" } }));
assertRejected("V8 startup log must include summary line", mutateValid({ logEvidence: { startupLogPath, summaryLine: "[jsbradge-startup-summary] runtimeBackend=v8 missing" } }));

const templateResult = runValidator(["--template-check"]);
assert.equal(templateResult.status, 0, templateResult.stderr || templateResult.stdout);
const templateReport = readJson(reportJsonPath);
assert.equal(templateReport.finalV8TargetEvidenceClosed, false);
assert.equal(templateReport.platforms.windows.closed, false);
assert.equal(templateReport.platforms.android.closed, false);

console.log("Native V8 target evidence regression passed.");

function v8Evidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    buildCommand: options.buildCommand,
    v8Sdk: {
      includeDir: options.v8IncludeDir,
      libDir: options.v8LibDir,
      libs: options.v8Libs,
    },
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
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
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
  };
}

function mutateValid(patch) {
  return {
    ...v8Evidence({
      platform: "windows",
      artifactKind: "gdextension-dynamic-library",
      buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\lib v8_libs=v8_monolith",
      artifactPath,
      artifactSha256,
      startupLogPath,
      startupSummaryLine,
      v8IncludeDir,
      v8LibDir,
      v8Libs: ["v8_monolith"],
    }),
    ...patch,
  };
}

function assertRejected(label, candidate) {
  const invalidPath = path.join(tmpRoot, `${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`);
  writeJson(invalidPath, candidate);
  const result = runValidator([invalidPath]);
  assert.notEqual(result.status, 0, label);
  assert.match(`${result.stdout}\n${result.stderr}`, /Native V8 target evidence validation failed/, label);
}

function runValidator(args) {
  return childProcess.spawnSync(process.execPath, [validator, ...args], {
    cwd: root,
    encoding: "utf8",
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
