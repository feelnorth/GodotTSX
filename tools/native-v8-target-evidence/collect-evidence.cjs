#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const {
  EXPECTED_TS_SMOKE_LOG_PREFIX,
  parseTsDispatchSmokeLine,
  renderTsDispatchSmokeRequirement,
  validateTsDispatchSmoke,
} = require("../commercial-final-acceptance-report/ts-dispatch-smoke-contract.cjs");
const {
  EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX,
  parseTypedBindingSmokeLine,
  renderTypedBindingSmokeRequirement,
  validateTypedBindingSmoke,
} = require("../commercial-final-acceptance-report/typed-binding-smoke-contract.cjs");
const { createEvidenceSourceAudit } = require("../evidence-source-audit/source-audit.cjs");
const {
  hasExplicitV8SdkInput,
  resolveConfiguredPuertsV8BackendRoot,
  resolvePuertsV8Backend,
} = require("./puerts-v8-backend.cjs");

const root = path.resolve(__dirname, "..", "..");
const collectorPath = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.aggregate === true) {
      collectAllTargetEvidence();
      return;
    }
    const platform = requireChoice(options.platform, ["windows", "android"], "--platform");
    const targetArchitecture = options.targetArchitecture || expectedTargetArchitecture(platform);
    const hasExplicitSdk = hasExplicitV8SdkInput([options.v8IncludeDir, options.v8LibDir, options.v8Libs]);
    const v8BackendRoot = resolveConfiguredPuertsV8BackendRoot({
      rootDir: root,
      explicitBackendRoot: options.v8BackendRoot,
      allowDiscovery: !hasExplicitSdk,
    });
    const v8Backend = v8BackendRoot
      ? resolvePuertsV8Backend(requireExistingDirectory(v8BackendRoot, "--v8-backend-root"), platform, targetArchitecture)
      : null;
    const artifactPath = requireExistingFile(options.artifact, "--artifact");
    const apkRuntimeEntry = platform === "android"
      ? createAndroidApkRuntimeEntry({
        apkPath: requireExistingFile(options.apk, "--apk"),
        entryName: options.apkRuntimeEntry || defaultAndroidApkRuntimeEntry(targetArchitecture),
        artifactPath,
      })
      : null;
    const startupLogPath = requireExistingFile(options.startupLog, "--startup-log");
    const v8IncludeDir = requireExistingDirectory(options.v8IncludeDir || (v8Backend && v8Backend.includeDir), "--v8-include-dir");
    const v8LibDir = requireExistingDirectory(options.v8LibDir || (v8Backend && v8Backend.libDir), "--v8-lib-dir");
    const v8Libs = parseList(requireString(options.v8Libs || (v8Backend && v8Backend.libs), "--v8-libs"));
    const buildCommand = requireString(options.buildCommand, "--build-command");
    const outputDir = path.resolve(root, options.outputDir || ".generated-checks/native-v8-target-evidence/input");

    const logText = fs.readFileSync(startupLogPath, "utf8");
    const summaryLine = findStartupSummaryLine(logText);
    const tsDispatchSmoke = findTsDispatchSmoke(logText);
    const typedBindingSmoke = findTypedBindingSmoke(logText);

    const evidence = {
      schemaVersion: 1,
      templateOnly: false,
      platform,
      artifactKind: platform === "windows" ? "gdextension-dynamic-library" : "gdextension-shared-object",
      buildCommand,
      v8Sdk: {
        includeDir: v8IncludeDir,
        libDir: v8LibDir,
        libs: v8Libs,
        targetArchitecture,
        ...(v8Backend ? v8Backend.provenance : {}),
      },
      artifact: {
        path: artifactPath,
        sha256: sha256File(artifactPath),
      },
      ...(apkRuntimeEntry ? { apkRuntimeEntry } : {}),
      ...(platform === "android" ? { targetDevice: createAndroidTargetDevice(options) } : {}),
      startupDiagnostics: {
        launchMode: "target-launch",
        runtimeBackend: {
          engine: "v8",
          runtimeKind: "embedded-js",
        },
        dispatcherBackend: "native-typed-binding",
      },
      tsDispatchSmoke,
      typedBindingSmoke,
      logEvidence: {
        startupLogPath,
        summaryLine,
      },
      sourceAudit: createEvidenceSourceAudit({
        rootDir: root,
        collector: collectorPath,
        artifactPath,
        startupLogPath,
        commandArgs: process.argv.slice(2),
      }),
    };

    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `${platform}.json`);
    fs.writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
    console.log(`已采集原生 V8 目标证据：${path.relative(root, outputPath)}`);
  } catch (error) {
    console.error(`原生 V8 目标证据采集失败：${error && error.message ? error.message : error}`);
    process.exit(1);
  }
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    switch (arg) {
      case "--platform":
        options.platform = next;
        index += 1;
        break;
      case "--artifact":
        options.artifact = next;
        index += 1;
        break;
      case "--apk":
        options.apk = next;
        index += 1;
        break;
      case "--apk-runtime-entry":
        options.apkRuntimeEntry = next;
        index += 1;
        break;
      case "--startup-log":
        options.startupLog = next;
        index += 1;
        break;
      case "--v8-include-dir":
        options.v8IncludeDir = next;
        index += 1;
        break;
      case "--v8-lib-dir":
        options.v8LibDir = next;
        index += 1;
        break;
      case "--v8-libs":
        options.v8Libs = next;
        index += 1;
        break;
      case "--v8-backend-root":
        options.v8BackendRoot = next;
        index += 1;
        break;
      case "--target-architecture":
        options.targetArchitecture = next;
        index += 1;
        break;
      case "--target-device-serial":
        options.targetDeviceSerial = next;
        index += 1;
        break;
      case "--target-device-primary-abi":
        options.targetDevicePrimaryAbi = next;
        index += 1;
        break;
      case "--target-device-abi-list":
        options.targetDeviceAbiList = next;
        index += 1;
        break;
      case "--target-device-native-bridge":
        options.targetDeviceNativeBridge = next || "";
        index += 1;
        break;
      case "--build-command":
        options.buildCommand = next;
        index += 1;
        break;
      case "--output-dir":
        options.outputDir = next;
        index += 1;
        break;
      case "--all":
        options.aggregate = true;
        break;
      default:
        throw new Error(`未知参数：${arg}`);
    }
  }
  if (args.length === 0) {
    options.aggregate = true;
  }
  return options;
}

