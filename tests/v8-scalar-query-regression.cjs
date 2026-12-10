"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const assert = require("node:assert/strict");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const { windowsV8FixtureSdk } = require("./helpers/windows-v8-fixture-sdk.cjs");
const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");
const root = path.resolve(__dirname, "..");
const dir = path.join(root, "native/godottsx_runtime/backends/v8");
const bindings = fs.readFileSync(path.join(dir, "v8_typed_bindings.cpp"), "utf8");
const names = ["v8::Local<v8::Private> v8_query_target_key(", "const V8ScalarQuery *published_v8_query(",
  "V8DirectTypedMethodDispatchData *registered_v8_query_dispatch(", "void v8_counted_query_callback(",
  "Scalar v8_cold_scalar_query(", "bool admit_v8_cached_scalar_query(", "Scalar v8_fast_scalar_query(",
  "bool configure_v8_scalar_query("];
const functions = names.map(name => (name.startsWith("Scalar ") ? "template <typename Scalar>\n" : "") + definition(bindings, name));
assert.ok(functions[4].indexOf("v8::HandleScope scope") < functions[4].indexOf("published_v8_query"));
if (process.argv.includes("--compile")) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "scalar-query-"));
  try {
    fs.writeFileSync(path.join(work, "query-functions.inc"), functions.join("\n"));
    fs.writeFileSync(path.join(work, "query-flags.inc"), definition(fs.readFileSync(path.join(dir, "v8_runtime.cpp"), "utf8"),
      "std::string make_v8_startup_flags("));
    const script = path.join(work, "query.js");
    fs.writeFileSync(script, [
      "function hot(o) { return o.read(); }",
      "function sample() { try { hot(node); } catch(e) { return [e.name, e.message, e.stack.split('\\n')[1]]; } }",
      "change(true); const first = sample(); change(false);",
      "let sum = 0; for(let n = 0; n < 2000000; n++) sum += hot(node);",
      "if (sum !== -14000000 || (jitless ? jitHits() !== 1 : jitHits() <= 1)) throw Error('CFunction warm hit');",
      "change(true); const warm = sample();",
      "if (!first || !warm || first[1] !== 'JSB_OBJECT_DISPOSED' || JSON.stringify(first) !== JSON.stringify(warm)) throw Error(JSON.stringify({first,warm}));",
    ].join("\n"));
    const sdk = windowsV8FixtureSdk(root);
    const { compiler, env } = resolveMsvcCompiler();
    const opts = { env, cwd: work, encoding: "utf8", windowsHide: true, timeout: 180000 };
    for (const speed of [0, 1]) {
      const exe = path.join(work, "query-" + speed + ".exe");
      const build = spawnSync(compiler, ["/nologo", "/O2", "/MT", "/utf-8", "/DNOMINMAX", "/D_ITERATOR_DEBUG_LEVEL=0",
        "/DGODOTTSX_WITH_V8=1", "/DGODOTTSX_ENABLE_TEST_PROBES=1", "/DGODOTTSX_V8_PUBLIC_TARGET=1",
        "/DGODOTTSX_NATIVE_CALL_SPEED=" + speed, ...sdk.compileFlags, "/I" + dir, "/I" + work,
        path.join(__dirname, "fixtures/v8-scalar-query.cpp"), "/Fe:" + exe, "/link", "/INCREMENTAL:NO", ...sdk.linkFlags], opts);
      assert.ifError(build.error);
      assert.equal(build.status, 0, build.stdout + build.stderr);
      for (const flavor of ["release", "shipping", "jitless"]) {
        const run = spawnSync(exe, [script, flavor], opts);
        assert.ifError(run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        console.log((speed ? "speed" : "compact") + " " + flavor + ": " + run.stdout.trim());
      }
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
