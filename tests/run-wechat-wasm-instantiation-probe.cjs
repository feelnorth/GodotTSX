const assert = require("assert");
const childProcess = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const zlib = require("zlib");
const Connection = require("miniprogram-automator/out/Connection").default;
const MiniProgram = require("miniprogram-automator/out/MiniProgram").default;

const { resolveWechatDevToolsCli } = require("../tools/wechat-devtools/resolve-wechat-devtools.cjs");

const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks");
const probeDir = path.join(outputDir, "wechat-wasm-instantiation-probe");
const outputPath = path.join(outputDir, "wechat-wasm-instantiation-probe.json");
const defaultRemoteOutputDir = "E:\\work\\hotupdate\\godottsx\\wasm-probe";
const defaultRemoteBaseUrl = "http://127.0.0.1:8999/hotupdate/godottsx/wasm-probe";
const emptyWasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

async function main() {
  const appid = resolveRequiredEnv("WECHAT_MINIGAME_APPID");
  const session = `wasm-probe-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const logs = [];
  const seenLogs = new Set();
  const server = await createProbeLogServer(logs, seenLogs);
  const remoteOutputDir = (process.env.WECHAT_WASM_PROBE_REMOTE_OUTPUT_DIR || defaultRemoteOutputDir).trim();
  let remoteBaseUrl = (process.env.WECHAT_WASM_PROBE_REMOTE_BASE_URL || defaultRemoteBaseUrl).trim().replace(/\/+$/, "");
  let miniProgram = null;
  let cliPath = "";
  const result = {
    status: "running",
    appid,
    session,
    probeDir,
    remoteOutputDir,
    remoteBaseUrl,
    runtimeLogEndpoint: server.logEndpoint,
    logs,
    results: [],
    startedAt: new Date().toISOString(),
    boundary:
      "This probe validates WXWebAssembly.instantiate source acceptance in WeChat DevTools only. It does not validate Godot runtime, third-party loader behavior, device runtime, upload review, or production CDN policy.",
  };

  try {
    fs.mkdirSync(outputDir, { recursive: true });
    writeRemoteWasmAssets(remoteOutputDir);
    result.remoteHttpProbe = await probeRemoteAssets(remoteBaseUrl).catch(error => ({
      ok: false,
      error: normalizeError(error),
    }));
    if (!result.remoteHttpProbe.ok) {
      remoteBaseUrl = server.assetBaseUrl;
      result.remoteBaseUrl = remoteBaseUrl;
      result.remoteHttpFallback = "local-probe-server";
    }
    writeProbeProject({
      appid,
      session,
      logEndpoint: server.logEndpoint,
      remoteBaseUrl,
    });
    writeResult(result);

    const resolved = resolveWechatDevToolsCli();
    cliPath = resolved.cliPath;
    result.cliPath = cliPath;
    stopDevToolsProcesses(cliPath);
    await delay(Number(process.env.WECHAT_WASM_PROBE_PRE_LAUNCH_WAIT_MS || 2000));

    const launched = await launchMiniProgram(cliPath);
    miniProgram = launched.miniProgram;
    result.automationCommand = launched.command;
    result.automationOutput = launched.output;
    attachAutomatorLogListeners(miniProgram, logs, seenLogs);
    if ((process.env.WECHAT_WASM_PROBE_CHECK_VERSION || "0").trim() === "1") {
      result.checkVersion = await withTimeout(
        miniProgram.checkVersion().then(() => ({ ok: true })),
        Number(process.env.WECHAT_WASM_PROBE_RPC_TIMEOUT_MS || 15000),
        "Timed out calling WeChat automator checkVersion.",
      ).catch(error => ({
        ok: false,
        error: normalizeError(error),
      }));
    } else {
      result.checkVersion = {
        ok: false,
        skipped: true,
        reason: "HTTP runtime logs are authoritative for this probe; DevTools automator RPC can hang while the game is already running.",
      };
    }
    writeResult(result);

    const state = await waitForProbeComplete(miniProgram, logs, seenLogs, Number(process.env.WECHAT_WASM_PROBE_WAIT_MS || 120000));
    result.status = "completed";
    result.completedAt = new Date().toISOString();
    result.results = Array.isArray(state.results) ? state.results : [];
    result.runtimeState = state;
    result.logs = logs;
    writeResult(result);

    await closeMiniProgram(miniProgram, cliPath);
    miniProgram = null;
    console.log(`WeChat WASM instantiation probe completed. See ${outputPath}`);
  } catch (error) {
    result.status = "failed";
    result.error = normalizeError(error);
    if (miniProgram) {
      result.runtimeState = await readProbeState(miniProgram).catch(readError => ({
        evaluateError: normalizeError(readError),
      }));
    }
    writeResult(result);
    throw error;
  } finally {
    if (miniProgram) {
      await closeMiniProgram(miniProgram, cliPath);
    }
    await server.close();
  }
}

function resolveRequiredEnv(name) {
  const value = (process.env[name] || "").trim();
  if (!value) {
    throw new Error(`${name} is required.`);
  }
  return value;
}

function writeRemoteWasmAssets(remoteOutputDir) {
  fs.mkdirSync(remoteOutputDir, { recursive: true });
  fs.writeFileSync(path.join(remoteOutputDir, "remote.wasm"), emptyWasm);
  fs.writeFileSync(path.join(remoteOutputDir, "remote.wasm.br"), zlib.brotliCompressSync(emptyWasm));
}

function writeProbeProject(options) {
  fs.rmSync(probeDir, { recursive: true, force: true });
  fs.mkdirSync(probeDir, { recursive: true });
  fs.writeFileSync(path.join(probeDir, "local.wasm"), emptyWasm);
  fs.writeFileSync(path.join(probeDir, "local.wasm.br"), zlib.brotliCompressSync(emptyWasm));
  writeJson(path.join(probeDir, "game.json"), {
    deviceOrientation: "portrait",
    showStatusBar: false,
  });
  writeJson(path.join(probeDir, "project.config.json"), {
    description: "Generated by GodotTSX to probe WXWebAssembly source acceptance.",
    compileType: "game",
    appid: options.appid,
    projectname: "godottsx-wasm-probe",
    libVersion: "3.4.10",
    setting: {
      urlCheck: false,
      es6: true,
      enhance: true,
      postcss: true,
      minified: false,
      minifyWXSS: false,
      newFeature: false,
      coverView: true,
      nodeModules: false,
      autoAudits: false,
      showShadowRootInWxmlPanel: true,
      scopeDataCheck: false,
      uglifyFileName: false,
      checkInvalidKey: true,
      checkSiteMap: true,
      uploadWithSourceMap: true,
      compileHotReLoad: false,
      lazyloadPlaceholderEnable: false,
      useMultiFrameRuntime: false,
      useApiHook: false,
      useApiHostProcess: false,
      babelSetting: {
        ignore: [],
        disablePlugins: [],
        outputPath: "",
      },
      useIsolateContext: false,
      userConfirmedUseIsolateContext: true,
      userConfirmedBundleSwitch: false,
      packNpmManually: false,
      packNpmRelationList: [],
      disableUseStrict: false,
      showES6CompileOption: false,
      useCompilerPlugins: false,
      ignoreUploadUnusedFiles: true,
      ignoreDevUnusedFiles: true,
      condition: false,
    },
    condition: {},
    packOptions: {
      ignore: [],
      include: [],
    },
    editorSetting: {
      tabIndent: "insertSpaces",
      tabSize: 2,
    },
  });
  fs.writeFileSync(
    path.join(probeDir, "game.js"),
    createProbeGameJs({
      session: options.session,
      logEndpoint: options.logEndpoint,
      remoteBaseUrl: options.remoteBaseUrl,
    }),
    "utf8",
  );
}

function createProbeGameJs(options) {
  return `"use strict";

const root = typeof GameGlobal !== "undefined" ? GameGlobal : typeof globalThis !== "undefined" ? globalThis : this;
const logEndpoint = ${JSON.stringify(options.logEndpoint)};
const remoteBaseUrl = ${JSON.stringify(options.remoteBaseUrl)};
const session = ${JSON.stringify(options.session)};
const logs = [];
const results = [];

root.__wasmProbeLogs = logs;
root.__wasmProbeResults = results;
root.__wasmProbeDone = false;

function emit(level, source, detail) {
  const entry = {
    level,
    source,
    detail,
    session,
    timestamp: Date.now(),
  };
  logs.push(entry);
  try {
    const method = level === "error" ? "error" : level === "warn" ? "warn" : "log";
    console[method]("[wasm-probe]", source, detail);
  } catch (error) {}
  try {
    if (wx && typeof wx.request === "function") {
      wx.request({
        url: logEndpoint,
        method: "POST",
        header: { "content-type": "application/json" },
        data: entry,
        fail() {},
      });
    }
  } catch (error) {}
  return entry;
}

function normalizeError(error) {
  return {
    name: error && error.name ? String(error.name) : "",
    message: error && error.message ? String(error.message) : String(error),
    stack: error && error.stack ? String(error.stack) : "",
  };
}

function describeSource(source) {
  if (typeof source === "string") {
    return source;
  }
  if (source instanceof ArrayBuffer) {
    return "ArrayBuffer(" + source.byteLength + ")";
  }
  if (ArrayBuffer.isView(source)) {
    return source.constructor.name + "(" + source.byteLength + ")";
  }
  return Object.prototype.toString.call(source);
}

function withTimeout(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label + " timed out after " + timeoutMs + "ms")), timeoutMs);
    Promise.resolve(promise)
      .then(value => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(error => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

function instantiate(source) {
  if (!root.WXWebAssembly || typeof root.WXWebAssembly.instantiate !== "function") {
    throw new Error("WXWebAssembly.instantiate is unavailable.");
  }
  return withTimeout(root.WXWebAssembly.instantiate(source, {}), 12000, "WXWebAssembly.instantiate " + describeSource(source));
}

function requestArrayBuffer(url) {
  return new Promise((resolve, reject) => {
    wx.request({
      url,
      responseType: "arraybuffer",
      success(result) {
        if ((result.statusCode || 200) >= 400) {
          reject(new Error("wx.request status " + result.statusCode + " for " + url));
          return;
        }
        resolve(result.data);
      },
      fail: reject,
    });
  });
}

function downloadFile(url) {
  return new Promise((resolve, reject) => {
    wx.downloadFile({
      url,
      success(result) {
        if ((result.statusCode || 200) >= 400) {
          reject(new Error("wx.downloadFile status " + result.statusCode + " for " + url));
          return;
        }
        resolve(result.tempFilePath || result.filePath);
      },
      fail: reject,
    });
  });
}

function saveFile(tempFilePath) {
  return new Promise((resolve, reject) => {
    if (!wx.saveFile) {
      reject(new Error("wx.saveFile is unavailable."));
      return;
    }
    wx.saveFile({
      tempFilePath,
      success(result) {
        resolve(result.savedFilePath);
      },
      fail: reject,
    });
  });
}

async function runCase(id, prepareSource) {
  emit("info", "case-start", { id });
  const startedAt = Date.now();
  try {
    const source = await prepareSource();
    const instantiateResult = await instantiate(source);
    const entry = {
      id,
      status: "passed",
      source: describeSource(source),
      durationMs: Date.now() - startedAt,
      resultKeys: instantiateResult ? Object.keys(instantiateResult).sort() : [],
    };
    results.push(entry);
    emit("info", "case-pass", entry);
    return entry;
  } catch (error) {
    const entry = {
      id,
      status: "failed",
      durationMs: Date.now() - startedAt,
      error: normalizeError(error),
    };
    results.push(entry);
    emit("error", "case-fail", entry);
    return entry;
  }
}

(async function runProbe() {
  emit("info", "probe-start", {
    hasWXWebAssembly: Boolean(root.WXWebAssembly),
    remoteBaseUrl,
  });
  const remoteWasm = remoteBaseUrl + "/remote.wasm";
  const remoteWasmBr = remoteBaseUrl + "/remote.wasm.br";
  const cases = [
    ["package-wasm", () => "local.wasm"],
    ["package-wasm-br", () => "local.wasm.br"],
    ["http-wasm-url", () => remoteWasm],
    ["http-wasm-br-url", () => remoteWasmBr],
    ["request-arraybuffer-wasm", () => requestArrayBuffer(remoteWasm)],
    ["request-arraybuffer-wasm-br", () => requestArrayBuffer(remoteWasmBr)],
    ["download-temp-wasm", () => downloadFile(remoteWasm)],
    ["download-temp-wasm-br", () => downloadFile(remoteWasmBr)],
    ["download-save-wasm", async () => saveFile(await downloadFile(remoteWasm))],
    ["download-save-wasm-br", async () => saveFile(await downloadFile(remoteWasmBr))],
  ];
  for (const item of cases) {
    await runCase(item[0], item[1]);
  }
  root.__wasmProbeDone = true;
  emit("info", "probe-complete", {
    results,
  });
})().catch(error => {
  root.__wasmProbeDone = true;
  emit("error", "probe-error", normalizeError(error));
});
`;
}

function createProbeLogServer(logs, seenLogs) {
  const wasmBr = zlib.brotliCompressSync(emptyWasm);
  const server = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/probe-log") {
      receiveProbeLogRequest(request, response, logs, seenLogs);
      return;
    }
    if ((request.method === "GET" || request.method === "HEAD") && request.url === "/assets/remote.wasm") {
      serveBytes(request, response, emptyWasm, "application/wasm");
      return;
    }
    if ((request.method === "GET" || request.method === "HEAD") && request.url === "/assets/remote.wasm.br") {
      serveBytes(request, response, wasmBr, "application/wasm");
      return;
    }
    response.writeHead(404);
    response.end("not found");
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const baseUrl = `http://127.0.0.1:${address.port}`;
      resolve({
        logEndpoint: `${baseUrl}/probe-log`,
        assetBaseUrl: `${baseUrl}/assets`,
        close() {
          return new Promise(closeResolve => server.close(closeResolve));
        },
      });
    });
  });
}

