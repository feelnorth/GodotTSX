"use strict";

const assert = require("node:assert/strict");
const { inspectCurrentValidationHost } = require("./v8-validation-host.cjs");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const writeCurrentV8Sdk = require("./v8-current-sdk.cjs");
const { ALLOWED_SAMPLE_SCENARIOS } = require("../../tools/windows-v8-benchmark-core/scenario-contract.cjs");
const { copyRequiredProjectFiles, nonTimingScenarioEntrySource } = require("../../tools/windows-v8-benchmark-core/godottsx-runner.cjs");
const { windowsV8RuntimeArtifactDefinition } = require("../../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const root = path.resolve(__dirname, "../..");
const variants = ["release", "test-probes"];

function requireFile(file) {
  assert.ok(fs.existsSync(file) && fs.statSync(file).isFile(), "缺少非计时回归所需文件：" + file);
}

function stageBundle(project, bindingProfile = "speed") {
  const bundle = path.join(project, "bundle");
  const modules = fs.readdirSync(path.join(root, "dist/js-core"), { recursive: true })
    .filter(file => file.endsWith(".js")).map(file => "godottsx/" + file.split(path.sep).join("/"));
  writeCurrentV8Sdk(root, bundle, modules, bindingProfile);
  fs.writeFileSync(path.join(bundle, "godottsx/godot.js"), 'module.exports = require("./index.js");\n');
  fs.mkdirSync(path.join(bundle, "node_modules/godottsx"), { recursive: true });
  fs.writeFileSync(path.join(bundle, "node_modules/godottsx/godot.js"), 'module.exports = require("../../godottsx/godot.js");\n');
  fs.writeFileSync(path.join(bundle, "entry.js"), nonTimingScenarioEntrySource());
  fs.writeFileSync(path.join(bundle, "godottsx.bundle.json"), JSON.stringify({
    name: "public-nontiming", entry: "entry.js", runtimeContract: "godottsx-jsenv-v1", supportedBackends: ["v8"],
    healthCheckFunction: "__godottsxRoutesReady",
    modules: [...modules, "entry.js", "godottsx/godot.js", "node_modules/godottsx/godot.js"].sort(),
  }));
}

function verifyResults(report, variant, rounds, measureQueries, bindingProfile) {
  assert.equal(report.rounds.length, rounds);
  for (const [round, results] of report.rounds.entries()) {
    assert.deepEqual(results.map(row => row.name), ALLOWED_SAMPLE_SCENARIOS);
    for (const row of results) {
      assert.ok(Number.isSafeInteger(row.iterations) && row.iterations > 0, row.name);
      assert.ok(Number.isSafeInteger(row.observableResult), row.name);
    }
    if (measureQueries) {
      for (const row of results) {
        assert.ok(row.queryCounts && typeof row.queryCounts === "object", row.name);
        for (const counts of Object.values(row.queryCounts)) {
          assert.ok(counts.length === 3 && counts.every(n => Number.isSafeInteger(n) && n >= 0), row.name);
        }
      }
    }
    const business = rows => rows.map(({queryCounts, ...output}) => output);
    if (round > 0) assert.deepEqual(business(results), business(report.rounds[0]), variant + " 逐轮业务输出");
  }
  assert.equal(report.teardown.completed, true, variant + " must finish receiver pin release and arena teardown");
  assert.equal(report.teardown.sessionStarted, false, variant + " must close the arena session");
  const counters = ["activeRecordCount", "callbackSlotActiveCount", "pendingGcReleaseCount",
    "pendingNativeDestroyCount", "pendingRefTransitionCount", "signalConnectionReleasePendingCount",
    "engineObjectHostLiveBindingCount", "variantRecords", "variantQueue"];
  const probes = variant === "test-probes";
  for (const [key, published] of [
    ["exportedInstanceCacheCount", probes],
    ["receiverTurnPinCount", probes && bindingProfile === "speed"],
  ]) {
    if (published) counters.push(key);
    else assert.equal(Object.hasOwn(report.teardown, key), false, bindingProfile + " " + variant + ": " + key);
  }
  for (const key of counters) assert.equal(report.teardown[key], 0, variant + " teardown: " + key);
}

function runNonTimingSuite(rounds, args, {bindingProfile = "speed", measureQueries = false} = {}) {
  const strong = args.includes("--strong");
  const requested = args.filter(arg => arg !== "--strong");
  assert.ok(requested.length <= 1 && requested.every(mode => variants.includes(mode)), "参数为 release 或 test-probes");
  assert.ok(!strong || rounds === 1, "--strong 只用于单轮诊断");
  const modes = requested.length ? requested : variants;
  assert.ok(["compact", "speed"].includes(bindingProfile));
  if (measureQueries) assert.deepEqual(modes, ["test-probes"]);
  const override = process.env.GODOTTSX_PUBLIC_NONTIMING_RUNTIME_PATH;
  assert.ok(!override || modes.length === 1, "指定 DLL 路径时须选择对应变体");
  const admission = inspectCurrentValidationHost();
  const {realPath: host, sha256: hostSha256} = admission.commonHost;
  const inputs = modes.map(variant => {
    const { artifactPath } = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes: variant === "test-probes" });
    const dll = path.resolve(override || artifactPath);
    requireFile(dll);
    requireFile(dll + ".provenance.json");
    return { variant, dll };
  });
  const checks = path.join(root, ".generated-checks/windows-v8-public-gdextension-full-nontiming");
  fs.mkdirSync(checks, { recursive: true });
  const out = fs.mkdtempSync(path.join(checks, "routes-"));
  console.log("Non-timing output:", out);
  let reference;
  const summary = { hostSha256, rounds, scenarios: ALLOWED_SAMPLE_SCENARIOS.length, artifacts: {} };
  for (const { variant, dll } of inputs) {
    const project = path.join(out, variant);
    const evidence = copyRequiredProjectFiles(project, { bindingProfile, typedHostMode: "public-gdextension",
      expectedTestProbes: variant === "test-probes", runtimeArtifactPath: dll });
    fs.writeFileSync(path.join(project, "project.godot"), 'config_version=5\n[application]\nconfig/name="public-nontiming"\n');
    fs.copyFileSync(path.join(root, "tests/fixtures/v8-public-nontiming.gd"), path.join(project, "routes.gd"));
    stageBundle(project, bindingProfile);
    const log = path.join(project, "godot.log");
    const fd = fs.openSync(log, "w");
    let run;
    try {
      run = spawnSync(host, ["--headless", "--path", project, "--script", "res://routes.gd"], {
        cwd: project, stdio: ["ignore", fd, fd], windowsHide: true, timeout: 1200000,
        env: { ...process.env, GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
          GODOTTSX_TEST_QUERY_COUNTS: measureQueries ? "1" : "0",
          GODOTTSX_TEST_ROUTE_ROUNDS: String(rounds), GODOTTSX_V8_STRONG_NON_REF_WRAPPERS: strong ? "1" : "0" },
      });
    } finally { fs.closeSync(fd); }
    if (run.error) throw run.error;
    const output = fs.readFileSync(log, "utf8");
    assert.equal(run.status, 0, log + "\n" + output.slice(-2400));
    assert.doesNotMatch(output, /^(?:SCRIPT ERROR:|ERROR:|Fatal error)/m);
    const report = JSON.parse(fs.readFileSync(path.join(project, "route-results.json"), "utf8"));
    verifyResults(report, variant, rounds, measureQueries, bindingProfile);
    if (reference) assert.deepEqual(report.rounds, reference, "两个变体的逐轮业务结果不同");
    reference = report.rounds;
    summary.artifacts[variant] = { sha256: evidence.source.provenance.artifactSha256, teardown: report.teardown };
    console.log("[PASS]", variant, rounds, "rounds x", summary.scenarios, "scenarios");
  }
  if (rounds === 40 && modes.includes("test-probes")) {
    const probe = spawnSync(process.execPath, [path.join(root, "tests/gdclass-node-state-regression.cjs")],
      { cwd: root, encoding: "utf8", windowsHide: true, timeout: 360000 });
    if (probe.error) throw probe.error;
    assert.equal(probe.status, 0, probe.stdout + probe.stderr);
    assert.match(probe.stdout, /OWNED=1000\/100\//);
    summary.nodeStateProbe = probe.stdout.trim();
    console.log(summary.nodeStateProbe);
  }
  summary.variantParityChecked = modes.length === 2;
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  return out;
}

module.exports = { runNonTimingSuite, stageBundle };
