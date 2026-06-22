#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson(path.join(root, "package.json"));
const tool = path.join(root, "tools", "commercial-final-acceptance-report", "bootstrap-final-evidence-env.cjs");
const v8StrictGate = path.join(root, "tools", "native-v8-target-evidence", "assert-evidence-closed.cjs");
const docPath = path.join(root, "docs", "project", "commercial-final-evidence-bootstrap.md");
const currentHead = gitHead();

assert.equal(
  packageJson.scripts["doctor:commercial-final-evidence"],
  "node tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-evidence-bootstrap"],
  "node tests/commercial-final-evidence-bootstrap-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-evidence-bootstrap/,
  "commercial gate must cover final evidence bootstrap.",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-android-v8-target-runner[\s\S]+npm run test:commercial-final-evidence-bootstrap/,
  "commercial gate must expose the Android V8 target runner before final evidence bootstrap.",
);
assert.doesNotMatch(
  packageJson.scripts["test:commercial"],
  /npm run test:native-v8-target-evidence && npm run validate:native-v8-target-evidence-closed/,
  "local commercial gate must not require external Android V8 target evidence closure; strict closure stays in the runner and final evidence gates.",
);
assert.ok(fs.existsSync(tool), "final evidence bootstrap tool must exist.");
assert.ok(fs.existsSync(v8StrictGate), "native V8 strict evidence gate must exist.");
assert.ok(fs.existsSync(docPath), "final evidence bootstrap Chinese doc must exist.");

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-bootstrap-"));
const searchRoot = path.join(tmpRoot, "vendor");
const sdkRoot = path.join(searchRoot, "cocos-enhance-kit-2.0.0-v2.4.13", "cocos2d-x", "external");
const reportDir = path.join(tmpRoot, "reports");
const intakeRoot = path.join(tmpRoot, "final-evidence-intake");
const jscDiagnosticsInputDir = path.join(tmpRoot, "jsc-diagnostics-input");
const nativeTargetDiagnosticsInputDir = path.join(tmpRoot, "native-target-diagnostics-input");
const puertsBackendRoot = path.join(tmpRoot, "puerts-backend-v8", "v8_13.6.233.17");
const puertsBootstrapReportPath = path.join(tmpRoot, "puerts-bootstrap", "puerts-v8-backend-bootstrap.json");
createPartialV8Sdk(sdkRoot);
createPuertsBackendV8Fixture(puertsBackendRoot, puertsBootstrapReportPath);
writeTargetDiagnosticsFixtures({
  jscInputDir: jscDiagnosticsInputDir,
  nativeTargetInputDir: nativeTargetDiagnosticsInputDir,
  generatedBy: "tests/commercial-final-evidence-bootstrap-regression.cjs",
});

const result = childProcess.spawnSync(process.execPath, [tool], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: searchRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: reportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: intakeRoot,
    JSBRADGE_PUERTS_V8_BACKEND_BOOTSTRAP_REPORT: puertsBootstrapReportPath,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: jscDiagnosticsInputDir,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: nativeTargetDiagnosticsInputDir,
  },
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0, result.stderr || result.stdout);

const checkResult = childProcess.spawnSync(process.execPath, [tool, "--check"], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: searchRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: reportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: intakeRoot,
    JSBRADGE_PUERTS_V8_BACKEND_BOOTSTRAP_REPORT: puertsBootstrapReportPath,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: jscDiagnosticsInputDir,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: nativeTargetDiagnosticsInputDir,
  },
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

const report = readJson(path.join(reportDir, "final-evidence-bootstrap.json"));
const markdown = fs.readFileSync(path.join(reportDir, "final-evidence-bootstrap.md"), "utf8");
const powershell = fs.readFileSync(path.join(reportDir, "final-evidence-env.ps1"), "utf8");
const nextActions = readJson(path.join(reportDir, "final-evidence-next-actions.json"));
const nextActionsMarkdown = fs.readFileSync(path.join(reportDir, "final-evidence-next-actions.md"), "utf8");
const nextActionsPowerShell = fs.readFileSync(path.join(reportDir, "final-evidence-next-actions.ps1"), "utf8");
const doc = fs.readFileSync(docPath, "utf8");

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs");
assert.equal(report.canNotifyFinalAcceptance, false);
assert.ok(report.dependencyRoots.includes(sdkRoot), "bootstrap must retain discovered explicit SDK roots.");
assert.ok(report.dependencyRoots.includes(puertsBackendRoot), "bootstrap must include Puerts backend-v8 roots from the bootstrap report.");
assert.deepEqual(report.discoveryLimits.searchRoots, [searchRoot]);
assert.equal(report.discoveryLimits.maxDepth, 6);
assert.equal(report.discoveryLimits.maxEntries, 5000);
assert.ok(
  report.discoveryLimits.entriesVisited > 0 && report.discoveryLimits.entriesVisited <= report.discoveryLimits.maxEntries,
  "bootstrap discovery must report bounded filesystem traversal.",
);
assert.ok(
  report.dependencyRootSources.some(item =>
    item.root === sdkRoot &&
    item.source === "auto-discovered" &&
    item.searchRoot === searchRoot &&
    item.marker === "v8-android-x64"
  ),
  "bootstrap must mark the discovered Cocos-style V8 SDK root as auto-discovered.",
);
assert.ok(
  report.dependencyRootSources.some(item =>
    item.root === puertsBackendRoot &&
    item.source === "puerts-backend-v8-bootstrap" &&
    item.env === "JSBRADGE_PUERTS_V8_BACKEND_BOOTSTRAP_REPORT" &&
    item.marker === "puerts-backend-v8"
  ),
  "bootstrap must mark Puerts backend-v8 as a managed dependency source.",
);
assert.ok(report.suggestedEnvironment.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS.includes(sdkRoot));
assert.ok(report.suggestedEnvironment.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS.includes(puertsBackendRoot));
assert.equal(path.resolve(report.suggestedEnvironment.JSBRADGE_V8_BACKEND_ROOT), puertsBackendRoot);
assert.equal(path.resolve(report.suggestedEnvironment.JSBRADGE_V8_INCLUDE_DIR), path.join(puertsBackendRoot, "Inc"));
assert.equal(path.resolve(report.suggestedEnvironment.JSBRADGE_V8_ANDROID_LIB_DIR), path.join(puertsBackendRoot, "Lib", "Android", "x64"));
assert.equal(path.resolve(report.suggestedEnvironment.JSBRADGE_V8_WINDOWS_LIB_DIR), path.join(puertsBackendRoot, "Lib", "Win64"));
assert.equal(report.suggestedEnvironment.JSBRADGE_V8_LIBS, "wee8");
assert.match(report.suggestedEnvironment.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR, /native-v8-target-evidence[\\/]input/);
assert.match(report.suggestedEnvironment.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR, /native-jsc-target-evidence[\\/]input/);
assert.match(report.suggestedEnvironment.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR, /native-target-platform-evidence[\\/]input/);
assert.match(report.suggestedEnvironment.MINIGAME_TYPED_ABI_PERFORMANCE_REPORT, /minigame-typed-abi-performance[\\/]minigame-typed-abi-performance-report\.json/);
assert.equal(report.dependencyScan.finalCommercialDependencyClosed, true);
assert.equal(report.dependencyScan.engines.v8.requiredTargets.androidX64.dependencyStatus, "present");
assert.equal(report.dependencyScan.engines.v8.requiredTargets.windowsX64.dependencyStatus, "present");
assert.equal(report.dependencyScan.engines.v8.backendPackages[0].provider, "puerts-backend-v8");
assert.equal(report.dependencyScan.engines.javascriptcore.commercialDependencyReady, true);
assert.equal(typeof report.minigameTypedAbiRuntimeEvidence.runtimeObservationClosed, "boolean");
assert.ok(Array.isArray(report.minigameTypedAbiRuntimeEvidence.missingRuntimeObservationPlatforms));
assert.match(report.minigameTypedAbiRuntimeEvidence.dispatcherBackend || "", /^$|web-wasm-typed-abi$/);
assert.equal(typeof report.targetEvidence.v8.adbDeviceState.adbAvailable, "boolean");
assert.match(report.targetEvidence.v8.adbDeviceState.status, /^(authorized|unauthorized|offline|other-state|no-devices|adb-unavailable)$/);
assert.ok(Array.isArray(report.targetEvidence.v8.adbDeviceState.authorizedDevices));
assert.ok(report.targetEvidence.v8.adbDeviceState.recommendation.includes("Android"));
assert.ok(
  ["android-device-state", "android-v8-device-abi", "android-v8-device-abi-live"].includes(report.targetEvidence.v8.androidDeviceDiagnostics.diagnosticKind),
  "bootstrap must identify the Android V8 diagnostic kind.",
);
if (report.targetEvidence.v8.androidDeviceDiagnostics.reason === "android_v8_target_requires_x86_64_runtime_abi") {
  assert.equal(report.targetEvidence.v8.androidDeviceDiagnostics.requiredPrimaryAbi, "x86_64");
  assert.equal(report.targetEvidence.v8.androidDeviceDiagnostics.deviceAbi.nativeBridge, "libnb.so");
  assert.match(
    report.targetEvidence.v8.adbDeviceState.recommendation,
    /当前授权目标环境缺少 Android V8 所需的 x86_64 runtime ABI/,
    "bootstrap JSON must not recommend collection from an authorized target that lacks x86_64 runtime ABI.",
  );
  assert.doesNotMatch(
    report.targetEvidence.v8.adbDeviceState.recommendation,
    /可运行 collect:native-v8-android-device-evidence/,
    "bootstrap JSON must not expose generic authorized-device advice when the Android V8 ABI gate rejects the device.",
  );
}
assert.ok(
  !report.missingExternalEvidence.some(item => item.includes("V8 Windows x64")),
  "bootstrap must not ask for manual Windows x64 V8 SDK evidence when Puerts backend-v8 is ready.",
);
assert.ok(
  !report.missingExternalEvidence.some(item => /JavaScriptCore.*SDK/.test(item)),
  "存在 Apple 系统 framework 链接规则时，bootstrap 不能要求单独的 JavaScriptCore SDK。",
);
assert.ok(
  report.nextCommands.includes("npm run preflight:commercial-final-evidence-package"),
  "bootstrap must route back into preflight.",
);
assert.ok(
  report.nextCommands.includes("npm run collect:native-v8-target-evidence"),
  "bootstrap must include aggregate V8 target evidence collection.",
);
assert.ok(
  report.nextCommands.includes("npm run collect:native-jsc-target-evidence"),
  "bootstrap must include aggregate JSC target evidence collection.",
);
assert.ok(
  report.nextCommands.includes("npm run collect:native-target-platform-evidence"),
  "bootstrap must include aggregate native target evidence collection.",
);
assert.equal(report.generatedFiles.nextActionsJson, path.relative(root, path.join(reportDir, "final-evidence-next-actions.json")).replace(/\\/g, "/"));
assert.equal(report.generatedFiles.nextActionsMarkdown, path.relative(root, path.join(reportDir, "final-evidence-next-actions.md")).replace(/\\/g, "/"));
assert.equal(report.generatedFiles.nextActionsPowerShell, path.relative(root, path.join(reportDir, "final-evidence-next-actions.ps1")).replace(/\\/g, "/"));
assert.equal(nextActions.schemaVersion, 1);
assert.equal(nextActions.generatedBy, "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs");
const currentScopeClosed =
  report.dependencyScan.finalCommercialDependencyClosed === true &&
  report.minigameTypedAbiRuntimeEvidence.runtimeObservationClosed === true &&
  report.targetEvidence.v8.evidenceReport.finalClosed === true;
