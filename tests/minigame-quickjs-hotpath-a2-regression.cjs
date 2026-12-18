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

const qjsHeader = read("native/godottsx_runtime/third_party/quickjs-ng/quickjs.h");
const qjsC = read("native/godottsx_runtime/third_party/quickjs-ng/quickjs.c");
const bindings = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const dualVm = read("native/godottsx_hotupdate_vm/hotupdate_dual_vm.cpp");
const typedApiTs = read("js-core/godot-typed-api.ts");
const compilerCjs = read("tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");

// 1. Non-pooling template-shape fast allocation API (replaces unsafe JS-object pooling)
assert.match(qjsHeader, /JS_NewObjectFromTemplate\s*\(\s*JSContext\s*\*ctx,\s*JSValueConst\s+tmpl,\s*int\s+count,\s*const\s+JSValue\s*\*values\s*\)/);
const tmplBody = extractFunctionBody(qjsC, "JSValue JS_NewObjectFromTemplate(");
assert.match(tmplBody, /js_dup_shape\(sh\)/, "Template allocation must share immutable JSShape (copy-on-write on mutation).");
assert.match(tmplBody, /JS_NewObjectFromShape\(ctx,\s*js_dup_shape\(sh\),\s*JS_CLASS_OBJECT,\s*props\)/, "Template allocation must create a distinct JSObject per call via JS_NewObjectFromShape (no aliasing pool).");
assert.match(tmplBody, /sh->is_hashed/, "Template allocation must require an immutable hashed shape.");

// 2. Direct class prototypes & A2 hot property C getters/setters + direct C emitSignal
assert.match(bindings, /constexpr int kQuickJsFastPropSlotCount = 12;/);
assert.match(bindings, /JS_NewObjectFromTemplate\(ctx,\s*cache->tmpl_vec3,\s*4,\s*vals\)/);
assert.match(bindings, /JS_NewObjectFromTemplate\(ctx,\s*cache->tmpl_vec2,\s*3,\s*vals\)/);
assert.match(bindings, /JS_NewObjectFromTemplate\(ctx,\s*cache->tmpl_color,\s*5,\s*vals\)/);