function receiveProbeLogRequest(request, response, logs, seenLogs) {
  let body = "";
  request.setEncoding("utf8");
  request.on("data", chunk => {
    body += chunk;
    if (body.length > 1024 * 1024) {
      request.destroy();
    }
  });
  request.on("end", () => {
    try {
      pushLog(logs, seenLogs, JSON.parse(body || "{}"), "http-probe-log");
    } catch {
      pushLog(logs, seenLogs, { level: "error", source: "probe-log-parser", detail: body }, "http-probe-log");
    }
    response.writeHead(204);
    response.end();
  });
}

function serveBytes(request, response, bytes, contentType) {
  response.writeHead(200, {
    "content-type": contentType,
    "content-length": bytes.length,
    "cache-control": "no-store",
  });
  if (request.method !== "HEAD") {
    response.end(bytes);
  } else {
    response.end();
  }
}

async function probeRemoteAssets(remoteBaseUrl) {
  const wasm = await httpGetBuffer(`${remoteBaseUrl}/remote.wasm`);
  const wasmBr = await httpGetBuffer(`${remoteBaseUrl}/remote.wasm.br`);
  assert.deepStrictEqual(Array.from(wasm), Array.from(emptyWasm));
  assert.ok(wasmBr.length > 0);
  return {
    ok: true,
    wasmBytes: wasm.length,
    wasmBrBytes: wasmBr.length,
  };
}

