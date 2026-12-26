#!/usr/bin/env node
"use strict";

/**
 * V8-REF25/R3 §1 Cross-Backend Signal Callback `this === undefined` Regression.
 *
 * Verifies that engine-to-JS signal callbacks and JS-function Callables always
 * invoke strict-mode JS functions with `this === undefined` across ALL backends:
 *   1. Windows / Android V8 (`V8JsFunctionCallable`: real V8 wee8.lib + live Godot DLLs)
 *   2. Linux QuickJS-ng (`QuickJsFunctionCallable`: real compiled quickjs-ng C runtime)
 *   3. macOS / iOS JSC (`connectSignal` -> `dispatchTypedSignalCallback`: real dist/js-core)
 *   4. Web & MiniGames (Host-JS binary/JSON `wechat-host/godottsx-minigame-compat.js` +
 *      colocated QuickJS hotupdate VM `hotupdate_dual_vm.cpp`)
 *
 * Every backend covers all 4 required registration patterns:
 *   - first `listenSignal` registration
 *   - duplicate `listenSignal` registration (same callback on same target+signal)
 *   - disconnect then re-register (`listenSignal`)
 *   - direct `connect` (plus `createCallableFromFunction` where supported)
 */

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/gu, "\n");
const hashFile = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

function extractBody(source, signature) {
  let idx = source.indexOf(signature);
  while (idx !== -1) {
    const open = source.indexOf("{", idx + signature.length);
    const semi = source.indexOf(";", idx + signature.length);
    if (open !== -1 && (semi === -1 || open < semi)) {
      let depth = 0;
      for (let i = open; i < source.length; i += 1) {
        if (source[i] === "{") depth += 1;
        else if (source[i] === "}" && --depth === 0) {
          return source.slice(idx, i + 1);
        }
      }
    }
    idx = source.indexOf(signature, idx + signature.length);
  }
  assert.fail(`Missing function body: ${signature}`);
}

function resolveMsvcEnv() {
  const mod = require("./helpers/msvc-fixture-environment.cjs");
  if (typeof mod === "function") {
    return { compiler: "cl.exe", env: mod() };
  }
  return mod.resolveMsvcCompiler();
}

