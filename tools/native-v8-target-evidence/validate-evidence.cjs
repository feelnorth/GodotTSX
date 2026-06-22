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

const root = path.resolve(__dirname, "..", "..");
const collectorPath = "tools/native-v8-target-evidence/collect-evidence.cjs";
const PUERTS_BACKEND_V8_PROVIDER = "puerts-backend-v8";
const PUERTS_BACKEND_V8_SOURCE_URL = "https://github.com/puerts/backend-v8/releases/download/V8_13.6.233.17__260113/v8_bin_13.6.233.17.tar.gz";
const templatePath = path.join(root, "docs", "project", "native-v8-target-evidence-template.json");
const defaultEvidenceDir = path.join(root, ".generated-checks", "native-v8-target-evidence", "input");
const args = process.argv.slice(2);
const templateCheck = args.includes("--template-check");
const evidenceInputs = args.filter(arg => arg !== "--template-check");
const outputDir = resolveOutputDir();
const outputJsonPath = path.join(outputDir, "native-v8-target-evidence-report.json");
const outputMarkdownPath = path.join(outputDir, "native-v8-target-evidence-report.md");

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

    const validationErrors = [];
    for (const filePath of evidenceFiles) {
      let evidence = null;
      try {
        evidence = readJson(filePath);
        const platformReport = validateEvidence(evidence, filePath);
        platformReports[platformReport.platform] = platformReport;
      } catch (error) {
        const platform = inferEvidencePlatform(evidence, filePath);
        const message = String(error && error.message ? error.message : error);
        const evidencePath = path.relative(root, filePath).replace(/\\/g, "/");
        validationErrors.push({
          platform: platform || "unknown",
          evidencePath,
          error: message,
        });
        if (platform) {
          platformReports[platform] = createFailedPlatform(platform, message, evidencePath);
        }
      }
    }

    const report = {
      schemaVersion: 1,
      generatedBy: "tools/native-v8-target-evidence/validate-evidence.cjs",
      templateSource: "docs/project/native-v8-target-evidence-template.json",
      evidenceInputs: evidenceFiles.map(filePath => path.relative(root, filePath).replace(/\\/g, "/")),
      templateCheckOnly: templateCheck,
      finalV8TargetEvidenceClosed: platformReports.windows.closed && platformReports.android.closed,
      platforms: platformReports,
      ...(validationErrors.length > 0 ? { validationErrors } : {}),
    };

    writeReport(report);
    if (validationErrors.length > 0) {
      console.error(`原生 V8 目标证据校验失败：${validationErrors.map(item => `${item.platform}:${item.error}`).join("；")}`);
      process.exit(1);
    }
    console.log(`已生成原生 V8 目标证据报告：${path.relative(root, outputJsonPath)}`);
    console.log(`已生成原生 V8 目标证据报告：${path.relative(root, outputMarkdownPath)}`);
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
    console.error(`原生 V8 目标证据校验失败：${report.error}`);
    process.exit(1);
  }
}

function resolveOutputDir() {
  if (process.env.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR) {
    return path.resolve(process.env.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR);
  }
  const baseDir = path.join(root, ".generated-checks", "native-v8-target-evidence");
  return templateCheck ? path.join(baseDir, "template-check") : baseDir;
}

