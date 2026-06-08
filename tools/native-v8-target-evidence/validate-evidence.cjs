#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const templatePath = path.join(root, "docs", "project", "native-v8-target-evidence-template.json");
const outputDir = path.join(root, ".generated-checks", "native-v8-target-evidence");
const outputJsonPath = path.join(outputDir, "native-v8-target-evidence-report.json");
const outputMarkdownPath = path.join(outputDir, "native-v8-target-evidence-report.md");
const args = process.argv.slice(2);
const templateCheck = args.includes("--template-check");
const evidenceInputs = args.filter(arg => arg !== "--template-check");
const EXPECTED_TS_SMOKE_EVENT = "basketball-shoot";
const EXPECTED_TS_SMOKE_HANDLER = "BasketballController.onPointerPressed";

main();

function main() {
  try {
    const template = readJson(templatePath);
    validateTemplate(template);

    const evidenceFiles = templateCheck ? [] : resolveEvidenceFiles(evidenceInputs);
    const platformReports = {
      windows: createPendingPlatform("windows", "尚无 Windows V8 目标运行证据包。"),
      android: createPendingPlatform("android", "尚无 Android V8 目标运行证据包。"),
    };

    for (const filePath of evidenceFiles) {
      const evidence = readJson(filePath);
      const platformReport = validateEvidence(evidence, filePath);
      platformReports[platformReport.platform] = platformReport;
    }

    const report = {
      schemaVersion: 1,
      generatedBy: "tools/native-v8-target-evidence/validate-evidence.cjs",
      templateSource: "docs/project/native-v8-target-evidence-template.json",
      evidenceInputs: evidenceFiles.map(filePath => path.relative(root, filePath).replace(/\\/g, "/")),
      templateCheckOnly: templateCheck,
      finalV8TargetEvidenceClosed: platformReports.windows.closed && platformReports.android.closed,
      platforms: platformReports,
    };

    writeReport(report);
    console.log(`Native V8 target evidence report generated: ${path.relative(root, outputJsonPath)}`);
    console.log(`Native V8 target evidence report generated: ${path.relative(root, outputMarkdownPath)}`);
  } catch (error) {
    const report = {
      schemaVersion: 1,
      generatedBy: "tools/native-v8-target-evidence/validate-evidence.cjs",
      finalV8TargetEvidenceClosed: false,
      error: String(error && error.message ? error.message : error),
      platforms: {
        windows: createPendingPlatform("windows", "V8 证据包校验失败。"),
        android: createPendingPlatform("android", "V8 证据包校验失败。"),
      },
    };
    writeReport(report);
    console.error(`Native V8 target evidence validation failed: ${report.error}`);
    process.exit(1);
  }
}

function resolveEvidenceFiles(inputs) {
  const explicitInputs = inputs.length > 0
    ? inputs
    : (process.env.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR ? [process.env.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR] : []);
  const files = [];

  for (const input of explicitInputs) {
    const resolved = path.resolve(root, input);
    if (!fs.existsSync(resolved)) {
      throw new Error(`证据路径不存在：${input}`);
    }
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(resolved).sort()) {
        if (entry.endsWith(".json")) {
          files.push(path.join(resolved, entry));
        }
      }
    } else {
      files.push(resolved);
    }
  }

  return files;
}

function validateTemplate(template) {
  assertEqual(template.schemaVersion, 1, "template.schemaVersion");
  assertEqual(template.templateOnly, true, "template.templateOnly");
  assertArrayEqual(template.platformsRequiredForV8Closure, ["windows", "android"], "template.platformsRequiredForV8Closure");
  if (!Array.isArray(template.requiredFields) || !template.requiredFields.includes("v8Sdk.includeDir")) {
    throw new Error("模板必须声明 V8 requiredFields。");
  }
  if (!template.requiredFields.includes("v8Sdk.targetArchitecture")) {
    throw new Error("template must declare v8Sdk.targetArchitecture.");
  }
}

