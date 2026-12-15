#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { scanRejectedTextFiles } = require("./helpers/repository-text-scan.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");

const expectedScriptNames = [
  "apply:godot-cpp-patches",
  "benchmark:windows-v8-canonical-mechanisms",
  "bootstrap:v8-backend",
  "build",
  "build:cross-platform-kit",
  "build:hotupdate-wasm-vm",
  "build:native-runtime-android-release-v8",
  "build:native-runtime-android-release-v8-speed",
  "build:native-runtime-linux-release",
  "build:native-runtime-macos-release",
  "build:native-runtime-web-release",
  "build:native-runtime-windows-release-v8",
  "build:native-runtime-windows-release-v8-test-probes",
  "build:native-runtime-windows-shipping-v8",
  "build:web-minigame-static-template",
  "build:windows-benchmark-evidence-extension",
  "build:windows-v8-canonical-common-host",
  "check",
  "create:godottsx-script",
  "download:runtime-binaries",
  "generate:engine-typed-host-signature-analysis",
  "generate:godot-full-api",
  "generate:godot-full-api-registry",
  "generate:godot-ptrcall-bindings",
  "generate:godot-typed-bindings",
  "generate:godot-typed-bindings:windows",
  "generate:godot-typed-fast-path",
  "godottsx",
  "package:alipay-minigame",
  "package:bilibili-minigame",
  "package:douyin-minigame",
  "package:honor-minigame",
  "package:huawei-minigame",
  "package:kuaishou-minigame",
  "package:meituan-minigame",
  "package:oppo-minigame",
  "package:qq-minigame",
  "package:sample-domestic-minigames",
  "package:sample-douyin-minigame",
  "package:sample-harmonyos-next",
  "package:sample-web-h5",
  "package:sample-wechat-minigame",
  "package:taobao-minigame",
  "package:vivo-minigame",
  "package:web-h5",
  "package:wechat-minigame",
  "package:xiaomi-minigame",
  "test",
  "test:android-v8-emulator",
  "test:android-v8-gdextension",
  "test:breakthrough-trifecta",
  "test:cross-platform-multithreading",
  "test:cross-platform-stage",
  "test:desktop-and-export-plugin",
  "test:developer-guide-patterns",
  "test:domestic-minigames",
  "test:douyin-devtools-runtime",
  "test:engine-object-host",
  "test:engine-object-host-arena",
  "test:engine-object-host-runtime",
  "test:engine-typed-host-full-property",
  "test:engine-typed-host-windows-stage",
  "test:full-stack-performance-optimizations",
  "test:godot-js-binding-profile",
  "test:godot-methodbind-ptrcall-binding-generation",
  "test:godot-methodbind-ptrcall-binding-metadata",
  "test:godot-methodbind-ptrcall-resolver",
  "test:godot-ptrcall-bindings",
  "test:godot-web-export",
  "test:harmonyos-next-native-jsvm",
  "test:high-performance-path-gates",
  "test:hotupdate-dual-vm",
  "test:minigame-13platform-hotupdate",
  "test:minigame-profiles-and-auditor",
  "test:minigame-remote-pck-cache",
  "test:mobile-shipping-and-jsc",
  "test:native-runtime-build-output-isolation",
  "test:project-doc-status",
  "test:release-resource-purity",
  "test:source-chinese-readability",
  "test:squash-the-creeps-3d",
  "test:ts2cpp-v2-il2cpp",
  "test:v8-backend-bootstrap",
  "test:v8-call-safety",
  "test:v8-compile-fixtures",
  "test:v8-const-method-refresh",
  "test:v8-container-receiver",
  "test:v8-container-receiver-speed",
  "test:v8-invocation-lease",
  "test:v8-kernel-bootstrap",
  "test:v8-method-route-reachability",
  "test:v8-multiclass-dynamic-slots",
  "test:v8-multithreading",
  "test:v8-native-call-profile",
  "test:v8-packed-typedarray-bridge",
  "test:v8-single-validated-receiver",
  "test:v8-speed-correctness",
  "test:v8-string-name-cache",
  "test:v8-wrapper-brand-separation",
  "test:web-h5",
  "test:web-minigame-stage",
  "test:wechat-devtools-runtime",
  "test:windows-v8-active-route",
  "test:windows-v8-commercial-security",
  "test:windows-v8-commonjs-script-instance-lifecycle",
  "test:windows-v8-development-stage",
  "test:windows-v8-generated-host-wrapperless",
  "test:windows-v8-generated-source-idempotence",
  "test:windows-v8-public-nontiming",
  "test:windows-v8-runtime-long-session",
  "test:windows-v8-runtime-reload-transaction",
  "test:windows-v8-runtime-soak",
  "test:windows-v8-runtime-stability",
  "test:zero-constraint-optimizations",
  "validate:v8-string-name-cache",
  "validate:windows-v8-canonical-admission",
  "validate:windows-v8-canonical-common-host",
  "verify:godot-cpp-patch",
];