assert.equal(nextActions.canNotifyFinalAcceptance, currentScopeClosed);
if (currentScopeClosed) {
  assert.ok(
    nextActions.claimBoundary.includes("当前范围最终商业级证据已闭合"),
    "next actions must state the current final-scope closure boundary explicitly.",
  );
} else {
  assert.ok(
    nextActions.claimBoundary.includes("阻断项闭合前不能通知最终验收"),
    "next actions must not claim final acceptance while target evidence is still missing.",
  );
}
assert.deepEqual(
  nextActions.groups.map(group => group.id),
  [
    "native-runtime-backend-dependencies",
    "minigame-typed-abi-performance-report",
    "native-v8-target-evidence",
    "android-v8-target-evidence-runner",
    "apple-target-evidence-runner",
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
    "final-commercial-closure",
  ],
);
const minigameTypedAbiNextAction = nextActions.groups.find(group => group.id === "minigame-typed-abi-performance-report");
assert.ok(["closed", "external-evidence-required"].includes(minigameTypedAbiNextAction.status));
if (minigameTypedAbiNextAction.status === "closed") {
  assert.deepEqual(minigameTypedAbiNextAction.missingEvidence, []);
  assert.ok(minigameTypedAbiNextAction.steps.some(step => step.kind === "closed"));
} else {
  assert.ok(minigameTypedAbiNextAction.missingEvidence.some(item => /typed ABI|typed-abi|微信|抖音/.test(item)));
}
assert.ok(minigameTypedAbiNextAction.requiredSignals.includes("runtime-observed typed-abi-smoke-passed"));
assert.ok(minigameTypedAbiNextAction.requiredSignals.includes("dispatcherBackend=web-wasm-typed-abi"));
assert.ok(minigameTypedAbiNextAction.requiredSignals.includes("wechat-jsvm"));
assert.ok(minigameTypedAbiNextAction.requiredSignals.includes("douyin-jsvm"));
assert.ok(minigameTypedAbiNextAction.requiredSignals.includes("typed.avgDispatchMs < baselinePapi.avgDispatchMs"));
assert.ok(minigameTypedAbiNextAction.steps.some(step =>
  step.kind === "run-command" &&
  step.command === "npm run test:minigame-typed-abi-performance-report"
));
const v8NextAction = nextActions.groups.find(group => group.id === "native-v8-target-evidence");
assert.ok(["closed", "external-evidence-required"].includes(v8NextAction.status));
assert.ok(Array.isArray(v8NextAction.missingEvidence));
assert.ok(v8NextAction.steps.some(step => step.kind === "run-command" && step.command === "npm run validate:native-v8-target-evidence-closed"));
if (v8NextAction.status === "closed") {
  assert.deepEqual(v8NextAction.missingEvidence, []);
  assert.equal(v8NextAction.androidDeviceDiagnostics, null);
  assert.ok(v8NextAction.steps.some(step => step.kind === "closed"));
} else {
  assert.notEqual(v8NextAction.androidDeviceDiagnostics, null);
assert.ok(v8NextAction.steps.some(step => step.kind === "manual-evidence" && /targetArchitecture=x86_64/.test(step.description)));
  assert.ok(v8NextAction.steps.some(step => step.kind === "run-command" && step.command === "npm run collect:native-v8-android-device-evidence"));
}
const androidV8TargetRunnerNextAction = nextActions.groups.find(group => group.id === "android-v8-target-evidence-runner");
assert.ok(["closed", "external-evidence-required"].includes(androidV8TargetRunnerNextAction.status));
assert.ok(androidV8TargetRunnerNextAction.requiredSignals.includes("JSBRADGE_ANDROID_V8_SERIAL"));
assert.ok(androidV8TargetRunnerNextAction.requiredSignals.includes("ro.product.cpu.abi=x86_64"));
assert.ok(androidV8TargetRunnerNextAction.requiredSignals.includes("typedBindingSmoke.dispatcherContract=native-typed-binding"));
assert.ok(androidV8TargetRunnerNextAction.requiredSignals.includes("typedBindingSmoke.objectStore=ok"));
assert.ok(androidV8TargetRunnerNextAction.requiredSignals.includes("typedBindingSmoke.result=ok"));
if (androidV8TargetRunnerNextAction.status === "closed") {
  assert.deepEqual(androidV8TargetRunnerNextAction.missingEvidence, []);
  assert.equal(androidV8TargetRunnerNextAction.androidDeviceDiagnostics, null);
  assert.ok(androidV8TargetRunnerNextAction.steps.some(step => step.kind === "closed"));
  assert.ok(androidV8TargetRunnerNextAction.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run validate:native-v8-target-evidence-closed"
  ));
} else {
  assert.ok(
    androidV8TargetRunnerNextAction.steps.some(step =>
      step.kind === "run-command" &&
      step.command === "npm run generate:commercial-final-android-v8-target-runner"
    ),
    "next actions must generate the Android V8 target evidence runner before asking for Android V8 target evidence.",
  );
  assert.ok(
    androidV8TargetRunnerNextAction.steps.some(step =>
      step.kind === "run-command" &&
      step.command === "npm run test:commercial-final-android-v8-target-runner"
    ),
    "next actions must verify the Android V8 target evidence runner generator.",
  );
  assert.ok(
    androidV8TargetRunnerNextAction.steps.some(step =>
      step.kind === "run-command" &&
      step.command === "npm run generate:commercial-final-android-v8-evidence-transfer"
    ),
    "next actions must generate the Android V8 target evidence transfer package.",
  );
  assert.ok(
    androidV8TargetRunnerNextAction.steps.some(step =>
      step.kind === "run-command" &&
      step.command === "npm run test:commercial-final-android-v8-evidence-transfer"
    ),
    "next actions must verify the Android V8 target evidence transfer package.",
  );
  assert.ok(
    androidV8TargetRunnerNextAction.steps.some(step =>
      step.kind === "manual-evidence" &&
      /PreflightOnly/.test(step.description) &&
      /native bridge/.test(step.description) &&
      /不能替代 x86_64 runtime 证据/.test(step.description)
    ),
    "next actions must expose Android V8 target runner preflight and reject native bridge as closing evidence.",
  );
  assert.ok(
    androidV8TargetRunnerNextAction.steps.some(step =>
      step.kind === "manual-evidence" &&
      /android-v8-target-evidence-transfer/.test(step.description) &&
      /\.generated-checks\/native-v8-target-evidence\/input/.test(step.description)
    ),
    "next actions must explain Android V8 transfer package return and revalidation paths.",
  );
}
const appleTargetRunnerNextAction = nextActions.groups.find(group => group.id === "apple-target-evidence-runner");
assert.equal(appleTargetRunnerNextAction.status, "external-evidence-required");
assert.ok(appleTargetRunnerNextAction.requiredSignals.includes("JSBRADGE_APPLE_RUNNER"));
assert.ok(appleTargetRunnerNextAction.requiredSignals.includes("JSBRADGE_MACOS_JSC_TARGET_RUNNER"));
assert.ok(appleTargetRunnerNextAction.requiredSignals.includes("JSBRADGE_MACOS_TARGET_RUNNER"));
assert.ok(
  appleTargetRunnerNextAction.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run generate:commercial-final-apple-target-runner"
  ),
  "next actions must generate the Apple target evidence runner before asking for Apple target evidence.",
);
assert.ok(
  appleTargetRunnerNextAction.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run test:commercial-final-apple-target-runner"
  ),
  "next actions must verify the Apple target evidence runner generator.",
);
assert.ok(
  appleTargetRunnerNextAction.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run generate:commercial-final-apple-evidence-transfer"
  ),
  "next actions must generate the Apple target evidence transfer package.",
);
assert.ok(
  appleTargetRunnerNextAction.steps.some(step =>
    step.kind === "run-command" &&
    step.command === "npm run test:commercial-final-apple-evidence-transfer"
  ),
  "next actions must verify the Apple target evidence transfer package.",
);
assert.ok(
  appleTargetRunnerNextAction.steps.some(step =>
    step.kind === "manual-evidence" &&
    /--preflight-only/.test(step.description) &&
    /只检查命令、工作区和环境变量，不要求构建产物已存在/.test(step.description)
  ),
  "next actions must tell Apple runner operators that preflight does not require generated artifacts to exist.",
);
assert.ok(
  appleTargetRunnerNextAction.steps.some(step =>
    step.kind === "manual-evidence" &&
    /apple-target-evidence-runner\.env\.example/.test(step.description) &&
    /bash \.generated-checks\/commercial-final-acceptance\/apple-target-evidence-runner\.sh/.test(step.description) &&
    /真实 Apple 目标环境/.test(step.description)
  ),
  "next actions must explicitly route Apple target evidence collection through the generated shell runner.",
);
assert.ok(
  appleTargetRunnerNextAction.steps.some(step =>
    step.kind === "manual-evidence" &&
    /apple-target-evidence-transfer/.test(step.description) &&
    /\.generated-checks\/native-jsc-target-evidence\/input/.test(step.description) &&
    /\.generated-checks\/native-target-platform-evidence\/input/.test(step.description)
  ),
  "next actions must explain Apple transfer package return and revalidation paths.",
);
const dependencyNextAction = nextActions.groups.find(group => group.id === "native-runtime-backend-dependencies");
assert.equal(dependencyNextAction.status, "closed");
assert.deepEqual(dependencyNextAction.missingEvidence, []);
assert.ok(
  dependencyNextAction.steps.some(step => step.kind === "run-command" && step.command === "npm run bootstrap:puerts-v8-backend"),
  "dependency next actions must keep the Puerts-style backend-v8 bootstrap as the default V8 dependency route.",
);
assert.ok(!dependencyNextAction.steps.some(step => step.kind === "manual-evidence"));
assert.ok(!dependencyNextAction.steps.some(step => /V8 Windows x64 SDK/.test(step.description)));
assert.ok(!dependencyNextAction.steps.some(step => step.kind === "manual-evidence" && /JavaScriptCore SDK/.test(step.description)));
const jscNextAction = nextActions.groups.find(group => group.id === "native-jsc-target-evidence");
assert.ok(jscNextAction.requiredSignals.includes("typed binding smoke"));
assert.ok(jscNextAction.requiredSignals.includes("native-typed-binding"));
assert.ok(jscNextAction.requiredSignals.includes("typedBindingSmoke.dispatcherBackend=native-typed-binding"));
assert.ok(
  jscNextAction.steps.some(step =>
    step.kind === "set-env" &&
    step.name === "JSBRADGE_MACOS_JSC_TARGET_RUNNER" &&
    /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/.test(step.description)
  ),
  "JSC next actions must require an explicit macOS target runner.",
);
assert.equal(jscNextAction.targetDiagnostics.length, 2);
assert.ok(jscNextAction.targetDiagnostics.some(item =>
  path.resolve(item.path) === path.join(jscDiagnosticsInputDir, "_diagnostics", "ios-jsc-target-diagnostics.json") &&
  item.reason === "missing_artifact" &&
  item.nextCommand === "npm run collect:native-jsc-ios-target-evidence"
));
assert.ok(jscNextAction.targetDiagnostics.some(item =>
  path.resolve(item.path) === path.join(jscDiagnosticsInputDir, "_diagnostics", "macos-jsc-target-diagnostics.json") &&
  item.reason === "missing_artifact" &&
  item.nextCommand === "npm run collect:native-jsc-macos-target-evidence"
));
const nativeTargetNextAction = nextActions.groups.find(group => group.id === "native-target-platform-evidence");
assert.ok(nativeTargetNextAction.requiredSignals.includes("typed binding smoke"));
assert.ok(nativeTargetNextAction.requiredSignals.includes("native-typed-binding"));
assert.ok(nativeTargetNextAction.requiredSignals.includes("typedBindingSmoke.dispatcherBackend=native-typed-binding"));
assert.ok(
  nativeTargetNextAction.steps.some(step =>
    step.kind === "set-env" &&
    step.name === "JSBRADGE_MACOS_TARGET_RUNNER" &&
    /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/.test(step.description)
  ),
  "native target next actions must require an explicit macOS target runner.",
);
assert.equal(nativeTargetNextAction.targetDiagnostics.length, 2);
assert.ok(nativeTargetNextAction.targetDiagnostics.some(item =>
  path.resolve(item.path) === path.join(nativeTargetDiagnosticsInputDir, "_diagnostics", "ios-target-diagnostics.json") &&
  item.reason === "missing_artifact" &&
  item.nextCommand === "npm run collect:native-target-ios-evidence"
));
assert.ok(nativeTargetNextAction.targetDiagnostics.some(item =>
  path.resolve(item.path) === path.join(nativeTargetDiagnosticsInputDir, "_diagnostics", "macos-target-diagnostics.json") &&
  item.reason === "missing_artifact" &&
  item.nextCommand === "npm run collect:native-target-macos-evidence"
));
assert.match(nextActionsMarkdown, /最终商业证据下一步执行计划/);
if (nextActions.canNotifyFinalAcceptance) {
  assert.match(nextActionsMarkdown, /能否通知最终验收：是/);
  assert.match(nextActionsMarkdown, /当前范围最终商业级证据已闭合/);
} else {
  assert.match(nextActionsMarkdown, /不能通知最终验收/);
}
assert.match(nextActionsMarkdown, /ios-jsc-target-diagnostics\.json/);
assert.match(nextActionsMarkdown, /macos-jsc-target-diagnostics\.json/);
assert.match(nextActionsMarkdown, /ios-target-diagnostics\.json/);
assert.match(nextActionsMarkdown, /macos-target-diagnostics\.json/);
assert.match(nextActionsMarkdown, /typed binding smoke/);
assert.match(nextActionsMarkdown, /native-typed-binding/);
assert.match(nextActionsMarkdown, /minigame-typed-abi-performance-report/);
assert.match(nextActionsMarkdown, /typed-abi-smoke-passed/);
assert.doesNotMatch(nextActionsMarkdown, /DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE|douyin-console\.txt|web-wasm-papi-runtime-evidence|papi-smoke-passed|PAPI dispatch smoke|papi\.node\.get/);
assert.match(nextActionsMarkdown, /Android V8 目标证据执行器/);
assert.match(nextActionsMarkdown, /JSBRADGE_ANDROID_V8_SERIAL/);
assert.match(nextActionsMarkdown, /ro\.product\.cpu\.abi=x86_64/);
assert.match(nextActionsMarkdown, /typedBindingSmoke\.dispatcherContract=native-typed-binding/);
if (androidV8TargetRunnerNextAction.status === "closed") {
  assert.match(nextActionsMarkdown, /Android V8 目标证据已由 native-v8-target-evidence-report\.json 闭合/);
  assert.doesNotMatch(nextActionsMarkdown, /npm run generate:commercial-final-android-v8-target-runner/);
  assert.doesNotMatch(nextActionsMarkdown, /android-v8-target-evidence-transfer/);
} else {
  assert.match(nextActionsMarkdown, /android-v8-target-evidence-runner\.ps1/);
  assert.match(nextActionsMarkdown, /npm run generate:commercial-final-android-v8-target-runner/);
  assert.match(nextActionsMarkdown, /npm run generate:commercial-final-android-v8-evidence-transfer/);
  assert.match(nextActionsMarkdown, /android-v8-target-evidence-transfer/);
  assert.match(nextActionsMarkdown, /\.generated-checks\/native-v8-target-evidence\/input/);
}
if (report.targetEvidence.v8.androidDeviceDiagnostics.reason === "android_v8_target_requires_x86_64_runtime_abi") {
  assert.match(nextActionsMarkdown, /nativeBridge=libnb\.so/);
  assert.ok(
    v8NextAction.steps.some(step =>
      step.kind === "manual-evidence" &&
      /当前授权目标环境缺少 Android V8 所需的 x86_64 runtime ABI/.test(step.description)
    ),
    "V8 next actions must explicitly reject the current authorized target that lacks x86_64 runtime ABI.",
  );
  assert.doesNotMatch(
    nextActionsMarkdown,
    /Android adb 状态：authorized；已发现授权 Android 设备；可运行 collect:native-v8-android-device-evidence/,
    "V8 next actions must not imply an authorized target without arm64-v8a runtime ABI can collect closing evidence.",
  );
  assert.match(nextActionsMarkdown, /Android V8 采集状态/);
  assert.match(nextActionsMarkdown, /当前授权目标环境缺少 x86_64 runtime ABI/);
}
assert.match(nextActionsMarkdown, /Apple 目标证据执行器/);
assert.match(nextActionsMarkdown, /apple-target-evidence-runner\.env\.example/);
assert.match(nextActionsMarkdown, /npm run generate:commercial-final-apple-target-runner/);
assert.match(nextActionsMarkdown, /npm run generate:commercial-final-apple-evidence-transfer/);
assert.match(nextActionsMarkdown, /apple-target-evidence-transfer/);
assert.match(nextActionsMarkdown, /\.generated-checks\/native-jsc-target-evidence\/input/);
assert.match(nextActionsMarkdown, /\.generated-checks\/native-target-platform-evidence\/input/);
assert.match(nextActionsMarkdown, /--preflight-only/);
assert.match(nextActionsMarkdown, /只检查命令、工作区和环境变量，不要求构建产物已存在/);
assert.match(nextActionsMarkdown, /bash \.generated-checks\/commercial-final-acceptance\/apple-target-evidence-runner\.sh/);
assert.match(nextActionsMarkdown, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(nextActionsMarkdown, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(nextActionsMarkdown, /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/);
assert.match(nextActionsMarkdown, /npm run validate:native-v8-target-evidence-closed/);
if (v8NextAction.status === "closed") {
  assert.doesNotMatch(nextActionsMarkdown, /collect:native-v8-android-device-evidence/);
} else {
  assert.match(nextActionsMarkdown, /collect:native-v8-android-device-evidence/);
}
assert.match(nextActionsPowerShell, /Invoke-CommercialFinalEvidenceNextAction/);
assert.match(nextActionsPowerShell, /param\(\[switch\]\$RunChecks\)/);
assert.match(nextActionsPowerShell, /if \(\$RunChecks\)/);
assert.match(nextActionsPowerShell, /\[command\]/);
assert.match(nextActionsPowerShell, /\[manual\]/);
assert.match(nextActionsPowerShell, /\$env:JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS/);
assert.match(nextActionsPowerShell, /\$env:MINIGAME_TYPED_ABI_PERFORMANCE_REPORT/);
assert.match(nextActionsPowerShell, /test:minigame-typed-abi-performance-report/);
assert.doesNotMatch(nextActionsPowerShell, /DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE|douyin-console\.txt|import:douyin-renderer-runtime-evidence|test:douyin-renderer-runtime-evidence-final|papi-smoke-passed/);
assert.match(nextActionsPowerShell, /ios-jsc-target-diagnostics\.json/);
assert.match(nextActionsPowerShell, /macos-jsc-target-diagnostics\.json/);
assert.match(nextActionsPowerShell, /ios-target-diagnostics\.json/);
assert.match(nextActionsPowerShell, /macos-target-diagnostics\.json/);
assert.match(nextActionsPowerShell, /\$env:JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(nextActionsPowerShell, /\$env:JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(nextActionsPowerShell, /npm run generate:commercial-final-apple-target-runner/);
assert.match(nextActionsPowerShell, /npm run test:commercial-final-apple-target-runner/);
if (androidV8TargetRunnerNextAction.status === "closed") {
  assert.match(nextActionsPowerShell, /Android V8 目标证据已由 native-v8-target-evidence-report\.json 闭合/);
  assert.doesNotMatch(nextActionsPowerShell, /npm run generate:commercial-final-android-v8-target-runner/);
  assert.doesNotMatch(nextActionsPowerShell, /android-v8-target-evidence-transfer/);
} else {
  assert.match(nextActionsPowerShell, /JSBRADGE_ANDROID_V8_SERIAL/);
  assert.match(nextActionsPowerShell, /ro\.product\.cpu\.abi=x86_64/);
  assert.match(nextActionsPowerShell, /native bridge .*x86_64 runtime 证据/);
  assert.match(nextActionsPowerShell, /typedBindingSmoke\.dispatcherContract=native-typed-binding/);
  assert.match(nextActionsPowerShell, /npm run generate:commercial-final-android-v8-target-runner/);
  assert.match(nextActionsPowerShell, /npm run test:commercial-final-android-v8-target-runner/);
  assert.match(nextActionsPowerShell, /npm run generate:commercial-final-android-v8-evidence-transfer/);
  assert.match(nextActionsPowerShell, /npm run test:commercial-final-android-v8-evidence-transfer/);
  assert.match(nextActionsPowerShell, /android-v8-target-evidence-transfer/);
  assert.match(nextActionsPowerShell, /\.generated-checks\/native-v8-target-evidence\/input/);
  assert.match(nextActionsPowerShell, /android-v8-target-evidence-runner\.ps1/);
}
if (report.targetEvidence.v8.androidDeviceDiagnostics.reason === "android_v8_target_requires_x86_64_runtime_abi") {
  assert.match(nextActionsPowerShell, /nativeBridge=libnb\.so/);
  assert.match(nextActionsPowerShell, /Android V8 collectability/);
  assert.match(nextActionsPowerShell, /authorized target is missing x86_64 runtime ABI/);
}
assert.match(nextActionsPowerShell, /apple-target-evidence-runner\.sh/);
assert.match(nextActionsPowerShell, /apple-target-evidence-runner\.env\.example/);
assert.match(nextActionsPowerShell, /npm run generate:commercial-final-apple-evidence-transfer/);
assert.match(nextActionsPowerShell, /npm run test:commercial-final-apple-evidence-transfer/);
assert.match(nextActionsPowerShell, /apple-target-evidence-transfer/);
assert.match(nextActionsPowerShell, /\.generated-checks\/native-jsc-target-evidence\/input/);
assert.match(nextActionsPowerShell, /\.generated-checks\/native-target-platform-evidence\/input/);
assert.match(nextActionsPowerShell, /--preflight-only/);
assert.match(nextActionsPowerShell, /只检查命令、工作区和环境变量，不要求构建产物已存在/);
assert.match(nextActionsPowerShell, /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/);
assert.match(nextActionsPowerShell, /no_authorized_android_device|x86_64/);
assert.match(nextActionsPowerShell, /npm run doctor:commercial-final-evidence/);
assert.match(nextActionsPowerShell, /npm run preflight:commercial-final-evidence-package/);
const nextActionsPowerShellRun = childProcess.spawnSync("powershell", [
  "-NoProfile",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
  path.join(reportDir, "final-evidence-next-actions.ps1"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(nextActionsPowerShellRun.status, 0, nextActionsPowerShellRun.stderr || nextActionsPowerShellRun.stdout);
assert.match(nextActionsPowerShellRun.stdout, /\[manual\]/);
assert.match(nextActionsPowerShellRun.stdout, /\[command\] npm run preflight:commercial-final-evidence-package/);
assert.doesNotMatch(
  `${nextActionsPowerShellRun.stdout}\n${nextActionsPowerShellRun.stderr}`,
  /已生成原生运行时后端依赖报告/,
  "next-actions PowerShell default mode must not execute collection or validation commands.",
);
assert.equal(report.evidenceIntakeScaffold.root, intakeRoot);
assert.deepEqual(
  report.evidenceIntakeScaffold.groups.map(group => group.id),
  [
    "native-runtime-backend-dependencies",
    "minigame-typed-abi-performance-report",
    "native-v8-target-evidence",
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
  ],
);
const minigameTypedAbiScaffold = report.evidenceIntakeScaffold.groups.find(group => group.id === "minigame-typed-abi-performance-report");
assert.equal(minigameTypedAbiScaffold.inputEnv, "MINIGAME_TYPED_ABI_PERFORMANCE_REPORT");
assert.deepEqual(minigameTypedAbiScaffold.expectedEvidenceFiles, [
  "minigame-typed-abi-performance-report.json",
  "minigame-typed-abi-performance-report.md",
]);
assert.ok(minigameTypedAbiScaffold.requiredSignals.includes("runtime-observed typed-abi-smoke-passed"));
assert.ok(minigameTypedAbiScaffold.requiredSignals.includes("dispatcherBackend=web-wasm-typed-abi"));
assert.ok(minigameTypedAbiScaffold.requiredSignals.includes("wechat-jsvm"));
assert.ok(minigameTypedAbiScaffold.requiredSignals.includes("douyin-jsvm"));
assert.ok(minigameTypedAbiScaffold.requiredSignals.includes("typed.avgDispatchMs < baselinePapi.avgDispatchMs"));
const v8Scaffold = report.evidenceIntakeScaffold.groups.find(group => group.id === "native-v8-target-evidence");
assert.equal(v8Scaffold.inputEnv, "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR");
assert.deepEqual(v8Scaffold.expectedEvidenceFiles, ["windows.json", "android.json"]);
assert.ok(v8Scaffold.requiredSignals.includes("runtimeBackend=v8"));
assert.ok(v8Scaffold.requiredSignals.includes("BasketballController.onPointerPressed"));
assert.ok(v8Scaffold.requiredSignals.includes("typedBindingSmoke.dispatcherContract=native-typed-binding"));
assert.ok(v8Scaffold.requiredSignals.includes("typedBindingSmoke.objectStore=ok"));
assert.ok(v8Scaffold.requiredSignals.includes("typedBindingSmoke.result=ok"));
assert.ok(v8Scaffold.requiredSignals.includes("sourceAudit.collectedBy"));
assert.ok(v8Scaffold.requiredSignals.includes("sourceAudit.collectorCommand"));
assert.ok(
  v8Scaffold.requiredSignals.some(signal => /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/.test(signal)),
  "V8 scaffold must show the exact collector command prefix.",
);
assert.ok(v8Scaffold.requiredSignals.includes("sourceAudit.startupLogSha256"));
assert.ok(v8Scaffold.requiredSignals.includes("sourceAudit.sourceCommit"));
for (const id of [
  "native-v8-target-evidence",
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]) {
  const scaffold = report.evidenceIntakeScaffold.groups.find(group => group.id === id);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.collectedBy"), `${id} must require collector source audit.`);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.collectorCommand"), `${id} must require exact collector command source audit.`);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.artifactSha256"), `${id} must require artifact source audit.`);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.startupLogSha256"), `${id} must require startup log source audit.`);
  assert.ok(scaffold.requiredSignals.includes("sourceAudit.sourceCommit"), `${id} must require source commit audit.`);
}
for (const id of [
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]) {
  const scaffold = report.evidenceIntakeScaffold.groups.find(group => group.id === id);
  assert.ok(scaffold.requiredSignals.includes("typed binding smoke"), `${id} must require typed binding smoke.`);
  assert.ok(scaffold.requiredSignals.includes("native-typed-binding"), `${id} must require native typed binding evidence.`);
  assert.ok(scaffold.requiredSignals.includes("typedBindingSmoke.dispatcherBackend=native-typed-binding"), `${id} must require native typed binding dispatcher evidence.`);
}
const v8InputDir = path.join(intakeRoot, "native-v8-target-evidence", "input");
const v8ReadmePath = path.join(v8InputDir, "README.md");
const v8ManifestPath = path.join(v8InputDir, "_intake", "evidence-intake-manifest.json");
assert.ok(fs.existsSync(v8ReadmePath), "doctor must create a V8 target evidence intake README.");
assert.ok(fs.existsSync(v8ManifestPath), "doctor must create a V8 target evidence intake manifest outside top-level JSON scan.");
assert.deepEqual(
  fs.readdirSync(v8InputDir).filter(entry => entry.endsWith(".json")),
  [],
  "doctor must not place scaffold JSON at the top level of validator input directories.",
);
const v8Readme = fs.readFileSync(v8ReadmePath, "utf8");
const v8Manifest = readJson(v8ManifestPath);
assert.match(v8Readme, /native-v8-target-evidence/);
assert.match(v8Readme, /^# V8 目标运行证据投递说明/m);
assert.doesNotMatch(v8Readme, /证据证据投递说明/);
assert.match(v8Readme, /windows\.json/);
assert.match(v8Readme, /android\.json/);
assert.match(v8Readme, /runtimeBackend=v8/);
assert.match(v8Readme, /BasketballController\.onPointerPressed/);
assert.match(v8Readme, /sourceAudit\.collectedBy/);
assert.match(v8Readme, /sourceAudit\.collectorCommand/);
assert.match(v8Readme, /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/);
assert.match(v8Readme, /sourceAudit\.startupLogSha256/);
assert.match(v8Readme, /sourceAudit\.sourceCommit/);
assert.equal(v8Manifest.schemaVersion, 1);
assert.equal(v8Manifest.templateOnly, true);
assert.equal(v8Manifest.inputEnv, "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR");
assert.deepEqual(v8Manifest.expectedEvidenceFiles, ["windows.json", "android.json"]);
assert.ok(v8Manifest.requiredSignals.includes("sourceAudit.collectedBy"));
assert.ok(v8Manifest.requiredSignals.includes("sourceAudit.collectorCommand"));
assert.ok(
  v8Manifest.requiredSignals.some(signal => /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/.test(signal)),
  "V8 intake manifest must show the exact collector command prefix.",
);
assert.ok(v8Manifest.requiredSignals.includes("sourceAudit.startupLogSha256"));
assert.ok(v8Manifest.requiredSignals.includes("sourceAudit.sourceCommit"));
assert.equal(v8Manifest.sourceCommitMustMatch, currentHead);
assert.deepEqual(v8Manifest.sourceCommitEvidenceFiles, ["windows.json", "android.json"]);
for (const group of report.evidenceIntakeScaffold.groups) {
  assert.ok(fs.existsSync(group.readmePath), `${group.id} README must exist.`);
  assert.ok(fs.existsSync(group.manifestPath), `${group.id} intake manifest must exist.`);
}

assert.match(powershell, /\$env:JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS/);
assert.match(powershell, /\$env:JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR/);
assert.match(powershell, /New-Item -ItemType Directory -Force/);
assert.match(markdown, /最终商业证据准备报告/);
assert.match(markdown, /不能通知最终验收/);
assert.doesNotMatch(markdown, /V8 Windows x64 SDK/);
assert.doesNotMatch(markdown, /V8 Android target evidence/);
assert.match(markdown, /JavaScriptCore target evidence/);
assert.match(markdown, /iOS\/macOS native target evidence/);
assert.match(markdown, /JavaScriptCore/);
assert.match(markdown, /typed binding smoke/);
assert.match(markdown, /native-typed-binding/);
assert.match(markdown, /minigame-typed-abi-performance-report/);
assert.doesNotMatch(markdown, /web-wasm-papi-runtime-evidence|papi-smoke-passed|PAPI dispatch smoke|papi\.node\.get|dispatcherBackend=web-wasm-cpp/);
assert.match(doc, /最终商业证据准备/);
assert.match(doc, /doctor:commercial-final-evidence/);
assert.match(doc, /final-evidence-env\.ps1/);
assert.match(doc, /final-evidence-next-actions\.ps1/);
assert.match(doc, /证据投递脚手架/);
assert.match(doc, /JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT/);
assert.doesNotMatch(`${markdown}\n${nextActionsMarkdown}\n${doc}`, createVisibleMojibakePattern(), "最终商业证据准备文档必须保持可读中文。");
assert.doesNotMatch(`${markdown}\n${doc}`, /MVP|demo|可以通知最终验收/);

const crowdedTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-crowded-"));
const crowdedSearchRoot = path.join(crowdedTmpRoot, "vendor");
const crowdedSdkRoot = path.join(
  crowdedSearchRoot,
  "zz-cocos-enhance-kit-2.0.0-v2.4.13",
  "cocos-enhance-kit-2.0.0-v2.4.13",
  "cocos2d-x",
  "external",
);
const crowdedReportDir = path.join(crowdedTmpRoot, "reports");
const crowdedIntakeRoot = path.join(crowdedTmpRoot, "intake");
for (let index = 0; index < 80; index += 1) {
  fs.mkdirSync(path.join(crowdedSearchRoot, `aaa-unrelated-${String(index).padStart(2, "0")}`, "deep", "tree"), { recursive: true });
}
createPartialV8Sdk(crowdedSdkRoot);

const crowdedResult = childProcess.spawnSync(process.execPath, [tool], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: crowdedSearchRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: crowdedReportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: crowdedIntakeRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_ENTRIES: "20",
  },
});
if (crowdedResult.stdout) process.stdout.write(crowdedResult.stdout);
if (crowdedResult.stderr) process.stderr.write(crowdedResult.stderr);
assert.equal(crowdedResult.status, 0, crowdedResult.stderr || crowdedResult.stdout);
const crowdedReport = readJson(path.join(crowdedReportDir, "final-evidence-bootstrap.json"));
assert.ok(crowdedReport.dependencyRoots.includes(crowdedSdkRoot));
assert.ok(
  crowdedReport.dependencyRootSources.some(item =>
    item.root === crowdedSdkRoot &&
    item.source === "auto-discovered" &&
    item.searchRoot === crowdedSearchRoot &&
    item.marker === "v8-android-x64"
  ),
  "bootstrap must prioritize common Cocos SDK layouts before generic traversal exhausts the directory budget.",
);
assert.ok(
  crowdedReport.discoveryLimits.entriesVisited <= crowdedReport.discoveryLimits.maxEntries,
  "prioritized discovery must still respect the configured directory budget.",
);

const multiRootTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-multiroot-"));
const unrelatedSearchRoot = path.join(multiRootTmpRoot, "unrelated");
const validSearchRoot = path.join(multiRootTmpRoot, "valid");
const multiRootSdkRoot = path.join(validSearchRoot, "cocos-enhance-kit", "cocos2d-x", "external");
const multiRootReportDir = path.join(multiRootTmpRoot, "reports");
const multiRootIntakeRoot = path.join(multiRootTmpRoot, "intake");
for (let index = 0; index < 80; index += 1) {
  fs.mkdirSync(path.join(unrelatedSearchRoot, `unrelated-${String(index).padStart(2, "0")}`, "deep", "tree"), { recursive: true });
}
createPartialV8Sdk(multiRootSdkRoot);
const multiRootResult = childProcess.spawnSync(process.execPath, [tool], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: [unrelatedSearchRoot, validSearchRoot].join(path.delimiter),
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: multiRootReportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: multiRootIntakeRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_MAX_ENTRIES: "20",
  },
});
if (multiRootResult.stdout) process.stdout.write(multiRootResult.stdout);
if (multiRootResult.stderr) process.stderr.write(multiRootResult.stderr);
assert.equal(multiRootResult.status, 0, multiRootResult.stderr || multiRootResult.stdout);
const multiRootReport = readJson(path.join(multiRootReportDir, "final-evidence-bootstrap.json"));
const multiRootNextActions = readJson(path.join(multiRootReportDir, "final-evidence-next-actions.json"));
assert.ok(multiRootReport.dependencyRoots.includes(multiRootSdkRoot));
assert.deepEqual(
  multiRootReport.discoveryLimits.searchRootReports.map(item => item.root),
  [unrelatedSearchRoot, validSearchRoot],
);
assert.equal(multiRootReport.discoveryLimits.searchRootReports[0].truncated, true);
assert.equal(multiRootReport.discoveryLimits.searchRootReports[1].truncated, false);
assert.equal(multiRootReport.discoveryGuidance.searchComplete, false);
assert.deepEqual(multiRootReport.discoveryGuidance.truncatedSearchRoots, [unrelatedSearchRoot]);
assert.equal(
  multiRootReport.discoveryGuidance.env,
  "JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS",
);
assert.match(multiRootReport.discoveryGuidance.recommendation, /显式搜索根/);
assert.equal(multiRootReport.dependencyScan.finalCommercialDependencyClosed, true);
assert.ok(
  !multiRootNextActions.groups
    .find(group => group.id === "native-runtime-backend-dependencies")
    .steps.some(step => step.kind === "manual-evidence" && /JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS/.test(step.description)),
  "closed dependency next actions must not treat truncated SDK discovery as external evidence.",
);

const staleAndroidDiagnosticTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-evidence-stale-android-diagnostic-"));
const staleAndroidSearchRoot = path.join(staleAndroidDiagnosticTmpRoot, "vendor");
const staleAndroidSdkRoot = path.join(staleAndroidSearchRoot, "cocos-enhance-kit", "cocos2d-x", "external");
const staleAndroidReportDir = path.join(staleAndroidDiagnosticTmpRoot, "reports");
const staleAndroidIntakeRoot = path.join(staleAndroidDiagnosticTmpRoot, "intake");
const staleAndroidV8InputDir = path.join(staleAndroidIntakeRoot, "native-v8-target-evidence", "input");
const staleAndroidPuertsBackendRoot = path.join(staleAndroidDiagnosticTmpRoot, "puerts-backend-v8", "v8_13.6.233.17");
const staleAndroidPuertsBootstrapReportPath = path.join(staleAndroidDiagnosticTmpRoot, "puerts-bootstrap", "puerts-v8-backend-bootstrap.json");
createPartialV8Sdk(staleAndroidSdkRoot);
createPuertsBackendV8Fixture(staleAndroidPuertsBackendRoot, staleAndroidPuertsBootstrapReportPath);
fs.mkdirSync(path.join(staleAndroidV8InputDir, "_diagnostics"), { recursive: true });
writeJsonFile(path.join(staleAndroidV8InputDir, "_diagnostics", "android-device-diagnostics.json"), {
  schemaVersion: 1,
  generatedBy: "tests/commercial-final-evidence-bootstrap-regression.cjs",
  ok: false,
  reason: "no_authorized_android_device",
  generatedAt: "2000-01-01T00:00:00.000Z",
  adbDeviceState: {
    status: "no-devices",
    authorizedDevices: [],
  },
  nextCommand: "npm run collect:native-v8-android-device-evidence",
});
const staleAndroidAdb = createFakeAdbCommand(staleAndroidDiagnosticTmpRoot, fakeAdbX86NativeBridgeSource());
const staleAndroidResult = childProcess.spawnSync(process.execPath, [tool], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    ADB_BIN: staleAndroidAdb,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_SEARCH_ROOTS: staleAndroidSearchRoot,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR: staleAndroidReportDir,
    JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_INTAKE_ROOT: staleAndroidIntakeRoot,
    JSBRADGE_PUERTS_V8_BACKEND_BOOTSTRAP_REPORT: staleAndroidPuertsBootstrapReportPath,
  },
});
if (staleAndroidResult.stdout) process.stdout.write(staleAndroidResult.stdout);
if (staleAndroidResult.stderr) process.stderr.write(staleAndroidResult.stderr);
assert.equal(staleAndroidResult.status, 0, staleAndroidResult.stderr || staleAndroidResult.stdout);
const staleAndroidReport = readJson(path.join(staleAndroidReportDir, "final-evidence-bootstrap.json"));
const staleAndroidNextActions = readJson(path.join(staleAndroidReportDir, "final-evidence-next-actions.json"));
const staleAndroidNextActionsMarkdown = fs.readFileSync(path.join(staleAndroidReportDir, "final-evidence-next-actions.md"), "utf8");
const staleAndroidDiagnostics = staleAndroidReport.targetEvidence.v8.androidDeviceDiagnostics;
assert.equal(staleAndroidDiagnostics.diagnosticKind, "android-v8-device-abi-live");
assert.equal(staleAndroidDiagnostics.reason, "android_v8_target_device_ready");
assert.equal(staleAndroidDiagnostics.serial, "fixture-x86");
assert.equal(staleAndroidDiagnostics.requiredPrimaryAbi, "x86_64");
assert.equal(staleAndroidDiagnostics.deviceAbi.primaryAbi, "x86_64");
assert.match(staleAndroidDiagnostics.deviceAbi.abiList, /arm64-v8a/);
assert.equal(staleAndroidDiagnostics.deviceAbi.nativeBridge, "libnb.so");
assert.ok(
  !staleAndroidReport.missingExternalEvidence.some(item =>
    /当前授权设备不合格/.test(item) ||
    /primaryAbi=x86_64/.test(item) && /nativeBridge=libnb\.so/.test(item)
  ),
  "bootstrap must accept a primaryAbi=x86_64 target while keeping nativeBridge as diagnostic-only information.",
);
const staleAndroidV8NextAction = staleAndroidNextActions.groups.find(group => group.id === "native-v8-target-evidence");
if (staleAndroidV8NextAction.status === "closed") {
  assert.ok(staleAndroidV8NextAction.steps.some(step => step.kind === "closed"));
  assert.deepEqual(staleAndroidV8NextAction.missingEvidence, []);
} else {
  assert.ok(staleAndroidV8NextAction.steps.some(step =>
    step.kind === "manual-evidence" &&
    /Android adb 状态：authorized/.test(step.description)
  ));
  assert.match(staleAndroidNextActionsMarkdown, /fixture-x86/);
  assert.match(staleAndroidNextActionsMarkdown, /primaryAbi=x86_64/);
  assert.match(staleAndroidNextActionsMarkdown, /nativeBridge=libnb\.so/);
}
assert.doesNotMatch(
  staleAndroidNextActionsMarkdown,
  /当前授权目标环境缺少 Android V8 所需的 x86_64 runtime ABI/,
  "bootstrap must not let a stale no-device diagnostic hide a live primaryAbi=x86_64 target.",
);

