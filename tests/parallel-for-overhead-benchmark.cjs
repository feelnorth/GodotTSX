"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { syncBinariesAndEditor, runExportWindows } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { inspectOfficialWindowsTemplate } = require("../tools/windows-v8-public-gdextension/verify-official-template.cjs");

const work = path.resolve(__dirname, "../.generated-checks/parallel-for-overhead");
const project = path.join(work, "project");
const output = path.join(work, "export");
const result = path.join(work, "samples.json");

async function main() {
  if (!process.argv.includes("--measure-only")) {
    fs.cpSync(path.join(__dirname, "fixtures/parallel-for-overhead"), project, { recursive: true });
    syncBinariesAndEditor(project, "speed");
    const build = await runExportWindows(project, {
      profile: "speed", "gdclass-aot": false, name: "ParallelBench", out: output,
      godot: inspectCurrentValidationHost().commonHost.path,
      template: inspectOfficialWindowsTemplate().commonHost.path,
    });
    assert.equal(build.ok, true);
    if (process.argv.includes("--prepare-only")) return;
  }
  fs.rmSync(result, { force: true });
  const run = spawnSync(path.join(output, "ParallelBench.exe"), ["--headless", "--fixed-fps", "60"], {
    cwd: output, encoding: "utf8", windowsHide: true, timeout: 240000,
    env: { ...process.env, P9_RESULT: result },
  });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const samples = JSON.parse(fs.readFileSync(result, "utf8"));
  assert.ok(samples.length > 0);
  console.log("elements  chunk-mark (one/matched/native/SDK)  element-add (one/matched/native/SDK), median us/call");
  for (const n of new Set(samples.map(row => row.n))) {
    const times = [];
    for (const kernel of [0, 1]) {
      for (const grain of [n, -1, -2, 0]) {
        const row = samples.find(s => s.n === n && s.grain === grain && s.kernel === kernel);
        assert.equal(row.us.length, 7);
        times.push((row.us.slice().sort((a, b) => a - b)[3] / row.repeat).toFixed(2));
      }
    }
    console.log(n, times.join(" "));
  }
  console.log(result);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