assert.deepEqual(
  Object.keys(packageJson.scripts).sort(),
  expectedScriptNames,
  "package.json 只能暴露当前 Windows V8 构建、正确性门禁和唯一正式性能入口。",
);

const expectedDocs = [
  "docs/SKILL.md",
  "docs/project/editor-workflow-and-plugin-guide.md",
  "docs/project/godottsx-all25-surpass-godotjs-architecture-2026-11-23.md",
  "docs/project/godottsx-bounded-drain-formal-result-2026-11-12.md",
  "docs/project/godottsx-closed-native-call-record-retention-2026-11-19.md",
  "docs/project/godottsx-constructor-publication-address-proof-2026-11-19.md",
  "docs/project/godottsx-cross-platform-sync-architecture-2026-11-30.md",
  "docs/project/godottsx-final-architecture-and-handoff-2026-09-04.md",
  "docs/project/godottsx-godotjs-route-audit-2026-09-21.md",
  "docs/project/godottsx-handoff-scene-churn-2026-11-23.md",
  "docs/project/godottsx-host-call-telemetry-cost-model-2026-09-15.md",
  "docs/project/godottsx-hybrid-lifecycle-architecture-cost-model-2026-11-12.md",
  "docs/project/godottsx-layer1-layer3-design-cost-model-2026-09-04.md",
  "docs/project/godottsx-lifecycle-source-audit-2026-09-17.md",
  "docs/project/godottsx-method-call-boundary-cost-model-2026-09-15.md",
  "docs/project/godottsx-native-free-node-journal-2026-11-17.md",
  "docs/project/godottsx-native-object-sidecar-stack-2026-11-19.md",
  "docs/project/godottsx-native-variant-view-signal-design-2026-11-16.md",
  "docs/project/godottsx-node-journal-admission-2026-11-17.md",
  "docs/project/godottsx-node-safepoint-registration-2026-11-17.md",
  "docs/project/godottsx-persistent-scene-lifecycle-design-2026-11-18.md",
  "docs/project/godottsx-platform-assumption-verification-2026-09-04.md",
  "docs/project/godottsx-product-route-go-no-go-2026-09-03.md",
  "docs/project/godottsx-public-binding-association-cost-model-2026-10-31.md",
  "docs/project/godottsx-public-binding-ownership-cost-model-2026-10-31.md",
  "docs/project/godottsx-public-bound-constructor-cost-model-2026-11-10.md",
  "docs/project/godottsx-public-fresh-node-attach-cost-model-2026-11-11.md",
  "docs/project/godottsx-public-gdextension-direct-construct-cost-model-2026-11-01.md",
  "docs/project/godottsx-public-gdextension-formal-speed-result-2026-11-13.md",
  "docs/project/godottsx-public-gdextension-implementation-2026-10-30.md",
  "docs/project/godottsx-public-newborn-node-ancestry-cost-model-2026-11-10.md",
  "docs/project/godottsx-public-node-destroy-admission-2026-11-10.md",
  "docs/project/godottsx-public-raw-ptrcall-transport-cost-model-2026-11-10.md",
  "docs/project/godottsx-public-turn-pin-churn-cost-model-2026-11-11.md",
  "docs/project/godottsx-release-probe-erasure-cost-model-2026-09-17.md",
  "docs/project/godottsx-runtime-final-handoff-2026-09-03.md",
  "docs/project/godottsx-scene-churn-controlled-ab-2026-11-12.md",
  "docs/project/godottsx-scene-churn-node-argument-projection-design-2026-11-13.md",
  "docs/project/godottsx-scene-churn-sub1-whole-layer-design-2026-11-23.md",
  "docs/project/godottsx-scene-churn-whole-layer-removal-2026-11-23.md",
  "docs/project/godottsx-scene-owner-boundary-review-2026-11-19.md",
  "docs/project/godottsx-scene-phases-call-chain-analysis-2026-11-12.md",
  "docs/project/godottsx-stock-gdextension-feasibility-audit-2026-10-30.md",
  "docs/project/godottsx-strong-nonref-wrapper-policy-design-2026-11-14.md",
  "docs/project/godottsx-typed-signal-api-cost-model-2026-11-12.md",
  "docs/project/godottsx-v8-callable-input-slot-2026-11-17.md",
  "docs/project/godottsx-v8-native-variant-marker-cost-model-2026-10-02.md",
  "docs/project/godottsx-v8-turn-admission-cost-model-2026-10-02.md",
  "docs/project/godottsx-weak-node-construction-classification-2026-11-19.md",
  "docs/project/godottsx-windows-v8-commercial-security-architecture-2026-12-04.md",
  "docs/project/godottsx-windows-v8-handoff-2026-09-22.md",
  "docs/project/godottsx-windows-v8-script-instance-transport-2026-11-20.md",
  "docs/project/godottsx-windows-v8-value-fast-profile-design-2026-10-02.md",
  "docs/project/godottsx-zero-arg-borrowed-object-route-design-2026-11-23.md",
  "docs/project/godottsx-zero-arg-scalar-callback-route-2026-09-15.md",
  "docs/project/godottsx-zero-arg-scalar-carrier-cost-model-2026-09-16.md",
  "docs/project/godottsx-zero-arg-trusted-callback-cost-model-2026-09-16.md",
  "docs/project/windows-v8-object-lifecycle-architecture.md",
  "docs/project/windows-v8-performance-acceptance.md",
  "docs/project/windows-v8-runtime-status.md",
];
assert.deepEqual(
  walkFiles("docs").sort(),
  expectedDocs,
  "活动文档必须与当前项目事实、平台核验、成本模型及路线裁决/交接文档一一对应。",
);

