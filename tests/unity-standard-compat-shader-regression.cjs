#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const scriptPath = "res://tools/capture_unity_standard_compat_probe.gd";
const basketballVariantScriptPath = "res://tools/capture_basketball_variant_frame.gd";
const unityBasketballFrame = path.join(
  root,
  ".generated-checks",
  "puerts-reference",
  "basketball-unity",
  "unity-editor-frame.png",
);

const variants = [
  "baseline",
  "ambient020",
  "ambient100",
  "direct100",
];

const rois = [
  ["background_tl", 32, 32, 20],
  ["orange_front", 64, 166, 25],
  ["teal_front", 256, 166, 25],
  ["white_front", 448, 166, 25],
  ["gray_front", 160, 371, 25],
  ["angled_orange", 378, 371, 20],
];

const unityReference = {
  baseline: {
    background_tl: [64, 64, 64],
    orange_front: [255, 233.98, 162.43],
    teal_front: [134.38, 225, 241.75],
    white_front: [255, 255, 255],
    gray_front: [190.83, 190.83, 190.83],
    angled_orange: [193.76, 112.27, 58],
  },
  ambient020: {
    background_tl: [64, 64, 64],
    orange_front: [40, 22, 10],
    teal_front: [4, 19, 22],
    white_front: [32, 32, 32],
    gray_front: [14, 14, 14],
    angled_orange: [40, 22, 10],
  },
  ambient100: {
    background_tl: [64, 64, 64],
    orange_front: [199, 109, 50],
    teal_front: [20, 95, 109],
    white_front: [159, 159, 159],
    gray_front: [69, 69, 69],
    angled_orange: [199, 109, 50],
  },
  direct100: {
    background_tl: [64, 64, 64],
    orange_front: [255, 212.16, 152.58],
    teal_front: [130.39, 205.97, 219.94],
    white_front: [255, 255, 255],
    gray_front: [176.93, 176.93, 176.93],
    angled_orange: [154, 90.98, 48.19],
  },
};

const godot = findGodot();
const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-unity-standard-compat-"));
const report = {};

for (const variant of variants) {
  const outputPath = path.join(outputDir, `${variant}.png`);
  const result = childProcess.spawnSync(
    godot,
    ["--path", projectPath, "--script", scriptPath, "--quit-after", "60"],
    {
      cwd: projectPath,
      encoding: "utf8",
      stdio: "pipe",
      windowsHide: true,
      env: {
        ...process.env,
        JSBRADGE_COMPAT_PROBE_VARIANT: variant,
        JSBRADGE_COMPAT_PROBE_OUTPUT: outputPath,
      },
    },
  );
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.strictEqual(result.status, 0, `Godot compat probe failed for ${variant}`);
  assert.ok(fs.existsSync(outputPath), `Godot compat probe did not write ${outputPath}`);
  report[variant] = sampleProbe(outputPath);
}

for (const variant of variants) {
  for (const [roiName] of rois) {
    const tolerance = roiName === "background_tl" ? 1.0 : 14.0;
    assertColorClose(
      report[variant][roiName],
      unityReference[variant][roiName],
      tolerance,
      `${variant}.${roiName}`,
    );
  }
}

if (fs.existsSync(unityBasketballFrame)) {
  const outputPath = path.join(outputDir, "basketball-court-unity-shader.png");
  const result = childProcess.spawnSync(
    godot,
    ["--path", projectPath, "--script", basketballVariantScriptPath, "--quit-after", "120"],
    {
      cwd: projectPath,
      encoding: "utf8",
      stdio: "pipe",
      windowsHide: true,
      env: {
        ...process.env,
        JSBRADGE_GODOT_FRAME_OUTPUT: outputPath,
        JSBRADGE_VARIANT_COURT_UNITY_SHADER: "1",
      },
    },
  );
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.strictEqual(result.status, 0, "Godot basketball court shader probe failed");
  assert.ok(fs.existsSync(outputPath), `Godot basketball court shader probe did not write ${outputPath}`);

  const unityFrame = PNG.sync.read(fs.readFileSync(unityBasketballFrame));
  const godotFrame = PNG.sync.read(fs.readFileSync(outputPath));
  const unityOrangeCourt = averageRect(unityFrame, 290, 390, 20).slice(0, 3);
  const godotOrangeCourt = averageRect(godotFrame, 290, 390, 20).slice(0, 3);
  assertColorClose(godotOrangeCourt, unityOrangeCourt, 50, "basketball.real_court_textured_orange");
}

console.log("Unity Standard compatibility shader regression passed.");

function findGodot() {
  const candidates = [
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
    "godot",
    "godot4",
  ].filter(Boolean);
  const found = candidates.find((candidate) => candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate));
  if (!found) {
    throw new Error("Godot executable not found. Set GODOT_BIN or install Godot under D:\\soft\\Godot_v4.6.2.");
  }
  return found;
}

function sampleProbe(imagePath) {
  const image = PNG.sync.read(fs.readFileSync(imagePath));
  const samples = {};
  for (const [name, x, y, halfSize] of rois) {
    samples[name] = averageRect(image, x, y, halfSize).slice(0, 3);
  }
  return samples;
}

function averageRect(image, centerX, centerY, halfSize) {
  const sum = [0, 0, 0, 0];
  let count = 0;
  for (let y = Math.max(0, centerY - halfSize); y <= Math.min(image.height - 1, centerY + halfSize); y += 1) {
    for (let x = Math.max(0, centerX - halfSize); x <= Math.min(image.width - 1, centerX + halfSize); x += 1) {
      const offset = (y * image.width + x) * 4;
      sum[0] += image.data[offset];
      sum[1] += image.data[offset + 1];
      sum[2] += image.data[offset + 2];
      sum[3] += image.data[offset + 3];
      count += 1;
    }
  }
  return sum.map((value) => value / count);
}

function assertColorClose(actual, expected, tolerance, label) {
  for (let channel = 0; channel < 3; channel += 1) {
    assert.ok(
      Math.abs(actual[channel] - expected[channel]) <= tolerance,
      `${label} channel ${channel} expected ${expected[channel]} +/- ${tolerance}, got ${actual[channel].toFixed(2)}`,
    );
  }
}
