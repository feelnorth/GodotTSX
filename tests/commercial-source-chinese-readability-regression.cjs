#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");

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
    "docs/project/final-commercial-goal.md",
    "docs/project/commercial-acceptance-boundary.json",
    "docs/project/commercial-acceptance-boundary.md",
    ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json",
    ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.json",
    ".generated-checks/commercial-final-acceptance/final-evidence-handoff.md",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.json",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.md",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh",
    ".generated-checks/commercial-final-acceptance/apple-target-evidence-runner.env.example",
    "tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs",
    "tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs",
    "tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs",
    "tools/commercial-final-acceptance-report/generate-apple-target-evidence-runner.cjs",
    "tests/helpers/chinese-readability.cjs",
    "tests/commercial-acceptance-boundary-regression.cjs",
    "tests/commercial-final-acceptance-report-regression.cjs",
    "tests/commercial-final-evidence-handoff-regression.cjs",
    "tests/commercial-final-apple-target-runner-regression.cjs",
    "tests/final-commercial-goal-regression.cjs",
    ...listTestSources(),
];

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

assertFileContains("docs/project/final-commercial-goal.md", [
    "最终商业目标",
    "完整最终商业级",
]);
assertFileContains("docs/project/commercial-acceptance-boundary.md", [
    "商业验收边界清单",
    "当前商业基线证据范围",
    "不得声明完整最终商业级全平台闭合",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md", [
    "最终商业验收报告",
    "微信、抖音、Godot 编辑器、Windows、Android",
    "不得通知最终验收或声明完整最终商业级全平台闭合",
]);
assertFileContains(".generated-checks/commercial-final-acceptance/final-evidence-handoff.md", [
    "最终商业证据交接包",
    "当前不能通知最终验收",
    "人工/外部证据边界",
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
assertFileContains("tests/web-wasm-cpp-dispatcher-regression.cjs", [
    "Web/WASM C++ dispatcher 回归通过。",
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

function readJson(relativePath) {
    return JSON.parse(readText(relativePath));
}

function readText(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function listTestSources() {
    return fs.readdirSync(path.join(root, "tests"))
        .filter(name => name.endsWith(".cjs"))
        .map(name => `tests/${name}`);
}

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