function validateEvidence(evidence, evidencePath) {
  assertEqual(evidence.schemaVersion, 1, "schemaVersion");
  if (evidence.templateOnly === true) {
    throw new Error("模板证据不能作为 V8 目标运行闭合证据。");
  }
  if (!["windows", "android"].includes(evidence.platform)) {
    throw new Error(`不支持的 V8 目标平台证据：${evidence.platform}`);
  }

  const expected = expectedPlatformContract(evidence.platform);
  assertEqual(evidence.artifactKind, expected.artifactKind, `${evidence.platform}.artifactKind`);
  assertRequiredString(evidence.buildCommand, `${evidence.platform}.buildCommand`);
  if (!/v8_include_dir|JSBRADGE_V8_INCLUDE_DIR/.test(evidence.buildCommand)) {
    throw new Error(`${evidence.platform}.buildCommand 必须包含 V8 include 配置。`);
  }
  if (!/v8_lib_dir|v8_libs|JSBRADGE_V8_LIB_DIR|JSBRADGE_V8_LIBS/.test(evidence.buildCommand)) {
    throw new Error(`${evidence.platform}.buildCommand 必须包含 V8 lib 配置。`);
  }

  validateV8Sdk(evidence.v8Sdk, evidencePath, evidence.platform);

  assertRequiredString(evidence.artifact && evidence.artifact.path, `${evidence.platform}.artifact.path`);
  assertRequiredString(evidence.artifact && evidence.artifact.sha256, `${evidence.platform}.artifact.sha256`);
  assertSha256(evidence.artifact.sha256, `${evidence.platform}.artifact.sha256`);
  validateArtifactHash(evidence.artifact, evidencePath);
  validateArtifactArchitecture(evidence.platform, evidence.artifact, evidencePath);

  assertEqual(evidence.startupDiagnostics && evidence.startupDiagnostics.launchMode, "target-launch", `${evidence.platform}.startupDiagnostics.launchMode`);
  assertEqual(
    evidence.startupDiagnostics && evidence.startupDiagnostics.runtimeBackend && evidence.startupDiagnostics.runtimeBackend.engine,
    "v8",
    `${evidence.platform}.startupDiagnostics.runtimeBackend.engine`,
  );
  assertEqual(
    evidence.startupDiagnostics && evidence.startupDiagnostics.runtimeBackend && evidence.startupDiagnostics.runtimeBackend.runtimeKind,
    "embedded-js",
    `${evidence.platform}.startupDiagnostics.runtimeBackend.runtimeKind`,
  );

  validateTsDispatchSmoke(evidence.tsDispatchSmoke, evidence.platform);

  assertRequiredString(evidence.logEvidence && evidence.logEvidence.startupLogPath, `${evidence.platform}.logEvidence.startupLogPath`);
  assertRequiredString(evidence.logEvidence && evidence.logEvidence.summaryLine, `${evidence.platform}.logEvidence.summaryLine`);
  if (!/runtimeBackend=v8/.test(evidence.logEvidence.summaryLine) || !/runtimeKind=embedded-js/.test(evidence.logEvidence.summaryLine)) {
    throw new Error(`${evidence.platform}.logEvidence.summaryLine 必须包含 runtimeBackend=v8 和 runtimeKind=embedded-js。`);
  }
  validateStartupLog(evidence.logEvidence, evidencePath, evidence.platform);

  return {
    platform: evidence.platform,
    closed: true,
    evidencePath: path.relative(root, evidencePath).replace(/\\/g, "/"),
    artifact: {
      kind: evidence.artifactKind,
      path: evidence.artifact.path,
      sha256: evidence.artifact.sha256,
    },
    buildCommand: evidence.buildCommand,
    v8Sdk: {
      includeDir: evidence.v8Sdk.includeDir,
      libDir: evidence.v8Sdk.libDir,
      libs: evidence.v8Sdk.libs,
      targetArchitecture: evidence.v8Sdk.targetArchitecture,
    },
    startupDiagnostics: evidence.startupDiagnostics,
    tsDispatchSmoke: evidence.tsDispatchSmoke,
    logEvidence: evidence.logEvidence,
  };
}

