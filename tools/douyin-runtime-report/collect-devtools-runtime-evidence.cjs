#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const { analyzeScreenshot } = require("../../tests/check-wechat-devtools-console-screenshot.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultProjectDir = path.join(root, "godot-js-bridge-demo", "build", "douyingame");
const defaultManifestPath = path.join(defaultProjectDir, "jsbradge.package.json");
const defaultManualDir = path.join(root, ".generated-checks", "manual");
const defaultConsoleOutputPath = path.join(defaultManualDir, "douyin-console.txt");
const defaultOutputPath = path.join(defaultManualDir, "douyin-renderer-runtime-evidence.json");

main().catch(error => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectDir = path.resolve(String(args.project || defaultProjectDir));
  const manifestPath = path.resolve(String(args.manifest || defaultManifestPath));
  const consoleOutputPath = path.resolve(String(args["console-output"] || defaultConsoleOutputPath));
  const outputPath = path.resolve(String(args.output || defaultOutputPath));
  const consoleScreenshotPath = args["console-screenshot"]
    ? path.resolve(String(args["console-screenshot"]))
    : "";
  const timeoutMs = positiveNumber(args["timeout-ms"], 30000);
  const requireFinal = Boolean(args["check-final"]);
  const reloadRuntime = Boolean(args.reload);

  assertProjectReady(projectDir, manifestPath);
  if (!args["skip-open"]) {
    openDouyinProject(projectDir);
  }

  const port = args["cdp-port"]
    ? Number(args["cdp-port"])
    : await waitForDouyinCdpPort(timeoutMs);
  assert.ok(Number.isInteger(port) && port > 0, `Invalid Douyin DevTools CDP port: ${args["cdp-port"]}`);

  const target = await waitForRuntimeTarget({
    port,
    projectDir,
    timeoutMs,
  });
  const consoleLines = await collectJsBradgeConsoleLines({
    target,
    timeoutMs,
    requireTypedAbiSmoke: requireFinal,
    reloadRuntime,
  });

  fs.mkdirSync(path.dirname(consoleOutputPath), { recursive: true });
  fs.writeFileSync(consoleOutputPath, `${consoleLines.join("\n")}\n`, "utf8");
  if (consoleScreenshotPath) {
    await captureRuntimeScreenshotReportWithRetry({
      port,
      projectDir,
      reportPath: consoleScreenshotPath,
      timeoutMs,
    });
  }

  importRuntimeEvidence({
    consoleOutputPath,
    manifestPath,
    consoleScreenshotPath,
    outputPath,
    requireFinal,
  });

  console.log(`Douyin DevTools runtime console written: ${relative(consoleOutputPath)}`);
  console.log(`Douyin renderer runtime evidence written: ${relative(outputPath)}`);
}

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      throw new Error(`Unsupported positional argument: ${token}`);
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

function assertProjectReady(projectDir, manifestPath) {
  assert.ok(fs.existsSync(projectDir), `Douyin project directory does not exist: ${projectDir}`);
  assert.ok(fs.statSync(projectDir).isDirectory(), `Douyin project path must be a directory: ${projectDir}`);
  assert.ok(fs.existsSync(path.join(projectDir, "project.config.json")), `Missing project.config.json: ${projectDir}`);
  assert.ok(fs.existsSync(manifestPath), `Missing jsbradge package manifest: ${manifestPath}`);
}

function openDouyinProject(projectDir) {
  const command = resolveOpenCommand(projectDir);
  const result = childProcess.spawnSync(command.file, command.args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0, `Failed to open Douyin project with ${command.file} ${command.args.join(" ")}`);
}

function resolveOpenCommand(projectDir) {
  const explicitCli = String(process.env.DOUYIN_MINIGAME_IDE_CLI || "").trim();
  if (explicitCli) {
    return {
      file: explicitCli,
      args: ["open", projectDir],
    };
  }
  return {
    file: process.platform === "win32" ? "npx.cmd" : "npx",
    args: ["-y", "tt-minigame-ide-cli", "open", projectDir],
  };
}

