import assert from "node:assert/strict";

import {
  Color,
  GodotTypedApi,
  Vector2,
  Vector3,
  createMemoryTypedBindingBridge,
  dispatchTypedSignalCallback,
} from "../dist/js-core/index.js";
import {
  Area3D,
  ColorPickerButton,
  GraphEdit,
  GraphElement,
  NavigationAgent3D,
  Node3D,
} from "../dist/js-core/generated/godot.full.generated.js";

const bridge = createMemoryTypedBindingBridge();
new GodotTypedApi(bridge);

const area = new Area3D("area_1");
const areaPayloads = [];

area.connectBodyShapeEntered((bodyRid, body, bodyShapeIndex, localShapeIndex) => {
  areaPayloads.push({ bodyRid, body, bodyShapeIndex, localShapeIndex });
});

const areaConnection = bridge.signalConnections.at(-1);
assert.ok(areaConnection);
assert.match(areaConnection.callbackId, /^jsb_signal_cb_\d+$/);
assert.equal(
  dispatchTypedSignalCallback({
    callbackId: areaConnection.callbackId,
    signalName: "body_shape_entered",
    args: [
      { __godotType: "RID", id: 7 },
      {
        __godotType: "TypedObjectRef",
        typedClassId: Node3D.typedClassId,
        typedObjectHandle: 99,
        objectHandle: 99,
        handle: 99,
      },
      2,
      3,
    ],
  }),
  true,
);
assert.equal(areaPayloads[0].body instanceof Node3D, true);
assert.equal(areaPayloads[0].body.typedObjectHandle, 99);
assert.equal(areaPayloads[0].bodyShapeIndex, 2);

const button = new ColorPickerButton("button_1");
const colors = [];

button.connectColorChanged((color) => {
  colors.push(color);
});

const colorConnection = bridge.signalConnections.at(-1);
assert.ok(colorConnection);
assert.equal(
  dispatchTypedSignalCallback({
    callbackId: colorConnection.callbackId,
    signalName: "color_changed",
    args: [{ __godotType: "Color", r: 0.1, g: 0.2, b: 0.3, a: 0.4 }],
  }),
  true,
);
assert.equal(colors[0] instanceof Color, true);
assert.deepEqual(colors[0].toArray(), [0.1, 0.2, 0.3, 0.4]);

const agent = new NavigationAgent3D("agent_1");
const waypointDetails = [];

agent.connectWaypointReached((details) => {
  waypointDetails.push(details);
});

const waypointConnection = bridge.signalConnections.at(-1);
assert.ok(waypointConnection);
assert.equal(
  dispatchTypedSignalCallback({
    callbackId: waypointConnection.callbackId,
    signalName: "waypoint_reached",
    args: [{
      position: { __godotType: "Vector3", x: 1, y: 2, z: 3 },
      owner: {
        __godotType: "TypedObjectRef",
        typedClassId: Node3D.typedClassId,
        typedObjectHandle: 123,
      },
      nested: [
        { __godotType: "Color", r: 0.5, g: 0.6, b: 0.7, a: 0.8 },
        { start: { __godotType: "Vector2", x: 9, y: 10 } },
      ],
    }],
  }),
  true,
);
assert.equal(waypointDetails[0].position instanceof Vector3, true);
assert.deepEqual(waypointDetails[0].position.toArray(), [1, 2, 3]);
assert.equal(waypointDetails[0].owner instanceof Node3D, true);
assert.equal(waypointDetails[0].owner.typedObjectHandle, 123);
assert.equal(waypointDetails[0].nested[0] instanceof Color, true);
assert.equal(waypointDetails[0].nested[1].start instanceof Vector2, true);

const graph = new GraphEdit("graph_1");
const linkedElements = [];

graph.connectGraphElementsLinkedToFrameRequest((elements, frame) => {
  linkedElements.push({ elements, frame });
});

const graphConnection = bridge.signalConnections.at(-1);
assert.ok(graphConnection);
assert.equal(
  dispatchTypedSignalCallback({
    callbackId: graphConnection.callbackId,
    signalName: "graph_elements_linked_to_frame_request",
    args: [[
      {
        __godotType: "TypedObjectRef",
        typedClassId: GraphElement.typedClassId,
        typedObjectHandle: "graph_element_1",
      },
      { offset: { __godotType: "Vector2", x: 12, y: 13 } },
    ], "frame_a"],
  }),
  true,
);
assert.equal(linkedElements[0].elements[0] instanceof GraphElement, true);
assert.equal(linkedElements[0].elements[0].typedObjectHandle, "graph_element_1");
assert.equal(linkedElements[0].elements[1].offset instanceof Vector2, true);
assert.equal(linkedElements[0].frame, "frame_a");

const sharedPayloadContainer = {
  target: { __godotType: "Vector3", x: 14, y: 15, z: 16 },
};
const sharedContainerEvents = [];

agent.connectWaypointReached((details) => {
  sharedContainerEvents.push(details);
});

const sharedContainerConnection = bridge.signalConnections.at(-1);
assert.ok(sharedContainerConnection);
assert.equal(
  dispatchTypedSignalCallback({
    callbackId: sharedContainerConnection.callbackId,
    signalName: "waypoint_reached",
    args: [{
      first: sharedPayloadContainer,
      second: sharedPayloadContainer,
    }],
  }),
  true,
);
assert.equal(sharedContainerEvents[0].first.target instanceof Vector3, true);
assert.equal(sharedContainerEvents[0].second.target instanceof Vector3, true);

console.log("Godot typed signal payload normalizer regression passed.");