function httpGetBuffer(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, response => {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => {
        const body = Buffer.concat(chunks);
        if ((response.statusCode || 0) >= 400) {
          reject(new Error(`HTTP ${response.statusCode} for ${url}: ${body.toString("utf8").slice(0, 200)}`));
          return;
        }
        resolve(body);
      });
    });
    request.on("error", reject);
    request.setTimeout(5000, () => request.destroy(new Error(`HTTP probe timed out: ${url}`)));
  });
}

async function launchMiniProgram(cliPath) {
  const autoPort = Number(process.env.WECHAT_WASM_PROBE_AUTOMATOR_PORT || 9433);
  const timeoutMs = Number(process.env.WECHAT_WASM_PROBE_LAUNCH_TIMEOUT_MS || 120000);
  const command = createCommand(cliPath, [
    "auto",
    "--project",
    probeDir,
    "--auto-port",
    String(autoPort),
    "--trust-project",
    "--lang",
    "zh",
    "--disable-gpu",
  ]);
  const output = [];
  let processError = null;
  const child = childProcess.spawn(command.file, command.args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: false,
  });
  child.stdout.on("data", chunk => output.push(String(chunk)));
  child.stderr.on("data", chunk => output.push(String(chunk)));
  child.on("error", error => {
    processError = error;
  });

  const startedAt = Date.now();
  while (Date.now() - startedAt <= timeoutMs) {
    if (processError) {
      throw processError;
    }
    try {
      const connection = await Connection.create(`ws://127.0.0.1:${autoPort}`);
      return {
        miniProgram: new MiniProgram(connection),
        command: formatCommand(command),
        output,
      };
    } catch {
      await delay(1000);
    }
  }
  throw new Error(
    [
      `Failed connecting to WeChat automator ws://127.0.0.1:${autoPort}.`,
      `Command: ${formatCommand(command)}`,
      "CLI output:",
      output.join(""),
    ].join("\n"),
  );
}

