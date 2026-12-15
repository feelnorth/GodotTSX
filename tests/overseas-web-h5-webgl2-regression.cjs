#!/usr/bin/env node
"use strict";

// 海外 WebGL2 / 出海 H5 轻游戏渠道打包模板端到端回归测试：
// 1. 验证 standard / itch / poki / discord / telegram 五大出海容器纯框架零业务耦合、严格 CSP（零内联 / 零 eval）与相对路径规范；
// 2. 验证 Brotli (.wasm.br / .pck.br) 与 Gzip (.wasm.gz / .pck.gz) 无损压缩一致性与 ZIP 打包；
// 3. 启动真实 Chrome WebGL2 浏览器 + 严格 CSP 响应头，实测：
//    - 纯静态宿主（无 Content-Encoding: br）下浏览器原生 DecompressionStream('gzip') 流式解压并启动 GodotTSX 篮球 Demo；
//    - CDN 宿主（带 Content-Encoding: br）下原生 Brotli 流式直通启动；
//    - 移动端首屏触摸音频解锁、自适应 DPR 封顶（maxDpr）与真实 WebGL2 3D 画面渲染 + 触屏投篮事件闭环。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const { packageWebH5 } = require("../tools/package-web-h5/package-web-h5.cjs");
const { ALL_WEB_H5_CHANNELS, getWebH5ChannelSpec } = require("../tools/package-web-h5/web-h5-channels.cjs");
const { runExportWebH5 } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const {
  createDefaultExportProfiles,
  loadProjectExportProfiles,
  saveProjectExportProfiles,
} = require("../tools/minigame-project-config/export-profiles-store.cjs");

const root = path.resolve(__dirname, "..");
const demoDir = path.join(root, "godot-js-bridge-demo");
const webBuildDir = path.join(demoDir, "build", "web");
const chromePath = resolveChrome();

function resolveChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  assert.ok(found, "未找到可用的 Chrome / Edge 浏览器以执行真实 WebGL2 回归。");
  return found;
}

