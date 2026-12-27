#!/usr/bin/env node
"use strict";

// V8 分发 / StringName / 共享调用计划的非计时诊断。
//
// 目的：判定 V8 在热循环中是否真的进入 generated 的 Fast API C 函数。
// 只读取 test-probes 分发或缓存计数器，
// 不做任何计时、不产生性能样本、不消耗正式 benchmark 授权。
//
// 计数模式使用 test-probes；safety 模式分别验证 release/test-probes 的相同语义。

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");
const { createV8CallSafetySource } = require("./helpers/v8-call-safety-source.cjs");
const { createV8SessionLifetimeSource, createV8SessionLifetimeFixture } = require("./helpers/v8-session-lifetime-source.cjs");
const {
  BINDING_PLAN_ITERATIONS,
  createV8BindingPlanSource,
  createV8BindingPlanFixture,
  assertV8BindingPlanReport,
} = require("./helpers/v8-binding-plan-source.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const generatedChecks = path.join(root, ".generated-checks");
const args = process.argv.slice(2);
assert.ok(
  args.every(value => /^--mode=(?:node|vector3|string-name|safety|session|binding-plan|node-state-journal|receiver-turn-pin)$/u.test(value) ||
    /^--runtime=(?:release|test-probes)$/u.test(value) || /^--binding-profile=(?:compact|speed)$/u.test(value) ||
    value === "--direct-engine-calls"),
  "只接受已定义的 --mode、--runtime、--binding-profile 与 --direct-engine-calls。",
);
assert.ok(args.length <= 4 && new Set(args.map(value => value.split("=")[0])).size === args.length,
  "每个选项最多指定一次。");
const modeArgument = args.find(value => value.startsWith("--mode="))?.slice("--mode=".length);
const bindingProfile = args.find(value => value.startsWith("--binding-profile="))?.slice("--binding-profile=".length) || "compact";
const directEngineCalls = args.includes("--direct-engine-calls");
assert.ok(!directEngineCalls || bindingProfile === "speed",
  "--direct-engine-calls 只允许与 --binding-profile=speed 一起使用。");
const ITERATIONS = Number(process.env.GODOTTSX_FAST_API_DIAGNOSTIC_ITERATIONS || "200000");
// node        = 引擎对象标量方法（getChildCount / isInsideTree）
// vector3     = 值类型方法（normalized 返回对象、dot 返回 double）
// string-name = 任意用户 signal 名的有界 StringName 缓存
// binding-plan = 固定签名族与对象命中的结构/语义验收；使用独立前后快照
const MODE = String(modeArgument || process.env.GODOTTSX_FAST_API_DIAGNOSTIC_MODE || "node");
const RUNTIME = args.find(value => value.startsWith("--runtime="))?.slice("--runtime=".length) ||
  (["safety", "session", "binding-plan"].includes(MODE) ? "release" : "test-probes");
assert.ok(
  ["safety", "session", "binding-plan", "node-state-journal", "receiver-turn-pin"].includes(MODE) || RUNTIME === "test-probes",
  "计数诊断必须使用 test-probes；node-state-journal 的 compact 语义验收允许 release。",
);
const runRoot = path.join(
  generatedChecks,
  "v8-fast-api-dispatch-runs",
  `${process.pid}-${Date.now()}`,
);
const projectDir = path.join(runRoot, "project");
const evidenceDir = path.join(
  generatedChecks,
  MODE === "binding-plan" ? "v8-binding-plan" : MODE === "session" ? "v8-session-lifetime" : MODE === "safety" ? "v8-call-safety" :
    MODE === "string-name" ? "v8-string-name-cache" : MODE === "node-state-journal" ? "v8-node-state-journal" : MODE === "receiver-turn-pin" ? "v8-receiver-turn-pin" : "v8-fast-api-dispatch",
  ...(bindingProfile === "speed" ? ["speed"] : []),
  ...(directEngineCalls ? ["direct-engine-calls"] : []),
);
const runtimeArtifact = windowsV8RuntimeArtifactDefinition(root, {
  testProbes: RUNTIME === "test-probes",
  bindingProfile,
  directEngineCalls,
});
const runtimeDll = runtimeArtifact.artifactPath;
let sdkSourceManifest = null;
const sdkModules = [
  "godottsx/generated/godot.typed.generated.js",
  "godottsx/generated/godot.typed.ids.js",
  "godottsx/generated/godot.full.generated.js",
  "godottsx/generated/godot.full.ids.js",
  "godottsx/godot-typed-api.js",
  "godottsx/godot-typed-internal.js",
  "godottsx/godot-runtime-context.js",
  "godottsx/godot-native-containers.js",
  "godottsx/godot-variant-types.js",
];
assert.ok(fs.existsSync(runtimeDll), "所选 Windows Runtime DLL 不存在。");
assert.ok(["node", "vector3", "string-name", "safety", "session", "binding-plan", "node-state-journal", "receiver-turn-pin"].includes(MODE));
assert.ok(Number.isInteger(ITERATIONS) && ITERATIONS >= 1000, "迭代次数必须是不小于 1000 的整数。");

const freshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: runtimeDll,
  artifactLabel: runtimeArtifact.artifactLabel,
  requireProvenance: true,
  expectedBuild: runtimeArtifact.build,
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
assert.equal(freshness.fresh, true);
assert.equal(freshness.provenanceValid, true);
prepareProject(projectDir);
const godot = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost().commonHost.realPath;
const run = runGodot(godot, projectDir, "res://tests/headless_v8_fast_api_dispatch.gd");
const report = parseReport(run.output);

fs.mkdirSync(evidenceDir, { recursive: true });
const evidencePath = path.join(evidenceDir, ["safety", "session", "binding-plan", "node-state-journal", "receiver-turn-pin"].includes(MODE) ? `${RUNTIME}.json` : "latest.json");
fs.writeFileSync(path.join(runRoot, "output.log"), run.output, "utf8");
const evidence = {
  schema: MODE === "binding-plan" ? "godottsx-v8-binding-plan-diagnostic-v1" : MODE === "session" ? "godottsx-v8-session-lifetime-v1" : MODE === "safety" ? "godottsx-v8-call-safety-v1" : MODE === "node-state-journal" ? "godottsx-v8-node-state-journal-v1" : MODE === "receiver-turn-pin" ? "godottsx-v8-receiver-turn-pin-v1" : MODE === "string-name"
      ? "godottsx-v8-string-name-cache-diagnostic-v1" : "godottsx-v8-fast-api-dispatch-diagnostic-v2",
  generatedAt: new Date().toISOString(),
  formalBenchmark: false,
  timingClaim: null,
  note: "只检查调用语义与计数，不含任何计时结论。",
  iterations: MODE === "binding-plan" ? BINDING_PLAN_ITERATIONS : MODE === "session" ? null : MODE === "safety" ? 20000 : ITERATIONS,
  ...(MODE === "binding-plan" ? { coverage: {
    completeCodecCoverage: false,
    nativeWrapperMaterializationMeasured: false,
    identityColdHostLookupCounterKind: "structural-zero-source-absence-gate-required",
    note: "运行验证所列签名族和 identity 命中；未执行的 codec 不算闭合。native wrapper 冷物化与 Host lookup 缺席还需源码门佐证，不以不完整计数冒充全入口测量。",
  } } : {}),
  runtimeVariant: runtimeArtifact.artifactLabel,
  bindingProfile,
  directEngineCalls,
  mode: MODE,
  runtimeSha256: fileSha256(runtimeDll),
  hostSha256: fileSha256(godot),
  runtimeProvenance: JSON.parse(fs.readFileSync(freshness.provenance.provenancePath, "utf8")),
  sdkSourceManifest,
  command: run.command,
  exitStatus: run.status,
  spawnError: run.error,
  runRoot: path.relative(root, runRoot),
  // 阶段标记只定位异常边界，不测耗时，不改变任何负载或断言。
  stageTrace: run.output.split(/\r?\n/u)
    .filter(line => line.startsWith("fast_api_diagnostic_stage:"))
    .map(line => line.slice("fast_api_diagnostic_stage:".length)),
  report,
};
fs.writeFileSync(path.join(runRoot, "evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
fs.writeFileSync(
  evidencePath,
  `${JSON.stringify(evidence, null, 2)}\n`,
  "utf8",
);

assert.equal(run.status, 0, "诊断进程必须以退出码 0 结束。");
assert.ok(report !== null, "未解析到 fast_api_dispatch_report 行。");
assert.equal(report.ok, true, `诊断 fixture 报告失败：${JSON.stringify(report.failures || [])}`);
assert.doesNotMatch(run.output, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u,
  "非计时语义通过不能掩盖 Engine ERROR 或 teardown 泄漏。" );

const before = report.before || {};
const after = report.after || {};
const builtinCalls = Number(after.callBuiltinMethodCount || 0) - Number(before.callBuiltinMethodCount || 0);
const calls = Number(after.fastApiMethodCallCount || 0) - Number(before.fastApiMethodCallCount || 0);
const rejects = Number(after.fastApiMethodRejectCount || 0) - Number(before.fastApiMethodRejectCount || 0);
const cacheHits = Number(after.stringNameCacheHitCount || 0) - Number(before.stringNameCacheHitCount || 0);
const cacheMisses = Number(after.stringNameCacheMissCount || 0) - Number(before.stringNameCacheMissCount || 0);
const cacheEvictions = Number(after.stringNameCacheEvictionCount || 0) - Number(before.stringNameCacheEvictionCount || 0);
const jsCalls = Number(report.jsCallCount || 0);

console.log(`${MODE === "safety" ? "安全预热标量调用数（不含其他断言）" : "JS 侧发起的标量方法调用数"}: ${jsCalls}`);
if (RUNTIME === "test-probes") {
  console.log(`callBuiltinMethod callback 增量    : ${builtinCalls}`);
  console.log(`fastApiMethodCallCount 增量        : ${calls}`);
  console.log(`fastApiMethodRejectCount 增量      : ${rejects}`);
} else {
  console.log("release 不含 test-probes 分发计数器；不可将缺失字段解释为零次调用。");
}
if (MODE === "node" && jsCalls > 0) {
  console.log(`Fast API 进入率                    : ${(100 * calls / jsCalls).toFixed(2)}%`);
  console.log(`进入后拒绝比例（不是慢路径回退）   : ${calls > 0 ? (100 * rejects / calls).toFixed(2) + "%" : "不适用"}`);
}
if (MODE === "binding-plan") {
  const completionContract = require("./helpers/v8-owned-value-binding-plan-report.cjs").assertOwnedValueBindingPlanReport(report, RUNTIME, bindingProfile, directEngineCalls);
  console.log("owned_value_completion_counter_contract:" + JSON.stringify(completionContract));
  if (bindingProfile === "speed" && RUNTIME === "test-probes") {
    const validatedPinAdmissionReuse = Number(after.receiverTurnPinAdmissionReuseCount || 0) -
      Number(before.receiverTurnPinAdmissionReuseCount || 0);
    if (directEngineCalls) {
      // The optional direct scalar-argument adapter retains the old resolver.
      assert.ok(validatedPinAdmissionReuse > 0,
        `direct scalar callback validated turn-pin admission reuse=${validatedPinAdmissionReuse}`);
    }
    // 18.48 deliberately deletes the speculative scalar pin resolver. Its
    // counter is no longer proof of the new canonical path's pin use; the
    // original phase checker now requires exact receiver admission and paired
    // pin acquisition/release counts, with all native/error/GC checks retained.
    console.log(`legacy pin-resolver admission reuse (not canonical pin use): ${validatedPinAdmissionReuse}`);
  }
  console.log(`Windows V8 ${RUNTIME} 调用计划、identity 命中与转换语义验收通过（无计时）。`);
} else if (MODE === "safety" || MODE === "session") {
  if (MODE === "safety") {
    assert.deepEqual(report.healthCheck.checks, [
      "zeroArgFloatResult", "hotDisposedReceiver", "disposedBoolReceiver",
      "disposedFloatReceiver", "cascadeReceiverBeforeDrain",
      "cascadePropertyBeforeDrain", "cascadeArgumentBeforeDrain", "borrowedWrongClass",
      "nestedCascadeBeforeDrain", "synchronousEngineCallbacks",
      "conversionGenerationRevalidation", "replacementUnchanged",
      "builtinTagGetterStops", "builtinXGetterStops",
      "builtinTagStructuralFallbacks", "builtinGetterOrder",
    ]);
    assert.equal(report.healthCheck.callbacks, 256);
  } else {
    assert.equal(report.healthCheck.cancelledWrapper, true);
    assert.equal(report.healthCheck.jsOwnedCancelled, true);
    assert.equal(report.healthCheck.identityRollbackNoRepublish, true);
    assert.equal(report.healthCheck.lazyMetadata, true);
    assert.equal(report.healthCheck.ownerSignals, 1);
    assert.deepEqual([...report.sessionChecks].sort(), [
      ...["sync", "nested", "microtask", "toJSON", "getter"].flatMap(prefix =>
        ["dispose", "initialize", "prepare", "load", "reload"].map(operation => `${prefix}.${operation}`)),
      "native_free", "parent_free",
    ].sort());
  }
  if (RUNTIME === "test-probes") {
    assert.ok(Object.hasOwn(after, "fastApiMethodCallCount"));
    if (bindingProfile === "speed") {
      if (MODE === "safety") {
        assert.ok(calls > 0, "speed profile 热循环预热后必须进入 Fast API。");
      }
    } else {
      assert.equal(calls, 0, "compact 安全隔离期间不得进入 Fast API。");
    }
  }
  for (const key of ["activeRecordCount", "pendingNativeDestroyCount", "pendingGcReleaseCount",
    "pendingRefTransitionCount", "engineObjectHostLiveBindingCount"]) {
    assert.equal(Number(report.teardown[key]), 0, `teardown.${key}`);
  }
  assert.equal(report.restartInitialized, true);
  assert.equal(Number(report.restart.activeRecordCount), Number(before.activeRecordCount),
    "restart 只允许保留与初始化相同的 namespace record。");
  assert.equal(Number(report.restart.engineObjectHostLiveBindingCount), 0);
  assert.notEqual(report.restart.runtimeId, before.runtimeId);
  console.log(`Windows V8 ${RUNTIME} ${MODE} 调用安全负向用例通过（无计时）。`);
} else if (MODE === "node-state-journal") {
  assert.equal(report.healthCheck?.ok, true);
  assert.equal(report.cleanupCheck?.ok, true);
  assert.equal(Number(report.healthCheck?.retainedNodeCount), 65);
  assert.equal(Number(report.cleanupCheck?.cleanedNodeCount), 65);
  assert.equal(Number(report.teardown?.activeRecordCount), 0);
  assert.equal(Number(report.teardown?.pendingNativeDestroyCount), 0);
  assert.equal(Number(report.teardown?.pendingGcReleaseCount), 0);
  const journalKeys = [
    "nodeStateJournalCount", "nodeStateJournalActiveTurnDepth",
    "nodeStateJournalEnqueueCount", "nodeStateJournalNewbornEnqueueCount",
    "nodeStateJournalFlushCount",
    "nodeStateJournalCancelCount", "nodeStateJournalFallbackCount",
    "nodeStateJournalPressureScanCount", "nodeStateJournalPressureVisitedCount",
    "nodeStateJournalPressureRetiredCount",
  ];
  if (bindingProfile === "speed" && RUNTIME === "test-probes") {
    for (const key of journalKeys) assert.ok(Object.hasOwn(after, key), `speed snapshot missing ${key}`);
    assert.equal(Number(after.nodeStateJournalCount), 0);
    assert.equal(Number(after.nodeStateJournalActiveTurnDepth), 0);
    assert.ok(Number(after.nodeStateJournalEnqueueCount) - Number(before.nodeStateJournalEnqueueCount) >= 64);
    assert.ok(Number(after.nodeStateJournalNewbornEnqueueCount) -
      Number(before.nodeStateJournalNewbornEnqueueCount) >= 64);
    const flushed = Number(after.nodeStateJournalFlushCount) - Number(before.nodeStateJournalFlushCount);
    const retired = Number(after.nodeStateJournalPressureRetiredCount) - Number(before.nodeStateJournalPressureRetiredCount);
    assert.ok(retired >= 63, "65 attached children must retire redundant strong-root occupancy");
    assert.ok(flushed >= 1 && flushed + retired >= 64, "all admitted entries must reconcile");
    assert.equal(Number(after.nodeStateJournalFallbackCount) - Number(before.nodeStateJournalFallbackCount), 0);
    const orphan = report.journalOrphans;
    assert.equal(orphan?.result?.ok, true); assert.equal(Number(orphan?.result?.retainedNodeCount), 65);
    assert.equal(orphan?.cleanup?.ok, true); assert.equal(Number(orphan?.cleanup?.cleanedNodeCount), 65);
    const orphanDelta = key => Number(orphan.after[key]) - Number(orphan.before[key]);
    assert.equal(orphanDelta("nodeStateJournalPressureRetiredCount"), 0, "unattached roots must not retire early");
    assert.equal(orphanDelta("nodeStateJournalPressureScanCount"), 1, "failed pressure tail must scan only once");
    assert.equal(orphanDelta("nodeStateJournalPressureVisitedCount"), 64);
    assert.equal(orphanDelta("nodeStateJournalFlushCount"), 64);
    assert.ok(orphanDelta("nodeStateJournalFallbackCount") >= 1);
    assert.equal(Number(orphan.afterCleanup.nodeStateJournalCount), 0);
    assert.equal(Number(report.afterCleanup?.nodeStateJournalCount), 0);
    assert.equal(Number(report.afterCleanup?.nodeStateJournalActiveTurnDepth), 0);
    console.log("speed journal attached-pressure/unattached-cap/flush/cancel 语义通过（无计时）。");
  } else if (bindingProfile === "speed") {
    // These two live-state fields are production health data, not counters.
    // Speed release keeps the journal but erases the five test-probe counters;
    // treating this artifact as compact would assert the wrong ABI shape.
    for (const snapshot of [after, report.afterCleanup, report.teardown]) {
      for (const key of journalKeys.slice(0, 2)) {
        assert.ok(Object.hasOwn(snapshot || {}, key), `speed release snapshot missing ${key}`);
        assert.equal(Number(snapshot[key]), 0, `speed release must close ${key}`);
      }
      for (const key of journalKeys.slice(2)) {
        assert.equal(Object.hasOwn(snapshot || {}, key), false, `speed release must erase probe counter ${key}`);
      }
    }
    console.log("speed release journal 活动状态归零且测试计数已擦除，65 节点创建/清理语义通过（无计时）。");
  } else {
    for (const key of journalKeys) {
      assert.equal(Object.hasOwn(after, key), false, `compact release must not expose ${key}`);
      assert.equal(Object.hasOwn(report.afterCleanup || {}, key), false, `compact cleanup must not expose ${key}`);
    }
    console.log("compact release 未启用 speed-only Node state journal，仍完成同步语义回归（无计时）。");
  }
} else if (MODE === "receiver-turn-pin") {
  assert.equal(report.lifecycleTurn1?.ok, true, `lifecycle turn1 failed: ${JSON.stringify(report.lifecycleTurn1)}`);
  assert.equal(report.lifecycleTurn2?.ok, true, `lifecycle turn2 failed: ${JSON.stringify(report.lifecycleTurn2)}`);
  assert.equal(Number(report.lifecycleTurn1?.pinnedCount), 8);
  assert.equal(Number(report.lifecycleTurn2?.staleRejected), 8);
  assert.equal(Number(report.lifecycleTurn2?.staleAccepted), 0);
  assert.equal(Number(report.lifecycleTurn2?.freshCalls), 8);
  assert.equal(report.listTurn1?.ok, true, `list turn1 failed: ${JSON.stringify(report.listTurn1)}`);
  assert.equal(report.listTurn2?.ok, true, `list turn2 failed: ${JSON.stringify(report.listTurn2)}`);
  assert.equal(report.nestedOuter?.ok, true, `nested outer failed: ${JSON.stringify(report.nestedOuter)}`);
  assert.equal(report.nestedOuter?.innerOk, true);
  assert.equal(report.nestedFinal?.ok, true, `nested final failed: ${JSON.stringify(report.nestedFinal)}`);
  assert.equal(report.healthCheck?.ok, true);
  assert.equal(Number(report.healthCheck?.retainedNodeCount), 144);
  assert.equal(Number(report.healthCheck?.scalarCallCount), 144);
  assert.equal(Number(report.healthCheck?.replacementCount), 64);
  assert.equal(Number(report.healthCheck?.overflowCount), 16);
  assert.equal(Number(report.healthCheck?.liveAtOverflow), 80);
  assert.equal(Number(report.teardown?.activeRecordCount), 0);
  assert.equal(Number(report.teardown?.pendingNativeDestroyCount), 0);
  assert.equal(Number(report.teardown?.pendingGcReleaseCount), 0);
  if (bindingProfile === "speed" && RUNTIME === "test-probes") {
    const pinAcquire = Number(after.receiverTurnPinAcquireCount || 0) - Number(before.receiverTurnPinAcquireCount || 0);
    const pinReuse = Number(after.receiverTurnPinReuseCount || 0) - Number(before.receiverTurnPinReuseCount || 0);
    const pinFallback = Number(after.receiverTurnPinFallbackCount || 0) - Number(before.receiverTurnPinFallbackCount || 0);
    const pinRelease = Number(after.receiverTurnPinReleaseCount || 0) - Number(before.receiverTurnPinReleaseCount || 0);
    const pinPeak = Number(after.receiverTurnPinPeakCount || 0) - Number(before.receiverTurnPinPeakCount || 0);
    assert.ok(pinAcquire >= 64, `receiver pin acquire=${pinAcquire}`);
    assert.equal(pinFallback, 16, `80 simultaneously live records must overflow the 64-pin cap exactly 16 times, got ${pinFallback}`);
    assert.ok(pinPeak >= 64, `receiver pin peak=${pinPeak}`);
    assert.ok(pinRelease >= 64, `receiver pin release=${pinRelease}`);
    assert.ok(
      Number(after.recordReuseCount || 0) - Number(report.lifecycleTurn2Snapshot?.recordReuseCount || 0) >=
        Number(report.healthCheck?.overflowCount),
      "capacity workload must retain the existing recycle path for overflow records",
    );
    // pin -> free -> turn end -> next turn reuse:
    // turn1 pins+frees 8 records; after outermost turn those slots must return to
    // the existing free_list via try_recycle; turn2 allocates exactly 8 and must
    // observe them as generation>1 reuse (LIFO: recycled slots are free_list top).
    const turn1Reuse = Number(report.lifecycleTurn1Snapshot?.recordReuseCount || 0);
    const turn2Reuse = Number(report.lifecycleTurn2Snapshot?.recordReuseCount || 0);
    const lifecycleReuseDelta = turn2Reuse - turn1Reuse;
    // The lifecycle fixture runs on a fresh arena, so turn2's eight allocations
    // must consume the eight records released when turn1 pins were cleared.
    assert.equal(
      lifecycleReuseDelta,
      8,
      `pin->free->turn-end->next-turn reuse must recycle 8 pinned slots, got ${lifecycleReuseDelta}`,
    );
    assert.equal(
      Number(report.lifecycleTurn2Snapshot?.recordAllocationCount || 0),
      Number(report.lifecycleTurn1Snapshot?.recordAllocationCount || 0),
      "lifecycle turn2 must reuse records instead of allocating a new page",
    );
    assert.equal(Number(after.receiverTurnPinCount), Number(before.receiverTurnPinCount));
    assert.equal(Number(report.teardown?.receiverTurnPinCount || 0), 0);
    console.log(`receiver pin acquire/reuse/fallback/release/peak: ${pinAcquire}/${pinReuse}/${pinFallback}/${pinRelease}/${pinPeak}`);
    console.log(`lifecycle pin->free->turn-end->next-turn reuse delta: ${lifecycleReuseDelta}`);
    assert.equal(report.listTurn1?.ok, true, `list turn1 failed: ${JSON.stringify(report.listTurn1)}`);
    assert.equal(report.listTurn2?.ok, true, `list turn2 failed: ${JSON.stringify(report.listTurn2)}`);
    assert.equal(Number(report.listTurn2?.staleRejected), 4);
    assert.equal(Number(report.listTurn2?.staleAccepted), 0);
    assert.equal(Number(report.listTurn2?.liveOk), 4);
    assert.equal(Number(report.listTurn2?.liveFail), 0);
    const listReuse = Number(report.listTurn2Snapshot?.recordReuseCount || 0) -
      Number(report.listTurn1Snapshot?.recordReuseCount || 0);
    assert.equal(listReuse, 4, `list-integrity next-turn reuse must be 4, got ${listReuse}`);
    assert.equal(report.nestedOuter?.ok, true, `nested outer failed: ${JSON.stringify(report.nestedOuter)}`);
    assert.equal(report.nestedOuter?.innerOk, true);
    assert.equal(Number(report.nestedOuter?.staleAfterNested), 4);
    assert.equal(Number(report.nestedOuter?.pinCountAfterInner), 9,
      "inner turn end must not release outer+inner+control pins before outermost turn");
    assert.equal(report.nestedFinal?.ok, true, `nested final failed: ${JSON.stringify(report.nestedFinal)}`);
    const nestedReuse = Number(report.nestedFinalSnapshot?.recordReuseCount || 0) -
      Number(report.nestedOuterSnapshot?.recordReuseCount || 0);
    assert.equal(nestedReuse, 8, `nested outer+inner free reuse must be 8, got ${nestedReuse}`);
    console.log(`list-integrity reuse delta: ${listReuse}; nested reuse delta: ${nestedReuse}; pinCountAfterInner: ${report.nestedOuter?.pinCountAfterInner}`);
    console.log("speed JS-turn receiver pin capacity, fallback, outer-turn release, next-turn reuse, list integrity, nested turn and teardown 语义通过（无计时）。");
  } else {
    for (const key of ["receiverTurnPinCount", "receiverTurnPinAcquireCount", "receiverTurnPinReuseCount",
      "receiverTurnPinFallbackCount", "receiverTurnPinReleaseCount", "receiverTurnPinPeakCount"]) {
      assert.equal(Object.hasOwn(after, key), false, `${bindingProfile}/${RUNTIME} must not expose probe ${key}`);
      assert.equal(Object.hasOwn(report.teardown || {}, key), false, `${bindingProfile}/${RUNTIME} teardown must not expose probe ${key}`);
    }
    console.log(bindingProfile === "speed"
      ? "speed release pin 测试计数已擦除，容量/失效/重入/teardown 语义通过（无计时）。"
      : "compact release 未启用 speed-only JS-turn receiver pin，仍完成同步语义回归（无计时）。");
  }
} else if (MODE === "string-name") {
  assert.equal(report.healthCheck.arbitrarySignalCount, 513);
  assert.equal(jsCalls, 516);
  assert.equal(cacheHits, 2);
  assert.equal(cacheMisses, 514);
  assert.equal(cacheEvictions, 2);
  assert.equal(Number(after.stringNameCacheCapacity), 512);
  assert.equal(Number(after.stringNameCacheEntryCount), 512);
  assert.equal(Number(after.stringNameCacheLiveGlobalCount), 512);
  assert.equal(Number(report.teardown?.stringNameCacheEntryCount), 0);
  assert.equal(Number(report.teardown?.stringNameCacheLiveGlobalCount), 0);
  assert.equal(Number(report.restart?.stringNameCacheEntryCount), 0);
  assert.equal(Number(report.restart?.stringNameCacheLiveGlobalCount), 0);
  assert.equal(Number(report.restart?.stringNameCacheHitCount), 0);
  assert.equal(Number(report.restart?.stringNameCacheMissCount), 0);
  console.log(`StringName cache hit 增量         : ${cacheHits}`);
  console.log(`StringName cache miss 增量        : ${cacheMisses}`);
  console.log(`StringName cache eviction 增量    : ${cacheEvictions}`);
  console.log("结论：任意用户 signal 名共用 512 项 LRU；teardown 与 session restart 均为零残留。");
} else if (MODE === "vector3") {
  console.log(
    builtinCalls === 0
      ? "结论：Vector3.normalized/dot 由 full generated JS facade 本地执行，未进入 callBuiltinMethod callback。"
      : "结论：至少一个 Vector3 方法进入了 callBuiltinMethod callback；需按计数核对 facade 路由。",
  );
} else {
  console.log(
    calls === 0
      ? "结论：V8 在热循环中完全没有进入 generated Fast API C 函数。"
      : "结论：V8 确实进入了 Fast API C 函数；reject 只表示拒绝，不能当成慢路径回退计数。",
  );
}
if (MODE === "node-state-journal") {
  evidence.diagnosticCases = bindingProfile === "speed" && RUNTIME === "test-probes"
    ? {
      safepointFlush: Number(after.nodeStateJournalFlushCount || 0) - Number(before.nodeStateJournalFlushCount || 0) >= 1,
      attachedPressureRetired: Number(after.nodeStateJournalPressureRetiredCount || 0) - Number(before.nodeStateJournalPressureRetiredCount || 0) >= 63,
      capacityFallback: Number(report.journalOrphans?.after?.nodeStateJournalFallbackCount || 0) - Number(report.journalOrphans?.before?.nodeStateJournalFallbackCount || 0) >= 1,
      nativeFreeBeforeFlushObserved: Number(after.nativeDestroyCount || 0) - Number(before.nativeDestroyCount || 0) >= 1,
      noNodeStateQueryFailure: Number(after.nodeStateQueryFailureCount || 0) === Number(before.nodeStateQueryFailureCount || 0),
      teardownClearsJournal: Number(report.teardown?.activeRecordCount || 0) === 0 && Number(report.teardown?.engineObjectHostLiveBindingCount || 0) === 0,
    }
    : bindingProfile === "speed" ? {
      speedReleaseJournalClosed: [after, report.afterCleanup, report.teardown].every(snapshot =>
        Number(snapshot?.nodeStateJournalCount) === 0 && Number(snapshot?.nodeStateJournalActiveTurnDepth) === 0),
      probeCountersErased: !Object.hasOwn(after, "nodeStateJournalFlushCount"),
      teardownClearsBindings: Number(report.teardown?.activeRecordCount || 0) === 0 && Number(report.teardown?.engineObjectHostLiveBindingCount || 0) === 0,
    } : {
      compactSynchronousPath: !Object.hasOwn(after, "nodeStateJournalCount"),
      teardownClearsBindings: Number(report.teardown?.activeRecordCount || 0) === 0 && Number(report.teardown?.engineObjectHostLiveBindingCount || 0) === 0,
    };
  fs.writeFileSync(path.join(runRoot, "evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  fs.writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
}
console.log(`证据：${path.relative(root, evidencePath)}`);
console.log("本诊断只统计分发次数，不产生性能结论，也不消耗正式 benchmark 授权。");

function prepareProject(target) {
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, "project.godot"), minimalProjectFile(), "utf8");
  const extensionPath = path.join(target, "addons", "godottsx_runtime", "godottsx_runtime.gdextension");
  const loadedDll = path.join(
    target, "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll",
  );
  const extensionList = path.join(target, ".godot", "extension_list.cfg");
  const fixturePath = path.join(target, "tests", "headless_v8_fast_api_dispatch.gd");
  for (const filePath of [extensionPath, loadedDll, extensionList, fixturePath]) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  fs.writeFileSync(extensionPath, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(extensionList, "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n", "utf8");
  // 隔离项目没有 editor import；显式空缓存避免把仪器准备错误掩成语义通过。
  fs.writeFileSync(path.join(target, ".godot", "global_script_class_cache.cfg"), "list=[]\n", "utf8");
  fs.writeFileSync(fixturePath, fixtureSource(), "utf8");
  if (MODE === "session") {
    fs.writeFileSync(path.join(target, "tests/cancelled_node.gd"),
      'extends Node\nfunc _notification(what: int) -> void:\n  if what == NOTIFICATION_PREDELETE and get_meta("cancel", false):\n    cancel_free()\n', "utf8");
  }
  fs.copyFileSync(runtimeDll, loadedDll);
  assert.equal(fileSha256(loadedDll), fileSha256(runtimeDll));
  prepareBundle(target);
}

function prepareBundle(target) {
  const bundleDir = path.join(target, "bundle");
  sdkSourceManifest = writeCurrentV8Sdk(root, bundleDir, sdkModules, bindingProfile);
  fs.mkdirSync(bundleDir, { recursive: true });
  fs.writeFileSync(path.join(bundleDir, "entry.js"), entrySource(), "utf8");
  fs.writeFileSync(
    path.join(bundleDir, "godottsx.bundle.json"),
    `${JSON.stringify({
      name: "v8-fast-api-dispatch",
      entry: "entry.js",
      healthCheckFunction: "__godottsxFastApiDiagnostic",
      modules: ["entry.js", ...sdkModules],
      runtimeContract: "godottsx-jsenv-v1",
      supportedBackends: ["v8"],
    }, null, 2)}\n`,
    "utf8",
  );
}

function entrySource() {
  return [
    '"use strict";',
    'const ctx = require("./godottsx/godot-runtime-context.js");',
    'const api = require("./godottsx/godot-typed-api.js");',
    'const sdk = require("./godottsx/generated/godot.typed.generated.js");',
    '// SDK 的 index 通常负责这一步；本诊断只装最小模块图，所以自己装 bridge。',
    'ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());',
    '// full facade 在加载期安装 Vector2/Vector3 等 builtin prototype 方法。',
    'require("./godottsx/generated/godot.full.generated.js");',
    `const ITERATIONS = ${ITERATIONS};`,
    `const MODE = ${JSON.stringify(MODE)};`,
    MODE === "safety" ? createV8CallSafetySource() : "",
    MODE === "session" ? createV8SessionLifetimeSource() : "",
    MODE === "binding-plan" ? createV8BindingPlanSource() : "",
    '// bundle health check 只做模块与 full facade 安装检查。',
    'globalThis.__godottsxFastApiDiagnostic = function() {',
    '  return {',
    '    ok: typeof sdk.Node3D === "function" &&',
    '      typeof api.Vector3.prototype.normalized === "function" &&',
    '      typeof api.Vector3.prototype.dot === "function",',
    '  };',
    '};',
    MODE === "node-state-journal" ? [
      'const __nodeStateJournal = { root: null, nodes: [] };',
      'const __nodeStateJournalOrphans = [];',
      'function runNodeStateJournal() {',
      '  const root = new sdk.Node3D();',
      '  const cancelled = new sdk.Node3D();',
      '  root.addChild(cancelled);',
      '  root.removeChild(cancelled);',
      '  cancelled.free();',
      '  const nodes = [];',
      '  for (let index = 0; index < 65; index += 1) {',
      '    const child = new sdk.Node3D();',
      '    root.addChild(child);',
      '    nodes.push(child);',
      '  }',
      '  __nodeStateJournal.root = root;',
      '  __nodeStateJournal.nodes = nodes;',
      '  return { ok: true, cancelled: true, retainedNodeCount: nodes.length, expectedJournalCapacity: 64 };',
      '}',
      'function runNodeStateJournalCleanup() {',
      '  const state = __nodeStateJournal;',
      '  if (state.root === null) return { ok: true, cleanedNodeCount: 0 };',
      '  for (const node of state.nodes) {',
      '    state.root.removeChild(node);',
      '    node.free();',
      '  }',
      '  state.root.free();',
      '  const cleanedNodeCount = state.nodes.length;',
      '  state.root = null;',
      '  state.nodes = [];',
      '  return { ok: true, cleanedNodeCount };',
      '}',
      'function runNodeStateJournalOrphans() {',
      '  for (let i = 0; i < 65; i += 1) __nodeStateJournalOrphans.push(new sdk.Node3D());',
      '  return { ok: true, retainedNodeCount: __nodeStateJournalOrphans.length };',
      '}',
      'function runNodeStateJournalOrphansCleanup() {',
      '  const count = __nodeStateJournalOrphans.length;',
      '  for (const node of __nodeStateJournalOrphans) node.free();',
      '  __nodeStateJournalOrphans.length = 0;',
      '  return { ok: true, cleanedNodeCount: count };',
      '}',
    ].join("\n") : MODE === "receiver-turn-pin" ? [
      'const __pinLifecycle = { wrappers: [], pinnedCount: 8 };',
      'function runReceiverTurnPinLifecycleTurn1() {',
      '  const state = __pinLifecycle;',
      '  const pinned = [];',
      '  for (let index = 0; index < state.pinnedCount; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    pinned.push(node);',
      '    node.getChildCount();',
      '  }',
      '  state.wrappers = pinned.slice();',
      '  for (const node of pinned) node.free();',
      '  return { ok: true, phase: "turn1", pinnedCount: state.pinnedCount, scalarCallCount: state.pinnedCount };',
      '}',
      'function runReceiverTurnPinLifecycleTurn2() {',
      '  const state = __pinLifecycle;',
      '  const wrappers = state.wrappers || [];',
      '  const fresh = [];',
      '  let freshCalls = 0;',
      '  for (let index = 0; index < state.pinnedCount; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    node.getChildCount();',
      '    freshCalls += 1;',
      '    fresh.push(node);',
      '  }',
      '  let staleRejected = 0;',
      '  let staleAccepted = 0;',
      '  for (const wrapper of wrappers) {',
      '    try {',
      '      wrapper.getChildCount();',
      '      staleAccepted += 1;',
      '    } catch (error) {',
      '      staleRejected += 1;',
      '    }',
      '  }',
      '  for (const node of fresh) node.free();',
      '  state.wrappers = [];',
      '  return {',
      '    ok: staleRejected === wrappers.length && staleAccepted === 0 && freshCalls === state.pinnedCount,',
      '    phase: "turn2",',
      '    staleRejected,',
      '    staleAccepted,',
      '    staleTotal: wrappers.length,',
      '    freshCount: fresh.length,',
      '    freshCalls,',
      '  };',
      '}',
      'const __pinList = { wrappers: [], count: 8 };',
      'function runReceiverTurnPinListTurn1() {',
      '  const state = __pinList;',
      '  const nodes = [];',
      '  for (let index = 0; index < state.count; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    node.getChildCount();',
      '    nodes.push(node);',
      '  }',
      '  state.wrappers = nodes.slice();',
      '  let freed = 0;',
      '  for (let index = 0; index < state.count; index += 2) {',
      '    nodes[index].free();',
      '    freed += 1;',
      '  }',
      '  return { ok: true, phase: "list1", pinnedCount: state.count, freedCount: freed, liveCount: state.count - freed };',
      '}',
      'function runReceiverTurnPinListTurn2() {',
      '  const state = __pinList;',
      '  const wrappers = state.wrappers || [];',
      '  let staleRejected = 0;',
      '  let staleAccepted = 0;',
      '  let liveOk = 0;',
      '  let liveFail = 0;',
      '  for (let index = 0; index < wrappers.length; index += 1) {',
      '    try {',
      '      wrappers[index].getChildCount();',
      '      if (index % 2 === 0) staleAccepted += 1; else liveOk += 1;',
      '    } catch (error) {',
      '      if (index % 2 === 0) staleRejected += 1; else liveFail += 1;',
      '    }',
      '  }',
      '  const fresh = [];',
      '  for (let index = 0; index < 4; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    node.getChildCount();',
      '    fresh.push(node);',
      '  }',
      '  for (let index = 1; index < wrappers.length; index += 2) {',
      '    try { wrappers[index].free(); } catch (error) {}',
      '  }',
      '  for (const node of fresh) node.free();',
      '  state.wrappers = [];',
      '  return {',
      '    ok: staleRejected === 4 && staleAccepted === 0 && liveOk === 4 && liveFail === 0,',
      '    phase: "list2",',
      '    staleRejected, staleAccepted, liveOk, liveFail, freshCount: fresh.length,',
      '  };',
      '}',
      'function runReceiverTurnPinNestedOuter() {',
      '  const control = sdk.Engine.getMainLoop().getRoot().getNode("PinControl");',
      '  const pinned = [];',
      '  for (let index = 0; index < 4; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    node.getChildCount();',
      '    pinned.push(node);',
      '  }',
      '  for (const node of pinned) node.free();',
      '  control.emitSignal("pin_reenter");',
      '  const innerOk = control.getMeta("pin_reenter_ok") === true;',
      '  const pinCountAfterInner = Number(control.getMeta("pin_reenter_pin_count"));',
      // The outer re-entry itself is a generated-signature call on the
      // PinControl receiver (`emitSignal`).  Generic signature admission now
      // pins that receiver for the enclosing JS turn, in addition to the four
      // outer and four inner probe nodes.  Keep this exact count: accepting an
      // arbitrary positive value would hide an accidental pin leak or an ABA
      // admission.
      '  const pinCountHeld = pinCountAfterInner === 9 || !(pinCountAfterInner >= 0);',
      '  let staleAfterNested = 0;',
      '  for (const node of pinned) {',
      '    try { node.getChildCount(); } catch (error) { staleAfterNested += 1; }',
      '  }',
      '  globalThis.__pinNestedWrappers = pinned.slice();',
      '  return {',
      '    ok: innerOk && staleAfterNested === 4 && pinCountHeld,',
      '    phase: "nestedOuter",',
      '    outerPinned: 4,',
      '    innerOk,',
      '    staleAfterNested,',
      '    pinCountAfterInner,',
      '  };',
      '}',
      'function runReceiverTurnPinNestedInner() {',
      '  const nodes = [];',
      '  for (let index = 0; index < 4; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    node.getChildCount();',
      '    nodes.push(node);',
      '  }',
      '  for (const node of nodes) node.free();',
      '  return { ok: true, phase: "nestedInner", innerPinned: 4, innerFreed: 4 };',
      '}',
      'function runReceiverTurnPinNestedFinal() {',
      '  const wrappers = globalThis.__pinNestedWrappers || [];',
      '  let staleRejected = 0;',
      '  for (const wrapper of wrappers) {',
      '    try { wrapper.getChildCount(); } catch (error) { staleRejected += 1; }',
      '  }',
      '  const fresh = [];',
      '  for (let index = 0; index < 8; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    node.getChildCount();',
      '    fresh.push(node);',
      '  }',
      '  for (const node of fresh) node.free();',
      '  globalThis.__pinNestedWrappers = [];',
      '  return { ok: staleRejected === 4 && fresh.length === 8, phase: "nestedFinal", staleRejected, freshCount: fresh.length };',
      '}',
      'function runReceiverTurnPin() {',
      '  const pinned = [];',
      '  const replacements = [];',
      '  const overflow = [];',
      '  let scalarCallCount = 0;',
      '  for (let index = 0; index < 64; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    pinned.push(node);',
      '    scalarCallCount += 1;',
      '    node.getChildCount();',
      '  }',
      '  for (const node of pinned) node.free();',
      '  for (let index = 0; index < 64; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    replacements.push(node);',
      '    scalarCallCount += 1;',
      '    node.getChildCount();',
      '  }',
      // Keep all 64 replacement nodes alive while admitting the next 16.
      // Freeing them here would exercise dead-pin cleanup, not capacity
      // fallback, and would make the expected fallback count meaningless.
      '  for (let index = 0; index < 16; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    overflow.push(node);',
      '    scalarCallCount += 1;',
      '    node.getChildCount();',
      '  }',
      '  const liveAtOverflow = replacements.length + overflow.length;',
      '  for (const node of replacements) node.free();',
      '  for (const node of overflow) node.free();',
      '  return { ok: true, retainedNodeCount: pinned.length + replacements.length + overflow.length, scalarCallCount, replacementCount: replacements.length, overflowCount: overflow.length, liveAtOverflow };',
      '}',
    ].join("\n") : "",
    '// 热循环走 call_ts_instance 的正式入口，此时 bundle 已加载、bridge 已就绪。',
    'globalThis.__godottsxNativeDispatch = function(event) {',
    '  if (MODE === "session") return runSessionLifetime(event);',
    '  if (MODE === "binding-plan") return runBindingPlan(event);',
    '  const type = event && event.type;',
    '  if (MODE === "node-state-journal" && type === "godottsx.diagnostic.nodeStateJournal") {',
    '    try { return runNodeStateJournal(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "node-state-journal" && type === "godottsx.diagnostic.nodeStateJournalCleanup") {',
    '    try { return runNodeStateJournalCleanup(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "node-state-journal" && type === "godottsx.diagnostic.nodeStateJournalOrphans") {',
    '    try { return runNodeStateJournalOrphans(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "node-state-journal" && type === "godottsx.diagnostic.nodeStateJournalOrphansCleanup") {',
    '    try { return runNodeStateJournalOrphansCleanup(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "godottsx.diagnostic.receiverTurnPinLifecycleTurn1") {',
    '    try { return runReceiverTurnPinLifecycleTurn1(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "godottsx.diagnostic.receiverTurnPinLifecycleTurn2") {',
    '    try { return runReceiverTurnPinLifecycleTurn2(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "godottsx.diagnostic.receiverTurnPinListTurn1") {',
    '    try { return runReceiverTurnPinListTurn1(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "godottsx.diagnostic.receiverTurnPinListTurn2") {',
    '    try { return runReceiverTurnPinListTurn2(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "godottsx.diagnostic.receiverTurnPinNestedOuter") {',
    '    try { return runReceiverTurnPinNestedOuter(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "godottsx.diagnostic.receiverTurnPinNestedInner") {',
    '    try { return runReceiverTurnPinNestedInner(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "godottsx.diagnostic.receiverTurnPinNestedFinal") {',
    '    try { return runReceiverTurnPinNestedFinal(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "godottsx.diagnostic.receiverTurnPin") {',
    '    try { return runReceiverTurnPin(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "safety" && type === "godottsx.diagnostic.warmSafetyFastApi") {',
    '    try { return warmSafetyFastApiChunk(4000); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (type !== "godottsx.diagnostic.fastApiHotLoop") {',
    '    return { ok: false, error: "unhandled_event", type: String(type) };',
    '  }',
    '  try {',
    '    if (MODE === "safety") return runCallSafety();',
    '    if (MODE === "node-state-journal") return { ok: false, error: "node_state_journal_event_missing" };',
    '    if (MODE === "receiver-turn-pin") return { ok: false, error: "receiver_turn_pin_event_missing" };',
    '    if (MODE === "string-name") {',
    '      const node = new sdk.Node();',
    '      const names = [];',
    '      for (let index = 0; index <= 512; index += 1) {',
    '        const name = `godottsx_cache_signal_${index}`;',
    '        names.push(name);',
    '        node.addUserSignal(name);',
    '      }',
    '      for (let index = 0; index < 512; index += 1) node.emitSignal(names[index]);',
    '      node.emitSignal(names[0]);',
    '      node.emitSignal(names[512]);',
    '      node.emitSignal(names[0]);',
    '      node.emitSignal(names[1]);',
    '      node.free();',
    '      return { ok: true, arbitrarySignalCount: names.length, jsCallCount: 516 };',
    '    }',
    '    if (MODE === "vector3") {',
    '      // 每次迭代两次值类型方法调用；full facade 当前对这两个方法使用 JS 本地快路径。',
    '      const vector = new api.Vector3(3, 0, 4);',
    '      let sink = 0;',
    '      for (let index = 0; index < ITERATIONS; index += 1) {',
    '        const normalized = vector.normalized();',
    '        sink += Number(vector.dot(normalized));',
    '      }',
    '      return { ok: true, intSink: Math.round(sink), boolSink: 0, jsCallCount: ITERATIONS * 2 };',
    '    }',
    '    const node = new sdk.Node3D();',
    '    let intSink = 0;',
    '    let boolSink = 0;',
    '    for (let index = 0; index < ITERATIONS; index += 1) {',
    '      intSink += Number(node.getChildCount());',
    '      if (node.isInsideTree()) boolSink += 1;',
    '    }',
    '    node.free();',
    '    return { ok: true, intSink: intSink, boolSink: boolSink, jsCallCount: ITERATIONS * 2 };',
    '  } catch (error) {',
    '    return { ok: false, error: String(error && error.message ? error.message : error), partialChecks: globalThis.__godottsxCallSafetyProgress || [] };',
    '  }',
    '};',
    "",
  ].join("\n");
}

function createReceiverTurnPinFixture() {
  return [
    'func _pin_setup(runtime: GodotTSXRuntime) -> void:',
    '  pin_runtime = runtime',
    '  pin_control = Node.new()',
    '  pin_control.name = "PinControl"',
    '  pin_control.add_user_signal("pin_reenter")',
    '  pin_control.connect("pin_reenter", _pin_reenter)',
    '  root.add_child(pin_control)',
    '',
    'func _pin_reenter() -> void:',
    '  var before := _arena_snapshot(pin_runtime)',
    '  var result: Dictionary = pin_runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPinNestedInner", {})',
    '  var after := _arena_snapshot(pin_runtime)',
    '  pin_control.set_meta("pin_reenter_ok", result.get("ok", false) == true)',
    '  pin_control.set_meta("pin_reenter_pin_count", int(after.get("receiverTurnPinCount", -1)))',
    '  pin_control.set_meta("pin_reenter_reuse", int(after.get("recordReuseCount", 0)) - int(before.get("recordReuseCount", 0)))',
  ].join("\n");
}
function fixtureSource() {
  return `extends SceneTree

var failures: Array[String] = []
var lifecycle_turn1: Dictionary = {}
var lifecycle_turn2: Dictionary = {}
var lifecycle_turn1_snapshot: Dictionary = {}
var lifecycle_turn2_snapshot: Dictionary = {}
var list_turn1: Dictionary = {}
var list_turn2: Dictionary = {}
var list_turn1_snapshot: Dictionary = {}
var list_turn2_snapshot: Dictionary = {}
var nested_outer: Dictionary = {}
var nested_final: Dictionary = {}
var nested_outer_snapshot: Dictionary = {}
var nested_final_snapshot: Dictionary = {}
var journal_orphans: Dictionary = {}
var pin_control: Node = null
var pin_runtime: GodotTSXRuntime = null
const MANIFEST := "res://bundle/godottsx.bundle.json"
const DIAGNOSTIC_MODE := ${JSON.stringify(MODE)}

func _init() -> void:
  call_deferred("_run")

func _run() -> void:
  print("fast_api_diagnostic_stage:fixture-entry")
  var runtime := GodotTSXRuntime.new()
  runtime.name = "V8FastApiDispatch"
  root.add_child(runtime)
  print("fast_api_diagnostic_stage:runtime-constructed")
  runtime.initialize_runtime({
    "requestedEngine": "v8",
    "runtimePlatform": "windows",
    "dispatcherBackend": "native-typed-binding",
    "bundleName": "v8-fast-api-dispatch",
  })
  print("fast_api_diagnostic_stage:runtime-initialized")
  var engine_health: Dictionary = runtime.get_runtime_health().get("quickjs", {})
  if not bool(engine_health.get("initialized", false)) or String(engine_health.get("engine", "")) != "v8":
    failures.append("initialize")
    _finish(runtime, {}, {}, {}, {}, {}, {})
    return
  var before: Dictionary = {}
  print("fast_api_diagnostic_stage:bundle-loading")
  var loaded: Dictionary = runtime.load_bundle_manifest({
    "manifestPath": MANIFEST,
    "runtimePlatform": "windows",
    "requestedEngine": "v8",
    "dispatcherBackend": "native-typed-binding",
    "bundleName": "v8-fast-api-dispatch-sdk",
  })
  print("fast_api_diagnostic_stage:bundle-load-returned")
  if loaded.get("ok", false) != true:
    failures.append("bundle")
    _finish(runtime, before, {}, {}, loaded, {}, {})
    return
  before = _arena_snapshot(runtime)
  ${MODE === "session" ? "_session_setup(runtime)" : ""}
  if DIAGNOSTIC_MODE == "receiver-turn-pin":
    _pin_setup(runtime)

  # Run the isolated pin->free->turn-end->reuse probe before the capacity
  # workload.  Otherwise fallback records from the capacity workload can mask
  # a missing recycle retry for the pinned records.
  if DIAGNOSTIC_MODE == "receiver-turn-pin":
    lifecycle_turn1 = runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPinLifecycleTurn1", {})
    if lifecycle_turn1.get("ok", false) != true:
      failures.append("lifecycleTurn1")
    lifecycle_turn1_snapshot = _arena_snapshot(runtime)
    lifecycle_turn2 = runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPinLifecycleTurn2", {})
    if lifecycle_turn2.get("ok", false) != true:
      failures.append("lifecycleTurn2")
    lifecycle_turn2_snapshot = _arena_snapshot(runtime)

  if DIAGNOSTIC_MODE == "safety" and "${bindingProfile}" == "speed":
    var has_fast_probe := _arena_snapshot(runtime).has("fastApiMethodCallCount")
    var max_warm_rounds := 40 if has_fast_probe else 2
    for _w in range(max_warm_rounds):
      var prev_fast := int(_arena_snapshot(runtime).get("fastApiMethodCallCount", 0))
      var warm_res: Dictionary = runtime.call_ts_instance("godottsx.diagnostic.warmSafetyFastApi", {})
      if warm_res.get("ok", false) != true:
        failures.append("warmSafetyFastApi")
        break
      await process_frame
      if has_fast_probe and int(_arena_snapshot(runtime).get("fastApiMethodCallCount", 0)) - prev_fast >= 500:
        break

  print("fast_api_diagnostic_stage:hot-loop-enter")
  var health: Dictionary = ${MODE === "binding-plan" ? "_run_binding_plan(runtime)" : MODE === "node-state-journal" ? 'runtime.call_ts_instance("godottsx.diagnostic.nodeStateJournal", {})' : MODE === "receiver-turn-pin" ? 'runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPin", {})' : 'runtime.call_ts_instance("godottsx.diagnostic.fastApiHotLoop", {})'}
  print("fast_api_diagnostic_stage:hot-loop-returned")
  if health.get("ok", false) != true:
    failures.append("hotLoop")
  var after: Dictionary = _arena_snapshot(runtime)
  if DIAGNOSTIC_MODE == "receiver-turn-pin":
    list_turn1 = runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPinListTurn1", {})
    if list_turn1.get("ok", false) != true:
      failures.append("listTurn1")
    list_turn1_snapshot = _arena_snapshot(runtime)
    list_turn2 = runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPinListTurn2", {})
    if list_turn2.get("ok", false) != true:
      failures.append("listTurn2")
    list_turn2_snapshot = _arena_snapshot(runtime)
    nested_outer = runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPinNestedOuter", {})
    if nested_outer.get("ok", false) != true:
      failures.append("nestedOuter")
    nested_outer_snapshot = _arena_snapshot(runtime)
    nested_final = runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPinNestedFinal", {})
    if nested_final.get("ok", false) != true:
      failures.append("nestedFinal")
    nested_final_snapshot = _arena_snapshot(runtime)
  var cleanup: Dictionary = {}
  var after_cleanup: Dictionary = {}
  if DIAGNOSTIC_MODE == "node-state-journal":
    cleanup = runtime.call_ts_instance("godottsx.diagnostic.nodeStateJournalCleanup", {})
    if cleanup.get("ok", false) != true:
      failures.append("journalCleanup")
    after_cleanup = _arena_snapshot(runtime)
    journal_orphans["before"] = _arena_snapshot(runtime)
    journal_orphans["result"] = runtime.call_ts_instance("godottsx.diagnostic.nodeStateJournalOrphans", {})
    journal_orphans["after"] = _arena_snapshot(runtime)
    journal_orphans["cleanup"] = runtime.call_ts_instance("godottsx.diagnostic.nodeStateJournalOrphansCleanup", {})
    journal_orphans["afterCleanup"] = _arena_snapshot(runtime)
    if journal_orphans["result"].get("ok", false) != true or journal_orphans["cleanup"].get("ok", false) != true:
      failures.append("journalOrphans")
  ${MODE === "session" ? "_session_after(runtime)" : ""}
  print("fast_api_diagnostic_stage:cleanup-finish-enter")
  _finish(runtime, before, after, health, loaded, cleanup, after_cleanup)

func _arena_snapshot(runtime: GodotTSXRuntime) -> Dictionary:
  var stats: Dictionary = runtime.get_runtime_health().get("quickjs", {})
  return stats.get("typedObjectArena", {})

func _finish(runtime: GodotTSXRuntime, before: Dictionary, after: Dictionary, health: Dictionary, loaded: Dictionary, cleanup: Dictionary, after_cleanup: Dictionary) -> void:
  var teardown: Dictionary = {}
  var restart: Dictionary = {}
  var restart_initialized := false
  if runtime != null:
    runtime.dispose_runtime()
    teardown = _arena_snapshot(runtime)
    if DIAGNOSTIC_MODE in ["string-name", "safety", "session", "binding-plan"]:
      runtime.initialize_runtime({
        "requestedEngine": "v8",
        "runtimePlatform": "windows",
        "dispatcherBackend": "native-typed-binding",
        "bundleName": "v8-string-name-cache-restart",
      })
      restart = _arena_snapshot(runtime)
      restart_initialized = bool(runtime.get_runtime_health().get("quickjs", {}).get("initialized", false))
      runtime.dispose_runtime()
  var report := {
    "ok": failures.is_empty(),
    "failures": failures,
    "before": before,
    "after": after,
    "jsCallCount": health.get("jsCallCount", 0),
    "healthCheck": health,
    "lifecycleTurn1": lifecycle_turn1,
    "lifecycleTurn2": lifecycle_turn2,
    "lifecycleTurn1Snapshot": lifecycle_turn1_snapshot,
    "lifecycleTurn2Snapshot": lifecycle_turn2_snapshot,
    "listTurn1": list_turn1,
    "listTurn2": list_turn2,
    "listTurn1Snapshot": list_turn1_snapshot,
    "listTurn2Snapshot": list_turn2_snapshot,
    "nestedOuter": nested_outer,
    "nestedFinal": nested_final,
    "nestedOuterSnapshot": nested_outer_snapshot,
    "nestedFinalSnapshot": nested_final_snapshot,
    "cleanupCheck": cleanup,
    "afterCleanup": after_cleanup,
    "journalOrphans": journal_orphans,
    "bundleLoad": loaded,
    "teardown": teardown,
    "restart": restart,
    "restartInitialized": restart_initialized,
    "sessionChecks": ${MODE === "session" ? "lifetime_checks" : "[]"},
    "sessionReloadResult": ${MODE === "session" ? "lifetime_reload_result" : "{}"},
    "bindingPlanPhases": ${MODE === "binding-plan" ? "binding_plan_phases" : "{}"},
  }
  print("fast_api_dispatch_report:%s" % JSON.stringify(report))
  if runtime != null:
    root.remove_child(runtime)
    runtime.free()
  quit(0 if failures.is_empty() else 1)
${MODE === "session" ? createV8SessionLifetimeFixture() : ""}
${MODE === "binding-plan" ? createV8BindingPlanFixture() : ""}
${MODE === "receiver-turn-pin" ? createReceiverTurnPinFixture() : "func _pin_setup(runtime: GodotTSXRuntime) -> void:\n  pass\n"}
`;
}

function parseReport(output) {
  const match = /fast_api_dispatch_report:(\{[\s\S]*?\})\s*$/mu.exec(output);
  if (match === null) return null;
  try {
    return JSON.parse(match[1]);
  } catch (error) {
    return null;
  }
}

function minimalProjectFile() {
  return [
    "config_version=5",
    "",
    "[application]",
    "",
    'config/name="godottsx-v8-fast-api-dispatch"',
    'config/features=PackedStringArray("4.6")',
    "",
  ].join("\n");
}

function minimalGdextensionFile() {
  return [
    "[configuration]",
    "",
    'entry_symbol="godottsx_runtime_library_init"',
    "compatibility_minimum = 4.4",
    "",
    "[libraries]",
    "",
    'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"',
    'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"',
    "",
  ].join("\n");
}

function runGodot(executable, target, scriptPath) {
  const userHome = path.join(target, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const launch = require("./helpers/v8-validation-launch.cjs").prepareValidationLaunch({
    executable, args: ["--headless", "--path", target, "--script", scriptPath, "--quit-after", "600"], cwd: root});
  executable = launch.executable;
  const args = launch.args;
  const result = spawnSync(executable, args, {
    cwd: launch.cwd,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
      GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
      GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
      ...(MODE === "safety" ? { GODOTTSX_V8_FAST_API: "1" } : {}),
    },
    encoding: "utf8",
    timeout: 600000,
    windowsHide: true,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return {
    status: result.status,
    error: result.error ? { code: result.error.code, message: result.error.message } : null,
    output,
    command: {
      executable: executable.replace(/\\/gu, "/"),
      args: args.map(item => item.replace(/\\/gu, "/")),
      forcedFastApi: MODE === "safety" ? "1" : null,
      launchReceipt: launch.receipt || null,
    },
  };
}

function fileSha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
