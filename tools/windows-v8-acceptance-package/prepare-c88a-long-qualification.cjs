"use strict";
// 只准备本轮已授权的同 DLL 原长期资格。原执行器逐字复用，不启动业务。
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const cp = require("node:child_process"), assert = require("node:assert/strict"), vm = require("node:vm");
const root = path.resolve(__dirname, "../.."), relative = file => path.relative(root, file).replaceAll("\\", "/");
const formal = "artifacts/windows-v8-c88a-formal-requalification/20261030-01";
const previous = "artifacts/windows-v8-long-session-report/20261030-01";
const destination = "artifacts/windows-v8-c88a-long-qualification/20261030-01", dir = path.join(root, destination);
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
function sha(file) {
  const fd = fs.openSync(path.resolve(root, file), "r"), buffer = Buffer.allocUnsafe(1048576), hash = crypto.createHash("sha256");
  try { for (;;) { const n = fs.readSync(fd, buffer, 0, buffer.length, null); if (!n) break; hash.update(buffer.subarray(0, n)); } }
  finally { fs.closeSync(fd); }
  return hash.digest("hex");
}
const git = (...args) => cp.execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 32 * 1048576 }).trim();
const save = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
assert.equal(process.platform, "win32"); assert.equal(process.cwd(), root); assert.deepEqual(process.argv.slice(2), []);
assert.equal(fs.existsSync(dir), false, "本轮目录已存在，禁止覆盖或自动重试");
fs.mkdirSync(dir, { recursive: true });
const seal = read(formal + "/final-seal.json"), execution = read(formal + "/formal-execution.json");
assert.equal(seal.passed, true); assert.equal(seal.currentDllPerformanceVerified, true);
assert.equal(seal.currentDllLongSessionVerified, false); assert.equal(execution.status, 0); assert.equal(execution.boundaryUnchanged, true);
assert.equal(seal.releaseSha256, "c88a600606e208cdfd1516a94fd991151c632632309bacfc65ffa0fd50e0cc49");
assert.equal(seal.hostSha256, "b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9");
assert.equal(seal.sourceFingerprint, "3e16cc2d6950db798c2cc435890e35bb4a37ead1e65c4876a7ca3489c88daacb");
assert.equal(git("branch", "--show-current"), "codex/full-commercial-framework");
assert.equal(git("rev-parse", "HEAD"), seal.head); assert.equal(git("rev-parse", "main"), seal.main);
const currentDocuments = new Map(seal.documents.map(row => [row.path, row]));
const protectedInputs = new Map();
for (const row of execution.after.files) {
  const document = currentDocuments.get(row.path), expected = document ? document.currentSha256 : row.sha256;
  if (document) { assert.equal(row.sha256, document.measuredSha256); assert.equal(sha(document.frozenPath), row.sha256); }
  assert.equal(sha(row.path), expected, row.path); protectedInputs.set(row.path, expected);
}
for (const row of seal.records) { const file = formal + "/" + row.path; assert.equal(sha(file), row.sha256); protectedInputs.set(file, row.sha256); }
protectedInputs.set(formal + "/final-seal.json", sha(formal + "/final-seal.json"));
for (const row of seal.documents) assert.equal(sha(row.path), row.currentSha256, row.path);
assert.equal(sha(seal.immutableKit.path), seal.immutableKit.sha256);
const qualified = read(formal + "/formal-qualified-inputs.json"); assert.equal(qualified.passed, true);
const products = qualified.products.map(product => {
  const file = product.path.replaceAll("\\", "/"), provenancePath = file + ".provenance.json", provenance = read(provenancePath);
  assert.equal(sha(file), product.sha256); assert.equal(sha(provenancePath), product.provenanceSha256);
  assert.equal(fs.statSync(path.join(root, file)).nlink, 1, "活跃构建产物不能与归档硬链接");
  assert.equal(provenance.artifactSha256, product.sha256); assert.equal(provenance.sourceFingerprint, seal.sourceFingerprint);
  assert.equal(provenance.sourceCount, 109); assert.equal(provenance.buildInputCount, 1273);
  for (const input of [...provenance.sources, ...provenance.buildInputs]) assert.equal(sha(input.path), input.sha256, input.path);
  return { ...product, path: file, sourceCount: provenance.sourceCount, buildInputCount: provenance.buildInputCount };
});
const releaseProvenance = read(products[0].path + ".provenance.json");
assert.equal(products[0].sha256, seal.releaseSha256);
const oldBefore = read(previous + "/before.json"), host = oldBefore.host;
assert.equal(host.sha256, seal.hostSha256); assert.equal(sha(host.path), host.sha256);
for (const row of qualified.originalMeasurementTools) assert.equal(sha(row.path), row.sha256, row.path);
const shared = read(previous + "/shared-output-v2/source-after.json"); assert.equal(shared.passed, true);
assert.equal(shared.finalFullSerializations, 1); assert.equal(shared.sharedStringForBothSinks, true);
for (const row of shared.inputs) { assert.equal(sha(row.path), row.sha256, row.path); protectedInputs.set(row.path, row.sha256); }
assert.equal(shared.inputs.find(row => row.path.endsWith("canonical-long-session-source.cjs")).sha256,
  "8dd3243374820e970e0972adca1277b2a004fadc1fb16ac5d6d137cb44c9ba45");
assert.equal(shared.inputs.find(row => row.path.endsWith("canonical-long-session-report.cjs")).sha256,
  "b14c319e136afe3e53333ef27066cc4d6f739a2c473b640dfbd4b88ab76ceec5");