function attachAutomatorLogListeners(miniProgram, logs, seenLogs) {
  miniProgram.addListener("console", entry => {
    pushLog(
      logs,
      seenLogs,
      {
        level: inferAutomatorLogLevel(entry),
        source: "automator.console",
        detail: normalizeDetail(entry),
        timestamp: Date.now(),
      },
      "automator-console",
    );
  });
  miniProgram.addListener("exception", entry => {
    pushLog(
      logs,
      seenLogs,
      {
        level: "error",
        source: "automator.exception",
        detail: normalizeDetail(entry),
        timestamp: Date.now(),
      },
      "automator-exception",
    );
  });
  miniProgram.send("App.enableLog").catch(() => null);
}

async function waitForProbeComplete(miniProgram, logs, seenLogs, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt <= timeoutMs) {
    const completedFromLogs = readProbeCompleteFromLogs(logs);
    if (completedFromLogs) {
      return completedFromLogs;
    }
    writeResult({
      status: "running",
      probeDir,
      outputPath,
      logs,
      waitingFor: "probe-complete-http-log",
    });
    await delay(500);
  }
  throw new Error(`Timed out waiting for WeChat WASM probe. See ${outputPath}`);
}

function readProbeCompleteFromLogs(logs) {
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    const entry = logs[index];
    if (!entry || entry.source !== "probe-complete") {
      continue;
    }
    const detail = entry.detail || {};
    return {
      done: true,
      results: Array.isArray(detail.results) ? detail.results : [],
      logs: logs.slice(-200),
      completedFrom: entry.transport || "log",
    };
  }
  return null;
}

