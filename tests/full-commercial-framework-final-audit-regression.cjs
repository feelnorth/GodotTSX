#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const auditPath = path.join(root, "docs/project/full-commercial-framework-final-audit.md");
assert.ok(fs.existsSync(auditPath), "final audit report must exist");

const audit = fs.readFileSync(auditPath, "utf8");

for (const heading of [
  "阶段 1：全量 Godot API 通用层",
  "阶段 2：自动 typed fast path",
  "阶段 3：复杂类型补齐",
  "阶段 4：ptrcall/direct call 高性能路径",
  "阶段 5：小游戏 typed ABI 全量同步",
  "与 GodotJS/C# 的同机性能差异",
  "最终完成判定",
]) {
  assert.match(audit, new RegExp(escapeRegExp(heading)), `missing heading: ${heading}`);
}

assert.doesNotMatch(audit, /最终完整商业级：是/);
assert.match(audit, /autoEvidenceClosed=(true|false)/);
assert.match(audit, /真实 runner 接入：/);
assert.match(audit, /JsBradge runner=.*真实 direct runner/);
assert.match(audit, /GodotJS runner=.*真实 direct runner/);
assert.match(audit, /godotVersionCompatibility=/);
assert.match(audit, /warnings=/);
assert.match(audit, /enumCount=\d+/);
assert.match(audit, /bitfieldEnumCount=\d+/);
assert.match(audit, /constantCount=\d+/);
assert.match(audit, /GODOT_FULL_ENUM_IDS/);
assert.match(audit, /GODOT_FULL_CONSTANT_IDS/);
assert.match(audit, /GODOT_FULL_ENUM_BITFIELD_FLAGS/);
assert.match(audit, /complexFacadeEvidence=true/);
assert.match(audit, /signalCallbackFacadeEvidence=true/);
assert.match(audit, /signalPayloadNormalizerEvidence=true/);
assert.match(audit, /Signal payload handler/);
assert.match(audit, /connect 方法支持 handler 函数或 callbackId 字符串/);
assert.match(audit, /函数对象自动注册到 callbackId 的运行时闭环：已完成/);
assert.match(audit, /native 仍只接收 callbackId 字符串，函数对象只存在于 JS typed callback registry/);
assert.match(audit, /signal payload 自动转换：对象引用、Vector2、Vector3、Color 已接入 Full API generated facade/);
assert.match(audit, /当前仍不宣称任意 Callable 参数完整闭合/);
assert.match(audit, /复杂嵌套容器 payload 自动转换仍是后续深化边界/);
assert.match(audit, /TypedArray、Dictionary、Callable、Signal、PackedArray/);
assert.match(audit, /最终人工验收结论必须由人工验收文档和用户确认给出/);

console.log("Full commercial framework final audit regression passed.");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
