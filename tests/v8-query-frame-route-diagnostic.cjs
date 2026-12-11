"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { windowsV8RuntimeArtifactDefinition, windowsV8RuntimeBuildInputPaths, assertNativeRuntimeArtifactProvenance } =
  require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const base = path.join(root, ".generated-checks/v8-frame-dispatch");
const metadata = require("../.generated/godot-typed-bindings/godot-typed-abi.manifest.json");
const methodId = metadata.classes.Node.methods.get_process_priority.methodId;
const host = inspectCurrentValidationHost().commonHost;
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function run(profile, output) {
  const project = path.join(base, "projects", profile + "-probes/project");
  const dll = windowsV8RuntimeArtifactDefinition(root, {bindingProfile:profile, testProbes:true});
  const source = assertNativeRuntimeArtifactProvenance({root, ...dll, expectedBuild:dll.build,
    buildInputPaths:windowsV8RuntimeBuildInputPaths(root, dll.build)});
  assert.equal(hash(path.join(project, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll")), source.artifactSha256);
  const scene = fs.readFileSync(path.join(project, "main.tscn"), "utf8");
  assert.ok(scene.includes('path="res://driver.gd"'));
  fs.copyFileSync(path.join(__dirname, "fixtures/v8-query-benchmark/route-counts.gd"), path.join(project, "route-counts.gd"));
  fs.writeFileSync(path.join(project, "route-counts.tscn"), scene.replace('path="res://driver.gd"', 'path="res://route-counts.gd"'));
  const records = {};
  for (const layer of ["native", "query"]) {
    for (const enabled of [0, 1]) {
      const id = profile + "-" + layer + "-" + enabled;
      const resultFile = path.join(output, id + ".json"), traceFile = path.join(output, id + "-trace.json");
      const processResult = spawnSync(host.realPath, ["--headless", "--path", project, "res://route-counts.tscn"], {
        cwd:project, windowsHide:true, encoding:"utf8", timeout:300000,
        env:{...process.env, GODOTTSX_V8_FAST_API:String(enabled), V8_QUERY_FRAME_ONLY:"1",
          V8_FRAME_LAYER:layer, V8_FRAME_NODES:"1000", V8_FRAME_PILOT:"0", V8_QUERY_RESULT:resultFile,
          GODOTTSX_TEST_QUERY_COUNTS:"0", P7_QUERY_METHOD_ID:String(methodId), P7_QUERY_TRACE:traceFile},
      });
      const log = (processResult.stdout || "") + (processResult.stderr || "");
      fs.writeFileSync(path.join(output, id + ".log"), log);
      assert.ifError(processResult.error);
      assert.equal(processResult.status, 0, log);
      assert.doesNotMatch(log, /SCRIPT ERROR:|^ERROR:/m);
      const result = read(resultFile), trace = read(traceFile);
      assert.equal(result.nodes, 1000, id);
      assert.equal(result.frames, 240, id);
      assert.deepEqual(trace[0], trace[1], "reading the health snapshot affected a measured counter");
      for (const point of trace) {
        const calls = point.query[0] + point.query[1] - trace[0].query[0] - trace[0].query[1];
        assert.equal(calls, layer === "query" ? point.frame * 1000 : 0, id);
      }
      records[layer + enabled] = {pid:processResult.pid, trace};
      console.log(id, JSON.stringify(trace.at(-1)));
    }
  }
  return {profile, hostSha256:host.sha256, runtimeSha256:source.artifactSha256, records};
}

function summarize({ profile, records }) {
  return records.query1.trace.slice(2).map((point, index) => {
    const delta = (key, field) => records[key].trace[index + 2][field] - records[key].trace[0][field];
    const perQuery = field => delta("query1", field) - delta("native1", field)
      - delta("query0", field) + delta("native0", field);
    const ordinary = point.query[1] - records.query1.trace[0].query[1];
    const fast = point.query[0] - records.query1.trace[0].query[0];
    // Here each receiver differs from the preceding call. The locator mismatch
    // precedes record validation. Only the cold CFunction inspects the live
    // receiver a second time, before invoking the regular method callback.
    assert.equal(fast, 0, "Route attribution requires a rotating workload with no fast hits");
    const cold = perQuery("recordContexts");
    assert.equal(cold, perQuery("receiverResolves"));
    assert.equal(cold, perQuery("callbackContexts"));
    assert.ok(cold >= 0 && cold <= ordinary);
    return { profile, frame: point.frame, calls: ordinary, plainCallback: ordinary - cold, coldCFunction: cold, fast };
  });
}

const previous = process.argv[2] === "--read";
const output = previous ? path.resolve(process.argv[3]) : fs.mkdtempSync(path.join(base, "route-counts-"));
const file = path.join(output, "records.json");
console.log("Query route records: " + output);
const results = previous ? read(file) : ["compact", "speed"].map(profile => run(profile, output));
if (!previous) fs.writeFileSync(file, JSON.stringify(results, null, 2) + "\n");
for (const result of results) console.table(summarize(result));
