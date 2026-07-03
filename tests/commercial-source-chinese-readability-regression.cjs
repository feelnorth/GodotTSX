#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const finalAcceptanceReport = readJson(".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json");
const finalEvidenceHandoff = readJson(".generated-checks/commercial-final-acceptance/final-evidence-handoff.json");
const expectedFinalClosureText = `当前范围最终商业级闭合：${finalAcceptanceReport.conclusion.finalFullPlatformCommercialClosed ? "是" : "否"}`;
const expectedFinalAcceptanceNoticeText = finalAcceptanceReport.conclusion.finalFullPlatformCommercialClosed
    ? "当前范围可通知最终验收"
    : "当前范围不得通知最终验收";
const expectedHandoffNoticeText = finalEvidenceHandoff.canNotifyFinalAcceptance
    ? "当前可以通知最终验收"
    : "当前不能通知最终验收";

assert.equal(
    packageJson.scripts["test:commercial-source-chinese-readability"],
    "node tests/commercial-source-chinese-readability-regression.cjs",
);
assert.match(
    packageJson.scripts["test:commercial"],
    /npm run test:commercial-source-chinese-readability/,
    "商业总门禁必须覆盖中文可读性检查。",
);

const checkedFiles = [
    ...listProjectMarkdownDocs(),
    "docs/project/tech-stack.md",
    "docs/project/architecture.md",
    "docs/project/current-commercial-puerts-audit-report.md",
    "docs/project/final-commercial-goal.md",
    "docs/project/commercial-acceptance-boundary.json",
    "docs/project/commercial-acceptance-boundary.md",
    ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json",
    ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md",
    ".generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json",
    ".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.json",
    ".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.md",
    ".generated-checks/commercial-final-acceptance/commercial-final-blocker-diagnostics.json",
    ".generated-checks/commercial-final-acceptance/commercial-final-blocker-diagnostics.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-bootstrap.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-bootstrap.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-env.ps1",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1",
    ".generated-checks/commercial-final-acceptance/final-evidence-preflight.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-preflight.md",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.json",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.md",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.env.example",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.json",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.md",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.env.example.ps1",
    "tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs",
    "tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs",
    "tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs",
    "tools/commercial-final-acceptance-report/generate-apple-target-evidence-runner.cjs",
    "tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-runner.cjs",
    "tests/helpers/chinese-readability.cjs",
    "tests/commercial-acceptance-boundary-regression.cjs",
    "tests/commercial-final-acceptance-report-regression.cjs",
    "tests/commercial-final-evidence-handoff-regression.cjs",
    "tests/commercial-final-apple-target-runner-regression.cjs",
    "tests/commercial-final-android-v8-target-runner-regression.cjs",
    "tests/final-commercial-goal-regression.cjs",
    ...listTestSources(),
];

const requiredGeneratedCommercialAcceptanceFiles = [
    ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json",
    ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md",
    ".generated-checks/commercial-final-acceptance/commercial-final-blocker-diagnostics.json",
    ".generated-checks/commercial-final-acceptance/commercial-final-blocker-diagnostics.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-bootstrap.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-bootstrap.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-env.ps1",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1",
    ".generated-checks/commercial-final-acceptance/final-evidence-preflight.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-preflight.md",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.json",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.md",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.env.example",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.json",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.md",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.env.example.ps1",
    ".generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json",
];

for (const relativePath of requiredGeneratedCommercialAcceptanceFiles) {
    assert.ok(
        checkedFiles.includes(relativePath),
        `${relativePath} 必须纳入中文可读性门禁，不能留下未覆盖的最终商业生成物。`,
    );
}

const requiredGeneratedPerformanceComparisonFiles = [
    ".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.json",
    ".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.md",
];

for (const relativePath of requiredGeneratedPerformanceComparisonFiles) {
    assert.ok(
        checkedFiles.includes(relativePath),
        `${relativePath} 必须纳入中文可读性门禁，性能对比报告不能留下未覆盖的中文生成物。`,
    );
}

const windowsDefaultReadableFiles = [
    ...listProjectMarkdownDocs(),
    "docs/project/tech-stack.md",
    "docs/project/architecture.md",
    "docs/project/current-commercial-puerts-audit-report.md",
    "docs/project/final-commercial-goal.md",
    "docs/project/commercial-acceptance-boundary.md",
    "docs/project/commercial-final-evidence-package-checklist.md",
    "docs/project/commercial-final-evidence-runbook.md",
    "docs/superpowers/plans/2026-06-12-final-commercial-grade-closure.md",
    "docs/superpowers/specs/2026-06-18-high-performance-runtime-design.md",
    "docs/superpowers/plans/2026-06-18-high-performance-runtime.md",
    ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md",
    ".generated-checks/commercial-final-acceptance/commercial-final-blocker-diagnostics.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-bootstrap.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-env.ps1",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1",
    ".generated-checks/commercial-final-acceptance/final-evidence-preflight.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.md",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.md",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.md",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1",
    ".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.env.example.ps1",
    ".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.md",
];

