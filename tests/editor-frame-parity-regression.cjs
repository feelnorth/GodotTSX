#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "editor-frame-parity", "compare-editor-frames.cjs");

runTest("identical editor frames pass and write a metrics report", () => {
  const fixture = createFixture();
  writeSolidPng(fixture.unityFrame, [120, 140, 160, 255]);
  writeSolidPng(fixture.godotFrame, [120, 140, 160, 255]);

  const result = runCompare(fixture);

  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Editor frame parity passed/);
  const report = JSON.parse(fs.readFileSync(fixture.report, "utf8"));
  assert.strictEqual(report.kind, "unity-godot-editor-frame-parity");
  assert.strictEqual(report.metrics.width, 960);
  assert.strictEqual(report.metrics.height, 600);
  assert.strictEqual(report.metrics.meanAbsoluteError, 0);
  assert.strictEqual(report.metrics.changedPixelRatio, 0);
});

runTest("missing Unity frame fails with capture instructions", () => {
  const fixture = createFixture();
  writeSolidPng(fixture.godotFrame, [120, 140, 160, 255]);

  const result = runCompare(fixture);

  assert.notStrictEqual(result.status, 0, "missing Unity frame must fail.");
  assert.match(result.stderr, /Unity editor frame is missing/);
  assert.match(result.stderr, /JsBradge\/Capture Basketball Reference Frame/);
  assert.match(result.stderr, /JSBRADGE_UNITY_FRAME_OUTPUT/);
});

runTest("large color mismatch fails and records diagnostics", () => {
  const fixture = createFixture();
  writeSolidPng(fixture.unityFrame, [110, 110, 110, 255]);
  writeSolidPng(fixture.godotFrame, [240, 220, 40, 255]);

  const result = runCompare(fixture);

  assert.notStrictEqual(result.status, 0, "large render mismatch must fail.");
  assert.match(result.stderr, /meanAbsoluteError/);
  const report = JSON.parse(fs.readFileSync(fixture.report, "utf8"));
  assert.strictEqual(report.status, "failed");
  assert.ok(report.metrics.meanAbsoluteError > 0);
  assert.strictEqual(report.metrics.changedPixelRatio, 1);
});

console.log("Editor frame parity regression passed.");

function runTest(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
}

function runCompare(fixture, extraArgs = []) {
  return childProcess.spawnSync(
    process.execPath,
    [
      script,
      "--unity",
      fixture.unityFrame,
      "--godot",
      fixture.godotFrame,
      "--report",
      fixture.report,
      ...extraArgs,
    ],
    {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    },
  );
}

function createFixture() {
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-editor-frame-parity-"));
  return {
    fixtureDir,
    unityFrame: path.join(fixtureDir, "unity-editor-frame.png"),
    godotFrame: path.join(fixtureDir, "godot-editor-frame.png"),
    report: path.join(fixtureDir, "report.json"),
  };
}

function writeSolidPng(filePath, rgba) {
  const png = new PNG({ width: 960, height: 600 });
  for (let offset = 0; offset < png.data.length; offset += 4) {
    png.data[offset] = rgba[0];
    png.data[offset + 1] = rgba[1];
    png.data[offset + 2] = rgba[2];
    png.data[offset + 3] = rgba[3];
  }
  fs.writeFileSync(filePath, PNG.sync.write(png));
}
