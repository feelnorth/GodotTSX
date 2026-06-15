#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const gateEnv = createGateEnv();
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
    id: "web-wasm-papi-runtime-evidence",
    script: path.join(root, "tools", "commercial-final-acceptance-report", "assert-web-wasm-papi-runtime-evidence.cjs"),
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
  console.log("最终商业证据包已闭合。");
  for (const result of results) {
    console.log(`- ${result.id}=已闭合`);
  }
  process.exit(0);
}

console.error("最终商业证据包未闭合。");
for (const result of results) {
  console.error(`- ${result.id}=${result.status === 0 ? "已闭合" : "未闭合"}`);
}
process.exit(1);

function runGate(gate) {
  const result = childProcess.spawnSync(process.execPath, [gate.script], {
    cwd: root,
    encoding: "utf8",
    env: gateEnv,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  return {
    id: gate.id,
    status: result.status ?? 1,
  };
}

function createGateEnv() {
  const env = { ...process.env };
  const suggestedEnvironment = readBootstrapSuggestedEnvironment();
  for (const [name, value] of Object.entries(suggestedEnvironment)) {
    const currentValue = String(env[name] || "").trim();
    const suggestedValue = String(value || "").trim();
    if (!currentValue && suggestedValue) {
      env[name] = suggestedValue;
    }
  }
  return env;
}

function readBootstrapSuggestedEnvironment() {
  const reportDir = process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR
    ? path.resolve(process.env.JSBRADGE_COMMERCIAL_FINAL_EVIDENCE_BOOTSTRAP_REPORT_DIR)
    : path.join(root, ".generated-checks", "commercial-final-acceptance");
  const bootstrapPath = path.join(reportDir, "final-evidence-bootstrap.json");
  if (!fs.existsSync(bootstrapPath) || !fs.statSync(bootstrapPath).isFile()) {
    return {};
  }
  try {
    const report = JSON.parse(fs.readFileSync(bootstrapPath, "utf8"));
    return report && typeof report.suggestedEnvironment === "object" && report.suggestedEnvironment
      ? report.suggestedEnvironment
      : {};
  } catch {
    return {};
  }
}
