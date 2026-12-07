"use strict";

const assert = require("node:assert/strict");
const {
  readCanonicalCommercialContract,
} = require("./mechanism-family-contract.cjs");

const contractEvidence = readCanonicalCommercialContract();
const WORKLOAD_SCENARIO_NAMES = Object.freeze(
  contractEvidence.contract.commercialWorkloads.map(item => item.id),
);

function createWorkloadRuntimeConstantsSource() {
  const workloads = Object.fromEntries(
    contractEvidence.contract.commercialWorkloads.map(item => [item.id, item]),
  );
  return [
    `const CANONICAL_WORKLOAD_CONTRACT_SHA256 = ${JSON.stringify(contractEvidence.sha256)};`,
    `const CANONICAL_COMMERCIAL_WORKLOADS = Object.freeze(${JSON.stringify(workloads)});`,
    `const CANONICAL_COMMERCIAL_WORKLOAD_IDS = new Set(${JSON.stringify(WORKLOAD_SCENARIO_NAMES)});`,
  ].join("\n");
}

function createWorkloadScenarioDefinitionsSource() {
  return [
    "{ name: \"frame_mixed\", iterations: CANONICAL_COMMERCIAL_WORKLOADS.frame_mixed.logicalFrames, prepare: prepareCommercialFrameMixed, run: runCommercialFrameMixed, cleanup: cleanupCommercialFrameMixed, commercialWorkload: true },",
    "{ name: \"scene_churn\", iterations: CANONICAL_COMMERCIAL_WORKLOADS.scene_churn.cycles, prepare: prepareCommercialSceneChurn, run: runCommercialSceneChurn, cleanup: cleanupCommercialSceneChurn, commercialWorkload: true },",
    "{ name: \"data_pipeline\", iterations: CANONICAL_COMMERCIAL_WORKLOADS.data_pipeline.rounds, prepare: prepareCommercialDataPipeline, run: runCommercialDataPipeline, cleanup: cleanupCommercialDataPipeline, commercialWorkload: true },",
  ].join("\n");
}

