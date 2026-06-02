const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "wechat-reference-evidence", "collect-reference-evidence.cjs");
const evidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-wechat-reference-"));

const result = childProcess.spawnSync(process.execPath, [script, "--out", evidenceDir, "--no-devtools"], {
  cwd: root,
  encoding: "utf8",
  env: withoutReferenceDirOverride(process.env),
  windowsHide: true,
});

assert.strictEqual(result.status, 0, result.stderr || result.stdout);

const manifestPath = path.join(evidenceDir, "reference-evidence.json");
assert.ok(fs.existsSync(manifestPath), "reference evidence manifest must be written.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

assert.strictEqual(manifest.kind, "puerts-unity-wechat-reference");
assert.strictEqual(manifest.status, "environment-blocked");
assert.strictEqual(manifest.packagePath, "puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame");
assert.strictEqual(manifest.files.gameJs, true);
assert.strictEqual(manifest.files.gameJson, true);
assert.strictEqual(manifest.files.puertsRuntime, true);
assert.strictEqual(manifest.files.unityFramework, true);
assert.strictEqual(manifest.files.projectConfig, true);
assert.strictEqual(manifest.files.wasmCodeDir, true);
assert.strictEqual(manifest.files.dataPackageDir, true);
assert.match(manifest.blockedReason, /--no-devtools/);
assert.deepStrictEqual(manifest.expectedEvidenceFiles, ["reference-evidence.json", "screenshot.png", "runtime-log.json"]);
assert.strictEqual(fs.existsSync(path.join(evidenceDir, "screenshot.png")), false);
assert.strictEqual(fs.existsSync(path.join(evidenceDir, "runtime-log.json")), false);

const scriptSource = fs.readFileSync(script, "utf8");
assert.match(scriptSource, /--capture-devtools/);
assert.match(scriptSource, /basketball-wechat-package/);
assert.match(scriptSource, /WECHAT_MINIGAME_APPID/);
assert.match(scriptSource, /check-wechat-devtools-console-screenshot\.cjs/);
assert.match(scriptSource, /status:\s*"captured"/);

const strippedPackageDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-wechat-reference-stripped-"));
for (const fileName of ["game.js", "game.json", "puerts-runtime.js", "webgl.wasm.framework.unityweb.js", "project.config.json"]) {
  fs.writeFileSync(path.join(strippedPackageDir, fileName), "");
}
const strippedResult = childProcess.spawnSync(process.execPath, [script, "--out", evidenceDir, "--no-devtools"], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...withoutReferenceDirOverride(process.env),
    JSBRADGE_ALLOW_REFERENCE_DIR_OVERRIDE: "1",
    JSBRADGE_PUERTS_WECHAT_REFERENCE_DIR: strippedPackageDir,
  },
  windowsHide: true,
});
assert.notStrictEqual(strippedResult.status, 0, "stripped reference package without payload directories must fail.");
assert.match(strippedResult.stderr, /wasmcode|data-package/);

console.log("WeChat Basketball reference evidence regression passed.");

function withoutReferenceDirOverride(env) {
  const cleanEnv = { ...env };
  delete cleanEnv.JSBRADGE_ALLOW_REFERENCE_DIR_OVERRIDE;
  delete cleanEnv.JSBRADGE_PUERTS_WECHAT_REFERENCE_DIR;
  return cleanEnv;
}
