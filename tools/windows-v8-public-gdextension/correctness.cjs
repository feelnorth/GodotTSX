"use strict";

// Execute the original runtime correctness commands without changing their
// business fixtures or budgets. The old whole-file deployment gate is separate.
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const assert = require("node:assert/strict"), crypto = require("node:crypto");
const root = path.resolve(__dirname, "../..");
const selectedArgs = process.argv.slice(2);
const final = selectedArgs[0] === "--final";
if (final) selectedArgs.shift();
let batch = final ? "correctness-final" : "correctness";
if (selectedArgs[0]?.startsWith("--batch=")) {
  batch = selectedArgs.shift().slice("--batch=".length);
  assert.match(batch, /^correctness-[a-z0-9-]+$/);
}
const out = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-01", batch);
const {commands} = JSON.parse(fs.readFileSync(path.join(root,
  "artifacts/windows-v8-object-return-boundary/20261029-01/qa-v4/qa-inputs.json"), "utf8"));
const ids = selectedArgs.map(Number);
assert.ok(ids.length > 0 && new Set(ids).size === ids.length);
assert.ok(ids.every(id => Number.isInteger(id) && id > 0 && id < commands.length));
const host = require("../../tests/helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
assert.equal(host.validationHostKind, "official-gdextension");
fs.mkdirSync(out, {recursive: true});
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
for (const id of ids) {
  const base = path.join(out, String(id).padStart(2, "0"));
  assert.ok(!fs.existsSync(base + ".json") && !fs.existsSync(base + ".log"), "拒绝覆盖既有验证。");
  const args = commands[id];
  const input = {id, command: [process.execPath, ...args], runnerSha256: sha(path.join(root, args[0])),
    host: host.commonHostProvenance, formalBenchmark: false, timingCollected: false};
  fs.writeFileSync(base + ".input.json", JSON.stringify(input, null, 2) + "\n", {flag: "wx"});
  console.log("correctness-start:" + id + " " + args.join(" "));
  const run = cp.spawnSync(process.execPath, args, {cwd: root, windowsHide: true,
    env: process.env, encoding: "utf8", maxBuffer: 32 * 1024 * 1024});
  fs.writeFileSync(base + ".log", (run.stdout || "") + (run.stderr || ""), {flag: "wx"});
  const result = {...input, exitCode: run.status, signal: run.signal, error: run.error?.message || null,
    logSha256: sha(base + ".log"), passed: run.status === 0 && !run.error};
  fs.writeFileSync(base + ".json", JSON.stringify(result, null, 2) + "\n", {flag: "wx"});
  console.log("correctness-result:" + id + " " + result.passed);
  if (!result.passed) {
    console.log(((run.stdout || "") + (run.stderr || "")).slice(-6000));
    process.exit(1);
  }
}
