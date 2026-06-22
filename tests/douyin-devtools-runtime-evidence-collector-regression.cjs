#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const WebSocket = require("ws");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
  packageJson.scripts["collect:douyin-renderer-runtime-evidence"],
  "node tools/douyin-runtime-report/collect-devtools-runtime-evidence.cjs",
  "package.json 必须提供抖音 DevTools runtime evidence 采集命令。",
);

main().catch(error => {
  console.error(error);
  process.exit(1);
});

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-douyin-cdp-evidence-"));
  const projectDir = path.join(workDir, "douyingame");
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(
    path.join(projectDir, "project.config.json"),
    `${JSON.stringify({ appid: "ttd955afe847317fb202", projectname: "jsbradge-commercial-game" }, null, 2)}\n`,
    "utf8",
  );

  const manifestPath = path.join(projectDir, "jsbradge.package.json");
  const screenshotPath = path.join(workDir, "douyin-console-screenshot.json");
  const consoleOutputPath = path.join(workDir, "douyin-console.txt");
  const outputPath = path.join(workDir, "douyin-renderer-runtime-evidence.json");

  fs.writeFileSync(
    manifestPath,
    `${JSON.stringify({
      platform: "douyin",
      profile: { name: "basketball" },
      godot: { renderStrategy: { mode: "godot-webgl-direct" } },
      commercialBoundary: {
        noGameBusinessLogic: true,
        noCanvasBusinessRedraw: true,
        noFallbackAsCommercialResult: true,
      },
    }, null, 2)}\n`,
    "utf8",
  );
  const cdp = await createFakeCdpServer(projectDir);
  try {
    assert.ok(await canReadFakeCdpList(cdp.httpPort), "fake CDP /json/list must be reachable before running collector.");
    const result = await runNode([
      "tools/douyin-runtime-report/collect-devtools-runtime-evidence.cjs",
      "--skip-open",
      "--project",
      projectDir,
      "--manifest",
      manifestPath,
      "--console-screenshot",
      screenshotPath,
      "--console-output",
      consoleOutputPath,
      "--output",
      outputPath,
      "--cdp-port",
      String(cdp.httpPort),
      "--timeout-ms",
      "4000",
      "--check-final",
      "--reload",
    ]);

    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    assert.equal(result.status, 0, result.stderr || result.stdout);

    const consoleText = fs.readFileSync(consoleOutputPath, "utf8");
    assert.match(consoleText, /\[JsBradge]\[info]\[typed-abi-smoke-passed]/);
    assert.ok(fs.existsSync(screenshotPath), "collector must write Douyin screenshot diagnostic JSON when --console-screenshot is requested.");
    const screenshotReport = JSON.parse(fs.readFileSync(screenshotPath, "utf8"));
    assert.equal(screenshotReport.status, "passed");
    assert.equal(screenshotReport.report.godotBasketballScenePresent, true);
    assert.equal(screenshotReport.report.markerFallbackAccepted, false);
    assert.ok(fs.existsSync(screenshotReport.report.screenshotPath), "collector must persist the captured Douyin screenshot PNG beside the JSON report.");

    const imported = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    assert.equal(imported.evidenceSource, "douyin-devtools-console-import");
    assert.equal(imported.importGate.status, "passed");
    assert.equal(imported.importGate.typedAbiRuntimeObservation.requiredSmoke.dispatcherBackend, "web-wasm-typed-abi");
    assert.equal(imported.importGate.typedAbiRuntimeObservation.elapsedMs, 42);
    assert.ok(cdp.methods.includes("Page.addScriptToEvaluateOnNewDocument"), "collector must inject runtime evidence flags before reload.");
    assert.ok(cdp.methods.includes("Page.reload"), "collector must reload the MiniApp runtime target when --reload is requested.");
    assert.ok(cdp.methods.includes("Page.captureScreenshot"), "collector must capture a real Douyin runtime screenshot before final import.");
    assert.equal(cdp.screenshotAttempts, 3, "collector must retry when the Douyin screenshot socket closes or captures a non-commercial frame.");
    assert.ok(
      cdp.scriptSources.some(source =>
        source.includes("__jsbradgeRuntimeLogSession") &&
        source.includes("douyin-cdp-evidence") &&
        source.includes("__jsbradgeDebugRuntimeLogs") &&
        source.includes("__jsbradgeForceTypedAbiSmoke")
      ),
      "collector must inject runtime log session, debug flags, and typed ABI smoke force flag before the MiniApp runtime starts.",
    );
  } finally {
    await cdp.close();
  }

  console.log("抖音 DevTools runtime evidence 采集器回归通过。");
}

