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
const ITERATIONS = Number(process.env.JSBRADGE_FAST_API_DIAGNOSTIC_ITERATIONS || "200000");
// node        = 引擎对象标量方法（getChildCount / isInsideTree）
// vector3     = 值类型方法（normalized 返回对象、dot 返回 double）
// string-name = 任意用户 signal 名的有界 StringName 缓存
// binding-plan = 固定签名族与对象命中的结构/语义验收；使用独立前后快照
const MODE = String(modeArgument || process.env.JSBRADGE_FAST_API_DIAGNOSTIC_MODE || "node");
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
const sdkRoot = path.join(root, "godot-js-bridge-demo", "native-js", "basketball");
const sdkModules = [
  "jsbradge/generated/godot.typed.generated.js",
  "jsbradge/generated/godot.typed.ids.js",
  "jsbradge/generated/godot.full.generated.js",
  "jsbradge/generated/godot.full.ids.js",
  "jsbradge/godot-typed-api.js",
  "jsbradge/godot-typed-internal.js",
  "jsbradge/godot-runtime-context.js",
  "jsbradge/godot-native-containers.js",
  "jsbradge/godot-variant-types.js",
];
assert.ok(fs.existsSync(runtimeDll), "所选 Windows Runtime DLL 不存在。");
for (const modulePath of sdkModules) {
  assert.ok(fs.existsSync(path.join(sdkRoot, modulePath)), `SDK 模块不存在：${modulePath}`);
}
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
const godot = resolveCustomGodotExecutable();
const run = runGodot(godot, projectDir, "res://tests/headless_v8_fast_api_dispatch.gd");
const report = parseReport(run.output);

