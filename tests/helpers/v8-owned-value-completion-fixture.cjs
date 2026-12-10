"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { root, read } = require("./current-v8-files.cjs");
const { completion } = require("../v8-owned-value-completion-regression.cjs");
const msvcEnvironment = require("./msvc-fixture-environment.cjs");

module.exports = function run() {
  const work = fs.mkdtempSync(path.join(root,".generated-checks/owned-completion-"));
  const production = completion(read("v8_typed_bindings.cpp"), false);
  const guard = "if (!require_receiver_completion && !refresh_once(receiver_token, true, 0))";
  assert.ok(production.includes(guard));
  const env = msvcEnvironment();
  const fixture = path.join(root,"tests/fixtures/v8-owned-value-completion.cpp");
  for (const [label,body,expected] of [
    ["current", production, 0],
    ["ignore-compact-error", production.replace(guard, guard.replace("))", ") && false)")), 41],
  ]) {
    fs.writeFileSync(path.join(work,"current-completion.inc"),body);
    const build = spawnSync("cl.exe", ["/nologo","/EHsc","/std:c++20","/Od","/I"+work,fixture,"/Fe:completion.exe"], {cwd:work,env,encoding:"utf8",windowsHide:true,timeout:120000});
    assert.equal(build.status,0,String(build.error || build.stdout + build.stderr));
    const run = spawnSync(path.join(work,"completion.exe"),[],{cwd:work,encoding:"utf8",windowsHide:true,timeout:30000});
    console.log(label,run.status,(run.stdout + run.stderr).trim());
    assert.equal(run.status,expected,String(run.error || run.stdout + run.stderr));
    if (expected) assert.match(run.stderr,/result after Host refresh/);
  }
};
