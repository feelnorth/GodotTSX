"use strict";

// No engine launch: bind an eventual single run to the already-validated DLLs,
// retained functional evidence, workload contract and reviewed measurement tools.
module.exports = function qualifyMeasurement({ root, dir, expected, sha, git, preparationEvidence }) {
  const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
  const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
  const rel = file => path.relative(root, file).replaceAll("\\", "/");
  const protectedPaths = new Set();
  function checked(row) {
    assert.ok(!path.isAbsolute(row.path) && !row.path.split(/[\\/]/).includes(".."));
    const file = path.join(root, row.path);
    assert.equal(sha(file), row.sha256, row.path); protectedPaths.add(row.path); return file;
  }
  function local(name) {
    const file = path.join(dir, name); protectedPaths.add(rel(file)); return read(file);
  }
  assert.equal(git("branch", "--show-current"), "codex/full-commercial-framework");
  assert.equal(git("rev-parse", "HEAD"), "1d2f048ff467ba9083f463497573c0c7469a3657");
  assert.equal(git("rev-parse", "main"), "c17d284652206d48a49c8a8095776f5898c6d383");
  assert.ok(!process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE || process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE === "public-gdextension",
    "Conflicting inherited deployment mode");
  // Sealer validates its in-memory manifest before publishing it. The formal
  // controller always omits this parameter and requires the sealed file.
  const preparation = preparationEvidence || local("preparation-seal.json");
  assert.equal(preparation.passed, true);
  assert.equal(preparation.formalRunsStarted, 0);
  for (const row of preparation.files) checked(row);
  const plan = local("planned-measurement.json");
  assert.deepEqual(plan.expectedPermission, expected);
  assert.equal(plan.authorized, false, "Preparation is not an authorization record");
  const audit = local("source-audit.json"); assert.equal(audit.passed, true);
  for (const row of [...audit.unchanged, ...audit.changed]) checked(row);
  const evidence = require(path.join(root, "tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs"))
    .readCanonicalContractForMode("public-gdextension");
  assert.equal(evidence.sha256, expected.contractSha256);
  assert.equal(evidence.workloadContractSha256, expected.workloadContractSha256);
  const products = audit.products.map((item, i) => {
    checked(item); checked({ path: item.path + ".provenance.json", sha256: item.provenanceSha256 });
    assert.equal(item.sha256, i ? expected.probesSha256 : expected.releaseSha256);
    const p = read(path.join(root, item.path + ".provenance.json"));
    assert.equal(p.sourceFingerprint, expected.sourceFingerprint);
    assert.equal(p.inputFingerprint, item.inputFingerprint);
    assert.deepEqual(p.build, { platform: "windows", arch: "x86_64", target: "template_release", runtimeVariant: "v8",
      lifetimeBackend: "public-gdextension-v1", testProbes: i === 1, bindingProfile: "speed", directEngineCalls: false, valueFast: false });
    for (const row of [...p.sources, ...p.buildInputs]) checked(row);
    return { ...item, mode: i ? "test-probes" : "release" };
  });
  assert.equal(products.length, 2);
  const admission = local("readonly-admission-1.json"); assert.equal(admission.passed, true);
  assert.equal(admission.admission.commonHost.sha256, expected.hostSha256);
  checked({ path: rel(admission.admission.commonHost.realPath), sha256: expected.hostSha256 });
  for (const version of Object.values(admission.admission.buildVersions)) {
    assert.equal(version.version, expected.v8Version); checked(version);
  }
  const acceptancePath = "artifacts/windows-v8-public-gdextension/20261030-02/acceptance-validation.json";
  const final = read(path.join(root, acceptancePath)); assert.equal(final.passed, true);
  assert.equal(final.qa.length, 26); assert.equal(final.full.length, 2);
  for (const row of final.qa) {
    const file = checked({ path: row.result, sha256: row.sha256 }); const r = read(file);
    assert.equal(r.passed, true); assert.equal(r.exitCode, 0);
    checked({ path: row.result.replace(/\.json$/, ".log"), sha256: r.logSha256 });
  }
  for (const row of final.full) {
    const folder = "artifacts/windows-v8-public-gdextension/20261030-02/" + row.name + "-full-nontiming-v2/";
    const execution = read(checked({ path: folder + "execution.json", sha256: row.executionSha256 }));
    const report = read(checked({ path: folder + "report.json", sha256: row.reportSha256 }));
    checked({ path: folder + "source-audit.json", sha256: row.sourceAuditSha256 });
    checked({ path: folder + "execution.log", sha256: execution.outputSha256 });
    assert.equal(execution.status, 0); assert.equal(execution.limitReason, null);
    assert.equal(execution.dllSha256, row.name === "release" ? expected.releaseSha256 : expected.probesSha256);
    assert.equal(report.ok, true); assert.equal(report.captures.length, 642); assert.equal(report.result.rounds.length, 40);
    assert.ok(report.result.rounds.every(round => round.results.length === 25));
    for (const key of ["activeRecordCount", "pendingNativeDestroyCount", "pendingGcReleaseCount", "engineObjectHostLiveBindingCount", "nodeStateJournalCount"])
      assert.equal(report.teardown.arena[key], 0);
  }
  // Retain the prior formal controller's local maintenance-drain check. This is
  // a read-only process inventory, not a Godot launch or CPU-utilization gate.
  const cp = require("node:child_process");
  const script = String.raw`$ErrorActionPreference='Stop'; $rows=@(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|godot.*|cl|link|python.*)\.exe$' -and $_.CommandLine -like '*GodotTSX*' -and $_.CommandLine -match '(build-windows-v8|run-.*(validation|diagnostic)|run-common-host-mechanisms|[\\/]cl\.exe|[\\/]link\.exe|[\\/]scons)' } | ForEach-Object { [pscustomobject]@{pid=$_.ProcessId;name=$_.Name;created=$_.CreationDate.ToUniversalTime().ToString('o')} }); ConvertTo-Json -InputObject $rows -Compress`;
  const inventory = cp.spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, encoding: "utf8", timeout: 30000, maxBuffer: 2 * 1048576 });
  assert.equal(inventory.status, 0, inventory.stderr);
  const activeMaintenance = JSON.parse(inventory.stdout.trim() || "[]");
  assert.ok(Array.isArray(activeMaintenance)); assert.equal(activeMaintenance.length, 0, "Local build/validation/benchmark still active");
  const authorizationFile = path.join(dir, "authorization.json");
  if (fs.existsSync(authorizationFile)) protectedPaths.add(rel(authorizationFile));
  return { final, products, protectedPaths, measurementTools: preparation.measurementTools,
    maintenanceDrain: { passed: true, checkedAt: new Date().toISOString(), activeMaintenance } };
};
