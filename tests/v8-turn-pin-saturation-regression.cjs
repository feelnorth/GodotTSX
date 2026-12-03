"use strict";
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const file = path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");
const source = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const header = fs.readFileSync(file.replace(/\.cpp$/, ".h"), "utf8").replace(/\r\n/g, "\n");
function body(text, name) {
  const start = text.indexOf(name);
  assert.ok(start >= 0, name);
  return text.slice(start, text.indexOf("\n}", start) + 2);
}
function validate(text) {
  const pin = body(text, "bool V8TypedObjectArena::pin_record_for_js_turn(");
  assert.match(pin, /if \(receiver_turn_pin_count >= JSBRADGE_RECEIVER_TURN_PIN_MAX &&\s+receiver_turn_pin_cleanup_needed\)/);
  assert.match(pin, /receiver_turn_pin_cleanup_needed = false;[\s\S]*receiver_turn_pin_cleanup_scan_count[\s\S]*while/);
  assert.match(pin, /receiver_turn_pin_queued = false;[\s\S]*receiver_turn_pin_cleanup_needed = true;[\s\S]*try_recycle_record_on_owner_thread\(cursor\)/);
  assert.match(pin, /receiver_turn_pin_cleanup_skipped_count/);
  const recycle = body(text, "void V8TypedObjectArena::try_recycle_record_on_owner_thread(");
  assert.match(recycle, /if \(is_owner_thread\(\) && record != nullptr && !disposed &&\s+record->finalization_complete && record->receiver_turn_pin_queued\) \{\s+receiver_turn_pin_cleanup_needed = true;/);
  assert.match(recycle, /invocation_lease_count[\s\S]*node_state_journal_queued[\s\S]*receiver_turn_pin_queued/);
  const release = body(text, "void V8TypedObjectArena::release_receiver_turn_pins_at_outermost_turn(");
  assert.match(release, /try_recycle_record_on_owner_thread\(record\);[\s\S]*receiver_turn_pin_cleanup_needed = false;/);
}
assert.match(header, /JSBRADGE_RECEIVER_TURN_PIN_MAX = 64/);
assert.match(header, /bool receiver_turn_pin_cleanup_needed = false/);
validate(source);
const diagnostic = fs.readFileSync(path.join(root, "tests/run-v8-fast-api-dispatch-diagnostic.cjs"), "utf8").replace(/\r\n/g, "\n");
function validateCapacityFixture(text) {
  const start = text.indexOf("'function runReceiverTurnPin() {'");
  assert.ok(start >= 0);
  const fixture = text.slice(start, text.indexOf("].join(\"\\n\")", start));
  const overflow = fixture.indexOf("'    overflow.push(node);'");
  const release = fixture.indexOf("'  for (const node of replacements) node.free();'");
  assert.ok(overflow >= 0 && release > overflow, "capacity overflow must keep the 64 replacement nodes alive");
  assert.match(fixture, /liveAtOverflow = replacements\.length \+ overflow\.length/);
  assert.match(text, /assert\.equal\(Number\(report\.healthCheck\?\.liveAtOverflow\), 80\)/);
  assert.match(text, /assert\.equal\(pinFallback, 16,/);
}
validateCapacityFixture(diagnostic);
const brokenFixture = diagnostic.replace("      '  const liveAtOverflow = replacements.length + overflow.length;',\n      '  for (const node of replacements) node.free();',", "");
assert.ok(brokenFixture !== diagnostic, "capacity negative control must mutate the actual fixture");
assert.throws(() => validateCapacityFixture(brokenFixture));
const releaseBody = body(source, "void V8TypedObjectArena::release_receiver_turn_pins_at_outermost_turn(");
const withoutReleaseReset = releaseBody.replace("receiver_turn_pin_cleanup_needed = false;", "");
assert.notEqual(withoutReleaseReset, releaseBody, "reset mutation must affect the release function");
for (const mutated of [
  source.replace("&&\n      receiver_turn_pin_cleanup_needed", ""),
  source.replace("record->finalization_complete && record->receiver_turn_pin_queued) {", "record->receiver_turn_pin_queued) {"),
  source.replace(releaseBody, withoutReleaseReset),
]) {
  assert.ok(mutated !== source, "mutation must affect actual source");
  assert.throws(() => validate(mutated), "invalid cleanup scheduling must fail");
}
console.log("V8 turn-pin saturation source contract passed (3 Runtime + 1 fixture negative controls).");
