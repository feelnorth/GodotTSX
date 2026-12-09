#!/usr/bin/env node
"use strict";

// 真实 WebGL2 + Godot 4.6.2 Web/WASM + 微信/抖音小游戏宿主同源 TS 业务层（篮球生成、点击/触屏投篮、重生）端到端回归测试。
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { inflateRawBytes } = require("../tools/package-wechat-minigame/inflate-raw.cjs");

const root = path.resolve(__dirname, "..");
const wechatPkgDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const douyinPkgDir = path.join(root, "godot-js-bridge-demo", "build", "douyingame");
const rawWebPckPath = path.join(root, "godot-js-bridge-demo", "build", "web", "index.pck");
const chromePath = resolveChrome();

const isStaticSingleWasm =
  !fs.existsSync(path.join(wechatPkgDir, "godot", "index.side.wasm")) &&
  !fs.existsSync(path.join(wechatPkgDir, "godot", "godottsx_runtime.wasm"));

for (const reqPath of [
  path.join(wechatPkgDir, "godot", "index.js"),
  path.join(wechatPkgDir, "godot", "index.wasm"),
  ...(isStaticSingleWasm
    ? []
    : [
        path.join(wechatPkgDir, "godot", "index.side.wasm"),
        path.join(wechatPkgDir, "godot", "godottsx_runtime.wasm"),
      ]),
  path.join(wechatPkgDir, "godot-pack", "index.pck.deflate.bin.txt"),
  path.join(wechatPkgDir, "adapter", "godottsx-minigame-compat.js"),
  path.join(wechatPkgDir, "mini-game-host", "shared-sdk", "godot-typed-abi.js"),
  path.join(wechatPkgDir, "mini-game-host", "shared-sdk", "generated", "godot-typed-object-model.runtime.json.js"),
  path.join(wechatPkgDir, "mini-game-host", "shared-sdk", "generated", "godot-full-api-abi.runtime.json.js"),
  path.join(wechatPkgDir, "godottsx_minigame_js_resources", "entry.js"),
  path.join(douyinPkgDir, "adapter", "douyin-godot-adapter.js"),
  rawWebPckPath,
]) {
  assert.ok(fs.existsSync(reqPath), `小游戏真实 WebGL 篮球回归测试缺少产物：${reqPath}`);
}

main().catch(error => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});

