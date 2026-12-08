import assert from "node:assert/strict";
import { createDefaultGodotBehaviourContext } from "../dist/js-core/index.js";

const previousNamespace = globalThis.__godottsxTypedGodot;

try {
  const nativeCalls = [];
  const nativeObject = {
    getInstanceId() {
      return 73;
    },
    call() {},
    __godottsxCallById(methodId, ...args) {
      nativeCalls.push({ methodId, args });
      return 91;
    },
    free() {},
  };

  globalThis.__godottsxTypedGodot = {
    directNativeObjectInstances: true,
    Node3D: class Node3D {
      constructor() {
        return nativeObject;
      }
    },
    constructObject() {
      throw new Error("direct class constructor must be preferred");
    },
    callSingletonTypedMethod() {},
    callStaticTypedMethod() {},
    callUtilityFunction() {},
    callBuiltinMethod() {},
    callStaticBuiltinMethod() {},
  };

  const context = createDefaultGodotBehaviourContext();
  assert.equal(context.typedBridge.directNativeObjectInstances, true);
  const node = context.typedBridge.constructObject(1002, "Node3D");
  assert.strictEqual(node, nativeObject);
  assert.equal(node.__godottsxCallById(3000), 91);
  assert.deepEqual(nativeCalls, [{ methodId: 3000, args: [] }]);

  globalThis.__godottsxTypedGodot = { directNativeObjectInstances: true };
  const malformed = createDefaultGodotBehaviourContext();
  assert.throws(
    () => malformed.typedBridge.constructObject(1002, "Node3D"),
    /JSB_METHOD_NOT_BOUND/,
  );
} finally {
  if (previousNamespace === undefined) delete globalThis.__godottsxTypedGodot;
  else globalThis.__godottsxTypedGodot = previousNamespace;
}

console.log("Native BehaviourContext direct bridge regression passed.");
