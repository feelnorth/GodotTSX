"use strict";

// Consume this one completed batch. No engine launch, profiling or new sample.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const prepared = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-03");
const output = path.join(root, "artifacts/windows-v8-public-gdextension/20261031-01");
const read = p => JSON.parse(fs.readFileSync(p, "utf8"));
const sha = p => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const rel = p => path.relative(root, p).replaceAll("\\", "/");
const plan = read(path.join(prepared, "planned-measurement.json"));
const execution = read(path.join(prepared, "formal-execution.json"));
assert.equal(execution.status, 0); assert.equal(execution.signal, null); assert.equal(execution.error, null);
assert.equal(execution.boundaryUnchanged, true); assert.equal(execution.formalAttempts, 1);
assert.equal(execution.retries, 0); assert.equal(execution.supplements, 0);
assert.deepEqual(execution.addedRuns, [execution.runId]);
assert.equal(execution.runId, "windows-v8-canonical-mechanisms-20261030T232042Z-267384");
const run = path.join(root, ".generated-checks/windows-v8-canonical-commercial/mechanism-runs", execution.runId);
const input = read(path.join(run, "canonical-mechanism-input.json"));
const report = read(path.join(run, "canonical-mechanism-report.json"));
const core = read(path.join(run, "godotjs-core-comparison.json"));
const api = require("../windows-v8-canonical-commercial/report-writer.cjs");
api.validateCanonicalCommercialReport(report);
assert.deepEqual(api.createCanonicalCommercialReport(input, { generatedAt: report.generatedAt }), report);
assert.equal(core.coreEvidenceValid, true); assert.equal(core.processLineage.verified, true);
assert.equal(core.engineTypedHostEvidence.requiredMode, "public-gdextension");
assert.equal(core.engineTypedHostEvidence.allSatisfied, true);
assert.equal(report.comparisonQualification.passed, true);
assert.equal(report.contract.sha256, plan.expectedPermission.contractSha256);
assert.equal(input.startupPreflight.qualified, true); assert.equal(input.startupPreflight.runtimeLoaded, false);
assert.equal(sha(input.startupPreflight.receiptPath), input.startupPreflight.receiptSha256);
assert.equal(input.longSession, null);
assert.equal(input.processPairs.length, 5);
const auditSource = read(path.join(prepared, "source-audit.json"));
const entryHashes = Object.fromEntries(auditSource.generated.filter(r => r.businessEntryIdentical).map(r => [r.engine, r.sha256]));
const processes = [], birthIdentities = new Set(), sampleMap = new Map(), evidenceFiles = new Map();
let timingValues = 0;
for (const pair of input.processPairs) {
  for (const engine of ["godotjs", "godottsx"]) {
    const sources = pair.sourceEvidence[engine];
    for (const item of Object.values(sources)) {
      assert.equal(fs.statSync(item.path).size, item.bytes); assert.equal(sha(item.path), item.sha256);
      evidenceFiles.set(item.path, item.sha256);
    }
    const sample = read(sources.sample.path), raw = read(sources.rawSample.path), provenance = read(sources.provenance.path);
    assert.deepEqual(sample.scenarios.map(s => s.name), plan.scenarios);
    assert.equal(sample.scenarios.length, 25);
    assert.equal(api.normalizeV8VersionTag(sample.jsEngineVersion), plan.expectedPermission.v8Version);
    assert.equal(provenance.executable.sha256, plan.expectedPermission.hostSha256);
    assert.equal(provenance.source.sha256, entryHashes[engine]);
    const job = provenance.scheduling.job;
    assert.equal(job.root.processId, sample.processId);
    assert.equal(job.membershipProof.verified, true); assert.equal(job.drain.reachedZero, true);
    assert.match(job.root.creationTimeFileTime, /^\d+$/);
    const identity = sample.processId + ":" + job.root.creationTimeFileTime;
    assert.equal(birthIdentities.has(identity), false); birthIdentities.add(identity);
    for (const phase of ["pre", "post"]) {
      const state = provenance.scheduling.benchmarkProcess[phase];
      assert.equal(state.priorityClass, "High"); assert.equal(state.processorAffinityMask, "0xfff");
    }
    if (engine === "godottsx") {
      assert.equal(provenance.runtimeArtifact.sha256, plan.expectedPermission.releaseSha256);
      assert.equal(sample.runtimeMetrics.engineTypedHostMode, "public-gdextension");
      assert.equal(sample.runtimeMetrics.engineTypedHostCallRejectCount, 0);
      assert.equal(sample.runtimeMetrics.engineTypedHostResolveRejectCount, 0);
    }
    for (const scenario of sample.scenarios) {
      assert.equal(scenario.samplesNs.length, 20);
      assert.ok(scenario.samplesNs.every(v => Number.isFinite(v) && v > 0));
      const original = raw.scenarios.find(s => s.name === scenario.name);
      assert.deepEqual(scenario.samplesNs, original.samplesNs);
      timingValues += scenario.samplesNs.length;
    }
    sampleMap.set(pair.processIndex + ":" + engine, sample);
    processes.push({ processIndex: pair.processIndex, engine, processId: sample.processId,
      creationTimeFileTime: job.root.creationTimeFileTime, identity, v8: sample.jsEngineVersion,
      ...(engine === "godottsx" ? { runtimeSha256: provenance.runtimeArtifact.sha256, mode: sample.runtimeMetrics.engineTypedHostMode } : {}),
      hostSha256: provenance.executable.sha256, sourceSha256: provenance.source.sha256,
      sampleSha256: sources.sample.sha256, rawSha256: sources.rawSample.sha256,
      privateBytesAfter: provenance.scheduling.benchmarkProcess.post.resourceEvidence.process.privateBytes,
      workingSetBytesAfter: provenance.scheduling.benchmarkProcess.post.resourceEvidence.process.workingSetBytes });
  }
}
assert.equal(birthIdentities.size, 10); assert.equal(timingValues, 5000);
const labels = ["对象创建与释放", "首次对象返回物化", "对象身份缓存命中", "显式释放", "父节点销毁",
  "普通方法", "属性读写", "Vector3写入", "Vector3内建方法", "Signal回调", "Array", "Dictionary",
  "PackedByteArray", "PackedInt32Array", "PackedInt64Array", "PackedFloat32Array", "PackedFloat64Array",
  "PackedStringArray", "PackedVector2Array", "PackedVector3Array", "PackedVector4Array", "PackedColorArray",
  "混合帧负载", "场景周转", "数据管线"];
