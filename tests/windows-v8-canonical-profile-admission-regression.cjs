"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const vm = require("node:vm");
const Module = require("node:module");
const root = path.resolve(__dirname, "..");
const entryPath = path.join(root, "tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs");
const realRequire = Module.createRequire(entryPath);
const helpers = realRequire("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const contract = realRequire("./mechanism-family-contract.cjs").readCanonicalCommercialContract().contract;
const coreRunner = realRequire("../windows-v8-benchmark-core/jsbradge-runner.cjs");
const fixture = fs.mkdtempSync(path.join(root, ".generated-checks/canonical-profile-fixture-"));
const sha = value => crypto.createHash("sha256").update(value).digest("hex");
const relative = value => path.relative(root, value).replaceAll("\\", "/");
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); };
const writeJson = (file, value) => write(file, JSON.stringify(value, null, 2));
const sourceFingerprint = "3".repeat(64);
const hostFile = path.join(fixture, "host.exe");
write(hostFile, "fixture common host");
const moduleDir = path.join(fixture, "GodotJS");
const hostHeader = path.join(moduleDir, "v8/include/v8-version.h");
const runtimeHeader = path.join(fixture, "runtime/v8-version.h");
function header(version) {
  return ["V8_MAJOR_VERSION", "V8_MINOR_VERSION", "V8_BUILD_NUMBER", "V8_PATCH_LEVEL"]
    .map((key, index) => "#define " + key + " " + version.split(".")[index]).join("\n") + "\n";
}
write(hostHeader, header("13.6.233.17"));
write(runtimeHeader, header("13.6.233.17"));
const hostProvenancePath = path.join(fixture, "host.provenance.json");
const hostProvenance = {
  schemaVersion: 1, kind: "jsbradge-windows-v8-canonical-common-host-build",
  platform: "windows", target: "template_release", arch: "x86_64",
  godotJsSourceCommit: contract.comparator.sourceCommit, godotJsModuleEnabled: true,
  godotJsUseTypescript: false, engineTypedHostModuleEnabled: true,
  pathOverridesEnabled: contract.sampling.commonGodotHostPathOverridesEnabled,
  artifactSha256: sha(fs.readFileSync(hostFile)),
  engineTypedHostAbiSha256: "1".repeat(64), engineObjectHostAbiSha256: "2".repeat(64),
  godotJsModule: { realPath: relative(moduleDir) },
  inputs: [{ path: "godotjs-module/v8/include/v8-version.h", sha256: sha(fs.readFileSync(hostHeader)) }],
};
writeJson(hostProvenancePath, hostProvenance);
const artifacts = {};
function artifact(bindingProfile, testProbes, suffix = "") {
  const file = path.join(fixture, bindingProfile + (testProbes ? "-probes" : "-release") + suffix + ".dll");
  const build = helpers.createWindowsV8BuildDescriptor({ bindingProfile, testProbes });
  // These fixtures cover the retained legacy entry; public deployment is tested below.
  build.lifetimeBackend = "engine-object-host-v1";
  write(file, "fixture Runtime " + bindingProfile + "/" + testProbes + suffix);
  const provenance = { schemaVersion: 2, artifactSha256: sha(fs.readFileSync(file)), sourceFingerprint, build,
    engineTypedHostAbiSha256: "1".repeat(64), engineObjectHostAbiSha256: "2".repeat(64),
    buildInputs: [{ path: relative(runtimeHeader), sha256: sha(fs.readFileSync(runtimeHeader)) }] };
  writeJson(file + ".provenance.json", provenance);
  return { artifactPath: file, artifactLabel: "fixture-" + bindingProfile, build, provenance };
}
for (const profile of ["compact", "speed"]) {
  artifacts[profile] = [artifact(profile, false), artifact(profile, true)];
}
const alternate = artifact("speed", false, "-alternate");
const observed = { jsbradge: "v8 13.6.233.17", godotjs: "v8-13.6.233.17" };
const trace = { orchestrators: 0, preflights: 0, preflightFailure: false, childCommands: [], jsbradgeOptions: null, realBenchmarkProcesses: 0 };
const fakeHelpers = {
  ...helpers,
  windowsV8RuntimeArtifactDefinition(_root, options = {}) {
    helpers.createWindowsV8BuildDescriptor(options);
    return artifacts[options.bindingProfile || "compact"][options.testProbes ? 1 : 0];
  },
  assertNativeRuntimeArtifactFresh(options) {
    const provenance = JSON.parse(fs.readFileSync(options.artifactPath + ".provenance.json", "utf8"));
    assert.deepEqual(provenance.build, options.expectedBuild);
    return { fresh: true, provenanceValid: true };
  },
  windowsV8RuntimeBuildInputPaths() { return []; },
};
const fakeRequire = id => {
  if (id === "node:fs") return { ...fs, readFileSync(file, ...args) {
    if (["common-host.provenance.json", "common-host-shared-v8.provenance.json"].includes(path.basename(file))) {
      return JSON.stringify(hostProvenance);
    }
    return fs.readFileSync(file, ...args);
  } };
  if (id === "node:child_process") return { spawnSync(executable, args) {
    trace.childCommands.push([executable, ...args]);
    assert.ok(args[0].endsWith("validate-windows-stage.cjs") || args[0].endsWith("build-common-host.cjs") || args[0].endsWith("build-common-host-shared-v8.cjs"));
    return { status: 0, stdout: "fixture artifact check", stderr: "" };
  } };
  if (id.endsWith("/native-runtime-artifact-freshness.cjs")) return fakeHelpers;
  if (id === "./startup-preflight.cjs") return { runStartupPreflight(options) {
    ++trace.preflights;
    assert.equal(options.godotBin, hostFile.replaceAll("\\", "/"));
    assert.equal(options.expectedHostSha256, hostProvenance.artifactSha256);
    assert.equal(options.plan.slots.length, 5);
    if (trace.preflightFailure) {
      const error = new Error("fixture-startup-refused");
      error.canonicalStage = "startup-preflight";
      error.startupPreflight = { qualified: false, timingStarted: false, rawSampleCount: 0 };
      throw error;
    }
    return { qualified: true, timingStarted: false, rawSampleCount: 0 };
  } };
  if (id.endsWith("/run-windows-benchmark.cjs")) return {
    createBenchmarkRunPlan: realRequire(id).createBenchmarkRunPlan,
    PROCESS_SAMPLE_COUNT: 5, runWindowsBenchmark(options) {
    ++trace.orchestrators;
    options.runGodotJsBenchmark({ processIndex: 1 });
    options.runJsBradgeBenchmark({ processIndex: 1 });
    throw new Error("fixture-stop-before-real-sampling");
  } };
  if (id.endsWith("/godotjs-runner.cjs")) return { runGodotJsBenchmark() {
    return { sample: { jsEngineVersion: observed.godotjs } };
  } };
  if (id.endsWith("/jsbradge-runner.cjs")) return { runJsBradgeBenchmark(options) {
    trace.jsbradgeOptions = options;
    return { sample: { jsEngineVersion: observed.jsbradge } };
  } };
  return realRequire(id);
};
const loaded = { exports: {} };
try {
  const entrySource = fs.readFileSync(entryPath, "utf8").replace(/^#![^\r\n]*(?:\r?\n)/, "");
  const factory = vm.runInThisContext(Module.wrap(entrySource), { filename: entryPath });
  factory(loaded.exports, fakeRequire, loaded, entryPath, path.dirname(entryPath));
  const api = loaded.exports;
  const options = { platform: "win32", godotBin: hostFile, commonHostProvenance: hostProvenancePath, runId: "fixture-only", outputRoot: fixture };
  assert.equal(api.inspectCanonicalAdmission(options).bindingProfile, "compact");
  assert.ok(trace.childCommands.at(-1)[1].endsWith("build-common-host.cjs"), "Legacy host must keep its legacy checker");
  hostProvenance.v8Dependency = { kind: "shared-jsbradge-v8" };
  writeJson(hostProvenancePath, hostProvenance);
  assert.equal(api.inspectCanonicalAdmission(options).preSamplingVersionQualified, true);
  assert.ok(trace.childCommands.at(-1)[1].endsWith("build-common-host-shared-v8.cjs"), "Shared host must be checked by its own builder");
  const tampered = { ...hostProvenance, artifactSha256: "a".repeat(64) };
  assert.throws(() => api.validateCommonHostFreshness(false, tampered), /selected provenance differs from checked host/);
  for (const bindingProfile of ["compact", "speed"]) {
    const result = api.inspectCanonicalAdmission({ ...options, bindingProfile });
    assert.equal(result.runtime.realPath, artifacts[bindingProfile][0].artifactPath.replaceAll("\\", "/"));
    assert.equal(result.preSamplingVersionQualified, true);
    assert.equal(result.runtimeVersionsVerified, false);
  }
  trace.preflightFailure = true;
  const beforeStartupFailure = trace.orchestrators;
  assert.throws(() => api.runCommonHostMechanisms({ ...options, bindingProfile: "speed" }), /fixture-startup-refused/);
  assert.equal(trace.orchestrators, beforeStartupFailure, "Startup failure must stop before the sampling orchestrator");
  assert.equal(trace.preflights, 1);
  trace.preflightFailure = false;
  assert.throws(() => api.runCommonHostMechanisms({ ...options, bindingProfile: "speed", runtimeDll: alternate.artifactPath }),
    /fixture-stop-before-real-sampling/);
  assert.equal(trace.jsbradgeOptions.runtimeArtifactPath, alternate.artifactPath.replaceAll("\\", "/"));
  assert.equal(trace.jsbradgeOptions.expectedRuntimeArtifactSha256, alternate.provenance.artifactSha256);
  assert.equal(trace.jsbradgeOptions.bindingProfile, "speed");
  assert.equal(trace.jsbradgeOptions.expectedTestProbes, false);
  assert.equal(trace.jsbradgeOptions.typedHostMode, "engine-typed-host-required");
  assert.ok(trace.childCommands.some(command => command.includes("--binding-profile=speed")));
  assert.throws(() => api.captureRuntime(artifacts.speed[1].artifactPath, hostProvenance, "speed"), /Expected values/);
  assert.throws(() => api.captureRuntime(artifacts.compact[0].artifactPath, hostProvenance, "speed"), /profile mismatch/);
  observed.jsbradge = "v8 12.4.254.21";
  assert.throws(() => api.runCommonHostMechanisms({ ...options, bindingProfile: "speed" }), /actual V8 version differs/);
  observed.jsbradge = "v8 13.6.233.17";
  write(hostHeader, header("12.4.254.21"));
  assert.throws(() => api.inspectCanonicalAdmission({ ...options, bindingProfile: "speed" }), /header SHA/);
  hostProvenance.inputs[0].sha256 = sha(fs.readFileSync(hostHeader));
  writeJson(hostProvenancePath, hostProvenance);
  const denied = api.inspectCanonicalAdmission({ ...options, bindingProfile: "speed" });
  assert.equal(denied.artifactsValid, true);
  assert.equal(denied.preSamplingVersionQualified, false);
  const before = trace.orchestrators;
  assert.throws(() => api.runCommonHostMechanisms({ ...options, bindingProfile: "speed" }), /comparison_not_qualified/);
  assert.equal(trace.orchestrators, before, "Version mismatch must stop before the sampling orchestrator");
  const failure = new Error("fixture version qualification");
  failure.canonicalStage = "comparison-qualification";
  const failurePath = api.retainCanonicalEntryFailure(failure, { outputRoot: fixture, runId: "fixture-failure" });
  const failed = JSON.parse(fs.readFileSync(failurePath, "utf8"));
  assert.deepEqual(failed.formalProcessCount, { godotjs: 0, jsbradge: 0 });
  assert.equal(failed.timingStarted, false);

  // Switch the same fixtures to public deployment. Only explicit mode selects it.
  write(hostHeader, header("13.6.233.17"));
  hostProvenance.inputs[0].sha256 = sha(fs.readFileSync(hostHeader));
  writeJson(hostProvenancePath, hostProvenance);
  for (const item of [...Object.values(artifacts).flat(), alternate]) {
    item.build.lifetimeBackend = "public-gdextension-v1";
    writeJson(item.artifactPath + ".provenance.json", item.provenance);
  }
  const publicOptions = { ...options, bindingProfile: "speed", typedHostMode: "public-gdextension" };
  const publicAdmission = api.inspectCanonicalAdmission(publicOptions);
  assert.equal(publicAdmission.typedHostMode, "public-gdextension");
  assert.equal(publicAdmission.preSamplingVersionQualified, true);
  assert.ok(trace.childCommands.at(-2).includes("--runtime-only"));
  assert.ok(trace.childCommands.at(-1).includes("--check"), "Actual common host freshness remains mandatory");
  assert.throws(() => api.inspectCanonicalAdmission({ ...options, bindingProfile: "speed" }), /Expected values/);
  assert.throws(() => api.inspectCanonicalAdmission({ ...publicOptions, typedHostMode: "disabled" }), /Unknown canonical/);
  assert.throws(() => api.inspectCanonicalAdmission({ ...publicOptions, directEngineCalls: true }), /cannot claim direct engine/);
  assert.throws(() => api.captureRuntime(artifacts.speed[1].artifactPath, hostProvenance, "speed", false, "public-gdextension"), /Expected values/);
  assert.throws(() => api.runCommonHostMechanisms(publicOptions), /fixture-stop-before-real-sampling/);
  assert.equal(trace.jsbradgeOptions.typedHostMode, "public-gdextension");
  assert.equal(trace.jsbradgeOptions.env.JSBRADGE_ENGINE_TYPED_HOST_MODE, "public-gdextension");
  observed.jsbradge = "v8 12.4.254.21";
  assert.throws(() => api.runCommonHostMechanisms(publicOptions), /actual V8 version differs/);
  observed.jsbradge = "v8 13.6.233.17";
  const originalHostHash = hostProvenance.artifactSha256;
  hostProvenance.artifactSha256 = "f".repeat(64);
  writeJson(hostProvenancePath, hostProvenance);
  assert.throws(() => api.inspectCanonicalAdmission(publicOptions), /Expected values/);
  hostProvenance.artifactSha256 = originalHostHash;
  writeJson(hostProvenancePath, hostProvenance);

  // Real staging implementation, fake sealed DLL; no Godot is launched.
  const verified = { sha256: alternate.provenance.artifactSha256,
    provenanceValidation: { artifactSha256: alternate.provenance.artifactSha256, build: alternate.build } };
  const projectDir = path.join(fixture, "actual-staging");
  coreRunner.copyRequiredProjectFiles(projectDir, {
    runtimeArtifactPath: alternate.artifactPath, runtimeArtifactValidation: "provenance-snapshot",
    runtimeArtifactEvidence: verified, expectedTestProbes: false, bindingProfile: "speed",
    expectedRuntimeArtifactSha256: alternate.provenance.artifactSha256,
  });
  assert.match(coreRunner.createJsBradgeBenchmarkProject.toString(), /copyRequiredProjectFiles\([\s\S]*?bindingProfile: options\.bindingProfile/);
  const staged = path.join(projectDir, "addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll");
  assert.equal(sha(fs.readFileSync(staged)), alternate.provenance.artifactSha256);
  assert.throws(() => coreRunner.copyRequiredProjectFiles(path.join(fixture, "mismatched-admitted-sha"), {
    runtimeArtifactPath: alternate.artifactPath, runtimeArtifactValidation: "provenance-snapshot",
    runtimeArtifactEvidence: verified, expectedTestProbes: false, bindingProfile: "speed",
    expectedRuntimeArtifactSha256: "f".repeat(64),
  }), /changed from the artifact admitted/);
  assert.throws(() => coreRunner.assertBenchmarkRuntimeArtifactReady({
    artifactPath: alternate.artifactPath, validation: "provenance-snapshot",
    verifiedEvidence: verified, bindingProfile: "compact", expectedTestProbes: false,
  }), /build evidence mismatch/);
  const legacy = structuredClone(verified);
  delete legacy.provenanceValidation.build.bindingProfile;
  assert.equal(coreRunner.assertBenchmarkRuntimeArtifactReady({
    artifactPath: alternate.artifactPath, validation: "provenance-snapshot",
    verifiedEvidence: legacy, expectedTestProbes: false,
  }).provenanceValid, true);
  assert.throws(() => coreRunner.assertBenchmarkRuntimeArtifactReady({
    artifactPath: alternate.artifactPath, validation: "provenance-snapshot",
    verifiedEvidence: legacy, expectedTestProbes: false, bindingProfile: "speed",
  }), /Unlabelled historical/);
  console.log(JSON.stringify({ ok: true, evidence: "synthetic-wiring-and-file-staging",
    realBenchmarkProcesses: 0, rawTimingSamples: 0,
    checked: ["profile-forwarding", "actual-staged-sha", "probe-rejection", "mixed-profile-rejection",
      "header-sha-rejection", "version-mismatch-before-orchestrator", "startup-failure-before-orchestrator",
      "actual-runtime-tag-rejection", "legacy-unlabelled-preserved"] }));
} finally {
  assert.ok(fixture.startsWith(path.join(root, ".generated-checks") + path.sep));
  fs.rmSync(fixture, { recursive: true, force: true });
}