function createWorkloadFunctionsSource(style) {
  assert.ok(style === "godotjs" || style === "godottsx", `unsupported workload API style: ${style}`);
  const api = style === "godotjs"
    ? {
        addChild: "add_child",
        removeChild: "remove_child",
        getParent: "get_parent",
        getChildCount: "get_child_count",
        isInsideTree: "is_inside_tree",
        processMode: "process_mode",
        emitSignal: "emit_signal",
        connect: "connect",
        disconnect: "disconnect",
        isConnected: "is_connected",
        ArrayType: "GArray",
        arrayPush: "push_back",
        arrayLength: "size()",
        DictionaryType: "GDictionary",
        packedPush: "push_back",
        disposeContainer: "",
        typedLength: "size()",
        disposeTypedResult: "",
      }
    : {
        addChild: "addChild",
        removeChild: "removeChild",
        getParent: "getParent",
        getChildCount: "getChildCount",
        isInsideTree: "isInsideTree",
        processMode: "processMode",
        emitSignal: "emitSignal",
        connect: "connect",
        disconnect: "disconnect",
        isConnected: "isConnected",
        ArrayType: "GodotArray",
        arrayPush: "push",
        arrayLength: "length",
        DictionaryType: "GodotDictionary",
        packedPush: "push",
        disposeContainer: ".dispose()",
        typedLength: "length",
        disposeTypedResult: ".dispose()",
      };
  const sceneChurnSignalExpression = style === "godotjs"
    ? "state.signalCallable"
    : "state.commercialChurnCallable";
  return String.raw`
function prepareCommercialFrameMixed(state) {
  cleanupCommercialFrameMixed(state);
  const spec = CANONICAL_COMMERCIAL_WORKLOADS.frame_mixed;
  for (let index = 0; index < spec.persistentNativeWrappers; index += 1) {
    const node = new Node3D();
    state.rootNode.${api.addChild}(node);
    state.commercialFrameNodes.push(node);
  }
  state.commercialFrameArray = new ${api.ArrayType}();
  state.commercialFrameDictionary = new ${api.DictionaryType}();
  state.commercialFramePacked = new PackedByteArray();
  if (!state.rootNode.${api.isConnected}("tree_exited", ${style === "godotjs" ? "state.signalCallable" : "state.signalCallback"})) {
    state.rootNode.${api.connect}("tree_exited", ${style === "godotjs" ? "state.signalCallable" : "state.signalCallback"});
    state.commercialFrameSignalConnected = true;
  }
}

function runCommercialFrameMixed(state, iterations) {
  const spec = CANONICAL_COMMERCIAL_WORKLOADS.frame_mixed;
  if (iterations !== spec.logicalFrames || state.commercialFrameNodes.length !== spec.persistentNativeWrappers) {
    throw new Error("frame_mixed contract scale mismatch");
  }
  let checksum = 0;
  const signalBefore = state.signalCallbackInvocationCount;
  for (let frame = 0; frame < iterations; frame += 1) {
    for (let index = 0; index < spec.operationsPerFrame.methodCalls; index += 1) {
      const node = state.commercialFrameNodes[index & 511];
      checksum = (checksum + Number(node.${api.getChildCount}() === 0) + Number(node.${api.isInsideTree}())) | 0;
    }
    for (let index = 0; index < spec.operationsPerFrame.propertyGetSets; index += 1) {
      const node = state.commercialFrameNodes[index & 511];
      node.${api.processMode} = (frame + index) & 1 ? 3 : 0;
      checksum = (checksum + Number(node.${api.processMode})) | 0;
    }
    for (let index = 0; index < spec.operationsPerFrame.basicValueAndBuiltinCalls; index += 1) {
      const normalized = state.vector.normalized();
      checksum = (checksum + Math.round(Number(state.vector.dot(normalized)))) | 0;
    }
    for (let index = 0; index < spec.operationsPerFrame.signalEmits; index += 1) {
      state.rootNode.${api.emitSignal}("tree_exited");
    }
    for (let index = 0; index < spec.operationsPerFrame.containerMutations; index += 1) {
      const kind = index % 3;
      if (kind === 0) {
        state.commercialFrameArray.clear();
        state.commercialFrameArray.${api.arrayPush}((frame + index) & 255);
        checksum = (checksum + Number(state.commercialFrameArray.get(0))) | 0;
      } else if (kind === 1) {
        state.commercialFrameDictionary.set("value", (frame + index) & 255);
        checksum = (checksum + Number(state.commercialFrameDictionary.get("value"))) | 0;
        state.commercialFrameDictionary.erase("value");
      } else {
        state.commercialFramePacked.clear();
        state.commercialFramePacked.${api.packedPush}((frame + index) & 255);
        checksum = (checksum + Number(state.commercialFramePacked.get(0))) | 0;
      }
    }
    for (let index = 0; index < spec.operationsPerFrame.objectIdentityLookups; index += 1) {
      const parent = state.commercialFrameNodes[(frame + index) & 511].${api.getParent}();
      if (parent !== state.rootNode) throw new Error("frame_mixed object identity mismatch");
      checksum = (checksum + 1) | 0;
    }
  }
  const expectedSignals = iterations * spec.operationsPerFrame.signalEmits;
  if (state.signalCallbackInvocationCount - signalBefore !== expectedSignals) {
    throw new Error("frame_mixed signal checksum mismatch");
  }
  return (checksum + expectedSignals) | 0;
}

function cleanupCommercialFrameMixed(state) {
  if (state.commercialFrameSignalConnected && state.rootNode.${api.isConnected}("tree_exited", ${style === "godotjs" ? "state.signalCallable" : "state.signalCallback"})) {
    state.rootNode.${api.disconnect}("tree_exited", ${style === "godotjs" ? "state.signalCallable" : "state.signalCallback"});
  }
  state.commercialFrameSignalConnected = false;
  for (const node of state.commercialFrameNodes) {
    if (node.${api.getParent}()) state.rootNode.${api.removeChild}(node);
    node.free();
  }
  state.commercialFrameNodes.length = 0;
  for (const key of ["commercialFrameArray", "commercialFrameDictionary", "commercialFramePacked"]) {
    const container = state[key];
    if (container) {
      container.clear();
      ${api.disposeContainer ? `container${api.disposeContainer};` : ""}
      state[key] = null;
    }
  }
}

function prepareCommercialSceneChurn(state) {
  cleanupCommercialSceneChurn(state);
  const spec = CANONICAL_COMMERCIAL_WORKLOADS.scene_churn;
  if (spec.explicitGcPerCycle !== false ||
      spec.gcBoundary !== "excluded-from-timed-workload-no-equivalent-safe-reentrant-hook") {
    throw new Error("scene_churn GC boundary mismatch");
  }
  for (let index = 0; index < spec.persistentNodes; index += 1) {
    const node = new Node3D();
    state.rootNode.${api.addChild}(node);
    state.commercialChurnPersistentNodes.push(node);
  }
}

function runCommercialSceneChurn(state, iterations) {
  const spec = CANONICAL_COMMERCIAL_WORKLOADS.scene_churn;
  if (iterations !== spec.cycles || state.commercialChurnPersistentNodes.length !== spec.persistentNodes) {
    throw new Error("scene_churn contract scale mismatch");
  }
  let checksum = 0;
  const signalBefore = state.signalCallbackInvocationCount;
  for (const node of state.commercialChurnPersistentNodes) {
    if (node.${api.getParent}() !== state.rootNode) throw new Error("scene_churn persistent identity mismatch");
    checksum = (checksum + 1) | 0;
  }
  for (let cycle = 0; cycle < iterations; cycle += 1) {
    for (let index = 0; index < spec.createdAttachedDetachedDestroyedPerCycle; index += 1) {
      const node = new Node3D();
      state.commercialChurnNodes.push(node);
      state.rootNode.${api.addChild}(node);
      if (node.${api.getParent}() !== state.rootNode) throw new Error("scene_churn parent identity mismatch");
      checksum = (checksum + 1) | 0;
      if (index < spec.signalConnectionsPerCycle) {
        node.${api.connect}("tree_exited", ${sceneChurnSignalExpression});
      }
      state.rootNode.${api.removeChild}(node);
      node.free();
      state.commercialChurnNodes.pop();
      checksum = (checksum + 1) | 0;
    }
  }
  const expectedSignals = iterations * spec.signalConnectionsPerCycle;
  if (state.signalCallbackInvocationCount - signalBefore !== expectedSignals) {
    throw new Error("scene_churn signal checksum mismatch");
  }
  return (checksum + expectedSignals) | 0;
}

function cleanupCommercialSceneChurn(state) {
  for (const node of state.commercialChurnNodes) {
    if (node.${api.getParent}()) state.rootNode.${api.removeChild}(node);
    node.free();
  }
  state.commercialChurnNodes.length = 0;
  for (const node of state.commercialChurnPersistentNodes) {
    if (node.${api.getParent}()) state.rootNode.${api.removeChild}(node);
    node.free();
  }
  state.commercialChurnPersistentNodes.length = 0;
}

function prepareCommercialDataPipeline(state) {
  cleanupCommercialDataPipeline(state);
  const spec = CANONICAL_COMMERCIAL_WORKLOADS.data_pipeline;
  for (let index = 0; index < spec.containerGroups; index += 1) {
    state.commercialDataArrays.push(new ${api.ArrayType}());
    state.commercialDataDictionaries.push(new ${api.DictionaryType}());
  }
  const packedCodecs = [];
  for (const [kind, count] of Object.entries(spec.packedArrayCodecDistribution)) {
    for (let index = 0; index < count; index += 1) packedCodecs.push(kind);
  }
  if (packedCodecs.length !== spec.packedArrayMutationsPerRound) {
    throw new Error("data_pipeline PackedArray codec distribution mismatch");
  }
  for (const kind of packedCodecs) {
    const packed = kind === "byte" ? new PackedByteArray()
      : kind === "string" ? new PackedStringArray()
      : kind === "vector3" ? new PackedVector3Array()
      : kind === "color" ? new PackedColorArray()
      : null;
    if (!packed) throw new Error("data_pipeline PackedArray codec unsupported");
    state.commercialDataPacked.push(packed);
    state.commercialDataPackedKinds.push(kind);
  }
  state.commercialTypedPropertyOwner = new GraphEdit();
  state.commercialTypedSource = new ${api.ArrayType}();
}

function runCommercialDataPipeline(state, iterations) {
  const spec = CANONICAL_COMMERCIAL_WORKLOADS.data_pipeline;
  if (iterations !== spec.rounds || state.commercialDataArrays.length !== spec.containerGroups ||
      state.commercialDataDictionaries.length !== spec.containerGroups ||
      state.commercialDataPacked.length !== spec.packedArrayMutationsPerRound ||
      state.commercialDataPackedKinds.length !== spec.packedArrayMutationsPerRound ||
      !state.commercialTypedPropertyOwner || !state.commercialTypedSource) {
    throw new Error("data_pipeline contract scale mismatch");
  }
  let checksum = 0;
  for (let round = 0; round < iterations; round += 1) {
    for (let index = 0; index < spec.arrayMutationsPerRound; index += 1) {
      const array = state.commercialDataArrays[index % spec.containerGroups];
      array.clear();
      array.${api.arrayPush}((round + index) & 255);
      array.set(0, Number(array.get(0)) + 1);
      checksum = (checksum + Number(array.get(0))) | 0;
    }
    for (let index = 0; index < spec.dictionaryMutationsPerRound; index += 1) {
      const dictionary = state.commercialDataDictionaries[index % spec.containerGroups];
      dictionary.set("value", (round + index) & 255);
      dictionary.set("value", Number(dictionary.get("value")) + 1);
      checksum = (checksum + Number(dictionary.get("value"))) | 0;
      dictionary.erase("value");
    }
    for (let index = 0; index < spec.typedArrayPropertyRoundTripsPerRound; index += 1) {
      state.commercialTypedPropertyOwner.connections = state.commercialTypedSource;
      const typed = state.commercialTypedPropertyOwner.connections;
      try {
        if (Number(typed.${api.typedLength}) !== 0) throw new Error("data_pipeline TypedArray mismatch");
        checksum = (checksum + 1) | 0;
      } finally {
        ${api.disposeTypedResult ? `typed${api.disposeTypedResult};` : ""}
      }
    }
    for (let index = 0; index < spec.packedArrayMutationsPerRound; index += 1) {
      const packed = state.commercialDataPacked[index];
      const kind = state.commercialDataPackedKinds[index];
      const base = (round + index) & 255;
      packed.clear();
      if (kind === "byte") {
        packed.${api.packedPush}(base);
        packed.set(0, (Number(packed.get(0)) + 1) & 255);
        checksum = (checksum + Number(packed.get(0))) | 0;
      } else if (kind === "string") {
        packed.${api.packedPush}("p" + base);
        packed.set(0, String(packed.get(0)) + "x");
        checksum = (checksum + String(packed.get(0)).length) | 0;
      } else if (kind === "vector3") {
        packed.${api.packedPush}(new Vector3(base, base + 1, base + 2));
        const value = packed.get(0);
        packed.set(0, new Vector3(Number(value.x) + 1, Number(value.y) + 1, Number(value.z) + 1));
        checksum = (checksum + Math.round(Number(packed.get(0).x))) | 0;
      } else if (kind === "color") {
        packed.${api.packedPush}(new Color(base / 255, 0.25, 0.5, 1));
        const value = packed.get(0);
        packed.set(0, new Color(Number(value.r), Number(value.g), Number(value.b), 0.5));
        const result = packed.get(0);
        checksum = (checksum + Math.round(Number(result.r) * 255) + Math.round(Number(result.a) * 2)) | 0;
      } else {
        throw new Error("data_pipeline PackedArray codec mismatch");
      }
    }
  }
  return checksum | 0;
}

function cleanupCommercialDataPipeline(state) {
  for (const collection of [state.commercialDataArrays, state.commercialDataDictionaries, state.commercialDataPacked]) {
    for (const container of collection) {
      container.clear();
      ${api.disposeContainer ? `container${api.disposeContainer};` : ""}
    }
    collection.length = 0;
  }
  state.commercialDataPackedKinds.length = 0;
  if (state.commercialTypedPropertyOwner) {
    state.commercialTypedPropertyOwner.free();
    state.commercialTypedPropertyOwner = null;
  }
  if (state.commercialTypedSource) {
    state.commercialTypedSource.clear();
    ${api.disposeContainer ? `state.commercialTypedSource${api.disposeContainer};` : ""}
    state.commercialTypedSource = null;
  }
}
`;
}

module.exports = {
  WORKLOAD_SCENARIO_NAMES,
  createWorkloadFunctionsSource,
  createWorkloadRuntimeConstantsSource,
  createWorkloadScenarioDefinitionsSource,
};
