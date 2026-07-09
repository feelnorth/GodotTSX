#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const report = JSON.parse(
  fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"),
);
const typedMembers = new Set((report.typedFastPathMembers || []).map((item) => item.member));
const genericMembers = new Map((report.genericVariantMembers || []).map((item) => [item.member, item.reason]));

const expectedTypedArrayMembers = [
  "GraphEdit.set_connections",
  "GraphEdit.get_connection_list",
  "GraphEdit.get_connection_list_from_node",
  "GraphEdit.connections",
  "GraphEdit.delete_nodes_request",
  "Area2D.get_overlapping_bodies",
  "Area3D.get_overlapping_areas",
  "ButtonGroup.get_buttons",
  "Compositor.compositor_effects",
  "LightmapGIData.lightmap_textures",
  "GLTFMesh.get_instance_materials",
  "Camera3D.get_frustum",
  "VisualShader.get_node_connections",
];

for (const member of expectedTypedArrayMembers) {
  assert.ok(typedMembers.has(member), `${member} must use typed fast path when its typedarray descriptor is closed`);
  assert.equal(genericMembers.has(member), false, `${member} must not remain generic: ${genericMembers.get(member)}`);
}

for (const item of report.genericVariantMembers || []) {
  assert.notEqual(
    item.reason,
    "requires-generic-variant-types:typedarray-container",
    `${item.member} must either be typed or explain the concrete unclosed typedarray element type`,
  );
  assert.notEqual(
    item.reason,
    "requires-generic-variant-type:typedarray-container",
    `${item.member} must either be typed or explain the concrete unclosed typedarray element type`,
  );
}

const genericReasonText = (report.genericVariantMembers || []).map((item) => item.reason).join("\n");
assert.match(
  genericReasonText,
  /typedarray-element:Array|typedarray-element:Variant|typedarray-element:Dictionary/,
  "unclosed typedarray members must keep an explicit element-level reason",
);

console.log("Godot typedarray-container fast path regression passed.");