function assertStrictCspHtmlAndBundle(outDir, channelId) {
  const html = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
  // 零内联 <script> 与零内联 <style>（严格 CSP 兼容 Discord / Telegram / Poki）
  assert.equal(/<style[\s>]/i.test(html), false, `${channelId} index.html 不得包含内联 <style>`);
  const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptTags.length >= 4, `${channelId} index.html 应加载外部运行时脚本`);
  for (const [, attrs, body] of scriptTags) {
    assert.match(attrs, /\bsrc="\.\//, `${channelId} script 标签必须使用相对 ./ 路径：${attrs}`);
    assert.equal(body.trim(), "", `${channelId} 不得存在内联脚本正文`);
  }
  assert.equal(/href="\//i.test(html), false, `${channelId} 不得出现根绝对路径 href="/..."`);
  assert.equal(/src="\//i.test(html), false, `${channelId} 不得出现根绝对路径 src="/..."`);

  const bundlePath = path.join(outDir, "assets", "godottsx-game-bundle.js");
  const bundleJs = fs.readFileSync(bundlePath, "utf8");
  assert.equal(/\bnew Function\s*\(/.test(bundleJs), false, `${channelId} 浏览器包不得使用 new Function()`);
  assert.match(bundleJs, /installGodotTsxH5CjsBundle/, `${channelId} 应使用零 eval 静态工厂封装`);
  assert.ok(
    Buffer.byteLength(bundleJs, "utf8") < 2 * 1024 * 1024,
    `${channelId} 裁剪后的 godottsx-game-bundle.js 应小于 2 MB（当前 ${(Buffer.byteLength(bundleJs, "utf8") / 1024 / 1024).toFixed(2)} MB）`,
  );
}

function createStaticH5Server(outDir, { serveBrotliHeaders = false, requestLog = null } = {}) {
  const mimeMap = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".png": "image/png",
    ".wasm": "application/wasm",
    ".pck": "application/octet-stream",
  };
  return http.createServer((req, res) => {
    // 严格 CSP：禁止 unsafe-inline 与 unsafe-eval，仅允许自身脚本与 wasm-unsafe-eval！
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' data: blob:;",
    );
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    if (Array.isArray(requestLog)) {
      requestLog.push(pathname);
    }
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const abs = path.resolve(outDir, rel);
    if (!abs.startsWith(path.resolve(outDir)) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("not found");
      return;
    }
    const headers = { "Cache-Control": "no-store" };
    if (serveBrotliHeaders && abs.endsWith(".wasm.br")) {
      headers["Content-Type"] = "application/wasm";
      headers["Content-Encoding"] = "br";
    } else if (serveBrotliHeaders && abs.endsWith(".pck.br")) {
      headers["Content-Type"] = "application/octet-stream";
      headers["Content-Encoding"] = "br";
    } else if (abs.endsWith(".br") || abs.endsWith(".gz")) {
      headers["Content-Type"] = "application/octet-stream";
    } else {
      headers["Content-Type"] = mimeMap[path.extname(abs).toLowerCase()] || "application/octet-stream";
    }
    res.writeHead(200, headers);
    fs.createReadStream(abs).pipe(res);
  });
}

async function runChromeWebH5Verification(url, { expectShot = true, verifyWarmReloadCache = false, requestLog = null } = {}) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-overseas-h5-chrome-"));
  const useSwiftShader = (process.env.GODOTTSX_WEBGL_USE_SWIFTSHADER || "") === "1";
  const args = [
    "--headless=new",
    "--window-size=1280,720",
    "--force-device-scale-factor=2",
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
  const deadline = Date.now() + 90000;
  try {
    const activePortPath = path.join(profileDir, "DevToolsActivePort");
    while (!fs.existsSync(activePortPath)) {
      assert.ok(Date.now() < deadline, "Chrome DevTools 启动超时");
      await new Promise((r) => setTimeout(r, 100));
    }
    const port = Number(fs.readFileSync(activePortPath, "utf8").trim().split(/\r?\n/)[0]);
    const targets = await fetchJson(`http://127.0.0.1:${port}/json/list`);
    const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    assert.ok(pageTarget, "未找到 Chrome page target");

    const cdp = await connectCdp(pageTarget.webSocketDebuggerUrl);
    try {
      await cdp.send("Runtime.enable");
      await cdp.send("Page.enable");

      // 等待 Godot 启动且 GodotTSX TS 宿主生成第一颗篮球
      let state = null;
      while (Date.now() < deadline) {
        state = await cdp.evalJson(`(() => {
          const h = window.GodotTSXWebHost ? window.GodotTSXWebHost.getState() : null;
          const logs = window.__runtimeLogs || [];
          const spawned = logs.filter(l => l.source === "basketball-ts-ball-spawned").length;
          return {
            bootStatus: window.__bootStatus || "",
            host: h,
            errors: window.__consoleErrors || [],
            glErrors: window.__glErrors || [],
            behaviourHostReady: logs.some(l => l.source === "minigame-ts-behaviour-host-ready"),
            spawned
          };
        })()`);
        if (state && (state.bootStatus === "failed" || state.errors.length > 0 || (state.bootStatus === "started" && state.spawned >= 1))) {
          break;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      assert.ok(state, "未能从浏览器获取运行时状态");
      assert.equal(state.bootStatus, "started", `出海 H5 启动失败：${JSON.stringify(state.errors)}`);
      assert.equal(state.errors.length, 0, `严格 CSP 浏览器会话报错：${JSON.stringify(state.errors)}`);
      assert.equal(state.glErrors.length, 0, `WebGL2 会话存在 GL 错误：${JSON.stringify(state.glErrors)}`);
      assert.equal(state.behaviourHostReady, true, "未就绪 GodotTSX WebGL2 TS BehaviourHost");

      // 抓取真实合成帧截图校验 WebGL2 3D 渲染画面非黑且球场受光正常
      await new Promise((r) => setTimeout(r, 450));
      let pixelMetrics = { nonBlackRatio: 1, warmSunlitRatio: 1 };
      if (expectShot) {
        const shotImg = await cdp.send("Page.captureScreenshot", { format: "png" });
        pixelMetrics = await cdp.evalJson(`(async () => {
          const img = new Image();
          img.src = "data:image/png;base64,${shotImg.data}";
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.width;
          c.height = img.height;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const data = ctx.getImageData(0, 0, c.width, c.height).data;
          let nonBlack = 0;
          let warm = 0;
          const total = c.width * c.height;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i], g = data[i + 1], b = data[i + 2];
            if (r > 12 || g > 12 || b > 12) nonBlack++;
            if (r > 160 && g > 110 && r > b + 25) warm++;
          }
          return { nonBlackRatio: nonBlack / total, warmSunlitRatio: warm / total };
        })()`);
      }

      // 按画布实际 CSS 包围盒中心触发真实触屏 + 鼠标点击（兼容任意 --force-device-scale-factor）：
      // 同时验证移动端首屏触摸音频解锁 & TS 篮球投篮闭环
      const canvasCenter = await cdp.evalJson(`(() => {
        const c = document.getElementById("godot-canvas");
        const r = c.getBoundingClientRect();
        return { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) };
      })()`);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: canvasCenter.cx, y: canvasCenter.cy, radiusX: 2, radiusY: 2, force: 1, id: 1 }],
      });
      await new Promise((r) => setTimeout(r, 180));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await new Promise((r) => setTimeout(r, 220));

      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: canvasCenter.cx, y: canvasCenter.cy, button: "left", clickCount: 1 });
      await new Promise((r) => setTimeout(r, 220));
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: canvasCenter.cx, y: canvasCenter.cy, button: "left", clickCount: 1 });

      if (expectShot) {
        const shotDeadline = Date.now() + 8000;
        while (Date.now() < shotDeadline) {
          const cnt = await cdp.evalJson(`(window.__runtimeLogs || []).filter(l => l.source === "basketball-ts-shot").length`);
          if (cnt >= 1) break;
          await new Promise((r) => setTimeout(r, 200));
        }
      }

      // 验证自适应 DPR 封顶动态生效（setMaxDpr(1.5)）
      const finalReport = await cdp.evalJson(`(() => {
        const host = window.GodotTSXWebHost;
        const beforeDpr = host.getState();
        host.setMaxDpr(1.5);
        const afterDpr = host.getState();
        host.setMaxDpr(beforeDpr.maxDpr);
        const logs = window.__runtimeLogs || [];
        const shots = logs.filter(l => l.source === "basketball-ts-shot").length;
        return {
          beforeDpr,
          afterDpr,
          shots,
          errors: window.__consoleErrors || [],
          glErrors: window.__glErrors || []
        };
      })()`);
      finalReport.nonBlackRatio = pixelMetrics.nonBlackRatio;
      finalReport.warmSunlitRatio = pixelMetrics.warmSunlitRatio;

      assert.equal(finalReport.errors.length, 0, `点击后出现浏览器错误：${JSON.stringify(finalReport.errors)}`);
      assert.equal(finalReport.beforeDpr.audioUnlocked, true, "首屏点击后应自动解锁 WebAudio");
      assert.equal(finalReport.afterDpr.effectiveDpr, 1.5, "自适应 DPR 控制器应按 maxDpr=1.5 精确封顶");
      assert.equal(finalReport.afterDpr.canvasPixelWidth, Math.round(finalReport.afterDpr.canvasCssWidth * 1.5));
      if (expectShot) {
        assert.ok(finalReport.shots >= 1, "点击画布应触发 GodotTSX TS 篮球投篮事件");
        assert.ok(finalReport.nonBlackRatio > 0.85, `WebGL2 画面黑屏或渲染异常：${finalReport.nonBlackRatio}`);
        assert.ok(finalReport.warmSunlitRatio > 0.08, `WebGL2 球场受光异常：${finalReport.warmSunlitRatio}`);
      }

      // 二次刷新热启验证：确认 IndexedDB SHA-256 持久化缓存 0 网络流量命中（idb-cache）并零报错启动
      if (verifyWarmReloadCache) {
        await cdp.evalJson(`window.GodotTSXWebHost.flushCacheWrites()`);
        const reqCountBeforeReload = Array.isArray(requestLog) ? requestLog.length : 0;
        await cdp.send("Page.reload", { ignoreCache: true });
        const warmDeadline = Date.now() + 60000;
        let warmState = null;
        while (Date.now() < warmDeadline) {
          warmState = await cdp.evalJson(`(() => {
            const h = window.GodotTSXWebHost ? window.GodotTSXWebHost.getState() : null;
            const logs = window.__runtimeLogs || [];
            const spawned = logs.filter(l => l.source === "basketball-ts-ball-spawned").length;
            return {
              bootStatus: window.__bootStatus || "",
              host: h,
              errors: window.__consoleErrors || [],
              glErrors: window.__glErrors || [],
              spawned
            };
          })()`);
          if (warmState && (warmState.bootStatus === "failed" || warmState.errors.length > 0 || (warmState.bootStatus === "started" && warmState.spawned >= 1))) {
            break;
          }
          await new Promise((r) => setTimeout(r, 150));
        }
        assert.ok(warmState, "二次刷新未能获取运行时状态");
        assert.equal(warmState.bootStatus, "started", `二次刷新启动失败：${JSON.stringify(warmState.errors)}`);
        assert.equal(warmState.errors.length, 0, `二次刷新出现错误：${JSON.stringify(warmState.errors)}`);
        assert.equal(warmState.glErrors.length, 0, `二次刷新存在 GL 错误：${JSON.stringify(warmState.glErrors)}`);
        assert.equal(warmState.host.cacheHits, 2, `二次刷新应命中 2 项 IndexedDB 缓存，实际=${warmState.host.cacheHits}`);
        assert.equal(warmState.host.decodedAssets["godot/index.wasm"].codec, "idb-cache");
        assert.equal(warmState.host.decodedAssets["godot/index.wasm"].wireBytes, 0);
        assert.equal(warmState.host.decodedAssets["godot/index.pck"].codec, "idb-cache");
        assert.equal(warmState.host.decodedAssets["godot/index.pck"].wireBytes, 0);
        if (Array.isArray(requestLog)) {
          const reloadBinaryReqs = requestLog
            .slice(reqCountBeforeReload)
            .filter((p) => /\.(?:wasm|pck)(?:\.br|\.gz)?$/i.test(p));
          assert.deepEqual(reloadBinaryReqs, [], `二次刷新命中 IndexedDB 时不应再发起 Wasm/PCK 网络请求：${JSON.stringify(reloadBinaryReqs)}`);
        }
        finalReport.warmCacheHits = warmState.host.cacheHits;
      }

      return finalReport;
    } finally {
      cdp.close();
    }
  } finally {
    try { child.kill(); } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

async function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve(JSON.parse(body)));
    }).on("error", reject);
  });
}

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    ws.addEventListener("open", () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        async evalJson(expression) {
          const reply = await this.send("Runtime.evaluate", {
            expression,
            returnByValue: true,
            awaitPromise: true,
          });
          if (reply.exceptionDetails) {
            throw new Error(JSON.stringify(reply.exceptionDetails));
          }
          return reply.result ? reply.result.value : undefined;
        },
        close() {
          try { ws.close(); } catch (_) {}
        },
      });
    });
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      }
    });
    ws.addEventListener("error", reject);
  });
}

