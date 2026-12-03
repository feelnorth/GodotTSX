"use strict";

// 只恢复经已有封存 SHA 确认的字节，不构建、不采样、不覆盖不同内容。
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
  createNativeRuntimeSourceSnapshot,
  createBuildInputSnapshot,
} = require("./native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = fs.realpathSync.native(path.resolve(__dirname, ".."));
const retained = "artifacts/windows-v8-retained/20261010-typed-return-carrier";
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const relative = file => path.relative(root, file).replaceAll("\\", "/");
function resolveSafe(file) {
  const result = path.resolve(root, file);
  const rel = path.relative(root, result);
  assert.ok(rel && !rel.startsWith("..") && !path.isAbsolute(rel), `outside workspace: ${file}`);
  let current = root;
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    let stat;
    try { stat = fs.lstatSync(current); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (stat) assert.equal(stat.isSymbolicLink(), false, `linked target: ${current}`);
  }
  return result;
}
const read = file => fs.readFileSync(resolveSafe(file));
const json = file => JSON.parse(read(file));
function writeExact(file, bytes, expectedSha) {
  const target = resolveSafe(file);
  assert.equal(hash(bytes), expectedSha, `recovery input mismatch: ${file}`);
  if (fs.existsSync(target)) {
    assert.equal(hash(fs.readFileSync(target)), expectedSha, `refusing overwrite: ${file}`);
    return "already-identical";
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes, { flag: "wx" });
  assert.equal(hash(fs.readFileSync(target)), expectedSha);
  return "restored";
}

const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true }).trim();
assert.equal(git(["branch", "--show-current"]), "codex/full-commercial-framework");
assert.equal(git(["rev-parse", "HEAD"]), "1d2f048ff467ba9083f463497573c0c7469a3657");
assert.equal(git(["rev-parse", "main"]), "c17d284652206d48a49c8a8095776f5898c6d383");
const statusBefore = git(["status", "--porcelain=v1", "--untracked-files=all"]);
const sealPath = ".generated-checks/v8-typed-container-carrier-audit/1791603297461-speed-correctness-evidence-53020/report.json";
assert.equal(hash(read(sealPath)), "dae6eb0fea49d4b3cbb74d8006aca923a4ebc7a00429f1a9efb9744f9a07e2ee");
const preceding = json(sealPath);
const inputPaths = windowsV8RuntimeBuildInputPaths(root);
const buildInputs = createBuildInputSnapshot(root, inputPaths);
const plans = [];
for (const [mode, testProbes, id, fixture] of [
  ["release", false, "52992-1791602446765", "1791602521161-release-49684"],
  ["test-probes", true, "22148-1791602454222", "1791602534493-test-probes-6516"],
]) {
  const evidencePath = `.generated-checks/v8-fast-api-dispatch-runs/${id}/evidence.json`;
  const evidence = json(evidencePath);
  const provenance = evidence.runtimeProvenance;
  const definition = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", testProbes });
  assert.deepEqual(provenance.build, definition.build);
  assert.equal(evidence.exitStatus, 0);
  assert.equal(evidence.report.ok, true);
  const sourceSnapshot = createNativeRuntimeSourceSnapshot(root, definition.build);
  assert.equal(sourceSnapshot.fingerprint, provenance.sourceFingerprint);
  assert.equal(buildInputs.fingerprint, provenance.buildInputFingerprint);
  const dllPath = `.generated-checks/v8-typed-return-carrier/${fixture}/project/addons/jsbradge_runtime/jsbradge_runtime.dll`;
  const dll = read(dllPath);
  const provenanceBytes = Buffer.from(JSON.stringify(provenance, null, 2) + "\n");
  assert.equal(hash(dll), preceding.artifacts[mode].sha256);
  assert.equal(hash(dll), provenance.artifactSha256);
  assert.equal(hash(provenanceBytes), preceding.artifacts[mode].provenance.sha256);
  plans.push({ mode, definition, provenance, provenanceBytes, dll, dllPath, evidencePath });
}

