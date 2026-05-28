const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");
const validatorScript = path.join(root, "tools", "wechat-device-evidence", "validate-evidence.cjs");
const finalAcceptance = require("./run-wechat-basketball-final-acceptance.cjs");
const runtimeLogScript = path.join(root, "tests", "run-wechat-devtools-runtime-log.cjs");

const passingRenderer = {
  renderStrategy: "godot-webgl-direct",
  profileName: "basketball",
  godotStarted: true,
  godotRenderBlocked: false,
  basketballCommercialScenePresent: true,
  fallbackRejected: true,
};

const passingReport = {
  status: "passed",
  rendererRuntimeReport: passingRenderer,
  fatalCount: 0,
  abortRejectionCount: 0,
  papiBasketballSmokePassedCount: 1,
  basketballCommercialSmokePassedCount: 1,
  basketballTouchInputObservedCount: 1,
  basketballShotStateChangedCount: 1,
  basketballScoreChainObservedCount: 1,
  basketballTsShotCount: 1,
  basketballTsPrescoreCount: 1,
  basketballTsScoreCount: 1,
  basketballCanvasValidationReadyCount: 0,
  papiVisualDemoTickCount: 0,
};

test("device evidence accepts complete commercial basketball evidence", () => {
  const evidenceDir = createValidEvidence();
  const result = runValidator(evidenceDir);

  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
});

test("device evidence rejects reports without godotStarted", () => {
  const evidenceDir = createValidEvidence();
  writeJson(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), {
    status: "passed",
    fatalCount: 0,
    abortRejectionCount: 0,
    rendererRuntimeReport: {
      renderStrategy: "godot-webgl-direct",
      profileName: "basketball",
      godotStarted: false,
      godotRenderBlocked: false,
      basketballCommercialScenePresent: true,
      fallbackRejected: true,
    },
  });

  const result = runValidator(evidenceDir);

  assert.notStrictEqual(result.status, 0, "validator must fail when godotStarted is false");
  assert.match(result.stderr, /godotStarted/);
});

test("device evidence rejects package manifest strategy/profile mismatch", () => {
  const evidenceDir = createValidEvidence();
  writeJson(path.join(evidenceDir, "jsbradge.package.json"), {
    profile: { name: "default" },
    godot: { renderStrategy: { mode: "headless-canvas-validation" } },
  });

  const result = runValidator(evidenceDir);

  assert.notStrictEqual(result.status, 0, "validator must fail when package manifest is not direct basketball");
  assert.match(result.stderr, /godot-webgl-direct|basketball/);
});

test("device evidence rejects marker fallback screenshot without commercial basketball scene", () => {
  const evidenceDir = createValidEvidence();
  writeDevToolsLikePng(path.join(evidenceDir, "screenshot.png"), ({ png }) => {
    fillRect(png, 50, 120, 260, 300, [14, 95, 85, 255]);
    fillRect(png, 226, 154, 54, 14, [38, 198, 188, 255]);
    fillRect(png, 44, 250, 34, 34, [242, 140, 24, 255]);
    fillRect(png, 44, 438, 120, 13, [244, 209, 61, 255]);
  });

  const result = runValidator(evidenceDir);

  assert.notStrictEqual(result.status, 0, "validator must fail when screenshot lacks the commercial basketball scene");
  assert.match(result.stderr, /commercial Godot Basketball|basketball commercial scene|screenshot/i);
});

test("device evidence rejects missing commercial gameplay evidence", () => {
  const evidenceDir = createValidEvidence();
  writeJson(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), {
    ...passingReport,
    basketballScoreChainObservedCount: 0,
  });

  const result = runValidator(evidenceDir);

  assert.notStrictEqual(result.status, 0, "validator must fail without commercial gameplay evidence");
  assert.match(result.stderr, /score chain|basketballScoreChainObservedCount|gameplay/i);
});

for (const [field, pattern] of [
  ["basketballTsShotCount", /shot.*Puerts TS behaviour|basketballTsShotCount|TS/i],
  ["basketballTsPrescoreCount", /prescore.*Puerts TS behaviour|basketballTsPrescoreCount|TS/i],
  ["basketballTsScoreCount", /score.*Puerts TS behaviour|basketballTsScoreCount|TS/i],
]) {
  test(`final acceptance fails without ${field}`, () => {
    assert.throws(
      () =>
        finalAcceptance.assertCandidateRuntimeReport(
          {
            ...passingReport,
            [field]: 0,
          },
          { status: 0 },
        ),
      pattern,
    );
  });
}

