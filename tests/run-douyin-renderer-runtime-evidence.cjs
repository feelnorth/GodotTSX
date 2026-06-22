#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { buildDouyinRendererRuntimeGate } = require("../tools/douyin-runtime-report/douyin-runtime-report.cjs");
const {
  resolveDouyinDevTools,
  createDouyinDevToolsOpenCommand,
} = require("../tools/douyin-devtools/resolve-douyin-devtools.cjs");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "douyingame");
const outputDir = path.join(root, ".generated-checks");
const outputPath = path.join(outputDir, "douyin-renderer-runtime-evidence.json");

main();

function main() {
  const allowBlocked = process.argv.includes("--allow-blocked");
  const openDevTools = process.argv.includes("--open-devtools") || process.env.DOUYIN_DEVTOOLS_OPEN === "1";
  run("npm", ["run", "package:douyin-minigame"]);
  run("node", ["tests/validate-douyin-minigame-package.cjs"]);

  const evidenceFile = String(process.env.DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE || "").trim();
  const manifest = readPackageManifest();
  const devtools = resolveOptionalDevTools();
  const openResult = openDevTools && devtools.status === "resolved"
    ? openDouyinDevTools(devtools, packageDir)
    : {
        status: "skipped",
        reason: openDevTools ? devtools.reason : "not-requested",
      };
  if (!evidenceFile) {
    const blocked = {
      status: "blocked",
      reason: "missing-douyin-runtime-evidence",
      packageDir,
      outputPath,
      requiredEnv: "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE",
      requiredFinalLog: "typed-abi-smoke-passed",
      devtools,
      openResult,
      boundary:
        "抖音 SDK/API 与包结构已通过静态门禁，但 Renderer runtime 与最终 PAPI runtime observation 必须由抖音开发者工具或真机证据文件闭合；当前不能把静态包验收或旧 fixture 当作最终商业通过。",
      packageSnapshot: { manifest },
    };
    writeJson(outputPath, blocked);
    if (!allowBlocked) {
      throw new Error(`Missing Douyin renderer runtime evidence. Set DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE or rerun with --allow-blocked. See ${outputPath}`);
    }
    console.log(`Douyin renderer runtime evidence is blocked until real runtime evidence is provided: ${outputPath}`);
    return;
  }

  assert.ok(fs.existsSync(evidenceFile), `Evidence file should exist: ${evidenceFile}`);
  const evidence = JSON.parse(fs.readFileSync(evidenceFile, "utf8"));
  const gate = buildDouyinRendererRuntimeGate({
    evidenceSource: evidence.evidenceSource || "douyin-runtime-evidence-file",
    logs: evidence.logs,
    packageSnapshot: evidence.packageSnapshot || { manifest },
    consoleScreenshot: evidence.consoleScreenshot,
    requireTypedAbiRuntimeObservation: !allowBlocked,
  });
  writeJson(outputPath, {
    status: gate.status,
    evidenceFile,
    packageDir,
    devtools,
    openResult,
    logs: evidence.logs,
    typedAbiRuntimeObservation: gate.typedAbiRuntimeObservation,
    gate,
  });
  if (gate.status !== "passed") {
    throw new Error(`Douyin renderer runtime evidence failed: ${gate.failures.join("; ")}. See ${outputPath}`);
  }
  console.log("Douyin renderer runtime evidence passed.");
}

function resolveOptionalDevTools() {
  try {
    const resolved = resolveDouyinDevTools();
    return {
      status: "resolved",
      source: resolved.source,
      ideRoot: resolved.ideRoot,
      executablePath: resolved.executablePath,
    };
  } catch (error) {
    return {
      status: "unresolved",
      reason: error && error.message ? error.message : String(error),
    };
  }
}

function openDouyinDevTools(devtools, projectPath) {
  const command = createDouyinDevToolsOpenCommand({
    executablePath: devtools.executablePath,
    projectPath,
  });
  const child = childProcess.spawn(command.file, command.args, {
    cwd: root,
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();
  return {
    status: "launched",
    command: [command.file, ...command.args],
    pid: child.pid,
  };
}

function readPackageManifest() {
  return JSON.parse(fs.readFileSync(path.join(packageDir, "jsbradge.package.json"), "utf8"));
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function run(command, args) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}
