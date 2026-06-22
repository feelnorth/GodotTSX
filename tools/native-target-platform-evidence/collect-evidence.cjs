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
const {
  EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX,
  parseTypedBindingSmokeLine,
  renderTypedBindingSmokeRequirement,
  validateTypedBindingSmoke,
} = require("../commercial-final-acceptance-report/typed-binding-smoke-contract.cjs");
const { createEvidenceSourceAudit } = require("../evidence-source-audit/source-audit.cjs");
const { createPackagedExecutableEvidence } = require("../packaged-executable-evidence.cjs");

const root = path.resolve(__dirname, "..", "..");
const collectorPath = path.join(root, "tools", "native-target-platform-evidence", "collect-evidence.cjs");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.aggregate === true) {
      collectAllTargetEvidence();
      return;
    }
    const platform = requireChoice(options.platform, ["ios", "macos"], "--platform");
    const artifactPath = requireExistingFile(options.artifact, "--artifact");
    const startupLogPath = requireExistingFile(options.startupLog, "--startup-log");
    const deviceKind = requireString(options.deviceKind, "--device-kind");
    const deviceModel = requireString(options.deviceModel, "--device-model");
    const osVersion = requireString(options.osVersion, "--os-version");
    const runner = requireString(options.runner, "--runner");
    const targetArchitecture = options.targetArchitecture || expectedTargetArchitecture(platform);
    const targetLaunch = createTargetLaunchEvidence(options, platform);
    const outputDir = path.resolve(root, options.outputDir || ".generated-checks/native-target-platform-evidence/input");

    const logText = fs.readFileSync(startupLogPath, "utf8");
    const summaryLine = findStartupSummaryLine(logText);
    const tsDispatchSmoke = findTsDispatchSmoke(logText);
    const typedBindingSmoke = findTypedBindingSmoke(logText);

    const evidence = {
      schemaVersion: 1,
      templateOnly: false,
      platform,
      artifactKind: platform === "ios" ? "ipa" : "zip",
      exportCommand: platform === "ios"
        ? "npm run test:godot-ios-embedded-export"
        : "npm run test:godot-macos-embedded-export",
      targetArchitecture,
      artifact: {
        path: artifactPath,
        sha256: sha256File(artifactPath),
      },
      packagedExecutable: createPackagedExecutableEvidence({ platform, artifactPath }),
      startupDiagnostics: {
        launchMode: "target-launch",
        runtimeBackend: {
          engine: "quickjs-ng",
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
      manualDevice: {
        deviceKind,
        model: deviceModel,
        osVersion,
        runner,
      },
      targetLaunch,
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
    console.log(`原生目标平台证据已采集：${path.relative(root, outputPath)}`);
  } catch (error) {
    console.error(`原生目标平台证据采集失败：${error && error.message ? error.message : error}`);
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
      case "--device-kind":
        options.deviceKind = next;
        index += 1;
        break;
      case "--device-model":
        options.deviceModel = next;
        index += 1;
        break;
      case "--os-version":
        options.osVersion = next;
        index += 1;
        break;
      case "--runner":
        options.runner = next;
        index += 1;
        break;
      case "--target-architecture":
        options.targetArchitecture = next;
        index += 1;
        break;
      case "--target-launch-command":
        options.targetLaunchCommand = next;
        index += 1;
        break;
      case "--target-launch-arg":
        options.targetLaunchArgs = options.targetLaunchArgs || [];
        options.targetLaunchArgs.push(next);
        index += 1;
        break;
      case "--target-launch-cwd":
        options.targetLaunchCwd = next;
        index += 1;
        break;
      case "--target-launch-timeout-ms":
        options.targetLaunchTimeoutMs = next;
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
    path.join(root, "tools", "native-target-platform-evidence", "collect-ios-target-evidence.cjs"),
    path.join(root, "tools", "native-target-platform-evidence", "collect-macos-target-evidence.cjs"),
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
    throw new Error(`原生目标平台证据汇总采集失败。\n${failures.join("\n")}`);
  }
  console.log("原生目标平台证据汇总采集通过。");
}

function expectedTargetArchitecture(platform) {
  return platform === "ios" ? "arm64" : "universal";
}

function createTargetLaunchEvidence(options, platform) {
  const timeoutMs = Number(options.targetLaunchTimeoutMs || (platform === "ios" ? 120000 : 60000));
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error("--target-launch-timeout-ms 必须是正整数。");
  }
  return {
    command: requireString(options.targetLaunchCommand, "--target-launch-command"),
    args: Array.isArray(options.targetLaunchArgs) ? options.targetLaunchArgs.map(String) : [],
    cwd: path.resolve(root, requireString(options.targetLaunchCwd, "--target-launch-cwd")),
    timeoutMs,
  };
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

function findStartupSummaryLine(logText) {
  const line = logText
    .split(/\r?\n/)
    .find(candidate =>
      candidate.includes("[jsbradge-startup-summary]") &&
      candidate.includes("runtimeBackend=quickjs-ng") &&
      candidate.includes("runtimeKind=embedded-js") &&
      candidate.includes("dispatcherBackend=native-typed-binding")
    );
  if (!line) {
    throw new Error("启动日志缺少 runtimeBackend=quickjs-ng、runtimeKind=embedded-js 与 dispatcherBackend=native-typed-binding 的启动摘要。");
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

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