async function waitForDouyinCdpPort(timeoutMs) {
  const startedAt = Date.now();
  let lastPorts = [];
  while (Date.now() - startedAt < timeoutMs) {
    lastPorts = inspectDouyinCdpPorts();
    for (const port of lastPorts) {
      if (await canReadCdpList(port)) {
        return port;
      }
    }
    await delay(500);
  }
  throw new Error(`Could not find a live Douyin DevTools CDP port. Last inspected ports: ${lastPorts.join(", ") || "none"}`);
}

function inspectDouyinCdpPorts() {
  if (process.platform !== "win32") {
    return [];
  }
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    "Get-CimInstance Win32_Process |",
    "Where-Object { $_.CommandLine -match '@bytedminiprogram-ide' -and $_.CommandLine -match '--remote-debugging-port=' } |",
    "ForEach-Object { if ($_.CommandLine -match '--remote-debugging-port=(\\d+)') { $Matches[1] } }",
  ].join(" ");
  const result = childProcess.spawnSync("powershell.exe", ["-NoProfile", "-Command", script], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    return [];
  }
  return [...new Set(result.stdout.split(/\r?\n/).map(line => Number(line.trim())).filter(Number.isInteger))];
}

async function canReadCdpList(port) {
  try {
    const response = await fetchJson(`http://127.0.0.1:${port}/json/list`, 3000);
    return Array.isArray(response);
  } catch {
    return false;
  }
}

async function waitForRuntimeTarget({ port, projectDir, timeoutMs }) {
  const startedAt = Date.now();
  let lastTargets = [];
  while (Date.now() - startedAt < timeoutMs) {
    lastTargets = await fetchJson(`http://127.0.0.1:${port}/json/list`, 3000);
    const target = chooseRuntimeTarget(lastTargets, projectDir);
    if (target) {
      return target;
    }
    await delay(500);
  }
  const titles = Array.isArray(lastTargets)
    ? lastTargets.map(target => `${target.type || "unknown"}:${target.title || target.url || target.id}`).join("; ")
    : "unreadable";
  throw new Error(`Could not find Douyin microgame CDP target. Last targets: ${titles}`);
}

