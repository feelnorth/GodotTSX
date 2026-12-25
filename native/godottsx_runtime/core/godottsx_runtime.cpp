#include "godottsx_runtime.h"

#include "godottsx_bundle_crypto.h"
#include "godottsx_engine_object_host_client.h"
#include "godottsx_engine_typed_host_client.h"
#include "godottsx_typed_call_frame.h"
#include "godottsx_typed_class_id.h"
#include "native_godot_variant_codec.h"
#include "../generated/godot_typed_binding_ids.h"
#include "../generated/godot_builtin_method_bindings.h"
#include "../generated/godot_ptrcall_bindings.h"
#include "../generated/godot_typed_bindings.h"
#if defined(WEB_ENABLED)
#include "../web/godottsx_typed_abi_v2.h"
#if defined(GODOTTSX_WEB_DIRECT_LIFECYCLE)
#include "../web/web_direct_lifecycle.h"
#endif
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
#include "../web/web_colocated_hotupdate_bridge.h"
#endif
#endif

#include <godot_cpp/classes/dir_access.hpp>
#include <godot_cpp/classes/display_server.hpp>
#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/classes/input.hpp>
#include <godot_cpp/classes/input_event_mouse_button.hpp>
#include <godot_cpp/classes/input_event_screen_touch.hpp>
#include <godot_cpp/classes/java_script_bridge.hpp>
#include <godot_cpp/classes/json.hpp>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/performance.hpp>
#include <godot_cpp/classes/project_settings.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
#include <godot_cpp/classes/scene_tree.hpp>
#include <godot_cpp/classes/thread.hpp>
#endif
#include <godot_cpp/classes/time.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/gdextension_interface_loader.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
#include <godot_cpp/variant/callable_custom.hpp>
#endif
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_color_array.hpp>
#include <godot_cpp/variant/packed_float32_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_int32_array.hpp>
#include <godot_cpp/variant/packed_int64_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/packed_vector2_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>
#include <godot_cpp/variant/packed_vector4_array.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/signal.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/typed_array.hpp>
#include <godot_cpp/variant/utility_functions.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

#include <array>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <climits>
#include <cmath>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <mutex>
#include <optional>
#include <thread>
#include <vector>
#if defined(_WIN32) && (defined(_M_X64) || defined(__x86_64__))
#include <intrin.h>
#endif

namespace godot {

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
using ColocatedTypedSignalTransitionSink = void (*)(
    void *user_data,
    uint64_t target_obj_id,
    const char *signal_name,
    size_t signal_name_len,
    int32_t clamped_arg_count);

namespace {
ColocatedTypedSignalTransitionSink g_colocated_typed_signal_transition_sink = nullptr;
void *g_colocated_typed_signal_transition_user_data = nullptr;
uint32_t g_colocated_typed_signal_callable_scope_depth = 0;
uint64_t g_colocated_typed_signal_callable_scope_epoch = 0;
uint64_t g_colocated_signal_active_epoch = 0;
uint64_t g_colocated_signal_next_epoch = 1;
uint32_t g_colocated_signal_callable_live_count = 0;

inline uint32_t colocated_signal_hash_mix(uint32_t h, uint32_t k) noexcept {
  k *= 0xcc9e2d51u;
  k = (k << 15) | (k >> 17);
  k *= 0x1b873593u;
  h ^= k;
  h = (h << 13) | (h >> 19);
  h = h * 5u + 0xe6546b64u;
  return h;
}

inline uint32_t colocated_signal_hash_fmix32(uint32_t h) noexcept {
  h ^= h >> 16;
  h *= 0x85ebca6bu;
  h ^= h >> 13;
  h *= 0xc2b2ae35u;
  h ^= h >> 16;
  return h;
}

// Colocated-only CallableCustom providing distinct host-visible callback identity per
// (runtime_object_id, signal_epoch, clamped_arg_count, signal_name, callback_id). Owned solely by
// Godot's Object::SignalData connection slot or any host copy and freed via memdelete on release
// (zero unbounded runtime cache, zero strong VM/JS references, zero impact on non-colocated paths).
class GodotTSXColocatedTypedSignalCallable final : public CallableCustom {
  ObjectID runtime_object_id;
  StringName signal_name;
  String callback_id;
  int64_t clamped_arg_count = 0;
  uint64_t signal_epoch = 0;
  uint32_t cached_hash = 0;

public:
  GodotTSXColocatedTypedSignalCallable(
      GodotTSXRuntime *p_runtime,
      const StringName &p_signal_name,
      const String &p_callback_id,
      int64_t p_clamped_arg_count,
      uint64_t p_signal_epoch)
      : runtime_object_id(p_runtime != nullptr ? p_runtime->get_instance_id() : ObjectID()),
        signal_name(p_signal_name),
        callback_id(p_callback_id),
        clamped_arg_count(p_clamped_arg_count),
        signal_epoch(p_signal_epoch) {
    const uint64_t oid = static_cast<uint64_t>(runtime_object_id);
    uint32_t h = 0x7f4a7c15u;
    h = colocated_signal_hash_mix(h, static_cast<uint32_t>(oid & 0xffffffffull));
    h = colocated_signal_hash_mix(h, static_cast<uint32_t>(oid >> 32u));
    h = colocated_signal_hash_mix(h, static_cast<uint32_t>(signal_epoch & 0xffffffffull));
    h = colocated_signal_hash_mix(h, static_cast<uint32_t>(signal_epoch >> 32u));
    h = colocated_signal_hash_mix(h, static_cast<uint32_t>(clamped_arg_count));
    h = colocated_signal_hash_mix(h, static_cast<uint32_t>(String(signal_name).hash()));
    h = colocated_signal_hash_mix(h, static_cast<uint32_t>(callback_id.hash()));
    cached_hash = colocated_signal_hash_fmix32(h);
    ++g_colocated_signal_callable_live_count;
  }

  ~GodotTSXColocatedTypedSignalCallable() override {
    if (g_colocated_signal_callable_live_count > 0) {
      --g_colocated_signal_callable_live_count;
    }
  }

  uint32_t hash() const override {
    return cached_hash;
  }

  String get_as_text() const override {
    return String("GodotTSXColocatedSignal(") + String(signal_name) + ", " + callback_id + ", e" +
        String::num_uint64(signal_epoch) + ")";
  }

  static bool compare_equal(const CallableCustom *p_a, const CallableCustom *p_b) {
    const auto *a = static_cast<const GodotTSXColocatedTypedSignalCallable *>(p_a);
    const auto *b = static_cast<const GodotTSXColocatedTypedSignalCallable *>(p_b);
    return a->runtime_object_id == b->runtime_object_id &&
           a->signal_epoch == b->signal_epoch &&
           a->clamped_arg_count == b->clamped_arg_count &&
           a->signal_name == b->signal_name &&
           a->callback_id == b->callback_id;
  }

  static bool compare_less(const CallableCustom *p_a, const CallableCustom *p_b) {
    const auto *a = static_cast<const GodotTSXColocatedTypedSignalCallable *>(p_a);
    const auto *b = static_cast<const GodotTSXColocatedTypedSignalCallable *>(p_b);
    if (a->runtime_object_id != b->runtime_object_id) {
      return a->runtime_object_id < b->runtime_object_id;
    }
    if (a->signal_epoch != b->signal_epoch) {
      return a->signal_epoch < b->signal_epoch;
    }
    if (a->clamped_arg_count != b->clamped_arg_count) {
      return a->clamped_arg_count < b->clamped_arg_count;
    }
    const String sa(a->signal_name);
    const String sb(b->signal_name);
    if (sa != sb) {
      return sa < sb;
    }
    return a->callback_id < b->callback_id;
  }

  CompareEqualFunc get_compare_equal_func() const override {
    return &compare_equal;
  }

  CompareLessFunc get_compare_less_func() const override {
    return &compare_less;
  }

  ObjectID get_object() const override {
    return runtime_object_id;
  }

  bool is_valid() const override {
    if (signal_epoch == 0ull || signal_epoch != g_colocated_signal_active_epoch) {
      return false;
    }
    return ObjectDB::get_instance(runtime_object_id) != nullptr;
  }

  void call(
      const Variant **p_arguments,
      int p_argcount,
      Variant &r_return_value,
      GDExtensionCallError &r_call_error) const override {
    r_return_value = Variant();
    if (signal_epoch == 0ull || signal_epoch != g_colocated_signal_active_epoch) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INSTANCE_IS_NULL;
      r_call_error.argument = 0;
      r_call_error.expected = 0;
      return;
    }
    Object *obj = ObjectDB::get_instance(runtime_object_id);
    GodotTSXRuntime *runtime = Object::cast_to<GodotTSXRuntime>(obj);
    if (runtime == nullptr) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INSTANCE_IS_NULL;
      r_call_error.argument = 0;
      r_call_error.expected = 0;
      return;
    }
    r_call_error.error = GDEXTENSION_CALL_OK;
    r_call_error.argument = 0;
    r_call_error.expected = 0;
    const String sig_str(signal_name);
    switch (clamped_arg_count) {
      case 0:
        runtime->_on_api_signal_0(callback_id, sig_str);
        return;
      case 1: {
        const Variant a0 =
            (p_argcount >= 1 && p_arguments != nullptr && p_arguments[0] != nullptr) ? *p_arguments[0] : Variant();
        runtime->_on_api_signal_1(a0, callback_id, sig_str);
        return;
      }
      case 2: {
        const Variant a0 =
            (p_argcount >= 1 && p_arguments != nullptr && p_arguments[0] != nullptr) ? *p_arguments[0] : Variant();
        const Variant a1 =
            (p_argcount >= 2 && p_arguments != nullptr && p_arguments[1] != nullptr) ? *p_arguments[1] : Variant();
        runtime->_on_api_signal_2(a0, a1, callback_id, sig_str);
        return;
      }
      case 3: {
        const Variant a0 =
            (p_argcount >= 1 && p_arguments != nullptr && p_arguments[0] != nullptr) ? *p_arguments[0] : Variant();
        const Variant a1 =
            (p_argcount >= 2 && p_arguments != nullptr && p_arguments[1] != nullptr) ? *p_arguments[1] : Variant();
        const Variant a2 =
            (p_argcount >= 3 && p_arguments != nullptr && p_arguments[2] != nullptr) ? *p_arguments[2] : Variant();
        runtime->_on_api_signal_3(a0, a1, a2, callback_id, sig_str);
        return;
      }
      default: {
        const Variant a0 =
            (p_argcount >= 1 && p_arguments != nullptr && p_arguments[0] != nullptr) ? *p_arguments[0] : Variant();
        const Variant a1 =
            (p_argcount >= 2 && p_arguments != nullptr && p_arguments[1] != nullptr) ? *p_arguments[1] : Variant();
        const Variant a2 =
            (p_argcount >= 3 && p_arguments != nullptr && p_arguments[2] != nullptr) ? *p_arguments[2] : Variant();
        const Variant a3 =
            (p_argcount >= 4 && p_arguments != nullptr && p_arguments[3] != nullptr) ? *p_arguments[3] : Variant();
        runtime->_on_api_signal_4(a0, a1, a2, a3, callback_id, sig_str);
        return;
      }
    }
  }
};
} // namespace

void godottsx_set_colocated_typed_signal_transition_scope(
    ColocatedTypedSignalTransitionSink sink,
    void *user_data,
    ColocatedTypedSignalTransitionSink *out_prev_sink,
    void **out_prev_user_data) noexcept {
  if (out_prev_sink != nullptr) *out_prev_sink = g_colocated_typed_signal_transition_sink;
  if (out_prev_user_data != nullptr) *out_prev_user_data = g_colocated_typed_signal_transition_user_data;
  g_colocated_typed_signal_transition_sink = sink;
  g_colocated_typed_signal_transition_user_data = user_data;
}

uint64_t godottsx_colocated_signal_active_epoch() noexcept {
  return g_colocated_signal_active_epoch;
}

uint64_t godottsx_colocated_signal_begin_epoch() noexcept {
  uint64_t next = g_colocated_signal_next_epoch++;
  if (next == 0ull) {
    next = g_colocated_signal_next_epoch++;
  }
  g_colocated_signal_active_epoch = next;
  return next;
}

void godottsx_colocated_signal_invalidate_epoch() noexcept {
  g_colocated_signal_active_epoch = 0ull;
}

uint64_t godottsx_push_colocated_typed_signal_callable_scope(uint64_t epoch_override) noexcept {
  const uint64_t prev_epoch = g_colocated_typed_signal_callable_scope_epoch;
  ++g_colocated_typed_signal_callable_scope_depth;
  g_colocated_typed_signal_callable_scope_epoch =
      epoch_override != 0ull ? epoch_override : g_colocated_signal_active_epoch;
  return prev_epoch;
}

void godottsx_pop_colocated_typed_signal_callable_scope(uint64_t prev_epoch) noexcept {
  if (g_colocated_typed_signal_callable_scope_depth > 0) {
    --g_colocated_typed_signal_callable_scope_depth;
  }
  g_colocated_typed_signal_callable_scope_epoch =
      g_colocated_typed_signal_callable_scope_depth > 0 ? prev_epoch : 0ull;
}

uint32_t godottsx_colocated_signal_callable_live_count() noexcept {
  return g_colocated_signal_callable_live_count;
}
#endif

namespace {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
bool is_canonical_bundle_source_utf8(const PackedByteArray &bytes) {
  const int64_t length = bytes.size();
  const uint8_t *data = bytes.ptr();
  // The original Godot decoder strips a leading BOM and stops at NUL.
  if (length >= 3 && data[0] == 0xef && data[1] == 0xbb && data[2] == 0xbf) return false;
  int64_t index = 0;
  while (index < length) {
    const uint8_t lead = data[index];
    if (lead == 0) return false;
    if (lead <= 0x7f) { ++index; continue; }
    int64_t width = 0;
    uint8_t second_min = 0x80, second_max = 0xbf;
    if (lead >= 0xc2 && lead <= 0xdf) {
      width = 2;
    } else if (lead >= 0xe0 && lead <= 0xef) {
      width = 3;
      if (lead == 0xe0) second_min = 0xa0;
      if (lead == 0xed) second_max = 0x9f;
    } else if (lead >= 0xf0 && lead <= 0xf4) {
      width = 4;
      if (lead == 0xf0) second_min = 0x90;
      if (lead == 0xf4) second_max = 0x8f;
    } else {
      return false;
    }
    if (width > length - index) return false;
    const uint8_t second = data[index + 1];
    if (second < second_min || second > second_max) return false;
    for (int64_t tail = 2; tail < width; ++tail) {
      if (data[index + tail] < 0x80 || data[index + tail] > 0xbf) return false;
    }
    index += width;
  }
  return true;
}

PackedByteArray read_bundle_source_bytes(const Ref<FileAccess> &module_file) {
  PackedByteArray bytes;
  uint64_t length = 0;
  {
    struct RestorePosition {
      FileAccess *file;
      uint64_t position;
      ~RestorePosition() { file->seek(position); }
    } restore{module_file.ptr(), module_file->get_position()};
    module_file->seek(0);
    length = module_file->get_length();
    if (length <= static_cast<uint64_t>(std::numeric_limits<int>::max())) {
      bytes = module_file->get_buffer(static_cast<int64_t>(length));
    }
  }
  if (length <= static_cast<uint64_t>(std::numeric_limits<int>::max()) &&
      static_cast<uint64_t>(bytes.size()) == length &&
      is_canonical_bundle_source_utf8(bytes)) {
    return bytes;
  }
  // Preserve the original decoder and its BOM/NUL/invalid-input behavior.
  return module_file->get_as_text().to_utf8_buffer();
}
#endif

bool has_immutable_bundle_source_bytes(const Dictionary &image) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (String(image.get("moduleSourcesEncoding", "")) != "utf8" ||
      Variant(image.get("moduleSources", Dictionary())).get_type() != Variant::DICTIONARY) {
    return false;
  }
  const Dictionary sources = image["moduleSources"];
  const Array keys = sources.keys();
  for (int64_t index = 0; index < keys.size(); ++index) {
    if (Variant(keys[index]).get_type() != Variant::STRING ||
        Variant(sources[keys[index]]).get_type() != Variant::PACKED_BYTE_ARRAY) {
      return false;
    }
  }
  return true;
#else
  (void)image;
  return false;
#endif
}

Dictionary duplicate_bundle_source_image(const Dictionary &image) {
  if (!has_immutable_bundle_source_bytes(image)) return image.duplicate(true);
  // The private byte bodies are written once by prepare and only read by V8.
  // A full Variant deep duplicate would physically duplicate every packed array.
  Dictionary metadata = image.duplicate(false);
  metadata.erase("moduleSources");
  metadata = metadata.duplicate(true);
  const Dictionary sources = Dictionary(image["moduleSources"]).duplicate(false);
  Dictionary result;
  const Array keys = image.keys();
  for (int64_t index = 0; index < keys.size(); ++index) {
    const Variant key = keys[index];
    result[key] = String(key) == "moduleSources" ? Variant(sources) : metadata[key];
  }
  return result;
}

constexpr int64_t JSB_TYPED_INPUT_GET_MOUSE_BUTTON_DOWN = 6001;
constexpr int64_t JSB_TYPED_INPUT_GET_MOUSE_BUTTON_UP = 6002;
constexpr int64_t JSB_TYPED_INPUT_GET_MOUSE_BUTTON = 6003;
constexpr int64_t JSB_TYPED_INPUT_GET_TOUCH_COUNT = 6004;

HashMap<String, Callable> typed_signal_callable_cache;

#ifdef DEBUG_ENABLED
constexpr const char *GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH =
    "GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH";
constexpr const char *GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_FILE =
    "GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_FILE";
constexpr const char *GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_AUTHORIZATION =
    "godottsx-packed-array-unknown-nibble-v1";
constexpr const char *GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_FILE_NAME =
    "godottsx-packed-array-signature-overrides.json";
bool test_packed_array_signature_environment_consumed = false;

bool parse_test_json_uint32_integer(const Variant &value, int64_t &out_value) {
  if (value.get_type() == Variant::INT) {
    out_value = int64_t(value);
    return out_value >= 0 && out_value <= int64_t(std::numeric_limits<uint32_t>::max());
  }
  if (value.get_type() != Variant::FLOAT) {
    return false;
  }
  const double number = double(value);
  if (!std::isfinite(number) || std::trunc(number) != number ||
      number < 0.0 || number > double(std::numeric_limits<uint32_t>::max())) {
    return false;
  }
  out_value = int64_t(number);
  return true;
}
#endif

void godottsx_native_trace(const char *message) {
#if GODOTTSX_SHIPPING
  (void)message;
#else
  const char *enabled = std::getenv("GODOTTSX_NATIVE_TRACE");
  if (enabled == nullptr || enabled[0] == '\0') {
    return;
  }
  std::fprintf(stderr, "[godottsx-native-trace] %s\n", message);
  std::fflush(stderr);
#endif
}

bool parse_json_dictionary_without_logging(
    const String &text,
    Dictionary &out_dictionary,
    Dictionary &out_error) {
  out_dictionary.clear();
  out_error.clear();
  Ref<JSON> parser;
  parser.instantiate();
  if (!parser.is_valid()) {
    out_error["errorCode"] = "json_parser_allocation_failed";
    return false;
  }
  const Error parse_error = parser->parse(text);
  if (parse_error != OK) {
    out_error["errorCode"] = "json_parse_failed";
    out_error["parseError"] = int64_t(parse_error);
    out_error["line"] = int64_t(parser->get_error_line());
    out_error["message"] = parser->get_error_message();
    return false;
  }
  const Variant data = parser->get_data();
  if (data.get_type() != Variant::DICTIONARY) {
    out_error["errorCode"] = "json_root_not_dictionary";
    return false;
  }
  out_dictionary = Dictionary(data).duplicate(true);
  return true;
}

String lifecycle_event_type_for_method_id(uint32_t method_id) {
  switch (method_id) {
    case 1:
      return "godot.behaviour.start";
    case 2:
      return "godot.behaviour.update";
    case 3:
      return "godot.behaviour.physics_update";
    case 4:
      return "godot.behaviour.input";
    case 5:
      return "godot.behaviour.dispose";
    case 6:
      return "godot.behaviour.enter_tree";
    case 7:
      return "godot.behaviour.notification";
    default:
      return "godot.behaviour.unknown";
  }
}

void increment_input_edge(Dictionary &edges, int64_t key) {
  edges[key] = int64_t(edges.get(key, 0)) + 1;
}

Ref<JavaScriptObject> find_web_js_root_with_property(const StringName &property_name) {
  JavaScriptBridge *bridge = JavaScriptBridge::get_singleton();
  if (bridge == nullptr) {
    return Ref<JavaScriptObject>();
  }
  const String roots[] = { "window", "globalThis", "GameGlobal" };
  for (const String &root_name : roots) {
    Ref<JavaScriptObject> root = bridge->get_interface(root_name);
    if (!root.is_valid()) {
      continue;
    }
    Variant value = root->get(property_name);
    if (value.get_type() != Variant::NIL) {
      return root;
    }
  }
  return Ref<JavaScriptObject>();
}

int64_t get_typed_signal_argument_count(Object *target, const StringName &signal_name) {
  if (target == nullptr || String(signal_name).is_empty()) {
    return 0;
  }

  const TypedArray<Dictionary> signal_list = target->get_signal_list();
  for (int64_t index = 0; index < signal_list.size(); index += 1) {
    const Dictionary signal_info = signal_list[index];
    if (String(signal_info.get("name", "")) != String(signal_name)) {
      continue;
    }
    const Variant args = signal_info.get("args", Array());
    return args.get_type() == Variant::ARRAY ? int64_t(Array(args).size()) : 0;
  }
  return 0;
}

String typed_signal_callable_cache_key(
    GodotTSXRuntime *runtime,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) {
  return String::num_uint64(reinterpret_cast<uint64_t>(runtime)) +
      "|" +
      String(signal_name) +
      "|" +
      callback_id +
      "|" +
      String::num_int64(argument_count);
}

Callable get_or_create_typed_signal_callable(
    GodotTSXRuntime *runtime,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) {
  const String key = typed_signal_callable_cache_key(runtime, signal_name, callback_id, argument_count);
  Callable *cached = typed_signal_callable_cache.getptr(key);
  if (cached != nullptr && !cached->is_null()) {
    return *cached;
  }

  const int64_t clamped_arg_count = argument_count < 0 ? 0 : (argument_count > 4 ? 4 : argument_count);
  const StringName method_name = StringName(String("_on_api_signal_") + String::num_int64(clamped_arg_count));
  const Callable callable = Callable(runtime, method_name).bind(callback_id, String(signal_name));
  typed_signal_callable_cache.insert(key, callable);
  return callable;
}

void clear_typed_signal_callable_cache_for_runtime(GodotTSXRuntime *runtime) {
  const String prefix = String::num_uint64(reinterpret_cast<uint64_t>(runtime)) + "|";
  std::vector<String> keys_to_remove;
  for (const KeyValue<String, Callable> &item : typed_signal_callable_cache) {
    if (item.key.begins_with(prefix)) {
      keys_to_remove.push_back(item.key);
    }
  }
  for (const String &key : keys_to_remove) {
    typed_signal_callable_cache.erase(key);
  }
}

Callable make_typed_signal_callable(
    GodotTSXRuntime *runtime,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) {
  if (runtime == nullptr || target == nullptr || callback_id.is_empty()) {
    return Callable();
  }

  const int64_t arg_count = argument_count >= 0 ? argument_count : get_typed_signal_argument_count(target, signal_name);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_colocated_typed_signal_callable_scope_depth > 0) {
    const uint64_t epoch = g_colocated_typed_signal_callable_scope_epoch;
    if (epoch == 0ull) {
      return Callable();
    }
    const int64_t clamped_arg_count = arg_count < 0 ? 0 : (arg_count > 4 ? 4 : arg_count);
    return Callable(memnew(GodotTSXColocatedTypedSignalCallable(
        runtime, signal_name, callback_id, clamped_arg_count, epoch)));
  }
#endif
  return get_or_create_typed_signal_callable(runtime, signal_name, callback_id, arg_count);
}

GodotTSXTypedError connect_runtime_typed_signal(
    void *user_data,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count,
    String &out_message) {
  GodotTSXRuntime *runtime = static_cast<GodotTSXRuntime *>(user_data);
  if (runtime == nullptr) {
    out_message = "Typed signal connector runtime is not available.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }
  if (target == nullptr) {
    out_message = "Typed signal target object is not valid.";
    return GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  }
  if (callback_id.is_empty()) {
    out_message = JSB_OBF_GD_STR("Typed signal callbackId is required.", 0x5aa2b301u);
    return GodotTSXTypedError::JSB_TYPE_MISMATCH;
  }
  if (argument_count < 0 && !target->has_signal(signal_name)) {
    out_message = "Typed signal was not found on the target object.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }

  const Callable callable = make_typed_signal_callable(runtime, target, signal_name, callback_id, argument_count);
  if (callable.is_null()) {
    out_message = "Typed signal callable is not available.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }
  if (!target->is_connected(signal_name, callable)) {
    const Error error = target->connect(signal_name, callable);
    if (error != OK) {
      out_message = String("Object.connect failed for typed signal: ") + String::num_int64(static_cast<int64_t>(error));
      return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
    }
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_colocated_typed_signal_transition_sink != nullptr) {
    const int64_t resolved_arg_count =
        argument_count >= 0 ? argument_count : get_typed_signal_argument_count(target, signal_name);
    const int32_t clamped_arg_count =
        static_cast<int32_t>(resolved_arg_count < 0 ? 0 : (resolved_arg_count > 4 ? 4 : resolved_arg_count));
    const CharString sig_utf8 = String(signal_name).utf8();
    g_colocated_typed_signal_transition_sink(
        g_colocated_typed_signal_transition_user_data,
        static_cast<uint64_t>(target->get_instance_id()),
        sig_utf8.get_data() != nullptr ? sig_utf8.get_data() : "",
        static_cast<size_t>(sig_utf8.length()),
        clamped_arg_count);
  }
#endif
  return GodotTSXTypedError::OK;
}

GodotTSXTypedError disconnect_runtime_typed_signal(
    void *user_data,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count,
    String &out_message) {
  GodotTSXRuntime *runtime = static_cast<GodotTSXRuntime *>(user_data);
  if (runtime == nullptr) {
    out_message = "Typed signal disconnector runtime is not available.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }
  if (target == nullptr) {
    out_message = "Typed signal disconnect target object is not valid.";
    return GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  }
  if (callback_id.is_empty()) {
    out_message = JSB_OBF_GD_STR("Typed signal disconnect callbackId is required.", 0x5aa2b302u);
    return GodotTSXTypedError::JSB_TYPE_MISMATCH;
  }
  if (argument_count < 0 && !target->has_signal(signal_name)) {
    out_message = "Typed signal disconnect signal was not found on the target object.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }

  const Callable callable = make_typed_signal_callable(
      runtime,
      target,
      signal_name,
      callback_id,
      argument_count);
  if (callable.is_null()) {
    out_message = "Typed signal disconnect callable is not available.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }
  if (target->is_connected(signal_name, callable)) {
    target->disconnect(signal_name, callable);
  }
  if (target->is_connected(signal_name, callable)) {
    out_message = "Object.disconnect did not remove the typed signal connection.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_colocated_typed_signal_transition_sink != nullptr) {
    const int64_t resolved_arg_count =
        argument_count >= 0 ? argument_count : get_typed_signal_argument_count(target, signal_name);
    const int32_t clamped_arg_count =
        static_cast<int32_t>(resolved_arg_count < 0 ? 0 : (resolved_arg_count > 4 ? 4 : resolved_arg_count));
    const CharString sig_utf8 = String(signal_name).utf8();
    g_colocated_typed_signal_transition_sink(
        g_colocated_typed_signal_transition_user_data,
        static_cast<uint64_t>(target->get_instance_id()),
        sig_utf8.get_data() != nullptr ? sig_utf8.get_data() : "",
        static_cast<size_t>(sig_utf8.length()),
        clamped_arg_count);
  }
#endif
  return GodotTSXTypedError::OK;
}

GodotTSXTypedError query_runtime_typed_signal_connected(
    void *user_data,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count,
    bool &out_connected,
    String &out_message) {
  out_connected = false;
  GodotTSXRuntime *runtime = static_cast<GodotTSXRuntime *>(user_data);
  if (runtime == nullptr) {
    out_message = "Typed signal query runtime is not available.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }
  if (target == nullptr) {
    out_message = "Typed signal query target object is not valid.";
    return GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  }
  if (callback_id.is_empty()) {
    out_message = JSB_OBF_GD_STR("Typed signal query callbackId is required.", 0x5aa2b303u);
    return GodotTSXTypedError::JSB_TYPE_MISMATCH;
  }
  if (argument_count < 0 && !target->has_signal(signal_name)) {
    out_message = "Typed signal query was not found on the target object.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (g_colocated_typed_signal_callable_scope_depth > 0 &&
      g_colocated_typed_signal_callable_scope_epoch == 0ull) {
    out_connected = false;
    return GodotTSXTypedError::OK;
  }
#endif
  const Callable callable = make_typed_signal_callable(
      runtime,
      target,
      signal_name,
      callback_id,
      argument_count);
  if (callable.is_null()) {
    out_message = "Typed signal query callable is not available.";
    return GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  }
  out_connected = target->is_connected(signal_name, callable);
  return GodotTSXTypedError::OK;
}

bool run_direct_indexed_cell_roundtrip(
    GodotTSXVariantCellStore &store,
    const Variant &initial,
    const Variant &expected_initial,
    const Variant &replacement,
    const Variant &appended,
    int64_t *out_failure_stage = nullptr) {
  if (out_failure_stage != nullptr) *out_failure_stage = 0;
  GodotTSXVariantCellHandle handle;
  if (store.create(initial, handle) != JSB_VARIANT_CELL_OK) {
    if (out_failure_stage != nullptr) *out_failure_stage = 1;
    return false;
  }

  int64_t initial_size = -1;
  Variant initial_value;
  Variant replaced_value;
  Variant appended_value;
  GodotTSXVariantCellHandle duplicate_handle;
  int64_t cleared_size = -1;
  int64_t duplicate_size = -1;
  int64_t failure_stage = 0;
  if (store.size(handle, initial_size) != JSB_VARIANT_CELL_OK || initial_size != 1) failure_stage = 2;
  else if (store.get_indexed(handle, int64_t(0), initial_value) != JSB_VARIANT_CELL_OK) failure_stage = 3;
  else if (initial_value != expected_initial) failure_stage = 15;
  else if (store.set_indexed(handle, int64_t(0), replacement) != JSB_VARIANT_CELL_OK) failure_stage = 4;
  else if (store.push_back(handle, appended) != JSB_VARIANT_CELL_OK) failure_stage = 5;
  else if (store.get_indexed(handle, int64_t(0), replaced_value) != JSB_VARIANT_CELL_OK) failure_stage = 6;
  else if (store.get_indexed(handle, int64_t(1), appended_value) != JSB_VARIANT_CELL_OK) failure_stage = 7;
  else if (replaced_value != replacement) failure_stage = 8;
  else if (appended_value != appended) failure_stage = 9;
  else if (store.duplicate(handle, true, duplicate_handle) != JSB_VARIANT_CELL_OK) failure_stage = 10;
  else if (store.clear(handle) != JSB_VARIANT_CELL_OK) failure_stage = 11;
  else if (store.size(handle, cleared_size) != JSB_VARIANT_CELL_OK || cleared_size != 0) failure_stage = 12;
  else if (store.size(duplicate_handle, duplicate_size) != JSB_VARIANT_CELL_OK || duplicate_size != 2) failure_stage = 13;
  const bool released =
      store.release(handle) == JSB_VARIANT_CELL_OK &&
      (!duplicate_handle.is_valid() || store.release(duplicate_handle) == JSB_VARIANT_CELL_OK);
  if (failure_stage == 0 && !released) failure_stage = 14;
  if (out_failure_stage != nullptr) *out_failure_stage = failure_stage;
  return failure_stage == 0;
}

bool run_direct_dictionary_cell_roundtrip(GodotTSXVariantCellStore &store) {
  Dictionary initial;
  initial["key"] = int64_t(1);
  GodotTSXVariantCellHandle handle;
  if (store.create(initial, handle) != JSB_VARIANT_CELL_OK) return false;
  bool has_key = false;
  Variant replaced;
  GodotTSXVariantCellHandle duplicate_handle;
  bool erased = false;
  bool duplicate_has_key = false;
  const bool passed =
      store.has_key(handle, "key", has_key) == JSB_VARIANT_CELL_OK && has_key &&
      store.set_indexed(handle, "key", int64_t(2)) == JSB_VARIANT_CELL_OK &&
      store.get_indexed(handle, "key", replaced) == JSB_VARIANT_CELL_OK &&
      replaced == Variant(int64_t(2)) &&
      store.duplicate(handle, true, duplicate_handle) == JSB_VARIANT_CELL_OK &&
      store.erase_key(handle, "key", erased) == JSB_VARIANT_CELL_OK && erased &&
      store.has_key(duplicate_handle, "key", duplicate_has_key) == JSB_VARIANT_CELL_OK &&
      duplicate_has_key;
  const bool released =
      store.release(handle) == JSB_VARIANT_CELL_OK &&
      store.release(duplicate_handle) == JSB_VARIANT_CELL_OK;
  return passed && released;
}
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
std::atomic<int> g_live_godottsx_runtime_count{0};
std::atomic<GodotTSXRuntime *> g_single_canonical_runtime{nullptr};
uint64_t g_single_canonical_runtime_id = 0;
constexpr size_t LIVE_RUNTIME_SLOTS_CAPACITY = 8;
std::atomic<const GodotTSXRuntime *> g_live_runtime_slots[LIVE_RUNTIME_SLOTS_CAPACITY] = {};
#endif
} // namespace

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
bool GodotTSXRuntime::is_live_runtime_ptr(const GodotTSXRuntime *ptr) noexcept {
  if (ptr == nullptr) return false;
  if (g_single_canonical_runtime.load(std::memory_order_acquire) == ptr) {
    return true;
  }
  for (size_t i = 0; i < LIVE_RUNTIME_SLOTS_CAPACITY; ++i) {
    if (g_live_runtime_slots[i].load(std::memory_order_acquire) == ptr) {
      return true;
    }
  }
  return false;
}

void GodotTSXRuntime::retain_fast_record_ref(void *raw) noexcept {
  if (raw != nullptr) {
    ++static_cast<FastNativeScriptRecord *>(raw)->ref_count;
  }
}

void GodotTSXRuntime::release_fast_record_ref(void *raw) noexcept {
  if (raw != nullptr) {
    auto *rec = static_cast<FastNativeScriptRecord *>(raw);
    if (--rec->ref_count == 0) {
      recycle_fast_script_record(rec);
    }
  }
}

struct GodotTSXRuntime::FastScriptRecordPool {
  static constexpr size_t kSlotsPerSlab = 256;
  std::mutex mtx;
  std::vector<std::unique_ptr<FastNativeScriptRecord[]>> slabs;
  std::vector<FastNativeScriptRecord *> free_slots;
  std::array<void *, 64> owner_items{};
  size_t owner_count = 0;
  std::atomic<bool> owner_claimed{false};
  ~FastScriptRecordPool() {
    owner_items.fill(nullptr);
    owner_count = 0;
    free_slots.clear();
    // Never run Godot String/Dictionary destructors after Godot tears down.
    for (auto &slab : slabs) {
      if (!slab) continue;
      for (size_t i = 0; i < kSlotsPerSlab; ++i) {
        (void)slab[i].cold.release();
      }
    }
  }
};

GodotTSXRuntime::FastScriptRecordPool &GodotTSXRuntime::fast_script_record_pool() {
  static FastScriptRecordPool pool;
  return pool;
}

namespace {
thread_local bool g_tl_is_fast_record_pool_owner = false;

inline bool is_fast_record_pool_owner_thread(std::atomic<bool> &owner_claimed) noexcept {
  if (g_tl_is_fast_record_pool_owner) {
    return true;
  }
  bool expected = false;
  if (owner_claimed.compare_exchange_strong(
          expected, true, std::memory_order_acq_rel, std::memory_order_relaxed)) {
    g_tl_is_fast_record_pool_owner = true;
    return true;
  }
  return false;
}
} // namespace

GodotTSXRuntime::FastNativeScriptRecord *GodotTSXRuntime::acquire_fast_script_record() {
  auto &pool = fast_script_record_pool();
  FastNativeScriptRecord *rec = nullptr;
  if (is_fast_record_pool_owner_thread(pool.owner_claimed) && pool.owner_count > 0) {
    rec = static_cast<FastNativeScriptRecord *>(pool.owner_items[--pool.owner_count]);
    pool.owner_items[pool.owner_count] = nullptr;
  } else {
    std::lock_guard<std::mutex> lock(pool.mtx);
    if (pool.free_slots.empty()) {
      auto slab = std::make_unique<FastNativeScriptRecord[]>(FastScriptRecordPool::kSlotsPerSlab);
      FastNativeScriptRecord *raw = slab.get();
      pool.slabs.push_back(std::move(slab));
      pool.free_slots.reserve(pool.free_slots.size() + FastScriptRecordPool::kSlotsPerSlab);
      for (size_t i = FastScriptRecordPool::kSlotsPerSlab; i > 0; --i) {
        raw[i - 1].from_slab = true;
        pool.free_slots.push_back(&raw[i - 1]);
      }
    }
    rec = pool.free_slots.back();
    pool.free_slots.pop_back();
  }
  rec->ref_count = 0;
  if (!rec->cold) {
    rec->cold = std::make_unique<FastNativeScriptRecord::ColdData>();
  }
  return rec;
}

void GodotTSXRuntime::purge_fast_script_record_pool_cold() noexcept {
  auto &pool = fast_script_record_pool();
  std::lock_guard<std::mutex> lock(pool.mtx);
  while (pool.owner_count > 0) {
    auto *pooled = static_cast<FastNativeScriptRecord *>(pool.owner_items[--pool.owner_count]);
    pool.owner_items[pool.owner_count] = nullptr;
    if (pooled != nullptr) {
      pooled->cold.reset();
      if (pooled->from_slab) {
        pool.free_slots.push_back(pooled);
      } else {
        delete pooled;
      }
    }
  }
  for (FastNativeScriptRecord *slot : pool.free_slots) {
    if (slot != nullptr && slot->cold) {
      slot->cold.reset();
    }
  }
}

void GodotTSXRuntime::recycle_fast_script_record(FastNativeScriptRecord *rec) noexcept {
  if (rec == nullptr) return;
  auto &pool = fast_script_record_pool();
  rec->ref_count = 0;
  rec->owner_runtime = nullptr;
  rec->generation_epoch = 0;
  rec->active_in_map = false;
  rec->typed_class_id = 0;
  rec->typed_object_handle = 0;
  rec->v8_slot_hint = {};
  rec->plain_source_lines = true;
  if (g_live_godottsx_runtime_count.load(std::memory_order_acquire) <= 0) {
    rec->cold.reset();
    if (rec->from_slab) {
      std::lock_guard<std::mutex> lock(pool.mtx);
      pool.free_slots.push_back(rec);
    } else {
      delete rec;
    }
    return;
  }
  if (rec->cold) {
    static const String empty_str;
    auto &c = *rec->cold;
    if (*reinterpret_cast<const uintptr_t *>(c.handle._native_ptr()) != 0) {
      c.handle = empty_str;
    }
    c.ascii_handle_len = 0;
    if (*reinterpret_cast<const uintptr_t *>(c.node_path._native_ptr()) != 0) {
      c.node_path = empty_str;
    }
    if (c.has_source_member_lines) {
      c.source_member_lines = Dictionary();
      c.has_source_member_lines = false;
    }
    c.owner_object_id = ObjectID();
    if (*reinterpret_cast<const uintptr_t *>(c.payload_object_handle._native_ptr()) != 0) {
      c.payload_object_handle = empty_str;
    }
    c.dict_materialized = false;
    c.record_ref.reset();
  }
  if (is_fast_record_pool_owner_thread(pool.owner_claimed)) {
    if (pool.owner_count < pool.owner_items.size()) {
      pool.owner_items[pool.owner_count++] = rec;
      return;
    }
  }
  if (rec->from_slab) {
    std::lock_guard<std::mutex> lock(pool.mtx);
    pool.free_slots.push_back(rec);
    return;
  }
  delete rec;
}

void GodotTSXRuntime::note_confirmed_at_canonical_main_path(GodotTSXRuntime *rt) noexcept {
  if (rt == nullptr) return;
  rt->is_at_canonical_main_path = true;
  rt->canonical_main_path_checked = true;
  if (g_live_godottsx_runtime_count.load(std::memory_order_acquire) == 1 &&
      g_single_canonical_runtime.load(std::memory_order_acquire) == rt &&
      g_single_canonical_runtime_id == 0) {
    g_single_canonical_runtime_id = rt->get_instance_id();
  }
}

GodotTSXRuntime *GodotTSXRuntime::try_resolve_single_canonical_runtime(uint64_t *out_instance_id) {
  GodotTSXRuntime *single = g_single_canonical_runtime.load(std::memory_order_acquire);
  if (g_live_godottsx_runtime_count.load(std::memory_order_acquire) != 1 || single == nullptr) {
    return nullptr;
  }
  if (!single->is_at_canonical_main_path) {
    if (!single->canonical_main_path_checked && single->is_inside_tree()) {
      single->canonical_main_path_checked = true;
#if GODOTTSX_SHIPPING
      single->is_at_canonical_main_path = (String(single->get_path()) == "/root/Main/GdNativeCoreNode");
#else
      single->is_at_canonical_main_path = (String(single->get_path()) == "/root/Main/GodotTSXRuntime");
#endif
    }
    if (!single->is_at_canonical_main_path) {
      return nullptr;
    }
  }
  uint64_t single_id = g_single_canonical_runtime_id;
  if (single_id == 0) {
    single_id = single->get_instance_id();
    g_single_canonical_runtime_id = single_id;
  }
  if (single_id == 0) {
    return nullptr;
  }
  if (out_instance_id != nullptr) {
    *out_instance_id = single_id;
  }
  return single;
}
#endif

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
namespace {
inline uint64_t hash_fast_handle_utf8_nonreserved(const char *data, size_t len) noexcept {
  uint64_t h = 14695981039346656037ull;
  for (size_t i = 0; i < len; ++i) {
    h ^= static_cast<uint8_t>(data[i]);
    h *= 1099511628211ull;
  }
  return h < 2ull ? (h + 2ull) : h;
}

inline uint64_t hash_fast_handle_string_nonreserved(const String &s) noexcept {
  const int64_t slen = s.length();
  const char32_t *cptr = s.ptr();
  char ascii_buf[256];
  if (slen > 0 && slen < static_cast<int64_t>(sizeof(ascii_buf)) && cptr != nullptr) {
    bool all_ascii = true;
    for (int64_t i = 0; i < slen; ++i) {
      const char32_t ch = cptr[i];
      if (ch == 0 || ch > 0x7fu) {
        all_ascii = false;
        break;
      }
      ascii_buf[i] = static_cast<char>(ch);
    }
    if (all_ascii) {
      return hash_fast_handle_utf8_nonreserved(ascii_buf, static_cast<size_t>(slen));
    }
  }
  const CharString u8 = s.utf8();
  return hash_fast_handle_utf8_nonreserved(u8.get_data(), static_cast<size_t>(u8.length()));
}

struct RuntimeFastSlotTable {
  static constexpr size_t kMinIndexBuckets = 512u;
  struct IndexBucket {
    uint64_t hash = 0; // 0 = empty, 1 = tombstone, >=2 = live hash
    uint32_t slot_index = 0;
  };
  std::atomic<const GodotTSXRuntime *> owner{nullptr};
  uint32_t active_count = 0;
  // 分别统计活跃记录与墓碑，重建时仅按活跃记录数定容，防止反复创建/销毁节点导致桶数单调翻倍
  uint32_t index_live = 0;
  uint32_t index_tombstones = 0;
  std::vector<void *> slots;
  std::vector<IndexBucket> index_buckets;

  static size_t target_index_capacity_for_live(size_t live_needed) noexcept {
    const size_t min_needed = std::max<size_t>(kMinIndexBuckets, live_needed * 4u);
    size_t cap = kMinIndexBuckets;
    while (cap < min_needed) {
      cap <<= 1u;
    }
    return cap;
  }

  void clear_index() noexcept {
    index_live = 0;
    index_tombstones = 0;
    if (index_buckets.size() > kMinIndexBuckets) {
      std::vector<IndexBucket>(kMinIndexBuckets, IndexBucket{}).swap(index_buckets);
    } else if (!index_buckets.empty()) {
      std::fill(index_buckets.begin(), index_buckets.end(), IndexBucket{});
    }
  }

  void rehash_index_for_live(size_t live_needed) {
    const size_t new_cap = target_index_capacity_for_live(live_needed);
    std::vector<IndexBucket> old_buckets;
    old_buckets.swap(index_buckets);
    index_buckets.assign(new_cap, IndexBucket{});
    index_live = 0;
    index_tombstones = 0;
    const size_t mask = index_buckets.size() - 1u;
    for (const IndexBucket &b : old_buckets) {
      if (b.hash < 2ull) continue;
      size_t pos = static_cast<size_t>(b.hash) & mask;
      while (index_buckets[pos].hash >= 2ull) {
        pos = (pos + 1u) & mask;
      }
      index_buckets[pos] = b;
      ++index_live;
    }
  }

  void ensure_index_capacity_for_insert() {
    if (index_buckets.empty()) {
      index_buckets.assign(kMinIndexBuckets, IndexBucket{});
      index_live = 0;
      index_tombstones = 0;
      return;
    }
    const size_t live_after = static_cast<size_t>(index_live) + 1u;
    const size_t occupied_after = live_after + static_cast<size_t>(index_tombstones);
    const bool load_exceeded = occupied_after * 2u > index_buckets.size();
    const bool oversized_with_tombstones =
        index_buckets.size() > kMinIndexBuckets &&
        index_tombstones > index_live &&
        live_after * 8u <= index_buckets.size();
    if (!load_exceeded && !oversized_with_tombstones) {
      return;
    }
    rehash_index_for_live(live_after);
  }

  void insert_index(uint64_t h, uint32_t sidx) {
    ensure_index_capacity_for_insert();
    const size_t mask = index_buckets.size() - 1u;
    size_t pos = static_cast<size_t>(h) & mask;
    size_t first_tomb = SIZE_MAX;
    while (true) {
      const uint64_t cur = index_buckets[pos].hash;
      if (cur == 0ull) {
        const size_t dst = first_tomb != SIZE_MAX ? first_tomb : pos;
        if (first_tomb != SIZE_MAX) {
          if (index_tombstones > 0) --index_tombstones;
        }
        ++index_live;
        index_buckets[dst].hash = h;
        index_buckets[dst].slot_index = sidx;
        return;
      }
      if (cur == 1ull) {
        if (first_tomb == SIZE_MAX) first_tomb = pos;
      } else if (cur == h && index_buckets[pos].slot_index == sidx) {
        return;
      }
      pos = (pos + 1u) & mask;
    }
  }

  void erase_index(uint64_t h, uint32_t sidx) noexcept {
    if (index_buckets.empty()) return;
    const size_t mask = index_buckets.size() - 1u;
    size_t pos = static_cast<size_t>(h) & mask;
    for (size_t steps = 0; steps < index_buckets.size(); ++steps) {
      const uint64_t cur = index_buckets[pos].hash;
      if (cur == 0ull) return;
      if (cur == h && index_buckets[pos].slot_index == sidx) {
        index_buckets[pos].hash = 1ull;
        index_buckets[pos].slot_index = 0u;
        if (index_live > 0) --index_live;
        ++index_tombstones;
        if (index_live == 0 && index_tombstones != 0) {
          clear_index();
        }
        return;
      }
      pos = (pos + 1u) & mask;
    }
  }
};
RuntimeFastSlotTable g_runtime_fast_slot_tables[LIVE_RUNTIME_SLOTS_CAPACITY];

inline RuntimeFastSlotTable *find_runtime_fast_slot_table(const GodotTSXRuntime *rt) noexcept {
  if (rt == nullptr) return nullptr;
  for (size_t i = 0; i < LIVE_RUNTIME_SLOTS_CAPACITY; ++i) {
    if (g_runtime_fast_slot_tables[i].owner.load(std::memory_order_acquire) == rt) {
      return &g_runtime_fast_slot_tables[i];
    }
  }
  return nullptr;
}

inline void clear_runtime_fast_slot_table(const GodotTSXRuntime *rt, bool release_owner) noexcept {
  RuntimeFastSlotTable *tbl = find_runtime_fast_slot_table(rt);
  if (tbl == nullptr) return;
  if (tbl->active_count != 0) {
    for (size_t i = 0; i < tbl->slots.size(); ++i) {
      if (void *p = tbl->slots[i]) {
        tbl->slots[i] = nullptr;
        GodotTSXRuntime::release_fast_record_ref(p);
      }
    }
    tbl->active_count = 0;
  }
  tbl->clear_index();
  if (release_owner) {
    tbl->owner.store(nullptr, std::memory_order_release);
  }
}
} // namespace
#endif

GodotTSXRuntime::GodotTSXRuntime()
#if !GODOTTSX_RUNTIME_VARIANT_V8
    : nodejs_backend("nodejs", "node_dev_backend_not_embedded")
#endif
{
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  for (size_t i = 0; i < LIVE_RUNTIME_SLOTS_CAPACITY; ++i) {
    const GodotTSXRuntime *expected = nullptr;
    if (g_live_runtime_slots[i].compare_exchange_strong(
            expected, this, std::memory_order_acq_rel, std::memory_order_relaxed)) {
      g_runtime_fast_slot_tables[i].active_count = 0;
      g_runtime_fast_slot_tables[i].slots.assign(256, nullptr);
      g_runtime_fast_slot_tables[i].index_buckets.assign(
          RuntimeFastSlotTable::kMinIndexBuckets, RuntimeFastSlotTable::IndexBucket{});
      g_runtime_fast_slot_tables[i].index_live = 0;
      g_runtime_fast_slot_tables[i].index_tombstones = 0;
      g_runtime_fast_slot_tables[i].owner.store(this, std::memory_order_release);
      break;
    }
  }
  const int prev_count = g_live_godottsx_runtime_count.fetch_add(1, std::memory_order_acq_rel);
  if (prev_count == 0) {
    g_single_canonical_runtime_id = get_instance_id();
    g_single_canonical_runtime.store(this, std::memory_order_release);
  } else {
    g_single_canonical_runtime.store(nullptr, std::memory_order_release);
    g_single_canonical_runtime_id = 0;
  }
  v8_backend.set_session_timer_wake_callback(
      [](void *ctx) {
        static_cast<GodotTSXRuntime *>(ctx)->refresh_runtime_process_mode();
      },
      this);
#endif
  typed_binding_registry.set_signal_connector(connect_runtime_typed_signal, this);
  typed_binding_registry.set_signal_disconnector(disconnect_runtime_typed_signal, this);
  typed_binding_registry.set_signal_query(query_runtime_typed_signal_connected, this);
  register_generated_godot_typed_bindings(typed_binding_registry);
  register_generated_godot_ptrcall_bindings(typed_binding_registry);
#ifdef DEBUG_ENABLED
  const Dictionary test_override_result = consume_test_packed_array_signature_override_environment();
  if (bool(Variant(test_override_result.get("attempted", false))) &&
      !bool(Variant(test_override_result.get("ok", false)))) {
    Dictionary diagnostic = test_override_result.duplicate(true);
    diagnostic["code"] = "test_packed_array_signature_override_rejected";
    diagnostic["severity"] = "error";
    record_diagnostic(diagnostic);
  }
#endif
}
GodotTSXRuntime::~GodotTSXRuntime() {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
#if GODOTTSX_PUBLIC_GDEXTENSION
  detach_watched_scene_tree(false);
#endif
  clear_runtime_fast_slot_table(this, true);
  v8_backend.set_session_timer_wake_callback(nullptr, nullptr);
  is_at_canonical_main_path = false;
  canonical_main_path_checked = false;
  GodotTSXRuntime *expected_single = this;
  if (g_single_canonical_runtime.compare_exchange_strong(
          expected_single, nullptr, std::memory_order_acq_rel, std::memory_order_relaxed)) {
    g_single_canonical_runtime_id = 0;
  }
  for (size_t i = 0; i < LIVE_RUNTIME_SLOTS_CAPACITY; ++i) {
    const GodotTSXRuntime *expected = this;
    g_live_runtime_slots[i].compare_exchange_strong(
        expected, nullptr, std::memory_order_acq_rel, std::memory_order_relaxed);
  }
  const int prev_live = g_live_godottsx_runtime_count.fetch_sub(1, std::memory_order_acq_rel);
#endif
  invalidate_web_event_receiver_cache();
  dispose_runtime();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (prev_live == 1) {
    purge_fast_script_record_pool_cold();
  }
#endif
}

GodotTSXRuntime::ScriptLanguageDebugSnapshotProvider GodotTSXRuntime::script_language_debug_snapshot_provider = nullptr;
GodotTSXRuntime::ScriptLanguageDebugSnapshotUpdater GodotTSXRuntime::script_language_debug_snapshot_updater = nullptr;
GodotTSXRuntime::ScriptLanguageDebugSnapshotClearer GodotTSXRuntime::script_language_debug_snapshot_clearer = nullptr;

void GodotTSXRuntime::set_script_language_debug_bridge(
    ScriptLanguageDebugSnapshotProvider provider,
    ScriptLanguageDebugSnapshotUpdater updater,
    ScriptLanguageDebugSnapshotClearer clearer) {
  script_language_debug_snapshot_provider = provider;
  script_language_debug_snapshot_updater = updater;
  script_language_debug_snapshot_clearer = clearer;
}

Dictionary GodotTSXRuntime::make_dispatcher_stats() const {
  Dictionary stats;
  stats["dispatcherBackend"] = dispatcher_backend;
  stats["dispatcherContract"] = "native-typed-binding";
  stats["dispatchCount"] = static_cast<int64_t>(dispatch_count);
  stats["failedDispatchCount"] = static_cast<int64_t>(failed_dispatch_count);
  Dictionary store_stats = payload_store.get_store_stats();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  int64_t extra_total = 0;
  int64_t extra_objects = 0;
  int64_t extra_valid = 0;
  auto account_unmaterialized = [&](const FastNativeScriptRecord *rec) {
    if (rec == nullptr || !rec->active_in_map || !rec->cold || !rec->cold->payload_object_handle.is_empty() ||
        payload_store.has_handle(rec->ensure_handle())) {
      return;
    }
    extra_total += 1;
    extra_objects += 1;
    if (rec->cold->owner_object_id.is_valid() &&
        ObjectDB::get_instance(static_cast<uint64_t>(rec->cold->owner_object_id)) != nullptr) {
      extra_valid += 1;
    }
  };
  if (const RuntimeFastSlotTable *tbl = find_runtime_fast_slot_table(this);
      tbl != nullptr && tbl->active_count != 0) {
    for (size_t i = 0; i < tbl->slots.size(); ++i) {
      if (const void *raw = tbl->slots[i]) {
        account_unmaterialized(static_cast<const FastNativeScriptRecord *>(raw));
      }
    }
  }
  for (const KeyValue<String, FastRecordRef> &kv : fast_script_records) {
    account_unmaterialized(kv.value.get());
  }
  if (extra_total > 0) {
    store_stats["total"] = int64_t(store_stats.get("total", 0)) + extra_total;
    store_stats["objectCount"] = int64_t(store_stats.get("objectCount", 0)) + extra_objects;
    store_stats["validObjectCount"] = int64_t(store_stats.get("validObjectCount", 0)) + extra_valid;
  }
#endif
  stats["payloadStore"] = store_stats;
  return stats;
}

void GodotTSXRuntime::register_builtin_typed_objects() {
  payload_store.register_object("Input", Input::get_singleton(), "Input");
  payload_store.register_object("Engine", Engine::get_singleton(), "Engine");
  payload_store.register_object(
      "ResourceLoader",
      ResourceLoader::get_singleton(),
      "ResourceLoader");
}

NativeJsRuntimeBackend &GodotTSXRuntime::runtime_backend() {
  return *active_runtime_backend;
}

const NativeJsRuntimeBackend &GodotTSXRuntime::runtime_backend() const {
  return *active_runtime_backend;
}

Dictionary GodotTSXRuntime::call_runtime_function_at_safepoint(
    const String &function_name,
    const Dictionary &payload,
    bool script_instance_data, bool native_lifecycle, bool *success_without_receipt, const Variant *input_event) {
  if (success_without_receipt != nullptr) *success_without_receipt = false;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  std::optional<V8Runtime::ScriptInstanceReceipt> receipt;
  if (success_without_receipt != nullptr) receipt.emplace();
  Dictionary transport_result = script_instance_data && active_runtime_backend == &v8_backend
      ? v8_backend.call_script_instance_function(function_name, payload, native_lifecycle,
            receipt ? &*receipt : nullptr, input_event)
      : runtime_backend().call_function(function_name, payload);
#else
  (void)script_instance_data;
  (void)native_lifecycle;
  Dictionary transport_result = input_event != nullptr && active_runtime_backend == &v8_backend
      ? v8_backend.call_script_instance_function(function_name, payload, false, nullptr, input_event)
      : runtime_backend().call_function(function_name, payload);
#endif
  const GodotTSXVariantCellError release_error = flush_variant_cell_releases_at_safepoint();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (receipt && receipt->succeeded()) {
    if (release_error == JSB_VARIANT_CELL_OK) {
      *success_without_receipt = true;
      return transport_result;
    }
    // Recreate the original transport details for the release-queue failure report.
    transport_result["ok"] = true;
    transport_result["value"] = receipt->to_dictionary();
  }
#endif
  if (release_error != JSB_VARIANT_CELL_OK) {
    transport_result["ok"] = false;
    transport_result["error"] = "variant_cell_release_queue_flush_failed";
    transport_result["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
    transport_result["message"] = "E_VC1";
#else
    transport_result["message"] = "VariantCell 释放队列在 JavaScript job 边界排空失败。";
#endif
    return transport_result;
  }
  if (!bool(Variant(transport_result.get("ok", false)))) {
    return transport_result;
  }
  if (!transport_result.has("value") ||
      Variant(transport_result["value"]).get_type() != Variant::DICTIONARY) {
    Dictionary error;
    error["ok"] = false;
    error["error"] = "runtime_function_result_invalid";
    error["errorCode"] = "runtime_function_result_invalid";
    error["message"] = "JavaScript Runtime function must return a Dictionary result.";
    error["functionName"] = function_name;
    error["transportResult"] = transport_result.duplicate(true);
    return error;
  }
  Dictionary result = transport_result["value"];
  if (result.has("pending")) {
    if (bool(Variant(result.get("pending", false)))) {
      Dictionary error;
      error["ok"] = false;
      error["error"] = "runtime_promise_pending";
      error["errorCode"] = "runtime_promise_pending";
      error["message"] =
          "JavaScript Runtime promise remained pending after the job checkpoint.";
      error["functionName"] = function_name;
      error["promiseEnvelope"] = result.duplicate(true);
      return error;
    }
    if (result.has("ok") && !bool(Variant(result.get("ok", false)))) {
      return result.duplicate(true);
    }
    if (!result.has("value") ||
        Variant(result["value"]).get_type() != Variant::DICTIONARY) {
      Dictionary error;
      error["ok"] = false;
      error["error"] = "runtime_promise_result_invalid";
      error["errorCode"] = "runtime_promise_result_invalid";
      error["message"] =
          "JavaScript Runtime promise must resolve to a Dictionary result.";
      error["functionName"] = function_name;
      error["promiseEnvelope"] = result.duplicate(true);
      return error;
    }
    Dictionary resolved = result["value"];
    return resolved.duplicate(true);
  }
  return result.duplicate(true);
}

Dictionary GodotTSXRuntime::evaluate_runtime_source_at_safepoint(
    const String &source,
    const String &filename) {
  Dictionary result = runtime_backend().evaluate_checked(source, filename);
  const GodotTSXVariantCellError release_error =
      flush_variant_cell_releases_at_safepoint();
  if (release_error != JSB_VARIANT_CELL_OK) {
    result["ok"] = false;
    result["error"] = "variant_cell_release_queue_flush_failed";
    result["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
    result["message"] = "E_VC2";
#else
    result["message"] =
        "VariantCell release queue failed at a JavaScript safepoint.";
#endif
    result["filename"] = filename;
  }
  return result;
}

Dictionary GodotTSXRuntime::set_runtime_global_json_at_safepoint(
    const String &name,
    const Variant &value,
    bool script_instance_data) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  Dictionary result = script_instance_data && active_runtime_backend == &v8_backend
      ? v8_backend.set_script_instance_debug_state(value)
      : runtime_backend().set_global_json(name, value);
#else
  (void)script_instance_data;
  Dictionary result = runtime_backend().set_global_json(name, value);
#endif
  const GodotTSXVariantCellError release_error =
      flush_variant_cell_releases_at_safepoint();
  if (release_error != JSB_VARIANT_CELL_OK) {
    result["ok"] = false;
    result["error"] = "variant_cell_release_queue_flush_failed";
    result["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
    result["message"] = "E_VC3";
#else
    result["message"] =
        "VariantCell release queue failed while installing a runtime global.";
#endif
    result["name"] = name;
  }
  return result;
}

Dictionary GodotTSXRuntime::set_runtime_module_sources_at_safepoint(
    const String &name,
    const Dictionary &value) {
  Dictionary result = runtime_backend().set_module_sources(name, value);
  const GodotTSXVariantCellError release_error =
      flush_variant_cell_releases_at_safepoint();
  if (release_error != JSB_VARIANT_CELL_OK) {
    result["ok"] = false;
    result["error"] = "variant_cell_release_queue_flush_failed";
    result["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
    result["message"] = "E_VC3";
#else
    result["message"] =
        "VariantCell release queue failed while installing a runtime global.";
#endif
    result["name"] = name;
  }
  return result;
}

GodotTSXVariantCellError GodotTSXRuntime::flush_variant_cell_releases_at_safepoint() {
  const GodotTSXVariantCellError error =
      typed_binding_registry.variant_cells().flush_release_queue_at_safepoint();
  if (error != JSB_VARIANT_CELL_OK) {
    Dictionary diagnostic;
    diagnostic["code"] = "variant_cell_release_queue_flush_failed";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "javascript.safepoint";
#if GODOTTSX_SHIPPING
    diagnostic["message"] = "E_VC1";
#else
    diagnostic["message"] = "VariantCell 释放队列在 JavaScript job 边界排空失败。";
#endif
    diagnostic["error"] = int64_t(error);
    record_diagnostic(diagnostic);
  }
  return error;
}

String GodotTSXRuntime::normalize_requested_runtime_engine(const Dictionary &options) const {
  String engine = requested_runtime_engine;
  if (options.has("requestedEngine")) {
    engine = String(options["requestedEngine"]);
  }
  if (engine.is_empty()) {
#if GODOTTSX_RUNTIME_VARIANT_V8
    engine = "v8";
#else
    engine = "quickjs-ng";
#endif
  }
  return engine;
}

String GodotTSXRuntime::normalize_native_runtime_platform(const Dictionary &options) const {
  String platform = native_runtime_platform;
  if (options.has("runtimePlatform")) {
    platform = String(options["runtimePlatform"]);
  } else if (options.has("platform")) {
    platform = String(options["platform"]);
  } else if (options.has("targetPlatform")) {
    platform = String(options["targetPlatform"]);
  }
  if (platform.is_empty()) {
    platform = "editor";
  }
  if (platform != "editor" && platform != "windows" && platform != "android" && platform != "ios" && platform != "macos" && platform != "web") {
    return "editor";
  }
  return platform;
}

bool GodotTSXRuntime::enforce_engine_typed_host_mode(const Dictionary &options) {
  if (options.has("typedHostMode")) {
    engine_typed_host_mode = String(options["typedHostMode"]);
  } else if (runtime_selection_options.has("typedHostMode")) {
    engine_typed_host_mode = String(runtime_selection_options["typedHostMode"]);
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_RUNTIME_VARIANT_V8
  // The legacy spelling is accepted as a configuration alias, never as a
  // request to load private engine interfaces or switch lifetime backends.
  if (engine_typed_host_mode.is_empty() ||
      engine_typed_host_mode == JSB_OBF_GD_STR("engine-typed-host-required", 0x38a1b2c3u)) {
    engine_typed_host_mode = "public-gdextension";
  }
  if (engine_typed_host_mode != "public-gdextension") {
    backend_selection_error = "JSB_ENGINE_TYPED_HOST_MODE_INVALID";
    return false;
  }
#else
  if (engine_typed_host_mode.is_empty()) {
    engine_typed_host_mode = "engine-typed-host-required";
  }
  if (engine_typed_host_mode != "engine-typed-host-required") {
    backend_selection_error = "JSB_ENGINE_TYPED_HOST_MODE_INVALID";
    return false;
  }
#endif
  godottsx_enable_engine_typed_host_client();
  const GodotTSXEngineTypedHostClientSnapshot engine_typed_host =
      godottsx_engine_typed_host_client_snapshot();
  if (!engine_typed_host.available) {
    backend_selection_error = "JSB_ENGINE_TYPED_HOST_REQUIRED";
    return false;
  }
  if (!engine_typed_host.abi_valid) {
    backend_selection_error = "JSB_ENGINE_TYPED_HOST_ABI_INVALID";
    return false;
  }
  return true;
}

NativeJsRuntimeBackend *GodotTSXRuntime::select_runtime_backend_instance(const String &engine) {
#if GODOTTSX_RUNTIME_VARIANT_V8
  if (engine == "v8" &&
      runtime_engine_supported_for_platform(native_runtime_platform, engine)) {
    backend_selection_error = "";
    return &v8_backend;
  }
  backend_selection_error = "unsupported_native_engine";
  return &v8_backend;
#else
  if (!runtime_engine_supported_for_platform(native_runtime_platform, engine)) {
    backend_selection_error = "unsupported_native_engine";
    return active_runtime_backend;
  }
  if (engine == "quickjs-ng") {
    backend_selection_error = "";
    return &quickjs;
  }
  if (engine == "v8") {
    backend_selection_error = "";
    return &v8_backend;
  }
  if (engine == "javascriptcore") {
    backend_selection_error = "";
    return &javascriptcore_backend;
  }
  if (engine == "nodejs") {
    backend_selection_error = nodejs_backend.get_error_code();
    backend_selection_error = "native_engine_not_implemented";
    return &nodejs_backend;
  }
  backend_selection_error = "unsupported_native_engine";
  return active_runtime_backend;
#endif
}

Array GodotTSXRuntime::available_engines_for_runtime_platform(const String &platform) const {
  Array available_engines;
#if GODOTTSX_RUNTIME_VARIANT_V8
  if (platform == "windows" || platform == "android") {
    available_engines.push_back("v8");
  }
#else
  available_engines.push_back("quickjs-ng");
  if (platform == "editor") {
    available_engines.push_back("nodejs");
  }
  if (platform == "windows" || platform == "android") {
    available_engines.push_back("v8");
  }
  if (platform == "ios" || platform == "macos") {
    available_engines.push_back("javascriptcore");
  }
#endif
  return available_engines;
}

bool GodotTSXRuntime::runtime_engine_supported_for_platform(const String &platform, const String &engine) const {
  Array available_engines = available_engines_for_runtime_platform(platform);
  for (int64_t index = 0; index < available_engines.size(); index += 1) {
    if (String(available_engines[index]) == engine) {
      return true;
    }
  }
  return false;
}

String GodotTSXRuntime::build_gate_for_runtime_backend(const String &platform, const String &engine) const {
  if (platform == "windows" && engine == "v8") {
    return "test:windows-v8-development-stage";
  }
  return "";
}

String GodotTSXRuntime::artifact_kind_for_runtime_backend(const String &platform, const String &engine) const {
  if (engine == "nodejs") {
    return "external-dev-process";
  }
  if (engine == "javascriptcore") {
    return "system-framework";
  }
  if (platform == "android") {
    return "gdextension-shared-object";
  }
  if (platform == "ios") {
    return "gdextension-static-or-framework-library";
  }
  return "gdextension-dynamic-library";
}

String GodotTSXRuntime::target_evidence_gate_for_runtime_backend(const String &platform, const String &engine) const {
  if (platform == "windows" && engine == "v8") {
    return "benchmark:windows-v8-canonical-mechanisms";
  }
  return "";
}

bool GodotTSXRuntime::target_evidence_required_for_runtime_backend(const String &platform, const String &engine) const {
  return !target_evidence_gate_for_runtime_backend(platform, engine).is_empty();
}

bool GodotTSXRuntime::target_evidence_matches_runtime_backend(const Dictionary &manifest, const String &platform, const String &engine) const {
  const String manifest_platform = String(manifest.get("runtimePlatform", manifest.get("platform", "")));
  const String manifest_engine = String(manifest.get("requestedEngine", manifest.get("engine", "")));
  if (!manifest_platform.is_empty() && manifest_platform != platform) {
    return false;
  }
  if (!manifest_engine.is_empty() && manifest_engine != engine) {
    return false;
  }
  return true;
}

bool GodotTSXRuntime::target_evidence_closed_for_runtime_backend(const String &platform, const String &engine, const Dictionary &backend) const {
  if (!target_evidence_required_for_runtime_backend(platform, engine)) {
    return true;
  }
  if (backend.has("targetEvidenceClosed") && bool(Variant(backend["targetEvidenceClosed"]))) {
    return true;
  }
  if (target_evidence_matches_runtime_backend(runtime_selection_options, platform, engine) &&
      runtime_selection_options.has("targetEvidenceClosed") && bool(Variant(runtime_selection_options["targetEvidenceClosed"]))) {
    return true;
  }
  if (runtime_selection_options.has("runtimeBackend") &&
      Variant(runtime_selection_options["runtimeBackend"]).get_type() == Variant::DICTIONARY) {
    Dictionary runtime_backend_options = runtime_selection_options["runtimeBackend"];
    if (target_evidence_matches_runtime_backend(runtime_backend_options, platform, engine) &&
        runtime_backend_options.has("targetEvidenceClosed") && bool(Variant(runtime_backend_options["targetEvidenceClosed"]))) {
      return true;
    }
  }
  if (target_evidence_matches_runtime_backend(loaded_bundle_manifest, platform, engine) &&
      loaded_bundle_manifest.has("targetEvidenceClosed") && bool(Variant(loaded_bundle_manifest["targetEvidenceClosed"]))) {
    return true;
  }
  if (loaded_bundle_manifest.has("runtimeBackend") &&
      Variant(loaded_bundle_manifest["runtimeBackend"]).get_type() == Variant::DICTIONARY) {
    Dictionary runtime_backend_manifest = loaded_bundle_manifest["runtimeBackend"];
    if (target_evidence_matches_runtime_backend(runtime_backend_manifest, platform, engine) &&
        runtime_backend_manifest.has("targetEvidenceClosed") && bool(Variant(runtime_backend_manifest["targetEvidenceClosed"]))) {
      return true;
    }
  }
  return false;
}

String GodotTSXRuntime::target_evidence_status_for_runtime_backend(const String &platform, const String &engine, bool target_evidence_closed) const {
  if (!target_evidence_required_for_runtime_backend(platform, engine)) {
    return "not-required";
  }
  return target_evidence_closed ? String("closed") : String("pending-target-evidence");
}

Dictionary GodotTSXRuntime::make_backend_selection_diagnostic() const {
  Dictionary diagnostic;
  Dictionary backend_for_evidence;
  const bool target_evidence_closed = target_evidence_closed_for_runtime_backend(native_runtime_platform, requested_runtime_engine, backend_for_evidence);
  diagnostic["code"] = backend_selection_error;
  diagnostic["severity"] = "error";
  diagnostic["phase"] = "runtime.backend.select";
  String message = "Requested native runtime engine is not implemented.";
  if (backend_selection_error == "unsupported_native_engine") {
    message = "Requested unsupported native runtime engine for platform.";
#if !GODOTTSX_SHIPPING
  } else if (backend_selection_error == "JSB_ENGINE_TYPED_HOST_REQUIRED") {
    message = "The engine-typed-host-required deployment mode requires a GodotTSX engine typed host.";
  } else if (backend_selection_error == "JSB_ENGINE_TYPED_HOST_ABI_INVALID") {
    message = "The GodotTSX engine typed host is present but its ABI or required capabilities are invalid.";
  } else if (backend_selection_error == "JSB_ENGINE_TYPED_HOST_MODE_INVALID") {
    message = "The requested GodotTSX engine typed host deployment mode is invalid.";
#endif
  }
  diagnostic["message"] = message;
  diagnostic["requestedEngine"] = requested_runtime_engine;
  diagnostic["runtimePlatform"] = native_runtime_platform;
  diagnostic["selectionPolicy"] = "no-fallback";
  diagnostic["fallbackAllowed"] = false;
  diagnostic["fallbackApplied"] = false;
  diagnostic["commercialSelectable"] = false;
  diagnostic["artifactKind"] = artifact_kind_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  diagnostic["buildGate"] = build_gate_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  diagnostic["targetEvidenceRequired"] = target_evidence_required_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  diagnostic["targetEvidenceClosed"] = target_evidence_closed;
  diagnostic["targetEvidenceGate"] = target_evidence_gate_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  diagnostic["targetEvidenceStatus"] = target_evidence_status_for_runtime_backend(native_runtime_platform, requested_runtime_engine, target_evidence_closed);
  diagnostic["availableEngines"] = available_engines_for_runtime_platform(native_runtime_platform);
  diagnostic["typedHostMode"] = engine_typed_host_mode;
  return diagnostic;
}

void GodotTSXRuntime::_bind_methods() {
#if !GODOTTSX_SHIPPING
  ClassDB::bind_method(D_METHOD("initialize_runtime", "options"), &GodotTSXRuntime::initialize_runtime);
  ClassDB::bind_method(D_METHOD("load_bundle_manifest", "manifest"), &GodotTSXRuntime::load_bundle_manifest);
  ClassDB::bind_method(D_METHOD("is_bundle_manifest_loaded", "manifest_path"), &GodotTSXRuntime::is_bundle_manifest_loaded);
  ClassDB::bind_method(D_METHOD("dispatch_behaviour_event", "event"), &GodotTSXRuntime::dispatch_behaviour_event);
  ClassDB::bind_method(D_METHOD("register_ts_instance", "payload"), &GodotTSXRuntime::register_ts_instance);
  ClassDB::bind_method(
      D_METHOD("unregister_ts_instance", "handle"),
      &GodotTSXRuntime::unregister_ts_instance);
  ClassDB::bind_method(D_METHOD("call_ts_instance", "event_type", "payload"), &GodotTSXRuntime::call_ts_instance);
  ClassDB::bind_method(D_METHOD("reload_bundle"), &GodotTSXRuntime::reload_bundle);
  ClassDB::bind_method(D_METHOD("get_runtime_snapshot"), &GodotTSXRuntime::get_runtime_snapshot);
  ClassDB::bind_method(D_METHOD("get_runtime_health"), &GodotTSXRuntime::get_runtime_health);
  ClassDB::bind_method(D_METHOD("get_runtime_stability_report"), &GodotTSXRuntime::get_runtime_stability_report);
  ClassDB::bind_method(D_METHOD("get_methodbind_ptrcall_report"), &GodotTSXRuntime::get_methodbind_ptrcall_report);
  ClassDB::bind_method(D_METHOD("get_variant_cell_store_report"), &GodotTSXRuntime::get_variant_cell_store_report);
#if GODOTTSX_ENABLE_TEST_PROBES
  ClassDB::bind_method(
      D_METHOD(
          "run_reload_transaction_failure_probe",
          "failure_stage",
          "failure_ordinal",
          "fail_rollback"),
      &GodotTSXRuntime::run_reload_transaction_failure_probe,
      DEFVAL(0),
      DEFVAL(false));
  ClassDB::bind_method(
      D_METHOD(
          "run_v8_native_variant_cross_runtime_typed_call_probe",
          "source_runtime"),
      &GodotTSXRuntime::run_v8_native_variant_cross_runtime_typed_call_probe);
  ClassDB::bind_method(
      D_METHOD(
          "run_v8_typed_object_arena_probe",
          "other_runtime",
          "signal_reconnect_target"),
      &GodotTSXRuntime::run_v8_typed_object_arena_probe,
      DEFVAL(Variant()));
  ClassDB::bind_method(
      D_METHOD("run_typed_handle_store_exhaustion_probe"),
      &GodotTSXRuntime::run_typed_handle_store_exhaustion_probe);
  ClassDB::bind_method(
      D_METHOD(
          "run_engine_object_host_probe",
          "external_object",
          "external_refcounted"),
      &GodotTSXRuntime::run_engine_object_host_probe);
#endif
#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
  ClassDB::bind_method(
      D_METHOD("run_native_variant_arena_self_test"),
      &GodotTSXRuntime::run_native_variant_arena_self_test);
#endif
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  ClassDB::bind_method(
      D_METHOD(
          "run_v8_native_variant_container_self_test",
          "stress_wrapper_count"),
      &GodotTSXRuntime::run_v8_native_variant_container_self_test);
#endif
#ifdef DEBUG_ENABLED
  ClassDB::bind_method(
      D_METHOD("run_v8_native_variant_lifetime_self_test"),
      &GodotTSXRuntime::run_v8_native_variant_lifetime_self_test);
  ClassDB::bind_method(
      D_METHOD("prepare_v8_native_variant_teardown_fixture", "wrapper_count"),
      &GodotTSXRuntime::prepare_v8_native_variant_teardown_fixture);
#endif
  ClassDB::bind_method(D_METHOD("run_native_binding_self_test"), &GodotTSXRuntime::run_native_binding_self_test);
  ClassDB::bind_method(D_METHOD("run_runtime_gc"), &GodotTSXRuntime::run_runtime_gc);
  ClassDB::bind_method(
      D_METHOD("compile_v8_module_bytecode", "module_source", "module_id"),
      &GodotTSXRuntime::compile_v8_module_bytecode);
  ClassDB::bind_method(
      D_METHOD("get_v8_cached_data_version_tag"),
      &GodotTSXRuntime::get_v8_cached_data_version_tag);
  ClassDB::bind_method(D_METHOD("debug_snapshot"), &GodotTSXRuntime::debug_snapshot);
  ClassDB::bind_method(
      D_METHOD("start_cdp_inspector", "port", "host", "wait_for_debugger"),
      &GodotTSXRuntime::start_cdp_inspector,
      DEFVAL(9229),
      DEFVAL(String("127.0.0.1")),
      DEFVAL(false));
  ClassDB::bind_method(D_METHOD("stop_cdp_inspector"), &GodotTSXRuntime::stop_cdp_inspector);
  ClassDB::bind_method(D_METHOD("get_cdp_inspector_status"), &GodotTSXRuntime::get_cdp_inspector_status);
  ClassDB::bind_method(
      D_METHOD("set_hot_reload_watch_enabled", "enabled", "poll_interval_ms"),
      &GodotTSXRuntime::set_hot_reload_watch_enabled,
      DEFVAL(500));
  ClassDB::bind_method(D_METHOD("get_hot_reload_status"), &GodotTSXRuntime::get_hot_reload_status);
  ClassDB::bind_method(D_METHOD("poll_hot_reload"), &GodotTSXRuntime::poll_hot_reload);
  ClassDB::bind_method(D_METHOD("set_debug_breakpoint", "breakpoint"), &GodotTSXRuntime::set_debug_breakpoint);
  ClassDB::bind_method(D_METHOD("clear_debug_breakpoint", "breakpoint"), &GodotTSXRuntime::clear_debug_breakpoint);
  ClassDB::bind_method(D_METHOD("clear_debug_breakpoints"), &GodotTSXRuntime::clear_debug_breakpoints);
  ClassDB::bind_method(D_METHOD("get_debug_protocol_snapshot"), &GodotTSXRuntime::get_debug_protocol_snapshot);
  ClassDB::bind_method(D_METHOD("pause_debugger", "reason"), &GodotTSXRuntime::pause_debugger);
  ClassDB::bind_method(D_METHOD("resume_debugger"), &GodotTSXRuntime::resume_debugger);
  ClassDB::bind_method(D_METHOD("step_debugger"), &GodotTSXRuntime::step_debugger);
  ClassDB::bind_method(D_METHOD("inspect_debug_variables", "query"), &GodotTSXRuntime::inspect_debug_variables);
  ClassDB::bind_method(D_METHOD("evaluate_debug_expression", "query"), &GodotTSXRuntime::evaluate_debug_expression);
#if !GODOTTSX_RUNTIME_VARIANT_V8
  ClassDB::bind_method(D_METHOD("enable_quickjs_vm_debug_hook"), &GodotTSXRuntime::enable_quickjs_vm_debug_hook);
  ClassDB::bind_method(D_METHOD("disable_quickjs_vm_debug_hook"), &GodotTSXRuntime::disable_quickjs_vm_debug_hook);
  ClassDB::bind_method(D_METHOD("step_quickjs_vm_debug_hook"), &GodotTSXRuntime::step_quickjs_vm_debug_hook);
  ClassDB::bind_method(D_METHOD("step_quickjs_vm_source_line"), &GodotTSXRuntime::step_quickjs_vm_source_line);
  ClassDB::bind_method(D_METHOD("drain_quickjs_vm_debug_hook_events"), &GodotTSXRuntime::drain_quickjs_vm_debug_hook_events);
#endif
  ClassDB::bind_method(D_METHOD("get_script_language_debug_snapshot"), &GodotTSXRuntime::get_script_language_debug_snapshot);
  ClassDB::bind_method(D_METHOD("record_runtime_diagnostic", "diagnostic"), &GodotTSXRuntime::record_runtime_diagnostic);
  ClassDB::bind_method(D_METHOD("get_recent_diagnostics"), &GodotTSXRuntime::get_recent_diagnostics);
  ClassDB::bind_method(D_METHOD("get_recent_console_entries"), &GodotTSXRuntime::get_recent_console_entries);
  ClassDB::bind_method(D_METHOD("prepare_typed_abi_dispatcher", "options"), &GodotTSXRuntime::prepare_typed_abi_dispatcher);
  ClassDB::bind_method(D_METHOD("register_external_object", "handle", "object", "type_hint"), &GodotTSXRuntime::register_external_object, DEFVAL(String()));
  ClassDB::bind_method(
      D_METHOD("record_commercial_script_diagnostic", "diagnostic"),
      &GodotTSXRuntime::record_commercial_script_diagnostic);
  ClassDB::bind_method(D_METHOD("register_script_instance"), &GodotTSXRuntime::register_script_instance);
  ClassDB::bind_method(D_METHOD("unregister_script_instance"), &GodotTSXRuntime::unregister_script_instance);
  ClassDB::bind_method(D_METHOD("dispose_runtime"), &GodotTSXRuntime::dispose_runtime);
#endif
  ClassDB::bind_method(D_METHOD("_on_api_signal_0", "callback_id", "signal_name"), &GodotTSXRuntime::_on_api_signal_0);
  ClassDB::bind_method(D_METHOD("_on_api_signal_1", "arg0", "callback_id", "signal_name"), &GodotTSXRuntime::_on_api_signal_1);
  ClassDB::bind_method(D_METHOD("_on_api_signal_2", "arg0", "arg1", "callback_id", "signal_name"), &GodotTSXRuntime::_on_api_signal_2);
  ClassDB::bind_method(D_METHOD("_on_api_signal_3", "arg0", "arg1", "arg2", "callback_id", "signal_name"), &GodotTSXRuntime::_on_api_signal_3);
  ClassDB::bind_method(D_METHOD("_on_api_signal_4", "arg0", "arg1", "arg2", "arg3", "callback_id", "signal_name"), &GodotTSXRuntime::_on_api_signal_4);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  ClassDB::bind_method(D_METHOD("_on_scene_tree_node_removed"), &GodotTSXRuntime::_on_scene_tree_node_removed);
#endif
}

void GodotTSXRuntime::initialize_runtime(const Dictionary &options) {
  if (reject_v8_session_mutation("initialize_runtime")) return;
  godottsx_native_trace("initialize_runtime:begin");
  runtime_selection_options = options.duplicate(true);
  requested_runtime_engine = normalize_requested_runtime_engine(options);
  native_runtime_platform = normalize_native_runtime_platform(options);
  String selected_dispatcher = String(options.get("dispatcherBackend", default_dispatcher_backend()));
  if (selected_dispatcher != "native-typed-binding" && selected_dispatcher != "native-cpp" && selected_dispatcher != "web-wasm-typed-abi") {
    selected_dispatcher = default_dispatcher_backend();
  }
  set_dispatcher_backend(selected_dispatcher);
  register_builtin_typed_objects();
#if !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8)
  set_process_input(true);
#endif
  if (is_host_js_dispatcher()) {
#if GODOTTSX_RUNTIME_VARIANT_V8
    backend_selection_error = "host_js_dispatcher_not_compiled_in_windows_v8";
    initialized = false;
    record_diagnostic(make_backend_selection_diagnostic());
#else
    switch_backend_session(&quickjs, true);
    requested_runtime_engine = String(options.get("requestedEngine", "minigame-host-jsvm"));
    bundle_name = String(options.get("bundleName", "minigame-host"));
    backend_selection_error = "";
    initialized = install_web_typed_abi_v2_session();
#endif
    godottsx_native_trace("initialize_runtime:host-js-dispatcher");
    return;
  }
  NativeJsRuntimeBackend *selected_backend =
      select_runtime_backend_instance(requested_runtime_engine);
  switch_backend_session(selected_backend, false);
  if (backend_selection_error.is_empty()) {
    enforce_engine_typed_host_mode(options);
  }
  if (!backend_selection_error.is_empty()) {
    initialized = false;
    record_diagnostic(make_backend_selection_diagnostic());
    godottsx_native_trace("initialize_runtime:backend-selection-error");
    return;
  }
  godottsx_native_trace("initialize_runtime:backend-initialize-before");
  initialized = runtime_backend().initialize();
  godottsx_native_trace("initialize_runtime:backend-initialize-after");
  install_typed_bindings_if_initialized();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (initialized) {
    attach_watched_scene_tree();
  }
#endif
  if (initialized && bool(Variant(options.get("enableQuickJsVmDebugHook", false)))) {
    runtime_backend().enable_debug_hook();
  }
  if (initialized) {
    maybe_auto_start_cdp_inspector();
  }
  if (options.has("bundleName")) {
    bundle_name = String(options["bundleName"]);
  }
  godottsx_native_trace("initialize_runtime:end");
}

bool GodotTSXRuntime::is_bundle_manifest_loaded(const String &manifest_path) const {
  if (!bundle_loaded) {
    return false;
  }
  const uintptr_t mp_cow = *reinterpret_cast<const uintptr_t *>(manifest_path._native_ptr());
  if (mp_cow == *reinterpret_cast<const uintptr_t *>(loaded_bundle_manifest_path._native_ptr()) ||
      mp_cow == 0 ||
      manifest_path.is_empty()) {
    return true;
  }
  if (loaded_bundle_manifest_path == manifest_path) {
    return true;
  }
  return !loaded_bundle_manifest_path.is_empty() &&
      godottsx_resolve_protected_bundle_path(loaded_bundle_manifest_path) ==
          godottsx_resolve_protected_bundle_path(manifest_path);
}

void GodotTSXRuntime::prepare_typed_abi_dispatcher(const Dictionary &options) {
  if (reject_v8_session_mutation("prepare_typed_abi_dispatcher")) return;
  godottsx_native_trace("prepare_typed_abi_dispatcher:begin");
  runtime_selection_options = options.duplicate(true);
  native_runtime_platform = normalize_native_runtime_platform(options);
  String selected_dispatcher = String(options.get("dispatcherBackend", "web-wasm-typed-abi"));
  if (selected_dispatcher != "native-cpp" && selected_dispatcher != "web-wasm-typed-abi") {
    selected_dispatcher = "web-wasm-typed-abi";
  }
  set_dispatcher_backend(selected_dispatcher);
  requested_runtime_engine = String(options.get("requestedEngine", "minigame-host-jsvm"));
  bundle_name = String(options.get("bundleName", "minigame-host"));
  backend_selection_error = "";
  register_builtin_typed_objects();
#if !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8)
  set_process_input(true);
#endif
#if GODOTTSX_RUNTIME_VARIANT_V8
  backend_selection_error = "host_js_dispatcher_not_compiled_in_windows_v8";
  initialized = false;
  bundle_loaded = false;
  record_diagnostic(make_backend_selection_diagnostic());
#else
  switch_backend_session(&quickjs, true);
  initialized = install_web_typed_abi_v2_session();
  bundle_loaded = false;
#endif
  godottsx_native_trace("prepare_typed_abi_dispatcher:end");
}

void GodotTSXRuntime::_ready() {
  register_builtin_typed_objects();
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
void GodotTSXRuntime::on_process_notification() {
  if (!initialized) return;
  if (active_runtime_backend == &v8_backend && v8_backend.is_cdp_server_active()) {
    v8_backend.poll_cdp_server();
    if (v8_backend.has_cdp_ws_client() || v8_backend.get_buffered_fast_console_count() > 0u) {
      collect_console_entries();
    }
  }
  if (active_runtime_backend == &v8_backend && v8_backend.has_pending_worker_completions()) {
    if (v8_backend.drain_worker_completions()) {
      flush_variant_cell_releases_at_safepoint();
      collect_console_entries();
    }
  }
  if (bundle_loaded && hot_reload_watch_enabled) {
    (void)poll_hot_reload();
  }
  if (bundle_loaded && uses_session_frame_timers()) {
    if (!v8_backend.has_pending_session_timers() ||
        !v8_backend.has_due_session_timers() ||
        v8_backend.is_in_use()) {
      return;
    }
    Engine *engine = Engine::get_singleton();
    static const int8_t cached_editor_hint = engine != nullptr
        ? (engine->is_editor_hint() ? 1 : 0)
        : -1;
    if (cached_editor_hint > 0 || (cached_editor_hint < 0 && engine->is_editor_hint())) {
      return;
    }
    const uint64_t frame = engine->get_process_frames();
    if (last_session_timer_frame == frame) return;
    last_session_timer_frame = frame;

    std::vector<V8Runtime::FastConsoleEntry> fast_timer_console;
    bool timer_console_drained = false;
    const bool ok = v8_backend.advance_session_timers(&fast_timer_console, &timer_console_drained);
    flush_variant_cell_releases_at_safepoint();
    if (!ok) {
      Dictionary diagnostic = v8_backend.get_last_error();
      diagnostic["code"] = "runtime.session_timer.exception";
      diagnostic["phase"] = "session.timer";
      record_runtime_diagnostic(diagnostic);
    }
    if (timer_console_drained) {
      if (!fast_timer_console.empty()) {
        append_fast_console_entries(fast_timer_console);
      }
    } else {
      collect_console_entries();
    }
    return;
  }
  (void)typed_binding_registry.native_variant_safepoint();
}
#else
void GodotTSXRuntime::_process(double delta) {
  (void)delta;
  if (!initialized) return;
#if GODOTTSX_SHIPPING
  if (godottsx_periodic_shipping_security_tick()) {
    dispose_runtime();
    return;
  }
#endif
#if GODOTTSX_RUNTIME_VARIANT_V8
  bool drain_v8_console = lifecycle_observations_pending;
  if (lifecycle_observations_pending) {
    lifecycle_observations_pending = false;
    sample_runtime_memory();
  }
  if (active_runtime_backend == &v8_backend && v8_backend.is_cdp_server_active()) {
    v8_backend.poll_cdp_server();
    if (v8_backend.has_cdp_ws_client()) {
      drain_v8_console = true;
    }
  }
  if (active_runtime_backend == &v8_backend && v8_backend.has_pending_worker_completions()) {
    if (v8_backend.drain_worker_completions()) {
      flush_variant_cell_releases_at_safepoint();
      drain_v8_console = true;
    }
  }
  if (drain_v8_console) collect_console_entries();
#endif
  if (active_runtime_backend != nullptr &&
#if GODOTTSX_RUNTIME_VARIANT_V8
      active_runtime_backend != &v8_backend &&
#endif
      active_runtime_backend->has_pending_worker_completions()) {
    if (active_runtime_backend->drain_worker_completions()) {
      flush_variant_cell_releases_at_safepoint();
      collect_console_entries();
    }
  }
  if (bundle_loaded && hot_reload_watch_enabled) {
    (void)poll_hot_reload();
  }
  (void)typed_binding_registry.native_variant_safepoint();
}
#endif

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
bool GodotTSXRuntime::uses_session_frame_timers() const {
  return active_runtime_backend == &v8_backend && !is_host_js_dispatcher();
}

void GodotTSXRuntime::register_process_script_instance() {
  active_process_script_instance_count += 1;
}

void GodotTSXRuntime::unregister_process_script_instance() {
  if (active_process_script_instance_count > 0) {
    active_process_script_instance_count -= 1;
  }
}

void GodotTSXRuntime::refresh_runtime_process_mode() {
  const bool want_process = initialized && typed_bindings_installed && !language_managed_runtime;
  if (runtime_process_enabled != want_process) {
    runtime_process_enabled = want_process;
    set_process(want_process);
  }
}

#if GODOTTSX_PUBLIC_GDEXTENSION
void GodotTSXRuntime::_on_scene_tree_node_removed() {
  watched_scene_tree_signal_connected = false;
  if (watched_scene_tree_owner != nullptr) {
    godottsx_public_note_watched_scene_tree_node_removed_mt(watched_scene_tree_owner);
  }
}

bool GodotTSXRuntime::connect_watched_scene_tree_signal_thunk(void *raw) {
  return raw != nullptr &&
      static_cast<GodotTSXRuntime *>(raw)->connect_watched_scene_tree_signal_now();
}

bool GodotTSXRuntime::connect_watched_scene_tree_signal_now() {
  if (watched_scene_tree_signal_connected) return true;
  if (watched_scene_tree_owner == nullptr || !watched_scene_tree_id.is_valid()) {
    return false;
  }
  SceneTree *tree = is_inside_tree()
      ? get_tree()
      : (language_managed_runtime && Engine::get_singleton() != nullptr
            ? Object::cast_to<SceneTree>(Engine::get_singleton()->get_main_loop())
            : nullptr);
  if (tree == nullptr || tree->_owner != watched_scene_tree_owner) {
    return false;
  }
  static const StringName sn_node_removed("node_removed");
  Callable cb = Callable(this, "_on_scene_tree_node_removed").unbind(1);
  if (!tree->is_connected(sn_node_removed, cb)) {
    if (tree->connect(sn_node_removed, cb, Object::CONNECT_ONE_SHOT) != OK) {
      return false;
    }
  }
  watched_scene_tree_signal_connected = true;
  return true;
}

void GodotTSXRuntime::attach_watched_scene_tree() {
  SceneTree *tree = is_inside_tree()
      ? get_tree()
      : (language_managed_runtime && Engine::get_singleton() != nullptr
            ? Object::cast_to<SceneTree>(Engine::get_singleton()->get_main_loop())
            : nullptr);
  if (tree == nullptr || tree->_owner == nullptr) return;
  const ObjectID tree_id(tree->get_instance_id());
  if (watched_scene_tree_owner == tree->_owner && watched_scene_tree_id == tree_id) {
    return;
  }
  detach_watched_scene_tree(true);
  watched_scene_tree_id = tree_id;
  watched_scene_tree_owner = tree->_owner;
  watched_scene_tree_signal_connected = false;
  godottsx_public_register_watched_scene_tree_mt(
      watched_scene_tree_owner, this, &GodotTSXRuntime::connect_watched_scene_tree_signal_thunk);
}

void GodotTSXRuntime::detach_watched_scene_tree(bool allow_godot_disconnect) {
  void *prev_owner = watched_scene_tree_owner;
  const ObjectID prev_id = watched_scene_tree_id;
  const bool prev_connected = watched_scene_tree_signal_connected;
  watched_scene_tree_owner = nullptr;
  watched_scene_tree_id = ObjectID();
  watched_scene_tree_signal_connected = false;
  if (prev_owner != nullptr) {
    godottsx_public_unregister_watched_scene_tree_mt(prev_owner, this);
  }
  if (allow_godot_disconnect && prev_connected && prev_id.is_valid()) {
    if (SceneTree *tree = Object::cast_to<SceneTree>(ObjectDB::get_instance(prev_id))) {
      Callable cb = Callable(this, "_on_scene_tree_node_removed").unbind(1);
      if (tree->is_connected("node_removed", cb)) {
        tree->disconnect("node_removed", cb);
      }
    }
  }
}
#endif
#endif

void GodotTSXRuntime::invalidate_web_event_receiver_cache() {
  cached_web_event_receiver_root.unref();
}

Ref<JavaScriptObject> GodotTSXRuntime::resolve_cached_web_event_receiver_root() {
  if (cached_web_event_receiver_root.is_valid()) {
    return cached_web_event_receiver_root;
  }
  static const StringName k_receive_prop("__godottsxReceiveGodotEvent");
  cached_web_event_receiver_root = find_web_js_root_with_property(k_receive_prop);
  return cached_web_event_receiver_root;
}

bool GodotTSXRuntime::call_cached_web_event_receiver(const String &serialized) {
  static const StringName k_receive_prop("__godottsxReceiveGodotEvent");
  Ref<JavaScriptObject> receiver_root = resolve_cached_web_event_receiver_root();
  if (!receiver_root.is_valid()) {
    return false;
  }
  Variant arg = serialized;
  const Variant *arg_ptrs[1] = { &arg };
  Variant ret;
  GDExtensionCallError call_err{};
  Variant receiver_var(receiver_root);
  receiver_var.callp(k_receive_prop, arg_ptrs, 1, ret, call_err);
  if (call_err.error != GDEXTENSION_CALL_OK) {
    invalidate_web_event_receiver_cache();
  }
  return true;
}

bool GodotTSXRuntime::emit_web_ts_lifecycle_event(const String &event_type, const Dictionary &payload) {
#if GODOTTSX_SHIPPING
  (void)event_type;
  (void)payload;
  return false;
#else
#if defined(WEB_ENABLED) && defined(GODOTTSX_WEB_DIRECT_LIFECYCLE)
  Dictionary event;
  event["type"] = event_type;
  event["payload"] = payload;
  event["timestamp"] = Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_msec() : uint64_t(0);
  const String serialized = JSON::stringify(event);
  const CharString utf8 = serialized.utf8();
  if (godottsx_web_emit_event_utf8(utf8.get_data(), static_cast<int32_t>(utf8.length()))) {
    return true;
  }
  return call_cached_web_event_receiver(serialized);
#else
  if (!resolve_cached_web_event_receiver_root().is_valid()) {
    return false;
  }
  Dictionary event;
  event["type"] = event_type;
  event["payload"] = payload;
  event["timestamp"] = Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_msec() : uint64_t(0);
  return call_cached_web_event_receiver(JSON::stringify(event));
#endif
#endif
}

Dictionary GodotTSXRuntime::register_external_object(const String &handle, Object *object, const String &type_hint) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  materialize_fast_script_record_for_handle(handle);
#endif
  Dictionary object_ref = attach_typed_object_metadata(
      payload_store.register_object(handle, object, type_hint),
      object);
  if (!bool(Variant(object_ref.get("ok", false)))) {
    Dictionary error;
    error["ok"] = false;
    const String err_code = GODOTTSX_SHIPPING
        ? String("E_771")
        : JSB_OBF_GD_STR("external_object_register_failed", 0x31a2b301u);
    error["error"] = err_code;
    error["errorCode"] = err_code;
    error["handle"] = handle;
    error["dispatcherBackend"] = dispatcher_backend;
    return error;
  }

  if (object != nullptr) {
    const uint32_t bound_class_id = static_cast<uint32_t>(
        int64_t(object_ref.get(JSB_OBF_GD_STR("typedClassId", 0x31a2b304u), 0)));
    const int64_t bound_handle_i64 =
        int64_t(object_ref.get(JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u), 0));
    const uint64_t object_id_raw = static_cast<uint64_t>(object->get_instance_id());
    if (bound_handle_i64 > 0 &&
        object_id_raw != 0 &&
        !typed_binding_registry.is_typed_object_ref_counted(object, bound_class_id)) {
      host_js_event_object_handles.insert(object_id_raw, static_cast<uint64_t>(bound_handle_i64));
    }
  }

  Dictionary result;
  result["ok"] = true;
  result["dispatcherBackend"] = dispatcher_backend;
  result["dispatcherContract"] = JSB_OBF_GD_STR("native-typed-binding", 0x31a2b302u);
  result["value"] = object_ref;
  return result;
}

Dictionary GodotTSXRuntime::attach_typed_object_metadata(Dictionary ref, Object *object) {
  if (object == nullptr) {
    return ref;
  }
  const uint32_t class_id = godottsx_typed_class_id_for_object(object);
  const uint64_t object_handle =
      typed_binding_registry.bind_object(object, class_id, false);
  if (object_handle == 0) {
    ref["ok"] = false;
    const String exh_code = GODOTTSX_SHIPPING
        ? String("E_772")
        : JSB_OBF_GD_STR("typed_handle_allocation_exhausted", 0x31a2b303u);
    ref["error"] = exh_code;
    ref["errorCode"] = exh_code;
    return ref;
  }
  backend_payload_handles.insert(object_handle);
  ref[JSB_OBF_GD_STR("typedClassId", 0x31a2b304u)] = static_cast<int64_t>(class_id);
  ref[JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u)] = static_cast<int64_t>(object_handle);
  ref[JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u)] = true;
  ref["dispatcherContract"] = JSB_OBF_GD_STR("native-typed-binding", 0x31a2b302u);
  return ref;
}

bool GodotTSXRuntime::release_backend_payload_object_ref(const Variant &value) {
  if (value.get_type() != Variant::DICTIONARY) return false;
  const Dictionary ref = value;
  if (!bool(Variant(ref.get(JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u), false)))) {
    return false;
  }
  const int64_t encoded_handle = int64_t(ref.get(JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u), 0));
  if (encoded_handle <= 0) return false;
  const uint64_t handle = uint64_t(encoded_handle);
  if (!backend_payload_handles.has(handle)) return false;
  if (!typed_binding_registry.release_object(handle)) return false;
  backend_payload_handles.erase(handle);
  uint64_t cached_object_id_to_erase = 0;
  for (const KeyValue<uint64_t, uint64_t> &kv : host_js_event_object_handles) {
    if (kv.value == handle) {
      cached_object_id_to_erase = kv.key;
      break;
    }
  }
  if (cached_object_id_to_erase != 0) {
    host_js_event_object_handles.erase(cached_object_id_to_erase);
  }
  return true;
}

void GodotTSXRuntime::release_backend_payload_handles() {
  for (const uint64_t handle : backend_payload_handles) {
    typed_binding_registry.release_object(handle);
  }
  backend_payload_handles.clear();
  host_js_event_object_handles.clear();
  host_js_event_next_sweep_threshold = 64;
}

void GodotTSXRuntime::sweep_dead_host_js_event_object_handles() {
  std::vector<uint64_t> dead_object_ids;
  for (const KeyValue<uint64_t, uint64_t> &kv : host_js_event_object_handles) {
    if (kv.key == 0 || ObjectDB::get_instance(kv.key) == nullptr) {
      dead_object_ids.push_back(kv.key);
    }
  }
  for (const uint64_t dead_id : dead_object_ids) {
    const uint64_t *handle_ptr = host_js_event_object_handles.getptr(dead_id);
    if (handle_ptr != nullptr) {
      const uint64_t stale_handle = *handle_ptr;
      if (backend_payload_handles.has(stale_handle)) {
        typed_binding_registry.release_object(stale_handle);
        backend_payload_handles.erase(stale_handle);
      }
      host_js_event_object_handles.erase(dead_id);
    }
  }
  const uint32_t live_size = static_cast<uint32_t>(host_js_event_object_handles.size());
  host_js_event_next_sweep_threshold = live_size >= 32u ? (live_size * 2u) : 64u;
}

uint64_t GodotTSXRuntime::acquire_host_js_event_object_handle(
    Object *object,
    uint32_t class_id,
    std::vector<uint64_t> &transient_handles,
    bool *out_is_ref_counted) {
  if (out_is_ref_counted != nullptr) {
    *out_is_ref_counted = false;
  }
  if (object == nullptr) {
    return 0;
  }
  if (typed_binding_registry.is_typed_object_ref_counted(object, class_id)) {
    if (out_is_ref_counted != nullptr) {
      *out_is_ref_counted = true;
    }
    const uint64_t ref_handle = typed_binding_registry.bind_object(object, class_id, false);
    if (ref_handle != 0) {
      backend_payload_handles.insert(ref_handle);
      transient_handles.push_back(ref_handle);
    }
    return ref_handle;
  }

  const uint64_t object_id_raw = static_cast<uint64_t>(object->get_instance_id());
  if (object_id_raw == 0) {
    return 0;
  }
  if (const uint64_t *cached_ptr = host_js_event_object_handles.getptr(object_id_raw)) {
    const uint64_t cached_handle = *cached_ptr;
    if (cached_handle != 0 &&
        typed_binding_registry.resolve_object_ptr(cached_handle, 0) == object) {
      return cached_handle;
    }
    if (backend_payload_handles.has(cached_handle)) {
      typed_binding_registry.release_object(cached_handle);
      backend_payload_handles.erase(cached_handle);
    }
    host_js_event_object_handles.erase(object_id_raw);
  }

  if (static_cast<uint32_t>(host_js_event_object_handles.size()) >=
      host_js_event_next_sweep_threshold) {
    sweep_dead_host_js_event_object_handles();
  }

  const uint64_t allocated_handle = typed_binding_registry.bind_object(object, class_id, false);
  if (allocated_handle == 0) {
    return 0;
  }
  backend_payload_handles.insert(allocated_handle);
  host_js_event_object_handles.insert(object_id_raw, allocated_handle);
  return allocated_handle;
}

#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zz")
#endif
Variant GodotTSXRuntime::serialize_host_js_event_value(
    const Variant &value,
    std::vector<uint64_t> &transient_handles,
    int depth) {
  if (depth > 12) {
    return Variant();
  }
  switch (value.get_type()) {
    case Variant::NIL:
    case Variant::BOOL:
    case Variant::STRING:
      return value;
    case Variant::INT: {
      const int64_t int_val = static_cast<int64_t>(value);
      if (int_val > 9007199254740991LL || int_val < -9007199254740991LL) {
        Dictionary encoded;
        encoded["__godotType"] = "Int64";
        encoded["value"] = String::num_int64(int_val);
        return encoded;
      }
      return value;
    }
    case Variant::FLOAT: {
      const double float_val = static_cast<double>(value);
      if (!std::isfinite(float_val)) {
        Dictionary encoded;
        encoded["__godotType"] = "NonFiniteFloat";
        encoded["value"] = std::isnan(float_val)
            ? String("NaN")
            : (float_val > 0.0 ? String("Infinity") : String("-Infinity"));
        return encoded;
      }
      return value;
    }
    case Variant::STRING_NAME:
    case Variant::NODE_PATH:
      return String(value);
    case Variant::OBJECT: {
      Object *object = value;
      if (object == nullptr) {
        return Variant();
      }
      const uint32_t class_id = godottsx_typed_class_id_for_object(object);
      bool is_ref_counted = false;
      const uint64_t object_handle =
          acquire_host_js_event_object_handle(object, class_id, transient_handles, &is_ref_counted);
      if (object_handle == 0) {
        return Variant();
      }
      Dictionary ref;
      ref[JSB_OBF_GD_STR("typedClassId", 0x31a2b304u)] = static_cast<int64_t>(class_id);
      ref[JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u)] = static_cast<int64_t>(object_handle);
      ref[JSB_OBF_GD_STR("typedObjectHandleLo", 0x31a2b311u)] = static_cast<int64_t>(object_handle & 0xFFFFFFFFull);
      ref[JSB_OBF_GD_STR("typedObjectHandleHi", 0x31a2b312u)] = static_cast<int64_t>(object_handle >> 32u);
      ref[JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u)] = true;
      if (is_ref_counted) {
        ref["refCounted"] = true;
      }
      ref["dispatcherContract"] = JSB_OBF_GD_STR("native-typed-binding", 0x31a2b302u);
      return ref;
    }
    case Variant::ARRAY: {
      const Array src = value;
      Array dst;
      dst.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) {
        dst[i] = serialize_host_js_event_value(src[i], transient_handles, depth + 1);
      }
      return dst;
    }
    case Variant::DICTIONARY: {
      const Dictionary src = value;
      Dictionary dst;
      const Array keys = src.keys();
      for (int64_t i = 0; i < keys.size(); i += 1) {
        const Variant key = keys[i];
        dst[key] = serialize_host_js_event_value(src[key], transient_handles, depth + 1);
      }
      return dst;
    }
    case Variant::CALLABLE: {
      NativeGodotVariantCodec codec;
      Dictionary encoded = codec.encode_variant(value);
      const Callable callable = value;
      Object *callable_object = callable.get_object();
      if (callable_object != nullptr) {
        encoded["target"] = Variant(callable_object);
      } else {
        encoded.erase("target");
      }
      return serialize_host_js_event_value(encoded, transient_handles, depth + 1);
    }
    case Variant::SIGNAL: {
      NativeGodotVariantCodec codec;
      Dictionary encoded = codec.encode_variant(value);
      const Signal signal = value;
      Object *signal_object = signal.get_object();
      if (signal_object != nullptr) {
        encoded["target"] = Variant(signal_object);
      } else {
        encoded.erase("target");
      }
      return serialize_host_js_event_value(encoded, transient_handles, depth + 1);
    }
    case Variant::PACKED_BYTE_ARRAY: {
      const PackedByteArray src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) elems[i] = int64_t(src[i]);
      Dictionary encoded;
      encoded["__godotType"] = "PackedByteArray";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_INT32_ARRAY: {
      const PackedInt32Array src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) elems[i] = int64_t(src[i]);
      Dictionary encoded;
      encoded["__godotType"] = "PackedInt32Array";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_INT64_ARRAY: {
      const PackedInt64Array src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) {
        elems[i] = serialize_host_js_event_value(Variant(int64_t(src[i])), transient_handles, depth + 1);
      }
      Dictionary encoded;
      encoded["__godotType"] = "PackedInt64Array";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_FLOAT32_ARRAY: {
      const PackedFloat32Array src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) {
        elems[i] = serialize_host_js_event_value(Variant(double(src[i])), transient_handles, depth + 1);
      }
      Dictionary encoded;
      encoded["__godotType"] = "PackedFloat32Array";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_FLOAT64_ARRAY: {
      const PackedFloat64Array src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) {
        elems[i] = serialize_host_js_event_value(Variant(double(src[i])), transient_handles, depth + 1);
      }
      Dictionary encoded;
      encoded["__godotType"] = "PackedFloat64Array";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_STRING_ARRAY: {
      const PackedStringArray src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) elems[i] = src[i];
      Dictionary encoded;
      encoded["__godotType"] = "PackedStringArray";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_VECTOR2_ARRAY: {
      const PackedVector2Array src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) {
        elems[i] = serialize_host_js_event_value(Variant(src[i]), transient_handles, depth + 1);
      }
      Dictionary encoded;
      encoded["__godotType"] = "PackedVector2Array";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_VECTOR3_ARRAY: {
      const PackedVector3Array src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) {
        elems[i] = serialize_host_js_event_value(Variant(src[i]), transient_handles, depth + 1);
      }
      Dictionary encoded;
      encoded["__godotType"] = "PackedVector3Array";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_COLOR_ARRAY: {
      const PackedColorArray src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) {
        elems[i] = serialize_host_js_event_value(Variant(src[i]), transient_handles, depth + 1);
      }
      Dictionary encoded;
      encoded["__godotType"] = "PackedColorArray";
      encoded["elements"] = elems;
      return encoded;
    }
    case Variant::PACKED_VECTOR4_ARRAY: {
      const PackedVector4Array src = value;
      Array elems;
      elems.resize(src.size());
      for (int64_t i = 0; i < src.size(); i += 1) {
        elems[i] = serialize_host_js_event_value(Variant(src[i]), transient_handles, depth + 1);
      }
      Dictionary encoded;
      encoded["__godotType"] = "PackedVector4Array";
      encoded["elements"] = elems;
      return encoded;
    }
    default: {
      NativeGodotVariantCodec codec;
      const Variant encoded = codec.encode_variant(value);
      if (encoded.get_type() == Variant::DICTIONARY) {
        return serialize_host_js_event_value(encoded, transient_handles, depth + 1);
      }
      return encoded;
    }
  }
}
#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif

void GodotTSXRuntime::release_transient_host_js_event_handles(
    const std::vector<uint64_t> &transient_handles) {
  for (const uint64_t handle : transient_handles) {
    if (handle != 0) {
      typed_binding_registry.release_object(handle);
      backend_payload_handles.erase(handle);
    }
  }
}

namespace {

struct HostJsSignalBinArena {
  static constexpr size_t kInitialReserveBytes = 4096u;
  static constexpr size_t kMaxRetainedCapacityBytes = 256u * 1024u;
  std::vector<uint8_t> buf;
  size_t cursor = 0;
};

HostJsSignalBinArena &host_js_signal_bin_arena() {
  static HostJsSignalBinArena arena;
  return arena;
}

struct HostJsSignalBinFrameGuard {
  HostJsSignalBinArena &arena;
  size_t saved_cursor;

  explicit HostJsSignalBinFrameGuard(HostJsSignalBinArena &target)
      : arena(target), saved_cursor(target.cursor) {
    if (arena.buf.capacity() < HostJsSignalBinArena::kInitialReserveBytes) {
      arena.buf.reserve(HostJsSignalBinArena::kInitialReserveBytes);
    }
    arena.buf.resize(saved_cursor);
  }

  ~HostJsSignalBinFrameGuard() {
    arena.cursor = saved_cursor;
    if (saved_cursor == 0u && arena.buf.capacity() > HostJsSignalBinArena::kMaxRetainedCapacityBytes) {
      std::vector<uint8_t> fresh;
      fresh.reserve(HostJsSignalBinArena::kInitialReserveBytes);
      arena.buf.swap(fresh);
    } else {
      arena.buf.resize(saved_cursor);
    }
  }
};

struct HostJsBinObjectResolveContext {
  GodotTSXRuntime *runtime = nullptr;
  std::vector<uint64_t> *transient_handles = nullptr;
  bool has_ref_counted = false;
};

} // namespace

int32_t GodotTSXRuntime::try_emit_host_js_signal_binary(
    const String &callback_id,
    const String &signal_name,
    const Variant *const *arg_ptrs,
    int64_t arg_count) {
#if GODOTTSX_SHIPPING || !(defined(WEB_ENABLED) && defined(GODOTTSX_WEB_DIRECT_LIFECYCLE))
  (void)callback_id;
  (void)signal_name;
  (void)arg_ptrs;
  (void)arg_count;
  return 0;
#else
  if (arg_count < 0 || arg_count > 65535 || !godottsx_web_can_emit_signal_bin()) {
    return 0;
  }
  HostJsSignalBinArena &arena = host_js_signal_bin_arena();
  HostJsSignalBinFrameGuard guard(arena);
  const size_t frame_start = guard.saved_cursor;

  // Header: u32 magic ("GBIN" = 0x4E494247), u8 version (1), u8 flags, u16 argCount
  arena.buf.resize(frame_start + 8u);
  const uint32_t magic = 0x4E494247u;
  std::memcpy(arena.buf.data() + frame_start, &magic, 4u);
  arena.buf[frame_start + 4u] = 1u;
  arena.buf[frame_start + 5u] = 0u;
  const uint16_t argc_u16 = static_cast<uint16_t>(arg_count);
  std::memcpy(arena.buf.data() + frame_start + 6u, &argc_u16, 2u);

  NativeGodotVariantCodec::append_binary_string(arena.buf, callback_id);
  NativeGodotVariantCodec::append_binary_string(arena.buf, signal_name);

  std::vector<uint64_t> transient_handles;
  HostJsBinObjectResolveContext obj_ctx{ this, &transient_handles, false };
  const auto resolve_object = [](Object *object, void *ctx_ptr, NativeGodotVariantCodec::BinaryObjectInfo *out_info) -> bool {
    if (object == nullptr || ctx_ptr == nullptr || out_info == nullptr) {
      return false;
    }
    auto *ctx = static_cast<HostJsBinObjectResolveContext *>(ctx_ptr);
    const uint32_t class_id = godottsx_typed_class_id_for_object(object);
    bool is_ref_counted = false;
    const uint64_t handle = ctx->runtime->acquire_host_js_event_object_handle(
        object, class_id, *ctx->transient_handles, &is_ref_counted);
    if (handle == 0) {
      return false;
    }
    out_info->class_id = class_id;
    out_info->handle = handle;
    out_info->ref_counted = is_ref_counted;
    if (is_ref_counted) {
      ctx->has_ref_counted = true;
    }
    return true;
  };

  NativeGodotVariantCodec codec;
  for (int64_t i = 0; i < arg_count; ++i) {
    const Variant &v = (arg_ptrs != nullptr && arg_ptrs[i] != nullptr) ? *arg_ptrs[i] : Variant();
    codec.append_binary_variant(arena.buf, v, resolve_object, &obj_ctx, 0);
  }
  if (obj_ctx.has_ref_counted) {
    arena.buf[frame_start + 5u] |= 1u;
  }

  const size_t frame_end = arena.buf.size();
  const size_t frame_len = frame_end - frame_start;
  arena.cursor = frame_end;

  const int32_t rc = godottsx_web_emit_signal_bin(
      arena.buf.data() + frame_start,
      static_cast<int32_t>(frame_len));
  if (rc == 0) {
    release_transient_host_js_event_handles(transient_handles);
  }
  return rc;
#endif
}

#if defined(WEB_ENABLED) && defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
uint64_t GodotTSXRuntime::acquire_colocated_signal_object_handle(
    Object *object,
    uint32_t *out_class_id,
    bool *out_is_ref_counted) {
  if (out_class_id != nullptr) *out_class_id = 0;
  if (out_is_ref_counted != nullptr) *out_is_ref_counted = false;
  if (object == nullptr) return 0;
  const uint32_t class_id = godottsx_typed_class_id_for_object(object);
  if (out_class_id != nullptr) *out_class_id = class_id;
  std::vector<uint64_t> transient_handles;
  bool is_ref = false;
  const uint64_t handle = acquire_host_js_event_object_handle(
      object, class_id, transient_handles, &is_ref);
  if (out_is_ref_counted != nullptr) *out_is_ref_counted = is_ref;
  return handle;
}

void GodotTSXRuntime::release_colocated_signal_ref_handle(uint64_t handle) {
  if (handle == 0) return;
  std::vector<uint64_t> transient_handles;
  transient_handles.push_back(handle);
  release_transient_host_js_event_handles(transient_handles);
}

uint32_t godottsx_web_colocated_get_runtime_id(const GodotTSXRuntime *runtime) {
  return runtime != nullptr ? runtime->get_web_typed_abi_runtime_id_colocated() : 0u;
}

uint64_t godottsx_web_colocated_acquire_signal_object_handle(
    GodotTSXRuntime *runtime,
    Object *object,
    uint32_t *out_class_id,
    bool *out_is_ref_counted) {
  if (runtime == nullptr) {
    if (out_class_id != nullptr) *out_class_id = 0;
    if (out_is_ref_counted != nullptr) *out_is_ref_counted = false;
    return 0;
  }
  return runtime->acquire_colocated_signal_object_handle(object, out_class_id, out_is_ref_counted);
}

void godottsx_web_colocated_release_signal_ref_handle(
    GodotTSXRuntime *runtime,
    uint64_t handle) {
  if (runtime != nullptr && handle != 0) {
    runtime->release_colocated_signal_ref_handle(handle);
  }
}
#endif

void GodotTSXRuntime::record_api_signal(const String &callback_id, const String &signal_name, const Array &args) {
  record_api_signal_internal(callback_id, signal_name, args, false);
}

void GodotTSXRuntime::record_api_signal_internal(
    const String &callback_id,
    const String &signal_name,
    const Array &args,
    bool binary_already_attempted) {
  if (is_host_js_dispatcher()) {
#if defined(WEB_ENABLED) && defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (!binary_already_attempted && godottsx_web_colocated_has_signal_handlers()) {
      const int64_t arg_count = args.size();
      if (arg_count <= 16) {
        Variant stack_vals[16];
        const Variant *arg_ptrs[16];
        for (int64_t i = 0; i < arg_count; ++i) {
          stack_vals[i] = args[i];
          arg_ptrs[i] = &stack_vals[i];
        }
        if (godottsx_web_colocated_try_dispatch_signal(this, callback_id, signal_name, arg_ptrs, arg_count)) {
          return;
        }
      } else {
        std::vector<Variant> heap_vals(static_cast<size_t>(arg_count));
        std::vector<const Variant *> arg_ptrs(static_cast<size_t>(arg_count));
        for (int64_t i = 0; i < arg_count; ++i) {
          heap_vals[static_cast<size_t>(i)] = args[i];
          arg_ptrs[static_cast<size_t>(i)] = &heap_vals[static_cast<size_t>(i)];
        }
        if (godottsx_web_colocated_try_dispatch_signal(this, callback_id, signal_name, arg_ptrs.data(), arg_count)) {
          return;
        }
      }
    }
#endif
    if (should_record_host_js_signal_history()) {
      Dictionary payload;
      payload[JSB_OBF_GD_STR("callbackId", 0x31a2b307u)] = callback_id;
      payload[JSB_OBF_GD_STR("signalName", 0x31a2b308u)] = signal_name;
      payload["args"] = args.duplicate(true);

      Dictionary event;
      event["type"] = JSB_OBF_GD_STR("godot.signal", 0x31a2b309u);
      event["payload"] = payload;
      event["timestampUnixMs"] = int64_t(Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_msec() : 0);
      recent_events.push(event);
    }

    if (!binary_already_attempted) {
      const int64_t arg_count = args.size();
      if (arg_count <= 16) {
        Variant stack_vals[16];
        const Variant *arg_ptrs[16];
        for (int64_t i = 0; i < arg_count; ++i) {
          stack_vals[i] = args[i];
          arg_ptrs[i] = &stack_vals[i];
        }
        if (try_emit_host_js_signal_binary(callback_id, signal_name, arg_ptrs, arg_count) != 0) {
          return;
        }
      } else {
        std::vector<Variant> heap_vals(static_cast<size_t>(arg_count));
        std::vector<const Variant *> arg_ptrs(static_cast<size_t>(arg_count));
        for (int64_t i = 0; i < arg_count; ++i) {
          heap_vals[static_cast<size_t>(i)] = args[i];
          arg_ptrs[static_cast<size_t>(i)] = &heap_vals[static_cast<size_t>(i)];
        }
        if (try_emit_host_js_signal_binary(callback_id, signal_name, arg_ptrs.data(), arg_count) != 0) {
          return;
        }
      }
    }

    std::vector<uint64_t> transient_handles;
    Array host_args;
    host_args.resize(args.size());
    for (int64_t i = 0; i < args.size(); i += 1) {
      host_args[i] = serialize_host_js_event_value(args[i], transient_handles, 0);
    }
    Dictionary host_payload;
    host_payload[JSB_OBF_GD_STR("callbackId", 0x31a2b307u)] = callback_id;
    host_payload[JSB_OBF_GD_STR("signalName", 0x31a2b308u)] = signal_name;
    host_payload["args"] = host_args;
    if (!emit_web_ts_lifecycle_event(JSB_OBF_GD_STR("godot.signal", 0x31a2b309u), host_payload)) {
      release_transient_host_js_event_handles(transient_handles);
    }
    return;
  }

  Dictionary payload;
  payload[JSB_OBF_GD_STR("callbackId", 0x31a2b307u)] = callback_id;
  payload[JSB_OBF_GD_STR("signalName", 0x31a2b308u)] = signal_name;
  payload["args"] = args.duplicate(true);

  Dictionary event;
  event["type"] = JSB_OBF_GD_STR("godot.signal", 0x31a2b309u);
  event["payload"] = payload;
  event["timestampUnixMs"] = int64_t(Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_msec() : 0);
  recent_events.push(event.duplicate(true));

  if (initialized && bundle_loaded) {
    call_runtime_function_at_safepoint(
        JSB_OBF_GD_STR("__godottsxNativeReceiveGodotEvent", 0x31a2b30au),
        event);
    collect_console_entries();
  }
}

void GodotTSXRuntime::_on_api_signal_0(const String &callback_id, const String &signal_name) {
  bool binary_attempted = false;
  if (is_host_js_dispatcher() && !should_record_host_js_signal_history()) {
#if defined(WEB_ENABLED) && defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (godottsx_web_colocated_has_signal_handlers() &&
        godottsx_web_colocated_try_dispatch_signal(this, callback_id, signal_name, nullptr, 0)) {
      return;
    }
#endif
    binary_attempted = true;
    if (try_emit_host_js_signal_binary(callback_id, signal_name, nullptr, 0) != 0) {
      return;
    }
  }
  record_api_signal_internal(callback_id, signal_name, Array(), binary_attempted);
}

void GodotTSXRuntime::_on_api_signal_1(const Variant &arg0, const String &callback_id, const String &signal_name) {
  bool binary_attempted = false;
  if (is_host_js_dispatcher() && !should_record_host_js_signal_history()) {
    const Variant *arg_ptrs[1] = { &arg0 };
#if defined(WEB_ENABLED) && defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (godottsx_web_colocated_has_signal_handlers() &&
        godottsx_web_colocated_try_dispatch_signal(this, callback_id, signal_name, arg_ptrs, 1)) {
      return;
    }
#endif
    binary_attempted = true;
    if (try_emit_host_js_signal_binary(callback_id, signal_name, arg_ptrs, 1) != 0) {
      return;
    }
  }
  Array args;
  args.push_back(arg0);
  record_api_signal_internal(callback_id, signal_name, args, binary_attempted);
}

void GodotTSXRuntime::_on_api_signal_2(const Variant &arg0, const Variant &arg1, const String &callback_id, const String &signal_name) {
  bool binary_attempted = false;
  if (is_host_js_dispatcher() && !should_record_host_js_signal_history()) {
    const Variant *arg_ptrs[2] = { &arg0, &arg1 };
#if defined(WEB_ENABLED) && defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (godottsx_web_colocated_has_signal_handlers() &&
        godottsx_web_colocated_try_dispatch_signal(this, callback_id, signal_name, arg_ptrs, 2)) {
      return;
    }
#endif
    binary_attempted = true;
    if (try_emit_host_js_signal_binary(callback_id, signal_name, arg_ptrs, 2) != 0) {
      return;
    }
  }
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  record_api_signal_internal(callback_id, signal_name, args, binary_attempted);
}

void GodotTSXRuntime::_on_api_signal_3(const Variant &arg0, const Variant &arg1, const Variant &arg2, const String &callback_id, const String &signal_name) {
  bool binary_attempted = false;
  if (is_host_js_dispatcher() && !should_record_host_js_signal_history()) {
    const Variant *arg_ptrs[3] = { &arg0, &arg1, &arg2 };
#if defined(WEB_ENABLED) && defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (godottsx_web_colocated_has_signal_handlers() &&
        godottsx_web_colocated_try_dispatch_signal(this, callback_id, signal_name, arg_ptrs, 3)) {
      return;
    }
#endif
    binary_attempted = true;
    if (try_emit_host_js_signal_binary(callback_id, signal_name, arg_ptrs, 3) != 0) {
      return;
    }
  }
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  args.push_back(arg2);
  record_api_signal_internal(callback_id, signal_name, args, binary_attempted);
}

void GodotTSXRuntime::_on_api_signal_4(const Variant &arg0, const Variant &arg1, const Variant &arg2, const Variant &arg3, const String &callback_id, const String &signal_name) {
  bool binary_attempted = false;
  if (is_host_js_dispatcher() && !should_record_host_js_signal_history()) {
    const Variant *arg_ptrs[4] = { &arg0, &arg1, &arg2, &arg3 };
#if defined(WEB_ENABLED) && defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    if (godottsx_web_colocated_has_signal_handlers() &&
        godottsx_web_colocated_try_dispatch_signal(this, callback_id, signal_name, arg_ptrs, 4)) {
      return;
    }
#endif
    binary_attempted = true;
    if (try_emit_host_js_signal_binary(callback_id, signal_name, arg_ptrs, 4) != 0) {
      return;
    }
  }
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  args.push_back(arg2);
  args.push_back(arg3);
  record_api_signal_internal(callback_id, signal_name, args, binary_attempted);
}

#if !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8)
void GodotTSXRuntime::_input(const Ref<InputEvent> &event) {
  InputEventMouseButton *mouse_button = Object::cast_to<InputEventMouseButton>(event.ptr());
  if (mouse_button != nullptr) {
    const int64_t button = int64_t(mouse_button->get_button_index());
    if (mouse_button->is_pressed()) {
      increment_input_edge(input_mouse_down_edges, button);
    } else {
      increment_input_edge(input_mouse_up_edges, button);
    }
    return;
  }

  InputEventScreenTouch *screen_touch = Object::cast_to<InputEventScreenTouch>(event.ptr());
  if (screen_touch != nullptr) {
    const int64_t touch_index = int64_t(screen_touch->get_index());
    if (screen_touch->is_pressed()) {
      input_touch_start_edges += 1;
      input_touches[touch_index] = true;
    } else {
      input_touches.erase(touch_index);
    }
  }
}
#endif

Dictionary GodotTSXRuntime::prepare_bundle_source_image(
    const Dictionary &manifest) {
  const auto fail = [](const String &error_code,
                       const String &message,
                       const String &source_path,
                       const Dictionary &backend_error = Dictionary()) {
    Dictionary result;
    result["ok"] = false;
    result["error"] = error_code;
    result["errorCode"] = error_code;
    result["message"] = message;
    result[JSB_OBF_GD_STR("sourcePath", 0x31a2b30bu)] = source_path;
    if (!backend_error.is_empty()) {
      result[JSB_OBF_GD_STR("backendError", 0x31a2b30cu)] = backend_error.duplicate(true);
    }
    return result;
  };

  const String k_manifest_path = JSB_OBF_GD_STR("manifestPath", 0x31a2b30du);
  const String manifest_path = String(manifest.get(k_manifest_path, ""));
  const String protected_archive_path = godottsx_resolve_protected_bundle_path(manifest_path);
#if GODOTTSX_SHIPPING
  const bool should_load_protected = true;
  if (manifest_path.is_empty()) {
    return fail("E_760", "E_760", protected_archive_path);
  }
#else
  JSB_SCOPED_OBF_STR(jse_ext_chk, ".jse", 0x18273645u);
  const bool should_load_protected =
      !manifest_path.is_empty() &&
      (manifest_path.ends_with(String::utf8(jse_ext_chk.c_str())) ||
          (!FileAccess::file_exists(manifest_path) && FileAccess::file_exists(protected_archive_path)));
#endif
  if (should_load_protected) {
    wipe_staged_protected_modules();
    const uint32_t expected_v8_tag =
        (active_runtime_backend == &v8_backend) ? v8_backend.get_cached_data_version_tag() : 0u;
    GodotTSXDecodedProtectedBundle decoded;
    if (!godottsx_load_protected_bundle(protected_archive_path, expected_v8_tag, decoded)) {
      decoded.wipe_modules();
      return fail(
          decoded.error_code.is_empty() ? String(GODOTTSX_SHIPPING ? "E_761" : "protected_bundle_load_failed") : decoded.error_code,
          decoded.error_message.is_empty() ? String(GODOTTSX_SHIPPING ? "E_761" : "Bundle decode failed.") : decoded.error_message,
          protected_archive_path);
    }
    const int64_t mod_count = static_cast<int64_t>(decoded.modules.size());
    staged_protected_modules = std::move(decoded.modules);

    // 严禁将明文 V8 字节码放入 Godot Dictionary / PackedByteArray（规避 CoW 引用计数残留）
    Dictionary image;
    image["schema"] = JSB_OBF_GD_STR("godottsx-bundle-source-image-v1", 0x31a2b30eu);
    image[k_manifest_path] = manifest_path;
    image["archivePath"] = protected_archive_path;
    image["parsedManifest"] = decoded.parsed_manifest;
    image["sourceMapCount"] = int64_t(0);
    image["mode"] = (mod_count == 0 && ((decoded.flags & (1u << 7u)) != 0u))
        ? JSB_OBF_GD_STR("metadata-only", 0x31a2b310u)
        : JSB_OBF_GD_STR("protected-v8-bytecode", 0x31a2b30fu);
    image["sourceCount"] = mod_count;
    Dictionary result;
    result["ok"] = true;
    result["image"] = image;
    return result;
  }

#if GODOTTSX_SHIPPING
  return fail("E_760", "E_760", protected_archive_path);
#else

  Dictionary parsed_manifest = manifest.duplicate(true);
  if (!manifest_path.is_empty()) {
    Ref<FileAccess> manifest_file =
        FileAccess::open(manifest_path, FileAccess::READ);
    if (!manifest_file.is_valid()) {
      return fail(
          "bundle_manifest_missing",
          "Bundle manifest cannot be opened.",
          manifest_path);
    }
    Dictionary parse_error;
    if (!parse_json_dictionary_without_logging(
            manifest_file->get_as_text(),
            parsed_manifest,
            parse_error)) {
      return fail(
          "bundle_manifest_invalid",
          "Bundle manifest must contain a valid JSON object.",
          manifest_path,
          parse_error);
    }
  }

  const String manifest_dir =
      manifest_path.is_empty() ? String() : manifest_path.get_base_dir();
  if (!manifest_dir.is_empty() && !parsed_manifest.has("bundleBaseUrl")) {
    ProjectSettings *ps = ProjectSettings::get_singleton();
    if (ps != nullptr) {
      String abs_dir = ps->globalize_path(manifest_dir).replace("\\", "/");
      if (!abs_dir.is_empty() && !abs_dir.begins_with("res://") && DirAccess::dir_exists_absolute(abs_dir)) {
        if (!abs_dir.ends_with("/")) {
          abs_dir += "/";
        }
        parsed_manifest["bundleBaseUrl"] = (abs_dir.begins_with("/") ? String("file://") : String("file:///")) + abs_dir;
      }
    }
  }
  if (parsed_manifest.has("sourceMaps") &&
      Variant(parsed_manifest["sourceMaps"]).get_type() == Variant::ARRAY) {
    Array normalized_source_maps;
    const Array source_maps = parsed_manifest["sourceMaps"];
    for (int64_t index = 0; index < source_maps.size(); index += 1) {
      const Variant entry = source_maps[index];
      if (entry.get_type() == Variant::DICTIONARY) {
        normalized_source_maps.push_back(
            Dictionary(entry).duplicate(true));
        continue;
      }
      const String map_path_value = String(entry);
      if (map_path_value.is_empty()) {
        continue;
      }
      const String map_path = manifest_dir.is_empty()
          ? map_path_value
          : manifest_dir.path_join(map_path_value);
      Ref<FileAccess> map_file = FileAccess::open(map_path, FileAccess::READ);
      if (!map_file.is_valid()) {
        Dictionary diagnostic;
        diagnostic["code"] = "source_map_missing";
        diagnostic["severity"] = "warning";
        diagnostic["phase"] = "bundle.prepare";
        diagnostic["message"] = "Source map file cannot be opened.";
        diagnostic[jsb_key_source_path()] = map_path;
        record_diagnostic(diagnostic);
        continue;
      }
      Dictionary source_map;
      Dictionary parse_error;
      if (!parse_json_dictionary_without_logging(
              map_file->get_as_text(),
              source_map,
              parse_error)) {
        Dictionary diagnostic;
        diagnostic["code"] = "source_map_invalid";
        diagnostic["severity"] = "warning";
        diagnostic["phase"] = "bundle.prepare";
        diagnostic["message"] =
            "Source map file must parse to a Dictionary.";
        diagnostic[jsb_key_source_path()] = map_path;
        record_diagnostic(diagnostic);
        continue;
      }
      if (!source_map.has("sourceMapPath")) {
        source_map["sourceMapPath"] = map_path;
      }
      normalized_source_maps.push_back(source_map);
    }
    parsed_manifest["sourceMaps"] = normalized_source_maps;
  }

  Dictionary image;
  image["schema"] = "godottsx-bundle-source-image-v1";
  image[jsb_key_manifest_path()] = manifest_path;
  image["parsedManifest"] = parsed_manifest.duplicate(true);
  image["sourceMapCount"] =
      parsed_manifest.has("sourceMaps") &&
              Variant(parsed_manifest["sourceMaps"]).get_type() ==
                  Variant::ARRAY
          ? int64_t(Array(parsed_manifest["sourceMaps"]).size())
          : int64_t(0);

  if (manifest_path.is_empty()) {
    image["mode"] = "metadata-only";
    image["sourceCount"] = int64_t(0);
    Dictionary result;
    result["ok"] = true;
    result["image"] = image;
    return result;
  }

  const String entry = String(parsed_manifest.get("entry", "entry.js"));
  if (entry.is_empty()) {
    return fail(
        "bundle_entry_invalid",
        "Bundle entry must be a non-empty module path.",
        manifest_path);
  }

  Dictionary module_sources;
  if (parsed_manifest.has("modules") &&
      Variant(parsed_manifest["modules"]).get_type() == Variant::ARRAY) {
    const Array modules = parsed_manifest["modules"];
    for (int64_t module_index = 0;
         module_index < modules.size();
         module_index += 1) {
      const String module_path = String(modules[module_index]);
      if (module_path.is_empty()) {
        continue;
      }
      const String resolved_module_path =
          manifest_dir.path_join(module_path);
      Ref<FileAccess> module_file =
          FileAccess::open(resolved_module_path, FileAccess::READ);
      if (!module_file.is_valid()) {
        Dictionary backend_error;
        backend_error["module"] = module_path;
        return fail(
            "bundle_module_missing",
            "Bundle module file cannot be opened.",
            resolved_module_path,
            backend_error);
      }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      // Canonical UTF-8 needs no UTF-32 round trip; special inputs keep the decoder.
      module_sources[module_path] = read_bundle_source_bytes(module_file);
#else
      module_sources[module_path] = module_file->get_as_text();
#endif
      if (module_path.ends_with(".js")) {
        module_sources[module_path.trim_suffix(".js")] =
            module_sources[module_path];
      }
    }
  }

  if (!module_sources.is_empty()) {
    image["mode"] = "modules";
    image["moduleSources"] = module_sources;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    image["moduleSourcesEncoding"] = "utf8";
#endif
    image["sourceCount"] = int64_t(module_sources.size());
  } else {
    const String entry_path = manifest_dir.path_join(entry);
    Ref<FileAccess> entry_file =
        FileAccess::open(entry_path, FileAccess::READ);
    if (!entry_file.is_valid()) {
      return fail(
          "bundle_entry_missing",
          "Bundle entry file cannot be opened.",
          entry_path);
    }
    image["mode"] = "entry";
    image["entryPath"] = entry_path;
    image["entrySource"] = entry_file->get_as_text();
    image["sourceCount"] = int64_t(1);
  }

  Dictionary result;
  result["ok"] = true;
  result["image"] = image;
  return result;
#endif
}

Dictionary GodotTSXRuntime::execute_bundle_source_image(
    const Dictionary &source_image,
    const Dictionary &selection_manifest,
    Dictionary &out_health_check) {
  const auto fail = [](const String &error_code,
                       const String &message,
                       const String &source_path,
                       const Dictionary &backend_error = Dictionary()) {
    Dictionary result;
    result["ok"] = false;
    result["error"] = error_code;
    result["errorCode"] = error_code;
    result["message"] = message;
    result[JSB_OBF_GD_STR("sourcePath", 0x31a2b30bu)] = source_path;
    if (!backend_error.is_empty()) {
      result[JSB_OBF_GD_STR("backendError", 0x31a2b30cu)] = backend_error.duplicate(true);
    }
    return result;
  };

  const String k_manifest_path = JSB_OBF_GD_STR("manifestPath", 0x31a2b30du);
  out_health_check.clear();
  if (String(source_image.get("schema", "")) !=
          JSB_OBF_GD_STR("godottsx-bundle-source-image-v1", 0x31a2b30eu) ||
      Variant(source_image.get("parsedManifest", Dictionary())).get_type() !=
          Variant::DICTIONARY) {
    return fail(
        GODOTTSX_SHIPPING ? "E_765" : "bundle_source_image_invalid",
        GODOTTSX_SHIPPING ? "E_765" : "Bundle source image is missing or invalid.",
        String(source_image.get(k_manifest_path, "")));
  }

  Dictionary parsed_manifest =
      Dictionary(source_image["parsedManifest"]).duplicate(true);
  const String manifest_path =
      String(source_image.get(k_manifest_path, ""));
  load_source_maps_from_manifest(parsed_manifest, "");

  const String mode = String(source_image.get("mode", ""));
  const String k_prot_mode = JSB_OBF_GD_STR("protected-v8-bytecode", 0x31a2b30fu);
#if !GODOTTSX_SHIPPING
  if (mode == "modules") {
    Dictionary module_sources =
        Dictionary(source_image.get("moduleSources", Dictionary()))
            .duplicate(!has_immutable_bundle_source_bytes(source_image));
    if (module_sources.is_empty()) {
      return fail(
          "bundle_source_image_invalid",
          "Bundle module source image is empty.",
          manifest_path);
    }
    Dictionary module_sources_result = set_runtime_module_sources_at_safepoint(
        "__godottsxNativeModuleSources",
        module_sources);
    if (!bool(Variant(module_sources_result.get("ok", false)))) {
      return fail(
          "bundle_module_sources_install_failed",
          "Bundle module sources could not be installed in the JavaScript runtime.",
          manifest_path,
          module_sources_result);
    }
    Dictionary manifest_global_result = set_runtime_global_json_at_safepoint(
        "__godottsxNativeBundleManifest",
        parsed_manifest);
    if (!bool(Variant(manifest_global_result.get("ok", false)))) {
      return fail(
          "bundle_manifest_global_install_failed",
          "Bundle manifest could not be installed in the JavaScript runtime.",
          manifest_path,
          manifest_global_result);
    }
    const String entry =
        String(parsed_manifest.get("entry", "entry.js"));
    godottsx_native_trace("load_bundle_manifest:install-commonjs-before");
    Dictionary install_result = evaluate_runtime_source_at_safepoint(
        "__godottsxNativeInstallCommonJsBundle(__godottsxNativeModuleSources, __godottsxNativeBundleManifest);",
        "godottsx-native-install-commonjs-bundle.js");
    if (!bool(Variant(install_result.get("ok", false)))) {
      return fail(
          "bundle_entry_execution_failed",
          "Bundle CommonJS entry execution failed.",
          entry,
          install_result);
    }
    godottsx_native_trace("load_bundle_manifest:install-commonjs-after");
    runtime_backend().configure_worker_pool_dev_bundle(module_sources, parsed_manifest, false);
    collect_console_entries();
  } else
#endif
  if (mode == k_prot_mode) {
    struct WipeProtectedStagedScope final {
      GodotTSXRuntime *rt;
      ~WipeProtectedStagedScope() {
        rt->wipe_staged_protected_modules();
        if (rt->active_runtime_backend == &rt->v8_backend) {
          rt->v8_backend.scrub_protected_bootstrap_globals();
        }
      }
    } wipe_scope{this};

    if (active_runtime_backend != &v8_backend) {
      return fail(
          GODOTTSX_SHIPPING ? "E_762" : "protected_bundle_requires_v8",
          GODOTTSX_SHIPPING ? "E_762" : "V8 backend required.",
          manifest_path);
    }
    const String resolved_protected_archive_path = String(
        source_image.get("archivePath", godottsx_resolve_protected_bundle_path(manifest_path)));
    if (staged_protected_modules.empty()) {
      GodotTSXDecodedProtectedBundle reloaded;
      if (!godottsx_load_protected_bundle(
              resolved_protected_archive_path,
              v8_backend.get_cached_data_version_tag(),
              reloaded)) {
        reloaded.wipe_modules();
        return fail(
            reloaded.error_code.is_empty() ? String(GODOTTSX_SHIPPING ? "E_761" : "protected_bundle_load_failed") : reloaded.error_code,
            reloaded.error_message.is_empty() ? String(GODOTTSX_SHIPPING ? "E_761" : "Bundle decode failed.") : reloaded.error_message,
            resolved_protected_archive_path);
      }
      staged_protected_modules = std::move(reloaded.modules);
    }
    if (staged_protected_modules.empty()) {
      return fail(
          GODOTTSX_SHIPPING ? "E_763" : "protected_bundle_empty_modules",
          GODOTTSX_SHIPPING ? "E_763" : "Bundle contains no modules.",
          manifest_path);
    }
    JSB_SCOPED_OBF_STR(fac_global_name, "__jsb_mf", 0x1e70b38au);
    Dictionary factories_result = v8_backend.install_bytecode_module_factories(
        String::utf8(fac_global_name.c_str()),
        staged_protected_modules);
    wipe_staged_protected_modules();

    if (!bool(Variant(factories_result.get("ok", false)))) {
      return fail(
          String(factories_result.get("errorCode", GODOTTSX_SHIPPING ? "E_764" : "v8_bytecode_install_failed")),
          String(factories_result.get("message", GODOTTSX_SHIPPING ? "E_764" : "Module factories failed to install.")),
          manifest_path,
          factories_result);
    }
    JSB_SCOPED_OBF_STR(man_global_name, "__godottsxNativeBundleManifest", 0x3a92d50cu);
    Dictionary manifest_global_result = set_runtime_global_json_at_safepoint(
        String::utf8(man_global_name.c_str()),
        parsed_manifest);
    if (!bool(Variant(manifest_global_result.get("ok", false)))) {
      return fail(
          "bundle_manifest_global_install_failed",
          "Bundle manifest could not be installed in the JavaScript runtime.",
          manifest_path,
          manifest_global_result);
    }
    const String entry = String(parsed_manifest.get("entry", "entry.js"));
    JSB_SCOPED_OBF_STR(
        install_call_src,
        "__godottsxNativeInstallCommonJsBundle({}, __godottsxNativeBundleManifest);",
        0x7c8192a3u);
    JSB_SCOPED_OBF_STR(install_call_file, "jb-boot.js", 0x8d92a3b4u);
    Dictionary install_result = evaluate_runtime_source_at_safepoint(
        String::utf8(install_call_src.c_str()),
        String::utf8(install_call_file.c_str()));
    v8_backend.scrub_protected_bootstrap_globals();
    if (!bool(Variant(install_result.get("ok", false)))) {
      return fail(
          "bundle_entry_execution_failed",
          "Protected bundle CommonJS entry execution failed.",
          entry,
          install_result);
    }
    v8_backend.configure_worker_pool_protected_bundle(resolved_protected_archive_path, parsed_manifest);
    collect_console_entries();
#if !GODOTTSX_SHIPPING
  } else if (mode == "entry") {
    const String entry_path =
        String(source_image.get("entryPath", ""));
    const String entry_source =
        String(source_image.get("entrySource", ""));
    if (entry_path.is_empty()) {
      return fail(
          "bundle_source_image_invalid",
          "Bundle entry source image has no path.",
          manifest_path);
    }
    godottsx_native_trace("load_bundle_manifest:evaluate-entry-before");
    Dictionary entry_result = evaluate_runtime_source_at_safepoint(
        entry_source,
        entry_path);
    if (!bool(Variant(entry_result.get("ok", false)))) {
      return fail(
          "bundle_entry_execution_failed",
          "Bundle entry execution failed.",
          entry_path,
          entry_result);
    }
    godottsx_native_trace("load_bundle_manifest:evaluate-entry-after");
    collect_console_entries();
#endif
  } else if (mode != "metadata-only") {
    return fail(
        GODOTTSX_SHIPPING ? "E_765" : "bundle_source_image_invalid",
        GODOTTSX_SHIPPING ? "E_765" : "Bundle source image mode is unsupported.",
        manifest_path);
  }

  const String health_check_function =
      String(parsed_manifest.get("healthCheckFunction", ""));
  if (!health_check_function.is_empty()) {
    out_health_check = call_runtime_function_at_safepoint(
        health_check_function,
        Dictionary());
    if (!bool(Variant(out_health_check.get("ok", false)))) {
      return fail(
          "bundle_health_check_failed",
          "Bundle health check did not return { ok: true }.",
          health_check_function,
          out_health_check);
    }
  }

  loaded_bundle_manifest = parsed_manifest.duplicate(true);
  const Array incoming_manifest_keys = selection_manifest.keys();
  for (int64_t key_index = 0;
       key_index < incoming_manifest_keys.size();
       key_index += 1) {
    const Variant key = incoming_manifest_keys[key_index];
    if (!loaded_bundle_manifest.has(key)) {
      loaded_bundle_manifest[key] = selection_manifest[key];
    }
  }
  const char *runtime_selection_keys[] = {
      "requestedEngine",
      "runtimePlatform",
      "dispatcherBackend",
      "commercialSelectable",
      "dependencyStatus",
      "targetEvidenceRequired",
      "targetEvidenceClosed",
      "targetEvidenceGate",
      "targetEvidenceStatus",
      "typedHostMode",
      "runtimeBackend",
  };
  for (const char *selection_key : runtime_selection_keys) {
    const String key(selection_key);
    if (selection_manifest.has(key)) {
      loaded_bundle_manifest[key] = selection_manifest[key];
    }
  }
  loaded_bundle_manifest[jsb_key_manifest_path()] = manifest_path;
  loaded_bundle_manifest_path = manifest_path;
  if (parsed_manifest.has("name")) {
    bundle_name = String(parsed_manifest["name"]);
  }

  Dictionary result;
  result["ok"] = true;
  return result;
}

Dictionary GodotTSXRuntime::load_bundle_manifest(const Dictionary &manifest) {
  if (reject_v8_session_mutation("load_bundle_manifest")) {
    return make_dispatch_error("runtime_session_busy", "V8 execution must return before replacing a bundle.", Dictionary());
  }
  if (reload_in_progress) {
    return make_dispatch_error(
        "runtime_reload_reentrant",
        "A Runtime reload transaction is already in progress.",
        Dictionary());
  }
  if (!committed_bundle_source_image.is_empty()) {
    return reload_bundle_transaction(manifest, "runtime.backend.replace");
  }

  Dictionary source_image;
  Dictionary result = load_bundle_manifest_internal(
      manifest,
      Dictionary(),
      source_image);
  if (bool(Variant(result.get("ok", false)))) {
    committed_bundle_source_image = duplicate_bundle_source_image(source_image);
    reload_transaction_state = "ready";
  }
  return result;
}

Dictionary GodotTSXRuntime::load_bundle_manifest_internal(
    const Dictionary &manifest,
    const Dictionary &source_image,
    Dictionary &out_source_image) {
  godottsx_native_trace("load_bundle_manifest:begin");
  out_source_image.clear();
  if (bundle_loaded) {
    teardown_backend_session();
  }
  bundle_loaded = false;
  loaded_bundle_manifest = manifest.duplicate(true);
  loaded_bundle_manifest_path = String(loaded_bundle_manifest.get(jsb_key_manifest_path(), ""));
  requested_runtime_engine = normalize_requested_runtime_engine(manifest);
  native_runtime_platform = normalize_native_runtime_platform(manifest);
  String selected_dispatcher = String(manifest.get("dispatcherBackend", default_dispatcher_backend()));
  if (selected_dispatcher != "native-typed-binding" && selected_dispatcher != "native-cpp" && selected_dispatcher != "web-wasm-typed-abi") {
    selected_dispatcher = default_dispatcher_backend();
  }
  set_dispatcher_backend(selected_dispatcher);
  register_builtin_typed_objects();
#if !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8)
  set_process_input(true);
#endif
  if (is_host_js_dispatcher()) {
#if GODOTTSX_RUNTIME_VARIANT_V8
    backend_selection_error = "host_js_dispatcher_not_compiled_in_windows_v8";
    initialized = false;
    bundle_loaded = false;
    record_diagnostic(make_backend_selection_diagnostic());
    Dictionary result;
    result["ok"] = false;
    result["errorCode"] = backend_selection_error;
    result["dispatcherBackend"] = dispatcher_backend;
    result["runtimeKind"] = "minigame-host";
    return result;
#else
    switch_backend_session(&quickjs, true);
    requested_runtime_engine = String(manifest.get("requestedEngine", "minigame-host-jsvm"));
    native_runtime_platform = String(manifest.get("runtimePlatform", native_runtime_platform));
    backend_selection_error = "";
    if (web_typed_abi_runtime_id == 0) {
      initialized = install_web_typed_abi_v2_session();
    }
    bundle_loaded = initialized;
    if (!initialized) {
      Dictionary result;
      result["ok"] = false;
      result["errorCode"] = backend_selection_error.is_empty()
          ? String("JSB_TYPED_ABI_SESSION_REGISTER_FAILED")
          : backend_selection_error;
      result["dispatcherBackend"] = dispatcher_backend;
      result["runtimeKind"] = "minigame-host";
      return result;
    }
    if (manifest.has("name")) {
      bundle_name = String(manifest["name"]);
    }
    Dictionary result;
    result["ok"] = true;
    result[jsb_key_manifest_path()] = String(manifest.get(jsb_key_manifest_path(), ""));
    result["backend"] = select_runtime_backend();
    result["dispatcherBackend"] = dispatcher_backend;
    result["runtimeKind"] = "minigame-host";
    godottsx_native_trace("load_bundle_manifest:host-js-dispatcher");
    return result;
#endif
  }
  NativeJsRuntimeBackend *selected_backend =
      select_runtime_backend_instance(requested_runtime_engine);
  switch_backend_session(selected_backend, false);
  if (backend_selection_error.is_empty()) {
    enforce_engine_typed_host_mode(manifest);
  }
  if (!backend_selection_error.is_empty()) {
    initialized = false;
    bundle_loaded = false;
    record_diagnostic(make_backend_selection_diagnostic());

    Dictionary result;
    result["ok"] = false;
    result["errorCode"] = backend_selection_error;
    result["requestedEngine"] = requested_runtime_engine;
    result["runtimePlatform"] = native_runtime_platform;
    result["selectionPolicy"] = "no-fallback";
    result["fallbackAllowed"] = false;
    result["fallbackApplied"] = false;
    result["backend"] = select_runtime_backend();
    godottsx_native_trace("load_bundle_manifest:backend-selection-error");
    return result;
  }
  const auto fail_bundle_load = [&](const String &error_code,
                                    const String &message,
                                    const String &source_path,
                                    const Dictionary &backend_error) {
    Dictionary diagnostic;
    diagnostic["code"] = error_code;
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "bundle.load";
    diagnostic["message"] = message;
    diagnostic[jsb_key_source_path()] = source_path;
    if (!backend_error.is_empty()) {
      diagnostic[jsb_key_backend_error()] = backend_error.duplicate(true);
    }
    record_diagnostic(diagnostic);

    Dictionary result;
    result["ok"] = false;
    result["error"] = error_code;
    result["errorCode"] = error_code;
    result["message"] = message;
    result[jsb_key_source_path()] = source_path;
    result["backend"] = select_runtime_backend();
    if (!backend_error.is_empty()) {
      result[jsb_key_backend_error()] = backend_error.duplicate(true);
      result[jsb_key_backend_error_code()] = String(
          backend_error.get("errorCode", backend_error.get("error", "")));
    }

    teardown_backend_session();
    loaded_bundle_manifest.clear();
    bundle_name = "";
    bundle_loaded = false;
    initialized = false;
    return result;
  };
  godottsx_native_trace("load_bundle_manifest:backend-initialize-before");
  initialized = runtime_backend().initialize();
  godottsx_native_trace("load_bundle_manifest:backend-initialize-after");
  install_typed_bindings_if_initialized();
  if (!initialized || !backend_selection_error.is_empty()) {
    const Dictionary backend_error = runtime_backend().get_last_error();
    return fail_bundle_load(
        backend_selection_error.is_empty()
            ? String("bundle_runtime_initialize_failed")
            : backend_selection_error,
        "Bundle runtime or typed bindings could not be initialized.",
        String(manifest.get(jsb_key_manifest_path(), "")),
        backend_error);
  }
  if (initialized && bool(Variant(manifest.get("enableQuickJsVmDebugHook", false)))) {
    runtime_backend().enable_debug_hook();
  }
  if (initialized) {
    maybe_auto_start_cdp_inspector();
  }
  runtime_backend().clear_source_maps();
  if (manifest.has("name")) {
    bundle_name = String(manifest["name"]);
  }
#if GODOTTSX_SHIPPING && GODOTTSX_RUNTIME_VARIANT_V8
  const Dictionary shipping_boot_res = v8_backend.install_shipping_runtime_bootstraps();
  if (!bool(Variant(shipping_boot_res.get("ok", false)))) {
    return fail_bundle_load("E_781", "E_781", "", shipping_boot_res);
  }
#else
  const String bootstrap =
      "globalThis.__godottsxNativeRuntimeReady = true;"
      "globalThis.__godottsxNativeBundleManifest = globalThis.__godottsxNativeBundleManifest || {};"
      "globalThis.__godottsxNativeInstances = globalThis.__godottsxNativeInstances || {};"
      "globalThis.__godottsxNativeRegisterInstance = function(payload) {"
      "  payload = payload || {};"
      "  const host = globalThis.__godottsxNativeBehaviourHost;"
      "  if (host) {"
      "    if (typeof host.registerTypedInstance !== 'function') return { ok:false, errorCode:'ts_behaviour_host_registration_contract_missing', handle: String(payload.handle || ''), className: String(payload.className || '') };"
      "    const normalize = function(value) {"
      "      if (!value || typeof value !== 'object') return { ok:false, errorCode:'ts_instance_register_result_invalid', handle: String(payload.handle || ''), className: String(payload.className || '') };"
      "      if (value.status !== 'registered') return Object.assign({ ok:false, errorCode: value.status === 'missing_factory' ? 'ts_behaviour_factory_missing' : 'ts_instance_register_failed' }, value);"
      "      return Object.assign({ ok:true, registrationMode:'behaviour-host' }, value);"
      "    };"
      "    const operation = host.registerTypedInstance(String(payload.handle || ''), payload);"
      "    return operation && typeof operation.then === 'function'"
      "      ? globalThis.__godottsxNativeAwaitSync(operation.then(normalize))"
      "      : normalize(operation);"
      "  }"
      "  const className = payload && payload.className;"
      "  const Ctor = globalThis[className];"
      "  if (typeof Ctor !== 'function') return { ok:false, errorCode:'ts_class_constructor_missing', className: className || '' };"
      "  globalThis.__godottsxNativeInstances[payload.handle] = new Ctor();"
      "  return { ok:true, className };"
      "};"
      "globalThis.__godottsxNativeUnregisterInstance = function(payload) {"
      "  const handle = String(payload && payload.handle || '');"
      "  if (!handle) return { ok:false, errorCode:'ts_instance_handle_missing' };"
      "  const host = globalThis.__godottsxNativeBehaviourHost;"
      "  if (host) {"
      "    if (typeof host.unregisterTypedInstance !== 'function') return { ok:false, errorCode:'ts_behaviour_host_unregistration_contract_missing', handle:handle };"
      "    const normalize = function(value) {"
      "      if (!value || typeof value !== 'object') return { ok:false, errorCode:'ts_instance_unregister_result_invalid', handle:handle };"
      "      if (value.status !== 'destroyed' && value.status !== 'missing_instance') return Object.assign({ ok:false, errorCode:'ts_instance_unregister_failed' }, value);"
      "      return Object.assign({ ok:true, registrationMode:'behaviour-host', existed:value.status === 'destroyed' }, value);"
      "    };"
      "    const unregister = typeof host.unregisterNativeTypedInstance === 'function' ? host.unregisterNativeTypedInstance : host.unregisterTypedInstance;"
      "    const operation = unregister.call(host, handle);"
      "    return operation && typeof operation.then === 'function'"
      "      ? globalThis.__godottsxNativeAwaitSync(operation.then(normalize))"
      "      : normalize(operation);"
      "  }"
      "  const instances = globalThis.__godottsxNativeInstances || {};"
      "  const existed = Object.prototype.hasOwnProperty.call(instances, handle);"
      "  if (!existed) return { ok:true, handle:handle, existed:false };"
      "  const instance = instances[handle];"
      "  const finalize = function() { delete instances[handle]; return { ok:true, handle:handle, existed:true }; };"
      "  const cleanup = instance && typeof instance.dispose === 'function' ? instance.dispose : null;"
      "  if (!cleanup) return finalize();"
      "  try {"
      "    const operation = cleanup.call(instance);"
      "    if (operation && typeof operation.then === 'function') {"
      "      return globalThis.__godottsxNativeAwaitSync(operation.then(finalize, function(error) { delete instances[handle]; throw error; }));"
      "    }"
      "    return finalize();"
      "  } catch (error) { delete instances[handle]; throw error; }"
      "};"
      "globalThis.__godottsxNativeUnregisterInstanceByHandle = function(handle) {"
      "  const unregister = globalThis.__godottsxNativeUnregisterInstance;"
      "  if (typeof unregister !== 'function') return { ok:false, errorCode:'ts_behaviour_host_unregistration_contract_missing', handle:String(handle || '') };"
      "  return unregister({ handle: String(handle || '') });"
      "};"
      "globalThis.__godottsxNativeRestoreBehaviourState = function(payload) {"
      "  const host = globalThis.__godottsxNativeBehaviourHost;"
      "  if (host && typeof host.restoreTypedInstancesAfterReload === 'function') return host.restoreTypedInstancesAfterReload(payload.handles);"
      "  return { ok:true, skipped:true };"
      "};"
#if !GODOTTSX_SHIPPING
      "globalThis.__godottsxNativeDebugState = globalThis.__godottsxNativeDebugState || { breakpoints: [] };"
      "globalThis.__godottsxNativeDebugInspect = function(payload) {"
      "  const instances = globalThis.__godottsxNativeInstances || {};"
      "  const handle = payload && payload.handle;"
      "  const host = globalThis.__godottsxNativeBehaviourHost;"
      "  const instance = instances[handle] || (host && typeof host.getInstance === 'function' ? host.getInstance(String(handle || '')) : null);"
      "  if (!instance) return { ok:false, errorCode:'ts_instance_missing', handle: handle || '' };"
      "  const variables = {};"
      "  const variableTree = [];"
      "  Object.keys(instance).forEach(function(key) {"
      "    const value = instance[key];"
      "    if (typeof value === 'function') return;"
      "    let inspected = value;"
      "    try { JSON.stringify(value); } catch (_) { inspected = String(value); }"
      "    variables[key] = inspected;"
      "    variableTree.push({ name:key, kind:Array.isArray(inspected) ? 'array' : typeof inspected, value:inspected });"
      "  });"
      "  const locals = {"
      "    handle: handle || '',"
      "    className: payload.className || '',"
      "    sourcePath: payload.sourcePath || '',"
      "    eventType: payload.eventType || payload.type || ''"
      "  };"
      "  return { ok:true, handle, className: payload.className || '', variables, locals, members:variables, variableTree };"
      "};"
      "globalThis.__godottsxNativeDebugEvaluate = function(payload) {"
      "  const expression = String(payload && payload.expression || '').trim();"
      "  if (!expression) return { ok:false, errorCode:'debug_expression_empty', readOnly:true, sideEffectsAllowed:false };"
      "  if (expression.length > 512) return { ok:false, errorCode:'debug_expression_too_long', readOnly:true, sideEffectsAllowed:false };"
      "  const sideEffectPattern = /(^|[^=!<>])=(?!=)|\\+\\+|--|\\bdelete\\b|\\bnew\\b|\\bfunction\\b|=>|\\bawait\\b|\\bimport\\b|\\bwhile\\b|\\bfor\\b|\\bthrow\\b|\\btry\\b|\\bcatch\\b/;"
      "  const callPattern = /(^|[^A-Za-z0-9_$])(?!Number\\s*\\(|String\\s*\\(|Boolean\\s*\\(|Math\\.[A-Za-z_$][\\w$]*\\s*\\()[A-Za-z_$][\\w$\\.]*\\s*\\(/;"
      "  if (sideEffectPattern.test(expression) || callPattern.test(expression)) {"
      "    return { ok:false, errorCode:'debug_expression_side_effect_rejected', expression, readOnly:true, sideEffectsAllowed:false };"
      "  }"
      "  const inspect = globalThis.__godottsxNativeDebugInspect(payload);"
      "  if (!inspect || inspect.ok === false) return inspect || { ok:false, errorCode:'debug_expression_inspect_failed', readOnly:true, sideEffectsAllowed:false };"
      "  const variables = Object.assign({}, inspect.variables || {});"
      "  const locals = Object.assign({}, inspect.locals || {});"
      "  const instances = globalThis.__godottsxNativeInstances || {};"
      "  const host = globalThis.__godottsxNativeBehaviourHost;"
      "  const handle = payload && payload.handle;"
      "  const instance = instances[handle] || (host && typeof host.getInstance === 'function' ? host.getInstance(String(handle || '')) : null);"
      "  try {"
      "    const evaluator = Function('variables', 'locals', 'instance', 'with (locals) { with (variables) { return (' + expression + '); } }');"
      "    const value = evaluator.call(instance, variables, locals, instance);"
      "    let inspected = value;"
      "    try { JSON.stringify(value); } catch (_) { inspected = String(value); }"
      "    return { ok:true, expression, value: inspected === undefined ? null : inspected, kind: Array.isArray(inspected) ? 'array' : typeof inspected, readOnly:true, sideEffectsAllowed:false, variableCompleteness: inspect.variableCompleteness || 'ts-instance-snapshot' };"
      "  } catch (error) {"
      "    return { ok:false, errorCode:'debug_expression_evaluation_failed', expression, message: String(error && error.message || error), readOnly:true, sideEffectsAllowed:false };"
      "  }"
      "};"
      "globalThis.__godottsxNativeDebugProbe = function(probe) {"
      "  const state = globalThis.__godottsxNativeDebugState || {};"
      "  const event = globalThis.__godottsxNativeActiveEvent || {};"
      "  const payload = event.payload || {};"
      "  const breakpoints = Array.isArray(state.breakpoints) ? state.breakpoints : [];"
      "  for (let index = 0; index < breakpoints.length; index += 1) {"
      "    const breakpoint = breakpoints[index] || {};"
      "    if (breakpoint.enabled === false || breakpoint.probeRequired !== true) continue;"
      "    if (String(breakpoint.sourcePath || breakpoint.path || '') !== String(probe.sourcePath || payload.sourcePath || '')) continue;"
      "    if (Number(breakpoint.line || 0) > 0 && Number(breakpoint.line || 0) !== Number(probe.line || 0)) continue;"
      "    if (String(breakpoint.eventType || '') && String(breakpoint.eventType || '') !== String(event.type || '')) continue;"
      "    const hit = Object.assign({}, breakpoint, {"
      "      code: 'debugger_source_line_probe_pause',"
      "      eventType: String(event.type || ''),"
      "      sourcePath: String(probe.sourcePath || payload.sourcePath || ''),"
      "      sourceMapIdentity: String(probe.sourceMapIdentity || probe.sourcePath || payload.sourcePath || ''),"
      "      line: Number(probe.line || breakpoint.line || 0),"
      "      column: Number(probe.column || breakpoint.column || 0),"
      "      handle: String(payload.handle || ''),"
      "      functionName: String(probe.functionName || ''),"
      "      sourceLineBreakpoint: true,"
      "      instrumentation: 'source-line-probe',"
      "      pauseOnHit: breakpoint.pauseOnHit !== false,"
      "      timestampUnixMs: Date.now ? Date.now() : 0"
      "    });"
      "    const error = new Error('GodotTSX debugger source line probe pause.');"
      "    error.__godottsxDebuggerPause = true;"
      "    error.debugHit = hit;"
      "    throw error;"
      "  }"
      "  return { ok:true, skipped:true };"
      "};"
#endif
      "globalThis.__godottsxNativeDispatch = function(event) {"
      "  const instances = globalThis.__godottsxNativeInstances || {};"
      "  const payload = event && event.payload || {};"
      "  const handle = payload.handle;"
      "  const instance = instances[handle];"
      "  if (!instance) return { ok:false, errorCode:'ts_instance_missing', handle: handle || '' };"
      "  const type = event && event.type || '';"
      "  const method = type === 'godot.behaviour.start' ? 'start' :"
      "    type === 'godot.behaviour.update' ? 'update' :"
      "    type === 'godot.behaviour.physics_update' ? 'physicsUpdate' :"
      "    type === 'godot.behaviour.input' ? 'input' :"
      "    type === 'godot.behaviour.debug_probe' ? 'throwDiagnosticsProbe' :"
      "    type === 'godot.behaviour.dispose' ? 'dispose' : '';"
      "  if (!method || typeof instance[method] !== 'function') return { ok:true, skipped:true, method };"
      "  globalThis.__godottsxNativeActiveEvent = event;"
      "  try {"
      "    const value = instance[method](payload);"
      "    return { ok:true, method, value: value === undefined ? null : value };"
      "  } catch (error) {"
      "    if (error && error.__godottsxDebuggerPause) {"
      "      return { ok:true, paused:true, errorCode:'debugger_source_line_probe_pause', method, debugHit:error.debugHit || {} };"
      "    }"
      "    throw error;"
      "  } finally {"
      "    globalThis.__godottsxNativeActiveEvent = null;"
      "  }"
      "};"
      "globalThis.__godottsxNativeDispatchTypedLifecycle = function(payload) {"
      "  const instances = globalThis.__godottsxNativeInstances || {};"
      "  const handle = payload && payload.handle;"
      "  const instance = instances[handle];"
      "  if (!instance) return { ok:false, errorCode:'ts_instance_missing', handle: handle || '' };"
      "  const methodId = Number(payload && payload.methodId || 0);"
      "  const args = Array.isArray(payload && payload.args) ? payload.args : [];"
      "  const method = methodId === 1 ? '_ready' :"
      "    methodId === 2 ? '_process' :"
      "    methodId === 3 ? '_physics_process' :"
      "    methodId === 4 ? '_input' :"
      "    methodId === 5 ? '_exit_tree' : methodId === 7 ? '_notification' : '';"
      "  const legacyMethod = methodId === 1 ? 'start' :"
      "    methodId === 2 ? 'update' :"
      "    methodId === 3 ? 'physicsUpdate' :"
      "    methodId === 4 ? 'input' :"
      "    methodId === 5 ? 'exitTree' : '';"
      "  const selected = method && typeof instance[method] === 'function' ? method : legacyMethod;"
      "  const legacyContext = Object.assign({}, payload || {});"
      "  if (legacyMethod === 'update' || legacyMethod === 'physicsUpdate') legacyContext.delta = Number(args[0] === undefined ? (legacyContext.delta || 0) : args[0]);"
      "  if (legacyMethod === 'input') legacyContext.input = args[0] === undefined ? (legacyContext.input || null) : args[0];"
      "  const legacyArgs = legacyMethod === 'start' || legacyMethod === 'update' || legacyMethod === 'physicsUpdate' || legacyMethod === 'input' ? [legacyContext] : [];"
      "  if (!selected || typeof instance[selected] !== 'function') return { ok:true, skipped:true, methodId: methodId };"
      "  globalThis.__godottsxNativeActiveEvent = { type: payload && payload.eventType || '', payload: payload || {} };"
      "  try {"
      "    const value = instance[selected].apply(instance, selected === method ? args : legacyArgs);"
      "    return { ok:true, method:selected, value: value === undefined ? null : value };"
      "  } catch (error) {"
      "    if (error && error.__godottsxDebuggerPause) {"
      "      return { ok:true, paused:true, errorCode:'debugger_source_line_probe_pause', method:selected, debugHit:error.debugHit || {} };"
      "    }"
      "    throw error;"
      "  } finally {"
      "    globalThis.__godottsxNativeActiveEvent = null;"
      "  }"
      "};";
  godottsx_native_trace("load_bundle_manifest:evaluate-bootstrap-before");
  const Dictionary bootstrap_result = evaluate_runtime_source_at_safepoint(
      bootstrap,
      "godottsx-native-bootstrap.js");
  if (!bool(Variant(bootstrap_result.get("ok", false)))) {
    return fail_bundle_load(
        "bundle_bootstrap_execution_failed",
        "Bundle runtime bootstrap execution failed.",
        "godottsx-native-bootstrap.js",
        bootstrap_result);
  }
  godottsx_native_trace("load_bundle_manifest:evaluate-bootstrap-after");
  const String native_host_bootstrap =
      "globalThis.__godottsxNativeRecordedEvents = globalThis.__godottsxNativeRecordedEvents || [];"
      "globalThis.__godottsxNativeReceiveGodotEvent = globalThis.__godottsxNativeReceiveGodotEvent || function(event) {"
      "  const rec = globalThis.__godottsxNativeRecordedEvents;"
      "  rec.push(event);"
      "  if (rec.length > 256) rec.splice(0, rec.length - 200);"
      "  const host = globalThis.__godottsxNativeBehaviourHost;"
      "  if (host && typeof host.receiveEvent === 'function') return host.receiveEvent(event);"
      "  if (host && host.apiClient && typeof host.apiClient.handleSignalEvent === 'function' && event && event.type === 'godot.signal') {"
      "    return host.apiClient.handleSignalEvent(event.payload || {});"
      "  }"
      "  return { ok:true, stored:true };"
      "};"
      "globalThis.__godottsxNativeTimers = globalThis.__godottsxNativeTimers || { nextId: 1, callbacks: {} };"
      "(function(){"
      "  const root = globalThis;"
      "  const origDate = root.Date;"
      "  const origDateNow = origDate && origDate.now;"
      "  const origConsole = root.console;"
      "  const origConsoleLog = origConsole && origConsole.log;"
      "  const fastLog2 = root.__godottsxFastLog2WithTs;"
      "  const hasFastLog2 = typeof fastLog2 === 'function';"
      "  let fastLog2Direct = typeof root.__godottsxFastLog2Direct === 'function' ? root.__godottsxFastLog2Direct : null;"
      "  let checkedFastLog2Direct = fastLog2Direct !== null;"
      "  const initRecArr = root.__godottsxNativeRecordedEvents;"
      "  const hasOwn = Object.hasOwn;"
      "  const dueIds = [];"
      "  const arrProto = Array.prototype;"
      "  const origArrPush = arrProto.push;"
      "  function fastNow() {"
      "    if (typeof Date === 'function' && Date === origDate && origDate.now === origDateNow) return origDateNow();"
      "    const d = typeof Date === 'function' || typeof Date === 'object' ? Date : root.Date;"
      "    return d && d.now ? d.now() : 0;"
      "  }"
      "  root.__godottsxNativeBehaviourContext = root.__godottsxNativeBehaviourContext || {"
      "    now: fastNow,"
      "    setTimeout: function(callback, ms) {"
      "      const rtTimers = typeof __godottsxNativeTimers === 'object' ? __godottsxNativeTimers : root.__godottsxNativeTimers;"
      "      const timers = rtTimers !== null && typeof rtTimers === 'object' ? rtTimers : { nextId: 1, callbacks: {} };"
      "      const id = timers.nextId++;"
      "      const isOrigDate = typeof Date === 'function' && Date === origDate && origDate.now === origDateNow;"
      "      const now = isOrigDate ? origDateNow() : ((root.Date && root.Date.now) ? root.Date.now() : 0);"
      "      const dueAt = now + Number(ms || 0);"
      "      timers.callbacks[id] = { callback: callback, dueAt: dueAt };"
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      "      if (typeof __godottsxNativeWakeSessionTimers === 'function') {"
      "        __godottsxNativeWakeSessionTimers(isOrigDate && Number.isFinite(dueAt) ? dueAt : 0);"
      "      }"
#endif
      "      return id;"
      "    },"
      "    clearTimeout: function(id) {"
      "      const rtTimers = typeof __godottsxNativeTimers === 'object' ? __godottsxNativeTimers : root.__godottsxNativeTimers;"
      "      if (rtTimers !== null && typeof rtTimers === 'object') delete rtTimers.callbacks[id];"
      "    },"
      "    recordEvent: function(type, detail) {"
      "      const isOrigDate = typeof Date === 'function' && Date === origDate && origDate.now === origDateNow;"
      "      const now = isOrigDate ? origDateNow() : ((root.Date && root.Date.now) ? root.Date.now() : 0);"
      "      const evType = typeof type === 'string' ? type : String(type || '');"
      "      const event = { type: evType, detail: detail === undefined ? null : detail, timestamp: now };"
      "      if (typeof __godottsxNativeRecordedEvents === 'object' && __godottsxNativeRecordedEvents === initRecArr && initRecArr.push === origArrPush && arrProto.push === origArrPush) {"
      "        let len = initRecArr.length;"
      "        initRecArr[len++] = event;"
      "        if (len > 512) { initRecArr.copyWithin(0, 256); initRecArr.length = len - 256; }"
      "      } else {"
      "        const rec = root.__godottsxNativeRecordedEvents;"
      "        rec.push(event);"
      "        if (rec.length > 512) { rec.copyWithin(0, 256); rec.length -= 256; }"
      "      }"
      "      const arg1 = detail === undefined ? '' : detail;"
      "      if (hasFastLog2 && typeof console === 'object' && console === origConsole && origConsole.log === origConsoleLog) {"
      "        if (!checkedFastLog2Direct) {"
      "          checkedFastLog2Direct = true;"
      "          const fd = root.__godottsxFastLog2Direct;"
      "          if (typeof fd === 'function') fastLog2Direct = fd;"
      "        }"
      "        if (fastLog2Direct !== null && fastLog2Direct(evType, arg1, now, undefined)) return;"
      "        fastLog2(evType, arg1, now);"
      "      } else {"
      "        const c = root.console;"
      "        if (c) {"
      "          const fn = c.log;"
      "          if (typeof fn === 'function') fn.call(c, type, arg1);"
      "        }"
      "      }"
      "    }"
      "  };"
      "  Object.defineProperty(root.__godottsxNativeBehaviourContext, '__jsbWarm', {"
      "    value: function(resetRing) {"
      "      const ctx = root.__godottsxNativeBehaviourContext;"
      "      if (!ctx || !hasFastLog2 || typeof console !== 'object' || console !== origConsole || origConsole.log !== origConsoleLog) return;"
      "      const fd = root.__godottsxFastLog2Direct;"
      "      if (typeof fd !== 'function') return;"
      "      fastLog2Direct = fd;"
      "      checkedFastLog2Direct = true;"
      "      const ce = root.__godottsxConsoleEntries;"
      "      if (!Array.isArray(ce) || ce.length !== 0) return;"
      "      const baseLen = initRecArr.length;"
      "      const warmBall = { name: 'b', className: 'R', typedClassId: 1 };"
      "      const warmObj = { ball: warmBall };"
      "      const warmNullObj = { ball: null };"
      "      for (let i = 0; i < 520; i += 1) {"
      "        fastNow();"
      "        ctx.recordEvent('__w', (i & 1) === 0 ? warmObj : warmNullObj);"
      "        initRecArr.length = baseLen;"
      "        if (ce.length !== 0) { ce.length = 0; break; }"
      "        ctx.recordEvent('__w', 's');"
      "        initRecArr.length = baseLen;"
      "        if (ce.length !== 0) { ce.length = 0; break; }"
      "        resetRing();"
      "      }"
      "    }"
      "  });"
      "  globalThis.__godottsxNativePumpTimers = function() {"
      "    const timers = typeof __godottsxNativeTimers === 'object' ? __godottsxNativeTimers : globalThis.__godottsxNativeTimers;"
      "    const callbacks = timers && timers.callbacks || {};"
      "    const isOrigDate = typeof Date === 'function' && Date === origDate && origDate.now === origDateNow;"
      "    const now = isOrigDate ? origDateNow() : (Date.now ? Date.now() : 0);"
      "    let dueCount = 0;"
      "    for (const id in callbacks) {"
      "      if (!hasOwn(callbacks, id)) continue;"
      "      const timer = callbacks[id];"
      "      if (timer && Number(timer.dueAt || 0) <= now) {"
      "        dueIds[dueCount++] = id;"
      "      }"
      "    }"
      "    if (dueCount !== 0) {"
      "      for (let i = 0; i < dueCount; i += 1) {"
      "        const id = dueIds[i];"
      "        dueIds[i] = undefined;"
      "        const timer = callbacks[id];"
      "        if (!timer || Number(timer.dueAt || 0) > now) continue;"
      "        delete callbacks[id];"
      "        if (typeof timer.callback === 'function') timer.callback();"
      "      }"
      "      dueIds.length = 0;"
      "    }"
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      "    let hasAny = false;"
      "    let minDue = Infinity;"
      "    const checkOrig = Date === origDate && Date.now === origDateNow;"
      "    for (const id in callbacks) {"
      "      if (!hasOwn(callbacks, id)) continue;"
      "      hasAny = true;"
      "      if (!checkOrig) return 0;"
      "      const t = callbacks[id];"
      "      const d = t ? Number(t.dueAt || 0) : 0;"
      "      if (!Number.isFinite(d) || d <= 0) return 0;"
      "      if (d < minDue) minDue = d;"
      "    }"
      "    if (!hasAny) return false;"
      "    return Number.isFinite(minDue) ? minDue : 0;"
#endif
      "  };"
      "})();"
      "globalThis.__godottsxNativeAwaitSync = function(value) {"
      "  if (value && typeof value.then === 'function') {"
      "    const promiseKind = typeof Promise === 'function' ? 'Promise' : 'thenable';"
      "    const box = { ok:true, pending:true, value:null };"
      "    box.promiseKind = promiseKind;"
      "    value.then(function(resolved) { box.pending = false; box.value = resolved === undefined ? null : resolved; },"
      "      function(error) { box.pending = false; box.ok = false; box.errorCode = 'native_promise_rejected'; box.message = String(error && error.message || error); });"
      "    return box;"
      "  }"
      "  return { ok:true, pending:false, value: value === undefined ? null : value };"
      "};"
      "globalThis.__godottsxNativeNormalizeModuleId = function(request, parent) {"
      "  let id = String(request || '').replace(/\\\\/g, '/');"
      "  if (id.startsWith('./') || id.startsWith('../')) {"
      "    const base = parent ? String(parent).replace(/\\\\/g, '/').split('/').slice(0, -1) : [];"
      "    for (const part of id.split('/')) {"
      "      if (!part || part === '.') continue;"
      "      if (part === '..') base.pop(); else base.push(part);"
      "    }"
      "    id = base.join('/');"
      "  }"
      "  return id.endsWith('.js') ? id : id + '.js';"
      "};"
      "globalThis.__godottsxNativeInstallCommonJsBundle = function(moduleSources, manifest) {"
      "  const sources = moduleSources || {};"
      "  const _mfKey = String.fromCharCode(95,95,106,115,98,95,109,102);"
      "  let factories = globalThis[_mfKey] || null;"
      "  const isProtectedFactories = factories !== null;"
      "  const cache = {};"
      "  const deps = {};"
      "  const baseUrl = String((manifest && manifest.bundleBaseUrl) || '');"
      "  const normalize = globalThis.__godottsxNativeNormalizeModuleId;"
      "  function load(request, parent) {"
      "    const id = normalize(request, parent || '');"
      "    if (parent && !isProtectedFactories) { (deps[parent] || (deps[parent] = new Set())).add(id); }"
      "    if (cache[id]) return cache[id].exports;"
      "    const trimmedId = id.replace(/\\.js$/, '');"
      "    const factory = factories && (factories[id] || factories[trimmedId]);"
      "    if (typeof factory === 'function') {"
      "      try { delete factories[id]; delete factories[trimmedId]; } catch (_) {}"
      "      const module = { id: id, exports: {} };"
      "      cache[id] = module;"
      "      const localRequire = function(child) { return load(child, id); };"
      "      factory(localRequire, module, module.exports);"
      "      return module.exports;"
      "    }"
      "    const source = sources[id] || sources[trimmedId];"
      "    if (typeof source !== 'string') throw new Error('native_module_missing:' + id);"
      "    const module = { id: id, exports: {} };"
      "    cache[id] = module;"
      "    const localRequire = function(child) { return load(child, id); };"
      "    const scriptUrl = (baseUrl && !id.startsWith('res://') && !id.startsWith('file://') && !id.startsWith('godottsx/')) ? (baseUrl + id) : id;"
      "    const smMatch = source.match(/\\/{2}[#@]\\s*sourceMappingURL=([^\\r\\n]+)/);"
      "    const cleanSource = smMatch ? source.replace(/\\/{2}[#@]\\s*sourceMappingURL=[^\\r\\n]+/g, '') : source;"
      "    let smUrl = smMatch ? smMatch[1].trim() : '';"
      "    if (smUrl && !/^(?:file:|https?:|data:)/i.test(smUrl) && scriptUrl.indexOf('/') >= 0) {"
      "      smUrl = scriptUrl.slice(0, scriptUrl.lastIndexOf('/') + 1) + smUrl.replace(/^\\.\\//, '');"
      "    }"
      "    const footer = '\\n});\\n//# sourceURL=' + scriptUrl + (smUrl ? '\\n//# sourceMappingURL=' + smUrl : '');"
      "    const fn = (0, eval)('(function(require, module, exports) {' + cleanSource + footer);"
      "    fn(localRequire, module, module.exports);"
      "    if (!isProtectedFactories && module.exports && (typeof module.exports === 'object' || typeof module.exports === 'function')) {"
      "      for (const k of Object.keys(module.exports)) {"
      "        const f = module.exports[k];"
      "        if (typeof f === 'function' && f._w === undefined) {"
      "          try { Object.defineProperty(f, '_w', { value: id + '::' + k, configurable: true }); } catch (_) {}"
      "        }"
      "      }"
      "    }"
      "    return module.exports;"
      "  }"
      "  const entry = String((manifest && manifest.entry) || 'entry.js');"
      "  const entryModule = load(entry, '');"
      "  if (isProtectedFactories) {"
      "    if (factories) {"
      "      for (const fk of Object.keys(factories)) { try { delete factories[fk]; } catch (_) {} }"
      "      factories = null;"
      "    }"
      "    try { delete globalThis[_mfKey]; } catch (_) {}"
      "    try { delete globalThis.__godottsxNativeBundleManifest; } catch (_) {}"
      "    try { delete globalThis.__godottsxNativeInstallCommonJsBundle; } catch (_) {}"
      "  } else {"
      "    globalThis.__godottsxNativeModuleCache = cache;"
      "    globalThis.__godottsxNativeEntryModule = entryModule;"
      "  }"
      "  if (entryModule && typeof entryModule.createGodotJsBehaviourHost === 'function') {"
      "    Object.defineProperty(globalThis, '__godottsxNativeBehaviourHost', {"
      "      value: entryModule.createGodotJsBehaviourHost(globalThis.__godottsxNativeBehaviourContext),"
      "      writable: false, enumerable: true, configurable: !isProtectedFactories"
      "    });"
      "  }"
      "  if (!isProtectedFactories) {"
      "  globalThis.__godottsxNativeHotRequireModules = function(updatedModuleSources) {"
      "    const updates = updatedModuleSources || {};"
      "    const changedIds = Object.keys(updates).map(function(k) { return normalize(k, ''); });"
      "    if (changedIds.length === 0) return { ok:true, mode:'hot-require', reloadedModules:[], patchedClasses:[] };"
      "    const entryId = normalize(entry, '');"
      "    const toReload = new Set(changedIds);"
      "    let grew = true;"
      "    while (grew) {"
      "      grew = false;"
      "      for (const parentId of Object.keys(deps)) {"
      "        if (parentId === entryId || parentId.startsWith('godottsx/') || toReload.has(parentId)) continue;"
      "        const childSet = deps[parentId];"
      "        if (childSet) {"
      "          for (const childId of childSet) {"
      "            if (toReload.has(childId)) { toReload.add(parentId); grew = true; break; }"
      "          }"
      "        }"
      "      }"
      "    }"
      "    const backupSources = {};"
      "    const backupCache = {};"
      "    const backupDeps = {};"
      "    for (const id of toReload) {"
      "      backupSources[id] = sources[id];"
      "      if (id.endsWith('.js')) backupSources[id.slice(0, -3)] = sources[id.slice(0, -3)];"
      "      backupCache[id] = cache[id];"
      "      backupDeps[id] = deps[id] ? new Set(deps[id]) : undefined;"
      "    }"
      "    try {"
      "      for (const rawKey of Object.keys(updates)) {"
      "        const normId = normalize(rawKey, '');"
      "        sources[normId] = updates[rawKey];"
      "        if (normId.endsWith('.js')) sources[normId.slice(0, -3)] = updates[rawKey];"
      "      }"
      "      for (const id of toReload) { delete cache[id]; delete deps[id]; }"
      "      const host = globalThis.__godottsxNativeBehaviourHost;"
      "      const patchedClasses = [];"
      "      const reloadedList = Array.from(toReload);"
      "      for (const id of reloadedList) {"
      "        const freshExports = load(id, '');"
      "        if (host && typeof host.hotPatchBehaviourClass === 'function' && freshExports && typeof freshExports === 'object') {"
      "          for (const expKey of Object.keys(freshExports)) {"
      "            const cand = freshExports[expKey];"
      "            if (typeof cand === 'function' && cand.prototype) {"
      "              const clsName = (expKey === 'default' && cand.name) ? cand.name : expKey;"
      "              if (clsName && host.hotPatchBehaviourClass(clsName, cand)) patchedClasses.push(clsName);"
      "            }"
      "          }"
      "        }"
      "      }"
      "      return { ok:true, mode:'hot-require', reloadedModules:reloadedList, patchedClasses:patchedClasses };"
      "    } catch (err) {"
      "      for (const id of toReload) {"
      "        if (backupSources[id] !== undefined) sources[id] = backupSources[id];"
      "        if (id.endsWith('.js') && backupSources[id.slice(0, -3)] !== undefined) sources[id.slice(0, -3)] = backupSources[id.slice(0, -3)];"
      "        if (backupCache[id] !== undefined) cache[id] = backupCache[id]; else delete cache[id];"
      "        if (backupDeps[id] !== undefined) deps[id] = backupDeps[id]; else delete deps[id];"
      "      }"
      "      return { ok:false, errorCode:'hot_require_failed', message:String(err && err.stack || err) };"
      "    }"
      "  };"
      "  }"
      "  return { ok:true, entry: entry, hasBehaviourHost: !!globalThis.__godottsxNativeBehaviourHost };"
      "};"
      "globalThis.__godottsxNativeLegacyDispatch = globalThis.__godottsxNativeDispatch;"
      "globalThis.__godottsxNativeDispatch = function(event) {"
      "  const host = globalThis.__godottsxNativeBehaviourHost;"
      "  if (event && event.type === 'godot.behaviour.update') globalThis.__godottsxNativePumpTimers();"
      "  if (host && typeof host.dispatchEvent === 'function') {"
      "    return globalThis.__godottsxNativeAwaitSync(host.dispatchEvent(event));"
      "  }"
      "  return globalThis.__godottsxNativeLegacyDispatch(event);"
      "};"
      "globalThis.__godottsxNativeLegacyDispatchTypedLifecycle = globalThis.__godottsxNativeDispatchTypedLifecycle;"
      "globalThis.__godottsxNativeDispatchTypedLifecycle = function(payload) {"
      "  const host = globalThis.__godottsxNativeBehaviourHost;"
      "  const methodId = Number(payload && payload.methodId || 0);"
      "  const handle = String(payload && payload.handle || '');"
      "  if (methodId === 6) {"
      "    if (host && typeof host.resumeTypedInstance === 'function') return host.resumeTypedInstance(handle);"
      "    return { ok:true, skipped:true, methodId:methodId };"
      "  }"
#if !GODOTTSX_V8_PUBLIC_TARGET || !GODOTTSX_NATIVE_CALL_SPEED || !GODOTTSX_RUNTIME_VARIANT_V8
      "  if (methodId === 2 || methodId === 3) globalThis.__godottsxNativePumpTimers();"
#endif
      "  if (host && typeof host.dispatchTypedLifecycle === 'function') {"
      "    const args = Array.isArray(payload && payload.args) ? payload.args : [];"
      "    const dispatch = typeof host.dispatchNativeTypedLifecycle === 'function' ? host.dispatchNativeTypedLifecycle : host.dispatchTypedLifecycle;"
      "    const operation = dispatch.call(host, handle, methodId, args, payload || {});"
      "    return operation && typeof operation.then === 'function' ? globalThis.__godottsxNativeAwaitSync(operation) : operation;"
      "  }"
      "  if (typeof globalThis.__godottsxNativeLegacyDispatchTypedLifecycle === 'function') {"
      "    return globalThis.__godottsxNativeLegacyDispatchTypedLifecycle(payload);"
      "  }"
      "  return { ok:false, errorCode:'typed_lifecycle_dispatcher_missing' };"
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      "};"
      "globalThis.__godottsxNativeInvokeRegisteredLifecycle = (function(root) {"
      "  return function(invoke, handle, methodId, args) {"
      "    'use strict';"
      "    if (globalThis !== root) return undefined;"
      "    const operation = invoke(handle, methodId, args);"
      "    return operation && typeof operation.then === 'function' ? root.__godottsxNativeAwaitSync(operation) : operation;"
      "  };"
      "})(globalThis);";
#else
      "};";
#endif
  godottsx_native_trace("load_bundle_manifest:evaluate-host-bootstrap-before");
  const Dictionary host_bootstrap_result = evaluate_runtime_source_at_safepoint(
      native_host_bootstrap,
      "godottsx-native-host-bootstrap.js");
  if (!bool(Variant(host_bootstrap_result.get("ok", false)))) {
    return fail_bundle_load(
        "bundle_host_bootstrap_execution_failed",
        "Bundle host bootstrap execution failed.",
        "godottsx-native-host-bootstrap.js",
        host_bootstrap_result);
  }
  godottsx_native_trace("load_bundle_manifest:evaluate-host-bootstrap-after");
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (active_runtime_backend == &v8_backend) {
    v8_backend.capture_registered_lifecycle_dispatch();
    v8_backend.capture_native_destroy_dispatch();
  }
#endif
  collect_console_entries();

  Dictionary bundle_health_check_result;
  Dictionary prepared_source_image;
  if (source_image.is_empty()) {
    Dictionary prepare_result = prepare_bundle_source_image(manifest);
    if (!bool(Variant(prepare_result.get("ok", false))) ||
        Variant(prepare_result.get("image", Dictionary())).get_type() !=
            Variant::DICTIONARY) {
      return fail_bundle_load(
          String(prepare_result.get(
              "errorCode",
              "bundle_source_image_prepare_failed")),
          String(prepare_result.get(
              "message",
              "Bundle source image could not be prepared.")),
          String(prepare_result.get(
              jsb_key_source_path(),
              manifest.get(jsb_key_manifest_path(), ""))),
          Dictionary(prepare_result.get(jsb_key_backend_error(), Dictionary())));
    }
    prepared_source_image =
        duplicate_bundle_source_image(Dictionary(prepare_result["image"]));
  } else {
    prepared_source_image = duplicate_bundle_source_image(source_image);
  }

  if (active_runtime_backend == &v8_backend && v8_backend.is_cdp_server_active() &&
      v8_backend.is_waiting_for_cdp_debugger()) {
    int32_t wait_timeout_ms = 30000;
    if (OS *os = OS::get_singleton()) {
      const String env_timeout = os->get_environment("GODOTTSX_INSPECTOR_WAIT_TIMEOUT_MS");
      if (!env_timeout.is_empty()) {
        const int64_t parsed_timeout = env_timeout.to_int();
        if (parsed_timeout > 0) {
          wait_timeout_ms = static_cast<int32_t>(parsed_timeout);
        }
      }
    }
    v8_backend.wait_for_cdp_debugger_attach(wait_timeout_ms);
  }
  Dictionary execute_result = execute_bundle_source_image(
      prepared_source_image,
      manifest,
      bundle_health_check_result);
  if (!bool(Variant(execute_result.get("ok", false)))) {
    return fail_bundle_load(
        String(execute_result.get(
            "errorCode",
            "bundle_source_image_execution_failed")),
        String(execute_result.get(
            "message",
            "Bundle source image execution failed.")),
        String(execute_result.get(
            jsb_key_source_path(),
            manifest.get(jsb_key_manifest_path(), ""))),
        Dictionary(execute_result.get(jsb_key_backend_error(), Dictionary())));
  }
  if (String(prepared_source_image.get("mode", "")) ==
      JSB_OBF_GD_STR("protected-v8-bytecode", 0x31a2b30fu)) {
    prepared_source_image.erase(JSB_OBF_GD_STR("bytecodeModules", 0x31a2b310u));
  }
  out_source_image = duplicate_bundle_source_image(prepared_source_image);

  bundle_loaded = true;
  maybe_auto_enable_hot_reload();
  if (hot_reload_watch_enabled) {
    (void)refresh_hot_reload_watch_mtimes();
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  refresh_runtime_process_mode();
#else
  if (hot_reload_watch_enabled) {
    set_process(true);
  }
#endif
  sample_runtime_memory();
  Dictionary result;
  result["ok"] = true;
  result["bundleName"] = bundle_name;
  result["runtimeContract"] = String(
      loaded_bundle_manifest.get(
          "runtimeContract",
          manifest.get("runtimeContract", JSB_OBF_GD_STR("godottsx-jsenv-v1", 0x59a2b301u))));
  if (!bundle_health_check_result.is_empty()) {
    result["healthCheck"] = bundle_health_check_result.duplicate(true);
  }
  godottsx_native_trace("load_bundle_manifest:end");
  return result;
}

Dictionary GodotTSXRuntime::dispatch_behaviour_event(const Dictionary &event) {
  const uint64_t started = Time::get_singleton()->get_ticks_usec();
  dispatch_count += 1;
  recent_events.push(event);

  Dictionary payload;
  if (event.has("payload") && Variant(event["payload"]).get_type() == Variant::DICTIONARY) {
    payload = event["payload"];
  }
  const String event_type = String(event.get("type", ""));

  if (event_type == "godot.behaviour.property_changed") {
    const String prop_handle = String(payload.get("handle", ""));
    const String prop_name = String(payload.get("name", ""));
    if (!prop_handle.is_empty() && !prop_name.is_empty()) {
      const Variant prop_value = payload.get("value", Variant());
      if (script_records.has(prop_handle) &&
          Variant(script_records[prop_handle]).get_type() == Variant::DICTIONARY) {
        Dictionary rec = script_records[prop_handle];
        Dictionary exported_props = Variant(rec.get("exportedProperties", Variant())).get_type() == Variant::DICTIONARY
            ? Dictionary(rec["exportedProperties"])
            : Dictionary();
        exported_props[prop_name] = prop_value;
        rec["exportedProperties"] = exported_props;
        script_records[prop_handle] = rec;
      }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      if (FastRecordRef *fast_ptr = fast_script_records.getptr(prop_handle)) {
        if (*fast_ptr && (*fast_ptr)->cold && (*fast_ptr)->cold->record_ref) {
          Dictionary &frec = *(*fast_ptr)->cold->record_ref;
          Dictionary exported_props = Variant(frec.get("exportedProperties", Variant())).get_type() == Variant::DICTIONARY
              ? Dictionary(frec["exportedProperties"])
              : Dictionary();
          exported_props[prop_name] = prop_value;
          frec["exportedProperties"] = exported_props;
        }
      }
#endif
    }
  }

  Dictionary debug_hit = check_debug_breakpoint_hit(event_type, payload);
  if (!debug_hit.is_empty()) {
    const bool should_pause = bool(Variant(debug_hit.get("pauseOnHit", false))) || debug_step_mode;
    debug_step_mode = false;
    if (should_pause) {
      Dictionary paused_result = make_debugger_paused_event(event_type, payload, debug_hit);
      const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
      Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
      recent_dispatch_results.push(dispatchResult);
      sample_runtime_memory();
      return dispatchResult;
    }
  } else if (debug_step_mode) {
    Dictionary step_hit;
    step_hit["code"] = "debugger_step_boundary";
    step_hit["eventType"] = event_type;
    step_hit[jsb_key_source_path()] = String(payload.get(jsb_key_source_path(), ""));
    step_hit["handle"] = String(payload.get("handle", ""));
    step_hit["pauseOnHit"] = true;
    recent_debug_hits.push_back(step_hit);
    while (recent_debug_hits.size() > 200) {
      recent_debug_hits.remove_at(0);
    }
    debug_step_mode = false;
    Dictionary paused_result = make_debugger_paused_event(event_type, payload, step_hit);
    const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
    Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
    recent_dispatch_results.push(dispatchResult);
    sample_runtime_memory();
    return dispatchResult;
  }

  if (debugger_paused) {
    Dictionary paused_result = make_debugger_paused_event(event_type, payload, debug_pause_reason);
    const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
    Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
    recent_dispatch_results.push(dispatchResult);
    sample_runtime_memory();
    return dispatchResult;
  }

  Dictionary js_result = call_ts_instance(event_type, payload);
  collect_console_entries();
  const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
  if (bool(Variant(js_result.get("ok", true))) &&
      js_result.has("value") &&
      Variant(js_result["value"]).get_type() == Variant::DICTIONARY) {
    Dictionary value = js_result["value"];
    if (bool(Variant(value.get("paused", false)))) {
      Dictionary probe_hit = value.get("debugHit", Dictionary());
      if (probe_hit.is_empty()) {
        probe_hit["code"] = "debugger_source_line_probe_pause";
        probe_hit["eventType"] = event_type;
        probe_hit[jsb_key_source_path()] = String(payload.get(jsb_key_source_path(), ""));
        probe_hit["handle"] = String(payload.get("handle", ""));
        probe_hit["pauseOnHit"] = true;
        probe_hit["sourceLineBreakpoint"] = true;
        probe_hit["instrumentation"] = "source-line-probe";
      }
      recent_debug_hits.push_back(probe_hit.duplicate(true));
      while (recent_debug_hits.size() > 200) {
        recent_debug_hits.remove_at(0);
      }
      Dictionary paused_result = make_debugger_paused_event(event_type, payload, probe_hit);
      Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
      recent_dispatch_results.push(dispatchResult);
      sample_runtime_memory();
      return dispatchResult;
    }
  }
  Dictionary vm_pause = runtime_backend().get_last_debug_hook_pause();
  if (!vm_pause.is_empty()) {
    Dictionary vm_error = runtime_backend().get_last_error();
    runtime_backend().clear_last_debug_hook_pause();
    Dictionary vm_hit = vm_pause.duplicate(true);
    vm_hit["code"] = String(vm_hit.get("code", "debugger_quickjs_vm_pause"));
    vm_hit["eventType"] = event_type;
    vm_hit[jsb_key_source_path()] = String(payload.get(jsb_key_source_path(), ""));
    vm_hit["generatedSourcePath"] = String(vm_hit.get("filename", ""));
    vm_hit["handle"] = String(payload.get("handle", ""));
    vm_hit["pauseOnHit"] = true;
    vm_hit["quickjsVmDebugHook"] = true;
    if (vm_error.has("stackFrames") && Variant(vm_error["stackFrames"]).get_type() == Variant::ARRAY) {
      Array stack_frames = vm_error["stackFrames"];
      if (!stack_frames.is_empty()) {
        vm_hit["callStack"] = stack_frames.duplicate(true);
        vm_hit["callStackCompleteness"] = "quickjs-exception-stack";
        vm_hit["exceptionMessage"] = String(vm_error.get("message", ""));
      }
    }
    recent_debug_hits.push_back(vm_hit.duplicate(true));
    while (recent_debug_hits.size() > 200) {
      recent_debug_hits.remove_at(0);
    }
    Dictionary paused_result = make_debugger_paused_event(event_type, payload, vm_hit);
    Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
    recent_dispatch_results.push(dispatchResult);
    sample_runtime_memory();
    return dispatchResult;
  }
  Dictionary dispatchResult = make_dispatch_ok(event_type, payload, js_result, duration);
  recent_dispatch_results.push(dispatchResult);
  const bool js_ok = !js_result.has("ok") || bool(Variant(js_result["ok"]));
  if (!js_ok) {
    failed_dispatch_count += 1;
    Dictionary diagnostic;
    diagnostic["code"] = "runtime.dispatch.exception";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "dispatch";
    diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "dispatch_failed")));
    const String exception_source_path = String(js_result.get(jsb_key_source_path(), ""));
    diagnostic[jsb_key_source_path()] = exception_source_path.is_empty()
        ? String(payload.get(jsb_key_source_path(), "")) : exception_source_path;
    diagnostic["className"] = String(payload.get("className", ""));
    diagnostic["eventType"] = event_type;
    diagnostic["line"] = int64_t(js_result.get("line", 0));
    diagnostic["column"] = int64_t(js_result.get("column", 0));
    diagnostic["stack"] = String(js_result.get("stack", ""));
    diagnostic["stackFrames"] = js_result.get("stackFrames", Array());
    record_runtime_diagnostic(diagnostic);
  }
  sample_runtime_memory();
  return dispatchResult;
}

Dictionary GodotTSXRuntime::register_ts_instance(const Dictionary &payload) {
  return register_ts_instance_internal(payload, true);
}

bool GodotTSXRuntime::register_native_ts_instance(const Dictionary &payload, Dictionary &result) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  bool success_without_receipt = false;
  result = register_ts_instance_internal(payload, true, &success_without_receipt);
  if (success_without_receipt) return true;
#else
  result = register_ts_instance(payload);
#endif
  return bool(Variant(result.get("ok", false)));
}

Dictionary GodotTSXRuntime::register_ts_instance_internal(
    const Dictionary &payload,
    bool publish_record, bool *success_without_receipt) {
  const String handle = String(payload.get("handle", ""));
  const String class_name = String(payload.get("className", ""));
  if (handle.is_empty() || class_name.is_empty()) {
    return make_dispatch_error("ts_instance_metadata_invalid", "TS instance handle or className is missing.", payload);
  }

  Dictionary record;
  record["handle"] = handle;
  record["className"] = class_name;
  record[jsb_key_manifest_path()] = String(payload.get(jsb_key_manifest_path(), ""));
  record[jsb_key_source_path()] = String(payload.get(jsb_key_source_path(), ""));
  record["owner"] = String(payload.get("owner", ""));
  record["nodePath"] = String(payload.get("nodePath", ""));
  record["object"] = payload.get("object", Dictionary());
  if (payload.has("exportedProperties") && Variant(payload["exportedProperties"]).get_type() == Variant::DICTIONARY) {
    Dictionary exported_props = payload["exportedProperties"];
    record["exportedProperties"] = exported_props.duplicate(true);
  }
  if (payload.has("sourceMemberLines") && Variant(payload["sourceMemberLines"]).get_type() == Variant::DICTIONARY) {
    Dictionary source_member_lines = payload["sourceMemberLines"];
    record["sourceMemberLines"] = source_member_lines.duplicate(true);
  }
  if (is_host_js_dispatcher()) {
    Dictionary result;
    result["ok"] = true;
    result["status"] = "registered";
    result["handle"] = handle;
    result["className"] = class_name;
    result["dispatcherBackend"] = dispatcher_backend;
    result["runtimeKind"] = "minigame-host";
    if (publish_record) {
      script_records[handle] = record;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      sync_fast_script_records_from_dictionary();
#endif
    }
    return result;
  }

  Dictionary result = call_runtime_function_at_safepoint(
      JSB_OBF_GD_STR("__godottsxNativeRegisterInstance", 0x58a2b301u),
      payload, /*script_instance_data=*/true, /*native_lifecycle=*/false, success_without_receipt);
  const bool registered = (success_without_receipt != nullptr && *success_without_receipt) ||
      !result.has("ok") || bool(Variant(result["ok"]));
#if GODOTTSX_RUNTIME_VARIANT_V8
  if (registered && active_runtime_backend == &v8_backend && record.has("exportedProperties")) {
    v8_backend.cache_exported_instance(handle);
  }
#endif
  if (!registered) {
    record_diagnostic(make_dispatch_error(String(result.get("errorCode", "ts_instance_register_failed")), "Failed to register TS instance.", payload));
  } else if (publish_record) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    materialize_fast_script_records();
#endif
    script_records[handle] = record;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    if (const FastRecordRef *old_ptr = fast_script_records.getptr(handle)) {
      if (*old_ptr) (*old_ptr)->active_in_map = false;
    }
    FastRecordRef fast_rec(acquire_fast_script_record());
    fast_rec->owner_runtime = this;
    fast_rec->generation_epoch = fast_records_epoch;
    fast_rec->active_in_map = true;
    auto &fc = *fast_rec->cold;
    fc.handle = handle;
    fc.class_name = class_name;
    fc.manifest_path = String(record[jsb_key_manifest_path()]);
    fc.source_path = String(record[jsb_key_source_path()]);
    fc.owner = String(record["owner"]);
    fc.node_path = String(record["nodePath"]);
    fc.dict_materialized = true;
    fc.record_ref = std::make_unique<Dictionary>(record);
    fast_rec->plain_source_lines = true;
    if (record.has("sourceMemberLines") && Variant(record["sourceMemberLines"]).get_type() == Variant::DICTIONARY) {
      const Dictionary lines = record["sourceMemberLines"];
      if (!lines.is_empty()) {
        fc.source_member_lines = lines;
        fc.has_source_member_lines = true;
      }
      const Array keys = lines.keys();
      for (int64_t idx = 0; idx < keys.size(); ++idx) {
        const Variant k = keys[idx];
        if ((k.get_type() != Variant::STRING && k.get_type() != Variant::STRING_NAME) ||
            Variant(lines[k]).get_type() != Variant::INT) {
          fast_rec->plain_source_lines = false;
          break;
        }
      }
    }
    const Variant obj_v = record["object"];
    if (obj_v.get_type() == Variant::DICTIONARY) {
      const Dictionary obj_d = obj_v;
      if (bool(Variant(obj_d.get(JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u), false)))) {
        const int64_t cid = int64_t(obj_d.get(JSB_OBF_GD_STR("typedClassId", 0x31a2b304u), 0));
        const int64_t ohandle = int64_t(obj_d.get(JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u), 0));
        if (cid > 0 && cid <= UINT32_MAX && ohandle > 0) {
          fast_rec->typed_class_id = uint32_t(cid);
          fast_rec->typed_object_handle = uint64_t(ohandle);
        }
      }
    }
    fast_script_records[handle] = std::move(fast_rec);
#endif
  }
  return result;
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
const String &GodotTSXRuntime::FastNativeScriptRecord::ensure_handle() const {
  auto &c = *cold;
  if ((*reinterpret_cast<const uintptr_t *>(c.handle._native_ptr()) == 0 || c.handle.is_empty()) &&
      c.ascii_handle_len != 0) {
    gdextension_interface::string_new_with_latin1_chars_and_len(
        c.handle._native_ptr(), c.ascii_handle, static_cast<int64_t>(c.ascii_handle_len));
  }
  return c.handle;
}

Dictionary GodotTSXRuntime::FastNativeScriptRecord::ensure_dictionary() const {
  auto &c = *cold;
  if (c.dict_materialized && c.record_ref) {
    return *c.record_ref;
  }
  const String &mat_handle = ensure_handle();
  if (c.node_path.is_empty() && c.owner_object_id.is_valid()) {
    if (Object *obj = ObjectDB::get_instance(static_cast<uint64_t>(c.owner_object_id))) {
      if (Node *n = Object::cast_to<Node>(obj)) {
        if (n->is_inside_tree()) {
          c.node_path = String(n->get_path());
        }
      }
    }
  }
  Dictionary object_ref;
  object_ref["__godotType"] = "ObjectRef";
  object_ref["handle"] = c.payload_object_handle.is_empty() ? mat_handle : c.payload_object_handle;
  object_ref["type"] = c.class_name;
  object_ref["className"] = c.class_name;
  object_ref["valid"] = true;
  object_ref["ok"] = true;
  if (c.owner_object_id.is_valid()) {
    object_ref["objectId"] = static_cast<int64_t>(static_cast<uint64_t>(c.owner_object_id));
  }
  object_ref[JSB_OBF_GD_STR("typedClassId", 0x31a2b304u)] = static_cast<int64_t>(typed_class_id);
  object_ref[JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u)] = typed_object_handle != 0
      ? static_cast<int64_t>(typed_object_handle)
      : static_cast<int64_t>((static_cast<uint64_t>(c.owner_object_id) & 0x7FFFFFFFull) | 1ull);
  object_ref[JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u)] = true;
  object_ref["dispatcherContract"] = JSB_OBF_GD_STR("native-typed-binding", 0x31a2b302u);

  Dictionary rec;
  rec["handle"] = mat_handle;
  rec["className"] = c.class_name;
  rec[JSB_OBF_GD_STR("manifestPath", 0x31a2b30du)] = c.manifest_path;
  rec[JSB_OBF_GD_STR("sourcePath", 0x31a2b30bu)] = c.source_path;
  rec["owner"] = c.owner;
  rec["nodePath"] = c.node_path;
  rec["object"] = object_ref;
  if (c.has_source_member_lines && !c.source_member_lines.is_empty()) {
    rec["sourceMemberLines"] = c.source_member_lines.duplicate(true);
  }
  c.record_ref = std::make_unique<Dictionary>(rec);
  c.dict_materialized = true;
  return rec;
}

void GodotTSXRuntime::materialize_fast_script_record_for_handle(
    const String &handle,
    void *cached_fast_rec) const {
  auto *self = const_cast<GodotTSXRuntime *>(this);
#if GODOTTSX_ENABLE_TEST_PROBES
  ++self->materialize_fast_script_record_call_count;
#endif
  if (handle.is_empty() && cached_fast_rec == nullptr) {
    return;
  }

  const auto hash_record_handle = [](const FastNativeScriptRecord *rec) noexcept -> uint64_t {
    const auto &c = *rec->cold;
    if (c.ascii_handle_len != 0) {
      return hash_fast_handle_utf8_nonreserved(c.ascii_handle, c.ascii_handle_len);
    }
    return hash_fast_handle_string_nonreserved(c.handle);
  };
  const auto record_matches_handle = [](const FastNativeScriptRecord *rec, const String &target) -> bool {
    const auto &c = *rec->cold;
    if (c.ascii_handle_len != 0) {
      const int64_t tlen = target.length();
      if (tlen != static_cast<int64_t>(c.ascii_handle_len)) return false;
      const char32_t *tptr = target.ptr();
      if (tptr == nullptr) return false;
      for (int64_t k = 0; k < tlen; ++k) {
        if (tptr[k] != static_cast<char32_t>(static_cast<uint8_t>(c.ascii_handle[k]))) {
          return false;
        }
      }
      return true;
    }
    return c.handle == target;
  };

  FastNativeScriptRecord *rec = nullptr;
  if (cached_fast_rec != nullptr) {
    auto *cand = static_cast<FastNativeScriptRecord *>(cached_fast_rec);
    if (cand->owner_runtime == this && cand->active_in_map &&
        cand->generation_epoch == fast_records_epoch) {
      rec = cand;
    }
  }
  RuntimeFastSlotTable *tbl = find_runtime_fast_slot_table(this);
  if (rec == nullptr && !handle.is_empty()) {
    if (const FastRecordRef *fp = fast_script_records.getptr(handle)) {
      rec = fp->get();
    } else if (tbl != nullptr && tbl->active_count != 0 && !tbl->index_buckets.empty()) {
      const uint64_t h = hash_fast_handle_string_nonreserved(handle);
      const size_t mask = tbl->index_buckets.size() - 1u;
      size_t pos = static_cast<size_t>(h) & mask;
      for (size_t steps = 0; steps < tbl->index_buckets.size(); ++steps) {
        const auto &b = tbl->index_buckets[pos];
        if (b.hash == 0ull) break;
        if (b.hash == h && b.slot_index < tbl->slots.size()) {
          if (void *raw = tbl->slots[b.slot_index]) {
            auto *cand = static_cast<FastNativeScriptRecord *>(raw);
            if (cand->active_in_map && record_matches_handle(cand, handle)) {
              rec = cand;
              break;
            }
          }
        }
        pos = (pos + 1u) & mask;
      }
    }
  }

  if (rec == nullptr || !rec->active_in_map) {
    return;
  }

  const auto bind_deferred_handles = [&](FastNativeScriptRecord *r, const String &rec_handle) {
    auto &rc = *r->cold;
    if (r->typed_object_handle == 0 || rc.payload_object_handle.is_empty()) {
      const uint64_t raw_id = static_cast<uint64_t>(rc.owner_object_id);
      Object *obj = raw_id != 0 ? ObjectDB::get_instance(raw_id) : nullptr;
      if (rc.payload_object_handle.is_empty()) {
        if (obj != nullptr) {
          String bound_payload;
          if (self->payload_store.register_object_fast(
                  rec_handle, obj, raw_id, rc.class_name, true, bound_payload)) {
            rc.payload_object_handle = bound_payload;
          } else {
            rc.payload_object_handle = rec_handle;
          }
        } else {
          rc.payload_object_handle = rec_handle;
        }
      }
      if (r->typed_object_handle == 0 && r->typed_class_id != 0 && obj != nullptr) {
        const uint64_t ohandle = self->typed_binding_registry.bind_object(
            obj, r->typed_class_id, false);
        if (ohandle != 0) {
          r->typed_object_handle = ohandle;
          self->backend_payload_handles.insert(ohandle);
        }
      }
    }
  };

  const uint32_t sidx = rec->v8_slot_hint.slot_index;
  if (tbl != nullptr && sidx < tbl->slots.size() && tbl->slots[sidx] == rec) {
    const uint64_t rec_h = hash_record_handle(rec);
    tbl->erase_index(rec_h, sidx);
    tbl->slots[sidx] = nullptr;
    if (tbl->active_count > 0) --tbl->active_count;
    const String &rec_handle = rec->ensure_handle();
    bind_deferred_handles(rec, rec_handle);
    self->fast_script_records[rec_handle] = FastRecordRef(rec);
    GodotTSXRuntime::release_fast_record_ref(rec);
  }

  const String &rec_handle = rec->ensure_handle();
  if (!rec->cold->dict_materialized || !script_records.has(rec_handle)) {
    bind_deferred_handles(rec, rec_handle);
    self->script_records[rec_handle] = rec->ensure_dictionary();
#if GODOTTSX_ENABLE_TEST_PROBES
    ++self->materialized_fast_script_record_count;
#endif
  }
}

void GodotTSXRuntime::materialize_fast_script_records() const {
  auto *self = const_cast<GodotTSXRuntime *>(this);
  if (RuntimeFastSlotTable *tbl = find_runtime_fast_slot_table(this);
      tbl != nullptr && tbl->active_count != 0) {
    for (size_t i = 0; i < tbl->slots.size(); ++i) {
      void *raw = tbl->slots[i];
      if (raw == nullptr) continue;
      tbl->slots[i] = nullptr;
      auto *rec = static_cast<FastNativeScriptRecord *>(raw);
      auto &rc = *rec->cold;
      const String &rec_handle = rec->ensure_handle();
      const uint64_t raw_id = static_cast<uint64_t>(rc.owner_object_id);
      Object *obj = raw_id != 0 ? ObjectDB::get_instance(raw_id) : nullptr;
      if (rc.payload_object_handle.is_empty()) {
        if (obj != nullptr) {
          String bound_payload;
          if (self->payload_store.register_object_fast(
                  rec_handle, obj, raw_id, rc.class_name, true, bound_payload)) {
            rc.payload_object_handle = bound_payload;
          } else {
            rc.payload_object_handle = rec_handle;
          }
        } else {
          rc.payload_object_handle = rec_handle;
        }
      }
      if (rec->typed_object_handle == 0 && rec->typed_class_id != 0 && obj != nullptr) {
        const uint64_t ohandle = self->typed_binding_registry.bind_object(
            obj, rec->typed_class_id, false);
        if (ohandle != 0) {
          rec->typed_object_handle = ohandle;
          self->backend_payload_handles.insert(ohandle);
        }
      }
      self->fast_script_records[rec_handle] = FastRecordRef(rec);
      GodotTSXRuntime::release_fast_record_ref(raw);
    }
    tbl->active_count = 0;
    tbl->clear_index();
  }
  for (const KeyValue<String, FastRecordRef> &kv : fast_script_records) {
    if (kv.value && (!kv.value->cold->dict_materialized || !script_records.has(kv.key))) {
      FastNativeScriptRecord *rec = kv.value.get();
      auto &rc = *rec->cold;
      const String &rec_handle = rec->ensure_handle();
      if (rec->typed_object_handle == 0 || rc.payload_object_handle.is_empty()) {
        const uint64_t raw_id = static_cast<uint64_t>(rc.owner_object_id);
        Object *obj = raw_id != 0 ? ObjectDB::get_instance(raw_id) : nullptr;
        if (rc.payload_object_handle.is_empty()) {
          if (obj != nullptr) {
            String bound_payload;
            if (self->payload_store.register_object_fast(
                    rec_handle, obj, raw_id, rc.class_name, true, bound_payload)) {
              rc.payload_object_handle = bound_payload;
            } else {
              rc.payload_object_handle = rec_handle;
            }
          } else {
            rc.payload_object_handle = rec_handle;
          }
        }
        if (rec->typed_object_handle == 0 && rec->typed_class_id != 0 && obj != nullptr) {
          const uint64_t ohandle = self->typed_binding_registry.bind_object(
              obj, rec->typed_class_id, false);
          if (ohandle != 0) {
            rec->typed_object_handle = ohandle;
            self->backend_payload_handles.insert(ohandle);
          }
        }
      }
      script_records[kv.key] = rec->ensure_dictionary();
#if GODOTTSX_ENABLE_TEST_PROBES
      ++self->materialized_fast_script_record_count;
#endif
    }
  }
}

const String &GodotTSXRuntime::lifecycle_event_type_ref(uint32_t method_id) const {
  switch (method_id) {
    case 1: return ev_start;
    case 2: return ev_update;
    case 3: return ev_physics_update;
    case 4: return ev_input;
    case 5: return ev_dispose;
    case 6: return ev_enter_tree;
    default: return ev_unknown;
  }
}

void GodotTSXRuntime::sync_fast_script_records_from_dictionary() {
  clear_runtime_fast_slot_table(this, false);
  ++fast_records_epoch;
  if (fast_records_epoch == 0) fast_records_epoch = 1;
  fast_script_records.clear();
  const Array handles = script_records.keys();
  for (int64_t i = 0; i < handles.size(); ++i) {
    const String handle = String(handles[i]);
    if (Variant(script_records[handle]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    const Dictionary record = script_records[handle];
    FastRecordRef fast_rec(acquire_fast_script_record());
    fast_rec->owner_runtime = this;
    fast_rec->generation_epoch = fast_records_epoch;
    fast_rec->active_in_map = true;
    auto &fc = *fast_rec->cold;
    fc.handle = handle;
    fc.class_name = String(record.get("className", ""));
    fc.manifest_path = String(record.get(jsb_key_manifest_path(), ""));
    fc.source_path = String(record.get(jsb_key_source_path(), ""));
    fc.owner = String(record.get("owner", ""));
    fc.node_path = String(record.get("nodePath", ""));
    fc.dict_materialized = true;
    fc.record_ref = std::make_unique<Dictionary>(record);
    fast_rec->plain_source_lines = true;
    if (record.has("sourceMemberLines")) {
      if (Variant(record["sourceMemberLines"]).get_type() != Variant::DICTIONARY) {
        fast_rec->plain_source_lines = false;
      } else {
        const Dictionary lines = record["sourceMemberLines"];
        if (!lines.is_empty()) {
          fc.source_member_lines = lines;
          fc.has_source_member_lines = true;
        }
        const Array keys = lines.keys();
        for (int64_t idx = 0; idx < keys.size(); ++idx) {
          const Variant k = keys[idx];
          if ((k.get_type() != Variant::STRING && k.get_type() != Variant::STRING_NAME) ||
              Variant(lines[k]).get_type() != Variant::INT) {
            fast_rec->plain_source_lines = false;
            break;
          }
        }
      }
    }
    const Variant obj_v = record.get("object", Variant());
    if (obj_v.get_type() == Variant::DICTIONARY) {
      const Dictionary obj_d = obj_v;
      if (bool(Variant(obj_d.get(JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u), false)))) {
        const int64_t cid = int64_t(obj_d.get(JSB_OBF_GD_STR("typedClassId", 0x31a2b304u), 0));
        const int64_t ohandle = int64_t(obj_d.get(JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u), 0));
        if (cid > 0 && cid <= UINT32_MAX && ohandle > 0) {
          fast_rec->typed_class_id = uint32_t(cid);
          fast_rec->typed_object_handle = uint64_t(ohandle);
        }
      }
    }
    fast_script_records[handle] = std::move(fast_rec);
  }
}

void GodotTSXRuntime::flush_buffered_v8_console_entries() const {
  if (active_runtime_backend != &v8_backend ||
      v8_backend.get_buffered_fast_console_count() == 0) {
    return;
  }
  std::vector<V8Runtime::FastConsoleEntry> flushed;
  if (const_cast<V8Runtime &>(v8_backend).flush_buffered_fast_console_entries(flushed)) {
    for (auto &entry : flushed) {
      recent_console_entries.push_fast(std::move(entry));
    }
  }
}

void GodotTSXRuntime::append_drained_console_entries(const Variant &drained_var) {
  if (drained_var.get_type() != Variant::ARRAY) {
    return;
  }
  const Array drained = drained_var;
  const int64_t count = drained.size();
  if (count <= 0) {
    return;
  }
  flush_buffered_v8_console_entries();
  for (int64_t index = 0; index < count; index += 1) {
    recent_console_entries.push_back(drained[index]);
  }
}

void GodotTSXRuntime::append_fast_console_entries(
    std::vector<V8Runtime::FastConsoleEntry> &entries) {
  if (entries.empty()) {
    return;
  }
  flush_buffered_v8_console_entries();
  for (auto &entry : entries) {
    recent_console_entries.push_fast(std::move(entry));
  }
  entries.clear();
}

#if defined(_WIN32)
extern "C" __declspec(dllimport) int __stdcall QueryPerformanceCounter(long long *lpPerformanceCount);
extern "C" __declspec(dllimport) int __stdcall QueryPerformanceFrequency(long long *lpFrequency);
namespace {
inline int64_t qpc_freq_cached() noexcept {
  static const int64_t freq = []() noexcept -> int64_t {
    long long f = 0;
    QueryPerformanceFrequency(&f);
    return f > 0 ? static_cast<int64_t>(f) : 10000000LL;
  }();
  return freq;
}
#if defined(_M_X64) || defined(__x86_64__)
std::atomic<uint64_t> g_half_tsc_to_us_q32{0};
std::atomic<int> g_tsc_cal_state{0};
int64_t g_tsc_cal_qpc0 = 0;
uint64_t g_tsc_cal_half0 = 0;

inline int64_t fast_qpc_now() noexcept {
  if (g_half_tsc_to_us_q32.load(std::memory_order_relaxed) != 0) {
    return static_cast<int64_t>(__rdtsc() >> 1);
  }
  long long q = 0;
  QueryPerformanceCounter(&q);
  const int64_t qpc_now = q > 0 ? static_cast<int64_t>(q) : 1LL;
  const int st = g_tsc_cal_state.load(std::memory_order_acquire);
  if (st == 0) {
    int expected = 0;
    if (g_tsc_cal_state.compare_exchange_strong(expected, 1, std::memory_order_acq_rel)) {
      g_tsc_cal_qpc0 = qpc_now;
      g_tsc_cal_half0 = (__rdtsc() >> 1);
      g_tsc_cal_state.store(2, std::memory_order_release);
    }
  } else if (st == 2) {
    const int64_t freq = qpc_freq_cached();
    const int64_t dq = qpc_now - g_tsc_cal_qpc0;
    if (dq >= (freq / 100)) {
      int expected = 2;
      if (g_tsc_cal_state.compare_exchange_strong(expected, 3, std::memory_order_acq_rel)) {
        const uint64_t dh = (__rdtsc() >> 1) - g_tsc_cal_half0;
        const uint64_t elapsed_us = freq == 10000000LL
            ? static_cast<uint64_t>(dq) / 10u
            : static_cast<uint64_t>((dq * 1000000LL) / freq);
        if (dh > 1000u && elapsed_us > 0u) {
          const uint64_t mult_q32 = (elapsed_us << 32) / dh;
          if (mult_q32 > 0u) {
            g_half_tsc_to_us_q32.store(mult_q32, std::memory_order_release);
          }
        }
      }
    }
  }
  return -qpc_now;
}

inline uint64_t fast_qpc_elapsed_us(int64_t start_ticks) noexcept {
  if (start_ticks >= 0) {
    const uint64_t now_half = (__rdtsc() >> 1);
    const uint64_t start_half = static_cast<uint64_t>(start_ticks);
    if (now_half <= start_half) return 0;
    const uint64_t mult = g_half_tsc_to_us_q32.load(std::memory_order_relaxed);
    uint64_t hi = 0;
    const uint64_t lo = _umul128(now_half - start_half, mult, &hi);
    return (hi << 32) | (lo >> 32);
  }
  long long q = 0;
  QueryPerformanceCounter(&q);
  const int64_t diff = static_cast<int64_t>(q) - (-start_ticks);
  if (diff <= 0) return 0;
  const int64_t freq = qpc_freq_cached();
  if (freq == 10000000LL) return static_cast<uint64_t>(diff) / 10u;
  return static_cast<uint64_t>((diff * 1000000LL) / freq);
}
#else
inline int64_t fast_qpc_now() noexcept {
  long long t = 0;
  QueryPerformanceCounter(&t);
  return static_cast<int64_t>(t);
}
inline uint64_t fast_qpc_elapsed_us(int64_t start_ticks) noexcept {
  const int64_t freq = qpc_freq_cached();
  const int64_t diff = fast_qpc_now() - start_ticks;
  if (diff <= 0) return 0;
  if (freq == 10000000LL) return static_cast<uint64_t>(diff) / 10u;
  return static_cast<uint64_t>((diff * 1000000LL) / freq);
}
#endif
} // namespace
#else
namespace {
inline int64_t fast_qpc_now() noexcept {
  return std::chrono::duration_cast<std::chrono::nanoseconds>(
      std::chrono::steady_clock::now().time_since_epoch()).count();
}
inline uint64_t fast_qpc_elapsed_us(int64_t start_ticks) noexcept {
  const int64_t diff_ns = fast_qpc_now() - start_ticks;
  return diff_ns <= 0 ? 0u : static_cast<uint64_t>(diff_ns) / 1000u;
}
} // namespace
#endif

void *GodotTSXRuntime::try_prebind_borrowed_node_owner_fast(
    Object *owner_object,
    uint32_t typed_class_id) {
  if (!initialized || !bundle_loaded || active_runtime_backend != &v8_backend ||
      cached_is_host_js_dispatcher || has_debug_breakpoints ||
      debugger_paused || debug_step_mode || owner_object == nullptr || typed_class_id == 0) {
    return nullptr;
  }
  return v8_backend.try_prebind_borrowed_node_owner_fast(owner_object, typed_class_id);
}

GodotTSXRuntime::NativeFastRegisterStartStatus
GodotTSXRuntime::register_and_start_native_ts_instance_fast(
    Object *owner_object,
    uint64_t known_owner_id,
    bool known_node,
    const String &handle,
    const String &class_name,
    const String &manifest_path,
    const String &source_path,
    const String &owner_kind,
    const Dictionary *source_member_lines,
    bool plain_source_lines,
    const NativeFastRegisterStartCallbacks &callbacks,
    std::unique_ptr<Dictionary> &out_failure,
    uint32_t known_typed_class_id,
    const char *ascii_handle,
    uint32_t ascii_handle_len,
    void *known_owner_record_hint) {
  out_failure.reset();
  const bool caller_handle_empty =
      *reinterpret_cast<const uintptr_t *>(handle._native_ptr()) == 0 || handle.is_empty();
  if (!plain_source_lines || !initialized || !bundle_loaded ||
      active_runtime_backend != &v8_backend || is_host_js_dispatcher() ||
      has_debug_breakpoints || debugger_paused || debug_step_mode ||
      owner_object == nullptr ||
      (caller_handle_empty && (ascii_handle == nullptr || ascii_handle_len == 0)) ||
      (*reinterpret_cast<const uintptr_t *>(class_name._native_ptr()) == 0 || class_name.is_empty())) {
    return NativeFastRegisterStartStatus::DECLINED_TO_SLOW;
  }

  std::optional<String> lazy_caller_handle;
  const auto resolve_caller_handle = [&]() -> const String & {
    if (!caller_handle_empty || ascii_handle == nullptr || ascii_handle_len == 0) {
      return handle;
    }
    if (!lazy_caller_handle.has_value()) {
      lazy_caller_handle.emplace();
      gdextension_interface::string_new_with_latin1_chars_and_len(
          lazy_caller_handle->_native_ptr(), ascii_handle, static_cast<int64_t>(ascii_handle_len));
    }
    return *lazy_caller_handle;
  };

  const uint64_t raw_owner_id = known_owner_id != 0 ? known_owner_id : owner_object->get_instance_id();
  const bool is_node = known_node || Object::cast_to<Node>(owner_object) != nullptr;
  uint32_t class_id = known_typed_class_id;
  void *known_owner_record = known_owner_record_hint;
  bool owner_identity_checked = known_owner_record_hint != nullptr;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (known_owner_record == nullptr) {
    uint32_t found_class_id = 0;
    known_owner_record = v8_backend.try_find_known_object_record(owner_object, found_class_id);
    if (found_class_id != 0) {
      class_id = found_class_id;
    }
    owner_identity_checked = true;
  }
#endif
  if (class_id == 0) {
    class_id = godottsx_typed_class_id_for_object(owner_object);
  }
  if (class_id == 0) {
    auto err = std::make_unique<Dictionary>();
    (*err)["ok"] = false;
    (*err)["error"] = "typed_handle_allocation_exhausted";
    (*err)["errorCode"] = "typed_handle_allocation_exhausted";
    (*err)["handle"] = resolve_caller_handle();
    (*err)["dispatcherBackend"] = dispatcher_backend;
    out_failure = std::move(err);
    return NativeFastRegisterStartStatus::OBJECT_REGISTER_FAILED;
  }

  RuntimeFastSlotTable *fast_slot_tbl = is_node ? find_runtime_fast_slot_table(this) : nullptr;
  const bool defer_stores = (fast_slot_tbl != nullptr);
  static const String empty_payload_str;
  std::optional<String> lazy_payload_handle;
  uint64_t object_handle = 0;
  if (!defer_stores) {
    const String &mat_handle = resolve_caller_handle();
    lazy_payload_handle.emplace();
    if (!payload_store.register_object_fast(mat_handle, owner_object, raw_owner_id, class_name, is_node, *lazy_payload_handle)) {
      auto err = std::make_unique<Dictionary>();
      (*err)["ok"] = false;
      const String k_ext_reg_fail = JSB_OBF_GD_STR("external_object_register_failed", 0x31a2b301u);
      (*err)["error"] = k_ext_reg_fail;
      (*err)["errorCode"] = k_ext_reg_fail;
      (*err)["handle"] = mat_handle;
      (*err)["dispatcherBackend"] = dispatcher_backend;
      out_failure = std::move(err);
      return NativeFastRegisterStartStatus::OBJECT_REGISTER_FAILED;
    }
    object_handle = typed_binding_registry.bind_object(owner_object, class_id, false);
    if (object_handle == 0) {
      payload_store.release_handle(*lazy_payload_handle);
      auto err = std::make_unique<Dictionary>();
      (*err)["ok"] = false;
      (*err)["error"] = "typed_handle_allocation_exhausted";
      (*err)["errorCode"] = "typed_handle_allocation_exhausted";
      (*err)["handle"] = mat_handle;
      (*err)["dispatcherBackend"] = dispatcher_backend;
      out_failure = std::move(err);
      return NativeFastRegisterStartStatus::OBJECT_REGISTER_FAILED;
    }
    backend_payload_handles.insert(object_handle);
  }
  const String &payload_handle_ref = lazy_payload_handle.has_value() ? *lazy_payload_handle : empty_payload_str;

  const ObjectID owner_obj_id(raw_owner_id);
  V8Runtime::FastSlotHint reg_slot_hint{};
  struct OnRegState {
    GodotTSXRuntime *self;
    Object *owner_object;
    uint64_t raw_owner_id;
    bool is_node;
    bool defer_stores;
    bool caller_handle_empty;
    RuntimeFastSlotTable *fast_slot_tbl;
    const String *handle;
    const char *ascii_handle;
    uint32_t ascii_handle_len;
    const String *class_name;
    const String *manifest_path;
    const String *source_path;
    const String *owner_kind;
    const Dictionary *source_member_lines;
    ObjectID owner_obj_id;
    const String *payload_handle;
    uint32_t class_id;
    uint64_t object_handle;
    bool plain_source_lines;
    NativeFastRegisterStartCallbacks user_cb;
    V8Runtime::FastSlotHint *slot_hint_ptr;
    FastRecordRef created_rec;
    int64_t started_qpc = 0;
  } reg_state{
    this,
    owner_object,
    raw_owner_id,
    is_node,
    defer_stores,
    caller_handle_empty,
    fast_slot_tbl,
    &handle,
    ascii_handle,
    ascii_handle_len,
    &class_name,
    &manifest_path,
    &source_path,
    &owner_kind,
    source_member_lines,
    owner_obj_id,
    &payload_handle_ref,
    class_id,
    object_handle,
    plain_source_lines,
    callbacks,
    &reg_slot_hint,
  };

  auto on_reg_thunk = [](void *raw) {
    auto *st = static_cast<OnRegState *>(raw);
    GodotTSXRuntime *self = st->self;
    FastRecordRef fast_rec(acquire_fast_script_record());
    fast_rec->owner_runtime = self;
    fast_rec->generation_epoch = self->fast_records_epoch;
    fast_rec->active_in_map = true;
    auto &fc = *fast_rec->cold;
    const auto same_str = [](const String &a, const String &b) noexcept -> bool {
      return *reinterpret_cast<const uintptr_t *>(a._native_ptr()) ==
          *reinterpret_cast<const uintptr_t *>(b._native_ptr());
    };
    if (!st->caller_handle_empty) {
      fc.handle = *st->handle;
      fc.ascii_handle_len = 0;
    } else if (st->ascii_handle != nullptr && st->ascii_handle_len > 0 &&
               st->ascii_handle_len < sizeof(fc.ascii_handle)) {
      if (*reinterpret_cast<const uintptr_t *>(fc.handle._native_ptr()) != 0) {
        static const String empty_str;
        fc.handle = empty_str;
      }
      std::memcpy(fc.ascii_handle, st->ascii_handle, static_cast<size_t>(st->ascii_handle_len) + 1u);
      fc.ascii_handle_len = static_cast<uint8_t>(st->ascii_handle_len);
    } else {
      fc.handle = *st->handle;
      fc.ascii_handle_len = 0;
    }
    if (!same_str(fc.class_name, *st->class_name)) {
      fc.class_name = *st->class_name;
    }
    if (!same_str(fc.manifest_path, *st->manifest_path)) {
      fc.manifest_path = *st->manifest_path;
    }
    if (!same_str(fc.source_path, *st->source_path)) {
      fc.source_path = *st->source_path;
    }
    if (!same_str(fc.owner, *st->owner_kind)) {
      fc.owner = *st->owner_kind;
    }
    if (st->source_member_lines != nullptr && !st->source_member_lines->is_empty()) {
      if (std::memcmp(
              fc.source_member_lines._native_ptr(),
              st->source_member_lines->_native_ptr(),
              sizeof(Dictionary)) != 0) {
        fc.source_member_lines = *st->source_member_lines;
      }
      fc.has_source_member_lines = true;
    } else if (fc.has_source_member_lines) {
      fc.source_member_lines = Dictionary();
      fc.has_source_member_lines = false;
    }
    fc.owner_object_id = st->owner_obj_id;
    if (!same_str(fc.payload_object_handle, *st->payload_handle)) {
      fc.payload_object_handle = *st->payload_handle;
    }
    fast_rec->typed_class_id = st->class_id;
    fast_rec->typed_object_handle = st->object_handle;
    if (st->slot_hint_ptr != nullptr) {
      fast_rec->v8_slot_hint = *st->slot_hint_ptr;
    }
    fast_rec->plain_source_lines = st->plain_source_lines;
    fc.dict_materialized = false;

    const uint32_t sidx = st->slot_hint_ptr != nullptr ? st->slot_hint_ptr->slot_index : UINT32_MAX;
    if (st->defer_stores && sidx < 65536u && st->fast_slot_tbl != nullptr) {
      if (sidx >= st->fast_slot_tbl->slots.size()) {
        size_t next_cap = st->fast_slot_tbl->slots.empty() ? 256u : st->fast_slot_tbl->slots.size();
        while (next_cap <= sidx && next_cap < 65536u) {
          next_cap = std::min<size_t>(65536u, next_cap * 4u);
        }
        st->fast_slot_tbl->slots.resize(next_cap, nullptr);
      }
    }
    if (st->defer_stores && sidx < 65536u && st->fast_slot_tbl != nullptr &&
        sidx < st->fast_slot_tbl->slots.size() &&
        st->fast_slot_tbl->slots[sidx] == nullptr &&
        (self->fast_script_records.is_empty() || !self->fast_script_records.has(fast_rec->ensure_handle()))) {
      GodotTSXRuntime::retain_fast_record_ref(fast_rec.get());
      st->fast_slot_tbl->slots[sidx] = fast_rec.get();
      ++st->fast_slot_tbl->active_count;
      const uint64_t h_idx = fc.ascii_handle_len != 0
          ? hash_fast_handle_utf8_nonreserved(fc.ascii_handle, fc.ascii_handle_len)
          : hash_fast_handle_string_nonreserved(fc.handle);
      st->fast_slot_tbl->insert_index(h_idx, sidx);
    } else {
      const String &rec_handle = fast_rec->ensure_handle();
      if (st->defer_stores) {
        String bound_payload;
        if (self->payload_store.register_object_fast(
                rec_handle, st->owner_object, st->raw_owner_id, *st->class_name, st->is_node, bound_payload)) {
          fc.payload_object_handle = bound_payload;
        }
        const uint64_t ohandle = self->typed_binding_registry.bind_object(st->owner_object, st->class_id, false);
        if (ohandle != 0) {
          fast_rec->typed_object_handle = ohandle;
          self->backend_payload_handles.insert(ohandle);
        }
      }
      if (const FastRecordRef *old_ptr = self->fast_script_records.getptr(rec_handle)) {
        if (*old_ptr) (*old_ptr)->active_in_map = false;
      }
      self->fast_script_records[rec_handle] = fast_rec;
    }
    st->created_rec = fast_rec;
    if (st->user_cb.on_registered != nullptr) {
      st->user_cb.on_registered(st->user_cb.ctx, fast_rec.get());
    }
    self->dispatch_count += 1;
    if (self->should_record_v8_lifecycle_history(false)) {
      st->started_qpc = fast_qpc_now();
      if (auto *ev_slot = self->recent_events.try_acquire_fast_slot(fast_rec.get())) {
        ev_slot->delta = 0.0;
        ev_slot->method_id = 1u;
        ev_slot->has_delta = false;
      } else {
        self->recent_events.push(LifecycleEvent{
            nullptr,
            fast_rec,
            0.0,
            1u,
            false });
      }
    } else {
      st->started_qpc = 0;
    }
  };

  if (v8_backend.is_debug_hook_enabled()) {
    v8_backend.reset_debug_hook_turn_state();
  }
  V8Runtime::NativeFastLifecycleOutcome outcome;
  const bool handled = v8_backend.dispatch_native_typed_lifecycle_fast(
      handle,
      class_name,
      source_path,
      owner_object,
      class_id,
      object_handle,
      plain_source_lines,
      /*register_first=*/true,
      /*method_id=*/1,
      ev_start,
      /*has_delta=*/false,
      0.0,
      outcome,
      on_reg_thunk,
      &reg_state,
      &reg_slot_hint,
      known_owner_record,
      owner_identity_checked,
      ascii_handle,
      ascii_handle_len);
  if (reg_state.created_rec != nullptr) {
    reg_state.created_rec->v8_slot_hint = reg_slot_hint;
  }

  if (!handled) {
    if (!outcome.registered) {
      if (!defer_stores) {
        if (backend_payload_handles.has(object_handle)) {
          typed_binding_registry.release_object(object_handle);
          backend_payload_handles.erase(object_handle);
        }
        payload_store.release_handle(payload_handle_ref);
      }
      return NativeFastRegisterStartStatus::DECLINED_TO_SLOW;
    }
    // Registered via fast path, only READY declined: run standard READY fallback.
    materialize_fast_script_records();
    (void)flush_variant_cell_releases_at_safepoint();
    call_typed_lifecycle(resolve_caller_handle(), 1, nullptr, 0, reg_state.created_rec.get());
    return NativeFastRegisterStartStatus::OK;
  }

  const GodotTSXVariantCellError release_error =
      typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() == JSB_VARIANT_CELL_OK
          ? JSB_VARIANT_CELL_OK
          : flush_variant_cell_releases_at_safepoint();
  if (!outcome.registered) {
    if (!defer_stores) {
      if (backend_payload_handles.has(object_handle)) {
        typed_binding_registry.release_object(object_handle);
        backend_payload_handles.erase(object_handle);
      }
      payload_store.release_handle(payload_handle_ref);
    }
    FastNativeScriptRecord err_rec;
    err_rec.cold = std::make_unique<FastNativeScriptRecord::ColdData>();
    auto &ec = *err_rec.cold;
    ec.handle = resolve_caller_handle();
    ec.class_name = class_name;
    ec.manifest_path = manifest_path;
    ec.source_path = source_path;
    ec.owner = owner_kind;
    if (source_member_lines != nullptr && !source_member_lines->is_empty()) {
      ec.source_member_lines = *source_member_lines;
      ec.has_source_member_lines = true;
    }
    ec.owner_object_id = owner_obj_id;
    ec.payload_object_handle = payload_handle_ref;
    err_rec.typed_class_id = class_id;
    err_rec.typed_object_handle = object_handle;
    const Dictionary fb_err = outcome.has_fallback_js_result
        ? Dictionary(outcome.get_fallback_js_result()) : Dictionary();
    record_diagnostic(make_dispatch_error(
        String(fb_err.get("errorCode", "ts_instance_register_failed")),
        "Failed to register TS instance.",
        err_rec.ensure_dictionary()));
    out_failure = std::make_unique<Dictionary>(fb_err);
    return NativeFastRegisterStartStatus::INSTANCE_REGISTER_FAILED;
  }

  if (!outcome.fast_console_entries.empty()) {
    append_fast_console_entries(outcome.fast_console_entries);
  }
  if (outcome.has_console_entries) {
    append_drained_console_entries(outcome.get_console_entries());
  }
  const bool record_reg_history = should_record_v8_lifecycle_history(false);
  const uint64_t duration = (record_reg_history && reg_state.started_qpc != 0)
      ? fast_qpc_elapsed_us(reg_state.started_qpc)
      : 0;

  if (outcome.ok && release_error == JSB_VARIANT_CELL_OK &&
      !outcome.has_fallback_js_result && reg_state.created_rec != nullptr) {
    if (record_reg_history) {
      if (auto *res_slot = recent_dispatch_results.try_acquire_fast_slot(reg_state.created_rec.get())) {
        res_slot->duration_usec = duration;
        res_slot->fast_method_id = uint8_t(1);
        res_slot->fast_status = outcome.fast_status;
      } else {
        recent_dispatch_results.push(LifecycleResult{
            nullptr,
            reg_state.created_rec,
            duration,
            uint8_t(1),
            outcome.fast_status });
      }
    }
    if (const uint32_t clean_seq = v8_backend.peek_memory_sample_seq();
        clean_seq != 0 && clean_seq == last_memory_sample_seq) {
      memory_sample_count += 1;
    } else {
      sample_runtime_memory();
    }
    return NativeFastRegisterStartStatus::OK;
  }

  bool ok = outcome.ok;
  Variant js_result_var = outcome.get_fallback_js_result();
  if (release_error != JSB_VARIANT_CELL_OK) {
    ok = false;
    Dictionary err_js;
    err_js["ok"] = false;
    err_js["error"] = "variant_cell_release_queue_flush_failed";
    err_js["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
    err_js["message"] = "E_VC2";
#else
    err_js["message"] = "VariantCell release queue failed at a JavaScript safepoint.";
#endif
    js_result_var = err_js;
  }

  if (record_reg_history) {
    auto slow_res = std::make_unique<LifecycleResult::SlowFields>();
    if (!reg_state.created_rec) slow_res->handle = resolve_caller_handle();
    slow_res->js_result = js_result_var;
    if (!ok) slow_res->last_error = Variant(v8_backend.get_last_error());
    recent_dispatch_results.push(LifecycleResult{
        std::move(slow_res),
        reg_state.created_rec,
        duration,
        uint8_t(1),
        ok ? outcome.fast_status : V8Runtime::FastLifecycleStatus::FallbackOrDecoded });
  }

  if (!ok) {
    failed_dispatch_count += 1;
    const Dictionary js_result = js_result_var.get_type() == Variant::DICTIONARY ? Dictionary(js_result_var) : Dictionary();
    Dictionary diagnostic;
    diagnostic["code"] = "runtime.typed_lifecycle.exception";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "dispatch";
    diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "typed_lifecycle_dispatch_failed")));
    diagnostic[jsb_key_source_path()] = source_path;
    diagnostic["className"] = class_name;
    diagnostic["eventType"] = ev_start;
    diagnostic["methodId"] = int64_t(1);
    record_runtime_diagnostic(diagnostic);
  }
  sample_runtime_memory();
  return NativeFastRegisterStartStatus::OK;
}
#endif

Dictionary GodotTSXRuntime::unregister_ts_instance(const String &handle) {
  return unregister_ts_instance_internal(handle, /*require_receipt=*/true);
}

void GodotTSXRuntime::unregister_native_ts_instance(
    const String &handle,
    void *cached_fast_rec,
    const char *ascii_handle,
    uint32_t ascii_handle_len) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  const bool caller_handle_empty =
      *reinterpret_cast<const uintptr_t *>(handle._native_ptr()) == 0 || handle.is_empty();
  std::optional<String> lazy_caller_handle;
  const auto resolve_caller_handle = [&]() -> const String & {
    if (!caller_handle_empty || ascii_handle == nullptr || ascii_handle_len == 0) {
      return handle;
    }
    if (!lazy_caller_handle.has_value()) {
      lazy_caller_handle.emplace();
      gdextension_interface::string_new_with_latin1_chars_and_len(
          lazy_caller_handle->_native_ptr(), ascii_handle, static_cast<int64_t>(ascii_handle_len));
    }
    return *lazy_caller_handle;
  };
  if ((!caller_handle_empty || (ascii_handle != nullptr && ascii_handle_len != 0)) &&
      !is_host_js_dispatcher() && initialized && bundle_loaded &&
      active_runtime_backend == &v8_backend) {
    auto *cand = static_cast<FastNativeScriptRecord *>(cached_fast_rec);
    FastNativeScriptRecord *resolved_rec = nullptr;
    if (cand != nullptr && cand->owner_runtime == this &&
        cand->active_in_map && cand->generation_epoch == fast_records_epoch) {
      resolved_rec = cand;
    } else {
      const String &lookup_handle = resolve_caller_handle();
      if (const FastRecordRef *fast_ptr = fast_script_records.getptr(lookup_handle)) {
        resolved_rec = fast_ptr->get();
      } else {
        materialize_fast_script_record_for_handle(lookup_handle);
        if (const FastRecordRef *mat_ptr = fast_script_records.getptr(lookup_handle)) {
          resolved_rec = mat_ptr->get();
        }
      }
    }
    if (resolved_rec != nullptr) {
      auto &rc = *resolved_rec->cold;
      const uint64_t fast_backend_object_handle = resolved_rec->typed_object_handle;
      const uint32_t pre_slot_idx = resolved_rec->v8_slot_hint.slot_index;
      RuntimeFastSlotTable *pre_tbl = pre_slot_idx < 65536u ? find_runtime_fast_slot_table(this) : nullptr;
      const bool in_fast_slot_tbl =
          pre_tbl != nullptr && pre_slot_idx < pre_tbl->slots.size() && pre_tbl->slots[pre_slot_idx] == resolved_rec;
      const bool erase_from_dict = !in_fast_slot_tbl && rc.dict_materialized;
      const bool has_saved_payload_handle =
          *reinterpret_cast<const uintptr_t *>(rc.payload_object_handle._native_ptr()) != 0 &&
          !rc.payload_object_handle.is_empty();
      std::optional<String> saved_payload_handle;
      if (has_saved_payload_handle) {
        saved_payload_handle.emplace(rc.payload_object_handle);
      }
      const auto erase_resolved_fast_record = [&]() {
        if (v8_backend.exported_instance_cache_count() != 0) {
          v8_backend.forget_exported_instance(resolve_caller_handle());
        }
        resolved_rec->active_in_map = false;
        if (pre_tbl != nullptr && pre_slot_idx < pre_tbl->slots.size() &&
            pre_tbl->slots[pre_slot_idx] == resolved_rec) {
          const uint64_t rec_h = rc.ascii_handle_len != 0
              ? hash_fast_handle_utf8_nonreserved(rc.ascii_handle, rc.ascii_handle_len)
              : hash_fast_handle_string_nonreserved(rc.handle);
          pre_tbl->erase_index(rec_h, pre_slot_idx);
          pre_tbl->slots[pre_slot_idx] = nullptr;
          if (pre_tbl->active_count > 0) --pre_tbl->active_count;
          GodotTSXRuntime::release_fast_record_ref(resolved_rec);
        } else {
          fast_script_records.erase(resolved_rec->ensure_handle());
        }
      };
      V8Runtime::ScriptInstanceReceipt::Status destroy_status =
          V8Runtime::ScriptInstanceReceipt::Status::None;
      std::unique_ptr<Dictionary> destroy_error;
      const char *eff_ascii = rc.ascii_handle_len != 0
          ? rc.ascii_handle : ascii_handle;
      const uint32_t eff_ascii_len = rc.ascii_handle_len != 0
          ? rc.ascii_handle_len : ascii_handle_len;
      if (v8_backend.try_call_native_destroy_fast(
              rc.handle,
              destroy_status,
              destroy_error,
              &resolved_rec->v8_slot_hint,
              eff_ascii,
              eff_ascii_len)) {
        const GodotTSXVariantCellError release_error =
            typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() == JSB_VARIANT_CELL_OK
                ? JSB_VARIANT_CELL_OK
                : flush_variant_cell_releases_at_safepoint();
        if (release_error == JSB_VARIANT_CELL_OK &&
            destroy_error == nullptr &&
            (destroy_status == V8Runtime::ScriptInstanceReceipt::Status::Destroyed ||
                destroy_status == V8Runtime::ScriptInstanceReceipt::Status::Missing)) {
          if (fast_backend_object_handle != 0 &&
              backend_payload_handles.has(fast_backend_object_handle) &&
              typed_binding_registry.release_object(fast_backend_object_handle)) {
            backend_payload_handles.erase(fast_backend_object_handle);
          }
          std::optional<String> dict_key;
          if (erase_from_dict) {
            dict_key.emplace(resolved_rec->ensure_handle());
          }
          erase_resolved_fast_record();
          if (dict_key.has_value()) {
            script_records.erase(*dict_key);
          }
          if (saved_payload_handle.has_value()) {
            (void)payload_store.release_handle(*saved_payload_handle);
          }
          return;
        }
        // Fast destroy ran JS side-effects and failed; finalize native cleanup and emit diagnostic.
        const String err_handle = resolved_rec->ensure_handle();
        bool backend_payload_handle_released = false;
        if (fast_backend_object_handle != 0 &&
            backend_payload_handles.has(fast_backend_object_handle) &&
            typed_binding_registry.release_object(fast_backend_object_handle)) {
          backend_payload_handles.erase(fast_backend_object_handle);
          backend_payload_handle_released = true;
        }
        erase_resolved_fast_record();
        if (erase_from_dict) {
          script_records.erase(err_handle);
        }
        const bool payload_handle_released = !saved_payload_handle.has_value()
            ? true
            : payload_store.release_handle(*saved_payload_handle);
        Dictionary js_err;
        if (release_error != JSB_VARIANT_CELL_OK) {
          js_err["ok"] = false;
          js_err["errorCode"] = "variant_cell_release_queue_flush_failed";
          js_err["error"] = "variant_cell_release_queue_flush_failed";
        } else if (destroy_error != nullptr) {
          js_err = *destroy_error;
        } else {
          js_err["ok"] = false;
          js_err["errorCode"] = "ts_instance_unregister_failed";
        }
        Dictionary result;
        result["ok"] = false;
        result["status"] = String("unregistered-with-js-error");
        result["handle"] = err_handle;
        result["dispatcherBackend"] = dispatcher_backend;
        result["jsCleanupAttempted"] = true;
        result["jsCleanupCommitted"] = false;
        result["scriptRecordRemoved"] = true;
        result["payloadHandleExisted"] = payload_handle_released;
        result["payloadHandleReleased"] = payload_handle_released;
        result["backendPayloadHandleReleased"] = backend_payload_handle_released;
        result["nativeCleanupCommitted"] = true;
        result["jsResult"] = js_err.duplicate(true);
        const String error_code = String(js_err.get("errorCode", "ts_instance_unregister_failed"));
        result["errorCode"] = error_code;
        result["error"] = error_code;
        result["message"] = "Failed to unregister the JS TS instance; native cleanup was committed.";
        Dictionary diagnostic = result.duplicate(true);
        diagnostic["code"] = "runtime.script_instance.unregister_failed";
        diagnostic["severity"] = "error";
        diagnostic["phase"] = "script-instance-unregister";
        record_diagnostic(diagnostic);
        return;
      }
    }
  }
  unregister_ts_instance_internal(resolve_caller_handle(), /*require_receipt=*/false);
#else
  (void)cached_fast_rec;
  (void)ascii_handle;
  (void)ascii_handle_len;
  unregister_ts_instance(handle);
#endif
}

Dictionary GodotTSXRuntime::unregister_ts_instance_internal(const String &handle, bool require_receipt) {
  if (handle.is_empty()) {
    Dictionary details;
    details["handle"] = handle;
    details["nativeCleanupCommitted"] = false;
    return make_dispatch_error(
        "ts_instance_handle_missing",
        "TS instance handle is required for unregister.",
        details);
  }

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  materialize_fast_script_record_for_handle(handle);
#endif
  bool script_record_existed = false;
  bool erase_from_dict = false;
  uint64_t fast_backend_object_handle = 0;
  Variant backend_object_ref;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (const FastRecordRef *fast_ptr = fast_script_records.getptr(handle)) {
    script_record_existed = true;
    if (*fast_ptr != nullptr) {
      fast_backend_object_handle = (*fast_ptr)->typed_object_handle;
      erase_from_dict = (*fast_ptr)->cold && (*fast_ptr)->cold->dict_materialized;
      (*fast_ptr)->active_in_map = false;
    }
  } else
#endif
  {
    script_record_existed = script_records.has(handle);
    erase_from_dict = script_record_existed;
    if (script_record_existed &&
        Variant(script_records[handle]).get_type() == Variant::DICTIONARY) {
      const Dictionary record = script_records[handle];
      backend_object_ref = record.get("object", Variant());
    }
  }
  const bool payload_handle_existed = require_receipt ? payload_store.has_handle(handle) : false;
  bool js_cleanup_attempted = false;
  bool js_cleanup_ok = true;
  Dictionary js_result;

  if (!is_host_js_dispatcher() && initialized && bundle_loaded) {
    js_cleanup_attempted = true;
    bool success_without_receipt = false;
    if (!require_receipt) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      V8Runtime::ScriptInstanceReceipt receipt;
      Dictionary direct = v8_backend.call_native_destroy_function(handle, &receipt);
      if (!bool(Variant(direct.get("nativeDestroyFallback", false)))) {
        const GodotTSXVariantCellError release_error = flush_variant_cell_releases_at_safepoint();
        if (release_error != JSB_VARIANT_CELL_OK) {
          js_cleanup_ok = false;
          js_result["ok"] = false;
          js_result["errorCode"] = "variant_cell_release_queue_flush_failed";
          js_result["error"] = "variant_cell_release_queue_flush_failed";
        } else if (receipt.succeeded()) {
          success_without_receipt = true;
          js_cleanup_ok = true;
        } else {
          // The generic result reader wraps a non-receipt object as
          // { ok:true, value:{ok:false,...} }. Preserve the original
          // lifecycle error so native cleanup diagnostics remain identical.
          if (direct.has("value") &&
              Variant(direct["value"]).get_type() == Variant::DICTIONARY) {
            const Dictionary decoded = direct["value"];
            if (decoded.has("ok") && !bool(Variant(decoded["ok"]))) {
              js_result = decoded.duplicate(true);
            } else {
              js_result = direct;
            }
          } else {
            js_result = direct;
          }
          js_cleanup_ok = !js_result.has("ok") || bool(Variant(js_result["ok"]));
        }
      } else {
        Dictionary payload;
        payload["handle"] = handle;
        js_result = call_runtime_function_at_safepoint(
            JSB_OBF_GD_STR("__godottsxNativeUnregisterInstance", 0x58a2b302u), payload, true, false, &success_without_receipt);
        js_cleanup_ok = success_without_receipt || !js_result.has("ok") || bool(Variant(js_result["ok"]));
      }
#else
      Dictionary payload;
      payload["handle"] = handle;
      js_result = call_runtime_function_at_safepoint(
          JSB_OBF_GD_STR("__godottsxNativeUnregisterInstance", 0x58a2b302u), payload, true, false, &success_without_receipt);
      js_cleanup_ok = success_without_receipt || !js_result.has("ok") || bool(Variant(js_result["ok"]));
#endif
    } else {
      Dictionary payload;
      payload["handle"] = handle;
      js_result = call_runtime_function_at_safepoint(
          JSB_OBF_GD_STR("__godottsxNativeUnregisterInstance", 0x58a2b302u), payload, true, false, nullptr);
      js_cleanup_ok = !js_result.has("ok") || bool(Variant(js_result["ok"]));
    }
  }

  bool backend_payload_handle_released = false;
#if GODOTTSX_RUNTIME_VARIANT_V8
  v8_backend.forget_exported_instance(handle);
#endif
  if (fast_backend_object_handle != 0) {
    if (backend_payload_handles.has(fast_backend_object_handle) &&
        typed_binding_registry.release_object(fast_backend_object_handle)) {
      backend_payload_handles.erase(fast_backend_object_handle);
      backend_payload_handle_released = true;
    }
  } else {
    backend_payload_handle_released = release_backend_payload_object_ref(backend_object_ref);
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (const FastRecordRef *rem_ptr = fast_script_records.getptr(handle)) {
    if (*rem_ptr) (*rem_ptr)->active_in_map = false;
    fast_script_records.erase(handle);
  }
#endif
  if (erase_from_dict) {
    script_records.erase(handle);
  }
  const bool payload_handle_released = payload_store.release_handle(handle);
  if (js_cleanup_ok && !require_receipt) return {};

  const bool effective_payload_existed = require_receipt ? payload_handle_existed : payload_handle_released;
  Dictionary result;
  result["ok"] = js_cleanup_ok;
  result["status"] = js_cleanup_ok
      ? (script_record_existed || payload_handle_released
             ? String("unregistered")
             : String("already-unregistered"))
      : String("unregistered-with-js-error");
  result["handle"] = handle;
  result["dispatcherBackend"] = dispatcher_backend;
  result["jsCleanupAttempted"] = js_cleanup_attempted;
  result["jsCleanupCommitted"] = js_cleanup_ok;
  result["scriptRecordRemoved"] = script_record_existed;
  result["payloadHandleExisted"] = effective_payload_existed;
  result["payloadHandleReleased"] = payload_handle_released;
  result["backendPayloadHandleReleased"] =
      backend_payload_handle_released;
  result["nativeCleanupCommitted"] = true;
  if (!js_result.is_empty()) {
    result["jsResult"] = js_result.duplicate(true);
  }

  if (!js_cleanup_ok) {
    const String error_code = String(js_result.get(
        "errorCode",
        "ts_instance_unregister_failed"));
    result["errorCode"] = error_code;
    result["error"] = error_code;
    result["message"] = "Failed to unregister the JS TS instance; native cleanup was committed.";
    Dictionary diagnostic = result.duplicate(true);
    diagnostic["code"] = "runtime.script_instance.unregister_failed";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "script-instance-unregister";
    record_diagnostic(diagnostic);
  }
  return result;
}

Dictionary GodotTSXRuntime::call_ts_instance(const String &event_type, const Dictionary &payload) {
  if (!bundle_loaded) {
    return make_dispatch_error("bundle_not_loaded", "Bundle manifest has not been loaded.", payload);
  }
#if !GODOTTSX_SHIPPING
  set_runtime_global_json_at_safepoint("__godottsxNativeDebugState", make_debug_probe_state(event_type, payload));
#endif
  Dictionary event;
  event["type"] = event_type;
  event["payload"] = payload.duplicate(true);
#if !GODOTTSX_SHIPPING
  runtime_backend().reset_debug_hook_turn_state();
#endif
  return call_runtime_function_at_safepoint(JSB_OBF_GD_STR("__godottsxNativeDispatch", 0x58a2b303u), event);
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

#if defined(_MSC_VER)
#pragma code_seg(".text$zz")
#endif
_NO_INLINE_ void GodotTSXRuntime::complete_fused_delta_non_trivial_outcome_cold(
    void *runtime_ctx,
    void *fast_rec,
    uint32_t method_id,
    V8Runtime::NativeFastLifecycleOutcome &outcome) {
  auto *self = static_cast<GodotTSXRuntime *>(runtime_ctx);
  auto *cand = static_cast<FastNativeScriptRecord *>(fast_rec);
  const GodotTSXVariantCellError release_error =
      self->typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() == JSB_VARIANT_CELL_OK
          ? JSB_VARIANT_CELL_OK
          : self->flush_variant_cell_releases_at_safepoint();
  self->dispatch_count += 1;
  const bool record_history = self->should_record_v8_lifecycle_history(false);
  if (!outcome.fast_console_entries.empty()) {
    self->append_fast_console_entries(outcome.fast_console_entries);
  }
  if (outcome.has_console_entries) {
    self->append_drained_console_entries(outcome.get_console_entries());
  }
  if (outcome.ok && release_error == JSB_VARIANT_CELL_OK && !outcome.has_fallback_js_result) {
    if (record_history) {
      if (auto *res_slot = self->recent_dispatch_results.try_acquire_fast_slot(cand)) {
        res_slot->duration_usec = 0;
        res_slot->fast_method_id = static_cast<uint8_t>(method_id);
        res_slot->fast_status = outcome.fast_status;
      } else {
        self->recent_dispatch_results.push(LifecycleResult{
            nullptr,
            FastRecordRef(cand),
            0,
            static_cast<uint8_t>(method_id),
            outcome.fast_status });
      }
    }
    if (const uint32_t clean_seq = self->v8_backend.peek_memory_sample_seq();
        clean_seq != 0 && clean_seq == self->last_memory_sample_seq) {
      self->memory_sample_count += 1;
    } else {
      self->sample_runtime_memory();
    }
    return;
  }

  bool ok = outcome.ok;
  Variant js_result_var = outcome.get_fallback_js_result();
  if (release_error != JSB_VARIANT_CELL_OK) {
    ok = false;
    Dictionary err_js;
    err_js["ok"] = false;
    err_js["error"] = "variant_cell_release_queue_flush_failed";
    err_js["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
    err_js["message"] = "E_VC2";
#else
    err_js["message"] = "VariantCell release queue failed at a JavaScript safepoint.";
#endif
    js_result_var = err_js;
  }
  if (record_history) {
    FastRecordRef slow_fast_rec(cand);
    auto slow_res = std::make_unique<LifecycleResult::SlowFields>();
    slow_res->js_result = js_result_var;
    if (!ok) slow_res->last_error = Variant(self->v8_backend.get_last_error());
    self->recent_dispatch_results.push(LifecycleResult{
        std::move(slow_res),
        slow_fast_rec,
        0,
        static_cast<uint8_t>(method_id),
        ok ? outcome.fast_status : V8Runtime::FastLifecycleStatus::FallbackOrDecoded });
  }
  if (!ok) {
    self->failed_dispatch_count += 1;
    const Dictionary js_result = js_result_var.get_type() == Variant::DICTIONARY ? Dictionary(js_result_var) : Dictionary();
    Dictionary diagnostic;
    diagnostic["code"] = "runtime.typed_lifecycle.exception";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "dispatch";
    diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "typed_lifecycle_dispatch_failed")));
    diagnostic[jsb_key_source_path()] = cand->cold->source_path;
    diagnostic["className"] = cand->cold->class_name;
    diagnostic["eventType"] = method_id == 2 ? self->ev_update : self->ev_physics_update;
    diagnostic["methodId"] = static_cast<int64_t>(method_id);
    self->record_runtime_diagnostic(diagnostic);
  }
  self->sample_runtime_memory();
}

_NO_INLINE_ void GodotTSXRuntime::finish_fused_clean_delta_variant_flush_cold(
    void *fast_rec,
    uint32_t method_id,
    double delta) {
  (void)delta;
  if (flush_variant_cell_releases_at_safepoint() == JSB_VARIANT_CELL_OK) {
    dispatch_count += 1;
    if (const uint32_t clean_seq = v8_backend.peek_memory_sample_seq();
        clean_seq != 0 && clean_seq == last_memory_sample_seq) {
      memory_sample_count += 1;
    } else {
      sample_runtime_memory();
    }
    return;
  }
  auto *cand = static_cast<FastNativeScriptRecord *>(fast_rec);
  dispatch_count += 1;
  failed_dispatch_count += 1;
  Dictionary diagnostic;
  diagnostic["code"] = "runtime.typed_lifecycle.exception";
  diagnostic["severity"] = "error";
  diagnostic["phase"] = "dispatch";
#if GODOTTSX_SHIPPING
  diagnostic["message"] = "E_VC2";
#else
  diagnostic["message"] = "VariantCell release queue failed at a JavaScript safepoint.";
#endif
  diagnostic[jsb_key_source_path()] = cand->cold->source_path;
  diagnostic["className"] = cand->cold->class_name;
  diagnostic["eventType"] = method_id == 2 ? ev_update : ev_physics_update;
  diagnostic["methodId"] = static_cast<int64_t>(method_id);
  record_runtime_diagnostic(diagnostic);
  sample_runtime_memory();
}
#if defined(_MSC_VER)
#pragma code_seg()
#endif

#if defined(_MSC_VER)
#pragma code_seg(".text$zp")
#endif
bool GodotTSXRuntime::try_dispatch_script_instance_delta_fused_fast(
    GodotTSXRuntime *runtime,
    void *cached_fast_rec,
    uint32_t method_id,
    double delta,
    bool &out_dispatched_in_call) {
  if (runtime == nullptr || cached_fast_rec == nullptr) {
    return false;
  }
  if (g_single_canonical_runtime.load(std::memory_order_acquire) != runtime &&
      !is_live_runtime_ptr(runtime)) {
    return false;
  }
  auto *cand = static_cast<FastNativeScriptRecord *>(cached_fast_rec);
  if (cand->owner_runtime != runtime || !cand->active_in_map ||
      cand->generation_epoch != runtime->fast_records_epoch || !cand->plain_source_lines ||
      !runtime->initialized || !runtime->bundle_loaded ||
      runtime->active_runtime_backend != &runtime->v8_backend ||
      runtime->cached_is_host_js_dispatcher || runtime->has_debug_breakpoints ||
      runtime->debugger_paused || runtime->debug_step_mode ||
      runtime->v8_backend.is_debug_hook_enabled() ||
      runtime->should_record_v8_lifecycle_history(false)) {
    return false;
  }
  out_dispatched_in_call = true;
  const int fused_res = runtime->v8_backend.try_dispatch_fused_clean_delta_turn_fast(
      cand->typed_class_id,
      cand->typed_object_handle,
      method_id,
      delta,
      cand->v8_slot_hint,
      runtime,
      cand,
      &GodotTSXRuntime::complete_fused_delta_non_trivial_outcome_cold);
  if (fused_res <= 0) {
    out_dispatched_in_call = false;
    return false;
  }
  if (fused_res == 1) {
    if (runtime->typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() !=
        JSB_VARIANT_CELL_OK) {
      runtime->finish_fused_clean_delta_variant_flush_cold(cand, method_id, delta);
      return true;
    }
    runtime->dispatch_count += 1;
    if (const uint32_t clean_seq = runtime->v8_backend.peek_memory_sample_seq();
        clean_seq != 0 && clean_seq == runtime->last_memory_sample_seq) {
      runtime->memory_sample_count += 1;
    } else {
      runtime->sample_runtime_memory();
    }
  }
  return true;
}
#if defined(_MSC_VER)
#pragma code_seg()
#endif

bool GodotTSXRuntime::call_typed_delta_lifecycle_cached_fast(
    void *cached_fast_rec,
    uint32_t method_id,
    double delta) {
  auto *cand = static_cast<FastNativeScriptRecord *>(cached_fast_rec);
  if (cand == nullptr || cand->owner_runtime != this || !cand->active_in_map ||
      cand->generation_epoch != fast_records_epoch || !cand->plain_source_lines ||
      !initialized || !bundle_loaded || active_runtime_backend != &v8_backend ||
      cached_is_host_js_dispatcher || has_debug_breakpoints ||
      debugger_paused || debug_step_mode || (method_id != 2 && method_id != 3) ||
      v8_backend.is_debug_hook_enabled()) {
    return false;
  }
  const bool record_history = should_record_v8_lifecycle_history(false);
  const int64_t started_qpc = record_history ? fast_qpc_now() : 0;
  V8Runtime::NativeFastLifecycleOutcome outcome;
  const int fast_slot_res = v8_backend.try_dispatch_outer_delta_slot_turn_fast(
      cand->typed_class_id,
      cand->typed_object_handle,
      method_id,
      delta,
      outcome,
      &cand->v8_slot_hint);
  if (fast_slot_res <= 0) {
    return false;
  }
  const GodotTSXVariantCellError release_error =
      typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() == JSB_VARIANT_CELL_OK
          ? JSB_VARIANT_CELL_OK
          : flush_variant_cell_releases_at_safepoint();
  dispatch_count += 1;
  if (record_history) {
    if (auto *ev_slot = recent_events.try_acquire_fast_slot(cand)) {
      ev_slot->delta = delta;
      ev_slot->method_id = method_id;
      ev_slot->has_delta = true;
    } else {
      recent_events.push(LifecycleEvent{
          nullptr,
          FastRecordRef(cand),
          delta,
          method_id,
          true });
    }
  }
  if (!outcome.fast_console_entries.empty()) {
    append_fast_console_entries(outcome.fast_console_entries);
  }
  if (outcome.has_console_entries) {
    append_drained_console_entries(outcome.get_console_entries());
  }
  const uint64_t duration = record_history ? fast_qpc_elapsed_us(started_qpc) : 0;
  if (outcome.ok && release_error == JSB_VARIANT_CELL_OK && !outcome.has_fallback_js_result) {
    if (record_history) {
      if (auto *res_slot = recent_dispatch_results.try_acquire_fast_slot(cand)) {
        res_slot->duration_usec = duration;
        res_slot->fast_method_id = static_cast<uint8_t>(method_id);
        res_slot->fast_status = outcome.fast_status;
      } else {
        recent_dispatch_results.push(LifecycleResult{
            nullptr,
            FastRecordRef(cand),
            duration,
            static_cast<uint8_t>(method_id),
            outcome.fast_status });
      }
    }
    if (const uint32_t clean_seq = v8_backend.peek_memory_sample_seq();
        clean_seq != 0 && clean_seq == last_memory_sample_seq) {
      memory_sample_count += 1;
    } else {
      sample_runtime_memory();
    }
    return true;
  }

  bool ok = outcome.ok;
  Variant js_result_var = outcome.get_fallback_js_result();
  if (release_error != JSB_VARIANT_CELL_OK) {
    ok = false;
    Dictionary err_js;
    err_js["ok"] = false;
    err_js["error"] = "variant_cell_release_queue_flush_failed";
    err_js["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
    err_js["message"] = "E_VC2";
#else
    err_js["message"] = "VariantCell release queue failed at a JavaScript safepoint.";
#endif
    js_result_var = err_js;
  }
  if (record_history) {
    FastRecordRef slow_fast_rec(cand);
    auto slow_res = std::make_unique<LifecycleResult::SlowFields>();
    slow_res->js_result = js_result_var;
    if (!ok) slow_res->last_error = Variant(v8_backend.get_last_error());
    recent_dispatch_results.push(LifecycleResult{
        std::move(slow_res),
        slow_fast_rec,
        duration,
        static_cast<uint8_t>(method_id),
        ok ? outcome.fast_status : V8Runtime::FastLifecycleStatus::FallbackOrDecoded });
  }
  if (!ok) {
    failed_dispatch_count += 1;
    const Dictionary js_result = js_result_var.get_type() == Variant::DICTIONARY ? Dictionary(js_result_var) : Dictionary();
    Dictionary diagnostic;
    diagnostic["code"] = "runtime.typed_lifecycle.exception";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "dispatch";
    diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "typed_lifecycle_dispatch_failed")));
    diagnostic[jsb_key_source_path()] = cand->cold->source_path;
    diagnostic["className"] = cand->cold->class_name;
    diagnostic["eventType"] = method_id == 2 ? ev_update : ev_physics_update;
    diagnostic["methodId"] = static_cast<int64_t>(method_id);
    record_runtime_diagnostic(diagnostic);
  }
  sample_runtime_memory();
  return true;
}

bool GodotTSXRuntime::call_typed_exit_tree_cached_fast(void *cached_fast_rec) {
  auto *cand = static_cast<FastNativeScriptRecord *>(cached_fast_rec);
  if (cand == nullptr || cand->owner_runtime != this || !cand->active_in_map ||
      cand->generation_epoch != fast_records_epoch || !cand->plain_source_lines ||
      !initialized || !bundle_loaded || active_runtime_backend != &v8_backend ||
      cached_is_host_js_dispatcher || has_debug_breakpoints ||
      debugger_paused || debug_step_mode ||
      v8_backend.is_debug_hook_enabled()) {
    return false;
  }
  const bool record_history = should_record_v8_lifecycle_history(false);
  const int64_t started_qpc = record_history ? fast_qpc_now() : 0;
  V8Runtime::NativeFastLifecycleOutcome outcome;
  const int fast_slot_res = v8_backend.try_dispatch_outer_exit_tree_cached_fast(
      cand->typed_class_id,
      cand->typed_object_handle,
      outcome,
      &cand->v8_slot_hint);
  if (fast_slot_res <= 0) {
    return false;
  }
  const GodotTSXVariantCellError release_error =
      typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() == JSB_VARIANT_CELL_OK
          ? JSB_VARIANT_CELL_OK
          : flush_variant_cell_releases_at_safepoint();
  dispatch_count += 1;
  if (record_history) {
    if (auto *ev_slot = recent_events.try_acquire_fast_slot(cand)) {
      ev_slot->delta = 0.0;
      ev_slot->method_id = 5u;
      ev_slot->has_delta = false;
    } else {
      recent_events.push(LifecycleEvent{
          nullptr,
          FastRecordRef(cand),
          0.0,
          5u,
          false });
    }
  }
  if (!outcome.fast_console_entries.empty()) {
    append_fast_console_entries(outcome.fast_console_entries);
  }
  if (outcome.has_console_entries) {
    append_drained_console_entries(outcome.get_console_entries());
  }
  const uint64_t duration = record_history ? fast_qpc_elapsed_us(started_qpc) : 0;
  if (outcome.ok && release_error == JSB_VARIANT_CELL_OK && !outcome.has_fallback_js_result) {
    if (record_history) {
      if (auto *res_slot = recent_dispatch_results.try_acquire_fast_slot(cand)) {
        res_slot->duration_usec = duration;
        res_slot->fast_method_id = uint8_t(5);
        res_slot->fast_status = outcome.fast_status;
      } else {
        recent_dispatch_results.push(LifecycleResult{
            nullptr,
            FastRecordRef(cand),
            duration,
            uint8_t(5),
            outcome.fast_status });
      }
    }
    if (const uint32_t clean_seq = v8_backend.peek_memory_sample_seq();
        clean_seq != 0 && clean_seq == last_memory_sample_seq) {
      memory_sample_count += 1;
    } else {
      sample_runtime_memory();
    }
    return true;
  }

  bool ok = outcome.ok;
  Variant js_result_var = outcome.get_fallback_js_result();
  if (release_error != JSB_VARIANT_CELL_OK) {
    ok = false;
    Dictionary err_js;
    err_js["ok"] = false;
    err_js["error"] = "variant_cell_release_queue_flush_failed";
    err_js["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
    err_js["message"] = "E_VC2";
#else
    err_js["message"] = "VariantCell release queue failed at a JavaScript safepoint.";
#endif
    js_result_var = err_js;
  }
  if (record_history) {
    FastRecordRef slow_fast_rec(cand);
    auto slow_res = std::make_unique<LifecycleResult::SlowFields>();
    slow_res->js_result = js_result_var;
    if (!ok) slow_res->last_error = Variant(v8_backend.get_last_error());
    recent_dispatch_results.push(LifecycleResult{
        std::move(slow_res),
        slow_fast_rec,
        duration,
        uint8_t(5),
        ok ? outcome.fast_status : V8Runtime::FastLifecycleStatus::FallbackOrDecoded });
  }
  if (!ok) {
    failed_dispatch_count += 1;
    const Dictionary js_result = js_result_var.get_type() == Variant::DICTIONARY ? Dictionary(js_result_var) : Dictionary();
    Dictionary diagnostic;
    diagnostic["code"] = "runtime.typed_lifecycle.exception";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "dispatch";
    diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "typed_lifecycle_dispatch_failed")));
    diagnostic[jsb_key_source_path()] = cand->cold->source_path;
    diagnostic["className"] = cand->cold->class_name;
    diagnostic["eventType"] = ev_dispose;
    diagnostic["methodId"] = int64_t(5);
    record_runtime_diagnostic(diagnostic);
  }
  sample_runtime_memory();
  return true;
}

void GodotTSXRuntime::call_typed_delta_lifecycle_fast(
    const String &instance_handle,
    void *cached_fast_rec,
    uint32_t method_id,
    double delta,
    const char *ascii_handle,
    uint32_t ascii_handle_len) {
  std::optional<String> lazy_caller_handle;
  const auto resolve_caller_handle = [&]() -> const String & {
    const bool caller_empty =
        *reinterpret_cast<const uintptr_t *>(instance_handle._native_ptr()) == 0 ||
        instance_handle.is_empty();
    if (!caller_empty || ascii_handle == nullptr || ascii_handle_len == 0) {
      return instance_handle;
    }
    if (!lazy_caller_handle.has_value()) {
      lazy_caller_handle.emplace();
      gdextension_interface::string_new_with_latin1_chars_and_len(
          lazy_caller_handle->_native_ptr(), ascii_handle, static_cast<int64_t>(ascii_handle_len));
    }
    return *lazy_caller_handle;
  };
  if (initialized && bundle_loaded && active_runtime_backend == &v8_backend &&
      !is_host_js_dispatcher() && !has_debug_breakpoints &&
      !debugger_paused && !debug_step_mode &&
      (method_id == 2 || method_id == 3)) {
    auto *cand = static_cast<FastNativeScriptRecord *>(cached_fast_rec);
    FastNativeScriptRecord *fast_rec_raw = nullptr;
    FastRecordRef slow_fast_rec;
    if (cand != nullptr && cand->owner_runtime == this &&
        cand->active_in_map && cand->generation_epoch == fast_records_epoch) {
      fast_rec_raw = cand;
    } else {
      const String &lookup_handle = resolve_caller_handle();
      if (const FastRecordRef *fast_ptr = fast_script_records.getptr(lookup_handle)) {
        slow_fast_rec = *fast_ptr;
        fast_rec_raw = slow_fast_rec.get();
      } else {
        materialize_fast_script_record_for_handle(lookup_handle, cached_fast_rec);
        if (const FastRecordRef *mat_ptr = fast_script_records.getptr(lookup_handle)) {
          slow_fast_rec = *mat_ptr;
          fast_rec_raw = slow_fast_rec.get();
        }
      }
    }
    if (fast_rec_raw != nullptr) {
      const String &event_type = method_id == 2 ? ev_update : ev_physics_update;
      const bool record_history = should_record_v8_lifecycle_history(false);
      const int64_t started_qpc = record_history ? fast_qpc_now() : 0;
      if (v8_backend.is_debug_hook_enabled()) {
        v8_backend.reset_debug_hook_turn_state();
      }
      V8Runtime::NativeFastLifecycleOutcome outcome;
      int fast_slot_res = 0;
      if (fast_rec_raw->plain_source_lines) {
        fast_slot_res = v8_backend.try_dispatch_outer_delta_slot_turn_fast(
            fast_rec_raw->typed_class_id,
            fast_rec_raw->typed_object_handle,
            method_id,
            delta,
            outcome,
            &fast_rec_raw->v8_slot_hint);
      }
      const bool fast_dispatched = fast_slot_res != 0
          ? (fast_slot_res > 0)
          : v8_backend.dispatch_native_typed_lifecycle_fast(
                fast_rec_raw->cold->handle,
                fast_rec_raw->cold->class_name,
                fast_rec_raw->cold->source_path,
                nullptr,
                fast_rec_raw->typed_class_id,
                fast_rec_raw->typed_object_handle,
                fast_rec_raw->plain_source_lines,
                /*register_first=*/false,
                method_id,
                event_type,
                /*has_delta=*/true,
                delta,
                outcome,
                nullptr,
                nullptr,
                &fast_rec_raw->v8_slot_hint,
                nullptr,
                false,
                fast_rec_raw->cold->ascii_handle_len != 0 ? fast_rec_raw->cold->ascii_handle : ascii_handle,
                fast_rec_raw->cold->ascii_handle_len != 0 ? fast_rec_raw->cold->ascii_handle_len : ascii_handle_len);
      if (fast_dispatched) {
        const GodotTSXVariantCellError release_error =
            typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() == JSB_VARIANT_CELL_OK
                ? JSB_VARIANT_CELL_OK
                : flush_variant_cell_releases_at_safepoint();
        dispatch_count += 1;
        if (record_history) {
          if (auto *ev_slot = recent_events.try_acquire_fast_slot(fast_rec_raw)) {
            ev_slot->delta = delta;
            ev_slot->method_id = method_id;
            ev_slot->has_delta = true;
          } else {
            if (slow_fast_rec == nullptr) slow_fast_rec = FastRecordRef(fast_rec_raw);
            recent_events.push(LifecycleEvent{
                nullptr,
                slow_fast_rec,
                delta,
                method_id,
                true });
          }
        }
        if (!outcome.fast_console_entries.empty()) {
          append_fast_console_entries(outcome.fast_console_entries);
        }
        if (outcome.has_console_entries) {
          append_drained_console_entries(outcome.get_console_entries());
        }
        const uint64_t duration = record_history ? fast_qpc_elapsed_us(started_qpc) : 0;
        if (outcome.ok && release_error == JSB_VARIANT_CELL_OK && !outcome.has_fallback_js_result) {
          if (record_history) {
            if (auto *res_slot = recent_dispatch_results.try_acquire_fast_slot(fast_rec_raw)) {
              res_slot->duration_usec = duration;
              res_slot->fast_method_id = static_cast<uint8_t>(method_id);
              res_slot->fast_status = outcome.fast_status;
            } else {
              if (slow_fast_rec == nullptr) slow_fast_rec = FastRecordRef(fast_rec_raw);
              recent_dispatch_results.push(LifecycleResult{
                  nullptr,
                  slow_fast_rec,
                  duration,
                  static_cast<uint8_t>(method_id),
                  outcome.fast_status });
            }
          }
          if (const uint32_t clean_seq = v8_backend.peek_memory_sample_seq();
              clean_seq != 0 && clean_seq == last_memory_sample_seq) {
            memory_sample_count += 1;
          } else {
            sample_runtime_memory();
          }
          return;
        }

        bool ok = outcome.ok;
        Variant js_result_var = outcome.get_fallback_js_result();
        if (release_error != JSB_VARIANT_CELL_OK) {
          ok = false;
          Dictionary err_js;
          err_js["ok"] = false;
          err_js["error"] = "variant_cell_release_queue_flush_failed";
          err_js["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
          err_js["message"] = "E_VC2";
#else
          err_js["message"] = "VariantCell release queue failed at a JavaScript safepoint.";
#endif
          js_result_var = err_js;
        }
        if (record_history) {
          if (slow_fast_rec == nullptr) slow_fast_rec = FastRecordRef(fast_rec_raw);
          auto slow_res = std::make_unique<LifecycleResult::SlowFields>();
          slow_res->js_result = js_result_var;
          if (!ok) slow_res->last_error = Variant(v8_backend.get_last_error());
          recent_dispatch_results.push(LifecycleResult{
              std::move(slow_res),
              slow_fast_rec,
              duration,
              static_cast<uint8_t>(method_id),
              ok ? outcome.fast_status : V8Runtime::FastLifecycleStatus::FallbackOrDecoded });
        }
        if (!ok) {
          failed_dispatch_count += 1;
          const Dictionary js_result = js_result_var.get_type() == Variant::DICTIONARY ? Dictionary(js_result_var) : Dictionary();
          Dictionary diagnostic;
          diagnostic["code"] = "runtime.typed_lifecycle.exception";
          diagnostic["severity"] = "error";
          diagnostic["phase"] = "dispatch";
          diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "typed_lifecycle_dispatch_failed")));
          diagnostic[jsb_key_source_path()] = fast_rec_raw->cold->source_path;
          diagnostic["className"] = fast_rec_raw->cold->class_name;
          diagnostic["eventType"] = event_type;
          diagnostic["methodId"] = static_cast<int64_t>(method_id);
          record_runtime_diagnostic(diagnostic);
        }
        sample_runtime_memory();
        return;
      }
    }
  }
  Array typed_args;
  typed_args.push_back(Variant(delta));
  call_typed_lifecycle_internal(resolve_caller_handle(), static_cast<int64_t>(method_id), typed_args, nullptr, cached_fast_rec);
}
#endif

void GodotTSXRuntime::call_typed_lifecycle(
    const String &instance_handle,
    uint32_t method_id,
    const Variant **args,
    int arg_count,
    void *cached_fast_rec,
    const char *ascii_handle,
    uint32_t ascii_handle_len) {
  std::optional<String> lazy_caller_handle;
  const auto resolve_caller_handle = [&]() -> const String & {
    const bool caller_empty =
        *reinterpret_cast<const uintptr_t *>(instance_handle._native_ptr()) == 0 ||
        instance_handle.is_empty();
    if (!caller_empty || ascii_handle == nullptr || ascii_handle_len == 0) {
      return instance_handle;
    }
    if (!lazy_caller_handle.has_value()) {
      lazy_caller_handle.emplace();
      gdextension_interface::string_new_with_latin1_chars_and_len(
          lazy_caller_handle->_native_ptr(), ascii_handle, static_cast<int64_t>(ascii_handle_len));
    }
    return *lazy_caller_handle;
  };
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (initialized && bundle_loaded && active_runtime_backend == &v8_backend &&
      !is_host_js_dispatcher() && !has_debug_breakpoints &&
      !debugger_paused && !debug_step_mode &&
      (method_id == 1 || method_id == 2 || method_id == 3 || method_id == 5 || method_id == 6)) {
    bool args_supported = false;
    bool has_delta = false;
    double delta = 0.0;
    if (method_id == 1 || method_id == 5 || method_id == 6) {
      args_supported = (arg_count == 0);
    } else if (arg_count == 1 && args != nullptr && args[0] != nullptr) {
      const Variant::Type t = args[0]->get_type();
      if (t == Variant::FLOAT || t == Variant::INT) {
        args_supported = true;
        has_delta = true;
        delta = double(*args[0]);
      }
    }
    if (args_supported) {
      auto *cand = static_cast<FastNativeScriptRecord *>(cached_fast_rec);
      FastNativeScriptRecord *fast_rec_raw = nullptr;
      FastRecordRef slow_fast_rec;
      if (cand != nullptr && cand->owner_runtime == this &&
          cand->active_in_map && cand->generation_epoch == fast_records_epoch) {
        fast_rec_raw = cand;
      } else {
        const String &lookup_handle = resolve_caller_handle();
        if (const FastRecordRef *fast_ptr = fast_script_records.getptr(lookup_handle)) {
          slow_fast_rec = *fast_ptr;
          fast_rec_raw = slow_fast_rec.get();
        } else {
          materialize_fast_script_record_for_handle(lookup_handle, cached_fast_rec);
          if (const FastRecordRef *mat_ptr = fast_script_records.getptr(lookup_handle)) {
            slow_fast_rec = *mat_ptr;
            fast_rec_raw = slow_fast_rec.get();
          }
        }
      }
      if (fast_rec_raw != nullptr) {
        const String &event_type = lifecycle_event_type_ref(method_id);
        const bool record_history = should_record_v8_lifecycle_history(false);
        const int64_t started_qpc = record_history ? fast_qpc_now() : 0;
        if (v8_backend.is_debug_hook_enabled()) {
          v8_backend.reset_debug_hook_turn_state();
        }
        V8Runtime::NativeFastLifecycleOutcome outcome;
        if (v8_backend.dispatch_native_typed_lifecycle_fast(
                fast_rec_raw->cold->handle,
                fast_rec_raw->cold->class_name,
                fast_rec_raw->cold->source_path,
                nullptr,
                fast_rec_raw->typed_class_id,
                fast_rec_raw->typed_object_handle,
                fast_rec_raw->plain_source_lines,
                /*register_first=*/false,
                method_id,
                event_type,
                has_delta,
                delta,
                outcome,
                nullptr,
                nullptr,
                &fast_rec_raw->v8_slot_hint,
                nullptr,
                false,
                fast_rec_raw->cold->ascii_handle_len != 0 ? fast_rec_raw->cold->ascii_handle : ascii_handle,
                fast_rec_raw->cold->ascii_handle_len != 0 ? fast_rec_raw->cold->ascii_handle_len : ascii_handle_len)) {
          const GodotTSXVariantCellError release_error =
              typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() == JSB_VARIANT_CELL_OK
                  ? JSB_VARIANT_CELL_OK
                  : flush_variant_cell_releases_at_safepoint();
          dispatch_count += 1;
          if (record_history) {
            if (auto *ev_slot = recent_events.try_acquire_fast_slot(fast_rec_raw)) {
              ev_slot->delta = delta;
              ev_slot->method_id = method_id;
              ev_slot->has_delta = has_delta;
            } else {
              if (slow_fast_rec == nullptr) slow_fast_rec = FastRecordRef(fast_rec_raw);
              recent_events.push(LifecycleEvent{
                  nullptr,
                  slow_fast_rec,
                  delta,
                  method_id,
                  has_delta });
            }
          }
          if (!outcome.fast_console_entries.empty()) {
            append_fast_console_entries(outcome.fast_console_entries);
          }
          if (outcome.has_console_entries) {
            append_drained_console_entries(outcome.get_console_entries());
          }
          const uint64_t duration = record_history ? fast_qpc_elapsed_us(started_qpc) : 0;
          if (outcome.ok && release_error == JSB_VARIANT_CELL_OK && !outcome.has_fallback_js_result) {
            if (record_history) {
              if (auto *res_slot = recent_dispatch_results.try_acquire_fast_slot(fast_rec_raw)) {
                res_slot->duration_usec = duration;
                res_slot->fast_method_id = static_cast<uint8_t>(method_id);
                res_slot->fast_status = outcome.fast_status;
              } else {
                if (slow_fast_rec == nullptr) slow_fast_rec = FastRecordRef(fast_rec_raw);
                recent_dispatch_results.push(LifecycleResult{
                    nullptr,
                    slow_fast_rec,
                    duration,
                    static_cast<uint8_t>(method_id),
                    outcome.fast_status });
              }
            }
            if (const uint32_t clean_seq = v8_backend.peek_memory_sample_seq();
                clean_seq != 0 && clean_seq == last_memory_sample_seq) {
              memory_sample_count += 1;
            } else {
              sample_runtime_memory();
            }
            return;
          }

          bool ok = outcome.ok;
          Variant js_result_var = outcome.get_fallback_js_result();
          if (release_error != JSB_VARIANT_CELL_OK) {
            ok = false;
            Dictionary err_js;
            err_js["ok"] = false;
            err_js["error"] = "variant_cell_release_queue_flush_failed";
            err_js["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
            err_js["message"] = "E_VC2";
#else
            err_js["message"] = "VariantCell release queue failed at a JavaScript safepoint.";
#endif
            js_result_var = err_js;
          }
          if (record_history) {
            if (slow_fast_rec == nullptr) slow_fast_rec = FastRecordRef(fast_rec_raw);
            auto slow_res = std::make_unique<LifecycleResult::SlowFields>();
            slow_res->js_result = js_result_var;
            if (!ok) slow_res->last_error = Variant(v8_backend.get_last_error());
            recent_dispatch_results.push(LifecycleResult{
                std::move(slow_res),
                slow_fast_rec,
                duration,
                static_cast<uint8_t>(method_id),
                ok ? outcome.fast_status : V8Runtime::FastLifecycleStatus::FallbackOrDecoded });
          }
          if (!ok) {
            failed_dispatch_count += 1;
            const Dictionary js_result = js_result_var.get_type() == Variant::DICTIONARY ? Dictionary(js_result_var) : Dictionary();
            Dictionary diagnostic;
            diagnostic["code"] = "runtime.typed_lifecycle.exception";
            diagnostic["severity"] = "error";
            diagnostic["phase"] = "dispatch";
            diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "typed_lifecycle_dispatch_failed")));
            diagnostic[jsb_key_source_path()] = fast_rec_raw->cold->source_path;
            diagnostic["className"] = fast_rec_raw->cold->class_name;
            diagnostic["eventType"] = event_type;
            diagnostic["methodId"] = static_cast<int64_t>(method_id);
            record_runtime_diagnostic(diagnostic);
          }
          sample_runtime_memory();
          return;
        }
      }
    }
  }
#else
  (void)cached_fast_rec;
#endif
  Array typed_args;
  if (args != nullptr && arg_count > 0) {
    for (int index = 0; index < arg_count; index += 1) {
      typed_args.push_back(args[index] != nullptr ? *args[index] : Variant());
    }
  }
  call_typed_lifecycle_internal(resolve_caller_handle(), static_cast<int64_t>(method_id), typed_args, nullptr, cached_fast_rec);
}

bool GodotTSXRuntime::read_exported_field(const String &handle, const StringName &name, Variant::Type type, Variant &out) {
#if GODOTTSX_RUNTIME_VARIANT_V8
  return initialized && bundle_loaded && active_runtime_backend == &v8_backend &&
      v8_backend.read_exported_field(handle, name, type, out);
#else
  return false;
#endif
}

Dictionary GodotTSXRuntime::call_typed_lifecycle(const String &instance_handle, int64_t method_id, const Array &args) {
  Dictionary receipt;
  call_typed_lifecycle_internal(instance_handle, method_id, args, &receipt);
  return receipt;
}

static Dictionary make_lifecycle_event(const String &event_type, int64_t method_id, const Dictionary &payload) {
  Dictionary event;
  event["type"] = event_type;
  event["typedLifecycleMethodId"] = method_id;
  event["payload"] = payload.duplicate(true);
  return event;
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
struct GodotTSXRuntime::SnapshotKeyCache {
  Variant k_handle{ "handle" };
  Variant k_method_id{ "methodId" };
  Variant k_event_type{ "eventType" };
  Variant k_args{ "args" };
  Variant k_type{ "type" };
  Variant k_typed_method_id{ "typedLifecycleMethodId" };
  Variant k_payload{ "payload" };
  Variant k_ok{ "ok" };
  Variant k_value{ "value" };
  Variant k_status{ "status" };
  Variant k_dispatch_result{ "dispatchResult" };
  Variant k_js_result{ "jsResult" };
  Variant k_duration_ms{ "durationMs" };
  Variant k_last_error{ "lastError" };
  Variant v_true{ true };
  String ev_str_unknown{ "godot.behaviour.unknown" };
  std::array<String, 7> ev_strs{
    String(),
    String("godot.behaviour.start"),
    String("godot.behaviour.update"),
    String("godot.behaviour.physics_update"),
    String("godot.behaviour.input"),
    String("godot.behaviour.dispose"),
    String("godot.behaviour.enter_tree"),
  };
  std::array<Variant, 8> status_vars{
    Variant(""),
    Variant("started"),
    Variant("updated"),
    Variant("physics_updated"),
    Variant("exited_tree"),
    Variant("entered_tree"),
    Variant("already_started"),
    Variant("missing_instance"),
  };

  const String &event_type_for(uint32_t mid) const {
    return (mid >= 1 && mid <= 6) ? ev_strs[mid] : ev_str_unknown;
  }
};

Dictionary GodotTSXRuntime::LifecycleEvent::to_dictionary(const SnapshotKeyCache *keys) const {
  const int64_t eff_method_id = slow ? slow->slow_method_id : static_cast<int64_t>(method_id);
  const String eff_event_type = (!slow || slow->event_type.is_empty())
      ? (keys != nullptr
            ? keys->event_type_for(static_cast<uint32_t>(eff_method_id))
            : lifecycle_event_type_for_method_id(static_cast<uint32_t>(eff_method_id)))
      : slow->event_type;
  const String eff_handle = (slow && !slow->handle.is_empty())
      ? slow->handle
      : (fast_record ? fast_record->ensure_handle() : String());
  if (slow && slow->payload.get_type() == Variant::DICTIONARY) {
    const Dictionary p = slow->payload;
    if (!p.is_empty()) {
      return make_lifecycle_event(eff_event_type, eff_method_id, p);
    }
  }
  const Dictionary base_rec = fast_record != nullptr
      ? fast_record->ensure_dictionary()
      : ((slow && slow->record_ref.get_type() == Variant::DICTIONARY) ? Dictionary(slow->record_ref) : Dictionary());
  Dictionary materialized = base_rec.duplicate(true);
  Array args;
  if (has_delta) {
    args.push_back(delta);
  }
  Dictionary event;
  if (keys != nullptr) {
    const Variant v_ev(eff_event_type);
    const Variant v_mid(eff_method_id);
    materialized[keys->k_handle] = eff_handle;
    materialized[keys->k_method_id] = v_mid;
    materialized[keys->k_event_type] = v_ev;
    materialized[keys->k_args] = args;
    event[keys->k_type] = v_ev;
    event[keys->k_typed_method_id] = v_mid;
    event[keys->k_payload] = materialized;
  } else {
    materialized["handle"] = eff_handle;
    materialized["methodId"] = eff_method_id;
    materialized["eventType"] = eff_event_type;
    materialized["args"] = args;
    event["type"] = eff_event_type;
    event["typedLifecycleMethodId"] = eff_method_id;
    event["payload"] = materialized;
  }
  return event;
}
#endif

bool GodotTSXRuntime::should_record_v8_lifecycle_history(bool has_receipt) const noexcept {
#if !GODOTTSX_RUNTIME_VARIANT_V8
  (void)has_receipt;
  return true;
#else
  if (has_receipt || is_host_js_dispatcher() || active_runtime_backend != &v8_backend) {
    return true;
  }
  return has_debug_breakpoints || debugger_paused || debug_step_mode ||
      v8_backend.is_debug_hook_enabled() || v8_backend.has_cdp_ws_client();
#endif
}

bool GodotTSXRuntime::should_record_host_js_signal_history() const noexcept {
  if (!is_host_js_dispatcher()) {
    return true;
  }
  return has_debug_breakpoints || debugger_paused || debug_step_mode;
}

void GodotTSXRuntime::call_typed_delta_lifecycle_compact(
    const String &instance_handle,
    uint32_t method_id,
    double delta) {
#if GODOTTSX_RUNTIME_VARIANT_V8 && !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED)
  if (initialized && bundle_loaded && active_runtime_backend == &v8_backend &&
      !should_record_v8_lifecycle_history(false) &&
      (method_id == 2u || method_id == 3u)) {
    bool pump_timers_now = true;
    if (Engine *engine = Engine::get_singleton()) {
      const uint64_t cur_frame = engine->get_process_frames();
      if (cur_frame == last_compact_timer_pump_frame) {
        pump_timers_now = false;
      } else {
        last_compact_timer_pump_frame = cur_frame;
      }
    }
    Dictionary js_err;
    const int compact_res = v8_backend.try_call_compact_delta_lifecycle(
        instance_handle,
        method_id,
        delta,
        pump_timers_now,
        js_err);
    if (compact_res != 0) {
      const GodotTSXVariantCellError release_error = flush_variant_cell_releases_at_safepoint();
      dispatch_count += 1;
      lifecycle_observations_pending = true;
      if (compact_res > 0 && release_error == JSB_VARIANT_CELL_OK) {
        return;
      }
      if (release_error != JSB_VARIANT_CELL_OK && compact_res > 0) {
        js_err["ok"] = false;
        js_err["error"] = "variant_cell_release_queue_flush_failed";
        js_err["errorCode"] = "variant_cell_release_queue_flush_failed";
#if GODOTTSX_SHIPPING
        js_err["message"] = "E_VC1";
#else
        js_err["message"] = "VariantCell 释放队列在 JavaScript job 边界排空失败。";
#endif
      }
      failed_dispatch_count += 1;
      Dictionary record;
      if (script_records.has(instance_handle) &&
          Variant(script_records[instance_handle]).get_type() == Variant::DICTIONARY) {
        record = script_records[instance_handle];
      }
      Dictionary diagnostic;
      diagnostic["code"] = "runtime.typed_lifecycle.exception";
      diagnostic["severity"] = "error";
      diagnostic["phase"] = "dispatch";
      diagnostic["message"] = String(js_err.get("message", js_err.get("errorCode", "typed_lifecycle_dispatch_failed")));
      diagnostic[jsb_key_source_path()] = String(record.get(jsb_key_source_path(), ""));
      diagnostic["className"] = String(record.get("className", ""));
      diagnostic["eventType"] = lifecycle_event_type_for_method_id(method_id);
      diagnostic["methodId"] = static_cast<int64_t>(method_id);
      record_runtime_diagnostic(diagnostic);
      return;
    }
  }
#endif
  Array typed_args;
  typed_args.push_back(Variant(delta));
  call_typed_lifecycle_internal(instance_handle, static_cast<int64_t>(method_id), typed_args, nullptr);
}

void GodotTSXRuntime::call_typed_lifecycle_internal(const String &instance_handle,
    int64_t method_id, const Array &args, Dictionary *receipt, void *cached_fast_rec) {
  const bool typed_input = method_id == 4 && args.size() == 1 && args[0].get_type() == Variant::OBJECT;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (!script_records.has(instance_handle)) {
    materialize_fast_script_record_for_handle(instance_handle, cached_fast_rec);
  }
#else
  (void)cached_fast_rec;
#endif
  const bool record_history = should_record_v8_lifecycle_history(receipt != nullptr);
  const uint64_t started = record_history ? Time::get_singleton()->get_ticks_usec() : uint64_t(0);
  const String event_type = lifecycle_event_type_for_method_id(static_cast<uint32_t>(method_id));
  dispatch_count += 1;

  Dictionary payload;
  if (script_records.has(instance_handle) && Variant(script_records[instance_handle]).get_type() == Variant::DICTIONARY) {
    Dictionary record = script_records[instance_handle];
    payload = record.duplicate(true);
  }
  payload["handle"] = instance_handle;
  payload["methodId"] = method_id;
  payload["eventType"] = event_type;
  payload["args"] = args.duplicate(true);

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  const bool defer_history = record_history && receipt == nullptr && !is_host_js_dispatcher();
  if (defer_history) {
    auto slow_ev = std::make_unique<LifecycleEvent::SlowFields>();
    slow_ev->slow_method_id = method_id;
    slow_ev->event_type = event_type;
    slow_ev->payload = payload;
    recent_events.push(LifecycleEvent{ std::move(slow_ev), FastRecordRef(), 0.0, 0u, false });
  } else
#endif
  if (record_history) {
    recent_events.push(make_lifecycle_event(event_type, method_id, payload));
  }

  if (!bundle_loaded) {
    failed_dispatch_count += 1;
    if (receipt != nullptr) {
      *receipt = make_dispatch_error("bundle_not_loaded", "Bundle manifest has not been loaded.", payload);
    }
    return;
  }

  if (is_host_js_dispatcher()) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    // Reentrant cleanup during history insertion may have changed the dispatcher.
    if (defer_history) payload = payload.duplicate();
#endif
    std::vector<uint64_t> transient_handles;
    if (method_id == 2 && args.size() > 0) {
      payload["delta"] = args[0];
    } else if (method_id == 3 && args.size() > 0) {
      payload["delta"] = args[0];
    } else if (method_id == 4 && args.size() > 0) {
      const Variant serialized_event =
          serialize_host_js_event_value(args[0], transient_handles, 0);
      payload["event"] = serialized_event;
      Array host_args;
      host_args.push_back(serialized_event);
      payload["args"] = host_args;
    }
    if (!emit_web_ts_lifecycle_event(event_type, payload)) {
      release_transient_host_js_event_handles(transient_handles);
    }
    Dictionary js_result;
    js_result["ok"] = true;
    js_result["status"] = "dispatched";
    js_result["dispatcherBackend"] = dispatcher_backend;
    js_result["runtimeKind"] = "minigame-host";
    const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
    Dictionary dispatch_result = make_dispatch_ok(event_type, payload, js_result, duration);
    recent_dispatch_results.push(dispatch_result);
    if (receipt != nullptr) *receipt = dispatch_result;
    return;
  }

#if !GODOTTSX_SHIPPING
  if (record_history) {
    set_runtime_global_json_at_safepoint("__godottsxNativeDebugState",
        make_debug_probe_state(event_type, payload), /*script_instance_data=*/true);
    runtime_backend().reset_debug_hook_turn_state();
  }
#endif
  Dictionary js_result = call_runtime_function_at_safepoint(JSB_OBF_GD_STR("__godottsxNativeDispatchTypedLifecycle", 0x58a2b304u),
      payload, /*script_instance_data=*/true, /*native_lifecycle=*/receipt == nullptr && !typed_input,
      nullptr, typed_input ? &args[0] : nullptr);
#if GODOTTSX_RUNTIME_VARIANT_V8 && !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED)
  const bool defer_observations = receipt == nullptr && active_runtime_backend == &v8_backend;
  if (defer_observations) lifecycle_observations_pending = true;
#else
  constexpr bool defer_observations = false;
#endif
  if (!defer_observations) collect_console_entries();

  const uint64_t duration = record_history ? (Time::get_singleton()->get_ticks_usec() - started) : uint64_t(0);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (defer_history) {
    auto slow_res = std::make_unique<LifecycleResult::SlowFields>();
    slow_res->event_type = event_type;
    slow_res->handle = instance_handle;
    slow_res->js_result = js_result;
    slow_res->last_error = runtime_backend().get_last_error();
    recent_dispatch_results.push(LifecycleResult{
        std::move(slow_res), FastRecordRef(), duration });
  } else
#endif
  if (record_history) {
    Dictionary dispatch_result = make_dispatch_ok(event_type, payload, js_result, duration);
    recent_dispatch_results.push(dispatch_result);
    if (receipt != nullptr) *receipt = dispatch_result;
  }

  const bool js_ok = !js_result.has("ok") || bool(Variant(js_result["ok"]));
  if (!js_ok) {
    failed_dispatch_count += 1;
    Dictionary diagnostic;
    diagnostic["code"] = "runtime.typed_lifecycle.exception";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "dispatch";
    diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "typed_lifecycle_dispatch_failed")));
    diagnostic[jsb_key_source_path()] = String(payload.get(jsb_key_source_path(), ""));
    diagnostic["className"] = String(payload.get("className", ""));
    diagnostic["eventType"] = event_type;
    diagnostic["methodId"] = method_id;
    record_runtime_diagnostic(diagnostic);
  }
  if (!defer_observations) sample_runtime_memory();
}

Dictionary GodotTSXRuntime::reload_bundle() {
  Dictionary manifest = loaded_bundle_manifest.duplicate(true);
  if (manifest.is_empty()) {
    return make_dispatch_error(
        "bundle_manifest_missing",
        "Cannot reload without a committed manifest.",
        Dictionary());
  }
  if (!loaded_bundle_manifest_path.is_empty() && !manifest.has(jsb_key_manifest_path())) {
    manifest[jsb_key_manifest_path()] = loaded_bundle_manifest_path;
  }
  Dictionary result = reload_bundle_transaction(manifest, "runtime.backend.reload");
  if (hot_reload_watch_enabled) {
    (void)refresh_hot_reload_watch_mtimes();
  }
  return result;
}

Dictionary GodotTSXRuntime::preflight_reload_records(
    const Dictionary &records,
    Array &out_sorted_handles) const {
  out_sorted_handles = records.keys();
  out_sorted_handles.sort();
  for (int64_t index = 0;
       index < out_sorted_handles.size();
       index += 1) {
    const String handle = String(out_sorted_handles[index]);
    if (!records.has(handle) ||
        Variant(records[handle]).get_type() != Variant::DICTIONARY) {
      Dictionary details;
      details["handle"] = handle;
      return make_dispatch_error(
          "runtime_reload_record_invalid",
          "Cannot reload an invalid script record.",
          details);
    }
    const Dictionary record = records[handle];
    const Variant object_ref_value = record.get("object", Dictionary());
    if (object_ref_value.get_type() != Variant::DICTIONARY) {
      continue;
    }
    const Dictionary object_ref = object_ref_value;
    if (!bool(Variant(object_ref.get(
            JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u),
            false)))) {
      continue;
    }
    if (payload_store.resolve_object(handle) == nullptr) {
      Dictionary details;
      details["handle"] = handle;
      details["className"] = String(record.get("className", ""));
      return make_dispatch_error(
          "runtime_reload_object_disposed",
          "Cannot reload a script instance whose external Godot Object was disposed.",
          details);
    }
  }
  Dictionary result;
  result["ok"] = true;
  result["recordCount"] = int64_t(out_sorted_handles.size());
  return result;
}

Dictionary GodotTSXRuntime::restore_reload_records(
    const Dictionary &records,
    const Array &sorted_handles,
    const String &phase,
    Dictionary &out_staged_records) {
  out_staged_records.clear();
  Array restored_node_handles;
  int64_t restored_instance_count = 0;
  for (int64_t index = 0; index < sorted_handles.size(); index += 1) {
    const String handle = String(sorted_handles[index]);
    if (!records.has(handle) ||
        Variant(records[handle]).get_type() != Variant::DICTIONARY) {
      Dictionary details;
      details["handle"] = handle;
      details["failureStage"] = phase + String(".record");
      return make_dispatch_error(
          "runtime_reload_record_invalid",
          "Cannot restore an invalid script record.",
          details);
    }

    Dictionary record = Dictionary(records[handle]).duplicate(true);
    Node *owner_node = nullptr;
    const Variant object_ref_value = record.get("object", Dictionary());
    if (object_ref_value.get_type() == Variant::DICTIONARY) {
      const Dictionary previous_object_ref = object_ref_value;
      if (bool(Variant(previous_object_ref.get(
              JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u),
              false)))) {
#if GODOTTSX_ENABLE_TEST_PROBES
        if (phase == "candidate" &&
            should_inject_reload_failure(
                "candidate-object-rebind",
                index)) {
          Dictionary details;
          details["handle"] = handle;
          details["failureStage"] =
              "candidate.object-rebind";
          details["failureOrdinal"] = index;
          return make_dispatch_error(
              "runtime_reload_probe_object_rebind_failed",
              "Injected candidate Object rebind failure.",
              details);
        }
#endif
        Object *object = payload_store.resolve_object(handle);
        if (object == nullptr) {
          Dictionary details;
          details["handle"] = handle;
          details["className"] =
              String(record.get("className", ""));
          details["failureStage"] = phase + String(".object-resolve");
          return make_dispatch_error(
              "runtime_reload_object_disposed",
              "Cannot restore a script instance whose external Godot Object was disposed.",
              details);
        }
        Dictionary external_result = register_external_object(
            handle,
            object,
            String(record.get("className", "")));
        if (!bool(Variant(external_result.get("ok", false))) ||
            Variant(external_result.get("value", Dictionary())).get_type() !=
                Variant::DICTIONARY) {
          external_result["failureStage"] =
              phase + String(".object-rebind");
          external_result["handle"] = handle;
          return make_dispatch_error(
              "runtime_reload_object_rebind_failed",
              "Cannot rebuild a typed Object handle during Runtime reload.",
              external_result);
        }
        record["object"] = external_result["value"];
        owner_node = Object::cast_to<Node>(object);
      }
    }

#if GODOTTSX_ENABLE_TEST_PROBES
    if (phase == "candidate" &&
        should_inject_reload_failure(
            "candidate-instance-restore",
            index)) {
      Dictionary details;
      details["handle"] = handle;
      details["failureStage"] = "candidate.instance-restore";
      details["failureOrdinal"] = index;
      return make_dispatch_error(
          "runtime_reload_probe_instance_restore_failed",
          "Injected candidate TS instance restore failure.",
          details);
    }
#endif

    Dictionary registration = record.duplicate();
    if (owner_node != nullptr) {
      registration["runtimeInTree"] = owner_node->is_inside_tree();
      restored_node_handles.push_back(handle);
    }
    Dictionary register_result = register_ts_instance_internal(registration, false);
    if (!bool(Variant(register_result.get("ok", false)))) {
      register_result["failureStage"] =
          phase + String(".instance-restore");
      register_result["handle"] = handle;
      return make_dispatch_error(
          "runtime_reload_instance_restore_failed",
          "Cannot restore a TS instance after Runtime reload.",
          register_result);
    }
    out_staged_records[handle] = record;
    restored_instance_count += 1;
  }

  // 先完成所有原生对象重绑，让同步恢复钩子看到完整的候选实例集合。
  if (!restored_node_handles.is_empty()) {
    Dictionary payload;
    payload["handles"] = restored_node_handles;
    const Dictionary restore_result = call_runtime_function_at_safepoint(
        JSB_OBF_GD_STR("__godottsxNativeRestoreBehaviourState", 0x58a2b305u), payload);
    if (!bool(Variant(restore_result.get("ok", false)))) {
      Dictionary details;
      details["failureStage"] = phase + String(".instance-rehydrate");
      details["jsResult"] = restore_result;
      return make_dispatch_error(
          "runtime_reload_instance_restore_failed",
          "Cannot rehydrate a TS instance after Runtime reload.",
          details);
    }
  }

  Dictionary result;
  result["ok"] = true;
  result["phase"] = phase;
  result["restoredInstanceCount"] = restored_instance_count;
  return result;
}

Dictionary GodotTSXRuntime::teardown_reload_session() {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  flush_buffered_v8_console_entries();
#endif
  teardown_backend_session();
  release_backend_payload_handles();
  bundle_loaded = false;
  initialized = false;
  Dictionary result = last_backend_session_teardown.duplicate(true);
  if (!result.has("ok")) {
    result["ok"] = false;
    result["errorCode"] =
        "JSB_NATIVE_VARIANT_BACKEND_SESSION_TEARDOWN_FAILED";
  }
  return result;
}

Dictionary GodotTSXRuntime::finish_reload_transaction(
    const Dictionary &result,
    const String &state) {
  reload_transaction_state = state;
  reload_in_progress = false;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  loaded_bundle_manifest_path = String(loaded_bundle_manifest.get(jsb_key_manifest_path(), ""));
  sync_fast_script_records_from_dictionary();
#endif
  Dictionary normalized = result.duplicate(true);
  normalized["reloadState"] = state;
  normalized["reloadInProgress"] = false;
  normalized["reloadCount"] = int64_t(reload_count);
  normalized["reloadFailureCount"] = int64_t(reload_failure_count);
  normalized["reloadRollbackCount"] = int64_t(reload_rollback_count);
  if (!normalized.has("runtimeReady")) {
    normalized["runtimeReady"] = initialized && bundle_loaded;
  }
  last_reload_result = normalized.duplicate(true);
  return normalized;
}

Dictionary GodotTSXRuntime::reload_bundle_transaction(
    const Dictionary &candidate_manifest,
    const String &success_code) {
  if (reject_v8_session_mutation("reload_bundle_transaction")) {
    return make_dispatch_error("runtime_session_busy", "V8 execution must return before reload.", Dictionary());
  }
  if (reload_in_progress) {
    return make_dispatch_error(
        "runtime_reload_reentrant",
        "A Runtime reload transaction is already in progress.",
        Dictionary());
  }
  if (candidate_manifest.is_empty() ||
      committed_bundle_source_image.is_empty()) {
    return make_dispatch_error(
        "runtime_reload_source_image_missing",
        "Cannot reload without a committed manifest and source image.",
        Dictionary());
  }

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  materialize_fast_script_records();
#endif
  const Dictionary previous_manifest =
      loaded_bundle_manifest.duplicate(true);
  const Dictionary previous_source_image =
      duplicate_bundle_source_image(committed_bundle_source_image);
  const Dictionary previous_records = script_records.duplicate(true);
  const bool previous_runtime_ready = initialized && bundle_loaded;

  reload_in_progress = true;
  reload_transaction_state = "preflight";

  Array sorted_handles;
  Dictionary preflight_result = preflight_reload_records(
      previous_records,
      sorted_handles);
  if (!bool(Variant(preflight_result.get("ok", false)))) {
    reload_failure_count += 1;
    preflight_result["candidateFailureStage"] = "preflight.records";
    preflight_result["preflightRejected"] = true;
    preflight_result["rolledBack"] = false;
    preflight_result["runtimeReady"] = previous_runtime_ready;
    return finish_reload_transaction(
        preflight_result,
        previous_runtime_ready ? String("ready")
                               : String("recovery-required"));
  }

  Dictionary prepare_result = prepare_bundle_source_image(candidate_manifest);
  Dictionary candidate_source_image;
  Dictionary candidate_failure;
  String candidate_failure_stage;
  if (!bool(Variant(prepare_result.get("ok", false))) ||
      Variant(prepare_result.get("image", Dictionary())).get_type() !=
          Variant::DICTIONARY) {
    candidate_failure = prepare_result.duplicate(true);
    candidate_failure_stage = "preflight.source-image";
    if (previous_runtime_ready) {
      reload_failure_count += 1;
      candidate_failure["candidateFailureStage"] =
          candidate_failure_stage;
      candidate_failure["preflightRejected"] = true;
      candidate_failure["rolledBack"] = false;
      candidate_failure["runtimeReady"] = true;
      return finish_reload_transaction(candidate_failure, "ready");
    }
  } else {
    candidate_source_image =
        duplicate_bundle_source_image(Dictionary(prepare_result["image"]));
  }

  const auto rollback = [&](Dictionary failure,
                            const String &failure_stage) -> Dictionary {
    reload_transaction_state = "rolling-back";
    Dictionary candidate_teardown = teardown_reload_session();
    if (!bool(Variant(candidate_teardown.get("ok", false)))) {
      failure["candidateFailureStage"] = failure_stage;
      failure["candidateTeardown"] = candidate_teardown;
      failure["rollbackErrorCode"] =
          "runtime_reload_candidate_teardown_failed";
      failure["rolledBack"] = false;
      failure["runtimeReady"] = false;
      loaded_bundle_manifest = previous_manifest.duplicate(true);
      committed_bundle_source_image =
          duplicate_bundle_source_image(previous_source_image);
      script_records = previous_records.duplicate(true);
      return finish_reload_transaction(
          failure,
          "recovery-required");
    }

    loaded_bundle_manifest = previous_manifest.duplicate(true);
    script_records = previous_records.duplicate(true);
    Dictionary rollback_source_image;
    Dictionary rollback_load_result;
#if GODOTTSX_ENABLE_TEST_PROBES
    if (reload_probe_fail_rollback) {
      rollback_load_result = make_dispatch_error(
          "runtime_reload_probe_rollback_load_failed",
          "Injected rollback bundle load failure.",
          Dictionary());
    } else {
#endif
      rollback_load_result = load_bundle_manifest_internal(
          previous_manifest,
          previous_source_image,
          rollback_source_image);
#if GODOTTSX_ENABLE_TEST_PROBES
    }
#endif

    Dictionary rollback_staged_records;
    Dictionary rollback_restore_result;
    if (bool(Variant(rollback_load_result.get("ok", false)))) {
      rollback_restore_result = restore_reload_records(
          previous_records,
          sorted_handles,
          "rollback",
          rollback_staged_records);
    } else {
      rollback_restore_result = rollback_load_result.duplicate(true);
    }

    if (bool(Variant(rollback_load_result.get("ok", false))) &&
        bool(Variant(rollback_restore_result.get("ok", false)))) {
      script_records = rollback_staged_records.duplicate(true);
      committed_bundle_source_image =
          duplicate_bundle_source_image(previous_source_image);
      reload_rollback_count += 1;
      failure["candidateFailureStage"] = failure_stage;
      failure["rolledBack"] = true;
      failure["runtimeReady"] = true;
      failure["rollbackRestoredInstanceCount"] = int64_t(
          rollback_restore_result.get("restoredInstanceCount", 0));
      failure["rollbackBundleName"] = bundle_name;
      return finish_reload_transaction(failure, "ready");
    }

    Dictionary rollback_teardown = teardown_reload_session();
    loaded_bundle_manifest = previous_manifest.duplicate(true);
    committed_bundle_source_image =
        duplicate_bundle_source_image(previous_source_image);
    script_records = previous_records.duplicate(true);
    failure["candidateFailureStage"] = failure_stage;
    failure["rolledBack"] = false;
    failure["runtimeReady"] = false;
    failure["rollbackError"] =
        rollback_restore_result.duplicate(true);
    failure["rollbackTeardown"] = rollback_teardown;
    return finish_reload_transaction(
        failure,
        "recovery-required");
  };

  if (!candidate_failure.is_empty()) {
    reload_failure_count += 1;
    return rollback(candidate_failure, candidate_failure_stage);
  }

  reload_transaction_state = "candidate-loading";
  Dictionary teardown_result = teardown_reload_session();
  if (!bool(Variant(teardown_result.get("ok", false)))) {
    reload_failure_count += 1;
    Dictionary failure = make_dispatch_error(
        "runtime_reload_teardown_failed",
        "Cannot close the committed Runtime session before reload.",
        teardown_result);
    failure["candidateFailureStage"] = "candidate.teardown";
    failure["rolledBack"] = false;
    failure["runtimeReady"] = false;
    loaded_bundle_manifest = previous_manifest.duplicate(true);
    committed_bundle_source_image =
        duplicate_bundle_source_image(previous_source_image);
    script_records = previous_records.duplicate(true);
    return finish_reload_transaction(
        failure,
        "recovery-required");
  }

  Dictionary loaded_source_image;
  Dictionary candidate_load_result = load_bundle_manifest_internal(
      candidate_manifest,
      candidate_source_image,
      loaded_source_image);
#if GODOTTSX_ENABLE_TEST_PROBES
  if (bool(Variant(candidate_load_result.get("ok", false))) &&
      should_inject_reload_failure(
          "candidate-bundle-load",
          0)) {
    candidate_load_result = make_dispatch_error(
        "runtime_reload_probe_candidate_bundle_load_failed",
        "Injected candidate bundle load failure.",
        Dictionary());
  }
#endif
  if (!bool(Variant(candidate_load_result.get("ok", false)))) {
    reload_failure_count += 1;
    return rollback(
        candidate_load_result,
        "candidate.bundle-load");
  }

  reload_transaction_state = "candidate-restoring";
  Dictionary staged_records;
  Dictionary candidate_restore_result = restore_reload_records(
      previous_records,
      sorted_handles,
      "candidate",
      staged_records);
  if (!bool(Variant(candidate_restore_result.get("ok", false)))) {
    reload_failure_count += 1;
    const Dictionary payload =
        Dictionary(candidate_restore_result.get("payload", Dictionary()));
    const String failure_stage = String(payload.get(
        "failureStage",
        "candidate.instance-restore"));
    return rollback(candidate_restore_result, failure_stage);
  }

  script_records = staged_records.duplicate(true);
  committed_bundle_source_image =
      duplicate_bundle_source_image(loaded_source_image);
  reload_count += 1;
  last_reload_unix_ms = Time::get_singleton()->get_ticks_msec();

  Dictionary result;
  result["ok"] = true;
  result["code"] = success_code;
  result["bundleName"] = bundle_name;
  result["engine"] = requested_runtime_engine;
  result["backend"] = select_runtime_backend();
  result["restoredInstanceCount"] = int64_t(
      candidate_restore_result.get("restoredInstanceCount", 0));
  result["rolledBack"] = false;
  result["runtimeReady"] = true;
  result["sourceImageSchema"] = String(
      committed_bundle_source_image.get("schema", ""));
  result["sourceImageMode"] = String(
      committed_bundle_source_image.get("mode", ""));
  result["sourceImageSourceCount"] = int64_t(
      committed_bundle_source_image.get("sourceCount", 0));
  return finish_reload_transaction(result, "ready");
}

Dictionary GodotTSXRuntime::get_runtime_snapshot() const {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  flush_buffered_v8_console_entries();
  const SnapshotKeyCache snapshot_keys;
#endif
  Dictionary snapshot;
  snapshot["backend"] = select_runtime_backend();
  snapshot["initialized"] = initialized;
  snapshot["bundleName"] = bundle_name;
  snapshot["instanceCount"] = instance_count;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  snapshot["recentEvents"] = recent_events.snapshot(&snapshot_keys);
  snapshot["recentDispatchResults"] = recent_dispatch_results.snapshot(&snapshot_keys);
#else
  snapshot["recentEvents"] = recent_events.snapshot();
  snapshot["recentDispatchResults"] = recent_dispatch_results.snapshot();
#endif
  snapshot["recentDiagnostics"] = recent_diagnostics.duplicate(true);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  snapshot["recentConsoleEntries"] = recent_console_entries.snapshot();
  snapshot["commercialScriptDiagnostics"] = commercial_script_diagnostics.snapshot();
#else
  snapshot["recentConsoleEntries"] = recent_console_entries.duplicate(true);
  snapshot["commercialScriptDiagnostics"] = commercial_script_diagnostics.duplicate(true);
#endif
  snapshot["loadedBundleManifest"] = loaded_bundle_manifest.duplicate(true);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  Dictionary snapshot_script_records = script_records.duplicate(true);
  auto build_transient_fast_record = [](const FastNativeScriptRecord &r) -> Dictionary {
    const auto &c = *r.cold;
    if (c.dict_materialized && c.record_ref) {
      return c.record_ref->duplicate(true);
    }
    const String &mat_handle = r.ensure_handle();
    if (c.node_path.is_empty() && c.owner_object_id.is_valid()) {
      if (Object *obj = ObjectDB::get_instance(static_cast<uint64_t>(c.owner_object_id))) {
        if (Node *n = Object::cast_to<Node>(obj)) {
          if (n->is_inside_tree()) {
            c.node_path = String(n->get_path());
          }
        }
      }
    }
    Dictionary object_ref;
    object_ref["__godotType"] = "ObjectRef";
    object_ref["handle"] = c.payload_object_handle.is_empty() ? mat_handle : c.payload_object_handle;
    object_ref["type"] = c.class_name;
    object_ref["className"] = c.class_name;
    object_ref["valid"] = true;
    object_ref["ok"] = true;
    if (c.owner_object_id.is_valid()) {
      object_ref["objectId"] = static_cast<int64_t>(static_cast<uint64_t>(c.owner_object_id));
    }
    object_ref[JSB_OBF_GD_STR("typedClassId", 0x31a2b304u)] = static_cast<int64_t>(r.typed_class_id);
    object_ref[JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u)] = r.typed_object_handle != 0
        ? static_cast<int64_t>(r.typed_object_handle)
        : static_cast<int64_t>((static_cast<uint64_t>(c.owner_object_id) & 0x7FFFFFFFull) | 1ull);
    object_ref[JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u)] = true;
    object_ref["dispatcherContract"] = JSB_OBF_GD_STR("native-typed-binding", 0x31a2b302u);

    Dictionary rec;
    rec["handle"] = mat_handle;
    rec["className"] = c.class_name;
    rec[JSB_OBF_GD_STR("manifestPath", 0x31a2b30du)] = c.manifest_path;
    rec[JSB_OBF_GD_STR("sourcePath", 0x31a2b30bu)] = c.source_path;
    rec["owner"] = c.owner;
    rec["nodePath"] = c.node_path;
    rec["object"] = object_ref;
    if (c.has_source_member_lines && !c.source_member_lines.is_empty()) {
      rec["sourceMemberLines"] = c.source_member_lines.duplicate(true);
    }
    return rec;
  };
  for (const KeyValue<String, FastRecordRef> &kv : fast_script_records) {
    if (kv.value && kv.value->active_in_map && !snapshot_script_records.has(kv.key)) {
      snapshot_script_records[kv.key] = build_transient_fast_record(*kv.value.get());
    }
  }
  if (const RuntimeFastSlotTable *tbl = find_runtime_fast_slot_table(this);
      tbl != nullptr && tbl->active_count != 0) {
    for (size_t i = 0; i < tbl->slots.size(); ++i) {
      if (const void *raw = tbl->slots[i]) {
        const auto *rec = static_cast<const FastNativeScriptRecord *>(raw);
        if (rec->active_in_map) {
          const String &rec_handle = rec->ensure_handle();
          if (!snapshot_script_records.has(rec_handle)) {
            snapshot_script_records[rec_handle] = build_transient_fast_record(*rec);
          }
        }
      }
    }
  }
  snapshot["scriptRecords"] = snapshot_script_records;
#else
  snapshot["scriptRecords"] = script_records.duplicate(true);
#endif
  snapshot["reloadState"] = reload_transaction_state;
  snapshot["reloadInProgress"] = reload_in_progress;
  snapshot["reloadFailureCount"] = int64_t(reload_failure_count);
  snapshot["reloadRollbackCount"] = int64_t(reload_rollback_count);
  snapshot["lastReloadResult"] = last_reload_result.duplicate(true);
  Dictionary source_image_summary;
  source_image_summary["schema"] = String(
      committed_bundle_source_image.get("schema", ""));
  source_image_summary["mode"] = String(
      committed_bundle_source_image.get("mode", ""));
  source_image_summary["sourceCount"] = int64_t(
      committed_bundle_source_image.get("sourceCount", 0));
  source_image_summary["sourceMapCount"] = int64_t(
      committed_bundle_source_image.get("sourceMapCount", 0));
  source_image_summary["available"] =
      !committed_bundle_source_image.is_empty();
  snapshot["committedBundleSourceImage"] = source_image_summary;
  snapshot["debugBreakpoints"] = debug_breakpoints.duplicate(true);
  snapshot["recentDebugHits"] = recent_debug_hits.duplicate(true);
  snapshot["debuggerPaused"] = debugger_paused;
  snapshot["stepMode"] = debug_step_mode;
  snapshot["pauseReason"] = debug_pause_reason.duplicate(true);
  snapshot["dispatcherBackend"] = dispatcher_backend;
  snapshot["dispatcherStats"] = make_dispatcher_stats();
  Dictionary quickjs_stats = runtime_backend().get_runtime_stats();
  snapshot["quickjsVmDebugHook"] = quickjs_stats.get("quickjsVmDebugHook", Dictionary());
  return snapshot;
}

#if !GODOTTSX_SHIPPING
Dictionary GodotTSXRuntime::compile_v8_module_bytecode(const String &module_source, const String &module_id) {
  Dictionary result;
  if (!initialized || active_runtime_backend != &v8_backend) {
    result["ok"] = false;
    result["errorCode"] = "bytecode_compiler_requires_initialized_v8_runtime";
    result["message"] = "Initialize V8 runtime before compiling module bytecode.";
    return result;
  }
  return v8_backend.compile_module_bytecode(module_source, module_id);
}

int64_t GodotTSXRuntime::get_v8_cached_data_version_tag() const {
  return static_cast<int64_t>(v8_backend.get_cached_data_version_tag());
}
#endif

Dictionary GodotTSXRuntime::debug_snapshot() const {
  return get_runtime_snapshot();
}

void GodotTSXRuntime::set_language_managed_runtime(bool enabled) {
  language_managed_runtime = enabled;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (enabled) {
    note_confirmed_at_canonical_main_path(this);
  }
#endif
}

void GodotTSXRuntime::tick_language_frame() {
  if (!initialized) return;
#if GODOTTSX_SHIPPING
  if (godottsx_periodic_shipping_security_tick()) {
    dispose_runtime();
    return;
  }
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
#if GODOTTSX_PUBLIC_GDEXTENSION
  // 语言运行时可能先于主循环创建。场景树可用后补登记，节点集才能订阅移除通知。
  if (watched_scene_tree_owner == nullptr) attach_watched_scene_tree();
#endif
  if (bundle_loaded && active_runtime_backend == &v8_backend &&
      !cached_is_host_js_dispatcher &&
      !v8_backend.is_cdp_server_active() &&
      !hot_reload_watch_enabled &&
      !v8_backend.has_pending_worker_completions() &&
      (!v8_backend.has_pending_session_timers() || !v8_backend.has_due_session_timers())) {
    return;
  }
  on_process_notification();
#else
  _process(0.0);
#endif
}

Dictionary GodotTSXRuntime::start_cdp_inspector(int32_t port, const String &host, bool wait_for_debugger) {
  Dictionary result;
#if GODOTTSX_SHIPPING
  (void)port;
  (void)host;
  (void)wait_for_debugger;
  result["ok"] = false;
  result["errorCode"] = "disabled_in_shipping_build";
  return result;
#else
  if (!initialized || active_runtime_backend != &v8_backend) {
    result["ok"] = false;
    result["errorCode"] = "cdp_inspector_requires_initialized_v8_runtime";
    return result;
  }
  const bool started = v8_backend.start_cdp_server(port, host, wait_for_debugger);
  Dictionary status = v8_backend.get_cdp_server_status();
  status["ok"] = started;
  if (!started) {
    status["errorCode"] = "cdp_inspector_listen_failed";
  } else {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    refresh_runtime_process_mode();
#else
    set_process(true);
#endif
  }
  return status;
#endif
}

Dictionary GodotTSXRuntime::stop_cdp_inspector() {
  if (active_runtime_backend == &v8_backend) {
    v8_backend.stop_cdp_server();
  }
  Dictionary result;
  result["ok"] = true;
  result["active"] = false;
  return result;
}

Dictionary GodotTSXRuntime::get_cdp_inspector_status() const {
  if (active_runtime_backend == &v8_backend) {
    Dictionary status = v8_backend.get_cdp_server_status();
    status["ok"] = true;
    return status;
  }
  Dictionary status;
  status["ok"] = true;
  status["active"] = false;
  return status;
}

String GodotTSXRuntime::resolve_hot_reload_entry_path(
    const Dictionary &manifest,
    const String &manifest_path) const {
  const String entry = String(manifest.get("entry", "")).strip_edges();
  if (entry.is_empty()) {
    return String();
  }
  if (entry.begins_with("res://") ||
      entry.begins_with("user://") ||
      entry.begins_with("/") ||
      (entry.length() >= 2 && entry[1] == ':')) {
    return entry;
  }
  const String base_dir = manifest_path.get_base_dir();
  return base_dir.is_empty() ? entry : base_dir.path_join(entry);
}

static String resolve_hot_reload_module_path(const String &mod, const String &base_dir) {
  if (mod.is_empty()) {
    return String();
  }
  if (mod.begins_with("res://") || mod.begins_with("user://") || mod.begins_with("/") ||
      (mod.length() >= 2 && mod[1] == ':')) {
    return mod;
  }
  return base_dir.is_empty() ? mod : base_dir.path_join(mod);
}

static Dictionary collect_hot_reload_module_stamps(
    const Dictionary &manifest,
    const String &manifest_path) {
  Dictionary stamps;
  if (!manifest.has("modules") || Variant(manifest["modules"]).get_type() != Variant::ARRAY) {
    return stamps;
  }
  const String base_dir = manifest_path.get_base_dir();
  const Array modules = manifest["modules"];
  for (int64_t i = 0; i < modules.size(); i += 1) {
    const String mod = String(modules[i]).strip_edges();
    if (mod.is_empty()) {
      continue;
    }
    const String resolved = resolve_hot_reload_module_path(mod, base_dir);
    if (!resolved.is_empty() && FileAccess::file_exists(resolved)) {
      const uint64_t mod_mtime = FileAccess::get_modified_time(resolved);
      if (mod_mtime != 0) {
        stamps[mod] = int64_t(mod_mtime);
      }
    }
  }
  return stamps;
}

static uint64_t compute_hot_reload_sources_stamp(
    const Dictionary &manifest,
    const String &manifest_path,
    const String &entry_path) {
  uint64_t stamp = 1469598103934665603ULL;
  auto mix_u64 = [&stamp](uint64_t value) {
    stamp ^= value;
    stamp *= 1099511628211ULL;
  };
  if (!entry_path.is_empty() && FileAccess::file_exists(entry_path)) {
    const uint64_t mtime = FileAccess::get_modified_time(entry_path);
    if (mtime != 0) {
      mix_u64(mtime);
    }
  }
  if (manifest.has("modules") && Variant(manifest["modules"]).get_type() == Variant::ARRAY) {
    const String base_dir = manifest_path.get_base_dir();
    const Array modules = manifest["modules"];
    for (int64_t i = 0; i < modules.size(); i += 1) {
      const String mod = String(modules[i]).strip_edges();
      if (mod.is_empty()) {
        continue;
      }
      const String resolved = resolve_hot_reload_module_path(mod, base_dir);
      if (!resolved.is_empty() && FileAccess::file_exists(resolved)) {
        const uint64_t mod_mtime = FileAccess::get_modified_time(resolved);
        if (mod_mtime != 0) {
          mix_u64(uint64_t(i + 1) * 1315423911ULL ^ mod_mtime);
        }
      }
    }
  }
  return stamp;
}

Dictionary GodotTSXRuntime::refresh_hot_reload_watch_mtimes() {
  const String manifest_path = !loaded_bundle_manifest_path.is_empty()
      ? loaded_bundle_manifest_path
      : String(loaded_bundle_manifest.get(jsb_key_manifest_path(), ""));
  const String entry_path = resolve_hot_reload_entry_path(loaded_bundle_manifest, manifest_path);
  hot_reload_watched_manifest_path = manifest_path;
  hot_reload_watched_entry_path = entry_path;
  hot_reload_watched_manifest_mtime = (!manifest_path.is_empty() && FileAccess::file_exists(manifest_path))
      ? FileAccess::get_modified_time(manifest_path)
      : 0;
  hot_reload_watched_entry_mtime = compute_hot_reload_sources_stamp(loaded_bundle_manifest, manifest_path, entry_path);
  hot_reload_watched_module_stamps = collect_hot_reload_module_stamps(loaded_bundle_manifest, manifest_path);
  return get_hot_reload_status();
}

Dictionary GodotTSXRuntime::set_hot_reload_watch_enabled(bool enabled, int64_t poll_interval_ms) {
  hot_reload_watch_enabled = enabled;
  hot_reload_poll_interval_ms = poll_interval_ms < 0 ? 0 : poll_interval_ms;
  hot_reload_last_poll_msec = 0;
  if (enabled) {
    (void)refresh_hot_reload_watch_mtimes();
    if (initialized) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      refresh_runtime_process_mode();
#else
      set_process(true);
#endif
    }
  } else {
    hot_reload_watched_manifest_mtime = 0;
    hot_reload_watched_entry_mtime = 0;
    hot_reload_watched_manifest_path = String();
    hot_reload_watched_entry_path = String();
    hot_reload_watched_module_stamps.clear();
  }
  return get_hot_reload_status();
}

Dictionary GodotTSXRuntime::get_hot_reload_status() const {
  Dictionary status;
  status["ok"] = true;
  status["enabled"] = hot_reload_watch_enabled;
  status["pollIntervalMs"] = hot_reload_poll_interval_ms;
  status[jsb_key_manifest_path()] = hot_reload_watched_manifest_path;
  status["entryPath"] = hot_reload_watched_entry_path;
  status["manifestMtime"] = int64_t(hot_reload_watched_manifest_mtime);
  status["entryMtime"] = int64_t(hot_reload_watched_entry_mtime);
  status["autoTriggerCount"] = int64_t(hot_reload_auto_trigger_count);
  status["reloadCount"] = int64_t(reload_count);
  status["reloadRollbackCount"] = int64_t(reload_rollback_count);
  if (!last_hot_reload_result.is_empty()) {
    status["lastReloadResult"] = last_hot_reload_result.duplicate(true);
  }
  return status;
}

namespace {
bool should_echo_js_console_to_godot() {
  static const int8_t cached = []() -> int8_t {
    OS *os = OS::get_singleton();
    if (os == nullptr) {
      return -1;
    }
#if !GODOTTSX_SHIPPING
    const String env = os->get_environment("GODOTTSX_ECHO_CONSOLE").strip_edges().to_lower();
    if (env == "1" || env == "true") {
      return 1;
    }
    if (env == "0" || env == "false") {
      return 0;
    }
#endif
    const PackedStringArray args = os->get_cmdline_args();
    for (int64_t i = 0; i < args.size(); ++i) {
      if (args[i] == "--headless") {
        return 0;
      }
    }
    return 1;
  }();
  return cached > 0;
}

void echo_js_console_entry_to_godot(const String &level, const String &message) {
  if (level == "error") {
    UtilityFunctions::push_error(String("[TS] ") + message);
  } else if (level == "warn") {
    UtilityFunctions::push_warning(String("[TS] ") + message);
  } else {
    UtilityFunctions::print(String("[TS] ") + message);
  }
}
} // namespace

Dictionary GodotTSXRuntime::poll_hot_reload() {
  Dictionary result;
#if GODOTTSX_SHIPPING
  return result;
#else
  if (!initialized || !bundle_loaded || !hot_reload_watch_enabled) {
    result["ok"] = true;
    result["checked"] = false;
    result["reloaded"] = false;
    result["enabled"] = hot_reload_watch_enabled;
    return result;
  }
  if (reload_in_progress || reject_v8_session_mutation("poll_hot_reload")) {
    result["ok"] = true;
    result["checked"] = false;
    result["reloaded"] = false;
    result["busy"] = true;
    return result;
  }
  const uint64_t now_msec = Time::get_singleton()->get_ticks_msec();
  if (hot_reload_poll_interval_ms > 0 &&
      hot_reload_last_poll_msec != 0 &&
      now_msec >= hot_reload_last_poll_msec &&
      (now_msec - hot_reload_last_poll_msec) < static_cast<uint64_t>(hot_reload_poll_interval_ms)) {
    result["ok"] = true;
    result["checked"] = false;
    result["reloaded"] = false;
    result["throttled"] = true;
    return result;
  }
  hot_reload_last_poll_msec = now_msec;

  const String manifest_path = !loaded_bundle_manifest_path.is_empty()
      ? loaded_bundle_manifest_path
      : String(loaded_bundle_manifest.get(jsb_key_manifest_path(), ""));
  const String entry_path = resolve_hot_reload_entry_path(loaded_bundle_manifest, manifest_path);
  const uint64_t current_manifest_mtime = (!manifest_path.is_empty() && FileAccess::file_exists(manifest_path))
      ? FileAccess::get_modified_time(manifest_path)
      : 0;
  const uint64_t current_entry_mtime = compute_hot_reload_sources_stamp(loaded_bundle_manifest, manifest_path, entry_path);

  if (hot_reload_watched_manifest_path.is_empty() && hot_reload_watched_entry_path.is_empty()) {
    hot_reload_watched_manifest_path = manifest_path;
    hot_reload_watched_entry_path = entry_path;
    hot_reload_watched_manifest_mtime = current_manifest_mtime;
    hot_reload_watched_entry_mtime = current_entry_mtime;
    hot_reload_watched_module_stamps = collect_hot_reload_module_stamps(loaded_bundle_manifest, manifest_path);
    result["ok"] = true;
    result["checked"] = true;
    result["reloaded"] = false;
    return result;
  }

  const bool manifest_changed = current_manifest_mtime != 0 && current_manifest_mtime != hot_reload_watched_manifest_mtime;
  const bool entry_changed = current_entry_mtime != 0 && current_entry_mtime != hot_reload_watched_entry_mtime;
  if (!manifest_changed && !entry_changed) {
    result["ok"] = true;
    result["checked"] = true;
    result["reloaded"] = false;
    return result;
  }

  const Dictionary current_mod_stamps = collect_hot_reload_module_stamps(loaded_bundle_manifest, manifest_path);
  const String entry_rel = String(loaded_bundle_manifest.get("entry", "entry.js")).strip_edges();
  bool can_hot_require =
      !manifest_changed &&
      !is_host_js_dispatcher() &&
      String(committed_bundle_source_image.get("mode", "")) == "modules" &&
      !current_mod_stamps.is_empty() &&
      current_mod_stamps.size() == hot_reload_watched_module_stamps.size() &&
      int64_t(current_mod_stamps.get(entry_rel, 0)) == int64_t(hot_reload_watched_module_stamps.get(entry_rel, 0));

  Array changed_mods;
  if (can_hot_require) {
    const Array mod_keys = current_mod_stamps.keys();
    for (int64_t i = 0; i < mod_keys.size(); i += 1) {
      const String mod = String(mod_keys[i]);
      if (int64_t(current_mod_stamps[mod]) != int64_t(hot_reload_watched_module_stamps.get(mod, 0))) {
        if (mod == entry_rel || mod.begins_with("godottsx/")) {
          can_hot_require = false;
          break;
        }
        changed_mods.push_back(mod);
      }
    }
    if (changed_mods.is_empty()) {
      can_hot_require = false;
    }
  }

  if (can_hot_require) {
    const String base_dir = manifest_path.get_base_dir();
    Dictionary updated_sources;
    Array updated_source_maps;
    for (int64_t i = 0; i < changed_mods.size(); i += 1) {
      const String mod = String(changed_mods[i]);
      const String resolved = resolve_hot_reload_module_path(mod, base_dir);
      Ref<FileAccess> mod_file = FileAccess::open(resolved, FileAccess::READ);
      if (!mod_file.is_valid()) {
        can_hot_require = false;
        break;
      }
      updated_sources[mod] = mod_file->get_as_text();
      const String map_path = resolved + String(".map");
      if (FileAccess::file_exists(map_path)) {
        Ref<FileAccess> map_file = FileAccess::open(map_path, FileAccess::READ);
        if (map_file.is_valid()) {
          Dictionary sm_dict;
          Dictionary sm_err;
          if (parse_json_dictionary_without_logging(map_file->get_as_text(), sm_dict, sm_err)) {
            if (!sm_dict.has("sourceMapPath")) {
              sm_dict["sourceMapPath"] = map_path;
            }
            updated_source_maps.push_back(sm_dict);
          }
        }
      }
    }

    if (can_hot_require) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
      materialize_fast_script_records();
#endif
      const Dictionary hot_res = call_runtime_function_at_safepoint("__godottsxNativeHotRequireModules", updated_sources);
      collect_console_entries();
      const bool hot_ok = bool(Variant(hot_res.get("ok", false)));

      hot_reload_watched_manifest_path = manifest_path;
      hot_reload_watched_entry_path = entry_path;
      if (current_manifest_mtime != 0) {
        hot_reload_watched_manifest_mtime = current_manifest_mtime;
      }
      if (current_entry_mtime != 0) {
        hot_reload_watched_entry_mtime = current_entry_mtime;
      }
      hot_reload_watched_module_stamps = current_mod_stamps;
      hot_reload_auto_trigger_count += 1;

      Dictionary reload_result;
      if (hot_ok) {
        runtime_backend().configure_worker_pool_dev_bundle(updated_sources, Dictionary(), true);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
        if (active_runtime_backend == &v8_backend) {
          v8_backend.bump_descriptor_mutation_epoch();
        }
#endif
        if (Variant(committed_bundle_source_image.get("moduleSources", Dictionary())).get_type() == Variant::DICTIONARY) {
          Dictionary mod_sources = Dictionary(committed_bundle_source_image["moduleSources"]).duplicate(false);
          for (int64_t i = 0; i < changed_mods.size(); i += 1) {
            const String mod = String(changed_mods[i]);
            const String text = String(updated_sources[mod]);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
            const Variant stored = has_immutable_bundle_source_bytes(committed_bundle_source_image)
                ? Variant(text.to_utf8_buffer())
                : Variant(text);
#else
            const Variant stored = Variant(text);
#endif
            mod_sources[mod] = stored;
            if (mod.ends_with(".js")) {
              mod_sources[mod.trim_suffix(".js")] = stored;
            }
          }
          committed_bundle_source_image["moduleSources"] = mod_sources;
        }
        for (int64_t i = 0; i < updated_source_maps.size(); i += 1) {
          runtime_backend().register_source_map(Dictionary(updated_source_maps[i]));
        }
        reload_count += 1;
        last_reload_unix_ms = Time::get_singleton()->get_ticks_msec();

        reload_result["ok"] = true;
        reload_result["code"] = "runtime.module.hot_require";
        reload_result["mode"] = "hot-require";
        reload_result["bundleName"] = bundle_name;
        reload_result["reloadedModules"] = hot_res.get("reloadedModules", changed_mods);
        reload_result["patchedClasses"] = hot_res.get("patchedClasses", Array());
        reload_result["rolledBack"] = false;
        reload_result["runtimeReady"] = true;
        reload_result["reloadState"] = "ready";
        reload_result["reloadInProgress"] = false;
        reload_result["reloadCount"] = int64_t(reload_count);
        reload_result["reloadFailureCount"] = int64_t(reload_failure_count);
        reload_result["reloadRollbackCount"] = int64_t(reload_rollback_count);
      } else {
        reload_failure_count += 1;
        reload_rollback_count += 1;
        const String err_code = String(hot_res.get("errorCode", "hot_require_failed"));
        const String err_msg = String(hot_res.get("message", "CommonJS module re-require failed; previous module cache preserved."));

        reload_result["ok"] = false;
        reload_result["error"] = err_code;
        reload_result["errorCode"] = err_code;
        reload_result["message"] = err_msg;
        reload_result["mode"] = "hot-require";
        reload_result["rolledBack"] = true;
        reload_result["runtimeReady"] = true;
        reload_result["reloadState"] = "ready";
        reload_result["reloadInProgress"] = false;
        reload_result["reloadCount"] = int64_t(reload_count);
        reload_result["reloadFailureCount"] = int64_t(reload_failure_count);
        reload_result["reloadRollbackCount"] = int64_t(reload_rollback_count);

        Dictionary diagnostic;
        diagnostic["code"] = "runtime.hot_require.failed";
        diagnostic["severity"] = "warning";
        diagnostic["phase"] = "hot_reload";
        diagnostic["message"] = err_msg;
        record_diagnostic(diagnostic);
      }

      last_reload_result = reload_result.duplicate(true);
      last_hot_reload_result = reload_result.duplicate(true);

      if (should_echo_js_console_to_godot()) {
        if (hot_ok) {
          PackedStringArray mod_list;
          const Array reloaded_arr = reload_result.get("reloadedModules", changed_mods);
          for (int64_t i = 0; i < reloaded_arr.size(); i += 1) {
            mod_list.push_back(String(reloaded_arr[i]));
          }
          const String hmr_msg = String::utf8("[TS HMR] 已重新 require 模块: ") + String(", ").join(mod_list) + String::utf8(" (保留运行状态)");
          UtilityFunctions::print(hmr_msg);
#if GODOTTSX_RUNTIME_VARIANT_V8
          if (active_runtime_backend == &v8_backend && v8_backend.is_cdp_server_active()) {
            (void)v8_backend.evaluate(
                String("(function(){const c=globalThis.__godottsxOriginalConsole;if(c&&typeof c.info==='function')c.info(") + JSON::stringify(hmr_msg) + String(");})();"),
                "godottsx-hmr-notify.js");
          }
#endif
        } else {
          UtilityFunctions::push_warning(String::utf8("[TS HMR] 新保存的 TS 模块语法或执行异常，已保留原模块缓存与当前运行状态。"));
        }
      }

      result = reload_result.duplicate(true);
      result["checked"] = true;
      result["reloaded"] = hot_ok;
      result["autoTriggerCount"] = int64_t(hot_reload_auto_trigger_count);
      return result;
    }
  }

  Dictionary reload_result = reload_bundle();
  // Always advance the watched mtimes even when reload rolls back so broken code does not loop every poll interval.
  hot_reload_watched_manifest_path = manifest_path;
  hot_reload_watched_entry_path = entry_path;
  if (current_manifest_mtime != 0) {
    hot_reload_watched_manifest_mtime = current_manifest_mtime;
  }
  if (current_entry_mtime != 0) {
    hot_reload_watched_entry_mtime = current_entry_mtime;
  }
  hot_reload_watched_module_stamps = current_mod_stamps;
  hot_reload_auto_trigger_count += 1;
  last_hot_reload_result = reload_result.duplicate(true);
  if (should_echo_js_console_to_godot()) {
    const bool reload_ok = bool(Variant(reload_result.get("ok", false)));
    if (reload_ok) {
      const String hmr_msg = String::utf8("[TS HMR] 热重载已生效 (#") + String::num_int64(hot_reload_auto_trigger_count) + String(")");
      UtilityFunctions::print(hmr_msg);
#if GODOTTSX_RUNTIME_VARIANT_V8
      if (active_runtime_backend == &v8_backend && v8_backend.is_cdp_server_active()) {
        (void)v8_backend.evaluate(
            String("(function(){const c=globalThis.__godottsxOriginalConsole;if(c&&typeof c.info==='function')c.info(") + JSON::stringify(hmr_msg) + String(");})();"),
            "godottsx-hmr-notify.js");
      }
#endif
    } else {
      UtilityFunctions::push_warning(String::utf8("[TS HMR] 新保存的 TS 代码存在错误，已自动回滚并保留当前运行状态。"));
    }
  }

  result = reload_result.duplicate(true);
  result["checked"] = true;
  result["reloaded"] = bool(Variant(reload_result.get("ok", false)));
  result["autoTriggerCount"] = int64_t(hot_reload_auto_trigger_count);
  return result;
#endif
}

void GodotTSXRuntime::maybe_auto_enable_hot_reload() {
#if GODOTTSX_SHIPPING
  return;
#else
  if (hot_reload_watch_enabled) {
    return;
  }
  bool should_enable = false;
  if (OS *os = OS::get_singleton()) {
    if (os->has_environment("GODOTTSX_HOT_RELOAD")) {
      const String env_value = os->get_environment("GODOTTSX_HOT_RELOAD").strip_edges().to_lower();
      should_enable = (env_value == "1" || env_value == "true" || env_value == "yes" || env_value == "on");
    } else if (os->is_debug_build()) {
      Engine *engine = Engine::get_singleton();
      const bool in_editor = engine != nullptr && engine->is_editor_hint();
      if (!in_editor) {
        if (ProjectSettings *ps = ProjectSettings::get_singleton()) {
          should_enable = bool(ps->get_setting("godottsx/editor/hot_reload_on_save", false));
        }
      }
    }
  }
  if (should_enable) {
    set_hot_reload_watch_enabled(true, hot_reload_poll_interval_ms);
  }
#endif
}

void GodotTSXRuntime::maybe_auto_start_cdp_inspector() {
#if GODOTTSX_SHIPPING
  return;
#else
  if (!initialized || active_runtime_backend != &v8_backend || v8_backend.is_cdp_server_active()) {
    return;
  }
  int32_t port = -1;
  String host = "127.0.0.1";
  bool wait_for_debugger = false;

  if (OS *os = OS::get_singleton()) {
    const String port_env = os->get_environment("GODOTTSX_INSPECTOR_PORT").strip_edges();
    if (!port_env.is_empty()) {
      port = static_cast<int32_t>(port_env.to_int());
    }
    const String host_env = os->get_environment("GODOTTSX_INSPECTOR_HOST").strip_edges();
    if (!host_env.is_empty()) {
      host = host_env;
    }
    const String wait_env = os->get_environment("GODOTTSX_INSPECTOR_WAIT").strip_edges();
    if (wait_env == "1" || wait_env == "true") {
      wait_for_debugger = true;
    }
  }

  if (port < 0) {
    Engine *engine = Engine::get_singleton();
    const bool in_editor = engine != nullptr && engine->is_editor_hint();
    if (!in_editor) {
      ProjectSettings *ps = ProjectSettings::get_singleton();
      bool auto_enable = false;
      if (ps != nullptr && ps->has_setting("godottsx/debugger/auto_start_cdp")) {
        auto_enable = bool(ps->get_setting("godottsx/debugger/auto_start_cdp"));
      } else if (OS *os = OS::get_singleton()) {
        DisplayServer *ds = DisplayServer::get_singleton();
        const bool is_headless_display =
            (ds == nullptr) || (ds->get_name().to_lower() == "headless");
        if (os->is_debug_build() &&
            !is_headless_display &&
            !os->get_cmdline_args().has("--headless") &&
            !os->has_environment("GODOTTSX_EXPECTED_RUNTIME_ENGINE")) {
          auto_enable = true;
        }
      }
      if (auto_enable) {
        port = (ps != nullptr && ps->has_setting("godottsx/debugger/cdp_port"))
            ? int32_t(ps->get_setting("godottsx/debugger/cdp_port"))
            : 9229;
        if (ps != nullptr && ps->has_setting("godottsx/debugger/cdp_host")) {
          const String ps_host = String(ps->get_setting("godottsx/debugger/cdp_host")).strip_edges();
          if (!ps_host.is_empty()) {
            host = ps_host;
          }
        }
        if (ps != nullptr && ps->has_setting("godottsx/debugger/wait_for_debugger")) {
          wait_for_debugger = bool(ps->get_setting("godottsx/debugger/wait_for_debugger"));
        }
      }
    }
  }

  if (port >= 0) {
    (void)start_cdp_inspector(port, host, wait_for_debugger);
  }
#endif
}

Dictionary GodotTSXRuntime::set_debug_breakpoint(const Dictionary &breakpoint) {
  const String key = make_debug_breakpoint_key(breakpoint);
  Dictionary normalized = breakpoint.duplicate(true);
  normalized["key"] = key;
  normalized["enabled"] = bool(Variant(normalized.get("enabled", true)));
  normalized["normalizedHitCondition"] = normalize_debug_hit_condition(normalized);
  if (!normalized.has("hitCount")) {
    normalized["hitCount"] = int64_t(0);
  }
  debug_breakpoints[key] = normalized;
  has_debug_breakpoints = true;
  if (bool(Variant(normalized.get("vmHookRequired", false)))) {
    normalized = runtime_backend().resolve_source_location_to_generated(normalized);
    normalized["hitCondition"] = int64_t(normalized.get("normalizedHitCondition", 0));
    normalized[jsb_key_source_path()] = String(normalized.get("generatedSourcePath", normalized.get(jsb_key_source_path(), "")));
    runtime_backend().set_debug_hook_breakpoint(normalized);
  }
  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["breakpoint"] = normalized;
  return result;
}

Dictionary GodotTSXRuntime::clear_debug_breakpoint(const Dictionary &breakpoint) {
  const String key = make_debug_breakpoint_key(breakpoint);
  const bool existed = debug_breakpoints.has(key);
  if (existed) {
    debug_breakpoints.erase(key);
    has_debug_breakpoints = !debug_breakpoints.is_empty();
  }
  if (bool(Variant(breakpoint.get("vmHookRequired", false))) || breakpoint.has("generatedSourcePath")) {
    Dictionary normalized = runtime_backend().resolve_source_location_to_generated(breakpoint);
    runtime_backend().clear_debug_hook_breakpoint(normalized);
  }
  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["existed"] = existed;
  return result;
}

void GodotTSXRuntime::clear_debug_breakpoints() {
  debug_breakpoints.clear();
  has_debug_breakpoints = false;
  runtime_backend().clear_debug_hook_breakpoints();
}

Dictionary GodotTSXRuntime::get_debug_protocol_snapshot() const {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  materialize_fast_script_records();
  flush_buffered_v8_console_entries();
#endif
  Dictionary snapshot;
#if GODOTTSX_SHIPPING
  snapshot["protocolVersion"] = "v1";
#else
  snapshot["protocolVersion"] = "godottsx-debug-v1";
#endif
  snapshot["backend"] = select_runtime_backend();
  snapshot["breakpoints"] = debug_breakpoints.duplicate(true);
  snapshot["recentDiagnostics"] = recent_diagnostics.duplicate(true);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  snapshot["recentConsoleEntries"] = recent_console_entries.snapshot();
#else
  snapshot["recentConsoleEntries"] = recent_console_entries.duplicate(true);
#endif
  snapshot["runtimeHealth"] = get_runtime_health();
  snapshot["scriptRecords"] = script_records.duplicate(true);
  snapshot["recentDebugHits"] = recent_debug_hits.duplicate(true);
  snapshot["debuggerPaused"] = debugger_paused;
  snapshot["stepMode"] = debug_step_mode;
  snapshot["pauseReason"] = debug_pause_reason.duplicate(true);
  Dictionary quickjs_stats = runtime_backend().get_runtime_stats();
  snapshot["quickjsVmDebugHook"] = quickjs_stats.get("quickjsVmDebugHook", Dictionary());
  return snapshot;
}

Dictionary GodotTSXRuntime::pause_debugger(const Dictionary &reason) {
  debugger_paused = true;
  debug_step_mode = false;
  debug_pause_reason = reason.duplicate(true);
  if (!debug_pause_reason.has("code")) {
    debug_pause_reason["code"] = "debugger_manual_pause";
  }
  Dictionary result;
  result["ok"] = true;
  result["debuggerPaused"] = debugger_paused;
  result["pauseReason"] = debug_pause_reason.duplicate(true);
  return result;
}

Dictionary GodotTSXRuntime::resume_debugger() {
  debugger_paused = false;
  debug_step_mode = false;
  runtime_backend().clear_debug_hook_pause_state();
  Dictionary previous_reason = debug_pause_reason.duplicate(true);
  debug_pause_reason.clear();
  if (script_language_debug_snapshot_clearer != nullptr) {
    script_language_debug_snapshot_clearer();
  }
  Dictionary result;
  result["ok"] = true;
  result["debuggerPaused"] = debugger_paused;
  result["previousPauseReason"] = previous_reason;
  return result;
}

Dictionary GodotTSXRuntime::step_debugger() {
  debugger_paused = false;
  debug_step_mode = true;
  Dictionary previous_reason = debug_pause_reason.duplicate(true);
  debug_pause_reason.clear();
  Dictionary result;
  result["ok"] = true;
  result["debuggerPaused"] = debugger_paused;
  result["stepMode"] = debug_step_mode;
  result["previousPauseReason"] = previous_reason;
  return result;
}

Dictionary GodotTSXRuntime::inspect_debug_variables(const Dictionary &query) {
#if GODOTTSX_SHIPPING
  (void)query;
  return Dictionary();
#else
  Dictionary payload = query.duplicate(true);
  if (!payload.has("className")) {
    const String handle = String(payload.get("handle", ""));
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    if (!script_records.has(handle)) {
      materialize_fast_script_record_for_handle(handle);
    }
#endif
    if (script_records.has(handle)) {
      Dictionary record = script_records[handle];
      payload["className"] = String(record.get("className", ""));
      if (!payload.has(jsb_key_source_path())) {
        payload[jsb_key_source_path()] = String(record.get(jsb_key_source_path(), ""));
      }
      if (!payload.has("sourceMemberLines") && record.has("sourceMemberLines")) {
        Dictionary source_member_lines = record["sourceMemberLines"];
        payload["sourceMemberLines"] = source_member_lines.duplicate(true);
      }
    }
  }
  Dictionary result = call_runtime_function_at_safepoint("__godottsxNativeDebugInspect", payload);
  const bool ok = !result.has("ok") || bool(Variant(result["ok"]));
  if (ok) {
    if (!result.has("variables") || Variant(result["variables"]).get_type() != Variant::DICTIONARY) {
      Dictionary variables;
      result["variables"] = variables;
    }
    Dictionary variables = result["variables"];
    if (!result.has("members") || Variant(result["members"]).get_type() != Variant::DICTIONARY) {
      result["members"] = variables.duplicate(true);
    }
    if (!result.has("locals") || Variant(result["locals"]).get_type() != Variant::DICTIONARY) {
      Dictionary locals;
      locals["handle"] = String(payload.get("handle", ""));
      locals["className"] = String(payload.get("className", ""));
      locals[jsb_key_source_path()] = String(payload.get(jsb_key_source_path(), ""));
      locals["eventType"] = String(payload.get("eventType", payload.get("type", "")));
      result["locals"] = locals;
    }
    if (!result.has("variableTree") || Variant(result["variableTree"]).get_type() != Variant::ARRAY) {
      Array variable_tree;
      Array keys = variables.keys();
      for (int64_t index = 0; index < keys.size(); index += 1) {
        const Variant key = keys[index];
        Dictionary entry;
        entry["name"] = String(key);
        entry["kind"] = Variant::get_type_name(variables[key].get_type());
        entry["value"] = variables[key];
        variable_tree.push_back(entry);
      }
      result["variableTree"] = variable_tree;
    }
    if (!result.has("variableCompleteness")) {
      result["variableCompleteness"] = "ts-instance-snapshot";
    }
    if (!result.has("vmLocalVariables")) {
      result["vmLocalVariables"] = "unavailable";
    }
    return result;
  }
  return result;
#endif
}

Dictionary GodotTSXRuntime::evaluate_debug_expression(const Dictionary &query) {
#if GODOTTSX_SHIPPING
  (void)query;
  return Dictionary();
#else
  Dictionary payload = query.duplicate(true);
  if (!payload.has("className")) {
    const String handle = String(payload.get("handle", ""));
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    if (!script_records.has(handle)) {
      materialize_fast_script_record_for_handle(handle);
    }
#endif
    if (script_records.has(handle)) {
      Dictionary record = script_records[handle];
      payload["className"] = String(record.get("className", ""));
      if (!payload.has(jsb_key_source_path())) {
        payload[jsb_key_source_path()] = String(record.get(jsb_key_source_path(), ""));
      }
      if (!payload.has("sourceMemberLines") && record.has("sourceMemberLines")) {
        Dictionary source_member_lines = record["sourceMemberLines"];
        payload["sourceMemberLines"] = source_member_lines.duplicate(true);
      }
    }
  }
  Dictionary result = call_runtime_function_at_safepoint("__godottsxNativeDebugEvaluate", payload);
  if (!result.has("expression")) {
    result["expression"] = String(payload.get("expression", ""));
  }
  result["readOnly"] = true;
  result["sideEffectsAllowed"] = false;
  if (!result.has("debugProtocolFeature")) {
    result["debugProtocolFeature"] = "watch-expression-readonly-evaluate";
  }
  return result;
#endif
}

#if !GODOTTSX_RUNTIME_VARIANT_V8
Dictionary GodotTSXRuntime::enable_quickjs_vm_debug_hook() {
  if (!initialized) {
    initialized = runtime_backend().initialize();
    install_typed_bindings_if_initialized();
  }
  return runtime_backend().enable_debug_hook();
}

Dictionary GodotTSXRuntime::disable_quickjs_vm_debug_hook() {
  return runtime_backend().disable_debug_hook();
}

Dictionary GodotTSXRuntime::step_quickjs_vm_debug_hook() {
  debugger_paused = false;
  debug_step_mode = false;
  debug_pause_reason.clear();
  return runtime_backend().step_debug_hook();
}

Dictionary GodotTSXRuntime::step_quickjs_vm_source_line() {
  Dictionary result = runtime_backend().step_debug_hook_source_line(debug_pause_reason);
  debugger_paused = false;
  debug_step_mode = false;
  debug_pause_reason.clear();
  return result;
}

Array GodotTSXRuntime::drain_quickjs_vm_debug_hook_events() {
  return runtime_backend().drain_debug_hook_events();
}
#endif

Dictionary GodotTSXRuntime::get_script_language_debug_snapshot() const {
  if (script_language_debug_snapshot_provider == nullptr) {
    return Dictionary();
  }
  return script_language_debug_snapshot_provider();
}

Dictionary GodotTSXRuntime::get_runtime_health() const {
  Dictionary health;
  health["initialized"] = initialized;
  health["bundleLoaded"] = bundle_loaded;
  health["bundleName"] = bundle_name;
  health["dispatchCount"] = int64_t(dispatch_count);
  health["failedDispatchCount"] = int64_t(failed_dispatch_count);
  health["lastReloadUnixMs"] = int64_t(last_reload_unix_ms);
  health["reloadCount"] = int64_t(reload_count);
  health["reloadState"] = reload_transaction_state;
  health["reloadInProgress"] = reload_in_progress;
  health["reloadFailureCount"] = int64_t(reload_failure_count);
  health["reloadRollbackCount"] = int64_t(reload_rollback_count);
  health["lastReloadResult"] = last_reload_result.duplicate(true);
  health["gcRunCount"] = int64_t(gc_run_count);
  health["lastGcUnixMs"] = int64_t(last_gc_unix_ms);
  health["quickjs"] = runtime_backend().get_runtime_stats();
  health["dispatcherBackend"] = dispatcher_backend;
  health["dispatcherStats"] = make_dispatcher_stats();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8 && GODOTTSX_ENABLE_TEST_PROBES
  health["materializedFastScriptRecordCount"] = int64_t(materialized_fast_script_record_count);
  health["materializeFastScriptRecordCallCount"] = int64_t(materialize_fast_script_record_call_count);
  if (const RuntimeFastSlotTable *fast_tbl = find_runtime_fast_slot_table(this)) {
    health["fastSlotIndexBucketCount"] = int64_t(fast_tbl->index_buckets.size());
  } else {
    health["fastSlotIndexBucketCount"] = int64_t(0);
  }
#endif
  health["backendSelectionError"] = backend_selection_error;
  health["lastBackendSessionTeardown"] =
      last_backend_session_teardown.duplicate(true);
  const Dictionary native_variant_arena = typed_binding_registry.native_variants().snapshot();
  health["nativeVariantArena"] = native_variant_arena;
  health["nativeValueRecordAllocationCount"] = native_variant_arena.get("recordAllocationCount", 0);
  health["nativeValueRecordReuseCount"] = native_variant_arena.get("recordReuseCount", 0);
  health["activeNativeValueRecordCount"] = native_variant_arena.get("activeRecordCount", 0);
  health["nativeValueGcQueueDepth"] = native_variant_arena.get("pendingGcReleaseCount", 0);
  health["nativeValueGcDrainCount"] = native_variant_arena.get("gcDrainCount", 0);
  const GodotTSXEngineTypedHostClientSnapshot engine_typed_host =
      godottsx_engine_typed_host_client_snapshot();
  Dictionary engine_typed_host_health;
  engine_typed_host_health["mode"] = engine_typed_host_mode;
  engine_typed_host_health["required"] = true;
  engine_typed_host_health["probeEnabled"] = engine_typed_host.probe_enabled;
  engine_typed_host_health["hostAvailable"] = engine_typed_host.available;
  engine_typed_host_health["abiValid"] = engine_typed_host.abi_valid;
  engine_typed_host_health["satisfied"] = engine_typed_host.abi_valid;
  engine_typed_host_health["callSuccessCounterEnabled"] =
      engine_typed_host.call_success_counter_enabled;
  engine_typed_host_health["capabilities"] = int64_t(engine_typed_host.capabilities);
  engine_typed_host_health["resolveSuccessCount"] =
      int64_t(engine_typed_host.resolve_success_count);
  engine_typed_host_health["resolveRejectCount"] =
      int64_t(engine_typed_host.resolve_reject_count);
  engine_typed_host_health["callSuccessCount"] =
      int64_t(engine_typed_host.call_success_count);
  engine_typed_host_health["callRejectCount"] =
      int64_t(engine_typed_host.call_reject_count);
  health["engineTypedHost"] = engine_typed_host_health;
  return health;
}

Dictionary GodotTSXRuntime::get_runtime_stability_report() const {
  Dictionary report;
  report["stabilitySchemaVersion"] = "godottsx-runtime-stability-v1";
  report["backend"] = select_runtime_backend();
  report["health"] = get_runtime_health();
  report["dispatchCount"] = int64_t(dispatch_count);
  report["failedDispatchCount"] = int64_t(failed_dispatch_count);
  report["reloadCount"] = int64_t(reload_count);
  report["reloadState"] = reload_transaction_state;
  report["reloadInProgress"] = reload_in_progress;
  report["reloadFailureCount"] = int64_t(reload_failure_count);
  report["reloadRollbackCount"] = int64_t(reload_rollback_count);
  report["lastReloadResult"] = last_reload_result.duplicate(true);
  report["gcRunCount"] = int64_t(gc_run_count);
  report["memorySampleCount"] = int64_t(memory_sample_count);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  report["lastMemorySample"] = last_memory_sample.available
      ? last_memory_sample.to_dictionary() : Dictionary();
#else
  report["lastMemorySample"] = last_memory_sample.duplicate(true);
#endif
  report["peakMemoryUsedSize"] = int64_t(peak_memory_used_size);
  report["peakMallocSize"] = int64_t(peak_malloc_size);
  report["lastReloadUnixMs"] = int64_t(last_reload_unix_ms);
  report["lastGcUnixMs"] = int64_t(last_gc_unix_ms);
  report["recentEventCount"] = int64_t(recent_events.size());
  report["recentDispatchResultCount"] = int64_t(recent_dispatch_results.size());
  report["recentDiagnosticCount"] = int64_t(recent_diagnostics.size());
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  report["recentConsoleEntryCount"] = std::min<int64_t>(
      200,
      recent_console_entries.size() +
          (active_runtime_backend == &v8_backend
               ? int64_t(v8_backend.get_buffered_fast_console_count())
               : 0));
#else
  report["recentConsoleEntryCount"] = int64_t(recent_console_entries.size());
#endif
  report["eventCapacity"] = int64_t(history_capacity);
  report["dispatchResultCapacity"] = int64_t(history_capacity);
  report["diagnosticCapacity"] = int64_t(200);
  report["consoleCapacity"] = int64_t(200);
  report["initialized"] = initialized;
  report["bundleLoaded"] = bundle_loaded;
  report["lastError"] = runtime_backend().get_last_error();
  return report;
}

Dictionary GodotTSXRuntime::get_methodbind_ptrcall_report() const {
  return typed_binding_registry.get_methodbind_ptrcall_report();
}

Dictionary GodotTSXRuntime::get_variant_cell_store_report() const {
  return typed_binding_registry.variant_cells().snapshot().to_dictionary();
}

#if GODOTTSX_ENABLE_TEST_PROBES
Dictionary GodotTSXRuntime::run_reload_transaction_failure_probe(
    const String &failure_stage,
    int64_t failure_ordinal,
    bool fail_rollback) {
  const bool valid_stage =
      failure_stage == "candidate-bundle-load" ||
      failure_stage == "candidate-object-rebind" ||
      failure_stage == "candidate-instance-restore" ||
      failure_stage == "preflight-object-disposed";
  if (!valid_stage || failure_ordinal < 0) {
    Dictionary details;
    details["failureStage"] = failure_stage;
    details["failureOrdinal"] = failure_ordinal;
    return make_dispatch_error(
        "runtime_reload_probe_invalid",
        "Reload transaction probe parameters are invalid.",
        details);
  }
  if (reload_in_progress) {
    return make_dispatch_error(
        "runtime_reload_reentrant",
        "A Runtime reload transaction is already in progress.",
        Dictionary());
  }

  String released_handle;
  if (failure_stage == "preflight-object-disposed") {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    materialize_fast_script_records();
#endif
    Array handles = script_records.keys();
    handles.sort();
    if (failure_ordinal >= handles.size()) {
      Dictionary details;
      details["failureStage"] = failure_stage;
      details["failureOrdinal"] = failure_ordinal;
      details["recordCount"] = int64_t(handles.size());
      return make_dispatch_error(
          "runtime_reload_probe_invalid",
          "Reload preflight probe ordinal is outside the script record set.",
          details);
    }
    released_handle = String(handles[failure_ordinal]);
    if (!payload_store.release_handle(released_handle)) {
      Dictionary details;
      details["failureStage"] = failure_stage;
      details["failureOrdinal"] = failure_ordinal;
      details["handle"] = released_handle;
      return make_dispatch_error(
          "runtime_reload_probe_object_release_failed",
          "Reload preflight probe could not release the selected ObjectStore handle.",
          details);
    }
  }

  reload_probe_failure_stage = failure_stage;
  reload_probe_failure_ordinal = failure_ordinal;
  reload_probe_fail_rollback = fail_rollback;
  Dictionary result = reload_bundle();
  reload_probe_failure_stage = "";
  reload_probe_failure_ordinal = -1;
  reload_probe_fail_rollback = false;
  result["probeFailureStage"] = failure_stage;
  result["probeFailureOrdinal"] = failure_ordinal;
  result["probeFailRollback"] = fail_rollback;
  if (!released_handle.is_empty()) {
    result["probeReleasedHandle"] = released_handle;
  }
  return result;
}

bool GodotTSXRuntime::should_inject_reload_failure(
    const String &stage,
    int64_t ordinal) const {
  return reload_probe_failure_stage == stage &&
         reload_probe_failure_ordinal == ordinal;
}

Dictionary GodotTSXRuntime::run_v8_native_variant_cross_runtime_typed_call_probe(
    GodotTSXRuntime *source_runtime) {
  if (source_runtime == nullptr || source_runtime == this ||
      !initialized || !source_runtime->initialized ||
      active_runtime_backend != &v8_backend ||
      source_runtime->active_runtime_backend != &source_runtime->v8_backend) {
    Dictionary report;
    report["ok"] = false;
    report["attempted"] = false;
    report["errorCode"] = "JSB_V8_CROSS_RUNTIME_PROBE_UNAVAILABLE";
    return report;
  }
  return v8_backend.run_native_variant_cross_runtime_typed_call_probe(
      &source_runtime->v8_backend,
      &source_runtime->typed_binding_registry,
      &typed_binding_registry);
}

Dictionary GodotTSXRuntime::run_v8_typed_object_arena_probe(
    GodotTSXRuntime *other_runtime,
    const Variant &signal_reconnect_target) {
  if (other_runtime == nullptr || other_runtime == this ||
      !initialized || !other_runtime->initialized ||
      active_runtime_backend != &v8_backend ||
      other_runtime->active_runtime_backend != &other_runtime->v8_backend) {
    Dictionary report;
    report["ok"] = false;
    report["errorCode"] = "JSB_TASK7_TYPED_OBJECT_PROBE_UNAVAILABLE";
    return report;
  }
  return v8_backend.run_typed_object_arena_probe(
      &other_runtime->v8_backend,
      &typed_binding_registry,
      &other_runtime->typed_binding_registry,
      signal_reconnect_target.get_type() == Variant::OBJECT
          ? static_cast<Object *>(signal_reconnect_target)
          : nullptr);
}

Dictionary GodotTSXRuntime::run_typed_handle_store_exhaustion_probe() {
  Dictionary report;
  Ref<Resource> resource;
  resource.instantiate();
  const int64_t reference_baseline = resource->get_reference_count();

  bool max_transport_handle_positive = false;
  bool max_transport_handle_resolvable = false;
  bool next_allocation_rejected = false;
  bool generation_zero_token_rejected = false;
  bool exhaustion_sticky = false;
  {
    GodotTSXTypedHandleStore store(&typed_binding_registry);
    store.set_next_handle_identity_for_test(UINT32_MAX, uint32_t(INT32_MAX));
    const uint64_t max_handle =
        store.bind_object(resource.ptr(), JSB_CLASS_RESOURCE, false);
    max_transport_handle_positive =
        max_handle != 0 && max_handle <= uint64_t(INT64_MAX) &&
        int64_t(max_handle) > 0;
    max_transport_handle_resolvable =
        store.resolve_object(max_handle, JSB_CLASS_RESOURCE) != nullptr;
    const int64_t retained_reference_count = resource->get_reference_count();
    const uint64_t rejected_handle =
        store.bind_object(resource.ptr(), JSB_CLASS_RESOURCE, false);
    next_allocation_rejected =
        rejected_handle == 0 && store.active_handle_count() == 1 &&
        store.total_lease_count() == 1 &&
        resource->get_reference_count() == retained_reference_count;
    generation_zero_token_rejected = store.resolve_object(
        GodotTSXTypedHandleStore::handle_slot(max_handle),
        JSB_CLASS_RESOURCE) == nullptr;
    store.release_validated(max_handle, resource.ptr(), false);
    exhaustion_sticky =
        store.bind_object(resource.ptr(), JSB_CLASS_RESOURCE, false) == 0 &&
        store.active_handle_count() == 0 && store.allocation_exhausted();
  }

  bool slot_overflow_rejected_before_retain = false;
  {
    GodotTSXTypedHandleStore store(&typed_binding_registry);
    store.set_next_handle_identity_for_test(uint64_t(UINT32_MAX) + 1, 1);
    const int64_t before = resource->get_reference_count();
    slot_overflow_rejected_before_retain =
        store.bind_object(resource.ptr(), JSB_CLASS_RESOURCE, false) == 0 &&
        store.active_handle_count() == 0 &&
        resource->get_reference_count() == before &&
        store.allocation_exhausted();
  }

  bool generation_overflow_rejected_before_retain = false;
  {
    GodotTSXTypedHandleStore store(&typed_binding_registry);
    store.set_next_handle_identity_for_test(
        1,
        uint32_t(INT32_MAX) + 1U);
    const int64_t before = resource->get_reference_count();
    generation_overflow_rejected_before_retain =
        store.bind_object(resource.ptr(), JSB_CLASS_RESOURCE, false) == 0 &&
        store.active_handle_count() == 0 &&
        store.total_lease_count() == 0 &&
        resource->get_reference_count() == before &&
        store.allocation_exhausted();
  }

  bool generation_zero_rejected_before_retain = false;
  {
    GodotTSXTypedHandleStore store(&typed_binding_registry);
    store.set_next_handle_identity_for_test(1, 0);
    const int64_t before = resource->get_reference_count();
    generation_zero_rejected_before_retain =
        store.bind_object(resource.ptr(), JSB_CLASS_RESOURCE, false) == 0 &&
        store.active_handle_count() == 0 &&
        resource->get_reference_count() == before &&
        store.allocation_exhausted();
  }

  bool constructor_handle_exhaustion_rolls_back = false;
  {
    GodotTSXTypedHandleStore store(&typed_binding_registry);
    store.set_next_handle_identity_for_test(uint64_t(UINT32_MAX) + 1, 1);
    Performance *performance = Performance::get_singleton();
    const int64_t object_count_before = performance == nullptr
        ? -1
        : int64_t(performance->get_monitor(Performance::OBJECT_COUNT));
    const int64_t orphan_node_count_before = performance == nullptr
        ? -1
        : int64_t(performance->get_monitor(Performance::OBJECT_ORPHAN_NODE_COUNT));
    const GodotTSXTypedCallResult constructor_result =
        jsb_typed_construct_Node(store);
    const int64_t object_count_after = performance == nullptr
        ? -2
        : int64_t(performance->get_monitor(Performance::OBJECT_COUNT));
    const int64_t orphan_node_count_after = performance == nullptr
        ? -2
        : int64_t(performance->get_monitor(Performance::OBJECT_ORPHAN_NODE_COUNT));
    constructor_handle_exhaustion_rolls_back =
        constructor_result.error ==
            GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED &&
        store.active_handle_count() == 0 &&
        store.total_lease_count() == 0 &&
        store.allocation_exhausted() &&
        object_count_before >= 0 &&
        object_count_after == object_count_before &&
        orphan_node_count_after == orphan_node_count_before;
  }

  report["maxTransportHandlePositive"] = max_transport_handle_positive;
  report["maxTransportHandleResolvable"] = max_transport_handle_resolvable;
  report["nextAllocationRejected"] = next_allocation_rejected;
  report["slotOverflowRejectedBeforeRetain"] =
      slot_overflow_rejected_before_retain;
  report["generationOverflowRejectedBeforeRetain"] =
      generation_overflow_rejected_before_retain;
  report["generationZeroRejectedBeforeRetain"] =
      generation_zero_rejected_before_retain;
  report["generationZeroTokenRejected"] = generation_zero_token_rejected;
  report["constructorHandleExhaustionRollsBack"] =
      constructor_handle_exhaustion_rolls_back;
  report["referenceBaselineRestored"] =
      resource->get_reference_count() == reference_baseline;
  report["exhaustionSticky"] = exhaustion_sticky;
  return report;
}

Dictionary GodotTSXRuntime::run_engine_object_host_probe(
    Object *external_object,
    const Ref<RefCounted> &external_refcounted) {
  return godottsx_run_engine_object_host_probe(
      external_object,
      external_refcounted);
}

#endif

#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
Dictionary GodotTSXRuntime::run_v8_native_variant_container_self_test(
    int stress_wrapper_count) {
  if (!initialized || active_runtime_backend != &v8_backend ||
      active_backend_session_is_host) {
    Dictionary report;
    report["ok"] = false;
    report["errorCode"] =
        "JSB_V8_NATIVE_VARIANT_CONTAINER_FIXTURE_UNAVAILABLE";
    return report;
  }
  return v8_backend.run_native_variant_container_self_test(
      &typed_binding_registry,
      stress_wrapper_count);
}

#endif

#ifdef DEBUG_ENABLED
Dictionary GodotTSXRuntime::run_v8_native_variant_lifetime_self_test() {
  if (!initialized || active_runtime_backend != &v8_backend) {
    Dictionary report;
    report["ok"] = false;
    report["errorCode"] = "JSB_V8_NATIVE_VARIANT_FIXTURE_UNAVAILABLE";
    return report;
  }
  return v8_backend.run_native_variant_lifetime_self_test(
      &typed_binding_registry);
}

Dictionary GodotTSXRuntime::prepare_v8_native_variant_teardown_fixture(
    int wrapper_count) {
  if (!initialized || active_runtime_backend != &v8_backend ||
      active_backend_session_is_host) {
    Dictionary report;
    report["ok"] = false;
    report["errorCode"] = "JSB_V8_NATIVE_VARIANT_FIXTURE_UNAVAILABLE";
    return report;
  }
  return v8_backend.prepare_native_variant_teardown_fixture(
      &typed_binding_registry,
      wrapper_count);
}

#endif

#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS

Dictionary GodotTSXRuntime::run_native_variant_arena_self_test() {
  Dictionary report;
  const auto count = [](const Dictionary &snapshot, const char *key) {
    return int64_t(snapshot.get(key, -1));
  };
  const auto has_no_reserved_records = [&](const Dictionary &snapshot) {
    return count(snapshot, "activeRecordCount") == 0 &&
        count(snapshot, "pendingGcReleaseCount") == 0 &&
        count(snapshot, "awaitingGcReleaseCount") == 0 &&
        count(snapshot, "reservedRecordCount") == 0 &&
        count(snapshot, "outstandingBackingStoreCount") == 0;
  };
  const auto is_fresh_arena = [&](const Dictionary &snapshot) {
    static constexpr std::array<const char *, 16> fresh_fields = {
        "activeRecordCount",
        "pendingGcReleaseCount",
        "awaitingGcReleaseCount",
        "reservedRecordCount",
        "outstandingBackingStoreCount",
        "recordAllocationCount",
        "recordReuseCount",
        "explicitDisposeCount",
        "gcReleaseRequestCount",
        "recordReleaseCount",
        "gcDirectRecycleCount",
        "gcEnqueueCount",
        "gcDrainCount",
        "drainedRecordCount",
        "rejectedGcEnqueueCount",
        "explicitRecycledRecordCount",
    };
    for (const char *field : fresh_fields) {
      if (count(snapshot, field) != 0) return false;
    }
    return !bool(Variant(snapshot.get("disposed", true)));
  };

  GodotTSXNativeVariantArena &live_arena = typed_binding_registry.native_variants();
  const Dictionary live_before = live_arena.snapshot();
  const bool live_arena_initially_clean =
      has_no_reserved_records(live_before) &&
      count(live_before, "pageCount") == 0 &&
      count(live_before, "allocatedRecordCount") == 0;
  report["liveArenaInitiallyClean"] = live_arena_initially_clean;
  if (!live_arena_initially_clean) {
    report["liveArenaRestoredFresh"] = false;
    report["ok"] = false;
    report["errorCode"] = "JSB_NATIVE_VARIANT_LIVE_ARENA_NOT_EMPTY";
    report["liveArena"] = live_before;
    return report;
  }

  const auto next_generation = [](uint32_t generation) {
    return generation == std::numeric_limits<uint32_t>::max()
        ? uint32_t(1)
        : generation + 1;
  };
  const auto release_id_for = [](
                                  GodotTSXNativeVariantRecord *record) {
    return record == nullptr ? uint64_t(0) : record->release_id;
  };
  GodotTSXTypedBindingRegistry gc_policy_registry;
  GodotTSXNativeVariantArena &gc_policy_arena =
      gc_policy_registry.native_variants();

  PackedByteArray packed_value;
  packed_value.push_back(uint8_t(42));
  GodotTSXNativeVariantRecord *packed_record =
      gc_policy_arena.allocate(packed_value);
  const uint32_t packed_generation =
      packed_record == nullptr ? 0 : packed_record->generation;
  const Dictionary packed_before = gc_policy_arena.snapshot();
  const uint64_t packed_release_id = release_id_for(packed_record);
  std::thread packed_gc_thread([&]() {
    gc_policy_arena.release_from_gc_thread(packed_record, packed_release_id);
  });
  packed_gc_thread.join();
  const Dictionary packed_after_release = gc_policy_arena.snapshot();
  GodotTSXNativeVariantRecord *packed_reused =
      gc_policy_arena.allocate(packed_value);
  std::thread packed_late_gc_thread([&]() {
    gc_policy_arena.release_from_gc_thread(
        packed_record,
        packed_release_id);
  });
  packed_late_gc_thread.join();
  const Dictionary packed_after_late_release = gc_policy_arena.snapshot();
  const bool packed_gc_direct_recycle =
      packed_record != nullptr &&
      !packed_record->gc_recycle_in_progress &&
      packed_record->generation == next_generation(packed_generation) &&
      packed_reused == packed_record &&
      packed_reused->active &&
      packed_reused->value.get_type() == Variant::PACKED_BYTE_ARRAY &&
      count(packed_after_release, "pendingGcReleaseCount") ==
          count(packed_before, "pendingGcReleaseCount") &&
      count(packed_after_release, "gcDrainCount") ==
          count(packed_before, "gcDrainCount") &&
      count(packed_after_release, "gcDirectRecycleCount") ==
          count(packed_before, "gcDirectRecycleCount") + 1 &&
      count(packed_after_release, "gcReleaseRequestCount") ==
          count(packed_before, "gcReleaseRequestCount") + 1 &&
      count(packed_after_late_release, "gcDirectRecycleCount") ==
          count(packed_before, "gcDirectRecycleCount") + 1 &&
      count(packed_after_late_release, "gcReleaseRequestCount") ==
          count(packed_before, "gcReleaseRequestCount") + 2 &&
      count(packed_after_late_release, "rejectedGcEnqueueCount") ==
          count(packed_before, "rejectedGcEnqueueCount") + 1;
  const uint64_t packed_reuse_release_id = release_id_for(packed_reused);
  std::thread packed_reuse_gc_thread([&]() {
    gc_policy_arena.release_from_gc_thread(
        packed_reused,
        packed_reuse_release_id);
  });
  packed_reuse_gc_thread.join();

  Array deferred_array;
  deferred_array.push_back(String("owner-thread-release"));
  GodotTSXNativeVariantRecord *array_record =
      gc_policy_arena.allocate(deferred_array);
  const uint32_t array_generation =
      array_record == nullptr ? 0 : array_record->generation;
  const Dictionary array_before = gc_policy_arena.snapshot();
  const uint64_t array_release_id = release_id_for(array_record);
  std::thread array_gc_thread([&]() {
    gc_policy_arena.release_from_gc_thread(array_record, array_release_id);
  });
  array_gc_thread.join();
  const Dictionary array_queued = gc_policy_arena.snapshot();
  bool array_gc_deferred_to_owner =
      array_record != nullptr &&
      array_record->active &&
      array_record->queued_for_owner_thread_release &&
      array_record->value.get_type() == Variant::ARRAY &&
      count(array_queued, "pendingGcReleaseCount") ==
          count(array_before, "pendingGcReleaseCount") + 1 &&
      count(array_queued, "gcEnqueueCount") ==
          count(array_before, "gcEnqueueCount") + 1 &&
      count(array_queued, "gcDirectRecycleCount") ==
          count(array_before, "gcDirectRecycleCount");
  const GodotTSXNativeVariantError array_drain_error =
      gc_policy_arena.drain_gc_queue_at_safepoint();
  array_gc_deferred_to_owner = array_gc_deferred_to_owner &&
      array_drain_error == JSB_NATIVE_VARIANT_OK &&
      !array_record->active &&
      array_record->generation == next_generation(array_generation);

  GodotTSXNativeVariantRecord *disposed_reference_record =
      gc_policy_arena.allocate(deferred_array);
  const uint32_t disposed_reference_generation =
      disposed_reference_record == nullptr
          ? 0
          : disposed_reference_record->generation;
  const uint64_t disposed_reference_release_id =
      release_id_for(disposed_reference_record);
  const GodotTSXNativeVariantError disposed_reference_error =
      gc_policy_arena.dispose(disposed_reference_record);
  const Dictionary disposed_reference_before_release =
      gc_policy_arena.snapshot();
  std::thread disposed_reference_gc_thread([&]() {
    gc_policy_arena.release_from_gc_thread(
        disposed_reference_record,
        disposed_reference_release_id);
  });
  disposed_reference_gc_thread.join();
  const Dictionary disposed_reference_after_release =
      gc_policy_arena.snapshot();
  const Dictionary disposed_reference_queued =
      gc_policy_arena.snapshot();
  const GodotTSXNativeVariantError disposed_reference_drain_error =
      gc_policy_arena.drain_gc_queue_at_safepoint();
  const Dictionary disposed_reference_after_drain =
      gc_policy_arena.snapshot();
  GodotTSXNativeVariantRecord *disposed_reference_reused =
      gc_policy_arena.allocate(int64_t(7));
  std::thread disposed_reference_late_gc_thread([&]() {
    gc_policy_arena.release_from_gc_thread(
        disposed_reference_record,
        disposed_reference_release_id);
  });
  disposed_reference_late_gc_thread.join();
  const Dictionary disposed_reference_after_late_release =
      gc_policy_arena.snapshot();
  const bool disposed_reference_record_deferred_to_owner =
      disposed_reference_error == JSB_NATIVE_VARIANT_OK &&
      disposed_reference_drain_error == JSB_NATIVE_VARIANT_OK &&
      disposed_reference_record != nullptr &&
      disposed_reference_record->value.get_type() == Variant::INT &&
      disposed_reference_record->generation ==
          next_generation(disposed_reference_generation) &&
      disposed_reference_reused == disposed_reference_record &&
      count(disposed_reference_queued, "pendingGcReleaseCount") ==
          count(disposed_reference_before_release, "pendingGcReleaseCount") + 1 &&
      count(disposed_reference_queued, "gcEnqueueCount") ==
          count(disposed_reference_before_release, "gcEnqueueCount") + 1 &&
      count(disposed_reference_queued, "gcDirectRecycleCount") ==
          count(disposed_reference_before_release, "gcDirectRecycleCount") &&
      count(disposed_reference_after_drain, "pendingGcReleaseCount") ==
          count(disposed_reference_before_release, "pendingGcReleaseCount") &&
      count(disposed_reference_after_drain, "drainedRecordCount") ==
          count(disposed_reference_before_release, "drainedRecordCount") + 1 &&
      count(disposed_reference_after_drain, "explicitRecycledRecordCount") ==
          count(disposed_reference_before_release, "explicitRecycledRecordCount") + 1 &&
      count(disposed_reference_after_late_release, "gcReleaseRequestCount") ==
          count(disposed_reference_before_release, "gcReleaseRequestCount") + 2 &&
      count(disposed_reference_after_late_release, "gcDirectRecycleCount") ==
          count(disposed_reference_before_release, "gcDirectRecycleCount") &&
      count(disposed_reference_after_late_release, "rejectedGcEnqueueCount") ==
          count(disposed_reference_before_release, "rejectedGcEnqueueCount") + 1;
  const uint64_t disposed_reference_reuse_release_id =
      release_id_for(disposed_reference_reused);
  std::thread disposed_reference_reuse_gc_thread([&]() {
    gc_policy_arena.release_from_gc_thread(
        disposed_reference_reused,
        disposed_reference_reuse_release_id);
  });
  disposed_reference_reuse_gc_thread.join();

  GodotTSXTypedBindingRegistry semantic_registry;
  GodotTSXNativeVariantArena &arena = semantic_registry.native_variants();

  Dictionary child;
  child["name"] = "native-variant-arena";
  Array nested;
  nested.push_back(child);

  std::vector<GodotTSXNativeVariantRecord *> records;
  records.reserve(257);
  records.push_back(arena.allocate(nested));
  for (int64_t index = 1; index < 257; index += 1) {
    records.push_back(arena.allocate(index));
  }

  GodotTSXNativeVariantRecord *first_record = records.front();
  const uint32_t first_generation = first_record == nullptr ? 0 : first_record->generation;
  const bool stable_record_addresses =
      first_record != nullptr &&
      records.back() != nullptr &&
      first_record == records.front() &&
      first_record->generation == first_generation &&
      first_record->value.get_type() == Variant::ARRAY;

  GodotTSXNativeVariantError wrong_thread_error = JSB_NATIVE_VARIANT_OK;
  GodotTSXNativeVariantRecord *wrong_thread_allocation = first_record;
  std::thread wrong_thread([&]() {
    wrong_thread_error = arena.dispose(first_record);
    wrong_thread_allocation = arena.allocate(Variant(int64_t(999)));
  });
  wrong_thread.join();
  const bool wrong_thread_rejected =
      wrong_thread_error == JSB_NATIVE_VARIANT_WRONG_THREAD &&
      wrong_thread_allocation == nullptr &&
      first_record != nullptr &&
      first_record->active;

  GodotTSXTypedBindingRegistry foreign_registry;
  GodotTSXNativeVariantRecord *foreign_record =
      foreign_registry.native_variants().allocate(Dictionary());
  const bool foreign_record_rejected =
      arena.dispose(foreign_record) == JSB_NATIVE_VARIANT_WRONG_RUNTIME;
  foreign_registry.native_variants().cancel_unpublished_record(foreign_record);
  const bool invalid_pointer_rejected = arena.dispose(
      reinterpret_cast<GodotTSXNativeVariantRecord *>(uintptr_t(1))) ==
      JSB_NATIVE_VARIANT_WRONG_RUNTIME;

  GodotTSXTypedBindingRegistry unconstructed_registry;
  GodotTSXNativeVariantArena &unconstructed_arena =
      unconstructed_registry.native_variants();
  GodotTSXNativeVariantRecord *constructed_record =
      unconstructed_arena.allocate(int64_t(1));
  GodotTSXNativeVariantRecord *unconstructed_record =
      constructed_record == nullptr ? nullptr : constructed_record + 1;
  const bool unconstructed_slot_rejected =
      constructed_record != nullptr &&
      !unconstructed_arena.owns_record(unconstructed_record) &&
      unconstructed_arena.dispose(unconstructed_record) ==
          JSB_NATIVE_VARIANT_WRONG_RUNTIME;
  unconstructed_arena.cancel_unpublished_record(constructed_record);

  GodotTSXNativeVariantRecord *disposed_record = arena.allocate(child);
  const uint32_t disposed_generation = disposed_record == nullptr ? 0 : disposed_record->generation;
  const uint64_t disposed_release_id = release_id_for(disposed_record);
  const int64_t free_before_dispose = int64_t(arena.snapshot().get("freeRecordCount", -1));
  const GodotTSXNativeVariantError dispose_error = arena.dispose(disposed_record);
  const int64_t free_after_dispose = int64_t(arena.snapshot().get("freeRecordCount", -1));
  const GodotTSXNativeVariantError duplicate_dispose_error = arena.dispose(disposed_record);
  const bool dispose_reserved_until_gc =
      dispose_error == JSB_NATIVE_VARIANT_OK &&
      duplicate_dispose_error == JSB_NATIVE_VARIANT_STALE_RECORD &&
      disposed_record != nullptr &&
      !disposed_record->active &&
      disposed_record->awaiting_gc_release &&
      disposed_record->value.get_type() == Variant::NIL &&
      disposed_record->generation == disposed_generation &&
      free_after_dispose == free_before_dispose;

  GodotTSXNativeVariantRecord *before_gc_record = arena.allocate(String("before-gc"));
  const uint64_t before_gc_release_id = release_id_for(before_gc_record);
  const bool no_reuse_before_gc =
      before_gc_record != nullptr && before_gc_record != disposed_record;

  std::thread gc_thread([&]() {
    const uint64_t first_release_id = release_id_for(first_record);
    arena.release_from_gc_thread(first_record, first_release_id);
    arena.release_from_gc_thread(first_record, first_release_id);
  });
  gc_thread.join();
  arena.release_from_gc_thread(disposed_record, disposed_release_id);
  arena.release_from_gc_thread(disposed_record, disposed_release_id);
  for (size_t index = 1; index < records.size(); index += 1) {
    arena.release_from_gc_thread(records[index], release_id_for(records[index]));
  }
  arena.release_from_gc_thread(before_gc_record, before_gc_release_id);

  const Dictionary queued_snapshot = arena.snapshot();
  const bool duplicate_enqueue_ignored =
      int64_t(queued_snapshot.get("pendingGcReleaseCount", -1)) == 2 &&
      int64_t(queued_snapshot.get("outstandingBackingStoreCount", -1)) == 0;
  const bool gc_thread_only_enqueued =
      first_record != nullptr &&
      first_record->active &&
      first_record->value.get_type() == Variant::ARRAY;

  const GodotTSXNativeVariantError drain_error = arena.drain_gc_queue_at_safepoint();
  const bool owner_thread_destroyed_references =
      drain_error == JSB_NATIVE_VARIANT_OK &&
      first_record != nullptr &&
      !first_record->active &&
      first_record->value.get_type() == Variant::NIL &&
      disposed_record != nullptr &&
      !disposed_record->awaiting_gc_release;
  const bool disposed_record_recycled_after_gc =
      disposed_record != nullptr &&
      disposed_record->generation ==
          (disposed_generation == std::numeric_limits<uint32_t>::max()
              ? 1
              : disposed_generation + 1);
  const bool stale_record_rejected =
      arena.dispose(disposed_record) == JSB_NATIVE_VARIANT_STALE_RECORD;

  GodotTSXNativeVariantRecord *reused_record = arena.allocate(String("reused"));
  const bool free_list_reused = reused_record == first_record;
  const bool generation_advanced =
      reused_record != nullptr &&
      reused_record->generation ==
          (first_generation == std::numeric_limits<uint32_t>::max()
              ? 1
              : first_generation + 1);
  arena.release_from_gc_thread(reused_record, release_id_for(reused_record));
  const GodotTSXNativeVariantError final_drain_error = arena.drain_gc_queue_at_safepoint();
  const Dictionary semantic_final_snapshot = arena.snapshot();

  GodotTSXTypedBindingRegistry teardown_registry;
  GodotTSXNativeVariantArena &teardown_arena = teardown_registry.native_variants();
  GodotTSXNativeVariantRecord *teardown_active = teardown_arena.allocate(nested);
  GodotTSXNativeVariantRecord *teardown_pending = teardown_arena.allocate(child);
  const uint64_t teardown_active_release_id = release_id_for(teardown_active);
  const uint64_t teardown_pending_release_id = release_id_for(teardown_pending);
  std::thread teardown_gc_thread([&]() {
    teardown_arena.release_from_gc_thread(
        teardown_active,
        teardown_active_release_id);
    teardown_arena.release_from_gc_thread(
        teardown_pending,
        teardown_pending_release_id);
  });
  teardown_gc_thread.join();
  const GodotTSXNativeVariantError first_teardown = teardown_arena.teardown();
  const GodotTSXNativeVariantError second_teardown = teardown_arena.teardown();
  const Dictionary teardown_snapshot = teardown_arena.snapshot();
  const bool teardown_idempotent =
      teardown_active != nullptr &&
      first_teardown == JSB_NATIVE_VARIANT_OK &&
      second_teardown == JSB_NATIVE_VARIANT_OK &&
      int64_t(teardown_snapshot.get("activeRecordCount", -1)) == 0 &&
      int64_t(teardown_snapshot.get("pendingGcReleaseCount", -1)) == 0 &&
      int64_t(teardown_snapshot.get("outstandingBackingStoreCount", -1)) == 0 &&
      bool(Variant(teardown_snapshot.get("disposed", false)));

  GodotTSXTypedBindingRegistry backing_store_barrier_registry;
  GodotTSXNativeVariantArena &backing_store_barrier_arena =
      backing_store_barrier_registry.native_variants();
  Array backing_store_barrier_value;
  backing_store_barrier_value.push_back(String("pending-backing-store"));
  GodotTSXNativeVariantRecord *backing_store_barrier_record =
      backing_store_barrier_arena.allocate(backing_store_barrier_value);
  const uint64_t backing_store_barrier_release_id =
      release_id_for(backing_store_barrier_record);
  const Dictionary backing_store_barrier_before =
      backing_store_barrier_arena.snapshot();
  const GodotTSXNativeVariantError backing_store_barrier_teardown_error =
      backing_store_barrier_arena.teardown();
  const Dictionary backing_store_barrier_rejected =
      backing_store_barrier_arena.snapshot();
  const bool backing_store_pending_teardown_rejected =
      backing_store_barrier_teardown_error ==
          JSB_NATIVE_VARIANT_BACKING_STORE_PENDING;
  const bool backing_store_pending_state_preserved =
      backing_store_barrier_record != nullptr &&
      backing_store_barrier_record->active &&
      backing_store_barrier_record->release_callback_pending &&
      backing_store_barrier_record->value.get_type() == Variant::ARRAY &&
      count(backing_store_barrier_before, "runtimeId") ==
          count(backing_store_barrier_rejected, "runtimeId") &&
      count(backing_store_barrier_before, "pageCount") ==
          count(backing_store_barrier_rejected, "pageCount") &&
      count(backing_store_barrier_before, "freeRecordCount") ==
          count(backing_store_barrier_rejected, "freeRecordCount") &&
      count(backing_store_barrier_before, "activeRecordCount") ==
          count(backing_store_barrier_rejected, "activeRecordCount") &&
      count(backing_store_barrier_before, "pendingGcReleaseCount") ==
          count(backing_store_barrier_rejected, "pendingGcReleaseCount") &&
      count(backing_store_barrier_before, "reservedRecordCount") ==
          count(backing_store_barrier_rejected, "reservedRecordCount") &&
      count(backing_store_barrier_before, "outstandingBackingStoreCount") == 1 &&
      count(backing_store_barrier_rejected, "outstandingBackingStoreCount") == 1 &&
      !bool(Variant(backing_store_barrier_before.get("disposed", true))) &&
      !bool(Variant(backing_store_barrier_rejected.get("disposed", true))) &&
      !bool(Variant(backing_store_barrier_rejected.get(
          "teardownInProgress",
          true)));
  std::thread backing_store_barrier_gc_thread([&]() {
    backing_store_barrier_arena.release_from_gc_thread(
        backing_store_barrier_record,
        backing_store_barrier_release_id);
  });
  backing_store_barrier_gc_thread.join();
  const GodotTSXNativeVariantError backing_store_barrier_drain_error =
      backing_store_barrier_arena.drain_gc_queue_at_safepoint();
  const GodotTSXNativeVariantError backing_store_barrier_final_teardown_error =
      backing_store_barrier_arena.teardown();
  const Dictionary backing_store_barrier_disposed =
      backing_store_barrier_arena.snapshot();
  const bool backing_store_callback_then_teardown_succeeded =
      backing_store_barrier_drain_error == JSB_NATIVE_VARIANT_OK &&
      backing_store_barrier_final_teardown_error == JSB_NATIVE_VARIANT_OK &&
      has_no_reserved_records(backing_store_barrier_disposed) &&
      bool(Variant(backing_store_barrier_disposed.get("disposed", false)));
  const GodotTSXNativeVariantError backing_store_barrier_restart_error =
      backing_store_barrier_arena.start_session();
  const Dictionary backing_store_barrier_restarted =
      backing_store_barrier_arena.snapshot();
  const bool backing_store_barrier_restart_succeeded =
      backing_store_barrier_restart_error == JSB_NATIVE_VARIANT_OK &&
      is_fresh_arena(backing_store_barrier_restarted);

  GodotTSXTypedBindingRegistry same_slot_registry;
  GodotTSXNativeVariantArena &same_slot_arena =
      same_slot_registry.native_variants();
  GodotTSXNativeVariantRecord *same_slot_record_a =
      same_slot_arena.allocate(packed_value);
  const uint64_t same_slot_release_id_a = release_id_for(same_slot_record_a);
  std::thread same_slot_a_gc_thread([&]() {
    same_slot_arena.release_from_gc_thread(
        same_slot_record_a,
        same_slot_release_id_a);
  });
  same_slot_a_gc_thread.join();
  GodotTSXNativeVariantRecord *same_slot_record_b =
      same_slot_arena.allocate(packed_value);
  const uint64_t same_slot_release_id_b = release_id_for(same_slot_record_b);
  const Dictionary same_slot_before_late = same_slot_arena.snapshot();
  std::thread same_slot_late_gc_thread([&]() {
    same_slot_arena.release_from_gc_thread(
        same_slot_record_a,
        same_slot_release_id_a);
  });
  same_slot_late_gc_thread.join();
  const Dictionary same_slot_after_late = same_slot_arena.snapshot();
  const bool same_slot_late_preserved_current =
      same_slot_record_a != nullptr && same_slot_record_b == same_slot_record_a &&
      same_slot_release_id_a != 0 && same_slot_release_id_b != 0 &&
      same_slot_release_id_b != same_slot_release_id_a &&
      same_slot_record_b->active && same_slot_record_b->release_callback_pending &&
      same_slot_record_b->release_id == same_slot_release_id_b &&
      same_slot_record_b->value.get_type() == Variant::PACKED_BYTE_ARRAY &&
      count(same_slot_after_late, "outstandingBackingStoreCount") ==
          count(same_slot_before_late, "outstandingBackingStoreCount") &&
      count(same_slot_after_late, "rejectedGcEnqueueCount") ==
          count(same_slot_before_late, "rejectedGcEnqueueCount") + 1 &&
      count(same_slot_after_late, "gcDirectRecycleCount") ==
          count(same_slot_before_late, "gcDirectRecycleCount");
  std::thread same_slot_b_gc_thread([&]() {
    same_slot_arena.release_from_gc_thread(
        same_slot_record_b,
        same_slot_release_id_b);
  });
  same_slot_b_gc_thread.join();
  const Dictionary same_slot_final = same_slot_arena.snapshot();
  const bool same_slot_late_release_id_rejected =
      same_slot_late_preserved_current &&
      has_no_reserved_records(same_slot_final) &&
      count(same_slot_final, "gcDirectRecycleCount") ==
          count(same_slot_before_late, "gcDirectRecycleCount") + 1;

  GodotTSXTypedBindingRegistry cross_session_registry;
  GodotTSXNativeVariantArena &cross_session_arena =
      cross_session_registry.native_variants();
  GodotTSXNativeVariantRecord *cross_session_record_a =
      cross_session_arena.allocate(packed_value);
  const uint64_t cross_session_release_id_a =
      release_id_for(cross_session_record_a);
  const uint32_t cross_session_runtime_a =
      cross_session_record_a == nullptr ? 0 : cross_session_record_a->runtime_id;
  const int64_t cross_session_page_count =
      count(cross_session_arena.snapshot(), "pageCount");
  std::thread cross_session_a_gc_thread([&]() {
    cross_session_arena.release_from_gc_thread(
        cross_session_record_a,
        cross_session_release_id_a);
  });
  cross_session_a_gc_thread.join();
  const GodotTSXNativeVariantError cross_session_teardown_error =
      cross_session_arena.teardown();
  const GodotTSXNativeVariantError cross_session_restart_error =
      cross_session_arena.start_session();
  GodotTSXNativeVariantRecord *cross_session_record_b =
      cross_session_arena.allocate(packed_value);
  const uint64_t cross_session_release_id_b =
      release_id_for(cross_session_record_b);
  const Dictionary cross_session_before_late =
      cross_session_arena.snapshot();
  std::thread cross_session_late_gc_thread([&]() {
    cross_session_arena.release_from_gc_thread(
        cross_session_record_a,
        cross_session_release_id_a);
  });
  cross_session_late_gc_thread.join();
  const Dictionary cross_session_after_late =
      cross_session_arena.snapshot();
  const bool cross_session_late_preserved_current =
      cross_session_teardown_error == JSB_NATIVE_VARIANT_OK &&
      cross_session_restart_error == JSB_NATIVE_VARIANT_OK &&
      cross_session_record_a != nullptr &&
      cross_session_record_b == cross_session_record_a &&
      cross_session_release_id_b != 0 &&
      cross_session_release_id_b != cross_session_release_id_a &&
      cross_session_record_b != nullptr && cross_session_record_b->active &&
      cross_session_record_b->runtime_id != cross_session_runtime_a &&
      cross_session_record_b->release_callback_pending &&
      cross_session_record_b->release_id == cross_session_release_id_b &&
      count(cross_session_after_late, "pageCount") == cross_session_page_count &&
      count(cross_session_after_late, "outstandingBackingStoreCount") ==
          count(cross_session_before_late, "outstandingBackingStoreCount") &&
      count(cross_session_after_late, "rejectedGcEnqueueCount") ==
          count(cross_session_before_late, "rejectedGcEnqueueCount") + 1 &&
      count(cross_session_after_late, "gcDirectRecycleCount") ==
          count(cross_session_before_late, "gcDirectRecycleCount");
  std::thread cross_session_b_gc_thread([&]() {
    cross_session_arena.release_from_gc_thread(
        cross_session_record_b,
        cross_session_release_id_b);
  });
  cross_session_b_gc_thread.join();
  const Dictionary cross_session_final = cross_session_arena.snapshot();
  const bool cross_session_late_release_id_rejected =
      cross_session_late_preserved_current &&
      has_no_reserved_records(cross_session_final) &&
      count(cross_session_final, "gcDirectRecycleCount") ==
          count(cross_session_before_late, "gcDirectRecycleCount") + 1;

  GodotTSXTypedBindingRegistry interleaving_registry;
  GodotTSXNativeVariantArena &interleaving_arena =
      interleaving_registry.native_variants();
  PackedByteArray interleaving_value;
  interleaving_value.push_back(uint8_t(9));
  GodotTSXNativeVariantRecord *interleaving_record =
      interleaving_arena.allocate(interleaving_value);
  const uint64_t interleaving_release_id =
      release_id_for(interleaving_record);
  bool direct_recycle_teardown_interleaving = false;
  if (interleaving_record != nullptr &&
      interleaving_release_id != 0) {
    interleaving_arena.debug_enable_direct_recycle_teardown_probe();
    std::thread interleaving_gc_thread([&]() {
      interleaving_arena.release_from_gc_thread(
          interleaving_record,
          interleaving_release_id);
    });
    const bool interleaving_claim_observed =
        interleaving_arena.debug_wait_for_direct_recycle_claim();
    if (interleaving_claim_observed) {
      bool interleaving_teardown_wait_observed = false;
      std::thread interleaving_resume_thread([&]() {
        interleaving_teardown_wait_observed =
            interleaving_arena
                .debug_resume_direct_recycle_when_teardown_waits();
      });
      const GodotTSXNativeVariantError interleaving_teardown_error =
          interleaving_arena.teardown();
      interleaving_resume_thread.join();
      interleaving_gc_thread.join();
      const bool interleaving_probe_succeeded =
          interleaving_arena
              .debug_direct_recycle_teardown_probe_succeeded();
      const Dictionary interleaving_teardown_snapshot =
          interleaving_arena.snapshot();
      const GodotTSXNativeVariantError interleaving_restart_error =
          interleaving_arena.start_session();
      const Dictionary interleaving_restart_snapshot =
          interleaving_arena.snapshot();
      direct_recycle_teardown_interleaving =
          interleaving_claim_observed &&
          interleaving_teardown_wait_observed &&
          interleaving_probe_succeeded &&
          interleaving_teardown_error == JSB_NATIVE_VARIANT_OK &&
          count(interleaving_teardown_snapshot, "gcDirectRecycleCount") == 1 &&
          count(interleaving_teardown_snapshot, "outstandingBackingStoreCount") == 0 &&
          count(interleaving_teardown_snapshot, "reservedRecordCount") == 0 &&
          bool(Variant(interleaving_teardown_snapshot.get("disposed", false))) &&
          interleaving_restart_error == JSB_NATIVE_VARIANT_OK &&
          is_fresh_arena(interleaving_restart_snapshot);
    } else {
      interleaving_arena.debug_cancel_direct_recycle_teardown_probe();
      interleaving_gc_thread.join();
    }
  } else if (interleaving_record != nullptr) {
    interleaving_arena.cancel_unpublished_record(interleaving_record);
  }

  GodotTSXTypedBindingRegistry publish_window_registry;
  GodotTSXNativeVariantArena &publish_window_arena =
      publish_window_registry.native_variants();
  Array publish_window_value;
  publish_window_value.push_back(int64_t(17));
  GodotTSXNativeVariantRecord *publish_window_record =
      publish_window_arena.allocate(publish_window_value);
  const uint64_t publish_window_release_id =
      release_id_for(publish_window_record);
  bool mpsc_publish_window_interleaving = false;
  Dictionary publish_window_before_publish;
  Dictionary publish_window_after_empty_drain;
  Dictionary publish_window_after_publish;
  Dictionary publish_window_after_drain;
  if (publish_window_record != nullptr && publish_window_release_id != 0) {
    publish_window_arena.debug_enable_owner_release_publish_probe();
    std::thread publish_window_gc_thread([&]() {
      publish_window_arena.release_from_gc_thread(
          publish_window_record,
          publish_window_release_id);
    });
    const bool publish_pause_observed =
        publish_window_arena.debug_wait_for_owner_release_publish_pause();
    if (publish_pause_observed) {
      publish_window_before_publish = publish_window_arena.snapshot();
      const GodotTSXNativeVariantError empty_drain_error =
          publish_window_arena.drain_gc_queue_at_safepoint();
      publish_window_after_empty_drain = publish_window_arena.snapshot();
      const GodotTSXNativeVariantError blocked_teardown_error =
          publish_window_arena.teardown();
      const bool publish_resumed =
          publish_window_arena.debug_resume_owner_release_publish();
      publish_window_gc_thread.join();
      const bool publish_probe_succeeded =
          publish_window_arena.debug_owner_release_publish_probe_succeeded();
      publish_window_after_publish = publish_window_arena.snapshot();
      const GodotTSXNativeVariantError published_drain_error =
          publish_window_arena.drain_gc_queue_at_safepoint();
      publish_window_after_drain = publish_window_arena.snapshot();
      const GodotTSXNativeVariantError publish_window_teardown_error =
          publish_window_arena.teardown();
      const GodotTSXNativeVariantError publish_window_restart_error =
          publish_window_arena.start_session();
      const Dictionary publish_window_restart = publish_window_arena.snapshot();
      mpsc_publish_window_interleaving =
          count(publish_window_before_publish, "pendingGcReleaseCount") == 1 &&
          count(publish_window_before_publish, "outstandingBackingStoreCount") == 1 &&
          count(publish_window_before_publish, "gcEnqueueCount") == 0 &&
          empty_drain_error == JSB_NATIVE_VARIANT_OK &&
          count(publish_window_after_empty_drain, "pendingGcReleaseCount") == 1 &&
          count(publish_window_after_empty_drain, "outstandingBackingStoreCount") == 1 &&
          count(publish_window_after_empty_drain, "drainedRecordCount") == 0 &&
          blocked_teardown_error == JSB_NATIVE_VARIANT_BACKING_STORE_PENDING &&
          !bool(Variant(publish_window_after_empty_drain.get("disposed", false))) &&
          publish_resumed && publish_probe_succeeded &&
          count(publish_window_after_publish, "pendingGcReleaseCount") == 1 &&
          count(publish_window_after_publish, "outstandingBackingStoreCount") == 0 &&
          count(publish_window_after_publish, "gcEnqueueCount") == 1 &&
          published_drain_error == JSB_NATIVE_VARIANT_OK &&
          count(publish_window_after_drain, "gcEnqueueCount") == 1 &&
          count(publish_window_after_drain, "drainedRecordCount") == 1 &&
          has_no_reserved_records(publish_window_after_drain) &&
          publish_window_teardown_error == JSB_NATIVE_VARIANT_OK &&
          publish_window_restart_error == JSB_NATIVE_VARIANT_OK &&
          is_fresh_arena(publish_window_restart);
    } else {
      publish_window_arena.debug_cancel_owner_release_publish_probe();
      publish_window_gc_thread.join();
      publish_window_arena.drain_gc_queue_at_safepoint();
    }
  } else if (publish_window_record != nullptr) {
    publish_window_arena.cancel_unpublished_record(publish_window_record);
  }

  GodotTSXTypedBindingRegistry stress_registry;
  GodotTSXNativeVariantArena &stress_arena = stress_registry.native_variants();
  bool concurrent_stress_passed = true;
  for (int64_t round = 0; round < 32 && concurrent_stress_passed; round += 1) {
    std::vector<GodotTSXNativeVariantRecord *> stress_records;
    stress_records.reserve(64);
    for (int64_t index = 0; index < 64; index += 1) {
      Dictionary stress_dictionary;
      stress_dictionary["round"] = round;
      stress_dictionary["index"] = index;
      Array stress_array;
      stress_array.push_back(stress_dictionary);
      GodotTSXNativeVariantRecord *record = stress_arena.allocate(
          index % 2 == 0 ? Variant(stress_array) : Variant(stress_dictionary));
      if (record == nullptr) {
        concurrent_stress_passed = false;
        break;
      }
      stress_records.push_back(record);
    }
    if (!concurrent_stress_passed) break;

    std::atomic<bool> enqueue_complete{false};
    std::thread stress_gc_thread([&]() {
      for (size_t index = 0; index < stress_records.size(); index += 1) {
        stress_arena.release_from_gc_thread(
            stress_records[index],
            release_id_for(stress_records[index]));
        if (index % 7 == 0) std::this_thread::yield();
      }
      enqueue_complete.store(true);
    });
    while (!enqueue_complete.load()) {
      const Dictionary concurrent_snapshot = stress_arena.snapshot();
      concurrent_stress_passed = concurrent_stress_passed &&
          count(concurrent_snapshot, "activeRecordCount") >= 0 &&
          count(concurrent_snapshot, "pendingGcReleaseCount") >= 0 &&
          stress_arena.drain_gc_queue_at_safepoint() == JSB_NATIVE_VARIANT_OK;
      std::this_thread::yield();
    }
    stress_gc_thread.join();
    concurrent_stress_passed = concurrent_stress_passed &&
        stress_arena.drain_gc_queue_at_safepoint() == JSB_NATIVE_VARIANT_OK;
    const Dictionary round_snapshot = stress_arena.snapshot();
    concurrent_stress_passed = concurrent_stress_passed &&
        has_no_reserved_records(round_snapshot) &&
        count(round_snapshot, "freeRecordCount") ==
            count(round_snapshot, "allocatedRecordCount");
  }
  const Dictionary stress_final_snapshot = stress_arena.snapshot();
  concurrent_stress_passed = concurrent_stress_passed &&
      has_no_reserved_records(stress_final_snapshot);

  GodotTSXTypedBindingRegistry multi_page_capacity_registry;
  GodotTSXNativeVariantArena &multi_page_capacity_arena =
      multi_page_capacity_registry.native_variants();
  static constexpr size_t multi_page_active_target = 4097;
  std::vector<GodotTSXNativeVariantRecord *> multi_page_records;
  multi_page_records.reserve(multi_page_active_target);
  PackedByteArray multi_page_value;
  multi_page_value.push_back(uint8_t(77));
  bool multi_page_allocations_succeeded = true;
  for (size_t index = 0; index < multi_page_active_target; index += 1) {
    GodotTSXNativeVariantRecord *record =
        multi_page_capacity_arena.allocate(multi_page_value);
    if (record == nullptr) {
      multi_page_allocations_succeeded = false;
      break;
    }
    multi_page_records.push_back(record);
  }
  const Dictionary multi_page_before_recycle =
      multi_page_capacity_arena.snapshot();
  const bool multi_page_active_boundary_reached =
      multi_page_allocations_succeeded &&
      multi_page_records.size() == multi_page_active_target &&
      count(multi_page_before_recycle, "activeRecordCount") ==
          int64_t(multi_page_active_target) &&
      count(multi_page_before_recycle, "pageCount") == 2 &&
      count(multi_page_before_recycle, "allocatedRecordCount") == 8192 &&
      count(multi_page_before_recycle, "outstandingBackingStoreCount") ==
          int64_t(multi_page_active_target);
  const bool multi_page_free_record_capacity_reserved =
      count(multi_page_before_recycle, "freeRecordCapacity") >=
      count(multi_page_before_recycle, "allocatedRecordCount");
  std::thread multi_page_gc_thread([&]() {
    for (GodotTSXNativeVariantRecord *record : multi_page_records) {
      multi_page_capacity_arena.release_from_gc_thread(
          record,
          release_id_for(record));
    }
  });
  multi_page_gc_thread.join();
  const Dictionary multi_page_after_recycle =
      multi_page_capacity_arena.snapshot();
  const bool multi_page_recycle_capacity_invariant =
      count(multi_page_after_recycle, "pageCount") ==
          count(multi_page_before_recycle, "pageCount") &&
      count(multi_page_after_recycle, "allocatedRecordCount") ==
          count(multi_page_before_recycle, "allocatedRecordCount") &&
      count(multi_page_after_recycle, "freeRecordCapacity") >=
          count(multi_page_after_recycle, "allocatedRecordCount") &&
      count(multi_page_after_recycle, "freeRecordCount") ==
          count(multi_page_after_recycle, "allocatedRecordCount") &&
      count(multi_page_after_recycle, "activeRecordCount") == 0 &&
      count(multi_page_after_recycle, "pendingGcReleaseCount") == 0 &&
      count(multi_page_after_recycle, "outstandingBackingStoreCount") == 0;

  GodotTSXNativeVariantRecord *checkpoint_record = live_arena.allocate(nested);
  const uint64_t checkpoint_release_id = release_id_for(checkpoint_record);
  std::thread checkpoint_gc_thread([&]() {
    live_arena.release_from_gc_thread(
        checkpoint_record,
        checkpoint_release_id);
  });
  checkpoint_gc_thread.join();
  evaluate_runtime_source_at_safepoint(
      "Promise.resolve(1); 'native-variant-arena-checkpoint'",
      "native-variant-arena-checkpoint.js");
  const bool v8_microtask_checkpoint_drained =
      checkpoint_record != nullptr &&
      !checkpoint_record->active &&
      checkpoint_record->value.get_type() == Variant::NIL &&
      has_no_reserved_records(live_arena.snapshot());
  const GodotTSXNativeVariantError live_teardown_error =
      typed_binding_registry.teardown_native_variants();
  const GodotTSXNativeVariantError live_restart_error =
      typed_binding_registry.start_native_variant_session();
  const Dictionary restored_live_snapshot = live_arena.snapshot();
  const bool live_arena_restored_fresh =
      live_teardown_error == JSB_NATIVE_VARIANT_OK &&
      live_restart_error == JSB_NATIVE_VARIANT_OK &&
      is_fresh_arena(restored_live_snapshot);

  foreign_registry.native_variants().teardown();
  unconstructed_registry.native_variants().teardown();
  gc_policy_registry.native_variants().teardown();
  semantic_registry.native_variants().teardown();
  stress_registry.native_variants().teardown();
  same_slot_registry.native_variants().teardown();
  cross_session_registry.native_variants().teardown();
  interleaving_registry.native_variants().teardown();
  publish_window_registry.native_variants().teardown();
  backing_store_barrier_registry.native_variants().teardown();
  multi_page_capacity_registry.native_variants().teardown();

  report["stableRecordAddresses"] = stable_record_addresses;
  report["freeListReused"] = free_list_reused;
  report["generationAdvanced"] = generation_advanced;
  report["foreignRecordRejected"] = foreign_record_rejected;
  report["invalidPointerRejected"] = invalid_pointer_rejected;
  report["unconstructedSlotRejected"] = unconstructed_slot_rejected;
  report["wrongThreadRejected"] = wrong_thread_rejected;
  report["disposeReservedUntilGc"] = dispose_reserved_until_gc;
  report["noReuseBeforeGc"] = no_reuse_before_gc;
  report["disposedRecordRecycledAfterGc"] = disposed_record_recycled_after_gc;
  report["duplicateEnqueueIgnored"] = duplicate_enqueue_ignored;
  report["gcThreadOnlyEnqueued"] = gc_thread_only_enqueued;
  report["ownerThreadDestroyedReferences"] = owner_thread_destroyed_references;
  report["packedGcDirectRecycle"] = packed_gc_direct_recycle;
  report["arrayGcDeferredToOwner"] = array_gc_deferred_to_owner;
  report["disposedReferenceRecordDeferredToOwner"] =
      disposed_reference_record_deferred_to_owner;
  report["v8MicrotaskCheckpointDrained"] = v8_microtask_checkpoint_drained;
  report["concurrentStressPassed"] = concurrent_stress_passed;
  report["liveArenaRestoredFresh"] = live_arena_restored_fresh;
  report["staleRecordRejected"] = stale_record_rejected;
  report["teardownIdempotent"] = teardown_idempotent;
  report["directRecycleTeardownInterleaving"] =
      direct_recycle_teardown_interleaving;
  report["mpscPublishWindowInterleaving"] =
      mpsc_publish_window_interleaving;
  report["mpscPublishWindowBeforePublish"] =
      publish_window_before_publish;
  report["mpscPublishWindowAfterEmptyDrain"] =
      publish_window_after_empty_drain;
  report["mpscPublishWindowAfterPublish"] =
      publish_window_after_publish;
  report["mpscPublishWindowAfterDrain"] =
      publish_window_after_drain;
  report["sameSlotLateReleaseIdRejected"] =
      same_slot_late_release_id_rejected;
  report["crossSessionLateReleaseIdRejected"] =
      cross_session_late_release_id_rejected;
  report["backingStorePendingTeardownRejected"] =
      backing_store_pending_teardown_rejected;
  report["backingStorePendingStatePreserved"] =
      backing_store_pending_state_preserved;
  report["backingStoreCallbackThenTeardownSucceeded"] =
      backing_store_callback_then_teardown_succeeded;
  report["backingStoreBarrierRestartSucceeded"] =
      backing_store_barrier_restart_succeeded;
  report["multiPageActiveBoundaryReached"] =
      multi_page_active_boundary_reached;
  report["multiPageFreeRecordCapacityReserved"] =
      multi_page_free_record_capacity_reserved;
  report["multiPageRecycleCapacityInvariant"] =
      multi_page_recycle_capacity_invariant;
  report["multiPageBeforeRecycle"] = multi_page_before_recycle;
  report["multiPageAfterRecycle"] = multi_page_after_recycle;
  report["activeRecordCount"] = restored_live_snapshot.get("activeRecordCount", -1);
  report["pendingGcReleaseCount"] = restored_live_snapshot.get("pendingGcReleaseCount", -1);
  report["outstandingBackingStoreCount"] =
      restored_live_snapshot.get("outstandingBackingStoreCount", -1);
  report["semanticArena"] = semantic_final_snapshot;
  report["stressArena"] = stress_final_snapshot;
  report["liveArena"] = restored_live_snapshot;
  report["ok"] =
      live_arena_initially_clean &&
      stable_record_addresses &&
      free_list_reused &&
      generation_advanced &&
      foreign_record_rejected &&
      invalid_pointer_rejected &&
      unconstructed_slot_rejected &&
      wrong_thread_rejected &&
      dispose_reserved_until_gc &&
      no_reuse_before_gc &&
      disposed_record_recycled_after_gc &&
      duplicate_enqueue_ignored &&
      gc_thread_only_enqueued &&
      owner_thread_destroyed_references &&
      packed_gc_direct_recycle &&
      array_gc_deferred_to_owner &&
      disposed_reference_record_deferred_to_owner &&
      v8_microtask_checkpoint_drained &&
      concurrent_stress_passed &&
      live_arena_restored_fresh &&
      stale_record_rejected &&
      teardown_idempotent &&
      direct_recycle_teardown_interleaving &&
      mpsc_publish_window_interleaving &&
      same_slot_late_release_id_rejected &&
      cross_session_late_release_id_rejected &&
      backing_store_pending_teardown_rejected &&
      backing_store_pending_state_preserved &&
      backing_store_callback_then_teardown_succeeded &&
      backing_store_barrier_restart_succeeded &&
      multi_page_active_boundary_reached &&
      multi_page_free_record_capacity_reserved &&
      multi_page_recycle_capacity_invariant &&
      final_drain_error == JSB_NATIVE_VARIANT_OK &&
      has_no_reserved_records(restored_live_snapshot);
  return report;
}

#endif

#ifdef DEBUG_ENABLED

Dictionary GodotTSXRuntime::consume_test_packed_array_signature_override_environment() {
  Dictionary result;
  result["ok"] = true;
  result["attempted"] = false;
  if (test_packed_array_signature_environment_consumed) {
    return result;
  }
  test_packed_array_signature_environment_consumed = true;

  OS *os = OS::get_singleton();
  if (os == nullptr) {
    result["ok"] = false;
    result["attempted"] = true;
    result["errorCode"] = "JSB_TEST_SIGNATURE_ENVIRONMENT_UNAVAILABLE";
    return result;
  }
  const String authorization = os->get_environment(GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH);
  const String override_path = os->get_environment(GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_FILE);
  os->unset_environment("GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH");
  os->unset_environment("GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_FILE");
  if (authorization.is_empty() && override_path.is_empty()) {
    return result;
  }
  result["attempted"] = true;
  if (authorization != GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_AUTHORIZATION) {
    result["ok"] = false;
    result["errorCode"] = "JSB_TEST_SIGNATURE_UNAUTHORIZED";
    return result;
  }

  const String normalized_path = override_path.replace("\\", "/");
  if (normalized_path.length() > 4096 ||
      !normalized_path.is_absolute_path() ||
      normalized_path.get_file() != GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_FILE_NAME ||
      normalized_path.find("/../") >= 0 ||
      normalized_path.ends_with("/..")) {
    result["ok"] = false;
    result["errorCode"] = "JSB_TEST_SIGNATURE_INVALID_PATH";
    return result;
  }
  Ref<FileAccess> override_file = FileAccess::open(normalized_path, FileAccess::READ);
  if (override_file.is_null() || override_file->get_length() > 65536) {
    result["ok"] = false;
    result["errorCode"] = "JSB_TEST_SIGNATURE_FILE_UNAVAILABLE";
    return result;
  }
  const Variant parsed = JSON::parse_string(override_file->get_as_text());
  if (parsed.get_type() != Variant::DICTIONARY) {
    result["ok"] = false;
    result["errorCode"] = "JSB_TEST_SIGNATURE_INVALID_JSON";
    return result;
  }
  const Dictionary document = parsed;
  if (document.size() != 3 ||
      String(document.get("schemaVersion", "")) != "godottsx-test-packed-array-signature-overrides-v1" ||
      String(document.get("authorization", "")) != GODOTTSX_TEST_PACKED_ARRAY_SIGNATURE_AUTHORIZATION ||
      Variant(document.get("overrides", Variant())).get_type() != Variant::ARRAY) {
    result["ok"] = false;
    result["errorCode"] = "JSB_TEST_SIGNATURE_INVALID_DOCUMENT";
    return result;
  }
  const Array overrides = document.get("overrides", Array());
  result = apply_test_packed_array_signature_overrides(overrides);
  result["attempted"] = true;
  if (bool(Variant(result.get("ok", false)))) {
    test_packed_array_signature_overrides = overrides.duplicate(true);
  }
  return result;
}

Dictionary GodotTSXRuntime::apply_test_packed_array_signature_overrides(const Array &overrides) {
  Dictionary result;
  result["ok"] = false;
  result["methodCount"] = int64_t(0);
  result["propertyCount"] = int64_t(0);
  if (overrides.is_empty() || overrides.size() > 64) {
    result["errorCode"] = "JSB_TEST_SIGNATURE_INVALID_COUNT";
    return result;
  }
  int64_t method_count = 0;
  int64_t property_count = 0;
  Array normalized_kinds;
  HashMap<String, bool> seen_members;

  for (int index = 0; index < overrides.size(); index += 1) {
    const Variant entry = overrides[index];
    if (entry.get_type() != Variant::DICTIONARY) {
      result["errorCode"] = "JSB_TEST_SIGNATURE_INVALID_ENTRY";
      result["entryIndex"] = int64_t(index);
      return result;
    }
    const Dictionary item = entry;
    if (item.size() != 4 || !item.has("kind") || !item.has("classId") ||
        !item.has("memberId") || !item.has("value") ||
        Variant(item.get("kind", Variant())).get_type() != Variant::STRING) {
      result["errorCode"] = "JSB_TEST_SIGNATURE_INVALID_ENTRY";
      result["entryIndex"] = int64_t(index);
      return result;
    }
    const String kind = String(item.get("kind", ""));
    int64_t class_id = 0;
    int64_t member_id = 0;
    int64_t value = 0;
    if (!parse_test_json_uint32_integer(item.get("classId", Variant()), class_id) ||
        !parse_test_json_uint32_integer(item.get("memberId", Variant()), member_id) ||
        !parse_test_json_uint32_integer(item.get("value", Variant()), value)) {
      result["errorCode"] = "JSB_TEST_SIGNATURE_INVALID_ENTRY";
      result["entryIndex"] = int64_t(index);
      return result;
    }
    if ((kind != "method" && kind != "property") ||
        class_id <= 0 || class_id > int64_t(std::numeric_limits<uint32_t>::max()) ||
        member_id <= 0 || member_id > int64_t(std::numeric_limits<uint32_t>::max()) ||
        value < 11 || value > 14) {
      result["errorCode"] = "JSB_TEST_SIGNATURE_INVALID_VALUE";
      result["entryIndex"] = int64_t(index);
      return result;
    }
    const String member_key = kind + String(":") + String::num_int64(class_id) + String(":") + String::num_int64(member_id);
    if (seen_members.has(member_key)) {
      result["errorCode"] = "JSB_TEST_SIGNATURE_DUPLICATE_MEMBER";
      result["entryIndex"] = int64_t(index);
      return result;
    }
    seen_members.insert(member_key, true);
    if (kind == "method") {
      const uint64_t signature = typed_binding_registry.typed_method_packed_array_signature(
          uint32_t(class_id), uint32_t(member_id));
      const GodotTSXPackedArrayKind current_kind = godottsx_packed_array_kind_at(signature, 0);
      if (signature == 0 || current_kind == GodotTSXPackedArrayKind::NONE ||
          current_kind == GodotTSXPackedArrayKind::INVALID) {
        result["errorCode"] = "JSB_TEST_SIGNATURE_MEMBER_NOT_PACKED";
        result["entryIndex"] = int64_t(index);
        return result;
      }
    } else {
      const GodotTSXPackedArrayKind current_kind = typed_binding_registry.typed_property_packed_array_kind(
          uint32_t(class_id), uint32_t(member_id));
      if (current_kind == GodotTSXPackedArrayKind::NONE ||
          current_kind == GodotTSXPackedArrayKind::INVALID) {
        result["errorCode"] = "JSB_TEST_SIGNATURE_MEMBER_NOT_PACKED";
        result["entryIndex"] = int64_t(index);
        return result;
      }
    }
  }

  for (int index = 0; index < overrides.size(); index += 1) {
    const Dictionary item = overrides[index];
    const String kind = String(item.get("kind", ""));
    const uint32_t class_id = uint32_t(int64_t(item.get("classId", 0)));
    const uint32_t member_id = uint32_t(int64_t(item.get("memberId", 0)));
    const uint8_t value = uint8_t(int64_t(item.get("value", 0)));
    const bool injected = kind == "method"
        ? typed_binding_registry.test_override_typed_method_packed_array_signature(class_id, member_id, uint64_t(value))
        : typed_binding_registry.test_override_typed_property_packed_array_kind(class_id, member_id, value);
    if (!injected) {
      result["errorCode"] = "JSB_TEST_SIGNATURE_MEMBER_NOT_BOUND";
      result["entryIndex"] = int64_t(index);
      return result;
    }
    if (kind == "method") {
      method_count += 1;
      normalized_kinds.push_back(int64_t(typed_binding_registry.typed_method_packed_array_kind(
          class_id, member_id, 0)));
    } else {
      property_count += 1;
      normalized_kinds.push_back(int64_t(typed_binding_registry.typed_property_packed_array_kind(
          class_id, member_id)));
    }
  }
  result["ok"] = true;
  result["methodCount"] = method_count;
  result["propertyCount"] = property_count;
  result["normalizedKinds"] = normalized_kinds;
  return result;
}
#endif

Dictionary GodotTSXRuntime::run_native_binding_self_test() {
  Dictionary report;
  report["selfTestSchemaVersion"] = "godottsx-native-binding-self-test-v1";

  Array original;
  original.push_back("original");
  GodotTSXVariantCellHandle handle;
  const GodotTSXVariantCellError create_error =
      typed_binding_registry.variant_cells().create(original, handle);
  report["cellCreateError"] = int64_t(create_error);
  if (create_error != JSB_VARIANT_CELL_OK) {
    report["ok"] = false;
    return report;
  }

  GodotTSXTypedArgDescriptorV2 descriptor;
  descriptor.value = GodotTSXTypedValueCodec::encode_variant(original);
  descriptor.handle = handle;
  descriptor.flags = GODOTTSX_TYPED_ARG_INOUT | GODOTTSX_TYPED_ARG_HANDLE;

  GodotTSXTypedCallFrame conflict_frame;
  const bool conflict_frame_ready =
      conflict_frame.push_v2(descriptor) && conflict_frame.push_v2(descriptor);
  Array first_value;
  first_value.push_back("first");
  Array second_value;
  second_value.push_back("second");
  const bool conflict_staged =
      conflict_frame_ready &&
      conflict_frame.stage_mutation(0, first_value) &&
      conflict_frame.stage_mutation(1, second_value);
  GodotTSXTypedCallResult conflict_result;
  if (conflict_staged) {
    conflict_result = typed_binding_registry.commit_mutations(conflict_frame);
  } else {
    conflict_result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
    conflict_result.message = GodotTSXTypedHandleStore::error_message(conflict_result.error);
  }

  Variant after_conflict;
  const GodotTSXVariantCellError conflict_read_error =
      typed_binding_registry.variant_cells().read(handle, after_conflict);
  const bool alias_conflict_zero_commit =
      conflict_read_error == JSB_VARIANT_CELL_OK &&
      after_conflict.get_type() == Variant::ARRAY &&
      Array(after_conflict).size() == 1 &&
      Array(after_conflict)[0] == Variant("original");
  report["aliasConflictError"] = conflict_result.message;
  report["aliasConflictZeroCommit"] = alias_conflict_zero_commit;

  GodotTSXTypedCallFrame equal_frame;
  const bool equal_frame_ready = equal_frame.push_v2(descriptor) && equal_frame.push_v2(descriptor);
  Array equal_value;
  equal_value.push_back("equal");
  const bool equal_staged =
      equal_frame_ready &&
      equal_frame.stage_mutation(0, equal_value) &&
      equal_frame.stage_mutation(1, equal_value);
  GodotTSXTypedCallResult equal_result;
  if (equal_staged) {
    equal_result = typed_binding_registry.commit_mutations(equal_frame);
  } else {
    equal_result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
  }
  Variant after_equal;
  const GodotTSXVariantCellError equal_read_error =
      typed_binding_registry.variant_cells().read(handle, after_equal);
  const bool equal_alias_commit =
      equal_result.error == GodotTSXTypedError::OK &&
      equal_read_error == JSB_VARIANT_CELL_OK &&
      after_equal.get_type() == Variant::ARRAY &&
      Array(after_equal).size() == 1 &&
      Array(after_equal)[0] == Variant("equal");
  report["equalAliasCommit"] = equal_alias_commit;

  GodotTSXTypedCallFrame missing_mutation_frame;
  const bool missing_mutation_frame_ready = missing_mutation_frame.push_v2(descriptor);
  GodotTSXTypedCallResult missing_mutation_result;
  if (missing_mutation_frame_ready) {
    missing_mutation_result = typed_binding_registry.commit_mutations(missing_mutation_frame);
  } else {
    missing_mutation_result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
  }
  const bool missing_mutation_rejected =
      missing_mutation_result.error == GodotTSXTypedError::JSB_TYPE_MISMATCH;
  report["missingMutationRejected"] = missing_mutation_rejected;

  GodotTSXTypedCallFrame duplicate_argument_frame;
  const bool duplicate_argument_frame_ready = duplicate_argument_frame.push_v2(descriptor);
  const bool duplicate_argument_staged =
      duplicate_argument_frame_ready &&
      duplicate_argument_frame.stage_mutation(0, equal_value) &&
      duplicate_argument_frame.stage_mutation(0, equal_value);
  GodotTSXTypedCallResult duplicate_argument_result;
  if (duplicate_argument_staged) {
    duplicate_argument_result = typed_binding_registry.commit_mutations(duplicate_argument_frame);
  } else {
    duplicate_argument_result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
  }
  const bool duplicate_argument_mutation_rejected =
      duplicate_argument_result.error == GodotTSXTypedError::JSB_TYPE_MISMATCH;
  report["duplicateArgumentMutationRejected"] = duplicate_argument_mutation_rejected;

  const GodotTSXVariantCellError release_error =
      typed_binding_registry.variant_cells().release(handle);
  report["cellReleaseError"] = int64_t(release_error);

  GodotTSXVariantCellStore &cell_store = typed_binding_registry.variant_cells();
  Array direct_array;
  direct_array.push_back("initial");
  const bool direct_array_passed = run_direct_indexed_cell_roundtrip(
      cell_store, direct_array, Variant("initial"), Variant("replacement"), Variant("appended"));
  const bool direct_dictionary_passed = run_direct_dictionary_cell_roundtrip(cell_store);

  PackedByteArray packed_byte;
  packed_byte.push_back(uint8_t(1));
  PackedInt32Array packed_int32;
  packed_int32.push_back(int32_t(1));
  PackedInt64Array packed_int64;
  packed_int64.push_back(int64_t(1));
  PackedFloat32Array packed_float32;
  packed_float32.push_back(float(1.0));
  PackedFloat64Array packed_float64;
  packed_float64.push_back(double(1.0));
  PackedStringArray packed_string;
  packed_string.push_back("initial");
  PackedVector2Array packed_vector2;
  packed_vector2.push_back(Vector2(1.0, 2.0));
  PackedVector3Array packed_vector3;
  packed_vector3.push_back(Vector3(1.0, 2.0, 3.0));
  PackedVector4Array packed_vector4;
  packed_vector4.push_back(Vector4(1.0, 2.0, 3.0, 4.0));
  PackedColorArray packed_color;
  packed_color.push_back(Color(0.1, 0.2, 0.3, 0.4));
  int64_t packed_byte_failure_stage = 0;
  const bool packed_byte_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_byte, int64_t(1), int64_t(2), int64_t(3), &packed_byte_failure_stage);
  const bool packed_int32_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_int32, int64_t(1), int64_t(2), int64_t(3));
  const bool packed_int64_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_int64, int64_t(1), int64_t(2), int64_t(3));
  const bool packed_float32_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_float32, 1.0, 2.0, 3.0);
  const bool packed_float64_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_float64, 1.0, 2.0, 3.0);
  const bool packed_string_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_string, String("initial"), String("replacement"), String("appended"));
  const bool packed_vector2_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_vector2, Vector2(1.0, 2.0), Vector2(3.0, 4.0), Vector2(5.0, 6.0));
  const bool packed_vector3_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_vector3, Vector3(1.0, 2.0, 3.0), Vector3(4.0, 5.0, 6.0), Vector3(7.0, 8.0, 9.0));
  const bool packed_vector4_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_vector4, Vector4(1.0, 2.0, 3.0, 4.0), Vector4(5.0, 6.0, 7.0, 8.0), Vector4(9.0, 10.0, 11.0, 12.0));
  const bool packed_color_passed = run_direct_indexed_cell_roundtrip(cell_store, packed_color, Color(0.1, 0.2, 0.3, 0.4), Color(0.5, 0.6, 0.7, 0.8), Color(0.9, 0.8, 0.7, 0.6));
  const bool packed_all_passed =
      packed_byte_passed && packed_int32_passed && packed_int64_passed &&
      packed_float32_passed && packed_float64_passed && packed_string_passed &&
      packed_vector2_passed && packed_vector3_passed && packed_vector4_passed &&
      packed_color_passed;

  GodotTSXVariantCellHandle error_handle;
  cell_store.create(packed_byte, error_handle);
  Variant ignored_value;
  const bool out_of_bounds_rejected =
      cell_store.get_indexed(error_handle, int64_t(99), ignored_value) == JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS;
  const bool type_mismatch_rejected =
      cell_store.set_indexed(error_handle, int64_t(0), String("invalid")) == JSB_VARIANT_CELL_TYPE_MISMATCH;
  const bool byte_range_rejected =
      cell_store.set_indexed(error_handle, int64_t(0), int64_t(-1)) == JSB_VARIANT_CELL_TYPE_MISMATCH &&
      cell_store.set_indexed(error_handle, int64_t(0), int64_t(256)) == JSB_VARIANT_CELL_TYPE_MISMATCH &&
      cell_store.set_indexed(error_handle, int64_t(0), int64_t(255)) == JSB_VARIANT_CELL_OK;
  cell_store.release(error_handle);

  GodotTSXVariantCellHandle int32_range_handle;
  cell_store.create(packed_int32, int32_range_handle);
  const bool int32_range_rejected =
      cell_store.set_indexed(int32_range_handle, int64_t(0), int64_t(std::numeric_limits<int32_t>::min()) - 1) == JSB_VARIANT_CELL_TYPE_MISMATCH &&
      cell_store.set_indexed(int32_range_handle, int64_t(0), int64_t(std::numeric_limits<int32_t>::max()) + 1) == JSB_VARIANT_CELL_TYPE_MISMATCH &&
      cell_store.set_indexed(int32_range_handle, int64_t(0), int64_t(std::numeric_limits<int32_t>::min())) == JSB_VARIANT_CELL_OK &&
      cell_store.set_indexed(int32_range_handle, int64_t(0), int64_t(std::numeric_limits<int32_t>::max())) == JSB_VARIANT_CELL_OK;
  cell_store.release(int32_range_handle);

  Array no_drain_array;
  no_drain_array.push_back("initial");
  GodotTSXVariantCellHandle no_drain_handle;
  cell_store.create(no_drain_array, no_drain_handle);
  const GodotTSXVariantCellStoreSnapshot before_direct_operations = cell_store.snapshot();
  int64_t no_drain_size = -1;
  Variant no_drain_value;
  const bool ordinary_operations_succeeded =
      cell_store.size(no_drain_handle, no_drain_size) == JSB_VARIANT_CELL_OK &&
      cell_store.get_indexed(no_drain_handle, int64_t(0), no_drain_value) == JSB_VARIANT_CELL_OK &&
      cell_store.set_indexed(no_drain_handle, int64_t(0), String("changed")) == JSB_VARIANT_CELL_OK &&
      cell_store.push_back(no_drain_handle, String("added")) == JSB_VARIANT_CELL_OK;
  const GodotTSXVariantCellStoreSnapshot after_direct_operations = cell_store.snapshot();
  const bool ordinary_operations_no_drain =
      ordinary_operations_succeeded &&
      after_direct_operations.release_queue_drain_count == before_direct_operations.release_queue_drain_count &&
      after_direct_operations.release_queue_drained_handle_count == before_direct_operations.release_queue_drained_handle_count &&
      after_direct_operations.safepoint_flush_count == before_direct_operations.safepoint_flush_count;
  cell_store.release(no_drain_handle);

  GodotTSXVariantCellHandle wrong_thread_handle;
  cell_store.create(direct_array, wrong_thread_handle);
  bool wrong_thread_rejected = false;
#if !defined(WEB_ENABLED)
  const bool wrong_thread_test_available = true;
  GodotTSXVariantCellError wrong_thread_error = JSB_VARIANT_CELL_OPERATION_FAILED;
  std::thread wrong_thread([&cell_store, &wrong_thread_handle, &wrong_thread_error]() {
    int64_t size = -1;
    wrong_thread_error = cell_store.size(wrong_thread_handle, size);
  });
  wrong_thread.join();
  wrong_thread_rejected = wrong_thread_error == JSB_VARIANT_CELL_WRONG_THREAD;
#else
  const bool wrong_thread_test_available = false;
#endif
  cell_store.release(wrong_thread_handle);

  GodotTSXVariantCellStore teardown_store;
  GodotTSXVariantCellHandle teardown_handle;
  teardown_store.create(direct_array, teardown_handle);
  teardown_store.teardown();
  int64_t teardown_size = -1;
  const GodotTSXVariantCellError teardown_access_error = teardown_store.size(teardown_handle, teardown_size);
  const bool teardown_access_rejected =
      teardown_access_error == JSB_VARIANT_CELL_STORE_DISPOSED ||
      teardown_access_error == JSB_VARIANT_CELL_STALE_HANDLE;

  GodotTSXVariantCellHandle stale_handle;
  cell_store.create(direct_array, stale_handle);
  cell_store.release(stale_handle);
  int64_t stale_size = -1;
  const bool stale_generation_rejected =
      cell_store.size(stale_handle, stale_size) == JSB_VARIANT_CELL_STALE_HANDLE;

  GodotTSXVariantCellHandle runtime_handle;
  cell_store.create(direct_array, runtime_handle);
  GodotTSXVariantCellHandle wrong_runtime_handle = runtime_handle;
  wrong_runtime_handle.runtime_id += 1;
  int64_t wrong_runtime_size = -1;
  const bool wrong_runtime_rejected =
      cell_store.size(wrong_runtime_handle, wrong_runtime_size) == JSB_VARIANT_CELL_WRONG_RUNTIME;
  cell_store.release(runtime_handle);

  GodotTSXVariantCellHandle queued_handle;
  cell_store.create(direct_array, queued_handle);
  const std::shared_ptr<GodotTSXVariantCellReleaseQueue> release_queue = cell_store.release_queue_token();
  const GodotTSXVariantCellStoreSnapshot before_safepoint = cell_store.snapshot();
  const bool queued =
      release_queue != nullptr &&
      release_queue->enqueue(queued_handle) == JSB_VARIANT_CELL_OK;
  const GodotTSXVariantCellError safepoint_error = cell_store.flush_release_queue_at_safepoint();
  const GodotTSXVariantCellStoreSnapshot after_safepoint = cell_store.snapshot();
  int64_t released_size = -1;
  const bool release_queue_safepoint_passed =
      queued &&
      safepoint_error == JSB_VARIANT_CELL_OK &&
      cell_store.size(queued_handle, released_size) == JSB_VARIANT_CELL_STALE_HANDLE &&
      after_safepoint.release_queue_drain_count == before_safepoint.release_queue_drain_count + 1 &&
      after_safepoint.release_queue_drained_handle_count == before_safepoint.release_queue_drained_handle_count + 1 &&
      after_safepoint.safepoint_flush_count == before_safepoint.safepoint_flush_count + 1;

  report["directArrayPassed"] = direct_array_passed;
  report["directDictionaryPassed"] = direct_dictionary_passed;
  report["packedBytePassed"] = packed_byte_passed;
  report["packedByteFailureStage"] = packed_byte_failure_stage;
  report["packedInt32Passed"] = packed_int32_passed;
  report["packedInt64Passed"] = packed_int64_passed;
  report["packedFloat32Passed"] = packed_float32_passed;
  report["packedFloat64Passed"] = packed_float64_passed;
  report["packedStringPassed"] = packed_string_passed;
  report["packedVector2Passed"] = packed_vector2_passed;
  report["packedVector3Passed"] = packed_vector3_passed;
  report["packedVector4Passed"] = packed_vector4_passed;
  report["packedColorPassed"] = packed_color_passed;
  report["outOfBoundsRejected"] = out_of_bounds_rejected;
  report["typeMismatchRejected"] = type_mismatch_rejected;
  report["packedRangeRejected"] = byte_range_rejected && int32_range_rejected;
  report["ordinaryOperationsNoDrain"] = ordinary_operations_no_drain;
  report["ordinaryOperationsSucceeded"] = ordinary_operations_succeeded;
  report["ordinaryDrainBefore"] = int64_t(before_direct_operations.release_queue_drain_count);
  report["ordinaryDrainAfter"] = int64_t(after_direct_operations.release_queue_drain_count);
  report["ordinaryDrainedHandlesBefore"] = int64_t(before_direct_operations.release_queue_drained_handle_count);
  report["ordinaryDrainedHandlesAfter"] = int64_t(after_direct_operations.release_queue_drained_handle_count);
  report["ordinarySafepointsBefore"] = int64_t(before_direct_operations.safepoint_flush_count);
  report["ordinarySafepointsAfter"] = int64_t(after_direct_operations.safepoint_flush_count);
  report["wrongThreadTestAvailable"] = wrong_thread_test_available;
  report["wrongThreadRejected"] = wrong_thread_rejected;
  report["teardownAccessRejected"] = teardown_access_rejected;
  report["packedAllPassed"] = packed_all_passed;
  report["staleGenerationRejected"] = stale_generation_rejected;
  report["wrongRuntimeRejected"] = wrong_runtime_rejected;
  report["releaseQueueSafepointPassed"] = release_queue_safepoint_passed;
  report["ok"] =
      conflict_result.error == GodotTSXTypedError::JSB_MUTATION_ALIAS_CONFLICT &&
      alias_conflict_zero_commit &&
      equal_alias_commit &&
      missing_mutation_rejected &&
      duplicate_argument_mutation_rejected &&
      direct_array_passed &&
      direct_dictionary_passed &&
      packed_all_passed &&
      out_of_bounds_rejected &&
      type_mismatch_rejected &&
      byte_range_rejected &&
      int32_range_rejected &&
      ordinary_operations_no_drain &&
      (!wrong_thread_test_available || wrong_thread_rejected) &&
      teardown_access_rejected &&
      stale_generation_rejected &&
      wrong_runtime_rejected &&
      release_queue_safepoint_passed &&
      release_error == JSB_VARIANT_CELL_OK;
  return report;
}

void GodotTSXRuntime::run_runtime_gc() {
  runtime_backend().run_gc();
  typed_binding_registry.native_variant_safepoint();
  flush_variant_cell_releases_at_safepoint();
  gc_run_count += 1;
  last_gc_unix_ms = Time::get_singleton()->get_ticks_msec();
  sample_runtime_memory();
}

void GodotTSXRuntime::record_commercial_script_diagnostic(const Dictionary &diagnostic) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  commercial_script_diagnostics.push_back(diagnostic);
#else
  commercial_script_diagnostics.push_back(diagnostic);
  while (commercial_script_diagnostics.size() > 200) {
    commercial_script_diagnostics.remove_at(0);
  }
#endif
}

void GodotTSXRuntime::record_runtime_diagnostic(const Dictionary &diagnostic) {
  Dictionary normalized = diagnostic.duplicate(true);
#if GODOTTSX_SHIPPING
  normalized["diagnosticSchemaVersion"] = "v1";
#else
  normalized["diagnosticSchemaVersion"] = "godottsx-diagnostic-v1";
#endif
  if (!normalized.has("severity")) {
    normalized["severity"] = "error";
  }
  if (!normalized.has("sourceMapIdentity")) {
    normalized["sourceMapIdentity"] = String(normalized.get(jsb_key_source_path(), ""));
  }
  record_diagnostic(normalized);
}

Array GodotTSXRuntime::get_recent_diagnostics() const {
  return recent_diagnostics.duplicate(true);
}

Array GodotTSXRuntime::get_recent_console_entries() {
  collect_console_entries();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  return recent_console_entries.snapshot();
#else
  return recent_console_entries.duplicate(true);
#endif
}

void GodotTSXRuntime::sample_runtime_memory() {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  const uint32_t clean_seq = v8_backend.peek_memory_sample_seq();
  if (clean_seq != 0 && clean_seq == last_memory_sample_seq) {
    memory_sample_count += 1;
    return;
  }
  const V8Runtime::MemorySample memory = v8_backend.sample_memory();
  if (!memory.available) {
    return;
  }
  last_memory_sample_seq = v8_backend.peek_memory_sample_seq();
  if (last_memory_sample.available &&
      memory.used_heap_size == last_memory_sample.used_heap_size &&
      memory.malloced_memory == last_memory_sample.malloced_memory &&
      memory.external_memory == last_memory_sample.external_memory) {
    memory_sample_count += 1;
    return;
  }
  last_memory_sample = memory;
  const uint64_t memory_used_size = uint64_t(memory.used_heap_size);
  const uint64_t malloc_size = uint64_t(memory.malloc_size());
#else
  Dictionary memory = runtime_backend().get_memory_usage();
  if (!bool(Variant(memory.get("available", false)))) {
    return;
  }
  last_memory_sample = memory.duplicate(true);
  const uint64_t memory_used_size = uint64_t(int64_t(memory.get("memoryUsedSize", 0)));
  const uint64_t malloc_size = uint64_t(int64_t(memory.get("mallocSize", 0)));
#endif
  memory_sample_count += 1;
  if (memory_used_size > peak_memory_used_size) {
    peak_memory_used_size = memory_used_size;
  }
  if (malloc_size > peak_malloc_size) {
    peak_malloc_size = malloc_size;
  }
}

void GodotTSXRuntime::register_script_instance() {
  instance_count += 1;
}

void GodotTSXRuntime::unregister_script_instance() {
  if (instance_count > 0) {
    instance_count -= 1;
  }
}

void GodotTSXRuntime::dispose_runtime() {
  dispose_runtime_internal(false);
}

bool GodotTSXRuntime::reject_v8_session_mutation(const String &operation) {
  if (!v8_backend.is_in_use()) return false;
  Dictionary diagnostic;
  diagnostic["ok"] = false;
  diagnostic["code"] = "runtime_session_busy";
  diagnostic["errorCode"] = "runtime_session_busy";
  diagnostic["operation"] = operation;
  diagnostic["message"] = "V8 execution is active; session state was not replaced. Retry after returning to the host.";
  // BUSY 只发布诊断，不清 options、bundle、epoch 或正在执行的绑定。
  record_diagnostic(diagnostic);
  return true;
}

void GodotTSXRuntime::_notification(int what) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (what == NOTIFICATION_PROCESS) {
#if GODOTTSX_SHIPPING
    if (initialized && godottsx_periodic_shipping_security_tick()) {
      dispose_runtime();
      return;
    }
#endif
    if (initialized && bundle_loaded && active_runtime_backend == &v8_backend &&
        !cached_is_host_js_dispatcher &&
        !v8_backend.is_cdp_server_active() &&
        !hot_reload_watch_enabled &&
        (!v8_backend.has_pending_session_timers() || !v8_backend.has_due_session_timers())) {
      return;
    }
    on_process_notification();
    return;
  }
  if (what == NOTIFICATION_ENTER_TREE || what == NOTIFICATION_PATH_RENAMED) {
    canonical_main_path_checked = true;
#if GODOTTSX_SHIPPING
    is_at_canonical_main_path = is_inside_tree() && String(get_path()) == "/root/Main/GdNativeCoreNode";
#else
    is_at_canonical_main_path = is_inside_tree() && String(get_path()) == "/root/Main/GodotTSXRuntime";
#endif
#if GODOTTSX_PUBLIC_GDEXTENSION
    if (what == NOTIFICATION_ENTER_TREE) {
      attach_watched_scene_tree();
    }
#endif
  } else if (what == NOTIFICATION_EXIT_TREE) {
    is_at_canonical_main_path = false;
    canonical_main_path_checked = false;
#if GODOTTSX_PUBLIC_GDEXTENSION
    detach_watched_scene_tree(true);
#endif
  }
#if GODOTTSX_PUBLIC_GDEXTENSION
  if (what == NOTIFICATION_PREDELETE && !v8_backend.is_in_use()) {
    detach_watched_scene_tree(true);
  }
#endif
#endif
  if (what == NOTIFICATION_PREDELETE && v8_backend.is_in_use()) {
    // Godot 仍可能执行 Node 摘树/子树清理；这里只保护活动 isolate 的实际析构。
    cancel_free();
    if (v8_backend.is_deferred_free_only_needed()) {
      if (!deferred_free_scheduled) {
        deferred_free_scheduled = true;
        call_deferred("free");
      }
      return;
    }
    deferred_free_scheduled = false;
    reject_v8_session_mutation("free");
    return;
  }
  if (what == NOTIFICATION_PREDELETE) {
    deferred_free_scheduled = false;
  }
}

void GodotTSXRuntime::wipe_staged_protected_modules() noexcept {
  for (auto &m : staged_protected_modules) {
    m.wipe_in_place();
  }
  staged_protected_modules.clear();
  staged_protected_modules.shrink_to_fit();
}

void GodotTSXRuntime::dispose_runtime_internal(bool preserve_reload_state) {
  if (reject_v8_session_mutation("dispose_runtime")) return;
  wipe_staged_protected_modules();
#if GODOTTSX_RUNTIME_VARIANT_V8 && !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED)
  if (lifecycle_observations_pending) {
    lifecycle_observations_pending = false;
    collect_console_entries();
  }
#endif
  teardown_backend_session();
  release_backend_payload_handles();
#if GODOTTSX_RUNTIME_VARIANT_V8
  active_runtime_backend = &v8_backend;
#else
  active_runtime_backend = &quickjs;
#endif
  active_backend_session_is_host = false;
  initialized = false;
  bundle_name = "";
  if (!preserve_reload_state) {
    instance_count = 0;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    active_process_script_instance_count = 0;
#endif
  }
  bundle_loaded = false;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  refresh_runtime_process_mode();
#endif
  recent_events.clear();
  recent_dispatch_results.clear();
  recent_diagnostics.clear();
  recent_console_entries.clear();
  recent_debug_hits.clear();
  if (!preserve_reload_state) {
    commercial_script_diagnostics.clear();
  }
  loaded_bundle_manifest.clear();
  loaded_bundle_manifest_path = String();
  hot_reload_last_poll_msec = 0;
  hot_reload_watched_manifest_mtime = 0;
  hot_reload_watched_entry_mtime = 0;
  hot_reload_watched_manifest_path = String();
  hot_reload_watched_entry_path = String();
  if (!preserve_reload_state) {
    hot_reload_watch_enabled = false;
    hot_reload_auto_trigger_count = 0;
    last_hot_reload_result.clear();
    committed_bundle_source_image.clear();
    script_records.clear();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    clear_runtime_fast_slot_table(this, false);
    ++fast_records_epoch;
    if (fast_records_epoch == 0) fast_records_epoch = 1;
    fast_script_records.clear();
#if GODOTTSX_ENABLE_TEST_PROBES
    materialized_fast_script_record_count = 0;
    materialize_fast_script_record_call_count = 0;
#endif
#endif
    last_reload_result.clear();
    reload_transaction_state = "idle";
    reload_in_progress = false;
  }
  debug_breakpoints.clear();
  has_debug_breakpoints = false;
  debug_pause_reason.clear();
#if GODOTTSX_RUNTIME_VARIANT_V8
  requested_runtime_engine = "v8";
  native_runtime_platform = "windows";
#else
  requested_runtime_engine = "quickjs-ng";
  native_runtime_platform = "editor";
#endif
  set_dispatcher_backend("native-typed-binding");
  backend_selection_error = "";
  if (!preserve_reload_state) {
    payload_store.clear();
  }
  input_mouse_down_edges.clear();
  input_mouse_up_edges.clear();
  input_touches.clear();
  input_touch_start_edges = 0;
  debugger_paused = false;
  debug_step_mode = false;
  dispatch_count = 0;
  failed_dispatch_count = 0;
  reload_count = 0;
  reload_failure_count = 0;
  reload_rollback_count = 0;
  gc_run_count = 0;
  last_gc_unix_ms = 0;
  last_reload_unix_ms = 0;
  memory_sample_count = 0;
  peak_memory_used_size = 0;
  peak_malloc_size = 0;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  last_memory_sample = {};
  last_memory_sample_seq = 0;
#else
  last_memory_sample.clear();
#if GODOTTSX_RUNTIME_VARIANT_V8
  lifecycle_observations_pending = false;
  last_compact_timer_pump_frame = UINT64_MAX;
#endif
#endif
  if (script_language_debug_snapshot_clearer != nullptr) {
    script_language_debug_snapshot_clearer();
  }
}

Dictionary GodotTSXRuntime::make_dispatch_error(const String &code, const String &message, const Dictionary &payload) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["error"] = code;
  error["message"] = message;
  error["payload"] = payload.duplicate(true);
  error["lastError"] = runtime_backend().get_last_error();
  return error;
}

static Dictionary make_dispatch_receipt(const String &event_type, const String &handle,
    const Dictionary &js_result, uint64_t duration_usec) {
  Dictionary result;
  result["ok"] = js_result.has("ok") ? bool(Variant(js_result["ok"])) : true;
  result["eventType"] = event_type;
  result["handle"] = handle;
  result["dispatchResult"] = js_result.duplicate(true);
  result["jsResult"] = js_result.duplicate(true);
  result["durationMs"] = double(duration_usec) / 1000.0;
  return result;
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
Dictionary GodotTSXRuntime::LifecycleResult::to_dictionary(const SnapshotKeyCache *keys) const {
  const String eff_event_type = (slow && !slow->event_type.is_empty())
      ? slow->event_type
      : (fast_method_id != 0
            ? (keys != nullptr
                  ? keys->event_type_for(uint32_t(fast_method_id))
                  : lifecycle_event_type_for_method_id(uint32_t(fast_method_id)))
            : String());
  const String eff_handle = (slow && !slow->handle.is_empty())
      ? slow->handle
      : (fast_record ? fast_record->ensure_handle() : String());
  const Dictionary err_dict = (slow && slow->last_error.get_type() == Variant::DICTIONARY)
      ? Dictionary(slow->last_error).duplicate(true) : Dictionary();
  if (fast_status != V8Runtime::FastLifecycleStatus::FallbackOrDecoded) {
    if (keys != nullptr) {
      const size_t st_idx = static_cast<size_t>(fast_status) < keys->status_vars.size()
          ? static_cast<size_t>(fast_status) : 0;
      const Variant &v_status = keys->status_vars[st_idx];
      const Variant v_handle(eff_handle);
      Dictionary val1;
      val1[keys->k_status] = v_status;
      val1[keys->k_handle] = v_handle;
      Dictionary wrap1;
      wrap1[keys->k_ok] = keys->v_true;
      wrap1[keys->k_value] = val1;
      Dictionary val2;
      val2[keys->k_status] = v_status;
      val2[keys->k_handle] = v_handle;
      Dictionary wrap2;
      wrap2[keys->k_ok] = keys->v_true;
      wrap2[keys->k_value] = val2;
      Dictionary result;
      result[keys->k_ok] = keys->v_true;
      result[keys->k_event_type] = eff_event_type;
      result[keys->k_handle] = v_handle;
      result[keys->k_dispatch_result] = wrap1;
      result[keys->k_js_result] = wrap2;
      result[keys->k_duration_ms] = double(duration_usec) / 1000.0;
      result[keys->k_last_error] = err_dict;
      return result;
    }
    const char *status_name = "";
    switch (fast_status) {
      case V8Runtime::FastLifecycleStatus::Started: status_name = "started"; break;
      case V8Runtime::FastLifecycleStatus::Updated: status_name = "updated"; break;
      case V8Runtime::FastLifecycleStatus::PhysicsUpdated: status_name = "physics_updated"; break;
      case V8Runtime::FastLifecycleStatus::ExitedTree: status_name = "exited_tree"; break;
      case V8Runtime::FastLifecycleStatus::EnteredTree: status_name = "entered_tree"; break;
      case V8Runtime::FastLifecycleStatus::AlreadyStarted: status_name = "already_started"; break;
      case V8Runtime::FastLifecycleStatus::MissingInstance: status_name = "missing_instance"; break;
      default: break;
    }
    Dictionary value;
    value["status"] = status_name;
    value["handle"] = eff_handle;
    Dictionary wrapped;
    wrapped["ok"] = true;
    wrapped["value"] = value;
    Dictionary result = make_dispatch_receipt(eff_event_type, eff_handle, wrapped, duration_usec);
    result["lastError"] = err_dict;
    return result;
  }
  const Dictionary js_dict = (slow && slow->js_result.get_type() == Variant::DICTIONARY)
      ? Dictionary(slow->js_result) : Dictionary();
  Dictionary result = make_dispatch_receipt(eff_event_type, eff_handle, js_dict, duration_usec);
  result["lastError"] = err_dict;
  return result;
}
#endif

Dictionary GodotTSXRuntime::make_dispatch_ok(const String &event_type, const Dictionary &payload,
    const Dictionary &js_result, uint64_t duration_usec) const {
  Dictionary result = make_dispatch_receipt(event_type, String(payload.get("handle", "")), js_result, duration_usec);
  result["lastError"] = runtime_backend().get_last_error();
  return result;
}

String GodotTSXRuntime::default_dispatcher_backend() const {
#if defined(WEB_ENABLED)
  return "web-wasm-typed-abi";
#else
  return "native-typed-binding";
#endif
}

void GodotTSXRuntime::set_dispatcher_backend(const String &backend) {
  dispatcher_backend = backend;
  cached_is_host_js_dispatcher = (backend == "web-wasm-typed-abi");
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (initialized && typed_bindings_installed) {
    refresh_runtime_process_mode();
  }
#endif
}

Dictionary GodotTSXRuntime::select_runtime_backend() const {
  if (dispatcher_backend == "web-wasm-typed-abi") {
    Dictionary backend;
    backend["id"] = "web-minigame-host-jsvm";
    backend["kind"] = "minigame-host";
    backend["platform"] = native_runtime_platform;
    backend["engine"] = "minigame-host-jsvm";
    backend["requestedEngine"] = requested_runtime_engine;
    Array available_engines;
    available_engines.push_back("wechat-jsvm");
    available_engines.push_back("douyin-jsvm");
    backend["availableEngines"] = available_engines;
    backend["implemented"] = true;
    backend["active"] = true;
    backend["selectionStatus"] = "dispatcher-only";
    backend["selectionPolicy"] = "host-jsvm-no-embedded-engine";
    backend["commercialSelectable"] = false;
    backend["artifactKind"] = "web-gdextension-side-module";
    backend["buildGate"] = "";
    backend["targetEvidenceRequired"] = false;
    backend["targetEvidenceClosed"] = false;
    backend["targetEvidenceGate"] = "";
    backend["targetEvidenceStatus"] = "deferred";
    backend["fallbackAllowed"] = false;
    backend["fallbackApplied"] = false;
    backend["embeddedJsEngineIncluded"] = false;
#if GODOTTSX_SHIPPING
    backend["runtimeContract"] = "v2";
#else
    backend["runtimeContract"] = "godottsx-typed-abi-v2";
#endif
    backend["dispatcherBackend"] = dispatcher_backend;
    return backend;
  }

  Array available_engines = available_engines_for_runtime_platform(native_runtime_platform);
  const String selected_engine = backend_selection_error.is_empty() ? requested_runtime_engine : requested_runtime_engine;

  Dictionary backend = runtime_backend().get_backend_descriptor();
  const bool backend_implemented = bool(Variant(backend.get("implemented", backend_selection_error.is_empty())));
  const bool backend_commercial_selectable = bool(Variant(backend.get("commercialSelectable", backend_selection_error.is_empty())));
  const bool target_evidence_closed = target_evidence_closed_for_runtime_backend(native_runtime_platform, requested_runtime_engine, backend);
  backend["id"] = String(native_runtime_platform) + String("-") + selected_engine;
  backend["kind"] = "native-embedded";
  backend["platform"] = native_runtime_platform;
  backend["engine"] = backend_selection_error.is_empty() ? requested_runtime_engine : selected_engine;
  backend["requestedEngine"] = requested_runtime_engine;
  backend["runtimePlatform"] = native_runtime_platform;
  backend["availableEngines"] = available_engines;
  backend["implemented"] = backend_implemented;
  backend["active"] = bool(Variant(backend.get("active", backend_selection_error.is_empty())));
  backend["selectionStatus"] = String(backend.get("selectionStatus", backend_selection_error.is_empty() ? String("selected") : backend_selection_error));
  backend["selectionPolicy"] = String(backend.get("selectionPolicy", "no-fallback"));
  backend["commercialSelectable"] = backend_commercial_selectable && target_evidence_closed && backend_selection_error.is_empty();
  backend["artifactKind"] = artifact_kind_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  backend["buildGate"] = build_gate_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  backend["targetEvidenceRequired"] = target_evidence_required_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  backend["targetEvidenceClosed"] = target_evidence_closed;
  backend["targetEvidenceGate"] = target_evidence_gate_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  backend["targetEvidenceStatus"] = target_evidence_status_for_runtime_backend(native_runtime_platform, requested_runtime_engine, target_evidence_closed);
  backend["fallbackAllowed"] = false;
  backend["fallbackApplied"] = false;
  backend["embeddedJsEngineIncluded"] = bool(Variant(backend.get("embeddedJsEngineIncluded", backend_selection_error.is_empty())));
  backend["runtimeContract"] = String(
      backend.get("runtimeContract", JSB_OBF_GD_STR("godottsx-jsenv-v1", 0x59a2b301u)));
  if (!backend_selection_error.is_empty()) {
    backend["errorCode"] = backend_selection_error;
  }
  return backend;
}

void GodotTSXRuntime::switch_backend_session(
    NativeJsRuntimeBackend *selected_backend,
    bool host_dispatcher) {
  if (reject_v8_session_mutation("switch_backend_session")) return;
  if (selected_backend == nullptr) {
#if GODOTTSX_RUNTIME_VARIANT_V8
    selected_backend = &v8_backend;
#else
    selected_backend = &quickjs;
#endif
  }
  const bool backend_changed =
      selected_backend != active_runtime_backend ||
      host_dispatcher != active_backend_session_is_host;
  const bool failed_selection_replaces_live_session =
      !backend_selection_error.is_empty() && initialized;
  if (backend_changed || failed_selection_replaces_live_session) {
    teardown_backend_session();
  }
  active_runtime_backend = selected_backend;
  active_backend_session_is_host = host_dispatcher;
}

void GodotTSXRuntime::teardown_backend_session() {
  if (reject_v8_session_mutation("teardown_backend_session")) return;
  wipe_staged_protected_modules();
  set_process(false);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  runtime_process_enabled = false;
  last_session_timer_frame = uint64_t(-1);
#endif

  Dictionary teardown;
  const Dictionary native_variant_before =
      typed_binding_registry.native_variants().snapshot();
  const bool native_variant_was_disposed =
      bool(Variant(native_variant_before.get("disposed", false)));
  teardown["nativeVariantBefore"] = native_variant_before;
  teardown["nativeVariantAlreadyDisposed"] = native_variant_was_disposed;
  teardown["variantCellBefore"] =
      typed_binding_registry.variant_cells().snapshot().to_dictionary();
  teardown["typedObjectArenaBefore"] =
      v8_backend.get_runtime_stats().get("typedObjectArena", Dictionary());

  invalidate_web_event_receiver_cache();
  dispose_web_typed_abi_v2_session();
  dispose_typed_bindings_if_installed();
  clear_typed_signal_callable_cache_for_runtime(this);

#if GODOTTSX_RUNTIME_VARIANT_V8
  NativeJsRuntimeBackend *backends[] = {
      &v8_backend,
  };
#else
  NativeJsRuntimeBackend *backends[] = {
      &quickjs,
      &v8_backend,
      &javascriptcore_backend,
      &nodejs_backend,
  };
#endif
  for (NativeJsRuntimeBackend *backend : backends) {
    backend->dispose_typed_godot_bindings(&typed_binding_registry);
  }
  for (NativeJsRuntimeBackend *backend : backends) {
    backend->dispose();
  }

  typed_binding_registry.variant_cells().flush_release_queue();
  typed_binding_registry.variant_cells().teardown();
  const GodotTSXNativeVariantError native_safepoint_error =
      native_variant_was_disposed
      ? JSB_NATIVE_VARIANT_OK
      : typed_binding_registry.native_variant_safepoint();
  const GodotTSXNativeVariantError native_teardown_error =
      typed_binding_registry.teardown_native_variants();
  typed_binding_registry.clear_object_handles();

  bool all_backends_disposed = true;
  for (NativeJsRuntimeBackend *backend : backends) {
    const Dictionary stats = backend->get_runtime_stats();
    if (bool(Variant(stats.get("initialized", false)))) {
      all_backends_disposed = false;
    }
  }
  teardown["allBackendsDisposed"] = all_backends_disposed;
  teardown["nativeVariantSafepointError"] = int64_t(native_safepoint_error);
  teardown["nativeVariantTeardownError"] = int64_t(native_teardown_error);
  const bool teardown_ok =
      all_backends_disposed &&
      native_safepoint_error == JSB_NATIVE_VARIANT_OK &&
      native_teardown_error == JSB_NATIVE_VARIANT_OK;
  teardown["ok"] = teardown_ok;
  teardown["status"] = teardown_ok ? String("disposed") : String("error");
  if (!teardown_ok) {
    teardown["errorCode"] = native_teardown_error ==
            JSB_NATIVE_VARIANT_BACKING_STORE_PENDING
        ? String("JSB_NATIVE_VARIANT_BACKING_STORE_PENDING")
        : String("JSB_NATIVE_VARIANT_BACKEND_SESSION_TEARDOWN_FAILED");
    backend_selection_error = String(teardown["errorCode"]);
  }
  teardown["nativeVariantAfter"] =
      typed_binding_registry.native_variants().snapshot();
  teardown["variantCellAfter"] =
      typed_binding_registry.variant_cells().snapshot().to_dictionary();
  teardown["typedObjectArenaAfter"] =
      v8_backend.get_runtime_stats().get("typedObjectArena", Dictionary());
  last_backend_session_teardown = teardown;

  initialized = false;
  typed_bindings_installed = false;
  typed_bindings_backend = nullptr;
  active_backend_session_is_host = false;
}

void GodotTSXRuntime::install_typed_bindings_if_initialized() {
  if (!initialized) {
    return;
  }
  if (typed_bindings_installed && typed_bindings_backend == active_runtime_backend) {
    return;
  }
  dispose_typed_bindings_if_installed();
  if (typed_binding_registry.start_native_variant_session() != JSB_NATIVE_VARIANT_OK) {
    initialized = false;
    backend_selection_error = "JSB_NATIVE_VARIANT_SESSION_START_FAILED";
    set_process(false);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    runtime_process_enabled = false;
#endif
    return;
  }
  if (typed_binding_registry.variant_cells().start_session() != JSB_VARIANT_CELL_OK) {
    return;
  }
  if (!runtime_backend().install_typed_godot_bindings(
          &typed_binding_registry)) {
    const Dictionary backend_install_error =
        runtime_backend().get_last_error().duplicate(true);
    const String install_error =
        "JSB_TYPED_GODOT_BINDINGS_INSTALL_FAILED";
    backend_selection_error = install_error;
    initialized = false;
    set_process(false);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    runtime_process_enabled = false;
#endif
    teardown_backend_session();
    last_backend_session_teardown["typedBindingsInstallError"] =
        backend_install_error;
    backend_selection_error = install_error;
    initialized = false;
    set_process(false);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    runtime_process_enabled = false;
#endif
    return;
  }
#ifdef DEBUG_ENABLED
  if (!test_packed_array_signature_overrides.is_empty()) {
    const Dictionary replay = apply_test_packed_array_signature_overrides(
        test_packed_array_signature_overrides);
    if (!bool(Variant(replay.get("ok", false)))) {
      Dictionary diagnostic = replay.duplicate(true);
      diagnostic["code"] = "test_packed_array_signature_replay_failed";
      diagnostic["severity"] = "error";
      record_diagnostic(diagnostic);
      return;
    }
  }
#endif
  typed_bindings_installed = true;
  typed_bindings_backend = active_runtime_backend;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  refresh_runtime_process_mode();
#else
  set_process(true);
#endif
}

void GodotTSXRuntime::dispose_typed_bindings_if_installed() {
  if (!typed_bindings_installed) {
    return;
  }
  bool disposed = false;
  if (typed_bindings_backend == nullptr || typed_bindings_backend == active_runtime_backend) {
    disposed = runtime_backend().dispose_typed_godot_bindings(&typed_binding_registry);
  } else {
    disposed = typed_bindings_backend->dispose_typed_godot_bindings(&typed_binding_registry);
  }
  if (!disposed) {
    backend_selection_error = "JSB_TYPED_GODOT_BINDINGS_DISPOSE_FAILED";
    initialized = false;
    set_process(false);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    runtime_process_enabled = false;
#endif
    return;
  }
  typed_bindings_installed = false;
  typed_bindings_backend = nullptr;
}

bool GodotTSXRuntime::install_web_typed_abi_v2_session() {
#if !defined(WEB_ENABLED)
  backend_selection_error = "web_typed_abi_not_compiled";
  return false;
#else
  invalidate_web_event_receiver_cache();
  dispose_web_typed_abi_v2_session();
  if (typed_binding_registry.start_native_variant_session() !=
      JSB_NATIVE_VARIANT_OK) {
    backend_selection_error = "JSB_TYPED_ABI_SESSION_START_FAILED";
    return false;
  }
  if (typed_binding_registry.variant_cells().start_session() != JSB_VARIANT_CELL_OK) {
    typed_binding_registry.teardown_native_variants();
    backend_selection_error = "JSB_TYPED_ABI_SESSION_START_FAILED";
    return false;
  }
  web_typed_abi_runtime_id = godottsx_web_typed_abi_register_runtime(&typed_binding_registry);
  if (web_typed_abi_runtime_id == 0) {
    typed_binding_registry.variant_cells().teardown();
    typed_binding_registry.teardown_native_variants();
    backend_selection_error = "JSB_TYPED_ABI_SESSION_REGISTER_FAILED";
    return false;
  }
  return true;
#endif
}

void GodotTSXRuntime::dispose_web_typed_abi_v2_session() {
#if defined(WEB_ENABLED)
  if (web_typed_abi_runtime_id == 0) {
    return;
  }
  godottsx_web_typed_abi_unregister_runtime(web_typed_abi_runtime_id, &typed_binding_registry);
  web_typed_abi_runtime_id = 0;
#endif
}

Dictionary GodotTSXRuntime::make_debug_probe_state(const String &event_type, const Dictionary &payload) const {
  Dictionary state;
#if GODOTTSX_SHIPPING
  state["schemaVersion"] = "v1";
#else
  state["schemaVersion"] = "godottsx-debug-probe-state-v1";
#endif
  state["eventType"] = event_type;
  state[jsb_key_source_path()] = String(payload.get(jsb_key_source_path(), ""));
  state["handle"] = String(payload.get("handle", ""));

  Array breakpoints;
  Array keys = debug_breakpoints.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys[index];
    if (Variant(debug_breakpoints[key]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    Dictionary breakpoint = debug_breakpoints[key];
    if (!bool(Variant(breakpoint.get("enabled", true)))) {
      continue;
    }
    if (!bool(Variant(breakpoint.get("probeRequired", false)))) {
      continue;
    }
    breakpoints.push_back(breakpoint.duplicate(true));
  }
  state["breakpoints"] = breakpoints;
  return state;
}

String GodotTSXRuntime::make_debug_breakpoint_key(const Dictionary &breakpoint) const {
  const String source_path = String(breakpoint.get(jsb_key_source_path(), breakpoint.get("path", "")));
  const int64_t line = int64_t(breakpoint.get("line", 0));
  const int64_t column = int64_t(breakpoint.get("column", 0));
  return source_path + String(":") + String::num_int64(line) + String(":") + String::num_int64(column);
}

String GodotTSXRuntime::debug_method_for_event(const String &event_type) const {
  if (event_type == "godot.behaviour.start") {
    return "start";
  }
  if (event_type == "godot.behaviour.update") {
    return "update";
  }
  if (event_type == "godot.behaviour.physics_update") {
    return "physicsUpdate";
  }
  if (event_type == "godot.behaviour.input") {
    return "input";
  }
  if (event_type == "godot.behaviour.dispose") {
    return "dispose";
  }
  return "";
}

bool GodotTSXRuntime::is_breakpoint_line_in_method_range(const Dictionary &breakpoint, const Dictionary &payload, const String &event_type) const {
  const int64_t breakpoint_line = int64_t(breakpoint.get("line", 0));
  if (breakpoint_line <= 0) {
    return true;
  }
  const String method = debug_method_for_event(event_type);
  if (method.is_empty()) {
    return true;
  }
  if (!payload.has("sourceMemberLines") || Variant(payload["sourceMemberLines"]).get_type() != Variant::DICTIONARY) {
    return true;
  }

  Dictionary source_member_lines = payload["sourceMemberLines"];
  const int64_t method_line = int64_t(source_member_lines.get(method, 0));
  if (method_line <= 0) {
    return true;
  }
  if (breakpoint_line < method_line) {
    return false;
  }

  int64_t next_method_line = 0;
  Array keys = source_member_lines.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys[index];
    const String key_string = String(key);
    const int64_t candidate_line = int64_t(source_member_lines.get(key_string, 0));
    if (candidate_line > method_line && (next_method_line == 0 || candidate_line < next_method_line)) {
      next_method_line = candidate_line;
    }
  }
  return next_method_line <= 0 || breakpoint_line < next_method_line;
}

int64_t GodotTSXRuntime::normalize_debug_hit_condition(const Dictionary &breakpoint) const {
  if (!breakpoint.has("hitCondition")) {
    return int64_t(0);
  }

  const Variant raw = breakpoint.get("hitCondition", Variant());
  if (raw.get_type() == Variant::INT || raw.get_type() == Variant::FLOAT) {
    const int64_t value = int64_t(raw);
    return value > 0 ? value : int64_t(0);
  }

  const String text = String(raw).strip_edges();
  if (text.is_empty() || !text.is_valid_int()) {
    return int64_t(0);
  }

  const int64_t value = text.to_int();
  return value > 0 ? value : int64_t(0);
}

Dictionary GodotTSXRuntime::check_debug_breakpoint_hit(const String &event_type, const Dictionary &payload) {
  const String source_path = String(payload.get(jsb_key_source_path(), ""));
  Dictionary hit;
  if (source_path.is_empty()) {
    return hit;
  }

  Array keys = debug_breakpoints.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys[index];
    Dictionary breakpoint = debug_breakpoints[key];
    if (!bool(Variant(breakpoint.get("enabled", true)))) {
      continue;
    }
    if (bool(Variant(breakpoint.get("vmHookRequired", false)))) {
      continue;
    }
    if (bool(Variant(breakpoint.get("probeRequired", false)))) {
      continue;
    }
    const String breakpoint_source = String(breakpoint.get(jsb_key_source_path(), breakpoint.get("path", "")));
    if (breakpoint_source != source_path) {
      continue;
    }
    const String breakpoint_event = String(breakpoint.get("eventType", ""));
    if (!breakpoint_event.is_empty() && breakpoint_event != event_type) {
      continue;
    }
    if (!is_breakpoint_line_in_method_range(breakpoint, payload, event_type)) {
      continue;
    }
    const int64_t hit_count = int64_t(breakpoint.get("hitCount", 0)) + 1;
    const int64_t hit_condition = normalize_debug_hit_condition(breakpoint);
    breakpoint["hitCount"] = hit_count;
    breakpoint["normalizedHitCondition"] = hit_condition;
    debug_breakpoints[key] = breakpoint;
    if (hit_condition > 0 && hit_count < hit_condition) {
      Dictionary pending_hit = breakpoint.duplicate(true);
      pending_hit["code"] = "debugger_breakpoint_hit_condition_pending";
      pending_hit["eventType"] = event_type;
      pending_hit[jsb_key_source_path()] = source_path;
      pending_hit["handle"] = String(payload.get("handle", ""));
      pending_hit["sourceLineBreakpoint"] = int64_t(pending_hit.get("line", 0)) > 0;
      pending_hit["functionName"] = debug_method_for_event(event_type);
      pending_hit["timestampUnixMs"] = Time::get_singleton()->get_ticks_msec();
      recent_debug_hits.push_back(pending_hit);
      while (recent_debug_hits.size() > 200) {
        recent_debug_hits.remove_at(0);
      }
      continue;
    }

    hit = breakpoint.duplicate(true);
    hit["code"] = "debugger_breakpoint_hit";
    hit["eventType"] = event_type;
    hit[jsb_key_source_path()] = source_path;
    hit["handle"] = String(payload.get("handle", ""));
    hit["sourceLineBreakpoint"] = int64_t(hit.get("line", 0)) > 0;
    hit["functionName"] = debug_method_for_event(event_type);
    hit["timestampUnixMs"] = Time::get_singleton()->get_ticks_msec();
    recent_debug_hits.push_back(hit);
    while (recent_debug_hits.size() > 200) {
      recent_debug_hits.remove_at(0);
    }
    return hit;
  }
  return hit;
}

Dictionary GodotTSXRuntime::make_debugger_paused_event(const String &event_type, const Dictionary &payload, const Dictionary &hit) {
  debugger_paused = true;
  debug_pause_reason = hit.duplicate(true);
  if (!debug_pause_reason.has("code")) {
    debug_pause_reason["code"] = "debugger_paused_event";
  }
  Dictionary variables = inspect_debug_variables(payload);
  if (hit.has("nativeLocalVariables") && Variant(hit["nativeLocalVariables"]).get_type() == Variant::ARRAY) {
    Array native_local_variables = hit["nativeLocalVariables"];
    if (!native_local_variables.is_empty()) {
      variables["nativeLocalVariables"] = native_local_variables.duplicate(true);
      variables["vmLocalVariables"] = "available";
      variables["variableCompleteness"] = "ts-instance-and-native-locals-snapshot";
    }
  }
  debug_pause_reason["variables"] = variables.duplicate(true);
  publish_debug_snapshot(make_debug_snapshot_from_pause(event_type, payload, hit, variables));
  Dictionary result;
  result["ok"] = true;
  result["paused"] = true;
  result["errorCode"] = "debugger_paused_event";
  result["eventType"] = event_type;
  result["handle"] = String(payload.get("handle", ""));
  result["debugHit"] = hit.duplicate(true);
  result["variables"] = variables.duplicate(true);
  return result;
}

void GodotTSXRuntime::record_diagnostic(const Dictionary &diagnostic) {
  recent_diagnostics.push_back(diagnostic);
  while (recent_diagnostics.size() > 200) {
    recent_diagnostics.remove_at(0);
  }
  publish_debug_snapshot(make_debug_snapshot_from_diagnostic(diagnostic));
}

void GodotTSXRuntime::collect_console_entries() {
  const bool echo_to_godot = should_echo_js_console_to_godot();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (active_runtime_backend == &v8_backend) {
    if (v8_backend.get_buffered_fast_console_count() > 0) {
      std::vector<V8Runtime::FastConsoleEntry> flushed;
      if (v8_backend.flush_buffered_fast_console_entries(flushed) && !flushed.empty()) {
        if (echo_to_godot) {
          for (const auto &fe : flushed) {
            echo_js_console_entry_to_godot(
                String::utf8(fe.level.data(), static_cast<int64_t>(fe.level.size())),
                String::utf8(fe.message.data(), static_cast<int64_t>(fe.message.size())));
          }
        }
        for (auto &entry : flushed) {
          recent_console_entries.push_fast(std::move(entry));
        }
      }
    }
    std::vector<V8Runtime::FastConsoleEntry> fast_entries;
    if (v8_backend.try_drain_console_entries_fast(fast_entries)) {
      if (!fast_entries.empty()) {
        if (echo_to_godot) {
          for (const auto &fe : fast_entries) {
            echo_js_console_entry_to_godot(
                String::utf8(fe.level.data(), static_cast<int64_t>(fe.level.size())),
                String::utf8(fe.message.data(), static_cast<int64_t>(fe.message.size())));
          }
        }
        append_fast_console_entries(fast_entries);
      }
      return;
    }
  }
  flush_buffered_v8_console_entries();
  Array drained = runtime_backend().drain_console_entries();
  for (int64_t index = 0; index < drained.size(); index += 1) {
    if (echo_to_godot && Variant(drained[index]).get_type() == Variant::DICTIONARY) {
      Dictionary entry = drained[index];
      echo_js_console_entry_to_godot(String(entry.get("level", "log")), String(entry.get("message", "")));
    }
    recent_console_entries.push_back(drained[index]);
  }
#else
  Array drained = runtime_backend().drain_console_entries();
  for (int64_t index = 0; index < drained.size(); index += 1) {
    if (echo_to_godot && Variant(drained[index]).get_type() == Variant::DICTIONARY) {
      Dictionary entry = drained[index];
      echo_js_console_entry_to_godot(String(entry.get("level", "log")), String(entry.get("message", "")));
    }
    recent_console_entries.push_back(drained[index]);
  }
  while (recent_console_entries.size() > 200) {
    recent_console_entries.remove_at(0);
  }
#endif
}

void GodotTSXRuntime::load_source_maps_from_manifest(const Dictionary &manifest, const String &manifest_path) {
  if (!manifest.has("sourceMaps") || Variant(manifest["sourceMaps"]).get_type() != Variant::ARRAY) {
    return;
  }
  const String manifest_dir = manifest_path.is_empty() ? "" : manifest_path.get_base_dir();
  Array source_maps = manifest["sourceMaps"];
  for (int64_t index = 0; index < source_maps.size(); index += 1) {
    const Variant entry = source_maps[index];
    if (entry.get_type() == Variant::DICTIONARY) {
      Dictionary source_map = entry;
      runtime_backend().register_source_map(source_map);
      continue;
    }
    const String map_path_value = String(entry);
    if (map_path_value.is_empty()) {
      continue;
    }
    const String map_path = manifest_dir.is_empty() ? map_path_value : manifest_dir.path_join(map_path_value);
    Ref<FileAccess> map_file = FileAccess::open(map_path, FileAccess::READ);
    if (!map_file.is_valid()) {
      Dictionary diagnostic;
      diagnostic["code"] = "source_map_missing";
      diagnostic["severity"] = "warning";
      diagnostic["phase"] = "bundle.load";
      diagnostic["message"] = "Source map file cannot be opened.";
      diagnostic[jsb_key_source_path()] = map_path;
      record_diagnostic(diagnostic);
      continue;
    }
    Variant parsed_map = JSON::parse_string(map_file->get_as_text());
    if (parsed_map.get_type() != Variant::DICTIONARY) {
      Dictionary diagnostic;
      diagnostic["code"] = "source_map_invalid";
      diagnostic["severity"] = "warning";
      diagnostic["phase"] = "bundle.load";
      diagnostic["message"] = "Source map file must parse to a Dictionary.";
      diagnostic[jsb_key_source_path()] = map_path;
      record_diagnostic(diagnostic);
      continue;
    }
    Dictionary source_map = parsed_map;
    if (!source_map.has("sourceMapPath")) {
      source_map["sourceMapPath"] = map_path;
    }
    runtime_backend().register_source_map(source_map);
  }
}

void GodotTSXRuntime::publish_debug_snapshot(const Dictionary &snapshot) const {
  if (script_language_debug_snapshot_updater != nullptr) {
    script_language_debug_snapshot_updater(snapshot);
  }
}

Dictionary GodotTSXRuntime::make_debug_snapshot_from_pause(
    const String &event_type,
    const Dictionary &payload,
    const Dictionary &hit,
    const Dictionary &variables) const {
  Dictionary frame;
  frame[jsb_key_source_path()] = String(hit.get(jsb_key_source_path(), payload.get(jsb_key_source_path(), "")));
  frame["sourceMapIdentity"] = String(hit.get("sourceMapIdentity", frame.get(jsb_key_source_path(), "")));
  frame["file"] = String(frame.get(jsb_key_source_path(), frame.get("sourceMapIdentity", "")));
  frame["line"] = int64_t(hit.get("line", payload.get("line", 0)));
  frame["column"] = int64_t(hit.get("column", payload.get("column", 0)));
  frame["functionName"] = String(hit.get("functionName", event_type));
  frame["function"] = String(frame.get("functionName", event_type));
  frame["eventType"] = event_type;
  frame["handle"] = String(payload.get("handle", ""));
  frame["className"] = String(payload.get("className", ""));

  Array frames;
  if (hit.has("callStack") && Variant(hit["callStack"]).get_type() == Variant::ARRAY && !Array(hit["callStack"]).is_empty()) {
    frames = Array(hit["callStack"]).duplicate(true);
  } else {
    frames.push_back(frame);
  }

  Array scope_tree;
  Dictionary locals = variables.get("locals", Dictionary());
  if (!locals.is_empty()) {
    Dictionary locals_scope;
    locals_scope["name"] = "locals";
    locals_scope["kind"] = "scope";
    locals_scope["completeness"] = "ts-dispatch-context";
    locals_scope["values"] = locals.duplicate(true);
    scope_tree.push_back(locals_scope);
  }
  Dictionary members = variables.get("members", Dictionary());
  if (!members.is_empty()) {
    Dictionary members_scope;
    members_scope["name"] = "members";
    members_scope["kind"] = "scope";
    members_scope["completeness"] = String(variables.get("variableCompleteness", "ts-instance-snapshot"));
    members_scope["values"] = members.duplicate(true);
    scope_tree.push_back(members_scope);
  }
  Array variable_tree = variables.get("variableTree", Array());
  if (!variable_tree.is_empty()) {
    Dictionary variables_scope;
    variables_scope["name"] = "variables";
    variables_scope["kind"] = "scope";
    variables_scope["completeness"] = String(variables.get("variableCompleteness", "ts-instance-snapshot"));
    variables_scope["children"] = variable_tree.duplicate(true);
    scope_tree.push_back(variables_scope);
  }

  Dictionary error;
  error["code"] = String(hit.get("code", "debugger_paused_event"));
#if GODOTTSX_SHIPPING
  error["message"] = "paused";
#else
  error["message"] = "GodotTSX debugger paused at TypeScript lifecycle boundary.";
#endif

  Dictionary snapshot;
#if GODOTTSX_SHIPPING
  snapshot["protocolVersion"] = "v1";
#else
  snapshot["protocolVersion"] = "godottsx-debug-v1";
#endif
  snapshot["reason"] = "pause";
  snapshot["error"] = error;
  snapshot["stackFrames"] = frames;
  snapshot["selectedFrameIndex"] = int64_t(0);
  snapshot["callStack"] = frames.duplicate(true);
  snapshot["scopeTree"] = scope_tree;
  snapshot["variables"] = variables.duplicate(true);
  snapshot["runtime"] = get_runtime_health();
  snapshot["backend"] = select_runtime_backend();
  return snapshot;
}

Dictionary GodotTSXRuntime::make_debug_snapshot_from_diagnostic(const Dictionary &diagnostic) const {
  Array frames = diagnostic.get("stackFrames", Array());
  if (frames.is_empty()) {
    Dictionary frame;
    frame[jsb_key_source_path()] = String(diagnostic.get(jsb_key_source_path(), ""));
    frame["sourceMapIdentity"] = String(diagnostic.get("sourceMapIdentity", diagnostic.get(jsb_key_source_path(), "")));
    frame["file"] = String(frame.get(jsb_key_source_path(), frame.get("sourceMapIdentity", "")));
    frame["line"] = int64_t(diagnostic.get("line", 0));
    frame["column"] = int64_t(diagnostic.get("column", 0));
    frame["functionName"] = String(diagnostic.get("eventType", diagnostic.get("phase", "")));
    frame["function"] = String(frame.get("functionName", ""));
    frames.push_back(frame);
  }

  Dictionary error;
  error["code"] = String(diagnostic.get("code", "runtime.diagnostic"));
  error["message"] = String(diagnostic.get("message", diagnostic.get("code", "")));

  Dictionary snapshot;
#if GODOTTSX_SHIPPING
  snapshot["protocolVersion"] = "v1";
#else
  snapshot["protocolVersion"] = "godottsx-debug-v1";
#endif
  snapshot["reason"] = "diagnostic";
  snapshot["error"] = error;
  snapshot["stackFrames"] = frames.duplicate(true);
  snapshot["variables"] = Dictionary();
  snapshot["runtime"] = get_runtime_health();
  snapshot["backend"] = select_runtime_backend();
  return snapshot;
}

} // namespace godot
