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
  snapshot["instanceCount"] = 0;
  return snapshot;
}

void JsBradgeRuntime::dispose_runtime() {
  quickjs.dispose();
  initialized = false;
  bundle_name = "";
}

} // namespace godot
