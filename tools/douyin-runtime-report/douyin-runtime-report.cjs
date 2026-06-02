"use strict";

const { buildRendererRuntimeReport } = require("../wechat-runtime-report/wechat-runtime-report.cjs");

function buildDouyinRendererRuntimeGate(input = {}) {
  const packageSnapshot = input.packageSnapshot || {};
  const manifest = packageSnapshot.manifest || {};
  const report = buildRendererRuntimeReport(input);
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
  if (hasRejectedBoundary(manifest)) {
    failures.push("Commercial boundary is missing no-game-logic/no-redraw/no-fallback guarantees.");
  }

  return {
    status: failures.length === 0 ? "passed" : "failed",
    platform: "douyin",
    evidenceSource: input.evidenceSource || "unknown",
    rendererClosed: failures.length === 0,
    report,
    failures,
    boundary:
      "Douyin renderer runtime gate only accepts real target-platform evidence. Static package validation, marker output, DirectVisual fallback, and mini-game-side business redraw do not close Renderer.",
  };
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
};