function createAndroidTargetDevice(options) {
  return {
    serial: requireString(options.targetDeviceSerial, "--target-device-serial"),
    primaryAbi: requireString(options.targetDevicePrimaryAbi, "--target-device-primary-abi"),
    abiList: requireString(options.targetDeviceAbiList, "--target-device-abi-list"),
    nativeBridge: options.targetDeviceNativeBridge || "",
  };
}

function createAndroidApkRuntimeEntry({ apkPath, entryName, artifactPath }) {
  const entry = readZipEntry(apkPath, entryName);
  if (!entry) {
    throw new Error(`android_v8_apk_runtime_missing:${entryName}`);
  }
  const entrySha256 = sha256Buffer(entry.content);
  const artifactSha256 = sha256File(artifactPath);
  const apkStat = fs.statSync(apkPath);
  if (entrySha256 !== artifactSha256) {
    throw new Error(`android_v8_apk_runtime_mismatch:${entryName}:apk=${entrySha256}:artifact=${artifactSha256}`);
  }
  return {
    apkPath,
    apkSha256: sha256File(apkPath),
    apkBytes: apkStat.size,
    path: entryName,
    sizeBytes: entry.content.length,
    sha256: entrySha256,
    artifactSha256,
    compressionMethod: entry.compressionMethod,
    matchesRuntimeArtifact: true,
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

function collectAllTargetEvidence() {
  const collectors = [
    path.join(root, "tools", "native-v8-target-evidence", "collect-windows-target-evidence.cjs"),
    path.join(root, "tools", "native-v8-target-evidence", "collect-android-device-evidence.cjs"),
  ];
  const failures = [];
  for (const collector of collectors) {
    const result = childProcess.spawnSync(process.execPath, [collector], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) {
      failures.push(`${relative(collector)}: ${result.error.message}`);
    } else if (result.status !== 0) {
      failures.push(`${relative(collector)}: exit ${result.status}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`原生 V8 目标证据汇总采集失败。\n${failures.join("\n")}`);
  }
  console.log("原生 V8 目标证据汇总采集通过。");
}

function expectedTargetArchitecture(platform) {
  return platform === "windows" ? "x64" : "x86_64";
}

function defaultAndroidApkRuntimeEntry(targetArchitecture) {
  const target = String(targetArchitecture || "").trim();
  if (target === "x86_64" || target === "x64") {
    return "lib/x86_64/libjsbradge_runtime.so";
  }
  throw new Error(`Android V8 目标证据只支持 x86_64 APK runtime entry，实际为 targetArchitecture=${JSON.stringify(targetArchitecture)}`);
}

function requireChoice(value, choices, label) {
  const text = requireString(value, label);
  if (!choices.includes(text)) {
    throw new Error(`${label} 必须为 ${choices.join(" 或 ")}。`);
  }
  return text;
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} 必须提供。`);
  }
  return value;
}

function requireExistingFile(value, label) {
  const resolved = path.resolve(root, requireString(value, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`${label} 指向的文件不存在：${value}`);
  }
  return resolved;
}

function requireExistingDirectory(value, label) {
  const resolved = path.resolve(root, requireString(value, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label} 指向的目录不存在：${value}`);
  }
  return resolved;
}

function parseList(value) {
  const items = value.split(",").map(item => item.trim()).filter(Boolean);
  if (items.length === 0) {
    throw new Error("--v8-libs 必须至少包含一个库名。");
  }
  return items;
}

function findStartupSummaryLine(logText) {
  const line = logText
    .split(/\r?\n/)
    .find(candidate =>
      candidate.includes("[jsbradge-startup-summary]") &&
      candidate.includes("runtimeBackend=v8") &&
      candidate.includes("runtimeKind=embedded-js") &&
      candidate.includes("dispatcherBackend=native-typed-binding")
    );
  if (!line) {
    throw new Error("启动日志缺少 runtimeBackend=v8、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding 的启动摘要。");
  }
  return line;
}

function findTsDispatchSmoke(logText) {
  const line = logText
    .split(/\r?\n/)
    .find(candidate => candidate.includes(EXPECTED_TS_SMOKE_LOG_PREFIX));
  if (!line) {
    throw new Error("启动日志缺少 TS dispatch smoke。");
  }
  try {
    return validateTsDispatchSmoke(parseTsDispatchSmokeLine(line), "evidence");
  } catch {
    throw new Error(renderTsDispatchSmokeRequirement());
  }
}

function findTypedBindingSmoke(logText) {
  const line = logText
    .split(/\r?\n/)
    .find(candidate => candidate.includes(EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX));
  if (!line) {
    throw new Error("启动日志缺少 typed binding smoke。");
  }
  try {
    return validateTypedBindingSmoke(parseTypedBindingSmokeLine(line), "evidence");
  } catch {
    throw new Error(renderTypedBindingSmokeRequirement());
  }
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
