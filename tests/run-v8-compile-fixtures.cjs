"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const assert = require("node:assert/strict");
const {windowsV8FixtureSdk} = require("./helpers/windows-v8-fixture-sdk.cjs");
const root = path.resolve(__dirname, "..");
windowsV8FixtureSdk(root);
fs.mkdirSync(path.join(root, ".generated-checks"), {recursive: true});
const tests = fs.readdirSync(__dirname).filter(name => name.endsWith("-regression.cjs") &&
  /["']--compile["']/.test(fs.readFileSync(path.join(__dirname, name), "utf8"))).sort();
assert.ok(tests.length, "未找到编译回归");
const failures = [];
for (const name of tests) {
  console.log("\n[compile] " + name);
  const result = spawnSync(process.execPath, [path.join(__dirname, name), "--compile"], {
    cwd: root, stdio: "inherit", windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) failures.push(name);
  console.log("[compile] " + name + " exit=" + result.status);
}
console.log("编译回归通过 " + (tests.length - failures.length) + "/" + tests.length);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
