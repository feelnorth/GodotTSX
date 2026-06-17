const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const {
  detectOverlongCallIndirect,
  inspectWasmSections,
} = require("../tools/wechat-wasm-template/check-wechat-wasm-compatibility.cjs");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated-checks", "wechat-wasm-compatibility.json");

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

const result = spawnSync(process.execPath, ["tools/wechat-wasm-template/check-wechat-wasm-compatibility.cjs"], {
  cwd: root,
  encoding: "utf8",
  stdio: "pipe",
});

assert.strictEqual(
  result.status,
  0,
  `微信 wasm 兼容诊断命令必须可执行。\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
);
assert.ok(fs.existsSync(reportPath), `微信 wasm 兼容报告不存在：${reportPath}`);

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const wasmFiles = Array.isArray(report.wasmFiles) ? report.wasmFiles : [];
const requiredRoles = new Set(["exported-wechat-dispatcher-wasm", "source-web-dispatcher-wasm"]);

for (const role of requiredRoles) {
  const inspected = wasmFiles.find(item => item.role === role && item.status === "inspected" && item.blocking === true);
  assert.ok(
    inspected,
    `微信 wasm 兼容报告必须把 ${role} 纳入阻断检查。`,
  );
  assert.strictEqual(
    inspected.sections[0] && inspected.sections[0].customName,
    "dylink.0",
    `${role} 的第一个 wasm section 必须是 dylink.0，否则 Godot dlink loader 会报 need the dylink section to be first。`,
  );
  assert.strictEqual(inspected.overlongCallIndirectCount, 0, `${role} 不得包含 overlong call_indirect 编码。`);
}

const blockingForbidden = Array.isArray(report.blockingForbiddenFeatureArtifacts)
  ? report.blockingForbiddenFeatureArtifacts
  : [];

function countOverlongCallIndirect(bytes) {
  return detectOverlongCallIndirect(bytes, inspectWasmSections(bytes)).length;
}

function createFalsePositiveCallIndirectByteWasm() {
  return createSingleFunctionWasm({
    tableSection: null,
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
    tableSection: wasmSection(4, Buffer.concat([u32(1), Buffer.from([0x70, 0x00]), u32(1)])),
    instructions: Buffer.concat([
      Buffer.from([0x41, 0x00, 0x11]),
      u32(0),
      Buffer.from([0x80, 0x80, 0x80, 0x80, 0x00, 0x0b]),
    ]),
  });
}

function createSingleFunctionWasm({ tableSection, instructions }) {
  return Buffer.concat([
    Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
    wasmSection(1, Buffer.concat([u32(1), Buffer.from([0x60, 0x00, 0x00])])),
    tableSection || Buffer.alloc(0),
    wasmSection(3, Buffer.concat([u32(1), u32(0)])),
    wasmSection(10, Buffer.concat([u32(1), sized(Buffer.concat([u32(0), instructions]))])),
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

assert.deepStrictEqual(
  blockingForbidden,
  [],
  `微信 wasm 阻断产物不得包含不兼容 target_features：${JSON.stringify(blockingForbidden, null, 2)}`,
);

assert.strictEqual(report.status, "passed", "微信 wasm 兼容报告必须整体通过。");
