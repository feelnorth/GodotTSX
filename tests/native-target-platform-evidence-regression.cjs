#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.resolve(__dirname, "..");
const currentHead = gitHead();
const packageJson = readJson("package.json");
const validator = path.join(root, "tools", "native-target-platform-evidence", "validate-evidence.cjs");
const templateJsonPath = "docs/project/native-target-platform-evidence-template.json";
const templateMarkdownPath = "docs/project/native-target-platform-evidence.md";
const reportJsonPath = ".generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json";
const reportMarkdownPath = ".generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.md";
const templateCheckReportJsonPath = ".generated-checks/native-target-platform-evidence/template-check/native-target-platform-evidence-report.json";

assert.equal(
  packageJson.scripts["validate:native-target-platform-evidence"],
  "node tools/native-target-platform-evidence/validate-evidence.cjs",
);
assert.equal(
  packageJson.scripts["test:native-target-platform-evidence"],
  "node tools/native-target-platform-evidence/validate-evidence.cjs --template-check && node tests/native-target-platform-evidence-regression.cjs && node tests/native-target-platform-evidence-collector-regression.cjs && node tests/native-target-ios-evidence-runner-regression.cjs && node tests/native-target-macos-evidence-runner-regression.cjs && node tests/native-target-platform-evidence-strict-regression.cjs",
);
assert.ok(fs.existsSync(validator), "native target platform evidence validator must exist.");
assert.ok(fs.existsSync(path.join(root, templateJsonPath)), "native target platform evidence JSON template must exist.");
assert.ok(fs.existsSync(path.join(root, templateMarkdownPath)), "native target platform evidence documentation must exist.");

const validatorSource = fs.readFileSync(validator, "utf8");
assert.doesNotMatch(
  validatorSource,
  /Native target platform evidence validation failed|must contain an arm64|must contain a universal| expected .* got /i,
  "原生目标平台证据验证器的用户可见失败诊断必须使用中文。",
);

