"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { inspectOfficialWindowsTemplate } = require("../tools/windows-v8-public-gdextension/verify-official-template.cjs");
const { artifactPath: comparisonExe, provenancePath: comparisonReceipt } =
  require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const { buildGodotTSXRunnerCommand } = require("../tools/windows-v8-benchmark-core/godottsx-runner.cjs");
const root = path.resolve(__dirname, "..");
const base = path.join(root, ".generated-checks/v8-frame-dispatch");
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const editor = inspectCurrentValidationHost().commonHost;
const template = inspectOfficialWindowsTemplate().commonHost;
const profiles = ["compact", "speed"];
const modes = ["editor", "template", "shipping"];
const layers = ["empty", "increment", "native", "query", "gdscript"];
const evidence = new Map();

function launchInput(profile, mode) {
  const key = profile + "-" + mode;
  if (evidence.has(key)) return evidence.get(key);
  const flavor = mode === "editor" || mode === "common" ? "release" : mode;
  const folder = path.join(base, "projects", profile + "-" + flavor);
  const project = path.join(folder, "project");
  const releasePackage = mode === "template" || mode === "shipping";
  const cwd = releasePackage ? path.join(folder, "game") : project;
  const exe = mode === "common" ? comparisonExe : releasePackage ? path.join(cwd, "Queries.exe") : editor.realPath;
  const runtime = mode === "shipping" ? path.join(cwd, "gd_native_core.dll") :
    path.join(cwd, "addons/godottsx_runtime/bin/windows", mode === "editor" ? "debug" : "release", "godottsx_runtime.dll");
  const expectedHost = mode === "common" ? read(comparisonReceipt).artifactSha256 : releasePackage ? template.sha256 : editor.sha256;
  assert.equal(hash(exe), expectedHost, exe);
  const baseRuntime = read(path.join(folder, "input.json")).artifact;
  const runtimeSha256 = hash(runtime);
  if (mode !== "shipping") assert.equal(runtimeSha256, baseRuntime, runtime);
  let args = ["--headless", "--max-fps", "0"], env = process.env, launchCwd = cwd;
  if (mode === "common") {
    const command = buildGodotTSXRunnerCommand({ godotBin: exe, projectDir: project,
      outputPath: path.join(base, "common-runner-output.json"), typedHostMode: "public-gdextension" });
    args = [...command.args];
    assert.equal(args.at(-2), "--script");
    args[args.length - 1] = "res://launch-frame-scene.gd";
    env = { ...process.env, ...command.env };
    launchCwd = command.cwd;
  }
  const input = { exe, args, env, cwd: launchCwd, hostSha256: expectedHost, runtimeSha256, baseRuntime,
    packedSha256: releasePackage ? hash(path.join(cwd, "Queries.pck")) : null };
  evidence.set(key, input);
  return input;
}

function schedule() {
  const combinations = [];
  for (const nodes of [100, 1000, 4000]) for (const layer of layers) {
    for (const profile of profiles) for (const mode of modes) combinations.push({profile,mode,layer,nodes});
    combinations.push({profile:"speed",mode:"common",layer,nodes});
  }
  const jobs = [];
  for (let round = 0; round < 3; ++round) {
    const ordered = round === 1 ? [...combinations].reverse() : combinations;
    for (const item of ordered) {
      const paired = item.layer === "query" && item.nodes === 1000 && ["shipping", "editor"].includes(item.mode);
      for (const enabled of paired ? (round === 1 ? [1,0] : [0,1]) : [0]) jobs.push({...item,round,enabled});
    }
  }
  return jobs;
}

function runProcess(job, output, pilot, spawn = spawnSync) {
  const input = launchInput(job.profile, job.mode);
  const id = [job.profile,job.mode,job.layer,job.nodes,job.round,job.enabled].join("-");
  const previousFile = path.join(output, id + ".json");
  // A stopped harness may leave child output without a validated process record.
  // Keep that output available and give the new independent process its own file.
  const interrupted = fs.existsSync(previousFile) || fs.existsSync(previousFile + ".log");
  const destination = interrupted ? fs.mkdtempSync(path.join(output, id + "-continued-")) : output;
  const file = path.join(destination, id + ".json");
  const started = new Date().toISOString();
  const run = spawn(input.exe, input.args, { cwd: input.cwd, windowsHide: true, encoding: "utf8", timeout: 1800000,
    env: {...input.env, GODOTTSX_V8_FAST_API:String(job.enabled), GODOTTSX_TEST_QUERY_COUNTS:"0", V8_QUERY_FRAME_ONLY:"1",
      V8_FRAME_NODES:String(job.nodes), V8_FRAME_LAYER:job.layer, V8_QUERY_RESULT:file, V8_FRAME_PILOT:pilot ? "1" : "0"} });
  const log = (run.stdout || "") + (run.stderr || "");
  fs.writeFileSync(file + ".log", log);
  const record = { ...job, started, pid:run.pid, hostSha256:input.hostSha256, runtimeSha256:input.runtimeSha256,
    baseRuntimeSha256:input.baseRuntime, packedSha256:input.packedSha256 };
  if (interrupted) record.outputAfterInterruption = path.relative(output, file);
  if (run.error || run.status !== 0) {
    const failure = { exitCode:run.status, error:run.error?.message, log };
    if (pilot) assert.fail(JSON.stringify(failure));
    return { ...record, failure };
  }
  assert.doesNotMatch(log, /SCRIPT ERROR:|^ERROR:/m, file + ".log");
  const result = read(file);
  assert.equal(result.nodes, job.nodes, id);
  assert.equal(result.layer, job.layer, id);
  assert.equal(result.frames, pilot ? 6 : 240, id);
  assert.equal(result.headlessSleepUsec, 0, id);
  for (const series of [result.callbackUsec, result.intervals]) {
    assert.equal(series.length, pilot ? 4 : 180, id);
    assert.ok(series.every(v => Number.isSafeInteger(v) && v >= 0), id);
  }
  return { ...record, raw:result };
}