test("final acceptance reports godotStarted assertion before child failure", () => {
  assert.throws(
    () =>
      finalAcceptance.assertCandidateRuntimeReport(
        {
          ...passingReport,
          rendererRuntimeReport: {
            ...passingRenderer,
            godotStarted: false,
          },
        },
        { status: 1 }
      ),
    /Godot must report godot-started/
  );
});

test("final acceptance failure mentions parity baseline before commercial completion", () => {
  assert.throws(
    () =>
      finalAcceptance.assertCandidateRuntimeReport(
        {
          ...passingReport,
          rendererRuntimeReport: {
            ...passingRenderer,
            basketballCommercialScenePresent: false,
          },
        },
        { status: 0 }
      ),
    /Puerts reference parity baseline/i
  );
});

test("candidate runtime gate fails when child fails after report assertions pass", () => {
  assert.throws(
    () => finalAcceptance.assertCandidateRuntimeReport(passingReport, { status: 1 }),
    /runtime-log child command failed/
  );
});

test("candidate runtime gate passes when report and child result pass", () => {
  finalAcceptance.assertCandidateRuntimeReport(passingReport, { status: 0 });
});

test("final acceptance fails without Puerts reference parity evidence", () => {
  const candidateDir = createCandidateParityEvidence();
  assert.throws(
    () =>
      finalAcceptance.assertFinalAcceptance({
        report: passingReport,
        childResult: { status: 0 },
        referenceDir: path.join(candidateDir, "missing-reference"),
        candidateDir,
      }),
    /Puerts reference parity baseline comparison failed|reference directory does not exist/i
  );
});

test("final acceptance passes only with captured Puerts reference parity evidence", () => {
  const { referenceDir, candidateDir } = createParityEvidencePair();
  finalAcceptance.assertFinalAcceptance({
    report: passingReport,
    childResult: { status: 0 },
    referenceDir,
    candidateDir,
  });
});

test("runtime-log screenshot keeps explicit commercial visual mode for direct renderer", () => {
  const result = childProcess.spawnSync(
    process.execPath,
    [
      "-e",
      `
const runtimeLog = require(${JSON.stringify(runtimeLogScript)});
process.env.WECHAT_MINIGAME_RENDER_STRATEGY = "godot-webgl-direct";
process.env.WECHAT_DEVTOOLS_VISUAL_MODE = "godot-basketball-commercial";
delete process.env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS;
const env = runtimeLog.createDevToolsConsoleScreenshotEnv({
  screenshotPath: "shot.png",
  reportPath: "report.json",
});
if (env.WECHAT_DEVTOOLS_VISUAL_MODE !== "godot-basketball-commercial") {
  throw new Error("explicit WECHAT_DEVTOOLS_VISUAL_MODE was overwritten: " + env.WECHAT_DEVTOOLS_VISUAL_MODE);
}
if (env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS !== "0") {
  throw new Error("direct renderer marker requirement changed: " + env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS);
}
      `,
    ],
    {
      cwd: root,
      env: { ...process.env },
      encoding: "utf8",
      windowsHide: true,
    }
  );

  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
});

test("runtime-log keeps GPU enabled by default for Godot WebGL direct renderer", () => {
  const result = childProcess.spawnSync(
    process.execPath,
    [
      "-e",
      `
const runtimeLog = require(${JSON.stringify(runtimeLogScript)});
process.env.WECHAT_MINIGAME_RENDER_STRATEGY = "godot-webgl-direct";
delete process.env.WECHAT_DEVTOOLS_DISABLE_GPU;
if (runtimeLog.resolveDevToolsDisableGpu() !== false) {
  throw new Error("Godot WebGL direct renderer must not launch DevTools with --disable-gpu by default.");
}
process.env.WECHAT_MINIGAME_RENDER_STRATEGY = "headless-canvas-validation";
delete process.env.WECHAT_DEVTOOLS_DISABLE_GPU;
if (runtimeLog.resolveDevToolsDisableGpu() !== true) {
  throw new Error("non-direct renderer default changed unexpectedly.");
}
process.env.WECHAT_DEVTOOLS_DISABLE_GPU = "1";
process.env.WECHAT_MINIGAME_RENDER_STRATEGY = "godot-webgl-direct";
if (runtimeLog.resolveDevToolsDisableGpu() !== true) {
  throw new Error("explicit WECHAT_DEVTOOLS_DISABLE_GPU=1 must still be honored.");
}
      `,
    ],
    {
      cwd: root,
      env: { ...process.env },
      encoding: "utf8",
      windowsHide: true,
    }
  );

  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
});

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function createValidEvidence() {
  const evidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-evidence-"));
  writeJson(path.join(evidenceDir, "jsbradge.package.json"), {
    profile: { name: "basketball" },
    godot: { renderStrategy: { mode: "godot-webgl-direct" } },
  });
  writeJson(path.join(evidenceDir, "device.json"), {
    model: "Test Device",
    wechatVersion: "8.0.0",
    baseLibraryVersion: "3.4.10",
  });
  writeJson(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), passingReport);
  writePhoneGamePng(path.join(evidenceDir, "screenshot.png"));
  return evidenceDir;
}

