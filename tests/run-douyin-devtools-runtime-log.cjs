#!/usr/bin/env node
"use strict";

// 抖音开发者工具（ByteDance MiniGame IDE）模拟器实机启动、Godot Web/WASM 侧模块加载与 Typed ABI v2 会话证据验收。
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {
  createDouyinDevToolsOpenCommand,
  resolveDouyinDevTools,
} = require("../tools/douyin-devtools/resolve-douyin-devtools.cjs");
const {
  installJsonModuleWrappers,
} = require("../tools/package-wechat-minigame/wechat-json-module-wrappers.cjs");

const root = path.resolve(__dirname, "..");
const demoRoot = path.join(root, "godot-js-bridge-demo");
const packageDir = path.join(demoRoot, "build", "douyingame");
const outputDir = path.join(root, ".generated-checks");
const outputPath = path.join(outputDir, "douyin-devtools-runtime-log.json");

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function runNodeScript(relativePath, env) {
  const res = childProcess.spawnSync(process.execPath, [path.join(root, relativePath)], {
    cwd: root,
    env,
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`脚本执行失败 (${res.status}) ${relativePath}:\n${res.stdout}\n${res.stderr}`);
  }
}

function isValidTypedAbiV2ContractLog(entry) {
  if (!entry || entry.source !== "typed-abi-v2-contract-passed") return false;
  const d = entry.detail && typeof entry.detail === "object" ? entry.detail : {};
  return (
    Number(d.abiVersion) === 2 &&
    Number(d.capabilities) === 0xff &&
    Number.isInteger(Number(d.runtimeId)) &&
    Number(d.runtimeId) > 0 &&
    d.dispatcherBackend === "web-wasm-typed-abi" &&
    d.continuationProbe === "passed" &&
    Number(d.continuationProbePayloadBytes) > 64 * 1024 &&
    Number(d.continuationProbeSideEffectCount) === 1
  );
}

function createEvidenceServer(logs, seenKeys, expectedSession) {
  const server = http.createServer((req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type",
      });
      res.end();
      return;
    }
    if (req.method === "POST" && req.url === "/runtime-log") {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", chunk => {
        body += chunk;
        if (body.length > 2 * 1024 * 1024) req.destroy();
      });
      req.on("end", () => {
        try {
          const parsed = JSON.parse(body || "{}");
          if (expectedSession && String(parsed.session || "") && String(parsed.session) !== expectedSession) {
            res.writeHead(403);
            res.end("session-mismatch");
            return;
          }
          const normalized = parsed.runtimeEvidence
            ? {
                level: "info",
                source: parsed.runtimeEvidence.event || "runtime-evidence",
                detail: parsed.runtimeEvidence,
                session: expectedSession,
                timestamp: Date.now(),
              }
            : parsed;
          const dedupKey = `${normalized.level}:${normalized.source}:${JSON.stringify(normalized.detail || {})}`;
          if (!seenKeys.has(dedupKey)) {
            seenKeys.add(dedupKey);
            logs.push(normalized);
          }
        } catch (err) {
          logs.push({ level: "error", source: "http-parse-error", detail: String(err.message || err) });
        }
        res.writeHead(204, { "access-control-allow-origin": "*" });
        res.end();
      });
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        endpoint: `http://127.0.0.1:${addr.port}/runtime-log`,
        close: () => {
          if (typeof server.closeAllConnections === "function") {
            server.closeAllConnections();
          }
          return new Promise(r => server.close(r));
        },
      });
    });
  });
}

function scanPersistentDouyinSessionFiles(expectedSession, logs, seenKeys) {
  const safeSession = expectedSession.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80);
  const targetName = `godottsx-runtime-log-${safeSession}.json`;
  const roots = [
    path.join(process.env.APPDATA || "", "@byted", "vela"),
    path.join(process.env.APPDATA || "", "抖音开发者工具"),
    path.join(process.env.APPDATA || "", "ByteDanceIde"),
    path.join(process.env.LOCALAPPDATA || "", "ByteDanceIde"),
    path.join(process.env.USERPROFILE || "", ".bytedanceide"),
  ].filter(p => p && fs.existsSync(p));

  const visit = (dir, depth) => {
    if (depth > 8) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full, depth + 1);
      } else if (entry.isFile() && entry.name === targetName) {
        try {
          const content = JSON.parse(fs.readFileSync(full, "utf8"));
          for (const item of Array.isArray(content.logs) ? content.logs : []) {
            const dedupKey = `${item.level}:${item.source}:${JSON.stringify(item.detail || {})}`;
            if (!seenKeys.has(dedupKey)) {
              seenKeys.add(dedupKey);
              logs.push(item);
            }
          }
        } catch {
          // 忽略写入中的半成品快照
        }
      }
    }
  };
  for (const r of roots) visit(r, 0);
}

