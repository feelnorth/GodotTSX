#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  buildDouyinRendererRuntimeGate,
} = require("../tools/douyin-runtime-report/douyin-runtime-report.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert.equal(
  packageJson.scripts["import:douyin-renderer-runtime-evidence"],
  "node tools/douyin-runtime-report/import-runtime-evidence.cjs",
  "package.json 必须提供抖音 runtime evidence 导入命令，避免人工日志无法进入最终证据链。",
);

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-douyin-evidence-"));
const manifestPath = path.join(workDir, "jsbradge.package.json");
const screenshotPath = path.join(workDir, "console-screenshot.json");
const consoleTextPath = path.join(workDir, "douyin-console.txt");
const outputPath = path.join(workDir, "douyin-runtime-evidence.json");
const missingSmokeTextPath = path.join(workDir, "douyin-console-missing-smoke.txt");
const missingSmokeOutputPath = path.join(workDir, "douyin-runtime-evidence-missing-smoke.json");

fs.writeFileSync(
  manifestPath,
  `${JSON.stringify({
    platform: "douyin",
    profile: { name: "basketball" },
    godot: { renderStrategy: { mode: "godot-webgl-direct" } },
    commercialBoundary: {
      noGameBusinessLogic: true,
      noCanvasBusinessRedraw: true,
      noFallbackAsCommercialResult: true,
    },
  }, null, 2)}\n`,
  "utf8",
);

fs.writeFileSync(
  screenshotPath,
  `${JSON.stringify({
    status: "passed",
    report: {
      directVisualPresent: true,
      godotBasketballScenePresent: true,
      markerFallbackAccepted: false,
      visualFrameChanged: true,
    },
  }, null, 2)}\n`,
  "utf8",
);

const runtimeLines = [
  `[JsBradge][info][godot-started] {"reason":"engine-start"}`,
  `[JsBradge][info][godot-render-diagnostic] {"source":"webgl.create_context.result","detail":{"canvasId":"godot-canvas","width":960,"height":540,"contextType":"webgl1","maxFragmentUniformVectors":512,"maxVertexUniformVectors":1024,"maxTextureImageUnits":8,"maxCombinedTextureImageUnits":16}}`,
  `[JsBradge][info][godot-render-diagnostic] {"source":"webgl.commit_frame","detail":{}}`,
  `[JsBradge][info][douyin-typed-abi-smoke-started] {"reason":"engine-start","startedAt":1000}`,
  `[JsBradge][info][typed-abi-smoke-passed] {"status":"passed","startedAt":1000,"completedAt":1042,"elapsedMs":42,"operations":3,"requiredSmoke":{"op":"typed.method.call","target":"BasketballController","dispatcherBackend":"web-wasm-typed-abi","result":"typed-abi-smoke-passed"}}`,
];
fs.writeFileSync(consoleTextPath, `${runtimeLines.join("\n")}\n`, "utf8");
fs.writeFileSync(missingSmokeTextPath, `${runtimeLines.filter(line => !line.includes("[typed-abi-smoke-passed]")).join("\n")}\n`, "utf8");

runNode([
  "tools/douyin-runtime-report/import-runtime-evidence.cjs",
  "--input",
  consoleTextPath,
  "--manifest",
  manifestPath,
  "--console-screenshot",
  screenshotPath,
  "--output",
  outputPath,
  "--check-final",
]);

const imported = JSON.parse(fs.readFileSync(outputPath, "utf8"));
assert.equal(imported.evidenceSource, "douyin-devtools-console-import");
assert.equal(imported.logs.length, 5);
assert.equal(imported.logs.at(-1).source, "typed-abi-smoke-passed");
assert.equal(imported.logs.at(-1).detail.requiredSmoke.dispatcherBackend, "web-wasm-typed-abi");
assert.equal(imported.packageSnapshot.manifest.platform, "douyin");
assert.equal(imported.consoleScreenshot.report.markerFallbackAccepted, false);

const importedGate = buildDouyinRendererRuntimeGate({
  ...imported,
  requireTypedAbiRuntimeObservation: true,
});
assert.equal(importedGate.status, "passed");
assert.equal(importedGate.typedAbiRuntimeObservation.elapsedMs, 42);
assert.equal(importedGate.typedAbiRuntimeObservation.requiredSmoke.target, "BasketballController");

const missingSmoke = runNode([
  "tools/douyin-runtime-report/import-runtime-evidence.cjs",
  "--input",
  missingSmokeTextPath,
  "--manifest",
  manifestPath,
  "--console-screenshot",
  screenshotPath,
  "--output",
  missingSmokeOutputPath,
  "--check-final",
], { expectFailure: true });
assert.match(missingSmoke.stderr + missingSmoke.stdout, /typed-abi-smoke-passed/);
assert.ok(fs.existsSync(missingSmokeOutputPath), "失败时也必须写出诊断 evidence，方便定位日志缺口。");

console.log("抖音 runtime evidence 导入回归通过。");

function runNode(args, options = {}) {
  const result = childProcess.spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
  });
  if (options.expectFailure) {
    assert.notEqual(result.status, 0, `${args.join(" ")} 应该失败。`);
    return result;
  }
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${args.join(" ")} 应该通过。`);
  return result;
}
