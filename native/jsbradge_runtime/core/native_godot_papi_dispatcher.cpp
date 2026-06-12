#include "native_godot_papi_dispatcher.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/classes/input.hpp>
#include <godot_cpp/classes/input_event_key.hpp>
#include <godot_cpp/classes/input_event_mouse_button.hpp>
#include <godot_cpp/classes/input_event_mouse_motion.hpp>
#include <godot_cpp/classes/input_event_screen_touch.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/time.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/typed_array.hpp>

namespace godot {

namespace {

String string_param(const Dictionary &params, const String &key, const String &fallback = String()) {
  return String(params.get(key, fallback));
}

bool dictionary_has_non_empty_string(const Dictionary &params, const String &key) {
  return params.has(key) && !String(params.get(key, "")).is_empty();
}

} // namespace

NativeGodotPapiDispatcher::NativeGodotPapiDispatcher() :
    variant_codec(&object_store) {
}

void NativeGodotPapiDispatcher::set_owner(Node *owner_node) {
  owner = owner_node;
}

Dictionary NativeGodotPapiDispatcher::register_external_object(const String &handle, Object *object, const String &type_hint) {
  if (handle.is_empty()) {
    return fail("papi.object.register_external", "missing_external_object_handle", "External object handle is required.");
  }
  if (object == nullptr) {
    return fail("papi.object.register_external", "missing_external_object", "External Godot object is required.");
  }
  const String resolved_type_hint = !type_hint.is_empty() ? type_hint : object->get_class();
  return ok("papi.object.register_external", object_store.register_object(handle, object, resolved_type_hint));
}

void NativeGodotPapiDispatcher::record_input_event(const Ref<InputEvent> &event) {
  if (event.is_null()) {
    return;
  }

  InputEventMouseButton *mouse_event = Object::cast_to<InputEventMouseButton>(event.ptr());
  if (mouse_event != nullptr) {
    const int64_t button = int64_t(mouse_event->get_button_index());
    input_mouse_position = mouse_event->get_position();
    Dictionary &edges = mouse_event->is_pressed() ? input_mouse_down_buttons : input_mouse_up_buttons;
    edges[button] = int64_t(edges.get(button, int64_t(0))) + 1;
    return;
  }

  InputEventMouseMotion *motion_event = Object::cast_to<InputEventMouseMotion>(event.ptr());
  if (motion_event != nullptr) {
    input_mouse_position = motion_event->get_position();
    return;
  }

  InputEventKey *key_event = Object::cast_to<InputEventKey>(event.ptr());
  if (key_event != nullptr && !key_event->is_echo()) {
    Dictionary &edges = key_event->is_pressed() ? input_key_down_events : input_key_up_events;
    const int64_t keycode = int64_t(key_event->get_keycode());
    const int64_t physical_keycode = int64_t(key_event->get_physical_keycode());
    edges[keycode] = int64_t(edges.get(keycode, int64_t(0))) + 1;
    if (physical_keycode != keycode) {
      edges[physical_keycode] = int64_t(edges.get(physical_keycode, int64_t(0))) + 1;
    }
    return;
  }

  InputEventScreenTouch *touch_event = Object::cast_to<InputEventScreenTouch>(event.ptr());
  if (touch_event != nullptr) {
    const int64_t touch_index = int64_t(touch_event->get_index());
    if (touch_event->is_pressed()) {
      input_touch_start_edges += 1;
      input_touches[touch_index] = true;
      input_touch_positions[touch_index] = touch_event->get_position();
    } else {
      input_touches.erase(touch_index);
      input_touch_positions.erase(touch_index);
    }
  }
}

Dictionary NativeGodotPapiDispatcher::dispatch_api_call(const String &op, const Dictionary &params) {
  const uint64_t started = Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_usec() : 0;
  dispatch_count += 1;

  Dictionary result;
  if (op == "papi.node.get") {
    result = dispatch_node_get(params);
  } else if (op == "papi.node.get_child") {
    result = dispatch_node_get_child(params);
  } else if (op == "papi.node.get_parent") {
    result = dispatch_node_get_parent(params);
  } else if (op == "papi.node.get_tree") {
    result = dispatch_node_get_tree(params);
  } else if (op == "papi.class.create") {
    result = dispatch_class_create(params);
  } else if (op == "papi.object.get") {
    result = dispatch_object_get(params);
  } else if (op == "papi.object.set") {
    result = dispatch_object_set(params);
  } else if (op == "papi.object.call") {
    result = dispatch_object_call(params);
  } else if (op == "papi.object.is_valid") {
    result = dispatch_object_is_valid(params);
  } else if (op == "papi.object.release") {
    result = dispatch_object_release(params);
  } else if (op == "papi.resource.load") {
    result = dispatch_resource_load(params);
  } else if (op == "papi.scene.instantiate") {
    result = dispatch_scene_instantiate(params);
  } else if (op == "papi.scene.change_to_file") {
    result = dispatch_scene_change_to_file(params);
  } else if (op == "papi.scene.reload_current") {
    result = dispatch_scene_reload_current(params);
  } else if (op == "papi.singleton.get") {
    result = dispatch_singleton_get(params);
  } else if (op == "papi.signal.connect") {
    result = dispatch_signal_connect(params);
  } else if (op == "papi.signal.disconnect") {
    result = dispatch_signal_disconnect(params);
  } else {
    result = fail(op, "native_papi_unknown_op", "Unsupported native PAPI operation.");
  }

  if (!bool(Variant(result.get("ok", false)))) {
    failed_dispatch_count += 1;
  }
  if (started != 0 && Time::get_singleton() != nullptr) {
    const uint64_t elapsed = Time::get_singleton()->get_ticks_usec() - started;
    total_dispatch_usec += elapsed;
    if (elapsed > max_dispatch_usec) {
      max_dispatch_usec = elapsed;
    }
  }

  return result;
}

Dictionary NativeGodotPapiDispatcher::get_dispatcher_stats() const {
  Dictionary stats;
  stats["dispatcherBackend"] = "native-cpp";
  stats["dispatchCount"] = static_cast<int64_t>(dispatch_count);
  stats["failedDispatchCount"] = static_cast<int64_t>(failed_dispatch_count);
  stats["avgDispatchUsec"] = dispatch_count == 0 ? 0.0 : double(total_dispatch_usec) / double(dispatch_count);
  stats["maxDispatchUsec"] = static_cast<int64_t>(max_dispatch_usec);
  stats["objectStore"] = object_store.get_store_stats();
  return stats;
}

void NativeGodotPapiDispatcher::reset_dispatcher_stats() {
  dispatch_count = 0;
  failed_dispatch_count = 0;
  total_dispatch_usec = 0;
  max_dispatch_usec = 0;
}

void NativeGodotPapiDispatcher::clear() {
  object_store.clear();
  reset_dispatcher_stats();
  input_mouse_down_buttons.clear();
  input_mouse_up_buttons.clear();
  input_key_down_events.clear();
  input_key_up_events.clear();
  input_touches.clear();
  input_touch_positions.clear();
  signal_callbacks.clear();
  input_mouse_position = Vector2();
  input_touch_start_edges = 0;
}

Dictionary NativeGodotPapiDispatcher::ok(const String &op, const Variant &value) {
  Dictionary result;
  result["ok"] = true;
  result["command"] = "api_call";
  result["op"] = op;
  result["value"] = value;
  result["snapshot"] = make_snapshot();
  return result;
}

Dictionary NativeGodotPapiDispatcher::fail(const String &op, const String &code, const String &message, const Dictionary &context) {
  Dictionary details = context.duplicate(true);
  details["command"] = "api_call";
  details["op"] = op;
  details["message"] = code;

  Dictionary result;
  result["ok"] = false;
  result["command"] = "api_call";
  result["op"] = op;
  result["error"] = code;
  result["errorCode"] = code;
  result["message"] = message;
  result["details"] = details;
  result["context"] = details.duplicate(true);
  result["snapshot"] = make_snapshot();
  return result;
}

Dictionary NativeGodotPapiDispatcher::make_snapshot() const {
  Dictionary snapshot;
  snapshot["dispatcherBackend"] = "native-cpp";
  snapshot["dispatcherStats"] = get_dispatcher_stats();
  return snapshot;
}

Dictionary NativeGodotPapiDispatcher::make_error_context(const String &op, const Dictionary &params, Object *target) const {
  Dictionary context;
  context["op"] = op;
  context["target"] = String(params.get("target", params.get("handle", "")));
  context["property"] = String(params.get("property", ""));
  context["method"] = String(params.get("method", ""));
  context["className"] = target != nullptr ? target->get_class() : String();
  context["params"] = params.duplicate(true);
  return context;
}

bool NativeGodotPapiDispatcher::object_has_property(Object *target, const String &property_name) const {
  if (target == nullptr || property_name.is_empty()) {
    return false;
  }

  const TypedArray<Dictionary> property_list = target->get_property_list();
  for (int64_t index = 0; index < property_list.size(); index += 1) {
    const Dictionary property = property_list[index];
    if (String(property.get("name", "")) == property_name) {
      return true;
    }
  }
  return false;
}

String NativeGodotPapiDispatcher::get_handle_param(const Dictionary &params, const String &primary_key, const String &fallback_key) const {
  if (dictionary_has_non_empty_string(params, primary_key)) {
    return String(params.get(primary_key, ""));
  }
  if (!fallback_key.is_empty() && dictionary_has_non_empty_string(params, fallback_key)) {
    return String(params.get(fallback_key, ""));
  }
  return String();
}

Object *NativeGodotPapiDispatcher::resolve_object_param(const Dictionary &params, const String &primary_key, const String &fallback_key) const {
  const String handle = get_handle_param(params, primary_key, fallback_key);
  if (!handle.is_empty()) {
    return object_store.resolve_object(handle);
  }

  Variant input = params.get(primary_key, Variant());
  if (input.get_type() == Variant::NIL && !fallback_key.is_empty()) {
    input = params.get(fallback_key, Variant());
  }

  const Variant decoded = const_cast<NativeGodotVariantCodec *>(&variant_codec)->decode_variant(input);
  if (decoded.get_type() != Variant::OBJECT) {
    return nullptr;
  }

  Object *object = decoded;
  return object;
}

bool NativeGodotPapiDispatcher::consume_input_edge(Dictionary &edges, int64_t key) {
  const int64_t count = int64_t(edges.get(key, int64_t(0)));
  if (count <= 0) {
    return false;
  }
  if (count == 1) {
    edges.erase(key);
  } else {
    edges[key] = count - 1;
  }
  return true;
}

int64_t NativeGodotPapiDispatcher::consume_touch_count() {
  if (input_touches.size() > 0) {
    input_touch_start_edges = 0;
    return input_touches.size();
  }
  if (input_touch_start_edges > 0) {
    input_touch_start_edges -= 1;
    return 1;
  }
  return 0;
}

Array NativeGodotPapiDispatcher::get_touch_positions() const {
  Array positions;
  Array touch_indices = input_touches.keys();
  touch_indices.sort();
  for (int64_t index = 0; index < touch_indices.size(); index += 1) {
    const Variant touch_index = touch_indices[index];
    positions.push_back(input_touch_positions.get(touch_index, Vector2()));
  }
  return positions;
}

int64_t NativeGodotPapiDispatcher::get_signal_argument_count(Object *target, const String &signal_name) const {
  if (target == nullptr || signal_name.is_empty()) {
    return 0;
  }

  const TypedArray<Dictionary> signal_list = target->get_signal_list();
  for (int64_t index = 0; index < signal_list.size(); index += 1) {
    const Dictionary signal_info = signal_list[index];
    if (String(signal_info.get("name", "")) != signal_name) {
      continue;
    }
    const Variant args = signal_info.get("args", Array());
    return args.get_type() == Variant::ARRAY ? int64_t(Array(args).size()) : 0;
  }
  return 0;
}

Callable NativeGodotPapiDispatcher::make_signal_callable(int64_t arg_count, const String &callback_id, const String &signal_name) const {
  if (owner == nullptr) {
    return Callable();
  }

  const int64_t clamped_arg_count = arg_count < 0 ? 0 : (arg_count > 4 ? 4 : arg_count);
  const StringName method_name = StringName(String("_on_api_signal_") + String::num_int64(clamped_arg_count));
  return Callable(owner, method_name).bind(callback_id, signal_name);
}

Dictionary NativeGodotPapiDispatcher::dispatch_input_call(const String &method_name, const Array &args) {
  if (method_name == "get_mouse_button_down") {
    if (args.size() < 1) {
      return fail("papi.object.call", "missing_input_button", "Input button argument is required.");
    }
    return ok("papi.object.call", variant_codec.encode_variant(consume_input_edge(input_mouse_down_buttons, int64_t(args[0]))));
  }
  if (method_name == "get_mouse_button_up") {
    if (args.size() < 1) {
      return fail("papi.object.call", "missing_input_button", "Input button argument is required.");
    }
    return ok("papi.object.call", variant_codec.encode_variant(consume_input_edge(input_mouse_up_buttons, int64_t(args[0]))));
  }
  if (method_name == "get_mouse_button") {
    if (args.size() < 1) {
      return fail("papi.object.call", "missing_input_button", "Input button argument is required.");
    }
    Input *input = Input::get_singleton();
    return ok("papi.object.call", variant_codec.encode_variant(input != nullptr && input->is_mouse_button_pressed(MouseButton(int64_t(args[0])))));
  }
  if (method_name == "get_touch_count") {
    return ok("papi.object.call", variant_codec.encode_variant(consume_touch_count()));
  }
  if (method_name == "get_touch_position") {
    if (args.size() < 1) {
      return fail("papi.object.call", "missing_input_touch_index", "Input touch index argument is required.");
    }
    return ok("papi.object.call", variant_codec.encode_variant(input_touch_positions.get(int64_t(args[0]), Vector2())));
  }
  if (method_name == "get_touch_positions") {
    return ok("papi.object.call", variant_codec.encode_variant(get_touch_positions()));
  }
  if (method_name == "get_mouse_position") {
    return ok("papi.object.call", variant_codec.encode_variant(input_mouse_position));
  }
  if (method_name == "get_key_down") {
    if (args.size() < 1) {
      return fail("papi.object.call", "missing_input_keycode", "Input keycode argument is required.");
    }
    return ok("papi.object.call", variant_codec.encode_variant(consume_input_edge(input_key_down_events, int64_t(args[0]))));
  }
  if (method_name == "get_key_up") {
    if (args.size() < 1) {
      return fail("papi.object.call", "missing_input_keycode", "Input keycode argument is required.");
    }
    return ok("papi.object.call", variant_codec.encode_variant(consume_input_edge(input_key_up_events, int64_t(args[0]))));
  }
  if (method_name == "is_key_pressed") {
    if (args.size() < 1) {
      return fail("papi.object.call", "missing_input_keycode", "Input keycode argument is required.");
    }
    Input *input = Input::get_singleton();
    return ok("papi.object.call", variant_codec.encode_variant(input != nullptr && input->is_key_pressed(Key(int64_t(args[0])))));
  }
  if (method_name == "is_physical_key_pressed") {
    if (args.size() < 1) {
      return fail("papi.object.call", "missing_input_keycode", "Input keycode argument is required.");
    }
    Input *input = Input::get_singleton();
    return ok("papi.object.call", variant_codec.encode_variant(input != nullptr && input->is_physical_key_pressed(Key(int64_t(args[0])))));
  }

  Dictionary result;
  result["handled"] = false;
  return result;
}

Dictionary NativeGodotPapiDispatcher::dispatch_signal_connect(const Dictionary &params) {
  Object *target = resolve_object_param(params, "target", "handle");
  if (target == nullptr) {
    return fail("papi.signal.connect", "object_handle_not_found", "Target object is not valid.", make_error_context("papi.signal.connect", params));
  }

  const String signal_name = string_param(params, "signalName", string_param(params, "signal"));
  if (signal_name.is_empty()) {
    return fail("papi.signal.connect", "missing_signal_name", "Signal name is required.", make_error_context("papi.signal.connect", params, target));
  }
  if (!target->has_signal(StringName(signal_name))) {
    return fail("papi.signal.connect", "signal_not_found", "Signal was not found on the target object.", make_error_context("papi.signal.connect", params, target));
  }

  const String callback_id = string_param(params, "callbackId");
  Callable callable;
  const Variant callable_value = params.get("callable", Variant());
  if (callable_value.get_type() != Variant::NIL) {
    const Variant decoded_callable = variant_codec.decode_variant(callable_value);
    if (decoded_callable.get_type() == Variant::CALLABLE) {
      callable = Callable(decoded_callable);
    }
  }

  const int64_t arg_count = get_signal_argument_count(target, signal_name);
  if (callable.is_null()) {
    if (callback_id.is_empty()) {
      return fail("papi.signal.connect", "missing_signal_callback", "Signal connection requires callbackId or callable.", make_error_context("papi.signal.connect", params, target));
    }
    callable = make_signal_callable(arg_count, callback_id, signal_name);
  }
  if (callable.is_null()) {
    return fail("papi.signal.connect", "signal_callable_unavailable", "Native signal callable is not available.", make_error_context("papi.signal.connect", params, target));
  }

  if (!target->is_connected(StringName(signal_name), callable)) {
    const Error error = target->connect(StringName(signal_name), callable);
    if (error != OK) {
      Dictionary context = make_error_context("papi.signal.connect", params, target);
      context["godotError"] = static_cast<int64_t>(error);
      return fail("papi.signal.connect", "signal_connect_failed", "Object.connect failed.", context);
    }
  }

  if (!callback_id.is_empty()) {
    Dictionary registration;
    registration["target"] = get_handle_param(params, "target", "handle");
    registration["signalName"] = signal_name;
    registration["callbackId"] = callback_id;
    registration["callable"] = callable;
    registration["argCount"] = arg_count;
    signal_callbacks[callback_id] = registration;
  }

  Dictionary value;
  value["callbackId"] = callback_id;
  value["signalName"] = signal_name;
  value["connected"] = true;
  return ok("papi.signal.connect", value);
}

Dictionary NativeGodotPapiDispatcher::dispatch_signal_disconnect(const Dictionary &params) {
  Object *target = resolve_object_param(params, "target", "handle");
  if (target == nullptr) {
    return fail("papi.signal.disconnect", "object_handle_not_found", "Target object is not valid.", make_error_context("papi.signal.disconnect", params));
  }

  const String signal_name = string_param(params, "signalName", string_param(params, "signal"));
  if (signal_name.is_empty()) {
    return fail("papi.signal.disconnect", "missing_signal_name", "Signal name is required.", make_error_context("papi.signal.disconnect", params, target));
  }

  const String callback_id = string_param(params, "callbackId");
  Callable callable;
  if (!callback_id.is_empty() && signal_callbacks.has(callback_id)) {
    const Dictionary registration = signal_callbacks[callback_id];
    const Variant registered_callable = registration.get("callable", Variant());
    if (registered_callable.get_type() == Variant::CALLABLE) {
      callable = Callable(registered_callable);
    }
  }

  const Variant callable_value = params.get("callable", Variant());
  if (callable.is_null() && callable_value.get_type() != Variant::NIL) {
    const Variant decoded_callable = variant_codec.decode_variant(callable_value);
    if (decoded_callable.get_type() == Variant::CALLABLE) {
      callable = Callable(decoded_callable);
    }
  }

  if (callable.is_null()) {
    const int64_t arg_count = get_signal_argument_count(target, signal_name);
    callable = make_signal_callable(arg_count, callback_id, signal_name);
  }
  if (!callable.is_null() && target->has_signal(StringName(signal_name)) && target->is_connected(StringName(signal_name), callable)) {
    target->disconnect(StringName(signal_name), callable);
  }
  if (!callback_id.is_empty()) {
    signal_callbacks.erase(callback_id);
  }

  Dictionary value;
  value["callbackId"] = callback_id;
  value["signalName"] = signal_name;
  value["connected"] = false;
  return ok("papi.signal.disconnect", value);
}

Dictionary NativeGodotPapiDispatcher::dispatch_node_get(const Dictionary &params) {
  if (owner == nullptr) {
    return fail("papi.node.get", "native_papi_owner_missing", "JsBradgeRuntime owner node is not available.");
  }

  const String path = string_param(params, "path");
  const String handle = string_param(params, "handle", path);
  Node *node = owner->get_node_or_null(NodePath(path));
  if (node == nullptr) {
    Dictionary context;
    context["path"] = path;
    return fail("papi.node.get", "node_not_found", "Node path was not found.", context);
  }

  return ok("papi.node.get", object_store.register_object(handle, node, "Node"));
}

Dictionary NativeGodotPapiDispatcher::dispatch_node_get_child(const Dictionary &params) {
  const String parent_handle = get_handle_param(params, "parent", "target");
  Node *parent = Object::cast_to<Node>(resolve_object_param(params, "parent", "target"));
  if (parent == nullptr) {
    return fail("papi.node.get_child", "node_handle_not_found", "Parent node handle was not found.", make_error_context("papi.node.get_child", params));
  }

  const int64_t index = int64_t(params.get("index", 0));
  if (index < 0 || index >= parent->get_child_count()) {
    return fail("papi.node.get_child", "child_index_out_of_range", "Child node index is outside the target node range.", make_error_context("papi.node.get_child", params, parent));
  }

  const String default_handle = String("child_") + parent_handle + String("_") + String::num_int64(index);
  const String handle = string_param(params, "handle", default_handle);
  return ok("papi.node.get_child", object_store.register_object(handle, parent->get_child(static_cast<int>(index)), "Node"));
}

Dictionary NativeGodotPapiDispatcher::dispatch_node_get_parent(const Dictionary &params) {
  const String child_handle = get_handle_param(params, "child", "target");
  Node *child = Object::cast_to<Node>(resolve_object_param(params, "child", "target"));
  if (child == nullptr) {
    return fail("papi.node.get_parent", "node_handle_not_found", "Child node handle was not found.", make_error_context("papi.node.get_parent", params));
  }
  Node *parent = child->get_parent();
  if (parent == nullptr) {
    return fail("papi.node.get_parent", "parent_not_found", "Target node does not have a parent.", make_error_context("papi.node.get_parent", params, child));
  }

  const String default_handle = String("parent_") + child_handle;
  const String handle = string_param(params, "handle", default_handle);
  return ok("papi.node.get_parent", object_store.register_object(handle, parent, "Node"));
}

Dictionary NativeGodotPapiDispatcher::dispatch_node_get_tree(const Dictionary &params) {
  if (owner == nullptr || owner->get_tree() == nullptr) {
    return fail("papi.node.get_tree", "tree_not_found", "SceneTree is not available.");
  }

  const String handle = string_param(params, "handle", "scene_tree");
  return ok("papi.node.get_tree", object_store.register_object(handle, owner->get_tree(), "SceneTree"));
}

Dictionary NativeGodotPapiDispatcher::dispatch_class_create(const Dictionary &params) {
  Array args = params.get("args", Array());
  if (args.size() > 0) {
    return fail("papi.class.create", "constructor_args_unsupported", "Constructor arguments are not supported.", make_error_context("papi.class.create", params));
  }

  const String class_name = string_param(params, "className", "Node");
  const String handle = string_param(params, "handle", class_name);
  if (!ClassDB::class_exists(class_name)) {
    Dictionary context = make_error_context("papi.class.create", params);
    context["className"] = class_name;
    return fail("papi.class.create", "class_not_found", "Godot class does not exist.", context);
  }

  Object *object = ClassDB::instantiate(class_name);
  if (object == nullptr) {
    Dictionary context = make_error_context("papi.class.create", params);
    context["className"] = class_name;
    return fail("papi.class.create", "class_instantiate_failed", "Godot class could not be instantiated.", context);
  }

  return ok("papi.class.create", object_store.register_object(handle, object, class_name, true));
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_get(const Dictionary &params) {
  Object *object = resolve_object_param(params, "target", "handle");
  if (object == nullptr) {
    return fail("papi.object.get", "object_handle_not_found", "Target object is not valid.", make_error_context("papi.object.get", params));
  }

  const String property_name = string_param(params, "property");
  if (property_name.is_empty()) {
    return fail("papi.object.get", "missing_property", "Property name is required.", make_error_context("papi.object.get", params, object));
  }
  if (!object_has_property(object, property_name)) {
    return fail("papi.object.get", "property_not_found", "Property was not found on the target object.", make_error_context("papi.object.get", params, object));
  }

  const Variant value = object->get(StringName(property_name));
  return ok("papi.object.get", variant_codec.encode_variant(value));
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_set(const Dictionary &params) {
  Object *object = resolve_object_param(params, "target", "handle");
  if (object == nullptr) {
    return fail("papi.object.set", "object_handle_not_found", "Target object is not valid.", make_error_context("papi.object.set", params));
  }

  const String property_name = string_param(params, "property");
  if (property_name.is_empty()) {
    return fail("papi.object.set", "missing_property", "Property name is required.", make_error_context("papi.object.set", params, object));
  }
  if (!object_has_property(object, property_name)) {
    return fail("papi.object.set", "property_not_found", "Property was not found on the target object.", make_error_context("papi.object.set", params, object));
  }

  object->set(StringName(property_name), variant_codec.decode_variant(params.get("value", Variant())));
  return ok("papi.object.set", Variant());
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_call(const Dictionary &params) {
  Object *object = resolve_object_param(params, "target", "handle");
  if (object == nullptr) {
    return fail("papi.object.call", "object_handle_not_found", "Target object is not valid.", make_error_context("papi.object.call", params));
  }

  const String method_name = string_param(params, "method");
  if (method_name.is_empty()) {
    return fail("papi.object.call", "missing_method", "Method name is required.", make_error_context("papi.object.call", params, object));
  }

  Array decoded_args;
  const Variant raw_args = params.get("args", Array());
  if (raw_args.get_type() == Variant::ARRAY) {
    const Array args = raw_args;
    for (int64_t index = 0; index < args.size(); index += 1) {
      decoded_args.append(variant_codec.decode_variant(args[index]));
    }
  }

  if (object == Input::get_singleton()) {
    Dictionary input_result = dispatch_input_call(method_name, decoded_args);
    if (!input_result.has("handled") || bool(Variant(input_result.get("handled", true)))) {
      return input_result;
    }
  }

  if (!object->has_method(StringName(method_name))) {
    return fail("papi.object.call", "method_not_found", "Method was not found on the target object.", make_error_context("papi.object.call", params, object));
  }

  const Variant call_result = object->callv(StringName(method_name), decoded_args);
  return ok("papi.object.call", variant_codec.encode_variant(call_result));
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_is_valid(const Dictionary &params) {
  const String handle = get_handle_param(params, "target", "handle");
  return ok("papi.object.is_valid", object_store.is_valid(handle));
}

Dictionary NativeGodotPapiDispatcher::dispatch_object_release(const Dictionary &params) {
  const String handle = get_handle_param(params, "target", "handle");
  object_store.release_handle(handle);
  return ok("papi.object.release", Variant());
}

Dictionary NativeGodotPapiDispatcher::dispatch_resource_load(const Dictionary &params) {
  const String path = string_param(params, "path");
  const String handle = string_param(params, "handle", path);
  ResourceLoader *loader = ResourceLoader::get_singleton();
  Ref<Resource> resource = loader != nullptr ? loader->load(path) : Ref<Resource>();
  if (resource.is_null()) {
    Dictionary context;
    context["path"] = path;
    return fail("papi.resource.load", "resource_not_found", "ResourceLoader failed to load the resource.", context);
  }

  return ok("papi.resource.load", object_store.register_object(handle, resource.ptr(), resource->get_class()));
}

Dictionary NativeGodotPapiDispatcher::dispatch_scene_instantiate(const Dictionary &params) {
  Ref<PackedScene> packed_scene;
  const String path = string_param(params, "path");
  const String handle = string_param(params, "handle", path);
  if (!path.is_empty()) {
    ResourceLoader *loader = ResourceLoader::get_singleton();
    Ref<Resource> resource = loader != nullptr ? loader->load(path) : Ref<Resource>();
    packed_scene = resource;
  } else {
    const Variant resource_value = variant_codec.decode_variant(params.get("resource", Variant()));
    if (resource_value.get_type() == Variant::OBJECT) {
      Object *resource_object = resource_value;
      PackedScene *scene_object = Object::cast_to<PackedScene>(resource_object);
      if (scene_object != nullptr) {
        packed_scene = Ref<PackedScene>(scene_object);
      }
    }
  }

  if (packed_scene.is_null()) {
    Dictionary context;
    context["path"] = path;
    return fail("papi.scene.instantiate", "packed_scene_not_found", "PackedScene resource was not found.", context);
  }

  Node *instance = packed_scene->instantiate();
  if (instance == nullptr) {
    return fail("papi.scene.instantiate", "scene_instantiate_failed", "PackedScene.instantiate returned null.");
  }

  return ok("papi.scene.instantiate", object_store.register_object(handle, instance, instance->get_class(), true));
}

Dictionary NativeGodotPapiDispatcher::dispatch_scene_change_to_file(const Dictionary &params) {
  if (owner == nullptr || owner->get_tree() == nullptr) {
    return fail("papi.scene.change_to_file", "tree_not_found", "SceneTree is not available.");
  }

  const String path = string_param(params, "path");
  const Error error = owner->get_tree()->change_scene_to_file(path);
  if (error != OK) {
    Dictionary context;
    context["path"] = path;
    context["error"] = static_cast<int64_t>(error);
    return fail("papi.scene.change_to_file", "change_scene_failed", "SceneTree.change_scene_to_file failed.", context);
  }

  return ok("papi.scene.change_to_file", Variant());
}

Dictionary NativeGodotPapiDispatcher::dispatch_scene_reload_current(const Dictionary &params) {
  if (owner == nullptr || owner->get_tree() == nullptr) {
    return fail("papi.scene.reload_current", "tree_not_found", "SceneTree is not available.");
  }

  const Error error = owner->get_tree()->reload_current_scene();
  if (error != OK) {
    Dictionary context;
    context["error"] = static_cast<int64_t>(error);
    return fail("papi.scene.reload_current", "reload_scene_failed", "SceneTree.reload_current_scene failed.", context);
  }

  return ok("papi.scene.reload_current", Variant());
}

Dictionary NativeGodotPapiDispatcher::dispatch_singleton_get(const Dictionary &params) {
  const String singleton_name = string_param(params, "name", string_param(params, "singletonName"));
  const String handle = string_param(params, "handle", singleton_name);
  Object *singleton = nullptr;

  if (singleton_name == "Engine") {
    singleton = Engine::get_singleton();
  } else if (singleton_name == "Input") {
    singleton = Input::get_singleton();
  } else {
    Engine *engine = Engine::get_singleton();
    if (engine != nullptr && engine->has_singleton(singleton_name)) {
      singleton = engine->get_singleton(singleton_name);
    }
  }

  if (singleton == nullptr) {
    Dictionary context;
    context["name"] = singleton_name;
    context["singletonName"] = singleton_name;
    return fail("papi.singleton.get", "singleton_not_found", "Engine singleton is not registered.", context);
  }

  return ok("papi.singleton.get", object_store.register_object(handle, singleton, singleton->get_class()));
}

} // namespace godot
