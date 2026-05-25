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
assert.strictEqual(manifest.files.puertsRuntime, true);
assert.strictEqual(manifest.files.unityFramework, true);
assert.match(manifest.blockedReason, /--no-devtools/);

console.log("WeChat Basketball reference evidence regression passed.");
