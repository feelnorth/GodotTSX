#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.resolve(__dirname, "..", "..");
const fallbackDefaultProject = path.join(root, ".generated-checks", "native-runtime-variant", "android-v8-project");
const defaultOutputDir = path.join(root, ".generated-checks", "native-runtime-variant");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const outputDir = path.resolve(options.outputDir || defaultOutputDir);
    const v8TargetEvidenceReportPath = path.resolve(
      root,
      options.v8TargetEvidenceReport || ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json",
    );
    const v8TargetEvidenceReport = readJsonIfExists(v8TargetEvidenceReportPath);
    const project = path.resolve(
      options.project || inferAndroidV8StagingProject(v8TargetEvidenceReport) || fallbackDefaultProject,
    );
    const report = createReport(project, v8TargetEvidenceReport, v8TargetEvidenceReportPath);
    const json = `${JSON.stringify(report, null, 2)}\n`;
    const markdown = renderMarkdown(report);
    const jsonPath = path.join(outputDir, "native-runtime-variant-staging-report.json");
    const markdownPath = path.join(outputDir, "native-runtime-variant-staging-report.md");

    if (options.check) {
      assertFresh(jsonPath, json);
      assertFresh(markdownPath, markdown);
      console.log("Native runtime variant staging report is up to date.");
      return;
    }

    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(jsonPath, json, "utf8");
    fs.writeFileSync(markdownPath, markdown, "utf8");
    console.log(`已生成原生运行时变体装配报告：${relative(jsonPath)}`);
    console.log(`已生成原生运行时变体装配报告：${relative(markdownPath)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function createReport(project, v8TargetEvidenceReport, v8TargetEvidenceReportPath) {
  const android = inspectAndroidV8Staging(project, v8TargetEvidenceReport, v8TargetEvidenceReportPath);
  const finalTargetLaunchClosed = Boolean(android.targetLaunchClosed);
  return {
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-variant/generate-staging-report.cjs",
    finalTargetLaunchClosed,
    blockingEvidence: finalTargetLaunchClosed ? [] : unique(android.remainingEvidence),
    platforms: {
      android,
    },
  };
}

function inferAndroidV8StagingProject(v8TargetEvidenceReport) {
  const android = v8TargetEvidenceReport && v8TargetEvidenceReport.platforms && v8TargetEvidenceReport.platforms.android;
  return inferProjectFromAndroidApk(android && android.apkRuntimeEntry && android.apkRuntimeEntry.apkPath) ||
    inferProjectFromAndroidRuntimeArtifact(android && android.artifact && android.artifact.path);
}

function inferProjectFromAndroidApk(apkPath) {
  if (typeof apkPath !== "string" || apkPath.length === 0) {
    return null;
  }
  const resolved = path.resolve(apkPath);
  if (path.basename(resolved) !== "JsBradge.apk") {
    return null;
  }
  const androidExportDir = path.dirname(resolved);
  if (path.basename(androidExportDir) !== "android-embedded-js") {
    return null;
  }
  const buildDir = path.dirname(androidExportDir);
  if (path.basename(buildDir) !== "build") {
    return null;
  }
  return path.dirname(buildDir);
}

function inferProjectFromAndroidRuntimeArtifact(artifactPath) {
  if (typeof artifactPath !== "string" || artifactPath.length === 0) {
    return null;
  }
  const resolved = path.resolve(artifactPath);
  if (path.basename(resolved) !== "libjsbradge_runtime.so") {
    return null;
  }
  const runtimeArchDir = path.dirname(resolved);
  if (path.basename(runtimeArchDir) !== "x86_64") {
    return null;
  }
  const releaseDir = path.dirname(runtimeArchDir);
  if (path.basename(releaseDir) !== "release") {
    return null;
  }
  const androidDir = path.dirname(releaseDir);
  if (path.basename(androidDir) !== "android") {
    return null;
  }
  const binDir = path.dirname(androidDir);
  const runtimeDir = path.dirname(binDir);
  const addonsDir = path.dirname(runtimeDir);
  if (path.basename(runtimeDir) !== "jsbradge_runtime" || path.basename(addonsDir) !== "addons") {
    return null;
  }
  return path.dirname(addonsDir);
}

function inspectAndroidV8Staging(project, v8TargetEvidenceReport, v8TargetEvidenceReportPath) {
  const manifestPath = path.join(project, "addons", "jsbradge_runtime", "native-runtime-selection.json");
  const selectionManifest = readJsonIfExists(manifestPath);
  const runtimeArch = selectionManifest && selectionManifest.arch || "x86_64";
  const apkRuntimeEntryPath = androidApkRuntimeEntryPath(runtimeArch);
  const runtimeArtifactPath = path.join(project, "addons", "jsbradge_runtime", "bin", "android", "release", runtimeArch, "libjsbradge_runtime.so");
  const apkPath = path.join(project, "build", "android-embedded-js", "JsBradge.apk");
  const runtimeArtifact = inspectFile(runtimeArtifactPath);
  const apk = inspectFile(apkPath);
  const apkRuntimeEntry = inspectZipEntry(apkPath, apkRuntimeEntryPath, runtimeArtifact);
  const manifestMatchesRuntime = selectionManifest &&
    selectionManifest.platform === "android" &&
    selectionManifest.engine === "v8" &&
    selectionManifest.selectionPolicy === "no-fallback" &&
    selectionManifest.fallbackAllowed === false &&
    selectionManifest.fallbackApplied === false &&
    selectionManifest.sha256 === runtimeArtifact.sha256;
  const targetEvidence = inspectAndroidV8TargetEvidence({
    report: v8TargetEvidenceReport,
    reportPath: v8TargetEvidenceReportPath,
    runtimeArtifact,
    apk,
    apkRuntimeEntry,
  });
  const targetLaunchClosed = Boolean(
    manifestMatchesRuntime &&
    runtimeArtifact.exists &&
    apk.exists &&
    apkRuntimeEntry.matchesRuntimeArtifact &&
    targetEvidence.closed
  );

  return {
    label: "Android V8 staging",
    platform: "android",
    engine: "v8",
    project: relative(project),
    stagingProjectReady: Boolean(selectionManifest && manifestMatchesRuntime && runtimeArtifact.exists && apk.exists && apkRuntimeEntry.matchesRuntimeArtifact),
    targetLaunchClosed,
    remainingEvidence: targetLaunchClosed ? [] : targetEvidence.remainingEvidence,
    targetEvidence,
    selectionManifest: selectionManifest ? {
      path: relative(manifestPath),
      selectionPolicy: selectionManifest.selectionPolicy,
      fallbackAllowed: selectionManifest.fallbackAllowed,
      fallbackApplied: selectionManifest.fallbackApplied,
      arch: selectionManifest.arch,
      sourceArtifact: selectionManifest.sourceArtifact,
      activeArtifact: selectionManifest.activeArtifact,
      sha256: selectionManifest.sha256,
    } : {
      path: relative(manifestPath),
      missing: true,
    },
    runtimeArtifact,
    apk,
    apkRuntimeEntry,
  };
}

function inspectAndroidV8TargetEvidence(input) {
  const base = {
    reportPath: relative(input.reportPath),
    exists: Boolean(input.report),
    closed: false,
    remainingEvidence: ["target-launch-log", "ts-dispatch-smoke"],
  };
  if (!input.report) {
    return base;
  }
  const android = input.report.platforms && input.report.platforms.android;
  if (!input.report.finalV8TargetEvidenceClosed || !android || android.closed !== true) {
    return {
      ...base,
      remainingEvidence: ["v8-target-evidence-closed"],
    };
  }
  const artifactMatches = Boolean(
    android.artifact &&
    input.runtimeArtifact.exists &&
    android.artifact.sha256 === input.runtimeArtifact.sha256
  );
  const apkMatches = Boolean(
    android.apkRuntimeEntry &&
    input.apk.exists &&
    android.apkRuntimeEntry.apkSha256 === input.apk.sha256 &&
    android.apkRuntimeEntry.path === input.apkRuntimeEntry.path &&
    android.apkRuntimeEntry.matchesRuntimeArtifact === true &&
    android.apkRuntimeEntry.sha256 === input.runtimeArtifact.sha256
  );
  const launchModeMatches = android.startupDiagnostics &&
    android.startupDiagnostics.launchMode === "target-launch" &&
    android.startupDiagnostics.runtimeBackend &&
    android.startupDiagnostics.runtimeBackend.engine === "v8" &&
    android.startupDiagnostics.runtimeBackend.runtimeKind === "embedded-js";
  const tsDispatchSmokeOk = android.tsDispatchSmoke &&
    android.tsDispatchSmoke.ok === true &&
    android.tsDispatchSmoke.event === "basketball-shoot" &&
    android.tsDispatchSmoke.observedTsHandler === "BasketballController.onPointerPressed";
  const missing = [];
  if (!artifactMatches) missing.push("v8-target-runtime-artifact-match");
  if (!apkMatches) missing.push("v8-target-apk-runtime-entry-match");
  if (!launchModeMatches) missing.push("target-launch-log");
  if (!tsDispatchSmokeOk) missing.push("ts-dispatch-smoke");
  return {
    ...base,
    closed: missing.length === 0,
    remainingEvidence: missing,
    artifactSha256: android.artifact && android.artifact.sha256 || "",
    apkSha256: android.apkRuntimeEntry && android.apkRuntimeEntry.apkSha256 || "",
    tsDispatchSmoke: android.tsDispatchSmoke || null,
  };
}

function androidApkRuntimeEntryPath(runtimeArch) {
  if (runtimeArch !== "x86_64") {
    throw new Error(`Android V8 staging requires x86_64 runtime arch, got ${JSON.stringify(runtimeArch)}.`);
  }
  return "lib/x86_64/libjsbradge_runtime.so";
}

function inspectFile(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return {
      path: relative(filePath),
      exists: false,
      sizeBytes: 0,
      sha256: "",
    };
  }
  const stat = fs.statSync(filePath);
  return {
    path: relative(filePath),
    exists: true,
    sizeBytes: stat.size,
    sha256: sha256File(filePath),
  };
}

function inspectZipEntry(zipPath, entryName, expectedFile) {
  const base = {
    path: entryName,
    exists: false,
    sizeBytes: 0,
    sha256: "",
    matchesRuntimeArtifact: false,
  };
  if (!fs.existsSync(zipPath) || !fs.statSync(zipPath).isFile()) {
    return base;
  }
  try {
    const entry = readZipEntry(zipPath, entryName);
    if (!entry) {
      return base;
    }
    const sha256 = sha256Buffer(entry.content);
    return {
      path: entryName,
      exists: true,
      sizeBytes: entry.content.length,
      sha256,
      compressionMethod: entry.compressionMethod,
      matchesRuntimeArtifact: Boolean(expectedFile && expectedFile.exists && sha256 === expectedFile.sha256),
    };
  } catch (error) {
    return {
      ...base,
      error: error && error.message ? error.message : String(error),
    };
  }
}

function readZipEntry(zipPath, entryName) {
  const buffer = fs.readFileSync(zipPath);
  const eocdOffset = findEndOfCentralDirectory(buffer);
  if (eocdOffset < 0) {
    throw new Error(`invalid_zip:${relative(zipPath)}`);
  }
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  let offset = centralDirectoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`invalid_central_directory:${relative(zipPath)}`);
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
      throw new Error(`invalid_entry_name:${relative(zipPath)}`);
    }
    const name = buffer.subarray(nameStart, nameEnd).toString("utf8").replace(/\\/g, "/");
    if (name === entryName) {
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
    throw new Error(`invalid_local_header:${relative(zipPath)}`);
  }
  const nameLength = buffer.readUInt16LE(localHeaderOffset + 26);
  const extraLength = buffer.readUInt16LE(localHeaderOffset + 28);
  const dataStart = localHeaderOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) {
    throw new Error(`invalid_entry_data:${relative(zipPath)}`);
  }
  const data = buffer.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return Buffer.from(data);
  }
  if (entry.compressionMethod === 8) {
    const inflated = zlib.inflateRawSync(data);
    if (inflated.length !== entry.uncompressedSize) {
      throw new Error(`invalid_deflated_size:${relative(zipPath)}`);
    }
    return inflated;
  }
  throw new Error(`unsupported_zip_compression:${entry.compressionMethod}`);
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

function renderMarkdown(report) {
  const android = report.platforms.android;
  return [
    "# Native Runtime Variant Staging 证据报告",
    "",
    "> 该报告证明 runtime variant staging 项目、导出 artifact 与目标启动证据是否一致。目标启动闭合必须来自 native-v8-target-evidence 报告，不能用静态 staging 结果替代。",
    "",
    `- 最终目标启动闭合：${report.finalTargetLaunchClosed ? "是" : "否"}`,
    `- 阻断证据：${report.blockingEvidence.length > 0 ? report.blockingEvidence.join("、") : "无"}`,
    "",
    "## Android V8 staging",
    "",
    `- staging 项目：\`${android.project}\``,
    `- staging 项目就绪：${android.stagingProjectReady ? "是" : "否"}`,
    `- 目标启动闭合：${android.targetLaunchClosed ? "是" : "否"}`,
    `- V8 目标证据报告：\`${android.targetEvidence.reportPath}\`，closed=${android.targetEvidence.closed}`,
    `- runtime artifact：\`${android.runtimeArtifact.path}\`，exists=${android.runtimeArtifact.exists}，sha256=${android.runtimeArtifact.sha256 || "-"}`,
    `- APK：\`${android.apk.path}\`，exists=${android.apk.exists}，sha256=${android.apk.sha256 || "-"}`,
    `- no-fallback：selectionPolicy=${android.selectionManifest.selectionPolicy || "-"}，fallbackAllowed=${android.selectionManifest.fallbackAllowed === false ? "false" : "-"}，fallbackApplied=${android.selectionManifest.fallbackApplied === false ? "false" : "-"}`,
    `- 仍缺：${android.remainingEvidence.length > 0 ? android.remainingEvidence.join("、") : "无"}`,
    "",
  ].join("\n");
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    switch (arg) {
      case "--project":
        options.project = next;
        index += 1;
        break;
      case "--output-dir":
        options.outputDir = next;
        index += 1;
        break;
      case "--v8-target-evidence-report":
        options.v8TargetEvidenceReport = next;
        index += 1;
        break;
      case "--check":
        options.check = true;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function unique(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function relative(filePath) {
  const resolved = path.resolve(filePath);
  const relativePath = path.relative(root, resolved);
  return (!relativePath.startsWith("..") && !path.isAbsolute(relativePath) ? relativePath : resolved).replace(/\\/g, "/");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Native runtime variant staging report is missing: ${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Native runtime variant staging report is stale: ${relative(filePath)}`);
  }
}
