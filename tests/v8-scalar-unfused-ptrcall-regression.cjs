"use strict";

// Static non-timing contract for the scalar-only raw ptrcall boundary.  It
// proves that only generated zero-argument scalar thunks bypass the TLS fused
// dispatcher; generic/object-bearing routes keep the existing entry point.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const clientHeader = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.h"),
  "utf8",
);
const client = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.cpp"),
  "utf8",
);
const generator = fs.readFileSync(
  path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
  "utf8",
);
const generatedDir = path.join(root, "native/jsbradge_runtime/generated");

function functionBody(source, marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, marker);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}" && --depth === 0) {
      return source.slice(open, index + 1);
    }
  }
  assert.fail(`${marker} body`);
}

assert.match(clientHeader, /jsbradge_call_engine_typed_raw_ptrcall_unfused\s*\(/u);
const unfused = functionBody(
  client,
  "bool jsbradge_call_engine_typed_raw_ptrcall_unfused(",
);
assert.match(unfused, /host->call_raw_ptrcall\(/u);
assert.match(unfused, /note_engine_typed_host_call_result\(ok\)/u);
assert.doesNotMatch(unfused, /g_post_call_context|call_raw_ptrcall_with_binding_state/u);

// Anchor the generator assertion to the direct zero-arg scalar/default-arg
// branch, not to another generated raw-ptrcall family.
const scalarBranchStart = generator.indexOf(
  "const zeroArgScalarKind = directZeroArgScalarMethodKind(",
  generator.indexOf("function emitCpp("),
);
const scalarBranch = generator.slice(
  scalarBranchStart,
  generator.indexOf("const singleScalarArgVoidKind = directSingleScalarArgVoidMethodKind(", scalarBranchStart),
);
assert.match(scalarBranch, /jsbradge_call_engine_typed_raw_ptrcall_unfused\(/u);
assert.doesNotMatch(scalarBranch, /jsbradge_call_engine_typed_raw_ptrcall\(/u);

let scalarCount = 0;
let scalarUnfusedCount = 0;
let scalarFusedCount = 0;
let genericFusedCount = 0;
let generatedShardCount = 0;
for (const file of fs.readdirSync(generatedDir)) {
  if (!/^godot_typed_bindings_shard_\d+\.cpp$/u.test(file)) continue;
  generatedShardCount += 1;
  const source = fs.readFileSync(path.join(generatedDir, file), "utf8");
  const scalarPattern = /bool (jsb_typed_direct_zero_arg_(?:bool|int|float)_call_[A-Za-z0-9_]+)\([\s\S]*?\r?\n}\r?\n/g;
  let match;
  while ((match = scalarPattern.exec(source)) !== null) {
    scalarCount += 1;
    const body = match[0];
    const unfusedMatches = body.match(/jsbradge_call_engine_typed_raw_ptrcall_unfused\(/gu) || [];
    const fusedMatches = body.match(/(?<!_unfused)jsbradge_call_engine_typed_raw_ptrcall\(/gu) || [];
    scalarUnfusedCount += unfusedMatches.length;
    scalarFusedCount += fusedMatches.length;
    assert.ok(unfusedMatches.length === 0 || fusedMatches.length === 0,
      `${file}:${match[1]} has an unexpected raw-ptrcall family`);
  }
  genericFusedCount += (source.match(/jsbradge_call_engine_typed_raw_ptrcall\(/gu) || []).length;
}

assert.ok(generatedShardCount > 0, "generated native shards");
assert.equal(scalarCount, 3244, "zero-arg scalar thunk count");
assert.equal(scalarUnfusedCount, 44, "scalar default-argument raw ptrcall count");
assert.equal(scalarFusedCount, 0, "scalar lane must not use the fused raw ptrcall entry");
assert.ok(genericFusedCount > scalarUnfusedCount, "generic routes still use fused-capable raw ptrcall");

console.log(
  `V8 scalar unfused ptrcall regression passed: ${scalarCount} scalar thunks, ` +
  `${scalarUnfusedCount} unfused raw routes; no timing/concurrency claim.`,
);
