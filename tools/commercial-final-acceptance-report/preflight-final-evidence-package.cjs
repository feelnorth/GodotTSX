#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");

const root = path.resolve(__dirname, "..", "..");
const currentBaselineManualRecheck = {
  id: "current-baseline-manual-recheck",
  script: path.join(root, "tools", "commercial-final-acceptance-report", "assert-current-baseline-manual-recheck.cjs"),
  commands: [
    "npm run test:commercial-final-acceptance-report",
    "npm run test:commercial-final-current-state",
  ],
};

const requirements = [
  {
    id: "native-runtime-backend-dependencies",
    inputs: [
      "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS",
      "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR",
    ],
    commands: [
      "npm run generate:native-runtime-backend-dependencies",
      "npm run validate:native-runtime-backend-dependencies-closed",
    ],
  },
  {
    id: "native-v8-target-evidence",
    inputs: [
      "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
    ],
    commands: [
      "npm run collect:native-v8-target-evidence",
      "npm run validate:native-v8-target-evidence",
      "npm run validate:native-v8-target-evidence-closed",
    ],
  },
  {
    id: "native-target-platform-evidence",
    inputs: [
      "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
    ],
    commands: [
      "npm run collect:native-target-platform-evidence",
      "npm run validate:native-target-platform-evidence",
      "npm run validate:native-target-platform-evidence-closed",
    ],
  },
];

const result = {
  ok: true,
  groups: [
    inspectCurrentBaselineManualRecheck(currentBaselineManualRecheck),
    ...requirements.map(inspectRequirement),
  ],
};
result.ok = result.groups.every(group => group.ok);

if (result.ok) {
  console.log("最终商业证据预检已通过。");
  for (const group of result.groups) {
    console.log(`- ${group.id}=${group.status}`);
  }
  console.log("- 下一步：npm run validate:commercial-final-evidence-package");
  process.exit(0);
}

console.error("最终商业证据预检未通过。");
for (const group of result.groups) {
  console.error(`- ${group.id}=${group.status}`);
  for (const missing of group.missingInputs) {
    console.error(`  - 缺少或路径不可用：${missing.name}`);
    console.error(`    当前值：${missing.value || "(empty)"}`);
  }
  console.error(`  - 采集/验证命令：${group.commands.join(" ; ")}`);
}
console.error("- 最终证据包验证：npm run validate:commercial-final-evidence-package");
process.exit(1);

function inspectRequirement(requirement) {
  const inputStates = requirement.inputs.map(name => inspectInput(name));
  const missingInputs = inputStates.filter(input => !input.ok);
  return {
    id: requirement.id,
    ok: missingInputs.length === 0,
    status: missingInputs.length === 0 ? "ready" : "missing-inputs",
    inputs: inputStates,
    missingInputs,
    commands: requirement.commands,
  };
}

function inspectCurrentBaselineManualRecheck(requirement) {
  const check = childProcess.spawnSync(process.execPath, [requirement.script], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (check.error) throw check.error;
  const ok = check.status === 0;
  return {
    id: requirement.id,
    ok,
    status: ok ? "closed" : "not-closed",
    inputs: [],
    missingInputs: [],
    commands: requirement.commands,
  };
}

function inspectInput(name) {
  const value = process.env[name] ?? "";
  const parts = splitInputPaths(value);
  const existingParts = parts.filter(item => fs.existsSync(resolveMaybeRelative(item)));
  return {
    name,
    value,
    ok: parts.length > 0 && existingParts.length === parts.length,
    paths: parts,
    existingPaths: existingParts,
  };
}

function splitInputPaths(value) {
  return value.split(path.delimiter).map(item => item.trim()).filter(Boolean);
}

function resolveMaybeRelative(inputPath) {
  return path.isAbsolute(inputPath) ? inputPath : path.join(root, inputPath);
}