const geo = values => Math.exp(values.reduce((s, v) => s + Math.log(v), 0) / values.length);
const rows = plan.scenarios.map((name, index) => {
  const item = [...report.scenarios, ...report.commercialWorkloads].find(x => (x.name || x.id) === name);
  const pairs = input.processPairs.map(pair => {
    const j = sampleMap.get(pair.processIndex + ":godottsx").scenarios.find(s => s.name === name);
    const g = sampleMap.get(pair.processIndex + ":godotjs").scenarios.find(s => s.name === name);
    assert.equal(j.iterations, g.iterations);
    return { processIndex: pair.processIndex, iterations: j.iterations, godottsxNs: j.avgNs, godotjsNs: g.avgNs, ratio: j.avgNs / g.avgNs };
  });
  assert.ok(Math.abs(geo(pairs.map(p => p.ratio)) - item.statistics.geometricMean) < 1e-12);
  return { name, label: labels[index], godottsxGeometricNs: geo(pairs.map(p => p.godottsxNs)),
    godotjsGeometricNs: geo(pairs.map(p => p.godotjsNs)), ratio: item.statistics.geometricMean,
    upper95: item.statistics.bootstrapUpper, timeChangePercent: (item.statistics.geometricMean - 1) * 100,
    passedBudget: item.passedAtomic ?? item.passed, pairs };
});
const faster = rows.filter(r => r.ratio < 1).length, upperBelowOne = rows.filter(r => r.upper95 < 1).length;
assert.equal(faster, 18); assert.equal(upperBelowOne, 18);
const flags = Object.fromEntries(Object.entries(report).filter(([,v]) => typeof v === "boolean"));
const summary = { evidenceValid: true, formalExecutionSucceeded: true, performanceAcceptancePassed: report.windowsCanonicalPerformanceClosed,
  userFacingDate: "2026-10-31", runId: execution.runId, scope: "public GDExtension under the existing common GodotJS host",
  startUtc: execution.start, endUtc: execution.end, processPairs: 5, independentBusinessProcesses: 10,
  uniqueNumericPids: new Set(processes.map(p => p.processId)).size, uniqueProcessBirthIdentities: birthIdentities.size,
  normalizedAndRawTimingValuesMatch: true, timingValues, fasterPointCount: faster, upper95BelowOneCount: upperBelowOne,
  mechanismFamiliesPassed: report.mechanismFamilies.filter(f => f.passed).length, mechanismFamiliesRequired: 7,
  atomicScenariosPassed: report.scenarios.filter(s => s.passedAtomic).length, atomicScenariosRequired: 22,
  commercialWorkloadsPassed: report.commercialWorkloads.filter(w => w.passed).length, commercialWorkloadsRequired: 3,
  flags, blockers: report.blockers, rows, processes, formalAttempts: 1, retries: 0, supplements: 0,
  inputsUnchangedDuringRun: true, originalReportReplayedExactly: true, officialTemplatePerformanceVerified: false,
  currentDllLongSessionVerified: false, newSamplingByThisAudit: false };
for (const file of ["canonical-mechanism-input.json", "canonical-mechanism-report.json", "godotjs-core-comparison.json",
  "godotjs-core-comparison.md", "orchestration-processes.json"]) {
  const absolute = path.join(run, file); evidenceFiles.set(absolute, sha(absolute));
}
for (const name of ["authorization.json", "formal-execution.json", "formal-before.json", "formal-qualified-inputs.json",
  "formal-resource-admission.json", "formal.stdout.log", "formal.stderr.log", "formal-attempt.json", "formal-authorization.json", "formal-process.json"])
  evidenceFiles.set(path.join(prepared, name), sha(path.join(prepared, name)));
