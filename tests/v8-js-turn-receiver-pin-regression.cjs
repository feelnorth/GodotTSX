const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const arenaHeader = fs.readFileSync(path.join(root, 'native/godottsx_runtime/backends/v8/v8_typed_object_arena.h'), 'utf8');
const arenaSource = fs.readFileSync(path.join(root, 'native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp'), 'utf8');
const bindings = fs.readFileSync(path.join(root, 'native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp'), 'utf8');

function assertIncludes(source, needle, message) {
  if (!source.includes(needle)) throw new Error(`${message}: missing ${needle}`);
}

assertIncludes(arenaHeader, 'receiver_turn_pin_queued', 'record must carry an independent turn-pin state');
assertIncludes(arenaHeader, 'pin_receiver_for_js_turn', 'arena must expose turn-pin admission');
assertIncludes(arenaHeader, 'pin_record_for_js_turn', 'arena must expose generic object turn-pin admission');
assertIncludes(arenaHeader, 'receiver_turn_pin_valid', 'arena must expose pinned receiver validation');
assertIncludes(arenaHeader, 'resolve_pinned_receiver_after_callback_validation', 'arena must expose validated turn-pin reuse');
assertIncludes(arenaHeader, 'resolve_pinned_record_after_callback_validation', 'arena must expose validated object turn-pin reuse');
assertIncludes(arenaHeader, 'release_receiver_turn_pins_at_outermost_turn', 'arena must release pins at the outermost turn');
assertIncludes(arenaSource, 'receiver_turn_pin_count', 'arena must bound turn-pin storage');
assertIncludes(arenaHeader, 'GODOTTSX_RECEIVER_TURN_PIN_MAX = 64', 'turn-pin capacity must be explicit and bounded');
assertIncludes(arenaSource, 'record->receiver_turn_pin_queued', 'recycle must observe the independent turn pin');
assertIncludes(arenaSource, 'receiver_turn_pin_acquire_count', 'turn-pin admission must be observable in test probes');
assertIncludes(arenaSource, 'receiver_turn_pin_fallback_count', 'capacity overflow must retain an observable fallback');
assertIncludes(arenaSource, 'receiver_turn_pin_release_count', 'turn-pin release must be observable in test probes');
assertIncludes(arenaSource, 'receiver_turn_pin_admission_reuse_count', 'validated turn-pin reuse must be observable in test probes');
assertIncludes(bindings, 'pin_receiver_for_js_turn', 'scalar callback must attempt turn pinning');
assertIncludes(bindings, 'receiver_turn_pin_valid', 'scalar callback must validate the pin after native return');
assertIncludes(bindings, 'resolve_pinned_receiver_after_callback_validation', 'scalar admission must reuse an already validated pin before full record resolution');
assertIncludes(bindings, 'resolve_pinned_record_after_callback_validation', 'Object argument admission must reuse a validated turn pin');
assertIncludes(bindings, 'V8TypedResolveRole::OBJECT_ARGUMENT', 'Object argument pinning must retain its resolve role');
assertIncludes(bindings, 'std::optional<V8InvocationLease> invocation_lease', 'scalar callback must retain the lease fallback');
if (bindings.includes('receiver_turn_pin_queued = false') && !arenaSource.includes('receiver_turn_pin_queued = false')) {
  throw new Error('turn-pin state must be owned and cleared by the arena, not ad hoc by the callback');
}

// pin -> free -> turn end -> next turn reuse: unpinning must re-enter the
// existing recycle gate so records freed while pinned do not orphan off free_list.
const releaseStart = arenaSource.indexOf('void V8TypedObjectArena::release_receiver_turn_pins_at_outermost_turn');
if (releaseStart < 0) {
  throw new Error('release_receiver_turn_pins_at_outermost_turn definition is missing');
}
const releaseBody = arenaSource.slice(releaseStart, arenaSource.indexOf('\n}', releaseStart) + 2);
if (!releaseBody.includes('try_recycle_record_on_owner_thread(record)')) {
  throw new Error('turn-pin release must retry the existing recycle gate after clearing the pin');
}
const leaseReleaseStart = arenaSource.indexOf('void V8TypedObjectArena::release_invocation_lease');
const leaseReleaseBody = arenaSource.slice(leaseReleaseStart, leaseReleaseStart + 500);
if (!leaseReleaseBody.includes('try_recycle_record_on_owner_thread')) {
  throw new Error('invocation lease release must remain the recycle reference path');
}

const diagnosticSource = fs.readFileSync(
  path.join(root, 'tests/run-v8-fast-api-dispatch-diagnostic.cjs'),
  'utf8',
);
const lifecycleTurn1Call = diagnosticSource.indexOf(
  'lifecycle_turn1 = runtime.call_ts_instance("godottsx.diagnostic.receiverTurnPinLifecycleTurn1", {})',
);
const healthMarker = diagnosticSource.indexOf('var health: Dictionary =', lifecycleTurn1Call);
if (lifecycleTurn1Call < 0 || healthMarker < 0 || lifecycleTurn1Call > healthMarker) {
  throw new Error('receiver-pin lifecycle reuse fixture must run before the capacity fixture');
}
const freshAllocation = diagnosticSource.indexOf(
  "const node = new sdk.Node3D();",
  diagnosticSource.indexOf('function runReceiverTurnPinLifecycleTurn2()'),
);
const staleProbe = diagnosticSource.indexOf(
  'wrapper.getChildCount();',
  diagnosticSource.indexOf('function runReceiverTurnPinLifecycleTurn2()'),
);
if (freshAllocation < 0 || staleProbe < 0 || staleProbe < freshAllocation) {
  throw new Error('lifecycle turn2 must allocate fresh records before probing stale wrappers');
}

console.log('V8 JS-turn receiver pin regression contract passed.');
