#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const generator = fs.readFileSync(path.join(root, "tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs"), "utf8");
const registryCpp = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp"), "utf8");
const generatedPtrcall = fs.readFileSync(path.join(root, "native/godottsx_runtime/generated/godot_ptrcall_bindings.cpp"), "utf8");

assert.match(generator, /nativeDirectPropertyMembers/, "ptrcall generator must include full native direct property metadata, not profile-only properties.");
assert.match(generatedPtrcall, /"Node"[\s\S]*"get_child_count"[\s\S]*"method"/, "non-profile Node.get_child_count must be registered as MethodBind ptrcall metadata.");
assert.match(generatedPtrcall, /"Label"[\s\S]*"text"[\s\S]*"property"/, "non-Vector3 Label.text must be registered as MethodBind ptrcall metadata.");

const methodDispatchStart = registryCpp.indexOf("bool GodotTSXTypedBindingRegistry::try_call_methodbind_ptrcall_method");
const propertyGetStart = registryCpp.indexOf("bool GodotTSXTypedBindingRegistry::try_call_methodbind_ptrcall_property_get");
const propertySetStart = registryCpp.indexOf("bool GodotTSXTypedBindingRegistry::try_call_methodbind_ptrcall_property_set");
const keyStart = registryCpp.indexOf("uint64_t GodotTSXTypedBindingRegistry::key", propertySetStart);
const propertyGetterHelperStart = registryCpp.indexOf("bool dispatch_property_getter_methodbind_ptrcall");
const propertySetterHelperStart = registryCpp.indexOf("bool dispatch_property_setter_methodbind_ptrcall");
const variantCallHelperStart = registryCpp.indexOf("bool is_methodbind_variant_call_binding", propertySetterHelperStart);
assert.ok(methodDispatchStart >= 0 && propertyGetStart > methodDispatchStart, "method dispatch body must be locatable.");
assert.ok(propertySetStart > propertyGetStart && keyStart > propertySetStart, "property dispatch bodies must be locatable.");
assert.ok(propertyGetterHelperStart >= 0 && propertySetterHelperStart > propertyGetterHelperStart, "property ptrcall helper bodies must be locatable.");

const methodDispatchBody = registryCpp.slice(methodDispatchStart, propertyGetStart);
const propertyGetBody = registryCpp.slice(propertyGetStart, propertySetStart);
const propertySetBody = registryCpp.slice(propertySetStart, keyStart);
const propertyHelperBody = registryCpp.slice(propertyGetterHelperStart, variantCallHelperStart);

assert.doesNotMatch(methodDispatchBody, /if \(!is_profile_method_binding/, "method ptrcall dispatch must not be gated to profile bindings.");
assert.doesNotMatch(propertyGetBody, /is_vector3_property_binding/, "property get ptrcall dispatch must not be Vector3-only.");
assert.doesNotMatch(propertySetBody, /is_vector3_property_binding/, "property set ptrcall dispatch must not be Vector3-only.");
assert.match(propertyGetBody, /dispatch_property_getter_methodbind_ptrcall/, "property get must route through the generic property ptrcall helper.");
assert.match(propertySetBody, /dispatch_property_setter_methodbind_ptrcall/, "property set must route through the generic property ptrcall helper.");
assert.match(propertyHelperBody, /dispatch_signature_family_methodbind_ptrcall/, "property helpers must reuse the generated signature-family ptrcall dispatcher.");


console.log("Godot MethodBind ptrcall full typed default regression passed.");
