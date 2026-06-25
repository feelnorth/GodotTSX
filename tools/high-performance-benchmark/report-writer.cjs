"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "high-performance-benchmark");
const outputPath = path.join(outputDir, "high-performance-benchmark.json");

function gitCommit() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}

function writeReport(report) {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return outputPath;
}

function createFixtureReport() {
  return {
    schemaVersion: 1,
    generatedBy: "tools/high-performance-benchmark/report-writer.cjs",
    sampleSource: "same-device-benchmark",
    git: { commit: gitCommit() },
    scenarios: [
      {
        name: "rigidbody-apply-central-impulse",
        iterations: 10000,
        device: {
          sameMachine: false,
          sameRuntimeClass: false,
        },
        jsbradge: { avgDispatchMs: 0.004159, source: "fixture:jsbradge" },
        godotjs: { avgDispatchMs: 0.0045, source: "missing-external-input:godotjs" },
        puerts: { avgDispatchMs: 0.0042, source: "missing-external-input:puerts" },
        comparableWithGodotJS: false,
        comparableWithPuerts: false,
        externalPerformanceClaimAllowed: false,
        reason: "fixture until external benchmark runner imports GodotJS/Puerts same-device samples"
      }
    ]
  };
}

module.exports = { createFixtureReport, writeReport };

if (require.main === module) {
  console.log(`High performance benchmark report generated: ${path.relative(root, writeReport(createFixtureReport()))}`);
}
