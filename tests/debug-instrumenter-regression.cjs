#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const toolPath = path.join(root, "tools/jsbradge-debug-instrumenter/instrument-source-lines.cjs");

assert.equal(
  packageJson.scripts["instrument:debug-source-lines"],
  "node tools/jsbradge-debug-instrumenter/instrument-source-lines.cjs",
);
assert.ok(fs.existsSync(toolPath), "debug source-line instrumenter tool is missing.");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-debug-instrumenter-"));
const manifestPath = path.join(tmp, "jsbradge.bundle.json");
const entryPath = path.join(tmp, "entry.js");
const mapPath = path.join(tmp, "entry.js.map");

fs.writeFileSync(entryPath, [
  "(function(root) {",
  "  class Demo {",
  "    update(context) {",
  "      const value = Number(context.value || 0);",
  "      this.total = (this.total || 0) + value;",
  "      return { total: this.total };",
  "    }",
  "  }",
  "  root.Demo = Demo;",
  "})(globalThis);",
  "",
].join("\n"), "utf8");
fs.writeFileSync(mapPath, JSON.stringify({
  version: 3,
  file: "entry.js",
  sources: ["res://scripts/ts/Demo.ts"],
  names: [],
  mappings: "",
  x_jsbradgeLineMappings: [
    {
      generatedLine: 4,
      generatedColumn: 6,
      source: "res://scripts/ts/Demo.ts",
      sourceLine: 20,
      sourceColumn: 4,
      name: "update",
    },
    {
      generatedLine: 5,
      generatedColumn: 6,
      source: "res://scripts/ts/Demo.ts",
      sourceLine: 21,
      sourceColumn: 4,
      name: "update",
    },
  ],
}, null, 2), "utf8");
fs.writeFileSync(manifestPath, JSON.stringify({
  name: "debug-instrumenter-test",
  entry: "entry.js",
  resources: ["entry.js", "entry.js.map"],
  sourceMap: true,
  sourceMaps: ["entry.js.map"],
  runtimeContract: "jsbradge-jsenv-v1",
  businessLogicOwner: "typescript",
  debugInstrumentation: {
    schemaVersion: "jsbradge-debug-instrumentation-v1",
    mode: "source-line-probe",
    probes: [
      {
        source: "res://scripts/ts/Demo.ts",
        line: 21,
      },
    ],
  },
}, null, 2), "utf8");

const result = childProcess.spawnSync(process.execPath, [
  toolPath,
  manifestPath,
  "--write",
], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0);

const instrumented = fs.readFileSync(entryPath, "utf8");
assert.match(instrumented, /__jsbradgeNativeDebugProbe/);
assert.match(instrumented, /instrumentation:\s*"source-line-probe"/);
assert.match(instrumented, /sourcePath:\s*"res:\/\/scripts\/ts\/Demo\.ts"/);
assert.match(instrumented, /line:\s*21/);
assert.match(instrumented, /column:\s*5/);
assert.match(instrumented, /functionName:\s*"update"/);
assert.doesNotMatch(instrumented, /line:\s*20/);

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
assert.equal(manifest.debugInstrumentation.schemaVersion, "jsbradge-debug-instrumentation-v1");
assert.equal(manifest.debugInstrumentation.mode, "source-line-probe");
assert.equal(manifest.debugInstrumentation.instrumented, true);
assert.equal(manifest.debugInstrumentation.probeCount, 1);

console.log("Debug source-line instrumenter regression passed.");
