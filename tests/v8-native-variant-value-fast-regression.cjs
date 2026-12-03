#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");

const wrapper = read("native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const wrapperHeader = read("native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.h");
const sconstruct = read("native/jsbradge_runtime/SConstruct");
const outputPaths = read("native/jsbradge_runtime/build/scons/output_paths.py");
const buildTool = read("tools/native-runtime-build-toolchain/build-windows-v8.cjs");
const freshness = read("tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const design = read("docs/project/jsbradge-windows-v8-value-fast-profile-design-2026-10-02.md");

assert.match(design, /删除.*weak Global\/token\/list bookkeeping/s);
assert.match(design, /Variant::OBJECT/);
assert.match(design, /outstandingBackingStoreCount/);

assert.match(wrapperHeader, /JSBRADGE_NATIVE_VARIANT_VALUE_FAST/);
assert.match(sconstruct, /value_fast/);
assert.match(sconstruct, /JSBRADGE_NATIVE_VARIANT_VALUE_FAST/);
assert.match(outputPaths, /v8-speed-value-fast/);
assert.match(outputPaths, /value_fast=False/);
assert.match(buildTool, /--value-fast/);
assert.match(buildTool, /valueFast/);
assert.match(freshness, /valueFast\s*=\s*false/);
assert.match(freshness, /-value-fast/);

assert.match(wrapper, /v8_native_variant_backing_store_deleter/);
assert.match(wrapper, /ArrayBuffer::NewBackingStore\s*\(/);
assert.match(wrapper, /ArrayBuffer::New\s*\(/);
assert.match(wrapper, /v8::Global<v8::Private>\s+backing_store_private/);
assert.match(wrapper, /SetPrivate\s*\(/);
assert.match(wrapper, /GetPrivate\s*\(/);
assert.match(wrapper, /release_from_v8_backing_store\s*\(/);
assert.match(wrapper, /Variant::OBJECT/);
assert.match(wrapper, /#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST/);

// The optional route may replace the carrier, never the compatibility route.
assert.match(wrapper, /watch_v8_native_variant_wrapper\s*\(/);
assert.match(wrapper, /v8_native_variant_weak_callback/);
assert.match(wrapper, /dispose_and_recycle\s*\(/);

console.log("V8 native Variant value-fast profile regression contract passed.");
