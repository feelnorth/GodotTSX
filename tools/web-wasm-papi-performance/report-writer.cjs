#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const REPORT_DIR = path.join(root, ".generated-checks", "web-wasm-papi-performance");
const REPORT_JSON_PATH = path.join(REPORT_DIR, "web-wasm-papi-performance-report.json");
const REPORT_MARKDOWN_PATH = path.join(REPORT_DIR, "web-wasm-papi-performance-report.md");
const REPORT_JSON_RELATIVE = ".generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json";
const REPORT_MARKDOWN_RELATIVE = ".generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.md";

const PLATFORM_CONFIGS = Object.freeze({
  wechat: {
    platform: "wechat",
    displayName: "微信",
    runtimeBackend: "wechat-jsvm",
    packageDir: "godot-js-bridge-demo/build/wechatgame",
    manifest: "godot-js-bridge-demo/build/wechatgame/jsbradge.package.json",
    runtimeLog: ".generated-checks/wechat-devtools-runtime-log.json",
    startLogSource: "wechat-papi-smoke-started",
    packageTool: "tools/package-wechat-minigame/package-wechat-minigame.cjs",
  },
  douyin: {
    platform: "douyin",
    displayName: "抖音",
    runtimeBackend: "douyin-jsvm",
    packageDir: "godot-js-bridge-demo/build/douyingame",
    manifest: "godot-js-bridge-demo/build/douyingame/jsbradge.package.json",
    runtimeLog: ".generated-checks/douyin-renderer-runtime-evidence.json",
    startLogSource: "douyin-papi-smoke-started",
    packageTool: "tools/package-douyin-minigame/package-douyin-minigame.cjs",
  },
});

function writeWebWasmPapiPerformanceReport(options = {}) {
  const report = createWebWasmPapiPerformanceReport(options);
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(REPORT_MARKDOWN_PATH, withUtf8Bom(renderMarkdown(report)), "utf8");
  return report;
}

function createWebWasmPapiPerformanceReport(options = {}) {
  const sourceCommit = options.sourceCommit || gitHead();
  return {
    schemaVersion: 1,
    kind: "web-wasm-papi-performance-report",
    generatedBy: "tools/web-wasm-papi-performance/report-writer.cjs",
    generatedAt: new Date().toISOString(),
    sourceAudit: {
      sourceCommit,
      reportMustMatchHead: true,
    },
    runtimeKind: "minigame-host",
    dispatcherBackend: "web-wasm-cpp",
    finalCommercialClaimAllowed: false,
    commercialUse: {
      claimScope: "baseline-performance-evidence",
      notComparableToPuertsUntilSameDeviceBenchmark: true,
    },
    commercialBoundary:
      "该报告证明微信/抖音小游戏包的 web-wasm-cpp PAPI 热路径、artifact、smoke 合同与 elapsedMs instrumentation；不替代真机 FPS、内存、审核发布或 Puerts 同机性能对比。",
    platforms: {
      wechat: collectPlatformEvidence(PLATFORM_CONFIGS.wechat, sourceCommit),
      douyin: collectPlatformEvidence(PLATFORM_CONFIGS.douyin, sourceCommit),
    },
  };
}