console.log("最终商业证据初始化回归门禁通过。");

function createPartialV8Sdk(base) {
  const androidInclude = path.join(base, "android", "x64", "include", "v8");
  const androidLib = path.join(base, "android", "x64", "v8");
  const win32Include = path.join(base, "win32", "include", "v8");
  const win32Lib = path.join(base, "win32", "libs");
  fs.mkdirSync(path.join(androidInclude, "libplatform"), { recursive: true });
  fs.mkdirSync(androidLib, { recursive: true });
  fs.mkdirSync(path.join(win32Include, "libplatform"), { recursive: true });
  fs.mkdirSync(win32Lib, { recursive: true });
  fs.writeFileSync(path.join(androidInclude, "v8.h"), "/* fixture */\n", "utf8");
  fs.writeFileSync(path.join(androidInclude, "libplatform", "libplatform.h"), "/* fixture */\n", "utf8");
  fs.writeFileSync(path.join(win32Include, "v8.h"), "/* fixture */\n", "utf8");
  fs.writeFileSync(path.join(win32Include, "libplatform", "libplatform.h"), "/* fixture */\n", "utf8");
  writeArElfFixture(path.join(androidLib, "libv8_monolith.a"), 0x3e);
  writeCoffArchiveFixture(path.join(win32Lib, "v8.dll.lib"), 0x14c);
}

