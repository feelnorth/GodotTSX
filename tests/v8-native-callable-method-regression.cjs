#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);
const normalized = source.replace(/\s+/gu, " ");

// A Callable.create(Function) result is a native Variant wrapper. Native-slot
// dispatch must carry its Variant payload into the generated Callable codec,
// while still rejecting native container/inout descriptors for other kinds.
assert.match(
  normalized,
  /native_variant_supplied\).*?native_variant_view\.input.*?set_source<Variant>\( JsBradgeTypedValueKind::VARIANT/u,
);
assert.match(normalized, /JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE/u);
assert.match(
  normalized,
  /native_variant.*signature.*CALLABLE|signature.*CALLABLE.*native_variant/u,
);
assert.doesNotMatch(
  normalized,
  /if \(\(frame->arguments\[index\]\.descriptor\.flags & \(JSBRADGE_TYPED_ARG_OUTPUT \| JSBRADGE_TYPED_ARG_NATIVE_VARIANT\)\) != 0\)/u,
  "native-slot admission must not reject every native Variant wrapper before signature matching",
);

console.log("V8 native Callable wrapper method admission regression contract passed.");