function isDouyinIdeRunning() {
  if (process.platform !== "win32") return false;
  const probe = childProcess.spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "if (Get-Process | Where-Object { $_.Path -like '*@bytedminiprogram-ide*' -or $_.ProcessName -eq '抖音开发者工具' }) { '1' } else { '0' }",
    ],
    { windowsHide: true, encoding: "utf8", timeout: 10000 },
  );
  return String(probe.stdout || "").trim() === "1";
}

function stopDouyinIdeProcesses() {
  if (process.platform !== "win32" || process.env.DOUYIN_DEVTOOLS_KEEP_OPEN === "1") return;
  childProcess.spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-Process | Where-Object { $_.Path -like '*@bytedminiprogram-ide*' -or $_.ProcessName -eq '抖音开发者工具' } | Stop-Process -Force -ErrorAction SilentlyContinue",
    ],
    { windowsHide: true, encoding: "utf8", timeout: 15000 },
  );
}

function injectDouyinRuntimeSessionInPlace(endpoint, session) {
  fs.copyFileSync(
    path.join(root, "mini-game-host", "shared-sdk", "godot-typed-abi.js"),
    path.join(packageDir, "mini-game-host", "shared-sdk", "godot-typed-abi.js"),
  );
  installJsonModuleWrappers(path.join(packageDir, "mini-game-host", "shared-sdk"));
  const projectCfgPath = path.join(packageDir, "project.config.json");
  const projectCfg = JSON.parse(fs.readFileSync(projectCfgPath, "utf8"));
  projectCfg.setting = { ...(projectCfg.setting || {}), es6: false, minified: false, postcss: false, urlCheck: false };
  fs.writeFileSync(projectCfgPath, `${JSON.stringify(projectCfg, null, 2)}\n`, "utf8");

  const pkgManifestPath = path.join(packageDir, "godottsx.package.json");
  const pkgManifest = JSON.parse(fs.readFileSync(pkgManifestPath, "utf8"));
  if (pkgManifest.runtimeEvidence && typeof pkgManifest.runtimeEvidence === "object") {
    pkgManifest.runtimeEvidence.session = session;
    pkgManifest.runtimeEvidence.endpointConfigured = true;
  }
  fs.writeFileSync(pkgManifestPath, `${JSON.stringify(pkgManifest, null, 2)}\n`, "utf8");

  const gameJsPath = path.join(packageDir, "game.js");
  let gameJs = fs.readFileSync(gameJsPath, "utf8");
  gameJs = gameJs
    .replace(/root\.__godottsxRuntimeLogEndpoint\s*=\s*".*?";/, `root.__godottsxRuntimeLogEndpoint = ${JSON.stringify(endpoint)};`)
    .replace(/root\.__godottsxRuntimeLogSession\s*=\s*".*?";/, `root.__godottsxRuntimeLogSession = ${JSON.stringify(session)};`)
    .replace(/\n\/\* godottsx-douyin-compile-nonce:[\s\S]*?\*\/\s*$/m, "");
  fs.writeFileSync(gameJsPath, `${gameJs.trimEnd()}\n/* godottsx-douyin-compile-nonce:${session} */\n`, "utf8");
}

