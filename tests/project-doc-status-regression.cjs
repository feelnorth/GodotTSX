#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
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
// 交接文档正文有意记录了一个已被删除的历史文件名，因此它不进入"反引号 .md 引用必须存在"
// 这一项内容检查；三份状态事实文档与路线裁决文档继续接受全部内容检查。
const strictReferenceDocs = expectedDocs.filter(
  item => item !== "docs/project/godottsx-runtime-final-handoff-2026-09-03.md",
);

assert.deepEqual(listDocs(), expectedDocs);

const finalArchitecture = read("docs/project/godottsx-final-architecture-and-handoff-2026-09-04.md");
for (const phrase of [
  "generated JS 本地 fast facade",
  "callBuiltinMethodCount=0",
  "V8 Fast API 结构性不适用",
  "业务销毁与桥接回收职责分开",
  "源码核验不冒充动态测试",
  "不取消现有孤儿 Node GC 兜底",
  "P1/P2/P3 证明门",
  "PropagateException",
  "fast-api-calls-throw.js",
  "godottsx-platform-assumption-verification-2026-09-04.md",
]) {
  assert.match(finalArchitecture, new RegExp(escapeRegExp(phrase)));
}
for (const staleClaim of [
  /值类型保留原生标量调用/u,
  /builtin 的性能来源是原生绑定/u,
  /归属仍未闭合/u,
  /若无 JIT，Fast API 命中率为 0/u,
]) {
  assert.doesNotMatch(finalArchitecture, staleClaim, `最终架构仍含已被探针推翻的口径：${staleClaim}`);
}

const platformVerification = read("docs/project/godottsx-platform-assumption-verification-2026-09-04.md");
for (const phrase of [
  "iOS JavaScriptCore",
  "开发工具 NW.js",
  "开发工具 Electron",
  "小游戏暂不支持 GDExtension",
  "可编译/链接",
  "更准确说法是“不适用”",
]) {
  assert.match(platformVerification, new RegExp(escapeRegExp(phrase)));
}

const layerDesign = read("docs/project/godottsx-layer1-layer3-design-cost-model-2026-09-04.md");
assert.match(layerDesign, /callBuiltinMethodCount=0/u);
assert.match(layerDesign, /当前阻塞点/u);
for (const phrase of [
  "兼容节点 API 不检查 batch 状态，也不隐式 flush",
  "REENTRANT_SUBMIT",
  "commandIndex",
  "显式固定容量",
  "逐元素临近调用校验不得删除",
  "净增 3,584 bytes",
]) {
  assert.match(layerDesign, new RegExp(escapeRegExp(phrase)));
}
assert.match(read("docs/project/godottsx-product-route-go-no-go-2026-09-03.md"), /二次更正：所测 builtin 是 generated JS 本地 fast facade/u);