function collectPlatformEvidence(config, sourceCommit) {
  const manifest = readJson(config.manifest);
  const commercialManifest = manifest.commercialManifest || {};
  assert.equal(commercialManifest.platform, config.platform);
  assert.equal(commercialManifest.runtimeBackend?.kind, "minigame-host");
  assert.equal(commercialManifest.runtimeBackend?.engine, config.runtimeBackend);
  assert.equal(commercialManifest.runtimeBackend?.embeddedJsEngineIncluded, false);
  assert.equal(commercialManifest.typescript?.businessOwner, "typescript");
  assert.equal(commercialManifest.renderStrategy?.mode, "godot-webgl-direct");
  assert.equal(commercialManifest.renderStrategy?.godotRendererExpected, true);
  assert.equal(commercialManifest.renderStrategy?.hostVisualBusinessLogicForbidden, true);
  assert.equal(commercialManifest.packageBoundary?.noGameBusinessLogicInHost, true);
  assert.equal(commercialManifest.packageBoundary?.noFallbackAsCommercialResult, true);

  const dispatcher = commercialManifest.godot?.dispatcher || {};
  assert.equal(dispatcher.backend, "web-wasm-cpp");
  assert.equal(dispatcher.contract, "jsbradge-papi-dispatch-v1");
  assert.equal(dispatcher.owner, "godot-web-wasm");
  assert.equal(dispatcher.gdscriptSemanticFallbackAllowed, false);

  const sourceAudit = dispatcher.sourceAudit || {};
  assert.equal(sourceAudit.sourceCommit, sourceCommit, `${config.platform} web-wasm-cpp sourceAudit 必须匹配当前 HEAD。`);
  assert.equal(sourceAudit.dispatcherBackend, "web-wasm-cpp");
  assert.equal(sourceAudit.requiredSmoke?.op, "papi.node.get");
  assert.equal(sourceAudit.requiredSmoke?.target, "BasketballController");
  assert.equal(sourceAudit.requiredSmoke?.dispatcherBackend, "web-wasm-cpp");
  assert.equal(sourceAudit.requiredSmoke?.result, "ok");

  const requiredSmoke = dispatcher.requiredSmoke || {};
  assert.equal(requiredSmoke.op, "papi.node.get");
  assert.equal(requiredSmoke.target, "BasketballController");
  assert.equal(requiredSmoke.dispatcherBackend, "web-wasm-cpp");
  assert.equal(requiredSmoke.result, "ok");

  const gameJsRelative = path.join(config.packageDir, "game.js").replace(/\\/g, "/");
  const gameJs = read(gameJsRelative);
  assert.match(gameJs, /papi-smoke-passed/);
  assert.match(gameJs, /papi-basketball-smoke-passed/);
  assert.match(gameJs, /dispatcherBackend:\s*"web-wasm-cpp"/);
  assert.match(gameJs, /elapsedMs:\s*smokeCompletedAt - smokeStartedAt/);
  assert.match(gameJs, /callPapiSmoke\("papi\.node\.get"/);
  assert.match(gameJs, /BasketballGameManager/);
  const smokeOperationCount = extractSmokeOperationCount(gameJs);
  const runtimeObservation = readRuntimeObservation(config);

  return {
    platform: config.platform,
    displayName: config.displayName,
    runtimeKind: "minigame-host",
    runtimeBackend: config.runtimeBackend,
    dispatcherBackend: "web-wasm-cpp",
    renderStrategy: commercialManifest.renderStrategy.mode,
    mainScene: commercialManifest.godot.mainScene,
    packageManifest: config.manifest,
    gameJs: gameJsRelative,
    requiredSmoke,
    metrics: {
      smokeOperationCount,
      elapsedMsFieldInstrumented: true,
      elapsedMs: runtimeObservation?.elapsedMs ?? null,
      elapsedMsObserved: Boolean(runtimeObservation),
      elapsedMsSource: runtimeObservation ? config.runtimeLog : "package-static-instrumentation",
      dispatcherWasmBytes: Number(dispatcher.artifact?.size || 0),
      dispatcherWasmCompressedBytes: Number(dispatcher.artifact?.compressedSize || 0),
      mainPackBytes: Number(sourceAudit.mainPackBytes || 0),
      tsBundleDigest: sourceAudit.tsBundleDigest || "",
    },
    runtimeObservation,
    sourceAudit: {
      sourceCommit: sourceAudit.sourceCommit,
      generatedBy: sourceAudit.generatedBy,
      packageTool: config.packageTool,
      artifactTarget: sourceAudit.artifactTarget,
      artifactSha256: sourceAudit.artifactSha256,
      artifactBytes: sourceAudit.artifactBytes,
      mainPackTarget: sourceAudit.mainPackTarget,
      mainPackSha256: sourceAudit.mainPackSha256,
      mainPackPackaging: sourceAudit.mainPackPackaging,
    },
  };
}

function extractSmokeOperationCount(gameJs) {
  const match = gameJs.match(/operations:\s*(\d+)/);
  assert.ok(match, "web-wasm-cpp PAPI smoke 必须记录操作次数。");
  const operations = Number(match[1]);
  assert.ok(operations > 0, "web-wasm-cpp PAPI smoke 操作次数必须大于 0。");
  return operations;
}

function readRuntimeObservation(config) {
  const logPath = path.join(root, config.runtimeLog);
  if (!fs.existsSync(logPath)) {
    return null;
  }
  const report = JSON.parse(fs.readFileSync(logPath, "utf8"));
  const logs = Array.isArray(report.logs) ? report.logs : [];
  if (logs.length === 0) {
    return null;
  }
  const passed = logs
    .filter(entry => entry?.source === "papi-smoke-passed" && entry.detail?.status === "passed")
    .at(-1);
  if (!passed) {
    return null;
  }
  const start = logs
    .filter(entry => entry?.source === config.startLogSource && Number(entry.timestamp) <= Number(passed.timestamp))
    .at(-1);
  const startedAt = Number(passed.detail?.startedAt || start?.timestamp || 0);
  const completedAt = Number(passed.detail?.completedAt || passed.timestamp || 0);
  const elapsedMs = Number(passed.detail?.elapsedMs ?? (startedAt > 0 && completedAt >= startedAt ? completedAt - startedAt : NaN));
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return null;
  }
  return {
    source: config.runtimeLog,
    transport: passed.transport || "",
    startedAt,
    completedAt,
    elapsedMs,
    operationCount: Number(passed.detail?.operations || 0),
  };
}

