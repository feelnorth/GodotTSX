#!/usr/bin/env node
"use strict";

// Fixed ABBA whole-pipeline diagnostic, never canonical or per-API tuning.
// The order and count are fixed before execution; keep every failed run.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
assert.equal(process.platform, "win32");
assert.equal(process.argv.length, 2, "no sample selection or repeat flags");
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const host = ".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe";
const order = [false, true, true, false];
const evidenceRoot = path.join(root, ".generated-checks/v8-value-lifetime-ab", `${Date.now()}-${process.pid}`);
const canonicalRoot = path.join(root, ".generated-checks/windows-v8-canonical-commercial");
function canonicalManifest(dir = canonicalRoot) {
  const items = [];
  if (!fs.existsSync(dir)) return items;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) items.push(...canonicalManifest(full));
    else if (entry.isFile() && entry.name.endsWith(".json")) items.push([path.relative(canonicalRoot, full).replaceAll("\\", "/"), sha(full)]);
  }
  return items;
}
const report = { schema: "godottsx-value-lifetime-ab-v1", canonicalEvidence: false,
  claim: "fixed ABBA single-process whole-pipeline diagnostic; no GodotJS parity or component ns claim",
  order: order.map(flag => flag ? "value-fast" : "speed"), iterations: 600,
  hostSha256: sha(path.join(root, host)), runnerSha256: sha(__filename),
  canonicalBefore: canonicalManifest(), samples: [], complete: false };
fs.mkdirSync(evidenceRoot, { recursive: true });
function save() { fs.writeFileSync(path.join(evidenceRoot, "report.json"), JSON.stringify(report, null, 2) + "\n"); }
save();
try {
  for (const valueFast of order) {
    const runtime = `.generated-checks/native-runtime-speed/windows/release-v8-speed${valueFast ? "-value-fast" : ""}/godottsx_runtime.dll`;
    const run = spawnSync(process.execPath, ["tests/run-windows-v8-native-cost-profile.cjs", "--case=pipeline", "--no-etw"], {
      cwd: root, windowsHide: true, encoding: "utf8", timeout: 240000,
      env: { ...process.env, GODOTTSX_NATIVE_COST_RUNTIME: runtime,
        GODOTTSX_NATIVE_COST_HOST: host, GODOTTSX_NATIVE_COST_BINDING_PROFILE: "speed",
        GODOTTSX_NATIVE_COST_VALUE_FAST: valueFast ? "1" : "0",
        GODOTTSX_NATIVE_COST_TEST_PROBES: "0", GODOTTSX_NATIVE_COST_DIRECT_ENGINE_CALLS: "0",
        GODOTTSX_NATIVE_COST_TIMING: "1", GODOTTSX_NATIVE_COST_TIMED_ITERATIONS: "600",
        GODOTTSX_NATIVE_COST_PIPELINE_PHASE: "full", GODOTTSX_NATIVE_COST_PIPELINE_DISPOSE: "1" },
    });
    const output = (run.stdout || "") + (run.stderr || "");
    fs.writeFileSync(path.join(evidenceRoot, `process-${report.samples.length + 1}.log`), output);
    const sample = { profile: valueFast ? "value-fast" : "speed", status: run.status, error: run.error?.message,
      evidenceDirectory: output.match(/pipeline 完成；证据 ([^\r\n]+)/)?.[1] || null };
    report.samples.push(sample); save();
    assert.equal(run.status, 0, output);
    assert.ok(sample.evidenceDirectory);
    const file = path.join(sample.evidenceDirectory, "evidence.json");
    const evidence = JSON.parse(fs.readFileSync(file, "utf8"));
    Object.assign(sample, { evidenceSha256: sha(file), runtimeSha256: evidence.runtimeSha256,
      workloadSha256: evidence.workloadSha256, bundleModuleSha256: evidence.bundleModuleSha256,
      hostSha256: evidence.hostSha256, sourceFingerprint: evidence.sourceFingerprint,
      measuredElapsedUsec: evidence.measuredElapsedUsec, measuredNsPerRound: evidence.measuredNsPerOp,
      nativeArenaBefore: evidence.result.before.nativeVariantArena,
      nativeArenaAfter: evidence.result.after.nativeVariantArena,
      teardown: evidence.teardown.lastBackendSessionTeardown });
    save();
    assert.equal(evidence.canonicalEvidence, false);
    assert.equal(evidence.iterations, 600);
    assert.equal(evidence.build.valueFast, valueFast);
    assert.equal(evidence.hostSha256, report.hostSha256);
    assert.equal(sample.teardown.ok, true);
    console.log(`${sample.profile}: ${sample.measuredNsPerRound.toFixed(3)} ns/whole round; pages=${sample.nativeArenaAfter.pageCount}`);
  }
  for (const sample of report.samples) {
    assert.equal(sample.sourceFingerprint, report.samples[0].sourceFingerprint);
    assert.equal(sample.workloadSha256, report.samples[0].workloadSha256);
    assert.deepEqual(sample.bundleModuleSha256, report.samples[0].bundleModuleSha256);
  }
  report.canonicalAfter = canonicalManifest();
  assert.deepEqual(report.canonicalAfter, report.canonicalBefore, "canonical evidence must remain untouched");
  report.complete = true; save();
  console.log(`value-lifetime-ab evidence: ${evidenceRoot}`);
} catch (error) {
  report.failure = String(error.stack || error);
  report.canonicalAfter = canonicalManifest(); save();
  console.error(error); process.exitCode = 1;
}
