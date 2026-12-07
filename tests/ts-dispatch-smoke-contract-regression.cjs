#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {
  EXPECTED_TS_SMOKE_LOG_PREFIX,
  createTsDispatchSmokeContract,
  parseTsDispatchSmokeLine,
} = require("../tools/runtime-evidence-contract/ts-dispatch-smoke-contract.cjs");
const {
  EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
  EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX,
  EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
  createTypedBindingSmokeContract,
  parseTypedBindingSmokeLine,
} = require("../tools/runtime-evidence-contract/typed-binding-smoke-contract.cjs");

assert.equal(EXPECTED_TS_SMOKE_LOG_PREFIX, "[godottsx-ts-dispatch-smoke]");
assert.equal(EXPECTED_TYPED_BINDING_SMOKE_LOG_PREFIX, "[godottsx-typed-binding-smoke]");
assert.equal(EXPECTED_TYPED_BINDING_SMOKE_CONTRACT, "native-typed-binding");
assert.equal(EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE, "ok");

for (const probe of [
  {
    probeId: "alpha-primary-action",
    event: "alpha-action",
    handler: "AlphaController.onAction",
    targetType: "AlphaController",
    expectedResult: "alpha-ok",
  },
  {
    probeId: "beta-confirm",
    event: "beta-confirmed",
    handler: "BetaFlow.confirm",
    targetType: "BetaFlow",
    expectedResult: "beta-complete",
  },
]) {
  const tsContract = createTsDispatchSmokeContract(probe);
  const typedContract = createTypedBindingSmokeContract(probe);

  assert.equal(tsContract.event, probe.event);
  assert.equal(tsContract.handler, probe.handler);
  assert.match(tsContract.renderRequirement(), new RegExp(probe.event));
  assert.match(tsContract.renderRequirement(), new RegExp(probe.handler.replace(".", "\\.")));
  assert.deepEqual(parseTsDispatchSmokeLine(tsContract.logLine), {
    ok: true,
    event: probe.event,
    handler: probe.handler,
    observedTsHandler: probe.handler,
    line: tsContract.logLine,
  });
  assert.equal(tsContract.findExpectedLine(`noise\n${tsContract.logLine}\nmore noise`), tsContract.logLine);
  assert.deepEqual(tsContract.validate({
    ok: true,
    event: probe.event,
    observedTsHandler: probe.handler,
  }, "fixture"), {
    ok: true,
    event: probe.event,
    observedTsHandler: probe.handler,
  });

  assert.equal(typedContract.target, probe.targetType);
  assert.equal(typedContract.result, probe.expectedResult);
  assert.match(typedContract.renderRequirement(), new RegExp(probe.targetType));
  assert.deepEqual(parseTypedBindingSmokeLine(typedContract.logLine), {
    ok: true,
    dispatcherContract: EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
    objectStore: EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
    target: probe.targetType,
    result: probe.expectedResult,
    line: typedContract.logLine,
  });
  assert.equal(typedContract.findExpectedLine(`noise\n${typedContract.logLine}\nmore noise`), typedContract.logLine);
  assert.deepEqual(typedContract.validate({
    ok: true,
    dispatcherContract: EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
    objectStore: EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
    target: probe.targetType,
    result: probe.expectedResult,
  }, "fixture"), {
    ok: true,
    dispatcherContract: EXPECTED_TYPED_BINDING_SMOKE_CONTRACT,
    objectStore: EXPECTED_TYPED_BINDING_SMOKE_OBJECT_STORE,
    target: probe.targetType,
    result: probe.expectedResult,
  });
}

assert.equal(parseTsDispatchSmokeLine("[godottsx-startup-summary] runtimeBackend=v8"), null);
assert.equal(parseTypedBindingSmokeLine("[godottsx-startup-summary] runtimeBackend=v8"), null);

const noArgumentCall = /\b(?:findExpectedTsDispatchSmokeLine|renderTsDispatchSmokeRequirement|validateTsDispatchSmoke|findExpectedTypedBindingSmokeLine|renderTypedBindingSmokeRequirement|validateTypedBindingSmoke)\s*\(\s*\)/g;
const staleContractConstant = /\b(?:EXPECTED_TS_SMOKE_EVENT|EXPECTED_TS_SMOKE_HANDLER|EXPECTED_TS_SMOKE_LOG_LINE|EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE|EXPECTED_TYPED_BINDING_SMOKE_TARGET|EXPECTED_TYPED_BINDING_SMOKE_RESULT)\b/g;
for (const filePath of walkCjsFiles(path.join(root, "tools"))) {
  const source = fs.readFileSync(filePath, "utf8");
  assert.doesNotMatch(source, noArgumentCall, `${relative(filePath)} 不得无参调用 smoke contract。`);
  assert.doesNotMatch(source, staleContractConstant, `${relative(filePath)} 不得导入已删除的项目固定 smoke 常量。`);
}

console.log("配置驱动 smoke contract 回归通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function walkCjsFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkCjsFiles(filePath));
    else if (entry.isFile() && entry.name.endsWith(".cjs")) files.push(filePath);
  }
  return files;
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}