function createPuertsBackendV8Fixture(backendRoot, reportPath) {
  fs.mkdirSync(path.join(backendRoot, "Inc", "libplatform"), { recursive: true });
  fs.mkdirSync(path.join(backendRoot, "Lib", "Win64"), { recursive: true });
  fs.mkdirSync(path.join(backendRoot, "Lib", "Android", "x64"), { recursive: true });
  fs.writeFileSync(path.join(backendRoot, "Inc", "v8.h"), "/* fixture */\n", "utf8");
  fs.writeFileSync(path.join(backendRoot, "Inc", "v8-inspector.h"), "/* fixture */\n", "utf8");
  fs.writeFileSync(path.join(backendRoot, "Inc", "libplatform", "libplatform.h"), "/* fixture */\n", "utf8");
  writeCoffArchiveFixture(path.join(backendRoot, "Lib", "Win64", "wee8.lib"), 0x8664);
  writeArElfFixture(path.join(backendRoot, "Lib", "Android", "x64", "libwee8.a"), 0x3e);
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify({
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-backend-dependencies/bootstrap-puerts-v8-backend.cjs",
    provider: "puerts-backend-v8",
    version: "13.6.233.17",
    packageName: "v8_13.6.233.17",
    backendRoot,
    ready: true,
    requiredFilesMissing: [],
    noManualIncludeLibRequired: true,
  }, null, 2)}\n`, "utf8");
}

function createFakeAdbCommand(tmpRoot, source) {
  const commandRoot = fs.mkdtempSync(path.join(root, ".generated-checks", "test-fake-adb-"));
  const scriptPath = path.join(commandRoot, "fake-adb.cjs");
  fs.writeFileSync(scriptPath, source, "utf8");
  const launchScriptPath = fs.realpathSync.native(scriptPath);
  if (process.platform === "win32") {
    const commandPath = path.join(commandRoot, "fake-adb.cmd");
    fs.writeFileSync(commandPath, `@echo off\r\n"${process.execPath}" "${launchScriptPath}" %*\r\n`, "utf8");
    return commandPath;
  }
  const commandPath = path.join(commandRoot, "fake-adb.sh");
  fs.writeFileSync(commandPath, `#!/usr/bin/env sh\nexec "${process.execPath}" "${launchScriptPath}" "$@"\n`, "utf8");
  fs.chmodSync(commandPath, 0o755);
  return commandPath;
}

