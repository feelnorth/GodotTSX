#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const {
  WORKLOAD_SCENARIO_NAMES,
  createWorkloadFunctionsSource,
  createWorkloadRuntimeConstantsSource,
  createWorkloadScenarioDefinitionsSource,
} = require("../tools/windows-v8-canonical-commercial/workload-runtime-source.cjs");
const {
  readCanonicalCommercialContract,
} = require("../tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs");
const {
  GODOTJS_COMMERCIAL_WORKLOAD_SCENARIOS,
} = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");
const {
  JSBRADGE_COMMERCIAL_WORKLOAD_SCENARIOS,
} = require("../tools/windows-v8-benchmark-core/jsbradge-runner.cjs");

const evidence = readCanonicalCommercialContract();
const constants = createWorkloadRuntimeConstantsSource();
const definitions = createWorkloadScenarioDefinitionsSource();
const godotjs = createWorkloadFunctionsSource("godotjs");
const jsbradge = createWorkloadFunctionsSource("jsbradge");

assert.deepEqual([...WORKLOAD_SCENARIO_NAMES], ["frame_mixed", "scene_churn", "data_pipeline"]);
assert.deepEqual([...GODOTJS_COMMERCIAL_WORKLOAD_SCENARIOS], [...WORKLOAD_SCENARIO_NAMES]);
assert.deepEqual([...JSBRADGE_COMMERCIAL_WORKLOAD_SCENARIOS], [...WORKLOAD_SCENARIO_NAMES]);
assert.match(constants, new RegExp(evidence.sha256, "u"));
assert.match(constants, /Object\.freeze/u);
assert.doesNotMatch(constants, /JSON\.parse/u);
for (const name of WORKLOAD_SCENARIO_NAMES) {
  assert.match(definitions, new RegExp(name, "u"));
}
assert.match(definitions, /commercialWorkload: true/u);
for (const source of [godotjs, jsbradge]) {
  assert.match(source, /prepareCommercialFrameMixed/u);
  assert.match(source, /runCommercialSceneChurn/u);
  assert.match(source, /prepareCommercialSceneChurn/u);
  assert.match(source, /runCommercialDataPipeline/u);
  assert.match(source, /object identity mismatch/u);
  assert.match(source, /signal checksum mismatch/u);
  assert.match(source, /removeChild|remove_child/u);
  assert.match(source, /TypedArray mismatch/u);
  assert.match(source, /commercialTypedPropertyOwner = new GraphEdit\(\)/u);
  assert.match(source, /commercialTypedPropertyOwner\.connections = state\.commercialTypedSource/u);
  assert.match(source, /commercialTypedPropertyOwner\.free\(\)/u);
  assert.doesNotMatch(source, /diagnosticGraphEdit/u);
  assert.match(source, /commercialChurnPersistentNodes/u);
  assert.match(source, /PackedStringArray/u);
  assert.match(source, /PackedVector3Array/u);
  assert.match(source, /PackedColorArray/u);
  assert.doesNotMatch(source, /JSON\.parse|call\(\s*["']/u);
  new Function(`${constants}\n${source}`);
}
assert.match(godotjs, /add_child/u);
assert.match(godotjs, /get_parent/u);
assert.match(godotjs, /push_back/u);
assert.match(jsbradge, /addChild/u);
assert.match(jsbradge, /getParent/u);
assert.match(jsbradge, /\.dispose\(\)/u);
assert.match(jsbradge, /commercialChurnCallable/u);
assert.match(jsbradge, /node\.connect\("tree_exited", state\.commercialChurnCallable\)/u);
assert.doesNotMatch(
  jsbradge,
  /node\.connect\("tree_exited", state\.signalCallback\)/u,
  "JsBradge scene_churn must use the pre-created Callable wrapper.",
);
for (const runnerSource of [
  require("node:fs").readFileSync(require("node:path").join(__dirname, "../tools/windows-v8-benchmark-core/godotjs-runner.cjs"), "utf8"),
  require("node:fs").readFileSync(require("node:path").join(__dirname, "../tools/windows-v8-benchmark-core/jsbradge-runner.cjs"), "utf8"),
]) {
  assert.match(runnerSource, /commercialTypedPropertyOwner: null/u);
}
const jsbradgeRunnerSource = require("node:fs").readFileSync(
  require("node:path").join(__dirname, "../tools/windows-v8-benchmark-core/jsbradge-runner.cjs"),
  "utf8",
);
assert.match(jsbradgeRunnerSource, /commercialChurnCallable: null/u);
assert.match(jsbradgeRunnerSource, /CallableVariant\.create\(state\.signalCallback\)/u);
assert.match(jsbradgeRunnerSource, /commercialChurnCallable\.dispose\(\)/u);

const frame = evidence.contract.commercialWorkloads.find(item => item.id === "frame_mixed");
assert.equal(frame.persistentNativeWrappers, 512);
assert.equal(frame.logicalFrames, 600);
assert.equal(frame.operationsPerFrame.methodCalls, 1024);
assert.equal(frame.operationsPerFrame.propertyGetSets, 512);
assert.equal(frame.operationsPerFrame.basicValueAndBuiltinCalls, 256);
assert.equal(frame.operationsPerFrame.signalEmits, 64);
assert.equal(frame.operationsPerFrame.containerMutations, 256);
assert.equal(frame.operationsPerFrame.objectIdentityLookups, 32);

const churn = evidence.contract.commercialWorkloads.find(item => item.id === "scene_churn");
assert.equal(churn.persistentNodes, 256);
assert.equal(churn.explicitGcPerCycle, false);
assert.equal(churn.gcBoundary, "excluded-from-timed-workload-no-equivalent-safe-reentrant-hook");

const pipeline = evidence.contract.commercialWorkloads.find(item => item.id === "data_pipeline");
assert.equal(pipeline.containerGroups, 256);
assert.equal(pipeline.typedArrayPropertyRoundTripsPerRound, 128);
assert.deepEqual(pipeline.packedArrayCodecDistribution, {
  byte: 32,
  string: 32,
  vector3: 32,
  color: 32,
});

console.log("Windows V8 canonical 三类商业负载静态生成回归通过。");
