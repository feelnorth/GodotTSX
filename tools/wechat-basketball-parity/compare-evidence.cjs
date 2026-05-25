#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    compareEvidence(options.referenceDir, options.candidateDir);
    console.log(
      `WeChat Basketball parity evidence passed: reference=${options.referenceDir} candidate=${options.candidateDir}`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--reference") {
      options.referenceDir = requireValue(args, (index += 1), arg);
    } else if (arg === "--candidate") {
      options.candidateDir = requireValue(args, (index += 1), arg);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!options.referenceDir) {
    throw new Error("Missing required argument: --reference <dir>");
  }
  if (!options.candidateDir) {
    throw new Error("Missing required argument: --candidate <dir>");
  }

  options.referenceDir = requireDirectory(options.referenceDir, "reference");
  options.candidateDir = requireDirectory(options.candidateDir, "candidate");
  return options;
}

function compareEvidence(referenceDir, candidateDir) {
  const referenceEvidence = readJson(
    path.join(referenceDir, "reference-evidence.json"),
    "reference evidence",
  );
  if (referenceEvidence.kind !== "puerts-unity-wechat-reference") {
    throw new Error("reference evidence kind must be puerts-unity-wechat-reference");
  }
  if (referenceEvidence.status === "environment-blocked") {
    throw new Error("reference evidence must not be environment-blocked");
  }

  assertBasketballScreenshot(path.join(referenceDir, "screenshot.png"), "reference screenshot");

  const runtimeLog = readJson(path.join(candidateDir, "runtime-log.json"), "candidate runtime-log");
  if (runtimeLog.status !== "passed") {
    throw new Error("candidate runtime-log status must be passed");
  }
  if (!runtimeLog.rendererRuntimeReport || typeof runtimeLog.rendererRuntimeReport !== "object") {
    throw new Error("candidate runtime-log must include rendererRuntimeReport");
  }

  const renderer = runtimeLog.rendererRuntimeReport;
  requireStrictEqual(
    renderer.basketballCommercialScenePresent,
    true,
    "rendererRuntimeReport.basketballCommercialScenePresent must be true",
  );
  requireStrictEqual(
    renderer.fallbackRejected,
    true,
    "rendererRuntimeReport.fallbackRejected must be true",
  );
  requirePositive(runtimeLog, renderer, "basketballCommercialSmokePassedCount", "commercial smoke");
  requirePositive(runtimeLog, renderer, "basketballTouchInputObservedCount", "touch input");
  requirePositive(runtimeLog, renderer, "basketballShotStateChangedCount", "shot state");
  requirePositive(runtimeLog, renderer, "basketballScoreChainObservedCount", "score chain");
  requireZero(runtimeLog, renderer, "basketballCanvasValidationReadyCount", "canvas validation fallback");
  requireZero(runtimeLog, renderer, "papiVisualDemoTickCount", "PAPI visual demo tick");

  assertBasketballScreenshot(path.join(candidateDir, "screenshot.png"), "candidate screenshot");
}

function assertBasketballScreenshot(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label} is missing: ${filePath}`);
  }

  const png = PNG.sync.read(fs.readFileSync(filePath));
  const stats = analyzeScreenshotPixels(png);
  if (stats.isBlack) {
    throw new Error(`${label} must not be black`);
  }
  if (!stats.hasBasketballLikePixels) {
    throw new Error(
      `${label} must include basketball-like pixels: orange basketball, green court, light backboard`,
    );
  }
}

function analyzeScreenshotPixels(png) {
  const totalPixels = png.width * png.height;
  let opaquePixels = 0;
  let nonBlackPixels = 0;
  let luminanceTotal = 0;
  let orangePixels = 0;
  let greenPixels = 0;
  let lightPixels = 0;

  for (let offset = 0; offset < png.data.length; offset += 4) {
    const alpha = png.data[offset + 3];
    if (alpha === 0) {
      continue;
    }
    const red = png.data[offset];
    const green = png.data[offset + 1];
    const blue = png.data[offset + 2];
    const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    opaquePixels += 1;
    luminanceTotal += luminance;
    if (red + green + blue > 30) {
      nonBlackPixels += 1;
    }
    if (red >= 175 && green >= 50 && green <= 165 && blue <= 95 && red > green + 40) {
      orangePixels += 1;
    }
    if (red <= 80 && green >= 70 && green <= 160 && blue >= 45 && blue <= 135 && green > red + 25) {
      greenPixels += 1;
    }
    if (red >= 190 && green >= 190 && blue >= 190 && Math.max(red, green, blue) - Math.min(red, green, blue) <= 55) {
      lightPixels += 1;
    }
  }

  const visiblePixels = opaquePixels || totalPixels;
  const averageLuminance = luminanceTotal / visiblePixels;
  const isBlack = nonBlackPixels / visiblePixels < 0.01 || averageLuminance < 5;
  const hasBasketballLikePixels =
    orangePixels >= Math.max(50, totalPixels * 0.0005) &&
    greenPixels >= Math.max(500, totalPixels * 0.005) &&
    lightPixels >= Math.max(50, totalPixels * 0.0005);

  return {
    averageLuminance,
    greenPixels,
    hasBasketballLikePixels,
    isBlack,
    lightPixels,
    nonBlackPixels,
    orangePixels,
  };
}

function requireValue(args, index, name) {
  const value = args[index];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${name}`);
  }
  return value;
}

function requireDirectory(dirPath, label) {
  const resolved = path.resolve(dirPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`${label} directory does not exist: ${resolved}`);
  }
  if (!fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label} path must be a directory: ${resolved}`);
  }
  return resolved;
}

function readJson(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label} is missing: ${filePath}`);
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`${label} must be valid JSON: ${error.message}`);
  }
}

function requireStrictEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(message);
  }
}

function requirePositive(runtimeLog, renderer, field, label) {
  const value = getRuntimeEvidenceValue(runtimeLog, renderer, field);
  if (!(value > 0)) {
    throw new Error(`candidate runtime-log ${field} (${label}) must be greater than 0`);
  }
}

function requireZero(runtimeLog, renderer, field, label) {
  const value = getRuntimeEvidenceValue(runtimeLog, renderer, field) || 0;
  if (value !== 0) {
    throw new Error(`candidate runtime-log ${field} (${label}) must be 0`);
  }
}

function getRuntimeEvidenceValue(runtimeLog, renderer, field) {
  if (Object.prototype.hasOwnProperty.call(runtimeLog, field)) {
    return runtimeLog[field];
  }
  return renderer[field];
}
