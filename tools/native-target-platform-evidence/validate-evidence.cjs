#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const {
  findExpectedTsDispatchSmokeLine,
  renderTsDispatchSmokeRequirement,
  validateTsDispatchSmoke,
} = require("../commercial-final-acceptance-report/ts-dispatch-smoke-contract.cjs");
const {
  findExpectedTypedBindingSmokeLine,
  renderTypedBindingSmokeRequirement,
  validateTypedBindingSmoke,
} = require("../commercial-final-acceptance-report/typed-binding-smoke-contract.cjs");
const { validateEvidenceSourceAudit } = require("../evidence-source-audit/source-audit.cjs");
const { validatePackagedExecutableEvidence } = require("../packaged-executable-evidence.cjs");

const root = path.resolve(__dirname, "..", "..");
const collectorPath = "tools/native-target-platform-evidence/collect-evidence.cjs";
const templatePath = path.join(root, "docs", "project", "native-target-platform-evidence-template.json");
const args = process.argv.slice(2);
const templateCheck = args.includes("--template-check");
const evidenceInputs = args.filter(arg => arg !== "--template-check");
const outputDir = resolveOutputDir();
const outputJsonPath = path.join(outputDir, "native-target-platform-evidence-report.json");
const outputMarkdownPath = path.join(outputDir, "native-target-platform-evidence-report.md");

main();

function main() {
  try {
    const template = readJson(templatePath);
    validateTemplate(template);

    const evidenceFiles = templateCheck ? [] : resolveEvidenceFiles(evidenceInputs);
    const platformReports = {
      ios: createPendingPlatform("ios", "尚无 iOS 真实目标设备证据包。"),
      macos: createPendingPlatform("macos", "尚无 macOS 真实目标机证据包。"),
    };

    for (const filePath of evidenceFiles) {
      const evidence = readJson(filePath);
      const platformReport = validateEvidence(evidence, filePath);
      platformReports[platformReport.platform] = platformReport;
    }

    const report = {
      schemaVersion: 1,
      generatedBy: "tools/native-target-platform-evidence/validate-evidence.cjs",
      templateSource: "docs/project/native-target-platform-evidence-template.json",
      evidenceInputs: evidenceFiles.map(filePath => path.relative(root, filePath).replace(/\\/g, "/")),
      templateCheckOnly: templateCheck,
      finalNativeTargetEvidenceClosed: platformReports.ios.closed && platformReports.macos.closed,
      platforms: platformReports,
    };

    writeReport(report);
    console.log(`已生成原生目标平台证据报告：${path.relative(root, outputJsonPath)}`);
    console.log(`已生成原生目标平台证据报告：${path.relative(root, outputMarkdownPath)}`);
  } catch (error) {
    const report = {
      schemaVersion: 1,
      generatedBy: "tools/native-target-platform-evidence/validate-evidence.cjs",
      finalNativeTargetEvidenceClosed: false,
      error: String(error && error.message ? error.message : error),
      platforms: {
        ios: createPendingPlatform("ios", "证据包校验失败。"),
        macos: createPendingPlatform("macos", "证据包校验失败。"),
      },
    };
    writeReport(report);
    console.error(`原生目标平台证据校验失败：${report.error}`);
    process.exit(1);
  }
}

function resolveOutputDir() {
  if (process.env.JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR) {
    return path.resolve(process.env.JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR);
  }
  const baseDir = path.join(root, ".generated-checks", "native-target-platform-evidence");
  return templateCheck ? path.join(baseDir, "template-check") : baseDir;
}

function resolveEvidenceFiles(inputs) {
  const explicitInputs = inputs.length > 0
    ? inputs
    : (process.env.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR ? [process.env.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR] : []);
  const files = [];

  for (const input of explicitInputs) {
    const resolved = path.resolve(root, input);
    if (!fs.existsSync(resolved)) {
      throw new Error(`证据路径不存在：${input}`);
    }
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(resolved).sort()) {
        if (isEvidenceJsonFile(entry)) {
          files.push(path.join(resolved, entry));
        }
      }
    } else {
      files.push(resolved);
    }
  }

  return files;
}

function isEvidenceJsonFile(entry) {
  if (!entry.endsWith(".json")) {
    return false;
  }
  if (entry.startsWith("_")) {
    return false;
  }
  return !new Set([
    "ios-target-diagnostics.json",
    "macos-target-diagnostics.json",
    "evidence-intake-manifest.json",
  ]).has(entry);
}