function expectedPlatformContract(platform) {
  return platform === "windows"
    ? { artifactKind: "gdextension-dynamic-library", targetArchitecture: "x64" }
    : { artifactKind: "gdextension-shared-object", targetArchitecture: "arm64-v8a" };
}

function validateV8Sdk(v8Sdk, evidencePath, platform) {
  if (!v8Sdk || typeof v8Sdk !== "object") {
    throw new Error(`${platform}.v8Sdk 必须存在。`);
  }
  assertRequiredString(v8Sdk.includeDir, `${platform}.v8Sdk.includeDir`);
  assertRequiredString(v8Sdk.libDir, `${platform}.v8Sdk.libDir`);
  assertRequiredString(v8Sdk.targetArchitecture, `${platform}.v8Sdk.targetArchitecture`);
  assertEqual(v8Sdk.targetArchitecture, expectedPlatformContract(platform).targetArchitecture, `${platform}.v8Sdk.targetArchitecture`);
  if (!Array.isArray(v8Sdk.libs) || v8Sdk.libs.length === 0) {
    throw new Error(`${platform}.v8Sdk.libs 必须是非空数组。`);
  }
  const includeDir = resolveEvidencePath(v8Sdk.includeDir, evidencePath);
  const libDir = resolveEvidencePath(v8Sdk.libDir, evidencePath);
  validateV8SdkTargetArchitecture(platform, libDir);
  if (!fs.existsSync(includeDir) || !fs.statSync(includeDir).isDirectory()) {
    throw new Error(`${platform}.v8Sdk.includeDir 指向的目录不存在：${v8Sdk.includeDir}`);
  }
  if (!fs.existsSync(libDir) || !fs.statSync(libDir).isDirectory()) {
    throw new Error(`${platform}.v8Sdk.libDir 指向的目录不存在：${v8Sdk.libDir}`);
  }
  for (const header of ["v8.h", "libplatform.h"]) {
    if (!fs.existsSync(path.join(includeDir, header))) {
      throw new Error(`${platform}.v8Sdk.includeDir 缺少 ${header}。`);
    }
  }
  const libEntries = fs.readdirSync(libDir).map(entry => entry.toLowerCase());
  validateV8LibraryNames(platform, libEntries);
  validateV8SdkLibraryArchitecture(platform, libDir);
  for (const lib of v8Sdk.libs) {
    const normalized = String(lib).toLowerCase();
    const found = libEntries.some(entry =>
      entry === normalized ||
      entry === `${normalized}.lib` ||
      entry === `lib${normalized}.a` ||
      entry === `lib${normalized}.so` ||
      entry === `${normalized}.a` ||
      entry === `${normalized}.so`,
    );
    if (!found) {
      throw new Error(`${platform}.v8Sdk.libs 声明的库不存在：${lib}`);
    }
  }
}

function validateV8SdkTargetArchitecture(platform, libDir) {
  const normalized = normalizePathForMatch(libDir);
  if (platform === "windows") {
    if (/(^|\/)(win32|x86)(\/|$)/i.test(normalized)) {
      throw new Error("windows.v8Sdk.libDir must not point to win32/x86 V8 SDK.");
    }
    if (!/(^|\/)(win64|x64)(\/|$)|(^|\/)windows\/x64(\/|$)/i.test(normalized)) {
      throw new Error("windows.v8Sdk.libDir must point to Windows x64 V8 SDK.");
    }
    return;
  }

  if (!/(^|\/)android(\/|$)/i.test(normalized) || !/(^|\/)(arm64-v8a|arm64|aarch64)(\/|$)/i.test(normalized)) {
    throw new Error("android.v8Sdk.libDir must point to Android arm64-v8a V8 SDK.");
  }
}

