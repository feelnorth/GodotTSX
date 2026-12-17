const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { spawnSync } = require("child_process");
const {
  detectOverlongCallIndirect,
  inspectWasmSections,
} = require("../tools/wechat-wasm-template/check-wechat-wasm-compatibility.cjs");

const root = path.resolve(__dirname, "..");
const checkerScript = path.join(root, "tools", "wechat-wasm-template", "check-wechat-wasm-compatibility.cjs");

assert.strictEqual(
  countOverlongCallIndirect(createFalsePositiveCallIndirectByteWasm()),
  0,
  "兼容诊断必须按 wasm 指令流解析，不能把 i32.const immediate 中的 0x11 误判为 call_indirect。",
);
assert.strictEqual(
  countOverlongCallIndirect(createActualOverlongCallIndirectWasm()),
  1,
  "兼容诊断必须继续拦截真实 call_indirect 的 overlong table index 编码。",
);

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-wechat-wasm-compat-"));

try {
  // 1. Real workspace artifacts under --strict (write report into tempDir so test does not depend on .generated-checks).
  const workspaceReportPath = path.join(tempDir, "workspace-report.json");
  const workspaceRun = runCheckerCli(["--strict", `--output=${workspaceReportPath}`]);
  assert.strictEqual(
    workspaceRun.status,
    0,
    `当前工作区微信 wasm 严格检查必须通过。\nstdout:\n${workspaceRun.stdout}\nstderr:\n${workspaceRun.stderr}`,
  );
  const workspaceReport = readJson(workspaceReportPath);
  assert.strictEqual(workspaceReport.status, "passed", "工作区微信 wasm 兼容报告必须整体通过。");
  assert.deepStrictEqual(workspaceReport.missingRequiredArtifacts, [], "默认扫描模式下不得缺少必需发版产物。");
  assert.deepStrictEqual(workspaceReport.blockingFailedArtifacts, [], "阻塞级产物不得出现扫描失败。");
  assert.deepStrictEqual(workspaceReport.blockingIncompatibleArtifacts, [], "阻塞级产物不得包含 Wasm EH 第 13 节。");
  assert.deepStrictEqual(workspaceReport.blockingSharedMemoryArtifacts, [], "阻塞级产物不得声明或导入共享内存。");
  assert.deepStrictEqual(workspaceReport.blockingAtomicInstructionArtifacts, [], "阻塞级产物不得包含 0xfe 原子指令。");
  assert.deepStrictEqual(
    workspaceReport.blockingForbiddenFeatureArtifacts,
    [],
    `阻塞级产物不得包含不兼容 target_features：${JSON.stringify(workspaceReport.blockingForbiddenFeatureArtifacts, null, 2)}`,
  );
  assert.deepStrictEqual(
    workspaceReport.blockingOverlongCallIndirectArtifacts,
    [],
    "所有阻塞级角色都不得包含 overlong call_indirect 编码。",
  );

  const wasmFiles = Array.isArray(workspaceReport.wasmFiles) ? workspaceReport.wasmFiles : [];
  const installedTemplates = Array.isArray(workspaceReport.installedTemplates) ? workspaceReport.installedTemplates : [];

  const sourceDispatcherPath = path.join(
    root,
    "godot-js-bridge-demo",
    "addons",
    "godottsx_runtime",
    "bin",
    "web",
    "release",
    "godottsx_runtime.wasm",
  );
  if (fs.existsSync(sourceDispatcherPath)) {
    const inspected = wasmFiles.find(
      item => item.role === "source-web-dispatcher-wasm" && item.status === "inspected" && item.blocking === true,
    );
    assert.ok(inspected, "微信 wasm 兼容报告必须把 source-web-dispatcher-wasm 纳入阻断检查。");
    assert.strictEqual(
      inspected.sections[0] && inspected.sections[0].customName,
      "dylink.0",
      "source-web-dispatcher-wasm 的第一个 wasm section 必须是 dylink.0。",
    );
    assert.strictEqual(inspected.overlongCallIndirectCount, 0, "source-web-dispatcher-wasm 不得包含 overlong call_indirect。");
  }

  const exportedDispatcherPath = path.join(
    root,
    "godot-js-bridge-demo",
    "build",
    "wechatgame",
    "godot",
    "godottsx_runtime.wasm",
  );
  if (fs.existsSync(exportedDispatcherPath)) {
    const inspected = wasmFiles.find(
      item => item.role === "exported-wechat-dispatcher-wasm" && item.status === "inspected" && item.blocking === true,
    );
    assert.ok(inspected, "存在独立导出 dispatcher 时必须把 exported-wechat-dispatcher-wasm 纳入阻断检查。");
    assert.strictEqual(
      inspected.sections[0] && inspected.sections[0].customName,
      "dylink.0",
      "exported-wechat-dispatcher-wasm 的第一个 wasm section 必须是 dylink.0。",
    );
    assert.strictEqual(inspected.overlongCallIndirectCount, 0);
  }

  const inspectedExportedWechat = wasmFiles.find(
    item => item.role === "exported-wechat-wasm" && item.status === "inspected" && item.blocking === true,
  );
  assert.ok(inspectedExportedWechat, "默认扫描必须检出并完成扫描 exported-wechat-wasm。");
  assert.strictEqual(inspectedExportedWechat.hasExceptionSection, false);
  assert.strictEqual(inspectedExportedWechat.hasSharedMemory, false);
  assert.strictEqual(inspectedExportedWechat.atomicInstructionCount, 0);
  assert.strictEqual(inspectedExportedWechat.overlongCallIndirectCount, 0);

  const inspectedRepoTemplate = installedTemplates.find(
    item => item.role === "repo-selected-template-zip" && item.status === "inspected" && item.blocking === true,
  );
  assert.ok(inspectedRepoTemplate, "默认扫描必须检出并完成扫描仓库内置 repo-selected-template-zip。");
  assert.strictEqual(inspectedRepoTemplate.hasExceptionSection, false);

  // Advisory installed templates (if present on host) must also decode cleanly without scan failures.
  for (const tpl of installedTemplates) {
    assert.strictEqual(
      tpl.status,
      "inspected",
      `模板 ${tpl.artifact} 必须能完整扫描（不再因 0xfd/0xfe/EH 操作码失败），实际：${tpl.error || tpl.status}`,
    );
  }

  // 2. CLI regression: SIMD + bulk-memory ONLY (no atomics, no shared memory, no EH) -> --strict exit 0.
  const simdWasmPath = path.join(tempDir, "simd-clean.wasm");
  const simdReportPath = path.join(tempDir, "simd-clean-report.json");
  fs.writeFileSync(simdWasmPath, createSimdAndBulkMemoryCleanWasm());
  const simdRun = runCheckerCli(["--strict", `--wasm=exported-wechat-wasm=${simdWasmPath}`, `--output=${simdReportPath}`]);
  assert.strictEqual(
    simdRun.status,
    0,
    `合法 SIMD + bulk-memory 模块在 --strict 下必须以 0 退出。\nstdout:\n${simdRun.stdout}\nstderr:\n${simdRun.stderr}`,
  );
  const simdReport = readJson(simdReportPath);
  assert.strictEqual(simdReport.status, "passed");
  assert.strictEqual(simdReport.wasmFiles.length, 1);
  assert.strictEqual(simdReport.wasmFiles[0].status, "inspected");
  assert.strictEqual(simdReport.wasmFiles[0].hasSharedMemory, false);
  assert.strictEqual(simdReport.wasmFiles[0].atomicInstructionCount, 0);
  assert.strictEqual(simdReport.wasmFiles[0].overlongCallIndirectCount, 0);
  assert.deepStrictEqual(simdReport.blockingFailedArtifacts, []);

  // 2b. CLI regression: 0xfe atomic instruction module -> --strict exit 1.
  const atomicsWasmPath = path.join(tempDir, "atomics-op.wasm");
  const atomicsReportPath = path.join(tempDir, "atomics-op-report.json");
  fs.writeFileSync(atomicsWasmPath, createAtomicInstructionsWasm());
  const atomicsRun = runCheckerCli([
    "--strict",
    `--wasm=exported-wechat-wasm=${atomicsWasmPath}`,
    `--output=${atomicsReportPath}`,
  ]);
  assert.strictEqual(
    atomicsRun.status,
    1,
    `含 0xfe 原子指令的阻塞级模块在 --strict 下必须以 1 退出。\nstdout:\n${atomicsRun.stdout}\nstderr:\n${atomicsRun.stderr}`,
  );
  const atomicsReport = readJson(atomicsReportPath);
  assert.strictEqual(atomicsReport.status, "blocked");
  assert.strictEqual(atomicsReport.wasmFiles[0].status, "inspected");
  assert.strictEqual(atomicsReport.wasmFiles[0].atomicInstructionCount, 2);
  assert.strictEqual(atomicsReport.blockingAtomicInstructionArtifacts.length, 1);
  assert.deepStrictEqual(atomicsReport.blockingFailedArtifacts, []);

  // 2c. CLI regression: Defined shared memory module -> --strict exit 1.
  const sharedDefWasmPath = path.join(tempDir, "shared-mem-def.wasm");
  const sharedDefReportPath = path.join(tempDir, "shared-mem-def-report.json");
  fs.writeFileSync(sharedDefWasmPath, createDefinedSharedMemoryWasm());
  const sharedDefRun = runCheckerCli([
    "--strict",
    `--wasm=exported-wechat-wasm=${sharedDefWasmPath}`,
    `--output=${sharedDefReportPath}`,
  ]);
  assert.strictEqual(
    sharedDefRun.status,
    1,
    `定义共享内存的阻塞级模块在 --strict 下必须以 1 退出。\nstdout:\n${sharedDefRun.stdout}\nstderr:\n${sharedDefRun.stderr}`,
  );
  const sharedDefReport = readJson(sharedDefReportPath);
  assert.strictEqual(sharedDefReport.status, "blocked");
  assert.strictEqual(sharedDefReport.wasmFiles[0].status, "inspected");
  assert.strictEqual(sharedDefReport.wasmFiles[0].hasSharedMemory, true);
  assert.strictEqual(sharedDefReport.wasmFiles[0].sharedMemories[0].source, "memory");
  assert.strictEqual(sharedDefReport.blockingSharedMemoryArtifacts.length, 1);

  // 2d. CLI regression: Imported shared memory module -> --strict exit 1.
  const sharedImpWasmPath = path.join(tempDir, "shared-mem-import.wasm");
  const sharedImpReportPath = path.join(tempDir, "shared-mem-import-report.json");
  fs.writeFileSync(sharedImpWasmPath, createImportedSharedMemoryWasm());
  const sharedImpRun = runCheckerCli([
    "--strict",
    `--wasm=exported-wechat-wasm=${sharedImpWasmPath}`,
    `--output=${sharedImpReportPath}`,
  ]);
  assert.strictEqual(
    sharedImpRun.status,
    1,
    `导入共享内存的阻塞级模块在 --strict 下必须以 1 退出。\nstdout:\n${sharedImpRun.stdout}\nstderr:\n${sharedImpRun.stderr}`,
  );
  const sharedImpReport = readJson(sharedImpReportPath);
  assert.strictEqual(sharedImpReport.status, "blocked");
  assert.strictEqual(sharedImpReport.wasmFiles[0].hasSharedMemory, true);
  assert.strictEqual(sharedImpReport.wasmFiles[0].sharedMemories[0].source, "import");
  assert.strictEqual(sharedImpReport.blockingSharedMemoryArtifacts.length, 1);

  // 2e. CLI regression: target_features +atomics / +shared-mem -> --strict exit 1.
  const featAtomicsPath = path.join(tempDir, "target-features-atomics.wasm");
  const featAtomicsReportPath = path.join(tempDir, "target-features-atomics-report.json");
  fs.writeFileSync(featAtomicsPath, createAtomicsTargetFeaturesWasm());
  const featAtomicsRun = runCheckerCli([
    "--strict",
    `--wasm=exported-wechat-wasm=${featAtomicsPath}`,
    `--output=${featAtomicsReportPath}`,
  ]);
  assert.strictEqual(
    featAtomicsRun.status,
    1,
    `target_features 含 +atomics 或 +shared-mem 时 --strict 必须以 1 退出。\nstdout:\n${featAtomicsRun.stdout}\nstderr:\n${featAtomicsRun.stderr}`,
  );
  const featAtomicsReport = readJson(featAtomicsReportPath);
  assert.strictEqual(featAtomicsReport.status, "blocked");
  assert.strictEqual(featAtomicsReport.blockingForbiddenFeatureArtifacts.length, 1);
  assert.deepStrictEqual(
    featAtomicsReport.blockingForbiddenFeatureArtifacts[0].forbiddenTargetFeatures.map(item => item.name).sort(),
    ["atomics", "shared-mem"],
  );

  // 3. CLI regression: Wasm Exception Handling module (section 13 + EH opcodes + target_features) -> --strict exit 1.
  const ehWasmPath = path.join(tempDir, "wasm-eh.wasm");
  const ehReportPath = path.join(tempDir, "wasm-eh-report.json");
  fs.writeFileSync(ehWasmPath, createWasmExceptionHandlingModule({ injectUnknownOpcode: false }));
  const ehRun = runCheckerCli(["--strict", `--wasm=exported-wechat-wasm=${ehWasmPath}`, `--output=${ehReportPath}`]);
  assert.strictEqual(
    ehRun.status,
    1,
    `带 Wasm EH 第 13 节的模块在 --strict 下必须以 1 退出。\nstdout:\n${ehRun.stdout}\nstderr:\n${ehRun.stderr}`,
  );
  const ehReport = readJson(ehReportPath);
  assert.strictEqual(ehReport.status, "blocked");
  assert.strictEqual(ehReport.wasmFiles[0].status, "inspected", "EH 操作码必须可完整解码，不能误报扫描失败。");
  assert.strictEqual(ehReport.wasmFiles[0].hasExceptionSection, true);
  assert.strictEqual(ehReport.blockingIncompatibleArtifacts.length, 1);
  assert.strictEqual(ehReport.blockingForbiddenFeatureArtifacts.length, 1);
  assert.strictEqual(ehReport.blockingForbiddenFeatureArtifacts[0].forbiddenTargetFeatures[0].name, "exception-handling");
  assert.deepStrictEqual(ehReport.blockingFailedArtifacts, []);

  // 3b. CLI regression: EH module whose opcode scan ALSO fails -> section 13 & target_features MUST be preserved!
  const ehAndFailWasmPath = path.join(tempDir, "wasm-eh-and-scan-fail.wasm");
  const ehAndFailReportPath = path.join(tempDir, "wasm-eh-and-scan-fail-report.json");
  fs.writeFileSync(ehAndFailWasmPath, createWasmExceptionHandlingModule({ injectUnknownOpcode: true }));
  const ehAndFailRun = runCheckerCli([
    "--strict",
    `--wasm=exported-wechat-wasm=${ehAndFailWasmPath}`,
    `--output=${ehAndFailReportPath}`,
  ]);
  assert.strictEqual(
    ehAndFailRun.status,
    1,
    `同时含 Wasm EH 与扫描失败的模块在 --strict 下必须以 1 退出。\nstdout:\n${ehAndFailRun.stdout}\nstderr:\n${ehAndFailRun.stderr}`,
  );
  const ehAndFailReport = readJson(ehAndFailReportPath);
  assert.strictEqual(ehAndFailReport.status, "blocked");
  assert.strictEqual(ehAndFailReport.wasmFiles[0].status, "failed");
  assert.strictEqual(
    ehAndFailReport.wasmFiles[0].hasExceptionSection,
    true,
    "即使操作码扫描失败，第 13 节记录也必须保留在结果里。",
  );
  assert.strictEqual(
    ehAndFailReport.wasmFiles[0].forbiddenTargetFeatures.length,
    1,
    "即使操作码扫描失败，target_features 禁用项也必须保留在结果里。",
  );
  assert.strictEqual(ehAndFailReport.blockingIncompatibleArtifacts.length, 1);
  assert.strictEqual(ehAndFailReport.blockingForbiddenFeatureArtifacts.length, 1);
  assert.strictEqual(ehAndFailReport.blockingFailedArtifacts.length, 1);
  assert.match(ehAndFailReport.blockingFailedArtifacts[0].error, /0xfb/i);

  // 4. CLI regression: Non-dispatcher blocking module with overlong call_indirect -> --strict exit 1.
  const overlongWasmPath = path.join(tempDir, "main-overlong-call-indirect.wasm");
  const overlongReportPath = path.join(tempDir, "main-overlong-call-indirect-report.json");
  fs.writeFileSync(overlongWasmPath, createActualOverlongCallIndirectWasm());
  const overlongRun = runCheckerCli([
    "--strict",
    `--wasm=exported-wechat-wasm=${overlongWasmPath}`,
    `--output=${overlongReportPath}`,
  ]);
  assert.strictEqual(
    overlongRun.status,
    1,
    `非 dispatcher 阻塞角色带超长 call_indirect 时，--strict 必须以 1 退出。\nstdout:\n${overlongRun.stdout}\nstderr:\n${overlongRun.stderr}`,
  );
  const overlongReport = readJson(overlongReportPath);
  assert.strictEqual(overlongReport.status, "blocked");
  assert.strictEqual(overlongReport.wasmFiles[0].status, "inspected");
  assert.strictEqual(overlongReport.wasmFiles[0].overlongCallIndirectCount, 1);
  assert.strictEqual(overlongReport.blockingOverlongCallIndirectArtifacts.length, 1);

  // 5. CLI regression: Scan-failing blocking module (unknown opcode / corrupt header) -> fail-closed exit 1.
  const scanFailWasmPath = path.join(tempDir, "unknown-opcode.wasm");
  const scanFailReportPath = path.join(tempDir, "unknown-opcode-report.json");
  fs.writeFileSync(scanFailWasmPath, createUnknownOpcodeWasm());
  const scanFailRun = runCheckerCli([
    "--strict",
    `--wasm=exported-wechat-wasm=${scanFailWasmPath}`,
    `--output=${scanFailReportPath}`,
  ]);
  assert.strictEqual(
    scanFailRun.status,
    1,
    `阻塞级产物扫描失败时，--strict 必须失败即拦截（退出码 1）。\nstdout:\n${scanFailRun.stdout}\nstderr:\n${scanFailRun.stderr}`,
  );
  const scanFailReport = readJson(scanFailReportPath);
  assert.strictEqual(scanFailReport.status, "blocked");
  assert.strictEqual(scanFailReport.wasmFiles[0].status, "failed");
  assert.strictEqual(scanFailReport.blockingFailedArtifacts.length, 1);
  assert.match(scanFailReport.blockingFailedArtifacts[0].error, /0xfb/i);

  const corruptWasmPath = path.join(tempDir, "corrupt-header.wasm");
  const corruptReportPath = path.join(tempDir, "corrupt-header-report.json");
  fs.writeFileSync(corruptWasmPath, Buffer.from("NOT_A_WASM_BINARY"));
  const corruptRun = runCheckerCli([
    "--strict",
    `--wasm=custom-built-template-wasm=${corruptWasmPath}`,
    `--output=${corruptReportPath}`,
  ]);
  assert.strictEqual(
    corruptRun.status,
    1,
    `损坏的阻塞级 wasm 文件在 --strict 下必须以 1 退出。\nstdout:\n${corruptRun.stdout}\nstderr:\n${corruptRun.stderr}`,
  );
  const corruptReport = readJson(corruptReportPath);
  assert.strictEqual(corruptReport.status, "blocked");
  assert.strictEqual(corruptReport.blockingFailedArtifacts.length, 1);
  assert.match(corruptReport.blockingFailedArtifacts[0].error, /Invalid wasm magic header/);

  // 5b. Advisory-only scan failure must remain advisory (not fail --strict), while still recorded in failedArtifacts.
  const advisoryFailReportPath = path.join(tempDir, "advisory-fail-report.json");
  const advisoryFailRun = runCheckerCli([
    "--strict",
    `--wasm=installed-advisory-template=${scanFailWasmPath}`,
    `--output=${advisoryFailReportPath}`,
  ]);
  assert.strictEqual(
    advisoryFailRun.status,
    0,
    `仅 advisory 角色扫描失败时不应阻塞 --strict。\nstdout:\n${advisoryFailRun.stdout}\nstderr:\n${advisoryFailRun.stderr}`,
  );
  const advisoryFailReport = readJson(advisoryFailReportPath);
  assert.strictEqual(advisoryFailReport.status, "passed");
  assert.strictEqual(advisoryFailReport.failedArtifacts.length, 1);
  assert.deepStrictEqual(advisoryFailReport.blockingFailedArtifacts, []);

  // 6. CLI regression: Default scan mode with missing required release artifacts -> --strict exit 1 naming missing roles.
  const emptyRoot = path.join(tempDir, "empty-workspace");
  fs.mkdirSync(emptyRoot, { recursive: true });
  const missingBothReportPath = path.join(tempDir, "missing-both-report.json");
  const missingBothRun = runCheckerCli(["--strict", `--root=${emptyRoot}`, `--output=${missingBothReportPath}`]);
  assert.strictEqual(
    missingBothRun.status,
    1,
    `默认扫描模式下缺少必需产物时 --strict 必须以 1 退出。\nstdout:\n${missingBothRun.stdout}\nstderr:\n${missingBothRun.stderr}`,
  );
  const missingBothReport = readJson(missingBothReportPath);
  assert.strictEqual(missingBothReport.status, "blocked");
  assert.deepStrictEqual(
    missingBothReport.missingRequiredArtifacts.map(item => item.role).sort(),
    ["exported-wechat-wasm", "repo-selected-template-zip"],
  );
  assert.match(missingBothRun.stdout, /repo-selected-template-zip/);
  assert.match(missingBothRun.stdout, /exported-wechat-wasm/);

  // 6b. Missing only repo-selected-template-zip when exported-wechat-wasm exists -> still fails and names missing role.
  const partialRoot = path.join(tempDir, "partial-workspace");
  const partialWechatWasm = path.join(partialRoot, "godot-js-bridge-demo", "build", "wechatgame", "godot", "index.wasm");
  fs.mkdirSync(path.dirname(partialWechatWasm), { recursive: true });
  fs.writeFileSync(partialWechatWasm, createSimdAndBulkMemoryCleanWasm());
  const missingTplReportPath = path.join(tempDir, "missing-tpl-report.json");
  const missingTplRun = runCheckerCli(["--strict", `--root=${partialRoot}`, `--output=${missingTplReportPath}`]);
  assert.strictEqual(
    missingTplRun.status,
    1,
    `缺少 repo-selected-template-zip 时 --strict 必须以 1 退出。\nstdout:\n${missingTplRun.stdout}\nstderr:\n${missingTplRun.stderr}`,
  );
  const missingTplReport = readJson(missingTplReportPath);
  assert.strictEqual(missingTplReport.status, "blocked");
  assert.deepStrictEqual(
    missingTplReport.missingRequiredArtifacts.map(item => item.role),
    ["repo-selected-template-zip"],
  );

  // 7a. CLI regression (§0.2): detectSharedMemories throwing on malformed import section MUST still preserve
  // section 13 (EH) and forbidden target_features in the failed result and block --strict.
  const badImportEhWasmPath = path.join(tempDir, "bad-import-with-eh.wasm");
  const badImportEhReportPath = path.join(tempDir, "bad-import-with-eh-report.json");
  fs.writeFileSync(badImportEhWasmPath, createMalformedImportWithEhWasm());
  const badImportEhRun = runCheckerCli([
    "--strict",
    `--wasm=exported-wechat-wasm=${badImportEhWasmPath}`,
    `--output=${badImportEhReportPath}`,
  ]);
  assert.strictEqual(
    badImportEhRun.status,
    1,
    `detectSharedMemories 抛错且同时含 EH 的模块在 --strict 下必须以 1 退出。\nstdout:\n${badImportEhRun.stdout}\nstderr:\n${badImportEhRun.stderr}`,
  );
  const badImportEhReport = readJson(badImportEhReportPath);
  assert.strictEqual(badImportEhReport.status, "blocked");
  assert.strictEqual(badImportEhReport.wasmFiles[0].status, "failed");
  assert.strictEqual(
    badImportEhReport.wasmFiles[0].hasExceptionSection,
    true,
    "detectSharedMemories 抛错时仍必须保留已检测到的第 13 节（EH）标记。",
  );
  assert.strictEqual(badImportEhReport.blockingIncompatibleArtifacts.length, 1);
  assert.strictEqual(badImportEhReport.blockingForbiddenFeatureArtifacts.length, 1);
  assert.strictEqual(badImportEhReport.blockingFailedArtifacts.length, 1);
  assert.strictEqual(
    badImportEhReport.blockingForbiddenFeatureArtifacts[0].forbiddenTargetFeatures[0].name,
    "exception-handling",
  );

  // 7b. CLI regression (§0.2): Default scan mode automatically scans hot-update VM .wasm and .wasm.br (Brotli) as blocking.
  const huWorkspaceRoot = path.join(tempDir, "hotupdate-default-scan");
  const huWechatWasm = path.join(huWorkspaceRoot, "godot-js-bridge-demo", "build", "wechatgame", "godot", "index.wasm");
  const huTemplateZip = path.join(huWorkspaceRoot, "godot-js-bridge-demo", "export_templates", "web_nothreads_release.zip");
  const huVmWasm = path.join(huWorkspaceRoot, "tools", "godottsx-hotupdate", "bin", "godottsx_hotupdate_vm.wasm");
  const huVmBr = path.join(huWorkspaceRoot, "tools", "godottsx-hotupdate", "bin", "godottsx_hotupdate_vm.wasm.br");
  fs.mkdirSync(path.dirname(huWechatWasm), { recursive: true });
  fs.mkdirSync(path.dirname(huTemplateZip), { recursive: true });
  fs.mkdirSync(path.dirname(huVmWasm), { recursive: true });
  const cleanSimdBytes = createSimdAndBulkMemoryCleanWasm();
  fs.writeFileSync(huWechatWasm, cleanSimdBytes);
  fs.writeFileSync(huTemplateZip, createStoredZip([{ name: "index.wasm", data: cleanSimdBytes }]));
  fs.writeFileSync(huVmWasm, cleanSimdBytes);
  fs.writeFileSync(huVmBr, zlib.brotliCompressSync(cleanSimdBytes));

  const huCleanReportPath = path.join(tempDir, "hu-clean-report.json");
  const huCleanRun = runCheckerCli(["--strict", `--root=${huWorkspaceRoot}`, `--output=${huCleanReportPath}`]);
  assert.strictEqual(
    huCleanRun.status,
    0,
    `干净的热更 VM .wasm 与 .wasm.br 在默认扫描模式下必须通过 --strict。\nstdout:\n${huCleanRun.stdout}\nstderr:\n${huCleanRun.stderr}`,
  );
  const huCleanReport = readJson(huCleanReportPath);
  assert.strictEqual(huCleanReport.status, "passed");
  const scannedRoles = huCleanReport.wasmFiles.map(item => item.role);
  assert.ok(scannedRoles.includes("hotupdate-vm-wasm"), "默认扫描必须包含 hotupdate-vm-wasm");
  assert.ok(scannedRoles.includes("hotupdate-vm-wasm-br"), "默认扫描必须包含 hotupdate-vm-wasm-br");
  const brItem = huCleanReport.wasmFiles.find(item => item.role === "hotupdate-vm-wasm-br");
  assert.strictEqual(brItem.kind, "wasm-br-file");
  assert.strictEqual(brItem.status, "inspected");
  assert.strictEqual(brItem.blocking, true);
  assert.strictEqual(brItem.size, cleanSimdBytes.length);

  // Inject 0xfe atomics into .wasm.br -> default scan --strict MUST fail with exit 1!
  fs.writeFileSync(huVmBr, zlib.brotliCompressSync(createAtomicInstructionsWasm()));
  const huBadAtomicsReportPath = path.join(tempDir, "hu-bad-atomics-report.json");
  const huBadAtomicsRun = runCheckerCli(["--strict", `--root=${huWorkspaceRoot}`, `--output=${huBadAtomicsReportPath}`]);
  assert.strictEqual(
    huBadAtomicsRun.status,
    1,
    `热更 VM .wasm.br 含 0xfe 原子指令时默认扫描 --strict 必须以 1 退出。\nstdout:\n${huBadAtomicsRun.stdout}\nstderr:\n${huBadAtomicsRun.stderr}`,
  );
  const huBadAtomicsReport = readJson(huBadAtomicsReportPath);
  assert.strictEqual(huBadAtomicsReport.status, "blocked");
  assert.strictEqual(huBadAtomicsReport.blockingAtomicInstructionArtifacts.length, 1);
  assert.strictEqual(huBadAtomicsReport.blockingAtomicInstructionArtifacts[0].role, "hotupdate-vm-wasm-br");

  // Corrupt .wasm.br -> fail closed with exit 1!
  fs.writeFileSync(huVmBr, Buffer.from("not-valid-brotli-data"));
  const huCorruptBrReportPath = path.join(tempDir, "hu-corrupt-br-report.json");
  const huCorruptBrRun = runCheckerCli(["--strict", `--root=${huWorkspaceRoot}`, `--output=${huCorruptBrReportPath}`]);
  assert.strictEqual(
    huCorruptBrRun.status,
    1,
    `损坏的热更 VM .wasm.br 必须按 fail-closed 以 1 退出。\nstdout:\n${huCorruptBrRun.stdout}\nstderr:\n${huCorruptBrRun.stderr}`,
  );
  const huCorruptBrReport = readJson(huCorruptBrReportPath);
  assert.strictEqual(huCorruptBrReport.status, "blocked");
  assert.strictEqual(huCorruptBrReport.blockingFailedArtifacts.length, 1);
  assert.strictEqual(huCorruptBrReport.blockingFailedArtifacts[0].role, "hotupdate-vm-wasm-br");

  console.log("[PASS] WeChat WASM strict compatibility checker regression passed (workspace + SIMD + atomics/shared-mem ban + EH + overlong + fail-closed + missing-required + hotupdate-vm .wasm/.wasm.br).");
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}

