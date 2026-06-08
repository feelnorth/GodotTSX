#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const contractPath = path.join(root, "tools", "commercial-final-acceptance-report", "ts-dispatch-smoke-contract.cjs");
const {
  EXPECTED_TS_SMOKE_EVENT,
  EXPECTED_TS_SMOKE_HANDLER,
  EXPECTED_TS_SMOKE_LOG_PREFIX,
  EXPECTED_TS_SMOKE_LOG_LINE,
  findExpectedTsDispatchSmokeLine,
  parseTsDispatchSmokeLine,
  renderTsDispatchSmokeRequirement,
  validateTsDispatchSmoke,
} = require(contractPath);

assert.equal(
  packageJson.scripts["test:ts-dispatch-smoke-contract"],
  "node tests/ts-dispatch-smoke-contract-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:ts-dispatch-smoke-contract/,
  "commercial gate must include the shared TS smoke contract regression.",
);

assert.equal(EXPECTED_TS_SMOKE_EVENT, "basketball-shoot");
assert.equal(EXPECTED_TS_SMOKE_HANDLER, "BasketballController.onPointerPressed");
assert.equal(EXPECTED_TS_SMOKE_LOG_PREFIX, "[jsbradge-ts-dispatch-smoke]");
assert.equal(
  EXPECTED_TS_SMOKE_LOG_LINE,
  "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed",
);
assert.match(renderTsDispatchSmokeRequirement(), /basketball-shoot/);
assert.match(renderTsDispatchSmokeRequirement(), /BasketballController\.onPointerPressed/);

assert.deepEqual(parseTsDispatchSmokeLine(EXPECTED_TS_SMOKE_LOG_LINE), {
  ok: true,
  event: EXPECTED_TS_SMOKE_EVENT,
  handler: EXPECTED_TS_SMOKE_HANDLER,
  observedTsHandler: EXPECTED_TS_SMOKE_HANDLER,
  line: EXPECTED_TS_SMOKE_LOG_LINE,
});
assert.equal(parseTsDispatchSmokeLine("[jsbradge-startup-summary] runtimeBackend=v8"), null);
assert.equal(
  parseTsDispatchSmokeLine("[jsbradge-ts-dispatch-smoke] ok=false event=basketball-shoot handler=BasketballController.onPointerPressed").ok,
  false,
);

assert.equal(
  findExpectedTsDispatchSmokeLine(`noise\n${EXPECTED_TS_SMOKE_LOG_LINE}\nmore noise\n`),
  EXPECTED_TS_SMOKE_LOG_LINE,
);
assert.equal(
  findExpectedTsDispatchSmokeLine("[jsbradge-ts-dispatch-smoke] ok=true event=ui-click handler=OtherController.onClick\n"),
  "",
);
assert.equal(
  findExpectedTsDispatchSmokeLine("[jsbradge-ts-dispatch-smoke] ok=false event=basketball-shoot handler=BasketballController.onPointerPressed\n"),
  "",
);

assert.deepEqual(
  validateTsDispatchSmoke({
    ok: true,
    event: EXPECTED_TS_SMOKE_EVENT,
    observedTsHandler: EXPECTED_TS_SMOKE_HANDLER,
  }, "windows"),
  {
    ok: true,
    event: EXPECTED_TS_SMOKE_EVENT,
    observedTsHandler: EXPECTED_TS_SMOKE_HANDLER,
  },
);
assert.throws(
  () => validateTsDispatchSmoke({ ok: false, event: EXPECTED_TS_SMOKE_EVENT, observedTsHandler: EXPECTED_TS_SMOKE_HANDLER }, "windows"),
  /windows\.tsDispatchSmoke\.ok/,
);
assert.throws(
  () => validateTsDispatchSmoke({ ok: true, event: "ui-click", observedTsHandler: EXPECTED_TS_SMOKE_HANDLER }, "windows"),
  /basketball-shoot/,
);
assert.throws(
  () => validateTsDispatchSmoke({ ok: true, event: EXPECTED_TS_SMOKE_EVENT, observedTsHandler: "OtherController.onClick" }, "windows"),
  /BasketballController\.onPointerPressed/,
);

console.log("TS dispatch smoke contract regression passed.");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}