const generatedDirectoryNames = readDirectoryNames(".generated").sort();
if (generatedDirectoryNames.length > 0) {
  assert.deepEqual(
    generatedDirectoryNames,
    ["godot-full-api-registry", "godot-typed-bindings", "godot-typed-fast-path"],
    ".generated 一旦存在，只能保存当前 API registry、typed bindings 与 fast-path 生成物。",
  );
}

assert.equal(packageJson.scripts.test, "npm run test:windows-v8-development-stage");
assert.match(
  packageJson.scripts["test:windows-v8-development-stage"],
  /npm run test:windows-v8-active-route/u,
);

validatePackageScriptClosure();
validateDefaultTestScope();
validateCurrentObjectHostSourceClosure();
validateFormalBenchmarkRouteClosure();
validateRejectedRouteResidue();
validateRepositoryRejectedRouteResidue().then(
  () => console.log("Windows V8 唯一活动主线门禁通过。"),
  error => { console.error(error); process.exitCode = 1; },
);

function validatePackageScriptClosure() {
  const scriptNames = new Set(Object.keys(packageJson.scripts));
  for (const [scriptName, command] of Object.entries(packageJson.scripts)) {
    for (const match of String(command).matchAll(/\bnpm run ([A-Za-z0-9:_-]+)/g)) {
      assert.equal(
        scriptNames.has(match[1]),
        true,
        `package.json 脚本引用不存在：${scriptName} -> ${match[1]}`,
      );
    }
    for (const match of String(command).matchAll(/\b(?:tests|tools)\/[A-Za-z0-9_./-]+\.(?:cjs|mjs|json|js|py)\b/g)) {
      assert.equal(
        fs.existsSync(path.join(root, match[0])),
        true,
        `package.json 文件引用不存在：${scriptName} -> ${match[0]}`,
      );
    }
  }
}

