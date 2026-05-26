#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "wechat-basketball-parity", "compare-evidence.cjs");

runTest("visible reference and commercial candidate pass", () => {
  const fixture = createFixture();
  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /WeChat Basketball parity evidence passed/);
});

runTest("unity imported reference without visible ball passes", () => {
  const fixture = createFixture();
  writeUnityImportedCourtPng(path.join(fixture.referenceDir, "screenshot.png"));

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /WeChat Basketball parity evidence passed/);
});

runTest("candidate black screenshot fails", () => {
  const fixture = createFixture();
  writeBlackPng(path.join(fixture.candidateDir, "screenshot.png"));

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "black candidate screenshot must fail.");
  assert.match(result.stderr, /candidate screenshot must not be black/);
});

runTest("candidate missing score chain evidence fails", () => {
  const fixture = createFixture();
  const runtimeLogPath = path.join(fixture.candidateDir, "runtime-log.json");
  const runtimeLog = JSON.parse(fs.readFileSync(runtimeLogPath, "utf8"));
  delete runtimeLog.basketballScoreChainObservedCount;
  fs.writeFileSync(runtimeLogPath, `${JSON.stringify(runtimeLog, null, 2)}\n`);

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "missing score chain evidence must fail.");
  assert.match(result.stderr, /score chain|basketballScoreChainObservedCount/i);
});

runTest("environment-blocked reference fails", () => {
  const fixture = createFixture();
  fs.writeFileSync(
    path.join(fixture.referenceDir, "reference-evidence.json"),
    `${JSON.stringify(
      {
        kind: "puerts-unity-wechat-reference",
        status: "environment-blocked",
      },
      null,
      2,
    )}\n`,
  );

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "blocked reference evidence must fail.");
  assert.match(result.stderr, /status must be captured/i);
});

runTest("pending reference fails", () => {
  const fixture = createFixture();
  fs.writeFileSync(
    path.join(fixture.referenceDir, "reference-evidence.json"),
    `${JSON.stringify(
      {
        kind: "puerts-unity-wechat-reference",
        status: "pending-devtools-capture",
      },
      null,
      2,
    )}\n`,
  );

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "pending reference evidence must fail.");
  assert.match(result.stderr, /status must be captured/i);
});

runTest("missing reference runtime log fails", () => {
  const fixture = createFixture();
  fs.rmSync(path.join(fixture.referenceDir, "runtime-log.json"));

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "reference runtime-log must be required.");
  assert.match(result.stderr, /reference runtime-log.*missing/i);
});

runTest("candidate canvas fallback evidence fails", () => {
  const fixture = createFixture();
  const runtimeLogPath = path.join(fixture.candidateDir, "runtime-log.json");
  const runtimeLog = JSON.parse(fs.readFileSync(runtimeLogPath, "utf8"));
  runtimeLog.basketballCanvasValidationReadyCount = 1;
  fs.writeFileSync(runtimeLogPath, `${JSON.stringify(runtimeLog, null, 2)}\n`);

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "canvas validation fallback evidence must fail.");
  assert.match(result.stderr, /basketballCanvasValidationReadyCount|canvas validation fallback/i);
});

runTest("candidate missing fallback instrumentation fails", () => {
  const fixture = createFixture();
  const runtimeLogPath = path.join(fixture.candidateDir, "runtime-log.json");
  const runtimeLog = JSON.parse(fs.readFileSync(runtimeLogPath, "utf8"));
  delete runtimeLog.basketballCanvasValidationReadyCount;
  fs.writeFileSync(runtimeLogPath, `${JSON.stringify(runtimeLog, null, 2)}\n`);

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "missing fallback instrumentation must fail.");
  assert.match(result.stderr, /basketballCanvasValidationReadyCount.*top level/i);
});

runTest("candidate gameplay counters under renderer do not pass", () => {
  const fixture = createFixture();
  const runtimeLogPath = path.join(fixture.candidateDir, "runtime-log.json");
  const runtimeLog = JSON.parse(fs.readFileSync(runtimeLogPath, "utf8"));
  runtimeLog.rendererRuntimeReport.basketballScoreChainObservedCount = runtimeLog.basketballScoreChainObservedCount;
  delete runtimeLog.basketballScoreChainObservedCount;
  fs.writeFileSync(runtimeLogPath, `${JSON.stringify(runtimeLog, null, 2)}\n`);

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "renderer gameplay counters must not satisfy top-level evidence.");
  assert.match(result.stderr, /basketballScoreChainObservedCount.*top level/i);
});

runTest("candidate separated color blocks fail geometry", () => {
  const fixture = createFixture();
  writeSeparatedColorBlocksPng(path.join(fixture.candidateDir, "screenshot.png"));

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "separated color blocks must not pass basketball geometry.");
  assert.match(result.stderr, /basketball-like pixels/i);
});

runTest("candidate aligned fake rectangles fail ball shape", () => {
  const fixture = createFixture();
  writeAlignedFakeRectanglesPng(path.join(fixture.candidateDir, "screenshot.png"));

  const result = runCompare(fixture.referenceDir, fixture.candidateDir);

  assert.notStrictEqual(result.status, 0, "aligned fake rectangles must not pass basketball geometry.");
  assert.match(result.stderr, /basketball-like pixels/i);
});

