#pragma once

#include "../../core/jsbradge_typed_binding_registry.h"

#include <cstdint>

#if defined(__APPLE__)
#include <JavaScriptCore/JavaScriptCore.h>
#else
typedef const struct OpaqueJSContext *JSContextRef;
#endif

namespace godot {

struct JavaScriptCoreTypedGodotObjectPrivate {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
  uint64_t object_handle = 0;
  bool owns_handle = false;
};

void register_typed_godot_bindings(JSContextRef ctx, JsBradgeTypedBindingRegistry *registry);
void dispose_javascriptcore_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry);

} // namespace godot
