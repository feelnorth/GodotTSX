"use strict";

// Windows V8 Host typed 输出的有界语义测试：不读时钟、不产出性能样本。
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { assertNativeRuntimeArtifactFresh, windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const typedInputSemanticFixtureSource = require("./helpers/v8-typed-input-semantic-fixture.cjs");
const containerInputTransactionFixtureSource = require("./helpers/v8-container-input-transaction-fixture.cjs");
const containerInputKernelFixtureSource = require("./helpers/v8-container-input-kernel-js-fixture.cjs");
const fixedCallableInputFixtureSource = require("./helpers/v8-fixed-callable-input-fixture.cjs");
const zeroArityInputFixtureSource = require("./helpers/v8-zero-arity-input-fixture.cjs");
const nativeNameInputFixtureSource = require("./helpers/v8-native-name-input-fixture.cjs");
const varargHostInputFixtureSource = require("./helpers/v8-vararg-host-input-fixture.cjs");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");
const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
assert.ok(args.length <= 1 && args.every(a => /^--runtime=(release|test-probes)$/u.test(a)));
const runtimeMode = args[0]?.slice("--runtime=".length) || "release";
const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", testProbes: runtimeMode === "test-probes" });
const fresh = assertNativeRuntimeArtifactFresh({ root, artifactPath: artifact.artifactPath,
  artifactLabel: artifact.artifactLabel, requireProvenance: true, expectedBuild: artifact.build,
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root) });
assert.equal(fresh.fresh, true);
const hostAdmission = inspectCurrentValidationHost();
const host = hostAdmission.commonHost.realPath;
const sha = p => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
assert.equal(sha(host), hostAdmission.commonHost.sha256);
const runtimeSha256 = sha(artifact.artifactPath);
const runRoot = path.join(root, ".generated-checks/v8-typed-return-carrier", `${Date.now()}-${runtimeMode}-${process.pid}`);
const project = path.join(runRoot, "project");
const write = (relative, text) => {
  const file = path.join(project, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { flag: "wx" });
};
write("project.godot", 'config_version=5\n[application]\nconfig/name="typed-return-carrier-non-timing"\n');
write("addons/jsbradge_runtime/jsbradge_runtime.gdextension",
  '[configuration]\nentry_symbol="jsbradge_runtime_library_init"\ncompatibility_minimum=4.4\n[libraries]\nwindows.debug.x86_64="res://addons/jsbradge_runtime/jsbradge_runtime.dll"\nwindows.release.x86_64="res://addons/jsbradge_runtime/jsbradge_runtime.dll"\n');
write(".godot/extension_list.cfg", "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n");
// Fresh headless projects need the same empty class cache as the other fixtures.
write(".godot/global_script_class_cache.cfg", "list=[]\n");
fs.copyFileSync(artifact.artifactPath, path.join(project, "addons/jsbradge_runtime/jsbradge_runtime.dll"));
assert.equal(sha(path.join(project, "addons/jsbradge_runtime/jsbradge_runtime.dll")), runtimeSha256);
const modules = ["jsbradge/generated/godot.typed.generated.js", "jsbradge/generated/godot.typed.ids.js",
  "jsbradge/generated/godot.full.generated.js", "jsbradge/generated/godot.full.ids.js", "jsbradge/godot-typed-api.js",
  "jsbradge/godot-typed-internal.js", "jsbradge/godot-runtime-context.js", "jsbradge/godot-native-containers.js", "jsbradge/godot-variant-types.js"];
const sdkSourceManifest = writeCurrentV8Sdk(root, path.join(project, "bundle"), modules, "speed");
write("bundle/entry.js", entrySource());
write("bundle/jsbradge.bundle.json", JSON.stringify({ name: "typed-return-carrier", entry: "entry.js",
  healthCheckFunction: "__typedReturnHealth", modules: ["entry.js", ...modules],
  runtimeContract: "jsbradge-jsenv-v1", supportedBackends: ["v8"] }));
write("run.gd", fixtureSource());
const userHome = path.join(project, "user-home");
fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
const command = require("./helpers/v8-validation-launch.cjs").prepareValidationLaunch({
  executable: host, args: ["--headless", "--path", project, "--script", "res://run.gd", "--quit-after", "600"], cwd: root});
