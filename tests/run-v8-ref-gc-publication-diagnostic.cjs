#!/usr/bin/env node
"use strict";

// Approved, isolated, non-performance Ref/GC diagnostic. No builds or retries.
// --candidate seals a freshly rebuilt artifact; the default retains the original
// diagnostic's exact DLL constraints. Pressure and fixture semantics are fixed.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {spawnSync} = require("node:child_process");
const {sdkModules, entrySource, fixtureSource} = require("./helpers/v8-ref-gc-publication-fixture.cjs");
const workerFixture = require("./helpers/v8-ref-gc-worker-fixture.cjs");
const {
  assertNativeRuntimeArtifactFresh, windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const json = file => JSON.parse(fs.readFileSync(file, "utf8"));
const rel = file => path.relative(root, file).replaceAll("\\", "/");
const sealStem = path.join(root, ".generated-checks/windows-v8-call-storage-validation/windows-v8-canonical-mechanisms-20260910T035530Z-17676");
const formalDirectory = path.join(root, ".generated-checks/windows-v8-canonical-commercial/mechanism-runs");
const admission = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
const host = admission.commonHost.realPath;
const sdkRoot = path.join(root, "godot-js-bridge-demo/native-js/runtime-probe");
const helper = path.join(__dirname, "helpers/run-bounded-godot-diagnostic.ps1");
const expected = {
  release: "e2a565b3f8594275c74142342ebc694328eb8c66aa908d3bd704974a5dc01bb5",
  "test-probes": "1aba8cb21029fbf08bae0346815fef5c8ea687d6378b5a91a05dec40caa9b507",
};

function git(args, cwd = root) {
  const result = spawnSync("git", args, {cwd, encoding: "utf8", windowsHide: true});
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function boundaries(candidate, bindingProfile) {
  const paths = new Set([
    rel(admission.provenancePath),
    rel(host), ...sdkModules.map(p => rel(path.join(sdkRoot, p))),
    rel(__filename), rel(helper), "tests/helpers/v8-ref-gc-publication-fixture.cjs",
    "tests/helpers/v8-ref-gc-worker-fixture.cjs",
  ]);
  if (candidate) {
    for (const testProbes of [false, true]) {
      const {artifactPath} = windowsV8RuntimeArtifactDefinition(root, {bindingProfile, testProbes});
      paths.add(rel(artifactPath));
      paths.add(rel(artifactPath + ".provenance.json"));
    }
  } else {
    for (const file of [sealStem + "-boundary.json", sealStem + "-source-seal.json"]) {
      for (const source of Object.keys(json(file).entries)) paths.add(source);
    }
  }
  const entries = Object.fromEntries([...paths].sort().map(p => [p, hash(path.join(root, p))]));
  const snapshot = {entries, formalRuns: fs.existsSync(formalDirectory) ? fs.readdirSync(formalDirectory).sort() : [],
    branch: git(["branch", "--show-current"]), head: git(["rev-parse", "HEAD"]),
    main: git(["rev-parse", "main"])};
  if (candidate) return snapshot;
  return {...snapshot,
    godotJsHead: git(["rev-parse", "HEAD"], path.join(root, ".tools/godotjs-source")),
    godotJsStatus: git(["status", "--porcelain"], path.join(root, ".tools/godotjs-source")),
    moduleJunction: fs.realpathSync.native(path.join(root, ".tools/godot-4.6.2-src/modules/GodotJS"))};
}
function write(file, contents) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, contents, {flag: "wx"});
}
function writeJson(file, value) { write(file, JSON.stringify(value, null, 2) + "\n"); }
function prepareProject(caseRoot, runtimeDll, keepJsReference, producer) {
  const project = path.join(caseRoot, "project");
  write(path.join(project, "project.godot"), 'config_version=5\n[application]\nconfig/name="GodotTSX Ref GC Diagnostic"\nconfig/features=PackedStringArray("4.6")\n');
  write(path.join(project, ".godot/extension_list.cfg"), "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n");
  write(path.join(project, "addons/godottsx_runtime/godottsx_runtime.gdextension"),
    '[configuration]\nentry_symbol="godottsx_runtime_library_init"\ncompatibility_minimum="4.4"\n[libraries]\nwindows.debug.x86_64="res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\nwindows.release.x86_64="res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\n');
  const stagedDll = path.join(project, "addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll");
  fs.mkdirSync(path.dirname(stagedDll), {recursive: true});
  fs.copyFileSync(runtimeDll, stagedDll, fs.constants.COPYFILE_EXCL);
  assert.equal(hash(stagedDll), hash(runtimeDll));
  write(path.join(project, "tests/ref_gc.gd"), producer === "worker" ? workerFixture.fixtureSource() : fixtureSource());
  write(path.join(project, "bundle/entry.js"), producer === "worker" ? workerFixture.entrySource(keepJsReference) : entrySource(keepJsReference));
  for (const modulePath of sdkModules) {
    const destination = path.join(project, "bundle", modulePath);
    fs.mkdirSync(path.dirname(destination), {recursive: true});
    fs.copyFileSync(path.join(sdkRoot, modulePath), destination, fs.constants.COPYFILE_EXCL);
    assert.equal(hash(destination), hash(path.join(sdkRoot, modulePath)));
  }
  writeJson(path.join(project, "bundle/godottsx.bundle.json"), {
    name: "ref-gc-publication", entry: "entry.js", healthCheckFunction: "__refGcDiagnosticHealth",
    modules: ["entry.js", ...sdkModules], runtimeContract: "godottsx-jsenv-v1", supportedBackends: ["v8"],
  });
  return {project, stagedDll};
}
function lineJson(output, prefix) {
  const line = output.split(/\r?\n/).find(value => value.startsWith(prefix));
  if (!line) return null;
  try { return JSON.parse(line.slice(prefix.length)); } catch { return null; }
}
function classify(watchdog, output, report, runtime) {
  if (!watchdog || watchdog.reason !== "normal-exit" || !watchdog.processExited) {
    return "inconclusive-resource-or-controller";
  }
  if (/Handle not reset in first callback|first pass callback.*Reset|Check failed:.*NEAR_DEATH/i.test(output)) {
    return "weak-callback-contract-fatal";
  }
  if (/out of memory|heap limit|allocation failed.*heap/i.test(output)) return "inconclusive-oom";
  if (!report) return "inconclusive-abnormal-exit";
  if (watchdog.exitCode !== 0 || !report.ok || /SCRIPT ERROR:|^ERROR:/m.test(output)) return "semantic-or-startup-failure";
  const before = report.before.gc;
  const after = report.after.gc;
  if (runtime === "test-probes" && after.available && before.available &&
      after.markSweepCompactCount > before.markSweepCompactCount) return "retention-and-reclamation-observed-with-major-gc";
  return "checks-passed-gc-window-not-independently-counted";
}

