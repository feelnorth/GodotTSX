#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  buildJsBradgeRunnerCommand,
  createJsBradgeBenchmarkProject,
  resolveJsBradgeGodotExecutable,
} = require("../tools/windows-v8-benchmark-core/jsbradge-runner.cjs");
const {
  buildGodotJsRunnerCommand,
  createGodotJsBenchmarkProject,
  resolveGodotJsExecutable,
} = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");

const root = path.resolve(__dirname, "..");
const generatedChecks = path.join(root, ".generated-checks");
const runRoot = path.join(
  generatedChecks,
  "windows-benchmark-engine-affinity-runs",
  `${process.pid}-${Date.now()}`,
);
const invalidAffinityMasks = ["0x0", "0x08", "0X8", " 0x8"];

assert.equal(process.platform, "win32", "Windows engine affinity regression requires Windows.");
resetDirectory(runRoot, generatedChecks);

try {
  const jsbradgeProject = createJsBradgeBenchmarkProject({
    projectDir: path.join(runRoot, "jsbradge-project"),
  });
  const godotJsProject = createGodotJsBenchmarkProject({
    projectDir: path.join(runRoot, "godotjs-project"),
  });
  const jsbradgeGodot = resolveJsBradgeGodotExecutable();
  const godotJsGodot = resolveGodotJsExecutable();

  for (const affinityMask of invalidAffinityMasks) {
    assertEngineRejectsAffinity({
      label: "JsBradge",
      affinityMask,
      errorMarker: "jsbradge_benchmark_affinity_policy_invalid",
      command: buildJsBradgeRunnerCommand({
        godotBin: jsbradgeGodot,
        projectDir: jsbradgeProject.projectDir,
        outputPath: outputPath("jsbradge", affinityMask),
        env: benchmarkEnvironment(affinityMask),
      }),
    });
    assertEngineRejectsAffinity({
      label: "GodotJS",
      affinityMask,
      errorMarker: "GodotJS benchmark affinity policy invalid",
      command: buildGodotJsRunnerCommand({
        godotBin: godotJsGodot,
        projectDir: godotJsProject.projectDir,
        outputPath: outputPath("godotjs", affinityMask),
        env: benchmarkEnvironment(affinityMask),
      }),
    });
  }
} finally {
  removeGeneratedDirectory(runRoot, generatedChecks);
}

console.log("Windows benchmark engine affinity regression passed.");

function benchmarkEnvironment(affinityMask) {
  return {
    JSBRADGE_BENCHMARK_AFFINITY_MASK: affinityMask,
    JSBRADGE_BENCHMARK_PRIORITY_CLASS: "High",
  };
}

function assertEngineRejectsAffinity({ label, affinityMask, errorMarker, command }) {
  const outputFile = label === "JsBradge"
    ? command.env.JSBRADGE_JS_SAMPLE_OUTPUT
    : command.env.JSBRADGE_GODOTJS_BENCHMARK_OUTPUT;
  const result = spawnSync(command.command, command.args, {
    cwd: root,
    env: command.env,
    encoding: "utf8",
    timeout: 60000,
    windowsHide: true,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    1,
    `${label} engine must reject affinity ${JSON.stringify(affinityMask)} with exit code 1.\n${output}`,
  );
  assert.match(
    output,
    new RegExp(escapeRegExp(errorMarker), "u"),
    `${label} engine did not publish its affinity rejection marker for ${JSON.stringify(affinityMask)}.`,
  );
  assert.equal(
    fs.existsSync(outputFile),
    false,
    `${label} engine must not publish a benchmark sample for invalid affinity ${JSON.stringify(affinityMask)}.`,
  );
}

function outputPath(engine, affinityMask) {
  const suffix = Buffer.from(affinityMask, "utf8").toString("hex");
  return path.join(runRoot, "outputs", `${engine}-${suffix}.json`);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function resetDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`));
  fs.rmSync(resolvedTarget, { recursive: true, force: true });
  fs.mkdirSync(resolvedTarget, { recursive: true });
}

function removeGeneratedDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`));
  fs.rmSync(resolvedTarget, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
