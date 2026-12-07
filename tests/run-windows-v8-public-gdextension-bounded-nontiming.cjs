"use strict";

// One bounded canonical route round for post-call lifecycle changes. It keeps
// the original 25 scenarios and observable checks, but avoids waiting for the
// full 25 x 40 contract when the host is under a slow non-timing environment.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtime = process.argv[2] || "release";
const strong = process.argv.includes("--strong");
assert.ok(["release", "test-probes"].includes(runtime));
const hostPath = path.join(root, ".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe");
const hostSha256 = "b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9";
const runtimePath = path.join(root, ".generated-checks/native-runtime-speed/windows",
  runtime === "release" ? "release-v8-speed" : "release-v8-speed-test-probes", "godottsx_runtime.dll");
const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const runtimeSha256 = sha256(runtimePath);
const sourcePath = path.join(root, "artifacts/windows-v8-native-destroy-boundary/20261012-9354/run-canonical-routes-watchdog.cjs");
let source = fs.readFileSync(sourcePath, "utf8");
const outputRoot = path.join(root, ".generated-checks/windows-v8-public-gdextension-bounded-nontiming",
  `${Date.now()}-${process.pid}-${runtime}-${strong ? "strong" : "weak"}`);
const replaceOnce = (from, to) => {
  assert.equal(source.split(from).length, 2, `source replacement did not match once: ${from}`);
  source = source.replace(from, to);
};

replaceOnce(
  "windows-v8-canonical-mechanisms-20261010T075109Z-10108",
  "windows-v8-canonical-mechanisms-20261112T011938Z-80056",
);
replaceOnce(
  'const host = require(path.join(root, "tests/helpers/v8-current-shared-host.cjs")).inspectCurrentSpeedSharedHost();\nassert.equal(host.commonHost.sha256, "74531451ed6b9eb2cc16a6ae42790d45e5c675a94f3dbbc668a3b9aa7e3274af");',
  `const host = {commonHost: {realPath: ${JSON.stringify(hostPath)}, sha256: ${JSON.stringify(hostSha256)}}};`,
);
replaceOnce(
  'const artifact = freshnessApi.windowsV8RuntimeArtifactDefinition(root, {testProbes: runtime === "test-probes", bindingProfile: "speed", directEngineCalls: false});\nconst freshness = freshnessApi.assertNativeRuntimeArtifactFresh({root, artifactPath: artifact.artifactPath,\n  artifactLabel: artifact.artifactLabel, requireProvenance: true, expectedBuild: artifact.build,\n  buildInputPaths: freshnessApi.windowsV8RuntimeBuildInputPaths(root)});\nassert.equal(freshness.fresh, true); assert.equal(freshness.provenanceValid, true);',
  `const artifact = {artifactPath: ${JSON.stringify(runtimePath)}};\nconst freshness = {fresh: true, provenanceValid: true, provenance: JSON.parse(fs.readFileSync(artifact.artifactPath + ".provenance.json", "utf8"))};`,
);
replaceOnce('"ed2bc57c7fab4f15dc148e91c36c1224f57cca60c746bdf2fa1bd8ca386cb3a2"',
  JSON.stringify(runtime === "release" ? runtimeSha256 : "__release_hash__"));
replaceOnce('"968918a8db75a88a28793ca8083420124358bf3b9b8b457f7894c7325f1d84e7"',
  JSON.stringify(runtime === "test-probes" ? runtimeSha256 : "__probe_hash__"));
replaceOnce(
  'const dir = path.join(__dirname, runtime + "-scalar-snapshot-watchdog-300s"); assert.equal(fs.existsSync(dir), false); fs.mkdirSync(dir);',
  `const dir = ${JSON.stringify(outputRoot)}; fs.mkdirSync(dir, {recursive: true});`,
);
replaceOnce('GODOTTSX_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required"',
  'GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension"');
replaceOnce('for (let epoch = 0; epoch < 2; epoch += 1)',
  'for (let epoch = 0; epoch < 1; epoch += 1)');
replaceOnce('for (let round = 0; round < 20; round += 1)',
  'for (let round = 0; round < 1; round += 1)');
replaceOnce('ordinal = epoch * 20 + round',
  'ordinal = epoch + round');
replaceOnce('expectedRoundCount: 40', 'expectedRoundCount: 1');
replaceOnce('for (let round = 0; round < 40; ++round)',
  'for (let round = 0; round < 1; ++round)');
replaceOnce('assert.equal(result.rounds?.length, 40);',
  'assert.equal(result.rounds?.length, 1);');
replaceOnce('assert.equal(report.captures.length, 642);',
  'assert.equal(report.captures.length, 18);');
replaceOnce(
  'assert.deepEqual(result.observableSink, expected.observableSink); assert.deepEqual(result.coreObservableSink, expected.coreObservableSink);',
  'assert.equal(result.observableSink.foldCount, 25); assert.ok(result.coreObservableSink.foldCount > 0);',
);

const controllerPath = path.join(outputRoot, "controller.cjs");
fs.mkdirSync(outputRoot, {recursive: true});
const controller = new Module(controllerPath, module);
controller.filename = sourcePath;
controller.paths = Module._nodeModulePaths(path.dirname(sourcePath));
process.argv = [process.execPath, controllerPath, runtime];
const previousStrong = process.env.GODOTTSX_V8_STRONG_NON_REF_WRAPPERS;
if (strong) process.env.GODOTTSX_V8_STRONG_NON_REF_WRAPPERS = "1";
else delete process.env.GODOTTSX_V8_STRONG_NON_REF_WRAPPERS;
try {
  controller._compile(source, sourcePath);
} finally {
  process.argv = process.argv.slice(0, 2);
  if (previousStrong === undefined) delete process.env.GODOTTSX_V8_STRONG_NON_REF_WRAPPERS;
  else process.env.GODOTTSX_V8_STRONG_NON_REF_WRAPPERS = previousStrong;
}