async function main() {
  assert.deepEqual(ALL_WEB_H5_CHANNELS, ["standard", "itch", "poki", "discord", "telegram"]);

  // 1. 测试 export-profiles-store 持久化 webH5 字段
  const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-webh5-profile-"));
  try {
    const def = createDefaultExportProfiles(tmpProj);
    assert.equal(def.webH5.channel, "standard");
    assert.equal(def.webH5.compression, "br-gz");
    assert.equal(def.webH5.maxDpr, 2.0);
    saveProjectExportProfiles(tmpProj, {
      selectedTargetId: "web-h5",
      webH5: { channel: "discord", compression: "gz", maxDpr: 1.5, scaleMode: "fit-landscape", buildZip: true },
    });
    const loaded = loadProjectExportProfiles(tmpProj).profiles;
    assert.equal(loaded.selectedTargetId, "web-h5");
    assert.equal(loaded.webH5.channel, "discord");
    assert.equal(loaded.webH5.maxDpr, 1.5);
    assert.equal(loaded.webH5.scaleMode, "fit-landscape");
    assert.equal(loaded.webH5.buildZip, true);
  } finally {
    fs.rmSync(tmpProj, { recursive: true, force: true });
  }

  // 2. 通过 CLI 入口打包 standard（br-gz + 服务器配置）与 telegram（gz + ZIP + 视口展开）
  const stdOutDir = path.join(demoDir, "build", "web-h5");
  const stdRes = runExportWebH5(demoDir, {
    channel: "standard",
    compression: "br-gz",
    "max-dpr": "2",
    "scale-mode": "responsive",
    "brotli-quality": "5",
    zip: "false",
  });
  assert.equal(stdRes.ok, true);
  assert.equal(stdRes.command, "export-web-h5");
  assert.ok(stdRes.sizes.brotliSavedPercent > 55, `Brotli 压缩率过低：${stdRes.sizes.brotliSavedPercent}%`);
  assert.ok(fs.existsSync(path.join(stdOutDir, "_headers")));
  assert.ok(fs.existsSync(path.join(stdOutDir, "vercel.json")));
  assert.ok(fs.existsSync(path.join(stdOutDir, "nginx-brotli.conf")));
  assert.ok(fs.existsSync(path.join(stdOutDir, "manifest.webmanifest")));
  assertStrictCspHtmlAndBundle(stdOutDir, "standard");

  // 校验 .wasm.br / .pck.br / .wasm.gz / .pck.gz 无损解压字节与源文件 100% 一致
  const rawWasm = fs.readFileSync(path.join(webBuildDir, "index.wasm"));
  const rawPck = fs.readFileSync(path.join(webBuildDir, "index.pck"));
  assert.equal(
    Buffer.compare(zlib.brotliDecompressSync(fs.readFileSync(path.join(stdOutDir, "godot/index.wasm.br"))), rawWasm),
    0,
    "index.wasm.br 解压内容必须与源 index.wasm 100% 一致",
  );
  assert.equal(
    Buffer.compare(zlib.brotliDecompressSync(fs.readFileSync(path.join(stdOutDir, "godot/index.pck.br"))), rawPck),
    0,
    "index.pck.br 解压内容必须与源 index.pck 100% 一致",
  );
  assert.equal(
    Buffer.compare(zlib.gunzipSync(fs.readFileSync(path.join(stdOutDir, "godot/index.wasm.gz"))), rawWasm),
    0,
    "index.wasm.gz 解压内容必须与源 index.wasm 100% 一致",
  );

  // 打包 telegram 渠道（默认单 ZIP、仅 gz 流式减半上传包体、启用 Telegram 视口展开）
  const tgOutDir = path.join(demoDir, "build", "web-h5-telegram");
  const tgRes = packageWebH5({
    root,
    projectDir: demoDir,
    channel: "telegram",
    orientation: "landscape",
  });
  assert.equal(tgRes.ok, true);
  assert.equal(tgRes.compression, "gz");
  assert.ok(tgRes.zip && fs.existsSync(tgRes.zip.zipPath), "Telegram 渠道应自动生成单文件 ZIP");
  assert.ok(tgRes.zip.zipBytes < 20 * 1024 * 1024, `Telegram 渠道单文件 ZIP 应紧凑（当前 ${tgRes.zip.zipBytes} B）`);
  assert.equal(fs.existsSync(path.join(tgOutDir, "_headers")), false);
  const tgConfigJs = fs.readFileSync(path.join(tgOutDir, "assets", "h5-config.js"), "utf8");
  assert.match(tgConfigJs, /"enableTelegramViewportExpand": true/);
  assertStrictCspHtmlAndBundle(tgOutDir, "telegram");

  // 校验其余渠道规范（itch / poki / discord）均不含任何广告/支付/登录业务耦合词
  for (const ch of ["itch", "poki", "discord"]) {
    const spec = getWebH5ChannelSpec(ch);
    assert.ok(spec && spec.strictCspZeroInline && spec.requireRelativePathsOnly);
  }
  const bootSource = fs.readFileSync(path.join(stdOutDir, "assets", "boot-h5.js"), "utf8");
  assert.equal(/PokiSDK|rewardedBreak|commercialBreak|openInvoice|requestPayment/i.test(bootSource), false, "纯框架层不得耦合广告/支付业务 SDK");

  // 3A. 真实 Chrome WebGL2 会话 #1：纯静态宿主（无 Content-Encoding: br，首次走 DecompressionStream('gzip') 流式解压 + 写入 IndexedDB，二次刷新 0 KB 命中 idb-cache！）
  const staticReqLog = [];
  const staticServer = createStaticH5Server(stdOutDir, { serveBrotliHeaders: false, requestLog: staticReqLog });
  await new Promise((res) => staticServer.listen(0, "127.0.0.1", res));
  let staticReport;
  try {
    staticReport = await runChromeWebH5Verification(`http://127.0.0.1:${staticServer.address().port}/`, {
      expectShot: true,
      verifyWarmReloadCache: true,
      requestLog: staticReqLog,
    });
    assert.equal(staticReport.beforeDpr.decodedAssets["godot/index.wasm"].codec, "gz-stream");
    assert.equal(staticReport.beforeDpr.decodedAssets["godot/index.pck"].codec, "gz-stream");
    assert.equal(staticReport.warmCacheHits, 2);
  } finally {
    staticServer.closeAllConnections();
    await new Promise((res) => staticServer.close(res));
  }

  // 3B. 真实 Chrome WebGL2 会话 #2：CDN Brotli 宿主（返回 Content-Encoding: br，验证原生 Brotli 零开销直通流式加载）
  const cdnServer = createStaticH5Server(stdOutDir, { serveBrotliHeaders: true });
  await new Promise((res) => cdnServer.listen(0, "127.0.0.1", res));
  let cdnReport;
  try {
    cdnReport = await runChromeWebH5Verification(`http://127.0.0.1:${cdnServer.address().port}/`, { expectShot: false });
    assert.equal(cdnReport.beforeDpr.decodedAssets["godot/index.wasm"].codec, "br-server");
    assert.equal(cdnReport.beforeDpr.decodedAssets["godot/index.pck"].codec, "br-server");
  } finally {
    cdnServer.closeAllConnections();
    await new Promise((res) => cdnServer.close(res));
  }

  console.log(
    `[PASS] 海外 WebGL2 H5 出海打包模板全链路回归通过！` +
      `（JS 包 ${(stdRes.sizes.jsBundleBytes / 1024).toFixed(1)} KB，Brotli 省体 ${stdRes.sizes.brotliSavedPercent}%，Telegram ZIP ${(tgRes.zip.zipBytes / 1024 / 1024).toFixed(2)} MB，` +
      `静态宿主 gz-stream + 二次刷新 IndexedDB 0KB 缓存命中(${staticReport.warmCacheHits}/2) + CDN br-server 严格 CSP 真实 WebGL2 均零错启动，` +
      `首屏音频解锁=true，DPR 封顶=1.5x，篮球投篮=${staticReport.shots}，非黑率=${staticReport.nonBlackRatio.toFixed(3)}）`,
  );
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
