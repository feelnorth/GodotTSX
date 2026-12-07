"use strict";

// Static contract for the Windows V8 raw-free lifecycle fix. This intentionally
// does not run the Runtime or any benchmark.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),
  "utf8"
);

function body(marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `missing function: ${marker}`);
  const open = source.indexOf("{", start);
  assert.ok(open >= 0, `missing opening brace: ${marker}`);
  let depth = 0;
  let quote = "";
  let comment = "";
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (comment === "line") {
      if (ch === "\n") comment = "";
      continue;
    }
    if (comment === "block") {
      if (ch === "*" && next === "/") {
        comment = "";
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "/" && next === "/") {
      comment = "line";
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      comment = "block";
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    if (ch === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  assert.fail(`unterminated function: ${marker}`);
}

function assertOrdered(text, parts, label) {
  let offset = -1;
  for (const part of parts) {
    const found = text.indexOf(part, offset + 1);
    assert.ok(found >= 0, `${label}: missing or out of order: ${part}`);
    offset = found;
  }
}

const rawDestroy = body(
  "bool V8TypedObjectArena::destroy_validated_raw_engine_record_on_owner_thread("
);
assertOrdered(
  rawDestroy,
  [
    "record->finalization_complete = true;",
    "#if GODOTTSX_NATIVE_CALL_SPEED",
    "cancel_js_owned_node_state_journal(record);",
    "#endif",
    "try_recycle_record_on_owner_thread(record",
  ],
  "raw destroy must release a dead journal entry before recycling"
);

const nativeFree = body("void V8TypedObjectArena::accept_engine_object_host_native_free(");
assertOrdered(
  nativeFree,
  [
    "native_destroyed.compare_exchange_strong(",
    "erase_engine_identity_record(",
    "record->direct_native_release_confirmed.store(",
    "if (!first_native_free) return;",
    "queued_for_native_destroy.compare_exchange_strong(",
    "if (!strong_non_ref_wrapper_policy && is_owner_thread() &&",
    "record->node_state_journal_queued)",
    "cancel_js_owned_node_state_journal(record);",
    "enqueue_native_destroy(record);",
  ],
  "owner-thread native death releases the journal slot after revocation and before enqueue"
);

const flush = body(
  "bool V8TypedObjectArena::flush_js_owned_node_state_journal_at_safepoint()"
);
assertOrdered(
  flush,
  [
    "record->node_state_journal_queued = false;",
    "record->node_state_journal_pinned = false;",
    "try_recycle_record_on_owner_thread(record",
  ],
  "journal flush must retry the existing recycle gate after clearing its blockers"
);

console.log("V8 raw-free Node journal recycle regression contract passed.");
