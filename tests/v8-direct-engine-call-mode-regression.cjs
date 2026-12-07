"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const generator = fs.readFileSync(
  path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
  "utf8",
);
const scons = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/SConstruct"),
  "utf8",
);
const diagnostic = fs.readFileSync(
  path.join(root, "tests/run-v8-fast-api-dispatch-diagnostic.cjs"),
  "utf8",
);

assert.match(
  generator,
  /GODOTTSX_DIRECT_GDEXTENSION_CALL/u,
  "generated engine calls must have an explicit direct GDExtension mode gate",
);
assert.match(
  generator,
  /GODOTTSX_DIRECT_GDEXTENSION_CALL[\s\S]*?engine_host_available/u,
  "the direct mode must select the GDExtension branch before the Host ABI branch",
);
assert.match(
  scons,
  /direct_engine_calls/u,
  "SCons must expose the direct engine call mode as an explicit build option",
);
assert.match(
  scons,
  /GODOTTSX_DIRECT_GDEXTENSION_CALL/u,
  "SCons must define the direct engine call mode for the runtime",
);
assert.match(
  scons,
  /platform.*windows[\s\S]*direct_engine_calls/u,
  "the direct engine call mode must be restricted to the Windows V8 build",
);
assert.match(
  diagnostic,
  /--direct-engine-calls/u,
  "the non-timed diagnostic must be able to select the direct engine call artifact",
);

console.log("V8 direct engine call mode regression contract passed.");
