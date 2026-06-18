#include "godot_typed_bindings.h"

#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/method_bind.hpp>

namespace jsb::typed {

struct JsbTypedCallContext {
  void *instance;
  const void **args;
  void *ret;
};

void jsb_typed_call_Object_get_instance_id(JsbTypedCallContext *context) {
  // Typed ABI method id: 3000
  if (!context || !context->instance) {
    return;
  }
  godot::MethodBind *method = godot::ClassDB::get_method("Object", "get_instance_id");
  if (!method) {
    return;
  }
  method->ptrcall(context->instance, context->args, context->ret);
}

void jsb_typed_call_Node_get_node(JsbTypedCallContext *context) {
  // Typed ABI method id: 3002
  if (!context || !context->instance) {
    return;
  }
  godot::MethodBind *method = godot::ClassDB::get_method("Node", "get_node");
  if (!method) {
    return;
  }
  method->ptrcall(context->instance, context->args, context->ret);
}

void jsb_typed_call_RigidBody3D_apply_central_impulse(JsbTypedCallContext *context) {
  // Typed ABI method id: 3001
  if (!context || !context->instance) {
    return;
  }
  godot::MethodBind *method = godot::ClassDB::get_method("RigidBody3D", "apply_central_impulse");
  if (!method) {
    return;
  }
  method->ptrcall(context->instance, context->args, context->ret);
}

} // namespace jsb::typed