async function main() {
  // 1. 校验微信三分包 deflate PCK 解压字节与原始 index.pck 100% 一致
  const deflatedPck = fs.readFileSync(path.join(wechatPkgDir, "godot-pack", "index.pck.deflate.bin.txt"));
  const rawPck = fs.readFileSync(rawWebPckPath);
  const inflatedPck = inflateRawBytes(deflatedPck, rawPck.length);
  const inflatedBuffer = Buffer.from(inflatedPck.buffer, inflatedPck.byteOffset, inflatedPck.byteLength);
  assert.equal(inflatedBuffer.length, rawPck.length, "微信 deflate PCK 解压长度不一致。");
  assert.equal(Buffer.compare(inflatedBuffer, rawPck), 0, "微信 deflate PCK 解压内容与源 index.pck 不一致。");

  const bundleSource = createMiniGameBrowserBundle();
  const runtimeSource = fs.readFileSync(path.join(wechatPkgDir, "godot", "index.js"), "utf8");
  const html = createTestHtml(rawPck.length);

  const server = http.createServer((req, res) => {
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (pathname === "/") return send(res, 200, "text/html; charset=utf-8", html);
    if (pathname === "/godot/index.js") return send(res, 200, "text/javascript; charset=utf-8", runtimeSource);
    if (pathname === "/minigame-bundle.js") return send(res, 200, "text/javascript; charset=utf-8", bundleSource);
    if (pathname === "/godot/index.pck") return send(res, 200, "application/octet-stream", inflatedBuffer);
    if (pathname === "/godot/index.wasm") return sendFile(res, path.join(wechatPkgDir, "godot", "index.wasm"));
    if (pathname === "/godot/index.side.wasm") return sendFile(res, path.join(wechatPkgDir, "godot", "index.side.wasm"));
    if (pathname === "/godot/godottsx_runtime.wasm") return sendFile(res, path.join(wechatPkgDir, "godot", "godottsx_runtime.wasm"));
    return send(res, 404, "text/plain; charset=utf-8", "not found");
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-minigame-basketball-webgl-"));
  try {
    const report = await runInteractiveChromeBasketballSession(
      `http://127.0.0.1:${server.address().port}/`,
      profileDir,
    );
    assert.equal(report.errorCount, 0, `小游戏 WebGL 会话出现错误：${JSON.stringify(report.errors)}`);
    assert.equal(report.glErrorCount, 0, `小游戏 WebGL 会话出现 GL 错误：${JSON.stringify(report.glErrors)}`);
    assert.equal(report.behaviourHostReady, true, "未初始化小游戏 TS BehaviourHost。");
    assert.ok(report.spawnedBalls >= 1, "启动后未由 JSGameManager 生成 basketball_ball_1。");
    assert.ok(report.shotCount >= 1, "点击/触屏后未触发 JSGameManager 投篮事件 basketball-ts-shot。");
    assert.ok(report.nonBlackRatio > 0.85, `WebGL 渲染画面黑屏或异常（非黑像素占比=${report.nonBlackRatio}）。`);
    assert.ok(report.warmSunlitRatio > 0.08, `WebGL 球场平行光未生效（暖色受光像素占比=${report.warmSunlitRatio}）。`);
    assert.ok(
      report.firstBallPos &&
        Number.isFinite(report.firstBallPos.y) &&
        report.firstBallPos.y >= 0.0 &&
        report.firstBallPos.y < 4.0,
      `投出后篮球未落在球场物理碰撞地面上（firstBallPos=${JSON.stringify(report.firstBallPos)}）。`,
    );

    const screenshotOut = (process.env.GODOTTSX_SAVE_MINIGAME_SCREENSHOT || "").trim();
    if (screenshotOut && report.screenshotBase64) {
      fs.mkdirSync(path.dirname(path.resolve(screenshotOut)), { recursive: true });
      fs.writeFileSync(path.resolve(screenshotOut), Buffer.from(report.screenshotBase64, "base64"));
    }
    console.log(
      `小游戏真实 WebGL2 篮球生成与点击投篮回归通过（spawned=${report.spawnedBalls}, shots=${report.shotCount}, firstBallY=${report.firstBallPos.y.toFixed(3)}, nonBlackRatio=${report.nonBlackRatio.toFixed(3)}, warmSunlitRatio=${report.warmSunlitRatio.toFixed(3)}）。`,
    );
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

function walkJsFiles(baseDir, prefix = "") {
  const map = {};
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(map, walkJsFiles(full, rel));
    } else if (entry.isFile() && /\.(?:js|cjs)$/i.test(entry.name)) {
      map[rel] = fs.readFileSync(full, "utf8");
    }
  }
  return map;
}

function createMiniGameBrowserBundle() {
  const modules = {};
  const sharedDir = path.join(wechatPkgDir, "mini-game-host", "shared-sdk");
  for (const [rel, code] of Object.entries(walkJsFiles(sharedDir))) {
    modules[`mini-game-host/shared-sdk/${rel}`] = code;
  }
  const resDir = path.join(wechatPkgDir, "godottsx_minigame_js_resources");
  for (const [rel, code] of Object.entries(walkJsFiles(resDir))) {
    modules[`godottsx_minigame_js_resources/${rel}`] = code;
  }
  modules["adapter/godottsx-minigame-compat.js"] = fs.readFileSync(
    path.join(wechatPkgDir, "adapter", "godottsx-minigame-compat.js"),
    "utf8",
  );

  return `(function installMiniGameCjsBundle(root) {
  "use strict";
  var sources = ${JSON.stringify(modules)};
  var cache = Object.create(null);

  function normalizePosix(p) {
    var parts = String(p || "").replace(/\\\\/g, "/").split("/");
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg || seg === ".") continue;
      if (seg === "..") { out.pop(); continue; }
      out.push(seg);
    }
    return out.join("/");
  }

  function resolveModuleKey(fromDir, request) {
    var raw = String(request || "");
    var base = raw.startsWith(".") ? normalizePosix(fromDir + "/" + raw) : normalizePosix(raw);
    var candidates = [
      base,
      base + ".js",
      base + "/index.js",
      normalizePosix("godottsx_minigame_js_resources/node_modules/" + raw + ".js"),
      normalizePosix("godottsx_minigame_js_resources/node_modules/" + raw + "/index.js")
    ];
    for (var i = 0; i < candidates.length; i++) {
      if (Object.prototype.hasOwnProperty.call(sources, candidates[i])) {
        return candidates[i];
      }
    }
    throw new Error("MiniGame CJS module not found: " + request + " (from " + fromDir + ")");
  }

  function loadKey(key) {
    if (cache[key]) return cache[key].exports;
    var mod = { id: key, exports: {} };
    cache[key] = mod;
    var dir = key.indexOf("/") >= 0 ? key.slice(0, key.lastIndexOf("/")) : "";
    var localRequire = function (req) {
      return loadKey(resolveModuleKey(dir, req));
    };
    var fn = new Function("module", "exports", "require", "__filename", "__dirname", sources[key]);
    fn(mod, mod.exports, localRequire, "/" + key, "/" + dir);
    return mod.exports;
  }

  root.__minigameRequire = function (req) {
    return loadKey(resolveModuleKey("", req));
  };
  loadKey("adapter/godottsx-minigame-compat.js");
})(globalThis);`;
}

function createTestHtml(pckSize) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>MiniGame Basketball WebGL</title>
<style>html,body{margin:0;padding:0;background:#000;overflow:hidden}#godot-canvas{width:960px;height:540px;display:block}</style>
</head><body>
<canvas id="godot-canvas" width="960" height="540"></canvas>
<script src="/minigame-bundle.js"></script>
<script src="/godot/index.js"></script>
<script>
(function bootMiniGameBasketballSession() {
  "use strict";
  var root = globalThis;
  root.GameGlobal = root;
  root.__runtimeLogs = [];
  root.__consoleErrors = [];
  root.__glErrors = [];

  var origError = console.error.bind(console);
  var origWarn = console.warn.bind(console);
  console.error = function () {
    var msg = Array.from(arguments).map(String).join(" ");
    root.__consoleErrors.push(msg);
    origError.apply(console, arguments);
  };
  console.warn = function () {
    var msg = Array.from(arguments).map(String).join(" ");
    if (/GL_INVALID_/i.test(msg)) root.__glErrors.push(msg);
    origWarn.apply(console, arguments);
  };
  window.addEventListener("error", function (ev) {
    root.__consoleErrors.push(String(ev.error && ev.error.stack || ev.message || ev));
  });
  window.addEventListener("unhandledrejection", function (ev) {
    root.__consoleErrors.push(String(ev.reason && ev.reason.stack || ev.reason || ev));
  });

  root.__godottsxRecordRuntimeLog = function (level, source, detail) {
    root.__runtimeLogs.push({ level: level, source: source, detail: detail });
    if (level === "error") {
      root.__consoleErrors.push(source + ": " + JSON.stringify(detail));
    }
  };
  root.__godottsxEmitRuntimeLog = root.__godottsxRecordRuntimeLog;

  var typedAbiSdk = root.__minigameRequire("mini-game-host/shared-sdk/godot-typed-abi.js");
  var cachedBridge = null;
  var cachedRuntimeId = 0;

  function resolveBridge() {
    var mainModule = (root.__engine && root.__engine.module) || root.__godottsxGodotModule;
    var dyn = mainModule && mainModule.__godottsxDynamicLibraryExports;
    var staticExports = mainModule && (mainModule.__godottsxStaticWasmExports || mainModule.wasmExports);
    var side = (dyn && (dyn["godot/godottsx_runtime.wasm"] || dyn["godottsx_runtime.wasm"])) || staticExports;
    var runtimeId = side && typeof side.godottsx_typed_abi_runtime_id === "function"
      ? (Number(side.godottsx_typed_abi_runtime_id()) >>> 0)
      : 0;
    if (!mainModule || !side || runtimeId <= 0) return null;
    if (cachedBridge && cachedRuntimeId === runtimeId) return cachedBridge;
    var mod = Object.assign(Object.create(null), side);
    mod.runtimeId = runtimeId;
    mod.mainModule = mainModule;
    var heap = mainModule.HEAPU8 || mainModule.HEAP8 || mainModule.HEAP32;
    mod.wasmMemory = [mainModule.wasmMemory, mainModule.memory, mainModule.asm && mainModule.asm.memory, side.memory, heap && heap.buffer]
      .find(function (c) { return c instanceof WebAssembly.Memory || c instanceof ArrayBuffer; });
    Object.defineProperty(mod, "HEAPU8", {
      configurable: true,
      enumerable: true,
      get: function () {
        var h = mainModule.HEAPU8 || mainModule.HEAP8 || mainModule.HEAP32;
        return h ? new Uint8Array(h.buffer) : undefined;
      }
    });
    mod._malloc = side.godottsx_typed_abi_alloc;
    mod._free = side.godottsx_typed_abi_free;
    cachedBridge = typedAbiSdk.createTypedAbiBridge({ module: mod });
    cachedRuntimeId = runtimeId;
    return cachedBridge;
  }

  root.__godottsxReceiveGodotEvent = function (rawEvent) {
    var ev = typeof rawEvent === "string" ? JSON.parse(rawEvent) : rawEvent;
    if (Array.isArray(ev)) ev = ev[0];
    if (ev && typeof root.__godottsxForwardMiniGameGodotEvent === "function") {
      root.__godottsxForwardMiniGameGodotEvent(ev, resolveBridge);
    }
  };

  var canvas = document.getElementById("godot-canvas");
  var engine = new window.Engine({
    canvas: canvas,
    executable: "godot/index",
    mainPack: "godot/index.pck",
    staticSingleWasm: ${JSON.stringify(isStaticSingleWasm)},
    hasSideWasm: ${JSON.stringify(!isStaticSingleWasm)},
    dynamicLibraries: ${isStaticSingleWasm ? "[]" : '["godot/index.side.wasm", "godot/godottsx_runtime.wasm"]'},
    gdextensionLibs: ${isStaticSingleWasm ? "[]" : '["godot/godottsx_runtime.wasm"]'},
    canvasResizePolicy: 0,
    focusCanvas: true,
    fileSizes: { "godot/index.pck": ${Number(pckSize)}, "godot/index.wasm": 1508661 },
    onPrint: function (m) { root.__runtimeLogs.push({ level: "info", source: "godot-print", detail: String(m) }); },
    onPrintError: function (m) {
      var s = String(m || "");
      root.__runtimeLogs.push({ level: "error", source: "godot-print-error", detail: s });
      root.__consoleErrors.push("godot-print-error: " + s);
    }
  });
  root.__engine = engine;
  root.__bootStatus = "starting";
  engine.startGame({ canvas: canvas }).then(function () {
    root.__bootStatus = "started";
  }).catch(function (err) {
    root.__bootStatus = "failed";
    root.__consoleErrors.push(String(err && err.stack || err));
  });
})();
</script></body></html>`;
}

async function runInteractiveChromeBasketballSession(url, profileDir) {
  const useSwiftShader = (process.env.GODOTTSX_WEBGL_USE_SWIFTSHADER || "") === "1";
  const args = [
    "--headless=new",
    "--window-size=960,540",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    ...(useSwiftShader ? ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] : []),
    "--ignore-gpu-blocklist",
    "--run-all-compositor-stages-before-draw",
    `--user-data-dir=${profileDir}`,
    "--remote-debugging-port=0",
    url,
  ];
  const child = childProcess.spawn(chromePath, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  const stderr = [];
  child.stderr.on("data", chunk => stderr.push(chunk));
  const deadline = Date.now() + 90000;
  try {
    const activePortPath = path.join(profileDir, "DevToolsActivePort");
    while (!fs.existsSync(activePortPath)) {
      assert.ok(Date.now() < deadline, "Chrome DevTools 端口启动超时。");
      await delay(50);
    }
    const [port] = fs.readFileSync(activePortPath, "utf8").trim().split(/\r?\n/);
    let target = null;
    while (!target) {
      assert.ok(Date.now() < deadline, "Chrome 页面 target 启动超时。");
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
      target = targets.find(t => t.type === "page");
      if (!target) await delay(50);
    }
    const cdp = await connectCdp(target.webSocketDebuggerUrl);
    try {
      await cdp.send("Runtime.enable");
      await cdp.send("Page.enable");

      // 等待 Godot 启动且 JSGameManager 生成第一颗篮球
      let state = null;
      while (Date.now() < deadline) {
        try {
          state = await evalJson(cdp, `({
            bootStatus: globalThis.__bootStatus,
            errors: globalThis.__consoleErrors || [],
            glErrors: globalThis.__glErrors || [],
            behaviourHostReady: (globalThis.__runtimeLogs || []).some(l => l.source === "minigame-ts-behaviour-host-ready"),
            spawnedBalls: (globalThis.__runtimeLogs || []).filter(l => l.source === "basketball-ts-ball-spawned").length,
            shotCount: (globalThis.__runtimeLogs || []).filter(l => l.source === "basketball-ts-shot").length,
            logsTail: (globalThis.__runtimeLogs || []).slice(-25)
          })`);
        } catch (evalErr) {
          if (/Cannot find default execution context|Execution context was destroyed/i.test(String(evalErr && evalErr.message || evalErr))) {
            await delay(150);
            continue;
          }
          throw evalErr;
        }
        if (state.bootStatus === "failed" || state.errors.length > 0) break;
        if (state.bootStatus === "started" && state.spawnedBalls >= 1) break;
        await delay(150);
      }
      assert.ok(state, "未能读取浏览器会话状态。");
      if (state.errors.length > 0 || state.spawnedBalls < 1) {
        throw new Error(`启动或篮球生成阶段异常：${JSON.stringify(state, null, 2)}\nSTDERR:\n${trim(Buffer.concat(stderr).toString("utf8"))}`);
      }

      // 等待数帧确保渲染稳定并抓取截图计算非黑像素占比
      await delay(400);
      const shotImg = await cdp.send("Page.captureScreenshot", { format: "png" });
      const pixelMetrics = await evalJson(cdp, `(async function() {
        const img = new Image();
        img.src = "data:image/png;base64,${shotImg.data}";
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.width; c.height = img.height;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        let nonBlack = 0;
        let warmSunlit = 0;
        const total = c.width * c.height;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          if (r > 12 || g > 12 || b > 12) nonBlack++;
          if (r > 160 && g > 110 && r > b + 25) warmSunlit++;
        }
        return { nonBlackRatio: nonBlack / total, warmSunlitRatio: warmSunlit / total };
      })()`, true);

      // 触发真实鼠标点击 + 触屏事件验证 touch_cb / button_cb / JSGameManager._process -> basketball-ts-shot
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: 480, y: 270, radiusX: 2, radiusY: 2, force: 1, id: 1 }],
      });
      await delay(180);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await delay(250);

      await cdp.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: 480,
        y: 270,
        button: "left",
        clickCount: 1,
      });
      await delay(220);
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: 480,
        y: 270,
        button: "left",
        clickCount: 1,
      });

      // 等待投篮事件与第二颗球生成
      const postShotDeadline = Date.now() + 8000;
      while (Date.now() < postShotDeadline) {
        state = await evalJson(cdp, `({
          bootStatus: globalThis.__bootStatus,
          errors: globalThis.__consoleErrors || [],
          glErrors: globalThis.__glErrors || [],
          behaviourHostReady: (globalThis.__runtimeLogs || []).some(l => l.source === "minigame-ts-behaviour-host-ready"),
          spawnedBalls: (globalThis.__runtimeLogs || []).filter(l => l.source === "basketball-ts-ball-spawned").length,
          shotCount: (globalThis.__runtimeLogs || []).filter(l => l.source === "basketball-ts-shot").length,
          logsTail: (globalThis.__runtimeLogs || []).slice(-25)
        })`);
        if (state.errors.length > 0 || (state.shotCount >= 1 && state.spawnedBalls >= 2)) break;
        await delay(150);
      }

      // 等待至少 2.2s 真实 3D 物理模拟，验证投出的篮球在场地上方弹跳/滚动而不沉入地底
      let firstBallPos = null;
      if (state && state.errors.length === 0 && state.shotCount >= 1) {
        await delay(2200);
        firstBallPos = await evalJson(cdp, `(function () {
          try {
            var gmMod = globalThis.__minigameRequire("godottsx_minigame_js_resources/JSGameManager.js");
            var godotMod = globalThis.__minigameRequire("godottsx_minigame_js_resources/godottsx/godot.js");
            var mgr = gmMod && gmMod.JSGameManager && gmMod.JSGameManager.instance;
            if (!mgr || !mgr.root || !godotMod || !godotMod.Node3D) return null;
            var node = mgr.root.getNode("basketball_ball_1");
            if (!node) return null;
            var n3 = mgr.typedApi.wrapObject(godotMod.Node3D, node);
            var pos = n3.position;
            return pos ? { x: Number(pos.x), y: Number(pos.y), z: Number(pos.z) } : null;
          } catch (e) {
            return { error: String(e && e.message || e) };
          }
        })()`);
      }

      const stderrText = Buffer.concat(stderr).toString("utf8");
      const glStderrMatches = stderrText.match(/GL_INVALID_[A-Z_]+/g) || [];
      return {
        errorCount: state.errors.length,
        errors: state.errors,
        glErrorCount: state.glErrors.length + glStderrMatches.length,
        glErrors: state.glErrors.concat(glStderrMatches),
        behaviourHostReady: state.behaviourHostReady,
        spawnedBalls: state.spawnedBalls,
        shotCount: state.shotCount,
        firstBallPos,
        nonBlackRatio: Number(pixelMetrics && pixelMetrics.nonBlackRatio || 0),
        warmSunlitRatio: Number(pixelMetrics && pixelMetrics.warmSunlitRatio || 0),
        screenshotBase64: shotImg.data,
      };
    } finally {
      cdp.close();
    }
  } finally {
    if (child.exitCode === null) {
      childProcess.spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    }
    child.stderr.destroy();
    await Promise.race([new Promise(resolve => child.once("close", resolve)), delay(3000)]);
    killScopedChromeProcesses(profileDir);
  }
}

async function evalJson(cdp, expression, awaitPromise = false) {
  const res = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise,
  });
  if (res.exceptionDetails) {
    throw new Error(`CDP evaluate 异常：${JSON.stringify(res.exceptionDetails)}`);
  }
  return res.result ? res.result.value : undefined;
}

function killScopedChromeProcesses(profileDir) {
  const env = {
    ...process.env,
    GODOTTSX_MINIGAME_CHROME_PROFILE: path.basename(path.resolve(profileDir)),
  };
  const script = [
    "$profileName = $env:GODOTTSX_MINIGAME_CHROME_PROFILE",
    "$targets = Get-CimInstance Win32_Process | Where-Object {",
    "  $_.Name -eq 'chrome.exe' -and $_.CommandLine -and $_.CommandLine.Contains($profileName)",
    "}",
    "foreach ($target in $targets) { Stop-Process -Id $target.ProcessId -Force -ErrorAction SilentlyContinue }",
  ].join("\n");
  childProcess.spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env,
    windowsHide: true,
    encoding: "utf8",
  });
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let nextId = 1;
    socket.addEventListener("error", reject, { once: true });
    socket.addEventListener("message", event => {
      const message = JSON.parse(String(event.data));
      if (!message.id || !pending.has(message.id)) return;
      const handlers = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) handlers.reject(new Error(message.error.message));
      else handlers.resolve(message.result || {});
    });
    socket.addEventListener("open", () => resolve({
      send(method, params = {}) {
        const id = nextId++;
        return new Promise((resolveCommand, rejectCommand) => {
          pending.set(id, { resolve: resolveCommand, reject: rejectCommand });
          socket.send(JSON.stringify({ id, method, params }));
        });
      },
      close() { socket.close(); },
    }), { once: true });
  });
}

function resolveChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(Boolean);
  const resolved = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(resolved, "小游戏真实 WebGL2 回归测试需要本机 Chrome。");
  return resolved;
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === ".wasm" ? "application/wasm" : ext === ".js" ? "text/javascript; charset=utf-8" : "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime, "Content-Length": fs.statSync(filePath).size });
  fs.createReadStream(filePath).pipe(res);
}

function send(res, status, contentType, body) {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, { "Content-Type": contentType, "Content-Length": bytes.length });
  res.end(bytes);
}

function trim(value) {
  return String(value || "").split(/\r?\n/).filter(Boolean).slice(-30).join("\n");
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