const commercialRunnerOutputFiles = [
    "tests/run-godot-android-embedded-export.cjs",
    "tests/godot-windows-embedded-export-gate-regression.cjs",
    "tests/run-godot-basketball-validation.cjs",
    "tests/run-godot-commercial-ts-authoring-validation.cjs",
    "tests/run-godot-demo-validation.cjs",
    "tests/run-godot-editor-commercial-runtime-validation.cjs",
    "tests/run-godot-editor-debug-boundary-controls-validation.cjs",
    "tests/run-godot-editor-debug-diagnostics-validation.cjs",
    "tests/run-godot-editor-debugger-commercial-validation.cjs",
    "tests/run-godot-editor-debugger-panel-validation.cjs",
    "tests/run-godot-editor-tooling-validation.cjs",
    "tests/run-godot-embedded-js-runtime-validation.cjs",
    "tests/run-godot-ios-embedded-export.cjs",
    "tests/run-godot-jsbradge-script-template-validation.cjs",
    "tests/run-godot-macos-embedded-export.cjs",
    "tests/run-godot-native-papi-dispatcher-validation.cjs",
    "tests/run-godot-native-runtime-hardening-validation.cjs",
    "tests/run-godot-native-runtime-stability-validation.cjs",
    "tests/run-godot-native-ts-script-slot-validation.cjs",
    "tests/run-godot-quickjs-vm-debugger-validation.cjs",
    "tests/run-godot-source-line-debugger-validation.cjs",
    "tests/run-godot-web-export.cjs",
    "tests/run-godot-windows-embedded-export.cjs",
    "tests/unity-standard-compat-shader-regression.cjs",
    "tests/validate-wechat-remote-assets.cjs",
    "tools/build-minigame-js-resources/build-minigame-js-resources.cjs",
    "tools/package-douyin-minigame/package-douyin-minigame.cjs",
    "tools/package-wechat-minigame/package-wechat-minigame.cjs",
    "tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs",
];
const userVisibleEnglishOutputPattern =
    /Godot executable not found|Restored godot-js-bridge-demo\/project\.godot|WeChat remote asset download validation passed|Missing published remote asset|Refusing to access path outside expected directory|Godot Windows embedded export gate regression passed|Mini-game JS resources generated|WeChat mini-game package generated|WeChat remote assets published|Remote asset manifest|Douyin mini-game package generated/i;

const mojibakePattern = createVisibleMojibakePattern();
const replacementQuestionMarkPattern = /\?{3,}/;
for (const relativePath of checkedFiles) {
    const content = readText(relativePath);
    assert.doesNotMatch(
        content,
        mojibakePattern,
        `${relativePath} 不能包含可见乱码字符；请保持中文文档和测试源码可读。`,
    );
    assert.doesNotMatch(
        content,
        replacementQuestionMarkPattern,
        `${relativePath} 不能包含连续问号占位；请保持中文文档和测试源码可读。`,
    );
}
for (const relativePath of windowsDefaultReadableFiles) {
    assertUtf8Bom(
        relativePath,
        `${relativePath} 必须带 UTF-8 BOM，保证 Windows PowerShell 5.1 默认读取时中文不乱码。`,
    );
}
for (const relativePath of commercialRunnerOutputFiles) {
    assert.doesNotMatch(
        readText(relativePath),
        userVisibleEnglishOutputPattern,
        `${relativePath} 的商业验收 runner 用户可见输出必须使用中文。`,
    );
}

