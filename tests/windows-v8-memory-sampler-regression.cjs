"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, ".."), output = path.join(root, ".generated-checks/windows-v8-memory-sampler-regression", `${Date.now()}-${process.pid}`);
const sampler = path.join(root, "tools/windows-v8-runtime-validation/run-process-with-memory-sampling.ps1");
const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
fs.mkdirSync(output, { recursive: true });
const boundaryDriver = `
const fs = require('node:fs'), path = require('node:path');
const dir = process.env.TEST_MEMORY_BOUNDARY;
const count = Number(process.env.TEST_MEMORY_BOUNDARY_ROUNDS);
const emit = (phase, cycle) => console.log(JSON.stringify({ phase, cycle, pid: process.pid, at: Date.now() }));
(async () => {
  for (let cycle = 1; cycle <= count; cycle++) {
    const mark = path.join(dir, String(cycle));
    emit('completed', cycle);
    fs.closeSync(fs.openSync(mark + '.ready', 'wx'));
    const deadline = Date.now() + 6000;
    while (!fs.existsSync(mark + '.ack')) {
      if (Date.now() >= deadline) throw new Error('boundary ack timeout');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    emit('resumed', cycle);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
`;
// 仅启动本测试自己的有界空Node子进程，非Runtime后端或业务性能采样。
for (const [name, options, expected, reason, rounds] of [
  ["default", [], 0, null, 0], ["bounded", ["-MaximumPrivateBytes", "1"], 125, "private-bytes-exceeded", 0],
  ["ordered", [], 0, null, 3], ["incomplete", [], 126, "cycle-boundary-incomplete", 2],
]) {
  const prefix = path.join(output, name), boundary = prefix + ".boundary";
  const driverCode = rounds ? `eval(Buffer.from('${Buffer.from(boundaryDriver).toString("base64")}','base64').toString())` : "setTimeout(()=>{},1200)";
  const actualRounds = name === "incomplete" ? rounds - 1 : rounds;
  const env = { ...process.env, TEST_MEMORY_BOUNDARY: boundary, TEST_MEMORY_BOUNDARY_ROUNDS: String(actualRounds) };
  if (rounds) fs.mkdirSync(boundary);
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", sampler,
    "-Executable", process.execPath, "-WorkingDirectory", root,
    "-ArgumentsBase64", Buffer.from(JSON.stringify(["-e", driverCode])).toString("base64"),
    "-StdoutPath", prefix + ".stdout.log", "-StderrPath", prefix + ".stderr.log", "-SamplesPath", prefix + ".json",
    "-SampleIntervalMs", "100", "-TimeoutMs", "10000", ...options];
  if (rounds) args.push("-CycleBoundaryPath", boundary, "-CycleBoundaryCount", String(rounds));
  const result = spawnSync(powershell, args, { cwd: root, env, windowsHide: true, encoding: "utf8", timeout: 20000, maxBuffer: 1048576 });
  fs.writeFileSync(prefix + ".wrapper.log", (result.stdout || "") + "\n" + (result.stderr || ""), { flag: "wx" });
  assert.equal(result.status, expected, result.stderr || result.stdout);
  const report = JSON.parse(fs.readFileSync(prefix + ".json", "utf8"));
  assert.equal(report.exitCode, expected); assert.equal(report.timedOut, false); assert.ok(report.samples.length > 0);
  assert.equal(report.limitReason, reason);
  if (name === "default") { assert.equal(report.maximumPrivateBytes, 0); assert.equal(report.maximumWorkingSetBytes, 0); }
  const boundaries = report.samples.filter(sample => Object.hasOwn(sample, "cycleBoundary"));
  assert.equal(boundaries.length, actualRounds);
  if (rounds) {
    assert.equal(report.cycleBoundaryCount, rounds);
    const phases = fs.readFileSync(prefix + ".stdout.log", "utf8").trim().split(/\r?\n/u).map(JSON.parse);
    assert.equal(phases.length, 2 * actualRounds);
    for (const [i, sample] of boundaries.entries()) {
      const [completed, resumed] = phases.slice(2 * i, 2 * i + 2);
      assert.deepEqual([completed.phase, resumed.phase], ["completed", "resumed"]);
      assert.deepEqual([completed.cycle, resumed.cycle, sample.cycleBoundary], [i + 1, i + 1, i + 1]);
      assert.equal(completed.pid, report.processId); assert.equal(resumed.pid, report.processId);
      assert.ok(completed.at <= sample.timestampUnixMs && sample.timestampUnixMs <= resumed.at);
      if (i > 0) assert.ok(phases[2 * i - 1].at <= completed.at);
    }
  } else {
    assert.equal(Object.hasOwn(report, "cycleBoundaryCount"), false);
  }
}
console.log("Windows memory sampler: observe-only and byte limits unchanged; ordered round boundaries and incomplete-run rejection passed; evidence=" + path.relative(root, output));