console.log("WeChat Basketball parity evidence regression passed.");

function runTest(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
}

function runCompare(referenceDir, candidateDir, extraArgs = []) {
  return childProcess.spawnSync(
    process.execPath,
    [script, "--reference", referenceDir, "--candidate", candidateDir, ...extraArgs],
    {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    },
  );
}

function createFixture() {
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-wechat-basketball-parity-"));
  const referenceDir = path.join(fixtureDir, "reference");
  const candidateDir = path.join(fixtureDir, "candidate");
  fs.mkdirSync(referenceDir);
  fs.mkdirSync(candidateDir);

  fs.writeFileSync(
    path.join(referenceDir, "reference-evidence.json"),
    `${JSON.stringify(
      {
        kind: "puerts-unity-wechat-reference",
        status: "captured",
      },
      null,
      2,
    )}\n`,
  );
  writeBasketballPng(path.join(referenceDir, "screenshot.png"));
  fs.writeFileSync(
    path.join(referenceDir, "runtime-log.json"),
    `${JSON.stringify(
      {
        status: "passed",
        fatalCount: 0,
      },
      null,
      2,
    )}\n`,
  );

  fs.writeFileSync(
    path.join(candidateDir, "runtime-log.json"),
    `${JSON.stringify(
      {
        status: "passed",
        rendererRuntimeReport: {
          basketballCommercialScenePresent: true,
          fallbackRejected: true,
        },
        basketballCommercialSmokePassedCount: 1,
        basketballTouchInputObservedCount: 2,
        basketballShotStateChangedCount: 3,
        basketballScoreChainObservedCount: 4,
        basketballCanvasValidationReadyCount: 0,
        papiVisualDemoTickCount: 0,
      },
      null,
      2,
    )}\n`,
  );
  writeBasketballPng(path.join(candidateDir, "screenshot.png"));

  return { referenceDir, candidateDir };
}

function writeBlackPng(filePath) {
  const png = new PNG({ width: 390, height: 844 });
  fillRect(png, 0, 0, png.width, png.height, [0, 0, 0, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writeBasketballPng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [13, 19, 25, 255]);
  fillRect(png, 34, 190, 320, 455, [27, 103, 84, 255]);
  fillRect(png, 75, 118, 58, 44, [230, 236, 238, 255]);
  fillRect(png, 98, 158, 10, 95, [226, 232, 235, 255]);
  fillRect(png, 85, 248, 36, 9, [224, 231, 234, 255]);
  fillCircleWithEdge(png, 103, 454, 29, [224, 95, 31, 255], [237, 130, 48, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writeUnityImportedCourtPng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [45, 45, 45, 255]);
  fillRect(png, 30, 210, 310, 190, [100, 82, 70, 255]);
  fillRect(png, 50, 255, 230, 130, [230, 170, 125, 255]);
  fillRect(png, 285, 160, 72, 120, [210, 216, 218, 255]);
  fillRect(png, 70, 150, 250, 18, [220, 226, 228, 255]);
  fillRect(png, 45, 180, 22, 230, [205, 212, 215, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writeSeparatedColorBlocksPng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [13, 19, 25, 255]);
  fillRect(png, 0, 0, 320, 455, [27, 103, 84, 255]);
  fillRect(png, 330, 0, 58, 44, [230, 236, 238, 255]);
  fillCircleWithEdge(png, 360, 800, 29, [224, 95, 31, 255], [237, 130, 48, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writeAlignedFakeRectanglesPng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [13, 19, 25, 255]);
  fillRect(png, 40, 190, 300, 455, [27, 103, 84, 255]);
  fillRect(png, 150, 118, 70, 44, [230, 236, 238, 255]);
  fillRect(png, 160, 454, 70, 70, [224, 95, 31, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function fillRect(png, x, y, width, height, rgba) {
  for (let yy = y; yy < y + height; yy += 1) {
    for (let xx = x; xx < x + width; xx += 1) {
      const offset = (yy * png.width + xx) * 4;
      png.data[offset] = rgba[0];
      png.data[offset + 1] = rgba[1];
      png.data[offset + 2] = rgba[2];
      png.data[offset + 3] = rgba[3];
    }
  }
}

function fillCircleWithEdge(png, centerX, centerY, radius, rgba, edgeRgba) {
  const radiusSquared = radius * radius;
  const innerRadiusSquared = (radius - 2) * (radius - 2);
  for (let yy = centerY - radius; yy <= centerY + radius; yy += 1) {
    for (let xx = centerX - radius; xx <= centerX + radius; xx += 1) {
      const distanceSquared = (xx - centerX) ** 2 + (yy - centerY) ** 2;
      if (distanceSquared > radiusSquared) {
        continue;
      }
      const color = distanceSquared >= innerRadiusSquared ? edgeRgba : rgba;
      const offset = (yy * png.width + xx) * 4;
      png.data[offset] = color[0];
      png.data[offset + 1] = color[1];
      png.data[offset + 2] = color[2];
      png.data[offset + 3] = color[3];
    }
  }
}
