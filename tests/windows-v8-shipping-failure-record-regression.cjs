"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { observeDirectProcess, observeScheduledJob } = require("../tools/windows-v8-benchmark-core/process-observation.cjs");
const { runWindowsScheduledProcessSync } = require("../tools/windows-v8-benchmark-core/windows-process-scheduling.cjs");
const { withFailureRecord } = require("../tools/windows-v8-canonical-commercial/shipping-comparison.cjs");

const parent = process.argv[2] ? path.resolve(process.argv[2]) : os.tmpdir();
const output = fs.mkdtempSync(path.join(parent, "shipping-failure-witness-"));
const outputSize = 1024 * 1024 + 31;
const args = ["-e", [
  "console.log('game PID=' + process.pid);",
  "process.stdout.write('x'.repeat(" + outputSize + ") + ' END');",
  "console.error('fixture stderr'); process.exitCode = 37;",
].join("\n")];
try {
  for (const engine of ["godottsx", "godotjs"]) {
    const dir = path.join(output, engine);
    fs.mkdirSync(dir);
    assert.throws(() => withFailureRecord(dir, { processes: [] }, progress => {
      const launch = {};
      progress.active = { engine, slot: 2, launch };
      const run = engine === "godottsx"
        ? observeDirectProcess(launch, dir, process.execPath, args, { cwd: dir, windowsHide: true })
        : observeScheduledJob(launch, dir, () => runWindowsScheduledProcessSync({
          command: process.execPath, args, cwd: dir, rawSamplePath: path.join(dir, "unwritten.json"),
        }));
      assert.notEqual(run.status, 0);
      throw new Error("fixture slot failed");
    }), /fixture slot failed/);
    const failure = JSON.parse(fs.readFileSync(path.join(dir, "failure.json"), "utf8"));
    assert.equal(failure.completed, false);
    assert.equal(failure.active.engine, engine);
    const launch = failure.active.launch;
    const printed = /game PID=(\d+)/.exec(launch.stdout);
    assert.ok(printed, engine);
    assert.equal(launch.pid, Number(printed[1]), engine);
    assert.equal(launch.exitCode, 37, engine);
    assert.match(launch.stderr, /fixture stderr/);
    assert.ok(launch.stdout.includes("x".repeat(outputSize) + " END"));
    assert.equal(launch.stdout, fs.readFileSync(path.join(dir, "stdout.log"), "utf8"));
    assert.equal(launch.stderr, fs.readFileSync(path.join(dir, "stderr.log"), "utf8"));
    if (engine === "godotjs") {
      assert.notEqual(launch.supervisorPid, launch.pid);
      assert.equal(launch.supervisorExitCode, 253);
    }
    const times = [launch.before.at, launch.startedAt, launch.endedAt, launch.after.at].map(Date.parse);
    assert.ok(times.every(Number.isFinite));
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    for (const state of [launch.before, launch.after]) {
      assert.ok(state.availablePhysicalBytes > 0);
      assert.deepEqual(Object.keys(state.disks), ["D:", "E:"]);
    }
    console.log(engine, "game PID", launch.pid, "exit", launch.exitCode, "both output streams and machine snapshots verified");
  }
} finally {
  if (!process.argv[2]) fs.rmSync(output, { recursive: true, force: true });
}