function main() {
  assert.equal(process.platform, "win32");
  const arguments_ = process.argv.slice(2);
  assert.ok(arguments_.every(value => ["--reclamation-controls-only", "--candidate"].includes(value) ||
    /^--binding-profile=(compact|speed)$/.test(value) || /^--producer=(owner|worker)$/.test(value)), "No pressure/retry options are accepted.");
  assert.equal(new Set(arguments_.map(value => value.split("=")[0])).size, arguments_.length,
    "Options cannot be repeated.");
  const controlsOnly = arguments_.includes("--reclamation-controls-only");
  const candidate = arguments_.includes("--candidate");
  const bindingProfile = arguments_.find(value => value.startsWith("--binding-profile="))?.split("=")[1] || "speed";
  const producer = arguments_.find(value => value.startsWith("--producer="))?.split("=")[1] || "owner";
  assert.ok(candidate || producer === "owner", "Worker characterization must seal a candidate artifact.");
  assert.ok(candidate || bindingProfile === "speed", "Historical diagnosis is speed-only.");
  new vm.Script(entrySource(true));
  new vm.Script(entrySource(false));
  if (producer === "worker") for (const retained of [false, true]) new vm.Script(workerFixture.entrySource(retained));
  // 核对本次官方编辑器及下面独立选择的运行时产物。
  assert.equal(hash(host), admission.commonHost.sha256);
  const runRoot = path.join(root, ".generated-checks/v8-ref-gc-publication-runs", Date.now() + "-" + process.pid);
  const before = boundaries(candidate, bindingProfile);
  if (!candidate) {
    assert.equal(before.branch, "codex/full-commercial-framework");
    assert.equal(before.head, "040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34");
    assert.equal(before.main, "c17d284652206d48a49c8a8095776f5898c6d383");
    assert.equal(before.godotJsStatus, "");
  }
  writeJson(path.join(runRoot, "boundary-before.json"), before);
  console.log("Ref/GC diagnostic evidence: " + runRoot);
  const artifacts = {};
  for (const runtime of ["test-probes", "release"]) {
    const definition = windowsV8RuntimeArtifactDefinition(root, {testProbes: runtime === "test-probes", bindingProfile});
    const artifactSha256 = hash(definition.artifactPath);
    if (!candidate) assert.equal(artifactSha256, expected[runtime]);
    const fresh = assertNativeRuntimeArtifactFresh({root, artifactPath: definition.artifactPath,
      artifactLabel: definition.artifactLabel, requireProvenance: true, expectedBuild: definition.build,
      buildInputPaths: windowsV8RuntimeBuildInputPaths(root)});
    assert.ok(fresh.fresh && fresh.provenanceValid);
    artifacts[runtime] = {definition, sha256: artifactSha256,
      provenanceSha256: hash(definition.artifactPath + ".provenance.json")};
  }
  const results = [];
  try {
    for (const runtime of ["test-probes", "release"]) {
      for (const keepJsReference of (controlsOnly ? [true] : [true, false])) {
        const caseName = runtime + "-" + (keepJsReference ? "js-retained" : "engine-ref-only");
        const caseRoot = path.join(runRoot, caseName);
        const {project, stagedDll} = prepareProject(caseRoot, artifacts[runtime].definition.artifactPath, keepJsReference, producer);
        assert.equal(hash(stagedDll), artifacts[runtime].sha256, "Artifact changed after admission.");
        const env = {...process.env};
        for (const key of Object.keys(env)) {
          if (["APPDATA", "LOCALAPPDATA", "GODOTTSX_V8_MAX_OLD_SPACE_MB", "GODOTTSX_NATIVE_TRACE",
            "GODOTTSX_ENGINE_TYPED_HOST_MODE", "GODOTTSX_EXPECTED_RUNTIME_ENGINE"].includes(key.toUpperCase())) delete env[key];
        }
        Object.assign(env, {APPDATA: path.join(caseRoot, "userdata/roaming"),
          LOCALAPPDATA: path.join(caseRoot, "userdata/local"),
          GODOTTSX_V8_MAX_OLD_SPACE_MB: "256", GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
          GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8"});
        fs.mkdirSync(env.APPDATA, {recursive: true});
        fs.mkdirSync(env.LOCALAPPDATA, {recursive: true});
        const invocation = {caseName, runtime, keepJsReference, host: rel(host), hostSha256: hash(host),
          runtimeSha256: hash(stagedDll), sourceRuntime: rel(artifacts[runtime].definition.artifactPath),
          provenanceSha256: artifacts[runtime].provenanceSha256,
          entrySha256: hash(path.join(project, "bundle/entry.js")),
          fixtureSha256: hash(path.join(project, "tests/ref_gc.gd")),
          environment: {APPDATA: env.APPDATA, LOCALAPPDATA: env.LOCALAPPDATA,
            GODOTTSX_V8_MAX_OLD_SPACE_MB: "256", GODOTTSX_ENGINE_TYPED_HOST_MODE: env.GODOTTSX_ENGINE_TYPED_HOST_MODE},
          controlsOnly, candidate, bindingProfile, producer, formalBenchmark: false, timingClaim: null, rawSampleCount: 0};
        writeJson(path.join(caseRoot, "invocation.json"), invocation);
        console.log("Starting bounded diagnostic: " + caseName);
        const controller = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", helper,
          "-GodotExecutable", host, "-ProjectDirectory", project, "-OutputDirectory", caseRoot],
          {cwd: root, env, encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024});
        write(path.join(caseRoot, "controller.stdout.log"), controller.stdout || "");
        write(path.join(caseRoot, "controller.stderr.log"), controller.stderr || "");
        const watchdog = lineJson(controller.stdout || "", "");
        const output = ["stdout.log", "stderr.log"].map(p => {
          const file = path.join(caseRoot, p);
          return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
        }).join("\n");
        const report = lineJson(output, "ref_gc_report:");
        const workerAcquisition = producer === "worker" ? lineJson(output, "ref_gc_worker_acquired:") : null;
        const result = {...invocation, watchdog, report,
          controllerExitCode: controller.status, controllerError: controller.error?.message || null,
          classification: producer === "worker" && (!workerAcquisition?.held ||
            workerAcquisition.workerThread === workerAcquisition.ownerThread)
            ? "inconclusive-worker-handoff-not-observed" : classify(watchdog, output, report, runtime),
          exerciseStarted: output.includes("ref_gc_exercise_begin"),
          before: lineJson(output, "ref_gc_before:"),
          workerAcquisition,
          exerciseEnd: lineJson(output, "ref_gc_exercise_end:"),
          logs: Object.fromEntries(["stdout.log", "stderr.log", "controller.stdout.log", "controller.stderr.log"].map(p =>
            [p, fs.existsSync(path.join(caseRoot, p)) ? hash(path.join(caseRoot, p)) : null]))};
        writeJson(path.join(caseRoot, "evidence.json"), result);
        results.push({caseName, classification: result.classification, watchdog,
          evidence: rel(path.join(caseRoot, "evidence.json")), evidenceSha256: hash(path.join(caseRoot, "evidence.json"))});
        console.log(JSON.stringify(results.at(-1)));
        if (!watchdog?.processExited || !result.exerciseStarted) break;
      }
      if (results.at(-1)?.classification === "inconclusive-resource-or-controller") break;
    }
  } finally {
    const after = boundaries(candidate, bindingProfile);
    const changed = Object.keys(before.entries).filter(p => before.entries[p] !== after.entries[p]);
    writeJson(path.join(runRoot, "boundary-after.json"), {...after, changed});
    const summary = {schema: "godottsx-v8-ref-gc-publication-diagnostic-v1", generatedAt: new Date().toISOString(),
      formalBenchmark: false, rawSampleCount: 0, timingClaim: null, runtimeModified: false,
      note: "Existing probes internally collect pause telemetry; this diagnostic exports counts only. GC counts span one host-to-JS call including its return safepoint, not an in-JS phase marker.",
      controlsOnly, candidate, bindingProfile, producer, results, boundaryEntryCount: Object.keys(before.entries).length, changed,
      boundaryUnchanged: JSON.stringify(before) === JSON.stringify(after),
      boundaryBeforeSha256: hash(path.join(runRoot, "boundary-before.json")),
      boundaryAfterSha256: hash(path.join(runRoot, "boundary-after.json"))};
    writeJson(path.join(runRoot, "summary.json"), summary);
    console.log("Summary: " + path.join(runRoot, "summary.json"));
    assert.deepEqual(after, before, "A protected input changed during the isolated diagnostic.");
    if (results.length !== (controlsOnly ? 2 : 4) || results.some(r => !r.classification.startsWith("retention-and-") &&
        !r.classification.startsWith("checks-passed-"))) process.exitCode = 1;
  }
}

main();