fs.mkdirSync(evidenceDir, { recursive: true });
const evidencePath = path.join(evidenceDir, ["safety", "session", "binding-plan", "node-state-journal", "receiver-turn-pin"].includes(MODE) ? `${RUNTIME}.json` : "latest.json");
fs.writeFileSync(path.join(runRoot, "output.log"), run.output, "utf8");
const evidence = {
  schema: MODE === "binding-plan" ? "jsbradge-v8-binding-plan-diagnostic-v1" : MODE === "session" ? "jsbradge-v8-session-lifetime-v1" : MODE === "safety" ? "jsbradge-v8-call-safety-v1" : MODE === "node-state-journal" ? "jsbradge-v8-node-state-journal-v1" : MODE === "receiver-turn-pin" ? "jsbradge-v8-receiver-turn-pin-v1" : MODE === "string-name"
      ? "jsbradge-v8-string-name-cache-diagnostic-v1" : "jsbradge-v8-fast-api-dispatch-diagnostic-v2",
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
  command: run.command,
  exitStatus: run.status,
  spawnError: run.error,
  runRoot: path.relative(root, runRoot),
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
  assertV8BindingPlanReport(report, RUNTIME, bindingProfile, directEngineCalls);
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
    assert.equal(calls, 0, "安全隔离期间不得进入 Fast API。");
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
    "nodeStateJournalEnqueueCount", "nodeStateJournalFlushCount",
    "nodeStateJournalCancelCount", "nodeStateJournalFallbackCount",
  ];
  if (bindingProfile === "speed" && RUNTIME === "test-probes") {
    for (const key of journalKeys) assert.ok(Object.hasOwn(after, key), `speed snapshot missing ${key}`);
    assert.equal(Number(after.nodeStateJournalCount), 0);
    assert.equal(Number(after.nodeStateJournalActiveTurnDepth), 0);
    assert.ok(Number(after.nodeStateJournalEnqueueCount) - Number(before.nodeStateJournalEnqueueCount) >= 64);
    assert.ok(Number(after.nodeStateJournalFlushCount) - Number(before.nodeStateJournalFlushCount) >= 64);
    assert.ok(Number(after.nodeStateJournalFallbackCount) - Number(before.nodeStateJournalFallbackCount) >= 1);
    assert.equal(Number(report.afterCleanup?.nodeStateJournalCount), 0);
    assert.equal(Number(report.afterCleanup?.nodeStateJournalActiveTurnDepth), 0);
    console.log("speed journal enqueue/flush/cancel/cap-fallback 语义通过（无计时）。");
  } else {
    for (const key of journalKeys) {
      assert.equal(Object.hasOwn(after, key), false, `compact release must not expose ${key}`);
      assert.equal(Object.hasOwn(report.afterCleanup || {}, key), false, `compact cleanup must not expose ${key}`);
    }
    console.log("compact release 未启用 speed-only Node state journal，仍完成同步语义回归（无计时）。");
  }
} else if (MODE === "receiver-turn-pin") {
  assert.equal(report.healthCheck?.ok, true);
  assert.equal(Number(report.healthCheck?.retainedNodeCount), 144);
  assert.equal(Number(report.healthCheck?.scalarCallCount), 144);
  assert.equal(Number(report.healthCheck?.replacementCount), 64);
  assert.equal(Number(report.healthCheck?.overflowCount), 16);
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
    assert.ok(pinFallback >= 1, `receiver pin fallback=${pinFallback}`);
    assert.ok(pinPeak >= 64, `receiver pin peak=${pinPeak}`);
    assert.ok(pinRelease >= 64, `receiver pin release=${pinRelease}`);
    assert.equal(
      Number(after.recordReuseCount || 0) - Number(before.recordReuseCount || 0),
      Number(report.healthCheck?.overflowCount),
      "only non-pinned overflow records may recycle before the outermost JS turn ends",
    );
    assert.equal(Number(after.receiverTurnPinCount), Number(before.receiverTurnPinCount));
    assert.equal(Number(report.teardown?.receiverTurnPinCount || 0), 0);
    console.log(`receiver pin acquire/reuse/fallback/release/peak: ${pinAcquire}/${pinReuse}/${pinFallback}/${pinRelease}/${pinPeak}`);
    console.log("speed JS-turn receiver pin capacity, fallback, outer-turn release and teardown 语义通过（无计时）。");
  } else {
    for (const key of ["receiverTurnPinCount", "receiverTurnPinAcquireCount", "receiverTurnPinReuseCount",
      "receiverTurnPinFallbackCount", "receiverTurnPinReleaseCount", "receiverTurnPinPeakCount"]) {
      assert.equal(Object.hasOwn(after, key), false, `compact release must not expose ${key}`);
      assert.equal(Object.hasOwn(report.teardown || {}, key), false, `compact teardown must not expose ${key}`);
    }
    console.log("compact release 未启用 speed-only JS-turn receiver pin，仍完成同步语义回归（无计时）。");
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
      safepointFlush: Number(after.nodeStateJournalFlushCount || 0) - Number(before.nodeStateJournalFlushCount || 0) >= 64,
      capacityFallback: Number(after.nodeStateJournalFallbackCount || 0) - Number(before.nodeStateJournalFallbackCount || 0) >= 1,
      nativeFreeBeforeFlushObserved: Number(after.nativeDestroyCount || 0) - Number(before.nativeDestroyCount || 0) >= 1,
      noNodeStateQueryFailure: Number(after.nodeStateQueryFailureCount || 0) === Number(before.nodeStateQueryFailureCount || 0),
      teardownClearsJournal: Number(report.teardown?.activeRecordCount || 0) === 0 && Number(report.teardown?.engineObjectHostLiveBindingCount || 0) === 0,
    }
    : {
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
  const extensionPath = path.join(target, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension");
  const loadedDll = path.join(
    target, "addons", "jsbradge_runtime", "bin", "windows", "release-v8", "jsbradge_runtime.dll",
  );
  const extensionList = path.join(target, ".godot", "extension_list.cfg");
  const fixturePath = path.join(target, "tests", "headless_v8_fast_api_dispatch.gd");
  for (const filePath of [extensionPath, loadedDll, extensionList, fixturePath]) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  fs.writeFileSync(extensionPath, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(extensionList, "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n", "utf8");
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
  for (const modulePath of sdkModules) {
    const destination = path.join(bundleDir, modulePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(sdkRoot, modulePath), destination);
  }
  fs.mkdirSync(bundleDir, { recursive: true });
  fs.writeFileSync(path.join(bundleDir, "entry.js"), entrySource(), "utf8");
  fs.writeFileSync(
    path.join(bundleDir, "jsbradge.bundle.json"),
    `${JSON.stringify({
      name: "v8-fast-api-dispatch",
      entry: "entry.js",
      healthCheckFunction: "__jsbradgeFastApiDiagnostic",
      modules: ["entry.js", ...sdkModules],
      runtimeContract: "jsbradge-jsenv-v1",
      supportedBackends: ["v8"],
    }, null, 2)}\n`,
    "utf8",
  );
}

function entrySource() {
  return [
    '"use strict";',
    'const ctx = require("./jsbradge/godot-runtime-context.js");',
    'const api = require("./jsbradge/godot-typed-api.js");',
    'const sdk = require("./jsbradge/generated/godot.typed.generated.js");',
    '// SDK 的 index 通常负责这一步；本诊断只装最小模块图，所以自己装 bridge。',
    'ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());',
    '// full facade 在加载期安装 Vector2/Vector3 等 builtin prototype 方法。',
    'require("./jsbradge/generated/godot.full.generated.js");',
    `const ITERATIONS = ${ITERATIONS};`,
    `const MODE = ${JSON.stringify(MODE)};`,
    MODE === "safety" ? createV8CallSafetySource() : "",
    MODE === "session" ? createV8SessionLifetimeSource() : "",
    MODE === "binding-plan" ? createV8BindingPlanSource() : "",
    '// bundle health check 只做模块与 full facade 安装检查。',
    'globalThis.__jsbradgeFastApiDiagnostic = function() {',
    '  return {',
    '    ok: typeof sdk.Node3D === "function" &&',
    '      typeof api.Vector3.prototype.normalized === "function" &&',
    '      typeof api.Vector3.prototype.dot === "function",',
    '  };',
    '};',
    MODE === "node-state-journal" ? [
      'const __nodeStateJournal = { root: null, nodes: [] };',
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
    ].join("\n") : MODE === "receiver-turn-pin" ? [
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
      '  for (const node of replacements) node.free();',
      '  for (let index = 0; index < 16; index += 1) {',
      '    const node = new sdk.Node3D();',
      '    overflow.push(node);',
      '    scalarCallCount += 1;',
      '    node.getChildCount();',
      '  }',
      '  for (const node of overflow) node.free();',
      '  return { ok: true, retainedNodeCount: pinned.length + replacements.length + overflow.length, scalarCallCount, replacementCount: replacements.length, overflowCount: overflow.length };',
      '}',
    ].join("\n") : "",
    '// 热循环走 call_ts_instance 的正式入口，此时 bundle 已加载、bridge 已就绪。',
    'globalThis.__jsbradgeNativeDispatch = function(event) {',
    '  if (MODE === "session") return runSessionLifetime(event);',
    '  if (MODE === "binding-plan") return runBindingPlan(event);',
    '  const type = event && event.type;',
    '  if (MODE === "node-state-journal" && type === "jsbradge.diagnostic.nodeStateJournal") {',
    '    try { return runNodeStateJournal(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "node-state-journal" && type === "jsbradge.diagnostic.nodeStateJournalCleanup") {',
    '    try { return runNodeStateJournalCleanup(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (MODE === "receiver-turn-pin" && type === "jsbradge.diagnostic.receiverTurnPin") {',
    '    try { return runReceiverTurnPin(); } catch (error) { return { ok: false, error: String(error && error.message ? error.message : error) }; }',
    '  }',
    '  if (type !== "jsbradge.diagnostic.fastApiHotLoop") {',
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
    '        const name = `jsbradge_cache_signal_${index}`;',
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
    '    return { ok: false, error: String(error && error.message ? error.message : error), partialChecks: globalThis.__jsbradgeCallSafetyProgress || [] };',
    '  }',
    '};',
    "",
  ].join("\n");
}

function fixtureSource() {
  return `extends SceneTree

var failures: Array[String] = []
const MANIFEST := "res://bundle/jsbradge.bundle.json"
const DIAGNOSTIC_MODE := ${JSON.stringify(MODE)}

func _init() -> void:
  call_deferred("_run")

func _run() -> void:
  var runtime := JsBradgeRuntime.new()
  runtime.name = "V8FastApiDispatch"
  root.add_child(runtime)
  runtime.initialize_runtime({
    "requestedEngine": "v8",
    "runtimePlatform": "windows",
    "dispatcherBackend": "native-typed-binding",
    "bundleName": "v8-fast-api-dispatch",
  })
  var engine_health: Dictionary = runtime.get_runtime_health().get("quickjs", {})
  if not bool(engine_health.get("initialized", false)) or String(engine_health.get("engine", "")) != "v8":
    failures.append("initialize")
    _finish(runtime, {}, {}, {}, {}, {}, {})
    return
  var before: Dictionary = {}
  var loaded: Dictionary = runtime.load_bundle_manifest({
    "manifestPath": MANIFEST,
    "runtimePlatform": "windows",
    "requestedEngine": "v8",
    "dispatcherBackend": "native-typed-binding",
    "bundleName": "v8-fast-api-dispatch-sdk",
  })
  if loaded.get("ok", false) != true:
    failures.append("bundle")
    _finish(runtime, before, {}, {}, loaded, {}, {})
    return
  before = _arena_snapshot(runtime)
  ${MODE === "session" ? "_session_setup(runtime)" : ""}
  var health: Dictionary = ${MODE === "binding-plan" ? "_run_binding_plan(runtime)" : MODE === "node-state-journal" ? 'runtime.call_ts_instance("jsbradge.diagnostic.nodeStateJournal", {})' : MODE === "receiver-turn-pin" ? 'runtime.call_ts_instance("jsbradge.diagnostic.receiverTurnPin", {})' : 'runtime.call_ts_instance("jsbradge.diagnostic.fastApiHotLoop", {})'}
  if health.get("ok", false) != true:
    failures.append("hotLoop")
  var after: Dictionary = _arena_snapshot(runtime)
  var cleanup: Dictionary = {}
  var after_cleanup: Dictionary = {}
  if DIAGNOSTIC_MODE == "node-state-journal":
    cleanup = runtime.call_ts_instance("jsbradge.diagnostic.nodeStateJournalCleanup", {})
    if cleanup.get("ok", false) != true:
      failures.append("journalCleanup")
    after_cleanup = _arena_snapshot(runtime)
  ${MODE === "session" ? "_session_after(runtime)" : ""}
  _finish(runtime, before, after, health, loaded, cleanup, after_cleanup)

func _arena_snapshot(runtime: JsBradgeRuntime) -> Dictionary:
  var stats: Dictionary = runtime.get_runtime_health().get("quickjs", {})
  return stats.get("typedObjectArena", {})

func _finish(runtime: JsBradgeRuntime, before: Dictionary, after: Dictionary, health: Dictionary, loaded: Dictionary, cleanup: Dictionary, after_cleanup: Dictionary) -> void:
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
    "cleanupCheck": cleanup,
    "afterCleanup": after_cleanup,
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
    'config/name="jsbradge-v8-fast-api-dispatch"',
    'config/features=PackedStringArray("4.6")',
    "",
  ].join("\n");
}

function minimalGdextensionFile() {
  return [
    "[configuration]",
    "",
    'entry_symbol="jsbradge_runtime_library_init"',
    "compatibility_minimum = 4.4",
    "",
    "[libraries]",
    "",
    'windows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"',
    'windows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"',
    "",
  ].join("\n");
}

function runGodot(executable, target, scriptPath) {
  const userHome = path.join(target, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const args = ["--headless", "--path", target, "--script", scriptPath, "--quit-after", "600"];
  const result = spawnSync(executable, args, {
    cwd: root,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
      JSBRADGE_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required",
      JSBRADGE_EXPECTED_RUNTIME_ENGINE: "v8",
      ...(MODE === "safety" ? { JSBRADGE_V8_FAST_API: "1" } : {}),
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
    },
  };
}

function fileSha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function resolveCustomGodotExecutable() {
  const candidates = [
    process.env.JSBRADGE_ENGINE_TYPED_HOST_GODOT_BIN,
    path.join(root, ".tools", "godot-4.6.2-src", "bin", "godot.windows.editor.x86_64.exe"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(found, "诊断只接受已构建的 Windows 自定义 Godot Engine Host。");
  return path.resolve(found);
}