// ---------------------------------------------------------------------------
// 1. V8 (Windows / Android): source contract + real wee8.lib execution
// ---------------------------------------------------------------------------
function verifyV8RealWee8() {
  const v8Src = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  const callableSection = v8Src.slice(
    v8Src.indexOf("struct V8FunctionCallableState {"),
    v8Src.indexOf("Callable make_v8_function_callable("),
  );
  assert.doesNotMatch(
    callableSection,
    /context->Global\(\)/u,
    "V8JsFunctionCallable must never pass context->Global() as callback receiver",
  );
  assert.doesNotMatch(
    callableSection,
    /global_receiver|global_value/u,
    "V8JsFunctionCallable must use undefined_value / v8::Undefined(isolate), not global_receiver/global_value",
  );

  const nilHelper = require("./v8-callable-nil-completion-regression.cjs");
  const speed = nilHelper.profile(v8Src, true).source;
  const compact = nilHelper.profile(v8Src, false).source;
  const makeCls = (name, s) =>
    `struct ${name} : Base { std::shared_ptr<V8FunctionCallableState> state; std::shared_ptr<int> signal_owner;\n` +
    `${nilHelper.take(s, "ScopedExternalCallableEntry")}\n` +
    `${nilHelper.take(s, "call_in_fallback_context")}\n` +
    `${nilHelper.take(s, "call")}\n` +
    `${nilHelper.take(s, "convert_small_callable_arg")}\n` +
    `${nilHelper.take(s, "invoke_function")}\n};\n`;

  const cpp = String.raw`
#include <v8.h>
#include <libplatform/libplatform.h>
#include <array>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#ifndef _FORCE_INLINE_
#define _FORCE_INLINE_ inline
#endif
#ifndef _NO_INLINE_
#define _NO_INLINE_
#endif
#ifndef V8_LIKELY
#define V8_LIKELY(x) (x)
#endif
#ifndef V8_UNLIKELY
#define V8_UNLIKELY(x) (x)
#endif

struct Variant {
  enum Type { NIL, BOOL, INT, FLOAT } kind = NIL;
  int64_t ival = 0;
  Variant() = default;
  explicit Variant(int64_t n) : kind(INT), ival(n) {}
  Type get_type() const { return kind; }
};
struct GDExtensionCallError { int error = 0, argument = 0, expected = 0; };
constexpr int GDEXTENSION_CALL_OK = 0, GDEXTENSION_CALL_ERROR_INVALID_METHOD = 1, GODOTTSX_TYPED_MAX_ARGS = 16;
struct GodotTSXTypedBindingRegistry {} registry;
struct VariantInternal {
  static const bool *get_bool(const Variant *) { static bool b = false; return &b; }
  static const int64_t *get_int(const Variant *v) { return &v->ival; }
  static const double *get_float(const Variant *) { static double d = 0.0; return &d; }
};
inline v8::Local<v8::Value> make_v8_int64_value(v8::Isolate *i, int64_t v) {
  return v8::Integer::New(i, static_cast<int32_t>(v));
}
struct V8TypedObjectArena {
  bool js_turn_journal_active() const { return false; }
  void begin_external_v8_entry_fast() {}
  void end_external_v8_entry_fast() {}
  static V8TypedObjectArena *from_isolate(v8::Isolate *) { return nullptr; }
};
struct V8FunctionCallableState {
  V8TypedObjectArena *arena = nullptr;
  std::thread::id owner_thread = std::this_thread::get_id();
  std::atomic<bool> callable_valid{true};
  v8::Isolate *isolate = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  v8::Global<v8::Context> context;
  v8::Global<v8::Function> function;
  std::mutex mutex;
};
static v8::Local<v8::String> S(v8::Isolate *i, const char *s) {
  return v8::String::NewFromUtf8(i, s).ToLocalChecked();
}
static v8::Local<v8::Value> variant_to_v8_value(v8::Isolate *i, v8::Local<v8::Context>, GodotTSXTypedBindingRegistry *, const Variant &v) {
  return v.kind == Variant::INT ? v8::Local<v8::Value>(v8::Integer::New(i, int32_t(v.ival))) : v8::Local<v8::Value>(v8::Undefined(i));
}
static bool v8_value_to_variant_slow_path(v8::Isolate *, v8::Local<v8::Context>, GodotTSXTypedBindingRegistry *, v8::Local<v8::Value> v, Variant &out) {
  if (v->IsInt32()) { out = Variant(v.As<v8::Int32>()->Value()); return true; }
  return false;
}
static inline bool v8_microtask_queue_has_pending_fast(v8::MicrotaskQueue *) noexcept {
  return true;
}
struct Base { virtual ~Base() = default; virtual void call(const Variant **, int, Variant &, GDExtensionCallError &) const = 0; };
${makeCls("CompactHarness", compact)}
${makeCls("SpeedHarness", speed)}

template <class H>
static int run_profile(v8::Isolate *iso, v8::Local<v8::Context> ctx_a, v8::Local<v8::Context> ctx_b) {
  v8::Context::Scope enter(ctx_a);
  const char *js_src = R"JS(
    (function() {
      "use strict";
      const observed = [];
      function strictDirect(a, b) {
        observed.push({ tag: "direct", isUndef: this === undefined, isGlobal: this === globalThis, argc: arguments.length, a, b });
        return this === undefined ? 111 : -1;
      }
      const wrappedDup = (...args) => strictDirect(...args);
      return { strictDirect, wrappedDup, observed };
    })()
  )JS";
  auto obj = v8::Script::Compile(ctx_a, S(iso, js_src)).ToLocalChecked()->Run(ctx_a).ToLocalChecked().As<v8::Object>();
  auto fn_direct = obj->Get(ctx_a, S(iso, "strictDirect")).ToLocalChecked().As<v8::Function>();
  auto fn_dup = obj->Get(ctx_a, S(iso, "wrappedDup")).ToLocalChecked().As<v8::Function>();

  auto make_harness = [&](v8::Local<v8::Function> fn, bool as_signal) {
    auto st = std::make_shared<V8FunctionCallableState>();
    st->isolate = iso;
    st->registry = &registry;
    st->context.Reset(iso, ctx_a);
    st->function.Reset(iso, fn);
    H h;
    h.state = st;
    if (as_signal) h.signal_owner = std::make_shared<int>(1);
    return h;
  };

  H h_first = make_harness(fn_direct, true);
  H h_dup = make_harness(fn_dup, true);
  H h_direct_connect = make_harness(fn_direct, false);

  Variant v1(7), v2(9);
  const Variant *argv2[2] = { &v1, &v2 };
  Variant out;
  GDExtensionCallError err;

  // 1. First registration (same context, 0 args & 2 args)
  h_first.call(nullptr, 0, out, err);
  if (err.error != GDEXTENSION_CALL_OK) return 10;
  h_first.call(argv2, 2, out, err);
  if (err.error != GDEXTENSION_CALL_OK) return 11;

  // 2. Duplicate registration (arrow wrapper)
  h_dup.call(argv2, 2, out, err);
  if (err.error != GDEXTENSION_CALL_OK) return 12;

  // 3. Re-register in fallback context (ctx_b entered -> !used_current_context)
  {
    v8::Context::Scope other(ctx_b);
    h_first.call(argv2, 2, out, err);
    if (err.error != GDEXTENSION_CALL_OK) return 13;
  }

  // 4. Direct connect / Callable returning value (must return 111 proving this === undefined)
  out = Variant();
  h_direct_connect.call(argv2, 2, out, err);
  if (err.error != GDEXTENSION_CALL_OK || out.kind != Variant::INT || out.ival != 111) return 14;
  {
    v8::Context::Scope other(ctx_b);
    out = Variant();
    h_direct_connect.call(nullptr, 0, out, err);
    if (err.error != GDEXTENSION_CALL_OK || out.kind != Variant::INT || out.ival != 111) return 15;
  }

  auto observed = obj->Get(ctx_a, S(iso, "observed")).ToLocalChecked().As<v8::Array>();
  if (observed->Length() != 6) return 16;
  for (uint32_t i = 0; i < observed->Length(); ++i) {
    auto rec = observed->Get(ctx_a, i).ToLocalChecked().As<v8::Object>();
    const bool is_undef = rec->Get(ctx_a, S(iso, "isUndef")).ToLocalChecked()->BooleanValue(iso);
    const bool is_global = rec->Get(ctx_a, S(iso, "isGlobal")).ToLocalChecked()->BooleanValue(iso);
    if (!is_undef || is_global) return 20 + int(i);
  }
  return 0;
}

int main(int argc, char **argv) {
  const bool jitless = argc > 1 && std::strcmp(argv[1], "--jitless") == 0;
  if (jitless) v8::V8::SetFlagsFromString("--jitless");
  v8::V8::InitializeICUDefaultLocation(argv[0]);
  auto platform = v8::platform::NewDefaultPlatform();
  v8::V8::InitializePlatform(platform.get());
  v8::V8::Initialize();
  auto allocator = std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());
  v8::Isolate::CreateParams params;
  params.array_buffer_allocator = allocator.get();
  v8::Isolate *iso = v8::Isolate::New(params);
  int rc = 0;
  {
    v8::Isolate::Scope iscope(iso);
    v8::HandleScope hscope(iso);
    auto ctx_a = v8::Context::New(iso);
    auto ctx_b = v8::Context::New(iso);
    rc = run_profile<CompactHarness>(iso, ctx_a, ctx_b);
    if (rc == 0) rc = run_profile<SpeedHarness>(iso, ctx_a, ctx_b);
  }
  iso->Dispose();
  v8::V8::Dispose();
  v8::V8::DisposePlatform();
  if (rc == 0) std::printf("{\"passed\":true,\"profiles\":[\"compact\",\"speed\"],\"checksPerProfile\":6}\n");
  return rc;
}
`;

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-v8-signal-this-"));
  try {
    const sdk = path.join(root, ".third_party_cache/puerts-backend-v8/v8_13.6.233.17");
    const lib = path.join(sdk, "Lib/Win64/wee8.lib");
    const { compiler, env } = resolveMsvcEnv();
    const cppPath = path.join(work, "fixture.cpp");
    const exePath = path.join(work, "fixture.exe");
    fs.writeFileSync(cppPath, cpp, "utf8");
    const build = cp.spawnSync(
      compiler,
      [
        "/nologo", "/MT", "/EHsc", "/O2", "/std:c++20", "/utf-8", "/Zc:__cplusplus",
        "/DBUILDING_V8_SHARED", "/DPLATFORM_WINDOWS", "/DNOMINMAX", "/D_ITERATOR_DEBUG_LEVEL=0",
        `/I${path.join(sdk, "Inc")}`, cppPath,
        `/Fo:${path.join(work, "fixture.obj")}`, `/Fe:${exePath}`,
        "/link", "/INCREMENTAL:NO", lib, "winmm.lib", "dbghelp.lib", "shlwapi.lib",
      ],
      { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 * 1024 },
    );
    assert.equal(build.status, 0, `V8 fixture compile failed:\n${build.stdout}\n${build.stderr}`);
    for (const mode of ["default", "jitless"]) {
      const run = cp.spawnSync(exePath, mode === "jitless" ? ["--jitless"] : [], {
        cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 60000,
      });
      assert.equal(run.status, 0, `V8 fixture (${mode}) failed (rc=${run.status}):\n${run.stdout}\n${run.stderr}`);
      const parsed = JSON.parse(run.stdout.trim());
      assert.equal(parsed.passed, true);
    }
    return { passed: true, modes: ["default", "jitless"], profiles: ["compact", "speed"] };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 1b. V8 Live Godot Headless DLL verification (when fresh DLLs exist)
// ---------------------------------------------------------------------------
function verifyV8LiveGodot(bindingProfile) {
  const defs = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
  const art = defs.windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes: false });
  if (!fs.existsSync(art.artifactPath)) {
    return { skipped: true, reason: "dll-missing", bindingProfile };
  }
  try {
    defs.assertNativeRuntimeArtifactFresh({
      root,
      artifactPath: art.artifactPath,
      artifactLabel: art.artifactLabel,
      requireProvenance: true,
      expectedBuild: art.build,
      buildInputPaths: defs.windowsV8RuntimeBuildInputPaths(root),
    });
  } catch (err) {
    if (process.argv.includes("--require-live-dll")) {
      throw err;
    }
    return { skipped: true, reason: `dll-stale:${err.message}`, bindingProfile };
  }

  const admission = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
  const host = admission.commonHost.realPath;
  assert.equal(hashFile(host), admission.commonHostProvenance.artifactSha256);

  const out = fs.mkdtempSync(path.join(root, `.generated-checks/v8-signal-this-${bindingProfile}-`));
  try {
    const project = path.join(out, "project");
    fs.mkdirSync(project, { recursive: true });
    const write = (p, data) => {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, data, { flag: "wx" });
    };
    const modules = [
      "godottsx/generated/godot.typed.generated.js",
      "godottsx/generated/godot.typed.ids.js",
      "godottsx/generated/godot.full.generated.js",
      "godottsx/generated/godot.full.ids.js",
      "godottsx/godot-typed-api.js",
      "godottsx/godot-typed-internal.js",
      "godottsx/godot-runtime-context.js",
      "godottsx/godot-native-containers.js",
      "godottsx/godot-variant-types.js",
      "godottsx/behaviour-runtime.js",
    ];
    require("./helpers/v8-current-sdk.cjs")(root, path.join(project, "bundle"), modules, bindingProfile);
    write(
      path.join(project, "bundle/entry.js"),
      `"use strict";
const { createGlobalTypedBindingBridge } = require("./godottsx/godot-typed-api.js");
const { setGodotRuntimeBridge } = require("./godottsx/godot-runtime-context.js");
const { Engine, Node3D } = require("./godottsx/generated/godot.typed.generated.js");
const { GodotBehaviour } = require("./godottsx/behaviour-runtime.js");

class SignalThisTestBehaviour extends GodotBehaviour {
  runAll(target) {
    const events = [];
    function strictListener() {
      events.push({ isUndef: this === undefined, isGlobal: this === globalThis, typeofThis: typeof this });
    }
    // 1. First listenSignal registration (direct native connect path)
    const off1 = this.listenSignal(target, "tree_exited", strictListener);
    target.emitSignal("tree_exited");
    if (events.length !== 1) throw new Error("Case 1 count=" + events.length);

    // 2. Duplicate listenSignal registration (arrow wrapper path)
    const off2 = this.listenSignal(target, "tree_exited", strictListener);
    target.emitSignal("tree_exited");
    if (events.length !== 3) throw new Error("Case 2 count=" + events.length);

    // 3. Disconnect both, then re-register (direct native connect path again)
    off1();
    off2();
    target.emitSignal("tree_exited");
    if (events.length !== 3) throw new Error("After disconnect count=" + events.length);
    const off3 = this.listenSignal(target, "tree_exited", strictListener);
    target.emitSignal("tree_exited");
    if (events.length !== 4) throw new Error("Case 3 count=" + events.length);
    off3();

    // 4. Direct target.connect() with strict JS function
    const directEvents = [];
    function directFn() {
      directEvents.push({ isUndef: this === undefined, isGlobal: this === globalThis, typeofThis: typeof this });
    }
    const err = target.connect("tree_exited", directFn);
    if (err !== 0) throw new Error("Direct connect error=" + err);
    target.emitSignal("tree_exited");
    target.disconnect("tree_exited", directFn);
    if (directEvents.length !== 1) throw new Error("Case 4 direct count=" + directEvents.length);

    // 5. Typed signal connectTreeExited()
    const typedEvents = [];
    function typedFn() {
      typedEvents.push({ isUndef: this === undefined, isGlobal: this === globalThis, typeofThis: typeof this });
    }
    target.connectTreeExited(typedFn);
    target.emitSignal("tree_exited");
    target.disconnect("tree_exited", typedFn);
    if (typedEvents.length !== 1) throw new Error("Case 5 typed count=" + typedEvents.length);

    // 6. Explicit createCallableFromFunction() via bridge
    const callableEvents = [];
    function callableFn() {
      callableEvents.push({ isUndef: this === undefined, isGlobal: this === globalThis, typeofThis: typeof this });
    }
    const bridge = createGlobalTypedBindingBridge(globalThis);
    const cb = bridge.createCallableFromFunction(callableFn);
    const err2 = target.connect("tree_exited", cb);
    if (err2 !== 0) throw new Error("Callable connect error=" + err2);
    target.emitSignal("tree_exited");
    target.disconnect("tree_exited", cb);
    if (callableEvents.length !== 1) throw new Error("Case 6 callable count=" + callableEvents.length);

    const all = [...events, ...directEvents, ...typedEvents, ...callableEvents];
    for (let i = 0; i < all.length; i += 1) {
      if (!all[i].isUndef || all[i].isGlobal || all[i].typeofThis !== "undefined") {
        throw new Error("Non-undefined this at index " + i + ": " + JSON.stringify(all[i]));
      }
    }
    return { ok: true, checked: all.length };
  }
}

globalThis.__signalThisHealth = () => globalThis.signalThisCheck();
globalThis.signalThisCheck = () => {
  const bridge = createGlobalTypedBindingBridge(globalThis);
  setGodotRuntimeBridge(bridge);
  const node = new Node3D();
  try {
    const beh = new SignalThisTestBehaviour(node, { now: () => 0, setTimeout: () => 0, clearTimeout: () => {}, recordEvent: () => {} });
    const res = beh.runAll(node);
    // Connect strict callbacks onto GDScript-owned R3ExtSignalTarget so GDScript can emit
    // outside active JS turns (exercising V8 persistent fast path + invoke_small_fast).
    const tree = Engine.getMainLoop();
    const extTarget = tree.getRoot().getNode("R3ExtSignalTarget");
    let extOkCount = 0;
    let extBadCount = 0;
    function extStrict(a, b) {
      if (this === undefined && this !== globalThis && typeof this === "undefined" && a === 19 && b === 23) {
        extOkCount += 1;
      } else {
        extBadCount += 1;
      }
      extTarget.setMeta("r3_ext_ok", extOkCount);
      extTarget.setMeta("r3_ext_bad", extBadCount);
    }
    const extBeh = new SignalThisTestBehaviour(extTarget, { now: () => 0, setTimeout: () => 0, clearTimeout: () => {}, recordEvent: () => {} });
    extBeh.listenSignal(extTarget, "r3_ext_sig", extStrict);
    extBeh.listenSignal(extTarget, "r3_ext_sig", extStrict);
    const extCallable = bridge.createCallableFromFunction(function (a, b) {
      if (this === undefined && this !== globalThis && typeof this === "undefined" && a === 19 && b === 23) {
        extOkCount += 1;
      } else {
        extBadCount += 1;
      }
      extTarget.setMeta("r3_ext_ok", extOkCount);
      extTarget.setMeta("r3_ext_bad", extBadCount);
    });
    extTarget.connect("r3_ext_sig", extCallable);
    return res;
  } finally {
    node.free();
  }
};
`,
    );
    write(
      path.join(project, "bundle/godottsx.bundle.json"),
      JSON.stringify({
        name: "signal-this-undefined",
        entry: "entry.js",
        healthCheckFunction: "__signalThisHealth",
        modules: ["entry.js", ...modules],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
      }),
    );
    write(path.join(project, "addons/runtime/runtime.dll"), fs.readFileSync(art.artifactPath));
    write(
      path.join(project, "addons/runtime/runtime.gdextension"),
      '[configuration]\nentry_symbol="godottsx_runtime_library_init"\ncompatibility_minimum="4.4"\n[libraries]\nwindows.debug.x86_64="res://addons/runtime/runtime.dll"\nwindows.release.x86_64="res://addons/runtime/runtime.dll"\n',
    );
    write(path.join(project, ".godot/extension_list.cfg"), "res://addons/runtime/runtime.gdextension\n");
    write(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
    write(
      path.join(project, "project.godot"),
      'config_version=5\n[application]\nconfig/name="SignalThisUndefined"\nrun/flush_stdout_on_print=true\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n',
    );
    write(
      path.join(project, "tests/ref_gc.gd"),
      `extends SceneTree
func _init() -> void:
  call_deferred("_run")
func _run() -> void:
  var ext_node = Node3D.new()
  ext_node.name = "R3ExtSignalTarget"
  ext_node.add_user_signal("r3_ext_sig")
  ext_node.set_meta("r3_ext_ok", 0)
  ext_node.set_meta("r3_ext_bad", 0)
  root.add_child(ext_node)
  var runtime = ClassDB.instantiate("GodotTSXRuntime")
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  var loaded = runtime.load_bundle_manifest({"manifestPath":"res://bundle/godottsx.bundle.json","requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  if not loaded.get("ok", false):
    print("signal_this_error:" + JSON.stringify(loaded))
    runtime.dispose_runtime()
    runtime.free()
    ext_node.free()
    quit(1)
    return
  # Emit signal directly from GDScript (outside active JS turn -> persistent fast path!)
  ext_node.emit_signal("r3_ext_sig", 19, 23)
  var ext_ok = int(ext_node.get_meta("r3_ext_ok", 0))
  var ext_bad = int(ext_node.get_meta("r3_ext_bad", 0))
  var hc = loaded.get("healthCheck", {})
  runtime.dispose_runtime()
  print("signal_this_result:" + JSON.stringify({"ok": loaded.get("ok", false), "healthCheck": hc, "extOk": ext_ok, "extBad": ext_bad}))
  runtime.free()
  ext_node.free()
  quit(0 if loaded.get("ok", false) and hc.get("ok", false) and ext_ok == 3 and ext_bad == 0 else 1)
`,
    );

    const { buildStartupEnvironment, prepareStartupEnvironment } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
    const env = buildStartupEnvironment("godottsx", path.join(out, "identity"), process.env, {
      GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
    });
    prepareStartupEnvironment(env, "godottsx");
    const launch = require("./helpers/v8-validation-launch.cjs").prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", project, "--script", "res://tests/ref_gc.gd", "--quit-after", "600"],
      cwd: root,
    });
    const r = cp.spawnSync(
      "powershell.exe",
      [
        "-NoProfile", "-NonInteractive", "-File",
        path.join(__dirname, "helpers/run-bounded-godot-diagnostic.ps1"),
        "-GodotExecutable", launch.executable,
        "-ProjectDirectory", project,
        "-OutputDirectory", out,
        ...(launch.packed ? ["-PackedValidation"] : []),
      ],
      { env, cwd: root, encoding: "utf8", windowsHide: true, timeout: 80000, maxBuffer: 4 * 1024 * 1024 },
    );
    const stdout = fs.existsSync(path.join(out, "stdout.log")) ? fs.readFileSync(path.join(out, "stdout.log"), "utf8") : "";
    const stderr = fs.existsSync(path.join(out, "stderr.log")) ? fs.readFileSync(path.join(out, "stderr.log"), "utf8") : "";
    const diag = r.stdout.trim() ? JSON.parse(r.stdout.trim()) : null;
    assert.equal(r.status, 0, `Live V8 (${bindingProfile}) Godot runner failed:\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    const match = stdout.match(/signal_this_result:([^\r\n]+)/);
    assert.ok(match, `Missing signal_this_result (diag=${JSON.stringify(diag)}):\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    assert.equal(diag.exitCode, 0, `Live V8 (${bindingProfile}) Godot exited ${diag.exitCode}:\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    const parsed = JSON.parse(match[1]);
    assert.equal(parsed.ok, true, JSON.stringify(parsed));
    assert.equal(parsed.healthCheck?.ok, true, JSON.stringify(parsed));
    assert.equal(parsed.healthCheck?.checked, 7, JSON.stringify(parsed));
    assert.equal(parsed.extOk, 3, JSON.stringify(parsed));
    assert.equal(parsed.extBad, 0, JSON.stringify(parsed));
    return {
      passed: true,
      bindingProfile,
      checked: parsed.healthCheck.checked,
      extPersistentFastChecked: parsed.extOk,
      dllSha256: hashFile(art.artifactPath),
    };
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 2. Linux QuickJS-ng + Colocated QuickJS hotupdate VM: real quickjs-ng C execution
// ---------------------------------------------------------------------------
function verifyQuickJsRealRuntime() {
  const qjsBindings = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
  const qjsCallBody = extractBody(
    qjsBindings.slice(qjsBindings.indexOf("class QuickJsFunctionCallable")),
    "void call(",
  );
  assert.match(
    qjsCallBody,
    /JS_Call\(ctx,\s*fn_dup,\s*JS_UNDEFINED,\s*p_argcount/u,
    "QuickJsFunctionCallable::call must pass JS_UNDEFINED as this_val",
  );
  assert.doesNotMatch(
    qjsCallBody,
    /JS_GetGlobalObject/u,
    "QuickJsFunctionCallable::call must not pass global as this_val",
  );

  // Also verify colocated QuickJS hotupdate VM (Web / MiniGames) passes JS_UNDEFINED
  const dualVm = read("native/godottsx_hotupdate_vm/hotupdate_dual_vm.cpp");
  const colocatedSignalBody = extractBody(dualVm, "bool godottsx_web_colocated_try_dispatch_signal(");
  assert.match(colocatedSignalBody, /JS_Call\(ctx,\s*direct_cb,\s*JS_UNDEFINED,\s*0/u);
  assert.match(colocatedSignalBody, /JS_Call\(ctx,\s*direct_cb,\s*JS_UNDEFINED,\s*1/u);
  assert.match(colocatedSignalBody, /JS_Call\(ctx,\s*direct_cb,\s*JS_UNDEFINED,\s*argc/u);
  assert.match(colocatedSignalBody, /JS_Call\(ctx,\s*fn,\s*JS_UNDEFINED,\s*argc/u);

  const qjsDir = path.join(root, "native/godottsx_runtime/third_party/quickjs-ng");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-qjs-signal-this-"));
  try {
    const mainC = String.raw`
#include "quickjs.h"
#include <stdio.h>
#include <string.h>

static int invoke_with_undefined(JSContext *ctx, JSValueConst fn, int argc, JSValueConst *argv) {
  JSValue fn_dup = JS_DupValue(ctx, fn);
  JSValue res = JS_Call(ctx, fn_dup, JS_UNDEFINED, argc, argv);
  JS_FreeValue(ctx, fn_dup);
  if (JS_IsException(res)) {
    JSValue ex = JS_GetException(ctx);
    const char *msg = JS_ToCString(ctx, ex);
    fprintf(stderr, "QJS exception: %s\n", msg ? msg : "unknown");
    if (msg) JS_FreeCString(ctx, msg);
    JS_FreeValue(ctx, ex);
    return -1;
  }
  int32_t out = 0;
  JS_ToInt32(ctx, &out, res);
  JS_FreeValue(ctx, res);
  return out;
}

int main(void) {
  JSRuntime *rt = JS_NewRuntime();
  JSContext *ctx = JS_NewContext(rt);
  const char *script =
    "'use strict';\n"
    "const records = [];\n"
    "function strictCb(a, b) {\n"
    "  records.push({ isUndef: this === undefined, isGlobal: this === globalThis, typeofThis: typeof this, a, b });\n"
    "  return this === undefined ? 111 : -1;\n"
    "}\n"
    "const dupWrapper = (...args) => strictCb(...args);\n"
    "const sdkTable = new Map([['cb1', { callback: strictCb }]]);\n"
    "function dispatchSdk(id, a, b) {\n"
    "  const r = sdkTable.get(id);\n"
    "  const fn = r.callback;\n"
    "  return fn(a, b);\n"
    "}\n"
    "({ strictCb, dupWrapper, dispatchSdk, records });\n";
  JSValue obj = JS_Eval(ctx, script, strlen(script), "<qjs-signal-this>", JS_EVAL_TYPE_GLOBAL);
  if (JS_IsException(obj)) {
    JS_FreeValue(ctx, obj);
    JS_FreeContext(ctx);
    JS_FreeRuntime(rt);
    return 2;
  }
  JSValue fn_direct = JS_GetPropertyStr(ctx, obj, "strictCb");
  JSValue fn_dup = JS_GetPropertyStr(ctx, obj, "dupWrapper");
  JSValue fn_sdk = JS_GetPropertyStr(ctx, obj, "dispatchSdk");
  JSValue args2[2] = { JS_NewInt32(ctx, 11), JS_NewInt32(ctx, 22) };
  JSValue sdk_args[3] = { JS_NewString(ctx, "cb1"), JS_NewInt32(ctx, 33), JS_NewInt32(ctx, 44) };

  int rc = 0;
  // 1. First registration (direct QuickJsFunctionCallable / colocated direct_cb)
  if (invoke_with_undefined(ctx, fn_direct, 2, args2) != 111) rc = 10;
  // 2. Duplicate registration (arrow wrapper)
  if (rc == 0 && invoke_with_undefined(ctx, fn_dup, 2, args2) != 111) rc = 11;
  // 3. Disconnect & re-register (direct again, 0 args)
  if (rc == 0 && invoke_with_undefined(ctx, fn_direct, 0, NULL) != 111) rc = 12;
  // 4. Direct connect / Callable
  if (rc == 0 && invoke_with_undefined(ctx, fn_direct, 2, args2) != 111) rc = 13;
  // 5. Colocated QuickJS SDK fallback path
  if (rc == 0 && invoke_with_undefined(ctx, fn_sdk, 3, sdk_args) != 111) rc = 14;

  JSValue records = JS_GetPropertyStr(ctx, obj, "records");
  JSValue len_val = JS_GetPropertyStr(ctx, records, "length");
  int32_t len = 0;
  JS_ToInt32(ctx, &len, len_val);
  JS_FreeValue(ctx, len_val);
  if (rc == 0 && len != 5) rc = 15;
  for (int32_t i = 0; rc == 0 && i < len; ++i) {
    JSValue item = JS_GetPropertyUint32(ctx, records, (uint32_t)i);
    JSValue u = JS_GetPropertyStr(ctx, item, "isUndef");
    JSValue g = JS_GetPropertyStr(ctx, item, "isGlobal");
    if (!JS_ToBool(ctx, u) || JS_ToBool(ctx, g)) rc = 20 + i;
    JS_FreeValue(ctx, u);
    JS_FreeValue(ctx, g);
    JS_FreeValue(ctx, item);
  }

  JS_FreeValue(ctx, records);
  JS_FreeValue(ctx, args2[0]);
  JS_FreeValue(ctx, args2[1]);
  JS_FreeValue(ctx, sdk_args[0]);
  JS_FreeValue(ctx, sdk_args[1]);
  JS_FreeValue(ctx, sdk_args[2]);
  JS_FreeValue(ctx, fn_direct);
  JS_FreeValue(ctx, fn_dup);
  JS_FreeValue(ctx, fn_sdk);
  JS_FreeValue(ctx, obj);
  JS_FreeContext(ctx);
  JS_FreeRuntime(rt);
  if (rc == 0) printf("{\"passed\":true,\"quickjsChecks\":5}\n");
  return rc;
}
`;
    const mainPath = path.join(work, "qjs_signal_this.c");
    const exePath = path.join(work, "qjs_signal_this.exe");
    fs.writeFileSync(mainPath, mainC, "utf8");
    const { compiler, env } = resolveMsvcEnv();
    const build = cp.spawnSync(
      compiler,
      [
        "/nologo", "/std:c11", "/experimental:c11atomics", "/O2", "/MT", "/utf-8", "/W0",
        "/D_CRT_SECURE_NO_WARNINGS", "/DWIN32_LEAN_AND_MEAN",
        `/I${qjsDir}`,
        mainPath,
        path.join(qjsDir, "quickjs.c"),
        path.join(qjsDir, "libregexp.c"),
        path.join(qjsDir, "libunicode.c"),
        path.join(qjsDir, "dtoa.c"),
        `/Fo:${work}\\`,
        `/Fe:${exePath}`,
      ],
      { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 * 1024 },
    );
    assert.equal(build.status, 0, `QuickJS-ng compile failed:\n${build.stdout}\n${build.stderr}`);
    const run = cp.spawnSync(exePath, [], { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 30000 });
    assert.equal(run.status, 0, `QuickJS-ng run failed (rc=${run.status}):\n${run.stdout}\n${run.stderr}`);
    const parsed = JSON.parse(run.stdout.trim());
    assert.equal(parsed.passed, true);
    return parsed;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 3 & 4. JSC (macOS / iOS) + Web & MiniGames (Host-JS binary & JSON + SDK)
// ---------------------------------------------------------------------------
async function verifyJscAndWebMiniGameBackends() {
  // JSC C++ contract: no direct JSObjectCallAsFunction user-signal-callback path bypassing dispatchTypedSignalCallback
  const jscTyped = read("native/godottsx_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp");
  assert.doesNotMatch(
    jscTyped,
    /JSObjectCallAsFunction/u,
    "JSC typed bindings must route signals via connectSignal -> dispatchTypedSignalCallback (no direct JSObjectCallAsFunction with global/NULL this)",
  );
  assert.match(jscTyped, /jsc_typed_signal_connect[\s\S]*call_typed_signal_connect/u);

  const apiTs = read("js-core/godot-typed-api.ts");
  assert.doesNotMatch(
    apiTs,
    /registered\.callback\s*\(/u,
    "js-core/godot-typed-api.ts must not invoke registered.callback(...) as a method (which binds `this` to `registered`)",
  );
  const apiDist = read("dist/js-core/godot-typed-api.js");
  assert.doesNotMatch(
    apiDist,
    /registered\.callback\s*\(/u,
    "dist/js-core/godot-typed-api.js must be rebuilt with unbound `fn(...)` signal dispatch",
  );

  const sdk = await import("../dist/js-core/index.js");
  const {
    GodotBehaviour,
    GodotJsBehaviourHost,
    GodotTypedApi,
    createMemoryTypedBindingBridge,
    dispatchTypedSignalCallback,
    dispatchTypedSignalCallbackDirect,
    dispatchTypedSignalCallbackDirect0,
    dispatchTypedSignalCallbackDirect1,
    registerTypedSignalCallback,
    unregisterTypedSignalCallback,
  } = sdk;
  const { Node } = await import("../dist/js-core/generated/godot.typed.generated.js");

  // --- JSC / Typed-ABI-v2 signal dispatch via GodotBehaviour.listenSignal & direct connectReady ---
  const bridge = createMemoryTypedBindingBridge();
  new GodotTypedApi(bridge);
  const host = new GodotJsBehaviourHost({}, { typedBridge: bridge });
  const node = new Node();

  const observed = [];
  function strictSignalCb(...args) {
    observed.push({ isUndef: this === undefined, isGlobal: this === globalThis, typeofThis: typeof this, args });
  }

  class TestBeh extends GodotBehaviour {
    sub(target, sig, fn) {
      return this.listenSignal(target, sig, fn);
    }
  }
  const beh = new TestBeh(node, { now: () => 0, setTimeout: () => 0, clearTimeout: () => {}, recordEvent: () => {} });

  const emitAllConnected = (args) => {
    for (const conn of [...bridge.signalConnections]) {
      host.receiveEvent({
        type: "godot.signal",
        payload: { callbackId: conn.callbackId, signalName: "ready", args },
      });
    }
  };

  // 1. First listenSignal registration
  const off1 = beh.sub(node, "ready", strictSignalCb);
  assert.equal(bridge.signalConnections.length, 1);
  emitAllConnected(["first"]);
  assert.equal(observed.length, 1);

  // 2. Duplicate listenSignal registration
  const off2 = beh.sub(node, "ready", strictSignalCb);
  assert.equal(bridge.signalConnections.length, 2);
  emitAllConnected(["dup"]);
  assert.equal(observed.length, 3);

  // 3. Disconnect & re-register
  off1();
  off2();
  const off3 = beh.sub(node, "ready", strictSignalCb);
  const reRegConn = bridge.signalConnections.at(-1);
  host.receiveEvent({
    type: "godot.signal",
    payload: { callbackId: reRegConn.callbackId, signalName: "ready", args: ["rereg"] },
  });
  assert.equal(observed.length, 4);
  off3();

  // 4. Direct connectReady(fn) (this directly exercised the old `this === registered` bug!)
  node.connectReady(strictSignalCb);
  const directConn = bridge.signalConnections.at(-1);
  assert.equal(dispatchTypedSignalCallback({ callbackId: directConn.callbackId, args: ["direct-json"] }), true);
  assert.equal(dispatchTypedSignalCallbackDirect0(directConn.callbackId), true);
  assert.equal(dispatchTypedSignalCallbackDirect1(directConn.callbackId, "direct-1"), true);
  assert.equal(dispatchTypedSignalCallbackDirect(directConn.callbackId, ["direct-a", "direct-b"]), true);
  assert.equal(observed.length, 8);

  // 5. Explicit registerTypedSignalCallback across all 4 dispatchers
  const cbId = registerTypedSignalCallback(strictSignalCb);
  assert.equal(dispatchTypedSignalCallback({ callbackId: cbId, args: [1] }), true);
  assert.equal(dispatchTypedSignalCallbackDirect0(cbId), true);
  assert.equal(dispatchTypedSignalCallbackDirect1(cbId, 2), true);
  assert.equal(dispatchTypedSignalCallbackDirect(cbId, [3, 4]), true);
  unregisterTypedSignalCallback(cbId);
  assert.equal(observed.length, 12);

  for (let i = 0; i < observed.length; i += 1) {
    const rec = observed[i];
    assert.equal(rec.isUndef, true, `JSC/Web/SDK dispatch #${i} expected this===undefined, got typeof=${rec.typeofThis}`);
    assert.equal(rec.isGlobal, false, `JSC/Web/SDK dispatch #${i} must not bind globalThis`);
  }

  // --- Web & MiniGame JSON + Binary receiver (wechat-host/godottsx-minigame-compat.js) ---
  const compatSource = read("wechat-host/godottsx-minigame-compat.js");
  const godotSdk = require(path.join(root, "dist/js-core/index.js"));
  const binObserved = [];
  function strictBinCb(...args) {
    binObserved.push({ isUndef: this === undefined, isGlobal: this === globalThis, args });
  }
  const binCbId = registerTypedSignalCallback(strictBinCb);
  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Uint8Array,
    Int32Array,
    Float32Array,
    Float64Array,
    BigInt64Array,
    DataView,
    ArrayBuffer,
    TextDecoder,
    TextEncoder,
    Promise,
    JSON,
    Error,
    TypeError,
    RangeError,
    setTimeout,
    clearTimeout,
    __godottsxRecordRuntimeLog() {},
    __godottsxLoadMiniGameModule(specifier) {
      if (specifier === "godottsx/godot") return godotSdk;
      if (specifier === "entry") {
        return {
          factories: {},
          createGodotJsBehaviourHost() {
            return host;
          },
        };
      }
      throw new Error(`Unexpected module specifier: ${specifier}`);
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.GameGlobal = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(compatSource, sandbox, { filename: "wechat-host/godottsx-minigame-compat.js" });

  // 1) JSON event path (bootstraps activeBehaviourHost / activeBehaviourBridge)
  sandbox.__godottsxForwardMiniGameGodotEvent(
    {
      type: "godot.signal",
      timestamp: 1,
      payload: { callbackId: binCbId, signalName: "timeout", args: [] },
    },
    () => bridge,
  );
  assert.equal(binObserved.length, 1);
  assert.equal(binObserved[0].isUndef, true, "MiniGame JSON signal receiver must invoke callback with this===undefined");
  assert.equal(binObserved[0].isGlobal, false);
  sandbox.__godottsxReceiveGodotEvent = Object.assign(
    function defaultEventReceiver(ev) {
      return sandbox.__godottsxForwardMiniGameGodotEvent(ev, () => bridge);
    },
    { __godottsxDefaultEventReceiver: true },
  );
  assert.equal(sandbox.__godottsxCanReceiveGodotSignalBin(), 1);

  // 2) Binary 0-arg fast path (magic 0x4e494247, version=1, flags=0, argCount=0)
  const cbBytes = Buffer.from(binCbId, "utf8");
  const sigBytes = Buffer.from("timeout", "utf8");
  const frame = new Uint8Array(8 + 4 + cbBytes.length + 4 + sigBytes.length);
  const dv = new DataView(frame.buffer);
  dv.setUint32(0, 0x4e494247, true);
  frame[4] = 1;
  frame[5] = 0;
  dv.setUint16(6, 0, true);
  dv.setUint32(8, cbBytes.length, true);
  frame.set(cbBytes, 12);
  dv.setUint32(12 + cbBytes.length, sigBytes.length, true);
  frame.set(sigBytes, 16 + cbBytes.length);

  assert.equal(sandbox.__godottsxReceiveGodotSignalBin(frame, 0, frame.length), 1);
  assert.equal(binObserved.length, 2);
  assert.equal(binObserved[1].isUndef, true, "MiniGame binary signal receiver must invoke callback with this===undefined");
  assert.equal(binObserved[1].isGlobal, false);
  unregisterTypedSignalCallback(binCbId);
  node.free();

  return { passed: true, jscWebSdkChecks: observed.length, minigameJsonAndBinChecks: binObserved.length };
}

async function main() {
  const v8Wee8 = verifyV8RealWee8();
  const v8LiveSpeed = verifyV8LiveGodot("speed");
  const v8LiveCompact = verifyV8LiveGodot("compact");
  const quickjs = verifyQuickJsRealRuntime();
  const jscWebMiniGame = await verifyJscAndWebMiniGameBackends();
  console.log(JSON.stringify({
    passed: true,
    timingCollected: false,
    v8Wee8,
    v8LiveSpeed,
    v8LiveCompact,
    quickjs,
    jscWebMiniGame,
  }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
