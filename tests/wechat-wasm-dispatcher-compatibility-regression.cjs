const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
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
  assert.deepStrictEqual(workspaceReport.blockingFailedArtifacts, [], "阻塞级产物不得出现扫描失败。");
  assert.deepStrictEqual(workspaceReport.blockingIncompatibleArtifacts, [], "阻塞级产物不得包含 Wasm EH 第 13 节。");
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

  const exportedWechatWasmPath = path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "godot", "index.wasm");
  if (fs.existsSync(exportedWechatWasmPath)) {
    const inspected = wasmFiles.find(
      item => item.role === "exported-wechat-wasm" && item.status === "inspected" && item.blocking === true,
    );
    assert.ok(inspected, "存在导出的微信主 wasm 时必须完成扫描并纳入阻断检查。");
    assert.strictEqual(inspected.hasExceptionSection, false);
    assert.strictEqual(inspected.overlongCallIndirectCount, 0);
  }

  const repoTemplatePath = path.join(root, "godot-js-bridge-demo", "export_templates", "web_nothreads_release.zip");
  if (fs.existsSync(repoTemplatePath)) {
    const inspectedRepoTemplate = installedTemplates.find(
      item => item.role === "repo-selected-template-zip" && item.status === "inspected" && item.blocking === true,
    );
    assert.ok(inspectedRepoTemplate, "仓库内置 web_nothreads_release.zip 必须纳入阻断检查且扫描通过。");
    assert.strictEqual(inspectedRepoTemplate.hasExceptionSection, false);
  }

  // Advisory installed templates (if present on host) must also decode cleanly without scan failures.
  for (const tpl of installedTemplates) {
    assert.strictEqual(
      tpl.status,
      "inspected",
      `模板 ${tpl.artifact} 必须能完整扫描（不再因 0xfd/0xfe/EH 操作码失败），实际：${tpl.error || tpl.status}`,
    );
  }

  // 2. CLI regression: SIMD + bulk-memory + atomics module (no EH, no overlong) -> --strict exit 0.
  const simdWasmPath = path.join(tempDir, "simd-clean.wasm");
  const simdReportPath = path.join(tempDir, "simd-clean-report.json");
  fs.writeFileSync(simdWasmPath, createSimdAndAtomicsCleanWasm());
  const simdRun = runCheckerCli(["--strict", `--wasm=exported-wechat-wasm=${simdWasmPath}`, `--output=${simdReportPath}`]);
  assert.strictEqual(
    simdRun.status,
    0,
    `合法 SIMD 模块在 --strict 下必须以 0 退出。\nstdout:\n${simdRun.stdout}\nstderr:\n${simdRun.stderr}`,
  );
  const simdReport = readJson(simdReportPath);
  assert.strictEqual(simdReport.status, "passed");
  assert.strictEqual(simdReport.wasmFiles.length, 1);
  assert.strictEqual(simdReport.wasmFiles[0].status, "inspected");
  assert.strictEqual(simdReport.wasmFiles[0].overlongCallIndirectCount, 0);
  assert.deepStrictEqual(simdReport.blockingFailedArtifacts, []);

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

  console.log("[PASS] WeChat WASM strict compatibility checker regression passed (workspace + SIMD + EH + overlong + fail-closed).");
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

function createSimdAndAtomicsCleanWasm() {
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
    // atomic.fence (0xfe 0x03 0x00)
    Buffer.from([0xfe, 0x03, 0x00]),
    // end
    Buffer.from([0x0b]),
  ]);
  return createSingleFunctionWasm({
    extraSections: [memorySection],
    instructions,
    trailingSections: [createTargetFeaturesSection([{ prefix: "+", name: "simd128" }])],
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

function createSingleFunctionWasm({ extraSections, instructions, trailingSections = [] }) {
  return Buffer.concat([
    Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
    wasmSection(1, Buffer.concat([u32(1), Buffer.from([0x60, 0x00, 0x00])])),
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