function resolveEvidenceFiles(inputs) {
  const explicitInputs = inputs.length > 0
    ? inputs
    : (process.env.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR ? [process.env.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR] : [defaultEvidenceDir]);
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

function inferEvidencePlatform(evidence, filePath) {
  if (evidence && ["windows", "android"].includes(evidence.platform)) {
    return evidence.platform;
  }
  const basename = path.basename(filePath).toLowerCase();
  if (basename === "windows.json") {
    return "windows";
  }
  if (basename === "android.json") {
    return "android";
  }
  return "";
}

function isEvidenceJsonFile(entry) {
  if (!entry.endsWith(".json")) {
    return false;
  }
  if (entry.startsWith("_")) {
    return false;
  }
  return !new Set([
    "android-device-diagnostics.json",
  ]).has(entry);
}

function validateTemplate(template) {
  assertEqual(template.schemaVersion, 1, "template.schemaVersion");
  assertEqual(template.templateOnly, true, "template.templateOnly");
  assertArrayEqual(template.platformsRequiredForV8Closure, ["windows", "android"], "template.platformsRequiredForV8Closure");
  if (!Array.isArray(template.requiredFields) || !template.requiredFields.includes("v8Sdk.includeDir")) {
    throw new Error("模板必须声明 V8 requiredFields。");
  }
  if (!template.requiredFields.includes("v8Sdk.targetArchitecture")) {
    throw new Error("模板必须声明 v8Sdk.targetArchitecture。");
  }
  for (const field of [
    "startupDiagnostics.dispatcherBackend",
    "typedBindingSmoke.dispatcherContract",
    "typedBindingSmoke.objectStore",
    "typedBindingSmoke.target",
    "typedBindingSmoke.result",
    "sourceAudit.collectedBy",
    "sourceAudit.collectedAt",
    "sourceAudit.collectorCommand",
    "sourceAudit.artifactSha256",
    "sourceAudit.startupLogSha256",
    "sourceAudit.startupLogBytes",
    "sourceAudit.sourceCommit",
  ]) {
    if (!template.requiredFields.includes(field)) {
      throw new Error(`template.requiredFields 必须包含 ${field}。`);
    }
  }
  const androidFields = template.conditionalRequiredFields && template.conditionalRequiredFields.whenPlatformAndroid;
  for (const field of [
    "apkRuntimeEntry.apkPath",
    "apkRuntimeEntry.apkSha256",
    "apkRuntimeEntry.apkBytes",
    "apkRuntimeEntry.path",
    "apkRuntimeEntry.sha256",
    "apkRuntimeEntry.artifactSha256",
    "apkRuntimeEntry.matchesRuntimeArtifact",
    "targetDevice.serial",
    "targetDevice.primaryAbi",
    "targetDevice.abiList",
    "targetDevice.nativeBridge",
  ]) {
    if (!Array.isArray(androidFields) || !androidFields.includes(field)) {
      throw new Error(`template.conditionalRequiredFields.whenPlatformAndroid 必须包含 ${field}。`);
    }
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
  if (!/v8_include_dir|JSBRADGE_V8_INCLUDE_DIR|v8_backend_root|JSBRADGE_V8_BACKEND_ROOT/.test(evidence.buildCommand)) {
    throw new Error(`${evidence.platform}.buildCommand 必须包含 V8 include 配置。`);
  }
  if (!/v8_lib_dir|v8_libs|JSBRADGE_V8_LIB_DIR|JSBRADGE_V8_LIBS|v8_backend_root|JSBRADGE_V8_BACKEND_ROOT/.test(evidence.buildCommand)) {
    throw new Error(`${evidence.platform}.buildCommand 必须包含 V8 lib 配置。`);
  }

  validateV8Sdk(evidence.v8Sdk, evidencePath, evidence.platform);

  assertRequiredString(evidence.artifact && evidence.artifact.path, `${evidence.platform}.artifact.path`);
  assertRequiredString(evidence.artifact && evidence.artifact.sha256, `${evidence.platform}.artifact.sha256`);
  assertSha256(evidence.artifact.sha256, `${evidence.platform}.artifact.sha256`);
  validateArtifactHash(evidence.artifact, evidencePath);
  validateArtifactArchitecture(evidence.platform, evidence.artifact, evidencePath, evidence.v8Sdk.targetArchitecture);
  const apkRuntimeEntry = evidence.platform === "android"
    ? validateAndroidApkRuntimeEntry(evidence.apkRuntimeEntry, evidence.artifact, evidencePath, evidence.v8Sdk.targetArchitecture)
    : null;
  const targetDevice = evidence.platform === "android"
    ? validateAndroidTargetDevice(evidence.targetDevice, evidence.v8Sdk.targetArchitecture)
    : null;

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

  assertEqual(
    evidence.startupDiagnostics && evidence.startupDiagnostics.dispatcherBackend,
    "native-typed-binding",
    `${evidence.platform}.startupDiagnostics.dispatcherBackend`,
  );

  validateTsDispatchSmoke(evidence.tsDispatchSmoke, evidence.platform);
  const typedBindingSmoke = validateTypedBindingSmoke(evidence.typedBindingSmoke, evidence.platform);

  assertRequiredString(evidence.logEvidence && evidence.logEvidence.startupLogPath, `${evidence.platform}.logEvidence.startupLogPath`);
  assertRequiredString(evidence.logEvidence && evidence.logEvidence.summaryLine, `${evidence.platform}.logEvidence.summaryLine`);
  if (
    !/runtimeBackend=v8/.test(evidence.logEvidence.summaryLine) ||
    !/runtimeKind=embedded-js/.test(evidence.logEvidence.summaryLine) ||
    !/dispatcherBackend=native-typed-binding/.test(evidence.logEvidence.summaryLine)
  ) {
    throw new Error(`${evidence.platform}.logEvidence.summaryLine 必须包含 runtimeBackend=v8、runtimeKind=embedded-js 和 dispatcherBackend=native-typed-binding。`);
  }
  validateStartupLog(evidence.logEvidence, evidencePath, evidence.platform);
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
    ...(apkRuntimeEntry ? { apkRuntimeEntry } : {}),
    ...(targetDevice ? { targetDevice } : {}),
    buildCommand: evidence.buildCommand,
    v8Sdk: {
      includeDir: evidence.v8Sdk.includeDir,
      libDir: evidence.v8Sdk.libDir,
      libs: evidence.v8Sdk.libs,
      targetArchitecture: evidence.v8Sdk.targetArchitecture,
      ...copyOptionalV8SdkProvenance(evidence.v8Sdk),
    },
    startupDiagnostics: evidence.startupDiagnostics,
    tsDispatchSmoke: evidence.tsDispatchSmoke,
    typedBindingSmoke,
    logEvidence: evidence.logEvidence,
    sourceAudit,
  };
}

function expectedPlatformContract(platform) {
  return platform === "windows"
    ? { artifactKind: "gdextension-dynamic-library" }
    : { artifactKind: "gdextension-shared-object" };
}

function androidTargetContract(targetArchitecture) {
  const target = String(targetArchitecture || "").trim();
  if (target === "x86_64") {
    return {
      targetArchitecture: "x86_64",
      devicePrimaryAbi: "x86_64",
      apkRuntimeEntry: "lib/x86_64/libjsbradge_runtime.so",
      artifactArchitecture: "x64",
      v8LibraryArchitecture: "x64",
      v8LibDirPattern: /(^|\/)android\/(?:.*\/)?(x64|x86_64)(\/|$)/i,
    };
  }
  throw new Error(`android.v8Sdk.targetArchitecture 必须等于 x86_64，实际为 ${JSON.stringify(targetArchitecture)}；native bridge 或 arm64-v8a 不能替代 x86_64 runtime 证据。`);
}

function validateV8Sdk(v8Sdk, evidencePath, platform) {
  if (!v8Sdk || typeof v8Sdk !== "object") {
    throw new Error(`${platform}.v8Sdk 必须存在。`);
  }
  assertRequiredString(v8Sdk.includeDir, `${platform}.v8Sdk.includeDir`);
  assertRequiredString(v8Sdk.libDir, `${platform}.v8Sdk.libDir`);
  assertRequiredString(v8Sdk.targetArchitecture, `${platform}.v8Sdk.targetArchitecture`);
  if (platform === "windows") {
    assertEqual(v8Sdk.targetArchitecture, "x64", `${platform}.v8Sdk.targetArchitecture`);
  } else {
    assertEqual(v8Sdk.targetArchitecture, androidTargetContract(v8Sdk.targetArchitecture).targetArchitecture, `${platform}.v8Sdk.targetArchitecture`);
  }
  if (!Array.isArray(v8Sdk.libs) || v8Sdk.libs.length === 0) {
    throw new Error(`${platform}.v8Sdk.libs 必须是非空数组。`);
  }
  const includeDir = resolveEvidencePath(v8Sdk.includeDir, evidencePath);
  const libDir = resolveEvidencePath(v8Sdk.libDir, evidencePath);
  validateV8SdkTargetArchitecture(platform, libDir, v8Sdk.targetArchitecture);
  if (!fs.existsSync(includeDir) || !fs.statSync(includeDir).isDirectory()) {
    throw new Error(`${platform}.v8Sdk.includeDir 指向的目录不存在：${v8Sdk.includeDir}`);
  }
  if (!fs.existsSync(libDir) || !fs.statSync(libDir).isDirectory()) {
    throw new Error(`${platform}.v8Sdk.libDir 指向的目录不存在：${v8Sdk.libDir}`);
  }
  for (const header of ["v8.h", "v8-inspector.h"]) {
    if (!fs.existsSync(path.join(includeDir, header))) {
      throw new Error(`${platform}.v8Sdk.includeDir 缺少 ${header}。`);
    }
  }
  if (!hasAnyHeader(includeDir, ["libplatform.h", path.join("libplatform", "libplatform.h")])) {
    throw new Error(`${platform}.v8Sdk.includeDir 缺少 libplatform.h。`);
  }
  const libEntries = fs.readdirSync(libDir).map(entry => entry.toLowerCase());
  validateV8LibraryNames(platform, libEntries);
  validateV8SdkLibraryArchitecture(platform, libDir, v8Sdk.targetArchitecture);
  validateV8SdkProvenance(platform, v8Sdk, libEntries);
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

function hasAnyHeader(includeDir, candidates) {
  return candidates.some(candidate => fs.existsSync(path.join(includeDir, candidate)));
}

function usesPuertsWee8(libEntries) {
  return libEntries.some(entry => /^wee8\.lib$/i.test(entry) || /^libwee8\.a$/i.test(entry));
}

function validateV8SdkProvenance(platform, v8Sdk, libEntries) {
  if (!usesPuertsWee8(libEntries)) {
    return;
  }
  assertEqual(v8Sdk.provider, PUERTS_BACKEND_V8_PROVIDER, `${platform}.v8Sdk.provider`);
  assertRequiredString(v8Sdk.version, `${platform}.v8Sdk.version`);
  assertEqual(v8Sdk.sourceUrl, PUERTS_BACKEND_V8_SOURCE_URL, `${platform}.v8Sdk.sourceUrl`);
  assertEqual(v8Sdk.temporaryThirdPartyBackend, true, `${platform}.v8Sdk.temporaryThirdPartyBackend`);
  assertRequiredString(v8Sdk.packageName, `${platform}.v8Sdk.packageName`);
}

function copyOptionalV8SdkProvenance(v8Sdk) {
  const result = {};
  for (const key of ["provider", "version", "packageName", "sourceUrl", "temporaryThirdPartyBackend"]) {
    if (Object.prototype.hasOwnProperty.call(v8Sdk, key)) {
      result[key] = v8Sdk[key];
    }
  }
  return result;
}

function validateV8SdkTargetArchitecture(platform, libDir, targetArchitecture) {
  const normalized = normalizePathForMatch(libDir);
  if (platform === "windows") {
    if (/(^|\/)(win32|x86)(\/|$)/i.test(normalized)) {
      throw new Error("windows.v8Sdk.libDir 不能指向 win32/x86 V8 SDK。");
    }
    if (!/(^|\/)(win64|x64)(\/|$)|(^|\/)windows\/x64(\/|$)/i.test(normalized)) {
      throw new Error("windows.v8Sdk.libDir 必须指向 Windows x64 V8 SDK。");
    }
    return;
  }

  const contract = androidTargetContract(targetArchitecture);
  if (!contract.v8LibDirPattern.test(normalized)) {
    throw new Error(`android.v8Sdk.libDir 必须指向 Android ${contract.targetArchitecture} V8 SDK。`);
  }
}

function validateV8LibraryNames(platform, libEntries) {
  const hasPlatformLibrary = platform === "windows"
    ? libEntries.some(entry => /^((lib)?v8(_monolith)?|v8\.dll|wee8)\.lib$/i.test(entry))
    : libEntries.some(entry => /^(libv8(_monolith)?|libwee8)\.a$/i.test(entry));
  if (!hasPlatformLibrary) {
    throw new Error(`${platform}.v8Sdk.libDir 缺少目标平台 V8 库。`);
  }
}

function validateV8SdkLibraryArchitecture(platform, libDir, targetArchitecture) {
  if (platform === "windows") {
    const library = fs.readdirSync(libDir)
      .find(entry => /^((lib)?v8(_monolith)?|v8\.dll|wee8)\.lib$/i.test(entry) || /^v8\.dll$/i.test(entry));
    const architecture = library
      ? readWindowsV8LibraryArchitecture(path.join(libDir, library))
      : { architecture: "unknown", machine: "unknown" };
    if (architecture.architecture !== "x64") {
      throw new Error(`windows.v8Sdk.libDir 库架构应为 x64，实际为 ${architecture.architecture}（${architecture.machine}）。`);
    }
    return;
  }

  const library = fs.readdirSync(libDir)
    .find(entry => /^(libv8(_monolith)?|libwee8)\.a$/i.test(entry));
  const architecture = library
    ? readArElfArchitecture(path.join(libDir, library))
    : { architecture: "unknown", machine: "unknown" };
  const expected = androidTargetContract(targetArchitecture).v8LibraryArchitecture;
  if (architecture.architecture !== expected) {
    throw new Error(`android.v8Sdk.libDir 库架构应为 ${expected}，实际为 ${architecture.architecture}（${architecture.machine}）。`);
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
    throw new Error(`artifact.sha256 不匹配：期望 ${artifact.sha256}，实际 ${actualSha256}`);
  }
}

function validateArtifactArchitecture(platform, artifact, evidencePath, targetArchitecture) {
  const artifactPath = resolveEvidencePath(artifact.path, evidencePath);
  const actual = platform === "windows" ? readPeArchitecture(artifactPath) : readElfArchitecture(artifactPath);
  const expected = platform === "windows" ? "x64" : androidTargetContract(targetArchitecture).artifactArchitecture;
  if (actual.architecture !== expected) {
    throw new Error(`${platform}.artifact.path 架构应为 ${expected}，实际为 ${actual.architecture}（${actual.machine}）。`);
  }
}

function validateAndroidApkRuntimeEntry(apkRuntimeEntry, artifact, evidencePath, targetArchitecture) {
  const contract = androidTargetContract(targetArchitecture);
  const label = "android.apkRuntimeEntry";
  if (!apkRuntimeEntry || typeof apkRuntimeEntry !== "object") {
    throw new Error(`${label} 必须提供。`);
  }
  assertRequiredString(apkRuntimeEntry.apkPath, `${label}.apkPath`);
  assertRequiredString(apkRuntimeEntry.apkSha256, `${label}.apkSha256`);
  assertSha256(apkRuntimeEntry.apkSha256, `${label}.apkSha256`);
  if (!Number.isFinite(Number(apkRuntimeEntry.apkBytes)) || Number(apkRuntimeEntry.apkBytes) <= 0) {
    throw new Error(`${label}.apkBytes 必须是正数。`);
  }
  assertRequiredString(apkRuntimeEntry.path, `${label}.path`);
  assertEqual(apkRuntimeEntry.path, contract.apkRuntimeEntry, `${label}.path`);
  assertRequiredString(apkRuntimeEntry.sha256, `${label}.sha256`);
  assertSha256(apkRuntimeEntry.sha256, `${label}.sha256`);
  assertRequiredString(apkRuntimeEntry.artifactSha256, `${label}.artifactSha256`);
  assertSha256(apkRuntimeEntry.artifactSha256, `${label}.artifactSha256`);
  assertEqual(apkRuntimeEntry.artifactSha256, artifact.sha256, `${label}.artifactSha256`);
  assertEqual(apkRuntimeEntry.matchesRuntimeArtifact, true, `${label}.matchesRuntimeArtifact`);

  const apkPath = resolveEvidencePath(apkRuntimeEntry.apkPath, evidencePath);
  if (!fs.existsSync(apkPath) || !fs.statSync(apkPath).isFile()) {
    throw new Error(`${label}.apkPath 指向的文件不存在：${apkRuntimeEntry.apkPath}`);
  }
  const apkStat = fs.statSync(apkPath);
  const actualApkSha256 = crypto.createHash("sha256").update(fs.readFileSync(apkPath)).digest("hex");
  if (actualApkSha256 !== apkRuntimeEntry.apkSha256) {
    throw new Error(`${label}.apkSha256 不匹配：期望 ${apkRuntimeEntry.apkSha256}，实际 ${actualApkSha256}`);
  }
  if (Number(apkRuntimeEntry.apkBytes) !== apkStat.size) {
    throw new Error(`${label}.apkBytes 不匹配：期望 ${apkRuntimeEntry.apkBytes}，实际 ${apkStat.size}`);
  }
  const entry = readZipEntry(apkPath, apkRuntimeEntry.path);
  if (!entry) {
    throw new Error(`android_v8_apk_runtime_missing:${apkRuntimeEntry.path}`);
  }
  const actualEntrySha256 = sha256Buffer(entry.content);
  if (actualEntrySha256 !== apkRuntimeEntry.sha256) {
    throw new Error(`${label}.sha256 不匹配：期望 ${apkRuntimeEntry.sha256}，实际 ${actualEntrySha256}`);
  }
  if (actualEntrySha256 !== artifact.sha256) {
    throw new Error(`android_v8_apk_runtime_mismatch:${apkRuntimeEntry.path}:apk=${actualEntrySha256}:artifact=${artifact.sha256}`);
  }
  if (Object.prototype.hasOwnProperty.call(apkRuntimeEntry, "sizeBytes") && Number(apkRuntimeEntry.sizeBytes) !== entry.content.length) {
    throw new Error(`${label}.sizeBytes 不匹配：期望 ${apkRuntimeEntry.sizeBytes}，实际 ${entry.content.length}`);
  }

  return {
    apkPath: apkRuntimeEntry.apkPath,
    apkSha256: actualApkSha256,
    apkBytes: apkStat.size,
    path: apkRuntimeEntry.path,
    sizeBytes: entry.content.length,
    sha256: actualEntrySha256,
    artifactSha256: artifact.sha256,
    compressionMethod: entry.compressionMethod,
    matchesRuntimeArtifact: true,
  };
}

function validateAndroidTargetDevice(targetDevice, targetArchitecture) {
  const contract = androidTargetContract(targetArchitecture);
  const label = "android.targetDevice";
  if (!targetDevice || typeof targetDevice !== "object") {
    throw new Error(`${label} 必须提供。`);
  }
  assertRequiredString(targetDevice.serial, `${label}.serial`);
  assertRequiredString(targetDevice.primaryAbi, `${label}.primaryAbi`);
  assertRequiredString(targetDevice.abiList, `${label}.abiList`);
  if (!Object.prototype.hasOwnProperty.call(targetDevice, "nativeBridge")) {
    throw new Error(`${label}.nativeBridge 必须提供。`);
  }
  if (targetDevice.primaryAbi !== contract.devicePrimaryAbi) {
    throw new Error(`${label}.primaryAbi 必须等于 ${contract.devicePrimaryAbi}，实际为 ${targetDevice.primaryAbi}。`);
  }
  const nativeBridge = String(targetDevice.nativeBridge || "").trim();
  return {
    serial: targetDevice.serial,
    primaryAbi: targetDevice.primaryAbi,
    abiList: targetDevice.abiList,
    nativeBridge,
  };
}

function readZipEntry(zipPath, expectedEntry) {
  const buffer = fs.readFileSync(zipPath);
  const eocdOffset = findEndOfCentralDirectory(buffer);
  if (eocdOffset < 0) {
    throw new Error(`android_v8_apk_invalid_zip:${zipPath}`);
  }
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  let offset = centralDirectoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`android_v8_apk_invalid_central_directory:${zipPath}`);
    }
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > buffer.length) {
      throw new Error(`android_v8_apk_invalid_entry_name:${zipPath}`);
    }
    const name = buffer.subarray(nameStart, nameEnd).toString("utf8").replace(/\\/g, "/");
    if (name === expectedEntry) {
      return {
        compressionMethod,
        content: readZipLocalEntryContent(buffer, zipPath, {
          compressionMethod,
          compressedSize,
          uncompressedSize,
          localHeaderOffset,
        }),
      };
    }
    offset = nameEnd + extraLength + commentLength;
  }
  return null;
}

