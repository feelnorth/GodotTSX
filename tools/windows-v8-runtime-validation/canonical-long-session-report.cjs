"use strict";
// 报告仍完整输出一次；兼容历史marker，拒绝重复、截断或额外envelope字段。
const assert = require("node:assert/strict");
const LEGACY_PREFIX = "canonical_long_session_report:";
const ENVELOPE_PREFIX = '{"canonical_long_session_report":';
const SHARED_PREFIX = '{"canonical_long_session_report":true,';

function parseCanonicalLongSessionReport(output) {
  assert.equal(typeof output, "string");
  const lines = output.split(/\r?\n/u).filter(line =>
    line.startsWith(LEGACY_PREFIX) || line.startsWith(ENVELOPE_PREFIX));
  assert.equal(lines.length, 1, "必须恰有一份完整长期报告。");
  const line = lines[0];
  let body;
  if (line.startsWith(LEGACY_PREFIX)) body = line.slice(LEGACY_PREFIX.length);
  else if (line.startsWith(SHARED_PREFIX)) {
    // Godot的原紧凑排序JSON；严格剥固定外壳，payload不重新编码。
    const head = line.match(/^\{"canonical_long_session_report":true,"cycle":([1-9]\d*),"phase":"disposed","report":/u);
    const tail = line.match(/,"timestampUnixMs":([1-9]\d*)\}$/u);
    assert.ok(head && tail, "共享长期报告的固定外壳不完整。");
    assert.ok(Number.isSafeInteger(Number(head[1])) && Number.isSafeInteger(Number(tail[1])),
      "共享长期报告的cycle与timestamp必须为安全正整数。");
    body = line.slice(head[0].length, -tail[0].length);
  }
  else {
    assert.ok(line.endsWith("}"), "长期报告envelope未完整结束。");
    // 只剥固定单key外壳；额外字段/重复key会作为payload尾随内容被JSON.parse拒绝。
    body = line.slice(ENVELOPE_PREFIX.length, -1);
  }
  const report = JSON.parse(body);
  assert.ok(report !== null && typeof report === "object" && !Array.isArray(report),
    "长期报告必须为对象，完整业务断言继续由原分析器执行。");
  return report;
}

module.exports = { parseCanonicalLongSessionReport };
