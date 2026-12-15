#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  exportHostBPackage,
  inspectHostB,
  inspectSpeedReleaseRuntime,
  sha256File,
  stageRenamedHostA,
  verifyExecutableShaBeforeAndAfter,
  writeCSharpProjectScaffolding,
} = require("./host-b-config.cjs");
const {
  CSHARP_MANAGED_ARRAY_NOTE,
  CSHARP_WORKLOAD_DIFFERENT_NOTE,
  REFERENCE_SCENARIO_CATALOG,
  createCSharpReferenceRunnerSource,
  createGdscriptReferenceRunnerSource,
  createGodotTSXRecommendedHelpersTsSource,
} = require("./reference-scenarios-source.cjs");
const {
  createJsInterleaveClientSource,
  runInterleavedGroup,
} = require("../windows-v8-benchmark-core/interleaved-coordinator.cjs");
const {
  benchmarkSchedulingGdscript,
  shippingScenarioEntrySource,
} = require("../windows-v8-benchmark-core/godottsx-runner.cjs");
const {
  bootstrapGeometricMeanUpperBound,
  geometricMean,
} = require("../windows-v8-benchmark-core/statistics.cjs");
const {
  resolveWindowsSchedulingPolicy,
} = require("../windows-v8-benchmark-core/windows-process-scheduling.cjs");
const {
  syncBinariesAndEditor,
  runBundleOnce,
} = require("../godottsx-cli/godottsx-cli.cjs");
const {
  installWindowsEmbeddedRuntime,
  listPckEntries,
} = require("../../tests/helpers/windows-embedded-runtime.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultBaseDir = path.join(root, ".generated-checks", "windows-v8-section17", "reference-group");
const FORMAL_GROUP_COUNT = 5;

function extractNamedFunctionSource(sourceText, fnName) {
  const marker = `function ${fnName}(`;
  const start = sourceText.indexOf(marker);
  assert.ok(start >= 0, `Could not find ${marker}`);
  let braceStart = sourceText.indexOf("{", start);
  assert.ok(braceStart >= 0, `Could not find opening brace for ${fnName}`);
  let depth = 0;
  for (let i = braceStart; i < sourceText.length; i += 1) {
    const ch = sourceText[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return sourceText.slice(start, i + 1);
      }
    }
  }
  throw new Error(`Unbalanced braces while extracting ${fnName}`);
}

