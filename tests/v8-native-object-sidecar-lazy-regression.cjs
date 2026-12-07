"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);

const frame = /^struct V8NativeSharedArgumentsFrame \{[\s\S]*?^\};/mu.exec(source)?.[0];
assert.ok(frame, "shared arguments frame missing");
assert.match(frame, /std::optional<V8NativeObjectSidecars> object_sidecars;/u);
assert.doesNotMatch(frame, /initialize\(args\.Length\(\)\).*object_sidecars\.emplace/u);
assert.match(frame, /bool ensure_object_sidecars\(int count\)/u);
assert.match(
  source,
  /snapshot_v8_signature_arguments<ArgumentKinds\.\.\.>\([\s\S]*?if constexpr \(adaptive_frame\)[\s\S]*?has_object_tokens/u,
);
assert.match(source, /frame->ensure_object_sidecars\(args\.Length\(\)\)/u);

console.log(
  "v8_native_object_sidecar_lazy_regression:ok; no-token signatures do not allocate object sidecars",
);