assert.equal(fs.existsSync(output), false, "Do not replace an earlier audit"); fs.mkdirSync(output, { recursive: true });
const snapshot = [];
for (const [file, hash] of evidenceFiles) {
  const relative = rel(file), target = path.join(output, "measured-inputs", relative);
  fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
  assert.equal(sha(target), hash); snapshot.push({ originalPath: relative, sha256: hash, snapshotPath: rel(target) });
}
for (const file of ["docs/project/windows-v8-runtime-status.md", "docs/SKILL.md"]) {
  const original = path.join(root, file), expected = execution.before.files.find(r => r.path === file);
  assert.equal(sha(original), expected.sha256);
  const target = path.join(output, "measured-documents", file); fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(original, target, fs.constants.COPYFILE_EXCL);
  snapshot.push({ originalPath: file, sha256: expected.sha256, snapshotPath: rel(target), laterStatusUpdateAllowed: true });
}
function save(name, value) { fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + "\n", { flag: "wx" }); }
save("comparison.json", summary); save("evidence-snapshot.json", { passed: true, files: snapshot, largeRuntimeBinariesDuplicated: false });
const fmt = v => v.toFixed(4), ns = v => v.toFixed(3);
const lines = ["# b947 公开 GDExtension：正式 Windows V8 对照", "", "日期：2026-10-31（Asia/Shanghai）。", "",
  "**实测：测试完整执行，性能验收未通过。** 既有共同Host／V8、五对十业务进程、原25场景、5000计时值齐全；无重试、无补样。输入前后逐SHA一致，原报告复核相同。",
  "", "**由实测推导：** 18/25项耗时比及95%上界低于1。原7机制族通过6项、22原子项通过20项、3完整负载通过2项；Windows性能闭合为false。八闭合/允许标志均false。",
  "", "场景周转慢29.3945%，显式释放慢28.8458%，父节点销毁慢29.1976%，分别未过原门。对象生命周期族比值1.181089／上界1.199181，超过原1.05／1.10门。Signal比值1.049874，虽通过原1.05／1.10容差门，也不等于追平。",
  "", "下面比值＝GodotTSX耗时／GodotJS耗时，越低越好；上界是原固定种子、20,000次bootstrap的单侧95%上界。两侧绝对耗时各自直接由五份原sample.avgNs算几何均值，不由一个汇总反推另一侧。ns的单位为原场景定义的每次迭代；完整负载为逻辑帧/轮次，不能解释成单API成本。",
  "", "| 场景 | b947（ns/合同单位） | GodotJS（ns/合同单位） | 耗时比 | 95%上界 | 原单项预算 |", "|---|---:|---:|---:|---:|---|",
  ...rows.map(r => `| ${r.label} | ${ns(r.godottsxGeometricNs)} | ${ns(r.godotjsGeometricNs)} | ${fmt(r.ratio)} | ${fmt(r.upper95)} | ${r.passedBudget ? "通过" : "未通过"} |`),
  "", "单项预算通过不代表比GodotJS更快。原子项使用1.25／1.35防严重回退门；机制族及完整负载另有更严格门。本轮没有改预算。", "",
  "**实测的产物与范围：** release b94768dd058567001fb62759573d7d4f4fbdf22d425d375d292fe6f38089520e；共同Host b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9；双方V8 13.6.233.17。五份GodotTSX实测模式均为public-gdextension。10个不同的PID＋创建时间身份；Windows复用了一个PID，原Job/进程来源核验通过，不能仅用PID去重。",
  "", "run：`" + execution.runId + "`。正式入口07:20:42开始，07:43:15结束（北京时间）；其间包括原准入和报告步骤，不能当作业务耗时。",
  "", "**未验证：** 公开ABI某个具体步骤贡献多少差距、官方发布模板自身性能、本DLL长期资格。本轮未做c88a/b947受控A/B或新调用栈采样，不能把跨批次差额归给某个函数。原long-session:evidence-missing是长期未测，和四条性能blocker分别保留。",
  "", "功能仍可用官方Godot＋GDExtension部署；这次对照使用既有共同Host，不能冒称官方模板性能。普通方法、值运算和容器的实测优势不抵消对象回收/场景周转未达标。下一步应审查公开Object binding与销毁/回收的完整调用链；本批没有实施或授权新的Runtime优化，也没有追加测试。",
  "", "原始报告、输入和十份样本/来源/日志已逐SHA另存measured-inputs，映射见evidence-snapshot.json；原运行目录与大型DLL保留，未复制第二份大型Runtime。当前b947性能证据有效，但性能资格不通过。"
];
fs.writeFileSync(path.join(output, "b947-GodotJS完整对比.md"), lines.join("\n") + "\n", { flag: "wx" });
console.log(JSON.stringify({ passedAudit: true, performanceAcceptancePassed: summary.performanceAcceptancePassed,
  timingValues, faster, upperBelowOne, rows: rows.map(r => ({ name: r.name, ratio: r.ratio, upper: r.upper95 })), output: rel(output) }));