function validateTemplate(template) {
  assertEqual(template.schemaVersion, 1, "template.schemaVersion");
  assertEqual(template.templateOnly, true, "template.templateOnly");
  assertArrayEqual(template.platformsRequiredForFinalClosure, ["ios", "macos"], "template.platformsRequiredForFinalClosure");
  if (!template.requiredFields || !Array.isArray(template.requiredFields)) {
    throw new Error("模板必须声明 requiredFields。");
  }
  if (!template.requiredFields.includes("targetArchitecture")) {
    throw new Error("template.requiredFields 必须包含 targetArchitecture。");
  }
  for (const field of [
    "startupDiagnostics.dispatcherBackend",
    "typedBindingSmoke.dispatcherContract",
    "typedBindingSmoke.objectStore",
    "typedBindingSmoke.target",
    "typedBindingSmoke.result",
    "packagedExecutable.path",
    "packagedExecutable.sha256",
    "packagedExecutable.sizeBytes",
    "packagedExecutable.architectures",
    "sourceAudit.collectedBy",
    "sourceAudit.collectedAt",
    "sourceAudit.collectorCommand",
    "sourceAudit.artifactSha256",
    "sourceAudit.startupLogSha256",
    "sourceAudit.startupLogBytes",
    "sourceAudit.sourceCommit",
    "targetLaunch.command",
    "targetLaunch.args",
    "targetLaunch.cwd",
    "targetLaunch.timeoutMs",
  ]) {
    if (!template.requiredFields.includes(field)) {
      throw new Error(`template.requiredFields 必须包含 ${field}。`);
    }
  }
}

function validateEvidence(evidence, evidencePath) {
  assertEqual(evidence.schemaVersion, 1, "schemaVersion");
  if (evidence.templateOnly === true) {
    throw new Error("模板证据不能作为目标平台验收闭合证据。");
  }
  if (!["ios", "macos"].includes(evidence.platform)) {
    throw new Error(`不支持的平台证据：${evidence.platform}`);
  }

  const expected = expectedPlatformContract(evidence.platform);
  assertEqual(evidence.artifactKind, expected.artifactKind, `${evidence.platform}.artifactKind`);
  assertEqual(evidence.exportCommand, expected.exportCommand, `${evidence.platform}.exportCommand`);
  assertRequiredString(evidence.targetArchitecture, `${evidence.platform}.targetArchitecture`);
  assertEqual(evidence.targetArchitecture, expected.targetArchitecture, `${evidence.platform}.targetArchitecture`);
  assertRequiredString(evidence.artifact && evidence.artifact.path, `${evidence.platform}.artifact.path`);
  assertRequiredString(evidence.artifact && evidence.artifact.sha256, `${evidence.platform}.artifact.sha256`);
  assertSha256(evidence.artifact.sha256, `${evidence.platform}.artifact.sha256`);
  validateArtifactHash(evidence.artifact, evidencePath, expected.artifactExtension, evidence.platform);
  validatePackagedMachOArchitecture(evidence.platform, evidence.artifact, evidencePath);
  const packagedExecutable = validatePackagedExecutableEvidence({
    platform: evidence.platform,
    artifactPath: resolveEvidencePath(evidence.artifact.path, evidencePath),
    packagedExecutable: evidence.packagedExecutable,
  });

  assertEqual(
    evidence.startupDiagnostics && evidence.startupDiagnostics.launchMode,
    "target-launch",
    `${evidence.platform}.startupDiagnostics.launchMode`,
  );
  assertEqual(
    evidence.startupDiagnostics && evidence.startupDiagnostics.runtimeBackend && evidence.startupDiagnostics.runtimeBackend.engine,
    "quickjs-ng",
    `${evidence.platform}.startupDiagnostics.runtimeBackend.engine`,
  );
  assertEqual(
    evidence.startupDiagnostics && evidence.startupDiagnostics.runtimeBackend && evidence.startupDiagnostics.runtimeBackend.runtimeKind,
    "embedded-js",
    `${evidence.platform}.startupDiagnostics.runtimeBackend.runtimeKind`,
  );
  assertEqual(
    evidence.startupDiagnostics && evidence.startupDiagnostics.dispatcherBackend,
    "native-typed-binding",
    `${evidence.platform}.startupDiagnostics.dispatcherBackend`,
  );

  validateTsDispatchSmoke(evidence.tsDispatchSmoke, evidence.platform);
  const typedBindingSmoke = validateTypedBindingSmoke(evidence.typedBindingSmoke, evidence.platform);
  const targetLaunch = validateTargetLaunch(evidence.platform, evidence.targetLaunch);

  assertRequiredString(evidence.logEvidence && evidence.logEvidence.startupLogPath, `${evidence.platform}.logEvidence.startupLogPath`);
  assertRequiredString(evidence.logEvidence && evidence.logEvidence.summaryLine, `${evidence.platform}.logEvidence.summaryLine`);
  if (
    !/runtimeBackend=quickjs-ng/.test(evidence.logEvidence.summaryLine) ||
    !/runtimeKind=embedded-js/.test(evidence.logEvidence.summaryLine) ||
    !/dispatcherBackend=native-typed-binding/.test(evidence.logEvidence.summaryLine)
  ) {
    throw new Error(`${evidence.platform}.logEvidence.summaryLine 必须包含 runtimeBackend=quickjs-ng、runtimeKind=embedded-js 和 dispatcherBackend=native-typed-binding。`);
  }
  validateStartupLog(evidence.logEvidence, evidencePath, evidence.platform);

  validateManualDevice(evidence.platform, evidence.manualDevice);
  const sourceAudit = validateEvidenceSourceAudit(evidence, evidencePath, {
    rootDir: root,
    expectedCollector: collectorPath,
  });

  return {
    platform: evidence.platform,
    closed: true,
    evidencePath: path.relative(root, evidencePath).replace(/\\/g, "/"),
    artifact: {
      kind: evidence.artifactKind,
      path: evidence.artifact.path,
      sha256: evidence.artifact.sha256,
    },
    packagedExecutable,
    targetArchitecture: evidence.targetArchitecture,
    startupDiagnostics: evidence.startupDiagnostics,
    tsDispatchSmoke: evidence.tsDispatchSmoke,
    typedBindingSmoke,
    logEvidence: evidence.logEvidence,
    manualDevice: evidence.manualDevice,
    targetLaunch,
    sourceAudit,
  };
}