function fakeAdbX86NativeBridgeSource() {
  return `#!/usr/bin/env node
"use strict";
const args = process.argv.slice(2);
if (args[0] === "devices") {
  console.log("List of devices attached\\nfixture-x86\\tdevice\\n");
  process.exit(0);
}
if (args[0] === "-s") {
  args.splice(0, 2);
}
if (args[0] === "shell" && args[1] === "getprop") {
  if (args[2] === "ro.product.cpu.abi") console.log("x86_64");
  else if (args[2] === "ro.product.cpu.abilist") console.log("x86_64,arm64-v8a,x86,armeabi-v7a,armeabi");
  else if (args[2] === "ro.dalvik.vm.native.bridge") console.log("libnb.so");
  else console.log("");
  process.exit(0);
}
console.error("unexpected adb args: " + args.join(" "));
process.exit(2);
`;
}

function writeTargetDiagnosticsFixtures(options) {
  writeTargetDiagnosticsFixture({
    filePath: path.join(options.jscInputDir, "_diagnostics", "ios-jsc-target-diagnostics.json"),
    generatedBy: options.generatedBy,
    platform: "ios",
    runtimeBackend: "javascriptcore",
    runtimeKind: "embedded-js",
    targetArchitecture: "arm64",
    nextCommand: "npm run collect:native-jsc-ios-target-evidence",
  });
  writeTargetDiagnosticsFixture({
    filePath: path.join(options.jscInputDir, "_diagnostics", "macos-jsc-target-diagnostics.json"),
    generatedBy: options.generatedBy,
    platform: "macos",
    runtimeBackend: "javascriptcore",
    runtimeKind: "embedded-js",
    targetArchitecture: "universal",
    nextCommand: "npm run collect:native-jsc-macos-target-evidence",
  });
  writeTargetDiagnosticsFixture({
    filePath: path.join(options.nativeTargetInputDir, "_diagnostics", "ios-target-diagnostics.json"),
    generatedBy: options.generatedBy,
    platform: "ios",
    runtimeBackend: "quickjs-ng",
    runtimeKind: "embedded-js",
    targetArchitecture: "arm64",
    nextCommand: "npm run collect:native-target-ios-evidence",
  });
  writeTargetDiagnosticsFixture({
    filePath: path.join(options.nativeTargetInputDir, "_diagnostics", "macos-target-diagnostics.json"),
    generatedBy: options.generatedBy,
    platform: "macos",
    runtimeBackend: "quickjs-ng",
    runtimeKind: "embedded-js",
    targetArchitecture: "universal",
    nextCommand: "npm run collect:native-target-macos-evidence",
  });
}

