#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-evidence-package-checklist.cjs");
const checklistJsonPath = "docs/project/commercial-final-evidence-package-checklist.json";
const checklistMarkdownPath = "docs/project/commercial-final-evidence-package-checklist.md";

assert.equal(
  packageJson.scripts["generate:commercial-final-evidence-package-checklist"],
  "node tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-evidence-package-checklist"],
  "node tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs --check && node tests/commercial-final-evidence-package-checklist-regression.cjs",
);
assert.ok(fs.existsSync(generator), "final evidence package checklist generator must exist.");
assert.ok(
  fs.existsSync(path.join(root, "tools/commercial-final-acceptance-report/assert-current-baseline-manual-recheck.cjs")),
  "current baseline manual recheck gate must exist.",
);
assert.ok(fs.existsSync(path.join(root, checklistJsonPath)), "final evidence package checklist JSON must exist.");
assert.ok(fs.existsSync(path.join(root, checklistMarkdownPath)), "final evidence package checklist Markdown must exist.");

const checkResult = childProcess.spawnSync(process.execPath, [generator, "--check"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);
assert.match(checkResult.stdout, /最终商业证据包清单已是最新。/);
assert.doesNotMatch(checkResult.stdout, /Commercial final evidence package checklist/i);

const generatorSource = fs.readFileSync(generator, "utf8");
assert.match(generatorSource, /已生成最终商业证据包清单/);
assert.match(generatorSource, /缺少最终商业证据包清单/);
assert.match(generatorSource, /最终商业证据包清单不是最新/);
assert.doesNotMatch(generatorSource, /Commercial final evidence package checklist/i);

const checklist = readJson(checklistJsonPath);
assert.equal(checklist.schemaVersion, 1);
assert.equal(checklist.generatedBy, "tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs");
assert.equal(checklist.preflightCommand, "npm run preflight:commercial-final-evidence-package");
assert.deepEqual(checklist.preflightReportPaths, [
  ".generated-checks/commercial-final-acceptance/final-evidence-preflight.json",
  ".generated-checks/commercial-final-acceptance/final-evidence-preflight.md",
]);
assert.equal(checklist.finalClosureCommand, "npm run validate:commercial-final-closure");
assert.equal(checklist.evidencePackageCommand, "npm run validate:commercial-final-evidence-package");
assert.deepEqual(checklist.requiredEvidenceGroups.map(group => group.id), [
  "current-baseline-manual-recheck",
  "native-runtime-backend-dependencies",
  "native-runtime-backend-implementation",
  "web-wasm-papi-runtime-evidence",
  "native-v8-target-evidence",
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]);

const manualRecheckGroup = checklist.requiredEvidenceGroups.find(group => group.id === "current-baseline-manual-recheck");
assert.deepEqual(manualRecheckGroup.requiredPlatforms, ["wechat", "douyin", "windows", "android"]);
assert.ok(manualRecheckGroup.requiredInputs.includes(".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json#/manualAcceptanceChecklist"));
assert.equal(manualRecheckGroup.strictClosureCommand, "npm run test:commercial-final-acceptance-report");
assert.match(manualRecheckGroup.acceptanceCriterion, /人工复核清单/);

const dependencyGroup = checklist.requiredEvidenceGroups.find(group => group.id === "native-runtime-backend-dependencies");
assert.deepEqual(dependencyGroup.requiredInputs, []);
assert.ok(dependencyGroup.optionalInputs.includes("JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS"));
assert.ok(!dependencyGroup.requiredInputs.includes("JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR"));
assert.ok(
  dependencyGroup.optionalInputs.includes("JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR"),
  "runtime dependency report output directory must be optional because the scanner has a default report path.",
);
assert.equal(dependencyGroup.strictClosureCommand, "npm run validate:native-runtime-backend-dependencies-closed");
assert.match(dependencyGroup.acceptanceCriterion, /V8\/JSC/);
assert.match(dependencyGroup.acceptanceCriterion, /v8-inspector\.h/);
assert.match(dependencyGroup.acceptanceCriterion, /wee8/);
assert.match(dependencyGroup.acceptanceCriterion, /temporaryThirdPartyBackend/);
assert.match(dependencyGroup.acceptanceCriterion, /Windows x64/);
assert.match(dependencyGroup.acceptanceCriterion, /Android arm64-v8a/);
assert.match(dependencyGroup.acceptanceCriterion, /COFF\/PE/);
assert.match(dependencyGroup.acceptanceCriterion, /Apple 系统 JavaScriptCore framework/);

const implementationGroup = checklist.requiredEvidenceGroups.find(group => group.id === "native-runtime-backend-implementation");
assert.ok(implementationGroup.requiredInputs.includes(".generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json#/finalCommercialImplementationClosed"));
assert.equal(implementationGroup.strictClosureCommand, "npm run validate:native-runtime-backend-implementation-closed");
assert.deepEqual(implementationGroup.requiredPlatforms, ["native-runtime"]);
assert.ok(implementationGroup.requiredCommands.includes("npm run test:native-runtime-backend-implementation"));
assert.ok(implementationGroup.requiredCommands.includes("npm run validate:native-runtime-backend-implementation-closed"));
assert.match(implementationGroup.acceptanceCriterion, /QuickJS-ng/);
assert.match(implementationGroup.acceptanceCriterion, /V8/);
assert.match(implementationGroup.acceptanceCriterion, /JavaScriptCore/);
assert.match(implementationGroup.acceptanceCriterion, /NativeJsRuntimeBackend/);
assert.match(implementationGroup.acceptanceCriterion, /no-fallback/);

const webWasmRuntimeEvidenceGroup = checklist.requiredEvidenceGroups.find(group => group.id === "web-wasm-papi-runtime-evidence");
assert.ok(webWasmRuntimeEvidenceGroup.requiredInputs.includes("DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE"));
assert.equal(webWasmRuntimeEvidenceGroup.strictClosureCommand, "npm run test:douyin-renderer-runtime-evidence-final");
assert.deepEqual(webWasmRuntimeEvidenceGroup.requiredPlatforms, ["wechat", "douyin"]);
assert.ok(webWasmRuntimeEvidenceGroup.requiredCommands.includes("npm run test:wechat-devtools-runtime-log"));
assert.ok(webWasmRuntimeEvidenceGroup.requiredCommands.includes("npm run import:douyin-renderer-runtime-evidence"));
assert.ok(webWasmRuntimeEvidenceGroup.requiredCommands.includes("npm run test:douyin-renderer-runtime-evidence-final"));
assert.ok(webWasmRuntimeEvidenceGroup.requiredCommands.includes("npm run test:web-wasm-papi-performance-report"));
assert.match(webWasmRuntimeEvidenceGroup.acceptanceCriterion, /runtime-observed/);
assert.match(webWasmRuntimeEvidenceGroup.acceptanceCriterion, /papi-smoke-passed/);
assert.match(webWasmRuntimeEvidenceGroup.acceptanceCriterion, /dispatcherBackend=web-wasm-cpp/);
assert.match(webWasmRuntimeEvidenceGroup.acceptanceCriterion, /papi\.node\.get/);
assert.match(webWasmRuntimeEvidenceGroup.acceptanceCriterion, /BasketballController/);
assert.match(webWasmRuntimeEvidenceGroup.acceptanceCriterion, /elapsedMs/);
assert.match(webWasmRuntimeEvidenceGroup.acceptanceCriterion, /DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE/);

const v8Group = checklist.requiredEvidenceGroups.find(group => group.id === "native-v8-target-evidence");
assert.ok(v8Group.requiredInputs.includes("JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR"));
assert.equal(v8Group.strictClosureCommand, "npm run validate:native-v8-target-evidence-closed");
assert.deepEqual(v8Group.requiredPlatforms, ["windows", "android"]);
assert.ok(v8Group.requiredCommands.includes("npm run collect:native-v8-target-evidence"));
assert.ok(v8Group.requiredCommands.includes("npm run collect:native-v8-windows-target-evidence"));
assert.ok(v8Group.requiredCommands.includes("npm run collect:native-v8-android-device-evidence"));
assert.ok(v8Group.requiredCommands.includes("npm run import:native-v8-android-device-evidence"));
assert.match(v8Group.acceptanceCriterion, /targetArchitecture=x64/);
assert.match(v8Group.acceptanceCriterion, /targetArchitecture=arm64-v8a/);
assert.match(v8Group.acceptanceCriterion, /device\.json/);
assert.match(v8Group.acceptanceCriterion, /android-v8-startup\.log/);
assert.match(v8Group.acceptanceCriterion, /abiList 包含 arm64-v8a/);
assert.match(v8Group.acceptanceCriterion, /basketball-shoot/);
assert.match(v8Group.acceptanceCriterion, /BasketballController\.onPointerPressed/);
assert.match(v8Group.acceptanceCriterion, /COFF\/PE/);
assert.match(v8Group.acceptanceCriterion, /ar\/ELF/);
assert.match(v8Group.acceptanceCriterion, /lib\/arm64-v8a\/libjsbradge_runtime\.so/);
assert.match(v8Group.acceptanceCriterion, /sourceAudit/);
assert.match(v8Group.acceptanceCriterion, /sourceAudit\.collectorCommand/);
assert.match(v8Group.acceptanceCriterion, /sourceAudit\.sourceCommit/);
assert.match(v8Group.acceptanceCriterion, /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/);

const targetGroup = checklist.requiredEvidenceGroups.find(group => group.id === "native-target-platform-evidence");
assert.ok(targetGroup.requiredInputs.includes("JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR"));
assert.equal(targetGroup.strictClosureCommand, "npm run validate:native-target-platform-evidence-closed");
assert.deepEqual(targetGroup.requiredPlatforms, ["ios", "macos"]);
assert.ok(targetGroup.requiredCommands.includes("npm run collect:native-target-platform-evidence"));
assert.ok(targetGroup.requiredCommands.includes("npm run collect:native-target-ios-evidence"));
assert.ok(targetGroup.requiredCommands.includes("npm run collect:native-target-macos-evidence"));
assert.match(targetGroup.acceptanceCriterion, /runtimeBackend=quickjs-ng/);
assert.match(targetGroup.acceptanceCriterion, /dispatcherBackend=native-cpp/);
assert.match(targetGroup.acceptanceCriterion, /PAPI dispatch smoke/);
assert.match(targetGroup.acceptanceCriterion, /papi\.node\.get/);
assert.match(targetGroup.acceptanceCriterion, /targetArchitecture=arm64/);
assert.match(targetGroup.acceptanceCriterion, /targetArchitecture=universal/);
assert.match(targetGroup.acceptanceCriterion, /basketball-shoot/);
assert.match(targetGroup.acceptanceCriterion, /BasketballController\.onPointerPressed/);
assert.match(targetGroup.acceptanceCriterion, /\.app/);
assert.match(targetGroup.acceptanceCriterion, /Mach-O/);
assert.match(targetGroup.acceptanceCriterion, /sourceAudit/);
assert.match(targetGroup.acceptanceCriterion, /sourceAudit\.collectorCommand/);
assert.match(targetGroup.acceptanceCriterion, /sourceAudit\.sourceCommit/);
assert.match(targetGroup.acceptanceCriterion, /targetLaunch\.command/);
assert.match(targetGroup.acceptanceCriterion, /targetLaunch\.args/);
assert.match(targetGroup.acceptanceCriterion, /targetLaunch\.cwd/);
assert.match(targetGroup.acceptanceCriterion, /targetLaunch\.timeoutMs/);
assert.match(targetGroup.acceptanceCriterion, /node tools\/native-target-platform-evidence\/collect-evidence\.cjs/);
assert.match(targetGroup.acceptanceCriterion, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(targetGroup.acceptanceCriterion, /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/);

const jscGroup = checklist.requiredEvidenceGroups.find(group => group.id === "native-jsc-target-evidence");
assert.ok(jscGroup.requiredInputs.includes("JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR"));
assert.equal(jscGroup.strictClosureCommand, "npm run validate:native-jsc-target-evidence-closed");
assert.deepEqual(jscGroup.requiredPlatforms, ["ios", "macos"]);
assert.ok(jscGroup.requiredCommands.includes("npm run collect:native-jsc-target-evidence"));
assert.ok(jscGroup.requiredCommands.includes("npm run collect:native-jsc-ios-target-evidence"));
assert.ok(jscGroup.requiredCommands.includes("npm run collect:native-jsc-macos-target-evidence"));
assert.ok(jscGroup.requiredCommands.includes("npm run validate:native-jsc-target-evidence"));
assert.match(jscGroup.acceptanceCriterion, /JavaScriptCore/);
assert.match(jscGroup.acceptanceCriterion, /runtimeBackend=javascriptcore/);
assert.match(jscGroup.acceptanceCriterion, /dispatcherBackend=native-cpp/);
assert.match(jscGroup.acceptanceCriterion, /TS dispatch smoke/);
assert.match(jscGroup.acceptanceCriterion, /PAPI dispatch smoke/);
assert.match(jscGroup.acceptanceCriterion, /papi\.node\.get/);
assert.match(jscGroup.acceptanceCriterion, /basketball-shoot/);
assert.match(jscGroup.acceptanceCriterion, /BasketballController\.onPointerPressed/);
assert.match(jscGroup.acceptanceCriterion, /sourceAudit/);
assert.match(jscGroup.acceptanceCriterion, /sourceAudit\.collectorCommand/);
assert.match(jscGroup.acceptanceCriterion, /sourceAudit\.sourceCommit/);
assert.match(jscGroup.acceptanceCriterion, /targetLaunch\.command/);
assert.match(jscGroup.acceptanceCriterion, /targetLaunch\.args/);
assert.match(jscGroup.acceptanceCriterion, /targetLaunch\.cwd/);
assert.match(jscGroup.acceptanceCriterion, /targetLaunch\.timeoutMs/);
assert.match(jscGroup.acceptanceCriterion, /node tools\/native-jsc-target-evidence\/collect-evidence\.cjs/);
assert.match(jscGroup.acceptanceCriterion, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(jscGroup.acceptanceCriterion, /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/);

const markdown = fs.readFileSync(path.join(root, checklistMarkdownPath), "utf8");
const checklistText = `${JSON.stringify(checklist)}\n${markdown}`;
const mojibakePattern = createVisibleMojibakePattern();
assert.doesNotMatch(checklistText, mojibakePattern, "final evidence package checklist must be readable Chinese without mojibake.");
assert.match(markdown, /# 最终商业证据包清单/);
assert.match(markdown, /current-baseline-manual-recheck/);
assert.match(markdown, /native-runtime-backend-dependencies/);
assert.match(markdown, /可选输入/);
assert.match(markdown, /JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR/);
assert.match(
  markdown,
  /\| `native-runtime-backend-dependencies` \| windows, android, ios, macos \| - \|/,
  "无必填输入的最终证据组必须用 - 明确展示，不能留空。",
);
assert.match(markdown, /native-runtime-backend-implementation/);
assert.match(markdown, /npm run validate:native-runtime-backend-implementation-closed/);
assert.match(markdown, /web-wasm-papi-runtime-evidence/);
assert.match(markdown, /DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE/);
assert.match(markdown, /npm run test:douyin-renderer-runtime-evidence-final/);
assert.match(markdown, /native-v8-target-evidence/);
assert.match(markdown, /npm run collect:native-v8-windows-target-evidence/);
assert.match(markdown, /npm run collect:native-v8-android-device-evidence/);
assert.match(markdown, /npm run import:native-v8-android-device-evidence/);
assert.match(markdown, /device\.json/);
assert.match(markdown, /android-v8-startup\.log/);
assert.match(markdown, /abiList 包含 arm64-v8a/);
assert.match(markdown, /native-target-platform-evidence/);
assert.match(markdown, /native-jsc-target-evidence/);
assert.match(markdown, /npm run collect:native-jsc-target-evidence/);
assert.match(markdown, /npm run collect:native-jsc-ios-target-evidence/);
assert.match(markdown, /npm run collect:native-jsc-macos-target-evidence/);
assert.match(markdown, /runtimeBackend=javascriptcore/);
assert.match(markdown, /dispatcherBackend=native-cpp/);
assert.match(markdown, /PAPI dispatch smoke/);
assert.match(markdown, /papi\.node\.get/);
assert.match(markdown, /npm run collect:native-target-ios-evidence/);
assert.match(markdown, /npm run collect:native-target-macos-evidence/);
assert.match(markdown, /Windows x64/);
assert.match(markdown, /Android arm64-v8a/);
assert.match(markdown, /targetArchitecture=x64/);
assert.match(markdown, /targetArchitecture=arm64-v8a/);
assert.match(markdown, /targetArchitecture=arm64/);
assert.match(markdown, /targetArchitecture=universal/);
assert.match(markdown, /COFF\/PE/);
assert.match(markdown, /ar\/ELF/);
assert.match(markdown, /lib\/arm64-v8a\/libjsbradge_runtime\.so/);
assert.match(markdown, /\.app/);
assert.match(markdown, /Mach-O/);
assert.match(markdown, /npm run preflight:commercial-final-evidence-package/);
assert.match(markdown, /npm run validate:commercial-final-evidence-package/);
assert.match(markdown, /final-evidence-preflight\.json/);
assert.match(markdown, /final-evidence-preflight\.md/);
assert.match(markdown, /npm run validate:commercial-final-closure/);
assert.match(markdown, /basketball-shoot/);
assert.match(markdown, /BasketballController\.onPointerPressed/);
assert.match(markdown, /sourceAudit\.collectedBy/);
assert.match(markdown, /sourceAudit\.collectorCommand/);
assert.match(markdown, /targetLaunch\.command/);
assert.match(markdown, /targetLaunch\.args/);
assert.match(markdown, /targetLaunch\.cwd/);
assert.match(markdown, /targetLaunch\.timeoutMs/);
assert.match(markdown, /node tools\/native-v8-target-evidence\/collect-evidence\.cjs/);
assert.match(markdown, /node tools\/native-jsc-target-evidence\/collect-evidence\.cjs/);
assert.match(markdown, /node tools\/native-target-platform-evidence\/collect-evidence\.cjs/);
assert.match(markdown, /sourceAudit\.startupLogSha256/);
assert.match(markdown, /sourceAudit\.sourceCommit/);
assert.match(markdown, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(markdown, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.match(markdown, /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/);
assert.match(markdown, /不得声明完整最终商业级已闭合/);
assert.match(markdown, /不表示当前已经闭合/);
assert.doesNotMatch(markdown, /可以最终验收|demo|MVP|当前已闭合。|完整最终商业级已完成/);
assert.doesNotMatch(markdown, /\|[^|\r\n]*\|  \|/m, "final evidence package checklist tables must not render blank required-input cells.");
assert.doesNotMatch(markdown, /\| \|$/m, "final evidence package checklist tables must not render trailing empty columns.");

console.log("最终商业证据包清单回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}