async function main() {
  const resolved = resolveDouyinDevTools();
  const miniGameCfg = JSON.parse(fs.readFileSync(path.join(demoRoot, "godottsx.minigame.json"), "utf8"));
  const appid = (process.env.DOUYIN_MINIGAME_APPID || miniGameCfg?.platforms?.douyin?.appId || "").trim();
  assert.ok(appid, "缺少 DOUYIN_MINIGAME_APPID 或 godottsx.minigame.json platforms.douyin.appId");

  const session = `douyin-runtime-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const logs = [];
  const seenKeys = new Set();
  const server = await createEvidenceServer(logs, seenKeys, session);
  let ideChild = null;
  let primaryError = null;
  let standaloneBackups = null;

  const result = {
    schema: "godottsx-douyin-devtools-runtime-validation-v1",
    status: "running",
    executablePath: resolved.executablePath,
    packageDir,
    appid,
    runtimeLogEndpoint: server.endpoint,
    runtimeLogSession: session,
    startedAt: new Date().toISOString(),
    received: 0,
    logs,
  };

  try {
    const alreadyOpen = isDouyinIdeRunning();
    result.reusedOpenIdeWindow = alreadyOpen;
    const standaloneEnv = {
      ...process.env,
      GODOTTSX_GODOT_PROJECT_PATH: demoRoot,
      DOUYIN_MINIGAME_APPID: appid,
    };
    delete standaloneEnv.DOUYIN_MINIGAME_RUNTIME_LOG_ENDPOINT;
    delete standaloneEnv.DOUYIN_MINIGAME_RUNTIME_LOG_SESSION;

    if (!alreadyOpen || !fs.existsSync(path.join(packageDir, "game.js"))) {
      runNodeScript("tools/package-douyin-minigame/package-douyin-minigame.cjs", standaloneEnv);
      runNodeScript("tests/validate-douyin-minigame-package.cjs", standaloneEnv);
    }
    standaloneBackups = {
      projectConfig: fs.readFileSync(path.join(packageDir, "project.config.json"), "utf8"),
      packageManifest: fs.readFileSync(path.join(packageDir, "godottsx.package.json"), "utf8"),
      gameJs: fs.readFileSync(path.join(packageDir, "game.js"), "utf8"),
    };

    injectDouyinRuntimeSessionInPlace(server.endpoint, session);

    if (!alreadyOpen && process.env.DOUYIN_DEVTOOLS_NO_SPAWN !== "1") {
      const openCmd = createDouyinDevToolsOpenCommand({
        executablePath: resolved.executablePath,
        projectPath: packageDir,
      });
      ideChild = childProcess.spawn(openCmd.file, openCmd.args, {
        cwd: path.dirname(openCmd.file),
        detached: process.env.DOUYIN_DEVTOOLS_KEEP_OPEN === "1",
        windowsHide: false,
        stdio: "ignore",
      });
      if (process.env.DOUYIN_DEVTOOLS_KEEP_OPEN === "1") {
        ideChild.unref();
      }
    }

    const timeoutMs = Number(process.env.DOUYIN_RUNTIME_LOG_WAIT_MS || 180000);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await delay(1500);
      scanPersistentDouyinSessionFiles(session, logs, seenKeys);
      if (logs.some(isValidTypedAbiV2ContractLog)) {
        // 额外观察 3 秒确认无后续异步错误
        await delay(3000);
        scanPersistentDouyinSessionFiles(session, logs, seenKeys);
        break;
      }
      if (logs.some(e => e && (e.source === "godot-start-failed" || e.source === "game-boot-error"))) {
        break;
      }
    }

    const errorLogs = logs.filter(e => e && e.level === "error");
    const contractLogs = logs.filter(isValidTypedAbiV2ContractLog);
    const startupLogs = logs.filter(e => e && e.source === "godottsx-startup-summary");

    result.received = logs.length;
    result.errorCount = errorLogs.length;
    result.errorLogs = errorLogs;
    result.startupSummaryCount = startupLogs.length;
    result.typedAbiV2ContractPassedCount = contractLogs.length;
    result.typedAbiV2Contract = contractLogs.at(-1)?.detail || null;

    if (logs.length === 0) {
      throw new Error(
        "抖音开发者工具打开后未收到任何 JSVM 运行时日志（可能处于未登录界面或首次弹窗等待确认），详见 " + outputPath,
      );
    }
    assert.equal(errorLogs.length, 0, `抖音模拟器运行出现错误日志: ${JSON.stringify(errorLogs)}`);
    assert.ok(startupLogs.length >= 1, "抖音模拟器未上报 godottsx-startup-summary");
    assert.ok(contractLogs.length >= 1, "抖音模拟器未上报有效的 typed-abi-v2-contract-passed 握手结果");

    result.status = "passed";
    result.completedAt = new Date().toISOString();
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    console.log(`抖音开发者工具模拟器实机验证通过：收到 ${logs.length} 条日志，Typed ABI v2 会话握手通过。`);
  } catch (err) {
    primaryError = err;
    result.status = "failed";
    result.received = logs.length;
    result.error = { message: err && err.message ? err.message : String(err) };
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    throw err;
  } finally {
    if (ideChild && !ideChild.killed && process.env.DOUYIN_DEVTOOLS_KEEP_OPEN !== "1") {
      try { ideChild.kill(); } catch {}
    }
    stopDouyinIdeProcesses();
    await server.close();
    const restoreEnv = {
      ...process.env,
      GODOTTSX_GODOT_PROJECT_PATH: demoRoot,
      DOUYIN_MINIGAME_APPID: appid,
    };
    delete restoreEnv.DOUYIN_MINIGAME_RUNTIME_LOG_ENDPOINT;
    delete restoreEnv.DOUYIN_MINIGAME_RUNTIME_LOG_SESSION;
    try {
      if (standaloneBackups && (process.env.DOUYIN_DEVTOOLS_KEEP_OPEN === "1" || isDouyinIdeRunning())) {
        fs.writeFileSync(path.join(packageDir, "project.config.json"), standaloneBackups.projectConfig, "utf8");
        fs.writeFileSync(path.join(packageDir, "godottsx.package.json"), standaloneBackups.packageManifest, "utf8");
        fs.writeFileSync(path.join(packageDir, "game.js"), standaloneBackups.gameJs, "utf8");
      } else {
        runNodeScript("tools/package-douyin-minigame/package-douyin-minigame.cjs", restoreEnv);
      }
      runNodeScript("tests/validate-douyin-minigame-package.cjs", restoreEnv);
      result.postRunPackageRestored = true;
      fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    } catch (restoreErr) {
      if (!primaryError) throw restoreErr;
    }
  }
}

main().catch(err => {
  console.error(err.message || err);
  process.exitCode = 1;
});
