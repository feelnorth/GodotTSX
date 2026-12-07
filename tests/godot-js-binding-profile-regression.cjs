#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  materializeSpeedOnlyGeneratedSource,
  resolveBindingProfile,
} = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

const source = fs.readFileSync(
  path.join(__dirname, "..", "js-core", "generated", "godot.typed.generated.ts"),
  "utf8",
);
const begin = "/* GODOTTSX_SPEED_ZERO_ARG_DEFAULT_BEGIN */";
const end = "/* GODOTTSX_SPEED_ZERO_ARG_DEFAULT_END */";
const countLiteral = (value, literal) => (value.split(literal).length - 1);
const beginCount = countLiteral(source, begin);
const endCount = countLiteral(source, end);

assert.ok(beginCount > 0, "typed facade must contain speed-only markers");
assert.equal(beginCount, endCount, "typed facade speed-only markers must be balanced");
assert.equal(resolveBindingProfile(undefined), "compact");
assert.equal(resolveBindingProfile("speed"), "speed");
assert.throws(() => resolveBindingProfile("legacy"), /只允许 compact 或 speed/);

const compact = materializeSpeedOnlyGeneratedSource(source, "compact");
const speed = materializeSpeedOnlyGeneratedSource(source, "speed");
assert.equal(countLiteral(compact, begin), 0);
assert.equal(countLiteral(compact, end), 0);
assert.equal(countLiteral(speed, begin), 0);
assert.equal(countLiteral(speed, end), 0);
assert.equal(
  (speed.match(/arguments\.length === 0/g) || []).length - (compact.match(/arguments\.length === 0/g) || []).length,
  beginCount,
  "speed profile must retain exactly one omitted-default branch per marker",
);
assert.match(speed, /nativeMethod\.call\(nativeObject\)/);
assert.doesNotMatch(compact, /arguments\.length === 0/);

console.log(JSON.stringify({
  passed: true,
  speedOnlyBranchCount: beginCount,
}));
