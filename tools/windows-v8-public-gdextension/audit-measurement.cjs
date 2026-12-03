"use strict";

// Read-only audit of already-generated evidence and pure source generators.
// This file never launches an engine, build or benchmark process.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const Module = require("node:module");
const vm = require("node:vm");
const root = path.resolve(__dirname, "../..");
const dir = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-03");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const sha = file => hash(fs.readFileSync(file));
const before = read(path.join(dir, "before.json"));
const allowedChanges = new Set([
  "tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs",
  "tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs",
  "tools/windows-v8-canonical-commercial/report-writer.cjs",
  "tools/windows-v8-benchmark-core/jsbradge-runner.cjs",
  "tools/windows-v8-benchmark-core/report-writer.cjs",
  "tools/engine-typed-host-build/validate-windows-stage.cjs",
  "tests/windows-v8-canonical-profile-admission-regression.cjs",
]);
const unchanged = [];
const changed = [];
for (const item of before.files) {
  assert.equal(sha(path.join(dir, "before-tools", item.path)), item.sha256);
  const current = sha(path.join(root, item.path));
  if (allowedChanges.has(item.path)) changed.push({ path: item.path, beforeSha256: item.sha256, sha256: current });
  else { assert.equal(current, item.sha256, item.path); unchanged.push(item); }
}

function generators(relativePath, frozen) {
  const file = path.join(root, relativePath);
  const source = fs.readFileSync(frozen ? path.join(dir, "before-tools", relativePath) : file, "utf8");
  const loaded = { exports: {} };
  const normalRequire = Module.createRequire(file);
  const safeRequire = id => {
    if (id === "node:child_process") return new Proxy({}, { get() {
      return () => { throw new Error("Pure source generation must not launch a process"); };
    } });
    return normalRequire(id);
  };
  const factory = vm.runInThisContext(Module.wrap(source.replace(/^#![^\r\n]*(?:\r?\n)/, "") +
    "\nmodule.exports.__sourceAudit = { " +
    (relativePath.includes("jsbradge-runner") ? "benchmarkEntrySource, benchmarkValidationSource" : "benchmarkEntrySource: benchmarkRunnerSource") + " };"), { filename: file });
  factory(loaded.exports, safeRequire, loaded, file, path.dirname(file));
  return loaded.exports.__sourceAudit;
}

const generated = [];
for (const engine of ["jsbradge", "godotjs"]) {
  const file = "tools/windows-v8-benchmark-core/" + engine + "-runner.cjs";
  const prior = generators(file, true);
  const current = generators(file, false);
  const a = prior.benchmarkEntrySource(), b = current.benchmarkEntrySource();
  assert.equal(b, a, engine + " business JS must remain byte-for-byte identical");
  generated.push({ engine, bytes: Buffer.byteLength(b), sha256: hash(b), businessEntryIdentical: true });
  if (engine === "jsbradge") {
    const aGuard = prior.benchmarkValidationSource(), bGuard = current.benchmarkValidationSource();
    const start = "func _validate_benchmark_registration(", end = "func _find_sample(";
    const split = source => {
      assert.equal(source.split(start).length, 2); assert.equal(source.split(end).length, 2);
      return [source.slice(0, source.indexOf(start)), source.slice(source.indexOf(end))];
    };
    assert.deepEqual(split(bGuard), split(aGuard), "All GDScript outside the pre-timing registration guard must be unchanged");
    generated.push({ engine, generatedFile: "benchmark-validation.gd", onlyPreTimingRegistrationGuardChanged: true,
      beforeSha256: hash(aGuard), sha256: hash(bGuard) });
  }
}

const products = [];
for (const [variant, expected] of [["release-v8-speed", before.releaseSha256], ["release-v8-speed-test-probes", before.probeSha256]]) {
  const relative = ".generated-checks/native-runtime-speed/windows/" + variant + "/jsbradge_runtime.dll";
  assert.equal(sha(path.join(root, relative)), expected);
  const provenance = read(path.join(root, relative + ".provenance.json"));
  assert.equal(provenance.artifactSha256, expected);
  assert.equal(provenance.build.lifetimeBackend, "public-gdextension-v1");
  // Every build/source file is checked against the qualified DLL's own manifest.
  for (const row of [...provenance.sources, ...provenance.buildInputs]) {
    assert.ok(!path.isAbsolute(row.path) && !row.path.split(/[\\/]/).includes(".."));
    assert.equal(sha(path.join(root, row.path)), row.sha256, row.path);
  }
  products.push({ path: relative, sha256: expected, provenanceSha256: sha(path.join(root, relative + ".provenance.json")),
    sourceFingerprint: provenance.sourceFingerprint, inputFingerprint: provenance.inputFingerprint,
    sourceFilesVerified: provenance.sources.length, buildInputsVerified: provenance.buildInputs.length });
}
assert.equal(products[0].sourceFingerprint, products[1].sourceFingerprint);
assert.equal(sha(path.join(root, "artifacts/windows-v8-public-gdextension/20261030-02/final-seal.json")), before.priorSealSha256);
const report = { passed: true, scope: "offline measurement wiring/source audit", generated, unchanged, changed, products,
  engineProcessesStarted: 0, formalSamples: 0, performanceConclusionAvailable: false };
fs.writeFileSync(path.join(dir, "source-audit.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ passed: true, generated, unchangedFiles: unchanged.length,
  nativeSourcesVerified: products.map(p => p.sourceFilesVerified), engineProcessesStarted: 0 }));