const artifacts = [];
for (const plan of plans) {
  const output = relative(plan.definition.artifactPath);
  const dllSha = hash(plan.dll), provenanceSha = hash(plan.provenanceBytes);
  const outputState = writeExact(output, plan.dll, dllSha);
  const provenanceState = writeExact(output + ".provenance.json", plan.provenanceBytes, provenanceSha);
  const savedDll = `${retained}/${plan.mode}/jsbradge_runtime.dll`;
  writeExact(savedDll, plan.dll, dllSha);
  writeExact(savedDll + ".provenance.json", plan.provenanceBytes, provenanceSha);
  const fresh = assertNativeRuntimeArtifactFresh({ root, ...plan.definition,
    expectedBuild: plan.definition.build, requireProvenance: true, buildInputPaths: inputPaths });
  assert.equal(fresh.fresh, true);
  artifacts.push({ mode: plan.mode, output, outputState, provenanceState, savedDll, dllSha256: dllSha,
    provenanceSha256: provenanceSha, sourceFingerprint: plan.provenance.sourceFingerprint,
    inputFingerprint: plan.provenance.inputFingerprint, contentFresh: true });
}

// 保存既有报告引用的现存证据；缺失项目单列，不重新生成历史报告或修改门禁。
const references = new Map();
function collect(value) {
  if (!value || typeof value !== "object") return;
  if (typeof value.path === "string" && typeof value.sha256 === "string") {
    references.set(relative(resolveSafe(value.path)), value.sha256);
  }
  for (const item of Object.values(value)) collect(item);
}
collect(preceding);
references.set(sealPath, hash(read(sealPath)));
const partial = preceding.previousPartialEvidence;
assert.equal(hash(read(partial.path)), partial.sha256);
collect(json(partial.path));
const valuePath = ".generated-checks/windows-v8-native-cost/1791604616681-54376/value-lifetime/evidence.json";
const value = json(valuePath);
assert.equal(value.runtimeSha256, artifacts[0].dllSha256);
assert.equal(value.status, 0);
assert.equal(value.failure, null);
assert.equal(value.perCallTimingCollected, false);
assert.equal(value.etwCollected, false);
assert.equal(value.canonicalEvidence, false);
for (const file of [valuePath,
  ".generated-checks/windows-v8-call-storage-validation/1791604616616-typed-carrier-value-lifetime-memory-recovered-52840/result.json",
  ".generated-checks/windows-v8-call-storage-validation/1791604616616-typed-carrier-value-lifetime-memory-recovered-52840/output.log",
  ".generated-checks/windows-v8-canonical-commercial/admission/1791605057190-41416.json",
]) references.set(file, hash(read(file)));
const kept = [], missing = [];
for (const [file, sha256] of references) {
  if (!fs.existsSync(resolveSafe(file))) { missing.push({ path: file, sha256 }); continue; }
  const bytes = read(file);
  assert.equal(hash(bytes), sha256, `existing sealed evidence changed: ${file}`);
  const retainedPath = `${retained}/files/${sha256}${path.extname(file)}`;
  writeExact(retainedPath, bytes, sha256);
  kept.push({ path: file, sha256, retainedPath, bytes: bytes.length });
}
const formalRoot = ".generated-checks/windows-v8-canonical-commercial/mechanism-runs";
const formalDirectoriesPresent = fs.existsSync(resolveSafe(formalRoot));
const hostMetadata = ["common-host.provenance.json", "common-host-shared-v8.provenance.json"].map(name => {
  const file = ".generated-checks/windows-v8-canonical-commercial/" + name;
  return { path: file, present: fs.existsSync(resolveSafe(file)) };
});
assert.equal(git(["status", "--porcelain=v1", "--untracked-files=all"]), statusBefore);
const report = { schema: "jsbradge-exact-runtime-recovery-v1", generatedAt: new Date().toISOString(),
  artifacts, kept, missing, formalDirectoriesPresent, hostMetadata,
  runtimeSourcesOrBuildInputsChanged: false, compiled: false, runtimeExecuted: false,
  additionalFormalRuns: 0, oldFormalRawEvidenceFullyRetained: false,
  formalAdmissionReady: false, currentDllPerformanceVerified: false,
  performanceGoalAchieved: false, longSessionVerified: false,
  note: "仅恢复既有字节与保存现存证据；缺失历史证据不能由文档/哈希重建。此报告不是新正确性或性能测试。" };
const reportBytes = Buffer.from(JSON.stringify(report, null, 2) + "\n");
const reportPath = `${retained}/recovery-${Date.now()}-${process.pid}.json`;
writeExact(reportPath, reportBytes, hash(reportBytes));
console.log(JSON.stringify({ reportPath, reportSha256: hash(reportBytes), artifacts,
  keptEvidenceFiles: kept.length, missingHistoricalFiles: missing.length, formalDirectoriesPresent,
  formalAdmissionReady: false, currentDllPerformanceVerified: false }));