function writeTargetDiagnosticsFixture(options) {
  const absolute = options.filePath;
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, `${JSON.stringify({
    schemaVersion: 1,
    generatedBy: options.generatedBy,
    ok: false,
    reason: "missing_artifact",
    platform: options.platform,
    runtimeBackend: options.runtimeBackend,
    runtimeKind: options.runtimeKind,
    targetArchitecture: options.targetArchitecture,
    nextCommand: options.nextCommand,
    nextAction: "Provide target evidence and rerun the collection command.",
  }, null, 2)}\n`, "utf8");
  fs.writeFileSync(absolute.replace(/\.json$/, ".md"), `# ${path.basename(options.filePath)}\n\n- reason: missing_artifact\n- next command: \`${options.nextCommand}\`\n`, "utf8");
}

function ensureV8TargetEvidenceClosed() {
  const result = childProcess.spawnSync(process.execPath, [v8StrictGate], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

function writeArElfFixture(file, machine) {
  const elf = Buffer.alloc(64);
  elf.writeUInt8(0x7f, 0);
  elf.write("ELF", 1, "ascii");
  elf.writeUInt8(2, 4);
  elf.writeUInt8(1, 5);
  elf.writeUInt16LE(machine, 18);
  writeArchive(file, "v8.o/           ", elf);
}

function writeCoffArchiveFixture(file, machine) {
  const coff = Buffer.alloc(20);
  coff.writeUInt16LE(machine, 0);
  coff.writeUInt16LE(1, 2);
  writeArchive(file, "v8.obj/         ", coff);
}

function writeArchive(file, name, data) {
  const header = Buffer.alloc(60, " ");
  Buffer.from(name).copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(data.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, data]));
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJsonFile(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}