async function createFakeCdpServer(projectDir) {
  const wsServer = new WebSocket.Server({ port: 0 });
  await onceListening(wsServer);
  const wsPort = wsServer.address().port;
  const methods = [];
  const scriptSources = [];
  let screenshotAttempts = 0;

  wsServer.on("connection", (socket, request) => {
    socket.on("message", raw => {
      const message = JSON.parse(String(raw));
      methods.push(message.method);
      if (message.method === "Page.addScriptToEvaluateOnNewDocument") {
        scriptSources.push(String(message.params && message.params.source || ""));
      }
      if (message.method === "Page.captureScreenshot") {
        screenshotAttempts += 1;
        if (screenshotAttempts === 1) {
          socket.close();
          return;
        }
        socket.send(JSON.stringify({
          id: message.id,
          result: {
            data: screenshotAttempts === 2
              ? createDarkScreenshotBase64()
              : createCommercialBasketballScreenshotBase64(),
          },
        }));
        return;
      }
      socket.send(JSON.stringify({ id: message.id, result: {} }));
      if (message.method === "Runtime.enable" && request.url.includes("miniapp-runtime")) {
        setTimeout(() => emitRuntimeLogs(socket), 20);
      }
    });
  });

  const httpServer = http.createServer((request, response) => {
    if (request.url === "/json/list") {
      const body = JSON.stringify([
        {
          id: "front-page",
          type: "page",
          title: "index.html#/projects",
          url: "file:///front-page/index.html#/projects",
          webSocketDebuggerUrl: `ws://127.0.0.1:${wsPort}/devtools/page/front-page`,
        },
        {
          id: "microgame-workbench",
          type: "page",
          title: "microgame workbench",
          url: `file:///workbench/index.html?projectPath=${encodeURIComponent(projectDir)}`,
          webSocketDebuggerUrl: `ws://127.0.0.1:${wsPort}/devtools/page/microgame-workbench`,
        },
        {
          id: "miniapp-runtime",
          type: "webview",
          title: "MiniApp Webview",
          description: JSON.stringify({ openApplicationType: "microgame" }),
          url: `https://developer.open-douyin.com/simulator/microgame?projectPath=${encodeURIComponent(projectDir)}`,
          webSocketDebuggerUrl: `ws://127.0.0.1:${wsPort}/devtools/page/miniapp-runtime`,
        },
      ]);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(body);
      return;
    }
    response.writeHead(404);
    response.end("not found");
  });
  await new Promise(resolve => httpServer.listen(0, "127.0.0.1", resolve));

  return {
    httpPort: httpServer.address().port,
    methods,
    scriptSources,
    get screenshotAttempts() {
      return screenshotAttempts;
    },
    close: async () => {
      await new Promise(resolve => wsServer.close(resolve));
      await new Promise(resolve => httpServer.close(resolve));
    },
  };
}

function createDarkScreenshotBase64() {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [28, 28, 28, 255]);
  return PNG.sync.write(png).toString("base64");
}

function createCommercialBasketballScreenshotBase64() {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [12, 18, 24, 255]);
  fillRect(png, 38, 180, 315, 445, [28, 102, 82, 255]);
  fillRect(png, 72, 118, 54, 58, [218, 228, 232, 255]);
  fillRect(png, 76, 174, 48, 16, [224, 82, 34, 255]);
  fillCircle(png, 95, 447, 27, [222, 90, 32, 255]);
  fillRect(png, 92, 420, 6, 54, [112, 58, 28, 255]);
  fillRect(png, 68, 444, 54, 6, [112, 58, 28, 255]);
  return PNG.sync.write(png).toString("base64");
}

function fillRect(png, x, y, width, height, rgba) {
  for (let yy = y; yy < y + height; yy += 1) {
    for (let xx = x; xx < x + width; xx += 1) {
      const offset = (yy * png.width + xx) * 4;
      png.data[offset] = rgba[0];
      png.data[offset + 1] = rgba[1];
      png.data[offset + 2] = rgba[2];
      png.data[offset + 3] = rgba[3];
    }
  }
}

function fillCircle(png, centerX, centerY, radius, rgba) {
  const radiusSquared = radius * radius;
  for (let yy = centerY - radius; yy <= centerY + radius; yy += 1) {
    for (let xx = centerX - radius; xx <= centerX + radius; xx += 1) {
      if ((xx - centerX) ** 2 + (yy - centerY) ** 2 > radiusSquared) {
        continue;
      }
      const offset = (yy * png.width + xx) * 4;
      png.data[offset] = rgba[0];
      png.data[offset + 1] = rgba[1];
      png.data[offset + 2] = rgba[2];
      png.data[offset + 3] = rgba[3];
    }
  }
}

function emitRuntimeLogs(socket) {
  for (const line of [
    `[JsBradge][info][render-strategy-selected] {"mode":"godot-webgl-direct"}`,
    `[JsBradge][info][godot-started] {"reason":"engine-start"}`,
    `[JsBradge][info][godot-render-diagnostic] {"source":"webgl.create_context.result","detail":{"canvasId":"godot-canvas","width":960,"height":540,"contextType":"webgl1","maxFragmentUniformVectors":512,"maxVertexUniformVectors":1024,"maxTextureImageUnits":8,"maxCombinedTextureImageUnits":16}}`,
    `[JsBradge][info][godot-render-diagnostic] {"source":"webgl.commit_frame","detail":{}}`,
    `[JsBradge][info][douyin-typed-abi-smoke-started] {"reason":"engine-start","startedAt":1000}`,
    `[JsBradge][info][typed-abi-smoke-passed] {"status":"passed","startedAt":1000,"completedAt":1042,"elapsedMs":42,"operations":3,"requiredSmoke":{"op":"typed.method.call","target":"BasketballController","dispatcherBackend":"web-wasm-typed-abi","result":"typed-abi-smoke-passed"}}`,
  ]) {
    socket.send(JSON.stringify({
      method: "Runtime.consoleAPICalled",
      params: {
        type: "log",
        timestamp: Date.now(),
        args: [{ type: "string", value: line }],
      },
    }));
  }
}

function onceListening(server) {
  return new Promise(resolve => server.once("listening", resolve));
}

function canReadFakeCdpList(port) {
  return new Promise(resolve => {
    http
      .get(`http://127.0.0.1:${port}/json/list`, response => {
        response.resume();
        response.on("end", () => resolve(response.statusCode === 200));
      })
      .on("error", () => resolve(false));
  });
}

function runNode(args) {
  return new Promise(resolve => {
    const child = childProcess.spawn(process.execPath, args, {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", chunk => {
      stderr += chunk.toString();
    });
    child.on("close", status => {
      resolve({ status, stdout, stderr });
    });
  });
}
