"use strict";

// Recheck the already executed process after replacing its obsolete source
// identity gate. Do not launch another Runtime or rewrite the failed receipt.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const base = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-01");
const host = require("../../tests/helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
assert.equal(host.validationHostKind, "official-gdextension");
const latest = JSON.parse(fs.readFileSync(path.join(root, ".generated-checks/v8-binding-plan/speed/test-probes.json"), "utf8"));
const source = path.join(root, latest.runRoot, "evidence.json");
assert.ok(source.startsWith(path.join(root, ".generated-checks/v8-fast-api-dispatch-runs") + path.sep));
const bytes = fs.readFileSync(source), evidence = JSON.parse(bytes);
assert.equal(evidence.runtimeSha256, "be2cb1b2fdf4c2950bb37e5494db655a5f9b3cd4a4802f754b2657e98e4f7388");
assert.equal(evidence.hostSha256, host.commonHost.sha256);
assert.equal(evidence.exitStatus, 0); assert.equal(evidence.spawnError, null);
assert.equal(evidence.report.ok, true);
const output = fs.readFileSync(path.join(path.dirname(source), "output.log"), "utf8");
assert.doesNotMatch(output, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u);
const proof = require("../../tests/helpers/v8-owned-value-binding-plan-report.cjs")
  .assertOwnedValueBindingPlanReport(evidence.report, "test-probes", "speed", false);
const receipt = {passed: true, source: path.relative(root, source),
  sourceSha256: crypto.createHash("sha256").update(bytes).digest("hex"),
  rawReportModified: false, proof, originalProcessNotRepeated: true,
  priorFailurePreserved: "correctness/06.json", formalBenchmark: false};
fs.writeFileSync(path.join(base, "correctness/06-offline-check.json"), JSON.stringify(receipt, null, 2) + "\n", {flag: "wx"});
console.log(JSON.stringify(receipt));