const run = spawnSync(command.executable, command.args, { cwd: command.cwd, windowsHide: true, encoding: "utf8",
  timeout: 60000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, APPDATA: userHome,
    XDG_CONFIG_HOME: path.join(userHome, "xdg-config"), JSBRADGE_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required",
    JSBRADGE_EXPECTED_RUNTIME_ENGINE: "v8" } });
const output = (run.stdout || "") + (run.stderr || "");
fs.writeFileSync(path.join(runRoot, "output.log"), output, { flag: "wx" });
const line = output.split(/\r?\n/u).find(s => s.startsWith("typed_return_report:"));
const report = line ? JSON.parse(line.slice("typed_return_report:".length)) : null;
const evidence = { schema: "jsbradge-v8-typed-return-carrier-validation-v1", generatedAt: new Date().toISOString(),
  formalBenchmark: false, timingCollected: false, runtimeMode, bindingProfile: "speed", valueFast: false,
  directEngineCalls: false, runtimeSha256, hostSha256: sha(host), runtimeProvenance: fresh.provenance,
  hostProvenanceSha256: sha(hostAdmission.provenancePath || path.join(root, ".generated-checks/windows-v8-canonical-commercial/common-host-shared-v8.provenance.json")),
  hostInputFingerprint: hostAdmission.commonHostProvenance.inputFingerprint,
  sdkSourceManifest, command, exitStatus: run.status, signal: run.signal, error: run.error?.message || null, report };
const evidencePath = path.join(runRoot, "evidence.json");
fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2) + "\n", { flag: "wx" });
console.log("typed-return evidence: " + evidencePath);
assert.equal(run.status, 0, JSON.stringify(report?.sessions.map(s => ({ run: s.run, verify: s.verify })) || run.error?.message || output.slice(-1000)));
assert.doesNotMatch(output, /Could not load global script cache/u, "缺少测试项目输入不能混入有意typed Array拒绝的错误日志。");
assert.equal(report?.ok, true, JSON.stringify(report));
assert.equal(report.sessions.length, 3);
for (const session of report.sessions) {
  assert.equal(session.run.ok, true);
  assert.deepEqual(session.run.checks, ["emptyDictionary", "nonEmptyDictionary", "int", "string",
    "nodePath", "nestedArrayPackedCow", "ref", "typedDuplicate", "getterDispose", "getSetCycles", "inputSemantics", "inputTransactions", "inputKernel", "fixedCallableInputs", "zeroArityInputs"]);
  assert.equal(session.run.inputKernelCases.length, 37);
  assert.equal(session.run.inputTransactionCases.length, 22);
  assert.equal(session.run.inputCases.length, 61);
  assert.deepEqual(session.run.fixedCallableInputCases, fixedCallableInputFixtureSource.CASES);
  assert.deepEqual(session.run.zeroArityInputCases, zeroArityInputFixtureSource.CASES);
  assert.deepEqual(session.run.containerReturnCases, ["dictionaryEmpty", "dictionaryAlias", "dictionaryReadOnly", "getterReceiverRejected", "mixedNestedReturns"]);
  assert.deepEqual(session.run.nodeNameRecordCases, ["renameDetached", "renameAttached", "destroyedWrapper", "freshObject"]);
  assert.deepEqual(session.run.nativeNameInputCases, nativeNameInputFixtureSource.CASES);
  assert.equal(session.run.nativeNameUnicodeCases, 16);
  assert.deepEqual(session.run.varargHostInputCases, varargHostInputFixtureSource.CASES);
  assert.equal(session.varargRoutes.prepare.ok, true);
  assert.equal(session.varargRoutes.cleanup.ok, true);
  for (const kind of ["emit", "void"]) {
    const route = session.varargRoutes[kind];
    assert.deepEqual(route.result, { ok: true, kind });
    assert.equal(route.before.callSuccessCounterEnabled, runtimeMode === "test-probes");
    assert.equal(route.after.callSuccessCount - route.before.callSuccessCount,
      runtimeMode === "test-probes" ? 1 : 0, "一次独立签名调用只能进入一次Typed Host，缺能力回退不算新桥通过。");
    assert.equal(route.after.callRejectCount, route.before.callRejectCount);
    assert.equal(route.after.resolveRejectCount, route.before.resolveRejectCount);
    assert.ok((route.after.capabilities & 65536) !== 0, "新共同Host须真实宣告新能力");
    if (runtimeMode === "test-probes") {
      assert.equal(route.arenaAfter.stringNameCacheBorrowHitCount - route.arenaBefore.stringNameCacheBorrowHitCount,
        1, "已热int／void各删除一次Runtime名称拥有寿命，不能只有Host命中。");
      assert.equal(route.arenaAfter.stringNameCacheHitCount - route.arenaBefore.stringNameCacheHitCount, 1);
    } else {
      assert.equal(Object.hasOwn(route.arenaAfter, "stringNameCacheBorrowHitCount"), false, "release擦除新增探针计数");
    }
  }
  assert.equal(session.verify.ok, true);
  assert.deepEqual(session.verify.fixedCallableInputs, { ok: true, callbackCount: 1, disposedSourceRejected: true, cleaned: true });
  assert.deepEqual(session.verify.nodeNamesAfterGc, { ok: true, retiredWrappers: 16, freshNames: 16 });
}
assert.equal(report.reloads.length, 2);
for (const reload of report.reloads) {
  assert.equal(reload.ok, true);
  assert.equal(reload.teardown.ok, true);
  for (const key of ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount",
    "outstandingBackingStoreCount", "rejectedGcEnqueueCount"]) assert.equal(reload.teardown.nativeVariantAfter[key], 0, key);
}
assert.equal(report.teardown.ok, true);
for (const key of ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount",
  "outstandingBackingStoreCount", "rejectedGcEnqueueCount"]) assert.equal(report.teardown.nativeVariantAfter[key], 0, key);