const status = read("docs/project/windows-v8-runtime-status.md");
const runtimeProvenance = [
  ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json",
  ".generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll.provenance.json",
];
const hostProvenance = [
  ".generated-checks/engine-typed-host-build/windows-editor.provenance.json",
  ".generated-checks/engine-typed-host-build/windows-template-release.provenance.json",
];
const commonHostProvenance = readJson(
  ".generated-checks/windows-v8-canonical-commercial/common-host.provenance.json",
);
for (const phrase of [
  "当前可验证事实",
  "codex/full-commercial-framework@040349fd",
  "官方 Godot 编辑器／官方导出模板＋公开 GDExtension 为默认交付路线",
  "benchmark core 只负责固定五对进程的原始样本、等价性和 provenance",
  "windows_v8_benchmark_handle_missing",
  "object_host_abi_invalid",
  "allBackendsDisposed=true",
  "teardownCompleted=true",
  "类型可暴露",
  "当前宿主可构造",
  "LightmapperRD",
  "JSB_CLASS_NOT_CONSTRUCTIBLE",
  "constructorDataCount=809",
  "全量属性族 Runtime（`dispatchCount=13, ptrcallCount=0, hostCallCount=12`）",
  "CommonJS ScriptInstance 生命周期",
  "full-property-failure-manifest.json",
  "失败时必须保留 stdout、stderr、退出状态、完整命令",
  "当前主工作树完整 Windows development-stage 与统一五产物非计时准入均以退出码 0 通过",
  "当前输入的 clean-checkout 可重建已闭合",
  "正式性能准入尚未闭合",
  "没有性能结论",
  "windowsCanonicalPerformanceClosed",
  "本轮不得重试",
  "第 5 个 canonical 共同宿主",
  "validate:windows-v8-canonical-admission",
  "统一五产物非计时准入已完成",
  "主工作树与隔离 clean checkout 分别以退出码 0 闭合",
  "两边输入项数均为 1,597",
  "没有移动或迁移 checkout",
  "70493dfe07fb44b9726df9b341d9e7fa0c0826ed3c675f1e5e16c8c541fff21f",
  "generatedReturnExplicitFreeCommitted=true",
  "windows-v8-canonical-mechanisms-20260903T081206Z-39948",
  "windows-v8-canonical-mechanisms-20260903T091857Z-17784",
  "2aa0ffdcbe09694d7c35dc3c68610309a55f2f0e5a2974e4745301d015c2317c",
  "没有任何 GodotJS 或 GodotTSX 正式进程、raw sample、sample 或 provenance",
  "Psapi.dll!GetPerformanceInfo",
  "下一次正式 run 仍须新的单次明确授权",
  "不能宣称 Windows 已冻结或框架已达到完整商业级",
  "callBuiltinMethodCount=0",
]) {
  assert.match(status, new RegExp(escapeRegExp(phrase)));
}
for (const digest of [commonHostProvenance.artifactSha256, commonHostProvenance.inputFingerprint]) {
  assert.match(status, new RegExp(escapeRegExp(digest)), "第 5 个共同宿主的当前 provenance 必须同步到状态文档");
}
for (const relativePath of [...runtimeProvenance, ...hostProvenance]) {
  const provenance = readJson(relativePath);
  assert.match(
    status,
    new RegExp(escapeRegExp(provenance.artifactSha256)),
    `${relativePath} 的当前产物 SHA 必须同步到状态文档`,
  );
}
// 状态文档必须能如实记录重建后的待验状态，不能强迫新 DLL 继承上批通过结论。
// 本轮只重建 speed/compact Runtime 并做限定非计时诊断；完整 stage 结果不能从上一产物继承。
const formalSummaryLine = status.split(/\r?\n/u).find(line => /^(?:当前正式结论|历史正式结果)：/u.test(line));
assert.match(formalSummaryLine || "", /windows-v8-canonical-mechanisms-\d{8}T\d{6}Z-\d+/u);
const documentedRun = formalSummaryLine.match(/windows-v8-canonical-mechanisms-\d{8}T\d{6}Z-\d+/u)[0];
const documentedRunDir = path.join(root, ".generated-checks/windows-v8-canonical-commercial/mechanism-runs", documentedRun);
if (formalSummaryLine.startsWith("当前正式结论：")) {
  for (const file of ["canonical-mechanism-input.json", "canonical-mechanism-report.json", "godotjs-core-comparison.json"]) {
    assert.equal(fs.existsSync(path.join(documentedRunDir, file)), true, "当前正式结果必须有原始文件，不能仅靠文档数字");
  }
  require("./helpers/windows-v8-formal-document-flags.cjs").verifyFormalDocumentFlags(
    formalSummaryLine, readJson(path.relative(root,
      path.join(documentedRunDir, "canonical-mechanism-report.json"))));
  require("./windows-v8-formal-document-flags-regression.cjs");
} else {
  assert.match(formalSummaryLine, /八项闭合／允许标志均为 false/u);
  assert.match(formalSummaryLine, /原始目录已缺失/u);
  assert.match(formalSummaryLine, /不能逐样本复核/u);
  assert.match(formalSummaryLine, /不转移到当前/u);
}
for (const relativePath of [
  ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json",
  ".generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll.provenance.json",
]) {
  const provenance = readJson(relativePath);
  const currentArtifactsLine = status.split(/\r?\n/u).find(line => line.startsWith("当前产物："));
  assert.ok(currentArtifactsLine && currentArtifactsLine.includes(provenance.artifactSha256),
    "current speed hashes must appear in the current line, not only historical sections");
  assert.ok(currentArtifactsLine.includes(provenance.sourceFingerprint));
}
assert.match(status, /(?:当前结论|补充结论)：[^\r\n]*上一批 r3 clean-checkout[^\r\n]*不能冒充当前未提交增量/u);
assert.doesNotMatch(status, /当前结论：[^\r\n]*正式性能准入[^\r\n]*已闭合/u);

const architecture = read("docs/project/windows-v8-object-lifecycle-architecture.md");
for (const phrase of [
  "主工作树已经重新闭合 Windows development-stage 与统一五产物准入",
  "当前输入的 r3 clean-checkout 可重建与统一 admission 也已闭合",
  "Puerts 对象链路",
  "GodotJS 对象链路",
  "GodotTSX 当前对象链路",
  "internal::get_object_instance_binding",
  "不能预先证明端到端一定超过 GodotJS 20%",
  "类型暴露与宿主可构造性",
  "任何具体类名都不得进入 Runtime 特判",
  "该拆分已经在当前源码中实现并通过静态回归",
  "generatedReturnExplicitFreeCommitted=true",
  "正式调度证据基础设施审核",
  "windows-v8-canonical-mechanisms-20260903T081206Z-39948",
  "Toolhelp32",
  "历史 schema 4/v1 只能按旧 WMI source map 验证",
]) {
  assert.match(architecture, new RegExp(escapeRegExp(phrase)));
}

