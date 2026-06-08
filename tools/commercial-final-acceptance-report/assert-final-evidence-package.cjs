#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const gates = [
  {
    id: "current-baseline-manual-recheck",
    script: path.join(root, "tools", "commercial-final-acceptance-report", "assert-current-baseline-manual-recheck.cjs"),
  },
  {
    id: "native-runtime-backend-dependencies",
    script: path.join(root, "tools", "native-runtime-backend-dependencies", "assert-dependencies-closed.cjs"),
  },
  {
    id: "native-runtime-backend-implementation",
    script: path.join(root, "tools", "native-runtime-backend-implementation", "assert-implementation-closed.cjs"),
  },
  {
    id: "native-v8-target-evidence",
    script: path.join(root, "tools", "native-v8-target-evidence", "assert-evidence-closed.cjs"),
  },
  {
    id: "native-jsc-target-evidence",
    script: path.join(root, "tools", "native-jsc-target-evidence", "assert-evidence-closed.cjs"),
  },
  {
    id: "native-target-platform-evidence",
    script: path.join(root, "tools", "native-target-platform-evidence", "assert-evidence-closed.cjs"),
  },
];

const results = gates.map(runGate);
const failed = results.filter(result => result.status !== 0);

if (failed.length === 0) {
  console.log("Final commercial evidence package is closed.");
  for (const result of results) {
    console.log(`- ${result.id}=closed`);
  }
  process.exit(0);
}

console.error("Final commercial evidence package is not closed.");
for (const result of results) {
  console.error(`- ${result.id}=${result.status === 0 ? "closed" : "not-closed"}`);
}
process.exit(1);

function runGate(gate) {
  const result = childProcess.spawnSync(process.execPath, [gate.script], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  return {
    id: gate.id,
    status: result.status ?? 1,
  };
}
