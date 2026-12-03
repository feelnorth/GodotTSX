#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");
const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const ids = read("js-core/generated/godot.full.ids.ts");

for (const token of [
  "GODOT_FULL_ENUM_IDS",
  "GODOT_FULL_CONSTANT_IDS",
  "GODOT_FULL_ENUM_BITFIELD_FLAGS",
  '"Node.ProcessMode"',
  '"Node.ProcessThreadMessages"',
  '"Node.NOTIFICATION_ENTER_TREE"',
]) {
  assert.match(ids, new RegExp(escapeRegExp(token)));
}

assert.match(ts, /export const NodeProcessMode = \{/);
assert.match(ts, /PROCESS_MODE_ALWAYS: 3/);
assert.match(ts, /export type NodeProcessMode = \(typeof NodeProcessMode\)\[keyof typeof NodeProcessMode\];/);
assert.match(ts, /export const NodeProcessThreadMessages = \{/);
assert.match(ts, /FLAG_PROCESS_THREAD_MESSAGES_ALL: 3/);
assert.match(ts, /export const NodeNotificationEnterTree = 10 as const;/);
assert.match(ts, /export type NodeNotificationEnterTree = typeof NodeNotificationEnterTree;/);
assert.match(ts, /export const RigidBody3DFreezeMode = \{/);
assert.match(ts, /FREEZE_MODE_KINEMATIC: 1/);

assert.match(dts, /export declare const NodeProcessMode: \{/);
assert.match(dts, /readonly PROCESS_MODE_ALWAYS: 3;/);
assert.match(dts, /export type NodeProcessMode = \(typeof NodeProcessMode\)\[keyof typeof NodeProcessMode\];/);
assert.match(dts, /export declare const NodeProcessThreadMessages: \{/);
assert.match(dts, /readonly FLAG_PROCESS_THREAD_MESSAGES_ALL: 3;/);
assert.match(dts, /export declare const NodeNotificationEnterTree: 10;/);
assert.match(dts, /export type NodeNotificationEnterTree = typeof NodeNotificationEnterTree;/);
assert.match(dts, /export declare const RigidBody3DFreezeMode: \{/);
assert.match(dts, /readonly FREEZE_MODE_KINEMATIC: 1;/);

assert.match(ids, /"Node.ProcessThreadMessages": true/);
assert.match(ids, /"Node.ProcessMode": false/);

console.log("Godot full API enum and constant regression passed.");
