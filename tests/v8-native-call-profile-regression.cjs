"use strict";
require("./v8-static-required-object-regression.cjs").verify();
require("./v8-static-required-object-regression.cjs").negatives();
require("./v8-unary-object-completion-regression.cjs").verify();
require("./v8-unary-object-completion-regression.cjs").negativeControls();
require("./v8-independent-call-retention-regression.cjs").verify();
require("./v8-independent-call-retention-regression.cjs").negativeControls();
require("./v8-owned-value-completion-regression.cjs").verify();
require("./v8-owned-value-completion-regression.cjs").negativeControls();
require("./v8-constructor-callback-publication-regression.cjs").verify();
require("./v8-constructor-callback-publication-regression.cjs").negativeControls();
require("./v8-zero-argument-completion-regression.cjs").verify();
require("./v8-zero-argument-completion-regression.cjs").negativeControls();
require("./v8-object-token-index-regression.cjs").verify();
require("./v8-object-token-index-regression.cjs").negativeControls();
require("./v8-required-object-projection-regression.cjs").verify();
require("./v8-required-object-projection-regression.cjs").negativeControls();
require("./v8-pair-context-regression.cjs");
require("./v8-indexed-callback-data-regression.cjs").run();
require("./v8-callback-handle-scope-regression.cjs");
require("./v8-native-container-return-frame-regression.cjs");
require("./v8-required-object-admission-regression.cjs");

require("./v8-scalar-carrier-regression.cjs");
require("./v8-raw-args-transport-regression.cjs");
require("./v8-identity-publication-regression.cjs");
require("./engine-typed-host-return-carrier-regression.cjs");

require("./v8-container-receiver-once-regression.cjs");

require("./v8-turn-pin-saturation-regression.cjs");

require("./v8-node-state-journal-regression.cjs");
require("./v8-fused-post-call-host-regression.cjs");

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const root = path.resolve(__dirname, "..");
require("./v8-native-call-transport-regression.cjs").verify();
require("./v8-native-call-transport-regression.cjs").negativeControls();
const { createWindowsV8BuildDescriptor, windowsV8RuntimeArtifactDefinition } =
  require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const read = name => require("./helpers/v8-native-call-transport-source.cjs").restore(fs.readFileSync(path.join(root, name), "utf8"),path.basename(name)).replace(/\r\n/g, "\n");
