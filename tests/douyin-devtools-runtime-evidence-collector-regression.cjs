#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const WebSocket = require("ws");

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
  fs.writeFileSync(
    screenshotPath,
    `${JSON.stringify({
      status: "passed",
      report: {
        directVisualPresent: true,
        godotBasketballScenePresent: true,
        markerFallbackAccepted: false,
        visualFrameChanged: true,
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
    ]);

    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    assert.equal(result.status, 0, result.stderr || result.stdout);

    const consoleText = fs.readFileSync(consoleOutputPath, "utf8");
    assert.match(consoleText, /\[JsBradge]\[info]\[papi-smoke-passed]/);

    const imported = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    assert.equal(imported.evidenceSource, "douyin-devtools-console-import");
    assert.equal(imported.importGate.status, "passed");
    assert.equal(imported.importGate.papiRuntimeObservation.requiredSmoke.dispatcherBackend, "web-wasm-cpp");
    assert.equal(imported.importGate.papiRuntimeObservation.elapsedMs, 42);
  } finally {
    await cdp.close();
  }

  console.log("抖音 DevTools runtime evidence 采集器回归通过。");
}

async function createFakeCdpServer(projectDir) {
  const wsServer = new WebSocket.Server({ port: 0 });
  await onceListening(wsServer);
  const wsPort = wsServer.address().port;

  wsServer.on("connection", socket => {
    socket.on("message", raw => {
      const message = JSON.parse(String(raw));
      socket.send(JSON.stringify({ id: message.id, result: {} }));
      if (message.method === "Runtime.enable") {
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
    close: async () => {
      await new Promise(resolve => wsServer.close(resolve));
      await new Promise(resolve => httpServer.close(resolve));
    },
  };
}

function emitRuntimeLogs(socket) {
  for (const line of [
    `[JsBradge][info][render-strategy-selected] {"mode":"godot-webgl-direct"}`,
    `[JsBradge][info][godot-started] {"reason":"engine-start"}`,
    `[JsBradge][info][godot-render-diagnostic] {"source":"webgl.create_context.result","detail":{"canvasId":"godot-canvas","width":960,"height":540,"contextType":"webgl1","maxFragmentUniformVectors":512,"maxVertexUniformVectors":1024,"maxTextureImageUnits":8,"maxCombinedTextureImageUnits":16}}`,
    `[JsBradge][info][godot-render-diagnostic] {"source":"webgl.commit_frame","detail":{}}`,
    `[JsBradge][info][douyin-papi-smoke-started] {"reason":"engine-start","startedAt":1000}`,
    `[JsBradge][info][papi-smoke-passed] {"status":"passed","startedAt":1000,"completedAt":1042,"elapsedMs":42,"operations":3,"requiredSmoke":{"op":"papi.node.get","target":"BasketballController","dispatcherBackend":"web-wasm-cpp","result":"ok"}}`,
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