function buildGodotTSXReferenceWorkloadSource() {
  const raw = shippingScenarioEntrySource().replace(/\r\n/gu, "\n");
  const origTimingFn = extractNamedFunctionSource(raw, "runScenarioMeasurementRound");
  let src = raw;

  if (!src.includes("GODOTTSX_INTERLEAVE_PORT")) {
    assert.ok(src.includes("    Time,\n"), "Missing Time import in shippingScenarioEntrySource");
    src = src.replace("    Time,\n", "    OS,\n    StreamPeerTCP,\n    Time,\n");
    const clientHelper = createJsInterleaveClientSource("godottsx")
      .split("\n")
      .map((line) => (line ? `  ${line}` : ""))
      .join("\n");
    src = src.replace("  class WindowsV8Benchmark {", `${clientHelper}\n\n  class WindowsV8Benchmark {`);
    src = src.replace(
      "      setGodotRuntimeBridge(bridge);\n",
      [
        "      setGodotRuntimeBridge(bridge);",
        "      const interleave = context.nonTiming ? null : openInterleaveClient();",
        '      if (interleave) interleave.waitToken(0x53, "init-start");',
        "",
      ].join("\n"),
    );
    src = src.replace(
      /([ \t]*)const measurements = warmupScenariosInterleaved\(state, SCENARIOS\);\n[ \t]*const scenarios = measureScenariosInterleaved\(state, measurements\);\n[ \t]*return \{\n[ \t]*resources,/u,
      [
        "      if (interleave) interleave.sendByte(0x49);",
        "      const measurements = warmupScenariosInterleaved(state, SCENARIOS, interleave);",
        "      const scenarios = measureScenariosInterleaved(state, measurements, interleave);",
        "      return {",
        "        resources,",
        "        interleave,",
      ].join("\n"),
    );
    src = src.replace(
      "  function warmupScenariosInterleaved(state, scenarios) {",
      "  function warmupScenariosInterleaved(state, scenarios, interleave) {",
    );
    src = src.replace(
      "        runScenarioWarmup(state, measurement, warmup);",
      [
        '        if (interleave) interleave.waitToken(0x47, "warmup-step-go");',
        "        runScenarioWarmup(state, measurement, warmup);",
        "        if (interleave) interleave.sendStepDone(scenarios.indexOf(measurement.scenario));",
      ].join("\n"),
    );
    src = src.replace(
      "  function measureScenariosInterleaved(state, measurements) {",
      "  function measureScenariosInterleaved(state, measurements, interleave) {",
    );
    src = src.replace(
      "        runScenarioMeasurementRound(state, measurement, round);",
      [
        '        if (interleave) interleave.waitToken(0x47, "measure-step-go");',
        "        runScenarioMeasurementRound(state, measurement, round);",
        "        if (interleave) interleave.sendStepDone(SCENARIOS.indexOf(measurement.scenario));",
      ].join("\n"),
    );
    src = src.replace(
      "      () => cleanupSampleResources(pending.resources), \"shipping workload\");",
      [
        "      () => {",
        '        if (pending.interleave) pending.interleave.waitToken(0x43, "cleanup-go");',
        "        cleanupSampleResources(pending.resources);",
        "        if (pending.interleave) pending.interleave.finishAndClose();",
        '      }, "shipping workload");',
      ].join("\n"),
    );
  }

  // Allow multi-round untimed business verification in Reference Group admission
  if (!src.includes("context.untimedRounds")) {
    src = src.replace(
      "if (context.nonTiming) return { resources, results: runNonTimingRound(state, 0) };",
      [
        "if (context.nonTiming) {",
        "        const count = Math.max(1, Number(context.untimedRounds || 1));",
        "        const byScenario = SCENARIOS.map(s => ({ name: s.name, iterations: s.iterations, skipped: false, roundResults: [] }));",
        "        for (let r = 0; r < count; r += 1) {",
        "          const rr = runNonTimingRound(state, r);",
        "          for (let idx = 0; idx < rr.length; idx += 1) byScenario[idx].roundResults.push(rr[idx].observableResult);",
        "        }",
        "        for (const item of byScenario) item.observableResult = item.roundResults[0];",
        "        return { resources, results: byScenario };",
        "      }",
      ].join("\n"),
    );
    src = src.replace(
      "const pending = createSample({object: owner, nonTiming: nonTiming});",
      "const pending = createSample({object: owner, nonTiming: Boolean(nonTiming), untimedRounds: typeof nonTiming === 'number' ? nonTiming : 1});",
    );
  }

  const afterTimingFn = extractNamedFunctionSource(src, "runScenarioMeasurementRound");
  assert.equal(
    afterTimingFn,
    origTimingFn,
    "runScenarioMeasurementRound must remain byte-for-byte identical in Reference GodotTSX workload",
  );
  return src;
}

function buildGodotTSXRecommendedWorkloadSource() {
  const baseSrc = buildGodotTSXReferenceWorkloadSource();
  const origTimingFn = extractNamedFunctionSource(baseSrc, "runScenarioMeasurementRound");
  let src = baseSrc;

  const replaceFn = (fnName, replacementLines) => {
    const target = extractNamedFunctionSource(src, fnName);
    src = src.replace(target, replacementLines.join("\n"));
  };

  replaceFn("runVector3Write", [
    "function runVector3Write(state, iterations) {",
    "    return RecommendedPlainJsOps.vector3Write(state.rootNode, iterations);",
    "  }",
  ]);
  replaceFn("runBuiltinVectorMethod", [
    "function runBuiltinVectorMethod(state, iterations) {",
    "    return RecommendedPlainJsOps.builtinVectorMethod(state.vector, iterations);",
    "  }",
  ]);
  replaceFn("runPackedArrayCreateIndexReadWrite", [
    "function runPackedArrayCreateIndexReadWrite(state, iterations) {",
    "    if (!state.recPackedHold) state.recPackedHold = [];",
    "    return RecommendedPlainJsOps.runPackedManaged(state.activeScenarioName, state.recPackedHold, iterations);",
    "  }",
  ]);
  replaceFn("cleanupPackedContainers", [
    "function cleanupPackedContainers(state) {",
    "    if (state.recPackedHold) state.recPackedHold.length = 0;",
    "    for (const packed of state.packedContainers) {",
    "      packed.clear();",
    "      packed.dispose();",
    "    }",
    "    state.packedContainers.length = 0;",
    "  }",
  ]);
  replaceFn("prepareCommercialFrameMixed", [
    "function prepareCommercialFrameMixed(state) {",
    "  cleanupCommercialFrameMixed(state);",
    "  const spec = CANONICAL_COMMERCIAL_WORKLOADS.frame_mixed;",
    "  for (let index = 0; index < spec.persistentNativeWrappers; index += 1) {",
    "    const node = new Node3D();",
    "    state.rootNode.addChild(node);",
    "    state.commercialFrameNodes.push(node);",
    "  }",
    "  state.commercialFrameArray = new GodotArray();",
    "  state.commercialFrameDictionary = new GodotDictionary();",
    "  state.recFrameByteBuf = new Uint8Array(1);",
    '  if (!state.rootNode.isConnected("tree_exited", state.signalCallback)) {',
    '    state.rootNode.connect("tree_exited", state.signalCallback);',
    "    state.commercialFrameSignalConnected = true;",
    "  }",
    "}",
  ]);
  replaceFn("runCommercialFrameMixed", [
    "function runCommercialFrameMixed(state, iterations) {",
    "  const spec = CANONICAL_COMMERCIAL_WORKLOADS.frame_mixed;",
    "  if (iterations !== spec.logicalFrames || state.commercialFrameNodes.length !== spec.persistentNativeWrappers) {",
    '    throw new Error("frame_mixed contract scale mismatch");',
    "  }",
    "  return RecommendedPlainJsOps.runFrameMixed(",
    "    state.rootNode,",
    "    state.commercialFrameNodes,",
    "    state.vector,",
    "    state.commercialFrameArray,",
    "    state.commercialFrameDictionary,",
    "    state.recFrameByteBuf,",
    "    function () { return state.signalCallbackInvocationCount; },",
    "    iterations,",
    "  );",
    "}",
  ]);
  replaceFn("cleanupCommercialFrameMixed", [
    "function cleanupCommercialFrameMixed(state) {",
    '  if (state.commercialFrameSignalConnected && state.rootNode.isConnected("tree_exited", state.signalCallback)) {',
    '    state.rootNode.disconnect("tree_exited", state.signalCallback);',
    "  }",
    "  state.commercialFrameSignalConnected = false;",
    "  for (const node of state.commercialFrameNodes) {",
    "    if (node.getParent()) state.rootNode.removeChild(node);",
    "    node.free();",
    "  }",
    "  state.commercialFrameNodes.length = 0;",
    '  for (const key of ["commercialFrameArray", "commercialFrameDictionary", "commercialFramePacked"]) {',
    "    const container = state[key];",
    "    if (container) {",
    "      container.clear();",
    "      container.dispose();",
    "      state[key] = null;",
    "    }",
    "  }",
    "  state.recFrameByteBuf = null;",
    "}",
  ]);
  replaceFn("prepareCommercialDataPipeline", [
    "function prepareCommercialDataPipeline(state) {",
    "  cleanupCommercialDataPipeline(state);",
    "  const spec = CANONICAL_COMMERCIAL_WORKLOADS.data_pipeline;",
    "  for (let index = 0; index < spec.containerGroups; index += 1) {",
    "    state.commercialDataArrays.push(new GodotArray());",
    "    state.commercialDataDictionaries.push(new GodotDictionary());",
    "  }",
    "  state.recDpManaged = RecommendedPlainJsOps.prepareDataPipelineManaged();",
    "  state.commercialTypedPropertyOwner = new GraphEdit();",
    "  state.commercialTypedSource = new GodotArray();",
    "}",
  ]);
  replaceFn("runCommercialDataPipeline", [
    "function runCommercialDataPipeline(state, iterations) {",
    "  const spec = CANONICAL_COMMERCIAL_WORKLOADS.data_pipeline;",
    "  if (iterations !== spec.rounds || state.commercialDataArrays.length !== spec.containerGroups ||",
    "      state.commercialDataDictionaries.length !== spec.containerGroups ||",
    "      !state.recDpManaged || !state.commercialTypedPropertyOwner || !state.commercialTypedSource) {",
    '    throw new Error("data_pipeline contract scale mismatch");',
    "  }",
    "  return RecommendedPlainJsOps.runDataPipeline(",
    "    state.commercialDataArrays,",
    "    state.commercialDataDictionaries,",
    "    state.commercialTypedPropertyOwner,",
    "    state.commercialTypedSource,",
    "    state.recDpManaged,",
    "    iterations,",
    "  );",
    "}",
  ]);
  replaceFn("cleanupCommercialDataPipeline", [
    "function cleanupCommercialDataPipeline(state) {",
    "  for (const collection of [state.commercialDataArrays, state.commercialDataDictionaries, state.commercialDataPacked]) {",
    "    for (const container of collection) {",
    "      container.clear();",
    "      container.dispose();",
    "    }",
    "    collection.length = 0;",
    "  }",
    "  state.commercialDataPackedKinds.length = 0;",
    "  state.recDpManaged = null;",
    "  if (state.commercialTypedPropertyOwner) {",
    "    state.commercialTypedPropertyOwner.free();",
    "    state.commercialTypedPropertyOwner = null;",
    "  }",
    "  if (state.commercialTypedSource) {",
    "    state.commercialTypedSource.clear();",
    "    state.commercialTypedSource.dispose();",
    "    state.commercialTypedSource = null;",
    "  }",
    "}",
  ]);

  const afterTimingFn = extractNamedFunctionSource(src, "runScenarioMeasurementRound");
  assert.equal(
    afterTimingFn,
    origTimingFn,
    "runScenarioMeasurementRound must remain byte-for-byte identical in Recommended GodotTSX workload",
  );
  return src;
}

async function stageReferenceTargets(stageRoot) {
  fs.mkdirSync(stageRoot, { recursive: true });
  const hostA = stageRenamedHostA(path.join(stageRoot, "hosts"));
  const hostB = inspectHostB({ verifyArchivesSha512: false });
  const runtime = inspectSpeedReleaseRuntime();

  // 1. GDScript project (shared source for Host A --path and Host B exported package)
  const gdProjectDir = path.join(stageRoot, "gdscript-project");
  const gdExportDir = path.join(stageRoot, "hostb-gdscript-export");
  fs.rmSync(gdProjectDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(gdProjectDir, ".godot"), { recursive: true });
  fs.writeFileSync(
    path.join(gdProjectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      'config/name="Section17ReferenceGdscript"',
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(gdProjectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");
  fs.writeFileSync(
    path.join(gdProjectDir, "main.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      '[ext_resource type="Script" path="res://reference_runner.gd" id="1"]',
      '[node name="Main" type="Node"]',
      'script = ExtResource("1")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(gdProjectDir, "reference_runner.gd"),
    createGdscriptReferenceRunnerSource(),
    "utf8",
  );
  const hostBGdscript = exportHostBPackage({
    hostB,
    projectDir: gdProjectDir,
    exportDir: gdExportDir,
    exeBaseName: "HostBRefGdscript",
  });

  // 2. C# project (Host B only)
  const csAssemblyName = "Sec17RefCSharp";
  const csProjectDir = path.join(stageRoot, "csharp-project");
  const csExportDir = path.join(stageRoot, "hostb-csharp-export");
  fs.rmSync(csProjectDir, { recursive: true, force: true });
  writeCSharpProjectScaffolding(csProjectDir, csAssemblyName, hostB.nupkgDir);
  fs.writeFileSync(
    path.join(csProjectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      `config/name="${csAssemblyName}"`,
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6", "C#")',
      "",
      "[dotnet]",
      `project/assembly_name="${csAssemblyName}"`,
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(csProjectDir, "main.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      '[ext_resource type="Script" path="res://ReferenceRunner.cs" id="1"]',
      '[node name="Main" type="Node"]',
      'script = ExtResource("1")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(csProjectDir, "ReferenceRunner.cs"),
    createCSharpReferenceRunnerSource(),
    "utf8",
  );
  const hostBCSharp = exportHostBPackage({
    hostB,
    projectDir: csProjectDir,
    exportDir: csExportDir,
    exeBaseName: "HostBRefCSharp",
    isCSharp: true,
    assemblyName: csAssemblyName,
  });

  // 3. GodotTSX speed release project (runs via Host A --path + launch-scene.gd, AND exported onto Host B)
  const tsxProjectDir = path.join(stageRoot, "godottsx-project");
  const tsxExportDir = path.join(stageRoot, "hostb-godottsx-export");
  fs.rmSync(tsxProjectDir, { recursive: true, force: true });
  fs.mkdirSync(tsxProjectDir, { recursive: true });
  fs.writeFileSync(
    path.join(tsxProjectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      'config/name="Section17ReferenceGodotTSX"',
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxProjectDir, "main.tscn"),
    [
      "[gd_scene load_steps=3 format=3]",
      '[ext_resource type="Script" path="res://driver.gd" id="1"]',
      '[ext_resource type="Script" path="res://ReferenceTSXCase.ts" id="2"]',
      '[node name="Main" type="Node"]',
      'script = ExtResource("1")',
      '[node name="BenchmarkScriptedNode" type="Node3D" parent="."]',
      'script = ExtResource("2")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxProjectDir, "launch_main.gd"),
    [
      "extends SceneTree",
      "func _initialize() -> void:",
      '\tcall_deferred("_go")',
      "func _go() -> void:",
      '\tvar err := change_scene_to_file("res://main.tscn")',
      "\tif err != OK:",
      "\t\tpush_error(error_string(err))",
      "\t\tquit(1)",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxProjectDir, "driver.gd"),
    [
      "extends Node",
      "",
      "func _resolve_godottsx_runtime() -> Object:",
      "\tfor i in range(Engine.get_script_language_count()):",
      "\t\tvar lang = Engine.get_script_language(i)",
      '\t\tif lang != null and lang.has_method("get_default_runtime"):',
      '\t\t\treturn lang.call("get_default_runtime")',
      "\treturn null",
      "",
      "func _ready() -> void:",
      '\tcall_deferred("_execute")',
      "",
      "func _execute() -> void:",
      '\tvar mode: String = OS.get_environment("SEC17_REF_MODE")',
      '\tvar out_path: String = OS.get_environment("SEC17_REF_OUTPUT")',
      '\tif out_path.is_empty() or (mode != "untimed" and mode != "formal"):',
      "\t\tget_tree().quit(2)",
      "\t\treturn",
      "\tvar pre: Dictionary = _capture_windows_process_scheduling(true)",
      "\tif pre.is_empty():",
      "\t\tget_tree().quit(5)",
      "\t\treturn",
      '\tvar untimed_rounds: int = max(1, int(OS.get_environment("SEC17_REF_UNTIMED_ROUNDS")) if OS.get_environment("SEC17_REF_UNTIMED_ROUNDS") != "" else 2)',
      '\tvar arg = untimed_rounds if mode == "untimed" else false',
      '\tvar raw_json = $BenchmarkScriptedNode.call("runCases", arg)',
      "\tvar result = JSON.parse_string(str(raw_json))",
      '\tif not result is Dictionary or not result.has("scenarios"):',
      '\t\tpush_error("Missing GodotTSX reference scenarios result")',
      "\t\tget_tree().quit(3)",
      "\t\treturn",
      "\tvar rt: Object = _resolve_godottsx_runtime()",
      '\tvar health: Dictionary = rt.call("get_runtime_health") if rt != null else {}',
      '\tvar cdp: Dictionary = rt.call("get_cdp_inspector_status") if rt != null else {}',
      '\tvar v8_info: Dictionary = health.get("quickjs", {})',
      '\tresult["engine"] = "godottsx"',
      '\tresult["bindingProfile"] = "speed"',
      '\tresult["mode"] = mode',
      '\tresult["processId"] = OS.get_process_id()',
      '\tresult["debugBuild"] = OS.is_debug_build()',
      '\tresult["cdpActive"] = bool(cdp.get("active", false))',
      '\tresult["debugHook"] = bool(v8_info.get("v8InspectorDebugHook", {}).get("enabled", false))',
      '\tresult["jsEngineVersion"] = String(v8_info.get("version", v8_info.get("engineVersion", "")))',
      '\tresult["godotVersion"] = String(Engine.get_version_info().get("string", ""))',
      '\tresult["processScheduling"] = {"pre": pre, "post": _capture_windows_process_scheduling(false)}',
      "\tvar f := FileAccess.open(out_path, FileAccess.WRITE)",
      "\tif f == null:",
      "\t\tget_tree().quit(4)",
      "\t\treturn",
      '\tf.store_string(JSON.stringify(result, "  "))',
      "\tf.close()",
      "\tget_tree().quit(0)",
      "",
      benchmarkSchedulingGdscript(),
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxProjectDir, "ReferenceTSXCase.ts"),
    [
      "// @ts-nocheck",
      'import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";',
      `const runWork = ${buildGodotTSXReferenceWorkloadSource()};`,
      '@gdclass({ name: "ReferenceTSXCase", base: "Node3D" })',
      "export class ReferenceTSXCase extends GodotBehaviour<Node3D> {",
      "  runCases(nonTimingOrRounds: boolean | number): string {",
      "    return JSON.stringify(runWork(this.getNativeNode<Node3D>(), nonTimingOrRounds));",
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  const manifestRel = "addons/godottsx_runtime/godottsx_runtime.gdextension";
  fs.mkdirSync(path.dirname(path.join(tsxProjectDir, manifestRel)), { recursive: true });
  fs.copyFileSync(path.join(root, "godot-js-bridge-demo", manifestRel), path.join(tsxProjectDir, manifestRel));
  fs.mkdirSync(path.join(tsxProjectDir, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(tsxProjectDir, ".godot/extension_list.cfg"), `res://${manifestRel}\n`, "utf8");
  fs.writeFileSync(path.join(tsxProjectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");

  syncBinariesAndEditor(tsxProjectDir, "speed");
  await runBundleOnce(tsxProjectDir, { profile: "speed", release: true, sourcemap: false, silent: true });
  assert.equal(
    sha256File(path.join(tsxProjectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll")),
    runtime.sha256,
  );

  const hostBGodotTSX = exportHostBPackage({
    hostB,
    projectDir: tsxProjectDir,
    exportDir: tsxExportDir,
    exeBaseName: "HostBRefGodotTSX",
    includeFilter: "bundle/**,*.ts,addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
    excludeFilter:
      "addons/godottsx_editor/**,addons/godottsx_runtime/bin/windows/debug/**,addons/godottsx_runtime/bin/**/*.lib,addons/godottsx_runtime/bin/**/*.exp",
  });
  const embedded = installWindowsEmbeddedRuntime(tsxProjectDir, tsxExportDir);
  assert.equal(embedded.sha256, runtime.sha256);
  const pckEntries = listPckEntries(hostBGodotTSX.exportPckPath);
  assert.ok(pckEntries.some((entry) => entry.path === "bundle/entry.js"));

  // 4. GodotTSX speed release "推荐写法" (plain JS in V8, 0 AOT; default release vector scalarization + TypedArray/defineStruct)
  const tsxRecProjectDir = path.join(stageRoot, "godottsx-recommended-project");
  const tsxRecExportDir = path.join(stageRoot, "hostb-godottsx-recommended-export");
  fs.rmSync(tsxRecProjectDir, { recursive: true, force: true });
  fs.mkdirSync(tsxRecProjectDir, { recursive: true });
  fs.writeFileSync(
    path.join(tsxRecProjectDir, "project.godot"),
    fs.readFileSync(path.join(tsxProjectDir, "project.godot"), "utf8").replace(
      'config/name="Section17ReferenceGodotTSX"',
      'config/name="Section17ReferenceGodotTSXRecommended"',
    ),
    "utf8",
  );
  fs.copyFileSync(path.join(tsxProjectDir, "launch_main.gd"), path.join(tsxRecProjectDir, "launch_main.gd"));
  fs.writeFileSync(
    path.join(tsxRecProjectDir, "driver.gd"),
    fs.readFileSync(path.join(tsxProjectDir, "driver.gd"), "utf8").replace(
      'result["engine"] = "godottsx"',
      'result["engine"] = "godottsx-recommended"',
    ),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxRecProjectDir, "main.tscn"),
    [
      "[gd_scene load_steps=3 format=3]",
      '[ext_resource type="Script" path="res://driver.gd" id="1"]',
      '[ext_resource type="Script" path="res://ReferenceTSXRecommendedCase.ts" id="2"]',
      '[node name="Main" type="Node"]',
      'script = ExtResource("1")',
      '[node name="BenchmarkScriptedNode" type="Node3D" parent="."]',
      'script = ExtResource("2")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxRecProjectDir, "recommended_helpers.ts"),
    createGodotTSXRecommendedHelpersTsSource(),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxRecProjectDir, "ReferenceTSXRecommendedCase.ts"),
    [
      "// @ts-nocheck",
      'import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";',
      'import * as RecommendedPlainJsOps from "./recommended_helpers";',
      `const runWork = ${buildGodotTSXRecommendedWorkloadSource()};`,
      '@gdclass({ name: "ReferenceTSXRecommendedCase", base: "Node3D" })',
      "export class ReferenceTSXRecommendedCase extends GodotBehaviour<Node3D> {",
      "  runCases(nonTimingOrRounds: boolean | number): string {",
      "    return JSON.stringify(runWork(this.getNativeNode<Node3D>(), nonTimingOrRounds));",
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.mkdirSync(path.dirname(path.join(tsxRecProjectDir, manifestRel)), { recursive: true });
  fs.copyFileSync(path.join(root, "godot-js-bridge-demo", manifestRel), path.join(tsxRecProjectDir, manifestRel));
  fs.mkdirSync(path.join(tsxRecProjectDir, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(tsxRecProjectDir, ".godot/extension_list.cfg"), `res://${manifestRel}\n`, "utf8");
  fs.writeFileSync(path.join(tsxRecProjectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");

  syncBinariesAndEditor(tsxRecProjectDir, "speed");
  await runBundleOnce(tsxRecProjectDir, { profile: "speed", release: true, sourcemap: false, silent: true });
  assert.equal(
    sha256File(path.join(tsxRecProjectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll")),
    runtime.sha256,
  );
  const recBundledJs = ["bundle/entry.js", "bundle/recommended_helpers.js"]
    .map((rel) => path.join(tsxRecProjectDir, rel))
    .filter((p) => fs.existsSync(p))
    .map((p) => fs.readFileSync(p, "utf8"))
    .join("\n");
  assert.ok(recBundledJs.includes("sv3"), "Expected release vector scalarization (sv3) in recommended plain-JS bundle");
  assert.ok(recBundledJs.includes("_jbv"), "Expected defineStruct cursor compile-time inlining (_jbv) in recommended plain-JS bundle");
  assert.equal(fs.existsSync(path.join(tsxRecProjectDir, ".godottsx/aot-provenance")), false, "Recommended plain-JS target must not compile AOT");

  const hostBGodotTSXRec = exportHostBPackage({
    hostB,
    projectDir: tsxRecProjectDir,
    exportDir: tsxRecExportDir,
    exeBaseName: "HostBRefGodotTSXRecommended",
    includeFilter: "bundle/**,*.ts,addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
    excludeFilter:
      "addons/godottsx_editor/**,addons/godottsx_runtime/bin/windows/debug/**,addons/godottsx_runtime/bin/**/*.lib,addons/godottsx_runtime/bin/**/*.exp",
  });
  const embeddedRec = installWindowsEmbeddedRuntime(tsxRecProjectDir, tsxRecExportDir);
  assert.equal(embeddedRec.sha256, runtime.sha256);
  const recPckEntries = listPckEntries(hostBGodotTSXRec.exportPckPath);
  assert.ok(recPckEntries.some((entry) => entry.path === "bundle/entry.js"));

  return {
    hostA,
    hostB,
    runtime,
    targets: {
      "host-a": {
        hostId: "host-a",
        expectedHostSha256: hostA.sha256,
        godottsx: {
          command: hostA.renamedPath,
          args: ["--headless", "--path", tsxProjectDir, "--script", "res://launch_main.gd"],
          cwd: tsxProjectDir,
          expectedHostSha256: hostA.sha256,
          runtimeDllPath: path.join(tsxProjectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
        },
        "godottsx-recommended": {
          command: hostA.renamedPath,
          args: ["--headless", "--path", tsxRecProjectDir, "--script", "res://launch_main.gd"],
          cwd: tsxRecProjectDir,
          expectedHostSha256: hostA.sha256,
          runtimeDllPath: path.join(tsxRecProjectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
        },
        gdscript: {
          command: hostA.renamedPath,
          args: ["--headless", "--path", gdProjectDir, "--script", "res://launch_gd.gd"],
          cwd: gdProjectDir,
          expectedHostSha256: hostA.sha256,
        },
      },
      "host-b": {
        hostId: "host-b",
        expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
        godottsx: {
          command: hostBGodotTSX.exportExePath,
          args: ["--headless"],
          cwd: hostBGodotTSX.exportDir,
          expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
          pckSha256: hostBGodotTSX.exportPckSha256,
          runtimeDllPath: path.join(hostBGodotTSX.exportDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
        },
        "godottsx-recommended": {
          command: hostBGodotTSXRec.exportExePath,
          args: ["--headless"],
          cwd: hostBGodotTSXRec.exportDir,
          expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
          pckSha256: hostBGodotTSXRec.exportPckSha256,
          runtimeDllPath: path.join(hostBGodotTSXRec.exportDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
        },
        csharp: {
          command: hostBCSharp.exportExePath,
          args: ["--headless"],
          cwd: hostBCSharp.exportDir,
          expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
          pckSha256: hostBCSharp.exportPckSha256,
        },
        gdscript: {
          command: hostBGdscript.exportExePath,
          args: ["--headless"],
          cwd: hostBGdscript.exportDir,
          expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
          pckSha256: hostBGdscript.exportPckSha256,
        },
      },
    },
    sourcePaths: {
      gdscript: path.join(gdProjectDir, "reference_runner.gd"),
      csharp: path.join(csProjectDir, "ReferenceRunner.cs"),
      godottsx: path.join(tsxProjectDir, "ReferenceTSXCase.ts"),
      godottsxRecommended: path.join(tsxRecProjectDir, "ReferenceTSXRecommendedCase.ts"),
      godottsxRecommendedHelpers: path.join(tsxRecProjectDir, "recommended_helpers.ts"),
    },
  };
}

function ensureHostAGdLaunchScript(gdProjectDir) {
  const launchPath = path.join(gdProjectDir, "launch_gd.gd");
  if (!fs.existsSync(launchPath)) {
    fs.writeFileSync(
      launchPath,
      [
        "extends SceneTree",
        "func _initialize() -> void:",
        '\tcall_deferred("_go")',
        "func _go() -> void:",
        '\tvar err := change_scene_to_file("res://main.tscn")',
        "\tif err != OK:",
        "\t\tpush_error(error_string(err))",
        "\t\tquit(1)",
        "",
      ].join("\n"),
      "utf8",
    );
  }
}

function buildWorkerEnv(outFile, mode, policy, extra = {}) {
  const userHome = path.join(path.dirname(outFile), `user-${path.basename(outFile, ".json")}`);
  fs.mkdirSync(userHome, { recursive: true });
  const env = {
    ...process.env,
    APPDATA: userHome,
    LOCALAPPDATA: userHome,
    USERPROFILE: userHome,
    SEC17_REF_MODE: mode,
    SEC17_REF_OUTPUT: outFile,
    GODOTTSX_BENCHMARK_AFFINITY_MASK: policy.processorAffinityMask,
    GODOTTSX_BENCHMARK_PRIORITY_CLASS: policy.priorityClass,
    GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
    ...extra,
  };
  delete env.GODOTTSX_INSPECTOR_PORT;
  delete env.GODOTTSX_INSPECTOR_WAIT;
  return env;
}

function assertCleanRunLog(logText, label) {
  assert.doesNotMatch(
    logText,
    /(?:^|\r?\n)(?:SCRIPT ERROR:|ERROR:|Fatal error|Check failed:)/u,
    `${label} 日志包含错误:\n${logText}`,
  );
}

function runSingleUntimedCheck(targetSpec, outFile, untimedRounds, policy) {
  const env = buildWorkerEnv(outFile, "untimed", policy, {
    SEC17_REF_UNTIMED_ROUNDS: String(untimedRounds),
  });
  const { outcome, hostIntegrity } = verifyExecutableShaBeforeAndAfter(
    targetSpec.command,
    targetSpec.expectedHostSha256,
    () =>
      cp.spawnSync(targetSpec.command, targetSpec.args, {
        cwd: targetSpec.cwd,
        env,
        encoding: "utf8",
        windowsHide: true,
        timeout: 300000,
      }),
  );
  const logText = `${outcome.stdout || ""}\n${outcome.stderr || ""}`;
  fs.writeFileSync(`${outFile}.log`, logText, "utf8");
  assert.ifError(outcome.error);
  assert.equal(outcome.status, 0, `非计时核验失败 (${targetSpec.command}):\n${logText}`);
  assertCleanRunLog(logText, targetSpec.command);
  const result = JSON.parse(fs.readFileSync(outFile, "utf8"));
  assert.equal(result.debugBuild, false);
  if (result.engine === "godottsx" || result.engine === "godottsx-recommended") {
    assert.equal(result.cdpActive, false);
    assert.equal(result.debugHook, false);
  }
  return { result, hostIntegrity };
}

function verifyRoundByRoundEquivalence(tsxResult, otherResult, engineName, untimedRounds) {
  assert.equal(tsxResult.scenarios.length, REFERENCE_SCENARIO_CATALOG.length);
  assert.equal(otherResult.scenarios.length, REFERENCE_SCENARIO_CATALOG.length);
  const checked = [];
  for (let i = 0; i < REFERENCE_SCENARIO_CATALOG.length; i += 1) {
    const meta = REFERENCE_SCENARIO_CATALOG[i];
    const tsxSc = tsxResult.scenarios[i];
    const othSc = otherResult.scenarios[i];
    assert.equal(tsxSc.name, meta.name);
    assert.equal(othSc.name, meta.name);
    assert.equal(Object.hasOwn(tsxSc, "samplesNs"), false, "Untimed admission must collect 0 timing samples");
    assert.equal(Object.hasOwn(othSc, "samplesNs"), false, "Untimed admission must collect 0 timing samples");

    if (engineName === "csharp" && meta.csharpSkipped) {
      assert.equal(othSc.skipped, true, `${meta.name} must be skipped in C#`);
      checked.push({ name: meta.name, skipped: true, skipReason: othSc.skipReason || "" });
      continue;
    }
    assert.equal(Boolean(othSc.skipped), false, `${engineName} ${meta.name} unexpectedly skipped`);
    assert.equal(othSc.iterations, tsxSc.iterations, `${engineName} ${meta.name} iterations mismatch`);
    assert.equal(tsxSc.roundResults.length, untimedRounds);
    assert.equal(othSc.roundResults.length, untimedRounds);
    assert.deepEqual(
      othSc.roundResults,
      tsxSc.roundResults,
      `${engineName} ${meta.name} round-by-round business result mismatch: ${JSON.stringify(othSc.roundResults)} !== ${JSON.stringify(tsxSc.roundResults)}`,
    );
    assert.equal(othSc.observableResult, tsxSc.observableResult);
    checked.push({
      name: meta.name,
      iterations: tsxSc.iterations,
      skipped: false,
      observableResult: tsxSc.observableResult,
      verifiedRounds: untimedRounds,
    });
  }
  return checked;
}

async function runReferenceAdmission(baseDir = defaultBaseDir) {
  const stageDir = path.join(baseDir, "staged");
  const admissionDir = path.join(baseDir, "admission");
  fs.rmSync(admissionDir, { recursive: true, force: true });
  fs.mkdirSync(admissionDir, { recursive: true });

  const staged = await stageReferenceTargets(stageDir);
  ensureHostAGdLaunchScript(path.join(stageDir, "gdscript-project"));
  const policy = resolveWindowsSchedulingPolicy();
  const untimedRounds = 3;

  const hostATsx = runSingleUntimedCheck(
    staged.targets["host-a"].godottsx,
    path.join(admissionDir, "host-a-godottsx-untimed.json"),
    untimedRounds,
    policy,
  );
  const hostATsxRec = runSingleUntimedCheck(
    staged.targets["host-a"]["godottsx-recommended"],
    path.join(admissionDir, "host-a-godottsx-recommended-untimed.json"),
    untimedRounds,
    policy,
  );
  const hostAGd = runSingleUntimedCheck(
    staged.targets["host-a"].gdscript,
    path.join(admissionDir, "host-a-gdscript-untimed.json"),
    untimedRounds,
    policy,
  );
  const hostARecommendedComparison = verifyRoundByRoundEquivalence(
    hostATsx.result,
    hostATsxRec.result,
    "godottsx-recommended-host-a",
    untimedRounds,
  );
  const hostAComparison = verifyRoundByRoundEquivalence(
    hostATsx.result,
    hostAGd.result,
    "gdscript",
    untimedRounds,
  );

  const hostBTsx = runSingleUntimedCheck(
    staged.targets["host-b"].godottsx,
    path.join(admissionDir, "host-b-godottsx-untimed.json"),
    untimedRounds,
    policy,
  );
  const hostBTsxRec = runSingleUntimedCheck(
    staged.targets["host-b"]["godottsx-recommended"],
    path.join(admissionDir, "host-b-godottsx-recommended-untimed.json"),
    untimedRounds,
    policy,
  );
  const hostBCs = runSingleUntimedCheck(
    staged.targets["host-b"].csharp,
    path.join(admissionDir, "host-b-csharp-untimed.json"),
    untimedRounds,
    policy,
  );
  const hostBGd = runSingleUntimedCheck(
    staged.targets["host-b"].gdscript,
    path.join(admissionDir, "host-b-gdscript-untimed.json"),
    untimedRounds,
    policy,
  );

  // Verify GodotTSX on Host A and Host B also agree 100% round-by-round
  verifyRoundByRoundEquivalence(hostATsx.result, hostBTsx.result, "godottsx-host-b", untimedRounds);
  const hostBRecommendedComparison = verifyRoundByRoundEquivalence(
    hostBTsx.result,
    hostBTsxRec.result,
    "godottsx-recommended-host-b",
    untimedRounds,
  );
  const hostBCSharpComparison = verifyRoundByRoundEquivalence(
    hostBTsx.result,
    hostBCs.result,
    "csharp",
    untimedRounds,
  );
  const hostBGdscriptComparison = verifyRoundByRoundEquivalence(
    hostBTsx.result,
    hostBGd.result,
    "gdscript",
    untimedRounds,
  );

  const receipt = {
    schema: "godottsx-section17-reference-group-admission-v1",
    generatedAt: new Date().toISOString(),
    formalGroups: 0,
    formalProcesses: 0,
    formalSamples: 0,
    timingStarted: false,
    untimedRoundsVerifiedPerEngine: untimedRounds,
    csharpManagedArrayNote: CSHARP_MANAGED_ARRAY_NOTE,
    csharpWorkloadDifferentNote: CSHARP_WORKLOAD_DIFFERENT_NOTE,
    schedulingPolicy: policy,
    hosts: {
      "host-a": {
        renamedExecutable: staged.hostA.renamedPath,
        sha256: staged.hostA.sha256,
        engines: ["godottsx", "godottsx-recommended", "gdscript"],
      },
      "host-b": {
        outsideRepoRoot: staged.hostB.outsideRepoRoot,
        releaseTemplateSha256: staged.hostB.releaseTemplateExecutable.sha256,
        dotnet: staged.hostB.dotnet,
        engines: ["godottsx", "godottsx-recommended", "csharp", "gdscript"],
        packages: {
          godottsxExe: staged.targets["host-b"].godottsx.command,
          godottsxPckSha256: staged.targets["host-b"].godottsx.pckSha256,
          godottsxRecommendedExe: staged.targets["host-b"]["godottsx-recommended"].command,
          godottsxRecommendedPckSha256: staged.targets["host-b"]["godottsx-recommended"].pckSha256,
          csharpExe: staged.targets["host-b"].csharp.command,
          csharpPckSha256: staged.targets["host-b"].csharp.pckSha256,
          gdscriptExe: staged.targets["host-b"].gdscript.command,
          gdscriptPckSha256: staged.targets["host-b"].gdscript.pckSha256,
        },
      },
    },
    godottsxRuntime: {
      bindingProfile: "speed",
      sha256: staged.runtime.sha256,
      sourceFingerprint: staged.runtime.sourceFingerprint,
      aotUsed: false,
    },
    sources: Object.fromEntries(
      Object.entries(staged.sourcePaths).map(([k, p]) => [k, { path: p, sha256: sha256File(p) }]),
    ),
    scenarioCatalog: REFERENCE_SCENARIO_CATALOG,
    businessVerification: {
      "host-a": {
        godottsxRecommendedMatchedScenarios: hostARecommendedComparison.filter((x) => !x.skipped).length,
        gdscriptMatchedScenarios: hostAComparison.filter((x) => !x.skipped).length,
        godottsxRecommendedScenarios: hostARecommendedComparison,
        scenarios: hostAComparison,
      },
      "host-b": {
        godottsxRecommendedMatchedScenarios: hostBRecommendedComparison.filter((x) => !x.skipped).length,
        csharpMatchedScenarios: hostBCSharpComparison.filter((x) => !x.skipped).length,
        csharpSkippedScenarios: hostBCSharpComparison.filter((x) => x.skipped).length,
        gdscriptMatchedScenarios: hostBGdscriptComparison.filter((x) => !x.skipped).length,
        godottsxRecommendedScenarios: hostBRecommendedComparison,
        csharpScenarios: hostBCSharpComparison,
        gdscriptScenarios: hostBGdscriptComparison,
      },
    },
  };
  const receiptPath = path.join(admissionDir, "receipt.json");
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify(
      {
        receiptPath,
        receiptSha256: sha256File(receiptPath),
        formalSamples: 0,
        untimedRoundsVerified: untimedRounds,
        hostAGodotTSXRecommendedMatched: receipt.businessVerification["host-a"].godottsxRecommendedMatchedScenarios,
        hostAGdscriptMatched: receipt.businessVerification["host-a"].gdscriptMatchedScenarios,
        hostBGodotTSXRecommendedMatched: receipt.businessVerification["host-b"].godottsxRecommendedMatchedScenarios,
        hostBCSharpMatched: receipt.businessVerification["host-b"].csharpMatchedScenarios,
        hostBCSharpSkipped: receipt.businessVerification["host-b"].csharpSkippedScenarios,
        hostBGdscriptMatched: receipt.businessVerification["host-b"].gdscriptMatchedScenarios,
      },
      null,
      2,
    ),
  );
  return { receiptPath, receipt };
}

async function executeInterleavedReferenceGroups({
  baseDir = defaultBaseDir,
  hostId,
  mode, // "pilot" | "formal"
  runId,
}) {
  assert.ok(hostId === "host-a" || hostId === "host-b", `Unsupported hostId: ${hostId}`);
  assert.ok(mode === "pilot" || mode === "formal", `Unsupported mode: ${mode}`);
  const stageDir = path.join(baseDir, "staged");
  const staged = await stageReferenceTargets(stageDir);
  ensureHostAGdLaunchScript(path.join(stageDir, "gdscript-project"));
  const hostTargets = staged.targets[hostId];
  const policy = resolveWindowsSchedulingPolicy();

  const armDefs =
    mode === "pilot"
      ? [
          { armId: "godottsx-a", engine: "godottsx", spec: hostTargets.godottsx },
          { armId: "godottsx-b", engine: "godottsx", spec: hostTargets.godottsx },
        ]
      : hostId === "host-a"
        ? [
            { armId: "godottsx-a", engine: "godottsx", spec: hostTargets.godottsx },
            { armId: "godottsx-b", engine: "godottsx", spec: hostTargets.godottsx },
            { armId: "godottsx-recommended", engine: "godottsx-recommended", spec: hostTargets["godottsx-recommended"] },
            { armId: "gdscript", engine: "gdscript", spec: hostTargets.gdscript },
          ]
        : [
            { armId: "godottsx-a", engine: "godottsx", spec: hostTargets.godottsx },
            { armId: "godottsx-b", engine: "godottsx", spec: hostTargets.godottsx },
            { armId: "godottsx-recommended", engine: "godottsx-recommended", spec: hostTargets["godottsx-recommended"] },
            { armId: "csharp", engine: "csharp", spec: hostTargets.csharp },
            { armId: "gdscript", engine: "gdscript", spec: hostTargets.gdscript },
          ];

  const groupCount = mode === "pilot" ? 1 : FORMAL_GROUP_COUNT;
  const resolvedRunId = runId || `${mode}-${hostId}-${Date.now()}`;
  const outDir = path.join(baseDir, "runs", resolvedRunId);
  assert.equal(fs.existsSync(outDir), false, `Refusing to overwrite existing run directory: ${outDir}`);
  fs.mkdirSync(outDir, { recursive: true });

  // Give each --path arm its own isolated project directory so concurrent processes never share .godot/ state
  const isolatedArmDefs = armDefs.map((arm) => {
    const pathFlagIdx = arm.spec.args.indexOf("--path");
    if (pathFlagIdx < 0) return arm;
    const srcProj = arm.spec.args[pathFlagIdx + 1];
    const dstProj = path.join(outDir, "isolated-projects", arm.armId);
    fs.cpSync(srcProj, dstProj, { recursive: true });
    const nextArgs = [...arm.spec.args];
    nextArgs[pathFlagIdx + 1] = dstProj;
    const nextRuntimeDllPath = arm.spec.runtimeDllPath
      ? path.join(dstProj, path.relative(srcProj, arm.spec.runtimeDllPath))
      : undefined;
    return {
      ...arm,
      spec: {
        ...arm.spec,
        args: nextArgs,
        cwd: dstProj,
        ...(nextRuntimeDllPath ? { runtimeDllPath: nextRuntimeDllPath } : {}),
      },
    };
  });

  const groupResults = [];
  for (let g = 0; g < groupCount; g += 1) {
    const groupDir = path.join(outDir, `group-${g + 1}`);
    fs.mkdirSync(groupDir, { recursive: true });

    const preHashes = isolatedArmDefs.map((arm) => {
      const h = sha256File(arm.spec.command);
      assert.equal(h, arm.spec.expectedHostSha256, `Pre-run host SHA256 mismatch for ${arm.armId}`);
      if (arm.spec.runtimeDllPath) {
        assert.equal(sha256File(arm.spec.runtimeDllPath), staged.runtime.sha256);
      }
      return h;
    });

    const outFiles = isolatedArmDefs.map((arm) => path.join(groupDir, `${arm.armId}.json`));
    const coordResult = await runInterleavedGroup({
      groupIndex: g,
      warmupRounds: 20,
      measuredRounds: 20,
      itemsPerRound: REFERENCE_SCENARIO_CATALOG.length,
      workers: isolatedArmDefs.map((arm, slot) => ({
        id: arm.armId,
        command: arm.spec.command,
        args: arm.spec.args,
        cwd: arm.spec.cwd,
        env: buildWorkerEnv(outFiles[slot], "formal", policy),
      })),
    });

    const samples = {};
    for (let slot = 0; slot < isolatedArmDefs.length; slot += 1) {
      const arm = isolatedArmDefs[slot];
      const postHash = sha256File(arm.spec.command);
      assert.equal(postHash, preHashes[slot], `Post-run host SHA256 changed for ${arm.armId}`);
      const logText = `${coordResult.workers[slot].stdout || ""}\n${coordResult.workers[slot].stderr || ""}`;
      fs.writeFileSync(`${outFiles[slot]}.log`, logText, "utf8");
      assertCleanRunLog(logText, `${arm.armId} group-${g + 1}`);
      const parsed = JSON.parse(fs.readFileSync(outFiles[slot], "utf8"));
      assert.equal(parsed.debugBuild, false);
      if (arm.engine === "godottsx" || arm.engine === "godottsx-recommended") {
        assert.equal(parsed.cdpActive, false);
        assert.equal(parsed.debugHook, false);
      }
      samples[arm.armId] = parsed;
    }

    // Verify round-by-round business results inside the group against godottsx-a
    const baseScenarios = samples["godottsx-a"].scenarios;
    for (const arm of armDefs.slice(1)) {
      const armScenarios = samples[arm.armId].scenarios;
      for (let idx = 0; idx < REFERENCE_SCENARIO_CATALOG.length; idx += 1) {
        const meta = REFERENCE_SCENARIO_CATALOG[idx];
        const aSc = baseScenarios[idx];
        const bSc = armScenarios[idx];
        assert.equal(aSc.name, meta.name);
        assert.equal(bSc.name, meta.name);
        if (arm.engine === "csharp" && meta.csharpSkipped) {
          assert.equal(bSc.skipped, true);
          continue;
        }
        assert.equal(bSc.observableResult, aSc.observableResult, `Group ${g + 1} ${arm.armId} ${meta.name} observableResult mismatch`);
        assert.deepEqual(bSc.warmupResults, aSc.warmupResults, `Group ${g + 1} ${arm.armId} ${meta.name} warmupResults mismatch`);
        assert.deepEqual(bSc.measuredResults, aSc.measuredResults, `Group ${g + 1} ${arm.armId} ${meta.name} measuredResults mismatch`);
      }
    }

    groupResults.push({
      groupIndex: g + 1,
      elapsedMs: coordResult.elapsedMs,
      cpuBusyPercent: coordResult.cpuBusyPercent,
      baseOrder: coordResult.baseOrder.map((idx) => armDefs[idx].armId),
      maxConcurrentActiveSlots: coordResult.maxConcurrentActiveSlots,
      samples,
    });
  }

  // Compute statistics relative to godottsx-a
  const comparisonArms = armDefs.slice(1).map((a) => a.armId);
  const scenarioSummaries = REFERENCE_SCENARIO_CATALOG.map((meta, idx) => {
    const byArm = {};
    for (const armId of comparisonArms) {
      const isCsSkip = armId === "csharp" && meta.csharpSkipped;
      if (isCsSkip) {
        byArm[armId] = { skipped: true, skipReason: "" };
        continue;
      }
      const groupRatios = groupResults.map((grp) => {
        const num = Number(grp.samples[armId].scenarios[idx].avgNs);
        const den = Number(grp.samples["godottsx-a"].scenarios[idx].avgNs);
        return num / den;
      });
      const gm = geometricMean(groupRatios);
      const upper = groupRatios.length >= 2 ? bootstrapGeometricMeanUpperBound(groupRatios).upperBound : gm;
      byArm[armId] = {
        skipped: false,
        groupRatios,
        geometricMean: gm,
        bootstrapUpper95: upper,
        outsideSingleCell095To105: armId === "godottsx-b" ? (gm < 0.95 || gm > 1.05) : undefined,
      };
    }
    return {
      name: meta.name,
      iterations: meta.iterations,
      baselineAvgNsByGroup: groupResults.map((grp) => Number(grp.samples["godottsx-a"].scenarios[idx].avgNs)),
      comparisons: byArm,
    };
  });

  const controlCellGeomeans = scenarioSummaries.map((s) => s.comparisons["godottsx-b"].geometricMean);
  const controlOverallGeomean = geometricMean(controlCellGeomeans);
  const controlFlaggedCells = scenarioSummaries
    .filter((s) => s.comparisons["godottsx-b"].outsideSingleCell095To105)
    .map((s) => ({
      name: s.name,
      bOverAGeomean: s.comparisons["godottsx-b"].geometricMean,
      groupRatios: s.comparisons["godottsx-b"].groupRatios,
    }));
  const measurementValid = controlOverallGeomean >= 0.99 && controlOverallGeomean <= 1.01;

  const summary = {
    schema: "godottsx-section17-reference-group-report-v1",
    generatedAt: new Date().toISOString(),
    mode,
    formalSamples: mode === "formal" ? groupCount : 0,
    countedInFormalResult: mode === "formal",
    hostId,
    hostExpectedSha256: hostTargets.expectedHostSha256,
    runtimeSha256: staged.runtime.sha256,
    groupCount,
    baselineDenominator: "godottsx-a",
    duplicateControlArm: "godottsx-b",
    validityRule: "25-scenario overall geometric mean of (godottsx-b / godottsx-a) in [0.99, 1.01]",
    controlOverallGeomean,
    measurementValid,
    controlFlaggedCellsOutside095To105: controlFlaggedCells,
    groups: groupResults.map((grp) => ({
      groupIndex: grp.groupIndex,
      elapsedMs: grp.elapsedMs,
      cpuBusyPercent: grp.cpuBusyPercent,
      baseOrder: grp.baseOrder,
      maxConcurrentActiveSlots: grp.maxConcurrentActiveSlots,
      pids: Object.fromEntries(Object.entries(grp.samples).map(([k, v]) => [k, v.processId])),
    })),
    scenarios: scenarioSummaries,
  };
  const reportPath = path.join(outDir, "report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify(
      {
        reportPath,
        mode,
        hostId,
        formalSamples: summary.formalSamples,
        controlOverallGeomean: Number(controlOverallGeomean.toFixed(6)),
        measurementValid,
        flaggedCellsCount: controlFlaggedCells.length,
        elapsedMsTotal: groupResults.reduce((acc, g) => acc + g.elapsedMs, 0),
      },
      null,
      2,
    ),
  );
  return { reportPath, summary };
}

function parseCliArgs(argv) {
  const opts = { mode: null, hostId: null, runId: null };
  for (const arg of argv) {
    if (arg === "--admission") opts.mode = "admission";
    else if (arg === "--pilot") opts.mode = "pilot";
    else if (arg === "--formal") opts.mode = "formal";
    else if (arg.startsWith("--host=")) opts.hostId = arg.slice("--host=".length);
    else if (arg.startsWith("--run-id=")) opts.runId = arg.slice("--run-id=".length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

module.exports = {
  REFERENCE_SCENARIO_CATALOG,
  buildGodotTSXRecommendedWorkloadSource,
  buildGodotTSXReferenceWorkloadSource,
  executeInterleavedReferenceGroups,
  extractNamedFunctionSource,
  runReferenceAdmission,
};

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  (async () => {
    if (opts.mode === "admission") {
      await runReferenceAdmission();
      return;
    }
    assert.ok(opts.mode === "pilot" || opts.mode === "formal", "Specify --admission, --pilot or --formal");
    assert.ok(opts.hostId === "host-a" || opts.hostId === "host-b", "Specify --host=host-a|host-b");
    await executeInterleavedReferenceGroups({
      hostId: opts.hostId,
      mode: opts.mode,
      runId: opts.runId,
    });
  })().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