function validateDefaultTestScope() {
  const closure = collectScriptClosure(["test"]);
  for (const scriptName of closure) {
    const command = packageJson.scripts[scriptName];
    assert.doesNotMatch(
      `${scriptName} ${command}`,
      /(?:^|[^a-z])(?:android|wechat|douyin|ios|macos|javascriptcore|quickjs|jsc|web)(?:[^a-z]|$)/i,
      `默认测试闭包只能构建和验证 Windows V8：${scriptName}`,
    );
  }
}

function validateCurrentObjectHostSourceClosure() {
  const runtimeSources = read("native/godottsx_runtime/build/scons/runtime_sources.py");
  const buildTool = read("tools/native-runtime-build-toolchain/build-windows-v8.cjs");
  const buildDescriptor = read("tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
  const workload = readJson("tools/windows-v8-canonical-commercial/workload-contract-public-gdextension.json");

  for (const source of [
    "core/godottsx_engine_object_host_client.cpp",
    "backends/v8/v8_typed_object_arena.cpp",
    "backends/v8/v8_typed_bindings.cpp",
  ]) {
    assert.match(runtimeSources, new RegExp(escapeRegExp(source)));
  }
  assert.match(runtimeSources, /core\/godottsx_engine_typed_host_client\.cpp/u);
  assert.match(buildDescriptor, /lifetimeBackend: "public-gdextension-v1"/u);
  assert.equal(workload.runtime.lifetimeBackend, "public-gdextension-v1");
  assert.equal(workload.runtime.typedHostMode, "public-gdextension");
  assert.equal(workload.sampling.singleFormalProcessPerEngine, true);
  assert.equal(workload.sampling.rawTimingRequired, true);
  assert.equal(workload.sampling.requireArtifactProvenance, true);
  assert.deepEqual(
    Object.keys(workload.sampling).sort(),
    [
      "commonGodotHostPathOverridesEnabled",
      "commonGodotHostTarget",
      "commonGodotHostVersion",
      "processPairs",
      "rawTimingRequired",
      "requireArtifactProvenance",
      "sampleRounds",
      "singleFormalProcessPerEngine",
      "warmupRounds",
    ].sort(),
  );
  assert.doesNotMatch(
    `${buildTool}\n${runtimeSources}`,
    /--(?:expected-)?lifetime-backend|GODOTTSX_LIFETIME_BACKEND/u,
    "Windows V8 构建不能暴露生命周期路线选择参数。",
  );
}

function validateFormalBenchmarkRouteClosure() {
  const runner = read("tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs");
  const evidenceHeader = read("native/godottsx_benchmark_evidence/src/godottsx_benchmark_evidence.h");
  const evidenceSource = read("native/godottsx_benchmark_evidence/src/godottsx_benchmark_evidence.cpp");
  const godotJsRunner = read("tools/windows-v8-benchmark-core/godotjs-runner.cjs");
  const godottsxRunner = read("tools/windows-v8-benchmark-core/godottsx-runner.cjs");
  const canonicalReportWriter = read("tools/windows-v8-canonical-commercial/report-writer.cjs");
  const workload = readJson("tools/windows-v8-canonical-commercial/workload-contract.json");

  assert.equal(
    packageJson.scripts["validate:windows-v8-canonical-admission"],
    "node tools/windows-v8-canonical-commercial/validate-admission.cjs",
    "统一准入必须通过 profile-aware 的非计时入口。",
  );
  const admissionSource = fs.readFileSync(path.join(root, "tools/windows-v8-canonical-commercial/validate-admission.cjs"), "utf8");
  const canonicalEntrySource = fs.readFileSync(path.join(root, "tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs"), "utf8");
  assert.match(admissionSource, /inspectCanonicalAdmission\(options\)/);
  assert.doesNotMatch(admissionSource, /runWindowsBenchmark\(|runCommonHostMechanisms\(/);
  const inspectSource = canonicalEntrySource.slice(canonicalEntrySource.indexOf("function inspectCanonicalAdmission("));
  assert.ok(inspectSource.indexOf("captureRuntime(") >= 0 &&
    inspectSource.indexOf("assertNativeRuntimeArtifactFresh(") > inspectSource.indexOf("captureRuntime(") &&
    inspectSource.indexOf("assertNativeRuntimeArtifactFresh(") < inspectSource.indexOf("validateCommonHostFreshness("),
    "先验证所选发版库和探针库，再验证对比宿主");
  assert.ok(inspectSource.indexOf("validateCommonHostFreshness(") < inspectSource.indexOf("captureV8BuildVersions("),
    "版本资格必须建立在已经验证的宿主与 Runtime 产物上");

  assert.equal((runner.match(/runWindowsBenchmark\s*\(\s*\{/gu) || []).length, 1);
  assert.doesNotMatch(
    runner,
    /batch-count|prior-input|priorInput|combineCanonicalInputs|mechanismSampleDistributionObservations|SAMPLE_P95_P50/u,
    "正式性能入口不得恢复追加采样、波动筛选或多批线路。",
  );
  assert.doesNotMatch(
    `${evidenceHeader}\n${evidenceSource}\n${godotJsRunner}\n${godottsxRunner}`,
    /measure_native_node3d|nativeObjectLifecycleControl|BENCHMARK_MAX_SAMPLE_ROUNDS|BENCHMARK_ITERATION_MULTIPLIER/u,
    "正式性能链不得恢复 native 控制微基准、可变采样轮次或迭代倍率。",
  );
  assert.doesNotMatch(
    `${godotJsRunner}\n${godottsxRunner}`,
    /require\.main\s*===\s*module|case "--run"|stock-gdextension/u,
    "两侧 core runner 只能由唯一 canonical 入口调用，不得保留直接采样 CLI 或 stock 执行模式。",
  );
  assert.equal(workload.sampling.processPairs, 5);
  assert.match(runner, /longSession:\s*null/u);
  assert.match(canonicalReportWriter, /windowsCanonicalPerformanceClosed/u);
  assert.match(
    canonicalReportWriter,
    /windowsCanonicalCommercialClosed\s*=\s*[\s\S]*longSessionAbsoluteMemoryClosed/u,
    "正式性能入口不得把缺失的长会话证据伪装成商业闭合。",
  );
  assert.deepEqual(workload.budgets.objectDomainParity, {
    geometricMeanMaximum: 1.05,
    bootstrapUpperMaximum: 1.1,
  });
  assert.deepEqual(workload.budgets.structuralAdvantage, { bootstrapLowerMinimum: 1.2 });
  assert.deepEqual(workload.budgets.containerAdvantage, { bootstrapLowerMinimum: 1.05 });
  assert.equal(
    Object.prototype.hasOwnProperty.call(workload.budgets, "lifecycleSpeedup"),
    false,
    "生命周期 family 领先 20% 的门禁已被判定不可满足，不得复活。",
  );
  assert.deepEqual(
    workload.mechanismFamilies.find(item => item.id === "object_lifecycle"),
    {
      id: "object_lifecycle",
      budget: "objectDomainParity",
      coreScenarios: [
        "object_create_free",
        "object_return_first_materialization",
        "object_identity_cache_hit",
        "object_explicit_free",
        "node_parent_destroy",
      ],
    },
  );
}

function validateRejectedRouteResidue() {
  const rejectedPaths = [
    "docs/superpowers",
    "for-ai/superpowers-workflow.md",
    "tools/godotjs-direct-benchmark",
    "tools/godot-commercial-benchmark",
    "tools/high-performance-benchmark",
    "tools/commercial-gdscript-boundary",
    "tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs",
    "tests/commercial-gdscript-boundary-regression.cjs",
    "tests/web-commercial-gdscript-free-runtime-regression.cjs",
    "tests/native-runtime-build-toolchain-regression.cjs",
    "tests/web-native-runtime-artifact-chain-regression.cjs",
    ".generated-checks/native-runtime-build-toolchain",
    "tests/run-godot-v8-benchmark-provenance-validation.cjs",
    "tools/commercial-final-acceptance-report",
    "tools/validate-superpowers-workflow",
    "puerts",
    "godot-js-bridge-demo/scenes/main.tscn",
    "godot-js-bridge-demo/scripts/main_scene.gd",
    "godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd",
    "godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd",
    "godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd",
    "godot-js-bridge-demo/scripts/bridge/editor_ts_host_client.gd",
    "godot-js-bridge-demo/addons/godottsx_runtime/js_script_component.gd",
    "native/godottsx_runtime/core/godottsx_generic_binding_registry.cpp",
    "native/godottsx_runtime/core/godottsx_generic_binding_registry.h",
    "native/godottsx_runtime/core/godottsx_generic_variant_codec.cpp",
    "native/godottsx_runtime/core/godottsx_generic_variant_codec.h",
    "native/godottsx_runtime/core/native_godot_object_store.cpp",
    "native/godottsx_runtime/core/native_godot_object_store.h",
    "native/godottsx_runtime/generated/godot_generic_bindings.cpp",
    "native/godottsx_runtime/generated/godot_generic_bindings.h",
    ".generated-checks/godot-cpp-lifetime-direct-link",
    ".generated-checks/godot-cpp-lifetime-listener",
    ".generated-checks/windows-v8-wrapped-direct-link",
    ".generated-checks/windows-v8-legacy",
    ".generated-checks/native-runtime-object-host-candidate",
    ".generated-checks/windows-v8-runtime-reload-transaction-object-host-candidate",
    ".generated-checks/windows-v8-canonical-commercial/common-host-aa-v2",
    ".generated-checks/windows-v8-benchmark-registration-preflight",
  ];
  for (const relativePath of rejectedPaths) {
    assert.equal(
      fs.existsSync(path.join(root, relativePath)),
      false,
      `已否决路线残留不得重新出现：${relativePath}`,
    );
  }

  const activeImplementationRoots = [
    "native/godottsx_runtime/core",
    "native/godottsx_runtime/backends/v8",
    "native/godottsx_runtime/build",
    "native/godottsx_benchmark_evidence/src",
    "tools/engine-typed-host-build",
    "tools/native-runtime-build-toolchain",
    "tools/windows-v8-benchmark-core",
    "tools/windows-v8-canonical-commercial",
    "tools/windows-v8-runtime-validation",
  ];
  const activeImplementation = activeImplementationRoots
    .flatMap(relativePath => walkTextFiles(relativePath))
    .map(relativePath => read(relativePath))
    .join("\n");
  validateIgnoredEvidenceRetention(activeImplementation);
  assert.doesNotMatch(
    activeImplementation,
    /InstanceBindingLifetimeInterest|instance[_-]?binding[_-]?lifetime[_-]?interest|(?:lifetime|binding)[_-]?(?:listener|observer|pin)|direct[_-]?link|object[_-]?db[_-]?sidecar|native_godot_object_store|papi[_-]?dispatch|web_papi_dispatcher|json[_-]?dispatch|gdscript[_-]?(?:fallback|dispatch)|runGodotTSXRegistrationPreflight|GODOTTSX_WINDOWS_V8_PREFLIGHT_ONLY|--(?:preflight-only|skip-import|import-godot-bin)|GODOTTSX_(?:WINDOWS_V8|GODOTJS)_BENCHMARK_SCENARIOS|selectedScenarioNames|scenarioFilter|stock-gdextension|GodotJsDirectComparison|finalGodotJs/iu,
    "活动实现不得重新引入 ABI 4、listener/observer、direct-link、ObjectDB sidecar、PAPI/JSON 或 GDScript fallback 路线。",
  );
}

function validateIgnoredEvidenceRetention(activeImplementation) {
  // artifacts/ 仅是忽略的本地证据，不得成为被跟踪的产物或第二活动入口。
  const pathReference = /(?:^|[\s\\/"'`])artifacts(?:[\\/]|["'`]\s*[,\)\]])/u;
  function assertEvidenceBoundary(state) {
    assert.equal(state.ignored, true, "本地证据根必须由 Git 忽略。");
    assert.deepEqual(state.trackedPaths, [], "本地证据不得进入受跟踪产品树。");
    assert.deepEqual(state.unignoredPaths, [], "本地证据不得有取消忽略的活动文件。");
    assert.doesNotMatch(state.productEntries, pathReference, "产品或包脚本不得引用本地证据路径。");
  }
  const valid = { ignored: true, trackedPaths: [], unignoredPaths: [], productEntries: "" };
  assertEvidenceBoundary(valid);
  for (const patch of [
    { ignored: false }, { trackedPaths: ["artifacts/runtime.cpp"] },
    { unignoredPaths: ["artifacts/entry.cjs"] },
    { productEntries: 'require("../artifacts/runtime.cjs")' },
    { productEntries: 'path.join(root, "artifacts", "runtime")' },
    { productEntries: "node artifacts/another-benchmark.cjs" },
  ]) assert.throws(() => assertEvidenceBoundary({ ...valid, ...patch }));
  assertEvidenceBoundary({ ...valid, productEntries: 'assertPlainObject(input.artifacts, "input.artifacts")' });

  if (!fs.existsSync(path.join(root, "artifacts"))) return;
  assert.equal(fs.lstatSync(path.join(root, "artifacts")).isDirectory(), true,
    "本地证据根不得是文件或指向产品树的链接。");
  const git = args => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr || `Git 证据边界检查失败：${args.join(" ")}`);
    return result.stdout;
  };
  git(["check-ignore", "--quiet", "--no-index", "--", "artifacts/.godottsx-evidence-boundary-probe"]);
  const paths = text => text.split("\0").filter(Boolean);
  assertEvidenceBoundary({ ignored: true,
    trackedPaths: paths(git(["ls-files", "-z", "--", "artifacts/"])),
    unignoredPaths: paths(git(["ls-files", "--others", "--exclude-standard", "-z", "--", "artifacts/"])),
    productEntries: Object.values(packageJson.scripts).join("\n") + "\n" + activeImplementation });
}

async function validateRepositoryRejectedRouteResidue() {
  const allowedDecisionRecords = new Set([
    "SKILL.md",
    "docs/project/godottsx-cross-platform-sync-architecture-2026-11-30.md",
    "docs/project/godottsx-final-architecture-and-handoff-2026-09-04.md",
    "docs/project/godottsx-layer1-layer3-design-cost-model-2026-09-04.md",
    "docs/project/godottsx-platform-assumption-verification-2026-09-04.md",
    "docs/project/godottsx-product-route-go-no-go-2026-09-03.md",
    "docs/project/godottsx-runtime-final-handoff-2026-09-03.md",
    "docs/project/godottsx-windows-v8-handoff-2026-09-22.md",
    "docs/project/godottsx-godotjs-route-audit-2026-09-21.md",
    "docs/project/godottsx-handoff-scene-churn-2026-11-23.md",
    "docs/project/godottsx-stock-gdextension-feasibility-audit-2026-10-30.md",
    "docs/project/windows-v8-object-lifecycle-architecture.md",
    "docs/project/windows-v8-performance-acceptance.md",
    "docs/project/windows-v8-runtime-status.md",
    "tests/engine-typed-host-regression.cjs",
    "tests/native-runtime-artifact-freshness-gate-regression.cjs",
    "tests/project-doc-status-regression.cjs",
    "tests/windows-v8-active-route-regression.cjs",
    "tests/windows-v8-benchmark-core-regression.cjs",
    "tests/windows-v8-benchmark-godotjs-runner-regression.cjs",
    "tests/windows-v8-benchmark-godottsx-runner-regression.cjs",
    "tests/windows-v8-canonical-common-host-mechanism-runner-regression.cjs",
  ]);
  const repositoryRoots = [
    "native",
    "tools",
    "tests",
    "docs",
    "js-core",
    "src",
    "godot-js-bridge-demo",
    "sample-game",
    "mini-game-host",
    "wechat-host",
    "douyin-host",
  ];
  const rejectedPattern = /InstanceBindingLifetimeInterest|instance[_-]?binding[_-]?lifetime[_-]?interest|(?:lifetime|binding)[_-]?(?:listener|observer|pin)|direct[_-]?link|object[_-]?db[_-]?sidecar|native_godot_object_store|papi[_-]?dispatch|web_papi_dispatcher|papiVisualDemoTickCount|json[_-]?dispatch|gdscript[_-]?(?:fallback|dispatch)|runGodotTSXRegistrationPreflight|GODOTTSX_WINDOWS_V8_PREFLIGHT_ONLY|--(?:preflight-only|skip-import|import-godot-bin)|GODOTTSX_(?:WINDOWS_V8|GODOTJS)_BENCHMARK_SCENARIOS|selectedScenarioNames|scenarioFilter|stock-gdextension|godotjs[-_ ]direct|GodotJsDirectComparison|finalGodotJs|common-host-aa-v2/iu;
  const repositoryFiles = repositoryRoots.flatMap(relativePath => walkFiles(relativePath));
  const rejectedPathResidues = repositoryFiles
    .filter(relativePath => !allowedDecisionRecords.has(relativePath))
    .filter(relativePath => rejectedPattern.test(relativePath));
  assert.deepEqual(
    rejectedPathResidues,
    [],
    `已否决路线不得继续出现在活动文件名中：${rejectedPathResidues.join(", ")}`,
  );

  const residues = await scanRejectedTextFiles({
    root, files: repositoryFiles, isAuditableTextFile, allowedDecisionRecords, rejectedPattern,
  });
  assert.deepEqual(
    residues,
    [],
    `已否决路线只能出现在中文决策记录和负向门禁中：${residues.join(", ")}`,
  );
}

function collectScriptClosure(entryNames) {
  const visited = new Set();
  const pending = [...entryNames];
  while (pending.length > 0) {
    const scriptName = pending.shift();
    if (visited.has(scriptName)) continue;
    assert.equal(typeof packageJson.scripts[scriptName], "string", `活动脚本不存在：${scriptName}`);
    visited.add(scriptName);
    for (const match of packageJson.scripts[scriptName].matchAll(/\bnpm run ([A-Za-z0-9:_-]+)/g)) {
      pending.push(match[1]);
    }
  }
  return visited;
}

function walkFiles(relativeDirectory) {
  const absoluteDirectory = path.join(root, relativeDirectory);
  if (!fs.existsSync(absoluteDirectory)) return [];
  const files = [];
  for (const entry of fs.readdirSync(absoluteDirectory, { withFileTypes: true })) {
    const relativePath = path.join(relativeDirectory, entry.name).replace(/\\/g, "/");
    if (entry.isDirectory()) files.push(...walkFiles(relativePath));
    else files.push(relativePath);
  }
  return files;
}

function walkTextFiles(relativeDirectory) {
  return walkFiles(relativeDirectory).filter(isAuditableTextFile);
}

function isAuditableTextFile(relativePath) {
  const textExtensions = new Set([
    ".asmdef",
    ".bat",
    ".c",
    ".cc",
    ".cfg",
    ".cjs",
    ".cmake",
    ".cmd",
    ".cpp",
    ".cs",
    ".csproj",
    ".css",
    ".def",
    ".gd",
    ".gdextension",
    ".gdshader",
    ".h",
    ".hpp",
    ".html",
    ".in",
    ".ini",
    ".java",
    ".js",
    ".json",
    ".kt",
    ".m",
    ".md",
    ".mjs",
    ".mm",
    ".props",
    ".ps1",
    ".py",
    ".scsub",
    ".scons",
    ".sh",
    ".swift",
    ".targets",
    ".toml",
    ".tres",
    ".ts",
    ".tscn",
    ".txt",
    ".xml",
    ".yaml",
    ".yml",
  ]);
  const extension = path.extname(relativePath).toLowerCase();
  if (textExtensions.has(extension)) return true;
  return new Set(["Dockerfile", "Makefile", "SCsub", "SConscript", "SConstruct"])
    .has(path.basename(relativePath));
}

function hasTextContent(relativePath) {
  const absolutePath = path.join(root, relativePath);
  const descriptor = fs.openSync(absolutePath, "r");
  try {
    const buffer = Buffer.allocUnsafe(8192);
    const bytesRead = fs.readSync(descriptor, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead).indexOf(0) === -1;
  } finally {
    fs.closeSync(descriptor);
  }
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function readDirectoryNames(relativeDirectory) {
  const absoluteDirectory = path.join(root, relativeDirectory);
  return fs.existsSync(absoluteDirectory) ? fs.readdirSync(absoluteDirectory) : [];
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
