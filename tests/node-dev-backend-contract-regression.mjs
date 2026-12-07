import assert from "node:assert/strict";
import { createNodeDevBackend } from "../dist/js-core/editor-dev.js";

const typedCalls = [];
const typedBridge = {
  constructObject() {
    throw new Error("node dev contract test does not construct objects");
  },
  callSingletonTypedMethod() {},
  callStaticTypedMethod() {},
  callUtilityFunction(functionId, args) {
    typedCalls.push({ functionId, args });
    return 17;
  },
  callBuiltinMethod() {},
  callStaticBuiltinMethod() {},
};

const manifest = {
  name: "contract-game",
  entry: "entry.js",
  factory: "createGodotJsBehaviourHost",
  moduleFormat: "commonjs",
  resources: ["entry.js"],
  sourceMap: false,
  runtimeContract: "godottsx-jsenv-v1",
  supportedBackends: ["nodejs"],
  businessLogicOwner: "typescript",
};

function createGodotJsBehaviourHost(context) {
  return {
    snapshot: { instanceCount: 0, handles: [] },
    async dispatchEvent(event) {
      if (event.type !== "godot.behaviour.start") return { status: "ignored" };
      const value = context.typedBridge.callUtilityFunction(101, [1, 2, 3]);
      context.recordEvent?.("contract-started", { value });
      return { status: "started", handle: String(event.payload.handle) };
    },
  };
}

const logs = [];
const contextEvents = [];
const backend = createNodeDevBackend({
  createGodotJsBehaviourHost,
  context: {
    typedBridge,
    recordEvent: (event, detail) => contextEvents.push({ event, detail }),
  },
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
assert.deepEqual(result, { status: "started", handle: "manager" });
assert.deepEqual(typedCalls, [{ functionId: 101, args: [1, 2, 3] }]);
assert.equal(logs[0].event, "contract-started");
assert.equal(contextEvents[0].event, "contract-started");
assert.deepEqual(contextEvents[0].detail, logs[0].detail);
assert.equal(backend.getSnapshot().backend.kind, "node-dev");

const unsupportedManifest = { ...manifest, supportedBackends: ["quickjs"] };
const unsupportedBackend = createNodeDevBackend({
  createGodotJsBehaviourHost,
  context: { typedBridge },
});
await assert.rejects(
  () => unsupportedBackend.initialize({ manifest: unsupportedManifest }),
  /supportedBackends must include nodejs/,
);
await assert.rejects(
  () => backend.loadBundle(unsupportedManifest),
  /supportedBackends must include nodejs/,
);

console.log("NodeDevBackend direct typed contract regression passed.");