function readZipLocalEntryContent(buffer, zipPath, entry) {
  const localHeaderOffset = entry.localHeaderOffset;
  if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
    throw new Error(`android_v8_apk_invalid_local_header:${zipPath}`);
  }
  const nameLength = buffer.readUInt16LE(localHeaderOffset + 26);
  const extraLength = buffer.readUInt16LE(localHeaderOffset + 28);
  const dataStart = localHeaderOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) {
    throw new Error(`android_v8_apk_invalid_entry_data:${zipPath}`);
  }
  const data = buffer.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return Buffer.from(data);
  }
  if (entry.compressionMethod === 8) {
    const inflated = zlib.inflateRawSync(data);
    if (inflated.length !== entry.uncompressedSize) {
      throw new Error(`android_v8_apk_invalid_deflated_size:${zipPath}`);
    }
    return inflated;
  }
  throw new Error(`android_v8_apk_unsupported_compression:${entry.compressionMethod}`);
}

function findEndOfCentralDirectory(buffer) {
  const minimumSize = 22;
  const maxCommentLength = 0xffff;
  const start = Math.max(0, buffer.length - minimumSize - maxCommentLength);
  for (let offset = buffer.length - minimumSize; offset >= start; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      return offset;
    }
  }
  return -1;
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
    throw new Error(`${platform}.logEvidence.startupLogPath 必须包含符合合同的 TS dispatch smoke：${renderTsDispatchSmokeRequirement()}`);
  }
  if (!findExpectedTypedBindingSmokeLine(logText)) {
    throw new Error(`${platform}.logEvidence.startupLogPath 必须包含符合合同的 typed binding smoke：${renderTypedBindingSmokeRequirement()}`);
  }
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

