#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const ALLOWED_JSB_CLASS_SYMBOLS = new Set([
  "JSB_CLASS_OBJECT",
  "JSB_CLASS_REFCOUNTED",
  "JSB_CLASS_NODE",
  "JSB_CLASS_RESOURCE",
  "JSB_CLASS_SCENETREE",
  "JSB_CLASS_SCRIPT",
  "JSB_CLASS_NOT_CONSTRUCTIBLE",
]);

const ALLOWED_JSB_METHOD_SYMBOLS = new Set([
  "JSB_METHOD_NOT_BOUND",
  "JSB_METHOD_CALL_KIND_MISMATCH",
  "JSB_METHOD_OBJECT_GET_CLASS",
]);

const NUMERIC_ID_COMPARISON_PATTERN =
  /\b(?:class_id|classId|declaring_class_id|method_id|methodId)\s*(?:===?|!==?)\s*(?:[1-9]\d{2,})\b/g;

const PARALLEL_HACK_PATTERN =
  /0x20000000|sample_mouse_button_mask|active_input_turn_word|__jsbradgeWebInputState|\binputState\b|REF_OBJ_RESOURCE_LOAD/g;

const DEMO_LEAKAGE_PATTERN =
  /\b(?:JSGameManager|JSBallBehaviour|BallSpawnPoint|ScoredTrigger|basketball-ts-shot)\b/g;

const TARGET_DIRECTORIES = [
  { relDir: "native/jsbradge_runtime/core", exts: new Set([".h", ".cpp"]), isCpp: true },
  { relDir: "native/jsbradge_runtime/godot", exts: new Set([".h", ".cpp"]), isCpp: true },
  { relDir: "native/jsbradge_runtime/web", exts: new Set([".h", ".cpp"]), isCpp: true },
  { relDir: "native/jsbradge_runtime/backends/v8", exts: new Set([".h", ".cpp"]), isCpp: true },
  { relDir: "js-core", exts: new Set([".ts"]), isCpp: false },
  { relDir: "wechat-host", exts: new Set([".js"]), isCpp: false },
  { relDir: "douyin-host", exts: new Set([".js"]), isCpp: false },
];

function collectScanTargets() {
  const results = [];
  for (const spec of TARGET_DIRECTORIES) {
    const absDir = path.join(root, spec.relDir);
    if (!fs.existsSync(absDir)) continue;
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name);
      if (!spec.exts.has(ext)) continue;
      results.push({
        relPath: `${spec.relDir}/${entry.name}`,
        absPath: path.join(absDir, entry.name),
        isCpp: spec.isCpp,
      });
    }
  }
  results.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return results;
}

