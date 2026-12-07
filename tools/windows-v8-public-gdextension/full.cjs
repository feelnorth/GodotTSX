"use strict";

// Reuse the already frozen 25 x 40 non-timing producer and its assertions.
// Only deployment identity, project launch transport and output directory change.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const assert = require("node:assert/strict"), Module = require("node:module");
const root = path.resolve(__dirname, "../..");
const batch = process.argv[3] || "20261030-01";
assert.match(batch, /^20261030-0[12]$/);
const output = path.join(root, "artifacts/windows-v8-public-gdextension", batch);
fs.mkdirSync(output, {recursive: true});
const runtime = process.argv[2];
assert.ok(["release", "test-probes"].includes(runtime));
assert.ok(process.env.GODOTTSX_OFFICIAL_GODOT_BIN, "本入口只验证明确选择的官方引擎。");
const host = require("../../tests/helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
assert.equal(host.validationHostKind, "official-gdextension");
const hash = text => crypto.createHash("sha256").update(text).digest("hex");
const source = "artifacts/windows-v8-engine-return-materialization/20261028-01/run.cjs";
const original = fs.readFileSync(path.join(root, source), "utf8");
assert.equal(hash(original), "e143f87b9a58ac2c335b780b8cea872aebcc7333a391bc86c9eaaae8b2c0b5fb");
const boundary = "const prerequisites = verifyPrerequisites();";
assert.equal(original.split(boundary).length, 2);
const rootFrom = 'const root = path.resolve(__dirname, "../../..");';
assert.equal(original.split(rootFrom).length, 2);
const prefix = original.slice(0, original.indexOf(boundary)).replace(rootFrom, "const root = process.cwd();") +
  "\nmodule.exports={replayFullProducer,auditFullSource,verifyFullInputs};\n";
const parent = new Module(path.join(output, "full-controller.cjs"), module);
parent.filename = path.join(output, "full-controller.cjs");
parent.paths = Module._nodeModulePaths(output);
const previous = process.argv;
process.argv = [process.execPath, parent.filename, "full", runtime];
try { parent._compile(prefix, parent.filename); } finally { process.argv = previous; }
parent.exports.verifyFullInputs();
let code = parent.exports.replayFullProducer(runtime);
const changes = [
  ["tests/helpers/v8-current-shared-host.cjs", "tests/helpers/v8-validation-host.cjs"],
  [".inspectCurrentSpeedSharedHost()", ".inspectCurrentValidationHost()"],
  ["b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9", host.commonHost.sha256],
  ['const args = ["--headless", "--path", project, "--script", "res://tests/routes.gd", "--quit-after", "600"];',
    'const launch = require(path.join(root,"tests/helpers/v8-validation-launch.cjs")).prepareValidationLaunch({executable:host.commonHost.realPath,args:["--headless","--path",project,"--script","res://tests/routes.gd","--quit-after","600"],cwd:root});\nconst args = launch.args;'],
  ['const child = spawn(host.commonHost.realPath, args, {cwd: root, windowsHide: true,',
    'const child = spawn(launch.executable, args, {cwd: launch.cwd, windowsHide: true,'],
  ['command: {executable: host.commonHost.realPath, args}',
    'command: {executable: launch.executable, args, cwd: launch.cwd, launchReceipt: launch.receipt || null}'],
];
const beforeSha256 = hash(code);
for (const [from, to] of changes) {
  assert.equal(code.split(from).length, 2, from);
  code = code.replace(from, to);
}
fs.writeFileSync(path.join(output, `full-${runtime}-official-deployment.json`), JSON.stringify({
  source, sourceSha256: hash(original), beforeSha256, afterSha256: hash(code), changes,
  host: host.commonHostProvenance, businessAndAssertionsUnchanged: true,
  originalTimeoutAndMemoryLimitsUnchanged: true, formalBenchmark: false,
}, null, 2) + "\n", {flag: "wx"});
const instance = new Module(path.join(output, `execute-${runtime}.cjs`), parent);
instance.filename = path.join(output, `execute-${runtime}.cjs`);
instance.paths = Module._nodeModulePaths(output);
process.argv = [process.execPath, instance.filename, runtime];
try { instance._compile(code, instance.filename); } finally { process.argv = previous; }