function expectedPlatformContract(platform) {
  if (platform === "ios") {
    return {
      artifactKind: "ipa",
      exportCommand: "npm run test:godot-ios-embedded-export",
      targetArchitecture: "arm64",
      artifactExtension: ".ipa",
      manualDeviceKind: "physical-device",
    };
  }
  return {
    artifactKind: "zip",
    exportCommand: "npm run test:godot-macos-embedded-export",
    targetArchitecture: "universal",
    artifactExtension: ".zip",
    manualDeviceKind: "target-machine",
  };
}

function validateArtifactHash(artifact, evidencePath, artifactExtension, platform) {
  const artifactPath = resolveEvidencePath(artifact.path, evidencePath);
  if (!fs.existsSync(artifactPath)) {
    throw new Error(`artifact.path 指向的文件不存在：${artifact.path}`);
  }
  if (path.extname(artifactPath).toLowerCase() !== artifactExtension) {
    throw new Error(`${platform}.artifact.path 必须指向 ${artifactExtension} 产物。`);
  }
  const actualSha256 = crypto.createHash("sha256").update(fs.readFileSync(artifactPath)).digest("hex");
  if (actualSha256 !== artifact.sha256) {
    throw new Error(`artifact.sha256 不匹配：期望 ${artifact.sha256}，实际 ${actualSha256}`);
  }
}

function resolveEvidencePath(value, evidencePath) {
  return path.isAbsolute(value) ? value : path.resolve(path.dirname(evidencePath), value);
}

function validatePackagedMachOArchitecture(platform, artifact, evidencePath) {
  const artifactPath = resolveEvidencePath(artifact.path, evidencePath);
  const architectures = scanZipAppExecutableMachOArchitectures(artifactPath, platform);

  if (platform === "ios" && !architectures.has("arm64")) {
    throw new Error("ios.artifact 必须包含 arm64 Mach-O 可执行文件。");
  }

  if (platform === "macos" && (!architectures.has("x64") || !architectures.has("arm64"))) {
    throw new Error("macos.artifact 必须包含 universal x64 + arm64 Mach-O 可执行文件。");
  }
}

