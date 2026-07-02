#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");

for (const source of [ts, dts]) {
  assert.match(source, /export type TimerTimeoutHandler = \(\) => void;/);
  assert.match(source, /connectTimeout\(callbackId: string\): void/);
  assert.match(source, /export type NavigationAgent3DWaypointReachedHandler = \(details: GodotDictionary\) => void;/);
  assert.match(source, /connectWaypointReached\(callbackId: string\): void/);
  assert.match(
    source,
    /export type Area3DBodyShapeEnteredHandler = \(bodyRid: RidVariant, body: Node3D, bodyShapeIndex: number, localShapeIndex: number\) => void;/,
  );
  assert.match(source, /connectBodyShapeEntered\(callbackId: string\): void/);
}

assert.doesNotMatch(ts, /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void/);
assert.doesNotMatch(dts, /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void/);

console.log("Godot full API signal callback facade regression passed.");
