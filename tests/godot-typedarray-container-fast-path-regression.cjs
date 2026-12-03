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
  "Mesh.surface_get_blend_shape_arrays",
  "OggPacketSequence.set_packet_data",
  "OggPacketSequence.get_packet_data",
  "RenderingServer.mesh_surface_get_blend_shape_arrays",
  "PhysicsDirectSpaceState2D.intersect_point",
  "PhysicsDirectSpaceState3D.intersect_shape",
  "TextServer.shaped_text_add_string",
  "ImporterMesh.add_surface",
  "ArrayMesh.add_surface_from_arrays",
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
assert.doesNotMatch(
  genericReasonText,
  /typedarray-element:Array|typedarray-element:Variant|typedarray-element:Dictionary/,
  "递归 Array/Variant/Dictionary 元素已由 native Variant wrapper 和 Engine Typed Host 闭合",
);

console.log("Godot typedarray-container fast path regression passed.");
