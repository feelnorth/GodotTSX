#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const reportWriter = require("../tools/windows-v8-benchmark-core/report-writer.cjs");

const processIdentityKey = reportWriter.__testOnly?.processIdentityKey;
assert.equal(typeof processIdentityKey, "function", "Process identity helper must be exposed to focused regression tests");

const first = {
  sample: { processId: 25716 },
  provenance: { scheduling: { job: { root: { processId: 25716, creationTimeFileTime: "134351433205224027" } } } },
};
const second = {
  sample: { processId: 25716 },
  provenance: { scheduling: { job: { root: { processId: 25716, creationTimeFileTime: "134351437161404372" } } } },
};
const sameInstance = structuredClone(first);

assert.notEqual(processIdentityKey(first), processIdentityKey(second), "PID reuse with distinct creation time must be a distinct process instance");
assert.equal(processIdentityKey(first), processIdentityKey(sameInstance), "same PID and creation time must remain the same process instance");

console.log("windows-v8-process-identity-regression: ok");
