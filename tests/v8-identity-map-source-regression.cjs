"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");
const header = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");

assert.match(
  header,
  /class EngineIdentityMap\s*\{[\s\S]*?lookup\s*\([\s\S]*?insert_or_assign\s*\([\s\S]*?erase_if_matches\s*\(/u,
  "identity must use the explicit reusable-slot map API",
);
assert.doesNotMatch(
  header,
  /using EngineIdentityMap\s*=\s*std::unordered_map/u,
  "per-entry unordered_map nodes are not allowed on the identity hot path",
);
assert.match(
  header,
  /std::vector<Slot>\s+slots/,
  "identity storage must be contiguous and reusable",
);
assert.match(header, /size_t\s+tombstones\s*=/u);
assert.match(header, /replace_existing\s*\(/u);
assert.match(header, /void\s+swap\s*\(EngineIdentityMap &/u);
assert.match(
  header,
  /mutable std::mutex engine_identity_mutex/,
  "the map remains serialized; this change must not introduce an unsafe lock-free path",
);

assert.match(arena, /engine_identity_records\.lookup\s*\(/u);
assert.match(arena, /engine_identity_records\.insert_or_assign\s*\(/u);
assert.match(arena, /engine_identity_records\.erase_if_matches\s*\(/u);
assert.doesNotMatch(arena, /engine_identity_records\.(find|end|emplace|erase)\s*\(/u);
assert.match(arena, /identityMapTombstoneCount/u);
assert.match(arena, /identityMapStorageBytes/u);

console.log("v8 identity map source regression checks passed");