const manifest = JSON.parse(read("native/godottsx_runtime/generated/godot-native-method-routes.manifest.json"));
const plans = read("native/godottsx_runtime/generated/godot_native_method_plans.cpp");
const compact = preprocess(plans, false);
const speed = preprocess(plans, true);
assert.equal(createWindowsV8BuildDescriptor().bindingProfile, "compact");
assert.equal(createWindowsV8BuildDescriptor({ bindingProfile: "speed" }).bindingProfile, "speed");
for (const value of ["", "fast", "SPEED", "../speed", null, true, {}]) {
  assert.throws(() => createWindowsV8BuildDescriptor({ bindingProfile: value }), /binding profile/);
}
const outputs = new Set();
for (const bindingProfile of ["compact", "speed"]) {
  for (const [target, testProbes] of [["template_debug", false], ["template_release", false], ["template_release", true]]) {
    const output = windowsV8RuntimeArtifactDefinition(root, { target, testProbes, bindingProfile });
    assert.ok(!outputs.has(output.artifactPath));
    outputs.add(output.artifactPath);
    assert.equal(output.build.bindingProfile, bindingProfile);
    if (bindingProfile === "speed") assert.ok(output.artifactPath.includes(path.join(".generated-checks", "native-runtime-speed")));
    else assert.ok(!output.artifactPath.includes("speed"));
  }
}
assert.throws(() => windowsV8RuntimeArtifactDefinition(root, { target: "template_debug", testProbes: true, bindingProfile: "speed" }));
assert.ok(!compact.includes("GodotTSXNativeSpecializedSignature"));
assert.ok(!compact.includes("godottsx_native_method_specialization.h"));
const shapes = new Set();
for (const signature of manifest.signatures) {
  const kinds = [kind(signature.returnType.kind), "GodotTSXNativeReturnOwnership::" + signature.returnOwnership,
    ...signature.arguments.map(argument => kind(argument.kind))];
  const expression = "&GodotTSXNativeSpecializedSignature<" + kinds.join(", ") + ">::executor,";
  const begin = speed.indexOf("const GodotTSXNativeSignaturePlan native_signature_" + signature.signatureId + " = {");
  assert.ok(begin >= 0);
  const end = speed.indexOf("\n};", begin);
  assert.ok(speed.slice(begin, end).includes(expression), "signature/executor mismatch: " + signature.signatureId);
  shapes.add(expression);
}
assert.equal(shapes.size, manifest.bindingProfiles.specializedCodeShapeCount);
assert.equal(manifest.bindingProfiles.default, "compact");
assert.equal(manifest.bindingProfiles.runtimeFallback, false);
const specialization = read("native/godottsx_runtime/core/godottsx_native_method_specialization.h");
for (const contract of [
  "signature.argument_count != argument_count", "signature.return_type.kind != ReturnKind",
  "signature.return_ownership != Ownership", "signature.arguments[index].kind != kinds[index]",
  "Index >= size_t(supplied_argument_count)", "default_index >= spec.default_count",
  "spec.defaults[default_index].argument_index != Index", "spec.defaults[default_index].initialize(arguments[Index])",
  "godottsx_prepare_native_argument<Kind>", "godottsx_initialize_native_result<ReturnKind, Ownership>",
  "godottsx_native_result_pointer<ReturnKind>", "&& ...",
]) assert.ok(specialization.includes(contract), "missing specialized contract: " + contract);
assert.doesNotMatch(specialization, /std::visit|switch\s*\(/);
const registry = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
const resolver = registry.slice(registry.indexOf("const GodotTSXBoundNativeMethodPlan *GodotTSXTypedBindingRegistry::resolve_native_method_plan("),
  registry.indexOf("void GodotTSXTypedBindingRegistry::register_typed_property_getter("));
assert.ok(resolver.indexOf("executor->matches(*spec.signature)") < resolver.indexOf("plan->engine_method ="));
assert.match(resolver, /!spec\.signature->executor->matches\(\*spec\.signature\)\) return nullptr/);
const kernel = read("native/godottsx_runtime/core/godottsx_native_method_kernel.cpp");
assert.match(kernel, /#if GODOTTSX_NATIVE_CALL_SPEED[\s\S]*?signature\.executor->prepare\([\s\S]*?#else[\s\S]*?prepare_argument\(/);
const codec = read("native/godottsx_runtime/core/godottsx_native_method_codec.h");
for (const guard of [
  "value.prepared_kind == Kind ? value.get_if<T>() : nullptr",
  "size_t(argument_index) >= validated.arguments.size()", "is_typed_class_compatible(object.class_id, class_id)",
  "engine_object == nullptr", "result.owns_ptrcall_ref", "GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER",
]) assert.ok(codec.includes(guard), "missing shared safety guard: " + guard);
for (const option of ["--binding-profile=other", "--binding-profile=", "--binding-profile=speed --binding-profile=compact"]) {
  const run = cp.spawnSync(process.execPath, ["tools/native-runtime-build-toolchain/build-windows-v8.cjs", ...option.split(" ")],
    { cwd: root, encoding: "utf8", windowsHide: true });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /binding profile/);
}
const python = process.env.PYTHON || path.join(root, ".tools/py-scons/Scripts/python.exe");
const run = cp.spawnSync(python, ["-c", [
  "import sys, json",
  "sys.path.insert(0, 'native/godottsx_runtime/build/scons')",
  "from output_paths import validate_binding_profile, runtime_output_path, runtime_object_root",
  "for platform in ['windows', 'android']:",
  "    assert validate_binding_profile({}, platform, 'v8') == 'speed'",
  "    for profile in ['speed', 'compact']: assert validate_binding_profile({'binding_profile': profile}, platform, 'v8') == profile",
  "for platform, variant in [('web', ''), ('ios', ''), ('windows', '')]: assert validate_binding_profile({}, platform, variant) == 'compact'",
  "for platform, variant in [('android', ''), ('web', ''), ('windows', ''), ('ios', ''), ('macos', 'v8')]:",
  "    try: validate_binding_profile({'binding_profile': 'speed'}, platform, variant)",
  "    except ValueError: pass",
  "    else: raise AssertionError('speed accepted frozen/unsupported target')",
  "paths = []",
  "for profile in ['compact', 'speed']:",
  "    for probes in [False, True]:",
  "        paths.append(runtime_output_path('windows', 'x86_64', 'template_release', 'v8', {}, probes, profile))",
  "assert len(set(paths)) == 4",
  "assert runtime_object_root('windows','template_release','x86_64','v8') != runtime_object_root('windows','template_release','x86_64','v8-speed')",
  "assert runtime_object_root('windows','template_release','x86_64','v8-test-probes') != runtime_object_root('windows','template_release','x86_64','v8-speed-test-probes')",
  "print(json.dumps(paths))",
].join("\n")], { cwd: root, encoding: "utf8", windowsHide: true });
assert.equal(run.status, 0, run.stderr);
assert.equal(JSON.parse(run.stdout).length, 4);
console.log(JSON.stringify({ ok: true, signatures: manifest.signatureCount, specializedCodeShapes: shapes.size,
  profiles: ["compact", "speed"], frozenPlatformsBuilt: false, runtimeValidated: false, timingCollected: false }));
console.log("V8 native call profile static and build-path regression passed.");
require("./v8-native-value-ownership-regression.cjs").run();
require("./v8-native-name-input-regression.cjs").run();

function kind(value) { return "GODOTTSX_ENGINE_TYPED_VALUE_" + value.toUpperCase(); }
function preprocess(source, enabledSpeed) {
  const lines = [], stack = [];
  let enabled = true;
  for (const line of source.split("\n")) {
    if (line.startsWith("#if ")) {
      const expression = line.slice(4);
      let condition;
      if (expression === "defined(GODOTTSX_WITH_V8)") condition = true;
      else if (expression === "GODOTTSX_NATIVE_CALL_SPEED") condition = enabledSpeed;
      else if (expression === "GODOTTSX_ENABLE_TEST_PROBES") condition = false;
      else assert.fail("Unknown generated preprocessor condition: " + expression);
      stack.push({ enabled, condition });
      enabled = enabled && condition;
    } else if (line === "#else") {
      assert.ok(stack.length > 0);
      const frame = stack.at(-1);
      enabled = frame.enabled && !frame.condition;
    } else if (line === "#endif") {
      assert.ok(stack.length > 0);
      enabled = stack.pop().enabled;
    } else if (enabled) lines.push(line);
  }
  assert.equal(stack.length, 0);
  return lines.join("\n");
}