assert.equal(sha(artifact.artifactPath), runtimeSha256);
assert.equal(sha(host), hostAdmission.commonHost.sha256);
console.log(`Windows V8 ${runtimeMode} typed 返回、metadata、GC/reload/teardown 验证通过（无计时）。`);

function entrySource() {
  return String.raw`"use strict";
const ctx = require("./jsbradge/godot-runtime-context.js");
const api = require("./jsbradge/godot-typed-api.js");
const sdk = require("./jsbradge/generated/godot.typed.generated.js");
ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());
require("./jsbradge/generated/godot.full.generated.js");
globalThis.__typedReturnHealth = () => ({ ok: typeof sdk.GraphEdit === "function" });
let held = null;
const ensure = (value, label) => { if (!value) throw new Error(label); };
// Variant 元素的 StringName/NodePath 为既有 tagged value，不是 JS 字符串。
const textValue = value => typeof value === "string" ? value : value.value;
function typed(value, builtin, className) {
  ensure(value.isTyped() && Number(value.getTypedBuiltin()) === builtin, "typed builtin " + builtin);
  if (className) ensure(textValue(value.getTypedClassName()) === className, "typed class " + className);
  return value;
}
${typedInputSemanticFixtureSource()}
${containerInputTransactionFixtureSource()}
${containerInputKernelFixtureSource()}
${fixedCallableInputFixtureSource()}
${zeroArityInputFixtureSource()}
${nativeNameInputFixtureSource()}
${varargHostInputFixtureSource()}
function checkNodeNameRecords() {
  const parent = new sdk.Node3D(), retired = [];
  try {
    for (let index = 0; index < 16; index += 1) {
      const node = new sdk.Node3D();
      const detachedName = "Detached_名称_😀_" + index;
      const attachedName = "Attached_名称_😀_" + index;
      node.setName2(detachedName);
      ensure(node.getName2() === detachedName, "detached Node name");
      parent.addChild(node);
      node.setName2(attachedName);
      ensure(node.getName2() === attachedName, "attached Node rename");
      parent.removeChild(node); node.free(); retired.push(node);
      const replacement = new sdk.Node3D();
      try {
        ensure(replacement.getName2() !== attachedName, "new Node must not replay retired name");
        const name = "Replacement_名称_😀_" + index;
        replacement.setName2(name);
        ensure(replacement.getName2() === name, "replacement name");
        let rejected = false;
        try { node.getName2(); } catch (_) { rejected = true; }
        ensure(rejected, "retired wrapper name call rejected after replacement");
      } finally { replacement.free(); }
    }
  } finally { parent.free(); }
  return {
    cases: ["renameDetached", "renameAttached", "destroyedWrapper", "freshObject"],
    verifyAfterGc() {
      for (let index = 0; index < retired.length; index += 1) {
        const fresh = new sdk.Node3D();
        try {
          const name = "AfterGc_名称_😀_" + index;
          fresh.setName2(name);
          ensure(fresh.getName2() === name, "fresh name after turn/GC");
          let rejected = false;
          try { retired[index].getName2(); } catch (_) { rejected = true; }
          ensure(rejected, "old wrapper stays rejected across turn/GC");
        } finally { fresh.free(); }
      }
      return { ok: true, retiredWrappers: retired.length, freshNames: retired.length };
    },
  };
}
function run() {
  const checks = [], graph = new sdk.GraphEdit();
  let empty = typed(graph.connections, 27);
  ensure(empty.length === 0, "empty Dictionary array"); empty.dispose(); checks.push("emptyDictionary");
  const from = new sdk.GraphNode(), to = new sdk.GraphNode();
  from.setName2("From"); to.setName2("To"); graph.addChild(from); graph.addChild(to);
  const connection = new sdk.GodotDictionary();
  for (const pair of [["from_node", "From"], ["from_port", 0], ["to_node", "To"], ["to_port", 0], ["keep_alive", true]]) connection.set(pair[0], pair[1]);
  const source = new sdk.GodotArray(); source.push(connection); graph.connections = source;
  const connections = typed(graph.connections, 27), first = connections.get(0);
  ensure(connections.length === 1 && textValue(first.get("from_node")) === "From", "nonempty Dictionary array");
  first.dispose(); source.dispose(); connection.dispose(); checks.push("nonEmptyDictionary");
  const intsOwner = new sdk.PhysicsTestMotionParameters3D(), intsSource = new sdk.GodotArray();
  intsSource.push(7, 11); intsOwner.excludeObjects = intsSource;
  const ints = typed(intsOwner.excludeObjects, 2); ensure(ints.length === 2 && Number(ints.get(1)) === 11, "int array");
  intsSource.dispose(); checks.push("int");
  const stringsOwner = new sdk.GLTFState(), stringsSource = new sdk.GodotArray();
  stringsSource.push("one", "two"); stringsOwner.uniqueNames = stringsSource;
  const strings = typed(stringsOwner.uniqueNames, 4); ensure(strings.length === 2, "String array");
  ensure(strings.snapshot().sort().join(",") === "one,two", "String contents"); stringsSource.dispose(); checks.push("string");
  const pathsOwner = new sdk.Control(), pathsSource = new sdk.GodotArray();
  pathsSource.push("../From", "../To"); pathsOwner.accessibilityControlsNodes = pathsSource;
  const paths = typed(pathsOwner.accessibilityControlsNodes, 22); ensure(paths.length === 2 && textValue(paths.get(0)) === "../From", "NodePath array");
  pathsSource.dispose(); checks.push("nodePath");
  const ogg = new sdk.OggPacketSequence(), pages = new sdk.GodotArray(), page = new sdk.GodotArray(), packet = new sdk.PackedByteArray();
  packet.push(43, 44); page.push(packet); pages.push(page); ogg.packetData = pages;
  const nested = typed(ogg.packetData, 28), returnedPage = nested.get(0), returnedPacket = returnedPage.get(0);
  ensure(returnedPacket.length === 2 && Number(returnedPacket.get(0)) === 43, "nested packed contents");
  returnedPacket.set(0, 99);
  const freshNested = ogg.packetData, freshPage = freshNested.get(0), freshPacket = freshPage.get(0);
  ensure(Number(freshPacket.get(0)) === 43, "PackedByteArray COW independent from owner");
  for (const value of [pages, page, packet, returnedPage, returnedPacket, freshNested, freshPage, freshPacket]) value.dispose();
  checks.push("nestedArrayPackedCow");
  const mesh = new sdk.GLTFMesh(), material = new sdk.ShaderMaterial(), materialsSource = new sdk.GodotArray();
  material.setMeta("carrier", 77); materialsSource.push(material); mesh.instanceMaterials = materialsSource;
  const materials = typed(mesh.instanceMaterials, 24, "Material"); ensure(materials.get(0) === material, "Ref identity");
  materialsSource.dispose(); checks.push("ref");
  const duplicate = typed(ints.duplicate(), 2); duplicate.set(0, 19);
  ensure(Number(duplicate.get(0)) === 19 && Number(ints.get(0)) === 7, "typed duplicate independence"); duplicate.dispose(); checks.push("typedDuplicate");
  const retired = graph.connections; retired.dispose();
  let rejected = false; try { void retired.length; } catch (_) { rejected = true; }
  ensure(rejected, "getter after dispose rejected"); checks.push("getterDispose");
  for (let i = 0; i < 256; i += 1) { const value = graph.connections; typed(value, 27); ensure(value.length === 1, "getter cycle"); value.dispose(); }
  const rewritten = graph.connections; graph.connections = rewritten; rewritten.dispose(); checks.push("getSetCycles");
  const inputCases = checkTypedInputSemantics(); checks.push("inputSemantics");
  const inputTransactionCases = checkContainerInputTransactions(); checks.push("inputTransactions");
  const inputKernelCases = checkContainerInputKernel(); checks.push("inputKernel");
  const fixedCallableInputs = checkFixedCallableInputs(); checks.push("fixedCallableInputs");
  const zeroArityInputCases = checkZeroArityInputs(); checks.push("zeroArityInputs");
  const containerReturnCases = [];
  const dictionaryOwner = new sdk.GLTFState();
  let dictEmpty = dictionaryOwner.json;
  ensure(dictEmpty.size() === 0, "empty native Dictionary output"); dictEmpty.dispose();
  containerReturnCases.push("dictionaryEmpty");
  const dictSource = new sdk.GodotDictionary(); dictSource.set("marker", 17);
  dictionaryOwner.json = dictSource;
  const dictFirst = dictionaryOwner.json; dictFirst.set("marker", 23);
  const dictSecond = dictionaryOwner.json;
  ensure(Number(dictSecond.get("marker")) === 23 && Number(dictSource.get("marker")) === 23, "native Dictionary alias contract");
  dictFirst.dispose(); dictSource.dispose(); containerReturnCases.push("dictionaryAlias");
  const dictReadOnly = new sdk.GodotDictionary(); dictReadOnly.set("readonly", 31); dictReadOnly.makeReadOnly();
  dictionaryOwner.json = dictReadOnly;
  const dictReadOnlyResult = dictionaryOwner.json;
  ensure(dictReadOnlyResult.isReadOnly() && Number(dictReadOnlyResult.get("readonly")) === 31, "native Dictionary read-only metadata");
  dictReadOnly.dispose(); containerReturnCases.push("dictionaryReadOnly");
  const getJson = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(dictionaryOwner), "json").get;
  let badReceiver = false; try { getJson.call({}); } catch (_) { badReceiver = true; }
  ensure(badReceiver, "native container getter must reject bad receiver"); containerReturnCases.push("getterReceiverRejected");
  const acrossGetter = new sdk.GodotDictionary();
  Object.defineProperty(acrossGetter, "returnFrameCheck", { get() {
    const mixedArray = graph.connections, mixedDict = dictionaryOwner.json;
    ensure(mixedArray.length === 1 && Number(mixedDict.get("readonly")) === 31, "mixed getter values");
    mixedArray.dispose(); mixedDict.dispose(); return 41;
  } });
  ensure(acrossGetter.returnFrameCheck === 41, "nested JS property getter"); acrossGetter.dispose();
  containerReturnCases.push("mixedNestedReturns");
  const nodeNameRecords = checkNodeNameRecords();
  const nativeNames = checkNativeNameInputs();
  const varargHostInputCases = checkVarargHostInputs();
  graph.free(); pathsOwner.free();
  // 返回区及 owner 局部变量离开 JS 栈，保留实际返回值经 GC 与 isolate teardown。
  held = { connections, ints, strings, paths, nested, materials, dictSecond, dictReadOnlyResult, fixedCallableInputs, nodeNameRecords };
  return { ok: true, checks, getterCycles: 256, inputCases, inputTransactionCases, inputKernelCases, fixedCallableInputCases: fixedCallableInputs.cases, zeroArityInputCases, containerReturnCases, nodeNameRecordCases: nodeNameRecords.cases, nativeNameInputCases: nativeNames.cases, nativeNameUnicodeCases: nativeNames.unicodeCases, varargHostInputCases };
}
function verify() {
  typed(held.connections, 27); ensure(held.connections.length === 1, "Dictionary retained");
  typed(held.ints, 2); ensure(Number(held.ints.get(0)) === 7, "int retained");
  typed(held.strings, 4); ensure(held.strings.length === 2, "String retained");
  typed(held.paths, 22); ensure(textValue(held.paths.get(1)) === "../To", "NodePath retained");
  const page = held.nested.get(0), packet = page.get(0);
  // Packed Variant 副本共享 PackedArrayRef；返回 wrapper 的修改对同一 Variant 可见。
  // Ogg owner 按业务返回另一个 PackedByteArray 值，前面的 freshPacket 仍必须为 43。
  ensure(Number(packet.get(0)) === 99, "nested returned Variant alias retained"); packet.dispose(); page.dispose();
  const material = held.materials.get(0); ensure(Number(material.getMeta("carrier")) === 77, "Ref only native container keeps resource");
  ensure(Number(held.dictSecond.get("marker")) === 23, "Dictionary alias retained after owner rewrite/GC");
  ensure(held.dictReadOnlyResult.isReadOnly() && Number(held.dictReadOnlyResult.get("readonly")) === 31, "Dictionary read-only result retained after GC");
  const fixedCallableInputs = held.fixedCallableInputs.verifyAfterGc();
  const nodeNamesAfterGc = held.nodeNameRecords.verifyAfterGc();
  return { ok: true, retainedTypedArrays: 6, fixedCallableInputs, nodeNamesAfterGc };
}
globalThis.__jsbradgeNativeDispatch = event => {
  try {
    if (event.type === "carrier.vararg.prepare") return prepareVarargHostRoute();
    if (event.type === "carrier.vararg.emit") return invokeVarargHostRoute("emit");
    if (event.type === "carrier.vararg.void") return invokeVarargHostRoute("void");
    if (event.type === "carrier.vararg.cleanup") return cleanupVarargHostRoute();
    return event.type === "carrier.run" ? run() : verify();
  }
  catch (error) { return { ok: false, error: String(error.stack || error) }; }
};
`;
}

