"use strict";

// Seal preparation only. This script cannot start the formal controller.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const cp = require("node:child_process"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../.."), dir = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-03");
const rel = file => path.relative(root, file).replaceAll("\\", "/");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const git = (...args) => cp.execFileSync("git", args, { cwd: root, windowsHide: true, encoding: "utf8" }).trim();
const local = name => read(path.join(dir, name));
const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
const tests = new Map(local("offline-round-1/result.json").results.map(row => [row.file, row]));
for (const row of local("offline-round-2/result.json").results) tests.set(row.file, row);
const core = local("offline-round-3/result.json");
assert.equal(core.passed, true); assert.equal(core.originalAssertionsUnchanged, true);
tests.set("tests/windows-v8-benchmark-core-regression.cjs", { file: "tests/windows-v8-benchmark-core-regression.cjs",
  status: core.status, progressLoggingAdded: true, originalAssertionsUnchanged: true });
assert.equal(tests.size, 12);
assert.ok([...tests.values()].every(row => row.status === 0));
assert.equal(local("source-audit.json").passed, true);
assert.equal(local("readonly-admission-1.json").passed, true);
assert.equal(local("historical-report-replay.json").reportDeeplyIdentical, true);
const proof = local("formal-controller-source.json");
assert.equal(sha(path.join(root, proof.originalPath)), proof.originalSha256);
let reversed = fs.readFileSync(path.join(dir, "formal-once.cjs"), "utf8");
for (const change of [...proof.changes].reverse()) {
  assert.equal(reversed.split(change.to).length, 2); reversed = reversed.replace(change.to, change.from);
}
assert.equal(reversed, fs.readFileSync(path.join(root, proof.originalPath), "utf8"));
const plan = local("planned-measurement.json");
assert.equal(plan.authorized, false);
assert.equal(plan.scenarios.length, 25); assert.equal(new Set(plan.scenarios).size, 25);
assert.equal(plan.processPairs, 5); assert.equal(plan.businessProcesses, 10);
assert.equal(plan.warmupRounds, 20); assert.equal(plan.sampleRounds, 20);
for (const name of ["authorization.json", "formal-attempt.json", "formal-execution.json"])
  assert.equal(fs.existsSync(path.join(dir, name)), false, "Preparation must not authorize or run");
const paths = new Set([...tests.keys(), proof.originalPath]);
function collect(folder, predicate = () => true) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    assert.equal(entry.isSymbolicLink(), false);
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) collect(file, predicate);
    else if (predicate(file)) paths.add(rel(file));
  }
}
collect(dir);
for (const folder of ["tools/windows-v8-benchmark-core", "tools/windows-v8-canonical-commercial"])
  collect(path.join(root, folder), file => /\.(?:cjs|json|gd|ps1)$/.test(file));
for (const file of ["tools/engine-typed-host-build/validate-windows-stage.cjs",
  "tools/windows-v8-public-gdextension/prepare-measurement.cjs",
  "tools/windows-v8-public-gdextension/audit-measurement.cjs",
  "tools/windows-v8-public-gdextension/qualify-measurement.cjs",
  "tools/windows-v8-public-gdextension/seal-measurement.cjs",
  ".generated-checks/windows-v8-canonical-commercial/common-host-shared-v8.provenance.json",
  "native/godottsx_benchmark_evidence/bin/windows/release/godottsx_benchmark_evidence.dll",
  "artifacts/windows-v8-public-gdextension/20261030-02/final-seal.json",
  "artifacts/windows-v8-public-gdextension/20261030-02/acceptance-validation.json",
  "docs/project/windows-v8-runtime-status.md", "docs/SKILL.md"]) paths.add(file);
const files = [...paths].sort().map(file => ({ path: file, sha256: sha(path.join(root, file)) }));
const measurementTools = files.filter(row => row.path.startsWith("tools/"));
const preparation = { passed: true, scope: "b947 public GDExtension measurement preparation only",
  generatedAt: new Date().toISOString(), tests: [...tests.values()], priorOfflineFailuresRetained: true,
  releaseSha256: plan.expectedPermission.releaseSha256, probeSha256: plan.expectedPermission.probesSha256,
  measurementTools, files, formalRunsStarted: 0, engineProcessesStarted: 0,
  currentDllPerformanceVerified: false, currentDllLongSessionVerified: false, authorizationRequired: true };
const qualified = require("./qualify-measurement.cjs")({ root, dir, expected: plan.expectedPermission, sha, git, preparationEvidence: preparation });
write("preparation-seal.json", preparation);
write("qualification-check.json", { passed: true, protectedInputs: qualified.protectedPaths.size,
  officialCorrectnessChecks: qualified.final.qa.length, fullNonTimingLibraries: qualified.final.full.length,
  maintenanceDrain: qualified.maintenanceDrain,
  controllerReversalExact: true, engineProcessesStarted: 0, formalRunsStarted: 0, authorized: false });
console.log(JSON.stringify({ passed: true, tests: tests.size, protectedInputs: qualified.protectedPaths.size,
  engineProcessesStarted: 0, formalRunsStarted: 0, authorized: false }));
