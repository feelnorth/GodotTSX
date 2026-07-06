import assert from "node:assert/strict";

import {
  Color,
  Basis,
  GodotTypedApi,
  Quaternion,
  Rect2,
  Vector2,
  Vector3,
  Vector4,
  Transform3D,
  createMemoryTypedBindingBridge,
  dispatchTypedSignalCallback,
} from "../dist/js-core/index.js";
import {
  Area3D,
  ColorPickerButton,
  GraphEdit,
  GraphElement,
  GraphFrame,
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

const frameRects = [];

graph.connectFrameRectChanged((frame, newRect) => {
  frameRects.push({ frame, newRect });
});

const frameRectConnection = bridge.signalConnections.at(-1);
assert.ok(frameRectConnection);
assert.equal(
  dispatchTypedSignalCallback({
    callbackId: frameRectConnection.callbackId,
    signalName: "frame_rect_changed",
    args: [
      {
        __godotType: "TypedObjectRef",
        typedClassId: GraphElement.typedClassId,
        typedObjectHandle: "frame_1",
      },
      {
        __godotType: "Rect2",
        position: { __godotType: "Vector2", x: 1, y: 2 },
        size: { __godotType: "Vector2", x: 3, y: 4 },
      },
    ],
  }),
  true,
);
assert.equal(frameRects[0].frame instanceof GraphFrame, true);
assert.equal(frameRects[0].newRect instanceof Rect2, true);
assert.deepEqual(frameRects[0].newRect.position.toArray(), [1, 2]);
assert.deepEqual(frameRects[0].newRect.size.toArray(), [3, 4]);

const complexPayloadEvents = [];

agent.connectWaypointReached((details) => {
  complexPayloadEvents.push(details);
});

const complexPayloadConnection = bridge.signalConnections.at(-1);
assert.ok(complexPayloadConnection);
assert.equal(
  dispatchTypedSignalCallback({
    callbackId: complexPayloadConnection.callbackId,
    signalName: "waypoint_reached",
    args: [{
      rotation: { __godotType: "Quaternion", x: 0, y: 0.25, z: 0.5, w: 1 },
      basis: {
        __godotType: "Basis",
        x: { __godotType: "Vector3", x: 1, y: 0, z: 0 },
        y: { __godotType: "Vector3", x: 0, y: 1, z: 0 },
        z: { __godotType: "Vector3", x: 0, y: 0, z: 1 },
      },
      transform: {
        __godotType: "Transform3D",
        basis: {
          __godotType: "Basis",
          x: { __godotType: "Vector3", x: 1, y: 0, z: 0 },
          y: { __godotType: "Vector3", x: 0, y: 1, z: 0 },
          z: { __godotType: "Vector3", x: 0, y: 0, z: 1 },
        },
        origin: { __godotType: "Vector3", x: 5, y: 6, z: 7 },
      },
      projectionColumn: { __godotType: "Vector4", x: 8, y: 9, z: 10, w: 11 },
    }],
  }),
  true,
);
assert.equal(complexPayloadEvents[0].rotation instanceof Quaternion, true);
assert.equal(complexPayloadEvents[0].basis instanceof Basis, true);
assert.equal(complexPayloadEvents[0].transform instanceof Transform3D, true);
assert.equal(complexPayloadEvents[0].transform.origin instanceof Vector3, true);
assert.equal(complexPayloadEvents[0].projectionColumn instanceof Vector4, true);
assert.deepEqual(complexPayloadEvents[0].projectionColumn.toArray(), [8, 9, 10, 11]);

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