function scanZipAppExecutableMachOArchitectures(filePath, platform) {
  const buffer = fs.readFileSync(filePath);
  const architectures = new Set();
  let offset = 0;

  while (offset + 30 <= buffer.length) {
    const signature = buffer.readUInt32LE(offset);
    if (signature !== 0x04034b50) {
      break;
    }

    const compressionMethod = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const fileNameLength = buffer.readUInt16LE(offset + 26);
    const extraFieldLength = buffer.readUInt16LE(offset + 28);
    const entryName = buffer.toString("utf8", offset + 30, offset + 30 + fileNameLength).replace(/\\/g, "/");
    const dataOffset = offset + 30 + fileNameLength + extraFieldLength;
    const nextOffset = dataOffset + compressedSize;

    if (nextOffset > buffer.length) {
      break;
    }

    const entryData = isAppExecutableZipEntry(platform, entryName)
      ? readZipEntryData(buffer.subarray(dataOffset, nextOffset), compressionMethod)
      : null;
    if (entryData) {
      const entryArchitectures = readMachOArchitectures(entryData);
      for (const architecture of entryArchitectures) {
        architectures.add(architecture);
      }
    }

    offset = nextOffset;
  }

  return architectures;
}

function isAppExecutableZipEntry(platform, entryName) {
  if (platform === "ios") {
    return /^Payload\/[^/]+\.app\/[^/.][^/]*$/.test(entryName);
  }
  return /^[^/]+\.app\/Contents\/MacOS\/[^/.][^/]*$/.test(entryName);
}

function readZipEntryData(data, compressionMethod) {
  if (compressionMethod === 0) {
    return data;
  }
  if (compressionMethod === 8) {
    try {
      return zlib.inflateRawSync(data);
    } catch {
      return null;
    }
  }
  return null;
}

function readMachOArchitectures(buffer) {
  if (buffer.length < 8) {
    return [];
  }

  const thinMagic = buffer.readUInt32LE(0);
  if (thinMagic === 0xfeedfacf || thinMagic === 0xfeedface) {
    const architecture = cpuTypeToArchitecture(buffer.readUInt32LE(4));
    return architecture ? [architecture] : [];
  }

  const fatMagic = buffer.readUInt32BE(0);
  if (fatMagic === 0xcafebabe || fatMagic === 0xcafebabf) {
    const count = buffer.readUInt32BE(4);
    const architectures = [];
    for (let index = 0; index < count; index += 1) {
      const archOffset = 8 + index * 20;
      if (archOffset + 20 > buffer.length) {
        break;
      }
      const architecture = cpuTypeToArchitecture(buffer.readUInt32BE(archOffset));
      if (architecture) {
        architectures.push(architecture);
      }
    }
    return architectures;
  }

  return [];
}

function cpuTypeToArchitecture(cpuType) {
  if (cpuType === 0x0100000c) {
    return "arm64";
  }
  if (cpuType === 0x01000007) {
    return "x64";
  }
  return "";
}

function validateStartupLog(logEvidence, evidencePath, platform) {
  const logPath = path.isAbsolute(logEvidence.startupLogPath)
    ? logEvidence.startupLogPath
    : path.resolve(path.dirname(evidencePath), logEvidence.startupLogPath);
  if (!fs.existsSync(logPath)) {
    throw new Error(`${platform}.logEvidence.startupLogPath 指向的日志文件不存在：${logEvidence.startupLogPath}`);
  }
  const logText = fs.readFileSync(logPath, "utf8");
  if (!logText.includes(logEvidence.summaryLine)) {
    throw new Error(`${platform}.logEvidence.summaryLine 必须出现在 startupLogPath 指向的日志文件中。`);
  }
  if (!findExpectedTsDispatchSmokeLine(logText)) {
    throw new Error(`${platform}.logEvidence.startupLogPath 必须包含符合合同的 TS dispatch smoke：${renderTsDispatchSmokeRequirement()}`);
  }
  if (!findExpectedTypedBindingSmokeLine(logText)) {
    throw new Error(`${platform}.logEvidence.startupLogPath 必须包含符合合同的 typed binding smoke：${renderTypedBindingSmokeRequirement()}`);
  }
}

function validateManualDevice(platform, manualDevice) {
  if (!manualDevice || typeof manualDevice !== "object") {
    throw new Error(`${platform}.manualDevice 必须存在。`);
  }
  assertRequiredString(manualDevice.deviceKind, `${platform}.manualDevice.deviceKind`);
  assertRequiredString(manualDevice.model, `${platform}.manualDevice.model`);
  assertRequiredString(manualDevice.osVersion, `${platform}.manualDevice.osVersion`);
  assertRequiredString(manualDevice.runner, `${platform}.manualDevice.runner`);
  const expected = expectedPlatformContract(platform);
  assertEqual(manualDevice.deviceKind, expected.manualDeviceKind, `${platform}.manualDevice.deviceKind`);

  const rejectedKinds = ["headless", "static-only"];
  if (platform === "ios") {
    rejectedKinds.push("simulator-only");
  }
  if (rejectedKinds.includes(manualDevice.deviceKind)) {
    throw new Error(`${platform}.manualDevice.deviceKind=${manualDevice.deviceKind} 不能作为商业目标机验收。`);
  }
}

