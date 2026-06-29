import assert from "node:assert/strict";
import {
  createDefaultGodotBehaviourContext,
  vector3,
} from "../dist/js-core/index.js";
import { createNodeDevBackend } from "../dist/js-core/editor-dev.js";

const apiCalls = [];
const bridge = {
  async call(op, params) {
    apiCalls.push({ op, params });
    if (op === "typed.object.call" && params.method === "create_child_node") {
      return { __godotType: "ObjectRef", handle: "node_1", className: "Node3D" };
    }
    return null;
  },
};

const manifest = {
  name: "contract-game",
  entry: "entry.js",
  factory: "createGodotJsBehaviourHost",
  moduleFormat: "commonjs",
  resources: ["entry.js"],
  sourceMap: false,
  runtimeContract: "jsbradge-jsenv-v1",
  supportedBackends: ["nodejs"],
  businessLogicOwner: "typescript",
};

function createGodotJsBehaviourHost(bridgeForHost, context) {
  return {
    snapshot: { instanceCount: 0, handles: [] },
    async dispatchEvent(event) {
      if (event.type === "godot.behaviour.start") {
        await bridgeForHost.call("typed.object.call", {
          target: "manager",
          method: "create_child_node",
          args: [vector3(1, 2, 3)],
        });
        context.recordEvent?.("contract-started", { handle: event.payload.handle });
        return { status: "started", handle: event.payload.handle };
      }
      return { status: "ignored" };
    },
  };
}

const logs = [];
const contextEvents = [];
const context = {
  ...createDefaultGodotBehaviourContext(bridge),
  recordEvent: (event, detail) => contextEvents.push({ event, detail }),
};
const backend = createNodeDevBackend({
  createGodotJsBehaviourHost,
  bridge,
  context,
  recordLog: log => logs.push(log),
});

await backend.initialize({ manifest });
await backend.loadBundle(manifest);
const result = await backend.dispatchBehaviourEvent({
  type: "godot.behaviour.start",
  payload: { className: "JSGameManager", handle: "manager" },
});

assert.equal(backend.descriptor.kind, "node-dev");
assert.equal(backend.descriptor.engine, "nodejs");
assert.equal(result.status, "started");
assert.equal(apiCalls[0].op, "typed.object.call");
assert.equal(logs[0].event, "contract-started");
assert.equal(contextEvents[0].event, "contract-started");
assert.deepEqual(contextEvents[0].detail, logs[0].detail);
assert.equal(backend.getSnapshot().backend.kind, "node-dev");

const unsupportedManifest = {
  ...manifest,
  supportedBackends: ["quickjs"],
};
const unsupportedBackend = createNodeDevBackend({
  createGodotJsBehaviourHost,
  bridge,
  context,
});

await assert.rejects(
  () => unsupportedBackend.initialize({ manifest: unsupportedManifest }),
  /supportedBackends must include nodejs/,
);
await assert.rejects(
  () => backend.loadBundle(unsupportedManifest),
  /supportedBackends must include nodejs/,
);

console.log("NodeDevBackend contract regression passed.");
