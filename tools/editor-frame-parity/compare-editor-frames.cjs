#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..", "..");
const defaults = {
  unityFrame: path.join(
    root,
    ".generated-checks",
    "puerts-reference",
    "basketball-unity",
    "unity-editor-frame.png",
  ),
  godotFrame: path.join(
    root,
    ".generated-checks",
    "godot-reference",
    "basketball-godot-editor-frame.png",
  ),
  report: path.join(
    root,
    ".generated-checks",
    "editor-frame-parity",
    "basketball-editor-frame-report.json",
  ),
  diff: path.join(
    root,
    ".generated-checks",
    "editor-frame-parity",
    "basketball-editor-frame-diff.png",
  ),
  maxMeanAbsoluteError: 0,
  maxChangedPixelRatio: 0,
};

main();

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    compareEditorFrames(options);
    console.log(`Editor frame parity passed. report=${options.report}`);
  } catch (error) {
    if (options && error.report) {
      writeJson(options.report, error.report);
      if (error.diffPng) {
        writePng(options.diff, error.diffPng);
      }
    }
    console.error(error.message);
    process.exitCode = 1;
  }
}

function parseArgs(args) {
  const options = { ...defaults };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--unity") {
      options.unityFrame = path.resolve(requireValue(args, (index += 1), arg));
    } else if (arg === "--godot") {
      options.godotFrame = path.resolve(requireValue(args, (index += 1), arg));
    } else if (arg === "--report") {
      options.report = path.resolve(requireValue(args, (index += 1), arg));
    } else if (arg === "--diff") {
      options.diff = path.resolve(requireValue(args, (index += 1), arg));
    } else if (arg === "--max-mae") {
      options.maxMeanAbsoluteError = parseNonNegativeNumber(requireValue(args, (index += 1), arg), arg);
    } else if (arg === "--max-changed-pixel-ratio") {
      options.maxChangedPixelRatio = parseNonNegativeNumber(requireValue(args, (index += 1), arg), arg);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function compareEditorFrames(options) {
  requireFrame(options.unityFrame, "Unity");
  requireFrame(options.godotFrame, "Godot");

  const unity = readPng(options.unityFrame, "Unity editor frame");
  const godot = readPng(options.godotFrame, "Godot editor frame");
  if (unity.width !== godot.width || unity.height !== godot.height) {
    throw new Error(
      `Editor frame dimensions differ: Unity=${unity.width}x${unity.height}, Godot=${godot.width}x${godot.height}`,
    );
  }

  const { metrics, diffPng } = analyzeFrameDiff(unity, godot);
  const report = createReport(options, metrics, "passed");
  writeJson(options.report, report);
  writePng(options.diff, diffPng);

  if (
    metrics.meanAbsoluteError > options.maxMeanAbsoluteError ||
    metrics.changedPixelRatio > options.maxChangedPixelRatio
  ) {
    const error = new Error(
      [
        "Unity/Godot editor frames differ.",
        `meanAbsoluteError=${formatNumber(metrics.meanAbsoluteError)} max=${options.maxMeanAbsoluteError}`,
        `changedPixelRatio=${formatNumber(metrics.changedPixelRatio)} max=${options.maxChangedPixelRatio}`,
        `report=${options.report}`,
        `diff=${options.diff}`,
      ].join(" "),
    );
    error.report = createReport(options, metrics, "failed");
    error.diffPng = diffPng;
    throw error;
  }
}

function requireFrame(filePath, engineName) {
  if (fs.existsSync(filePath)) {
    return;
  }
  if (engineName === "Unity") {
    throw new Error(
      [
        `Unity editor frame is missing: ${filePath}`,
        "采集方式：打开 Unity 工程后执行菜单 JsBradge/Capture Basketball Reference Frame。",
        "也可以设置 JSBRADGE_UNITY_FRAME_OUTPUT 指定输出路径后，用 Unity.exe 执行",
        "-executeMethod BasketballReferenceFrameCapture.CaptureBasketballFrameBatch。",
      ].join("\n"),
    );
  }
  throw new Error(
    [
      `Godot editor frame is missing: ${filePath}`,
      "采集方式：运行 godot-js-bridge-demo/tools/capture_basketball_editor_frame.gd。",
      "也可以设置 JSBRADGE_GODOT_FRAME_OUTPUT 指定输出路径。",
    ].join("\n"),
  );
}

function readPng(filePath, label) {
  try {
    return PNG.sync.read(fs.readFileSync(filePath));
  } catch (error) {
    throw new Error(`${label} must be a readable PNG: ${error.message}`);
  }
}

function analyzeFrameDiff(unity, godot) {
  const totalPixels = unity.width * unity.height;
  const diffPng = new PNG({ width: unity.width, height: unity.height });
  let absoluteErrorSum = 0;
  let squaredErrorSum = 0;
  let maxChannelError = 0;
  let changedPixels = 0;
  const channelAbsoluteError = [0, 0, 0];
  const unityAverageRgb = [0, 0, 0];
  const godotAverageRgb = [0, 0, 0];

  for (let offset = 0; offset < unity.data.length; offset += 4) {
    let pixelChanged = false;
    for (let channel = 0; channel < 3; channel += 1) {
      const unityValue = unity.data[offset + channel];
      const godotValue = godot.data[offset + channel];
      const channelError = Math.abs(unityValue - godotValue);
      unityAverageRgb[channel] += unityValue;
      godotAverageRgb[channel] += godotValue;
      channelAbsoluteError[channel] += channelError;
      absoluteErrorSum += channelError;
      squaredErrorSum += channelError ** 2;
      maxChannelError = Math.max(maxChannelError, channelError);
      if (channelError !== 0) {
        pixelChanged = true;
      }
    }

    if (pixelChanged) {
      changedPixels += 1;
    }

    const redError = Math.abs(unity.data[offset] - godot.data[offset]);
    const greenError = Math.abs(unity.data[offset + 1] - godot.data[offset + 1]);
    const blueError = Math.abs(unity.data[offset + 2] - godot.data[offset + 2]);
    diffPng.data[offset] = redError;
    diffPng.data[offset + 1] = greenError;
    diffPng.data[offset + 2] = blueError;
    diffPng.data[offset + 3] = 255;
  }

  const totalChannels = totalPixels * 3;
  return {
    diffPng,
    metrics: {
      width: unity.width,
      height: unity.height,
      totalPixels,
      changedPixels,
      changedPixelRatio: changedPixels / totalPixels,
      meanAbsoluteError: absoluteErrorSum / totalChannels,
      rootMeanSquaredError: Math.sqrt(squaredErrorSum / totalChannels),
      maxChannelError,
      channelMeanAbsoluteError: channelAbsoluteError.map((value) => value / totalPixels),
      unityAverageRgb: unityAverageRgb.map((value) => value / totalPixels),
      godotAverageRgb: godotAverageRgb.map((value) => value / totalPixels),
    },
  };
}

function createReport(options, metrics, status) {
  return {
    kind: "unity-godot-editor-frame-parity",
    status,
    unityFrame: options.unityFrame,
    godotFrame: options.godotFrame,
    diffFrame: options.diff,
    thresholds: {
      maxMeanAbsoluteError: options.maxMeanAbsoluteError,
      maxChangedPixelRatio: options.maxChangedPixelRatio,
    },
    metrics,
  };
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function writePng(filePath, png) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function requireValue(args, index, name) {
  const value = args[index];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${name}`);
  }
  return value;
}

function parseNonNegativeNumber(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`${name} must be a non-negative number.`);
  }
  return number;
}

function formatNumber(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(6);
}
