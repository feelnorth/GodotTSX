const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const validatorScript = path.join(root, "tools", "wechat-device-evidence", "validate-evidence.cjs");
const finalAcceptance = require("./run-wechat-basketball-final-acceptance.cjs");

const passingRenderer = {
  renderStrategy: "godot-webgl-direct",
  profileName: "basketball",
  godotStarted: true,
  godotRenderBlocked: false,
  directVisualPresent: true,
};

const passingReport = {
  rendererRuntimeReport: passingRenderer,
  fatalCount: 0,
  abortRejectionCount: 0,
  papiBasketballSmokePassedCount: 1,
};

test("device evidence rejects reports without godotStarted", () => {
  const evidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-evidence-"));
  writeJson(path.join(evidenceDir, "jsbradge.package.json"), { name: "jsbradge" });
  fs.writeFileSync(path.join(evidenceDir, "screenshot.png"), "png");
  writeJson(path.join(evidenceDir, "device.json"), {
    model: "Test Device",
    wechatVersion: "8.0.0",
    baseLibraryVersion: "3.4.10",
  });
  writeJson(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), {
    rendererRuntimeReport: {
      renderStrategy: "godot-webgl-direct",
      profileName: "basketball",
      godotStarted: false,
      godotRenderBlocked: false,
      directVisualPresent: true,
    },
  });

  const result = childProcess.spawnSync(process.execPath, [validatorScript], {
    cwd: root,
    env: {
      ...process.env,
      JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR: evidenceDir,
    },
    encoding: "utf8",
    windowsHide: true,
  });

  assert.notStrictEqual(result.status, 0, "validator must fail when godotStarted is false");
  assert.match(result.stderr, /godotStarted/);
});

test("final acceptance reports godotStarted assertion before child failure", () => {
  assert.throws(
    () =>
      finalAcceptance.assertFinalReport(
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

test("final acceptance fails when child fails after report assertions pass", () => {
  assert.throws(
    () => finalAcceptance.assertFinalReport(passingReport, { status: 1 }),
    /runtime-log child command failed/
  );
});

test("final acceptance passes when report and child result pass", () => {
  finalAcceptance.assertFinalReport(passingReport, { status: 0 });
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