function stripCommentsPreservingLines(source, allowBacktick) {
  let out = "";
  let i = 0;
  let state = "code"; // code | sq | dq | bt | line | block
  while (i < source.length) {
    const ch = source[i];
    const next = i + 1 < source.length ? source[i + 1] : "";
    if (state === "code") {
      if (ch === "/" && next === "/") {
        state = "line";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "/" && next === "*") {
        state = "block";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === '"') {
        state = "dq";
      } else if (ch === "'") {
        state = "sq";
      } else if (allowBacktick && ch === "`") {
        state = "bt";
      }
      out += ch;
      i += 1;
      continue;
    }
    if (state === "line") {
      if (ch === "\n") {
        state = "code";
        out += "\n";
      } else {
        out += ch === "\r" ? "\r" : " ";
      }
      i += 1;
      continue;
    }
    if (state === "block") {
      if (ch === "*" && next === "/") {
        state = "code";
        out += "  ";
        i += 2;
      } else {
        out += ch === "\n" || ch === "\r" ? ch : " ";
        i += 1;
      }
      continue;
    }
    if (state === "dq" || state === "sq" || state === "bt") {
      out += ch;
      if (ch === "\\" && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if ((state === "dq" && ch === '"') || (state === "sq" && ch === "'") || (state === "bt" && ch === "`")) {
        state = "code";
      }
      i += 1;
      continue;
    }
  }
  return out;
}

function stripCppTestProbeBlocks(source) {
  const lines = source.split(/\r?\n/u);
  const stack = [];
  const keptLines = new Array(lines.length);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const trimmed = line.trim();
    const parentExcluded = stack.length > 0 ? stack[stack.length - 1].exclude : false;

    if (/^#\s*(?:if|ifdef|ifndef)\b/u.test(trimmed)) {
      const hasProbeCondition =
        /\bJSBRADGE_ENABLE_TEST_PROBES\b/u.test(trimmed) &&
        !/!\s*JSBRADGE_ENABLE_TEST_PROBES\b/u.test(trimmed);
      stack.push({
        exclude: parentExcluded || hasProbeCondition,
        isProbe: !parentExcluded && hasProbeCondition,
      });
      keptLines[idx] = line;
      continue;
    }
    if (/^#\s*else\b/u.test(trimmed)) {
      if (stack.length > 0 && stack[stack.length - 1].isProbe) {
        const outerExcluded = stack.length > 1 ? stack[stack.length - 2].exclude : false;
        stack[stack.length - 1].exclude = outerExcluded || !stack[stack.length - 1].exclude;
      }
      keptLines[idx] = line;
      continue;
    }
    if (/^#\s*elif\b/u.test(trimmed)) {
      if (stack.length > 0 && stack[stack.length - 1].isProbe) {
        const outerExcluded = stack.length > 1 ? stack[stack.length - 2].exclude : false;
        const hasProbeCondition = /\bJSBRADGE_ENABLE_TEST_PROBES\b/u.test(trimmed);
        stack[stack.length - 1].exclude = outerExcluded || hasProbeCondition;
      }
      keptLines[idx] = line;
      continue;
    }
    if (/^#\s*endif\b/u.test(trimmed)) {
      if (stack.length > 0) {
        stack.pop();
      }
      keptLines[idx] = line;
      continue;
    }
    keptLines[idx] = parentExcluded ? "" : line;
  }
  return keptLines.join("\n");
}

function findLineViolations(fileSpec) {
  const raw = fs.readFileSync(fileSpec.absPath, "utf8");
  const commentStripped = stripCommentsPreservingLines(raw, !fileSpec.isCpp);
  const preprocessed = fileSpec.isCpp
    ? stripCppTestProbeBlocks(commentStripped)
    : commentStripped;
  const lines = preprocessed.split(/\r?\n/u);
  const violations = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNumber = i + 1;

    for (const match of line.matchAll(/\bJSB_CLASS_[A-Z0-9_]+\b/g)) {
      if (!ALLOWED_JSB_CLASS_SYMBOLS.has(match[0])) {
        violations.push(`${fileSpec.relPath}:${lineNumber} 禁止硬编码具体类常量 ${match[0]}`);
      }
    }
    for (const match of line.matchAll(/\bJSB_METHOD_[A-Z0-9_]+\b/g)) {
      if (!ALLOWED_JSB_METHOD_SYMBOLS.has(match[0])) {
        violations.push(`${fileSpec.relPath}:${lineNumber} 禁止硬编码具体方法常量 ${match[0]}`);
      }
    }
    for (const match of line.matchAll(NUMERIC_ID_COMPARISON_PATTERN)) {
      violations.push(`${fileSpec.relPath}:${lineNumber} 禁止硬编码类/方法数字 ID 判断：${match[0]}`);
    }
    for (const match of line.matchAll(PARALLEL_HACK_PATTERN)) {
      violations.push(`${fileSpec.relPath}:${lineNumber} 禁止回流平行输入状态/特判符号：${match[0]}`);
    }
    for (const match of line.matchAll(DEMO_LEAKAGE_PATTERN)) {
      violations.push(`${fileSpec.relPath}:${lineNumber} 禁止运行时/宿主层夹带 Demo 业务符号：${match[0]}`);
    }
  }
  return violations;
}

const targets = collectScanTargets();
assert.ok(targets.length >= 20, `待扫描的运行时源码文件数异常偏少：${targets.length}`);

const allViolations = [];
for (const fileSpec of targets) {
  allViolations.push(...findLineViolations(fileSpec));
}

assert.equal(
  allViolations.length,
  0,
  `检测到运行时/宿主层存在禁止的具体类/方法硬编码或特判：\n${allViolations.join("\n")}`,
);

console.log("运行时零具体类/方法特判反硬编码门禁通过。");