function assertWebWasmPapiPerformanceReportFresh() {
  assert.ok(fs.existsSync(REPORT_JSON_PATH), `缺少 web-wasm-cpp PAPI 性能报告：${REPORT_JSON_RELATIVE}`);
  assert.ok(fs.existsSync(REPORT_MARKDOWN_PATH), `缺少 web-wasm-cpp PAPI 性能报告：${REPORT_MARKDOWN_RELATIVE}`);
  const report = JSON.parse(fs.readFileSync(REPORT_JSON_PATH, "utf8"));
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, "web-wasm-papi-performance-report");
  assert.equal(report.runtimeKind, "minigame-host");
  assert.equal(report.dispatcherBackend, "web-wasm-cpp");
  assert.equal(report.finalCommercialClaimAllowed, false);
  assert.equal(report.commercialUse?.claimScope, "baseline-performance-evidence");
  assert.equal(report.commercialUse?.notComparableToPuertsUntilSameDeviceBenchmark, true);
  assert.equal(report.sourceAudit.sourceCommit, gitHead(), "web-wasm-cpp PAPI 性能报告必须绑定当前 HEAD。");
  for (const [platform, expectedBackend] of Object.entries({ wechat: "wechat-jsvm", douyin: "douyin-jsvm" })) {
    const item = report.platforms?.[platform];
    assert.ok(item, `web-wasm-cpp PAPI 性能报告缺少 ${platform} 平台。`);
    assert.equal(item.runtimeBackend, expectedBackend);
    assert.equal(item.dispatcherBackend, "web-wasm-cpp");
    assert.equal(item.requiredSmoke.op, "papi.node.get");
    assert.equal(item.requiredSmoke.target, "BasketballController");
    assert.equal(item.requiredSmoke.result, "ok");
    assert.equal(item.metrics.elapsedMsFieldInstrumented, true);
    assert.ok(item.metrics.smokeOperationCount > 0);
    assert.ok(item.metrics.dispatcherWasmBytes > 0);
    assert.equal(item.sourceAudit.sourceCommit, gitHead());
  }
  const markdown = fs.readFileSync(REPORT_MARKDOWN_PATH, "utf8");
  assert.match(markdown, /# Web\/WASM PAPI 性能报告/);
  assert.match(markdown, /web-wasm-cpp/);
  assert.match(markdown, /wechat-jsvm/);
  assert.match(markdown, /douyin-jsvm/);
  assert.match(markdown, /elapsedMs/);
  console.log("web-wasm-cpp PAPI 性能报告已是最新。");
}

function renderMarkdown(report) {
  const rows = Object.values(report.platforms).map(item => {
    const observed = item.metrics.elapsedMsObserved ? `${item.metrics.elapsedMs} ms` : "未采集 runtime 样本";
    return `| ${item.displayName} | ${item.runtimeBackend} | ${item.dispatcherBackend} | ${item.metrics.smokeOperationCount} | ${observed} | ${item.metrics.dispatcherWasmBytes} |`;
  });
  return [
    "# Web/WASM PAPI 性能报告",
    "",
    `生成时间：${report.generatedAt}`,
    `提交：${report.sourceAudit.sourceCommit}`,
    "",
    "## 结论",
    "",
    "- 当前报告证明微信/抖音小游戏包使用宿主 JSVM，并通过 `web-wasm-cpp` dispatcher 进入 Godot Web/WASM C++ PAPI 热路径。",
    "- `elapsedMs` 只在存在 runtime log 样本时代表真实观测；未采集 runtime 样本的平台只证明包内已具备耗时 instrumentation。",
    "- 本报告不替代真机 FPS、内存、审核发布或 Puerts 同机性能对比，也不允许声明完整最终商业级全平台闭合。",
    "",
    "## 指标",
    "",
    "| 平台 | JS runtime | dispatcher | smoke operations | elapsedMs | dispatcher wasm bytes |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "## Smoke 合同",
    "",
    "| 平台 | op | target | result | sourceCommit |",
    "| --- | --- | --- | --- | --- |",
    ...Object.values(report.platforms).map(item =>
      `| ${item.displayName} | ${item.requiredSmoke.op} | ${item.requiredSmoke.target} | ${item.requiredSmoke.result} | ${item.sourceAudit.sourceCommit} |`),
    "",
  ].join("\n");
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function gitHead() {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

if (require.main === module) {
  if (process.argv.includes("--check")) {
    assertWebWasmPapiPerformanceReportFresh();
  } else {
    writeWebWasmPapiPerformanceReport();
    console.log(`已生成 web-wasm-cpp PAPI 性能报告：${REPORT_JSON_RELATIVE}`);
  }
}

module.exports = {
  REPORT_JSON_RELATIVE,
  REPORT_MARKDOWN_RELATIVE,
  assertWebWasmPapiPerformanceReportFresh,
  createWebWasmPapiPerformanceReport,
  writeWebWasmPapiPerformanceReport,
};
