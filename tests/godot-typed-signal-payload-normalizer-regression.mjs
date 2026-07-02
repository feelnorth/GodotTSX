import assert from "node:assert/strict";

import {
  Color,
  GodotTypedApi,
  createMemoryTypedBindingBridge,
  dispatchTypedSignalCallback,
} from "../dist/js-core/index.js";
import { Area3D, ColorPickerButton, Node3D } from "../dist/js-core/generated/godot.full.generated.js";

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

console.log("Godot typed signal payload normalizer regression passed.");