assertFileContains("docs/project/final-commercial-goal.md", [
    "最终商业目标",
    "完整最终商业级",
]);
assertFileContains("docs/superpowers/specs/2026-06-18-high-performance-runtime-design.md", [
    "高性能运行时商业化设计规格",
    "方案 C",
    "native-typed-binding",
    "web-wasm-typed-abi",
    "PAPI 不属于商业热路径",
]);
assertFileContains("docs/superpowers/plans/2026-06-18-high-performance-runtime.md", [
    "高性能 Typed Runtime 实现计划",
    "生成器与 API 白名单",
    "Native object/value handle 模型",
    "小游戏 typed ABI",
    "删除 PAPI 商业入口",
]);
assertFileContains("docs/project/commercial-acceptance-boundary.md", [
    "商业验收边界清单",
    "当前商业基线证据范围",
    "微信、抖音、Godot 编辑器、Windows、Android 属于当前最终商业级验证范围",
    "iOS/macOS 以及依赖 Apple 目标运行环境的 JavaScriptCore 证据不纳入本轮最终商业级验证范围",
]);
assertFileContains("docs/project/tech-stack.md", [
    "JsBradge 技术栈",
    "TS -> Native JS Runtime -> generated typed binding -> Godot MethodBind/ptrcall",
    "dispatcherBackend=native-typed-binding",
    "dispatcherBackend=web-wasm-typed-abi",
    "`gd-reference` 只用于语义对照、诊断和一致性回归",
    "Windows V8 与 Android V8 标准目标证据已闭合",
    "iOS/macOS JavaScriptCore 目标证据",
]);
assertFileDoesNotContain("docs/project/tech-stack.md", [
    "GDScript 或后续原生扩展 dispatcher",
    "GDScript：Godot 侧 `api_call` dispatcher",
]);
assertFileContains("docs/project/architecture.md", [
    "native-typed-binding",
    "dispatcherBackend=web-wasm-typed-abi",
    "Typed Binding / Web WASM Typed ABI 层",
    "`gd-reference`",
]);
assertFileContains("docs/project/current-commercial-puerts-audit-report.md", [
    "当前商业化 Puerts 对比审计报告",
    "minigame-typed-abi-performance-report",
    "dispatcherBackend=web-wasm-typed-abi",
    "dispatcherBackend=native-typed-binding",
    "当前范围最终商业级证据已闭合",
    "Android V8 目标证据已闭合",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md", [
    "最终商业验收报告",
    "微信、抖音、Godot 编辑器、Windows、Android",
    expectedFinalClosureText,
    expectedFinalAcceptanceNoticeText,
]);
assertFileContains(".generated-checks/commercial-final-acceptance/final-evidence-handoff.md", [
    "最终商业证据交接包",
    expectedHandoffNoticeText,
    "人工/外部证据边界",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json", [
    "编辑器/Windows/Android 内嵌 JS 引擎",
    "微信/抖音走 Godot WebGL direct",
    "TypeScript 可作为 Godot Script 资源挂载到原生节点",
    "V8 Inspector 调试目标证据闭合",
]);
assertFileContains(".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.json", [
    "GodotJS 与 JsBradge 同属 Godot 原生 JS 绑定问题域",
    "Puerts/Unity 跨引擎变量不进入本报告性能判定",
    "JsBradge 在 GodotJS 同机核心桥接热路径对比中不慢于 GodotJS",
]);
assertFileContains(".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.md", [
    "GodotJS 直连性能对比报告",
    "性能声明允许：是",
    "没有 `measured-same-device-benchmark` GodotJS 输入时，不允许声明超过或不慢于 GodotJS",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.md", [
    "Apple 目标证据执行器",
    "干净工作区",
    "必填环境变量",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh", [
    "缺少必填环境变量",
    "缺少构建产物文件",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.env.example", [
    "Apple 目标证据执行器环境变量模板",
    "不能依赖默认 macos-inspect 路径",
    "必填：Apple 目标设备、runner 与启动命令",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.md", [
    "Android V8 目标证据执行器",
    "ro.product.cpu.abi=x86_64",
    "ro.product.cpu.abilist",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1", [
    "缺少必填环境变量",
    "Android V8 目标环境预检通过",
    "具备 x86_64 runtime ABI",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.env.example.ps1", [
    "Android V8 目标证据执行器环境变量模板",
    "不代表最终商业闭合",
    "JSBRADGE_ANDROID_V8_SERIAL",
]);
assertFileContains("tests/web-wasm-cpp-dispatcher-regression.cjs", [
    "Web/WASM typed ABI dispatcher regression passed.",
]);
assertFileContains("tests/web-minigame-native-runtime-isolation-regression.cjs", [
    "Web 小游戏原生 runtime 隔离回归通过。",
]);
assertFileContains("tests/commercial-high-performance-path-gates-regression.cjs", [
    "商业高性能路径门禁回归通过。",
]);
assertFileContains("tests/minigame-commercial-manifest-contract-regression.cjs", [
    "小游戏商业 manifest 合同回归通过。",
]);
assertFileContains("tests/validate-wechat-minigame-package.cjs", [
    "微信小游戏包验证通过。",
]);
assertFileContains("tests/validate-douyin-minigame-package.cjs", [
    "抖音小游戏包验证通过。",
]);

console.log("商业中文可读性门禁通过。");

function assertFileContains(relativePath, expectedFragments) {
    const content = readText(relativePath);
    for (const fragment of expectedFragments) {
        assert.match(
            content,
            new RegExp(escapeRegExp(fragment)),
            `${relativePath} 必须包含中文关键句：${fragment}`,
        );
    }
}

function assertFileDoesNotContain(relativePath, forbiddenFragments) {
    const content = readText(relativePath);
    for (const fragment of forbiddenFragments) {
        assert.doesNotMatch(
            content,
            new RegExp(escapeRegExp(fragment)),
            `${relativePath} 不得继续包含过期技术栈描述：${fragment}`,
        );
    }
}

function readJson(relativePath) {
    return JSON.parse(readText(relativePath));
}

function readText(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function assertUtf8Bom(relativePath, message) {
    const buffer = fs.readFileSync(path.join(root, relativePath));
    assert.equal(buffer[0], 0xef, message);
    assert.equal(buffer[1], 0xbb, message);
    assert.equal(buffer[2], 0xbf, message);
}

function listTestSources() {
    return fs.readdirSync(path.join(root, "tests"))
        .filter(name => name.endsWith(".cjs"))
        .map(name => `tests/${name}`);
}

function listProjectMarkdownDocs() {
    return fs.readdirSync(path.join(root, "docs", "project"))
        .filter(name => name.endsWith(".md"))
        .map(name => `docs/project/${name}`);
}

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
