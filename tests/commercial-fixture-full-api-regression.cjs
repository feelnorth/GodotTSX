#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const fixturePath = path.join(root, "sample-game/commercial-fixtures/ui-resource-signal-audio.ts");
const fixture = fs.readFileSync(fixturePath, "utf8");

for (const symbol of ["Button", "Label", "ResourceLoader", "PackedScene", "AnimationPlayer", "AudioStreamPlayer", "Timer"]) {
  assert.match(fixture, new RegExp(`\\b${symbol}\\b`), `fixture must use generated ${symbol}`);
}

assert.doesNotMatch(fixture, /gdscript|Basketball|nativeGameplayService|platformAdapter/i);
assert.match(fixture, /connectPressed/);
assert.match(fixture, /ResourceLoader\.load/);
assert.match(fixture, /from "..\/..\/js-core\/generated\/godot\.full\.generated\.js"/);

console.log("Commercial fixture full API regression passed.");
