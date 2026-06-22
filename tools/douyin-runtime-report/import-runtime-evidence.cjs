#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { buildDouyinRendererRuntimeGate } = require("./douyin-runtime-report.cjs");

const root = path.resolve(__dirname, "..", "..");

main();

function main() {
  const args = parseArgs(process.argv.slice(2));
  const inputPath = requireOption(args, "input");
  const outputPath = args.output || path.join(root, ".generated-checks", "douyin-renderer-runtime-evidence.imported.json");
  const manifestPath = args.manifest || path.join(root, "godot-js-bridge-demo", "build", "douyingame", "jsbradge.package.json");
  const consoleScreenshotPath = args["console-screenshot"] || "";

  const logs = readRuntimeLogs(inputPath);
  const manifest = readJson(manifestPath, "抖音包 manifest");
  const consoleScreenshot = consoleScreenshotPath
    ? readJson(consoleScreenshotPath, "抖音渲染截图/画面诊断")
    : null;
  const evidence = {
    schemaVersion: 1,
    evidenceSource: "douyin-devtools-console-import",
    generatedAt: new Date().toISOString(),
    inputPath: path.resolve(inputPath),
    packageSnapshot: { manifest },
    logs,
  };
  if (consoleScreenshot) {
    evidence.consoleScreenshot = consoleScreenshot;
  }

  const gate = buildDouyinRendererRuntimeGate({
    ...evidence,
    requireTypedAbiRuntimeObservation: Boolean(args["check-final"]),
  });
  evidence.importGate = gate;
  writeJson(outputPath, evidence);

  if (args["check-final"] && gate.status !== "passed") {
    throw new Error(`抖音 runtime evidence 导入未通过最终 gate：${gate.failures.join("；")}。已写出诊断文件：${outputPath}`);
  }
  console.log(`抖音 runtime evidence 已导入：${outputPath}`);
}

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      throw new Error(`不支持的位置参数：${token}`);
    }
    const key = token.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      parsed[key] = true;
      continue;
    }
    parsed[key] = next;
    index += 1;
  }
  return parsed;
}

function requireOption(args, name) {
  const value = args[name];
  if (!value || value === true) {
    throw new Error(`缺少必需参数 --${name}`);
  }
  return String(value);
}

function readRuntimeLogs(inputPath) {
  const text = fs.readFileSync(inputPath, "utf8");
  const parsedJson = tryParseJson(text);
  if (Array.isArray(parsedJson)) {
    return normalizeLogEntries(parsedJson);
  }
  if (parsedJson && Array.isArray(parsedJson.logs)) {
    return normalizeLogEntries(parsedJson.logs);
  }
  const logs = parseConsoleText(text);
  if (logs.length === 0) {
    throw new Error("没有从抖音控制台文本中解析到 [JsBradge][level][source] 日志。");
  }
  return logs;
}

function parseConsoleText(text) {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(parseConsoleLine)
    .filter(Boolean);
}

function parseConsoleLine(line) {
  const match = line.match(/\[JsBradge]\[([^\]]+)]\[([^\]]+)]\s+(\{.*)$/);
  if (!match) {
    return null;
  }
  const detail = JSON.parse(match[3]);
  return normalizeLogEntry({
    level: match[1],
    source: match[2],
    detail,
  });
}

function normalizeLogEntries(entries) {
  return entries.map(normalizeLogEntry).filter(Boolean);
}

function normalizeLogEntry(entry) {
  if (!entry || typeof entry !== "object") {
    return null;
  }
  const detail = entry.detail && typeof entry.detail === "object" ? entry.detail : {};
  const normalized = {
    level: String(entry.level || "info"),
    source: String(entry.source || "unknown"),
    detail,
  };
  const timestamp = Number(entry.timestamp ?? entry.time ?? detail.completedAt ?? detail.startedAt ?? NaN);
  if (Number.isFinite(timestamp)) {
    normalized.timestamp = timestamp;
  }
  if (entry.transport) {
    normalized.transport = String(entry.transport);
  } else {
    normalized.transport = "douyin-devtools-console";
  }
  return normalized;
}

function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readJson(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`缺少${label}文件：${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
