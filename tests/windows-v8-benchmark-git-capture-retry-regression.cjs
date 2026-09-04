#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const reportWriter = require("../tools/windows-v8-benchmark-core/report-writer.cjs");

const spawnGitCaptureWithTransientWindowsRetry =
  reportWriter.__testOnly?.spawnGitCaptureWithTransientWindowsRetry;
assert.equal(typeof spawnGitCaptureWithTransientWindowsRetry, "function");

let calls = 0;
const recovered = spawnGitCaptureWithTransientWindowsRetry(
  process.cwd(),
  ["rev-parse", "HEAD"],
  { encoding: "utf8" },
  {
    spawnSync(command, args, options) {
      calls += 1;
      assert.equal(command, "git");
      assert.deepEqual(args, ["rev-parse", "HEAD"]);
      assert.equal(options.cwd, process.cwd());
      return calls < 3
        ? { status: 0xc0000142, stdout: "", stderr: "" }
        : { status: 0, stdout: "0123456789abcdef\n", stderr: "" };
    },
  },
);
if (process.platform === "win32") {
  assert.equal(calls, 3);
  assert.equal(recovered.status, 0);
} else {
  assert.equal(calls, 1);
  assert.equal(recovered.status, 0xc0000142);
}

calls = 0;
const exhausted = spawnGitCaptureWithTransientWindowsRetry(
  process.cwd(),
  ["status"],
  {},
  {
    spawnSync() {
      calls += 1;
      return { status: 0xc0000142, stdout: "", stderr: "" };
    },
  },
);
assert.equal(calls, process.platform === "win32" ? 3 : 1);
assert.equal(exhausted.status >>> 0, 0xc0000142);

calls = 0;
const ordinaryFailure = spawnGitCaptureWithTransientWindowsRetry(
  process.cwd(),
  ["status"],
  {},
  {
    spawnSync() {
      calls += 1;
      return { status: 1, stdout: "", stderr: "ordinary failure" };
    },
  },
);
assert.equal(calls, 1);
assert.equal(ordinaryFailure.status, 1);

console.log("Windows V8 benchmark core Git capture retry regression passed.");