function createParityEvidencePair() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-parity-"));
  const referenceDir = path.join(rootDir, "reference");
  fs.mkdirSync(referenceDir);
  writeJson(path.join(referenceDir, "reference-evidence.json"), {
    kind: "puerts-unity-wechat-reference",
    status: "captured",
  });
  writeJson(path.join(referenceDir, "runtime-log.json"), {
    status: "passed",
    fatalCount: 0,
  });
  writeParityBasketballPng(path.join(referenceDir, "screenshot.png"));

  const candidateDir = createCandidateParityEvidence(rootDir);
  return { referenceDir, candidateDir };
}

function createCandidateParityEvidence(parentDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-candidate-"))) {
  const candidateDir = path.join(parentDir, "candidate");
  fs.mkdirSync(candidateDir, { recursive: true });
  writeJson(path.join(candidateDir, "runtime-log.json"), passingReport);
  writeParityBasketballPng(path.join(candidateDir, "screenshot.png"));
  return candidateDir;
}

function runValidator(evidenceDir) {
  return childProcess.spawnSync(process.execPath, [validatorScript], {
    cwd: root,
    env: {
      ...process.env,
      JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR: evidenceDir,
    },
    encoding: "utf8",
    windowsHide: true,
  });
}

function writeDevToolsLikePng(filePath, draw) {
  const width = 1000;
  const height = 720;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [42, 42, 42, 255]);
  fillRect(png, 0, 0, width, 60, [32, 32, 32, 255]);
  fillRect(png, 360, 90, 560, 560, [245, 245, 245, 255]);
  draw({ png, width, height });
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writePhoneGamePng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [28, 38, 46, 255]);
  fillRect(png, 20, 500, 112, 220, [18, 98, 83, 255]);
  fillRect(png, 70, 150, 50, 45, [220, 235, 238, 255]);
  fillRect(png, 82, 205, 38, 8, [228, 72, 24, 255]);
  fillCircle(png, 70, 560, 18, [230, 120, 30, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function writeParityBasketballPng(filePath) {
  const width = 390;
  const height = 844;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [13, 19, 25, 255]);
  fillRect(png, 34, 190, 320, 455, [27, 103, 84, 255]);
  fillRect(png, 75, 118, 58, 44, [230, 236, 238, 255]);
  fillRect(png, 98, 158, 10, 95, [226, 232, 235, 255]);
  fillRect(png, 85, 248, 36, 9, [224, 231, 234, 255]);
  fillCircle(png, 103, 454, 29, [224, 95, 31, 255]);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function fillCircle(png, centerX, centerY, radius, rgba) {
  const radiusSquared = radius * radius;
  for (let yy = centerY - radius; yy <= centerY + radius; yy += 1) {
    for (let xx = centerX - radius; xx <= centerX + radius; xx += 1) {
      const dx = xx - centerX;
      const dy = yy - centerY;
      if (dx * dx + dy * dy <= radiusSquared) {
        setPixel(png, xx, yy, rgba);
      }
    }
  }
}

function fillRect(png, x, y, width, height, rgba) {
  for (let yy = y; yy < y + height; yy += 1) {
    for (let xx = x; xx < x + width; xx += 1) {
      setPixel(png, xx, yy, rgba);
    }
  }
}

function setPixel(png, x, y, rgba) {
  if (x < 0 || x >= png.width || y < 0 || y >= png.height) {
    return;
  }
  const offset = (y * png.width + x) * 4;
  png.data[offset] = rgba[0];
  png.data[offset + 1] = rgba[1];
  png.data[offset + 2] = rgba[2];
  png.data[offset + 3] = rgba[3];
}
