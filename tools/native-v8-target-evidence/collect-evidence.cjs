#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  EXPECTED_TS_SMOKE_LOG_PREFIX,
  parseTsDispatchSmokeLine,
  renderTsDispatchSmokeRequirement,
  validateTsDispatchSmoke,
} = require("../commercial-final-acceptance-report/ts-dispatch-smoke-contract.cjs");
const { createEvidenceSourceAudit } = require("../evidence-source-audit/source-audit.cjs");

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
    const artifactPath = requireExistingFile(options.artifact, "--artifact");
    const startupLogPath = requireExistingFile(options.startupLog, "--startup-log");
    const v8IncludeDir = requireExistingDirectory(options.v8IncludeDir, "--v8-include-dir");
    const v8LibDir = requireExistingDirectory(options.v8LibDir, "--v8-lib-dir");
    const v8Libs = parseList(requireString(options.v8Libs, "--v8-libs"));
    const targetArchitecture = options.targetArchitecture || expectedTargetArchitecture(platform);
    const buildCommand = requireString(options.buildCommand, "--build-command");
    const outputDir = path.resolve(root, options.outputDir || ".generated-checks/native-v8-target-evidence/input");

    const logText = fs.readFileSync(startupLogPath, "utf8");
    const summaryLine = findStartupSummaryLine(logText);
    const tsDispatchSmoke = findTsDispatchSmoke(logText);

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
      },
      artifact: {
        path: artifactPath,
        sha256: sha256File(artifactPath),
      },
      startupDiagnostics: {
        launchMode: "target-launch",
        runtimeBackend: {
          engine: "v8",
          runtimeKind: "embedded-js",
        },
      },
      tsDispatchSmoke,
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
    console.log(`Native V8 target evidence collected: ${path.relative(root, outputPath)}`);
  } catch (error) {
    console.error(`Native V8 target evidence collection failed: ${error && error.message ? error.message : error}`);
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
      case "--target-architecture":
        options.targetArchitecture = next;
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
    throw new Error(`Native V8 aggregate target evidence collection failed.\n${failures.join("\n")}`);
  }
  console.log("Native V8 aggregate target evidence collection passed.");
}

function expectedTargetArchitecture(platform) {
  return platform === "windows" ? "x64" : "arm64-v8a";
}

function requireChoice(value, choices, label) {
  const text = requireString(value, label);
  if (!choices.includes(text)) {
    throw new Error(`${label} 必须是 ${choices.join(" 或 ")}。`);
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
    .find(candidate => candidate.includes("[jsbradge-startup-summary]") && candidate.includes("runtimeBackend=v8") && candidate.includes("runtimeKind=embedded-js"));
  if (!line) {
    throw new Error("启动日志缺少 runtimeBackend=v8 且 runtimeKind=embedded-js 的启动摘要。");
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

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
