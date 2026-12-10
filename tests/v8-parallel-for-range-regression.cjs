"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");

const source = fs.readFileSync(path.join(__dirname, "../native/godottsx_runtime/backends/v8/v8_worker_pool.cpp"), "utf8");
const entry = definition(source, "void v8_native_aot_parallel_for_callback(");
assert.match(entry, /total_count <= 0[\s\S]*return;[\s\S]*dispatch_parallel_aot_group\(group_ctx\);/);
assert.match(entry, /dispatch_parallel_aot_group\(group_ctx\);[\s\S]*group_ctx\.any_failed\.load[\s\S]*"E_753"/);
if (process.argv.includes("--compile")) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "v8-parallel-for-"));
  try {
    fs.writeFileSync(path.join(work, "parallel-range-under-test.inc"), [
      definition(source, "struct ParallelAotGroupContext {") + ";",
      definition(source, "void parallel_aot_group_thunk("),
      definition(source, "void dispatch_parallel_aot_group("),
    ].join("\n"));
    const fixture = path.join(__dirname, "fixtures/parallel-for-range.cpp");
    const { compiler, env } = resolveMsvcCompiler();
    const options = { cwd: work, env, windowsHide: true, encoding: "utf8", timeout: 60000 };
    const built = spawnSync(compiler, ["/nologo", "/utf-8", "/EHsc", "/std:c++20", "/I" + work, fixture,
      "/Fe:parallel-range.exe"], options);
    assert.ifError(built.error);
    assert.equal(built.status, 0, built.stdout + built.stderr);
    const run = spawnSync(path.join(work, "parallel-range.exe"), [], options);
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    process.stdout.write(run.stdout);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
