#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");

const {
  waitForAutomatorAppReady,
} = require("./run-wechat-devtools-runtime-log.cjs");

async function main() {
  const attempts = [];
  const states = [
    {
      runtimeLogSession: "",
      runtimeLogEndpoint: "",
      runtimeLogsInitialized: false,
      runtimeEvidenceChannelInstalled: false,
    },
    {
      runtimeLogSession: "runtime-current",
      runtimeLogEndpoint: "http://127.0.0.1:32100/runtime-log",
      runtimeLogsInitialized: true,
      runtimeEvidenceChannelInstalled: true,
    },
  ];
  const miniProgram = {
    async evaluate() {
      return states.shift();
    },
  };
  const ready = await waitForAutomatorAppReady(miniProgram, {
    expectedSession: "runtime-current",
    expectedEndpoint: "http://127.0.0.1:32100/runtime-log",
    maxAttempts: 3,
    pollIntervalMs: 0,
    delay: async () => {},
    onAttempt: attempt => attempts.push(attempt),
  });
  assert.equal(ready.status, "ready");
  assert.equal(ready.attemptCount, 2);
  assert.equal(ready.state.runtimeLogSession, "runtime-current");
  assert.deepEqual(attempts.map(attempt => attempt.status), ["not-ready", "ready"]);

  const wrongSessionMiniProgram = {
    async evaluate() {
      return {
        runtimeLogSession: "runtime-stale",
        runtimeLogEndpoint: "http://127.0.0.1:32100/runtime-log",
        runtimeLogsInitialized: true,
        runtimeEvidenceChannelInstalled: true,
      };
    },
  };
  await assert.rejects(
    waitForAutomatorAppReady(wrongSessionMiniProgram, {
      expectedSession: "runtime-current",
      expectedEndpoint: "http://127.0.0.1:32100/runtime-log",
      maxAttempts: 2,
      pollIntervalMs: 0,
      delay: async () => {},
    }),
    /runtime-current.*runtime-stale|runtime-stale.*runtime-current/,
  );

  console.log("WeChat automator App-domain readiness regression passed.");
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