function validateTargetLaunch(platform, targetLaunch) {
  if (!targetLaunch || typeof targetLaunch !== "object") {
    throw new Error(`${platform}.targetLaunch 必须存在。`);
  }
  assertRequiredString(targetLaunch.command, `${platform}.targetLaunch.command`);
  if (!Array.isArray(targetLaunch.args)) {
    throw new Error(`${platform}.targetLaunch.args 必须是数组。`);
  }
  for (const [index, arg] of targetLaunch.args.entries()) {
    assertRequiredString(arg, `${platform}.targetLaunch.args[${index}]`);
  }
  assertRequiredString(targetLaunch.cwd, `${platform}.targetLaunch.cwd`);
  if (!Number.isInteger(targetLaunch.timeoutMs) || targetLaunch.timeoutMs <= 0) {
    throw new Error(`${platform}.targetLaunch.timeoutMs 必须是正整数。`);
  }
  if (platform === "macos") {
    const launchText = [targetLaunch.command, targetLaunch.cwd, ...targetLaunch.args].join(" ");
    if (/macos-inspect/i.test(launchText)) {
      throw new Error("macos.targetLaunch 不能依赖默认 macos-inspect 路径冒充目标启动证据。");
    }
  }
  return {
    command: targetLaunch.command,
    args: targetLaunch.args,
    cwd: targetLaunch.cwd,
    timeoutMs: targetLaunch.timeoutMs,
  };
}

function createPendingPlatform(platform, reason) {
  return {
    platform,
    closed: false,
    reason,
  };
}

function writeReport(report) {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputJsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(outputMarkdownPath, renderMarkdown(report), "utf8");
}

function renderMarkdown(report) {
  return [
    "# 原生目标平台证据包校验报告",
    "",
    "> 该报告由 `tools/native-target-platform-evidence/validate-evidence.cjs` 生成，用于区分真实 iOS/macOS 目标机验收与模板、静态导出或 headless 检查。",
    "",
    `- 最终原生目标证据闭合：${report.finalNativeTargetEvidenceClosed ? "是" : "否"}`,
    `- 模板检查模式：${report.templateCheckOnly ? "是" : "否"}`,
    report.error ? `- 错误：${report.error}` : "",
    "",
    "| 平台 | 闭合 | artifact | targetArchitecture | runtime | TS dispatch | typed binding | 设备/runner |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    renderPlatformRow("iOS", report.platforms.ios),
    renderPlatformRow("macOS", report.platforms.macos),
    "",
  ].filter(Boolean).join("\n");
}

function renderPlatformRow(label, platform) {
  if (!platform || !platform.closed) {
    return `| ${label} | 否 | - | - | - | - | - | ${platform ? platform.reason : "缺少报告"} |`;
  }
  return [
    `| ${label}`,
    "是",
    `${platform.artifact.kind} ${platform.artifact.sha256}`,
    `targetArchitecture=${platform.targetArchitecture}`,
    `${platform.startupDiagnostics.runtimeBackend.engine}/${platform.startupDiagnostics.runtimeBackend.runtimeKind}/${platform.startupDiagnostics.dispatcherBackend}`,
    platform.tsDispatchSmoke.ok ? platform.tsDispatchSmoke.observedTsHandler : "失败",
    platform.typedBindingSmoke && platform.typedBindingSmoke.ok ? `${platform.typedBindingSmoke.target}/${platform.typedBindingSmoke.dispatcherContract}` : "失败",
    `${platform.manualDevice.model} ${platform.manualDevice.osVersion}`,
    "|",
  ].join(" | ");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label} 应为 ${JSON.stringify(expected)}，实际为 ${JSON.stringify(actual)}`);
  }
}

function assertArrayEqual(actual, expected, label) {
  if (!Array.isArray(actual) || actual.length !== expected.length || actual.some((item, index) => item !== expected[index])) {
    throw new Error(`${label} 应为 ${JSON.stringify(expected)}，实际为 ${JSON.stringify(actual)}`);
  }
}

function assertRequiredString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} 必须是非空字符串。`);
  }
}

function assertSha256(value, label) {
  if (!/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(`${label} 必须是 64 位 SHA256。`);
  }
}