const installProtoBody = extractFunctionBody(bindings, "JSValue quickjs_install_direct_class_prototypes(");
assert.match(installProtoBody, /JS_SetPrototype\(ctx,\s*argv\[1\],\s*native_proto\)/);
assert.match(installProtoBody, /JS_DefinePropertyGetSet\(ctx,\s*cls_proto,\s*atom,\s*gfn,\s*sfn/);
assert.match(installProtoBody, /JS_NewCFunction\(ctx,\s*quickjs_fast_emit_signal,\s*"emitSignal",\s*1\)/);
assert.match(installProtoBody, /"directNativeObjectInstances",\s*JS_NewBool\(ctx,\s*true\)/);
assert.doesNotMatch(
  installProtoBody,
  /installed_native_object_getter/,
  "quickjs_install_direct_class_prototypes must NEVER re-capture or overwrite installed_native_object_getter from a configurable prototype.",
);
const ensureClassBody = extractFunctionBody(bindings, "void ensure_quickjs_typed_class(");
assert.match(ensureClassBody, /cache->installed_native_object_getter\s*=\s*created_native_object_getter/);

// Dispose must free all template objects, cached strings, prototypes, and fallback functions
const disposeBody = extractFunctionBody(bindings, "void dispose_quickjs_typed_array_intrinsics(");
for (const field of [
  "entry.str_vector2",
  "entry.str_vector3",
  "entry.str_color",
  "entry.tmpl_vec2",
  "entry.tmpl_vec3",
  "entry.tmpl_color",
  "entry.resolve_ctor_fn",
  "entry.typed_godot_object_proto",
  "entry.orig_to_native_typed_object_fn",
  "entry.installed_native_object_getter",
  "entry.fallback_emit_signal_fn",
  "entry.installed_fast_emit_signal_fn",
  "entry.direct_class_protos_low",
  "entry.direct_class_protos_ext",
  "entry.fallback_prop_getters",
  "entry.fallback_prop_setters",
  "entry.installed_fast_prop_getters",
  "entry.installed_fast_prop_setters",
]) {
  assert.ok(disposeBody.includes(field), `dispose_quickjs_typed_array_intrinsics must free ${field}`);
}

// 3. A2 fast property get/set & emitSignal must preserve pinning, normalization, exception propagation, and non-recursive C slow fallback
const fastGetBody = extractFunctionBody(bindings, "JSValue quickjs_fast_prop_get_magic(");
assert.match(fastGetBody, /quickjs_pin_typed_godot_object\(ctx,\s*this_val,\s*recv_pin\)/);
assert.match(fastGetBody, /return quickjs_typed_property_get\(ctx,\s*target_this,\s*1,\s*&pid_arg\)/);

const fastSetBody = extractFunctionBody(bindings, "JSValue quickjs_fast_prop_set_magic(");
assert.match(fastSetBody, /quickjs_pin_typed_godot_object\(ctx,\s*this_val,\s*recv_pin\)/);
assert.match(fastSetBody, /quickjs_try_read_exact_vec3\(ctx,\s*cache,\s*val,\s*x,\s*y,\s*z\)/);
assert.match(fastSetBody, /quickjs_try_read_exact_vec2\(ctx,\s*cache,\s*val,\s*x,\s*y\)/);
assert.match(fastSetBody, /cache->fallback_prop_setters\[magic\]/);
assert.match(fastSetBody, /quickjs_normalize_typed_arg\(ctx,\s*cache,\s*val\)/);
assert.match(fastSetBody, /quickjs_typed_property_set\(ctx,\s*target_this,\s*2,\s*args\)/);

const fastEmitBody = extractFunctionBody(bindings, "JSValue quickjs_fast_emit_signal(");
assert.match(fastEmitBody, /quickjs_pin_typed_godot_object\(ctx,\s*this_val,\s*recv_pin\)/);
assert.match(fastEmitBody, /quickjs_is_unmodified_direct_typed_object\(ctx,\s*cache,\s*argv\[1\]\)/);
assert.match(fastEmitBody, /cache->fallback_emit_signal_fn/);
assert.match(fastEmitBody, /quickjs_normalize_typed_arg\(ctx,\s*cache,\s*argv\[i\]\)/);
assert.match(fastEmitBody, /argc > GODOTTSX_TYPED_MAX_ARGS/);
assert.match(fastEmitBody, /quickjs_typed_method_call\(ctx,\s*target_this,\s*argc \+ 1,\s*call_argv\)/);

// 4. Signal direct callback cache must strictly isolate QuickJS prefix ("jsb_qjs_signal_cb_") from host-JS ("jsb_signal_cb_")
const parseSigBody = extractFunctionBody(dualVm, "bool parse_sdk_signal_num_id(");
assert.match(parseSigBody, /"jsb_qjs_signal_cb_"/);
assert.doesNotMatch(
  parseSigBody,
  /std::memcmp\(buf,\s*"jsb_signal_cb_"/,
  "parse_sdk_signal_num_id must NEVER match host-JS jsb_signal_cb_ prefix (cross-VM collision risk).",
);
assert.match(dualVm, /"__godottsxOnSdkSignalCallbackRemoved"/);
assert.match(dualVm, /"__godottsxGetSdkSignalCallback"/);

// 5. SDK TypeScript & hot-update compiler bootstrap must prevent self-recursion when this.nativeObject === this
assert.match(typedApiTs, /return this\.nativeObject === \(this as unknown as NativeTypedGodotObject\)\s*\?\s*undefined\s*:\s*this\.nativeObject;/);
assert.match(typedApiTs, /export function getTypedSignalCallback\(callbackId: string\)/);
assert.match(typedApiTs, /notifyTypedSignalCallbackRemoved\(callbackId\)/);
assert.match(compilerCjs, /installDirectClassPrototypes\(resolveTypedClassCtor,\s*sdk\.TypedGodotObject\.prototype\)/);
assert.match(compilerCjs, /globalThis\.__godottsxGetSdkSignalCallback = sdk\.getTypedSignalCallback;/);

// 6. Runtime Node test against compiled dist/js-core/godot-typed-api.js
async function runRuntimeCheck() {
  const sdk = await import("file:///" + path.join(root, "dist", "js-core", "godot-typed-api.js").replace(/\\/g, "/"));
  const removed = [];
  globalThis.__godottsxOnSdkSignalCallbackRemoved = (id) => removed.push(id);
  try {
    const fn = (x) => x + 1;
    const id = sdk.registerTypedSignalCallback(fn);
    assert.equal(typeof sdk.getTypedSignalCallback(id), "function");
    assert.equal(sdk.getTypedSignalCallback(id)(41), 42);
    assert.equal(sdk.unregisterTypedSignalCallback(id), true);
    assert.equal(sdk.getTypedSignalCallback(id), undefined);
    assert.deepEqual(removed, [id]);

    // Verify self-referencing direct native object never recurses on getDirectNativeObject / free
    let nativeFreed = 0;
    const directObj = Object.create(sdk.TypedGodotObject.prototype);
    directObj.nativeObject = directObj;
    directObj.__godottsxNativeFree = () => {
      nativeFreed += 1;
    };
    assert.equal(directObj.getDirectNativeObject(), undefined);
    directObj.free();
    assert.equal(nativeFreed, 1);
  } finally {
    delete globalThis.__godottsxOnSdkSignalCallbackRemoved;
  }
}

runRuntimeCheck().then(() => {
  console.log("[PASS] minigame-quickjs-hotpath-a2-regression");
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