function validateV8LibraryNames(platform, libEntries) {
  const hasPlatformLibrary = platform === "windows"
    ? libEntries.some(entry => /^((lib)?v8(_monolith)?|v8\.dll)\.lib$/i.test(entry))
    : libEntries.some(entry => /^libv8(_monolith)?\.a$/i.test(entry));
  if (!hasPlatformLibrary) {
    throw new Error(`${platform}.v8Sdk.libDir is missing a target-platform V8 library.`);
  }
}

function validateV8SdkLibraryArchitecture(platform, libDir) {
  if (platform === "windows") {
    const library = fs.readdirSync(libDir)
      .find(entry => /^((lib)?v8(_monolith)?|v8\.dll)\.lib$/i.test(entry) || /^v8\.dll$/i.test(entry));
    const architecture = library
      ? readWindowsV8LibraryArchitecture(path.join(libDir, library))
      : { architecture: "unknown", machine: "unknown" };
    if (architecture.architecture !== "x64") {
      throw new Error(`windows.v8Sdk.libDir library architecture expected x64, got ${architecture.architecture} (${architecture.machine}).`);
    }
    return;
  }

  const library = fs.readdirSync(libDir)
    .find(entry => /^libv8(_monolith)?\.a$/i.test(entry));
  const architecture = library
    ? readArElfArchitecture(path.join(libDir, library))
    : { architecture: "unknown", machine: "unknown" };
  if (architecture.architecture !== "arm64") {
    throw new Error(`android.v8Sdk.libDir library architecture expected arm64, got ${architecture.architecture} (${architecture.machine}).`);
  }
}

function normalizePathForMatch(value) {
  return String(value).replace(/\\/g, "/");
}

function validateArtifactHash(artifact, evidencePath) {
  const artifactPath = resolveEvidencePath(artifact.path, evidencePath);
  if (!fs.existsSync(artifactPath)) {
    throw new Error(`artifact.path 指向的文件不存在：${artifact.path}`);
  }
  const actualSha256 = crypto.createHash("sha256").update(fs.readFileSync(artifactPath)).digest("hex");
  if (actualSha256 !== artifact.sha256) {
    throw new Error(`artifact.sha256 不匹配：expected ${artifact.sha256}, actual ${actualSha256}`);
  }
}

function validateArtifactArchitecture(platform, artifact, evidencePath) {
  const artifactPath = resolveEvidencePath(artifact.path, evidencePath);
  const actual = platform === "windows" ? readPeArchitecture(artifactPath) : readElfArchitecture(artifactPath);
  const expected = platform === "windows" ? "x64" : "arm64";
  if (actual.architecture !== expected) {
    throw new Error(`${platform}.artifact.path architecture expected ${expected}, got ${actual.architecture} (${actual.machine}).`);
  }
}

function readPeArchitecture(file) {
  try {
    return readPeArchitectureFromBuffer(fs.readFileSync(file));
  } catch {
    return { architecture: "unknown", machine: "unknown" };
  }
}

function readWindowsV8LibraryArchitecture(file) {
  if (/\.dll$/i.test(file)) {
    return readPeArchitecture(file);
  }
  return readCoffArchiveArchitecture(file);
}

function readPeArchitectureFromBuffer(buffer) {
  if (buffer.length < 0x46 || buffer.toString("ascii", 0, 2) !== "MZ") {
    return { architecture: "unknown", machine: "unknown" };
  }
  const peOffset = buffer.readUInt32LE(0x3c);
  if (peOffset < 0 || peOffset + 6 > buffer.length || buffer.toString("ascii", peOffset, peOffset + 4) !== "PE\0\0") {
    return { architecture: "unknown", machine: "unknown" };
  }
  return machineToArchitecture(buffer.readUInt16LE(peOffset + 4));
}

