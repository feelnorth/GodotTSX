#include "jsbradge_runtime.h"

#include <godot_cpp/core/class_db.hpp>

namespace godot {

JsBradgeRuntime::JsBradgeRuntime() = default;
JsBradgeRuntime::~JsBradgeRuntime() = default;

void JsBradgeRuntime::_bind_methods() {
  ClassDB::bind_method(D_METHOD("initialize_runtime", "options"), &JsBradgeRuntime::initialize_runtime);
  ClassDB::bind_method(D_METHOD("load_bundle_manifest", "manifest"), &JsBradgeRuntime::load_bundle_manifest);
  ClassDB::bind_method(D_METHOD("dispatch_behaviour_event", "event"), &JsBradgeRuntime::dispatch_behaviour_event);
  ClassDB::bind_method(D_METHOD("get_runtime_snapshot"), &JsBradgeRuntime::get_runtime_snapshot);
  ClassDB::bind_method(D_METHOD("debug_snapshot"), &JsBradgeRuntime::debug_snapshot);
  ClassDB::bind_method(
      D_METHOD("record_commercial_script_diagnostic", "diagnostic"),
      &JsBradgeRuntime::record_commercial_script_diagnostic);
  ClassDB::bind_method(D_METHOD("register_script_instance"), &JsBradgeRuntime::register_script_instance);
  ClassDB::bind_method(D_METHOD("unregister_script_instance"), &JsBradgeRuntime::unregister_script_instance);
  ClassDB::bind_method(D_METHOD("dispose_runtime"), &JsBradgeRuntime::dispose_runtime);
}

void JsBradgeRuntime::initialize_runtime(const Dictionary &options) {
  initialized = quickjs.initialize();
  if (options.has("bundleName")) {
    bundle_name = String(options["bundleName"]);
  }
}

void JsBradgeRuntime::load_bundle_manifest(const Dictionary &manifest) {
  quickjs.evaluate("globalThis.__jsbradgeNativeRuntimeReady = true; 'ok';", "jsbradge-bootstrap.js");
  if (manifest.has("name")) {
    bundle_name = String(manifest["name"]);
  }
}

Dictionary JsBradgeRuntime::dispatch_behaviour_event(const Dictionary &event) {
  recent_events.push_back(event);
  while (recent_events.size() > 200) {
    recent_events.remove_at(0);
  }

  Dictionary result;
  result["status"] = "native_runtime_scaffold";
  if (event.has("payload")) {
    Dictionary payload = event["payload"];
    if (payload.has("handle")) {
      result["handle"] = payload["handle"];
    }
  }
  return result;
}

Dictionary JsBradgeRuntime::get_runtime_snapshot() const {
  Dictionary backend;
  backend["id"] = "editor-quickjs-ng";
  backend["kind"] = "native-embedded";
  backend["engine"] = "quickjs-ng";

  Dictionary snapshot;
  snapshot["backend"] = backend;
  snapshot["initialized"] = initialized;
  snapshot["bundleName"] = bundle_name;
  snapshot["instanceCount"] = instance_count;
  snapshot["recentEvents"] = recent_events.duplicate(true);
  snapshot["commercialScriptDiagnostics"] = commercial_script_diagnostics.duplicate(true);
  return snapshot;
}

Dictionary JsBradgeRuntime::debug_snapshot() const {
  return get_runtime_snapshot();
}

void JsBradgeRuntime::record_commercial_script_diagnostic(const Dictionary &diagnostic) {
  commercial_script_diagnostics.push_back(diagnostic);
  while (commercial_script_diagnostics.size() > 200) {
    commercial_script_diagnostics.remove_at(0);
  }
}

void JsBradgeRuntime::register_script_instance() {
  instance_count += 1;
}

void JsBradgeRuntime::unregister_script_instance() {
  if (instance_count > 0) {
    instance_count -= 1;
  }
}

void JsBradgeRuntime::dispose_runtime() {
  quickjs.dispose();
  initialized = false;
  bundle_name = "";
  instance_count = 0;
  recent_events.clear();
  commercial_script_diagnostics.clear();
}

} // namespace godot
