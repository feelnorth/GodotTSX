const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const arenaHeader = fs.readFileSync(path.join(root, 'native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h'), 'utf8');
const arenaSource = fs.readFileSync(path.join(root, 'native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp'), 'utf8');
const bindings = fs.readFileSync(path.join(root, 'native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp'), 'utf8');

function assertIncludes(source, needle, message) {
  if (!source.includes(needle)) throw new Error(`${message}: missing ${needle}`);
}

assertIncludes(arenaHeader, 'receiver_turn_pin_queued', 'record must carry an independent turn-pin state');
assertIncludes(arenaHeader, 'pin_receiver_for_js_turn', 'arena must expose turn-pin admission');
assertIncludes(arenaHeader, 'receiver_turn_pin_valid', 'arena must expose pinned receiver validation');
assertIncludes(arenaHeader, 'release_receiver_turn_pins_at_outermost_turn', 'arena must release pins at the outermost turn');
assertIncludes(arenaSource, 'receiver_turn_pin_count', 'arena must bound turn-pin storage');
assertIncludes(arenaHeader, 'JSBRADGE_RECEIVER_TURN_PIN_MAX = 64', 'turn-pin capacity must be explicit and bounded');
assertIncludes(arenaSource, 'record->receiver_turn_pin_queued', 'recycle must observe the independent turn pin');
assertIncludes(arenaSource, 'receiver_turn_pin_acquire_count', 'turn-pin admission must be observable in test probes');
assertIncludes(arenaSource, 'receiver_turn_pin_fallback_count', 'capacity overflow must retain an observable fallback');
assertIncludes(arenaSource, 'receiver_turn_pin_release_count', 'turn-pin release must be observable in test probes');
assertIncludes(bindings, 'pin_receiver_for_js_turn', 'scalar callback must attempt turn pinning');
assertIncludes(bindings, 'receiver_turn_pin_valid', 'scalar callback must validate the pin after native return');
assertIncludes(bindings, 'std::optional<V8InvocationLease> invocation_lease', 'scalar callback must retain the lease fallback');
if (bindings.includes('receiver_turn_pin_queued = false') && !arenaSource.includes('receiver_turn_pin_queued = false')) {
  throw new Error('turn-pin state must be owned and cleared by the arena, not ad hoc by the callback');
}

console.log('V8 JS-turn receiver pin regression contract passed.');
