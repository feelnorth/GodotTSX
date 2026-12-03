"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const { spawnSync } = require("node:child_process");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const { fixtureSource } = require("../tools/windows-v8-runtime-validation/canonical-long-session-source.cjs");
const { readCanonicalContractForMode, PUBLIC_TYPED_HOST_MODE } = require("../tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs");

assert.equal(process.platform, "win32");
const root = path.resolve(__dirname, "..");
const spec = readCanonicalContractForMode(PUBLIC_TYPED_HOST_MODE).contract.longSession;
const sampler = path.join(root, "tools/windows-v8-runtime-validation/run-process-with-memory-sampling.ps1");
const editor = path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe");
const template = path.join(process.env.APPDATA, "Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe");
const powershell = path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
const base = path.join(root, ".generated-checks/windows-v8-canonical-long-boundary-regression");
fs.mkdirSync(base, { recursive: true });
const output = fs.mkdtempSync(path.join(base, "run-"));
const project = path.join(output, "project"), setupHome = path.join(output, "setup-home");
for (const dir of [project, setupHome]) fs.mkdirSync(dir);
const isolated = dir => ({ ...process.env, APPDATA: dir, LOCALAPPDATA: dir, XDG_CONFIG_HOME: dir });
const write = (file, value) => fs.writeFileSync(file, value, { flag: "wx" });
const json = file => JSON.parse(fs.readFileSync(file, "utf8"));
const rows = (file, prefix = "") => fs.readFileSync(file, "utf8").split(/\r?\n/u)
  .filter(line => line && line.startsWith(prefix)).map(line => JSON.parse(line.slice(prefix.length)));
const fixture = fixtureSource(spec), delayMs = 1651, maximumAlignmentMs = 750;
const gdArgs = file => ["--headless", "--path", project, "--script", "res://" + file];
function checkedSpawn(executable, args, env, log, status, timeout) {
  const result = spawnSync(executable, args, { cwd: project, env, windowsHide: true, encoding: "utf8", timeout, maxBuffer: 1048576 });
  const text = (result.stdout || "") + (result.stderr || "");
  write(log, text);
  assert.ifError(result.error);
  assert.equal(result.status, status, text);
  assert.doesNotMatch(text, /(?:ERROR:|SCRIPT ERROR:)/u);
}

write(path.join(project, "project.godot"), 'config_version=5\n[application]\nconfig/name="Cycle boundary regression"\nrun/flush_stdout_on_print=true\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n');
write(path.join(project, "syntax.gd"), fixture + "\nclass JsBradgeRuntime extends Node:\n  pass\n");
checkedSpawn(editor, [...gdArgs("syntax.gd"), "--check-only"], isolated(setupHome), path.join(output, "syntax.log"), 0, 20000);
const start = fixture.indexOf("func _init()"), end = fixture.indexOf("func _prepare(");
assert.ok(start >= 0 && end > start);
const helpers = fixture.slice(start, end);
const writer = "func _write_progress(record: Dictionary) -> void:\n";
assert.equal(helpers.split(writer).length, 2);
write(path.join(project, "probe.gd"), "extends SceneTree\nvar progress: FileAccess\nvar test_case := \"\"\n" +
  helpers.replace(writer, writer + `  if record["phase"] == "cycle" and record["cycle"] == 1 and test_case in ["old-order", "slow-log"]:
    _event("log-begin", 1)
    OS.delay_msec(${delayMs})
    _event("log-end", 1)
`) + `func _event(phase: String, cycle: int) -> void:
  print("boundary_event:" + JSON.stringify({"phase": phase, "cycle": cycle, "time": int(Time.get_unix_time_from_system() * 1000.0)}))
func _old_order(boundary_dir: String, record: Dictionary) -> bool:
  _emit(record)
  if not await _sample_cycle(boundary_dir, int(record["cycle"])): return false
  _emit({"phase": "memory-sampled", "cycle": record["cycle"]})
  return true
func _run() -> void:
  test_case = OS.get_environment("JSBRADGE_BOUNDARY_TEST_CASE")
  var boundary_dir := OS.get_environment("JSBRADGE_CANONICAL_LONG_MEMORY_BOUNDARY")
  progress = FileAccess.open(OS.get_environment("JSBRADGE_CANONICAL_LONG_PROGRESS"), FileAccess.WRITE)
  if not _require(progress != null, "progress_open"): return
  _emit({"phase": "ready", "cycle": 0, "processId": OS.get_process_id()})
  var count := 1 if test_case == "missing" else 2
  for cycle in range(1, count + 1):
    _event("next-work", cycle)
    var record := {"phase": "cycle", "cycle": cycle, "payload": "x".repeat(8192)}
    if test_case == "old-order":
      if not await _old_order(boundary_dir, record): return
    else:
      if not await _record_cycle(boundary_dir, record): return
  _event("cleanup", count)
  _emit({"phase": "disposed", "cycle": count})
  progress.close()
  quit(0)
`);
const launch = prepareValidationLaunch({ executable: template, officialBinary: template, args: gdArgs("probe.gd"), cwd: project });
assert.equal(launch.packed, true);
assert.ok(json(launch.receipt).files.every(file => !file.resource.endsWith(".gdextension")));
const lateSampler = path.join(output, "delayed-sampler.ps1"), samplerSource = fs.readFileSync(sampler, "utf8");
const refresh = "      $process.Refresh()";
assert.equal(samplerSource.split(refresh).length, 2);
write(lateSampler, samplerSource.replace(refresh, () =>
  '      if ($atBoundary -and $nextBoundary -eq 1) { Start-Sleep -Milliseconds ' + delayMs + ' }\n' + refresh));