function readCoffArchiveArchitecture(file) {
  try {
    const buffer = fs.readFileSync(file);
    if (buffer.length < 8 || buffer.toString("ascii", 0, 8) !== "!<arch>\n") {
      return { architecture: "unknown", machine: "unknown" };
    }
    let offset = 8;
    while (offset + 60 <= buffer.length) {
      const sizeText = buffer.toString("ascii", offset + 48, offset + 58).trim();
      const size = Number.parseInt(sizeText, 10);
      const dataOffset = offset + 60;
      if (!Number.isFinite(size) || size < 0 || dataOffset + size > buffer.length) {
        return { architecture: "unknown", machine: "unknown" };
      }
      const architecture = readCoffArchitectureFromBuffer(buffer.subarray(dataOffset, dataOffset + size));
      if (architecture.architecture !== "unknown") {
        return architecture;
      }
      offset = dataOffset + size + (size % 2);
    }
    return { architecture: "unknown", machine: "unknown" };
  } catch {
    return { architecture: "unknown", machine: "unknown" };
  }
}

function readCoffArchitectureFromBuffer(buffer) {
  if (buffer.length >= 8 && buffer.readUInt16LE(0) === 0 && buffer.readUInt16LE(2) === 0xffff) {
    return machineToArchitecture(buffer.readUInt16LE(6));
  }
  if (buffer.length >= 20) {
    const numberOfSections = buffer.readUInt16LE(2);
    if (numberOfSections > 0 && numberOfSections < 512) {
      return machineToArchitecture(buffer.readUInt16LE(0));
    }
  }
  return { architecture: "unknown", machine: "unknown" };
}

function machineToArchitecture(machine) {
  return {
    architecture: machine === 0x8664 ? "x64" : machine === 0x14c ? "x86" : machine === 0xaa64 ? "arm64" : "unknown",
    machine: `0x${machine.toString(16)}`,
  };
}

function readElfArchitecture(file) {
  try {
    return readElfArchitectureFromBuffer(fs.readFileSync(file));
  } catch {
    return { architecture: "unknown", machine: "unknown" };
  }
}

function readArElfArchitecture(file) {
  try {
    const buffer = fs.readFileSync(file);
    if (buffer.length < 8 || buffer.toString("ascii", 0, 8) !== "!<arch>\n") {
      return { architecture: "unknown", machine: "unknown" };
    }
    let offset = 8;
    while (offset + 60 <= buffer.length) {
      const sizeText = buffer.toString("ascii", offset + 48, offset + 58).trim();
      const size = Number.parseInt(sizeText, 10);
      const dataOffset = offset + 60;
      if (!Number.isFinite(size) || size < 0 || dataOffset + size > buffer.length) {
        return { architecture: "unknown", machine: "unknown" };
      }
      const architecture = readElfArchitectureFromBuffer(buffer.subarray(dataOffset, dataOffset + size));
      if (architecture.architecture !== "unknown") {
        return architecture;
      }
      offset = dataOffset + size + (size % 2);
    }
    return { architecture: "unknown", machine: "unknown" };
  } catch {
    return { architecture: "unknown", machine: "unknown" };
  }
}

function readElfArchitectureFromBuffer(buffer) {
  if (buffer.length < 20 ||
    buffer.readUInt8(0) !== 0x7f ||
    buffer.toString("ascii", 1, 4) !== "ELF") {
    return { architecture: "unknown", machine: "unknown" };
  }
  const littleEndian = buffer.readUInt8(5) !== 2;
  const machine = littleEndian ? buffer.readUInt16LE(18) : buffer.readUInt16BE(18);
  return {
    architecture: machine === 0xb7 ? "arm64" : machine === 0x28 ? "arm" : machine === 0x03 ? "x86" : machine === 0x3e ? "x64" : "unknown",
    machine: `0x${machine.toString(16)}`,
  };
}