function createFailedPlatform(platform, reason, evidencePath) {
  return {
    platform,
    closed: false,
    reason,
    evidencePath,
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
    "> 该报告由 `tools/native-v8-target-evidence/validate-evidence.cjs` 生成，用于证明 V8 SDK、目标构建、启动日志、dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke 是否具备商业闭合证据。",
    "",
    `- V8 目标运行证据闭合：${report.finalV8TargetEvidenceClosed ? "是" : "否"}`,
    `- 模板检查模式：${report.templateCheckOnly ? "是" : "否"}`,
    report.error ? `- 错误：${report.error}` : "",
    "",
    "| 平台 | 闭合 | artifact | runtime | TS dispatch | typed binding | V8 SDK |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    renderPlatformRow("Windows", report.platforms.windows),
    renderPlatformRow("Android", report.platforms.android),
    "",
  ].filter(Boolean).join("\n");
}

function renderPlatformRow(label, platform) {
  if (!platform || !platform.closed) {
    return `| ${label} | 否 | - | - | - | - | ${platform ? platform.reason : "缺少报告"} |`;
  }
  return [
    `| ${label}`,
    "是",
    `${platform.artifact.kind} ${platform.artifact.sha256}`,
    `runtimeBackend=${platform.startupDiagnostics.runtimeBackend.engine}; runtimeKind=${platform.startupDiagnostics.runtimeBackend.runtimeKind}; dispatcherBackend=${platform.startupDiagnostics.dispatcherBackend}`,
    platform.tsDispatchSmoke.ok ? platform.tsDispatchSmoke.observedTsHandler : "失败",
    platform.typedBindingSmoke && platform.typedBindingSmoke.ok ? `${platform.typedBindingSmoke.target}/${platform.typedBindingSmoke.dispatcherContract}` : "失败",
    `${platform.v8Sdk.includeDir}; targetArchitecture=${platform.v8Sdk.targetArchitecture}; libs=${platform.v8Sdk.libs.join(",")}`,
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

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function assertSha256(value, label) {
  if (!/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(`${label} 必须是 64 位 SHA256。`);
  }
}