const results = [];
for (const testCase of ["old-order", "slow-log", "late-sample", "missing"]) {
  const dir = path.join(output, testCase), boundary = path.join(dir, "boundary"), home = path.join(dir, "user-home");
  fs.mkdirSync(dir);
  for (const folder of [boundary, home]) fs.mkdirSync(folder);
  const progressPath = path.join(dir, "progress.jsonl"), samplesPath = path.join(dir, "memory.json");
  const stdout = path.join(dir, "godot.stdout.log"), stderr = path.join(dir, "godot.stderr.log");
  const env = { ...isolated(home), JSBRADGE_BOUNDARY_TEST_CASE: testCase,
    JSBRADGE_CANONICAL_LONG_PROGRESS: progressPath, JSBRADGE_CANONICAL_LONG_MEMORY_BOUNDARY: boundary };
  const missing = testCase === "missing";
  checkedSpawn(powershell, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", testCase === "late-sample" ? lateSampler : sampler,
    "-Executable", launch.executable, "-WorkingDirectory", launch.cwd, "-ArgumentsBase64", Buffer.from(JSON.stringify(launch.args)).toString("base64"),
    "-StdoutPath", stdout, "-StderrPath", stderr, "-SamplesPath", samplesPath, "-CycleBoundaryPath", boundary,
    "-CycleBoundaryCount", "2", "-SampleIntervalMs", "250", "-TimeoutMs", "10000",
    "-MaximumWorkingSetBytes", String(spec.maximumWorkingSetPeakBytes), "-MaximumPrivateBytes", String(spec.maximumPrivateBytesPeakBytes)],
    env, path.join(dir, "sampler.log"), missing ? 126 : 0, 20000);
  assert.equal(fs.readFileSync(stderr, "utf8"), "");
  const progress = rows(progressPath), memory = json(samplesPath), trace = rows(stdout, "boundary_event:");
  const marks = memory.samples.filter(sample => Object.hasOwn(sample, "cycleBoundary"));
  assert.equal(memory.processId, progress[0].processId);
  assert.equal(memory.timedOut, false);
  assert.equal(memory.exitCode, missing ? 126 : 0);
  assert.equal(memory.limitReason, missing ? "cycle-boundary-incomplete" : null);
  assert.equal(progress.length, 2 * marks.length + 2);
  assert.deepEqual(marks.map(x => x.cycleBoundary), missing ? [1] : [1, 2]);
  const distancesMs = marks.map((sample, i) => {
    const cycle = i + 1, done = progress[2 * i + 1], ack = progress[2 * i + 2];
    assert.deepEqual([done.phase, done.cycle, ack.phase, ack.cycle], ["cycle", cycle, "memory-sampled", cycle]);
    const begin = trace.find(event => event.phase === "next-work" && event.cycle === cycle);
    const continuation = trace.find(event => event.phase === "next-work" && event.cycle === cycle + 1) ||
      trace.find(event => event.phase === "cleanup");
    assert.ok(begin.time <= done.timestampUnixMs && done.timestampUnixMs <= sample.timestampUnixMs &&
      sample.timestampUnixMs <= ack.timestampUnixMs && ack.timestampUnixMs <= continuation.time);
    return sample.timestampUnixMs - done.timestampUnixMs;
  });
  const logBegin = trace.find(event => event.phase === "log-begin"), logEnd = trace.find(event => event.phase === "log-end");
  if (testCase === "old-order" || testCase === "slow-log") {
    assert.ok(logEnd.time - logBegin.time >= delayMs - 1);
    if (testCase === "old-order") assert.ok(logEnd.time <= marks[0].timestampUnixMs);
    else assert.ok(marks[0].timestampUnixMs <= logBegin.time && progress[2].timestampUnixMs <= logBegin.time);
  }
  if (testCase === "old-order" || testCase === "late-sample") assert.ok(distancesMs[0] > maximumAlignmentMs);
  else assert.ok(distancesMs.every(ms => ms <= maximumAlignmentMs));
  results.push({ testCase, distancesMs, samplerExit: memory.exitCode, limitReason: memory.limitReason });
}
const summary = { passed: true, officialGodotPck: true, runtimeLoaded: false, longSessionExecuted: false, delayMs, maximumAlignmentMs, results };
write(path.join(output, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify({ ...summary, evidence: output }));