function main() {
  const [mode, directory] = process.argv.slice(2);
  assert.ok(["--smoke", "--measure", "--resume", "--supplement"].includes(mode),
    "Use --smoke, --measure, --resume <measurement-dir> or --supplement <completed-dir>");
  assert.equal(Boolean(directory), mode === "--resume" || mode === "--supplement");
  fs.mkdirSync(base, {recursive:true});
  const pilot = mode === "--smoke";
  const output = directory ? path.resolve(directory) : fs.mkdtempSync(path.join(base, pilot ? "smoke-" : "measure-"));
  assert.equal(path.dirname(output), base);
  console.log("Frame results: " + output);
  let jobs = schedule();
  if (pilot) jobs = jobs.filter(job => job.round === 0 && job.nodes === 100 && job.enabled === 0);
  const manifest = path.join(output, "processes.jsonl");
  // E7 requires three complete observations per configuration. Retain every
  // failed scheduled process alongside at most one additional attempt per slot.
  if (mode === "--supplement") {
    const primary = fs.readFileSync(manifest, "utf8").trimEnd().split("\n").map(JSON.parse);
    const completion = read(path.join(output, "completed.json"));
    assert.equal(primary.length, jobs.length);
    assert.deepEqual(completion, {
      processes: jobs.length,
      pilot: false,
      failures: primary.filter(row => row.failure).length,
    });
    const extra = path.join(output, "supplementary");
    fs.mkdirSync(extra, { recursive: true });
    const extraManifest = path.join(extra, "processes.jsonl");
    const earlier = fs.existsSync(extraManifest) ? fs.readFileSync(extraManifest, "utf8").trimEnd().split("\n").map(JSON.parse) : [];
    let missing = earlier.filter(row => row.failure).length;
    for (const [index, row] of primary.entries()) {
      if (!row.failure) continue;
      const job = jobs[index];
      for (const key of Object.keys(job)) assert.equal(row[key], job[key]);
      if (earlier.some(attempt => attempt.supplements === index + 1)) continue;
      const input = launchInput(job.profile, job.mode);
      assert.equal(input.hostSha256, row.hostSha256);
      assert.equal(input.runtimeSha256, row.runtimeSha256);
      assert.equal(input.baseRuntime, row.baseRuntimeSha256);
      assert.equal(input.packedSha256, row.packedSha256);
      const replacement = runProcess(job, extra, false);
      replacement.supplements = index + 1;
      fs.appendFileSync(extraManifest, JSON.stringify(replacement) + "\n");
      if (replacement.failure) missing++;
      console.log("Supplement for process", index + 1, replacement.failure || "completed");
    }
    if (missing) process.exitCode = 1;
    return;
  }
  assert.ok(!fs.existsSync(path.join(output, "completed.json")), "Measurement already finished");
  const saved = mode === "--resume" ? fs.readFileSync(manifest, "utf8").trimEnd().split("\n").map(JSON.parse) : [];
  let failures = saved.filter(row => row.failure).length;
  for (const [index, job] of jobs.entries()) {
    if (index < saved.length) {
      const row = saved[index];
      for (const key of Object.keys(job)) assert.equal(row[key], job[key], "Previous schedule differs at " + index);
      const input = launchInput(job.profile, job.mode);
      assert.equal(row.runtimeSha256, input.runtimeSha256);
      assert.equal(row.baseRuntimeSha256, input.baseRuntime);
      assert.equal(row.hostSha256, input.hostSha256);
      assert.equal(row.packedSha256, input.packedSha256);
      if (!row.failure) assert.equal(row.raw.callbackUsec.length, 180);
      continue;
    }
    const sample = runProcess(job, output, pilot);
    fs.appendFileSync(manifest, JSON.stringify(sample) + "\n");
    if (sample.failure) failures++;
    console.log(index + 1, "/", jobs.length, job.profile, job.mode, job.layer, job.nodes, job.enabled, sample.failure ? "FAILED " + sample.failure.exitCode : "");
  }
  fs.writeFileSync(path.join(output, "completed.json"), JSON.stringify({processes:jobs.length,pilot,failures}) + "\n");
  if (failures) process.exitCode = 1;
}
module.exports = { launchInput, runProcess, schedule };
if (require.main === module) main();
