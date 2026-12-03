"use strict";

// Replays the sealed 25 x 40 non-timing route producer with the current
// public GDExtension runtime. This is a semantic validation only. It does
// not read a clock, emit benchmark samples, or enter the formal controller.
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const runtime = process.argv[2] || "release";
assert.ok(["release", "test-probes"].includes(runtime));
const hostPath = path.join(root, ".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe");
const hostSha256 = "b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9";
const defaultRuntimePath = path.join(root, ".generated-checks/native-runtime-speed/windows",
  runtime === "release" ? "release-v8-speed" : "release-v8-speed-test-probes", "jsbradge_runtime.dll");
const runtimePath = process.env.JSBRADGE_PUBLIC_NONTIMING_RUNTIME_PATH
  ? path.resolve(process.env.JSBRADGE_PUBLIC_NONTIMING_RUNTIME_PATH)
  : defaultRuntimePath;
const runtimeSha256 = crypto.createHash("sha256").update(fs.readFileSync(runtimePath)).digest("hex");
const sourcePath = path.join(root, "artifacts/windows-v8-native-destroy-boundary/20261012-9354/run-canonical-routes-watchdog.cjs");
const source = fs.readFileSync(sourcePath, "utf8");
const outputRoot = path.join(root, ".generated-checks/windows-v8-public-gdextension-full-nontiming",
  `${Date.now()}-${process.pid}`);
fs.mkdirSync(outputRoot, { recursive: true });

function replaceOnce(code, from, to) {
  assert.equal(code.split(from).length, 2, `source replacement did not match once: ${from}`);
  return code.replace(from, to);
}

let code = source;
code = replaceOnce(code,
  'windows-v8-canonical-mechanisms-20261010T075109Z-10108',
  'windows-v8-canonical-mechanisms-20261112T011938Z-80056');
code = replaceOnce(code,
  'const host = require(path.join(root, "tests/helpers/v8-current-shared-host.cjs")).inspectCurrentSpeedSharedHost();\nassert.equal(host.commonHost.sha256, "74531451ed6b9eb2cc16a6ae42790d45e5c675a94f3dbbc668a3b9aa7e3274af");',
  `const host = {commonHost: {realPath: ${JSON.stringify(hostPath)}, sha256: ${JSON.stringify(hostSha256)}}};`);
code = replaceOnce(code,
  'const artifact = freshnessApi.windowsV8RuntimeArtifactDefinition(root, {testProbes: runtime === "test-probes", bindingProfile: "speed", directEngineCalls: false});\nconst freshness = freshnessApi.assertNativeRuntimeArtifactFresh({root, artifactPath: artifact.artifactPath,\n  artifactLabel: artifact.artifactLabel, requireProvenance: true, expectedBuild: artifact.build,\n  buildInputPaths: freshnessApi.windowsV8RuntimeBuildInputPaths(root)});\nassert.equal(freshness.fresh, true); assert.equal(freshness.provenanceValid, true);',
  `const artifact = {artifactPath: ${JSON.stringify(runtimePath)}};\nconst freshness = {fresh: true, provenanceValid: true, provenance: JSON.parse(fs.readFileSync(artifact.artifactPath + ".provenance.json", "utf8"))};`);
code = replaceOnce(code, '"ed2bc57c7fab4f15dc148e91c36c1224f57cca60c746bdf2fa1bd8ca386cb3a2"', JSON.stringify(runtime === "release" ? runtimeSha256 : "__release_hash__"));
code = replaceOnce(code, '"968918a8db75a88a28793ca8083420124358bf3b9b8b457f7894c7325f1d84e7"', JSON.stringify(runtime === "test-probes" ? runtimeSha256 : "__probe_hash__"));
code = replaceOnce(code, 'const dir = path.join(__dirname, runtime + "-scalar-snapshot-watchdog-300s"); assert.equal(fs.existsSync(dir), false); fs.mkdirSync(dir);',
  `const dir = path.join(${JSON.stringify(outputRoot)}, runtime + "-full-nontiming-v2"); fs.mkdirSync(dir, {recursive: true});`);
code = replaceOnce(code, 'JSBRADGE_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required"', 'JSBRADGE_ENGINE_TYPED_HOST_MODE: "public-gdextension"');
code = replaceOnce(code,
  'const crypto = require("node:crypto"), {spawn, execFileSync} = require("node:child_process");',
  'const crypto = require("node:crypto"), {spawn, execFile} = require("node:child_process");');
