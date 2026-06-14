#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildDouyinRendererRuntimeGate } = require("../douyin-runtime-report/douyin-runtime-report.cjs");
const { buildRendererRuntimeReport } = require("../wechat-runtime-report/wechat-runtime-report.cjs");

const root = path.resolve(__dirname, "..", "..");
const DEFAULT_WECHAT_RUNTIME_EVIDENCE_FILE = ".generated-checks/wechat-devtools-runtime-log.json";
const WECHAT_RUNTIME_EVIDENCE_ENV = "JSBRADGE_WECHAT_RUNTIME_EVIDENCE_FILE";
const DOUYIN_RUNTIME_EVIDENCE_ENV = "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE";

main();

function main() {
  const wechatEvidencePath = resolveInputPath(
    process.env[WECHAT_RUNTIME_EVIDENCE_ENV] || DEFAULT_WECHAT_RUNTIME_EVIDENCE_FILE,
    WECHAT_RUNTIME_EVIDENCE_ENV,
  );
  const douyinEvidencePath = resolveRequiredEnvPath(DOUYIN_RUNTIME_EVIDENCE_ENV);

  const wechatEvidence = readJson(wechatEvidencePath, "微信 runtime evidence");
  const douyinEvidence = readJson(douyinEvidencePath, "抖音 runtime evidence");
  const wechatObservation = assertWechatRuntimeEvidence(wechatEvidence, wechatEvidencePath);
  const douyinObservation = assertDouyinRuntimeEvidence(douyinEvidence, douyinEvidencePath);

  console.log("小游戏 Web/WASM PAPI runtime 证据已闭合。");
  console.log(`- wechat=runtime-observed elapsedMs=${wechatObservation.elapsedMs} dispatcherBackend=web-wasm-cpp`);
  console.log(`- douyin=runtime-observed elapsedMs=${douyinObservation.elapsedMs} dispatcherBackend=web-wasm-cpp`);
}

function assertWechatRuntimeEvidence(evidence, evidencePath) {
  const report = buildRendererRuntimeReport(evidence);
  assert.equal(report.renderStrategy, "godot-webgl-direct", `微信 runtime evidence 必须为 godot-webgl-direct：${evidencePath}`);
  assert.equal(report.godotStarted, true, `微信 runtime evidence 必须证明 Godot 已启动：${evidencePath}`);
  assert.equal(report.godotRenderBlocked, false, `微信 runtime evidence 不允许 Godot 渲染阻塞：${evidencePath}`);
  assert.ok(report.webglVersion, `微信 runtime evidence 必须包含 WebGL 能力观测：${evidencePath}`);
  assert.ok(report.canvas.width > 0 && report.canvas.height > 0, `微信 runtime evidence 必须包含有效 canvas 尺寸：${evidencePath}`);
  assert.equal(report.fallbackRejected, true, `微信 runtime evidence 必须拒绝 fallback 作为商业结果：${evidencePath}`);

  const observation = readPapiRuntimeObservation(evidence.logs, "wechat-papi-smoke-started", {
    op: "papi.node.get",
    target: "BasketballController",
    dispatcherBackend: "web-wasm-cpp",
    result: "ok",
  });
  assert.ok(observation, `微信 runtime evidence 必须包含 runtime-observed papi-smoke-passed：${evidencePath}`);
  return observation;
}

function assertDouyinRuntimeEvidence(evidence, evidencePath) {
  const gate = buildDouyinRendererRuntimeGate({
    ...evidence,
    requirePapiRuntimeObservation: true,
  });
  assert.equal(gate.status, "passed", `抖音 runtime evidence 未闭合：${gate.failures.join("；")}；文件=${evidencePath}`);
  assert.ok(gate.papiRuntimeObservation, `抖音 runtime evidence 必须包含 runtime-observed papi-smoke-passed：${evidencePath}`);
  return gate.papiRuntimeObservation;
}

function readPapiRuntimeObservation(logs, startSource, requiredSmokeFallback) {
  if (!Array.isArray(logs)) {
    return null;
  }
  const passed = logs
    .filter(entry => entry && entry.source === "papi-smoke-passed" && entry.detail && entry.detail.status === "passed")
    .at(-1);
  if (!passed) {
    return null;
  }
  const start = logs
    .filter(entry => entry && entry.source === startSource && Number(entry.timestamp || entry.detail?.startedAt || 0) <= Number(passed.timestamp || passed.detail?.completedAt || 0))
    .at(-1);
  const detail = passed.detail || {};
  const startedAt = Number(detail.startedAt || start?.timestamp || start?.detail?.startedAt || 0);
  const completedAt = Number(detail.completedAt || passed.timestamp || 0);
  const elapsedMs = Number(detail.elapsedMs ?? (startedAt > 0 && completedAt >= startedAt ? completedAt - startedAt : NaN));
  const requiredSmoke = {
    ...requiredSmokeFallback,
    ...(detail.requiredSmoke || {}),
  };
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return null;
  }
  if (
    requiredSmoke.op !== "papi.node.get" ||
    requiredSmoke.target !== "BasketballController" ||
    requiredSmoke.dispatcherBackend !== "web-wasm-cpp" ||
    requiredSmoke.result !== "ok"
  ) {
    return null;
  }
  return {
    source: "papi-smoke-passed",
    transport: passed.transport || "",
    startedAt,
    completedAt,
    elapsedMs,
    operationCount: Number(detail.operations || 0),
    requiredSmoke,
  };
}

function resolveRequiredEnvPath(envName) {
  const value = String(process.env[envName] || "").trim();
  assert.ok(value, `缺少必填环境变量 ${envName}，不能闭合抖音 runtime 证据。`);
  return resolveInputPath(value, envName);
}

function resolveInputPath(value, label) {
  const resolved = path.isAbsolute(value) ? value : path.join(root, value);
  assert.ok(fs.existsSync(resolved), `${label} 指向的 evidence 文件不存在：${value}`);
  assert.ok(fs.statSync(resolved).isFile(), `${label} 必须指向 evidence 文件：${value}`);
  return resolved;
}

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`${label} 不是可读取的 JSON：${filePath}；${error.message}`);
  }
}
