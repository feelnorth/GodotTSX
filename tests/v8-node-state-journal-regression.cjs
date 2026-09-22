const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const arenaH = read('native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h');
const arenaCpp = read('native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp');
const bindingsCpp = read('native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp');
const runtimeCpp = read('native/jsbradge_runtime/backends/v8/v8_runtime.cpp');

function requireText(text, needle, label) {
  if (!text.includes(needle)) throw new Error(`${label}: missing ${needle}`);
}

function forbid(text, needle, label) {
  if (text.includes(needle)) throw new Error(`${label}: forbidden ${needle}`);
}

requireText(
  arenaH,
  'mark_js_owned_node_state_dirty_after_validated_call',
  'journal API',
);
requireText(
  arenaH,
  'flush_js_owned_node_state_journal_at_safepoint',
  'flush API',
);
requireText(arenaCpp, 'node_state_journal_generation', 'generation capture');
requireText(arenaCpp, 'JSBRADGE_NODE_STATE_JOURNAL_MAX', 'bounded journal');
requireText(arenaCpp, 'cancel_js_owned_node_state_journal', 'explicit-free cancellation path');
requireText(arenaCpp, 'cancel_js_owned_node_state_journal(record);', 'finalization cancellation wiring');
requireText(arenaCpp, 'captured_runtime_id', 'flush runtime epoch proof');
requireText(arenaCpp, 'captured_generation', 'flush generation proof');
requireText(arenaCpp, 'native_destroyed.load', 'native-free discard proof');
requireText(
  bindingsCpp,
  'mark_js_owned_node_state_dirty_after_validated_call',
  'post-call wiring',
);
requireText(bindingsCpp, 'js_turn_journal_active', 'fused-path guard');
requireText(runtimeCpp, 'begin_js_turn', 'turn scope');
requireText(runtimeCpp, 'end_js_turn', 'turn scope exit');
forbid(arenaCpp, 'queueFree', 'ownership semantics');
forbid(
  bindingsCpp,
  'std::unordered_map<V8TypedObjectRecord',
  'fourth identity cache',
);

console.log('v8-node-state-journal-regression: passed');
