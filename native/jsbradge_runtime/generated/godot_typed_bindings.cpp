#include "godot_typed_bindings.h"

namespace jsb::typed {

struct JsbTypedCallContext {
  void *instance;
  const void **args;
  void *ret;
};

void jsb_typed_call_Object_get_instance_id(JsbTypedCallContext *context) {
  // Typed ABI method id: 3000
  (void)context;
  // Generated dispatch uses Godot ptrcall-compatible argument storage.
  const char *dispatch_kind = "ptrcall";
  (void)dispatch_kind;
}

void jsb_typed_call_Node_get_node(JsbTypedCallContext *context) {
  // Typed ABI method id: 3002
  (void)context;
  // Generated dispatch uses Godot ptrcall-compatible argument storage.
  const char *dispatch_kind = "ptrcall";
  (void)dispatch_kind;
}

void jsb_typed_call_RigidBody3D_apply_central_impulse(JsbTypedCallContext *context) {
  // Typed ABI method id: 3001
  (void)context;
  // Generated dispatch uses Godot ptrcall-compatible argument storage.
  const char *dispatch_kind = "ptrcall";
  (void)dispatch_kind;
}

} // namespace jsb::typed
