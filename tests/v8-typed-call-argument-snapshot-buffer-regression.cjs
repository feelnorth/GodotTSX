#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const bindings = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.match(
  packageJson.scripts?.["test:v8-single-validated-receiver"] || "",
  /node tests\/v8-typed-call-argument-snapshot-buffer-regression\.cjs/u,
  "the commercial Windows receiver gate must retain the lazy snapshot regression",
);

const bufferDeclaration = bindings.match(
  /class\s+V8TypedCallArgumentSnapshotBuffer\s*\{[\s\S]*?\n\};/u,
);
assert.ok(bufferDeclaration, "V8 typed call argument snapshot buffer is missing");
assert.match(
  bufferDeclaration[0],
  /alignas\(V8TypedCallArgumentSnapshot\)\s+std::byte\s+storage\s*\[/u,
);
assert.match(bufferDeclaration[0], /V8TypedCallArgumentSnapshot\s*\*\s*emplace_back\s*\(/u);
assert.match(bufferDeclaration[0], /~V8TypedCallArgumentSnapshotBuffer\s*\(/u);
assert.match(
  bufferDeclaration[0],
  /V8TypedCallArgumentSnapshotBuffer\(\s*const V8TypedCallArgumentSnapshotBuffer\s*&\)\s*=\s*delete/u,
);
assert.match(
  bufferDeclaration[0],
  /V8TypedCallArgumentSnapshotBuffer\(\s*V8TypedCallArgumentSnapshotBuffer\s*&&\)\s*=\s*delete/u,
);

assert.match(
  bindings,
  /::new\s*\([\s\S]{0,240}?V8TypedCallArgumentSnapshot\s*\(/u,
  "snapshots must be constructed lazily with placement new",
);
assert.match(
  bindings,
  /~V8TypedCallArgumentSnapshot\s*\(/u,
  "constructed snapshots must be destroyed explicitly",
);
assert.doesNotMatch(
  bindings,
  /V8TypedCallArgumentSnapshot\s+argument_snapshots\s*\[\s*GODOTTSX_TYPED_MAX_ARGS\s*\]/u,
  "public callbacks must not default-construct the full snapshot capacity",
);
assert.match(
  bindings,
  /struct\s+V8TypedCallArgumentSnapshot\s*\{[\s\S]*?bool\s+conversion_may_have_reentered\s*=\s*false\s*;/u,
  "each argument snapshot must retain whether conversion could execute user JavaScript",
);

for (const signature of [
  "void v8_typed_method_call(",
  "void dispatch_v8_legacy_method_plan(",
  "void v8_call_singleton_typed_method(",
  "void v8_call_utility_function(",
  "void v8_call_builtin_typed_method_internal(",
]) {
  const body = findFunctionBody(bindings, signature);
  assert.match(body, /V8TypedCallArgumentSnapshotBuffer\s+argument_snapshots/u, signature);
  assert.doesNotMatch(body, /V8TypedCallArgumentSnapshot\s+argument_snapshots\s*\[/u, signature);
}

const snapshotArray = findFunctionBody(bindings, "bool snapshot_v8_typed_call_array(");
assert.match(
  snapshotArray,
  /V8TypedCallArgumentSnapshotBuffer\s*&\s*out_snapshots/u,
);
assert.match(snapshotArray, /out_snapshots\.emplace_back\s*\(/u);
assert.doesNotMatch(snapshotArray, /out_snapshots\s*\[\s*index\s*\]/u);

const snapshotArgument = findFunctionBody(bindings, "bool snapshot_v8_typed_call_argument(");
assert.match(
  snapshotArgument,
  /out\.conversion_may_have_reentered\s*=\s*value->IsObject\s*\(\s*\)\s*;/u,
  "object-shaped inputs must conservatively require post-conversion metadata validation",
);
assert.match(
  snapshotArgument,
  /argument_kind\s*==\s*V8TypedObjectArgumentKind::LIVE_TYPED_OBJECT[\s\S]*?out\.conversion_may_have_reentered\s*=\s*false\s*;/u,
  "typed Object arguments read only internal fields and must not force a redundant metadata refresh",
);
assert.doesNotMatch(
  snapshotArgument,
  /out\s*=\s*V8TypedCallArgumentSnapshot\s*\(\s*\)/u,
  "a freshly emplaced snapshot must not be reset through a second heavyweight assignment",
);

for (const [snapshotType, snapshotFunction] of [
  ["V8DirectPropertyDispatchSnapshot", "bool snapshot_v8_direct_property_dispatch("],
]) {
  const declaration = bindings.match(
    new RegExp(`struct\\s+${snapshotType}\\s*\\{[\\s\\S]*?\\n\\};`, "u"),
  );
  assert.ok(declaration, `${snapshotType} declaration missing`);
  assert.match(
    declaration[0],
    /void\s+reset\s*\(\s*\)\s*\{[\s\S]*?class_id\s*=\s*0\s*;[\s\S]*?(?:method|property)_count\s*=\s*0\s*;/u,
    `${snapshotType} must reset only its live metadata`,
  );
  const snapshotBody = findFunctionBody(bindings, snapshotFunction);
  assert.match(snapshotBody, /out\.reset\s*\(\s*\)\s*;/u, `${snapshotFunction} must use metadata-only reset`);
  assert.doesNotMatch(
    snapshotBody,
    new RegExp(`out\\s*=\\s*${snapshotType}\\s*\\(\\s*\\)`, "u"),
    `${snapshotFunction} must not value-initialize the fixed-capacity candidate array`,
  );
}

for (const signature of [
  "void v8_direct_typed_property_set(",
  "void v8_direct_typed_property_set_function(",
]) {
  const body = findFunctionBody(bindings, signature);
  assert.match(
    body,
    /if\s*\(\s*argument_snapshot\.conversion_may_have_reentered\s*\)\s*\{[\s\S]*?snapshot_v8_direct_property_dispatch/u,
    `${signature} must refresh callback metadata only after a potentially reentrant conversion`,
  );
}

const directMethod = findFunctionBody(bindings, "void dispatch_v8_legacy_method_plan(");
assert.match(
  directMethod,
  /conversion_may_have_reentered\s*=\s*conversion_may_have_reentered\s*\|\|[\s\S]*?argument_snapshot->conversion_may_have_reentered/u,
  "direct methods must aggregate argument reentry risk",
);
assert.match(
  directMethod,
  /if\s*\(\s*conversion_may_have_reentered\s*\)[\s\S]*?snapshot_v8_direct_method_dispatch/u,
  "direct methods must refresh callback metadata only after a potentially reentrant conversion",
);

assert.doesNotMatch(bindings, /V8DirectMethodDispatchSnapshot|dispatch_snapshot\.methods/u,
  "单目标计划不得恢复候选数组快照");
assert.match(directMethod, /revalidated_plan\.plan != dispatch_snapshot\.plan/u,
  "重入后必须确认仍是原不可变计划");

console.log("V8 typed call argument snapshot buffer regression passed.");

function findFunctionBody(source, signature) {
  let start = source.indexOf(signature);
  while (start !== -1) {
    const open = source.indexOf("{", start);
    const semicolon = source.indexOf(";", start);
    if (open !== -1 && (semicolon === -1 || open < semicolon)) break;
    start = source.indexOf(signature, semicolon + 1);
  }
  assert.notEqual(start, -1, `${signature} definition missing`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `${signature} opening brace missing`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`${signature} closing brace missing`);
}