function runCheckerCli(args) {
  return spawnSync(process.execPath, [checkerScript, ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
  });
}

function readJson(filePath) {
  assert.ok(fs.existsSync(filePath), `微信 wasm 兼容报告不存在：${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function countOverlongCallIndirect(bytes) {
  return detectOverlongCallIndirect(bytes, inspectWasmSections(bytes)).length;
}

function createFalsePositiveCallIndirectByteWasm() {
  return createSingleFunctionWasm({
    extraSections: [],
    instructions: Buffer.from([
      0x41,
      0x11,
      0x41,
      0x80,
      0x80,
      0x80,
      0x80,
      0x00,
      0x1a,
      0x1a,
      0x0b,
    ]),
  });
}

function createActualOverlongCallIndirectWasm() {
  return createSingleFunctionWasm({
    extraSections: [wasmSection(4, Buffer.concat([u32(1), Buffer.from([0x70, 0x00]), u32(1)]))],
    instructions: Buffer.concat([
      Buffer.from([0x41, 0x00, 0x11]),
      u32(0),
      Buffer.from([0x80, 0x80, 0x80, 0x80, 0x00, 0x0b]),
    ]),
  });
}

function createSimdAndBulkMemoryCleanWasm() {
  const memorySection = wasmSection(5, Buffer.concat([u32(1), Buffer.from([0x00]), u32(1)]));
  const instructions = Buffer.concat([
    // v128.const (0xfd 0x0c + 16 immediate bytes)
    Buffer.from([0xfd, 0x0c, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 4, 0, 0, 0]),
    // i32.const 0; v128.load align=2 offset=0 (0xfd 0x00 0x02 0x00)
    Buffer.from([0x41, 0x00, 0xfd, 0x00, 0x02, 0x00]),
    // i32x4.add (0xfd 0xae 0x01)
    Buffer.from([0xfd, 0xae, 0x01]),
    // v128.const; i8x16.shuffle (0xfd 0x0d + 16 lane bytes)
    Buffer.from([0xfd, 0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    Buffer.from([0xfd, 0x0d, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]),
    // i32x4.extract_lane 0 (0xfd 0x1b 0x00); drop
    Buffer.from([0xfd, 0x1b, 0x00, 0x1a]),
    // i32.const 0; i32.const 0; i32.const 0; memory.fill 0 (0xfc 0x0b 0x00)
    Buffer.from([0x41, 0x00, 0x41, 0x00, 0x41, 0x00, 0xfc, 0x0b, 0x00]),
    // end
    Buffer.from([0x0b]),
  ]);
  return createSingleFunctionWasm({
    extraSections: [memorySection],
    instructions,
    trailingSections: [createTargetFeaturesSection([{ prefix: "+", name: "simd128" }, { prefix: "+", name: "bulk-memory" }])],
  });
}

function createAtomicInstructionsWasm() {
  const memorySection = wasmSection(5, Buffer.concat([u32(1), Buffer.from([0x00]), u32(1)]));
  const instructions = Buffer.concat([
    // atomic.fence (0xfe 0x03 0x00)
    Buffer.from([0xfe, 0x03, 0x00]),
    // i32.const 0; i32.atomic.load align=2 offset=0 (0xfe 0x10 0x02 0x00); drop
    Buffer.from([0x41, 0x00, 0xfe, 0x10, 0x02, 0x00, 0x1a]),
    // end
    Buffer.from([0x0b]),
  ]);
  return createSingleFunctionWasm({
    extraSections: [memorySection],
    instructions,
  });
}

function createDefinedSharedMemoryWasm() {
  // Section 5: 1 memory with limits flag 0x03 (has max + shared), min=1, max=2
  const sharedMemSection = wasmSection(5, Buffer.concat([u32(1), Buffer.from([0x03]), u32(1), u32(2)]));
  return createSingleFunctionWasm({
    extraSections: [sharedMemSection],
    instructions: Buffer.from([0x0b]),
  });
}

function createImportedSharedMemoryWasm() {
  // Section 2: 1 import env.memory kind=0x02 limits flag=0x03 min=1 max=2
  const modName = Buffer.from("env", "utf8");
  const fieldName = Buffer.from("memory", "utf8");
  const importSection = wasmSection(
    2,
    Buffer.concat([u32(1), u32(modName.length), modName, u32(fieldName.length), fieldName, Buffer.from([0x02, 0x03]), u32(1), u32(2)]),
  );
  return createSingleFunctionWasm({
    extraSections: [],
    leadingSections: [importSection],
    instructions: Buffer.from([0x0b]),
  });
}

function createAtomicsTargetFeaturesWasm() {
  const memorySection = wasmSection(5, Buffer.concat([u32(1), Buffer.from([0x00]), u32(1)]));
  return createSingleFunctionWasm({
    extraSections: [memorySection],
    instructions: Buffer.from([0x0b]),
    trailingSections: [
      createTargetFeaturesSection([
        { prefix: "+", name: "atomics" },
        { prefix: "+", name: "shared-mem" },
      ]),
    ],
  });
}

function createWasmExceptionHandlingModule({ injectUnknownOpcode }) {
  // Section 13 (tag/exception section): 1 tag, attribute=0, type index=0
  const exceptionSection = wasmSection(13, Buffer.concat([u32(1), Buffer.from([0x00]), u32(0)]));
  const instructions = Buffer.concat([
    // try (0x06 0x40), throw 0 (0x08 0x00), catch 0 (0x07 0x00), nop, end (0x0b)
    Buffer.from([0x06, 0x40, 0x08, 0x00, 0x07, 0x00, 0x01, 0x0b]),
    injectUnknownOpcode ? Buffer.from([0xfb, 0x00]) : Buffer.alloc(0),
    Buffer.from([0x0b]),
  ]);
  return createSingleFunctionWasm({
    extraSections: [exceptionSection],
    instructions,
    trailingSections: [createTargetFeaturesSection([{ prefix: "+", name: "exception-handling" }])],
  });
}

function createMalformedImportWithEhWasm() {
  // Section 2 with unknown import kind 0x7f so detectSharedMemories throws, plus Section 13 (EH) & +exception-handling.
  const modName = Buffer.from("env", "utf8");
  const fieldName = Buffer.from("bad", "utf8");
  const badImportSection = wasmSection(
    2,
    Buffer.concat([u32(1), u32(modName.length), modName, u32(fieldName.length), fieldName, Buffer.from([0x7f])]),
  );
  const exceptionSection = wasmSection(13, Buffer.concat([u32(1), Buffer.from([0x00]), u32(0)]));
  return createSingleFunctionWasm({
    leadingSections: [badImportSection],
    extraSections: [exceptionSection],
    instructions: Buffer.from([0x0b]),
    trailingSections: [createTargetFeaturesSection([{ prefix: "+", name: "exception-handling" }])],
  });
}

function createStoredZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8); // stored
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }
  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDir, eocd]);
}

function createUnknownOpcodeWasm() {
  return createSingleFunctionWasm({
    extraSections: [],
    instructions: Buffer.from([0xfb, 0x00, 0x0b]),
  });
}

function createTargetFeaturesSection(features) {
  const name = Buffer.from("target_features", "utf8");
  const featureChunks = features.map(feature => {
    const featureName = Buffer.from(feature.name, "utf8");
    return Buffer.concat([Buffer.from(feature.prefix, "utf8"), u32(featureName.length), featureName]);
  });
  const payload = Buffer.concat([u32(name.length), name, u32(features.length), ...featureChunks]);
  return wasmSection(0, payload);
}

function createSingleFunctionWasm({ extraSections, leadingSections = [], instructions, trailingSections = [] }) {
  return Buffer.concat([
    Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
    wasmSection(1, Buffer.concat([u32(1), Buffer.from([0x60, 0x00, 0x00])])),
    ...leadingSections,
    wasmSection(3, Buffer.concat([u32(1), u32(0)])),
    ...extraSections,
    wasmSection(10, Buffer.concat([u32(1), sized(Buffer.concat([u32(0), instructions]))])),
    ...trailingSections,
  ]);
}

function wasmSection(id, payload) {
  return Buffer.concat([Buffer.from([id]), u32(payload.length), payload]);
}

function sized(payload) {
  return Buffer.concat([u32(payload.length), payload]);
}

function u32(value) {
  const out = [];
  let current = value >>> 0;
  do {
    let byte = current & 0x7f;
    current >>>= 7;
    if (current !== 0) {
      byte |= 0x80;
    }
    out.push(byte);
  } while (current !== 0);
  return Buffer.from(out);
}
