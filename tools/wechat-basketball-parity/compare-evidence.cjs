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
  if (referenceEvidence.status !== "captured") {
    throw new Error("reference evidence status must be captured before parity can pass");
  }
  const referenceRuntimeLog = readJson(path.join(referenceDir, "runtime-log.json"), "reference runtime-log");
  if (referenceRuntimeLog.status !== "passed") {
    throw new Error("reference runtime-log status must be passed");
  }
  if ((referenceRuntimeLog.fatalCount || 0) !== 0) {
    throw new Error("reference runtime-log fatalCount must be 0");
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
  requireTopLevelPositive(runtimeLog, "basketballCommercialSmokePassedCount", "commercial smoke");
  requireTopLevelPositive(runtimeLog, "basketballTouchInputObservedCount", "touch input");
  requireTopLevelPositive(runtimeLog, "basketballShotStateChangedCount", "shot state");
  requireTopLevelPositive(runtimeLog, "basketballScoreChainObservedCount", "score chain");
  requireTopLevelZero(runtimeLog, "basketballCanvasValidationReadyCount", "canvas validation fallback");
  requireTopLevelZero(runtimeLog, "papiVisualDemoTickCount", "PAPI visual demo tick");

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
  if (!stats.hasBasketballLikePixels || !stats.hasBasketballGeometry) {
    throw new Error(
      `${label} must include basketball-like pixels: visible court, light structures, and basketball scene geometry`,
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
  let unityBrightCourtPixels = 0;
  let unityMutedCourtPixels = 0;
  const orangeBounds = createBounds();
  const greenBounds = createBounds();
  const lightBounds = createBounds();
  const unityBrightCourtBounds = createBounds();
  const unityMutedCourtBounds = createBounds();

  for (let offset = 0; offset < png.data.length; offset += 4) {
    const pixelIndex = offset / 4;
    const x = pixelIndex % png.width;
    const y = Math.floor(pixelIndex / png.width);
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
      includePoint(orangeBounds, x, y);
    }
    if (red <= 80 && green >= 70 && green <= 160 && blue >= 45 && blue <= 135 && green > red + 25) {
      greenPixels += 1;
      includePoint(greenBounds, x, y);
    }
    if (red >= 190 && green >= 190 && blue >= 190 && Math.max(red, green, blue) - Math.min(red, green, blue) <= 55) {
      lightPixels += 1;
      includePoint(lightBounds, x, y);
    }
    if (red >= 205 && red <= 255 && green >= 145 && green <= 220 && blue >= 95 && blue <= 185) {
      unityBrightCourtPixels += 1;
      includePoint(unityBrightCourtBounds, x, y);
    }
    if (
      (red >= 25 && red <= 70 && green >= 55 && green <= 105 && blue >= 85 && blue <= 145) ||
      (red >= 80 && red <= 135 && green >= 65 && green <= 115 && blue >= 55 && blue <= 100)
    ) {
      unityMutedCourtPixels += 1;
      includePoint(unityMutedCourtBounds, x, y);
    }
  }

  const visiblePixels = opaquePixels || totalPixels;
  const averageLuminance = luminanceTotal / visiblePixels;
  const isBlack = nonBlackPixels / visiblePixels < 0.01 || averageLuminance < 5;
  const hasLegacyBasketballPixels =
    orangePixels >= Math.max(50, totalPixels * 0.0005) &&
    greenPixels >= Math.max(500, totalPixels * 0.005) &&
    lightPixels >= Math.max(50, totalPixels * 0.0005);
  const hasUnityImportedPixels =
    (unityBrightCourtPixels >= Math.max(500, totalPixels * 0.004) ||
      unityMutedCourtPixels >= Math.max(500, totalPixels * 0.004)) &&
    lightPixels >= Math.max(50, totalPixels * 0.0005);
  const hasLegacyBasketballGeometry =
    hasLegacyBasketballPixels &&
    hasBounds(orangeBounds) &&
    hasBounds(greenBounds) &&
    hasBounds(lightBounds) &&
    orangeBounds.minY > lightBounds.minY &&
    orangeBounds.minY > greenBounds.minY &&
    orangeBounds.maxY <= greenBounds.maxY + png.height * 0.15 &&
    boundsOverlapX(orangeBounds, greenBounds) &&
    boundsOverlapX(lightBounds, greenBounds) &&
    boundsRoundish(orangeBounds, orangePixels, 0.45, 0.95) &&
    boundsWidth(orangeBounds) >= 12 &&
    boundsHeight(orangeBounds) >= 12 &&
    boundsWidth(lightBounds) >= boundsWidth(orangeBounds) * 0.8;
  const unityCourtBounds = hasBounds(unityMutedCourtBounds) ? unityMutedCourtBounds : unityBrightCourtBounds;
  const hasUnityImportedGeometry =
    hasUnityImportedPixels &&
    hasBounds(unityCourtBounds) &&
    hasBounds(lightBounds) &&
    boundsWidth(unityCourtBounds) >= png.width * 0.15 &&
    boundsHeight(unityCourtBounds) >= png.height * 0.08 &&
    boundsWidth(lightBounds) >= png.width * 0.1 &&
    boundsOverlapX(lightBounds, unityCourtBounds);
  const hasBasketballLikePixels = hasLegacyBasketballPixels || hasUnityImportedPixels;
  const hasBasketballGeometry = hasLegacyBasketballGeometry || hasUnityImportedGeometry;

  return {
    averageLuminance,
    greenPixels,
    hasBasketballGeometry,
    hasBasketballLikePixels,
    isBlack,
    lightPixels,
    nonBlackPixels,
    orangePixels,
    unityBrightCourtPixels,
    unityMutedCourtPixels,
  };
}

function createBounds() {
  return {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
}

function includePoint(bounds, x, y) {
  bounds.minX = Math.min(bounds.minX, x);
  bounds.minY = Math.min(bounds.minY, y);
  bounds.maxX = Math.max(bounds.maxX, x);
  bounds.maxY = Math.max(bounds.maxY, y);
}

function hasBounds(bounds) {
  return Number.isFinite(bounds.minX) && Number.isFinite(bounds.minY);
}

function boundsOverlapX(left, right) {
  return left.minX <= right.maxX && right.minX <= left.maxX;
}

function boundsWidth(bounds) {
  return bounds.maxX - bounds.minX + 1;
}

function boundsHeight(bounds) {
  return bounds.maxY - bounds.minY + 1;
}

function boundsArea(bounds) {
  return boundsWidth(bounds) * boundsHeight(bounds);
}

function boundsRoundish(bounds, pixels, minFill, maxFill) {
  const width = boundsWidth(bounds);
  const height = boundsHeight(bounds);
  const aspect = width / height;
  const fill = pixels / boundsArea(bounds);
  return aspect >= 0.65 && aspect <= 1.45 && fill >= minFill && fill <= maxFill;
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

function requireTopLevelPositive(runtimeLog, field, label) {
  const value = requireTopLevelNumber(runtimeLog, field, label);
  if (!(value > 0)) {
    throw new Error(`candidate runtime-log ${field} (${label}) must be greater than 0`);
  }
}

function requireTopLevelZero(runtimeLog, field, label) {
  const value = requireTopLevelNumber(runtimeLog, field, label);
  if (value !== 0) {
    throw new Error(`candidate runtime-log ${field} (${label}) must be 0`);
  }
}

function requireTopLevelNumber(runtimeLog, field, label) {
  if (!Object.prototype.hasOwnProperty.call(runtimeLog, field)) {
    throw new Error(`candidate runtime-log ${field} (${label}) must be present at the top level`);
  }
  const value = runtimeLog[field];
  if (typeof value !== "number") {
    throw new Error(`candidate runtime-log ${field} (${label}) must be a number`);
  }
  return value;
}
