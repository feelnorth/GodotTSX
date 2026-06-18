#pragma once

#include "godot_typed_binding_ids.h"

namespace jsb::typed {

struct JsbTypedCallContext;

void jsb_typed_call_Object_get_instance_id(JsbTypedCallContext *context);
void jsb_typed_call_Node_get_node(JsbTypedCallContext *context);
void jsb_typed_call_RigidBody3D_apply_central_impulse(JsbTypedCallContext *context);

} // namespace jsb::typed
