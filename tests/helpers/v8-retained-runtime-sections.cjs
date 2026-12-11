"use strict";

// Derive short diagnostic workloads from the staged benchmark entry, leaving its SDK untouched.
const assert = require("node:assert/strict");
const ts = require("typescript");

function once(source, from, to) {
  assert.equal(source.split(from).length, 2, from);
  return source.replace(from, () => to);
}

// This function is installed inside the benchmark module for an untimed coverage process.
function profilePackedReturn(scenario, route, count) {
  setGodotRuntimeBridge(createGlobalTypedBindingBridge(globalThis));
  if (route === "signal") {
    const node = new Node3D();
    let hits = 0;
    function observeNativeSignal() { ++hits; }
    try {
      node.connect("tree_exited", observeNativeSignal);
      for (let i = 0; i < count; ++i) node.emitSignal("tree_exited");
      return hits;
    } finally {
      node.disconnect("tree_exited", observeNativeSignal);
      node.free();
    }
  }
  const descriptor = createPackedDescriptors().find(d => d.name === scenario);
  const a = descriptor.create(), value = descriptor.value(3);
  try {
    a.push(value);
    let sum = 0;
    if (route === "read") {
      for (let i = 0; i < count; ++i) sum += descriptor.score(a.get(0));
    } else {
      for (let i = 0; i < count; ++i) { a.set(0, value); ++sum; }
    }
    return sum;
  } finally {
    a.dispose();
  }
}