async function readProbeState(miniProgram) {
  return miniProgram.evaluate(function readWasmProbeState() {
    const root = typeof GameGlobal !== "undefined" ? GameGlobal : typeof globalThis !== "undefined" ? globalThis : this;
    return {
      done: Boolean(root.__wasmProbeDone),
      results: Array.isArray(root.__wasmProbeResults) ? root.__wasmProbeResults.slice() : [],
      logs: Array.isArray(root.__wasmProbeLogs) ? root.__wasmProbeLogs.slice(-200) : [],
      hasWXWebAssembly: Boolean(root.WXWebAssembly),
    };
  });
}

function pushLog(logs, seenLogs, entry, transport) {
  const normalized = {
    level: entry && entry.level ? String(entry.level) : "info",
    source: entry && entry.source ? String(entry.source) : transport,
    detail: normalizeDetail(entry && Object.prototype.hasOwnProperty.call(entry, "detail") ? entry.detail : entry),
    timestamp: Number(entry && entry.timestamp) || Date.now(),
    transport,
  };
  const key = `${normalized.source}|${normalized.timestamp}|${JSON.stringify(normalized.detail)}`;
  if (seenLogs.has(key)) {
    return;
  }
  seenLogs.add(key);
  logs.push(normalized);
}

function inferAutomatorLogLevel(entry) {
  const text = JSON.stringify(entry || {});
  if (/error|exception|TypeError|ReferenceError|SyntaxError|Cannot set property|failed/i.test(text)) {
    return "error";
  }
  if (/warn|warning/i.test(text)) {
    return "warn";
  }
  return "info";
}

