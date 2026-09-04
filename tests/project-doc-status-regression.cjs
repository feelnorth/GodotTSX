#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const expectedDocs = [
  "docs/SKILL.md",
  "docs/project/jsbradge-product-route-go-no-go-2026-09-03.md",
  "docs/project/jsbradge-runtime-final-handoff-2026-09-03.md",
  "docs/project/windows-v8-object-lifecycle-architecture.md",
  "docs/project/windows-v8-performance-acceptance.md",
  "docs/project/windows-v8-runtime-status.md",
];
// 交接文档正文有意记录了一个已被删除的历史文件名，因此它不进入"反引号 .md 引用必须存在"
// 这一项内容检查；三份状态事实文档与路线裁决文档继续接受全部内容检查。
const strictReferenceDocs = expectedDocs.filter(
  item => item !== "docs/project/jsbradge-runtime-final-handoff-2026-09-03.md",
);

assert.deepEqual(listDocs(), expectedDocs);

const status = read("docs/project/windows-v8-runtime-status.md");
const runtimeProvenance = [
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll.provenance.json",
  ".generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/jsbradge_runtime.dll.provenance.json",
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
  "codex/full-commercial-framework@c43b5967",
  "Windows V8 只允许 `engine-object-host-v1` 和 `engine-typed-host-required`",
  "Runtime 不再支持 `stock-gdextension` 可选模式",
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
  "主工作树已经基于当前输入重新通过完整 Windows development-stage 与统一五产物非计时准入",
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
  "2aa0ffdcbe09694d7c35dc3c68610309a55f2f0e5a2974e4745301d015c2317c",
  "零正式进程、零 raw sample、零 provenance",
  "Psapi.dll!GetPerformanceInfo",
  "下一次正式 run 仍须新的单次明确授权",
  "不能宣称 Windows 已冻结或框架已达到完整商业级",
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
assert.match(status, /当前结论：[^\r\n]*正确性重放[^\r\n]*主工作树[^\r\n]*完整 Windows development-stage[^\r\n]*统一五产物非计时准入[^\r\n]*r3 clean-checkout 可重建[^\r\n]*已闭合/u);
assert.doesNotMatch(status, /当前结论：[^\r\n]*正式性能准入[^\r\n]*已闭合/u);

const architecture = read("docs/project/windows-v8-object-lifecycle-architecture.md");
for (const phrase of [
  "主工作树已经重新闭合 Windows development-stage 与统一五产物准入",
  "当前输入的 r3 clean-checkout 可重建与统一 admission 也已闭合",
  "Puerts 对象链路",
  "GodotJS 对象链路",
  "JsBradge 当前对象链路",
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
    const referencedPath = resolveDocumentReference(relativePath, match[1]);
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
  "native/jsbradge_runtime/README.md",
  "native/jsbradge_runtime/third_party/quickjs-ng/README.md",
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
assert.match(read("native/jsbradge_runtime/README.md"), /当前唯一活动目标是 Windows V8/u);
assert.match(read("tests/SKILL.md"), /正确性通过不代表性能准入/u);
for (const relativePath of [
  "native/jsbradge_runtime/third_party/quickjs-ng/README.md",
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
