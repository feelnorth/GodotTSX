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
  assert.match(source, /connectTimeout\(callback: TimerTimeoutHandler \| string\): void/);
  assert.match(source, /export type NavigationAgent3DWaypointReachedHandler = \(details: GodotNavigationWaypointDetails3D\) => void;/);
  assert.match(source, /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void/);
  assert.match(source, /export type GraphEditGraphElementsLinkedToFrameRequestHandler = \(elements: GodotArray, frame: string\) => void;/);
  assert.match(source, /connectGraphElementsLinkedToFrameRequest\(callback: GraphEditGraphElementsLinkedToFrameRequestHandler \| string\): void/);
  assert.match(
    source,
    /export type Area3DBodyShapeEnteredHandler = \(bodyRid: RidVariant, body: Node3D, bodyShapeIndex: number, localShapeIndex: number\) => void;/,
  );
  assert.match(source, /connectBodyShapeEntered\(callback: Area3DBodyShapeEnteredHandler \| string\): void/);
}

assert.match(
  ts,
  /connectBodyShapeEntered\(callback: Area3DBodyShapeEnteredHandler \| string\): void \{\s*this\.connectTypedSignalById\(GODOT_FULL_SIGNAL_IDS\["Area3D\.body_shape_entered"\], callback, \[undefined, \(value\) => this\.wrapTypedObject\(Node3D, value\), undefined, undefined\]\);\s*\}/s,
);
assert.match(
  ts,
  /connectColorChanged\(callback: ColorPickerButtonColorChangedHandler \| string\): void \{\s*this\.connectTypedSignalById\(GODOT_FULL_SIGNAL_IDS\["ColorPickerButton\.color_changed"\], callback, \[normalizeTypedSignalColor\]\);\s*\}/s,
);
assert.match(
  ts,
  /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void \{\s*this\.connectTypedSignalById\(GODOT_FULL_SIGNAL_IDS\["NavigationAgent3D\.waypoint_reached"\], callback, \[\(value\) => this\.normalizeTypedSignalPayload\(value\)\]\);\s*\}/s,
);
assert.match(
  ts,
  /connectGraphElementsLinkedToFrameRequest\(callback: GraphEditGraphElementsLinkedToFrameRequestHandler \| string\): void \{\s*this\.connectTypedSignalById\(GODOT_FULL_SIGNAL_IDS\["GraphEdit\.graph_elements_linked_to_frame_request"\], callback, \[\(value\) => this\.normalizeTypedSignalPayload\(value\), undefined\]\);\s*\}/s,
);
assert.doesNotMatch(ts, /connectWaypointReached\(callbackId: string\): void/);
assert.doesNotMatch(dts, /connectWaypointReached\(callbackId: string\): void/);

console.log("Godot full API signal callback facade regression passed.");
