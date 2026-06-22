"use strict";

const { buildRendererRuntimeReport } = require("../wechat-runtime-report/wechat-runtime-report.cjs");
const { REQUIRED_WEB_TYPED_ABI_SMOKE } = require("../../mini-game-host/shared-sdk/commercial-manifest.js");

function buildDouyinRendererRuntimeGate(input = {}) {
  const packageSnapshot = input.packageSnapshot || {};
  const manifest = packageSnapshot.manifest || {};
  const report = buildRendererRuntimeReport(input);
  const typedAbiRuntimeObservation = readTypedAbiRuntimeObservation(input.logs || []);
  const screenshotStatus = input.consoleScreenshot && input.consoleScreenshot.status
    ? String(input.consoleScreenshot.status)
    : "";
  const failures = [];

  if (manifest.platform !== "douyin") {
    failures.push(`platform must be douyin, got ${manifest.platform || "unknown"}.`);
  }
  if (report.renderStrategy !== "godot-webgl-direct") {
    failures.push(`renderStrategy must be godot-webgl-direct, got ${report.renderStrategy || "unknown"}.`);
  }
  if (!report.godotStarted) {
    failures.push("Godot runtime did not start.");
  }
  if (report.godotRenderBlocked) {
    failures.push(`Godot renderer was blocked: ${report.blockedReason || "unknown"}.`);
  }
  if (!report.webglVersion) {
    failures.push("Godot WebGL runtime capabilities were not observed.");
  }
  if (!report.canvas.width || !report.canvas.height) {
    failures.push("Godot canvas size was not observed.");
  }
  if (report.fallbackRejected !== true) {
    failures.push("Renderer fallback was not explicitly rejected.");
  }
  if (screenshotStatus !== "passed") {
    failures.push(`Douyin screenshot diagnostic must pass, got ${screenshotStatus || "missing"}.`);
  }
  if (report.basketballCommercialScenePresent !== true) {
    failures.push("Douyin renderer screenshot must show the commercial basketball scene.");
  }
  if (hasRejectedBoundary(manifest)) {
    failures.push("Commercial boundary is missing no-game-logic/no-redraw/no-fallback guarantees.");
  }
  if (input.requireTypedAbiRuntimeObservation === true && !typedAbiRuntimeObservation) {
    failures.push(
      "缺少 runtime-observed typed-abi-smoke-passed：detail.status=passed、elapsedMs 非负、dispatcherBackend=web-wasm-typed-abi、requiredSmoke.op=typed.method.call、target=BasketballController。",
    );
  }

  return {
    status: failures.length === 0 ? "passed" : "failed",
    platform: "douyin",
    evidenceSource: input.evidenceSource || "unknown",
    rendererClosed: failures.length === 0,
    report,
    typedAbiRuntimeObservation,
    failures,
    boundary:
      "Douyin renderer runtime gate only accepts real target-platform evidence. Static package validation, marker output, DirectVisual fallback, and mini-game-side business redraw do not close Renderer. Final runtime evidence must prove web-wasm-typed-abi, not PAPI.",
  };
}

function readTypedAbiRuntimeObservation(logs) {
  if (!Array.isArray(logs)) {
    return null;
  }
  const passed = logs
    .filter(entry => entry && entry.source === "typed-abi-smoke-passed" && entry.detail && entry.detail.status === "passed")
    .at(-1);
  if (!passed) {
    return null;
  }
  const detail = passed.detail || {};
  const startedAt = Number(detail.startedAt || findStartTimestamp(logs, passed.timestamp) || 0);
  const completedAt = Number(detail.completedAt || passed.timestamp || 0);
  const elapsedMs = Number(detail.elapsedMs ?? (startedAt > 0 && completedAt >= startedAt ? completedAt - startedAt : NaN));
  const requiredSmoke = detail.requiredSmoke || {};
  const normalizedRequiredSmoke = {
    op: requiredSmoke.op || detail.op || null,
    target: requiredSmoke.target || detail.target || null,
    dispatcherBackend: requiredSmoke.dispatcherBackend || detail.dispatcherBackend || null,
    result: requiredSmoke.result || detail.result || null,
  };
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return null;
  }
  if (
    normalizedRequiredSmoke.op !== REQUIRED_WEB_TYPED_ABI_SMOKE.op ||
    normalizedRequiredSmoke.target !== REQUIRED_WEB_TYPED_ABI_SMOKE.target ||
    normalizedRequiredSmoke.dispatcherBackend !== REQUIRED_WEB_TYPED_ABI_SMOKE.dispatcherBackend ||
    normalizedRequiredSmoke.result !== REQUIRED_WEB_TYPED_ABI_SMOKE.result
  ) {
    return null;
  }
  return {
    source: "typed-abi-smoke-passed",
    transport: passed.transport || "",
    startedAt,
    completedAt,
    elapsedMs,
    operationCount: Number(detail.operations || 0),
    requiredSmoke: normalizedRequiredSmoke,
  };
}

function findStartTimestamp(logs, completedTimestamp) {
  const completedAt = Number(completedTimestamp || 0);
  const start = logs
    .filter(entry => entry && entry.source === "douyin-typed-abi-smoke-started")
    .filter(entry => completedAt <= 0 || Number(entry.timestamp || 0) <= completedAt)
    .at(-1);
  return start ? Number(start.timestamp || 0) : 0;
}

function hasRejectedBoundary(manifest) {
  const boundary = manifest && manifest.commercialBoundary;
  return !(
    boundary &&
    boundary.noGameBusinessLogic === true &&
    boundary.noCanvasBusinessRedraw === true &&
    boundary.noFallbackAsCommercialResult === true
  );
}

module.exports = {
  buildDouyinRendererRuntimeGate,
  readTypedAbiRuntimeObservation,
};