function normalizeDetail(value, depth = 0, seen = new WeakSet()) {
  if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return normalizeError(value);
  }
  if (depth >= 4) {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map(item => normalizeDetail(item, depth + 1, seen));
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    const result = {};
    for (const key of Object.keys(value).slice(0, 30)) {
      try {
        result[key] = normalizeDetail(value[key], depth + 1, seen);
      } catch {
        result[key] = "[Unreadable]";
      }
    }
    return result;
  }
  return String(value);
}

async function closeMiniProgram(miniProgram, cliPath) {
  try {
    if (miniProgram && typeof miniProgram.close === "function") {
      await Promise.race([miniProgram.close(), delay(5000)]);
    }
  } catch {}
  if (cliPath) {
    try {
      runCli(cliPath, ["close", "--project", probeDir, "--lang", "zh"], { timeoutMs: 30000 });
    } catch {}
  }
}

function stopDevToolsProcesses(cliPath) {
  const devtoolsRoot = cliPath ? path.dirname(cliPath) : "";
  const devtoolsRootLiteral = quotePowerShellString(devtoolsRoot);
  childProcess.spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      [
        `$devtoolsRoot = ${devtoolsRootLiteral}`,
        "Get-Process -ErrorAction SilentlyContinue | Where-Object {",
        "  try {",
        "    $_.ProcessName -eq 'wechatdevtools' -or",
        "      $_.ProcessName -eq 'wxfilewatcher_x64' -or",
        "      ($_.ProcessName -eq 'WeChatAppEx' -and $_.Path -and $_.Path -like '*RadiumWMPF*') -or",
        "      ($devtoolsRoot -and $_.Path -and $_.Path.StartsWith($devtoolsRoot, [System.StringComparison]::OrdinalIgnoreCase))",
        "  } catch {",
        "    $false",
        "  }",
        "} | Stop-Process -Force",
      ].join("\n"),
    ],
    {
      cwd: root,
      encoding: "utf8",
      stdio: "ignore",
      timeout: 30000,
      windowsHide: true,
    },
  );
}

function runCli(cliPath, args, options = {}) {
  const command = createCommand(cliPath, args);
  const result = childProcess.spawnSync(command.file, command.args, {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    timeout: options.timeoutMs || 120000,
    windowsHide: false,
  });
  const output = [result.stdout, result.stderr].filter(Boolean).join("\n");
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`WeChat DevTools CLI failed (${result.status}): ${formatCommand(command)}\n${output}`);
  }
  return {
    status: result.status,
    output,
  };
}

function createCommand(cliPath, args) {
  if (process.platform === "win32" && /\.bat$/i.test(cliPath)) {
    const devtoolsRoot = path.dirname(cliPath);
    const nodePath = path.join(devtoolsRoot, "node.exe");
    const cliJsPath = path.join(devtoolsRoot, "cli.js");
    if (fs.existsSync(nodePath) && fs.existsSync(cliJsPath)) {
      return {
        file: nodePath,
        args: [cliJsPath, ...args],
      };
    }
  }
  return {
    file: cliPath,
    args,
  };
}

function formatCommand(command) {
  return [command.file, ...command.args].map(part => (/\s/.test(part) ? JSON.stringify(part) : part)).join(" ");
}

function quotePowerShellString(value) {
  return `'${String(value || "").replace(/'/g, "''")}'`;
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function writeResult(result) {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
}

function withTimeout(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms.`)), timeoutMs);
    Promise.resolve(promise)
      .then(value => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(error => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

function normalizeError(error) {
  return {
    name: error && error.name ? String(error.name) : "",
    message: error && error.message ? String(error.message) : String(error),
    stack: error && error.stack ? String(error.stack) : "",
  };
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
