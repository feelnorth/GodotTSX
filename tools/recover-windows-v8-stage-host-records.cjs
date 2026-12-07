"use strict";

// 恢复已有完整记录，逐项核对现存输入/产物；不重建 editor/template 或补造 provenance。
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const assert = require("node:assert/strict");
const root = fs.realpathSync.native(path.resolve(__dirname, ".."));
const hash = data => crypto.createHash("sha256").update(data).digest("hex");
function safe(file) {
  const resolved = path.resolve(root, file), rel = path.relative(root, resolved);
  assert.ok(rel && !rel.startsWith("..") && !path.isAbsolute(rel), file);
  let current = root;
  for (const segment of rel.split(path.sep)) {
    current = path.join(current, segment);
    try { assert.equal(fs.lstatSync(current).isSymbolicLink(), false, `linked path: ${current}`); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  return resolved;
}
const read = file => fs.readFileSync(safe(file));
const arenaPath = ".generated-checks/v8-typed-container-carrier-audit/1791603297461-speed-correctness-evidence-53020/arena-snapshot.json";
assert.equal(hash(read(arenaPath)), "fb0cafbb753e94141076df03e7da619e68329cf46ef422e2fcd0ddf23a085d9f");
const editor = JSON.parse(read(arenaPath)).engineProvenance;
const templatePath = "godot-js-bridge-demo/export_templates/windows_engine_typed_host_release.exe.provenance.json";
const templateBytes = read(templatePath), template = JSON.parse(templateBytes);
const plans = [
  { mode: "editor", source: arenaPath, record: editor, bytes: Buffer.from(JSON.stringify(editor, null, 2) + "\n") },
  { mode: "template-release", source: templatePath, record: template, bytes: templateBytes },
];
for (const plan of plans) {
  const p = plan.record;
  assert.equal(p.godotJsModule, false);
  assert.equal(p.godotSourceHead, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
  assert.equal(hash(read(p.artifact)), p.artifactSha256);
  assert.equal(fs.statSync(safe(p.artifact)).size, p.artifactBytes);
  if (p.consoleArtifact) assert.equal(hash(read(p.consoleArtifact)), p.consoleArtifactSha256);
  if (p.stagedArtifact) assert.equal(hash(read(p.stagedArtifact)), p.stagedArtifactSha256);
  for (const input of p.inputs) {
    assert.equal(hash(read(input.path)), input.sha256, input.path);
    assert.equal(fs.statSync(safe(input.path)).size, input.bytes, input.path);
  }
  assert.equal(hash(Buffer.from(p.inputs.map(x => x.path + "\0" + x.sha256 + "\n").join(""))), p.inputFingerprint);
}
const dir = `artifacts/windows-v8-stage-record-recovery/${Date.now()}-${process.pid}`;
const restored = [];
for (const plan of plans) {
  const file = `.generated-checks/engine-typed-host-build/windows-${plan.mode}.provenance.json`;
  const target = safe(file), retained = safe(`${dir}/windows-${plan.mode}.provenance.json`);
  let state = "already-identical";
  if (fs.existsSync(target)) assert.equal(hash(read(file)), hash(plan.bytes), `refusing overwrite: ${file}`);
  else { fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, plan.bytes, { flag: "wx" }); state = "restored"; }
  fs.mkdirSync(path.dirname(retained), { recursive: true }); fs.writeFileSync(retained, plan.bytes, { flag: "wx" });
  restored.push({ mode: plan.mode, source: plan.source, target: file, retained: path.relative(root, retained).replaceAll("\\", "/"),
    state, sha256: hash(plan.bytes), artifactSha256: plan.record.artifactSha256, inputFingerprint: plan.record.inputFingerprint });
}
const report = { schema: "godottsx-stage-host-record-recovery-v1", generatedAt: new Date().toISOString(), restored,
  allRecordedInputsAndArtifactsMatched: true, compiled: false, runtimeExecuted: false, timingCollected: false,
  formalAdmissionPassed: false, currentDllPerformanceVerified: false };
const reportFile = safe(`${dir}/report.json`);
fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ report: path.relative(root, reportFile).replaceAll("\\", "/"), restored }));