function validateStartupLog(logEvidence, evidencePath, platform) {
  const logPath = resolveEvidencePath(logEvidence.startupLogPath, evidencePath);
  if (!fs.existsSync(logPath)) {
    throw new Error(`${platform}.logEvidence.startupLogPath 指向的日志文件不存在：${logEvidence.startupLogPath}`);
  }
  const logText = fs.readFileSync(logPath, "utf8");
  if (!logText.includes(logEvidence.summaryLine)) {
    throw new Error(`${platform}.logEvidence.summaryLine 必须出现在 startupLogPath 指向的日志文件中。`);
  }
  if (!findExpectedTsDispatchSmokeLine(logText)) {
    throw new Error(`${platform}.logEvidence.startupLogPath 必须包含 ${EXPECTED_TS_SMOKE_EVENT} -> ${EXPECTED_TS_SMOKE_HANDLER} 的 TS dispatch smoke。`);
  }
}

function validateTsDispatchSmoke(smoke, platform) {
  assertEqual(smoke && smoke.ok, true, `${platform}.tsDispatchSmoke.ok`);
  assertEqual(smoke && smoke.event, EXPECTED_TS_SMOKE_EVENT, `${platform}.tsDispatchSmoke.event`);
  assertEqual(smoke && smoke.observedTsHandler, EXPECTED_TS_SMOKE_HANDLER, `${platform}.tsDispatchSmoke.observedTsHandler`);
}

function findExpectedTsDispatchSmokeLine(logText) {
  return logText.split(/\r?\n/).some(line =>
    line.includes("[jsbradge-ts-dispatch-smoke]") &&
    /(?:^|\s)ok=true(?:\s|$)/.test(line) &&
    extractToken(line, "event") === EXPECTED_TS_SMOKE_EVENT &&
    extractToken(line, "handler") === EXPECTED_TS_SMOKE_HANDLER
  );
}

function extractToken(line, key) {
  const match = line.match(new RegExp(`(?:^|\\s)${key}=([^\\s]+)`));
  return match ? match[1] : "";
}

function resolveEvidencePath(value, evidencePath) {
  return path.isAbsolute(value) ? value : path.resolve(path.dirname(evidencePath), value);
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
    "# V8 目标运行证据包校验报告",
    "",
    "> 该报告由 `tools/native-v8-target-evidence/validate-evidence.cjs` 生成，用于证明 V8 SDK、目标构建、启动日志和 TS dispatch smoke 是否具备商业闭合证据。",
    "",
    `- V8 目标运行证据闭合：${report.finalV8TargetEvidenceClosed ? "是" : "否"}`,
    `- 模板检查模式：${report.templateCheckOnly ? "是" : "否"}`,
    report.error ? `- 错误：${report.error}` : "",
    "",
    "| 平台 | 闭合 | artifact | runtime | TS dispatch | V8 SDK |",
    "| --- | --- | --- | --- | --- | --- |",
    renderPlatformRow("Windows", report.platforms.windows),
    renderPlatformRow("Android", report.platforms.android),
    "",
  ].filter(Boolean).join("\n");
}

function renderPlatformRow(label, platform) {
  if (!platform || !platform.closed) {
    return `| ${label} | 否 | - | - | - | ${platform ? platform.reason : "缺少报告"} |`;
  }
  return [
    `| ${label}`,
    "是",
    `${platform.artifact.kind} ${platform.artifact.sha256}`,
    `runtimeBackend=${platform.startupDiagnostics.runtimeBackend.engine}; runtimeKind=${platform.startupDiagnostics.runtimeBackend.runtimeKind}`,
    platform.tsDispatchSmoke.ok ? platform.tsDispatchSmoke.observedTsHandler : "失败",
    `${platform.v8Sdk.includeDir}; targetArchitecture=${platform.v8Sdk.targetArchitecture}; libs=${platform.v8Sdk.libs.join(",")}`,
    "|",
  ].join(" | ");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertArrayEqual(actual, expected, label) {
  if (!Array.isArray(actual) || actual.length !== expected.length || actual.some((item, index) => item !== expected[index])) {
    throw new Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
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
