"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { gunzipSync } = require("node:zlib");
const { launchInput, runProcess, schedule } = require("./v8-frame-dispatch-benchmark.cjs");
const { checkAdmission, runPackage } = require("../tools/windows-v8-canonical-commercial/shipping-comparison.cjs");
const { observeDirectProcess } = require("../tools/windows-v8-benchmark-core/process-observation.cjs");

const root = path.resolve(__dirname, "..");
const relative = file => path.relative(root, file).split(path.sep).join("/");
const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function main([outputDir, admissionPath]) {
  assert.ok(outputDir && admissionPath, "Expected a new output directory and the admission receipt");
  const output = path.resolve(outputDir);
  const receiptFile = path.resolve(admissionPath);
  const receipt = checkAdmission(receiptFile);
  const game = path.resolve(root, receipt.gameDir);
  const archive = path.join(root, ".generated-checks", "work-orders", "fix-batch-d-frame-raw-2026-12-11.jsonl.gz");
  if (!fs.existsSync(archive)) {
    throw new Error(`Missing raw archive at ${archive}`);
  }
  const original = JSON.parse(gunzipSync(fs.readFileSync(archive)).toString("utf8").split("\n")[79]);
  const job = schedule()[79];
  assert.deepEqual(job, { profile: "speed", mode: "shipping", layer: "empty", nodes: 4000, round: 0, enabled: 0 });
  for (const [key, value] of Object.entries(job)) assert.equal(original[key], value, key);
  assert.equal(original.failure.exitCode, 0xc0000409);
  assert.match(original.failure.log, /\[E_ENV_799\]/);
  const input = launchInput(job.profile, job.mode);
  for (const key of ["runtimeSha256", "hostSha256", "packedSha256"]) assert.equal(input[key], original[key], key);
  assert.equal(input.baseRuntime, original.baseRuntimeSha256);
  const checkFrameFiles = () => {
    for (const [file, digest] of [[input.exe, input.hostSha256], ["gd_native_core.dll", input.runtimeSha256], ["Queries.pck", input.packedSha256]]) {
      assert.equal(sha256(path.resolve(input.cwd, file)), digest, file);
    }
  };
  checkFrameFiles();
  fs.mkdirSync(output); // Every invocation keeps its own evidence.
  const inputs = {
    frame: { archive: relative(archive), archiveSha256: sha256(archive), row: 80, job,
      exe: relative(input.exe), hostSha256: input.hostSha256, runtimeSha256: input.runtimeSha256, packedSha256: input.packedSha256 },
    admission: { path: relative(receiptFile), sha256: sha256(receiptFile), files: receipt.files, business: receipt.business },
  };
  fs.writeFileSync(path.join(output, "inputs.json"), JSON.stringify(inputs, null, 2) + "\n", { flag: "wx" });
  const resultsFile = path.join(output, "launches.jsonl");
  for (const [group, count] of [["frame", 200], ["admission", 20]]) {
    for (let attempt = 1; attempt <= count; ++attempt) {
      const dir = path.join(output, group + "-" + String(attempt).padStart(3, "0"));
      fs.mkdirSync(dir);
      const launch = {};
      const row = { group, attempt, formalSamples: 0, launch };
      try {
        if (group === "frame") {
          const sample = runProcess(job, dir, false,
            (exe, args, options) => observeDirectProcess(launch, dir, exe, args, options));
          if (sample.failure) throw new Error(sample.failure.error || "Frame process exit " + sample.failure.exitCode);
          row.result = sample.raw;
        } else {
          const sample = runPackage(game, "admission", path.join(dir, "business.json"), launch);
          assert.deepEqual(sample.scenarios, receipt.business, "Admission business results changed");
          row.result = sample;
        }
      } catch (error) {
        row.error = String(error.stack || error);
      }
      fs.appendFileSync(resultsFile, JSON.stringify(row) + "\n");
      assert.ok(launch.pid && launch.startedAt && launch.endedAt && launch.before && launch.after,
        "Incomplete process observation at " + dir + ": " + (row.error || ""));
      for (const state of [launch.before, launch.after]) assert.ok(state.disks["D:"] && state.disks["E:"], dir);
      if (row.error || attempt % 10 === 0) console.log(group, attempt, "/", count, "PID", launch.pid, "exit", launch.exitCode, row.error ? "FAILED" : "OK");
    }
  }
  checkFrameFiles();
  checkAdmission(receiptFile);
  const rows = fs.readFileSync(resultsFile, "utf8").trimEnd().split("\n").map(JSON.parse);
  console.log("Observed", rows.length, "launches,", rows.filter(r => r.error).length, "failures, 0 formal shipping samples");
  if (rows.some(r => r.error)) process.exitCode = 1;
}

if (require.main === module) main(process.argv.slice(2));
