"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { runNonTimingSuite } = require("./helpers/v8-public-nontiming.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareProject, play } = require("./basketball-area-scoring-regression.cjs");
const { runBundleOnce, syncBinariesAndEditor } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { windowsV8RuntimeArtifactDefinition, assertNativeRuntimeArtifactProvenance, windowsV8RuntimeBuildInputPaths } =
  require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const root = path.resolve(__dirname, "..");
const out = path.join(root, ".generated-checks/v8-query-workloads");
const profile = process.argv[2];
assert.ok(["compact", "speed"].includes(profile), "Usage: node tests/v8-query-workloads.cjs compact|speed [--smoke]");
const rounds = process.argv.includes("--smoke") ? 1 : 40;
const demo = path.join(root, "godot-js-bridge-demo");
const official = inspectCurrentValidationHost().commonHost;
const def = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: profile, testProbes: true });
const receipt = assertNativeRuntimeArtifactProvenance({ root, ...def, expectedBuild: def.build,
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root, def.build) });

function totals(methods) {
  const sum = { fast: 0, ordinary: 0, methodCalls: 0, properties: 0 };
  for (const triplet of Object.values(methods)) {
    assert.ok(triplet.length === 3 && triplet.every(n => Number.isSafeInteger(n) && n >= 0));
    sum.fast += triplet[0];
    sum.ordinary += triplet[1];
    sum.properties += triplet[2];
  }
  sum.methodCalls = sum.fast + sum.ordinary;
  return sum;
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "query-court-"));
  try {
    prepareProject(demo, project);
    execFileSync(process.execPath, [path.join(root, "tools/godot-native-js-resources/build-godot-native-js-resources.cjs"),
      "--out", path.join(project, "native-js/basketball")], { cwd: root, stdio: "pipe" });
    syncBinariesAndEditor(project, profile);
    const dll = path.join(project, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
    for (const suffix of ["", ".provenance.json"]) fs.copyFileSync(def.artifactPath + suffix, dll + suffix);
    execFileSync(official.realPath, ["--headless", "--editor", "--import", "--path", project],
      { cwd: project, encoding: "utf8", timeout: 180000, windowsHide: true });
    await runBundleOnce(project, { profile, sourcemap: true, silent: true });
    let reference;
    for (const enabled of ["0", "1"]) {
      process.env.GODOTTSX_V8_FAST_API = enabled;
      process.env.GODOTTSX_TEST_QUERY_COUNTS = "1";
      const suite = runNonTimingSuite(rounds, ["test-probes"], { bindingProfile: profile, measureQueries: true });
      const route = JSON.parse(fs.readFileSync(path.join(suite, "test-probes/route-results.json"), "utf8"));
      const business = route.rounds.map(rows => rows.map(({queryCounts, ...row}) => row));
      if (reference) assert.deepEqual(business, reference, "P4 method results with Fast API on/off");
      reference = business;
      const scenarios = {};
      for (const rows of route.rounds) for (const row of rows) {
        const accumulator = scenarios[row.name] ||= {};
        for (const [id, values] of Object.entries(row.queryCounts)) {
          const previous = accumulator[id] ||= [0, 0, 0];
          values.forEach((n, index) => { previous[index] += n; });
        }
      }
      const log = play(official.realPath, project, 60);
      fs.writeFileSync(path.join(out, profile + "-" + enabled + "-court.log"), log);
      assert.doesNotMatch(log, /SCRIPT ERROR|ERROR:/);
      assert.match(log, /^SETTLED=4/m);
      const scores = [...log.matchAll(/^\[TS\] basketball-ts-score-recorded (.+)$/gm)]
        .map(match => JSON.parse(match[1])).map(({ball, score}) => [ball.name, score]);
      assert.deepEqual(scores, [["basketball_ball_1", 1], ["basketball_ball_2", 2], ["basketball_ball_3", 3]]);
      const counts = /^QUERY_COUNTS=(.+)$/m.exec(log);
      assert.ok(counts);
      scenarios.basketball = JSON.parse(counts[1]);
      const summary = Object.fromEntries(Object.entries(scenarios).map(([name, entries]) => [name, totals(entries)]));
      if (enabled === "0") for (const entry of Object.values(summary)) assert.equal(entry.fast, 0);
      const result = { profile, enabled, rounds, suite, officialHostSha256: official.sha256,
        artifactSha256: receipt.artifactSha256, scores, summary, methods: scenarios };
      const destination = path.join(out, profile + "-" + enabled + "-" + rounds + ".json");
      fs.writeFileSync(destination, JSON.stringify(result, null, 2) + "\n");
      console.log(destination);
    }
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