function fixtureSource() {
  return `extends SceneTree
func _initialize() -> void:
  call_deferred("_run")
func _run() -> void:
  var runtime := JsBradgeRuntime.new()
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
  var sessions: Array = []
  var reloads: Array = []
  var ok := true
  for cycle in range(3):
    var loaded: Dictionary = runtime.load_bundle_manifest({"manifestPath": "res://bundle/jsbradge.bundle.json", "requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
    if not loaded.get("ok", false):
      ok = false
      sessions.append({"load": loaded})
      break
    if cycle > 0:
      var health := runtime.get_runtime_health()
      reloads.append({"ok": loaded.get("ok", false), "teardown": health.get("lastBackendSessionTeardown", {})})
    var ran: Dictionary = runtime.call_ts_instance("carrier.run", {})
    var routes := {"prepare": runtime.call_ts_instance("carrier.vararg.prepare", {})}
    for kind in ["emit", "void"]:
      var before: Dictionary = runtime.get_runtime_health().get("engineTypedHost", {})
      var arena_before: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("typedObjectArena", {})
      var route_result: Dictionary = runtime.call_ts_instance("carrier.vararg." + kind, {})
      var after: Dictionary = runtime.get_runtime_health().get("engineTypedHost", {})
      var arena_after: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("typedObjectArena", {})
      routes[kind] = {"before": before, "result": route_result, "after": after, "arenaBefore": arena_before, "arenaAfter": arena_after}
    routes["cleanup"] = runtime.call_ts_instance("carrier.vararg.cleanup", {})
    runtime.run_runtime_gc()
    runtime.run_runtime_gc()
    var verified: Dictionary = runtime.call_ts_instance("carrier.verify", {})
    sessions.append({"run": ran, "verify": verified, "varargRoutes": routes, "health": runtime.get_runtime_health()})
    if not ran.get("ok", false) or not verified.get("ok", false):
      ok = false
      break
  runtime.dispose_runtime()
  var teardown: Dictionary = runtime.get_runtime_health().get("lastBackendSessionTeardown", {})
  print("typed_return_report:%s" % JSON.stringify({"ok": ok, "sessions": sessions, "reloads": reloads, "teardown": teardown}))
  runtime.free()
  quit(0 if ok else 1)
`;
}
