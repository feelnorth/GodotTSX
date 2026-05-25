"use strict";

function buildRendererRuntimeReport(input = {}) {
  const logs = Array.isArray(input.logs) ? input.logs : [];
  const packageSnapshot = input.packageSnapshot || {};
  const manifest = packageSnapshot.manifest || {};
  const strategyLog = lastLog(logs, "render-strategy-selected");
  const startedLog = lastLog(logs, "godot-started");
  const blockedLog = lastLog(logs, "godot-render-blocked");
  const capabilityLog = findLatestCapabilityLog(logs);
  const canvasLog = findLatestCanvasLog(logs);
  const screenshotReport = input.consoleScreenshot && input.consoleScreenshot.report
    ? input.consoleScreenshot.report
    : {};
  const capabilityDetail = capabilityLog && capabilityLog.detail && capabilityLog.detail.detail
    ? capabilityLog.detail.detail
    : {};
  const canvasDetail = canvasLog && canvasLog.detail && canvasLog.detail.detail
    ? canvasLog.detail.detail
    : {};
  const capability = { ...canvasDetail, ...capabilityDetail };
  const blockedDetail = blockedLog && blockedLog.detail ? blockedLog.detail : null;
  return {
    renderStrategy:
      read(strategyLog, "detail.mode") ||
      read(manifest, "godot.renderStrategy.mode") ||
      null,
    profileName: read(manifest, "profile.name") || null,
    godotStarted: Boolean(startedLog),
    godotRenderBlocked: Boolean(blockedDetail),
    blockedReason: blockedDetail ? blockedDetail.code || null : null,
    webglVersion: capability.contextType || capability.webglVersion || null,
    maxFragmentUniformVectors: numberOrNull(capability.maxFragmentUniformVectors),
    maxVertexUniformVectors: numberOrNull(capability.maxVertexUniformVectors),
    maxTextureImageUnits: numberOrNull(capability.maxTextureImageUnits),
    maxCombinedTextureImageUnits: numberOrNull(capability.maxCombinedTextureImageUnits),
    highpFragmentPrecision: capability.highpFragmentPrecision || null,
    mediumpFragmentPrecision: capability.mediumpFragmentPrecision || null,
    canvas: {
      id: capability.canvasId || null,
      width: numberOrNull(capability.width),
      height: numberOrNull(capability.height),
    },
    shaderFailures: collectShaderFailures(logs),
    programLinkFailures: collectProgramLinkFailures(logs),
    directVisualPresent: Boolean(screenshotReport.directVisualPresent),
    basketballCommercialScenePresent: Boolean(screenshotReport.godotBasketballScenePresent),
    fallbackRejected: screenshotReport.markerFallbackAccepted === false,
    visualFrameChanged: Boolean(screenshotReport.visualFrameChanged),
  };
}

function findLatestCapabilityLog(logs) {
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    const entry = logs[index];
    if (!entry || entry.source !== "godot-render-diagnostic") {
      continue;
    }
    const detail = entry.detail && entry.detail.detail ? entry.detail.detail : {};
    if (
      detail.contextType ||
      detail.webglVersion ||
      detail.maxFragmentUniformVectors ||
      detail.maxVertexUniformVectors ||
      detail.canvasId ||
      detail.width ||
      detail.height ||
      detail.handle
    ) {
      return entry;
    }
  }
  return null;
}

function findLatestCanvasLog(logs) {
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    const entry = logs[index];
    if (!entry || entry.source !== "godot-render-diagnostic") {
      continue;
    }
    const detail = entry.detail && entry.detail.detail ? entry.detail.detail : {};
    if (detail.canvasId || detail.width || detail.height || detail.handle) {
      return entry;
    }
  }
  return null;
}

function collectShaderFailures(logs) {
  return logs
    .filter(entry => entry && entry.source === "godot-render-blocked" && entry.detail && entry.detail.code)
    .map(entry => ({
      code: entry.detail.code,
      message: String(entry.detail.message || ""),
    }));
}

function collectProgramLinkFailures(logs) {
  return logs
    .filter(entry => entry && entry.source === "godot-webgl-program-link-failed" && entry.detail)
    .slice(-10)
    .map(entry => {
      const detail = entry.detail || {};
      const failure = {
        programId: numberOrNull(detail.programId),
        activeUniformCount: numberOrNull(detail.activeUniformCount),
        maxFragmentUniformVectors: numberOrNull(detail.maxFragmentUniformVectors),
        uniformNames: Array.isArray(detail.uniformNames) ? detail.uniformNames.map(String).slice(0, 96) : [],
      };
      if (detail.infoLog) {
        failure.infoLog = String(detail.infoLog);
      }
      if (Array.isArray(detail.attachedShaders)) {
        failure.attachedShaders = detail.attachedShaders;
      }
      return failure;
    });
}

function lastLog(logs, source) {
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    if (logs[index] && logs[index].source === source) {
      return logs[index];
    }
  }
  return null;
}

function read(value, dottedPath) {
  return dottedPath.split(".").reduce((current, key) => {
    if (current && typeof current === "object" && Object.prototype.hasOwnProperty.call(current, key)) {
      return current[key];
    }
    return null;
  }, value);
}

function numberOrNull(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

module.exports = {
  buildRendererRuntimeReport,
};
