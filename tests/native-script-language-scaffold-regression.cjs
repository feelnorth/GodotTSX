#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const extensionApi = JSON.parse(
  fs.readFileSync(path.join(root, "godot-js-bridge-demo", "extension_api.json"), "utf8"),
);

function classByName(name) {
  return extensionApi.classes.find((cls) => cls.name === name);
}

function methodNames(name) {
  const cls = classByName(name);
  assert.ok(cls, `Godot extension_api.json must expose ${name}.`);
  return new Set((cls.methods || []).map((method) => method.name));
}

function requiredMethodNames(className) {
  const cls = classByName(className);
  assert.ok(cls, `Godot extension_api.json must expose ${className}.`);
  return (cls.methods || []).filter((method) => method.is_required).map((method) => method.name);
}

for (const [className, requiredMethods] of Object.entries({
  ScriptLanguageExtension: requiredMethodNames("ScriptLanguageExtension"),
  ScriptExtension: requiredMethodNames("ScriptExtension"),
  ResourceFormatLoader: ["_get_recognized_extensions", "_handles_type", "_get_resource_type", "_load"],
})) {
  const methods = methodNames(className);
  for (const method of requiredMethods) {
    assert.ok(methods.has(method), `${className} must expose ${method}.`);
  }
}

const expectedFiles = [
  "native/jsbradge_runtime/godot/jsbradge_script_metadata.h",
  "native/jsbradge_runtime/godot/jsbradge_script_metadata.cpp",
  "native/jsbradge_runtime/godot/jsbradge_script_language.h",
  "native/jsbradge_runtime/godot/jsbradge_script_language.cpp",
  "native/jsbradge_runtime/godot/jsbradge_script.h",
  "native/jsbradge_runtime/godot/jsbradge_script.cpp",
  "native/jsbradge_runtime/godot/jsbradge_script_instance.h",
  "native/jsbradge_runtime/godot/jsbradge_script_instance.cpp",
  "native/jsbradge_runtime/godot/jsbradge_script_resource_loader.h",
  "native/jsbradge_runtime/godot/jsbradge_script_resource_loader.cpp",
  "native/jsbradge_runtime/godot/jsbradge_script_resource_saver.h",
  "native/jsbradge_runtime/godot/jsbradge_script_resource_saver.cpp",
];

for (const relativePath of expectedFiles) {
  assert.ok(fs.existsSync(path.join(root, relativePath)), `${relativePath} is required.`);
}

const registerTypes = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/register_types.cpp"), "utf8");
assert.match(registerTypes, /JsBradgeScriptLanguage::get_or_create_singleton/);
assert.match(registerTypes, /JsBradgeScriptLanguage::delete_singleton/);
assert.match(registerTypes, /ResourceLoader::get_singleton\(\)->add_resource_format_loader/);
assert.match(registerTypes, /ResourceSaver::get_singleton\(\)->add_resource_format_saver/);
assert.match(registerTypes, /MODULE_INITIALIZATION_LEVEL_SCENE/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeRuntime>/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeScript>/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeScriptLanguage>/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeScriptResourceLoader>/);
assert.match(registerTypes, /ClassDB::register_class<JsBradgeScriptResourceSaver>/);
assert.doesNotMatch(registerTypes, /JsScriptComponent/);