function chooseRuntimeTarget(targets, projectDir) {
  if (!Array.isArray(targets)) {
    return null;
  }
  const normalizedProject = normalizePathForMatch(projectDir);
  const scored = targets
    .filter(target => target && target.webSocketDebuggerUrl)
    .map(target => ({
      target,
      score: scoreTarget(target, normalizedProject),
    }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored[0] ? scored[0].target : null;
}

function scoreTarget(target, normalizedProject) {
  const haystack = normalizePathForMatch([
    target.type,
    target.title,
    target.url,
    target.description,
  ].filter(Boolean).join(" "));
  let score = 0;
  if (/openapplicationtype["':=\s]+microgame/i.test(haystack)) score += 120;
  if (/miniapp\s+webview/i.test(haystack)) score += 100;
  if (/microgame|miniapp-page|simulator-page|workbench/i.test(haystack)) score += 10;
  if (normalizedProject && haystack.includes(normalizedProject)) score += 20;
  if (/workbench/i.test(haystack)) score -= 60;
  if (/front-page|#\/projects/i.test(haystack)) score -= 30;
  return score;
}

async function collectJsBradgeConsoleLines({ target, timeoutMs, requireTypedAbiSmoke, reloadRuntime }) {
  const webSocket = await openWebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const lines = [];
  let nextId = 1;
  let sawTypedAbiSmoke = false;
  let closed = false;

  try {
    webSocket.addEventListener("message", event => {
      const message = JSON.parse(String(event.data));
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
        return;
      }
      for (const line of extractConsoleLines(message)) {
        if (!line.includes("[JsBradge]")) {
          continue;
        }
        lines.push(line);
        if (line.includes("[typed-abi-smoke-passed]")) {
          sawTypedAbiSmoke = true;
        }
      }
    });

    await sendCdpCommand("Runtime.enable");
    await sendCdpCommand("Log.enable");
    await sendCdpCommand("Page.enable").catch(() => null);
    if (reloadRuntime) {
      await sendCdpCommand("Page.addScriptToEvaluateOnNewDocument", {
        source: createRuntimeEvidenceInjectionScript(),
      });
      await sendCdpCommand("Page.reload", { ignoreCache: true });
    }

    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (!requireTypedAbiSmoke && lines.length > 0) {
        return lines;
      }
      if (requireTypedAbiSmoke && sawTypedAbiSmoke) {
        return lines;
      }
      await delay(100);
    }

    if (requireTypedAbiSmoke) {
      throw new Error(`Douyin DevTools console did not emit [typed-abi-smoke-passed] within ${timeoutMs} ms.`);
    }
    if (lines.length === 0) {
      throw new Error(`Douyin DevTools console did not emit any [JsBradge] logs within ${timeoutMs} ms.`);
    }
    return lines;
  } finally {
    closed = true;
    try {
      webSocket.close();
    } catch {
      // ignore close errors
    }
  }

  function sendCdpCommand(method, params = {}) {
    if (closed) {
      return Promise.reject(new Error("CDP websocket is already closed."));
    }
    const id = nextId++;
    webSocket.send(JSON.stringify({ id, method, params }));
    return new Promise(resolve => pending.set(id, resolve));
  }
}

async function captureRuntimeScreenshotReportWithRetry({ port, projectDir, reportPath, timeoutMs }) {
  const deadline = Date.now() + Math.min(Math.max(Number(timeoutMs || 0), 10000), 30000);
  let attempt = 0;
  let lastError = null;
  while (Date.now() < deadline) {
    attempt += 1;
    try {
      const target = await waitForRuntimeTarget({
        port,
        projectDir,
        timeoutMs,
      });
      await delay(Math.min(400 * attempt, 1500));
      await captureRuntimeScreenshotReport({
        target,
        reportPath,
        timeoutMs,
      });
      return;
    } catch (error) {
      lastError = error;
      await delay(Math.min(700 * attempt, 2500));
    }
  }
  throw lastError || new Error("Failed to capture Douyin runtime screenshot.");
}

async function captureRuntimeScreenshotReport({ target, reportPath, timeoutMs }) {
  const webSocket = await openWebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 1;
  let closed = false;
  try {
    webSocket.addEventListener("message", event => {
      const message = JSON.parse(String(event.data));
      if (message.id && pending.has(message.id)) {
        pending.get(message.id).resolve(message);
        pending.delete(message.id);
      }
    });
    webSocket.addEventListener("close", () => {
      rejectPendingCdpCommands(new Error("CDP websocket closed while capturing Douyin screenshot."));
    });
    webSocket.addEventListener("error", event => {
      rejectPendingCdpCommands(new Error(`CDP websocket error while capturing Douyin screenshot: ${event.message || "unknown error"}`));
    });
    await sendCdpCommand("Page.enable").catch(() => null);
    const response = await sendCdpCommand("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
    });
    const data = response && response.result && typeof response.result.data === "string"
      ? response.result.data
      : "";
    assert.ok(data, "Douyin CDP Page.captureScreenshot did not return PNG data.");
    const pngPath = resolveScreenshotPngPath(reportPath);
    fs.mkdirSync(path.dirname(pngPath), { recursive: true });
    fs.writeFileSync(pngPath, Buffer.from(data, "base64"));
    const report = analyzeScreenshot(pngPath, {
      visualMode: "godot-basketball-commercial",
      requireDevToolsWindow: false,
    });
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(
      reportPath,
      `${JSON.stringify({
        status: report.status,
        source: "douyin-cdp-page-capture-screenshot",
        report,
      }, null, 2)}\n`,
      "utf8",
    );
    if (report.status !== "passed" || report.godotBasketballScenePresent !== true) {
      throw new Error(
        `Douyin screenshot diagnostic did not capture the commercial basketball scene: status=${report.status}, basketball=${report.godotBasketballScenePresent}.`,
      );
    }
  } finally {
    closed = true;
    try {
      webSocket.close();
    } catch {
      // ignore close errors
    }
  }

  function sendCdpCommand(method, params = {}) {
    if (closed) {
      return Promise.reject(new Error("CDP websocket is already closed."));
    }
    const id = nextId++;
    webSocket.send(JSON.stringify({ id, method, params }));
    const commandTimeoutMs = Math.min(Math.max(Number(timeoutMs || 0), 5000), 15000);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timed out waiting for CDP ${method} response after ${commandTimeoutMs} ms.`));
      }, commandTimeoutMs);
      pending.set(id, {
        resolve: message => {
          clearTimeout(timer);
          resolve(message);
        },
        reject: error => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
  }

  function rejectPendingCdpCommands(error) {
    for (const [id, command] of pending.entries()) {
      pending.delete(id);
      command.reject(error);
    }
  }
}

function resolveScreenshotPngPath(reportPath) {
  if (/\.json$/i.test(reportPath)) {
    return reportPath.replace(/\.json$/i, ".png");
  }
  return `${reportPath}.png`;
}

function extractConsoleLines(message) {
  if (message.method === "Runtime.consoleAPICalled") {
    const args = Array.isArray(message.params && message.params.args) ? message.params.args : [];
    return args.flatMap(arg => {
      if (!arg) return [];
      if (typeof arg.value === "string") return [arg.value];
      if (typeof arg.description === "string") return [arg.description];
      return [];
    });
  }
  if (message.method === "Log.entryAdded") {
    const text = message.params && message.params.entry && message.params.entry.text;
    return typeof text === "string" ? [text] : [];
  }
  return [];
}

function createRuntimeEvidenceInjectionScript() {
  return `(() => {
  const root = typeof globalThis !== "undefined" ? globalThis : this;
  root.__jsbradgeRuntimeLogSession = root.__jsbradgeRuntimeLogSession || "douyin-cdp-evidence";
  root.__jsbradgeDebugRuntimeLogs = true;
  root.__jsbradgeForceTypedAbiSmoke = true;
})();`;
}

function openWebSocket(url) {
  return new Promise((resolve, reject) => {
    const webSocket = new WebSocket(url);
    const timer = setTimeout(() => {
      reject(new Error(`Timed out connecting CDP websocket: ${url}`));
      try {
        webSocket.close();
      } catch {
        // ignore close errors
      }
    }, 5000);
    webSocket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve(webSocket);
    }, { once: true });
    webSocket.addEventListener("error", event => {
      clearTimeout(timer);
      reject(new Error(`Failed to connect CDP websocket: ${url}; ${event.message || "unknown error"}`));
    }, { once: true });
  });
}

function importRuntimeEvidence({ consoleOutputPath, manifestPath, consoleScreenshotPath, outputPath, requireFinal }) {
  const args = [
    "tools/douyin-runtime-report/import-runtime-evidence.cjs",
    "--input",
    consoleOutputPath,
    "--manifest",
    manifestPath,
    "--output",
    outputPath,
  ];
  if (consoleScreenshotPath) {
    args.push("--console-screenshot", consoleScreenshotPath);
  }
  if (requireFinal) {
    args.push("--check-final");
  }
  const result = childProcess.spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

async function fetchJson(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === "https:" ? https : http;
    const request = client.get(parsed, response => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => {
        body += chunk;
      });
      response.on("end", () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`${url} returned HTTP ${response.statusCode}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(new Error(`${url} did not return JSON: ${error.message}`));
        }
      });
    });
    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error(`${url} timed out after ${timeoutMs} ms`));
    });
    request.on("error", reject);
  });
}

function normalizePathForMatch(value) {
  return decodeURIComponent(String(value || ""))
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .toLowerCase();
}

function positiveNumber(value, fallback) {
  if (value === undefined || value === true) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Expected a positive number, got ${value}`);
  }
  return parsed;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}
