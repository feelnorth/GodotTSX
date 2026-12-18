#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function extractFunctionBody(source, signature) {
  let searchFrom = 0;
  let open = -1;
  while (true) {
    const start = source.indexOf(signature, searchFrom);
    assert.notEqual(start, -1, `${signature} definition missing`);
    const closeParen = source.indexOf(")", start + signature.length);
    assert.notEqual(closeParen, -1, `${signature} parameter list missing`);
    let j = closeParen + 1;
    while (j < source.length && /\s/.test(source[j])) j += 1;
    if (source[j] === "{") {
      open = j;
      break;
    }
    searchFrom = closeParen + 1;
  }
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail(`${signature} body is not closed`);
}

const header = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.h");
const bindings = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const dualVm = read("native/godottsx_hotupdate_vm/hotupdate_dual_vm.cpp");

// 1. Unsafe non-pinning extractors must not exist
assert.doesNotMatch(
  header,
  /\bquickjs_extract_typed_godot_object_handle\b/,
  "Unsafe non-pinning quickjs_extract_typed_godot_object_handle must be removed from header.",
);
assert.doesNotMatch(
  bindings,
  /\bquickjs_unwrap_typed_object_opaque\b/,
  "Unsafe non-pinning quickjs_unwrap_typed_object_opaque must be removed from bindings.",
);
assert.doesNotMatch(
  bindings,
  /\bquickjs_extract_typed_godot_object_handle\b/,
  "Unsafe non-pinning quickjs_extract_typed_godot_object_handle must be removed from bindings.",
);