const scriptLanguage = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_language.cpp"), "utf8");
const scriptLanguageHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_language.h"), "utf8");
for (const method of requiredMethodNames("ScriptLanguageExtension")) {
  assert.match(`${scriptLanguageHeader}\n${scriptLanguage}`, new RegExp(`JsBradgeScriptLanguage::${method}\\b|\\b${method}\\([^;]*override;`), `JsBradgeScriptLanguage must override ${method}.`);
}
assert.match(scriptLanguage, /Engine::get_singleton\(\)->register_script_language/);
assert.match(scriptLanguage, /Engine::get_singleton\(\)->unregister_script_language/);
assert.match(scriptLanguage, /String JsBradgeScriptLanguage::_get_name/);
assert.match(scriptLanguage, /return "JsBradgeTS"/);
assert.match(scriptLanguage, /String JsBradgeScriptLanguage::_get_extension/);
assert.match(scriptLanguage, /return "ts"/);
assert.match(scriptLanguage, /JsBradgeScript/);
assert.match(scriptLanguage, /D_METHOD\("make_editor_template"/);
assert.match(scriptLanguage, /JsBradgeScriptLanguage::make_editor_template/);
assert.match(scriptLanguage, /return _make_template\("", class_name, base_class_name\)/);
assert.doesNotMatch(scriptLanguage, /Ref<Script> JsBradgeScriptLanguage::_make_template\([^)]*\) const\s*\{\s*return Ref<Script>\(\);\s*\}/s);
assert.match(scriptLanguage, /Ref<JsBradgeScript>\s+script/);
assert.match(scriptLanguage, /script\.instantiate\(\)/);
assert.match(scriptLanguage, /script->set_source_code/);
assert.match(scriptLanguage, /@jsbradge class/);
assert.match(scriptLanguage, /@jsbradge manifest/);
assert.match(scriptLanguage, /@jsbradge runtime/);
assert.match(scriptLanguage, /@jsbradge owner typescript/);
assert.match(scriptLanguage, /@jsbradge lifecycle start,update,input,dispose/);
assert.match(scriptLanguage, /@jsbradge exports enabled:boolean=true/);
assert.match(scriptLanguage, /extensions\.push_back\("ts"\)/);
assert.match(scriptLanguage, /extensions\.push_back\("js"\)/);
assert.match(scriptLanguage, /bool JsBradgeScriptLanguage::_overrides_external_editor\(\)/);
assert.match(scriptLanguage, /Dictionary JsBradgeScriptLanguage::_complete_code/);
assert.match(scriptLanguage, /result\["result"\]\s*=\s*OK/);
assert.match(scriptLanguage, /result\["force"\]\s*=\s*false/);
assert.match(scriptLanguage, /result\["call_hint"\]\s*=\s*""/);
assert.match(scriptLanguage, /Array options;/);
assert.match(scriptLanguage, /options\.push_back\(make_completion_option\("@jsbradge class"/);
assert.match(scriptLanguage, /result\["options"\]\s*=\s*options/);
assert.match(scriptLanguage, /Dictionary JsBradgeScriptLanguage::_lookup_code/);
assert.match(scriptLanguage, /result\["result"\]\s*=\s*ERR_DOES_NOT_EXIST/);
assert.match(scriptLanguage, /result\["type"\]\s*=\s*LOOKUP_RESULT_MAX/);
assert.match(scriptLanguage, /bool JsBradgeScriptLanguage::_supports_documentation\(\) const/);
assert.match(scriptLanguage, /PackedStringArray JsBradgeScriptLanguage::_get_reserved_words\(\) const/);
assert.match(scriptLanguage, /words\.push_back\("class"\)/);
assert.match(scriptLanguage, /words\.push_back\("function"\)/);

const scriptResource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script.cpp"), "utf8");
const scriptResourceHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script.h"), "utf8");
for (const method of requiredMethodNames("ScriptExtension")) {
  assert.match(`${scriptResourceHeader}\n${scriptResource}`, new RegExp(`JsBradgeScript::${method}\\b|\\b${method}\\([^;]*override;`), `JsBradgeScript must override ${method}.`);
}
assert.match(scriptResource, /Ref<Script> JsBradgeScript::_get_base_script\(\) const/);
assert.match(scriptResource, /StringName JsBradgeScript::_get_instance_base_type/);
assert.match(scriptResource, /return "Node"/);
assert.match(scriptResource, /parse_jsbradge_script_metadata/);
assert.match(scriptResource, /_instance_create/);
assert.match(scriptResource, /JsBradgeScriptInstance::create/);
assert.doesNotMatch(scriptResource, /JsScriptComponent/);

const scriptInstance = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_instance.cpp"), "utf8");
const scriptInstanceHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_instance.h"), "utf8");
assert.match(scriptInstance, /GDExtensionScriptInstanceInfo3/);
assert.match(scriptInstance, /script_instance_create3/);
assert.match(scriptInstance, /object_set_script_instance/);
assert.match(scriptInstance, /dispatch_typed_lifecycle/);
assert.match(scriptInstance, /JsBradgeLifecycleMethodId::READY/);
assert.match(scriptInstance, /JsBradgeLifecycleMethodId::PROCESS/);
assert.match(scriptInstance, /JsBradgeLifecycleMethodId::PHYSICS_PROCESS/);
assert.match(scriptInstance, /JsBradgeLifecycleMethodId::INPUT/);
assert.match(scriptInstance, /JsBradgeLifecycleMethodId::EXIT_TREE/);
assert.doesNotMatch(scriptInstance, /dispatch_behaviour_event/);
assert.match(scriptInstance, /className/);
assert.match(scriptInstance, /manifestPath/);
assert.match(scriptInstance, /owner/);
assert.match(scriptInstance, /input/);
assert.match(scriptInstance, /has_lifecycle_event\([^)]*"input"/s);
assert.match(scriptInstance, /metadata\.owner\s*==\s*"typescript"/);
assert.match(scriptInstance, /!.*metadata\.bundle_manifest_path\.is_empty\(\)/);
assert.match(scriptInstance, /Engine::get_singleton\(\)/);
assert.match(scriptInstance, /is_editor_hint\(\)/);
assert.match(scriptInstance, /should_dispatch_runtime/);
assert.match(scriptInstance, /call_typed_lifecycle/);
assert.match(scriptInstance, /"JsBradgeRuntime"/);
assert.match(scriptInstanceHeader, /ObjectID\s+runtime_object_id/);
assert.match(scriptInstanceHeader, /active_in_tree/);
assert.match(scriptInstanceHeader, /runtime_record_registered/);
assert.match(scriptInstance, /NOTIFICATION_ENTER_TREE/);
assert.match(scriptInstance, /resolve_cached_runtime_node/);
assert.match(scriptInstance, /unregister_ts_instance/);
assert.doesNotMatch(scriptInstance, /JsScriptComponent/);

const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
assert.match(runtimeSource, /recent_events/);
assert.match(runtimeSource, /register_script_instance/);
assert.match(runtimeSource, /unregister_script_instance/);
assert.match(runtimeSource, /Dictionary JsBradgeRuntime::unregister_ts_instance/);
assert.match(runtimeSource, /__jsbradgeNativeUnregisterInstance/);
assert.match(runtimeSource, /__jsbradgeNativeDispatchTypedLifecycle/);

const runtimeHeaderCommercial = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
assert.match(runtimeHeaderCommercial, /commercial_script_diagnostics/);
assert.match(runtimeSource, /commercialScriptDiagnostics/);

const loader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_resource_loader.cpp"), "utf8");
assert.match(loader, /_get_recognized_extensions/);
assert.match(loader, /FileAccess::open/);
assert.match(loader, /Ref<JsBradgeScript>/);
assert.match(loader, /set_source_path/);

const saver = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_resource_saver.cpp"), "utf8");
assert.match(saver, /_get_recognized_extensions/);
assert.match(saver, /_recognize_path/);
assert.match(saver, /FileAccess::open/);
assert.match(saver, /FileAccess::WRITE/);
assert.match(saver, /store_string/);
assert.match(saver, /get_source_code/);
assert.match(saver, /Ref<JsBradgeScript>/);

console.log("Native TS/JS ScriptLanguage API feasibility regression passed.");
