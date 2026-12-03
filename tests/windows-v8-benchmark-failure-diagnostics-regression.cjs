#!/usr/bin/env node
"use strict";

// 纯 Node／临时文件与故障注入；不启动 Godot、正式采样、构建或系统资源查询。
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const writer = require("../tools/windows-v8-benchmark-core/report-writer.cjs");
const { serializeBenchmarkFailure } = writer;
const { firstReportSemanticDifference: diff, semanticPayloadSummary, attachRejectedReportPayloads, retainBenchmarkReportFailureWithHooks: retain, captureReportFailureResources, runGitCaptureWithHooks } = writer.__testOnly;

let cases = 0;
function check(name, callback) { callback(); cases += 1; }
const sha = value => crypto.createHash("sha256").update(value).digest("hex");
const read = p => JSON.parse(fs.readFileSync(p, "utf8"));
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-report-failure-"));
const directory = name => { const p = path.join(fixtureRoot, name); fs.mkdirSync(p); return p; };
const dummyResources = (pid, policy, options) => {
  assert.equal(pid, process.pid);
  assert.equal(policy, null, "failure observations must not apply scheduling policy");
  assert.deepEqual(options, { includeAncestry: false, includeResources: true });
  return { processId: pid, resourceEvidence: { fixtureOnly: true } };
};
const hooks = { platform: "win32", captureWindowsProcessScheduling: dummyResources };
try {
  check("error code/stage/cause", () => {
    const inner = Object.assign(new Error("spawn failed"), { code: "ENOMEM", syscall: "spawnSync git" });
    const error = Object.assign(new Error("verification failed", { cause: inner }), { code: "PROVENANCE_FAILED", stage: "artifact" });
    const result = serializeBenchmarkFailure(error);
    assert.equal(result.code, "PROVENANCE_FAILED"); assert.equal(result.stage, "artifact");
    assert.equal(result.cause.code, "ENOMEM"); assert.equal(result.cause.syscall, "spawnSync git");
    assert.equal(error.cause, inner);
  });
  check("normal native stack is retained", () => {
    const result = serializeBenchmarkFailure(new Error("native fixture stack"));
    assert.match(result.stack, /Error: native fixture stack/u);
    assert.match(result.stack, /windows-v8-benchmark-failure-diagnostics-regression\.cjs/u);
  });
  check("custom stack getter is not invoked", () => {
    let calls = 0; const e = new Error("fixture");
    Object.defineProperty(e, "stack", { get() { calls += 1; throw new Error("not permitted"); } });
    assert.equal(serializeBenchmarkFailure(e).stack, "[accessor not evaluated]"); assert.equal(calls, 0);
  });
  check("custom stack formatter is not invoked", () => {
    const saved = Object.getOwnPropertyDescriptor(Error, "prepareStackTrace"), e = new Error("fixture"); let calls = 0;
    try {
      Error.prepareStackTrace = () => { calls += 1; throw new Error("not permitted"); };
      assert.equal(serializeBenchmarkFailure(e).stack, "[accessor not evaluated]"); assert.equal(calls, 0);
    } finally { if (saved) Object.defineProperty(Error, "prepareStackTrace", saved); else delete Error.prepareStackTrace; }
  });
  check("error name/message getter is not invoked by stack formatting", () => {
    const e = new Error("fixture"); let calls = 0;
    Object.defineProperty(e, "name", { get() { calls += 1; throw new Error("not permitted"); } });
    assert.equal(serializeBenchmarkFailure(e).stack, "[accessor not evaluated]"); assert.equal(calls, 0);
  });
  check("getter/toJSON/environment are not read", () => {
    let calls = 0;
    const error = new Error("original");
    Object.defineProperty(error, "cause", { get() { calls += 1; throw new Error("must not invoke"); } });
    error.failureDiagnostics = { safe: true, get hidden() { calls += 1; }, toJSON() { calls += 1; } };
    error.env = { secret: "not diagnostic input" };
    const result = serializeBenchmarkFailure(error);
    assert.equal(calls, 0); assert.equal(result.env, undefined); assert.equal(result.failureDiagnostics.hidden, "[accessor not evaluated]");
  });
  check("cause cycles", () => { const e = new Error("cycle"); e.cause = e; assert.equal(serializeBenchmarkFailure(e).cause.truncated, true); });
  check("cause depth", () => {
    let e = new Error("root"); for (let i = 0; i < 20; i++) e = new Error("wrapper", { cause: e });
    let result = serializeBenchmarkFailure(e); for (let i = 0; i < 6; i++) result = result.cause;
    assert.equal(result.truncated, true);
  });
  check("text and property budgets", () => {
    const e = new Error("x".repeat(200000)); e.failureDiagnostics = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`field${i}`, "y".repeat(10000)]));
    const result = serializeBenchmarkFailure(e);
    assert.equal(result.message.truncated, true); assert.ok(JSON.stringify(result).length < 65000); assert.equal(result.failureDiagnostics.$diagnosticTruncated, true);
  });
  check("throw primitives", () => { assert.equal(serializeBenchmarkFailure("original text").message, "original text"); assert.equal(serializeBenchmarkFailure(null).name, "NonErrorThrown"); });
  check("prototype pollution key is inert", () => {
    const e = new Error("safe"); e.failureDiagnostics = JSON.parse('{"__proto__":{"polluted":true}}');
    const result = serializeBenchmarkFailure(e); assert.equal({}.polluted, undefined); assert.equal(result.failureDiagnostics.__proto__.polluted, true);
  });
  check("sorted semantic keys", () => { assert.equal(diff({ z: 1, a: 2 }, { a: 3, z: 4 }).pointer, "/a"); });
  check("key order and negative zero are not differences", () => { assert.equal(diff({ z: -0, a: [true] }, { a: [true], z: 0 }), null); });
  check("array numeric order", () => {
    const a = Array(12).fill(0), b = a.slice(); b[2] = 1; b[10] = 1; assert.equal(diff(a, b).pointer, "/2");
  });
  check("missing is not null", () => { const d = diff({}, { value: null }); assert.equal(d.actual.present, false); assert.equal(d.expected.type, "null"); });
  check("type difference", () => { assert.equal(diff({ a: [] }, { a: {} }).pointer, "/a"); });
  check("JSON pointer escaping", () => { assert.equal(diff({ "a~/b": 1 }, { "a~/b": 2 }).pointer, "/a~0~1b"); });
  check("preview and path limits", () => {
    const key = "k".repeat(5000), d = diff({ [key]: "a".repeat(1000) }, { [key]: "b".repeat(1000) });
    assert.equal(d.pointer.length, 4096); assert.equal(d.pointerTruncated, true); assert.equal(d.actual.preview.length, 256); assert.equal(d.actual.truncated, true);
  });
  check("diagnostic scan depth", () => {
    let a = 1, b = 2; for (let i = 0; i < 140; i++) { a = { child: a }; b = { child: b }; }
    assert.equal(diff(a, b).truncated, true);
  });
  check("UTF-8 chunk hash", () => {
    const text = "a".repeat(16383) + "\u{1f3c0}" + "中".repeat(18000);
    assert.deepEqual(semanticPayloadSummary(text), { bytes: Buffer.byteLength(text), sha256: sha(text) });
  });
  for (const [label, result, code] of [
    ["spawn", { status: null, error: Object.assign(new Error("cannot allocate"), { code: "ENOMEM" }), stderr: "" }, "ENOMEM"],
    ["exit", { status: 128, signal: null, stderr: Buffer.from("fatal: Out of memory") }, "GIT_EVIDENCE_CAPTURE_FAILED"],
    ["signal", { status: null, signal: "SIGTERM", stderr: "terminated" }, "GIT_EVIDENCE_CAPTURE_FAILED"],
  ]) check(`Git ${label} rejection preserves details without retry`, () => {
    let calls = 0;
    assert.throws(() => runGitCaptureWithHooks(fixtureRoot, ["status"], "fixture status", 1048576, { spawnSync() { calls += 1; return result; } }), error => {
      assert.equal(error.code, code); assert.equal(error.stage, "worktree-git-capture");
      assert.equal(error.failureDiagnostics.status, result.status); assert.equal(error.failureDiagnostics.signal, result.signal || null);
      if (result.error) assert.equal(error.cause, result.error);
      return true;
    });
    assert.equal(calls, 1);
  });
  check("resources observe only once", () => {
    let calls = 0;
    const resources = captureReportFailureResources({ platform: "win32", captureWindowsProcessScheduling(...args) { calls += 1; return dummyResources(...args); } });
    assert.equal(calls, 1); assert.equal(resources.windows.status, "captured"); assert.ok(resources.nodeMemoryUsage.heapUsed > 0);
    assert.equal(resources.phase, "post-report-failure-diagnostic-only");
  });
  check("resource failure is not zero or success", () => {
    let calls = 0;
    const resources = captureReportFailureResources({ platform: "win32", captureWindowsProcessScheduling() { calls += 1; throw Object.assign(new Error("query timeout"), { code: "ETIMEDOUT" }); } });
    assert.equal(calls, 1); assert.equal(resources.windows.status, "failed"); assert.equal(resources.windows.error.code, "ETIMEDOUT");
  });
  check("non-Windows does not query Windows", () => { assert.equal(captureReportFailureResources({ platform: "linux", captureWindowsProcessScheduling() { throw new Error("must not run"); } }).windows.status, "not-applicable"); });
  check("exact two snapshots and original inputs retained", () => {
    const run = directory("retained"), original = path.join(run, "sample.json"); fs.writeFileSync(original, "original bytes");
    const a = JSON.stringify({ value: "a".repeat(16370) + "\u{1f3c0}", flag: false }), b = JSON.stringify({ flag: true, value: "b" });
    const error = Object.assign(new Error("mismatch"), { code: "REPORT_ARTIFACT_REBUILD_MISMATCH", reportRebuildDiagnostics: { firstDifference: { pointer: "/flag" } } });
    attachRejectedReportPayloads(error, a, b);
    const receipt = retain(error, run, hooks), dir = path.join(run, "report-failure-diagnostics");
    assert.equal(receipt.status, "retained"); assert.equal(receipt.formalAcceptanceRestored, false);
    assert.equal(fs.readFileSync(path.join(dir, "actual-semantic-report.json"), "utf8"), a);
    assert.equal(fs.readFileSync(path.join(dir, "expected-semantic-report.json"), "utf8"), b);
    assert.equal(read(path.join(dir, "failure.json")).rebuild.firstDifference.pointer, "/flag");
    assert.equal(read(path.join(dir, "resources.json")).windows.status, "captured");
    assert.equal(fs.readFileSync(original, "utf8"), "original bytes");
    assert.equal(fs.existsSync(path.join(run, "canonical-mechanism-report.json")), false);
    for (const f of receipt.files.filter(f => f.sha256)) assert.equal(sha(fs.readFileSync(f.path)), f.sha256);
    const before = sha(fs.readFileSync(path.join(dir, "failure.json")));
    const refused = retain(new Error("do not overwrite"), run, { ...hooks, captureWindowsProcessScheduling() { throw new Error("must not query"); } });
    assert.equal(refused.status, "failed"); assert.equal(sha(fs.readFileSync(path.join(dir, "failure.json"))), before);
  });
  check("first summary write failure", () => {
    const receipt = retain(new Error("original"), directory("write-failed"), { ...hooks, onBeforeWrite() { throw Object.assign(new Error("disk full"), { code: "ENOSPC" }); }, captureWindowsProcessScheduling() { throw new Error("must not query"); } });
    assert.equal(receipt.status, "failed"); assert.equal(receipt.errors[0].error.code, "ENOSPC"); assert.equal(receipt.files.length, 0);
  });
  check("later write failure retains primary summary and partial path", () => {
    const run = directory("partial"), error = new Error("original mismatch"); attachRejectedReportPayloads(error, '{"a":1}', '{"a":2}');
    const receipt = retain(error, run, { ...hooks, onBeforeWrite(output) { if (path.basename(output) === "expected-semantic-report.json") throw Object.assign(new Error("disk full"), { code: "ENOSPC" }); } });
    assert.equal(receipt.status, "partial"); assert.equal(receipt.errors[0].stage, "write-expected");
    assert.equal(read(path.join(run, "report-failure-diagnostics/failure.json")).error.message, "original mismatch");
    assert.equal(error.message, "original mismatch");
  });
  check("failed resource query is partial with evidence", () => {
    const run = directory("resource-failed"), receipt = retain(new Error("original"), run, { ...hooks, captureWindowsProcessScheduling() { throw Object.assign(new Error("out of commit space"), { code: "ENOMEM" }); } });
    assert.equal(receipt.status, "partial"); assert.equal(receipt.resourceCaptureStatus, "failed");
    assert.equal(read(path.join(run, "report-failure-diagnostics/resources.json")).windows.error.code, "ENOMEM");
  });
  check("oversize snapshot is explicitly omitted", () => {
    const run = directory("large"), error = new Error("oversize");
    const text = JSON.stringify({ parts: Array(5).fill("x".repeat(4 * 1024 * 1024)) }); attachRejectedReportPayloads(error, '{}', text);
    const receipt = retain(error, run, hooks), omitted = receipt.files.find(f => f.status === "omitted");
    assert.equal(receipt.status, "partial"); assert.equal(omitted.kind, "expected-semantic-report.json"); assert.equal(omitted.reason, "semantic-file-size-limit");
    assert.equal(omitted.sha256, sha(text)); assert.equal(fs.existsSync(path.join(run, "report-failure-diagnostics/expected-semantic-report.json")), false);
  });
  check("frozen/primitive failures can be retained", () => {
    assert.equal(retain(Object.freeze(new Error("frozen")), directory("frozen"), hooks).status, "retained");
    assert.equal(retain("primitive", directory("primitive"), hooks).status, "retained");
  });
  check("diagnostic directory junction never redirects writes", () => {
    const run = directory("junction-run"), target = directory("junction-target"), link = path.join(run, "report-failure-diagnostics");
    fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
    try { assert.equal(retain(new Error("original"), run, hooks).status, "failed"); assert.deepEqual(fs.readdirSync(target), []); }
    finally { fs.unlinkSync(link); }
  });
  check("run root junction is rejected", () => {
    const target = directory("root-target"), link = path.join(fixtureRoot, "root-link"); fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
    try { assert.equal(retain(new Error("original"), link, hooks).status, "failed"); assert.deepEqual(fs.readdirSync(target), []); }
    finally { fs.unlinkSync(link); }
  });
} finally {
  assert.equal(path.dirname(fixtureRoot), path.resolve(os.tmpdir()));
  assert.match(path.basename(fixtureRoot), /^jsbradge-report-failure-/u);
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}
console.log(`Windows V8 报告失败诊断回归通过：${cases}项；无Runtime／正式采样／资源活采。`);