function makeSectionEntry(source, mode = "sections") {
  if (mode === true) mode = "independent";
  const tree = ts.createSourceFile("staged-entry.js", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const functions = new Map();
  function collect(node) {
    if (ts.isFunctionDeclaration(node) && node.name) functions.set(node.name.text, node.getText(tree));
    ts.forEachChild(node, collect);
  }
  collect(tree);
  const cases = [], declarations = [];
  function add(name, iterations, run, hooks = "") {
    if (mode === "identity" && name !== "identity.getChild") return;
    if (mode === "independent" && !/^(?:identity|method|dict)\./.test(name)) return;
    if (mode === "controls" && !name.startsWith("control.")) return;
    cases.push(`{ name: ${JSON.stringify(name)}, iterations: ${iterations}, run: ${run}${hooks} }`);
  }
  add("identity.getChild", 100000, "runObjectIdentityCacheHit");
  add("method.getChildCount", 100000, "runMethodCall");
  if (mode === "controls") {
    add("control.jsArithmetic", 1000000, `function(_state, n) {
      let sum = 1;
      for (let i = 0; i < n; i++) sum = (Math.imul(sum, 1664525) + 1013904223) | 0;
      return sum;
    }`);
  }
  const dictionary = functions.get("runDictionaryCreateSetGetMutate");
  const brands = /"(?:jsbradge|godottsx)_benchmark_value"/g;
  assert.equal([...dictionary.matchAll(brands)].length, 5);
  for (const [tag, key] of Object.entries({ OldKey: '"jsbradge_benchmark_value"', NewKey: '"godottsx_benchmark_value"', IntKey: "5" })) {
    const name = "r17Dict" + tag;
    declarations.push(dictionary.replace("runDictionaryCreateSetGetMutate", name).replace(brands, key));
    add("dict." + tag, 10000, name, ", cleanup: cleanupDictionaryContainers");
  }
  add("dict.allocate", 10000, `function (state, iterations) {
    for (let i = 0; i < iterations; ++i) state.dictionaryContainers.push(new GodotDictionary());
    return state.dictionaryContainers.length;
  }`, ", cleanup: cleanupDictionaryContainers");
  for (const [type, value, field] of [
    ["Byte", "1", ""], ["Vector2", "new Vector2(1, 2)", ".x"],
    ["Vector3", "new Vector3(1, 2, 3)", ".x"], ["Vector4", "new Vector4(1, 2, 3, 4)", ".x"],
    ["Color", "new Color(1, 0, 0, 1)", ".r"],
  ]) {
    const hooks = `, prepare: function(s) {
      s.probeValue = ${value}; s.probeArray = new Packed${type}Array(); s.probeArray.push(s.probeValue);
    }, cleanup: function(s) { s.probeArray.dispose(); s.probeArray = null; s.probeValue = null; }`;
    add("read." + type, 30000, `function(s, n) {
      let sum = 0; const a = s.probeArray;
      for (let i = 0; i < n; ++i) sum += Number(a.get(0)${field});
      return sum;
    }`, hooks);
    add("write." + type, 30000, `function(s, n) {
      const a = s.probeArray, v = s.probeValue;
      for (let i = 0; i < n; ++i) a.set(0, v);
      return Number(a.get(0)${field});
    }`, hooks);
  }
  // Preserve each selected loop verbatim. Setup and disposal stay outside its timer.
  for (const [workload, prefix, fields, iterations] of [
    ["FrameMixed", "spec.operationsPerFrame.", ["methodCalls", "propertyGetSets", "basicValueAndBuiltinCalls",
      "signalEmits", "containerMutations", "objectIdentityLookups"], "CANONICAL_COMMERCIAL_WORKLOADS.frame_mixed.logicalFrames"],
    ["DataPipeline", "spec.", ["arrayMutationsPerRound", "dictionaryMutationsPerRound",
      "typedArrayPropertyRoundTripsPerRound", "packedArrayMutationsPerRound"], 60],
  ]) {
    const isFrame = workload === "FrameMixed";
    const originalName = "runCommercial" + workload;
    for (const selected of fields) {
      const name = "r17" + workload + "_" + selected;
      let body = once(functions.get(originalName), originalName, name);
      for (const field of fields) {
        if (field !== selected) body = once(body, "index < " + prefix + field + ";", "index < 0;");
      }
      if (!isFrame) body = once(body, "iterations !== spec.rounds", "iterations !== 60");
      if (isFrame && selected !== "signalEmits") {
        body = once(body, "const expectedSignals = iterations * spec.operationsPerFrame.signalEmits;", "const expectedSignals = 0;");
      }
      declarations.push(body);
      const hooks = `, prepare: prepareCommercial${workload}, cleanup: cleanupCommercial${workload}`;
      add((isFrame ? "frame." : "pipeline.") + selected, iterations, name, hooks);
      if (mode === "controls" && selected === "methodCalls") {
        const calls = "Number(node.getChildCount() === 0) + Number(node.isInsideTree())";
        add("control.methods512", iterations, name, hooks);
        for (const [suffix, from, to] of [
          ["oneReceiver", "const node = state.commercialFrameNodes[index & 511];\n      checksum",
            "const node = state.commercialFrameNodes[0];\n      checksum"],
          ["childCount", calls, "Number(node.getChildCount() === 0)"],
          ["insideTree", calls, "Number(node.isInsideTree())"],
        ]) {
          const control = name + "_" + suffix;
          declarations.push(once(once(body, name + "(", control + "("), from, to));
          add("control." + suffix, iterations, control, hooks);
        }
      }
      if (mode === "controls" && selected === "dictionaryMutationsPerRound") {
        add("control.stringKey", iterations, name, hooks);
        const control = name + "_integer";
        assert.equal(body.split('"value"').length - 1, 5);
        declarations.push(once(body, name + "(", control + "(").replaceAll('"value"', "5"));
        add("control.integerKey", iterations, control, hooks);
        const mapControl = name + "_map";
        const mapBody = once(body, "state.commercialDataDictionaries[index % spec.containerGroups]",
          "state.p11Maps[index % spec.containerGroups]");
        declarations.push(once(once(mapBody, name + "(", mapControl + "("), 'dictionary.erase("value")', 'dictionary.delete("value")'));
        add("control.jsMap", iterations, mapControl, `, prepare(s) {
          prepareCommercialDataPipeline(s);
          s.p11Maps = Array.from({ length: CANONICAL_COMMERCIAL_WORKLOADS.data_pipeline.containerGroups }, () => new Map());
        }, cleanup(s) { s.p11Maps = null; cleanupCommercialDataPipeline(s); }`);
      }
    }
  }
  const start = source.indexOf("  const SCENARIOS = [");
  const end = source.indexOf("  const DEFAULT_SCENARIO_NAMES =", start);
  assert.ok(start >= 0 && end > start);
  const changed = source.slice(0, start) + "root.r17ProfilePackedReturn = " + profilePackedReturn.toString() + ";\n" + declarations.join("\n") +
    "\n  const SCENARIOS = [\n" + cases.join(",\n") + "\n  ];\n" + source.slice(end);
  return once(once(changed, "const BENCHMARK_ROUNDS = 20;", "const BENCHMARK_ROUNDS = 12;"),
    "const BENCHMARK_WARMUP_ROUNDS = 20;", "const BENCHMARK_WARMUP_ROUNDS = 8;");
}

module.exports = { makeSectionEntry };