const acceptance = read("docs/project/windows-v8-performance-acceptance.md");
for (const phrase of [
  "不承担架构探索职责",
  "约 5% 以内视为正常误差",
  "单侧 95% bootstrap 速度比下置信界达到 `1.20`",
  "性能闭合与完整商业闭合不得再混写为同一个结论",
  "只是输入诊断，不是准入结论",
  "不能按接口逐项调参",
  "完整 Windows development-stage 与 clean-checkout 可重建已闭合",
  "第 5 个 canonical 共同宿主",
  "validate:windows-v8-canonical-admission",
  "统一五产物非计时准入均已闭合",
  "正式性能仍为零样本、无结论",
  "本轮不得重试",
  "主工作树已基于当前输入重新通过完整 `test:windows-v8-development-stage`",
  "当前输入的 clean-checkout 可重建已重新闭合",
  "windows-v8-canonical-mechanisms-20260903T081206Z-39948",
  "零正式进程、零 raw sample、零 sample、零 provenance",
  "Psapi.dll!GetPerformanceInfo",
  "下一次正式入口必须重新取得用户单次明确授权",
]) {
  assert.match(acceptance, new RegExp(escapeRegExp(phrase)));
}

for (const relativePath of ["README.md", "SKILL.md", "docs/SKILL.md", ...expectedDocs.slice(1)]) {
  assert.doesNotMatch(read(relativePath), createVisibleMojibakePattern(), `${relativePath} 必须保持中文可读。`);
}
for (const relativePath of ["README.md", "SKILL.md", "docs/SKILL.md", ...strictReferenceDocs.slice(1)]) {
  const source = read(relativePath);
  for (const match of source.matchAll(/`([^`\r\n]+\.md)`/g)) {
    const rawRef = match[1].replace(/\\/g, "/");
    if (/^(?:\.\.\/)*(?:artifacts|\.generated-checks)\//u.test(rawRef)) continue;
    const referencedPath = resolveDocumentReference(relativePath, rawRef);
    assert.equal(
      fs.existsSync(path.join(root, referencedPath)),
      true,
      `${relativePath} 引用了不存在的文档：${match[1]}`,
    );
  }
}

for (const relativePath of [
  "README.md",
  "SKILL.md",
  "docs/SKILL.md",
]) {
  assert.match(read(relativePath), /windows-v8-runtime-status\.md/u);
}
assert.equal(fs.existsSync(path.join(root, "src")), false, "空壳 src 文档目录不得继续冒充活动源码层。");

const stageDocuments = [
  "README.md",
  "SKILL.md",
  "docs/project/windows-v8-runtime-status.md",
  "docs/project/windows-v8-object-lifecycle-architecture.md",
  "docs/project/windows-v8-performance-acceptance.md",
  "godot-js-bridge-demo/README.md",
  "native/godottsx_runtime/README.md",
  "native/godottsx_runtime/third_party/quickjs-ng/README.md",
  "tests/SKILL.md",
  "tools/godot-web-minigame-template/patches/README.md",
  "tools/wechat-wasm-template/README.md",
];
const stageDocumentSource = stageDocuments.map(read).join("\n");
for (const staleClaim of [
  /当前验证范围覆盖[^\r\n]*(?:Android|微信|抖音)/u,
  /Windows\/Android[^\r\n]*已闭合/u,
  /默认[^\r\n]*QuickJS/u,
  /V8 是可选[^\r\n]*后端/u,
  /尚未完成本轮 Windows 重建/u,
  /实现尚未完成 Windows 正确性/u,
  /五端共用/u,
]) {
  assert.doesNotMatch(stageDocumentSource, staleClaim, `活动说明仍含冲突阶段口径：${staleClaim}`);
}
assert.match(read("godot-js-bridge-demo/README.md"), /当前只用于 Windows V8/u);
assert.match(read("native/godottsx_runtime/README.md"), /当前唯一活动目标是 Windows V8/u);
assert.match(read("tests/SKILL.md"), /正确性通过不代表性能准入/u);
for (const relativePath of [
  "native/godottsx_runtime/third_party/quickjs-ng/README.md",
  "tools/godot-web-minigame-template/patches/README.md",
  "tools/wechat-wasm-template/README.md",
]) {
  const source = read(relativePath);
  assert.match(source, /冻结/u, `${relativePath} 必须明确为冻结输入。`);
  assert.match(source, /不属于当前 Windows V8 构建、测试或验收闭包/u);
  assert.doesNotMatch(source, /npm run|候选[^\r\n]*路线|完成后必须/u, `${relativePath} 不得保留失效命令或候选路线。`);
}

console.log("项目文档状态门禁通过。");

function listDocs() {
  const files = [];
  walk(path.join(root, "docs"), files);
  return files.map(file => path.relative(root, file).replace(/\\/g, "/")).sort();
}

function walk(directory, files) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolutePath, files);
    else files.push(absolutePath);
  }
}

function resolveDocumentReference(sourcePath, reference) {
  const normalized = reference.replace(/\\/g, "/");
  if (/^(?:docs|README\.md|SKILL\.md)/u.test(normalized)) return normalized;
  return path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), normalized));
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
