"use strict";
// Two production speed fragments, with controlled record/arena substitutes.
// This checks local admission, mask clearing and pin outcomes, not live V8/GC,
// native lifetime under arbitrary concurrent memdelete, or component timing.
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const assert = require("node:assert/strict"), crypto = require("node:crypto");

module.exports = function runRequiredObjectPinAttemptFixture() {
  const root = path.resolve(__dirname, "../..");
  const read = name => fs.readFileSync(path.join(root, name), "utf8");
  const sha = value => crypto.createHash("sha256").update(value).digest("hex");
  const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
  const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
  const take = (text, pattern) => { const match = text.match(pattern); assert.ok(match, String(pattern)); return match[0]; };
  const method = take(bindings, /^V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method\([^]*?^\}/mu);
  const firstBegin = method.indexOf("#if GODOTTSX_NATIVE_CALL_SPEED", method.indexOf("bool receiver_turn_pinned = false;"));
  const firstEnd = method.indexOf("#endif", firstBegin);
  const tailBegin = method.lastIndexOf("#if GODOTTSX_NATIVE_CALL_SPEED",
      method.indexOf("  ScopedV8FusedPostCallContext fused_scope("));
  const tailEnd = method.indexOf("  ScopedV8FusedPostCallContext fused_scope(", tailBegin);
  assert.ok(firstBegin >= 0 && firstEnd > firstBegin && tailBegin > firstEnd && tailEnd > tailBegin);
  const completeFirst = method.slice(firstBegin + "#if GODOTTSX_NATIVE_CALL_SPEED".length, firstEnd).replace(/\r/g, "");
  // 18.41 routes the one-Object shape through canonical pair admission. This
  // historical fixture continues exercising the UNCHANGED multi-Object block
  // (including its original one-slot controlled cases); the new route has its
  // own frozen-production differential fixture, not a reconstructed oracle.
  let first = completeFirst;
  if (completeFirst.includes("bool single_object_admitted = false;")) {
    const legacy = completeFirst.indexOf("  // The ordinary generated callback is the hot path");
    const partial = completeFirst.indexOf("  // Partial pin admission");
    assert.ok(legacy > 0 && partial > legacy);
    first = completeFirst.slice(0, completeFirst.indexOf("  bool single_object_admitted = false;")) +
      completeFirst.slice(legacy, partial).replace(/  \}\n$/u, "") + completeFirst.slice(partial);
    // Same legacy carrier, now conditionally constructed for the unselected
    // native-transfer shape. Normalize only these three member accesses.
    assert.equal((first.match(/direct_validated->/gu) || []).length, 3);
    first = first.replace(/\bdirect_validated->(?=registry\b|receiver\b|arguments\b)/gu, "direct_validated.");
    const oracle = take(read("tests/fixtures/v8-call-admission-baseline.cpp"), /^V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method\([^]*?^\}/mu);
    const begin = oracle.indexOf("#if GODOTTSX_NATIVE_CALL_SPEED");
    assert.equal(first.replace(/\r/g, "").replace(/\bargument_count\b/g, "args.Length()"), oracle.slice(begin + "#if GODOTTSX_NATIVE_CALL_SPEED".length, oracle.indexOf("#endif", begin)).replace(/\r/g, ""),
      "retained legacy phase must stay verbatim before historical mask differential");
  }
  const tail = method.slice(tailBegin + "#if GODOTTSX_NATIVE_CALL_SPEED".length, tailEnd);
  assert.match(first, /uint32_t argument_pin_attempt_mask = 0;/u);
  assert.match(first, /if \(!receiver_turn_pinned\) argument_pin_attempt_mask = 0;/u);
  assert.match(tail, /argument_pin_attempt_mask & \(uint32_t\(1\) << index\)/u);
  assert.doesNotMatch(first + tail, /direct_required_object_thunk|refresh_v8_typed_node|ScopedV8FusedPostCallContext/u);
  // Reconstruct only the immediately preceding local control flow: the same
  // first admissions and the unconditionally attempted same-arena old tail.
  const oldFirst = first.replace(/\s*static_assert\(GODOTTSX_TYPED_MAX_ARGS <= 32\);/u, "")
    .replace(/\s*uint32_t argument_pin_attempt_mask = 0;/u, "")
    .replace(/\s*argument_pin_attempt_mask \|= uint32_t\(1\) << index;/u, "")
    .replace(/\s*if \(!receiver_turn_pinned\) argument_pin_attempt_mask = 0;/u, "");
  const oldTail = tail.replace(/ &&\s*\(argument_pin_attempt_mask & \(uint32_t\(1\) << index\)\) == 0/u, "");
  assert.notEqual(oldFirst, first); assert.notEqual(oldTail, tail);
  assert.doesNotMatch(oldFirst + oldTail, /argument_pin_attempt_mask/u);
  const capacity = take(read("native/godottsx_runtime/core/godottsx_typed_call_frame.h"), /^static constexpr int GODOTTSX_TYPED_MAX_ARGS = \d+;/mu);
  const kind = take(registryHeader, /^enum class GodotTSXTypedMethodCallKind[^]*?^\};/mu);
  const object = take(registryHeader, /^struct GodotTSXValidatedObject \{[^]*?^\};/mu);
  const carrier = take(registryHeader, /^struct GodotTSXValidatedObjectCall \{[^]*?^\};/mu);
  const receiver = take(arenaHeader, /^struct ValidatedV8TypedReceiver \{[^]*?^\};/mu);
  const token = take(arenaHeader, /^struct V8TypedReceiverTokenSnapshot \{[^]*?^\};/mu);
  const role = take(arenaHeader, /^enum class V8TypedResolveRole[^]*?^\};/mu);
  const make = take(bindings, /^GodotTSXValidatedObject make_validated_v8_object\([^]*?^\}/mu);
  const resolver = take(bindings, /^bool resolve_v8_direct_object_tokens\([^]*?^\}/mu);
  const flow = (name, firstPart, tailPart, candidate) => String.raw`
Outcome ${name}(World &world) {
  Args args{world.argument_count};
  const int argument_count = args.Length();
  const auto &receiver_token = world.receiver_token;
  auto *direct_argument_tokens = world.argument_tokens.data();
  struct { uint32_t class_id; } dispatch_snapshot{world.expected_class};
  ValidatedV8TypedReceiver direct_receiver;
  GodotTSXValidatedObjectCall direct_validated;
  bool receiver_turn_pinned = false;
  Outcome output;
  world.arena.phase = 1;
${firstPart}
  ${candidate ? "output.attempt_mask = argument_pin_attempt_mask;" : "output.attempt_mask = 0;"}
  // Controlled publication after the extracted first fragment. This does not
  // free memory or assert support for native Object races.
  world.publish_controlled_invalidation();
  if (!receiver_turn_pinned) {
    output.used_full_fallback = true;
    if (!resolve_v8_direct_object_tokens(receiver_token, direct_argument_tokens,
            args.Length(), direct_receiver, direct_validated)) {
      output.error = Error::DISPOSED; return output;
    }
  }
  if (dispatch_snapshot.class_id != direct_receiver.class_id) {
    output.error = Error::METHOD; return output;
  }
  world.arena.phase = 2;
  output.tail_entered = true;
${tailPart}
  // Only the existing resolved/class/raw-value pre-call shape is observed.
  // No thunk, Host, ptrcall, V8 callback, native allocator or GC runs here.
  output.native_admitted = direct_validated.registry != nullptr &&
      direct_validated.receiver.resolved && direct_validated.receiver.engine_object_ptr != nullptr;
  for (int index = 0; index < args.Length(); ++index) {
    const auto &argument = direct_validated.arguments[index];
    output.native_admitted &= argument.resolved && argument.class_id == 10 && argument.engine_object_ptr != nullptr;
  }
  output.validated = direct_validated;
  output.receiver_alive_observation = world.arena.token_valid(receiver_token);
  return output;
}
`;
  const program = String.raw`
#include "native/godottsx_runtime/core/godottsx_engine_object_host_abi.h"
#include <array>
#include <cassert>
#include <bit>
#include <cstdint>
#include <cstdio>
#include <vector>
namespace godot {
class Object; class GodotTSXTypedBindingRegistry; class V8TypedObjectArena;
class V8TypedCallbackAddressProof {};
struct V8TypedObjectRecord;
${capacity}
${kind}
${object}
${carrier}
${receiver}
${token}
${role}
struct V8TypedObjectRecord {
  int id = -1; V8TypedObjectArena *owner = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  Object *native_ptr = nullptr;
  bool active = true, native_destroyed = false, pinned = false;
  uint32_t epoch = 3, generation = 7, class_id = 10;
};
struct Event { int phase, id; V8TypedResolveRole role; bool result;
  bool operator==(const Event &) const = default; };
class V8TypedObjectArena {
 public:
  int pin_count = 0, phase = 0, pin_calls = 0;
  std::array<int,128> per_record{};
  std::array<bool,128> reject_argument_once{};
  std::vector<Event> events;
  bool token_valid(const V8TypedReceiverTokenSnapshot &token) const {
    return token.arena == this && token.candidate && token.candidate->owner == this &&
      token.candidate->active && !token.candidate->native_destroyed &&
      token.runtime_epoch == token.candidate->epoch && token.generation == token.candidate->generation;
  }
  bool resolve_record_pointer(V8TypedObjectRecord *record, uint32_t epoch,
      uint32_t generation, ValidatedV8TypedReceiver &out, V8TypedResolveRole role, ...) {
    if (record && role == V8TypedResolveRole::OBJECT_ARGUMENT && reject_argument_once[record->id]) {
      reject_argument_once[record->id] = false; return false;
    }
    return decode({this, record, epoch, generation}, out);
  }
  bool decode(const V8TypedReceiverTokenSnapshot &token, ValidatedV8TypedReceiver &out) const {
    out = {}; if (!token_valid(token)) return false;
    auto *record = token.candidate; out.record = record; out.native_ptr = record->native_ptr;
    out.engine_object_ptr = reinterpret_cast<void *>(uintptr_t(0x6000 + record->id * 16));
    out.native_ptr_slot = &record->native_ptr; out.registry = record->registry; out.class_id = record->class_id;
    return true;
  }
  bool resolve_pinned_record_after_callback_validation(const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *record, ValidatedV8TypedReceiver &out, V8TypedResolveRole role, ...) {
    (void)role; return record && record == token.candidate && record->pinned && decode(token, out);
  }
  bool resolve_pinned_receiver_after_callback_validation(const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *record, ValidatedV8TypedReceiver &out, ...) {
    return resolve_pinned_record_after_callback_validation(token, record, out, V8TypedResolveRole::RECEIVER);
  }
  bool pin_record_for_js_turn(const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *record, V8TypedResolveRole role, ...) {
    ++pin_calls; if (record) ++per_record[record->id];
    bool result = record && record == token.candidate && token_valid(token);
    if (result && !record->pinned) {
      result = pin_count < 64;
      if (result) { record->pinned = true; ++pin_count; }
    }
    events.push_back({phase, record ? record->id : -1, role, result}); return result;
  }
  bool resolve_record_pointer_pair(V8TypedObjectRecord *a, uint32_t ae, uint32_t ag,
      V8TypedResolveRole ar, ValidatedV8TypedReceiver &ao, V8TypedObjectRecord *b,
      uint32_t be, uint32_t bg, V8TypedResolveRole br, ValidatedV8TypedReceiver &bo, ...) {
    (void)ar; (void)br;
    return decode({this,a,ae,ag},ao) && decode({this,b,be,bg},bo) && ao.registry == bo.registry;
  }
};
bool decode_v8_typed_object_receiver(const V8TypedReceiverTokenSnapshot &token,
    ValidatedV8TypedReceiver &out, V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) {
  (void)role; return token.arena && token.arena->decode(token, out);
}
${make}
${resolver}
struct Args { int count; int Length() const { return count; } };
enum class Error { NONE, DISPOSED, METHOD };
struct Outcome {
  Error error = Error::NONE; uint32_t attempt_mask = 0;
  bool used_full_fallback = false, tail_entered = false, native_admitted = false;
  bool receiver_alive_observation = false;
  GodotTSXValidatedObjectCall validated;
};
struct Case {
  int argument_count = 1, initial_pins = 1;
  bool existing_receiver = true, existing_argument = false, duplicate = false;
  int bad_generation_index = -1, foreign_index = -1, registry_index = -1;
  int reject_once_index = -1, initially_destroyed_index = -1;
  int destroyed_between_index = -1, destroyed_other = -1;
  bool bad_metadata = false;
};
struct World {
  V8TypedObjectArena arena, foreign;
  std::array<V8TypedObjectRecord,128> records;
  std::array<V8TypedReceiverTokenSnapshot,GODOTTSX_TYPED_MAX_ARGS> argument_tokens;
  V8TypedReceiverTokenSnapshot receiver_token;
  int argument_count; uint32_t expected_class;
  Case scenario;
  explicit World(const Case &input): argument_count(input.argument_count),
      expected_class(input.bad_metadata ? 11u : 10u), scenario(input) {
    assert(argument_count >= 1 && argument_count <= GODOTTSX_TYPED_MAX_ARGS);
    auto *registry = reinterpret_cast<GodotTSXTypedBindingRegistry *>(uintptr_t(0x1000));
    for (int index = 0; index < int(records.size()); ++index) {
      auto &record = records[index]; record.id = index; record.owner = &arena;
      record.registry = registry;
      record.native_ptr = reinterpret_cast<Object *>(uintptr_t(0x2000 + index * 16));
    }
    for (int index = 0; index < input.initial_pins; ++index) {
      records[input.existing_receiver ? index : index + 1].pinned = true; ++arena.pin_count;
    }
    receiver_token = {&arena, &records[0],3,7};
    for (int index = 0; index < argument_count; ++index) {
      int id = input.duplicate ? 80 : 80 + index;
      argument_tokens[index] = {&arena, &records[id],3,7};
    }
    if (input.existing_argument) { records[80].pinned = true; ++arena.pin_count; }
    if (input.bad_generation_index >= 0) ++argument_tokens[input.bad_generation_index].generation;
    if (input.foreign_index >= 0) {
      auto &token = argument_tokens[input.foreign_index]; token.arena = &foreign;
      token.candidate->owner = &foreign;
      token.candidate->registry = reinterpret_cast<GodotTSXTypedBindingRegistry *>(uintptr_t(0x4000));
    }
    if (input.registry_index >= 0)
      argument_tokens[input.registry_index].candidate->registry = reinterpret_cast<GodotTSXTypedBindingRegistry *>(uintptr_t(0x4000));
    if (input.reject_once_index >= 0)
      arena.reject_argument_once[argument_tokens[input.reject_once_index].candidate->id] = true;
    if (input.initially_destroyed_index >= 0)
      argument_tokens[input.initially_destroyed_index].candidate->native_destroyed = true;
  }
  void publish_controlled_invalidation() {
    if (scenario.destroyed_between_index >= 0)
      argument_tokens[scenario.destroyed_between_index].candidate->native_destroyed = true;
    if (scenario.destroyed_other >= 0) records[scenario.destroyed_other].native_destroyed = true;
  }
};
${flow("baseline", oldFirst, oldTail, false)}
${flow("candidate", first, tail, true)}
}
using namespace godot;
static int checks = 0, total_removed_attempts = 0;
static bool same_value(const GodotTSXValidatedObject &left, const GodotTSXValidatedObject &right) {
  return left.native_ptr == right.native_ptr && left.class_id == right.class_id &&
      left.resolved == right.resolved && left.engine_object_ptr == right.engine_object_ptr &&
      (left.native_ptr_slot != nullptr) == (right.native_ptr_slot != nullptr) &&
      (!left.native_ptr_slot || *left.native_ptr_slot == *right.native_ptr_slot);
}
static void exercise(const Case &scenario, bool expected_native, Error expected_error,
    bool expected_fallback, bool expect_zero_mask = false) {
  World old_world(scenario), new_world(scenario);
  Outcome old = baseline(old_world), current = candidate(new_world);
  assert(old.error == current.error && current.error == expected_error);
  assert(old.native_admitted == current.native_admitted && current.native_admitted == expected_native);
  assert(old.used_full_fallback == current.used_full_fallback && current.used_full_fallback == expected_fallback);
  assert(old.tail_entered == current.tail_entered);
  assert(old.receiver_alive_observation == current.receiver_alive_observation);
  if (expect_zero_mask) assert(current.attempt_mask == 0);
  if (current.tail_entered) {
    assert(old.validated.registry == current.validated.registry);
    assert(old.validated.method_call_kind == current.validated.method_call_kind);
    assert(same_value(old.validated.receiver,current.validated.receiver));
    for (int index = 0; index < GODOTTSX_TYPED_MAX_ARGS; ++index)
      assert(same_value(old.validated.arguments[index], current.validated.arguments[index]));
  }
  int removed = current.tail_entered ? int(std::popcount(current.attempt_mask)) : 0;
  assert(current.attempt_mask >> scenario.argument_count == 0);
  assert(old_world.arena.pin_calls == new_world.arena.pin_calls + removed);
  assert(old_world.arena.pin_count == new_world.arena.pin_count);
  for (int id = 0; id < 128; ++id) {
    int removed_for_record = 0;
    if (current.tail_entered) for (int index = 0; index < scenario.argument_count; ++index)
      if ((current.attempt_mask & (uint32_t(1) << index)) && new_world.argument_tokens[index].candidate->id == id)
        ++removed_for_record;
    assert(old_world.arena.per_record[id] == new_world.arena.per_record[id] + removed_for_record);
    assert(old_world.records[id].pinned == new_world.records[id].pinned);
    assert(old_world.records[id].active == new_world.records[id].active);
    assert(old_world.records[id].native_destroyed == new_world.records[id].native_destroyed);
    assert(old_world.records[id].generation == new_world.records[id].generation);
  }
  std::vector<Event> old_first, new_first;
  for (const auto &event : old_world.arena.events) if (event.phase == 1) old_first.push_back(event);
  for (const auto &event : new_world.arena.events) if (event.phase == 1) new_first.push_back(event);
  assert(old_first == new_first);
  total_removed_attempts += removed; ++checks;
}
int main() {
  for (int count = 1; count <= GODOTTSX_TYPED_MAX_ARGS; ++count) {
    Case room; room.argument_count = count; exercise(room,true,Error::NONE,false);
    Case full = room; full.initial_pins = 64; exercise(full,true,Error::NONE,false);
  }
  Case no_receiver; no_receiver.argument_count = 2; no_receiver.initial_pins = 0; no_receiver.existing_receiver = false;
  exercise(no_receiver,true,Error::NONE,true,true);
  Case no_receiver_full = no_receiver; no_receiver_full.argument_count = 1; no_receiver_full.initial_pins = 63;
  exercise(no_receiver_full,true,Error::NONE,true,true);
  Case already; already.existing_argument = true; exercise(already,true,Error::NONE,false,true);
  Case bad; bad.argument_count = 2; bad.bad_generation_index = 1; exercise(bad,false,Error::DISPOSED,true,true);
  Case foreign; foreign.argument_count = 2; foreign.foreign_index = 1; exercise(foreign,false,Error::DISPOSED,true,true);
  Case registry; registry.argument_count = 2; registry.registry_index = 1; exercise(registry,false,Error::DISPOSED,true,true);
  // Fault injection makes the late initial resolve fail once; the production
  // full resolver succeeds. This proves partial-mask reset affects the tail,
  // rather than relying only on terminal failures whose tail never executes.
  Case partial; partial.argument_count = 2; partial.reject_once_index = 1; exercise(partial,true,Error::NONE,true,true);
  Case duplicate; duplicate.argument_count = 2; duplicate.duplicate = true; exercise(duplicate,true,Error::NONE,false);
  Case duplicate_full = duplicate; duplicate_full.initial_pins = 64; exercise(duplicate_full,true,Error::NONE,false);
  Case dead; dead.initially_destroyed_index = 0; exercise(dead,false,Error::DISPOSED,true,true);
  Case invalidated; invalidated.destroyed_between_index = 0; exercise(invalidated,true,Error::NONE,false);
  Case other_dead; other_dead.initial_pins = 64; other_dead.destroyed_other = 1; exercise(other_dead,true,Error::NONE,false);
  Case wrong_metadata; wrong_metadata.bad_metadata = true; exercise(wrong_metadata,false,Error::METHOD,false);
  Case receiver_dead; receiver_dead.destroyed_other = 0; exercise(receiver_dead,true,Error::NONE,false);
  Case already_dead = already; already_dead.destroyed_between_index = 0; exercise(already_dead,true,Error::NONE,false,true);
  assert(checks == 2 * GODOTTSX_TYPED_MAX_ARGS + 15);
  std::printf("required-object pin attempts: %d differential cases, %d duplicate attempts removed; no timing, controlled arena only\n",checks,total_removed_attempts);
}
`;
  const work = fs.mkdtempSync(path.join(root, ".generated-checks/v8-required-object-pin-attempt-"));
  const settings = JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/u, ""));
  let install = path.dirname(settings.compilerExecutable); for (let index = 0; index < 7; ++index) install = path.dirname(install);
  const setup = cp.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", `call "${path.join(install, "Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],
    { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true, timeout: 60000 });
  assert.equal(setup.status, 0, setup.stderr);
  const env = { ...process.env };
  for (const line of setup.stdout.split(/\r?\n/u)) { const at = line.indexOf("="); if (at > 0) env[line.slice(0, at)] = line.slice(at + 1); }
  const file = path.join(work, "contract.cpp"), exe = path.join(work, "contract.exe");
  fs.writeFileSync(file, program, { flag: "wx" });
  const args = ["/nologo", "/std:c++20", "/EHsc", "/utf-8", "/O2", "/MT", "/DGODOTTSX_NATIVE_CALL_SPEED=1", "/I" + root, file, "/Fo:" + path.join(work, "contract.obj"), "/Fe:" + exe];
  const build = cp.spawnSync(settings.compilerExecutable, args, { cwd: work, env, windowsHide: true, encoding: "utf8", timeout: 60000 });
  fs.writeFileSync(path.join(work, "compile.json"), JSON.stringify({ args, status: build.status, stdout: build.stdout, stderr: build.stderr }, null, 2));
  assert.equal(build.status, 0, build.stdout + build.stderr);
  const run = cp.spawnSync(exe, [], { cwd: work, windowsHide: true, encoding: "utf8", timeout: 10000 });
  fs.writeFileSync(path.join(work, "run.json"), JSON.stringify({ status: run.status, stdout: run.stdout, stderr: run.stderr }, null, 2));
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const report = { work, sourceSha256: sha(bindings), firstFragmentSha256: sha(first), tailFragmentSha256: sha(tail),
    oldFirstFragmentSha256: sha(oldFirst), oldTailFragmentSha256: sha(oldTail), resolverSha256: sha(resolver),
    programSha256: sha(program), runtimeLaunched: false, formalBenchmark: false, timingCollected: false,
    run: { status: run.status, stdout: run.stdout },
    limitation: "Only the two production speed pin-admission fragments plus production POD declarations/make/resolver. Arena and publication are controlled substitutes; no complete callback, native invocation, Host, V8, live GC, real worker thread or actual native memory free. Counterfactual destroyed flags do not claim support for arbitrary concurrent memdelete." };
  fs.writeFileSync(path.join(work, "report.json"), JSON.stringify(report, null, 2) + "\n");
  process.stdout.write(run.stdout); console.log("Required-object pin-attempt fixture retained: " + work);
  return report;
};
if (require.main === module) module.exports();
