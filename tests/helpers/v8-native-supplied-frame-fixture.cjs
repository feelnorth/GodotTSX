"use strict";

// The real frame, real argument/descriptor types, real local-array header and
// compiler are used. No V8/Host invocation is replaced with a mock. The fixture
// exercises initialization only; live callback semantics remain in safety tests.
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const assert = require("node:assert/strict");

module.exports = function runSuppliedFrameFixture({root, work, env, compiler}) {
  const bindings = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8");
  const declaration = name => {
    const start = bindings.indexOf(name), end = bindings.indexOf("\n};", start);
    assert.ok(start >= 0 && end > start, name);
    return bindings.slice(start, end + 3);
  };
  // The production frame is templated so callable-bearing signatures can use
  // their RAII slot type. Capture the template declaration together with the
  // body. Keeping the fixture's source slice faithful lets the compiler test
  // the real default constructor instead of compiling an invalid partial.
  const frameBodyStart = bindings.indexOf("struct V8NativeSuppliedFrame {");
  const frameTemplate = "template <typename Argument = V8NativeSuppliedArgument>";
  const frameStart = bindings.lastIndexOf(frameTemplate, frameBodyStart);
  assert.ok(frameBodyStart >= 0 && frameStart >= 0, "V8NativeSuppliedFrame template");
  const frameEnd = bindings.indexOf("\n};", frameStart);
  assert.ok(frameEnd > frameStart, "V8NativeSuppliedFrame body");
  const frameSource = bindings.slice(frameStart, frameEnd + 3);
  const declarations = [declaration("enum class V8TypedObjectArgumentKind {"),
    declaration("struct V8NativeCallArgumentDescriptor {"), declaration("struct V8NativeSuppliedArgument {")].join("\n");
  const program = frame => `
#include "native/godottsx_runtime/core/godottsx_call_local_array.h"
#include "native/godottsx_runtime/core/godottsx_native_value.h"
#include "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"
#include <optional>
#include <cassert>
#include <cstdio>
#include <stdexcept>
namespace godot {
${declarations}
V8TypedObjectArgumentKind classify_v8_typed_object_argument(v8::Isolate *, v8::Local<v8::Object>, V8TypedReceiverTokenSnapshot &);
${frame}
}
using Frame = godot::V8NativeSuppliedFrame<>;
// Kept externally visible so the compiler must implement emplace on caller-owned
// storage; zero-initialization cannot be optimized away by a local dead object.
extern "C" __declspec(noinline) void godottsx_frame_emplace(std::optional<Frame> &value) { value.emplace(); }
struct LifetimeEvent {
  static inline int attempts = 0, live = 0, destroyed = 0, fail_at = -1;
  static inline int destruction_order[16]{};
  int id;
  LifetimeEvent() : id(attempts++) { if (id == fail_at) throw std::runtime_error("fixture construction failure"); ++live; }
  ~LifetimeEvent() { assert(live > 0); --live; destruction_order[destroyed++] = id; }
  static void reset(int fail = -1) { attempts = live = destroyed = 0; fail_at = fail; }
};
int main() {
  for (int count : {0, 1, 16}) {
    std::optional<Frame> frame;
    assert(!frame);
    godottsx_frame_emplace(frame);
    assert(frame && frame->refresh_count == 0 && !frame->reentered);
    assert(frame->arguments.size() == 0 && frame->arguments.data() == nullptr);
    assert(frame->validated_objects.size() == 0 && frame->validated_objects.data() == nullptr);
    assert(frame->refresh_tokens.size() == 0 && frame->refresh_tokens.data() == nullptr);
    assert(!frame->arguments.initialize(-1));
    assert(!frame->arguments.initialize(17));
    assert(frame->arguments.initialize(count));
    assert(frame->validated_objects.initialize(count));
    assert(frame->refresh_tokens.initialize(count));
    assert(!frame->arguments.initialize(count));
    assert(!frame->validated_objects.initialize(count));
    assert(!frame->refresh_tokens.initialize(count));
    for (int i = 0; i < count; ++i) {
      const auto &arg = frame->arguments[i];
      assert(!arg.compatibility && !arg.direct && !arg.has_object_token && !arg.reentered);
      assert(arg.object_kind == godot::V8TypedObjectArgumentKind::NON_TYPED_OBJECT);
      assert(arg.object_token.arena == nullptr && arg.object_token.candidate == nullptr);
      assert(arg.object_token.generation == 0 && arg.object_token.runtime_epoch == 0);
      assert(arg.descriptor.native_variant_record == nullptr && arg.descriptor.flags == godot::GODOTTSX_TYPED_ARG_INPUT);
      const auto &object = frame->validated_objects[i];
      assert(object.native_ptr == nullptr && object.engine_object_ptr == nullptr && object.native_ptr_slot == nullptr);
      assert(object.class_id == 0 && !object.resolved);
      const auto &token = frame->refresh_tokens[i];
      assert(token.arena == nullptr && token.candidate == nullptr && token.generation == 0 && token.runtime_epoch == 0);
    }
    // Re-emplace a used frame exercises reset/destruction and fresh metadata.
    frame->refresh_count = count; frame->reentered = true;
    godottsx_frame_emplace(frame);
    assert(frame->refresh_count == 0 && !frame->reentered);
    assert(frame->arguments.data() == nullptr && frame->arguments.size() == 0);
    assert(frame->validated_objects.data() == nullptr && frame->refresh_tokens.data() == nullptr);
    frame.reset(); assert(!frame);

    LifetimeEvent::reset();
    {
      godot::GodotTSXCallLocalArray<LifetimeEvent, 16> items;
      assert(LifetimeEvent::attempts == 0);
      assert(items.initialize(count));
      assert(items.size() == count && LifetimeEvent::live == count && LifetimeEvent::attempts == count);
      assert(items.span().size() == size_t(count));
      for (int i = 0; i < count; ++i) assert(&items.span()[i] == &items[i] && items[i].id == i);
    }
    assert(LifetimeEvent::live == 0 && LifetimeEvent::destroyed == count);
    for (int i = 0; i < count; ++i) assert(LifetimeEvent::destruction_order[i] == count - i - 1);
  }
  LifetimeEvent::reset(2);
  {
    godot::GodotTSXCallLocalArray<LifetimeEvent, 16> items;
    bool caught = false;
    try { items.initialize(16); } catch (const std::runtime_error &) { caught = true; }
    assert(caught && items.size() == 0 && items.data() == nullptr);
    assert(LifetimeEvent::attempts == 3 && LifetimeEvent::live == 0 && LifetimeEvent::destroyed == 2);
    assert(LifetimeEvent::destruction_order[0] == 1 && LifetimeEvent::destruction_order[1] == 0);
  }
  assert(LifetimeEvent::destroyed == 2);
  std::printf("supplied frame: real size=%zu; defaults, 0/1/16 counts, reset, reverse destruction, exception rollback passed\\n", sizeof(Frame));
}
`;
  const flags = ["/nologo", "/std:c++20", "/Zc:__cplusplus", "/EHsc", "/utf-8", "/O2", "/MT", "/bigobj",
    "/DGODOTTSX_NATIVE_CALL_SPEED=1", "/DGODOTTSX_ENABLE_TEST_PROBES=0", "/DGODOTTSX_WITH_V8", "/DNOMINMAX",
    "/I" + root, "/I" + path.join(root, ".tools/godot-cpp/include"),
    "/I" + path.join(root, ".tools/godot-cpp/gen/include"), "/I" + path.join(root, ".tools/godot-cpp/gdextension"),
    "/I" + path.join(root, ".third_party_cache/puerts-backend-v8/v8_13.6.233.17/Inc")];
  function compile(frame, label, execute) {
    const unit = path.join(work, label + ".cpp"), asm = path.join(work, label + ".asm");
    const obj = path.join(work, label + ".obj"), exe = path.join(work, label + ".exe");
    fs.writeFileSync(unit, program(frame));
    const command = [...flags, "/c", "/FAs", "/Fa" + asm, "/Fo" + obj, unit];
    const built = cp.spawnSync(compiler, command, {cwd: work, env, encoding: "utf8", windowsHide: true});
    fs.writeFileSync(path.join(work, label + "-compile.json"), JSON.stringify({command, status: built.status, stdout: built.stdout, stderr: built.stderr}, null, 2));
    assert.equal(built.status, 0, built.stdout + built.stderr);
    const text = fs.readFileSync(asm, "utf8");
    const start = text.indexOf("godottsx_frame_emplace PROC"), end = text.indexOf("godottsx_frame_emplace ENDP", start);
    assert.ok(start >= 0 && end > start, "Missing actual frame-emplace assembly");
    const body = text.slice(start, end);
    const bulkClear = /\bcall\s+memset\b|\brep\s+stos/i.test(body);
    fs.writeFileSync(path.join(work, label + "-emplace.asm"), body);
    if (execute) {
      const linked = cp.spawnSync(compiler, ["/nologo", "/MT", obj, "/Fe:" + exe,
        path.join(root, ".tools/godot-cpp/bin/libgodot-cpp.windows.template_release.x86_64.lib")],
      {cwd: work, env, encoding: "utf8", windowsHide: true});
      fs.writeFileSync(path.join(work, label + "-link.json"), JSON.stringify({status: linked.status, stdout: linked.stdout, stderr: linked.stderr}, null, 2));
      assert.equal(linked.status, 0, linked.stdout + linked.stderr);
      const result = cp.spawnSync(exe, [], {cwd: work, encoding: "utf8", windowsHide: true});
      fs.writeFileSync(path.join(work, label + "-run.json"), JSON.stringify(result, null, 2));
      assert.equal(result.status, 0, result.stdout + result.stderr);
      process.stdout.write(result.stdout);
    }
    return bulkClear;
  }
  // RED catches the original bulk write in compiled real frame code, not a
  // textual constructor spelling. No indeterminate/padding bytes are read.
  const hasBulkClear = compile(frameSource, "supplied-frame-current", true);
  assert.equal(hasBulkClear, false, "supplied frame emplace still bulk-clears unused raw capacity");
  const ctor = /  V8NativeSuppliedFrame\(\)(?: noexcept)?\s*\{\s*\}/;
  assert.match(frameSource, ctor, "Expected bounded explicit-constructor repair for mutation fixtures");
  assert.equal(compile(frameSource.replace(ctor, ""), "supplied-frame-implicit-mutation", false), true,
    "Removing the constructor must restore the observed bulk clear");
  assert.equal(compile(frameSource.replace(ctor, "  V8NativeSuppliedFrame() = default;"), "supplied-frame-defaulted-mutation", false), true,
    "Defaulting on first declaration must restore the observed bulk clear");
  console.log("Supplied frame: compiled bulk-clear regression and 2 constructor mutations passed (no timing).");
};
