#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const EXPECTED_TS_SMOKE_EVENT = "basketball-shoot";
const EXPECTED_TS_SMOKE_HANDLER = "BasketballController.onPointerPressed";

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const platform = requireChoice(options.platform, ["ios", "macos"], "--platform");
    const artifactPath = requireExistingFile(options.artifact, "--artifact");
    const startupLogPath = requireExistingFile(options.startupLog, "--startup-log");
    const deviceKind = requireString(options.deviceKind, "--device-kind");
    const deviceModel = requireString(options.deviceModel, "--device-model");
    const osVersion = requireString(options.osVersion, "--os-version");
    const runner = requireString(options.runner, "--runner");
    const targetArchitecture = options.targetArchitecture || expectedTargetArchitecture(platform);
    const outputDir = path.resolve(root, options.outputDir || ".generated-checks/native-target-platform-evidence/input");

    const logText = fs.readFileSync(startupLogPath, "utf8");
    const summaryLine = findStartupSummaryLine(logText);
    const tsDispatchSmoke = findTsDispatchSmoke(logText);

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
      startupDiagnostics: {
        launchMode: "target-launch",
        runtimeBackend: {
          engine: "quickjs-ng",
          runtimeKind: "embedded-js",
        },
      },
      tsDispatchSmoke,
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
    };

    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `${platform}.json`);
    fs.writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
    console.log(`Native target platform evidence collected: ${path.relative(root, outputPath)}`);
  } catch (error) {
    console.error(`Native target platform evidence collection failed: ${error && error.message ? error.message : error}`);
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
      case "--output-dir":
        options.outputDir = next;
        index += 1;
        break;
      default:
        throw new Error(`未知参数：${arg}`);
    }
  }
  return options;
}

function expectedTargetArchitecture(platform) {
  return platform === "ios" ? "arm64" : "universal";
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
    .find(candidate => candidate.includes("[jsbradge-startup-summary]") && candidate.includes("runtimeBackend=quickjs-ng") && candidate.includes("runtimeKind=embedded-js"));
  if (!line) {
    throw new Error("启动日志缺少 runtimeBackend=quickjs-ng 且 runtimeKind=embedded-js 的启动摘要。");
  }
  return line;
}

function findTsDispatchSmoke(logText) {
  const line = logText
    .split(/\r?\n/)
    .find(candidate => candidate.includes("[jsbradge-ts-dispatch-smoke]"));
  if (!line) {
    throw new Error("启动日志缺少 TS dispatch smoke。");
  }
  const ok = /(?:^|\s)ok=true(?:\s|$)/.test(line);
  const event = extractToken(line, "event");
  const handler = extractToken(line, "handler");
  if (!ok || event !== EXPECTED_TS_SMOKE_EVENT || handler !== EXPECTED_TS_SMOKE_HANDLER) {
    throw new Error(`TS dispatch smoke 必须证明 ${EXPECTED_TS_SMOKE_EVENT} 进入 ${EXPECTED_TS_SMOKE_HANDLER}。`);
  }
  return {
    ok: true,
    event,
    observedTsHandler: handler,
  };
}

function extractToken(line, key) {
  const match = line.match(new RegExp(`(?:^|\\s)${key}=([^\\s]+)`));
  return match ? match[1] : "";
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