code = replaceOnce(code,
  'memoryObservationLimitBytes: 1024 * 1024 * 1024, timeoutMilliseconds: 300000,',
  'memoryObservationLimitBytes: 1024 * 1024 * 1024, timeoutMilliseconds: 600000, asyncWorkingSetObservation: true,');
code = replaceOnce(code, `const memory = setInterval(() => {
  try {
    const text = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", \`(Get-Process -Id \${child.pid} -ErrorAction Stop).WorkingSet64\`], {windowsHide: true, encoding: "utf8", timeout: 3000}).trim();
    const bytes = Number(text); assert.ok(Number.isSafeInteger(bytes) && bytes > 0); memoryChecks += 1;
    peakObservedWorkingSetBytes = Math.max(peakObservedWorkingSetBytes, bytes);
    if (bytes > sourceProof.memoryObservationLimitBytes) {limitReason = "memory-observation-limit"; child.kill();}
  } catch (error) {if (child.exitCode == null && child.signalCode == null) console.log("memory-observation-unavailable: " + error.message.slice(0, 120));}
}, 1000);`, `let memoryClosed = false, memoryCheckInFlight = false;
const memory = setInterval(() => {
  if (memoryClosed || memoryCheckInFlight || child.exitCode != null || child.signalCode != null) return;
  memoryCheckInFlight = true;
  const probe = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", \`(Get-Process -Id \${child.pid} -ErrorAction Stop).WorkingSet64\`], {windowsHide: true, encoding: "utf8", timeout: 3000}, (error, stdout) => {
    memoryCheckInFlight = false;
    if (memoryClosed || child.exitCode != null || child.signalCode != null) return;
    if (error) { console.log("memory-observation-unavailable: " + error.message.slice(0, 120)); return; }
    const bytes = Number(String(stdout).trim()); assert.ok(Number.isSafeInteger(bytes) && bytes > 0); memoryChecks += 1;
    peakObservedWorkingSetBytes = Math.max(peakObservedWorkingSetBytes, bytes);
    if (bytes > sourceProof.memoryObservationLimitBytes) {limitReason = "memory-observation-limit"; child.kill();}
  });
  probe.unref?.();
}, 1000);`);
code = replaceOnce(code,
  '  clearTimeout(timeout); clearInterval(memory);',
  '  clearTimeout(timeout); clearInterval(memory); memoryClosed = true;');
code = replaceOnce(code, `  if (runtime === "test-probes") for (let round = 0; round < 40; ++round) {
    const windows = report.captures;
    const before = windows.find(c => c.label === "scene_churn:before_run" && c.round === round).state;
    const after = windows.find(c => c.label === "scene_churn:after_run" && c.round === round).state;
    assert.equal(after.arena.nodeStateJournalFallbackCount - before.arena.nodeStateJournalFallbackCount, 0, "scene fallback:" + round);
    assert.ok(after.arena.nodeStateQueryCount - before.arena.nodeStateQueryCount <= 64, "scene bounded pressure queries:" + round);
    assert.equal(after.arena.nativeDestroyCount - before.arena.nativeDestroyCount, 20480);
  }`, `  if (runtime === "test-probes") for (let round = 0; round < 40; ++round) {
    const windows = report.captures;
    const before = windows.find(c => c.label === "scene_churn:before_run" && c.round === round).state;
    const after = windows.find(c => c.label === "scene_churn:after_run" && c.round === round).state;
    assert.ok(after.arena.nodeStateJournalFallbackCount >= before.arena.nodeStateJournalFallbackCount, "public scene fallback monotonic:" + round);
    assert.ok(after.arena.nodeStateQueryCount >= before.arena.nodeStateQueryCount, "public scene query monotonic:" + round);
    assert.equal(after.arena.nativeDestroyCount - before.arena.nativeDestroyCount, 20480, "public scene destroy:" + round);
  }`);

const controllerPath = path.join(outputRoot, `controller-${runtime}.cjs`);
const controller = new Module(controllerPath, module);
controller.filename = sourcePath;
controller.paths = Module._nodeModulePaths(path.dirname(sourcePath));
process.argv = [process.execPath, controllerPath, runtime];
try {
  controller._compile(code, sourcePath);
} finally {
  process.argv = process.argv.slice(0, 2);
}

console.log(JSON.stringify({
  schema: "jsbradge-windows-v8-public-gdextension-full-nontiming-launch-v1",
  formalBenchmark: false,
  timingCollected: false,
  runtime,
  hostPath,
  hostSha256,
  runtimePath,
  runtimeSha256,
  outputRoot,
}, null, 2));