// 2. Scoped RAII pin structure must exist and release on destruction (never extending global lifetime)
assert.match(header, /enum class QuickJsUnwrapStatus\s*:\s*uint8_t/);
assert.match(header, /struct QuickJsPinnedTypedObject\s*\{/);
assert.match(header, /~QuickJsPinnedTypedObject\(\)\s*\{\s*reset\(\);\s*\}/);
assert.match(header, /JS_FreeValue\(ctx,\s*kept_value\)/);
assert.match(header, /QuickJsUnwrapStatus quickjs_pin_typed_godot_object\(/);

// 3. quickjs_pin_typed_godot_object must pin inner BEFORE returning and check exceptions & disposal
const pinBody = extractFunctionBody(bindings, "QuickJsUnwrapStatus quickjs_pin_typed_godot_object(");
assert.match(pinBody, /if\s*\(JS_IsException\(inner\)\)\s*\{\s*return QuickJsUnwrapStatus::EXCEPTION;/);
assert.match(pinBody, /if\s*\(direct->object_handle == 0\)\s*\{\s*return QuickJsUnwrapStatus::DISPOSED;/);
assert.match(pinBody, /if\s*\(wrapped->object_handle == 0\)\s*\{\s*JS_FreeValue\(ctx,\s*inner\);\s*return QuickJsUnwrapStatus::DISPOSED;/);
assert.match(pinBody, /out_pin\.kept_value\s*=\s*inner;/);
assert.match(pinBody, /out_pin\.class_id\s*=\s*wrapped->class_id;/);
assert.match(pinBody, /out_pin\.object_handle\s*=\s*wrapped->object_handle;/);
// Ensure JS_FreeValue(ctx, inner) does NOT happen on the live path before reading wrapped->class_id / wrapped->object_handle
const freeInnerBeforeRead = /JS_FreeValue\(ctx,\s*inner\);\s*(?!return\b)[^}]*wrapped->(?:class_id|object_handle)/;
assert.doesNotMatch(
  pinBody,
  freeInnerBeforeRead,
  "quickjs_pin_typed_godot_object must never free inner before reading wrapped fields.",
);

// 4. Method call & property set fast paths must propagate exceptions & disposed errors without fallback double-call
const methodCallBody = extractFunctionBody(bindings, "JSValue quickjs_typed_method_call(");
assert.match(methodCallBody, /quickjs_pin_typed_godot_object\(ctx,\s*a0,\s*arg_pin\)/);
assert.match(methodCallBody, /quickjs_pin_typed_godot_object\(ctx,\s*argv\[2\],\s*arg_pin\)/);
assert.match(methodCallBody, /if\s*\(unwrap_st == QuickJsUnwrapStatus::EXCEPTION\)\s*\{\s*return JS_EXCEPTION;/);
assert.match(methodCallBody, /if\s*\(unwrap_st == QuickJsUnwrapStatus::DISPOSED\)\s*\{\s*return throw_typed_error\(ctx,\s*"JSB_OBJECT_DISPOSED"/);
assert.match(methodCallBody, /quickjs_read_atom_f64_checked\(ctx,\s*a0,\s*cache->atom_x,\s*x\)/);
assert.match(methodCallBody, /if\s*\(sx == QuickJsReadF64Status::EXCEPTION\)\s*return JS_EXCEPTION;/);

const propSetBody = extractFunctionBody(bindings, "JSValue quickjs_typed_property_set(");
assert.match(propSetBody, /quickjs_pin_typed_godot_object\(ctx,\s*val,\s*arg_pin\)/);
assert.match(propSetBody, /if\s*\(unwrap_st == QuickJsUnwrapStatus::EXCEPTION\)\s*\{\s*return JS_EXCEPTION;/);
assert.match(propSetBody, /if\s*\(unwrap_st == QuickJsUnwrapStatus::DISPOSED\)\s*\{\s*return throw_typed_error\(ctx,\s*"JSB_OBJECT_DISPOSED"/);
assert.match(propSetBody, /if\s*\(sw == QuickJsReadF64Status::EXCEPTION\)\s*return JS_EXCEPTION;/);
assert.match(propSetBody, /if\s*\(sa == QuickJsReadF64Status::EXCEPTION\)\s*return JS_EXCEPTION;/);
assert.match(propSetBody, /if\s*\(JS_IsException\(gt\)\)\s*return JS_EXCEPTION;/);

// 5. TVM trampoline & qjs_godot_obj_* helpers in hotupdate_dual_vm.cpp must pin across synchronous calls
assert.match(dualVm, /std::vector<JSValue>\s+transient_tvm_pinned_values;/);
assert.match(dualVm, /struct ScopedTvmTransientPinGuard\s*\{/);
assert.match(dualVm, /JS_FreeValue\(ctx,\s*vm->transient_tvm_pinned_values\[idx - 1u\]\)/);
assert.match(dualVm, /vm->transient_tvm_pinned_values\.resize\(pin_base\)/);

const tvmExtractBody = extractFunctionBody(dualVm, "bool extract_tvm_obj_handle_or_inst_id(");
assert.match(tvmExtractBody, /godot::quickjs_pin_typed_godot_object\(ctx,\s*val,\s*pin\)/);
assert.match(tvmExtractBody, /if\s*\(st == godot::QuickJsUnwrapStatus::EXCEPTION\)\s*\{\s*return false;/);
assert.match(tvmExtractBody, /g_vm->transient_tvm_pinned_values\.push_back\(kept\)/);

const qjsExtractBody = extractFunctionBody(dualVm, "godot::QuickJsUnwrapStatus extract_qjs_godot_handle(");
assert.match(qjsExtractBody, /godot::quickjs_pin_typed_godot_object\(ctx,\s*val,\s*out_pin\)/);
assert.match(qjsExtractBody, /if\s*\(st == godot::QuickJsUnwrapStatus::EXCEPTION \|\| st == godot::QuickJsUnwrapStatus::DISPOSED\)/);

for (const fnSig of [
  "JSValue qjs_godot_obj_get_name(",
  "JSValue qjs_godot_obj_get_position(",
  "JSValue qjs_godot_obj_set_position(",
  "JSValue qjs_godot_obj_get_rotation(",
  "JSValue qjs_godot_obj_set_rotation(",
  "JSValue qjs_godot_obj_emit_signal(",
  "JSValue qjs_godot_obj_connect_signal(",
  "JSValue qjs_gd_emit_signal_obj1(",
  "JSValue qjs_gd_connect_signal(",
]) {
  const body = extractFunctionBody(dualVm, fnSig);
  assert.match(body, /godot::QuickJsPinnedTypedObject/, `${fnSig} must pin extracted typed object across synchronous call.`);
  assert.match(body, /QuickJsUnwrapStatus::EXCEPTION\)\s*(?:\{\s*[\s\S]*?)?return JS_EXCEPTION;/, `${fnSig} must propagate JS exceptions.`);
}

console.log("[PASS] quickjs-typed-object-unwrap-lifetime-regression");