const template = readJson(templateJsonPath);
assert.equal(template.schemaVersion, 1);
assert.equal(template.templateOnly, true, "template evidence must be explicitly marked templateOnly.");
assert.deepEqual(template.platformsRequiredForFinalClosure, ["ios", "macos"]);
assert.ok(template.requiredFields.includes("targetArchitecture"));
assert.ok(template.requiredFields.includes("startupDiagnostics.dispatcherBackend"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.dispatcherContract"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.objectStore"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.target"));
assert.ok(template.requiredFields.includes("typedBindingSmoke.result"));
assert.ok(template.requiredFields.includes("packagedExecutable.path"));
assert.ok(template.requiredFields.includes("packagedExecutable.sha256"));
assert.ok(template.requiredFields.includes("packagedExecutable.sizeBytes"));
assert.ok(template.requiredFields.includes("packagedExecutable.architectures"));
assert.ok(template.requiredFields.includes("targetLaunch.command"));
assert.ok(template.requiredFields.includes("targetLaunch.args"));
assert.ok(template.requiredFields.includes("targetLaunch.cwd"));
assert.ok(template.requiredFields.includes("targetLaunch.timeoutMs"));
assert.ok(template.requiredFields.includes("sourceAudit.sourceCommit"));

const templateMarkdown = fs.readFileSync(path.join(root, templateMarkdownPath), "utf8");
assert.match(templateMarkdown, /targetArchitecture/);
assert.match(templateMarkdown, /arm64/);
assert.match(templateMarkdown, /universal|x64/);
assert.match(templateMarkdown, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(templateMarkdown, /不能依赖默认 `macos-inspect` 路径冒充目标机启动证据/);

const templateCheckSentinel = {
  schemaVersion: 1,
  generatedBy: "tests/native-target-platform-evidence-regression.cjs",
  sentinel: "template-check-must-not-overwrite-current-report",
};
const currentReportPath = path.join(root, reportJsonPath);
const previousCurrentReport = readOptionalFile(currentReportPath);
writeJson(currentReportPath, templateCheckSentinel);
const templateCheckResult = childProcess.spawnSync(process.execPath, [validator, "--template-check"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(templateCheckResult.status, 0, templateCheckResult.stderr || templateCheckResult.stdout);
assert.deepEqual(
  readJson(reportJsonPath),
  templateCheckSentinel,
  "template-check must not overwrite the current native target platform evidence report.",
);
const templateCheckReport = readJson(templateCheckReportJsonPath);
assert.equal(templateCheckReport.templateCheckOnly, true);
assert.equal(templateCheckReport.finalNativeTargetEvidenceClosed, false);
restoreOptionalFile(currentReportPath, previousCurrentReport);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-target-evidence-"));
const testReportDir = path.join(tmpRoot, "reports");
const testReportJsonPath = path.join(testReportDir, "native-target-platform-evidence-report.json");
const testReportMarkdownPath = path.join(testReportDir, "native-target-platform-evidence-report.md");
const iosArtifactPath = path.join(tmpRoot, "JsBradge.ipa");
const macosArtifactPath = path.join(tmpRoot, "JsBradge.zip");
writeZipFixture(iosArtifactPath, [
  ["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)],
]);
writeZipFixture(macosArtifactPath, [
  ["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])],
]);
const iosSha256 = sha256File(iosArtifactPath);
const macosSha256 = sha256File(macosArtifactPath);
const logDir = path.join(tmpRoot, "logs");
fs.mkdirSync(logDir, { recursive: true });
const startupLogPath = path.join(logDir, "jsbradge-startup.log");
const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-typed-binding";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
const typedBindingSmokeLine = "[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok";
fs.writeFileSync(startupLogPath, `native target launch\n${startupSummaryLine}\n${tsSmokeLine}\n${typedBindingSmokeLine}\n`, "utf8");

const validIos = evidence({
  platform: "ios",
  artifactKind: "ipa",
  exportCommand: "npm run test:godot-ios-embedded-export",
  artifactPath: iosArtifactPath,
  artifactSha256: iosSha256,
  targetArchitecture: "arm64",
  startupLogPath,
  startupSummaryLine,
  deviceKind: "physical-device",
  device: {
    model: "iPhone acceptance fixture",
    osVersion: "iOS 18.0",
    runner: "macOS target runner",
  },
});
const validMacos = evidence({
  platform: "macos",
  artifactKind: "zip",
  exportCommand: "npm run test:godot-macos-embedded-export",
  artifactPath: macosArtifactPath,
  artifactSha256: macosSha256,
  targetArchitecture: "universal",
  startupLogPath,
  startupSummaryLine,
  deviceKind: "target-machine",
  device: {
    model: "Mac acceptance fixture",
    osVersion: "macOS 15.0",
    runner: "macOS target runner",
  },
});

const evidenceDir = path.join(tmpRoot, "valid");
fs.mkdirSync(evidenceDir);
writeJson(path.join(evidenceDir, "ios.json"), validIos);
writeJson(path.join(evidenceDir, "macos.json"), validMacos);
writeJson(path.join(evidenceDir, "_diagnostics.json"), {
  schemaVersion: 1,
  generatedBy: "tests/native-target-platform-evidence-regression.cjs",
  ok: false,
});
writeJson(path.join(evidenceDir, "ios-target-diagnostics.json"), {
  schemaVersion: 1,
  generatedBy: "tools/native-target-platform-evidence/collect-ios-target-evidence.cjs",
  ok: false,
});
writeJson(path.join(evidenceDir, "macos-target-diagnostics.json"), {
  schemaVersion: 1,
  generatedBy: "tools/native-target-platform-evidence/collect-macos-target-evidence.cjs",
  ok: false,
});
writeJson(path.join(evidenceDir, "evidence-intake-manifest.json"), {
  schemaVersion: 1,
  generatedBy: "tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs",
  inputs: [],
});

const validResult = runValidator([evidenceDir]);
assert.equal(validResult.status, 0, validResult.stderr || validResult.stdout);

const report = readJsonFrom(testReportJsonPath);
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-target-platform-evidence/validate-evidence.cjs");
assert.equal(report.finalNativeTargetEvidenceClosed, true);
assert.equal(report.platforms.ios.closed, true);
assert.equal(report.platforms.ios.artifact.kind, "ipa");
assert.equal(report.platforms.ios.targetArchitecture, "arm64");
assert.equal(report.platforms.ios.startupDiagnostics.runtimeBackend.engine, "quickjs-ng");
assert.equal(report.platforms.ios.startupDiagnostics.runtimeBackend.runtimeKind, "embedded-js");
assert.equal(report.platforms.ios.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(report.platforms.ios.tsDispatchSmoke.ok, true);
assert.equal(report.platforms.ios.typedBindingSmoke.ok, true);
assert.equal(report.platforms.ios.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(report.platforms.ios.typedBindingSmoke.objectStore, "ok");
assert.equal(report.platforms.ios.typedBindingSmoke.target, "BasketballController");
assert.equal(report.platforms.ios.typedBindingSmoke.result, "ok");
assert.equal(report.platforms.ios.sourceAudit.collectedBy, "tools/native-target-platform-evidence/collect-evidence.cjs");
assert.equal(report.platforms.ios.sourceAudit.artifactSha256, iosSha256);
assert.equal(report.platforms.ios.sourceAudit.startupLogSha256, sha256File(startupLogPath));
assert.equal(report.platforms.ios.sourceAudit.sourceCommit, currentHead);
assert.equal(report.platforms.ios.packagedExecutable.path, "Payload/JsBradge.app/JsBradge");
assert.deepEqual(report.platforms.ios.packagedExecutable.architectures, ["arm64"]);
assert.deepEqual(report.platforms.ios.targetLaunch, {
  command: process.execPath,
  args: ["--jsbradge-ios-target-fixture"],
  cwd: tmpRoot,
  timeoutMs: 120000,
});
assert.equal(report.platforms.macos.closed, true);
assert.equal(report.platforms.macos.artifact.kind, "zip");
assert.equal(report.platforms.macos.targetArchitecture, "universal");
assert.equal(report.platforms.macos.startupDiagnostics.runtimeBackend.engine, "quickjs-ng");
assert.equal(report.platforms.macos.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(report.platforms.macos.tsDispatchSmoke.ok, true);
assert.equal(report.platforms.macos.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(report.platforms.macos.sourceAudit.sourceCommit, currentHead);
assert.equal(report.platforms.macos.packagedExecutable.path, "JsBradge.app/Contents/MacOS/JsBradge");
assert.deepEqual(report.platforms.macos.packagedExecutable.architectures, ["x64", "arm64"]);
assert.deepEqual(report.platforms.macos.targetLaunch, {
  command: process.execPath,
  args: ["--jsbradge-macos-target-fixture"],
  cwd: tmpRoot,
  timeoutMs: 60000,
});
assert.deepEqual(report.evidenceInputs, [
  path.join(evidenceDir, "ios.json").replace(/\\/g, "/"),
  path.join(evidenceDir, "macos.json").replace(/\\/g, "/"),
].map(filePath => path.relative(root, filePath).replace(/\\/g, "/")));

const markdown = fs.readFileSync(testReportMarkdownPath, "utf8");
assert.match(markdown, /# 原生目标平台证据包校验报告/);
assert.match(markdown, /iOS/);
assert.match(markdown, /macOS/);
assert.match(markdown, /quickjs-ng/);
assert.match(markdown, /targetArchitecture=arm64/);
assert.match(markdown, /targetArchitecture=universal/);
assert.doesNotMatch(markdown, /模板.*已闭合|simulator-only.*已闭合|headless.*已闭合/);

assertRejected("template-only evidence cannot close final validation", {
  ...validIos,
  templateOnly: true,
});
assertRejected("iOS simulator evidence cannot replace physical device validation", {
  ...validIos,
  manualDevice: {
    ...validIos.manualDevice,
    deviceKind: "simulator-only",
  },
});
assertRejected("iOS target evidence must use physical-device deviceKind", {
  ...validIos,
  manualDevice: {
    ...validIos.manualDevice,
    deviceKind: "target-machine",
  },
});
assertRejected("macOS target evidence must use target-machine deviceKind", {
  ...validMacos,
  manualDevice: {
    ...validMacos.manualDevice,
    deviceKind: "physical-device",
  },
});
assertRejected("headless evidence cannot replace target launch validation", {
  ...validMacos,
  manualDevice: {
    ...validMacos.manualDevice,
    deviceKind: "headless",
  },
});
assertRejected("static-only evidence cannot replace target launch validation", {
  ...validMacos,
  startupDiagnostics: {
    ...validMacos.startupDiagnostics,
    launchMode: "static-only",
  },
});
assertRejected("macOS targetLaunch cannot use default macos-inspect path", {
  ...validMacos,
  targetLaunch: {
    ...validMacos.targetLaunch,
    command: path.join(tmpRoot, "macos-inspect", "JsBradge.app", "Contents", "MacOS", "JsBradge"),
  },
});
assertRejected("iOS artifact must be ipa file", {
  ...validIos,
  artifact: {
    path: macosArtifactPath,
    sha256: macosSha256,
  },
});
assertRejected("macOS artifact must be zip file", {
  ...validMacos,
  artifact: {
    path: iosArtifactPath,
    sha256: iosSha256,
  },
});
assertRejected("iOS target architecture must be arm64", {
  ...validIos,
  targetArchitecture: "x64",
});
assertRejected("iOS artifact must contain arm64 Mach-O", (() => {
  const badIosArtifactPath = path.join(tmpRoot, "JsBradge-x86.ipa");
  writeZipFixture(badIosArtifactPath, [
    ["Payload/JsBradge.app/JsBradge", machoThin(0x01000007)],
  ]);
  return {
    ...validIos,
    artifact: {
      path: badIosArtifactPath,
      sha256: sha256File(badIosArtifactPath),
    },
  };
})());
assertRejected("iOS artifact must contain app executable Mach-O", (() => {
  const badIosArtifactPath = path.join(tmpRoot, "JsBradge-random-macho.ipa");
  writeZipFixture(badIosArtifactPath, [
    ["Payload/JsBradge.app/Assets/fake", machoThin(0x0100000c)],
  ]);
  return {
    ...validIos,
    artifact: {
      path: badIosArtifactPath,
      sha256: sha256File(badIosArtifactPath),
    },
  };
})());
assertRejected("macOS target architecture must be explicit", {
  ...validMacos,
  targetArchitecture: "",
});
assertRejected("macOS artifact must contain universal Mach-O", (() => {
  const badMacosArtifactPath = path.join(tmpRoot, "JsBradge-x64-only.zip");
  writeZipFixture(badMacosArtifactPath, [
    ["JsBradge.app/Contents/MacOS/JsBradge", machoThin(0x01000007)],
  ]);
  return {
    ...validMacos,
    artifact: {
      path: badMacosArtifactPath,
      sha256: sha256File(badMacosArtifactPath),
    },
  };
})());
assertRejected("macOS artifact must contain app executable Mach-O", (() => {
  const badMacosArtifactPath = path.join(tmpRoot, "JsBradge-random-macho.zip");
  writeZipFixture(badMacosArtifactPath, [
    ["JsBradge.app/Contents/Resources/fake", machoFat([0x01000007, 0x0100000c])],
  ]);
  return {
    ...validMacos,
    artifact: {
      path: badMacosArtifactPath,
      sha256: sha256File(badMacosArtifactPath),
    },
  };
})());
assertRejected("missing TS dispatch smoke must fail validation", {
  ...validIos,
  tsDispatchSmoke: {
    ok: false,
    event: "",
    observedTsHandler: "",
  },
});
assertRejected("wrong TS dispatch smoke handler must fail validation", {
  ...validIos,
  tsDispatchSmoke: {
    ok: true,
    event: "ui-click",
    observedTsHandler: "OtherController.onClick",
  },
});
assertRejected("native target evidence must use quickjs-ng embedded runtime", {
  ...validIos,
  startupDiagnostics: {
    ...validIos.startupDiagnostics,
    runtimeBackend: {
      engine: "node-dev",
      runtimeKind: "host-js",
    },
  },
});
assertRejected("native target evidence must declare native-typed-binding dispatcher", {
  ...validIos,
  startupDiagnostics: {
    ...validIos.startupDiagnostics,
    dispatcherBackend: "gd-reference",
  },
});
assertRejected("missing typed binding smoke must fail validation", (() => {
  const candidate = { ...validIos };
  delete candidate.typedBindingSmoke;
  return candidate;
})());
assertRejected("wrong typed binding smoke dispatcher must fail validation", {
  ...validIos,
  typedBindingSmoke: {
    ok: true,
    dispatcherContract: "gd-reference",
    objectStore: "ok",
    target: "BasketballController",
    result: "ok",
  },
});
const looseSummaryLine = "[jsbradge-startup-summary] backend=quickjs-ng kind=embedded-js";
const looseSummaryLogPath = path.join(logDir, "jsbradge-startup-loose-summary.log");
fs.writeFileSync(looseSummaryLogPath, `${looseSummaryLine}\n${tsSmokeLine}\n${typedBindingSmokeLine}\n`, "utf8");
assertRejected("startup summary must use runtimeBackend and runtimeKind keys", {
  ...validIos,
  logEvidence: {
    startupLogPath: looseSummaryLogPath,
    summaryLine: looseSummaryLine,
  },
  sourceAudit: sourceAudit({
    collector: "tools/native-target-platform-evidence/collect-evidence.cjs",
    artifactPath: iosArtifactPath,
    startupLogPath: looseSummaryLogPath,
  }),
});
assertRejected("artifact SHA256 is required", {
  ...validIos,
  artifact: {
    ...validIos.artifact,
    sha256: "",
  },
});
assertRejected("startup log evidence is required", {
  ...validIos,
  logEvidence: {
    startupLogPath: "",
    summaryLine: "",
  },
});
assertRejected("startup log file must exist", {
  ...validIos,
  logEvidence: {
    startupLogPath: path.join(tmpRoot, "logs", "missing.log"),
    summaryLine: startupSummaryLine,
  },
});
const mismatchedLogPath = path.join(logDir, "jsbradge-startup-mismatch.log");
fs.writeFileSync(mismatchedLogPath, "native target launch without expected summary\n", "utf8");
assertRejected("startup log must contain summary line", {
  ...validIos,
  logEvidence: {
    startupLogPath: mismatchedLogPath,
    summaryLine: startupSummaryLine,
  },
});
const missingSmokeLogPath = path.join(logDir, "jsbradge-startup-missing-smoke.log");
fs.writeFileSync(missingSmokeLogPath, `${startupSummaryLine}\n${typedBindingSmokeLine}\n`, "utf8");
assertRejected("startup log must contain basketball TS smoke", {
  ...validIos,
  logEvidence: {
    startupLogPath: missingSmokeLogPath,
    summaryLine: startupSummaryLine,
  },
});
const missingTypedBindingSmokeLogPath = path.join(logDir, "jsbradge-startup-missing-typed-binding-smoke.log");
fs.writeFileSync(missingTypedBindingSmokeLogPath, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");
assertRejected("startup log must contain native typed binding smoke", {
  ...validIos,
  logEvidence: {
    startupLogPath: missingTypedBindingSmokeLogPath,
    summaryLine: startupSummaryLine,
  },
  sourceAudit: sourceAudit({
    collector: "tools/native-target-platform-evidence/collect-evidence.cjs",
    artifactPath: iosArtifactPath,
    startupLogPath: missingTypedBindingSmokeLogPath,
  }),
});
assertRejected("source audit is required", (() => {
  const candidate = { ...validIos };
  delete candidate.sourceAudit;
  return candidate;
})());
assertRejected("source audit startup log hash must match", {
  ...validIos,
  sourceAudit: sourceAudit({
    collector: "tools/native-target-platform-evidence/collect-evidence.cjs",
    artifactPath: iosArtifactPath,
    startupLogPath,
    startupLogSha256: "0".repeat(64),
  }),
});
assertRejected("source audit commit must match current HEAD", {
  ...validIos,
  sourceAudit: sourceAudit({
    collector: "tools/native-target-platform-evidence/collect-evidence.cjs",
    artifactPath: iosArtifactPath,
    startupLogPath,
    sourceCommit: "0".repeat(40),
  }),
});
assertRejected("packaged executable evidence is required", (() => {
  const candidate = { ...validIos };
  delete candidate.packagedExecutable;
  return candidate;
})());
assertRejected("packaged executable hash must match", {
  ...validIos,
  packagedExecutable: {
    ...validIos.packagedExecutable,
    sha256: "0".repeat(64),
  },
});

const templateResult = runValidator(["--template-check"]);
assert.equal(templateResult.status, 0, templateResult.stderr || templateResult.stdout);
const templateReport = readJsonFrom(testReportJsonPath);
assert.equal(templateReport.finalNativeTargetEvidenceClosed, false, "template check cannot close final target evidence.");
assert.equal(templateReport.platforms.ios.closed, false);
assert.equal(templateReport.platforms.macos.closed, false);

console.log("原生目标平台证据回归门禁通过。");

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
    packagedExecutable: packagedExecutable(options.platform, options.artifactPath),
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
      ...options.device,
    },
    targetLaunch: targetLaunch(options.platform),
    sourceAudit: sourceAudit({
      collector: "tools/native-target-platform-evidence/collect-evidence.cjs",
      artifactPath: options.artifactPath,
      startupLogPath: options.startupLogPath,
    }),
  };
}

function targetLaunch(platform) {
  return {
    command: process.execPath,
    args: [`--jsbradge-${platform}-target-fixture`],
    cwd: tmpRoot,
    timeoutMs: platform === "ios" ? 120000 : 60000,
  };
}

function packagedExecutable(platform, artifactPath) {
  const entryName = platform === "ios"
    ? "Payload/JsBradge.app/JsBradge"
    : "JsBradge.app/Contents/MacOS/JsBradge";
  const bytes = platform === "ios"
    ? machoThin(0x0100000c)
    : machoFat([0x01000007, 0x0100000c]);
  return {
    path: entryName,
    sha256: cryptoHash(bytes),
    sizeBytes: bytes.length,
    architectures: platform === "ios" ? ["arm64"] : ["x64", "arm64"],
  };
}

function cryptoHash(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function sourceAudit(options) {
  return {
    schemaVersion: 1,
    collectedBy: options.collector,
    collectedAt: "2026-06-09T00:00:00.000Z",
    collectorCommand: `node ${options.collector}`,
    artifactSha256: sha256File(options.artifactPath),
    startupLogSha256: options.startupLogSha256 || sha256File(options.startupLogPath),
    startupLogBytes: fs.statSync(options.startupLogPath).size,
    sourceCommit: options.sourceCommit || currentHead,
  };
}

function assertRejected(label, candidate) {
  const invalidPath = path.join(tmpRoot, `${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`);
  writeJson(invalidPath, candidate);
  const result = runValidator([invalidPath]);
  assert.notEqual(result.status, 0, label);
  assert.match(`${result.stdout}\n${result.stderr}`, /原生目标平台证据校验失败|证据包校验失败/, label);
}

function runValidator(args) {
  return childProcess.spawnSync(process.execPath, [validator, ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: testReportDir,
    },
  });
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readOptionalFile(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : null;
}

function restoreOptionalFile(filePath, content) {
  if (content === null) {
    fs.rmSync(filePath, { force: true });
    return;
  }
  fs.writeFileSync(filePath, content, "utf8");
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  const crypto = require("node:crypto");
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
    const compressedData = zlib.deflateRawSync(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(0, 10);
    header.writeUInt32LE(0, 14);
    header.writeUInt32LE(compressedData.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBuffer.length, 26);
    header.writeUInt16LE(0, 28);
    chunks.push(header, nameBuffer, compressedData);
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