const historicalInputs = [previous + "/shared-output-v2/source-after.json", previous + "/shared-output-v2/report.json",
  previous + "/shared-v2-node-regressions.json", previous + "/long-v2-controller-source.json"];
for (const file of historicalInputs) protectedInputs.set(file, sha(file));
assert.equal(read(previous + "/shared-output-v2/report.json").passed, true);
assert.equal(read(previous + "/shared-output-v2/report.json").hostSha256, host.sha256);
const nodeRegressions = read(previous + "/shared-v2-node-regressions.json"); assert.equal(nodeRegressions.passed, true);
for (const row of nodeRegressions.inputs) assert.equal(sha(row.path), row.sha256);
const originalPath = previous + "/long-once.cjs", originalSha256 = "d5adaeff573a33ecfff9e6fdac3b1c12360d0722640a8f8380c4c93612b7dcd6";
assert.equal(sha(originalPath), originalSha256); const original = fs.readFileSync(path.join(root, originalPath));
new vm.Script(original.toString("utf8"));
fs.writeFileSync(path.join(dir, "long-once.cjs"), original, { flag: "wx" });
save("controller-source.json", { originalPath, originalSha256, derivativeSha256: sha(destination + "/long-once.cjs"),
  controllerByteIdentical: true, originalEntryBusinessSamplerAnalyzerAndBudgetsUnchanged: true,
  changes: [], bindingOnly: "独立目录中的当前产物、授权、来源资格和执行前快照" });
const authorization = { authorized: true, authorizationMethod: "用户接受上一轮明确的单次原长期验收建议",
  trustedUserRequest: "按你推荐的继续", acceptedRecommendation: "同一c88a的原长期验收：三个进程并行，各60轮、12次热重载、至少30分钟；保持原内存门限及33分钟超时，不重试、不补采、不重跑25项性能。",
  authorizedAt: new Date().toISOString(), runtimeSha256: seal.releaseSha256, hostSha256: seal.hostSha256,
  sourceSha256: "8dd3243374820e970e0972adca1277b2a004fadc1fb16ac5d6d137cb44c9ba45",
  parserSha256: "b14c319e136afe3e53333ef27066cc4d6f739a2c473b640dfbd4b88ab76ceec5",
  maximumLongSessionBatches: 1, processCount: 3, cycleCount: 60, reloadCountPerProcess: 12, minimumDurationMinutes: 30,
  maximumPrivateBytes: 402653184, maximumWorkingSetBytes: 536870912, maximumMedianGrowthBytes: 33554432,
  timeoutMs: 1980000, retriesAllowed: false, supplementsAllowed: false, formalPerformanceRunsAuthorized: 0,
  runtimeOrHostModificationAuthorized: false, originalMemoryBudgetsUnchanged: true };
save("long-authorization.json", authorization);
save("before.json", { passed: true, at: new Date().toISOString(), scope: "当前c88a同产物的原长期资格；不继承0390，不改产品或性能原值",
  head: git("rev-parse", "HEAD"), main: git("rev-parse", "main"), status: git("status", "--porcelain=v1", "-uall"),
  products, host, productInputs: [...releaseProvenance.sources, ...releaseProvenance.buildInputs],
  measurementTools: qualified.originalMeasurementTools, performanceRun: seal.runId, formalSealSha256: sha(formal + "/final-seal.json"),
  originalControllerByteIdentical: true, newRuntimeExecutions: 0, newFormalRuns: 0, newLongRuns: 0 });
fs.mkdirSync(path.join(dir, "replay"));
fs.copyFileSync(path.join(root, previous, "shared-output-v2/report.json"), path.join(dir, "replay/report.json"), fs.constants.COPYFILE_EXCL);
fs.copyFileSync(path.join(root, previous, "shared-v2-node-regressions.json"), path.join(dir, "node-regressions.json"), fs.constants.COPYFILE_EXCL);
for (const name of ["before.json", "long-authorization.json", "controller-source.json", "replay/report.json", "node-regressions.json", "long-once.cjs"])
  protectedInputs.set(destination + "/" + name, sha(destination + "/" + name));
protectedInputs.set(relative(__filename), sha(__filename));
save("source-qualification-after.json", { passed: true, currentRuntimePerformanceVerified: true,
  currentRuntimeLongSessionVerified: false, nativeSourcesVerified: 109, buildInputsVerified: 1273,
  originalMeasurementToolsUnchanged: qualified.originalMeasurementTools.length, formalProtectedInputsVerified: execution.after.files.length,
  historicalReportAndOfflineControlsReusedOnlyForUnchangedTooling: true, originalRuntimeBusinessAndBudgetsUnchanged: true,
  inputs: [...protectedInputs].sort(([a], [b]) => a.localeCompare(b)).map(([file, hash]) => ({ path: file, sha256: hash })) });
const stat = fs.statfsSync(root, { bigint: true });
save("disk-before-long.json", { at: new Date().toISOString(), availableBytes: String(stat.bavail * stat.bsize),
  resourceObservationOnly: true, originalBudgetsUnchanged: true });
console.log(JSON.stringify({ passed: true, prepared: destination, originalControllerByteIdentical: true,
  nativeSourcesVerified: 109, buildInputsVerified: 1273, protectedSourceInputs: protectedInputs.size,
  releaseSha256: seal.releaseSha256, processCount: 3, cycleCount: 60, minimumDurationMinutes: 30,
  retriesAllowed: false, supplementsAllowed: false, newRuntimeExecutions: 0, newFormalRuns: 0,
  availableDiskBytes: String(stat.bavail * stat.bsize) }));
