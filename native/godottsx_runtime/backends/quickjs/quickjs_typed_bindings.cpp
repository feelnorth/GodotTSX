#include "quickjs_typed_bindings.h"

#include "../../core/godottsx_bundle_crypto.h"
#include "../../core/godottsx_typed_call_frame.h"
#include "../../core/godottsx_typed_class_id.h"
#include "../../core/native_godot_variant_codec.h"
#include "../../generated/godot_builtin_method_bindings.h"
#include "../../generated/godot_typed_bindings.h"
#include "../../generated/godot_typed_binding_ids.h"
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
#include "../../../godottsx_hotupdate_vm/p3_diag_counters.h"
#include "../../generated/godot_ptrcall_bindings.h"
#include "../../web/godottsx_typed_abi_v2.h"
#include "../../web/web_compact_bindings.h"
#ifndef GODOTTSX_COLOCATED_QJS_FAST_PATH
#define GODOTTSX_COLOCATED_QJS_FAST_PATH 1
#endif
#else
#ifndef JB_P3_DIAG_INC
#define JB_P3_DIAG_INC(field) ((void)0)
#endif
#endif

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/object.hpp>
#endif
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/callable_custom.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <cstring>
#include <limits>
#include <memory>
#include <mutex>
#include <thread>
#include <unordered_map>
#include <vector>

namespace godot {

namespace {

JSClassID g_quickjs_typed_godot_object_class_id = 0;
JSClassID g_quickjs_typed_rid_class_id = 0;
JSClassID g_quickjs_typed_callable_class_id = 0;
JSClassID g_quickjs_variant_cell_array_class_id = 0;
JSClassID g_quickjs_variant_cell_dictionary_class_id = 0;
QuickJsColocatedSignalHook g_quickjs_colocated_signal_hook = nullptr;
QuickJsColocatedObjectDisposedHook g_quickjs_colocated_object_disposed_hook = nullptr;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
struct ScopedColocatedSignalTransitionCapture {
  bool active = false;
  bool valid = false;
  uint64_t target_obj_id = 0;
  int32_t clamped_arg_count = 0;
  std::string signal_name;
  ColocatedTypedSignalTransitionSink prev_sink = nullptr;
  void *prev_user_data = nullptr;

  static void on_transition(
      void *user_data,
      uint64_t obj_id,
      const char *sig_name,
      size_t sig_name_len,
      int32_t arg_count) {
    auto *self = static_cast<ScopedColocatedSignalTransitionCapture *>(user_data);
    if (self == nullptr) return;
    self->valid = true;
    self->target_obj_id = obj_id;
    self->clamped_arg_count = arg_count;
    if (sig_name != nullptr && sig_name_len > 0) {
      self->signal_name.assign(sig_name, sig_name_len);
    } else {
      self->signal_name.clear();
    }
  }

  explicit ScopedColocatedSignalTransitionCapture(bool enable) noexcept : active(enable) {
    if (active) {
      godottsx_set_colocated_typed_signal_transition_scope(
          &ScopedColocatedSignalTransitionCapture::on_transition,
          this,
          &prev_sink,
          &prev_user_data);
    }
  }

  ~ScopedColocatedSignalTransitionCapture() {
    if (active) {
      godottsx_set_colocated_typed_signal_transition_scope(
          prev_sink,
          prev_user_data,
          nullptr,
          nullptr);
    }
  }
};

void notify_colocated_target_if_host_destroyed(uint64_t target_obj_id) {
  if (g_quickjs_colocated_object_disposed_hook == nullptr || target_obj_id == 0) return;
  // Disposing/releasing a QuickJS wrapper handle never destroys a live Godot Node/Object;
  // only notify the colocated VM when ObjectDB confirms the underlying host object is actually gone.
  if (ObjectDB::get_instance(target_obj_id) == nullptr) {
    g_quickjs_colocated_object_disposed_hook(target_obj_id, true);
  }
}
#endif
std::array<JSClassID, Variant::VARIANT_MAX> g_quickjs_packed_array_class_ids = {};
constexpr std::array<Variant::Type, 10> k_quickjs_packed_array_types = {
    Variant::PACKED_BYTE_ARRAY,
    Variant::PACKED_INT32_ARRAY,
    Variant::PACKED_INT64_ARRAY,
    Variant::PACKED_FLOAT32_ARRAY,
    Variant::PACKED_FLOAT64_ARRAY,
    Variant::PACKED_STRING_ARRAY,
    Variant::PACKED_VECTOR2_ARRAY,
    Variant::PACKED_VECTOR3_ARRAY,
    Variant::PACKED_VECTOR4_ARRAY,
    Variant::PACKED_COLOR_ARRAY,
};
std::mutex g_quickjs_bootstrap_mutex;
std::vector<GodotTSXTypedBindingRegistry *> g_quickjs_bootstrapped_registries;
std::vector<JSRuntime *> g_quickjs_registered_runtimes;
struct QuickJsContextRegistry {
  JSContext *context = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
};
struct QuickJsTypedArrayIntrinsicCache {
  JSContext *context = nullptr;
  JSValue length_getter = JS_UNDEFINED;
};
struct QuickJsTypedRidOpaque {
  RID rid;
};
struct QuickJsTypedCallableOpaque {
  Callable callable;
};
constexpr uint32_t kQuickJsDirectClassProtoLowBase = 1000u;
constexpr uint32_t kQuickJsDirectClassProtoLowCount = 128u;
constexpr int kQuickJsFastPropSlotCount = 12;

struct QuickJsMathProtoCache {
  JSContext *context = nullptr;
  JSValue vec2_proto = JS_UNDEFINED;
  JSValue vec3_proto = JS_UNDEFINED;
  JSValue color_proto = JS_UNDEFINED;
  JSValue str_vector2 = JS_UNDEFINED;
  JSValue str_vector3 = JS_UNDEFINED;
  JSValue str_color = JS_UNDEFINED;
  JSValue tmpl_vec2 = JS_UNDEFINED;
  JSValue tmpl_vec3 = JS_UNDEFINED;
  JSValue tmpl_color = JS_UNDEFINED;
  JSValue wrap_native_fn = JS_UNDEFINED;
  JSValue resolve_ctor_fn = JS_UNDEFINED;
  JSValue typed_godot_object_proto = JS_UNDEFINED;
  JSValue orig_to_native_typed_object_fn = JS_UNDEFINED;
  JSValue installed_native_object_getter = JS_UNDEFINED;
  JSValue fallback_emit_signal_fn = JS_UNDEFINED;
  JSValue installed_fast_emit_signal_fn = JS_UNDEFINED;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  JSValue native_object_proto = JS_UNDEFINED;
  JSValue orig_typed_godot_object_proto = JS_UNDEFINED;
  JSValue orig_object_proto = JS_UNDEFINED;
  JSValue orig_fallback_emit_signal_fn = JS_UNDEFINED;
  JSValue orig_get_direct_native_object_fn = JS_UNDEFINED;
  JSValue orig_call_direct_typed_method_fn = JS_UNDEFINED;
  JSValue orig_call_typed_method_fn = JS_UNDEFINED;
  JSValue installed_call_by_id_fn = JS_UNDEFINED;
  JSValue typed_godot_object_ctor = JS_UNDEFINED;
  JSValue orig_vec2_proto = JS_UNDEFINED;
  JSValue orig_vec3_proto = JS_UNDEFINED;
  JSValue orig_color_proto = JS_UNDEFINED;
  JSValue vec2_ctor = JS_UNDEFINED;
  JSValue vec3_ctor = JS_UNDEFINED;
  JSValue color_ctor = JS_UNDEFINED;
  JSValue array_proto = JS_UNDEFINED;
  JSValue orig_array_map_fn = JS_UNDEFINED;
  JSValue orig_array_iterator_fn = JS_UNDEFINED;
  JSValue array_iterator_proto = JS_UNDEFINED;
  JSValue orig_array_iterator_next_fn = JS_UNDEFINED;
  JSValue array_ctor = JS_UNDEFINED;
  JSValue orig_array_species_getter = JS_UNDEFINED;
  JSValue fn_proto = JS_UNDEFINED;
  JSValue orig_fn_has_instance_fn = JS_UNDEFINED;
  bool numeric_direct_proto_captured = false;
  bool numeric_math_protos_captured = false;
  bool numeric_emit_tainted = false;
#endif
  bool direct_native_proto_enabled = false;
  std::array<JSValue, kQuickJsDirectClassProtoLowCount> direct_class_protos_low;
  std::unordered_map<uint32_t, JSValue> direct_class_protos_ext;
  std::array<JSValue, kQuickJsFastPropSlotCount> fallback_prop_getters;
  std::array<JSValue, kQuickJsFastPropSlotCount> fallback_prop_setters;
  std::array<JSValue, kQuickJsFastPropSlotCount> installed_fast_prop_getters;
  std::array<JSValue, kQuickJsFastPropSlotCount> installed_fast_prop_setters;
  JSAtom atom_x = JS_ATOM_NULL;
  JSAtom atom_y = JS_ATOM_NULL;
  JSAtom atom_z = JS_ATOM_NULL;
  JSAtom atom_w = JS_ATOM_NULL;
  JSAtom atom_r = JS_ATOM_NULL;
  JSAtom atom_g = JS_ATOM_NULL;
  JSAtom atom_b = JS_ATOM_NULL;
  JSAtom atom_a = JS_ATOM_NULL;
  JSAtom atom_godot_type = JS_ATOM_NULL;
  JSAtom atom_native_object = JS_ATOM_NULL;
  JSAtom atom_to_godot_variant = JS_ATOM_NULL;
  JSAtom atom_to_native_typed_object = JS_ATOM_NULL;
  JSAtom atom_native_variant_marker = JS_ATOM_NULL;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  JSAtom atom_get_direct_native_object = JS_ATOM_NULL;
  JSAtom atom_call_direct_typed_method = JS_ATOM_NULL;
  JSAtom atom_call_typed_method = JS_ATOM_NULL;
  JSAtom atom_call_by_id = JS_ATOM_NULL;
  JSAtom atom_map = JS_ATOM_NULL;
  JSAtom atom_constructor = JS_ATOM_NULL;
  JSAtom atom_next = JS_ATOM_NULL;
  JSAtom atom_symbol_iterator = JS_ATOM_NULL;
  JSAtom atom_symbol_species = JS_ATOM_NULL;
  JSAtom atom_symbol_has_instance = JS_ATOM_NULL;
#endif

  QuickJsMathProtoCache() {
    direct_class_protos_low.fill(JS_UNDEFINED);
    fallback_prop_getters.fill(JS_UNDEFINED);
    fallback_prop_setters.fill(JS_UNDEFINED);
    installed_fast_prop_getters.fill(JS_UNDEFINED);
    installed_fast_prop_setters.fill(JS_UNDEFINED);
  }
};
std::vector<QuickJsMathProtoCache> g_quickjs_math_proto_caches;
QuickJsMathProtoCache *g_quickjs_last_math_proto_cache = nullptr;
struct QuickJsVariantCellOpaque {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  std::shared_ptr<GodotTSXVariantCellReleaseQueue> release_queue;
  JSRuntime *runtime = nullptr;
  GodotTSXVariantCellHandle handle;
  Variant::Type variant_type = Variant::NIL;
  bool disposed = false;
};

struct QuickJsVariantCellDebugStats {
  JSRuntime *runtime = nullptr;
  uint64_t reset_epoch = 0;
  uint64_t native_cell_create_count = 0;
  uint64_t wrapper_allocation_count = 0;
  uint64_t identity_lookup_count = 0;
  uint64_t identity_comparison_count = 0;
};

std::vector<QuickJsVariantCellDebugStats> g_quickjs_variant_cell_debug_stats;
std::mutex g_quickjs_variant_cell_debug_stats_mutex;
uint64_t g_quickjs_variant_cell_debug_reset_epoch = 0;

QuickJsVariantCellDebugStats &quickjs_variant_cell_debug_stats_locked(JSRuntime *runtime) {
  for (QuickJsVariantCellDebugStats &entry : g_quickjs_variant_cell_debug_stats) {
    if (entry.runtime == runtime) return entry;
  }
  QuickJsVariantCellDebugStats entry;
  entry.runtime = runtime;
  g_quickjs_variant_cell_debug_stats.push_back(entry);
  return g_quickjs_variant_cell_debug_stats.back();
}

void reset_quickjs_variant_cell_debug_stats(JSRuntime *runtime) {
  std::lock_guard<std::mutex> lock(g_quickjs_variant_cell_debug_stats_mutex);
  QuickJsVariantCellDebugStats &stats = quickjs_variant_cell_debug_stats_locked(runtime);
  stats = QuickJsVariantCellDebugStats();
  stats.runtime = runtime;
  stats.reset_epoch = ++g_quickjs_variant_cell_debug_reset_epoch;
}

void add_quickjs_variant_cell_debug_work(
    JSRuntime *runtime,
    uint64_t native_cell_creates,
    uint64_t wrapper_allocations,
    uint64_t identity_lookups,
    uint64_t identity_comparisons) {
  std::lock_guard<std::mutex> lock(g_quickjs_variant_cell_debug_stats_mutex);
  QuickJsVariantCellDebugStats &stats = quickjs_variant_cell_debug_stats_locked(runtime);
  stats.native_cell_create_count += native_cell_creates;
  stats.wrapper_allocation_count += wrapper_allocations;
  stats.identity_lookup_count += identity_lookups;
  stats.identity_comparison_count += identity_comparisons;
}

struct QuickJsVariantContainerIdentity {
  Variant::Type type = Variant::NIL;
  std::vector<uint8_t> bytes;

  bool operator==(const QuickJsVariantContainerIdentity &other) const {
    return type == other.type && bytes == other.bytes;
  }
};

template <typename Container>
void quickjs_copy_variant_container_identity(
    const Container &container,
    QuickJsVariantContainerIdentity &out_identity) {
  const uint8_t *native_bytes = reinterpret_cast<const uint8_t *>(container._native_ptr());
  out_identity.bytes.assign(native_bytes, native_bytes + sizeof(Container));
}

bool quickjs_variant_container_identity(
    const Variant &value,
    QuickJsVariantContainerIdentity &out_identity) {
  out_identity.type = value.get_type();
  switch (out_identity.type) {
    case Variant::ARRAY: quickjs_copy_variant_container_identity(Array(value), out_identity); return true;
    case Variant::DICTIONARY: quickjs_copy_variant_container_identity(Dictionary(value), out_identity); return true;
    default: return false;
  }
}

bool quickjs_variant_cell_handle_equal(
    const GodotTSXVariantCellHandle &left,
    const GodotTSXVariantCellHandle &right) {
  return left.runtime_id == right.runtime_id &&
      left.slot == right.slot &&
      left.generation == right.generation &&
      left.kind == right.kind;
}

struct QuickJsVariantMaterializationScope {
  enum class EntrySource : uint8_t {
    SCOPED_VALUE,
    LIVE_HANDLE,
  };

  struct Entry {
    QuickJsVariantContainerIdentity identity;
    EntrySource source = EntrySource::SCOPED_VALUE;
    GodotTSXVariantCellHandle handle;
    JSValue object = JS_UNDEFINED;
  };

  explicit QuickJsVariantMaterializationScope(JSContext *context)
      : ctx(context), runtime(JS_GetRuntime(context)) {}
  QuickJsVariantMaterializationScope(const QuickJsVariantMaterializationScope &) = delete;
  QuickJsVariantMaterializationScope &operator=(const QuickJsVariantMaterializationScope &) = delete;

  ~QuickJsVariantMaterializationScope() {
    for (const Entry &entry : entries) JS_FreeValue(ctx, entry.object);
  }

  bool lookup(const Variant &value, JSValue &out_object) const {
    add_quickjs_variant_cell_debug_work(runtime, 0, 0, 1, 0);
    QuickJsVariantContainerIdentity identity;
    if (!quickjs_variant_container_identity(value, identity)) return false;
    const Entry *match = nullptr;
    for (const Entry &entry : entries) {
      add_quickjs_variant_cell_debug_work(runtime, 0, 0, 0, 1);
      if (entry.identity == identity) {
        if (match != nullptr) return false;
        match = &entry;
      }
    }
    if (match == nullptr) return false;
    out_object = JS_DupValue(ctx, match->object);
    return true;
  }

  void remember(const Variant &value, JSValueConst object) {
    if (!JS_IsObject(object)) return;
    QuickJsVariantContainerIdentity identity;
    if (!quickjs_variant_container_identity(value, identity)) return;
    for (const Entry &entry : entries) {
      add_quickjs_variant_cell_debug_work(runtime, 0, 0, 0, 1);
      if (entry.identity == identity) return;
    }
    entries.push_back({
        std::move(identity), EntrySource::SCOPED_VALUE, {}, JS_DupValue(ctx, object)});
  }

  void remember_live_handle(
      const GodotTSXVariantCellHandle &handle,
      const Variant &value,
      JSValueConst object) {
    if (!handle.is_valid() || !JS_IsObject(object)) return;
    QuickJsVariantContainerIdentity identity;
    if (!quickjs_variant_container_identity(value, identity)) return;
    for (const Entry &entry : entries) {
      add_quickjs_variant_cell_debug_work(runtime, 0, 0, 0, 1);
      if (entry.source == EntrySource::LIVE_HANDLE &&
          quickjs_variant_cell_handle_equal(entry.handle, handle)) {
        return;
      }
    }
    entries.push_back({
        std::move(identity), EntrySource::LIVE_HANDLE, handle, JS_DupValue(ctx, object)});
  }

  JSContext *ctx = nullptr;
  JSRuntime *runtime = nullptr;
  std::vector<Entry> entries;
};
std::vector<QuickJsContextRegistry> g_quickjs_context_registries;
std::vector<QuickJsTypedArrayIntrinsicCache> g_quickjs_typed_array_intrinsic_caches;
std::vector<QuickJsVariantCellOpaque *> g_quickjs_variant_cells;
std::mutex g_quickjs_variant_cell_mutex;
struct QuickJsFunctionCallableState;
struct QuickJsPendingFunctionRelease {
  JSContext *context = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  JSValue function = JS_UNDEFINED;
};
std::mutex g_quickjs_function_callable_mutex;
std::vector<std::weak_ptr<QuickJsFunctionCallableState>> g_quickjs_function_callable_states;
std::vector<QuickJsPendingFunctionRelease> g_quickjs_pending_function_releases;
thread_local uint32_t quickjs_variant_cell_snapshot_depth = 0;

void ensure_quickjs_typed_class(JSContext *ctx);
GodotTSXTypedValue quickjs_value_to_typed_value(JSContext *ctx, JSValueConst value);
bool quickjs_value_to_typed_descriptor(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    JSValueConst value,
    GodotTSXTypedArgDescriptorV2 &out_descriptor,
    GodotTSXPackedArrayKind expected_kind = GodotTSXPackedArrayKind::NONE);
JSValue variant_to_quickjs_value(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    QuickJsVariantMaterializationScope *materialization_scope = nullptr);
JSValue variant_to_quickjs_snapshot_value(JSContext *ctx, GodotTSXTypedBindingRegistry *registry, const Variant &value);
void drain_quickjs_function_callable_releases(GodotTSXTypedBindingRegistry *registry);
bool quickjs_value_to_variant_slow_path(JSContext *ctx, JSValueConst value, Variant &out_value);
String quickjs_value_to_godot_string(JSContext *ctx, JSValueConst value);
JSValue make_quickjs_typed_rid_object(JSContext *ctx, const RID &rid);
JSValue make_quickjs_typed_callable_object(JSContext *ctx, const Callable &callable);
QuickJsMathProtoCache *ensure_quickjs_math_proto_cache(JSContext *ctx);
JSValue make_quickjs_variant_cell_object(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    QuickJsVariantMaterializationScope *materialization_scope = nullptr);
JSValue make_quickjs_variant_cell_object_for_handle(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const GodotTSXVariantCellHandle &handle,
    Variant::Type variant_type);

void ensure_generated_bindings_registered(GodotTSXTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (GodotTSXTypedBindingRegistry *bootstrapped : g_quickjs_bootstrapped_registries) {
    if (bootstrapped == registry) {
      return;
    }
  }

  register_generated_godot_typed_bindings(*registry);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  register_generated_godot_ptrcall_bindings(*registry);
#endif
  g_quickjs_bootstrapped_registries.push_back(registry);
}

QuickJsMathProtoCache *ensure_quickjs_math_proto_cache(JSContext *ctx) {
  if (ctx == nullptr) return nullptr;
  if (g_quickjs_last_math_proto_cache != nullptr && g_quickjs_last_math_proto_cache->context == ctx) {
    return g_quickjs_last_math_proto_cache;
  }
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (QuickJsMathProtoCache &entry : g_quickjs_math_proto_caches) {
    if (entry.context == ctx) {
      g_quickjs_last_math_proto_cache = &entry;
      return &entry;
    }
  }
  QuickJsMathProtoCache entry;
  entry.context = ctx;
  entry.atom_x = JS_NewAtom(ctx, "x");
  entry.atom_y = JS_NewAtom(ctx, "y");
  entry.atom_z = JS_NewAtom(ctx, "z");
  entry.atom_w = JS_NewAtom(ctx, "w");
  entry.atom_r = JS_NewAtom(ctx, "r");
  entry.atom_g = JS_NewAtom(ctx, "g");
  entry.atom_b = JS_NewAtom(ctx, "b");
  entry.atom_a = JS_NewAtom(ctx, "a");
  entry.atom_godot_type = JS_NewAtom(ctx, "__godotType");
  entry.atom_native_object = JS_NewAtom(ctx, "nativeObject");
  entry.atom_to_godot_variant = JS_NewAtom(ctx, "toGodotVariant");
  entry.atom_to_native_typed_object = JS_NewAtom(ctx, "toNativeTypedObject");
  entry.atom_native_variant_marker = JS_NewAtom(ctx, "__godottsxNativeVariantPrototypeV2");
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  entry.atom_get_direct_native_object = JS_NewAtom(ctx, "getDirectNativeObject");
  entry.atom_call_direct_typed_method = JS_NewAtom(ctx, "callDirectTypedMethod");
  entry.atom_call_typed_method = JS_NewAtom(ctx, "callTypedMethod");
#if GODOTTSX_SHIPPING
  {
    JSB_SCOPED_OBF_STR(call_by_id, "__godottsxCallById", 0x61a2b30bu);
    entry.atom_call_by_id = JS_NewAtom(ctx, call_by_id.c_str());
  }
#else
  entry.atom_call_by_id = JS_NewAtom(ctx, "__godottsxCallById");
#endif
  entry.atom_map = JS_NewAtom(ctx, "map");
  entry.atom_constructor = JS_NewAtom(ctx, "constructor");
  entry.atom_next = JS_NewAtom(ctx, "next");
#endif
  entry.str_vector2 = JS_NewStringLen(ctx, "Vector2", 7);
  entry.str_vector3 = JS_NewStringLen(ctx, "Vector3", 7);
  entry.str_color = JS_NewStringLen(ctx, "Color", 5);
  g_quickjs_math_proto_caches.push_back(std::move(entry));
  g_quickjs_last_math_proto_cache = &g_quickjs_math_proto_caches.back();
  return g_quickjs_last_math_proto_cache;
}

void remember_quickjs_context_registry(JSContext *ctx, GodotTSXTypedBindingRegistry *registry) {
  if (ctx == nullptr || registry == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (QuickJsContextRegistry &entry : g_quickjs_context_registries) {
    if (entry.context == ctx) {
      entry.registry = registry;
      return;
    }
  }

  QuickJsContextRegistry entry;
  entry.context = ctx;
  entry.registry = registry;
  g_quickjs_context_registries.push_back(entry);
}

GodotTSXTypedBindingRegistry *quickjs_registry_for_context(JSContext *ctx) {
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (const QuickJsContextRegistry &entry : g_quickjs_context_registries) {
    if (entry.context == ctx) {
      return entry.registry;
    }
  }
  return nullptr;
}

void clear_quickjs_pending_exception(JSContext *ctx) {
  if (ctx == nullptr || !JS_HasException(ctx)) return;
  JSValue exception = JS_GetException(ctx);
  JS_FreeValue(ctx, exception);
}

void free_quickjs_property_descriptor(JSContext *ctx, JSPropertyDescriptor &descriptor) {
  JS_FreeValue(ctx, descriptor.value);
  JS_FreeValue(ctx, descriptor.getter);
  JS_FreeValue(ctx, descriptor.setter);
  descriptor.value = JS_UNDEFINED;
  descriptor.getter = JS_UNDEFINED;
  descriptor.setter = JS_UNDEFINED;
}

bool ensure_quickjs_typed_array_intrinsics(JSContext *ctx) {
  if (ctx == nullptr) return false;
  {
    std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
    for (const QuickJsTypedArrayIntrinsicCache &entry : g_quickjs_typed_array_intrinsic_caches) {
      if (entry.context == ctx && JS_IsFunction(ctx, entry.length_getter)) return true;
    }
  }

  JSValue global = JS_GetGlobalObject(ctx);
  JSValue constructor = JS_GetPropertyStr(ctx, global, "Uint8Array");
  JSValue concrete_prototype = JS_IsObject(constructor)
      ? JS_GetPropertyStr(ctx, constructor, "prototype")
      : JS_EXCEPTION;
  JSValue typed_array_prototype = JS_IsObject(concrete_prototype)
      ? JS_GetPrototype(ctx, concrete_prototype)
      : JS_EXCEPTION;
  JSPropertyDescriptor descriptor = {};
  descriptor.value = JS_UNDEFINED;
  descriptor.getter = JS_UNDEFINED;
  descriptor.setter = JS_UNDEFINED;
  JSAtom length_atom = JS_NewAtom(ctx, "length");
  const int found = JS_IsObject(typed_array_prototype)
      ? JS_GetOwnProperty(ctx, &descriptor, typed_array_prototype, length_atom)
      : -1;
  JS_FreeAtom(ctx, length_atom);
  JSValue getter = found > 0 && JS_IsFunction(ctx, descriptor.getter)
      ? JS_DupValue(ctx, descriptor.getter)
      : JS_UNDEFINED;
  free_quickjs_property_descriptor(ctx, descriptor);
  JS_FreeValue(ctx, typed_array_prototype);
  JS_FreeValue(ctx, concrete_prototype);
  JS_FreeValue(ctx, constructor);
  JS_FreeValue(ctx, global);
  clear_quickjs_pending_exception(ctx);
  if (!JS_IsFunction(ctx, getter)) {
    JS_FreeValue(ctx, getter);
    return false;
  }

  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (const QuickJsTypedArrayIntrinsicCache &entry : g_quickjs_typed_array_intrinsic_caches) {
    if (entry.context == ctx && JS_IsFunction(ctx, entry.length_getter)) {
      JS_FreeValue(ctx, getter);
      return true;
    }
  }
  g_quickjs_typed_array_intrinsic_caches.push_back({ctx, getter});
  return true;
}

bool quickjs_current_typed_array_length(
    JSContext *ctx,
    JSValueConst value,
    size_t &out_length) {
  JSValue getter = JS_UNDEFINED;
  {
    std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
    for (const QuickJsTypedArrayIntrinsicCache &entry : g_quickjs_typed_array_intrinsic_caches) {
      if (entry.context == ctx && JS_IsFunction(ctx, entry.length_getter)) {
        getter = JS_DupValue(ctx, entry.length_getter);
        break;
      }
    }
  }
  if (!JS_IsFunction(ctx, getter)) {
    JS_FreeValue(ctx, getter);
    return false;
  }

  JSValue length_value = JS_Call(ctx, getter, value, 0, nullptr);
  JS_FreeValue(ctx, getter);
  int64_t length = -1;
  const bool ok = !JS_IsException(length_value) &&
      JS_IsNumber(length_value) &&
      JS_ToInt64(ctx, &length, length_value) == 0 &&
      length >= 0;
  JS_FreeValue(ctx, length_value);
  if (!ok) {
    clear_quickjs_pending_exception(ctx);
    return false;
  }
  out_length = size_t(length);
  return true;
}

void forget_quickjs_registry(GodotTSXTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }

  g_quickjs_context_registries.erase(
      std::remove_if(
          g_quickjs_context_registries.begin(),
          g_quickjs_context_registries.end(),
          [registry](const QuickJsContextRegistry &entry) { return entry.registry == registry; }),
      g_quickjs_context_registries.end());
}

String typed_error_code(GodotTSXTypedError error) {
  return GodotTSXTypedHandleStore::error_message(error);
}

JSValue throw_typed_error(JSContext *ctx, const String &code, const String &message) {
  CharString code_utf8 = code.utf8();
  CharString message_utf8 = message.utf8();
  return JS_ThrowTypeError(
      ctx,
      "JSB_TYPED_BINDING_CALLBACK_FAILED:%s:%s",
      code_utf8.get_data(),
      message_utf8.get_data());
}

JSValue throw_typed_call_error(JSContext *ctx, const GodotTSXTypedCallResult &result) {
  const String code = typed_error_code(result.error);
  const String message = result.message.is_empty() ? code : result.message;
  return throw_typed_error(ctx, code, message);
}

constexpr int64_t GODOTTSX_MAX_SAFE_INTEGER = 9007199254740991LL;

JSValue make_quickjs_int64_value(JSContext *ctx, int64_t value) {
  if (value > GODOTTSX_MAX_SAFE_INTEGER || value < -GODOTTSX_MAX_SAFE_INTEGER) {
    return JS_NewBigInt64(ctx, value);
  }
  return JS_NewInt64(ctx, value);
}

bool quickjs_bigint_to_int64(JSContext *ctx, JSValueConst value, int64_t &out_value) {
  const char *text = JS_ToCString(ctx, value);
  if (text == nullptr) {
    return false;
  }
  const char *end = text + std::strlen(text);
  const std::from_chars_result parsed = std::from_chars(text, end, out_value, 10);
  const bool valid = parsed.ec == std::errc() && parsed.ptr == end;
  JS_FreeCString(ctx, text);
  if (!valid) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "BigInt 输入超出有符号 int64 范围。");
  }
  return valid;
}

String variant_cell_error_code(GodotTSXVariantCellError error) {
  switch (error) {
    case JSB_VARIANT_CELL_WRONG_RUNTIME:
      return "JSB_VARIANT_CELL_WRONG_RUNTIME";
    case JSB_VARIANT_CELL_STALE_HANDLE:
      return "JSB_VARIANT_CELL_STALE_HANDLE";
    case JSB_VARIANT_CELL_WRONG_KIND:
    case JSB_VARIANT_CELL_TYPE_MISMATCH:
      return "JSB_TYPE_MISMATCH";
    case JSB_VARIANT_CELL_INDEX_OUT_OF_BOUNDS:
      return "JSB_OUT_OF_RANGE";
    case JSB_VARIANT_CELL_WRONG_THREAD:
      return "JSB_VARIANT_CELL_WRONG_THREAD";
    case JSB_VARIANT_CELL_STORE_DISPOSED:
      return "JSB_VARIANT_CELL_STORE_DISPOSED";
    case JSB_VARIANT_CELL_OK:
    default:
      return "JSB_VARIANT_CELL_ERROR";
  }
}

JSValue throw_variant_cell_error(
    JSContext *ctx,
    const char *operation,
    GodotTSXVariantCellError error) {
  const String code = variant_cell_error_code(error);
  return throw_typed_error(ctx, code, String("Variant cell ") + operation + " failed: " + code + ".");
}

bool quickjs_is_packed_array_type(Variant::Type type) {
  switch (type) {
    case Variant::PACKED_BYTE_ARRAY:
    case Variant::PACKED_INT32_ARRAY:
    case Variant::PACKED_INT64_ARRAY:
    case Variant::PACKED_FLOAT32_ARRAY:
    case Variant::PACKED_FLOAT64_ARRAY:
    case Variant::PACKED_STRING_ARRAY:
    case Variant::PACKED_VECTOR2_ARRAY:
    case Variant::PACKED_VECTOR3_ARRAY:
    case Variant::PACKED_VECTOR4_ARRAY:
    case Variant::PACKED_COLOR_ARRAY:
      return true;
    default:
      return false;
  }
}

const char *quickjs_variant_cell_godot_type(Variant::Type type) {
  switch (type) {
    case Variant::ARRAY: return "Array";
    case Variant::DICTIONARY: return "Dictionary";
    case Variant::PACKED_BYTE_ARRAY: return "PackedByteArray";
    case Variant::PACKED_INT32_ARRAY: return "PackedInt32Array";
    case Variant::PACKED_INT64_ARRAY: return "PackedInt64Array";
    case Variant::PACKED_FLOAT32_ARRAY: return "PackedFloat32Array";
    case Variant::PACKED_FLOAT64_ARRAY: return "PackedFloat64Array";
    case Variant::PACKED_STRING_ARRAY: return "PackedStringArray";
    case Variant::PACKED_VECTOR2_ARRAY: return "PackedVector2Array";
    case Variant::PACKED_VECTOR3_ARRAY: return "PackedVector3Array";
    case Variant::PACKED_VECTOR4_ARRAY: return "PackedVector4Array";
    case Variant::PACKED_COLOR_ARRAY: return "PackedColorArray";
    default: return "VariantCell";
  }
}

JSClassID quickjs_variant_cell_class_id(Variant::Type type) {
  if (type == Variant::ARRAY) return g_quickjs_variant_cell_array_class_id;
  if (type == Variant::DICTIONARY) return g_quickjs_variant_cell_dictionary_class_id;
  if (quickjs_is_packed_array_type(type) && size_t(type) < g_quickjs_packed_array_class_ids.size()) {
    return g_quickjs_packed_array_class_ids[size_t(type)];
  }
  return 0;
}

QuickJsVariantCellOpaque *quickjs_variant_cell_opaque(JSValueConst value) {
  QuickJsVariantCellOpaque *opaque = nullptr;
  if (g_quickjs_variant_cell_array_class_id != 0) {
    opaque = static_cast<QuickJsVariantCellOpaque *>(
        JS_GetOpaque(value, g_quickjs_variant_cell_array_class_id));
  }
  if (opaque == nullptr && g_quickjs_variant_cell_dictionary_class_id != 0) {
    opaque = static_cast<QuickJsVariantCellOpaque *>(
        JS_GetOpaque(value, g_quickjs_variant_cell_dictionary_class_id));
  }
  if (opaque == nullptr) {
    for (JSClassID class_id : g_quickjs_packed_array_class_ids) {
      if (class_id == 0) continue;
      opaque = static_cast<QuickJsVariantCellOpaque *>(JS_GetOpaque(value, class_id));
      if (opaque != nullptr) break;
    }
  }
  return opaque;
}

QuickJsVariantCellOpaque *require_quickjs_variant_cell(JSContext *ctx, JSValueConst value) {
  QuickJsVariantCellOpaque *opaque = quickjs_variant_cell_opaque(value);
  if (opaque == nullptr) {
    throw_typed_error(ctx, "JSB_VARIANT_CELL_INVALID_RECEIVER", "Variant cell method called with an incompatible receiver.");
    return nullptr;
  }
  if (opaque->disposed) {
    throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Variant cell has already been disposed.");
    return nullptr;
  }
  if (opaque->registry == nullptr || !opaque->handle.is_valid()) {
    throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Variant cell wrapper is no longer valid.");
    return nullptr;
  }
  GodotTSXTypedBindingRegistry *context_registry = quickjs_registry_for_context(ctx);
  if (context_registry != nullptr && context_registry != opaque->registry) {
    throw_typed_error(ctx, "JSB_VARIANT_CELL_WRONG_RUNTIME", "Variant cell belongs to a different runtime.");
    return nullptr;
  }
  return opaque;
}

bool quickjs_flush_variant_cell_releases(JSContext *ctx, GodotTSXTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    throw_typed_error(ctx, "JSB_VARIANT_CELL_INVALID_HANDLE", "Variant cell registry is missing.");
    return false;
  }
  const GodotTSXVariantCellError error = registry->variant_cells().flush_release_queue();
  if (error != JSB_VARIANT_CELL_OK) {
    throw_variant_cell_error(ctx, "release queue flush", error);
    return false;
  }
  drain_quickjs_function_callable_releases(registry);
  return true;
}

template <typename PackedArray, typename Converter>
GodotTSXVariantCellError quickjs_materialize_packed_array_cell(
    GodotTSXVariantCellStore &store,
    const GodotTSXVariantCellHandle &handle,
    Variant &out_value,
    Converter converter) {
  int64_t size = 0;
  GodotTSXVariantCellError error = store.size(handle, size);
  if (error != JSB_VARIANT_CELL_OK) return error;
  PackedArray result;
  for (int64_t index = 0; index < size; index += 1) {
    Variant element;
    error = store.get_indexed(handle, Variant(index), element);
    if (error != JSB_VARIANT_CELL_OK) return error;
    result.push_back(converter(element));
  }
  out_value = result;
  return JSB_VARIANT_CELL_OK;
}

GodotTSXVariantCellError quickjs_materialize_packed_array_variant(
    QuickJsVariantCellOpaque *opaque,
    Variant &out_value) {
  GodotTSXVariantCellStore &store = opaque->registry->variant_cells();
  switch (opaque->variant_type) {
    case Variant::PACKED_BYTE_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedByteArray>(
          store, opaque->handle, out_value, [](const Variant &value) { return int64_t(value); });
    case Variant::PACKED_INT32_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedInt32Array>(
          store, opaque->handle, out_value, [](const Variant &value) { return int32_t(int64_t(value)); });
    case Variant::PACKED_INT64_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedInt64Array>(
          store, opaque->handle, out_value, [](const Variant &value) { return int64_t(value); });
    case Variant::PACKED_FLOAT32_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedFloat32Array>(
          store, opaque->handle, out_value, [](const Variant &value) { return float(double(value)); });
    case Variant::PACKED_FLOAT64_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedFloat64Array>(
          store, opaque->handle, out_value, [](const Variant &value) { return double(value); });
    case Variant::PACKED_STRING_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedStringArray>(
          store, opaque->handle, out_value, [](const Variant &value) { return String(value); });
    case Variant::PACKED_VECTOR2_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedVector2Array>(
          store, opaque->handle, out_value, [](const Variant &value) { return Vector2(value); });
    case Variant::PACKED_VECTOR3_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedVector3Array>(
          store, opaque->handle, out_value, [](const Variant &value) { return Vector3(value); });
    case Variant::PACKED_VECTOR4_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedVector4Array>(
          store, opaque->handle, out_value, [](const Variant &value) { return Vector4(value); });
    case Variant::PACKED_COLOR_ARRAY:
      return quickjs_materialize_packed_array_cell<PackedColorArray>(
          store, opaque->handle, out_value, [](const Variant &value) { return Color(value); });
    default:
      return JSB_VARIANT_CELL_WRONG_KIND;
  }
}

bool quickjs_variant_cell_to_variant(JSContext *ctx, JSValueConst value, Variant &out_value) {
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, value);
  if (opaque == nullptr) {
    return false;
  }
  if (!quickjs_flush_variant_cell_releases(ctx, opaque->registry)) {
    return false;
  }
  const GodotTSXVariantCellError error = opaque->handle.kind == JSB_VARIANT_CELL_KIND_PACKED_ARRAY
      ? quickjs_materialize_packed_array_variant(opaque, out_value)
      : opaque->registry->variant_cells().read(opaque->handle, out_value);
  if (error != JSB_VARIANT_CELL_OK) {
    throw_variant_cell_error(ctx, "read", error);
    return false;
  }
  return true;
}

bool quickjs_variant_cell_read(
    JSContext *ctx,
    JSValueConst value,
    Variant::Type expected_type,
    Variant &out_value) {
  if (!quickjs_variant_cell_to_variant(ctx, value, out_value)) {
    return false;
  }
  if (out_value.get_type() != expected_type) {
    throw_typed_error(ctx, "JSB_VARIANT_CELL_WRONG_KIND", "Variant cell contains an unexpected container kind.");
    return false;
  }
  return true;
}

bool quickjs_variant_cell_write(
    JSContext *ctx,
    QuickJsVariantCellOpaque *opaque,
    const Variant &value) {
  if (!quickjs_flush_variant_cell_releases(ctx, opaque->registry)) {
    return false;
  }
  const GodotTSXVariantCellError error = opaque->registry->variant_cells().write(opaque->handle, value);
  if (error != JSB_VARIANT_CELL_OK) {
    throw_variant_cell_error(ctx, "write", error);
    return false;
  }
  return true;
}

bool quickjs_variant_cell_argument_to_variant(
    JSContext *ctx,
    JSValueConst value,
    const char *argument_name,
    Variant &out_value) {
  if (quickjs_value_to_variant_slow_path(ctx, value, out_value) && !JS_HasException(ctx)) {
    return true;
  }
  if (!JS_HasException(ctx)) {
    throw_typed_error(
        ctx,
        "JSB_TYPE_MISMATCH",
        String("Variant cell ") + argument_name + " cannot be converted to a Godot Variant.");
  }
  return false;
}

bool quickjs_variant_cell_index(JSContext *ctx, JSValueConst value, int64_t &out_index) {
  if (!JS_IsNumber(value) || JS_ToInt64Ext(ctx, &out_index, value) != 0 || out_index < 0) {
    throw_typed_error(ctx, "JSB_VARIANT_CELL_INVALID_INDEX", "Array cell index must be a non-negative integer.");
    return false;
  }
  double numeric_index = 0.0;
  if (JS_ToFloat64(ctx, &numeric_index, value) != 0 || double(out_index) != numeric_index) {
    throw_typed_error(ctx, "JSB_VARIANT_CELL_INVALID_INDEX", "Array cell index must be a non-negative integer.");
    return false;
  }
  return true;
}

bool quickjs_packed_array_element_from_value(
    JSContext *ctx,
    Variant::Type packed_type,
    JSValueConst value,
    Variant &out_value) {
  if (packed_type == Variant::PACKED_INT64_ARRAY) {
    if (!JS_IsBigInt(value)) {
      throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedInt64Array 元素必须使用 bigint。");
      return false;
    }
    int64_t integer = 0;
    if (!quickjs_bigint_to_int64(ctx, value, integer)) {
      return false;
    }
    out_value = integer;
    return true;
  }
  if (packed_type == Variant::PACKED_BYTE_ARRAY || packed_type == Variant::PACKED_INT32_ARRAY) {
    double number = 0.0;
    const bool converted = JS_IsNumber(value) && JS_ToFloat64(ctx, &number, value) == 0;
    const bool in_range = packed_type == Variant::PACKED_BYTE_ARRAY
        ? number >= 0.0 && number <= double(std::numeric_limits<uint8_t>::max())
        : number >= double(std::numeric_limits<int32_t>::min()) &&
            number <= double(std::numeric_limits<int32_t>::max());
    if (!converted || !std::isfinite(number) || std::trunc(number) != number || !in_range) {
      throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Packed 整数数组元素必须是有效范围内的整数 number。");
      return false;
    }
    out_value = int64_t(number);
    return true;
  }
  if (packed_type == Variant::PACKED_FLOAT32_ARRAY || packed_type == Variant::PACKED_FLOAT64_ARRAY) {
    double number = 0.0;
    if (!JS_IsNumber(value) || JS_ToFloat64(ctx, &number, value) != 0) {
      throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Packed 浮点数组元素必须是 number。");
      return false;
    }
    out_value = number;
    return true;
  }
  if (packed_type == Variant::PACKED_STRING_ARRAY) {
    if (!JS_IsString(value)) {
      throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedStringArray 元素必须是 string。");
      return false;
    }
    out_value = quickjs_value_to_godot_string(ctx, value);
    return true;
  }
  if (!quickjs_value_to_variant_slow_path(ctx, value, out_value) || JS_HasException(ctx)) {
    if (!JS_HasException(ctx)) {
      throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray 元素类型不匹配。");
    }
    return false;
  }
  return true;
}

JSValue quickjs_packed_array_element_to_value(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    Variant::Type packed_type,
    const Variant &value) {
  if (packed_type == Variant::PACKED_INT64_ARRAY) {
    return JS_NewBigInt64(ctx, int64_t(value));
  }
  return variant_to_quickjs_value(ctx, registry, value);
}

bool quickjs_packed_array_snapshot_type(
    Variant::Type packed_type,
    JSTypedArrayEnum &out_type) {
  switch (packed_type) {
    case Variant::PACKED_BYTE_ARRAY: out_type = JS_TYPED_ARRAY_UINT8; return true;
    case Variant::PACKED_INT32_ARRAY: out_type = JS_TYPED_ARRAY_INT32; return true;
    case Variant::PACKED_INT64_ARRAY: out_type = JS_TYPED_ARRAY_BIG_INT64; return true;
    case Variant::PACKED_FLOAT32_ARRAY: out_type = JS_TYPED_ARRAY_FLOAT32; return true;
    case Variant::PACKED_FLOAT64_ARRAY: out_type = JS_TYPED_ARRAY_FLOAT64; return true;
    default: return false;
  }
}

JSValue quickjs_packed_array_snapshot(JSContext *ctx, QuickJsVariantCellOpaque *opaque) {
  int64_t size = 0;
  GodotTSXVariantCellError error = opaque->registry->variant_cells().size(opaque->handle, size);
  if (error != JSB_VARIANT_CELL_OK) {
    return throw_variant_cell_error(ctx, "snapshot size", error);
  }
  JSValue values = JS_NewArray(ctx);
  for (int64_t index = 0; index < size; index += 1) {
    Variant element;
    error = opaque->registry->variant_cells().get_indexed(opaque->handle, Variant(index), element);
    if (error != JSB_VARIANT_CELL_OK) {
      JS_FreeValue(ctx, values);
      return throw_variant_cell_error(ctx, "snapshot get", error);
    }
    JS_SetPropertyUint32(
        ctx,
        values,
        uint32_t(index),
        quickjs_packed_array_element_to_value(ctx, opaque->registry, opaque->variant_type, element));
  }
  JSTypedArrayEnum typed_array_type = JS_TYPED_ARRAY_UINT8;
  if (!quickjs_packed_array_snapshot_type(opaque->variant_type, typed_array_type)) {
    return values;
  }
  JSValue snapshot = JS_NewTypedArray(ctx, 1, &values, typed_array_type);
  JS_FreeValue(ctx, values);
  return snapshot;
}

JSValue make_quickjs_dictionary_entries(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const Dictionary &dictionary,
    bool snapshot_values,
    QuickJsVariantMaterializationScope *materialization_scope) {
  JSValue entries = JS_NewArray(ctx);
  const Array keys = dictionary.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant &key = keys[index];
    JSValue pair = JS_NewArray(ctx);
    JSValue key_value = snapshot_values
        ? variant_to_quickjs_snapshot_value(ctx, registry, key)
        : variant_to_quickjs_value(ctx, registry, key, materialization_scope);
    JSValue item_value = snapshot_values
        ? variant_to_quickjs_snapshot_value(ctx, registry, dictionary[key])
        : variant_to_quickjs_value(ctx, registry, dictionary[key], materialization_scope);
    if (JS_IsException(key_value) || JS_IsException(item_value)) {
      JS_FreeValue(ctx, key_value);
      JS_FreeValue(ctx, item_value);
      JS_FreeValue(ctx, pair);
      JS_FreeValue(ctx, entries);
      return JS_EXCEPTION;
    }
    JS_SetPropertyUint32(ctx, pair, 0, key_value);
    JS_SetPropertyUint32(ctx, pair, 1, item_value);
    JS_SetPropertyUint32(ctx, entries, uint32_t(index), pair);
  }
  return entries;
}

JSValue quickjs_variant_cell_length(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  (void)argc;
  (void)argv;
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr) return JS_EXCEPTION;
  if (quickjs_is_packed_array_type(opaque->variant_type)) {
    int64_t size = 0;
    const GodotTSXVariantCellError error = opaque->registry->variant_cells().size(opaque->handle, size);
    return error == JSB_VARIANT_CELL_OK
        ? JS_NewInt64(ctx, size)
        : throw_variant_cell_error(ctx, "length", error);
  }
  Variant stored;
  if (!quickjs_variant_cell_read(ctx, this_value, Variant::ARRAY, stored)) {
    return JS_EXCEPTION;
  }
  return JS_NewInt64(ctx, Array(stored).size());
}

JSValue quickjs_variant_cell_get(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr) {
    return JS_EXCEPTION;
  }
  if (quickjs_is_packed_array_type(opaque->variant_type)) {
    if (argc < 1) {
      return throw_typed_error(ctx, "JSB_VARIANT_CELL_INVALID_INDEX", "PackedArray.get 需要索引。");
    }
    int64_t index = 0;
    if (!quickjs_variant_cell_index(ctx, argv[0], index)) return JS_EXCEPTION;
    Variant element;
    const GodotTSXVariantCellError error =
        opaque->registry->variant_cells().get_indexed(opaque->handle, Variant(index), element);
    return error == JSB_VARIANT_CELL_OK
        ? quickjs_packed_array_element_to_value(ctx, opaque->registry, opaque->variant_type, element)
        : throw_variant_cell_error(ctx, "get", error);
  }
  Variant stored;
  if (!quickjs_variant_cell_to_variant(ctx, this_value, stored)) {
    return JS_EXCEPTION;
  }
  QuickJsVariantMaterializationScope materialization_scope(ctx);
  materialization_scope.remember(stored, this_value);
  if (stored.get_type() == Variant::ARRAY) {
    if (argc < 1) {
      return throw_typed_error(ctx, "JSB_VARIANT_CELL_INVALID_INDEX", "Array cell get requires an index.");
    }
    int64_t index = 0;
    Array array = stored;
    if (!quickjs_variant_cell_index(ctx, argv[0], index)) {
      return JS_EXCEPTION;
    }
    if (index >= array.size()) {
      return throw_typed_error(ctx, "JSB_VARIANT_CELL_INDEX_OUT_OF_RANGE", "Array cell index is out of range.");
    }
    return variant_to_quickjs_value(ctx, opaque->registry, array[index], &materialization_scope);
  }
  if (stored.get_type() == Variant::DICTIONARY) {
    if (argc < 1) {
      return throw_typed_error(ctx, "JSB_VARIANT_CELL_KEY_REQUIRED", "Dictionary cell get requires a key.");
    }
    Variant key;
    if (!quickjs_variant_cell_argument_to_variant(ctx, argv[0], "key", key)) {
      return JS_EXCEPTION;
    }
    Dictionary dictionary = stored;
    if (!dictionary.has(key)) {
      return JS_UNDEFINED;
    }
    return variant_to_quickjs_value(ctx, opaque->registry, dictionary[key], &materialization_scope);
  }
  return throw_typed_error(ctx, "JSB_VARIANT_CELL_WRONG_KIND", "Variant cell get requires an Array or Dictionary cell.");
}

JSValue quickjs_variant_cell_set(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr) {
    return JS_EXCEPTION;
  }
  if (quickjs_is_packed_array_type(opaque->variant_type)) {
    if (argc < 2) {
      return throw_typed_error(ctx, "JSB_VARIANT_CELL_VALUE_REQUIRED", "PackedArray.set 需要索引和值。");
    }
    int64_t index = 0;
    Variant converted;
    if (!quickjs_variant_cell_index(ctx, argv[0], index) ||
        !quickjs_packed_array_element_from_value(ctx, opaque->variant_type, argv[1], converted)) {
      return JS_EXCEPTION;
    }
    const GodotTSXVariantCellError error =
        opaque->registry->variant_cells().set_indexed(opaque->handle, Variant(index), converted);
    return error == JSB_VARIANT_CELL_OK
        ? JS_UNDEFINED
        : throw_variant_cell_error(ctx, "set", error);
  }
  Variant stored;
  if (!quickjs_variant_cell_to_variant(ctx, this_value, stored)) {
    return JS_EXCEPTION;
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_VALUE_REQUIRED", "Variant cell set requires a key or index and a value.");
  }
  Variant converted_value;
  if (!quickjs_variant_cell_argument_to_variant(ctx, argv[1], "value", converted_value)) {
    return JS_EXCEPTION;
  }
  if (stored.get_type() == Variant::ARRAY) {
    int64_t index = 0;
    Array array = stored;
    if (!quickjs_variant_cell_index(ctx, argv[0], index)) {
      return JS_EXCEPTION;
    }
    if (index >= array.size()) {
      return throw_typed_error(ctx, "JSB_VARIANT_CELL_INDEX_OUT_OF_RANGE", "Array cell index is out of range.");
    }
    array[index] = converted_value;
    if (!quickjs_variant_cell_write(ctx, opaque, array)) {
      return JS_EXCEPTION;
    }
    return JS_UNDEFINED;
  }
  if (stored.get_type() == Variant::DICTIONARY) {
    Variant key;
    if (!quickjs_variant_cell_argument_to_variant(ctx, argv[0], "key", key)) {
      return JS_EXCEPTION;
    }
    Dictionary dictionary = stored;
    dictionary[key] = converted_value;
    if (!quickjs_variant_cell_write(ctx, opaque, dictionary)) {
      return JS_EXCEPTION;
    }
    return JS_UNDEFINED;
  }
  return throw_typed_error(ctx, "JSB_VARIANT_CELL_WRONG_KIND", "Variant cell set requires an Array or Dictionary cell.");
}

JSValue quickjs_variant_cell_push(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr) {
    return JS_EXCEPTION;
  }
  if (quickjs_is_packed_array_type(opaque->variant_type)) {
    std::vector<Variant> converted_values;
    converted_values.reserve(argc > 0 ? size_t(argc) : 0);
    for (int index = 0; index < argc; index += 1) {
      Variant converted;
      if (!quickjs_packed_array_element_from_value(ctx, opaque->variant_type, argv[index], converted)) {
        return JS_EXCEPTION;
      }
      converted_values.push_back(converted);
    }
    for (const Variant &converted : converted_values) {
      const GodotTSXVariantCellError error =
          opaque->registry->variant_cells().push_back(opaque->handle, converted);
      if (error != JSB_VARIANT_CELL_OK) return throw_variant_cell_error(ctx, "push", error);
    }
    int64_t size = 0;
    const GodotTSXVariantCellError size_error = opaque->registry->variant_cells().size(opaque->handle, size);
    return size_error == JSB_VARIANT_CELL_OK
        ? JS_NewInt64(ctx, size)
        : throw_variant_cell_error(ctx, "push size", size_error);
  }
  Variant stored;
  if (!quickjs_variant_cell_read(ctx, this_value, Variant::ARRAY, stored)) {
    return JS_EXCEPTION;
  }
  Array array = stored;
  std::vector<Variant> converted_values;
  converted_values.reserve(argc > 0 ? size_t(argc) : 0);
  for (int index = 0; index < argc; index += 1) {
    Variant converted_value;
    if (!quickjs_variant_cell_argument_to_variant(ctx, argv[index], "push value", converted_value)) {
      return JS_EXCEPTION;
    }
    converted_values.push_back(converted_value);
  }
  for (const Variant &converted_value : converted_values) {
    array.push_back(converted_value);
  }
  if (!quickjs_variant_cell_write(ctx, opaque, array)) {
    return JS_EXCEPTION;
  }
  return JS_NewInt64(ctx, array.size());
}

JSValue quickjs_variant_cell_clear(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  (void)argc;
  (void)argv;
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr || !quickjs_is_packed_array_type(opaque->variant_type)) {
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_WRONG_KIND", "PackedArray.clear 需要有效的 native wrapper。");
  }
  const GodotTSXVariantCellError error = opaque->registry->variant_cells().clear(opaque->handle);
  return error == JSB_VARIANT_CELL_OK
      ? JS_UNDEFINED
      : throw_variant_cell_error(ctx, "clear", error);
}

JSValue quickjs_variant_cell_has(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  if (require_quickjs_variant_cell(ctx, this_value) == nullptr) {
    return JS_EXCEPTION;
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_KEY_REQUIRED", "Dictionary cell has requires a key.");
  }
  Variant stored;
  if (!quickjs_variant_cell_read(ctx, this_value, Variant::DICTIONARY, stored)) {
    return JS_EXCEPTION;
  }
  Variant key;
  if (!quickjs_variant_cell_argument_to_variant(ctx, argv[0], "key", key)) {
    return JS_EXCEPTION;
  }
  return JS_NewBool(ctx, Dictionary(stored).has(key));
}

JSValue quickjs_variant_cell_erase(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr) {
    return JS_EXCEPTION;
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_KEY_REQUIRED", "Dictionary cell erase requires a key.");
  }
  Variant stored;
  if (!quickjs_variant_cell_read(ctx, this_value, Variant::DICTIONARY, stored)) {
    return JS_EXCEPTION;
  }
  Variant key;
  if (!quickjs_variant_cell_argument_to_variant(ctx, argv[0], "key", key)) {
    return JS_EXCEPTION;
  }
  Dictionary dictionary = stored;
  const bool erased = dictionary.erase(key);
  if (erased && !quickjs_variant_cell_write(ctx, opaque, dictionary)) {
    return JS_EXCEPTION;
  }
  return JS_NewBool(ctx, erased);
}

JSValue quickjs_variant_cell_entries(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  (void)argc;
  (void)argv;
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr) {
    return JS_EXCEPTION;
  }
  Variant stored;
  if (!quickjs_variant_cell_read(ctx, this_value, Variant::DICTIONARY, stored)) {
    return JS_EXCEPTION;
  }
  QuickJsVariantMaterializationScope materialization_scope(ctx);
  materialization_scope.remember(stored, this_value);
  JSValue entries = make_quickjs_dictionary_entries(
      ctx, opaque->registry, Dictionary(stored), false, &materialization_scope);
  if (JS_IsException(entries)) {
    return entries;
  }
  JSAtom values_atom = JS_NewAtom(ctx, "values");
  JSValue iterator = JS_Invoke(ctx, entries, values_atom, 0, nullptr);
  JS_FreeAtom(ctx, values_atom);
  JS_FreeValue(ctx, entries);
  return iterator;
}

JSValue quickjs_variant_cell_duplicate(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr) return JS_EXCEPTION;
  if (quickjs_is_packed_array_type(opaque->variant_type)) {
    GodotTSXVariantCellHandle duplicate_handle;
    const GodotTSXVariantCellError error =
        opaque->registry->variant_cells().duplicate(opaque->handle, false, duplicate_handle);
    if (error != JSB_VARIANT_CELL_OK) return throw_variant_cell_error(ctx, "duplicate", error);
    return make_quickjs_variant_cell_object_for_handle(
        ctx,
        opaque->registry,
        duplicate_handle,
        opaque->variant_type);
  }
  Variant stored;
  if (!quickjs_variant_cell_to_variant(ctx, this_value, stored)) return JS_EXCEPTION;
  const bool deep = argc > 0 && JS_ToBool(ctx, argv[0]) == 1;
  if (stored.get_type() == Variant::ARRAY) {
    return make_quickjs_variant_cell_object(ctx, opaque->registry, Array(stored).duplicate(deep));
  }
  if (stored.get_type() == Variant::DICTIONARY) {
    return make_quickjs_variant_cell_object(ctx, opaque->registry, Dictionary(stored).duplicate(deep));
  }
  return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Variant container duplicate received an unsupported cell kind.");
}

JSValue quickjs_variant_cell_snapshot(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  (void)argc;
  (void)argv;
  QuickJsVariantCellOpaque *opaque = require_quickjs_variant_cell(ctx, this_value);
  if (opaque == nullptr) {
    return JS_EXCEPTION;
  }
  if (quickjs_is_packed_array_type(opaque->variant_type)) {
    return quickjs_packed_array_snapshot(ctx, opaque);
  }
  Variant stored;
  if (!quickjs_variant_cell_to_variant(ctx, this_value, stored)) {
    return JS_EXCEPTION;
  }
  if (stored.get_type() == Variant::ARRAY || stored.get_type() == Variant::DICTIONARY) {
    quickjs_variant_cell_snapshot_depth = 0;
    JSValue snapshot = variant_to_quickjs_snapshot_value(ctx, opaque->registry, stored);
    quickjs_variant_cell_snapshot_depth = 0;
    return snapshot;
  }
  return throw_typed_error(ctx, "JSB_VARIANT_CELL_WRONG_KIND", "Variant cell snapshot requires an Array or Dictionary cell.");
}

JSValue quickjs_variant_cell_dispose(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  (void)argc;
  (void)argv;
  QuickJsVariantCellOpaque *opaque = quickjs_variant_cell_opaque(this_value);
  if (opaque == nullptr) {
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_INVALID_RECEIVER", "Variant cell dispose called with an incompatible receiver.");
  }
  if (opaque->disposed) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Variant cell has already been disposed.");
  }
  if (opaque->registry == nullptr || !opaque->handle.is_valid()) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Variant cell wrapper is no longer valid.");
  }
  if (!quickjs_flush_variant_cell_releases(ctx, opaque->registry)) {
    return JS_EXCEPTION;
  }
  const GodotTSXVariantCellError error = opaque->registry->variant_cells().release(opaque->handle);
  if (error != JSB_VARIANT_CELL_OK) {
    return throw_variant_cell_error(ctx, "dispose", error);
  }
  opaque->disposed = true;
  return JS_UNDEFINED;
}

bool quickjs_array_to_typed_call_frame(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    JSValueConst value,
    GodotTSXTypedCallFrame &out_frame,
    uint64_t packed_array_signature = 0) {
  if (JS_IsUndefined(value) || JS_IsNull(value)) {
    return true;
  }
  if (!JS_IsArray(value)) {
    return false;
  }

  int64_t length = 0;
  if (JS_GetLength(ctx, value, &length) != 0 || length < 0) {
    return false;
  }
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
    GodotTSXTypedArgDescriptorV2 descriptor;
    const bool converted = quickjs_value_to_typed_descriptor(
        ctx,
        registry,
        item,
        descriptor,
        godottsx_packed_array_kind_at(packed_array_signature, int(index)));
    if (JS_HasException(ctx)) {
      JS_FreeValue(ctx, item);
      return false;
    }
    const bool pushed = converted && out_frame.push_v2(descriptor);
    JS_FreeValue(ctx, item);
    if (!pushed) {
      return false;
    }
  }
  return true;
}

bool read_quickjs_number(JSContext *ctx, JSValueConst value, double &out_value) {
  if (!JS_IsNumber(value)) {
    return false;
  }
  return JS_ToFloat64(ctx, &out_value, value) == 0;
}

String quickjs_value_to_godot_string(JSContext *ctx, JSValueConst value) {
  const char *text = JS_ToCString(ctx, value);
  String result = text == nullptr ? String() : String::utf8(text);
  JS_FreeCString(ctx, text);
  return result;
}

struct QuickJsFunctionCallableState {
  mutable std::mutex mutex;
  JSContext *context = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  JSValue function = JS_UNDEFINED;
  std::thread::id owner_thread;
  bool callable_valid = false;

  void invalidate() {
    std::lock_guard<std::mutex> lock(mutex);
    callable_valid = false;
    if (context != nullptr && !JS_IsUndefined(function)) {
      if (std::this_thread::get_id() == owner_thread) {
        JS_FreeValue(context, function);
      } else {
        std::lock_guard<std::mutex> queue_lock(g_quickjs_function_callable_mutex);
        g_quickjs_pending_function_releases.push_back(
            QuickJsPendingFunctionRelease{context, registry, function});
      }
    }
    context = nullptr;
    registry = nullptr;
    function = JS_UNDEFINED;
  }
};

void drain_quickjs_function_callable_releases(GodotTSXTypedBindingRegistry *registry) {
  std::vector<QuickJsPendingFunctionRelease> pending_releases;
  {
    std::lock_guard<std::mutex> lock(g_quickjs_function_callable_mutex);
    for (auto iterator = g_quickjs_pending_function_releases.begin();
         iterator != g_quickjs_pending_function_releases.end();) {
      if (iterator->registry != registry) {
        ++iterator;
        continue;
      }
      pending_releases.push_back(*iterator);
      iterator = g_quickjs_pending_function_releases.erase(iterator);
    }
  }
  for (const QuickJsPendingFunctionRelease &release : pending_releases) {
    if (release.context != nullptr && !JS_IsUndefined(release.function)) {
      JS_FreeValue(release.context, release.function);
    }
  }
}

void invalidate_quickjs_function_callables(GodotTSXTypedBindingRegistry *registry) {
  std::vector<std::shared_ptr<QuickJsFunctionCallableState>> states;
  {
    std::lock_guard<std::mutex> lock(g_quickjs_function_callable_mutex);
    for (auto iterator = g_quickjs_function_callable_states.begin();
         iterator != g_quickjs_function_callable_states.end();) {
      std::shared_ptr<QuickJsFunctionCallableState> state = iterator->lock();
      if (state == nullptr) {
        iterator = g_quickjs_function_callable_states.erase(iterator);
        continue;
      }
      states.push_back(state);
      ++iterator;
    }
  }
  for (const std::shared_ptr<QuickJsFunctionCallableState> &state : states) {
    bool matches_registry = false;
    {
      std::lock_guard<std::mutex> state_lock(state->mutex);
      matches_registry = state->registry == registry;
    }
    if (matches_registry) state->invalidate();
  }
  drain_quickjs_function_callable_releases(registry);
}

class QuickJsFunctionCallable : public CallableCustom {
public:
  QuickJsFunctionCallable(JSContext *p_ctx, GodotTSXTypedBindingRegistry *p_registry, JSValueConst p_function) :
      state(std::make_shared<QuickJsFunctionCallableState>()),
      cached_ctx(p_ctx),
      cached_fn_ptr(JS_VALUE_GET_PTR(p_function)) {
    state->context = p_ctx;
    state->registry = p_registry;
    state->owner_thread = std::this_thread::get_id();
    if (p_ctx != nullptr) {
      state->function = JS_DupValue(p_ctx, p_function);
      state->callable_valid = true;
    }
    std::lock_guard<std::mutex> lock(g_quickjs_function_callable_mutex);
    g_quickjs_function_callable_states.push_back(state);
  }

  ~QuickJsFunctionCallable() override {
    state->invalidate();
  }

  uint32_t hash() const override {
    const uintptr_t a = reinterpret_cast<uintptr_t>(cached_ctx);
    const uintptr_t b = reinterpret_cast<uintptr_t>(cached_fn_ptr);
    const uint64_t mixed = (uint64_t(a) * 2654435761ull) ^ (uint64_t(b) * 2246822519ull);
    return uint32_t(mixed ^ (mixed >> 32u));
  }

  String get_as_text() const override {
    return "GodotTSX QuickJS JS Function Callable";
  }

  static bool compare_equal_fn(const CallableCustom *p_a, const CallableCustom *p_b) {
    if (p_a == p_b) return true;
    const auto *a = static_cast<const QuickJsFunctionCallable *>(p_a);
    const auto *b = static_cast<const QuickJsFunctionCallable *>(p_b);
    return a->cached_ctx == b->cached_ctx && a->cached_fn_ptr == b->cached_fn_ptr;
  }

  static bool compare_less_fn(const CallableCustom *p_a, const CallableCustom *p_b) {
    const auto *a = static_cast<const QuickJsFunctionCallable *>(p_a);
    const auto *b = static_cast<const QuickJsFunctionCallable *>(p_b);
    if (a->cached_ctx != b->cached_ctx) {
      return reinterpret_cast<uintptr_t>(a->cached_ctx) < reinterpret_cast<uintptr_t>(b->cached_ctx);
    }
    return reinterpret_cast<uintptr_t>(a->cached_fn_ptr) < reinterpret_cast<uintptr_t>(b->cached_fn_ptr);
  }

  CompareEqualFunc get_compare_equal_func() const override {
    return &compare_equal_fn;
  }

  CompareLessFunc get_compare_less_func() const override {
    return &compare_less_fn;
  }

  ObjectID get_object() const override {
    return ObjectID();
  }

  bool is_valid() const override {
    const std::shared_ptr<QuickJsFunctionCallableState> retained_state = state;
    std::lock_guard<std::mutex> state_lock(retained_state->mutex);
    return retained_state->callable_valid;
  }

  void call(
      const Variant **p_arguments,
      int p_argcount,
      Variant &r_return_value,
      GDExtensionCallError &r_call_error) const override {
    r_call_error.error = GDEXTENSION_CALL_OK;
    r_call_error.argument = 0;
    r_call_error.expected = 0;
    r_return_value = Variant();

    JSContext *ctx = nullptr;
    GodotTSXTypedBindingRegistry *registry = nullptr;
    JSValue fn_dup = JS_UNDEFINED;
    {
      const std::shared_ptr<QuickJsFunctionCallableState> retained_state = state;
      std::lock_guard<std::mutex> state_lock(retained_state->mutex);
      if (!retained_state->callable_valid ||
          std::this_thread::get_id() != retained_state->owner_thread ||
          retained_state->context == nullptr ||
          JS_IsUndefined(retained_state->function) ||
          !JS_IsFunction(retained_state->context, retained_state->function)) {
        r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
        return;
      }
      ctx = retained_state->context;
      registry = retained_state->registry;
      fn_dup = JS_DupValue(ctx, retained_state->function);
    }

    std::vector<JSValue> argv;
    argv.reserve(p_argcount > 0 ? size_t(p_argcount) : 0);
    QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
    const bool has_wrapper = cache != nullptr && !cache->direct_native_proto_enabled &&
        JS_IsFunction(ctx, cache->wrap_native_fn);
    for (int index = 0; index < p_argcount; index += 1) {
      const Variant argument = p_arguments[index] == nullptr ? Variant() : *p_arguments[index];
      JSValue js_arg = variant_to_quickjs_value(ctx, registry, argument);
      if (has_wrapper && JS_IsObject(js_arg)) {
        QuickJsTypedGodotObjectOpaque *op =
            static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(js_arg, g_quickjs_typed_godot_object_class_id));
        if (op != nullptr && op->object_handle != 0) {
          JSValue wargs[2] = { js_arg, JS_NewUint32(ctx, op->class_id) };
          JSValue wrapped = JS_Call(ctx, cache->wrap_native_fn, JS_UNDEFINED, 2, wargs);
          if (!JS_IsException(wrapped) && JS_IsObject(wrapped)) {
            JS_FreeValue(ctx, js_arg);
            js_arg = wrapped;
          } else {
            if (JS_IsException(wrapped)) clear_quickjs_pending_exception(ctx);
            else JS_FreeValue(ctx, wrapped);
          }
        }
      }
      argv.push_back(js_arg);
    }

    JSValue global = JS_GetGlobalObject(ctx);
    JSValue result = JS_Call(ctx, fn_dup, global, p_argcount, argv.empty() ? nullptr : argv.data());
    JS_FreeValue(ctx, global);
    JS_FreeValue(ctx, fn_dup);
    for (JSValue &argument : argv) {
      JS_FreeValue(ctx, argument);
    }
    if (JS_IsException(result)) {
      JSValue ex = JS_GetException(ctx);
      JS_FreeValue(ctx, ex);
      r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }

    Variant converted_result;
    if (quickjs_value_to_variant_slow_path(ctx, result, converted_result)) {
      r_return_value = converted_result;
    }
    JS_FreeValue(ctx, result);

    JSRuntime *rt = JS_GetRuntime(ctx);
    JSContext *pctx = nullptr;
    int job_guard = 0;
    while (JS_IsJobPending(rt) && job_guard < 1024) {
      if (JS_ExecutePendingJob(rt, &pctx) < 0) {
        if (pctx != nullptr) clear_quickjs_pending_exception(pctx);
        break;
      }
      ++job_guard;
    }
  }

private:
  std::shared_ptr<QuickJsFunctionCallableState> state;
  JSContext *cached_ctx = nullptr;
  void *cached_fn_ptr = nullptr;
};

bool quickjs_typed_object_to_variant(JSContext *ctx, JSValueConst value, Variant &out_value) {
  QuickJsTypedGodotObjectOpaque *typed_object =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(value, g_quickjs_typed_godot_object_class_id));
  if (typed_object == nullptr || typed_object->registry == nullptr || typed_object->object_handle == 0) {
    return false;
  }
  Object *object = typed_object->registry->resolve_object_ptr(typed_object->object_handle, typed_object->class_id);
  if (object == nullptr) {
    return false;
  }
  out_value = Variant(object);
  (void)ctx;
  return true;
}

bool read_quickjs_string_property(JSContext *ctx, JSValueConst object, const char *name, String &out_value) {
  JSValue value = JS_GetPropertyStr(ctx, object, name);
  if (!JS_IsString(value)) {
    JS_FreeValue(ctx, value);
    return false;
  }
  out_value = quickjs_value_to_godot_string(ctx, value);
  JS_FreeValue(ctx, value);
  return true;
}

bool read_quickjs_int_property(JSContext *ctx, JSValueConst object, const char *name, int64_t &out_value) {
  JSValue value = JS_GetPropertyStr(ctx, object, name);
  const bool ok = JS_ToInt64Ext(ctx, &out_value, value) == 0;
  JS_FreeValue(ctx, value);
  return ok;
}

bool read_quickjs_number_property(JSContext *ctx, JSValueConst object, const char *name, double &out_value) {
  JSValue value = JS_GetPropertyStr(ctx, object, name);
  const bool ok = read_quickjs_number(ctx, value, out_value);
  JS_FreeValue(ctx, value);
  return ok;
}

bool read_quickjs_object_property(JSContext *ctx, JSValueConst object, const char *name, JSValue &out_value) {
  JSValue value = JS_GetPropertyStr(ctx, object, name);
  if (!JS_IsObject(value)) {
    JS_FreeValue(ctx, value);
    return false;
  }
  out_value = value;
  return true;
}

bool read_quickjs_vector2_object(JSContext *ctx, JSValueConst object, Vector2 &out_value) {
  double x = 0.0;
  double y = 0.0;
  if (!read_quickjs_number_property(ctx, object, "x", x) ||
      !read_quickjs_number_property(ctx, object, "y", y)) {
    return false;
  }
  out_value = Vector2(real_t(x), real_t(y));
  return true;
}

bool read_quickjs_vector2i_object(JSContext *ctx, JSValueConst object, Vector2i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  if (!read_quickjs_int_property(ctx, object, "x", x) ||
      !read_quickjs_int_property(ctx, object, "y", y)) {
    return false;
  }
  out_value = Vector2i(int32_t(x), int32_t(y));
  return true;
}

bool read_quickjs_vector3_object(JSContext *ctx, JSValueConst object, Vector3 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!read_quickjs_number_property(ctx, object, "x", x) ||
      !read_quickjs_number_property(ctx, object, "y", y) ||
      !read_quickjs_number_property(ctx, object, "z", z)) {
    return false;
  }
  out_value = Vector3(real_t(x), real_t(y), real_t(z));
  return true;
}

bool read_quickjs_vector3i_object(JSContext *ctx, JSValueConst object, Vector3i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  int64_t z = 0;
  if (!read_quickjs_int_property(ctx, object, "x", x) ||
      !read_quickjs_int_property(ctx, object, "y", y) ||
      !read_quickjs_int_property(ctx, object, "z", z)) {
    return false;
  }
  out_value = Vector3i(int32_t(x), int32_t(y), int32_t(z));
  return true;
}

bool read_quickjs_color_object(JSContext *ctx, JSValueConst object, Color &out_value) {
  double r = 0.0;
  double g = 0.0;
  double b = 0.0;
  double a = 1.0;
  if (!read_quickjs_number_property(ctx, object, "r", r) ||
      !read_quickjs_number_property(ctx, object, "g", g) ||
      !read_quickjs_number_property(ctx, object, "b", b)) {
    return false;
  }
  read_quickjs_number_property(ctx, object, "a", a);
  out_value = Color(real_t(r), real_t(g), real_t(b), real_t(a));
  return true;
}

bool read_quickjs_vector4_object(JSContext *ctx, JSValueConst object, Vector4 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 0.0;
  if (!read_quickjs_number_property(ctx, object, "x", x) ||
      !read_quickjs_number_property(ctx, object, "y", y) ||
      !read_quickjs_number_property(ctx, object, "z", z) ||
      !read_quickjs_number_property(ctx, object, "w", w)) {
    return false;
  }
  out_value = Vector4(real_t(x), real_t(y), real_t(z), real_t(w));
  return true;
}

bool read_quickjs_vector4i_object(JSContext *ctx, JSValueConst object, Vector4i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  int64_t z = 0;
  int64_t w = 0;
  if (!read_quickjs_int_property(ctx, object, "x", x) ||
      !read_quickjs_int_property(ctx, object, "y", y) ||
      !read_quickjs_int_property(ctx, object, "z", z) ||
      !read_quickjs_int_property(ctx, object, "w", w)) {
    return false;
  }
  out_value = Vector4i(int32_t(x), int32_t(y), int32_t(z), int32_t(w));
  return true;
}

bool read_quickjs_quaternion_object(JSContext *ctx, JSValueConst object, Quaternion &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 1.0;
  if (!read_quickjs_number_property(ctx, object, "x", x) ||
      !read_quickjs_number_property(ctx, object, "y", y) ||
      !read_quickjs_number_property(ctx, object, "z", z) ||
      !read_quickjs_number_property(ctx, object, "w", w)) {
    return false;
  }
  out_value = Quaternion(real_t(x), real_t(y), real_t(z), real_t(w));
  return true;
}

bool read_quickjs_basis_object(JSContext *ctx, JSValueConst object, Basis &out_value) {
  JSValue x_value = JS_UNDEFINED;
  JSValue y_value = JS_UNDEFINED;
  JSValue z_value = JS_UNDEFINED;
  Vector3 x;
  Vector3 y;
  Vector3 z;
  const bool ok = read_quickjs_object_property(ctx, object, "x", x_value) &&
      read_quickjs_object_property(ctx, object, "y", y_value) &&
      read_quickjs_object_property(ctx, object, "z", z_value) &&
      read_quickjs_vector3_object(ctx, x_value, x) &&
      read_quickjs_vector3_object(ctx, y_value, y) &&
      read_quickjs_vector3_object(ctx, z_value, z);
  JS_FreeValue(ctx, x_value);
  JS_FreeValue(ctx, y_value);
  JS_FreeValue(ctx, z_value);
  if (!ok) {
    return false;
  }
  out_value = Basis(x, y, z);
  return true;
}

bool read_quickjs_plane_object(JSContext *ctx, JSValueConst object, Plane &out_value) {
  JSValue normal_value = JS_UNDEFINED;
  Vector3 normal;
  double d = 0.0;
  const bool ok = read_quickjs_object_property(ctx, object, "normal", normal_value) &&
      read_quickjs_vector3_object(ctx, normal_value, normal) &&
      read_quickjs_number_property(ctx, object, "d", d);
  JS_FreeValue(ctx, normal_value);
  if (!ok) {
    return false;
  }
  out_value = Plane(normal, real_t(d));
  return true;
}

bool read_quickjs_transform2d_object(JSContext *ctx, JSValueConst object, Transform2D &out_value) {
  JSValue x_value = JS_UNDEFINED;
  JSValue y_value = JS_UNDEFINED;
  JSValue origin_value = JS_UNDEFINED;
  Vector2 x;
  Vector2 y;
  Vector2 origin;
  const bool ok = read_quickjs_object_property(ctx, object, "x", x_value) &&
      read_quickjs_object_property(ctx, object, "y", y_value) &&
      read_quickjs_object_property(ctx, object, "origin", origin_value) &&
      read_quickjs_vector2_object(ctx, x_value, x) &&
      read_quickjs_vector2_object(ctx, y_value, y) &&
      read_quickjs_vector2_object(ctx, origin_value, origin);
  JS_FreeValue(ctx, x_value);
  JS_FreeValue(ctx, y_value);
  JS_FreeValue(ctx, origin_value);
  if (!ok) {
    return false;
  }
  out_value = Transform2D(x, y, origin);
  return true;
}

bool read_quickjs_transform3d_object(JSContext *ctx, JSValueConst object, Transform3D &out_value) {
  JSValue basis_value = JS_UNDEFINED;
  JSValue origin_value = JS_UNDEFINED;
  Basis basis;
  Vector3 origin;
  const bool ok = read_quickjs_object_property(ctx, object, "basis", basis_value) &&
      read_quickjs_object_property(ctx, object, "origin", origin_value) &&
      read_quickjs_basis_object(ctx, basis_value, basis) &&
      read_quickjs_vector3_object(ctx, origin_value, origin);
  JS_FreeValue(ctx, basis_value);
  JS_FreeValue(ctx, origin_value);
  if (!ok) {
    return false;
  }
  out_value = Transform3D(basis, origin);
  return true;
}

bool read_quickjs_rect2_object(JSContext *ctx, JSValueConst object, Rect2 &out_value) {
  JSValue position_value = JS_UNDEFINED;
  JSValue size_value = JS_UNDEFINED;
  Vector2 position;
  Vector2 size;
  const bool ok = read_quickjs_object_property(ctx, object, "position", position_value) &&
      read_quickjs_object_property(ctx, object, "size", size_value) &&
      read_quickjs_vector2_object(ctx, position_value, position) &&
      read_quickjs_vector2_object(ctx, size_value, size);
  JS_FreeValue(ctx, position_value);
  JS_FreeValue(ctx, size_value);
  if (!ok) {
    return false;
  }
  out_value = Rect2(position, size);
  return true;
}

bool read_quickjs_rect2i_object(JSContext *ctx, JSValueConst object, Rect2i &out_value) {
  JSValue position_value = JS_UNDEFINED;
  JSValue size_value = JS_UNDEFINED;
  Vector2i position;
  Vector2i size;
  const bool ok = read_quickjs_object_property(ctx, object, "position", position_value) &&
      read_quickjs_object_property(ctx, object, "size", size_value) &&
      read_quickjs_vector2i_object(ctx, position_value, position) &&
      read_quickjs_vector2i_object(ctx, size_value, size);
  JS_FreeValue(ctx, position_value);
  JS_FreeValue(ctx, size_value);
  if (!ok) {
    return false;
  }
  out_value = Rect2i(position, size);
  return true;
}

bool read_quickjs_aabb_object(JSContext *ctx, JSValueConst object, AABB &out_value) {
  JSValue position_value = JS_UNDEFINED;
  JSValue size_value = JS_UNDEFINED;
  Vector3 position;
  Vector3 size;
  const bool ok = read_quickjs_object_property(ctx, object, "position", position_value) &&
      read_quickjs_object_property(ctx, object, "size", size_value) &&
      read_quickjs_vector3_object(ctx, position_value, position) &&
      read_quickjs_vector3_object(ctx, size_value, size);
  JS_FreeValue(ctx, position_value);
  JS_FreeValue(ctx, size_value);
  if (!ok) {
    return false;
  }
  out_value = AABB(position, size);
  return true;
}

bool read_quickjs_projection_object(JSContext *ctx, JSValueConst object, Projection &out_value) {
  JSValue x_value = JS_UNDEFINED;
  JSValue y_value = JS_UNDEFINED;
  JSValue z_value = JS_UNDEFINED;
  JSValue w_value = JS_UNDEFINED;
  Vector4 x;
  Vector4 y;
  Vector4 z;
  Vector4 w;
  const bool ok = read_quickjs_object_property(ctx, object, "x", x_value) &&
      read_quickjs_object_property(ctx, object, "y", y_value) &&
      read_quickjs_object_property(ctx, object, "z", z_value) &&
      read_quickjs_object_property(ctx, object, "w", w_value) &&
      read_quickjs_vector4_object(ctx, x_value, x) &&
      read_quickjs_vector4_object(ctx, y_value, y) &&
      read_quickjs_vector4_object(ctx, z_value, z) &&
      read_quickjs_vector4_object(ctx, w_value, w);
  JS_FreeValue(ctx, x_value);
  JS_FreeValue(ctx, y_value);
  JS_FreeValue(ctx, z_value);
  JS_FreeValue(ctx, w_value);
  if (!ok) {
    return false;
  }
  out_value = Projection(x, y, z, w);
  return true;
}

bool read_quickjs_values_array_property(JSContext *ctx, JSValueConst object, JSValue &out_values, int64_t &out_length) {
  out_values = JS_GetPropertyStr(ctx, object, "values");
  if (!JS_IsArray(out_values)) {
    JS_FreeValue(ctx, out_values);
    out_values = JS_UNDEFINED;
    return false;
  }
  if (JS_GetLength(ctx, out_values, &out_length) != 0 || out_length < 0) {
    JS_FreeValue(ctx, out_values);
    out_values = JS_UNDEFINED;
    return false;
  }
  return true;
}

bool read_quickjs_packed_byte_array_object(JSContext *ctx, JSValueConst object, PackedByteArray &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedByteArray array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    int64_t number = 0;
    const bool ok = JS_ToInt64Ext(ctx, &number, item) == 0;
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(uint8_t(number));
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_int32_array_object(JSContext *ctx, JSValueConst object, PackedInt32Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedInt32Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    int64_t number = 0;
    const bool ok = JS_ToInt64Ext(ctx, &number, item) == 0;
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(int32_t(number));
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_int64_array_object(JSContext *ctx, JSValueConst object, PackedInt64Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedInt64Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    int64_t number = 0;
    const bool is_bigint = JS_IsBigInt(item);
    const bool ok = is_bigint && quickjs_bigint_to_int64(ctx, item, number);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      if (!is_bigint && !JS_HasException(ctx)) {
        throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedInt64Array 元素必须使用 bigint。");
      }
      return false;
    }
    array.push_back(number);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_float32_array_object(JSContext *ctx, JSValueConst object, PackedFloat32Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedFloat32Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    double number = 0.0;
    const bool ok = read_quickjs_number(ctx, item, number);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(float(number));
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_float64_array_object(JSContext *ctx, JSValueConst object, PackedFloat64Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedFloat64Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    double number = 0.0;
    const bool ok = read_quickjs_number(ctx, item, number);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(number);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_string_array_object(JSContext *ctx, JSValueConst object, PackedStringArray &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedStringArray array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    if (!JS_IsString(item)) {
      JS_FreeValue(ctx, item);
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(quickjs_value_to_godot_string(ctx, item));
    JS_FreeValue(ctx, item);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_vector2_array_object(JSContext *ctx, JSValueConst object, PackedVector2Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedVector2Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    Vector2 vector;
    const bool ok = read_quickjs_vector2_object(ctx, item, vector);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(vector);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_vector3_array_object(JSContext *ctx, JSValueConst object, PackedVector3Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedVector3Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    Vector3 vector;
    const bool ok = read_quickjs_vector3_object(ctx, item, vector);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(vector);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_vector4_array_object(JSContext *ctx, JSValueConst object, PackedVector4Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedVector4Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    Vector4 vector;
    const bool ok = read_quickjs_vector4_object(ctx, item, vector);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(vector);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_color_array_object(JSContext *ctx, JSValueConst object, PackedColorArray &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedColorArray array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    Color color;
    const bool ok = read_quickjs_color_object(ctx, item, color);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(color);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool quickjs_builtin_object_to_typed_value(JSContext *ctx, JSValueConst object, const String &godot_type, GodotTSXTypedValue &out_value) {
  if (godot_type == "Vector2i") {
    Vector2i value;
    if (!read_quickjs_vector2i_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_vector2i(value);
    return true;
  }
  if (godot_type == "Vector3i") {
    Vector3i value;
    if (!read_quickjs_vector3i_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_vector3i(value);
    return true;
  }
  if (godot_type == "Vector4") {
    Vector4 value;
    if (!read_quickjs_vector4_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_vector4(value);
    return true;
  }
  if (godot_type == "Vector4i") {
    Vector4i value;
    if (!read_quickjs_vector4i_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_vector4i(value);
    return true;
  }
  if (godot_type == "Quaternion") {
    Quaternion value;
    if (!read_quickjs_quaternion_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_quaternion(value);
    return true;
  }
  if (godot_type == "Plane") {
    Plane value;
    if (!read_quickjs_plane_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_plane(value);
    return true;
  }
  if (godot_type == "Basis") {
    Basis value;
    if (!read_quickjs_basis_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_basis(value);
    return true;
  }
  if (godot_type == "Transform2D") {
    Transform2D value;
    if (!read_quickjs_transform2d_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_transform2d(value);
    return true;
  }
  if (godot_type == "Transform3D") {
    Transform3D value;
    if (!read_quickjs_transform3d_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_transform3d(value);
    return true;
  }
  if (godot_type == "Rect2") {
    Rect2 value;
    if (!read_quickjs_rect2_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_rect2(value);
    return true;
  }
  if (godot_type == "Rect2i") {
    Rect2i value;
    if (!read_quickjs_rect2i_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_rect2i(value);
    return true;
  }
  if (godot_type == "AABB") {
    AABB value;
    if (!read_quickjs_aabb_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_aabb(value);
    return true;
  }
  if (godot_type == "Projection") {
    Projection value;
    if (!read_quickjs_projection_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_projection(value);
    return true;
  }
  if (godot_type == "PackedByteArray") {
    PackedByteArray value;
    if (!read_quickjs_packed_byte_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_byte_array(value);
    return true;
  }
  if (godot_type == "PackedInt32Array") {
    PackedInt32Array value;
    if (!read_quickjs_packed_int32_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_int32_array(value);
    return true;
  }
  if (godot_type == "PackedInt64Array") {
    PackedInt64Array value;
    if (!read_quickjs_packed_int64_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_int64_array(value);
    return true;
  }
  if (godot_type == "PackedFloat32Array") {
    PackedFloat32Array value;
    if (!read_quickjs_packed_float32_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_float32_array(value);
    return true;
  }
  if (godot_type == "PackedFloat64Array") {
    PackedFloat64Array value;
    if (!read_quickjs_packed_float64_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_float64_array(value);
    return true;
  }
  if (godot_type == "PackedStringArray") {
    PackedStringArray value;
    if (!read_quickjs_packed_string_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_string_array(value);
    return true;
  }
  if (godot_type == "PackedVector2Array") {
    PackedVector2Array value;
    if (!read_quickjs_packed_vector2_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_vector2_array(value);
    return true;
  }
  if (godot_type == "PackedVector3Array") {
    PackedVector3Array value;
    if (!read_quickjs_packed_vector3_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_vector3_array(value);
    return true;
  }
  if (godot_type == "PackedVector4Array") {
    PackedVector4Array value;
    if (!read_quickjs_packed_vector4_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_vector4_array(value);
    return true;
  }
  if (godot_type == "PackedColorArray") {
    PackedColorArray value;
    if (!read_quickjs_packed_color_array_object(ctx, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_color_array(value);
    return true;
  }
  return false;
}

bool is_native_codec_builtin_godot_type(const String &godot_type) {
  return godot_type == "Vector2i" ||
      godot_type == "Vector3i" ||
      godot_type == "Vector4" ||
      godot_type == "Vector4i" ||
      godot_type == "Rect2" ||
      godot_type == "Rect2i" ||
      godot_type == "AABB" ||
      godot_type == "Quaternion" ||
      godot_type == "Plane" ||
      godot_type == "Basis" ||
      godot_type == "Transform2D" ||
      godot_type == "Transform3D" ||
      godot_type == "Projection";
}

bool quickjs_object_to_dictionary_slow_path(JSContext *ctx, JSValueConst value, Dictionary &out_dictionary) {
  JSPropertyEnum *properties = nullptr;
  uint32_t property_count = 0;
  if (JS_GetOwnPropertyNames(ctx, &properties, &property_count, value, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY) != 0) {
    return false;
  }

  for (uint32_t index = 0; index < property_count; index += 1) {
    JSValue key_value = JS_AtomToString(ctx, properties[index].atom);
    JSValue item_value = JS_GetProperty(ctx, value, properties[index].atom);
    Variant item_variant;
    if (quickjs_value_to_variant_slow_path(ctx, item_value, item_variant)) {
      out_dictionary[quickjs_value_to_godot_string(ctx, key_value)] = item_variant;
    }
    JS_FreeValue(ctx, key_value);
    JS_FreeValue(ctx, item_value);
    JS_FreeAtom(ctx, properties[index].atom);
  }
  js_free(ctx, properties);
  return true;
}

bool quickjs_decode_native_codec_builtin_object(
    JSContext *ctx,
    JSValueConst value,
    const String &godot_type,
    Variant &out_value) {
  if (!is_native_codec_builtin_godot_type(godot_type)) {
    return false;
  }

  Dictionary dictionary;
  if (!quickjs_object_to_dictionary_slow_path(ctx, value, dictionary)) {
    return false;
  }
  dictionary["__godotType"] = godot_type;

  NativeGodotVariantCodec codec;
  out_value = codec.decode_variant(dictionary);
  return true;
}

bool quickjs_decode_tagged_dictionary(JSContext *ctx, JSValueConst value, Dictionary &out_dictionary) {
  JSValue entries = JS_GetPropertyStr(ctx, value, "entries");
  if (!JS_IsArray(entries)) {
    JS_FreeValue(ctx, entries);
    return false;
  }
  int64_t length = 0;
  if (JS_GetLength(ctx, entries, &length) != 0 || length < 0) {
    JS_FreeValue(ctx, entries);
    return false;
  }
  for (int64_t index = 0; index < length; index += 1) {
    JSValue pair = JS_GetPropertyUint32(ctx, entries, uint32_t(index));
    if (!JS_IsArray(pair)) {
      JS_FreeValue(ctx, pair);
      JS_FreeValue(ctx, entries);
      return false;
    }
    int64_t pair_length = 0;
    JSValue key_value = JS_GetPropertyUint32(ctx, pair, 0);
    JSValue item_value = JS_GetPropertyUint32(ctx, pair, 1);
    Variant key;
    Variant item;
    const bool ok = JS_GetLength(ctx, pair, &pair_length) == 0 && pair_length == 2 &&
        quickjs_value_to_variant_slow_path(ctx, key_value, key) &&
        quickjs_value_to_variant_slow_path(ctx, item_value, item);
    JS_FreeValue(ctx, key_value);
    JS_FreeValue(ctx, item_value);
    JS_FreeValue(ctx, pair);
    if (!ok) {
      JS_FreeValue(ctx, entries);
      return false;
    }
    out_dictionary[key] = item;
  }
  JS_FreeValue(ctx, entries);
  return true;
}

bool quickjs_value_to_variant_slow_path(JSContext *ctx, JSValueConst value, Variant &out_value) {
  if (JS_IsUndefined(value) || JS_IsNull(value)) {
    out_value = Variant();
    return true;
  }
  if (JS_IsBool(value)) {
    out_value = Variant(bool(JS_ToBool(ctx, value)));
    return true;
  }
  if (JS_IsNumber(value)) {
    double float_value = 0.0;
    int64_t int_value = 0;
    if (JS_ToFloat64(ctx, &float_value, value) == 0 &&
        JS_ToInt64Ext(ctx, &int_value, value) == 0 &&
        double(int_value) == float_value) {
      out_value = Variant(int_value);
      return true;
    }
    out_value = Variant(float_value);
    return true;
  }
  if (JS_IsString(value)) {
    out_value = Variant(quickjs_value_to_godot_string(ctx, value));
    return true;
  }
  if (JS_IsFunction(ctx, value)) {
    out_value = Callable(memnew(QuickJsFunctionCallable(ctx, quickjs_registry_for_context(ctx), value)));
    return true;
  }
  if (JS_IsArray(value)) {
    int64_t length = 0;
    if (JS_GetLength(ctx, value, &length) != 0 || length < 0) {
      return false;
    }
    Array array;
    for (int64_t index = 0; index < length; index += 1) {
      JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
      Variant converted_item;
      if (quickjs_value_to_variant_slow_path(ctx, item, converted_item)) {
        array.push_back(converted_item);
      } else {
        array.push_back(Variant());
      }
      JS_FreeValue(ctx, item);
    }
    out_value = array;
    return true;
  }
  if (!JS_IsObject(value)) {
    return false;
  }
  if (quickjs_variant_cell_opaque(value) != nullptr) {
    return quickjs_variant_cell_to_variant(ctx, value, out_value);
  }
  if (quickjs_typed_object_to_variant(ctx, value, out_value)) {
    return true;
  }
  if (g_quickjs_typed_callable_class_id != 0) {
    QuickJsTypedCallableOpaque *typed_callable =
        static_cast<QuickJsTypedCallableOpaque *>(JS_GetOpaque(value, g_quickjs_typed_callable_class_id));
    if (typed_callable != nullptr) {
      out_value = typed_callable->callable;
      return true;
    }
  }

  String godot_type;
  const bool has_godot_type = read_quickjs_string_property(ctx, value, "__godotType", godot_type);
  if (has_godot_type && godot_type == "Dictionary") {
    Dictionary dictionary;
    if (!quickjs_decode_tagged_dictionary(ctx, value, dictionary)) return false;
    out_value = dictionary;
    return true;
  }
  if (has_godot_type && godot_type == "Vector3") {
    JSValue x_value = JS_GetPropertyStr(ctx, value, "x");
    JSValue y_value = JS_GetPropertyStr(ctx, value, "y");
    JSValue z_value = JS_GetPropertyStr(ctx, value, "z");
    double x = 0.0;
    double y = 0.0;
    double z = 0.0;
    const bool ok = read_quickjs_number(ctx, x_value, x) &&
        read_quickjs_number(ctx, y_value, y) &&
        read_quickjs_number(ctx, z_value, z);
    JS_FreeValue(ctx, x_value);
    JS_FreeValue(ctx, y_value);
    JS_FreeValue(ctx, z_value);
    if (ok) {
      out_value = Vector3(real_t(x), real_t(y), real_t(z));
      return true;
    }
  }
  if (has_godot_type && godot_type == "Vector2") {
    JSValue x_value = JS_GetPropertyStr(ctx, value, "x");
    JSValue y_value = JS_GetPropertyStr(ctx, value, "y");
    double x = 0.0;
    double y = 0.0;
    const bool ok = read_quickjs_number(ctx, x_value, x) &&
        read_quickjs_number(ctx, y_value, y);
    JS_FreeValue(ctx, x_value);
    JS_FreeValue(ctx, y_value);
    if (ok) {
      out_value = Vector2(real_t(x), real_t(y));
      return true;
    }
  }
  if (has_godot_type && godot_type == "Color") {
    JSValue r_value = JS_GetPropertyStr(ctx, value, "r");
    JSValue g_value = JS_GetPropertyStr(ctx, value, "g");
    JSValue b_value = JS_GetPropertyStr(ctx, value, "b");
    JSValue a_value = JS_GetPropertyStr(ctx, value, "a");
    double r = 0.0;
    double g = 0.0;
    double b = 0.0;
    double a = 1.0;
    const bool has_alpha = read_quickjs_number(ctx, a_value, a);
    const bool ok = read_quickjs_number(ctx, r_value, r) &&
        read_quickjs_number(ctx, g_value, g) &&
        read_quickjs_number(ctx, b_value, b);
    JS_FreeValue(ctx, r_value);
    JS_FreeValue(ctx, g_value);
    JS_FreeValue(ctx, b_value);
    JS_FreeValue(ctx, a_value);
    if (ok) {
      out_value = Color(real_t(r), real_t(g), real_t(b), real_t(has_alpha ? a : 1.0));
      return true;
    }
  }
  if (has_godot_type && quickjs_decode_native_codec_builtin_object(ctx, value, godot_type, out_value)) {
    return true;
  }
  if (has_godot_type && godot_type == "TypedObjectRef") {
    int64_t handle = 0;
    int64_t class_id = 0;
    if ((!read_quickjs_int_property(ctx, value, "typedObjectHandle", handle) &&
            !read_quickjs_int_property(ctx, value, "objectHandle", handle) &&
            !read_quickjs_int_property(ctx, value, "handle", handle)) ||
        handle <= 0) {
      return false;
    }
    read_quickjs_int_property(ctx, value, "typedClassId", class_id);
    if (class_id == 0) {
      read_quickjs_int_property(ctx, value, "classId", class_id);
    }
    GodotTSXTypedBindingRegistry *registry = quickjs_registry_for_context(ctx);
    Object *target = registry == nullptr ? nullptr : registry->resolve_object_ptr(uint64_t(handle), uint32_t(class_id));
    if (target == nullptr) {
      return false;
    }
    out_value = Variant(target);
    return true;
  }
  if (has_godot_type && godot_type == "Callable") {
    JSValue target_value = JS_GetPropertyStr(ctx, value, "target");
    JSValue method_value = JS_GetPropertyStr(ctx, value, "method");
    Variant target_variant;
    const bool ok = JS_IsString(method_value) &&
        quickjs_value_to_variant_slow_path(ctx, target_value, target_variant) &&
        target_variant.get_type() == Variant::OBJECT;
    if (ok) {
      Object *target = target_variant;
      if (target != nullptr) {
        out_value = Callable(target, StringName(quickjs_value_to_godot_string(ctx, method_value)));
        JS_FreeValue(ctx, target_value);
        JS_FreeValue(ctx, method_value);
        return true;
      }
    }
    JS_FreeValue(ctx, target_value);
    JS_FreeValue(ctx, method_value);
    return false;
  }

  Dictionary dictionary;
  if (!quickjs_object_to_dictionary_slow_path(ctx, value, dictionary)) {
    return false;
  }
  out_value = dictionary;
  return true;
}

bool quickjs_typed_array_snapshot_to_typed_value(
    JSContext *ctx,
    JSValueConst value,
    GodotTSXTypedValue &out_value) {
  const int typed_array_type = JS_GetTypedArrayType(value);
  if (typed_array_type < 0) {
    if (JS_IsDataView(value)) {
      throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "DataView 不能作为 PackedArray 快照输入。");
    }
    return false;
  }
  if (typed_array_type != JS_TYPED_ARRAY_UINT8 &&
      typed_array_type != JS_TYPED_ARRAY_INT32 &&
      typed_array_type != JS_TYPED_ARRAY_BIG_INT64 &&
      typed_array_type != JS_TYPED_ARRAY_FLOAT32 &&
      typed_array_type != JS_TYPED_ARRAY_FLOAT64) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "仅支持 Uint8Array、Int32Array、BigInt64Array、Float32Array 和 Float64Array 快照输入。");
    return false;
  }

  size_t byte_offset = 0;
  size_t bytes_per_element = 0;
  JSValue buffer = JS_GetTypedArrayBuffer(
      ctx, value, &byte_offset, nullptr, &bytes_per_element);
  if (JS_IsException(buffer)) {
    JSValue exception = JS_GetException(ctx);
    JS_FreeValue(ctx, exception);
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "TypedArray 快照输入的底层缓冲区已分离或越界。");
    return false;
  }

  size_t buffer_size = 0;
  JS_GetArrayBuffer(ctx, &buffer_size, buffer);
  const bool buffer_invalid = JS_HasException(ctx);
  size_t length = 0;
  const bool length_valid = quickjs_current_typed_array_length(ctx, value, length);
  const bool invalid_bounds = buffer_invalid ||
      !length_valid ||
      bytes_per_element == 0 ||
      length > std::numeric_limits<size_t>::max() / bytes_per_element ||
      byte_offset > buffer_size ||
      length * bytes_per_element > buffer_size - byte_offset;
  JS_FreeValue(ctx, buffer);
  if (invalid_bounds) {
    clear_quickjs_pending_exception(ctx);
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "TypedArray 快照输入的长度或边界无效。");
    return false;
  }

  const size_t expected_bytes_per_element =
      typed_array_type == JS_TYPED_ARRAY_UINT8 ? 1 :
      (typed_array_type == JS_TYPED_ARRAY_INT32 || typed_array_type == JS_TYPED_ARRAY_FLOAT32 ? 4 : 8);
  if (bytes_per_element != expected_bytes_per_element ||
      length > size_t(std::numeric_limits<int64_t>::max())) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "TypedArray 快照输入的元素宽度或长度无效。");
    return false;
  }
  const int64_t element_count = int64_t(length);
  if (typed_array_type == JS_TYPED_ARRAY_UINT8) {
    PackedByteArray array;
    for (int64_t index = 0; index < element_count; index += 1) {
      JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
      uint32_t integer = 0;
      const bool ok = JS_IsNumber(item) && JS_ToUint32(ctx, &integer, item) == 0 && integer <= 255;
      JS_FreeValue(ctx, item);
      if (!ok) return false;
      array.push_back(uint8_t(integer));
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_byte_array(array);
    return true;
  }
  if (typed_array_type == JS_TYPED_ARRAY_INT32) {
    PackedInt32Array array;
    for (int64_t index = 0; index < element_count; index += 1) {
      JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
      int32_t integer = 0;
      const bool ok = JS_IsNumber(item) && JS_ToInt32(ctx, &integer, item) == 0;
      JS_FreeValue(ctx, item);
      if (!ok) return false;
      array.push_back(integer);
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_int32_array(array);
    return true;
  }
  if (typed_array_type == JS_TYPED_ARRAY_BIG_INT64) {
    PackedInt64Array array;
    for (int64_t index = 0; index < element_count; index += 1) {
      JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
      int64_t integer = 0;
      const bool ok = JS_IsBigInt(item) && quickjs_bigint_to_int64(ctx, item, integer);
      JS_FreeValue(ctx, item);
      if (!ok) return false;
      array.push_back(integer);
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_int64_array(array);
    return true;
  }
  if (typed_array_type == JS_TYPED_ARRAY_FLOAT32) {
    PackedFloat32Array array;
    for (int64_t index = 0; index < element_count; index += 1) {
      JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
      double number = 0.0;
      const bool ok = JS_IsNumber(item) && JS_ToFloat64(ctx, &number, item) == 0;
      JS_FreeValue(ctx, item);
      if (!ok) return false;
      array.push_back(float(number));
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_float32_array(array);
    return true;
  }
  PackedFloat64Array array;
  for (int64_t index = 0; index < element_count; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
    double number = 0.0;
    const bool ok = JS_IsNumber(item) && JS_ToFloat64(ctx, &number, item) == 0;
    JS_FreeValue(ctx, item);
    if (!ok) return false;
    array.push_back(number);
  }
  out_value = GodotTSXTypedValueCodec::encode_packed_float64_array(array);
  return true;
}

GodotTSXTypedValue quickjs_value_to_typed_value(JSContext *ctx, JSValueConst value) {
  if (JS_IsUndefined(value) || JS_IsNull(value)) {
    return GodotTSXTypedValue();
  }
  if (JS_IsBool(value)) {
    return GodotTSXTypedValueCodec::encode_bool(bool(JS_ToBool(ctx, value)));
  }
  if (JS_IsBigInt(value)) {
    int64_t int_value = 0;
    if (!quickjs_bigint_to_int64(ctx, value, int_value)) {
      return GodotTSXTypedValue();
    }
    return GodotTSXTypedValueCodec::encode_int(int_value);
  }
  if (JS_IsNumber(value)) {
    double float_value = 0.0;
    if (JS_ToFloat64(ctx, &float_value, value) == 0 &&
        std::isfinite(float_value) && std::trunc(float_value) == float_value) {
      if (std::abs(float_value) > double(GODOTTSX_MAX_SAFE_INTEGER)) {
        throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "unsafe integer Number input must be passed as bigint.");
        return GodotTSXTypedValue();
      }
      return GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(float_value));
    }
    return GodotTSXTypedValueCodec::encode_float(float_value);
  }
  if (JS_IsString(value)) {
    return GodotTSXTypedValueCodec::encode_string(quickjs_value_to_godot_string(ctx, value));
  }
  if (JS_IsObject(value)) {
    if (JS_IsFunction(ctx, value)) {
      Callable fn_callable(memnew(QuickJsFunctionCallable(ctx, quickjs_registry_for_context(ctx), value)));
      return GodotTSXTypedValueCodec::encode_variant(fn_callable);
    }
    if (g_quickjs_typed_callable_class_id != 0) {
      QuickJsTypedCallableOpaque *typed_callable =
          static_cast<QuickJsTypedCallableOpaque *>(JS_GetOpaque(value, g_quickjs_typed_callable_class_id));
      if (typed_callable != nullptr) {
        return GodotTSXTypedValueCodec::encode_variant(typed_callable->callable);
      }
    }
    const int typed_array_type = JS_GetTypedArrayType(value);
    if (typed_array_type >= 0 || JS_IsDataView(value)) {
      GodotTSXTypedValue typed_array_value;
      if (quickjs_typed_array_snapshot_to_typed_value(ctx, value, typed_array_value)) {
        return typed_array_value;
      }
      return GodotTSXTypedValue();
    }
    if (quickjs_variant_cell_opaque(value) != nullptr) {
      Variant variant_value;
      if (!quickjs_variant_cell_to_variant(ctx, value, variant_value)) {
        return GodotTSXTypedValue();
      }
      return GodotTSXTypedValueCodec::encode_variant(variant_value);
    }
    QuickJsTypedGodotObjectOpaque *typed_object =
        static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(value, g_quickjs_typed_godot_object_class_id));
    if (typed_object != nullptr) {
      if (typed_object->object_handle == 0) {
        throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is disposed.");
        return GodotTSXTypedValue();
      }
      return GodotTSXTypedValueCodec::encode_object(typed_object->class_id, typed_object->object_handle);
    }
    QuickJsTypedRidOpaque *typed_rid =
        static_cast<QuickJsTypedRidOpaque *>(JS_GetOpaque(value, g_quickjs_typed_rid_class_id));
    if (typed_rid != nullptr) {
      return GodotTSXTypedValueCodec::encode_rid(typed_rid->rid);
    }

    String godot_type;
    if (read_quickjs_string_property(ctx, value, "__godotType", godot_type)) {
      GodotTSXTypedValue typed_builtin;
      if (quickjs_builtin_object_to_typed_value(ctx, value, godot_type, typed_builtin)) {
        return typed_builtin;
      }
      if (JS_HasException(ctx)) {
        return GodotTSXTypedValue();
      }
      if (is_native_codec_builtin_godot_type(godot_type)) {
        Variant variant_value;
        if (quickjs_value_to_variant_slow_path(ctx, value, variant_value)) {
          return GodotTSXTypedValueCodec::encode_variant(variant_value);
        }
      }
    }
    if (JS_HasException(ctx)) {
      return GodotTSXTypedValue();
    }

    JSValue x_value = JS_GetPropertyStr(ctx, value, "x");
    if (JS_IsException(x_value)) {
      return GodotTSXTypedValue();
    }
    JSValue y_value = JS_GetPropertyStr(ctx, value, "y");
    if (JS_IsException(y_value)) {
      JS_FreeValue(ctx, x_value);
      return GodotTSXTypedValue();
    }
    JSValue z_value = JS_GetPropertyStr(ctx, value, "z");
    if (JS_IsException(z_value)) {
      JS_FreeValue(ctx, x_value);
      JS_FreeValue(ctx, y_value);
      return GodotTSXTypedValue();
    }
    double x = 0.0;
    double y = 0.0;
    double z = 0.0;
    const bool is_vector3 =
        read_quickjs_number(ctx, x_value, x) &&
        read_quickjs_number(ctx, y_value, y) &&
        read_quickjs_number(ctx, z_value, z);
    JS_FreeValue(ctx, x_value);
    JS_FreeValue(ctx, y_value);
    JS_FreeValue(ctx, z_value);
    if (JS_HasException(ctx)) {
      return GodotTSXTypedValue();
    }
    if (is_vector3) {
      return GodotTSXTypedValueCodec::encode_vector3(Vector3(real_t(x), real_t(y), real_t(z)));
    }

    JSValue r_value = JS_GetPropertyStr(ctx, value, "r");
    if (JS_IsException(r_value)) {
      return GodotTSXTypedValue();
    }
    JSValue g_value = JS_GetPropertyStr(ctx, value, "g");
    if (JS_IsException(g_value)) {
      JS_FreeValue(ctx, r_value);
      return GodotTSXTypedValue();
    }
    JSValue b_value = JS_GetPropertyStr(ctx, value, "b");
    if (JS_IsException(b_value)) {
      JS_FreeValue(ctx, r_value);
      JS_FreeValue(ctx, g_value);
      return GodotTSXTypedValue();
    }
    JSValue a_value = JS_GetPropertyStr(ctx, value, "a");
    if (JS_IsException(a_value)) {
      JS_FreeValue(ctx, r_value);
      JS_FreeValue(ctx, g_value);
      JS_FreeValue(ctx, b_value);
      return GodotTSXTypedValue();
    }
    double r = 0.0;
    double g = 0.0;
    double b = 0.0;
    double a = 1.0;
    const bool has_alpha = read_quickjs_number(ctx, a_value, a);
    const bool is_color =
        read_quickjs_number(ctx, r_value, r) &&
        read_quickjs_number(ctx, g_value, g) &&
        read_quickjs_number(ctx, b_value, b);
    JS_FreeValue(ctx, r_value);
    JS_FreeValue(ctx, g_value);
    JS_FreeValue(ctx, b_value);
    JS_FreeValue(ctx, a_value);
    if (JS_HasException(ctx)) {
      return GodotTSXTypedValue();
    }
    if (is_color) {
      return GodotTSXTypedValueCodec::encode_color(Color(real_t(r), real_t(g), real_t(b), real_t(has_alpha ? a : 1.0)));
    }

    x_value = JS_GetPropertyStr(ctx, value, "x");
    if (JS_IsException(x_value)) {
      return GodotTSXTypedValue();
    }
    y_value = JS_GetPropertyStr(ctx, value, "y");
    if (JS_IsException(y_value)) {
      JS_FreeValue(ctx, x_value);
      return GodotTSXTypedValue();
    }
    x = 0.0;
    y = 0.0;
    const bool is_vector2 =
        read_quickjs_number(ctx, x_value, x) &&
        read_quickjs_number(ctx, y_value, y);
    JS_FreeValue(ctx, x_value);
    JS_FreeValue(ctx, y_value);
    if (JS_HasException(ctx)) {
      return GodotTSXTypedValue();
    }
    if (is_vector2) {
      return GodotTSXTypedValueCodec::encode_vector2(Vector2(real_t(x), real_t(y)));
    }

    Variant variant_value;
    if (quickjs_value_to_variant_slow_path(ctx, value, variant_value)) {
      return GodotTSXTypedValueCodec::encode_variant(variant_value);
    }
  }

  return GodotTSXTypedValue();
}

bool quickjs_array_to_packed_snapshot(
    JSContext *ctx,
    JSValueConst source,
    GodotTSXPackedArrayKind expected_kind,
    GodotTSXTypedValue &out_value) {
  if (!godottsx_is_readonly_array_packed_kind(expected_kind)) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray snapshot input does not match the generated target signature.");
    return false;
  }
  int64_t length = 0;
  if (JS_GetLength(ctx, source, &length) != 0 || length < 0) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray snapshot length is invalid.");
    return false;
  }
  Array values;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, source, uint32_t(index));
    Variant converted;
    const bool ok = !JS_IsException(item) && quickjs_value_to_variant_slow_path(ctx, item, converted);
    JS_FreeValue(ctx, item);
    if (!ok) {
      throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray snapshot element does not match the generated target signature.");
      return false;
    }
    values.push_back(converted);
  }
  if (!GodotTSXTypedValueCodec::encode_packed_array_snapshot(expected_kind, values, out_value)) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray snapshot element does not match the generated target signature.");
    return false;
  }
  return true;
}

bool quickjs_value_to_live_packed_property(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    JSValueConst value,
    GodotTSXPackedArrayKind expected_kind,
    GodotTSXTypedValue &out_value) {
  if (expected_kind == GodotTSXPackedArrayKind::NONE) {
    out_value = quickjs_value_to_typed_value(ctx, value);
    return !JS_HasException(ctx);
  }
  if (expected_kind == GodotTSXPackedArrayKind::INVALID || !JS_IsObject(value)) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray property setters require a live native wrapper.");
    return false;
  }
  QuickJsVariantCellOpaque *opaque = quickjs_variant_cell_opaque(value);
  if (opaque == nullptr || opaque->disposed || opaque->registry != registry || !opaque->handle.is_valid()) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray property setters require a live native wrapper.");
    return false;
  }
  Variant variant_value;
  if (!quickjs_variant_cell_to_variant(ctx, value, variant_value) ||
      variant_value.get_type() != godottsx_packed_array_variant_type(expected_kind)) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray property wrapper does not match the generated target signature.");
    return false;
  }
  out_value = GodotTSXTypedValueCodec::encode_variant(variant_value);
  return true;
}

bool quickjs_value_to_typed_descriptor(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    JSValueConst value,
    GodotTSXTypedArgDescriptorV2 &out_descriptor,
    GodotTSXPackedArrayKind expected_kind) {
  if (expected_kind == GodotTSXPackedArrayKind::INVALID) {
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "PackedArray target signature is ambiguous.");
    return false;
  }
  bool inout = false;
  JSValue payload = JS_DupValue(ctx, value);
  if (JS_IsObject(value)) {
    JSValue mode = JS_GetPropertyStr(ctx, value, "mode");
    if (JS_IsString(mode) && quickjs_value_to_godot_string(ctx, mode) == "inout") {
      JS_FreeValue(ctx, payload);
      payload = JS_GetPropertyStr(ctx, value, "value");
      inout = true;
    }
    JS_FreeValue(ctx, mode);
  }

  if (JS_IsObject(payload)) {
    QuickJsVariantCellOpaque *opaque = quickjs_variant_cell_opaque(payload);
    if (opaque != nullptr && (opaque->disposed || opaque->registry != registry || !opaque->handle.is_valid())) {
      JS_FreeValue(ctx, payload);
      throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "inout() received a disposed or foreign Variant container wrapper.");
      return false;
    }
    if (opaque != nullptr) {
      Variant variant_value;
      const bool ok = quickjs_variant_cell_to_variant(ctx, payload, variant_value);
      if (ok) {
        out_descriptor.value = GodotTSXTypedValueCodec::encode_variant(variant_value);
        out_descriptor.handle = opaque->handle;
        out_descriptor.flags = inout
            ? GODOTTSX_TYPED_ARG_INOUT | GODOTTSX_TYPED_ARG_HANDLE
            : GODOTTSX_TYPED_ARG_INPUT | GODOTTSX_TYPED_ARG_HANDLE;
      }
      JS_FreeValue(ctx, payload);
      return ok;
    }
  }
  if (inout) {
    JS_FreeValue(ctx, payload);
    throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "inout() requires a live native Variant container wrapper.");
    return false;
  }
  if (expected_kind != GodotTSXPackedArrayKind::NONE && JS_IsArray(payload)) {
    const bool ok = quickjs_array_to_packed_snapshot(ctx, payload, expected_kind, out_descriptor.value);
    JS_FreeValue(ctx, payload);
    if (!ok) return false;
    out_descriptor.flags = GODOTTSX_TYPED_ARG_INPUT | GODOTTSX_TYPED_ARG_SNAPSHOT;
    return true;
  }
  out_descriptor.value = quickjs_value_to_typed_value(ctx, payload);
  out_descriptor.flags = GODOTTSX_TYPED_ARG_INPUT | GODOTTSX_TYPED_ARG_SNAPSHOT;
  JS_FreeValue(ctx, payload);
  return !JS_HasException(ctx);
}

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
JSValueConst resolve_quickjs_direct_class_proto(JSContext *ctx, uint32_t class_id) {
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache == nullptr || !cache->direct_native_proto_enabled || class_id == 0) {
    return JS_UNDEFINED;
  }
  if (class_id >= kQuickJsDirectClassProtoLowBase &&
      class_id < kQuickJsDirectClassProtoLowBase + kQuickJsDirectClassProtoLowCount) {
    JSValueConst cached = cache->direct_class_protos_low[class_id - kQuickJsDirectClassProtoLowBase];
    if (JS_IsObject(cached)) {
      return cached;
    }
  } else {
    auto it = cache->direct_class_protos_ext.find(class_id);
    if (it != cache->direct_class_protos_ext.end() && JS_IsObject(it->second)) {
      return it->second;
    }
  }
  if (!JS_IsFunction(ctx, cache->resolve_ctor_fn)) {
    return JS_UNDEFINED;
  }
  JSValue arg = JS_NewUint32(ctx, class_id);
  JSValue ctor = JS_Call(ctx, cache->resolve_ctor_fn, JS_UNDEFINED, 1, &arg);
  if (JS_IsException(ctor)) {
    clear_quickjs_pending_exception(ctx);
    return JS_UNDEFINED;
  }
  JSValue proto = JS_UNDEFINED;
  if (JS_IsFunction(ctx, ctor)) {
    proto = JS_GetPropertyStr(ctx, ctor, "prototype");
    if (JS_IsException(proto)) {
      clear_quickjs_pending_exception(ctx);
      proto = JS_UNDEFINED;
    }
  }
  JS_FreeValue(ctx, ctor);
  if (!JS_IsObject(proto)) {
    JS_FreeValue(ctx, proto);
    return JS_UNDEFINED;
  }
  if (class_id >= kQuickJsDirectClassProtoLowBase &&
      class_id < kQuickJsDirectClassProtoLowBase + kQuickJsDirectClassProtoLowCount) {
    JS_FreeValue(ctx, cache->direct_class_protos_low[class_id - kQuickJsDirectClassProtoLowBase]);
    cache->direct_class_protos_low[class_id - kQuickJsDirectClassProtoLowBase] = proto;
    return proto;
  }
  auto it = cache->direct_class_protos_ext.find(class_id);
  if (it != cache->direct_class_protos_ext.end()) {
    JS_FreeValue(ctx, it->second);
    it->second = proto;
  } else {
    cache->direct_class_protos_ext.emplace(class_id, proto);
  }
  return proto;
}
#endif

JSValue make_quickjs_typed_godot_object(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false) {
  if (ctx == nullptr || registry == nullptr || object_handle == 0) {
    return JS_NULL;
  }
  ensure_quickjs_typed_class(ctx);
  JSValue object = JS_UNDEFINED;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  JSValueConst direct_proto = resolve_quickjs_direct_class_proto(ctx, class_id);
  if (JS_IsObject(direct_proto)) {
    object = JS_NewObjectProtoClass(ctx, direct_proto, g_quickjs_typed_godot_object_class_id);
  } else {
    object = JS_NewObjectClass(ctx, g_quickjs_typed_godot_object_class_id);
  }
#else
  object = JS_NewObjectClass(ctx, g_quickjs_typed_godot_object_class_id);
#endif
  if (JS_IsException(object)) {
    return object;
  }

  QuickJsTypedGodotObjectOpaque *object_opaque = new QuickJsTypedGodotObjectOpaque;
  object_opaque->registry = registry;
  object_opaque->class_id = class_id;
  object_opaque->object_handle = object_handle;
  object_opaque->owns_handle = owns_handle;
  JS_SetOpaque(object, object_opaque);
#if !(defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH)
  const int readonly_flags = JS_PROP_HAS_VALUE | JS_PROP_ENUMERABLE;
  JS_DefinePropertyValueStr(ctx, object, "typedClassId", JS_NewUint32(ctx, class_id), readonly_flags);
  JS_DefinePropertyValueStr(ctx, object, "classId", JS_NewUint32(ctx, class_id), readonly_flags);
  JS_DefinePropertyValueStr(ctx, object, "typedObjectHandle", JS_NewInt64(ctx, int64_t(object_handle)), readonly_flags);
  JS_DefinePropertyValueStr(ctx, object, "objectHandle", JS_NewInt64(ctx, int64_t(object_handle)), readonly_flags);
  JS_DefinePropertyValueStr(ctx, object, "handle", JS_NewInt64(ctx, int64_t(object_handle)), readonly_flags);
  JS_DefinePropertyValueStr(ctx, object, "__godotType", JS_NewString(ctx, "TypedObjectRef"), readonly_flags);
#endif
  return object;
}

JSValue make_quickjs_typed_callable_object(JSContext *ctx, const Callable &callable) {
  ensure_quickjs_typed_class(ctx);
  JSValue object = JS_NewObjectClass(ctx, g_quickjs_typed_callable_class_id);
  if (JS_IsException(object)) {
    return object;
  }
  QuickJsTypedCallableOpaque *opaque = new QuickJsTypedCallableOpaque;
  opaque->callable = callable;
  JS_SetOpaque(object, opaque);
  JS_SetPropertyStr(ctx, object, "__godotType", JS_NewString(ctx, "Callable"));
  return object;
}

JSValue make_quickjs_typed_rid_object(JSContext *ctx, const RID &rid) {
  ensure_quickjs_typed_class(ctx);
  JSValue object = JS_NewObjectClass(ctx, g_quickjs_typed_rid_class_id);
  if (JS_IsException(object)) {
    return object;
  }
  QuickJsTypedRidOpaque *rid_opaque = new QuickJsTypedRidOpaque;
  rid_opaque->rid = rid;
  JS_SetOpaque(object, rid_opaque);
  JS_SetPropertyStr(ctx, object, "__godotType", JS_NewString(ctx, "RID"));
  JS_SetPropertyStr(ctx, object, "id", JS_NewInt64(ctx, rid.get_id()));
  JS_SetPropertyStr(ctx, object, "valid", JS_NewBool(ctx, rid.is_valid()));
  return object;
}

void set_quickjs_godot_type(JSContext *ctx, JSValue object, const char *type) {
  JS_SetPropertyStr(ctx, object, "__godotType", JS_NewString(ctx, type));
}

JSValue make_quickjs_variant_cell_object_for_handle(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const GodotTSXVariantCellHandle &handle,
    Variant::Type variant_type) {
  if (ctx == nullptr) {
    return JS_EXCEPTION;
  }
  if (registry == nullptr) {
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_REGISTRY_MISSING", "Variant cell 注册表不可用。");
  }
  ensure_quickjs_typed_class(ctx);
  const JSClassID class_id = quickjs_variant_cell_class_id(variant_type);
  if (!handle.is_valid() || class_id == 0) {
    registry->variant_cells().release(handle);
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_WRONG_KIND", "Variant cell handle 与容器类型不匹配。");
  }
  JSValue object = JS_NewObjectClass(ctx, class_id);
  if (JS_IsException(object)) {
    registry->variant_cells().release(handle);
    return object;
  }

  QuickJsVariantCellOpaque *opaque = new QuickJsVariantCellOpaque;
  opaque->registry = registry;
  opaque->release_queue = registry->variant_cells().release_queue_token();
  opaque->runtime = JS_GetRuntime(ctx);
  opaque->handle = handle;
  opaque->variant_type = variant_type;
  JS_SetOpaque(object, opaque);
  {
    std::lock_guard<std::mutex> lock(g_quickjs_variant_cell_mutex);
    g_quickjs_variant_cells.push_back(opaque);
  }
  add_quickjs_variant_cell_debug_work(opaque->runtime, 0, 1, 0, 0);

  JSValue handle_object = JS_NewObject(ctx);
  const int readonly_flags = JS_PROP_HAS_VALUE | JS_PROP_ENUMERABLE;
  JS_DefinePropertyValueStr(ctx, handle_object, "runtimeId", JS_NewInt64(ctx, handle.runtime_id), readonly_flags);
  JS_DefinePropertyValueStr(ctx, handle_object, "slot", JS_NewInt64(ctx, handle.slot), readonly_flags);
  JS_DefinePropertyValueStr(ctx, handle_object, "generation", JS_NewInt64(ctx, handle.generation), readonly_flags);
  JS_DefinePropertyValueStr(ctx, handle_object, "kind", JS_NewInt64(ctx, handle.kind), readonly_flags);
  JS_DefinePropertyValueStr(ctx, object, "handle", handle_object, readonly_flags);
  JS_DefinePropertyValueStr(
      ctx,
      object,
      "__godotType",
      JS_NewString(ctx, quickjs_variant_cell_godot_type(variant_type)),
      JS_PROP_ENUMERABLE);
  return object;
}

JSValue make_quickjs_variant_cell_object(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    QuickJsVariantMaterializationScope *materialization_scope) {
  if (ctx == nullptr) return JS_EXCEPTION;
  if (registry == nullptr) {
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_REGISTRY_MISSING", "Variant cell 注册表不可用。");
  }
  const Variant::Type variant_type = value.get_type();
  if (variant_type != Variant::ARRAY && variant_type != Variant::DICTIONARY &&
      !quickjs_is_packed_array_type(variant_type)) {
    return throw_typed_error(ctx, "JSB_VARIANT_CELL_WRONG_KIND", "该 Variant 类型不能创建容器 wrapper。");
  }
  JSValue existing = JS_UNDEFINED;
  if (materialization_scope != nullptr && materialization_scope->lookup(value, existing)) {
    return existing;
  }
  if (!quickjs_flush_variant_cell_releases(ctx, registry)) return JS_EXCEPTION;
  GodotTSXVariantCellHandle handle;
  const GodotTSXVariantCellError create_error = registry->variant_cells().create(value, handle);
  if (create_error != JSB_VARIANT_CELL_OK) {
    return throw_variant_cell_error(ctx, "create", create_error);
  }
  add_quickjs_variant_cell_debug_work(JS_GetRuntime(ctx), 1, 0, 0, 0);
  JSValue materialized = make_quickjs_variant_cell_object_for_handle(ctx, registry, handle, variant_type);
  if (materialization_scope != nullptr && !JS_IsException(materialized)) {
    materialization_scope->remember(value, materialized);
  }
  return materialized;
}

JSValue variant_to_quickjs_snapshot_value(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value) {
  if (value.get_type() == Variant::ARRAY) {
    if (quickjs_variant_cell_snapshot_depth >= 256) {
      return throw_typed_error(
          ctx,
          "JSB_VARIANT_CELL_SNAPSHOT_CYCLE",
          "容器快照递归过深，可能包含循环引用。");
    }
    quickjs_variant_cell_snapshot_depth += 1;
    Array array = value;
    JSValue result = JS_NewArray(ctx);
    for (int64_t index = 0; index < array.size(); index += 1) {
      JSValue item = variant_to_quickjs_snapshot_value(ctx, registry, array[index]);
      if (JS_IsException(item)) {
        quickjs_variant_cell_snapshot_depth -= 1;
        JS_FreeValue(ctx, result);
        return item;
      }
      JS_SetPropertyUint32(ctx, result, uint32_t(index), item);
    }
    quickjs_variant_cell_snapshot_depth -= 1;
    return result;
  }
  if (value.get_type() == Variant::DICTIONARY) {
    if (quickjs_variant_cell_snapshot_depth >= 256) {
      return throw_typed_error(
          ctx,
          "JSB_VARIANT_CELL_SNAPSHOT_CYCLE",
          "容器快照递归过深，可能包含循环引用。");
    }
    quickjs_variant_cell_snapshot_depth += 1;
    Dictionary dictionary = value;
    Array keys = dictionary.keys();
    JSValue result = JS_NewArray(ctx);
    for (int64_t index = 0; index < keys.size(); index += 1) {
      const Variant &key = keys[index];
      JSValue pair = JS_NewArray(ctx);
      JSValue key_value = variant_to_quickjs_snapshot_value(ctx, registry, key);
      if (JS_IsException(key_value)) {
        JS_FreeValue(ctx, key_value);
        JS_FreeValue(ctx, pair);
        quickjs_variant_cell_snapshot_depth -= 1;
        JS_FreeValue(ctx, result);
        return JS_EXCEPTION;
      }
      JSValue item_value = variant_to_quickjs_snapshot_value(ctx, registry, dictionary[key]);
      if (JS_IsException(item_value)) {
        JS_FreeValue(ctx, key_value);
        JS_FreeValue(ctx, item_value);
        JS_FreeValue(ctx, pair);
        quickjs_variant_cell_snapshot_depth -= 1;
        JS_FreeValue(ctx, result);
        return JS_EXCEPTION;
      }
      JS_SetPropertyUint32(ctx, pair, 0, key_value);
      JS_SetPropertyUint32(ctx, pair, 1, item_value);
      JS_SetPropertyUint32(ctx, result, uint32_t(index), pair);
    }
    quickjs_variant_cell_snapshot_depth -= 1;
    return result;
  }
  if (value.get_type() == Variant::INT) {
    const int64_t integer = int64_t(value);
    return make_quickjs_int64_value(ctx, integer);
  }
  return variant_to_quickjs_value(ctx, registry, value);
}

JSValue make_quickjs_vector2_object(JSContext *ctx, real_t x, real_t y) {
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache != nullptr && !JS_IsUndefined(cache->tmpl_vec2)) {
    JSValue vals[3] = {
        JS_DupValue(ctx, cache->str_vector2),
        JS_NewFloat64(ctx, x),
        JS_NewFloat64(ctx, y),
    };
    return JS_NewObjectFromTemplate(ctx, cache->tmpl_vec2, 3, vals);
  }
  if (cache != nullptr && !JS_IsUndefined(cache->vec2_proto)) {
    JSValue object = JS_NewObjectProto(ctx, cache->vec2_proto);
    JS_SetProperty(ctx, object, cache->atom_godot_type, JS_DupValue(ctx, cache->str_vector2));
    JS_SetProperty(ctx, object, cache->atom_x, JS_NewFloat64(ctx, x));
    JS_SetProperty(ctx, object, cache->atom_y, JS_NewFloat64(ctx, y));
    return object;
  }
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector2");
  JS_SetPropertyStr(ctx, object, "x", JS_NewFloat64(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewFloat64(ctx, y));
  return object;
}

JSValue make_quickjs_vector2i_object(JSContext *ctx, int32_t x, int32_t y) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector2i");
  JS_SetPropertyStr(ctx, object, "x", JS_NewInt32(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewInt32(ctx, y));
  return object;
}

JSValue make_quickjs_vector3_object(JSContext *ctx, real_t x, real_t y, real_t z) {
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache != nullptr && !JS_IsUndefined(cache->tmpl_vec3)) {
    JSValue vals[4] = {
        JS_DupValue(ctx, cache->str_vector3),
        JS_NewFloat64(ctx, x),
        JS_NewFloat64(ctx, y),
        JS_NewFloat64(ctx, z),
    };
    return JS_NewObjectFromTemplate(ctx, cache->tmpl_vec3, 4, vals);
  }
  if (cache != nullptr && !JS_IsUndefined(cache->vec3_proto)) {
    JSValue object = JS_NewObjectProto(ctx, cache->vec3_proto);
    JS_SetProperty(ctx, object, cache->atom_godot_type, JS_DupValue(ctx, cache->str_vector3));
    JS_SetProperty(ctx, object, cache->atom_x, JS_NewFloat64(ctx, x));
    JS_SetProperty(ctx, object, cache->atom_y, JS_NewFloat64(ctx, y));
    JS_SetProperty(ctx, object, cache->atom_z, JS_NewFloat64(ctx, z));
    return object;
  }
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector3");
  JS_SetPropertyStr(ctx, object, "x", JS_NewFloat64(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewFloat64(ctx, y));
  JS_SetPropertyStr(ctx, object, "z", JS_NewFloat64(ctx, z));
  return object;
}

JSValue make_quickjs_vector3i_object(JSContext *ctx, int32_t x, int32_t y, int32_t z) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector3i");
  JS_SetPropertyStr(ctx, object, "x", JS_NewInt32(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewInt32(ctx, y));
  JS_SetPropertyStr(ctx, object, "z", JS_NewInt32(ctx, z));
  return object;
}

JSValue make_quickjs_vector4_object(JSContext *ctx, real_t x, real_t y, real_t z, real_t w) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector4");
  JS_SetPropertyStr(ctx, object, "x", JS_NewFloat64(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewFloat64(ctx, y));
  JS_SetPropertyStr(ctx, object, "z", JS_NewFloat64(ctx, z));
  JS_SetPropertyStr(ctx, object, "w", JS_NewFloat64(ctx, w));
  return object;
}

JSValue make_quickjs_vector4i_object(JSContext *ctx, int32_t x, int32_t y, int32_t z, int32_t w) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector4i");
  JS_SetPropertyStr(ctx, object, "x", JS_NewInt32(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewInt32(ctx, y));
  JS_SetPropertyStr(ctx, object, "z", JS_NewInt32(ctx, z));
  JS_SetPropertyStr(ctx, object, "w", JS_NewInt32(ctx, w));
  return object;
}

JSValue make_quickjs_quaternion_object(JSContext *ctx, real_t x, real_t y, real_t z, real_t w) {
  JSValue object = make_quickjs_vector4_object(ctx, x, y, z, w);
  set_quickjs_godot_type(ctx, object, "Quaternion");
  return object;
}

JSValue make_quickjs_color_object(JSContext *ctx, real_t r, real_t g, real_t b, real_t a) {
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache != nullptr && !JS_IsUndefined(cache->tmpl_color)) {
    JSValue vals[5] = {
        JS_DupValue(ctx, cache->str_color),
        JS_NewFloat64(ctx, r),
        JS_NewFloat64(ctx, g),
        JS_NewFloat64(ctx, b),
        JS_NewFloat64(ctx, a),
    };
    return JS_NewObjectFromTemplate(ctx, cache->tmpl_color, 5, vals);
  }
  if (cache != nullptr && !JS_IsUndefined(cache->color_proto)) {
    JSValue object = JS_NewObjectProto(ctx, cache->color_proto);
    JS_SetProperty(ctx, object, cache->atom_godot_type, JS_DupValue(ctx, cache->str_color));
    JS_SetProperty(ctx, object, cache->atom_r, JS_NewFloat64(ctx, r));
    JS_SetProperty(ctx, object, cache->atom_g, JS_NewFloat64(ctx, g));
    JS_SetProperty(ctx, object, cache->atom_b, JS_NewFloat64(ctx, b));
    JS_SetProperty(ctx, object, cache->atom_a, JS_NewFloat64(ctx, a));
    return object;
  }
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Color");
  JS_SetPropertyStr(ctx, object, "r", JS_NewFloat64(ctx, r));
  JS_SetPropertyStr(ctx, object, "g", JS_NewFloat64(ctx, g));
  JS_SetPropertyStr(ctx, object, "b", JS_NewFloat64(ctx, b));
  JS_SetPropertyStr(ctx, object, "a", JS_NewFloat64(ctx, a));
  return object;
}

JSValue make_quickjs_basis_object(JSContext *ctx, const GodotTSXTypedBasis &basis) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Basis");
  JS_SetPropertyStr(ctx, object, "x", make_quickjs_vector3_object(ctx, basis.x.x, basis.x.y, basis.x.z));
  JS_SetPropertyStr(ctx, object, "y", make_quickjs_vector3_object(ctx, basis.y.x, basis.y.y, basis.y.z));
  JS_SetPropertyStr(ctx, object, "z", make_quickjs_vector3_object(ctx, basis.z.x, basis.z.y, basis.z.z));
  return object;
}

JSValue make_quickjs_plane_object(JSContext *ctx, const GodotTSXTypedPlane &plane) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Plane");
  JS_SetPropertyStr(ctx, object, "normal", make_quickjs_vector3_object(ctx, plane.normal.x, plane.normal.y, plane.normal.z));
  JS_SetPropertyStr(ctx, object, "d", JS_NewFloat64(ctx, plane.d));
  return object;
}

JSValue make_quickjs_transform2d_object(JSContext *ctx, const GodotTSXTypedTransform2D &transform) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Transform2D");
  JS_SetPropertyStr(ctx, object, "x", make_quickjs_vector2_object(ctx, transform.x.x, transform.x.y));
  JS_SetPropertyStr(ctx, object, "y", make_quickjs_vector2_object(ctx, transform.y.x, transform.y.y));
  JS_SetPropertyStr(ctx, object, "origin", make_quickjs_vector2_object(ctx, transform.origin.x, transform.origin.y));
  return object;
}

JSValue make_quickjs_transform3d_object(JSContext *ctx, const GodotTSXTypedTransform3D &transform) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Transform3D");
  JS_SetPropertyStr(ctx, object, "basis", make_quickjs_basis_object(ctx, transform.basis));
  JS_SetPropertyStr(ctx, object, "origin", make_quickjs_vector3_object(ctx, transform.origin.x, transform.origin.y, transform.origin.z));
  return object;
}

JSValue make_quickjs_rect2_object(JSContext *ctx, const GodotTSXTypedRect2 &rect) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Rect2");
  JS_SetPropertyStr(ctx, object, "position", make_quickjs_vector2_object(ctx, rect.position.x, rect.position.y));
  JS_SetPropertyStr(ctx, object, "size", make_quickjs_vector2_object(ctx, rect.size.x, rect.size.y));
  return object;
}

JSValue make_quickjs_rect2i_object(JSContext *ctx, const GodotTSXTypedRect2i &rect) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Rect2i");
  JS_SetPropertyStr(ctx, object, "position", make_quickjs_vector2i_object(ctx, rect.position.x, rect.position.y));
  JS_SetPropertyStr(ctx, object, "size", make_quickjs_vector2i_object(ctx, rect.size.x, rect.size.y));
  return object;
}

JSValue make_quickjs_aabb_object(JSContext *ctx, const GodotTSXTypedAABB &aabb) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "AABB");
  JS_SetPropertyStr(ctx, object, "position", make_quickjs_vector3_object(ctx, aabb.position.x, aabb.position.y, aabb.position.z));
  JS_SetPropertyStr(ctx, object, "size", make_quickjs_vector3_object(ctx, aabb.size.x, aabb.size.y, aabb.size.z));
  return object;
}

JSValue make_quickjs_projection_object(JSContext *ctx, const GodotTSXTypedProjection &projection) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Projection");
  JS_SetPropertyStr(ctx, object, "x", make_quickjs_vector4_object(ctx, projection.x.x, projection.x.y, projection.x.z, projection.x.w));
  JS_SetPropertyStr(ctx, object, "y", make_quickjs_vector4_object(ctx, projection.y.x, projection.y.y, projection.y.z, projection.y.w));
  JS_SetPropertyStr(ctx, object, "z", make_quickjs_vector4_object(ctx, projection.z.x, projection.z.y, projection.z.z, projection.z.w));
  JS_SetPropertyStr(ctx, object, "w", make_quickjs_vector4_object(ctx, projection.w.x, projection.w.y, projection.w.z, projection.w.w));
  return object;
}

JSValue make_quickjs_packed_byte_array_object(JSContext *ctx, const PackedByteArray &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedByteArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewInt32(ctx, int32_t(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_int32_array_object(JSContext *ctx, const PackedInt32Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedInt32Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewInt32(ctx, int32_t(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_int64_array_object(JSContext *ctx, const PackedInt64Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedInt64Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewBigInt64(ctx, int64_t(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_float32_array_object(JSContext *ctx, const PackedFloat32Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedFloat32Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewFloat64(ctx, double(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_float64_array_object(JSContext *ctx, const PackedFloat64Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedFloat64Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewFloat64(ctx, double(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_string_array_object(JSContext *ctx, const PackedStringArray &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedStringArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    CharString text = String(array[index]).utf8();
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewString(ctx, text.get_data()));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_vector2_array_object(JSContext *ctx, const PackedVector2Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedVector2Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector2 value = array[index];
    JS_SetPropertyUint32(ctx, values, uint32_t(index), make_quickjs_vector2_object(ctx, value.x, value.y));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_vector3_array_object(JSContext *ctx, const PackedVector3Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedVector3Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector3 value = array[index];
    JS_SetPropertyUint32(ctx, values, uint32_t(index), make_quickjs_vector3_object(ctx, value.x, value.y, value.z));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_vector4_array_object(JSContext *ctx, const PackedVector4Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedVector4Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector4 value = array[index];
    JS_SetPropertyUint32(ctx, values, uint32_t(index), make_quickjs_vector4_object(ctx, value.x, value.y, value.z, value.w));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_color_array_object(JSContext *ctx, const PackedColorArray &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedColorArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Color value = array[index];
    JS_SetPropertyUint32(ctx, values, uint32_t(index), make_quickjs_color_object(ctx, value.r, value.g, value.b, value.a));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue variant_to_quickjs_value(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    QuickJsVariantMaterializationScope *materialization_scope) {
  switch (value.get_type()) {
    case Variant::NIL:
      return JS_UNDEFINED;
    case Variant::BOOL:
      return JS_NewBool(ctx, bool(value));
    case Variant::INT:
      return make_quickjs_int64_value(ctx, int64_t(value));
    case Variant::FLOAT:
      return JS_NewFloat64(ctx, double(value));
    case Variant::STRING:
    case Variant::STRING_NAME:
    case Variant::NODE_PATH: {
      CharString text = String(value).utf8();
      return JS_NewStringLen(ctx, text.get_data(), size_t(std::max<int64_t>(0, text.length())));
    }
    case Variant::VECTOR2: {
      Vector2 vector = value;
      return make_quickjs_vector2_object(ctx, vector.x, vector.y);
    }
    case Variant::VECTOR2I: {
      Vector2i vector = value;
      return make_quickjs_vector2i_object(ctx, vector.x, vector.y);
    }
    case Variant::VECTOR3: {
      Vector3 vector = value;
      return make_quickjs_vector3_object(ctx, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR3I: {
      Vector3i vector = value;
      return make_quickjs_vector3i_object(ctx, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR4: {
      Vector4 vector = value;
      return make_quickjs_vector4_object(ctx, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::VECTOR4I: {
      Vector4i vector = value;
      return make_quickjs_vector4i_object(ctx, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::QUATERNION: {
      Quaternion quaternion = value;
      return make_quickjs_quaternion_object(ctx, quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
    case Variant::PLANE: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_plane(Plane(value));
      return make_quickjs_plane_object(ctx, typed.plane);
    }
    case Variant::BASIS: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_basis(Basis(value));
      return make_quickjs_basis_object(ctx, typed.basis);
    }
    case Variant::TRANSFORM2D: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_transform2d(Transform2D(value));
      return make_quickjs_transform2d_object(ctx, typed.transform2d);
    }
    case Variant::TRANSFORM3D: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_transform3d(Transform3D(value));
      return make_quickjs_transform3d_object(ctx, typed.transform3d);
    }
    case Variant::RECT2: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_rect2(Rect2(value));
      return make_quickjs_rect2_object(ctx, typed.rect2);
    }
    case Variant::RECT2I: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_rect2i(Rect2i(value));
      return make_quickjs_rect2i_object(ctx, typed.rect2i);
    }
    case Variant::AABB: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_aabb(AABB(value));
      return make_quickjs_aabb_object(ctx, typed.aabb);
    }
    case Variant::COLOR: {
      Color color = value;
      return make_quickjs_color_object(ctx, color.r, color.g, color.b, color.a);
    }
    case Variant::PROJECTION: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_projection(Projection(value));
      return make_quickjs_projection_object(ctx, typed.projection);
    }
    case Variant::RID: {
      return make_quickjs_typed_rid_object(ctx, RID(value));
    }
    case Variant::CALLABLE: {
      return make_quickjs_typed_callable_object(ctx, Callable(value));
    }
    case Variant::ARRAY:
    case Variant::DICTIONARY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_BYTE_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_INT32_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_INT64_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_FLOAT32_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_FLOAT64_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_STRING_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_VECTOR2_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_VECTOR3_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_VECTOR4_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::PACKED_COLOR_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, value, materialization_scope);
    case Variant::OBJECT: {
      Object *object = value;
      if (object == nullptr || registry == nullptr) {
        return JS_NULL;
      }
      const uint32_t class_id = godottsx_typed_class_id_for_object(object);
      const uint64_t object_handle = registry->bind_object(object, class_id, false);
      return make_quickjs_typed_godot_object(ctx, registry, class_id, object_handle, true);
    }
    default:
      return JS_NULL;
  }
}

JSValue typed_return_to_quickjs_value(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const GodotTSXTypedReturnValue &value,
    QuickJsVariantMaterializationScope *materialization_scope = nullptr) {
  const GodotTSXTypedValue &typed = value.typed;
  switch (value.kind) {
    case GodotTSXTypedReturnKind::NIL:
      return JS_UNDEFINED;
    case GodotTSXTypedReturnKind::BOOL:
      return JS_NewBool(ctx, typed.bool_value);
    case GodotTSXTypedReturnKind::INT:
      return make_quickjs_int64_value(ctx, typed.int_value);
    case GodotTSXTypedReturnKind::FLOAT:
      return JS_NewFloat64(ctx, typed.float_value);
    case GodotTSXTypedReturnKind::STRING: {
      CharString text = typed.string_value.utf8();
      return JS_NewString(ctx, text.get_data());
    }
    case GodotTSXTypedReturnKind::VECTOR2: {
      return make_quickjs_vector2_object(ctx, typed.vector2.x, typed.vector2.y);
    }
    case GodotTSXTypedReturnKind::VECTOR2I: {
      return make_quickjs_vector2i_object(ctx, typed.vector2i.x, typed.vector2i.y);
    }
    case GodotTSXTypedReturnKind::VECTOR3: {
      return make_quickjs_vector3_object(ctx, typed.vector3.x, typed.vector3.y, typed.vector3.z);
    }
    case GodotTSXTypedReturnKind::VECTOR3I: {
      return make_quickjs_vector3i_object(ctx, typed.vector3i.x, typed.vector3i.y, typed.vector3i.z);
    }
    case GodotTSXTypedReturnKind::VECTOR4: {
      return make_quickjs_vector4_object(ctx, typed.vector4.x, typed.vector4.y, typed.vector4.z, typed.vector4.w);
    }
    case GodotTSXTypedReturnKind::VECTOR4I: {
      return make_quickjs_vector4i_object(ctx, typed.vector4i.x, typed.vector4i.y, typed.vector4i.z, typed.vector4i.w);
    }
    case GodotTSXTypedReturnKind::QUATERNION: {
      return make_quickjs_quaternion_object(ctx, typed.quaternion.x, typed.quaternion.y, typed.quaternion.z, typed.quaternion.w);
    }
    case GodotTSXTypedReturnKind::PLANE: {
      return make_quickjs_plane_object(ctx, typed.plane);
    }
    case GodotTSXTypedReturnKind::BASIS: {
      return make_quickjs_basis_object(ctx, typed.basis);
    }
    case GodotTSXTypedReturnKind::TRANSFORM2D: {
      return make_quickjs_transform2d_object(ctx, typed.transform2d);
    }
    case GodotTSXTypedReturnKind::TRANSFORM3D: {
      return make_quickjs_transform3d_object(ctx, typed.transform3d);
    }
    case GodotTSXTypedReturnKind::RECT2: {
      return make_quickjs_rect2_object(ctx, typed.rect2);
    }
    case GodotTSXTypedReturnKind::RECT2I: {
      return make_quickjs_rect2i_object(ctx, typed.rect2i);
    }
    case GodotTSXTypedReturnKind::AABB: {
      return make_quickjs_aabb_object(ctx, typed.aabb);
    }
    case GodotTSXTypedReturnKind::COLOR: {
      return make_quickjs_color_object(ctx, typed.color.r, typed.color.g, typed.color.b, typed.color.a);
    }
    case GodotTSXTypedReturnKind::PROJECTION: {
      return make_quickjs_projection_object(ctx, typed.projection);
    }
    case GodotTSXTypedReturnKind::RID:
      return make_quickjs_typed_rid_object(ctx, typed.rid_value);
    case GodotTSXTypedReturnKind::PACKED_BYTE_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_byte_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_INT32_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_int32_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_INT64_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_int64_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_FLOAT32_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_float32_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_FLOAT64_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_float64_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_STRING_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_string_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_VECTOR2_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_vector2_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_VECTOR3_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_vector3_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_VECTOR4_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_vector4_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::PACKED_COLOR_ARRAY:
      return make_quickjs_variant_cell_object(ctx, registry, Variant(typed.packed_color_array_value), materialization_scope);
    case GodotTSXTypedReturnKind::OBJECT_HANDLE:
      return make_quickjs_typed_godot_object(ctx, registry, typed.object_class_id, typed.object_handle, true);
    case GodotTSXTypedReturnKind::OBJECT_POINTER: {
      if (typed.object_ptr == nullptr) return JS_NULL;
      const uint64_t object_handle = registry->bind_object(
          typed.object_ptr,
          typed.object_class_id,
          false);
      return object_handle == 0
          ? JS_NULL
          : make_quickjs_typed_godot_object(
                ctx,
                registry,
                typed.object_class_id,
                object_handle,
                true);
    }
    case GodotTSXTypedReturnKind::VARIANT_SLOW_PATH:
      return variant_to_quickjs_value(ctx, registry, value.variant_slow_path, materialization_scope);
    default:
      return JS_NULL;
  }
}

JSValue make_quickjs_call_outcome(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const GodotTSXTypedCallResult &result,
    const GodotTSXTypedCallFrame &frame,
    JSValueConst original_args) {
  QuickJsVariantMaterializationScope materialization_scope(ctx);
  JSValue outcome = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, outcome, "__godottsxType", JS_NewString(ctx, "CallOutcome"));
  JS_SetPropertyStr(ctx, outcome, "mutationCount", JS_NewInt32(ctx, frame.mutation_size()));
  JSValue output_args = JS_NewArray(ctx);
  int64_t length = 0;
  JS_GetLength(ctx, original_args, &length);
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, original_args, uint32_t(index));
    if (JS_IsObject(item)) {
      JSValue mode = JS_GetPropertyStr(ctx, item, "mode");
      if (JS_IsString(mode) && quickjs_value_to_godot_string(ctx, mode) == "inout") {
        JSValue payload = JS_GetPropertyStr(ctx, item, "value");
        JS_FreeValue(ctx, item);
        item = payload;
      }
      JS_FreeValue(ctx, mode);
    }
    const GodotTSXTypedArgDescriptorV2 *descriptor = frame.descriptor(int(index));
    QuickJsVariantCellOpaque *item_opaque = JS_IsObject(item)
        ? quickjs_variant_cell_opaque(item)
        : nullptr;
    if (descriptor != nullptr &&
        descriptor->value.kind == GodotTSXTypedValueKind::VARIANT &&
        (descriptor->flags & GODOTTSX_TYPED_ARG_HANDLE) != 0 &&
        descriptor->handle.is_valid() &&
        item_opaque != nullptr &&
        !item_opaque->disposed &&
        item_opaque->registry == registry &&
        quickjs_variant_cell_handle_equal(item_opaque->handle, descriptor->handle)) {
      materialization_scope.remember_live_handle(
          descriptor->handle, descriptor->value.variant_value, item);
    }
    JS_SetPropertyUint32(ctx, output_args, uint32_t(index), item);
  }
  JS_SetPropertyStr(
      ctx,
      outcome,
      "value",
      typed_return_to_quickjs_value(ctx, registry, result.value, &materialization_scope));
  JS_SetPropertyStr(ctx, outcome, "args", output_args);
  return outcome;
}

JSValue quickjs_construct_typed_godot_object_for_class(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id) {
  if (registry == nullptr || class_id == 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor registry is missing.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  GodotTSXTypedCallResult result = web_compact_call_constructor(*registry, class_id);
#else
  GodotTSXTypedCallResult result = registry->call_constructor(class_id);
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }
  return typed_return_to_quickjs_value(ctx, registry, result.value);
}

std::mutex g_quickjs_large_ctor_mutex;
std::vector<uint32_t> g_quickjs_large_ctor_class_ids;
std::unordered_map<uint32_t, int> g_quickjs_large_ctor_magic_by_class_id;

int encode_quickjs_ctor_class_magic(uint32_t class_id) {
  if (class_id <= 32767u) {
    return static_cast<int>(class_id);
  }
  std::lock_guard<std::mutex> lock(g_quickjs_large_ctor_mutex);
  auto it = g_quickjs_large_ctor_magic_by_class_id.find(class_id);
  if (it != g_quickjs_large_ctor_magic_by_class_id.end()) {
    return it->second;
  }
  const size_t slot = g_quickjs_large_ctor_class_ids.size();
  if (slot >= 32767u) {
    return 0;
  }
  g_quickjs_large_ctor_class_ids.push_back(class_id);
  const int magic = -1 - static_cast<int>(slot);
  g_quickjs_large_ctor_magic_by_class_id.emplace(class_id, magic);
  return magic;
}

uint32_t decode_quickjs_ctor_class_magic(int magic) {
  if (magic >= 0) {
    return static_cast<uint32_t>(magic);
  }
  const size_t slot = static_cast<size_t>(-1 - magic);
  std::lock_guard<std::mutex> lock(g_quickjs_large_ctor_mutex);
  if (slot < g_quickjs_large_ctor_class_ids.size()) {
    return g_quickjs_large_ctor_class_ids[slot];
  }
  return 0u;
}

JSValue quickjs_typed_construct_godot_object(
    JSContext *ctx,
    JSValueConst new_target,
    int argc,
    JSValueConst *argv,
    int magic) {
  (void)new_target;
  (void)argc;
  (void)argv;
  return quickjs_construct_typed_godot_object_for_class(
      ctx,
      quickjs_registry_for_context(ctx),
      decode_quickjs_ctor_class_magic(magic));
}

JSValue quickjs_construct_typed_godot_object(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  JB_P3_DIAG_INC(qjs_typed_construct);
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor namespace is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor class id is missing.");
  }

  uint32_t class_id = 0;
  if (JS_ToUint32(ctx, &class_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor class id must be numeric.");
  }
  return quickjs_construct_typed_godot_object_for_class(ctx, namespace_opaque->registry, class_id);
}

JSValue quickjs_free_typed_godot_object(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot free namespace is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot free requires an object handle.");
  }

  int64_t object_handle = 0;
  if (JS_ToInt64Ext(ctx, &object_handle, argv[0]) != 0 || object_handle <= 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot free received an invalid object handle.");
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  uint64_t target_obj_id = 0;
  if (g_quickjs_colocated_object_disposed_hook != nullptr) {
    Object *target_obj = namespace_opaque->registry->resolve_object_ptr(uint64_t(object_handle), 0);
    if (target_obj != nullptr) {
      target_obj_id = static_cast<uint64_t>(target_obj->get_instance_id());
    }
  }
  const bool disposed = namespace_opaque->registry->dispose_object(uint64_t(object_handle));
  if (disposed) {
    notify_colocated_target_if_host_destroyed(target_obj_id);
  }
#else
  namespace_opaque->registry->dispose_object(uint64_t(object_handle));
#endif
  return JS_UNDEFINED;
}

JSValue quickjs_call_singleton_typed_method(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton namespace is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton call requires class and method ids.");
  }

  uint32_t class_id = 0;
  uint32_t method_id = 0;
  if (JS_ToUint32(ctx, &class_id, argv[0]) != 0 || JS_ToUint32(ctx, &method_id, argv[1]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton class and method ids must be numeric.");
  }

  GodotTSXTypedCallFrame typed_args;
  if (argc >= 3 && !quickjs_array_to_typed_call_frame(
          ctx,
          namespace_opaque->registry,
          argv[2],
          typed_args,
          namespace_opaque->registry->typed_method_packed_array_signature(class_id, method_id))) {
    if (JS_HasException(ctx)) {
      return JS_EXCEPTION;
    }
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed singleton arguments must be an array.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  GodotTSXTypedCallResult result = web_compact_call_method(
      *namespace_opaque->registry,
      class_id,
      method_id,
      0,
      typed_args,
      GodotTSXTypedMethodCallKind::SINGLETON);
#else
  GodotTSXTypedCallResult result = namespace_opaque->registry->call_singleton_typed_method_v2(
      class_id,
      method_id,
      typed_args);
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }
  if (typed_args.has_output_descriptors()) {
    JSValue empty_args = JS_UNDEFINED;
    JSValueConst original_args = argc >= 3 ? argv[2] : (empty_args = JS_NewArray(ctx));
    JSValue outcome = make_quickjs_call_outcome(ctx, namespace_opaque->registry, result, typed_args, original_args);
    JS_FreeValue(ctx, empty_args);
    return outcome;
  }
  return typed_return_to_quickjs_value(ctx, namespace_opaque->registry, result.value);
}

JSValue quickjs_call_static_typed_method(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot static namespace is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot static call requires class and method ids.");
  }

  uint32_t class_id = 0;
  uint32_t method_id = 0;
  if (JS_ToUint32(ctx, &class_id, argv[0]) != 0 || JS_ToUint32(ctx, &method_id, argv[1]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot static class and method ids must be numeric.");
  }

  GodotTSXTypedCallFrame typed_args;
  if (argc >= 3 && !quickjs_array_to_typed_call_frame(
          ctx,
          namespace_opaque->registry,
          argv[2],
          typed_args,
          namespace_opaque->registry->typed_method_packed_array_signature(class_id, method_id))) {
    if (JS_HasException(ctx)) {
      return JS_EXCEPTION;
    }
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed static arguments must be an array.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  GodotTSXTypedCallResult result = web_compact_call_method(
      *namespace_opaque->registry,
      class_id,
      method_id,
      0,
      typed_args,
      GodotTSXTypedMethodCallKind::STATIC);
#else
  GodotTSXTypedCallResult result = namespace_opaque->registry->call_static_typed_method_v2(
      class_id,
      method_id,
      typed_args);
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }
  if (typed_args.has_output_descriptors()) {
    JSValue empty_args = JS_UNDEFINED;
    JSValueConst original_args = argc >= 3 ? argv[2] : (empty_args = JS_NewArray(ctx));
    JSValue outcome = make_quickjs_call_outcome(ctx, namespace_opaque->registry, result, typed_args, original_args);
    JS_FreeValue(ctx, empty_args);
    return outcome;
  }
  return typed_return_to_quickjs_value(ctx, namespace_opaque->registry, result.value);
}

JSValue quickjs_call_utility_function(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot utility namespace is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot utility call requires a function id.");
  }
  uint32_t function_id = 0;
  if (JS_ToUint32(ctx, &function_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot utility function id must be numeric.");
  }
  GodotTSXTypedCallFrame typed_args;
  if (argc >= 2 && !quickjs_array_to_typed_call_frame(
          ctx,
          namespace_opaque->registry,
          argv[1],
          typed_args,
          namespace_opaque->registry->utility_packed_array_signature(function_id))) {
    if (JS_HasException(ctx)) return JS_EXCEPTION;
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed utility arguments must be an array.");
  }
  GodotTSXTypedCallResult result = namespace_opaque->registry->call_utility_function(
      function_id,
      typed_args.data(),
      typed_args.size());
  if (result.error != GodotTSXTypedError::OK) return throw_typed_call_error(ctx, result);
  return typed_return_to_quickjs_value(ctx, namespace_opaque->registry, result.value);
}

JSValue quickjs_call_builtin_typed_method(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin namespace is missing.");
  }
  if (argc < 3) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin call requires builtin class id, method id and base value.");
  }

  uint32_t builtin_class_id = 0;
  uint32_t method_id = 0;
  if (JS_ToUint32(ctx, &builtin_class_id, argv[0]) != 0 || JS_ToUint32(ctx, &method_id, argv[1]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin class and method ids must be numeric.");
  }

  const GodotTSXGeneratedBuiltinMethodBinding *binding = find_generated_godot_builtin_method_binding(
      builtin_class_id,
      method_id);
  if (binding == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Generated builtin method signature is missing.");
  }

  GodotTSXTypedCallFrame typed_args;
  if (argc >= 4 && !quickjs_array_to_typed_call_frame(
          ctx,
          namespace_opaque->registry,
          argv[3],
          typed_args,
          binding->packed_array_signature)) {
    if (JS_HasException(ctx)) {
      return JS_EXCEPTION;
    }
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed builtin arguments must be an array.");
  }

  const GodotTSXTypedValue base = quickjs_value_to_typed_value(ctx, argv[2]);
  if (JS_HasException(ctx)) {
    return JS_EXCEPTION;
  }
  GodotTSXTypedCallResult result = namespace_opaque->registry->call_builtin_method_v2(
      builtin_class_id,
      method_id,
      base,
      typed_args);
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }
  return typed_return_to_quickjs_value(ctx, namespace_opaque->registry, result.value);
}

JSValue quickjs_call_static_builtin_typed_method(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot static builtin namespace is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot static builtin call requires builtin class id and method id.");
  }

  uint32_t builtin_class_id = 0;
  uint32_t method_id = 0;
  if (JS_ToUint32(ctx, &builtin_class_id, argv[0]) != 0 || JS_ToUint32(ctx, &method_id, argv[1]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot static builtin class and method ids must be numeric.");
  }

  const GodotTSXGeneratedBuiltinMethodBinding *binding = find_generated_godot_builtin_method_binding(
      builtin_class_id,
      method_id);
  if (binding == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Generated static builtin method signature is missing.");
  }

  GodotTSXTypedCallFrame typed_args;
  if (argc >= 3 && !quickjs_array_to_typed_call_frame(
          ctx,
          namespace_opaque->registry,
          argv[2],
          typed_args,
          binding->packed_array_signature)) {
    if (JS_HasException(ctx)) {
      return JS_EXCEPTION;
    }
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed static builtin arguments must be an array.");
  }

  GodotTSXTypedCallResult result = namespace_opaque->registry->call_static_builtin_method_v2(
      builtin_class_id,
      method_id,
      typed_args);
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }
  return typed_return_to_quickjs_value(ctx, namespace_opaque->registry, result.value);
}

JSValue quickjs_create_callable_from_function(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callable namespace is missing.");
  }
  if (argc < 1 || !JS_IsFunction(ctx, argv[0])) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "createCallableFromFunction requires a JS function.");
  }
  Callable callable(memnew(QuickJsFunctionCallable(ctx, namespace_opaque->registry, argv[0])));
  return make_quickjs_typed_callable_object(ctx, callable);
}

JSValue quickjs_get_parent_class_id(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  if (argc < 1) return JS_NewUint32(ctx, 0);
  uint32_t class_id = 0;
  if (JS_ToUint32(ctx, &class_id, argv[0]) != 0) return JS_NewUint32(ctx, 0);
  return JS_NewUint32(ctx, generated_godot_typed_parent_class_id(class_id));
}

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
// Pure JS_GetOwnProperty read (never invokes getters or Proxy traps) of a class constructor
// and its .prototype from the non-writable/non-configurable SDK exports singleton on globalThis.
bool quickjs_read_frozen_typed_api_ctor_and_proto(
    JSContext *ctx,
    const char *ctor_name,
    JSValue *out_ctor,
    JSValue *out_proto) {
  if (ctx == nullptr || ctor_name == nullptr || out_ctor == nullptr || out_proto == nullptr) {
    return false;
  }
  *out_ctor = JS_UNDEFINED;
  *out_proto = JS_UNDEFINED;
  JSValue global = JS_GetGlobalObject(ctx);
  if (!JS_IsObject(global) || JS_IsProxy(global)) {
    JS_FreeValue(ctx, global);
    clear_quickjs_pending_exception(ctx);
    return false;
  }
  JSAtom atom_exports = JS_NewAtom(ctx, "__godottsxHotUpdateTypedApiExportsV1");
  JSAtom atom_ctor = JS_NewAtom(ctx, ctor_name);
  JSAtom atom_proto = JS_NewAtom(ctx, "prototype");
  bool ok = false;
  JSPropertyDescriptor exp_desc{};
  const int has_exp = (atom_exports != JS_ATOM_NULL)
      ? JS_GetOwnProperty(ctx, &exp_desc, global, atom_exports)
      : 0;
  if (has_exp > 0) {
    const bool frozen_exp =
        (exp_desc.flags & (JS_PROP_GETSET | JS_PROP_WRITABLE | JS_PROP_CONFIGURABLE | JS_PROP_ENUMERABLE)) == 0 &&
        JS_IsObject(exp_desc.value) &&
        !JS_IsProxy(exp_desc.value);
    if (frozen_exp && atom_ctor != JS_ATOM_NULL && atom_proto != JS_ATOM_NULL) {
      JSPropertyDescriptor ctor_desc{};
      const int has_ctor = JS_GetOwnProperty(ctx, &ctor_desc, exp_desc.value, atom_ctor);
      if (has_ctor > 0) {
        if ((ctor_desc.flags & JS_PROP_GETSET) == 0 &&
            JS_IsFunction(ctx, ctor_desc.value) &&
            !JS_IsProxy(ctor_desc.value)) {
          JSPropertyDescriptor proto_desc{};
          const int has_proto = JS_GetOwnProperty(ctx, &proto_desc, ctor_desc.value, atom_proto);
          if (has_proto > 0) {
            if ((proto_desc.flags & JS_PROP_GETSET) == 0 &&
                JS_IsObject(proto_desc.value) &&
                !JS_IsProxy(proto_desc.value)) {
              *out_ctor = ctor_desc.value;
              ctor_desc.value = JS_UNDEFINED;
              *out_proto = proto_desc.value;
              proto_desc.value = JS_UNDEFINED;
              ok = true;
            }
            JS_FreeValue(ctx, proto_desc.value);
            JS_FreeValue(ctx, proto_desc.getter);
            JS_FreeValue(ctx, proto_desc.setter);
          }
        }
        JS_FreeValue(ctx, ctor_desc.value);
        JS_FreeValue(ctx, ctor_desc.getter);
        JS_FreeValue(ctx, ctor_desc.setter);
      }
    }
    JS_FreeValue(ctx, exp_desc.value);
    JS_FreeValue(ctx, exp_desc.getter);
    JS_FreeValue(ctx, exp_desc.setter);
  }
  if (atom_proto != JS_ATOM_NULL) JS_FreeAtom(ctx, atom_proto);
  if (atom_ctor != JS_ATOM_NULL) JS_FreeAtom(ctx, atom_ctor);
  if (atom_exports != JS_ATOM_NULL) JS_FreeAtom(ctx, atom_exports);
  JS_FreeValue(ctx, global);
  clear_quickjs_pending_exception(ctx);
  return ok;
}

bool quickjs_own_ctor_matches(JSContext *ctx, JSValueConst proto, JSAtom atom_ctor, JSValueConst expected_ctor) {
  if (!JS_IsObject(proto) || JS_IsProxy(proto) || !JS_IsFunction(ctx, expected_ctor) || atom_ctor == JS_ATOM_NULL) {
    return false;
  }
  JSPropertyDescriptor cdesc{};
  const int has_c = JS_GetOwnProperty(ctx, &cdesc, proto, atom_ctor);
  if (has_c <= 0) {
    clear_quickjs_pending_exception(ctx);
    return false;
  }
  const bool matched = (cdesc.flags & JS_PROP_GETSET) == 0 &&
      JS_IsObject(cdesc.value) &&
      JS_VALUE_GET_PTR(cdesc.value) == JS_VALUE_GET_PTR(expected_ctor);
  JS_FreeValue(ctx, cdesc.value);
  JS_FreeValue(ctx, cdesc.getter);
  JS_FreeValue(ctx, cdesc.setter);
  return matched;
}
#endif

JSValue quickjs_register_math_prototypes(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache == nullptr) return JS_UNDEFINED;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  // Capture Vector2/Vector3/Color constructors strictly once on the initial SDK bootstrap call;
  // any subsequent script or reload call never adopts new objects as originals and forces conservative fallback.
  if (!cache->numeric_math_protos_captured) {
    cache->numeric_math_protos_captured = true;
    JSValue v2_c = JS_UNDEFINED, v2_p = JS_UNDEFINED;
    JSValue v3_c = JS_UNDEFINED, v3_p = JS_UNDEFINED;
    JSValue co_c = JS_UNDEFINED, co_p = JS_UNDEFINED;
    const bool valid_init =
        argc >= 3 &&
        JS_IsObject(argv[0]) && !JS_IsProxy(argv[0]) &&
        JS_IsObject(argv[1]) && !JS_IsProxy(argv[1]) &&
        JS_IsObject(argv[2]) && !JS_IsProxy(argv[2]) &&
        quickjs_read_frozen_typed_api_ctor_and_proto(ctx, "Vector2", &v2_c, &v2_p) &&
        quickjs_read_frozen_typed_api_ctor_and_proto(ctx, "Vector3", &v3_c, &v3_p) &&
        quickjs_read_frozen_typed_api_ctor_and_proto(ctx, "Color", &co_c, &co_p) &&
        JS_VALUE_GET_PTR(argv[0]) == JS_VALUE_GET_PTR(v2_p) &&
        JS_VALUE_GET_PTR(argv[1]) == JS_VALUE_GET_PTR(v3_p) &&
        JS_VALUE_GET_PTR(argv[2]) == JS_VALUE_GET_PTR(co_p) &&
        quickjs_own_ctor_matches(ctx, argv[0], cache->atom_constructor, v2_c) &&
        quickjs_own_ctor_matches(ctx, argv[1], cache->atom_constructor, v3_c) &&
        quickjs_own_ctor_matches(ctx, argv[2], cache->atom_constructor, co_c);
    if (valid_init) {
      JS_FreeValue(ctx, cache->orig_vec2_proto);
      JS_FreeValue(ctx, cache->orig_vec3_proto);
      JS_FreeValue(ctx, cache->orig_color_proto);
      JS_FreeValue(ctx, cache->vec2_ctor);
      JS_FreeValue(ctx, cache->vec3_ctor);
      JS_FreeValue(ctx, cache->color_ctor);
      cache->orig_vec2_proto = v2_p; v2_p = JS_UNDEFINED;
      cache->orig_vec3_proto = v3_p; v3_p = JS_UNDEFINED;
      cache->orig_color_proto = co_p; co_p = JS_UNDEFINED;
      cache->vec2_ctor = v2_c; v2_c = JS_UNDEFINED;
      cache->vec3_ctor = v3_c; v3_c = JS_UNDEFINED;
      cache->color_ctor = co_c; co_c = JS_UNDEFINED;
    } else {
      cache->numeric_emit_tainted = true;
    }
    JS_FreeValue(ctx, v2_c); JS_FreeValue(ctx, v2_p);
    JS_FreeValue(ctx, v3_c); JS_FreeValue(ctx, v3_p);
    JS_FreeValue(ctx, co_c); JS_FreeValue(ctx, co_p);
  } else {
    cache->numeric_emit_tainted = true;
  }
#endif
  if (argc >= 1 && JS_IsObject(argv[0])) {
    JS_FreeValue(ctx, cache->vec2_proto);
    cache->vec2_proto = JS_DupValue(ctx, argv[0]);
    JS_FreeValue(ctx, cache->tmpl_vec2);
    cache->tmpl_vec2 = JS_NewObjectProto(ctx, cache->vec2_proto);
    if (!JS_IsException(cache->tmpl_vec2)) {
      JS_SetProperty(ctx, cache->tmpl_vec2, cache->atom_godot_type, JS_DupValue(ctx, cache->str_vector2));
      JS_SetProperty(ctx, cache->tmpl_vec2, cache->atom_x, JS_NewFloat64(ctx, 0.0));
      JS_SetProperty(ctx, cache->tmpl_vec2, cache->atom_y, JS_NewFloat64(ctx, 0.0));
    } else {
      clear_quickjs_pending_exception(ctx);
      cache->tmpl_vec2 = JS_UNDEFINED;
    }
  }
  if (argc >= 2 && JS_IsObject(argv[1])) {
    JS_FreeValue(ctx, cache->vec3_proto);
    cache->vec3_proto = JS_DupValue(ctx, argv[1]);
    JS_FreeValue(ctx, cache->tmpl_vec3);
    cache->tmpl_vec3 = JS_NewObjectProto(ctx, cache->vec3_proto);
    if (!JS_IsException(cache->tmpl_vec3)) {
      JS_SetProperty(ctx, cache->tmpl_vec3, cache->atom_godot_type, JS_DupValue(ctx, cache->str_vector3));
      JS_SetProperty(ctx, cache->tmpl_vec3, cache->atom_x, JS_NewFloat64(ctx, 0.0));
      JS_SetProperty(ctx, cache->tmpl_vec3, cache->atom_y, JS_NewFloat64(ctx, 0.0));
      JS_SetProperty(ctx, cache->tmpl_vec3, cache->atom_z, JS_NewFloat64(ctx, 0.0));
    } else {
      clear_quickjs_pending_exception(ctx);
      cache->tmpl_vec3 = JS_UNDEFINED;
    }
  }
  if (argc >= 3 && JS_IsObject(argv[2])) {
    JS_FreeValue(ctx, cache->color_proto);
    cache->color_proto = JS_DupValue(ctx, argv[2]);
    JS_FreeValue(ctx, cache->tmpl_color);
    cache->tmpl_color = JS_NewObjectProto(ctx, cache->color_proto);
    if (!JS_IsException(cache->tmpl_color)) {
      JS_SetProperty(ctx, cache->tmpl_color, cache->atom_godot_type, JS_DupValue(ctx, cache->str_color));
      JS_SetProperty(ctx, cache->tmpl_color, cache->atom_r, JS_NewFloat64(ctx, 0.0));
      JS_SetProperty(ctx, cache->tmpl_color, cache->atom_g, JS_NewFloat64(ctx, 0.0));
      JS_SetProperty(ctx, cache->tmpl_color, cache->atom_b, JS_NewFloat64(ctx, 0.0));
      JS_SetProperty(ctx, cache->tmpl_color, cache->atom_a, JS_NewFloat64(ctx, 1.0));
    } else {
      clear_quickjs_pending_exception(ctx);
      cache->tmpl_color = JS_UNDEFINED;
    }
  }
  if (argc >= 4 && JS_IsFunction(ctx, argv[3])) {
    JS_FreeValue(ctx, cache->wrap_native_fn);
    cache->wrap_native_fn = JS_DupValue(ctx, argv[3]);
  }
  return JS_UNDEFINED;
}

void quickjs_typed_callable_finalizer(JSRuntime *runtime, JSValueConst value) {
  (void)runtime;
  QuickJsTypedCallableOpaque *opaque =
      static_cast<QuickJsTypedCallableOpaque *>(JS_GetOpaque(value, g_quickjs_typed_callable_class_id));
  delete opaque;
}

JSValue quickjs_typed_callable_is_valid(JSContext *ctx, JSValueConst this_value, int, JSValueConst *) {
  QuickJsTypedCallableOpaque *opaque =
      static_cast<QuickJsTypedCallableOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_callable_class_id));
  return JS_NewBool(ctx, opaque != nullptr && opaque->callable.is_valid());
}

JSValue quickjs_typed_callable_call(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedCallableOpaque *opaque =
      static_cast<QuickJsTypedCallableOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_callable_class_id));
  if (opaque == nullptr || !opaque->callable.is_valid()) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Callable is invalid or disposed.");
  }
  Array args_array;
  args_array.resize(argc);
  for (int i = 0; i < argc; ++i) {
    Variant v;
    if (!quickjs_value_to_variant_slow_path(ctx, argv[i], v)) {
      return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Callable.call argument conversion failed.");
    }
    args_array[i] = v;
  }
  const Variant ret = opaque->callable.callv(args_array);
  return variant_to_quickjs_value(ctx, quickjs_registry_for_context(ctx), ret);
}

JSValue quickjs_typed_callable_callv(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedCallableOpaque *opaque =
      static_cast<QuickJsTypedCallableOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_callable_class_id));
  if (opaque == nullptr || !opaque->callable.is_valid()) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Callable is invalid or disposed.");
  }
  Array args_array;
  if (argc >= 1 && !JS_IsUndefined(argv[0]) && !JS_IsNull(argv[0])) {
    Variant v;
    if (!quickjs_value_to_variant_slow_path(ctx, argv[0], v) || v.get_type() != Variant::ARRAY) {
      return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Callable.callv requires an Array argument.");
    }
    args_array = v;
  }
  const Variant ret = opaque->callable.callv(args_array);
  return variant_to_quickjs_value(ctx, quickjs_registry_for_context(ctx), ret);
}

void quickjs_typed_godot_object_finalizer(JSRuntime *runtime, JSValueConst value) {
  (void)runtime;
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(value, g_quickjs_typed_godot_object_class_id));
  if (opaque != nullptr && opaque->owns_handle && opaque->registry != nullptr && opaque->object_handle != 0) {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    uint64_t target_obj_id = 0;
    if (g_quickjs_colocated_object_disposed_hook != nullptr) {
      Object *target_obj = opaque->registry->resolve_object_ptr(opaque->object_handle, opaque->class_id);
      if (target_obj != nullptr) {
        target_obj_id = static_cast<uint64_t>(target_obj->get_instance_id());
      }
    }
#endif
    opaque->registry->release_object(opaque->object_handle);
    opaque->object_handle = 0;
    opaque->owns_handle = false;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
    notify_colocated_target_if_host_destroyed(target_obj_id);
#endif
  }
  delete opaque;
}

void quickjs_typed_rid_finalizer(JSRuntime *runtime, JSValueConst value) {
  (void)runtime;
  QuickJsTypedRidOpaque *opaque =
      static_cast<QuickJsTypedRidOpaque *>(JS_GetOpaque(value, g_quickjs_typed_rid_class_id));
  delete opaque;
}

void quickjs_variant_cell_finalizer(JSRuntime *runtime, JSValueConst value) {
  (void)runtime;
  QuickJsVariantCellOpaque *opaque = quickjs_variant_cell_opaque(value);
  if (opaque != nullptr && !opaque->disposed && opaque->release_queue != nullptr && opaque->handle.is_valid()) {
    opaque->release_queue->enqueue(opaque->handle);
  }
  if (opaque != nullptr) {
    std::lock_guard<std::mutex> lock(g_quickjs_variant_cell_mutex);
    g_quickjs_variant_cells.erase(
        std::remove(g_quickjs_variant_cells.begin(), g_quickjs_variant_cells.end(), opaque),
        g_quickjs_variant_cells.end());
  }
  delete opaque;
}

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
JSValue quickjs_fast_error_to_exception(JSContext *ctx, int32_t status) {
  if (status == JSB_TYPED_ABI_OBJECT_DISPOSED) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is disposed.");
  }
  if (status == JSB_TYPED_ABI_TYPE_MISMATCH) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed Godot argument or receiver type mismatch.");
  }
  return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot member is not bound.");
}

JSValue quickjs_fast_abi_return_to_js(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    int32_t fast_rc,
    const double *out_f64,
    const uint8_t *str_buf,
    const Variant &slow_var,
    uint8_t slow_tag,
    uint32_t slow_cid,
    bool slow_obj_ret_var) {
  if (fast_rc < 0) {
    return quickjs_fast_error_to_exception(ctx, fast_rc);
  }
  switch (fast_rc) {
    case 0:
      return JS_UNDEFINED;
    case 1:
      return JS_NewBool(ctx, out_f64[0] != 0.0);
    case 2:
      return make_quickjs_int64_value(ctx, static_cast<int64_t>(out_f64[0]));
    case 3:
      return JS_NewFloat64(ctx, out_f64[0]);
    case 4:
      return make_quickjs_vector2_object(ctx, real_t(out_f64[0]), real_t(out_f64[1]));
    case 5:
      return make_quickjs_vector3_object(ctx, real_t(out_f64[0]), real_t(out_f64[1]), real_t(out_f64[2]));
    case 6: {
      const uint64_t h = uint64_t(static_cast<uint32_t>(out_f64[0])) |
          (uint64_t(static_cast<uint32_t>(out_f64[1])) << 32u);
      const uint32_t cid = static_cast<uint32_t>(out_f64[2]);
      return h == 0 ? JS_NULL : make_quickjs_typed_godot_object(ctx, registry, cid, h, true);
    }
    case 8:
      return make_quickjs_vector4_object(ctx, real_t(out_f64[0]), real_t(out_f64[1]), real_t(out_f64[2]), real_t(out_f64[3]));
    case 9:
      return make_quickjs_quaternion_object(ctx, real_t(out_f64[0]), real_t(out_f64[1]), real_t(out_f64[2]), real_t(out_f64[3]));
    case 10:
      return make_quickjs_color_object(ctx, real_t(out_f64[0]), real_t(out_f64[1]), real_t(out_f64[2]), real_t(out_f64[3]));
    case 11: {
      const size_t len = static_cast<size_t>(out_f64[0]);
      return JS_NewStringLen(ctx, reinterpret_cast<const char *>(str_buf), len);
    }
    case kWebFastRetNullObject:
      return JS_NULL;
    case kWebFastRetSlowVariant: {
      GodotTSXTypedCallResult encoded = web_compact_encode_slow_return(
          slow_var, slow_tag, slow_cid, slow_obj_ret_var);
      return typed_return_to_quickjs_value(ctx, registry, encoded.value);
    }
    default:
      return JS_UNDEFINED;
  }
}

enum class QuickJsReadF64Status : uint8_t {
  NOT_NUMBER = 0,
  OK = 1,
  EXCEPTION = 2,
};

QuickJsReadF64Status quickjs_read_atom_f64_checked(
    JSContext *ctx,
    JSValueConst obj,
    JSAtom atom,
    double &out_val) {
  JSValue prop = JS_GetProperty(ctx, obj, atom);
  if (JS_IsException(prop)) {
    return QuickJsReadF64Status::EXCEPTION;
  }
  if (!JS_IsNumber(prop)) {
    JS_FreeValue(ctx, prop);
    return QuickJsReadF64Status::NOT_NUMBER;
  }
  const int rc = JS_ToFloat64(ctx, &out_val, prop);
  JS_FreeValue(ctx, prop);
  if (rc != 0) {
    return QuickJsReadF64Status::EXCEPTION;
  }
  return QuickJsReadF64Status::OK;
}

JSValue quickjs_typed_obj_get_class_id(JSContext *ctx, JSValueConst this_val) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_val, g_quickjs_typed_godot_object_class_id));
  return opaque != nullptr ? JS_NewUint32(ctx, opaque->class_id) : JS_UNDEFINED;
}

JSValue quickjs_typed_obj_get_handle(JSContext *ctx, JSValueConst this_val) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_val, g_quickjs_typed_godot_object_class_id));
  return opaque != nullptr ? JS_NewInt64(ctx, int64_t(opaque->object_handle)) : JS_UNDEFINED;
}

JSValue quickjs_typed_obj_get_godot_type(JSContext *ctx, JSValueConst) {
  return JS_NewStringLen(ctx, "TypedObjectRef", 14);
}

JSValue quickjs_typed_obj_get_native_object(JSContext *ctx, JSValueConst this_val) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_val, g_quickjs_typed_godot_object_class_id));
  return opaque != nullptr ? JS_DupValue(ctx, this_val) : JS_UNDEFINED;
}

JSValue quickjs_typed_obj_set_native_object(JSContext *ctx, JSValueConst this_val, JSValueConst val) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_val, g_quickjs_typed_godot_object_class_id));
  if (opaque != nullptr) {
    return JS_UNDEFINED;
  }
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache != nullptr && cache->atom_native_object != JS_ATOM_NULL) {
    JS_DefinePropertyValue(ctx, this_val, cache->atom_native_object, JS_DupValue(ctx, val), JS_PROP_C_W_E);
  } else {
    JS_DefinePropertyValueStr(ctx, this_val, "nativeObject", JS_DupValue(ctx, val), JS_PROP_C_W_E);
  }
  return JS_UNDEFINED;
}

constexpr const char *kQuickJsTypedObjMetaPropNames[6] = {
    "typedClassId",
    "classId",
    "typedObjectHandle",
    "objectHandle",
    "handle",
    "__godotType",
};

JSValue quickjs_typed_obj_set_meta_prop_magic(JSContext *ctx, JSValueConst this_val, JSValueConst val, int magic) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_val, g_quickjs_typed_godot_object_class_id));
  if (opaque != nullptr) {
    return JS_UNDEFINED;
  }
  if (magic >= 0 && magic < 6) {
    JS_DefinePropertyValueStr(
        ctx,
        this_val,
        kQuickJsTypedObjMetaPropNames[magic],
        JS_DupValue(ctx, val),
        JS_PROP_C_W_E);
  }
  return JS_UNDEFINED;
}

inline bool quickjs_is_same_js_object(JSValueConst a, JSValueConst b) {
  return JS_IsObject(a) && JS_IsObject(b) && JS_VALUE_GET_PTR(a) == JS_VALUE_GET_PTR(b);
}

enum class QuickJsTriState : uint8_t {
  NO_MATCH = 0,
  MATCH = 1,
  EXCEPTION = 2,
};

inline bool quickjs_is_plain_js_object(const QuickJsMathProtoCache *cache, JSValueConst val) {
  if (!JS_IsObject(val) || JS_IsProxy(val)) {
    return false;
  }
  if (cache != nullptr && JS_IsObject(cache->tmpl_vec3)) {
    return JS_GetClassID(val) == JS_GetClassID(cache->tmpl_vec3);
  }
  return !JS_IsArray(val) &&
      JS_GetOpaque(val, g_quickjs_typed_godot_object_class_id) == nullptr &&
      JS_GetOpaque(val, g_quickjs_typed_rid_class_id) == nullptr;
}

QuickJsTriState quickjs_try_read_own_f64(
    JSContext *ctx,
    JSValueConst obj,
    JSAtom atom,
    double &out_val) {
  JSPropertyDescriptor desc{};
  const int rc = JS_GetOwnProperty(ctx, &desc, obj, atom);
  if (rc < 0) {
    return QuickJsTriState::EXCEPTION;
  }
  if (rc == 0) {
    return QuickJsTriState::NO_MATCH;
  }
  QuickJsTriState st = QuickJsTriState::NO_MATCH;
  if ((desc.flags & JS_PROP_GETSET) == 0 && JS_IsNumber(desc.value)) {
    st = (JS_ToFloat64(ctx, &out_val, desc.value) == 0)
        ? QuickJsTriState::MATCH
        : QuickJsTriState::EXCEPTION;
  }
  JS_FreeValue(ctx, desc.value);
  JS_FreeValue(ctx, desc.getter);
  JS_FreeValue(ctx, desc.setter);
  return st;
}

QuickJsTriState quickjs_own_godot_type_equals(
    JSContext *ctx,
    JSValueConst obj,
    JSAtom atom_godot_type,
    JSValueConst cached_str,
    const char *expected_cstr,
    size_t expected_len) {
  JSPropertyDescriptor desc{};
  const int rc = JS_GetOwnProperty(ctx, &desc, obj, atom_godot_type);
  if (rc < 0) {
    return QuickJsTriState::EXCEPTION;
  }
  if (rc == 0) {
    return QuickJsTriState::NO_MATCH;
  }
  QuickJsTriState st = QuickJsTriState::NO_MATCH;
  if ((desc.flags & JS_PROP_GETSET) == 0 && JS_IsString(desc.value)) {
    if (JS_IsString(cached_str) && JS_VALUE_GET_PTR(desc.value) == JS_VALUE_GET_PTR(cached_str)) {
      st = QuickJsTriState::MATCH;
    } else {
      size_t len = 0;
      const char *s = JS_ToCStringLen(ctx, &len, desc.value);
      if (s == nullptr) {
        st = QuickJsTriState::EXCEPTION;
      } else {
        if (len == expected_len && std::memcmp(s, expected_cstr, expected_len) == 0) {
          st = QuickJsTriState::MATCH;
        }
        JS_FreeCString(ctx, s);
      }
    }
  }
  JS_FreeValue(ctx, desc.value);
  JS_FreeValue(ctx, desc.getter);
  JS_FreeValue(ctx, desc.setter);
  return st;
}

QuickJsTriState quickjs_proto_chain_clean_for_math(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst proto,
    const JSAtom *forbidden_atoms,
    size_t forbidden_count) {
  JSValue cur = JS_DupValue(ctx, proto);
  for (int depth = 0; depth < 8 && JS_IsObject(cur); ++depth) {
    if (JS_IsProxy(cur) ||
        (cache != nullptr && quickjs_is_same_js_object(cur, cache->typed_godot_object_proto))) {
      JS_FreeValue(ctx, cur);
      return QuickJsTriState::NO_MATCH;
    }
    for (size_t i = 0; i < forbidden_count; ++i) {
      const int rc = JS_GetOwnProperty(ctx, nullptr, cur, forbidden_atoms[i]);
      if (rc < 0) {
        JS_FreeValue(ctx, cur);
        return QuickJsTriState::EXCEPTION;
      }
      if (rc > 0) {
        JS_FreeValue(ctx, cur);
        return QuickJsTriState::NO_MATCH;
      }
    }
    JSValue next = JS_GetPrototype(ctx, cur);
    JS_FreeValue(ctx, cur);
    if (JS_IsException(next)) {
      return QuickJsTriState::EXCEPTION;
    }
    cur = next;
  }
  const bool ended_null = JS_IsNull(cur);
  JS_FreeValue(ctx, cur);
  return ended_null ? QuickJsTriState::MATCH : QuickJsTriState::NO_MATCH;
}

QuickJsTriState quickjs_try_read_exact_vec3(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst val,
    double &x,
    double &y,
    double &z) {
  if (cache == nullptr || !quickjs_is_plain_js_object(cache, val) || !JS_IsObject(cache->vec3_proto)) {
    return QuickJsTriState::NO_MATCH;
  }
  JSValue proto = JS_GetPrototype(ctx, val);
  if (JS_IsException(proto)) {
    return QuickJsTriState::EXCEPTION;
  }
  const bool same_proto = quickjs_is_same_js_object(proto, cache->vec3_proto);
  JS_FreeValue(ctx, proto);
  if (!same_proto) {
    return QuickJsTriState::NO_MATCH;
  }
  const QuickJsTriState gt = quickjs_own_godot_type_equals(
      ctx, val, cache->atom_godot_type, cache->str_vector3, "Vector3", 7);
  if (gt != QuickJsTriState::MATCH) {
    return gt;
  }
  const int has_w = JS_GetOwnProperty(ctx, nullptr, val, cache->atom_w);
  if (has_w < 0) return QuickJsTriState::EXCEPTION;
  if (has_w > 0) return QuickJsTriState::NO_MATCH;
  const QuickJsTriState chain = quickjs_proto_chain_clean_for_math(
      ctx, cache, cache->vec3_proto, &cache->atom_w, 1);
  if (chain != QuickJsTriState::MATCH) {
    return chain;
  }
  const QuickJsTriState sx = quickjs_try_read_own_f64(ctx, val, cache->atom_x, x);
  if (sx != QuickJsTriState::MATCH) return sx;
  const QuickJsTriState sy = quickjs_try_read_own_f64(ctx, val, cache->atom_y, y);
  if (sy != QuickJsTriState::MATCH) return sy;
  const QuickJsTriState sz = quickjs_try_read_own_f64(ctx, val, cache->atom_z, z);
  if (sz != QuickJsTriState::MATCH) return sz;
  return QuickJsTriState::MATCH;
}

QuickJsTriState quickjs_try_read_exact_vec2(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst val,
    double &x,
    double &y) {
  if (cache == nullptr || !quickjs_is_plain_js_object(cache, val) || !JS_IsObject(cache->vec2_proto)) {
    return QuickJsTriState::NO_MATCH;
  }
  JSValue proto = JS_GetPrototype(ctx, val);
  if (JS_IsException(proto)) {
    return QuickJsTriState::EXCEPTION;
  }
  const bool same_proto = quickjs_is_same_js_object(proto, cache->vec2_proto);
  JS_FreeValue(ctx, proto);
  if (!same_proto) {
    return QuickJsTriState::NO_MATCH;
  }
  const QuickJsTriState gt = quickjs_own_godot_type_equals(
      ctx, val, cache->atom_godot_type, cache->str_vector2, "Vector2", 7);
  if (gt != QuickJsTriState::MATCH) {
    return gt;
  }
  const JSAtom forbidden[5] = {
      cache->atom_z, cache->atom_r, cache->atom_g, cache->atom_b, cache->atom_a,
  };
  for (JSAtom atom : forbidden) {
    const int has = JS_GetOwnProperty(ctx, nullptr, val, atom);
    if (has < 0) return QuickJsTriState::EXCEPTION;
    if (has > 0) return QuickJsTriState::NO_MATCH;
  }
  const QuickJsTriState chain = quickjs_proto_chain_clean_for_math(
      ctx, cache, cache->vec2_proto, forbidden, 5);
  if (chain != QuickJsTriState::MATCH) {
    return chain;
  }
  const QuickJsTriState sx = quickjs_try_read_own_f64(ctx, val, cache->atom_x, x);
  if (sx != QuickJsTriState::MATCH) return sx;
  const QuickJsTriState sy = quickjs_try_read_own_f64(ctx, val, cache->atom_y, y);
  if (sy != QuickJsTriState::MATCH) return sy;
  return QuickJsTriState::MATCH;
}

QuickJsTriState quickjs_try_read_exact_color(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst val,
    double &r,
    double &g,
    double &b,
    double &a) {
  if (cache == nullptr || !quickjs_is_plain_js_object(cache, val) || !JS_IsObject(cache->color_proto)) {
    return QuickJsTriState::NO_MATCH;
  }
  JSValue proto = JS_GetPrototype(ctx, val);
  if (JS_IsException(proto)) {
    return QuickJsTriState::EXCEPTION;
  }
  const bool same_proto = quickjs_is_same_js_object(proto, cache->color_proto);
  JS_FreeValue(ctx, proto);
  if (!same_proto) {
    return QuickJsTriState::NO_MATCH;
  }
  const QuickJsTriState gt = quickjs_own_godot_type_equals(
      ctx, val, cache->atom_godot_type, cache->str_color, "Color", 5);
  if (gt != QuickJsTriState::MATCH) {
    return gt;
  }
  const JSAtom forbidden[3] = { cache->atom_x, cache->atom_y, cache->atom_z };
  for (JSAtom atom : forbidden) {
    const int has = JS_GetOwnProperty(ctx, nullptr, val, atom);
    if (has < 0) return QuickJsTriState::EXCEPTION;
    if (has > 0) return QuickJsTriState::NO_MATCH;
  }
  const QuickJsTriState chain = quickjs_proto_chain_clean_for_math(
      ctx, cache, cache->color_proto, forbidden, 3);
  if (chain != QuickJsTriState::MATCH) {
    return chain;
  }
  const QuickJsTriState sr = quickjs_try_read_own_f64(ctx, val, cache->atom_r, r);
  if (sr != QuickJsTriState::MATCH) return sr;
  const QuickJsTriState sg = quickjs_try_read_own_f64(ctx, val, cache->atom_g, g);
  if (sg != QuickJsTriState::MATCH) return sg;
  const QuickJsTriState sb = quickjs_try_read_own_f64(ctx, val, cache->atom_b, b);
  if (sb != QuickJsTriState::MATCH) return sb;
  const QuickJsTriState sa = quickjs_try_read_own_f64(ctx, val, cache->atom_a, a);
  if (sa != QuickJsTriState::MATCH) return sa;
  return QuickJsTriState::MATCH;
}

// Returns MATCH only when val is a direct native typed Godot object whose
// prototype chain up to TypedGodotObject.prototype and GodotTSXTypedGodotObject.prototype
// is unmodified (no own/inherited toNativeTypedObject or nativeObject override, no Proxy),
// proving normalizeTypedArgument(val) is side-effect-free and returns val itself.
QuickJsTriState quickjs_is_unmodified_direct_typed_object(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst val) {
  if (cache == nullptr ||
      !JS_IsObject(val) ||
      JS_IsProxy(val) ||
      !JS_IsObject(cache->typed_godot_object_proto) ||
      !JS_IsFunction(ctx, cache->orig_to_native_typed_object_fn) ||
      !JS_IsFunction(ctx, cache->installed_native_object_getter) ||
      cache->atom_to_native_typed_object == JS_ATOM_NULL ||
      cache->atom_native_object == JS_ATOM_NULL ||
      JS_GetOpaque(val, g_quickjs_typed_godot_object_class_id) == nullptr) {
    return QuickJsTriState::NO_MATCH;
  }
  const int own_conv = JS_GetOwnProperty(ctx, nullptr, val, cache->atom_to_native_typed_object);
  if (own_conv < 0) return QuickJsTriState::EXCEPTION;
  if (own_conv > 0) return QuickJsTriState::NO_MATCH;
  const int own_native = JS_GetOwnProperty(ctx, nullptr, val, cache->atom_native_object);
  if (own_native < 0) return QuickJsTriState::EXCEPTION;
  if (own_native > 0) return QuickJsTriState::NO_MATCH;

  JSValue cur = JS_GetPrototype(ctx, val);
  if (JS_IsException(cur)) {
    return QuickJsTriState::EXCEPTION;
  }
  for (int depth = 0; depth < 16 && JS_IsObject(cur); ++depth) {
    if (JS_IsProxy(cur)) {
      JS_FreeValue(ctx, cur);
      return QuickJsTriState::NO_MATCH;
    }
    if (quickjs_is_same_js_object(cur, cache->typed_godot_object_proto)) {
      const int proto_native = JS_GetOwnProperty(ctx, nullptr, cur, cache->atom_native_object);
      if (proto_native < 0) {
        JS_FreeValue(ctx, cur);
        return QuickJsTriState::EXCEPTION;
      }
      if (proto_native > 0) {
        JS_FreeValue(ctx, cur);
        return QuickJsTriState::NO_MATCH;
      }
      JSPropertyDescriptor conv_desc{};
      const int has_conv = JS_GetOwnProperty(ctx, &conv_desc, cur, cache->atom_to_native_typed_object);
      if (has_conv < 0) {
        JS_FreeValue(ctx, cur);
        return QuickJsTriState::EXCEPTION;
      }
      const bool conv_unmodified = has_conv > 0 &&
          (conv_desc.flags & JS_PROP_GETSET) == 0 &&
          quickjs_is_same_js_object(conv_desc.value, cache->orig_to_native_typed_object_fn);
      if (has_conv > 0) {
        JS_FreeValue(ctx, conv_desc.value);
        JS_FreeValue(ctx, conv_desc.getter);
        JS_FreeValue(ctx, conv_desc.setter);
      }
      if (!conv_unmodified) {
        JS_FreeValue(ctx, cur);
        return QuickJsTriState::NO_MATCH;
      }
      JSValue native_proto = JS_GetPrototype(ctx, cur);
      JS_FreeValue(ctx, cur);
      if (JS_IsException(native_proto)) {
        return QuickJsTriState::EXCEPTION;
      }
      if (!JS_IsObject(native_proto) || JS_IsProxy(native_proto)) {
        JS_FreeValue(ctx, native_proto);
        return QuickJsTriState::NO_MATCH;
      }
      JSPropertyDescriptor native_desc{};
      const int has_native = JS_GetOwnProperty(ctx, &native_desc, native_proto, cache->atom_native_object);
      JS_FreeValue(ctx, native_proto);
      if (has_native < 0) {
        return QuickJsTriState::EXCEPTION;
      }
      const bool getter_unmodified = has_native > 0 &&
          (native_desc.flags & JS_PROP_GETSET) != 0 &&
          quickjs_is_same_js_object(native_desc.getter, cache->installed_native_object_getter);
      if (has_native > 0) {
        JS_FreeValue(ctx, native_desc.value);
        JS_FreeValue(ctx, native_desc.getter);
        JS_FreeValue(ctx, native_desc.setter);
      }
      return getter_unmodified ? QuickJsTriState::MATCH : QuickJsTriState::NO_MATCH;
    }

    const int cur_conv = JS_GetOwnProperty(ctx, nullptr, cur, cache->atom_to_native_typed_object);
    if (cur_conv < 0) {
      JS_FreeValue(ctx, cur);
      return QuickJsTriState::EXCEPTION;
    }
    if (cur_conv > 0) {
      JS_FreeValue(ctx, cur);
      return QuickJsTriState::NO_MATCH;
    }
    const int cur_native = JS_GetOwnProperty(ctx, nullptr, cur, cache->atom_native_object);
    if (cur_native < 0) {
      JS_FreeValue(ctx, cur);
      return QuickJsTriState::EXCEPTION;
    }
    if (cur_native > 0) {
      JS_FreeValue(ctx, cur);
      return QuickJsTriState::NO_MATCH;
    }
    JSValue next = JS_GetPrototype(ctx, cur);
    JS_FreeValue(ctx, cur);
    if (JS_IsException(next)) {
      return QuickJsTriState::EXCEPTION;
    }
    cur = next;
  }
  JS_FreeValue(ctx, cur);
  return QuickJsTriState::NO_MATCH;
}

#if defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
QuickJsTriState quickjs_has_no_own_prop(JSContext *ctx, JSValueConst obj, JSAtom atom) {
  const int has = JS_GetOwnProperty(ctx, nullptr, obj, atom);
  if (has < 0) return QuickJsTriState::EXCEPTION;
  return has == 0 ? QuickJsTriState::MATCH : QuickJsTriState::NO_MATCH;
}

QuickJsTriState quickjs_own_data_eq(
    JSContext *ctx,
    JSValueConst obj,
    JSAtom atom,
    JSValueConst expected) {
  JSPropertyDescriptor desc{};
  const int has = JS_GetOwnProperty(ctx, &desc, obj, atom);
  if (has < 0) return QuickJsTriState::EXCEPTION;
  if (has == 0) return QuickJsTriState::NO_MATCH;
  const bool ok = (desc.flags & JS_PROP_GETSET) == 0 &&
      quickjs_is_same_js_object(desc.value, expected);
  JS_FreeValue(ctx, desc.value);
  JS_FreeValue(ctx, desc.getter);
  JS_FreeValue(ctx, desc.setter);
  return ok ? QuickJsTriState::MATCH : QuickJsTriState::NO_MATCH;
}

QuickJsTriState quickjs_own_getter_eq(
    JSContext *ctx,
    JSValueConst obj,
    JSAtom atom,
    JSValueConst expected) {
  JSPropertyDescriptor desc{};
  const int has = JS_GetOwnProperty(ctx, &desc, obj, atom);
  if (has < 0) return QuickJsTriState::EXCEPTION;
  if (has == 0) return QuickJsTriState::NO_MATCH;
  const bool ok = (desc.flags & JS_PROP_GETSET) != 0 &&
      quickjs_is_same_js_object(desc.getter, expected);
  JS_FreeValue(ctx, desc.value);
  JS_FreeValue(ctx, desc.getter);
  JS_FreeValue(ctx, desc.setter);
  return ok ? QuickJsTriState::MATCH : QuickJsTriState::NO_MATCH;
}

JSValue quickjs_capture_own_data_fn(JSContext *ctx, JSValueConst obj, JSAtom atom) {
  if (!JS_IsObject(obj) || atom == JS_ATOM_NULL) return JS_UNDEFINED;
  JSPropertyDescriptor desc{};
  const int has = JS_GetOwnProperty(ctx, &desc, obj, atom);
  if (has < 0) {
    clear_quickjs_pending_exception(ctx);
    return JS_UNDEFINED;
  }
  if (has == 0) return JS_UNDEFINED;
  JSValue out = ((desc.flags & JS_PROP_GETSET) == 0 && JS_IsFunction(ctx, desc.value))
      ? desc.value
      : JS_UNDEFINED;
  if (JS_IsUndefined(out)) {
    JS_FreeValue(ctx, desc.value);
  }
  JS_FreeValue(ctx, desc.getter);
  JS_FreeValue(ctx, desc.setter);
  return out;
}

void capture_quickjs_numeric_emit_intrinsics(JSContext *ctx, QuickJsMathProtoCache *cache) {
  if (ctx == nullptr || cache == nullptr) return;
  JSValue global = JS_GetGlobalObject(ctx);
  if (!JS_IsObject(global)) {
    JS_FreeValue(ctx, global);
    clear_quickjs_pending_exception(ctx);
    return;
  }

  JSValue sym_ctor = JS_GetPropertyStr(ctx, global, "Symbol");
  if (JS_IsObject(sym_ctor)) {
    auto intern_sym = [&](const char *name, JSAtom &target) {
      if (target != JS_ATOM_NULL) return;
      JSValue sym = JS_GetPropertyStr(ctx, sym_ctor, name);
      if (JS_IsSymbol(sym)) {
        target = JS_ValueToAtom(ctx, sym);
      }
      JS_FreeValue(ctx, sym);
      clear_quickjs_pending_exception(ctx);
    };
    intern_sym("iterator", cache->atom_symbol_iterator);
    intern_sym("species", cache->atom_symbol_species);
    intern_sym("hasInstance", cache->atom_symbol_has_instance);
  }
  JS_FreeValue(ctx, sym_ctor);
  clear_quickjs_pending_exception(ctx);

  JSValue arr_ctor = JS_GetPropertyStr(ctx, global, "Array");
  if (JS_IsFunction(ctx, arr_ctor)) {
    JS_FreeValue(ctx, cache->array_ctor);
    cache->array_ctor = JS_DupValue(ctx, arr_ctor);
    if (cache->atom_symbol_species != JS_ATOM_NULL) {
      JSPropertyDescriptor sp_desc{};
      const int has_sp = JS_GetOwnProperty(ctx, &sp_desc, arr_ctor, cache->atom_symbol_species);
      if (has_sp > 0) {
        JS_FreeValue(ctx, cache->orig_array_species_getter);
        if ((sp_desc.flags & JS_PROP_GETSET) != 0 && JS_IsFunction(ctx, sp_desc.getter)) {
          cache->orig_array_species_getter = sp_desc.getter;
        } else {
          cache->orig_array_species_getter = JS_UNDEFINED;
          JS_FreeValue(ctx, sp_desc.getter);
        }
        JS_FreeValue(ctx, sp_desc.value);
        JS_FreeValue(ctx, sp_desc.setter);
      } else {
        clear_quickjs_pending_exception(ctx);
      }
    }
    JSValue arr_proto = JS_GetPropertyStr(ctx, arr_ctor, "prototype");
    if (JS_IsObject(arr_proto)) {
      JS_FreeValue(ctx, cache->array_proto);
      cache->array_proto = JS_DupValue(ctx, arr_proto);
      JS_FreeValue(ctx, cache->orig_array_map_fn);
      cache->orig_array_map_fn = quickjs_capture_own_data_fn(ctx, arr_proto, cache->atom_map);
      JS_FreeValue(ctx, cache->orig_array_iterator_fn);
      cache->orig_array_iterator_fn =
          quickjs_capture_own_data_fn(ctx, arr_proto, cache->atom_symbol_iterator);
      if (JS_IsFunction(ctx, cache->orig_array_iterator_fn) && cache->atom_next != JS_ATOM_NULL) {
        JSValue tmp_arr = JS_NewArray(ctx);
        if (JS_IsObject(tmp_arr)) {
          JSValue tmp_iter = JS_Call(ctx, cache->orig_array_iterator_fn, tmp_arr, 0, nullptr);
          if (JS_IsObject(tmp_iter)) {
            JSValue iter_proto = JS_GetPrototype(ctx, tmp_iter);
            if (JS_IsObject(iter_proto) && !JS_IsProxy(iter_proto)) {
              JS_FreeValue(ctx, cache->array_iterator_proto);
              cache->array_iterator_proto = JS_DupValue(ctx, iter_proto);
              JS_FreeValue(ctx, cache->orig_array_iterator_next_fn);
              cache->orig_array_iterator_next_fn =
                  quickjs_capture_own_data_fn(ctx, iter_proto, cache->atom_next);
            }
            JS_FreeValue(ctx, iter_proto);
          }
          JS_FreeValue(ctx, tmp_iter);
        }
        JS_FreeValue(ctx, tmp_arr);
        clear_quickjs_pending_exception(ctx);
      }
    }
    JS_FreeValue(ctx, arr_proto);
  }
  JS_FreeValue(ctx, arr_ctor);
  clear_quickjs_pending_exception(ctx);

  JSValue fn_ctor = JS_GetPropertyStr(ctx, global, "Function");
  if (JS_IsFunction(ctx, fn_ctor)) {
    JSValue fproto = JS_GetPropertyStr(ctx, fn_ctor, "prototype");
    if (JS_IsObject(fproto)) {
      JS_FreeValue(ctx, cache->fn_proto);
      cache->fn_proto = JS_DupValue(ctx, fproto);
      JS_FreeValue(ctx, cache->orig_fn_has_instance_fn);
      cache->orig_fn_has_instance_fn =
          quickjs_capture_own_data_fn(ctx, fproto, cache->atom_symbol_has_instance);
    }
    JS_FreeValue(ctx, fproto);
  }
  JS_FreeValue(ctx, fn_ctor);
  JS_FreeValue(ctx, global);
  clear_quickjs_pending_exception(ctx);
}

QuickJsTriState quickjs_ctor_has_default_instanceof(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst ctor) {
  if (!JS_IsFunction(ctx, ctor) || JS_IsProxy(ctor)) {
    return QuickJsTriState::NO_MATCH;
  }
  const QuickJsTriState own_hi =
      quickjs_has_no_own_prop(ctx, ctor, cache->atom_symbol_has_instance);
  if (own_hi != QuickJsTriState::MATCH) {
    return own_hi;
  }
  JSValue proto = JS_GetPrototype(ctx, ctor);
  if (JS_IsException(proto)) {
    return QuickJsTriState::EXCEPTION;
  }
  const bool same_fn_proto = quickjs_is_same_js_object(proto, cache->fn_proto);
  JS_FreeValue(ctx, proto);
  return same_fn_proto ? QuickJsTriState::MATCH : QuickJsTriState::NO_MATCH;
}

// Returns MATCH only when bypassing Object.prototype.emitSignal -> TypedGodotObject
// -> normalizeTypedArgument -> __godottsxCallById for (primitiveString, primitiveNumber)
// on a direct native receiver is 100% side-effect-free and semantically identical to the
// original SDK JS path. Never invokes any JS getter or Proxy trap.
QuickJsTriState quickjs_can_use_numeric_emit_fast_path(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst this_val) {
  if (cache == nullptr ||
      !cache->direct_native_proto_enabled ||
      cache->numeric_emit_tainted ||
      !cache->numeric_direct_proto_captured ||
      !cache->numeric_math_protos_captured ||
      !JS_IsObject(this_val) ||
      JS_IsProxy(this_val) ||
      !JS_IsObject(cache->native_object_proto) ||
      JS_IsProxy(cache->native_object_proto) ||
      !JS_IsObject(cache->orig_typed_godot_object_proto) ||
      JS_IsProxy(cache->orig_typed_godot_object_proto) ||
      !quickjs_is_same_js_object(cache->typed_godot_object_proto, cache->orig_typed_godot_object_proto) ||
      !JS_IsFunction(ctx, cache->orig_fallback_emit_signal_fn) ||
      !quickjs_is_same_js_object(cache->fallback_emit_signal_fn, cache->orig_fallback_emit_signal_fn) ||
      !quickjs_is_same_js_object(cache->vec2_proto, cache->orig_vec2_proto) ||
      !quickjs_is_same_js_object(cache->vec3_proto, cache->orig_vec3_proto) ||
      !quickjs_is_same_js_object(cache->color_proto, cache->orig_color_proto) ||
      !JS_IsFunction(ctx, cache->orig_get_direct_native_object_fn) ||
      !JS_IsFunction(ctx, cache->orig_call_direct_typed_method_fn) ||
      !JS_IsFunction(ctx, cache->orig_call_typed_method_fn) ||
      !JS_IsFunction(ctx, cache->installed_native_object_getter) ||
      !JS_IsFunction(ctx, cache->installed_call_by_id_fn) ||
      !JS_IsObject(cache->array_proto) ||
      !JS_IsFunction(ctx, cache->orig_array_map_fn) ||
      !JS_IsFunction(ctx, cache->orig_array_iterator_fn) ||
      !JS_IsObject(cache->array_iterator_proto) ||
      JS_IsProxy(cache->array_iterator_proto) ||
      !JS_IsFunction(ctx, cache->orig_array_iterator_next_fn) ||
      !JS_IsFunction(ctx, cache->array_ctor) ||
      !JS_IsFunction(ctx, cache->orig_array_species_getter) ||
      !JS_IsObject(cache->fn_proto) ||
      !JS_IsFunction(ctx, cache->orig_fn_has_instance_fn) ||
      !JS_IsFunction(ctx, cache->typed_godot_object_ctor) ||
      !JS_IsFunction(ctx, cache->vec2_ctor) ||
      !JS_IsFunction(ctx, cache->vec3_ctor) ||
      !JS_IsFunction(ctx, cache->color_ctor) ||
      cache->atom_get_direct_native_object == JS_ATOM_NULL ||
      cache->atom_call_direct_typed_method == JS_ATOM_NULL ||
      cache->atom_call_typed_method == JS_ATOM_NULL ||
      cache->atom_native_object == JS_ATOM_NULL ||
      cache->atom_call_by_id == JS_ATOM_NULL ||
      cache->atom_map == JS_ATOM_NULL ||
      cache->atom_constructor == JS_ATOM_NULL ||
      cache->atom_next == JS_ATOM_NULL ||
      cache->atom_symbol_iterator == JS_ATOM_NULL ||
      cache->atom_symbol_species == JS_ATOM_NULL ||
      cache->atom_symbol_has_instance == JS_ATOM_NULL) {
    return QuickJsTriState::NO_MATCH;
  }

  // 1. Verify Array, %ArrayIteratorPrototype%.next & instanceof intrinsics used by emitSignal / callDirectTypedMethod / normalizeTypedArgument.
  QuickJsTriState st = quickjs_own_data_eq(ctx, cache->array_proto, cache->atom_map, cache->orig_array_map_fn);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_own_data_eq(ctx, cache->array_proto, cache->atom_symbol_iterator, cache->orig_array_iterator_fn);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_own_data_eq(ctx, cache->array_iterator_proto, cache->atom_next, cache->orig_array_iterator_next_fn);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_own_data_eq(ctx, cache->array_proto, cache->atom_constructor, cache->array_ctor);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_own_getter_eq(ctx, cache->array_ctor, cache->atom_symbol_species, cache->orig_array_species_getter);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_own_data_eq(ctx, cache->fn_proto, cache->atom_symbol_has_instance, cache->orig_fn_has_instance_fn);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_ctor_has_default_instanceof(ctx, cache, cache->typed_godot_object_ctor);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_ctor_has_default_instanceof(ctx, cache, cache->vec2_ctor);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_ctor_has_default_instanceof(ctx, cache, cache->vec3_ctor);
  if (st != QuickJsTriState::MATCH) return st;
  st = quickjs_ctor_has_default_instanceof(ctx, cache, cache->color_ctor);
  if (st != QuickJsTriState::MATCH) return st;

  // 2. Verify receiver has no own shadowing/getter overrides for any SDK dispatch entry.
  const JSAtom receiver_forbidden[5] = {
      cache->atom_get_direct_native_object,
      cache->atom_call_direct_typed_method,
      cache->atom_call_typed_method,
      cache->atom_native_object,
      cache->atom_call_by_id,
  };
  for (JSAtom atom : receiver_forbidden) {
    st = quickjs_has_no_own_prop(ctx, this_val, atom);
    if (st != QuickJsTriState::MATCH) return st;
  }

  // 3. Walk receiver prototype chain up to TypedGodotObject.prototype and GodotTSXTypedGodotObject.prototype.
  JSValue cur = JS_GetPrototype(ctx, this_val);
  if (JS_IsException(cur)) {
    return QuickJsTriState::EXCEPTION;
  }
  for (int depth = 0; depth < 16 && JS_IsObject(cur); ++depth) {
    if (JS_IsProxy(cur)) {
      JS_FreeValue(ctx, cur);
      return QuickJsTriState::NO_MATCH;
    }
    if (quickjs_is_same_js_object(cur, cache->orig_typed_godot_object_proto)) {
      st = quickjs_has_no_own_prop(ctx, cur, cache->atom_native_object);
      if (st != QuickJsTriState::MATCH) {
        JS_FreeValue(ctx, cur);
        return st;
      }
      st = quickjs_has_no_own_prop(ctx, cur, cache->atom_call_by_id);
      if (st != QuickJsTriState::MATCH) {
        JS_FreeValue(ctx, cur);
        return st;
      }
      st = quickjs_own_data_eq(ctx, cur, cache->atom_get_direct_native_object, cache->orig_get_direct_native_object_fn);
      if (st != QuickJsTriState::MATCH) {
        JS_FreeValue(ctx, cur);
        return st;
      }
      st = quickjs_own_data_eq(ctx, cur, cache->atom_call_direct_typed_method, cache->orig_call_direct_typed_method_fn);
      if (st != QuickJsTriState::MATCH) {
        JS_FreeValue(ctx, cur);
        return st;
      }
      st = quickjs_own_data_eq(ctx, cur, cache->atom_call_typed_method, cache->orig_call_typed_method_fn);
      if (st != QuickJsTriState::MATCH) {
        JS_FreeValue(ctx, cur);
        return st;
      }
      JSValue native_proto = JS_GetPrototype(ctx, cur);
      JS_FreeValue(ctx, cur);
      if (JS_IsException(native_proto)) {
        return QuickJsTriState::EXCEPTION;
      }
      if (!JS_IsObject(native_proto) ||
          JS_IsProxy(native_proto) ||
          !quickjs_is_same_js_object(native_proto, cache->native_object_proto)) {
        JS_FreeValue(ctx, native_proto);
        return QuickJsTriState::NO_MATCH;
      }
      st = quickjs_own_getter_eq(ctx, native_proto, cache->atom_native_object, cache->installed_native_object_getter);
      if (st != QuickJsTriState::MATCH) {
        JS_FreeValue(ctx, native_proto);
        return st;
      }
      st = quickjs_own_data_eq(ctx, native_proto, cache->atom_call_by_id, cache->installed_call_by_id_fn);
      JS_FreeValue(ctx, native_proto);
      return st;
    }

    for (JSAtom atom : receiver_forbidden) {
      st = quickjs_has_no_own_prop(ctx, cur, atom);
      if (st != QuickJsTriState::MATCH) {
        JS_FreeValue(ctx, cur);
        return st;
      }
    }
    JSValue next = JS_GetPrototype(ctx, cur);
    JS_FreeValue(ctx, cur);
    if (JS_IsException(next)) {
      return QuickJsTriState::EXCEPTION;
    }
    cur = next;
  }
  JS_FreeValue(ctx, cur);
  return QuickJsTriState::NO_MATCH;
}
#endif

QuickJsTriState quickjs_is_native_variant_wrapper(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst value) {
  if (!JS_IsObject(value) || cache == nullptr || cache->atom_native_variant_marker == JS_ATOM_NULL) {
    return QuickJsTriState::NO_MATCH;
  }
  JSValue proto = JS_GetPrototype(ctx, value);
  if (JS_IsException(proto)) {
    return QuickJsTriState::EXCEPTION;
  }
  if (!JS_IsObject(proto)) {
    JS_FreeValue(ctx, proto);
    return QuickJsTriState::NO_MATCH;
  }
  JSPropertyDescriptor desc{};
  const int has_own = JS_GetOwnProperty(ctx, &desc, proto, cache->atom_native_variant_marker);
  JS_FreeValue(ctx, proto);
  if (has_own < 0) {
    return QuickJsTriState::EXCEPTION;
  }
  if (has_own == 0) {
    return QuickJsTriState::NO_MATCH;
  }
  const bool is_marker = (desc.flags & JS_PROP_GETSET) == 0 &&
      (desc.flags & (JS_PROP_WRITABLE | JS_PROP_CONFIGURABLE | JS_PROP_ENUMERABLE)) == 0 &&
      JS_IsBool(desc.value) &&
      JS_ToBool(ctx, desc.value) == 1;
  JS_FreeValue(ctx, desc.value);
  JS_FreeValue(ctx, desc.getter);
  JS_FreeValue(ctx, desc.setter);
  return is_marker ? QuickJsTriState::MATCH : QuickJsTriState::NO_MATCH;
}

// Exact C++ fallback equivalent of js-core/godot-typed-api.ts normalizeTypedArgument().
// Distinguishes EXCEPTION from NO_MATCH on every prototype/descriptor query and never
// skips toNativeTypedObject() on direct native typed Godot objects.
JSValue quickjs_normalize_typed_arg(
    JSContext *ctx,
    const QuickJsMathProtoCache *cache,
    JSValueConst value) {
  if (!JS_IsObject(value)) {
    return JS_DupValue(ctx, value);
  }

  // 1. value instanceof TypedGodotObject -> value.toNativeTypedObject()
  // Also record Vector2/Vector3/Color membership in the same prototype walk if not TypedGodotObject.
  bool is_typed_godot_object = false;
  bool is_math_builtin = false;
  if (cache != nullptr) {
    JSValue cur = JS_GetPrototype(ctx, value);
    if (JS_IsException(cur)) {
      return JS_EXCEPTION;
    }
    for (int depth = 0; depth < 64 && JS_IsObject(cur); ++depth) {
      if (quickjs_is_same_js_object(cur, cache->typed_godot_object_proto)) {
        is_typed_godot_object = true;
        break;
      }
      if (quickjs_is_same_js_object(cur, cache->vec2_proto) ||
          quickjs_is_same_js_object(cur, cache->vec3_proto) ||
          quickjs_is_same_js_object(cur, cache->color_proto)) {
        is_math_builtin = true;
      }
      JSValue next = JS_GetPrototype(ctx, cur);
      JS_FreeValue(ctx, cur);
      if (JS_IsException(next)) {
        return JS_EXCEPTION;
      }
      cur = next;
    }
    JS_FreeValue(ctx, cur);
  }

  if (is_typed_godot_object) {
    JSValue fn = (cache != nullptr && cache->atom_to_native_typed_object != JS_ATOM_NULL)
        ? JS_GetProperty(ctx, value, cache->atom_to_native_typed_object)
        : JS_GetPropertyStr(ctx, value, "toNativeTypedObject");
    if (JS_IsException(fn)) {
      return JS_EXCEPTION;
    }
    if (JS_IsFunction(ctx, fn)) {
      JSValue out = JS_Call(ctx, fn, value, 0, nullptr);
      JS_FreeValue(ctx, fn);
      return out;
    }
    JS_FreeValue(ctx, fn);
    return JS_ThrowTypeError(ctx, "value.toNativeTypedObject is not a function");
  }

  // 2. isNativeVariantWrapper(value) -> value
  const QuickJsTriState nv = quickjs_is_native_variant_wrapper(ctx, cache, value);
  if (nv == QuickJsTriState::EXCEPTION) {
    return JS_EXCEPTION;
  }
  if (nv == QuickJsTriState::MATCH) {
    return JS_DupValue(ctx, value);
  }

  // 3. value instanceof Vector2 || Vector3 || Color -> value
  if (is_math_builtin) {
    return JS_DupValue(ctx, value);
  }

  // 4. typeof value === "function" -> value
  if (JS_IsFunction(ctx, value)) {
    return JS_DupValue(ctx, value);
  }

  // 5. hasGodotVariantEncoder(value) -> value.toGodotVariant() (called at most once)
  JSValue enc = (cache != nullptr && cache->atom_to_godot_variant != JS_ATOM_NULL)
      ? JS_GetProperty(ctx, value, cache->atom_to_godot_variant)
      : JS_GetPropertyStr(ctx, value, "toGodotVariant");
  if (JS_IsException(enc)) {
    return JS_EXCEPTION;
  }
  if (JS_IsFunction(ctx, enc)) {
    JSValue out = JS_Call(ctx, enc, value, 0, nullptr);
    JS_FreeValue(ctx, enc);
    return out;
  }
  JS_FreeValue(ctx, enc);
  return JS_DupValue(ctx, value);
}

enum class QuickJsFastPropKind : uint8_t {
  VEC3 = 0,
  VEC2 = 1,
  BOOL = 2,
  FLOAT = 3,
  STRING = 4,
  COLOR = 5,
};

struct QuickJsFastPropSlotSpec {
  uint32_t class_id;
  uint32_t property_id;
  const char *js_name;
  QuickJsFastPropKind kind;
};

constexpr QuickJsFastPropSlotSpec kQuickJsFastPropSlots[kQuickJsFastPropSlotCount] = {
    { JSB_CLASS_NODE3D,     JSB_PROPERTY_NODE3D_POSITION,     "position", QuickJsFastPropKind::VEC3   },
    { JSB_CLASS_NODE3D,     JSB_PROPERTY_NODE3D_ROTATION,     "rotation", QuickJsFastPropKind::VEC3   },
    { JSB_CLASS_NODE3D,     JSB_PROPERTY_NODE3D_SCALE,        "scale",    QuickJsFastPropKind::VEC3   },
    { JSB_CLASS_NODE3D,     JSB_PROPERTY_NODE3D_VISIBLE,      "visible",  QuickJsFastPropKind::BOOL   },
    { JSB_CLASS_NODE,       JSB_PROPERTY_NODE_NAME,           "name",     QuickJsFastPropKind::STRING },
    { JSB_CLASS_NODE2D,     JSB_PROPERTY_NODE2D_POSITION,     "position", QuickJsFastPropKind::VEC2   },
    { JSB_CLASS_NODE2D,     JSB_PROPERTY_NODE2D_ROTATION,     "rotation", QuickJsFastPropKind::FLOAT  },
    { JSB_CLASS_NODE2D,     JSB_PROPERTY_NODE2D_SCALE,        "scale",    QuickJsFastPropKind::VEC2   },
    { JSB_CLASS_CANVASITEM, JSB_PROPERTY_CANVASITEM_VISIBLE,  "visible",  QuickJsFastPropKind::BOOL   },
    { JSB_CLASS_CANVASITEM, JSB_PROPERTY_CANVASITEM_MODULATE, "modulate", QuickJsFastPropKind::COLOR  },
    { JSB_CLASS_CONTROL,    JSB_PROPERTY_CONTROL_POSITION,    "position", QuickJsFastPropKind::VEC2   },
    { JSB_CLASS_CONTROL,    JSB_PROPERTY_CONTROL_SIZE,        "size",     QuickJsFastPropKind::VEC2   },
};

JSValue quickjs_typed_method_call(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv);
JSValue quickjs_typed_property_get(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv);
JSValue quickjs_typed_property_set(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv);

JSValue quickjs_fast_prop_get_magic(JSContext *ctx, JSValueConst this_val, int magic) {
  JB_P3_DIAG_INC(qjs_fast_prop_get);
  if (magic < 0 || magic >= kQuickJsFastPropSlotCount) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Invalid fast property slot.");
  }
  const QuickJsFastPropSlotSpec &spec = kQuickJsFastPropSlots[magic];
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_val, g_quickjs_typed_godot_object_class_id));
  QuickJsPinnedTypedObject recv_pin;
  JSValueConst target_this = this_val;
  if (opaque == nullptr) {
    const QuickJsUnwrapStatus st = quickjs_pin_typed_godot_object(ctx, this_val, recv_pin);
    if (st == QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
    if (st == QuickJsUnwrapStatus::DISPOSED) {
      return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is disposed.");
    }
    if (st == QuickJsUnwrapStatus::OK) {
      opaque = recv_pin.opaque;
      target_this = recv_pin.kept_value;
    } else {
      QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
      if (cache != nullptr && JS_IsFunction(ctx, cache->fallback_prop_getters[magic])) {
        return JS_Call(ctx, cache->fallback_prop_getters[magic], this_val, 0, nullptr);
      }
      return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot receiver is invalid.");
    }
  }
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }

  double out_f64[4] = {};
  uint8_t str_buf[256];
  Variant slow_var;
  uint8_t slow_tag = 0;
  uint32_t slow_cid = 0;
  const int32_t fast_rc = web_compact_fast_get_prop(
      *opaque->registry,
      opaque->class_id,
      spec.property_id,
      opaque->object_handle,
      out_f64,
      str_buf,
      sizeof(str_buf),
      &slow_var,
      &slow_tag,
      &slow_cid);
  if (fast_rc != kWebFastRetNeedSlowPath) {
    return quickjs_fast_abi_return_to_js(
        ctx, opaque->registry, fast_rc, out_f64, str_buf,
        slow_var, slow_tag, slow_cid, false);
  }
  JSValue pid_arg = JS_NewUint32(ctx, spec.property_id);
  return quickjs_typed_property_get(ctx, target_this, 1, &pid_arg);
}

JSValue quickjs_fast_prop_set_magic(JSContext *ctx, JSValueConst this_val, JSValueConst val, int magic) {
  JB_P3_DIAG_INC(qjs_fast_prop_set);
  if (magic < 0 || magic >= kQuickJsFastPropSlotCount) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Invalid fast property slot.");
  }
  const QuickJsFastPropSlotSpec &spec = kQuickJsFastPropSlots[magic];
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_val, g_quickjs_typed_godot_object_class_id));
  QuickJsPinnedTypedObject recv_pin;
  JSValueConst target_this = this_val;
  if (opaque == nullptr) {
    const QuickJsUnwrapStatus st = quickjs_pin_typed_godot_object(ctx, this_val, recv_pin);
    if (st == QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
    if (st == QuickJsUnwrapStatus::DISPOSED) {
      return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is disposed.");
    }
    if (st == QuickJsUnwrapStatus::OK) {
      opaque = recv_pin.opaque;
      target_this = recv_pin.kept_value;
    } else {
      QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
      if (cache != nullptr && JS_IsFunction(ctx, cache->fallback_prop_setters[magic])) {
        JSValue arg = val;
        return JS_Call(ctx, cache->fallback_prop_setters[magic], this_val, 1, &arg);
      }
      return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot receiver is invalid.");
    }
  }
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }

  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  int32_t fast_rc = kWebFastRetNeedSlowPath;
  switch (spec.kind) {
    case QuickJsFastPropKind::VEC3: {
      // Narrow fast path: plain non-Proxy Vector3 with exact own numeric data properties
      // and no extra w / Proxy / getter; all other inputs hand off with 0 observable ops.
      double x = 0.0, y = 0.0, z = 0.0;
      const QuickJsTriState st = quickjs_try_read_exact_vec3(ctx, cache, val, x, y, z);
      if (st == QuickJsTriState::EXCEPTION) return JS_EXCEPTION;
      if (st == QuickJsTriState::MATCH) {
        fast_rc = web_compact_fast_set_vec3(
            *opaque->registry, opaque->class_id, spec.property_id, opaque->object_handle, x, y, z);
      }
      break;
    }
    case QuickJsFastPropKind::VEC2: {
      // Narrow fast path: plain non-Proxy Vector2 with exact own numeric x/y data properties
      // and no z/r/g/b/a on instance or prototype chain; mutated vectors hand off cleanly.
      double x = 0.0, y = 0.0;
      const QuickJsTriState st = quickjs_try_read_exact_vec2(ctx, cache, val, x, y);
      if (st == QuickJsTriState::EXCEPTION) return JS_EXCEPTION;
      if (st == QuickJsTriState::MATCH) {
        fast_rc = web_compact_fast_set_vec2(
            *opaque->registry, opaque->class_id, spec.property_id, opaque->object_handle, x, y);
      }
      break;
    }
    case QuickJsFastPropKind::BOOL: {
      if (JS_IsBool(val)) {
        fast_rc = web_compact_fast_set_bool(
            *opaque->registry, opaque->class_id, spec.property_id, opaque->object_handle,
            JS_ToBool(ctx, val) != 0);
      }
      break;
    }
    case QuickJsFastPropKind::FLOAT: {
      if (JS_IsNumber(val)) {
        double dv = 0.0;
        if (JS_ToFloat64(ctx, &dv, val) != 0) return JS_EXCEPTION;
        const bool is_whole = std::isfinite(dv) && std::trunc(dv) == dv;
        if (!is_whole || std::abs(dv) <= double(GODOTTSX_MAX_SAFE_INTEGER)) {
          fast_rc = web_compact_fast_set_number(
              *opaque->registry, opaque->class_id, spec.property_id, opaque->object_handle, dv, is_whole);
        }
      }
      break;
    }
    case QuickJsFastPropKind::STRING: {
      if (JS_IsString(val)) {
        size_t slen = 0;
        const char *sc = JS_ToCStringLen(ctx, &slen, val);
        if (sc == nullptr) return JS_EXCEPTION;
        fast_rc = web_compact_fast_set_str(
            *opaque->registry, opaque->class_id, spec.property_id, opaque->object_handle,
            sc, static_cast<uint32_t>(slen));
        JS_FreeCString(ctx, sc);
      }
      break;
    }
    case QuickJsFastPropKind::COLOR: {
      double r = 0.0, g = 0.0, b = 0.0, a = 1.0;
      const QuickJsTriState st = quickjs_try_read_exact_color(ctx, cache, val, r, g, b, a);
      if (st == QuickJsTriState::EXCEPTION) return JS_EXCEPTION;
      if (st == QuickJsTriState::MATCH) {
        fast_rc = web_compact_fast_set_vec4(
            *opaque->registry, opaque->class_id, spec.property_id, opaque->object_handle,
            r, g, b, a, 2);
      }
      break;
    }
  }
  if (fast_rc != kWebFastRetNeedSlowPath) {
    if (fast_rc < 0) return quickjs_fast_error_to_exception(ctx, fast_rc);
    return JS_UNDEFINED;
  }
  // Prefer original SDK JS setter on pinned direct native receiver so every Proxy trap,
  // descriptor error, getter, encoder, and type check runs the exact original SDK path once.
  if (cache != nullptr && JS_IsFunction(ctx, cache->fallback_prop_setters[magic])) {
    JSValue arg = val;
    return JS_Call(ctx, cache->fallback_prop_setters[magic], target_this, 1, &arg);
  }
  JSValue norm_val = quickjs_normalize_typed_arg(ctx, cache, val);
  if (JS_IsException(norm_val)) {
    return JS_EXCEPTION;
  }
  if (opaque->object_handle == 0) {
    JS_FreeValue(ctx, norm_val);
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  JSValue args[2] = { JS_NewUint32(ctx, spec.property_id), norm_val };
  JSValue ret = quickjs_typed_property_set(ctx, target_this, 2, args);
  JS_FreeValue(ctx, norm_val);
  return ret;
}

JSValue quickjs_fast_emit_signal(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  JB_P3_DIAG_INC(qjs_fast_emit_signal);
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_val, g_quickjs_typed_godot_object_class_id));
  QuickJsPinnedTypedObject recv_pin;
  JSValueConst target_this = this_val;
#if defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  const bool is_direct_receiver = (opaque != nullptr && !JS_IsProxy(this_val));
#endif
  if (opaque == nullptr) {
    const QuickJsUnwrapStatus st = quickjs_pin_typed_godot_object(ctx, this_val, recv_pin);
    if (st == QuickJsUnwrapStatus::EXCEPTION) return JS_EXCEPTION;
    if (st == QuickJsUnwrapStatus::DISPOSED) {
      return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is disposed.");
    }
    if (st == QuickJsUnwrapStatus::OK) {
      opaque = recv_pin.opaque;
      target_this = recv_pin.kept_value;
    } else {
      QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
      if (cache != nullptr && JS_IsFunction(ctx, cache->fallback_emit_signal_fn)) {
        return JS_Call(ctx, cache->fallback_emit_signal_fn, this_val, argc, argv);
      }
      return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot receiver is invalid.");
    }
  }
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }

  double out_f64[4] = {};
  uint8_t str_buf[256];
  Variant slow_var;
  uint8_t slow_tag = 0;
  uint32_t slow_cid = 0;
  bool slow_obj_ret_var = false;
  int32_t fast_rc = kWebFastRetNeedSlowPath;

  // Fast paths only when arguments are provably invariant under normalizeTypedArgument():
  // (a) 0 payload args with primitive string signal name, or
  // (b) 1 payload arg with primitive string signal name + null or direct native typed Godot object.
  if (argc == 1 && JS_IsString(argv[0])) {
    size_t slen = 0;
    const char *sc = JS_ToCStringLen(ctx, &slen, argv[0]);
    if (sc == nullptr) return JS_EXCEPTION;
    fast_rc = web_compact_fast_call_1_str(
        *opaque->registry, opaque->class_id, JSB_METHOD_OBJECT_EMIT_SIGNAL, opaque->object_handle,
        sc, static_cast<uint32_t>(slen),
        out_f64, str_buf, sizeof(str_buf),
        &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
    JS_FreeCString(ctx, sc);
    if (fast_rc != kWebFastRetNeedSlowPath) {
      return quickjs_fast_abi_return_to_js(
          ctx, opaque->registry, fast_rc, out_f64, str_buf,
          slow_var, slow_tag, slow_cid, slow_obj_ret_var);
    }
  } else if (argc == 2 && JS_IsString(argv[0])) {
    if (JS_IsNull(argv[1])) {
      size_t slen = 0;
      const char *sc = JS_ToCStringLen(ctx, &slen, argv[0]);
      if (sc == nullptr) return JS_EXCEPTION;
      fast_rc = web_compact_fast_call_str_obj(
          *opaque->registry, opaque->class_id, JSB_METHOD_OBJECT_EMIT_SIGNAL, opaque->object_handle,
          sc, static_cast<uint32_t>(slen),
          0, 0,
          out_f64, str_buf, sizeof(str_buf),
          &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
      JS_FreeCString(ctx, sc);
      if (fast_rc != kWebFastRetNeedSlowPath) {
        return quickjs_fast_abi_return_to_js(
            ctx, opaque->registry, fast_rc, out_f64, str_buf,
            slow_var, slow_tag, slow_cid, slow_obj_ret_var);
      }
    } else if (JS_IsObject(argv[1])) {
      QuickJsTypedGodotObjectOpaque *direct_arg =
          static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(argv[1], g_quickjs_typed_godot_object_class_id));
      if (direct_arg != nullptr) {
        QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
        const QuickJsTriState direct_ok = quickjs_is_unmodified_direct_typed_object(ctx, cache, argv[1]);
        if (direct_ok == QuickJsTriState::EXCEPTION) {
          return JS_EXCEPTION;
        }
        if (direct_ok == QuickJsTriState::MATCH) {
          if (direct_arg->object_handle == 0) {
            return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot argument handle is disposed.");
          }
          size_t slen = 0;
          const char *sc = JS_ToCStringLen(ctx, &slen, argv[0]);
          if (sc == nullptr) return JS_EXCEPTION;
          JSValue pinned_arg = JS_DupValue(ctx, argv[1]);
          fast_rc = web_compact_fast_call_str_obj(
              *opaque->registry, opaque->class_id, JSB_METHOD_OBJECT_EMIT_SIGNAL, opaque->object_handle,
              sc, static_cast<uint32_t>(slen),
              direct_arg->class_id, direct_arg->object_handle,
              out_f64, str_buf, sizeof(str_buf),
              &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
          JS_FreeValue(ctx, pinned_arg);
          JS_FreeCString(ctx, sc);
          if (fast_rc != kWebFastRetNeedSlowPath) {
            return quickjs_fast_abi_return_to_js(
                ctx, opaque->registry, fast_rc, out_f64, str_buf,
                slow_var, slow_tag, slow_cid, slow_obj_ret_var);
          }
        }
      }
#if defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
    } else if (JS_IsNumber(argv[1]) && is_direct_receiver) {
      QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
      const QuickJsTriState numeric_ok =
          quickjs_can_use_numeric_emit_fast_path(ctx, cache, this_val);
      if (numeric_ok == QuickJsTriState::EXCEPTION) {
        return JS_EXCEPTION;
      }
      if (numeric_ok == QuickJsTriState::MATCH) {
        JSValue pinned_this = JS_DupValue(ctx, target_this);
        JSValue call_argv[3] = {
            JS_NewUint32(ctx, JSB_METHOD_OBJECT_EMIT_SIGNAL),
            argv[0],
            argv[1],
        };
        JSValue ret = quickjs_typed_method_call(ctx, pinned_this, 3, call_argv);
        JS_FreeValue(ctx, call_argv[0]);
        JS_FreeValue(ctx, pinned_this);
        return ret;
      }
#endif
    }
  }

  // General path: prefer original SDK emitSignal on pinned direct native receiver so
  // every Proxy trap, descriptor error, toNativeTypedObject override, and encoder runs
  // the exact original SDK path with zero double-evaluation.
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache != nullptr && JS_IsFunction(ctx, cache->fallback_emit_signal_fn)) {
    JB_P3_DIAG_INC(qjs_fast_emit_signal_fallback);
    return JS_Call(ctx, cache->fallback_emit_signal_fn, target_this, argc, argv);
  }
  if (argc < 0) {
    argc = 0;
  }
  if (argc > GODOTTSX_TYPED_MAX_ARGS) {
    for (int i = 0; i < argc; ++i) {
      JSValue norm = quickjs_normalize_typed_arg(ctx, cache, argv[i]);
      if (JS_IsException(norm)) {
        return JS_EXCEPTION;
      }
      JS_FreeValue(ctx, norm);
    }
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
  }

  JSValue call_argv[GODOTTSX_TYPED_MAX_ARGS + 1];
  call_argv[0] = JS_NewUint32(ctx, JSB_METHOD_OBJECT_EMIT_SIGNAL);
  for (int i = 0; i < argc; ++i) {
    JSValue norm = quickjs_normalize_typed_arg(ctx, cache, argv[i]);
    if (JS_IsException(norm)) {
      for (int j = 0; j < i; ++j) {
        JS_FreeValue(ctx, call_argv[j + 1]);
      }
      return JS_EXCEPTION;
    }
    call_argv[i + 1] = norm;
  }
  if (opaque->object_handle == 0) {
    for (int i = 0; i < argc; ++i) {
      JS_FreeValue(ctx, call_argv[i + 1]);
    }
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  JSValue ret = quickjs_typed_method_call(ctx, target_this, argc + 1, call_argv);
  for (int i = 0; i < argc; ++i) {
    JS_FreeValue(ctx, call_argv[i + 1]);
  }
  return ret;
}

JSValue quickjs_install_direct_class_prototypes(
    JSContext *ctx,
    JSValueConst this_value,
    int argc,
    JSValueConst *argv) {
  if (argc < 2 || !JS_IsFunction(ctx, argv[0]) || !JS_IsObject(argv[1])) {
    return JS_FALSE;
  }
  ensure_quickjs_typed_class(ctx);
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache == nullptr) return JS_FALSE;

  JSValue native_proto = JS_GetClassProto(ctx, g_quickjs_typed_godot_object_class_id);
  if (!JS_IsObject(native_proto)) {
    JS_FreeValue(ctx, native_proto);
    return JS_FALSE;
  }
  const int set_proto_rc = JS_SetPrototype(ctx, argv[1], native_proto);
  JS_FreeValue(ctx, native_proto);
  if (set_proto_rc < 0) {
    clear_quickjs_pending_exception(ctx);
    return JS_FALSE;
  }

  // Update resolver and TypedGodotObject.prototype, clearing cached class protos
  // while preserving original JS fallback functions if the same prototypes are re-installed.
  const bool same_typed_proto = quickjs_is_same_js_object(cache->typed_godot_object_proto, argv[1]);
  JS_FreeValue(ctx, cache->resolve_ctor_fn);
  cache->resolve_ctor_fn = JS_DupValue(ctx, argv[0]);
  JS_FreeValue(ctx, cache->typed_godot_object_proto);
  cache->typed_godot_object_proto = JS_DupValue(ctx, argv[1]);
  if ((!same_typed_proto || JS_IsUndefined(cache->orig_to_native_typed_object_fn)) &&
      cache->atom_to_native_typed_object != JS_ATOM_NULL) {
    JS_FreeValue(ctx, cache->orig_to_native_typed_object_fn);
    cache->orig_to_native_typed_object_fn = JS_UNDEFINED;
    JSPropertyDescriptor cdesc{};
    const int has_c = JS_GetOwnProperty(ctx, &cdesc, argv[1], cache->atom_to_native_typed_object);
    if (has_c < 0) {
      clear_quickjs_pending_exception(ctx);
    } else if (has_c > 0) {
      if ((cdesc.flags & JS_PROP_GETSET) == 0 && JS_IsFunction(ctx, cdesc.value)) {
        cache->orig_to_native_typed_object_fn = cdesc.value;
      } else {
        JS_FreeValue(ctx, cdesc.value);
      }
      JS_FreeValue(ctx, cdesc.getter);
      JS_FreeValue(ctx, cdesc.setter);
    }
  }
#if defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  const bool numeric_first_install = !cache->numeric_direct_proto_captured;
  if (numeric_first_install) {
    JSValue tgo_c = JS_UNDEFINED, tgo_p = JS_UNDEFINED;
    const bool valid_tgo =
        !JS_IsProxy(argv[1]) &&
        quickjs_read_frozen_typed_api_ctor_and_proto(ctx, "TypedGodotObject", &tgo_c, &tgo_p) &&
        quickjs_is_same_js_object(argv[1], tgo_p) &&
        quickjs_own_ctor_matches(ctx, argv[1], cache->atom_constructor, tgo_c);
    if (valid_tgo) {
      JS_FreeValue(ctx, cache->orig_typed_godot_object_proto);
      cache->orig_typed_godot_object_proto = JS_DupValue(ctx, argv[1]);
      JS_FreeValue(ctx, cache->orig_get_direct_native_object_fn);
      cache->orig_get_direct_native_object_fn =
          quickjs_capture_own_data_fn(ctx, argv[1], cache->atom_get_direct_native_object);
      JS_FreeValue(ctx, cache->orig_call_direct_typed_method_fn);
      cache->orig_call_direct_typed_method_fn =
          quickjs_capture_own_data_fn(ctx, argv[1], cache->atom_call_direct_typed_method);
      JS_FreeValue(ctx, cache->orig_call_typed_method_fn);
      cache->orig_call_typed_method_fn =
          quickjs_capture_own_data_fn(ctx, argv[1], cache->atom_call_typed_method);
      JS_FreeValue(ctx, cache->typed_godot_object_ctor);
      cache->typed_godot_object_ctor = tgo_c;
      tgo_c = JS_UNDEFINED;
    } else {
      cache->numeric_emit_tainted = true;
    }
    JS_FreeValue(ctx, tgo_c);
    JS_FreeValue(ctx, tgo_p);
  } else {
    // Any subsequent installDirectClassPrototypes call (user script or single-bundle same-VM reload)
    // never adopts new objects as originals and conservatively disables the numeric fast branch.
    cache->numeric_emit_tainted = true;
  }
#endif
  for (JSValue &p : cache->direct_class_protos_low) {
    JS_FreeValue(ctx, p);
    p = JS_UNDEFINED;
  }
  for (auto &kv : cache->direct_class_protos_ext) {
    JS_FreeValue(ctx, kv.second);
  }
  cache->direct_class_protos_ext.clear();
  cache->direct_native_proto_enabled = true;

  // Install A2 direct C getters/setters on declaring class prototypes
  for (int i = 0; i < kQuickJsFastPropSlotCount; ++i) {
    const QuickJsFastPropSlotSpec &spec = kQuickJsFastPropSlots[i];
    JSValueConst cls_proto = resolve_quickjs_direct_class_proto(ctx, spec.class_id);
    if (!JS_IsObject(cls_proto)) continue;
    JSAtom atom = JS_NewAtom(ctx, spec.js_name);
    JSPropertyDescriptor desc{};
    const int has_own = JS_GetOwnProperty(ctx, &desc, cls_proto, atom);
    if (has_own < 0) {
      clear_quickjs_pending_exception(ctx);
      JS_FreeAtom(ctx, atom);
      continue;
    }
    bool already_installed = false;
    if (has_own > 0) {
      if ((desc.flags & JS_PROP_GETSET) != 0) {
        const bool same_get = quickjs_is_same_js_object(desc.getter, cache->installed_fast_prop_getters[i]);
        const bool same_set = quickjs_is_same_js_object(desc.setter, cache->installed_fast_prop_setters[i]);
        if (same_get && same_set) {
          already_installed = true;
          JS_FreeValue(ctx, desc.getter);
          JS_FreeValue(ctx, desc.setter);
        } else {
          if (!same_get) {
            JS_FreeValue(ctx, cache->fallback_prop_getters[i]);
            if (JS_IsFunction(ctx, desc.getter)) {
              cache->fallback_prop_getters[i] = desc.getter;
            } else {
              cache->fallback_prop_getters[i] = JS_UNDEFINED;
              JS_FreeValue(ctx, desc.getter);
            }
          } else {
            JS_FreeValue(ctx, desc.getter);
          }
          if (!same_set) {
            JS_FreeValue(ctx, cache->fallback_prop_setters[i]);
            if (JS_IsFunction(ctx, desc.setter)) {
              cache->fallback_prop_setters[i] = desc.setter;
            } else {
              cache->fallback_prop_setters[i] = JS_UNDEFINED;
              JS_FreeValue(ctx, desc.setter);
            }
          } else {
            JS_FreeValue(ctx, desc.setter);
          }
        }
        JS_FreeValue(ctx, desc.value);
      } else {
        JS_FreeValue(ctx, desc.value);
        JS_FreeValue(ctx, desc.getter);
        JS_FreeValue(ctx, desc.setter);
      }
      if (!already_installed) {
        JS_DeleteProperty(ctx, cls_proto, atom, 0);
      }
    }
    if (!already_installed) {
      JSCFunctionType gt{};
      gt.getter_magic = &quickjs_fast_prop_get_magic;
      JSCFunctionType st{};
      st.setter_magic = &quickjs_fast_prop_set_magic;
      JSValue gfn = JS_NewCFunctionMagic(ctx, gt.generic_magic, spec.js_name, 0, JS_CFUNC_getter_magic, i);
      JSValue sfn = JS_NewCFunctionMagic(ctx, st.generic_magic, spec.js_name, 1, JS_CFUNC_setter_magic, i);
      JS_FreeValue(ctx, cache->installed_fast_prop_getters[i]);
      JS_FreeValue(ctx, cache->installed_fast_prop_setters[i]);
      cache->installed_fast_prop_getters[i] = JS_DupValue(ctx, gfn);
      cache->installed_fast_prop_setters[i] = JS_DupValue(ctx, sfn);
      JS_DefinePropertyGetSet(ctx, cls_proto, atom, gfn, sfn, JS_PROP_CONFIGURABLE | JS_PROP_ENUMERABLE);
    }
    JS_FreeAtom(ctx, atom);
  }

  // Install A2 direct C emitSignal on Godot Object.prototype (idempotent across reloads)
  JSValueConst obj_proto = resolve_quickjs_direct_class_proto(ctx, JSB_CLASS_OBJECT);
  if (JS_IsObject(obj_proto)) {
    JSValue orig_emit = JS_GetPropertyStr(ctx, obj_proto, "emitSignal");
    const bool same_emit = quickjs_is_same_js_object(orig_emit, cache->installed_fast_emit_signal_fn);
    if (!same_emit) {
      JS_FreeValue(ctx, cache->fallback_emit_signal_fn);
      if (JS_IsFunction(ctx, orig_emit)) {
        cache->fallback_emit_signal_fn = orig_emit;
      } else {
        cache->fallback_emit_signal_fn = JS_UNDEFINED;
        JS_FreeValue(ctx, orig_emit);
      }
      JSValue emit_fn = JS_NewCFunction(ctx, quickjs_fast_emit_signal, "emitSignal", 1);
      JS_FreeValue(ctx, cache->installed_fast_emit_signal_fn);
      cache->installed_fast_emit_signal_fn = JS_DupValue(ctx, emit_fn);
      JS_SetPropertyStr(ctx, obj_proto, "emitSignal", emit_fn);
    } else {
      JS_FreeValue(ctx, orig_emit);
    }
  }
#if defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  if (numeric_first_install) {
    cache->numeric_direct_proto_captured = true;
    if (JS_IsObject(obj_proto) && !JS_IsProxy(obj_proto) && JS_IsFunction(ctx, cache->fallback_emit_signal_fn)) {
      JS_FreeValue(ctx, cache->orig_object_proto);
      cache->orig_object_proto = JS_DupValue(ctx, obj_proto);
      JS_FreeValue(ctx, cache->orig_fallback_emit_signal_fn);
      cache->orig_fallback_emit_signal_fn = JS_DupValue(ctx, cache->fallback_emit_signal_fn);
    } else {
      cache->numeric_emit_tainted = true;
    }
  }
#endif

  // Pre-warm common hot class prototypes
  (void)resolve_quickjs_direct_class_proto(ctx, JSB_CLASS_AREA3D);
  (void)resolve_quickjs_direct_class_proto(ctx, JSB_CLASS_COLORRECT);

  JS_SetPropertyStr(ctx, this_value, "directNativeObjectInstances", JS_NewBool(ctx, true));
  return JS_TRUE;
}
#endif

JSValue quickjs_typed_method_call(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  JB_P3_DIAG_INC(qjs_typed_method_call);
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot method id is missing.");
  }

  uint32_t method_id = 0;
  if (JS_ToUint32(ctx, &method_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot method id must be numeric.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  {
    double out_f64[4] = {};
    uint8_t str_buf[256];
    Variant slow_var;
    uint8_t slow_tag = 0;
    uint32_t slow_cid = 0;
    bool slow_obj_ret_var = false;
    int32_t fast_rc = kWebFastRetNeedSlowPath;

    if (argc == 1) {
      fast_rc = web_compact_fast_call_0(
          *opaque->registry, opaque->class_id, method_id, opaque->object_handle,
          out_f64, str_buf, sizeof(str_buf),
          &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
    } else if (argc == 2) {
      JSValueConst a0 = argv[1];
      if (JS_IsBool(a0)) {
        fast_rc = web_compact_fast_call_1_num(
            *opaque->registry, opaque->class_id, method_id, opaque->object_handle,
            JS_ToBool(ctx, a0) ? 1.0 : 0.0, true, false,
            out_f64, str_buf, sizeof(str_buf),
            &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
      } else if (JS_IsNumber(a0)) {
        double dv = 0.0;
        if (JS_ToFloat64(ctx, &dv, a0) == 0) {
          const bool is_int = std::isfinite(dv) && std::trunc(dv) == dv &&
              std::abs(dv) <= double(GODOTTSX_MAX_SAFE_INTEGER);
          fast_rc = web_compact_fast_call_1_num(
              *opaque->registry, opaque->class_id, method_id, opaque->object_handle,
              dv, false, is_int,
              out_f64, str_buf, sizeof(str_buf),
              &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
        }
      } else if (JS_IsString(a0)) {
        size_t slen = 0;
        const char *sc = JS_ToCStringLen(ctx, &slen, a0);
        if (sc == nullptr) {
          return JS_EXCEPTION;
        }
        fast_rc = web_compact_fast_call_1_str(
            *opaque->registry, opaque->class_id, method_id, opaque->object_handle,
            sc, static_cast<uint32_t>(slen),
            out_f64, str_buf, sizeof(str_buf),
            &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
        JS_FreeCString(ctx, sc);
      } else if (JS_IsNull(a0)) {
        fast_rc = web_compact_fast_call_1_obj(
            *opaque->registry, opaque->class_id, method_id, opaque->object_handle,
            0, 0,
            out_f64, str_buf, sizeof(str_buf),
            &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
      } else if (JS_IsObject(a0)) {
        QuickJsPinnedTypedObject arg_pin;
        const QuickJsUnwrapStatus unwrap_st = quickjs_pin_typed_godot_object(ctx, a0, arg_pin);
        if (unwrap_st == QuickJsUnwrapStatus::EXCEPTION) {
          return JS_EXCEPTION;
        }
        if (unwrap_st == QuickJsUnwrapStatus::DISPOSED) {
          return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot argument handle is disposed.");
        }
        if (unwrap_st == QuickJsUnwrapStatus::OK) {
          if (opaque->object_handle == 0) {
            return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
          }
          fast_rc = web_compact_fast_call_1_obj(
              *opaque->registry, opaque->class_id, method_id, opaque->object_handle,
              arg_pin.class_id, arg_pin.object_handle,
              out_f64, str_buf, sizeof(str_buf),
              &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
        } else if (!JS_IsFunction(ctx, a0) && !JS_IsArray(a0)) {
          QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
          double x = 0.0, y = 0.0, z = 0.0;
          if (cache != nullptr) {
            const QuickJsReadF64Status sx = quickjs_read_atom_f64_checked(ctx, a0, cache->atom_x, x);
            if (sx == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
            if (sx == QuickJsReadF64Status::OK) {
              const QuickJsReadF64Status sy = quickjs_read_atom_f64_checked(ctx, a0, cache->atom_y, y);
              if (sy == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
              if (sy == QuickJsReadF64Status::OK) {
                const QuickJsReadF64Status sz = quickjs_read_atom_f64_checked(ctx, a0, cache->atom_z, z);
                if (sz == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
                if (sz == QuickJsReadF64Status::OK) {
                  if (opaque->object_handle == 0) {
                    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
                  }
                  fast_rc = web_compact_fast_call_1_vec3(
                      *opaque->registry, opaque->class_id, method_id, opaque->object_handle,
                      x, y, z,
                      out_f64, str_buf, sizeof(str_buf),
                      &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
                }
              }
            }
          }
        }
      }
    } else if (argc == 3 && JS_IsString(argv[1])) {
      QuickJsPinnedTypedObject arg_pin;
      const QuickJsUnwrapStatus unwrap_st = quickjs_pin_typed_godot_object(ctx, argv[2], arg_pin);
      if (unwrap_st == QuickJsUnwrapStatus::EXCEPTION) {
        return JS_EXCEPTION;
      }
      if (unwrap_st == QuickJsUnwrapStatus::DISPOSED) {
        return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot argument handle is disposed.");
      }
      if (unwrap_st == QuickJsUnwrapStatus::OK) {
        if (opaque->object_handle == 0) {
          return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
        }
        size_t slen = 0;
        const char *sc = JS_ToCStringLen(ctx, &slen, argv[1]);
        if (sc == nullptr) {
          return JS_EXCEPTION;
        }
        fast_rc = web_compact_fast_call_str_obj(
            *opaque->registry, opaque->class_id, method_id, opaque->object_handle,
            sc, static_cast<uint32_t>(slen),
            arg_pin.class_id, arg_pin.object_handle,
            out_f64, str_buf, sizeof(str_buf),
            &slow_var, &slow_tag, &slow_cid, &slow_obj_ret_var);
        JS_FreeCString(ctx, sc);
      }
    }

    if (fast_rc != kWebFastRetNeedSlowPath) {
      return quickjs_fast_abi_return_to_js(
          ctx, opaque->registry, fast_rc, out_f64, str_buf,
          slow_var, slow_tag, slow_cid, slow_obj_ret_var);
    }
  }
#endif

  GodotTSXTypedCallFrame typed_args;
  for (int index = 1; index < argc; index += 1) {
    GodotTSXTypedArgDescriptorV2 descriptor;
    const GodotTSXPackedArrayKind expected_kind = opaque->registry->typed_method_packed_array_kind(
        opaque->class_id,
        method_id,
        index - 1);
    if (!quickjs_value_to_typed_descriptor(ctx, opaque->registry, argv[index], descriptor, expected_kind) || JS_HasException(ctx)) {
      return JS_EXCEPTION;
    }
    if (!typed_args.push_v2(descriptor)) {
      return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
    }
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  GodotTSXTypedCallResult result = web_compact_call_method(
      *opaque->registry,
      opaque->class_id,
      method_id,
      opaque->object_handle,
      typed_args,
      GodotTSXTypedMethodCallKind::INSTANCE);
#else
  GodotTSXTypedCallResult result = opaque->registry->call_typed_method_v2(
      opaque->class_id,
      method_id,
      opaque->object_handle,
      typed_args);
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

  if (typed_args.has_output_descriptors()) {
    JSValue original_args = JS_NewArray(ctx);
    for (int index = 1; index < argc; index += 1) {
      JS_SetPropertyUint32(ctx, original_args, uint32_t(index - 1), JS_DupValue(ctx, argv[index]));
    }
    JSValue return_value = make_quickjs_call_outcome(ctx, opaque->registry, result, typed_args, original_args);
    JS_FreeValue(ctx, original_args);
    return return_value;
  }
  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_property_get(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  JB_P3_DIAG_INC(qjs_typed_prop_get);
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot property id is missing.");
  }

  uint32_t property_id = 0;
  if (JS_ToUint32(ctx, &property_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot property id must be numeric.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  {
    double out_f64[4] = {};
    uint8_t str_buf[256];
    Variant slow_var;
    uint8_t slow_tag = 0;
    uint32_t slow_cid = 0;
    const int32_t fast_rc = web_compact_fast_get_prop(
        *opaque->registry,
        opaque->class_id,
        property_id,
        opaque->object_handle,
        out_f64,
        str_buf,
        sizeof(str_buf),
        &slow_var,
        &slow_tag,
        &slow_cid);
    if (fast_rc != kWebFastRetNeedSlowPath) {
      return quickjs_fast_abi_return_to_js(
          ctx, opaque->registry, fast_rc, out_f64, str_buf,
          slow_var, slow_tag, slow_cid, false);
    }
  }
#endif

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  GodotTSXTypedCallResult result = web_compact_call_property_get(
      *opaque->registry,
      opaque->class_id,
      property_id,
      opaque->object_handle);
#else
  GodotTSXTypedCallResult result = opaque->registry->call_typed_property_get(
      opaque->class_id,
      property_id,
      opaque->object_handle);
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_property_set(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  JB_P3_DIAG_INC(qjs_typed_prop_set);
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot property id and value are required.");
  }

  uint32_t property_id = 0;
  if (JS_ToUint32(ctx, &property_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot property id must be numeric.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  {
    JSValueConst val = argv[1];
    int32_t fast_rc = kWebFastRetNeedSlowPath;
    if (JS_IsBool(val)) {
      fast_rc = web_compact_fast_set_bool(
          *opaque->registry, opaque->class_id, property_id, opaque->object_handle,
          JS_ToBool(ctx, val) != 0);
    } else if (JS_IsNumber(val)) {
      double dv = 0.0;
      if (JS_ToFloat64(ctx, &dv, val) == 0) {
        const bool is_int = std::isfinite(dv) && std::trunc(dv) == dv &&
            std::abs(dv) <= double(GODOTTSX_MAX_SAFE_INTEGER);
        fast_rc = web_compact_fast_set_number(
            *opaque->registry, opaque->class_id, property_id, opaque->object_handle,
            dv, is_int);
      }
    } else if (JS_IsString(val)) {
      size_t slen = 0;
      const char *sc = JS_ToCStringLen(ctx, &slen, val);
      if (sc == nullptr) {
        return JS_EXCEPTION;
      }
      fast_rc = web_compact_fast_set_str(
          *opaque->registry, opaque->class_id, property_id, opaque->object_handle,
          sc, static_cast<uint32_t>(slen));
      JS_FreeCString(ctx, sc);
    } else if (JS_IsNull(val)) {
      fast_rc = web_compact_fast_set_obj(
          *opaque->registry, opaque->class_id, property_id, opaque->object_handle, 0, 0);
    } else if (JS_IsObject(val)) {
      QuickJsPinnedTypedObject arg_pin;
      const QuickJsUnwrapStatus unwrap_st = quickjs_pin_typed_godot_object(ctx, val, arg_pin);
      if (unwrap_st == QuickJsUnwrapStatus::EXCEPTION) {
        return JS_EXCEPTION;
      }
      if (unwrap_st == QuickJsUnwrapStatus::DISPOSED) {
        return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot argument handle is disposed.");
      }
      if (unwrap_st == QuickJsUnwrapStatus::OK) {
        if (opaque->object_handle == 0) {
          return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
        }
        fast_rc = web_compact_fast_set_obj(
            *opaque->registry, opaque->class_id, property_id, opaque->object_handle,
            arg_pin.class_id, arg_pin.object_handle);
      } else if (!JS_IsArray(val) && !JS_IsFunction(ctx, val)) {
        QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
        if (cache != nullptr) {
          double a = 0.0, b = 0.0, c = 0.0, d = 1.0;
          const QuickJsReadF64Status sx = quickjs_read_atom_f64_checked(ctx, val, cache->atom_x, a);
          if (sx == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
          if (sx == QuickJsReadF64Status::OK) {
            const QuickJsReadF64Status sy = quickjs_read_atom_f64_checked(ctx, val, cache->atom_y, b);
            if (sy == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
            if (sy == QuickJsReadF64Status::OK) {
              const QuickJsReadF64Status sz = quickjs_read_atom_f64_checked(ctx, val, cache->atom_z, c);
              if (sz == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
              if (sz == QuickJsReadF64Status::OK) {
                const QuickJsReadF64Status sw = quickjs_read_atom_f64_checked(ctx, val, cache->atom_w, d);
                if (sw == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
                if (sw == QuickJsReadF64Status::OK) {
                  int32_t kind = 0;
                  JSValue gt = JS_GetProperty(ctx, val, cache->atom_godot_type);
                  if (JS_IsException(gt)) return JS_EXCEPTION;
                  if (JS_IsString(gt)) {
                    const char *gs = JS_ToCString(ctx, gt);
                    if (gs == nullptr) {
                      JS_FreeValue(ctx, gt);
                      return JS_EXCEPTION;
                    }
                    if (std::strcmp(gs, "Quaternion") == 0) kind = 1;
                    JS_FreeCString(ctx, gs);
                  }
                  JS_FreeValue(ctx, gt);
                  if (opaque->object_handle == 0) {
                    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
                  }
                  fast_rc = web_compact_fast_set_vec4(
                      *opaque->registry, opaque->class_id, property_id, opaque->object_handle,
                      a, b, c, d, kind);
                } else {
                  if (opaque->object_handle == 0) {
                    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
                  }
                  fast_rc = web_compact_fast_set_vec3(
                      *opaque->registry, opaque->class_id, property_id, opaque->object_handle,
                      a, b, c);
                }
              } else {
                if (opaque->object_handle == 0) {
                  return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
                }
                fast_rc = web_compact_fast_set_vec2(
                    *opaque->registry, opaque->class_id, property_id, opaque->object_handle,
                    a, b);
              }
            }
          } else {
            const QuickJsReadF64Status sr = quickjs_read_atom_f64_checked(ctx, val, cache->atom_r, a);
            if (sr == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
            if (sr == QuickJsReadF64Status::OK) {
              const QuickJsReadF64Status sg = quickjs_read_atom_f64_checked(ctx, val, cache->atom_g, b);
              if (sg == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
              if (sg == QuickJsReadF64Status::OK) {
                const QuickJsReadF64Status sb = quickjs_read_atom_f64_checked(ctx, val, cache->atom_b, c);
                if (sb == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
                if (sb == QuickJsReadF64Status::OK) {
                  const QuickJsReadF64Status sa = quickjs_read_atom_f64_checked(ctx, val, cache->atom_a, d);
                  if (sa == QuickJsReadF64Status::EXCEPTION) return JS_EXCEPTION;
                  if (sa != QuickJsReadF64Status::OK) d = 1.0;
                  if (opaque->object_handle == 0) {
                    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
                  }
                  fast_rc = web_compact_fast_set_vec4(
                      *opaque->registry, opaque->class_id, property_id, opaque->object_handle,
                      a, b, c, d, 2);
                }
              }
            }
          }
        }
      }
    }
    if (fast_rc != kWebFastRetNeedSlowPath) {
      if (fast_rc < 0) return quickjs_fast_error_to_exception(ctx, fast_rc);
      return JS_UNDEFINED;
    }
  }
#endif

  GodotTSXTypedCallFrame typed_args;
  GodotTSXTypedValue converted;
  const GodotTSXPackedArrayKind expected_kind = opaque->registry->typed_property_packed_array_kind(
      opaque->class_id,
      property_id);
  if (!quickjs_value_to_live_packed_property(ctx, opaque->registry, argv[1], expected_kind, converted) || JS_HasException(ctx)) {
    return JS_EXCEPTION;
  }
  if (!typed_args.push(converted)) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed property argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  GodotTSXTypedCallResult result = web_compact_call_property_set(
      *opaque->registry,
      opaque->class_id,
      property_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
#else
  GodotTSXTypedCallResult result = opaque->registry->call_typed_property_set(
      opaque->class_id,
      property_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_signal_connect(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id and callback id are required.");
  }

  uint32_t signal_id = 0;
  if (JS_ToUint32(ctx, &signal_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id must be numeric.");
  }

  GodotTSXTypedCallFrame typed_args;
  const GodotTSXTypedValue converted = quickjs_value_to_typed_value(ctx, argv[1]);
  if (JS_HasException(ctx)) {
    return JS_EXCEPTION;
  }
  if (!typed_args.push(converted)) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed signal argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  ScopedColocatedTypedSignalCallableScope callable_scope;
  const bool capture_signal = g_quickjs_colocated_signal_hook != nullptr && JS_IsString(argv[1]);
  ScopedColocatedSignalTransitionCapture transition_capture(capture_signal);
  GodotTSXTypedCallResult result = web_compact_call_signal_connect(
      *opaque->registry,
      opaque->class_id,
      signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
#else
  GodotTSXTypedCallResult result = opaque->registry->call_typed_signal_connect(
      opaque->class_id,
      signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (capture_signal && transition_capture.valid && transition_capture.target_obj_id != 0) {
    const char *cb_c = JS_ToCString(ctx, argv[1]);
    if (cb_c != nullptr) {
      g_quickjs_colocated_signal_hook(
          cb_c,
          transition_capture.target_obj_id,
          transition_capture.signal_name.c_str(),
          transition_capture.clamped_arg_count,
          true);
      JS_FreeCString(ctx, cb_c);
    }
  }
#endif

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_signal_disconnect(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id and callback id are required.");
  }

  uint32_t signal_id = 0;
  if (JS_ToUint32(ctx, &signal_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id must be numeric.");
  }

  GodotTSXTypedCallFrame typed_args;
  const GodotTSXTypedValue converted = quickjs_value_to_typed_value(ctx, argv[1]);
  if (JS_HasException(ctx)) {
    return JS_EXCEPTION;
  }
  if (!typed_args.push(converted)) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed signal argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  ScopedColocatedTypedSignalCallableScope callable_scope;
  const bool capture_signal = g_quickjs_colocated_signal_hook != nullptr && JS_IsString(argv[1]);
  ScopedColocatedSignalTransitionCapture transition_capture(capture_signal);
  GodotTSXTypedCallResult result = web_compact_call_signal_disconnect(
      *opaque->registry,
      opaque->class_id,
      signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
#else
  GodotTSXTypedCallResult result = opaque->registry->call_typed_signal_disconnect(
      opaque->class_id,
      signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  if (capture_signal && transition_capture.valid && transition_capture.target_obj_id != 0) {
    const char *cb_c = JS_ToCString(ctx, argv[1]);
    if (cb_c != nullptr) {
      g_quickjs_colocated_signal_hook(
          cb_c,
          transition_capture.target_obj_id,
          transition_capture.signal_name.c_str(),
          transition_capture.clamped_arg_count,
          false);
      JS_FreeCString(ctx, cb_c);
    }
  }
#endif

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_signal_is_connected(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id and callback id are required.");
  }

  uint32_t signal_id = 0;
  if (JS_ToUint32(ctx, &signal_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id must be numeric.");
  }

  GodotTSXTypedCallFrame typed_args;
  const GodotTSXTypedValue converted = quickjs_value_to_typed_value(ctx, argv[1]);
  if (JS_HasException(ctx)) {
    return JS_EXCEPTION;
  }
  if (!typed_args.push(converted)) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed signal argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
  }

#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  ScopedColocatedTypedSignalCallableScope callable_scope;
  GodotTSXTypedCallResult result = web_compact_call_signal_is_connected(
      *opaque->registry,
      opaque->class_id,
      signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
#else
  GodotTSXTypedCallResult result = opaque->registry->call_typed_signal_is_connected(
      opaque->class_id,
      signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
#endif
  if (result.error != GodotTSXTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_object_get_instance_id(JSContext *ctx, JSValueConst this_value, int, JSValueConst *) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr || opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  Object *obj = opaque->registry->resolve_object_ptr(opaque->object_handle, opaque->class_id);
  if (obj == nullptr) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object has been disposed.");
  }
  return make_quickjs_int64_value(ctx, int64_t(obj->get_instance_id()));
}

JSValue quickjs_typed_object_free(JSContext *ctx, JSValueConst this_value, int, JSValueConst *) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr || opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  const uint64_t handle = opaque->object_handle;
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  uint64_t target_obj_id = 0;
  if (g_quickjs_colocated_object_disposed_hook != nullptr) {
    Object *target_obj = opaque->registry->resolve_object_ptr(handle, opaque->class_id);
    if (target_obj != nullptr) {
      target_obj_id = static_cast<uint64_t>(target_obj->get_instance_id());
    }
  }
#endif
  opaque->object_handle = 0;
  opaque->owns_handle = false;
  if (!opaque->registry->dispose_object(handle)) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object has already been disposed.");
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
  notify_colocated_target_if_host_destroyed(target_obj_id);
#endif
  return JS_UNDEFINED;
}

JSValue quickjs_wrap_typed_godot_object(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *registry_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (registry_opaque == nullptr || registry_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot registry namespace is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object wrapper requires class and handle ids.");
  }

  uint32_t class_id = 0;
  int64_t object_handle = 0;
  if (JS_ToUint32(ctx, &class_id, argv[0]) != 0 || JS_ToInt64Ext(ctx, &object_handle, argv[1]) != 0 || object_handle <= 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object wrapper received an invalid handle.");
  }

  if (!registry_opaque->registry->retain_object(uint64_t(object_handle))) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object wrapper received a stale handle.");
  }
  JSValue wrapper = make_quickjs_typed_godot_object(
      ctx,
      registry_opaque->registry,
      class_id,
      uint64_t(object_handle),
      true);
  if (JS_IsException(wrapper) || JS_IsNull(wrapper)) {
    registry_opaque->registry->release_object(uint64_t(object_handle));
  }
  return wrapper;
}

bool quickjs_runtime_has_typed_class(JSRuntime *runtime) {
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (JSRuntime *registered : g_quickjs_registered_runtimes) {
    if (registered == runtime) {
      return true;
    }
  }
  return false;
}

void mark_quickjs_runtime_has_typed_class(JSRuntime *runtime) {
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (JSRuntime *registered : g_quickjs_registered_runtimes) {
    if (registered == runtime) {
      return;
    }
  }
  g_quickjs_registered_runtimes.push_back(runtime);
}

void ensure_quickjs_typed_class(JSContext *ctx) {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  JSValue created_native_object_getter = JS_UNDEFINED;
#if defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  JSValue created_call_by_id_fn = JS_UNDEFINED;
  JSValue created_native_object_proto = JS_UNDEFINED;
#endif
#endif
  {
    std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
    JSRuntime *runtime = JS_GetRuntime(ctx);
  if (g_quickjs_typed_godot_object_class_id == 0) {
    JS_NewClassID(runtime, &g_quickjs_typed_godot_object_class_id);
  }
  if (g_quickjs_typed_rid_class_id == 0) {
    JS_NewClassID(runtime, &g_quickjs_typed_rid_class_id);
  }
  if (g_quickjs_typed_callable_class_id == 0) {
    JS_NewClassID(runtime, &g_quickjs_typed_callable_class_id);
  }
  if (g_quickjs_variant_cell_array_class_id == 0) {
    JS_NewClassID(runtime, &g_quickjs_variant_cell_array_class_id);
  }
  if (g_quickjs_variant_cell_dictionary_class_id == 0) {
    JS_NewClassID(runtime, &g_quickjs_variant_cell_dictionary_class_id);
  }
  for (Variant::Type packed_type : k_quickjs_packed_array_types) {
    JSClassID &class_id = g_quickjs_packed_array_class_ids[size_t(packed_type)];
    if (class_id == 0) JS_NewClassID(runtime, &class_id);
  }
  for (JSRuntime *registered : g_quickjs_registered_runtimes) {
    if (registered == runtime) return;
  }

  JSClassDef class_definition = {};
  class_definition.class_name = "GodotTSXTypedGodotObject";
  class_definition.finalizer = quickjs_typed_godot_object_finalizer;
  JS_NewClass(runtime, g_quickjs_typed_godot_object_class_id, &class_definition);

  JSValue prototype = JS_NewObject(ctx);
#if GODOTTSX_SHIPPING
  JSB_SCOPED_OBF_STR(call_by_id, "__godottsxCallById", 0x61a2b30bu);
  const char *call_by_id_name = call_by_id.c_str();
#else
  const char *call_by_id_name = "__godottsxCallById";
#endif
  JSValue call_by_id_fn = JS_NewCFunction(ctx, quickjs_typed_method_call, call_by_id_name, 1);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  if (JS_IsFunction(ctx, call_by_id_fn)) {
    created_call_by_id_fn = JS_DupValue(ctx, call_by_id_fn);
  }
#endif
  JS_SetPropertyStr(
      ctx,
      prototype,
      call_by_id_name,
      call_by_id_fn);
  JS_SetPropertyStr(ctx, prototype, "call", JS_NewCFunction(ctx,
      [](JSContext *ctx, JSValueConst receiver, int argc, JSValueConst *argv) -> JSValue {
        if (argc < 1 || !JS_IsString(argv[0])) return JS_ThrowTypeError(ctx, "Object.call requires a Godot method name.");
        JSValue list = JS_NewArray(ctx);
        if (JS_IsException(list)) return list;
        for (int i = 1; i < argc; ++i) {
          if (JS_SetPropertyUint32(ctx, list, i - 1, JS_DupValue(ctx, argv[i])) < 0) {
            JS_FreeValue(ctx, list);
            return JS_EXCEPTION;
          }
        }
        JSValue packed[] = {JS_NewUint32(ctx, JSB_METHOD_OBJECT_CALLV), argv[0], list};
        JSValue result = quickjs_typed_method_call(ctx, receiver, 3, packed);
        JS_FreeValue(ctx, list);
        return result;
      }, "call", 1));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "getProperty",
      JS_NewCFunction(ctx, quickjs_typed_property_get, "getProperty", 1));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "setProperty",
      JS_NewCFunction(ctx, quickjs_typed_property_set, "setProperty", 2));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "connectSignal",
      JS_NewCFunction(ctx, quickjs_typed_signal_connect, "connectSignal", 2));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "disconnectSignal",
      JS_NewCFunction(ctx, quickjs_typed_signal_disconnect, "disconnectSignal", 2));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "isSignalConnected",
      JS_NewCFunction(ctx, quickjs_typed_signal_is_connected, "isSignalConnected", 2));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "getInstanceId",
      JS_NewCFunction(ctx, quickjs_typed_object_get_instance_id, "getInstanceId", 0));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "free",
      JS_NewCFunction(ctx, quickjs_typed_object_free, "free", 0));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "__godottsxNativeFree",
      JS_NewCFunction(ctx, quickjs_typed_object_free, "__godottsxNativeFree", 0));
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  {
    auto def_meta_prop = [&](const char *name, JSValue (*fn)(JSContext *, JSValueConst), int magic) {
      JSCFunctionType gt{};
      gt.getter = fn;
      JSCFunctionType st{};
      st.setter_magic = &quickjs_typed_obj_set_meta_prop_magic;
      JSAtom atom = JS_NewAtom(ctx, name);
      JS_DefinePropertyGetSet(
          ctx,
          prototype,
          atom,
          JS_NewCFunction2(ctx, gt.generic, name, 0, JS_CFUNC_getter, 0),
          JS_NewCFunctionMagic(ctx, st.generic_magic, name, 1, JS_CFUNC_setter_magic, magic),
          JS_PROP_CONFIGURABLE | JS_PROP_ENUMERABLE);
      JS_FreeAtom(ctx, atom);
    };
    def_meta_prop("typedClassId", quickjs_typed_obj_get_class_id, 0);
    def_meta_prop("classId", quickjs_typed_obj_get_class_id, 1);
    def_meta_prop("typedObjectHandle", quickjs_typed_obj_get_handle, 2);
    def_meta_prop("objectHandle", quickjs_typed_obj_get_handle, 3);
    def_meta_prop("handle", quickjs_typed_obj_get_handle, 4);
    def_meta_prop("__godotType", quickjs_typed_obj_get_godot_type, 5);
    {
      JSCFunctionType gt{};
      gt.getter = &quickjs_typed_obj_get_native_object;
      JSCFunctionType st{};
      st.setter = &quickjs_typed_obj_set_native_object;
      JSValue native_getter = JS_NewCFunction2(ctx, gt.generic, "nativeObject", 0, JS_CFUNC_getter, 0);
      JSValue native_setter = JS_NewCFunction2(ctx, st.generic, "nativeObject", 1, JS_CFUNC_setter, 0);
      if (JS_IsException(native_getter) || JS_IsException(native_setter)) {
        JS_FreeValue(ctx, native_getter);
        JS_FreeValue(ctx, native_setter);
        clear_quickjs_pending_exception(ctx);
      } else {
        // Capture the genuine native C getter before the prototype is ever exposed to JS.
        created_native_object_getter = JS_DupValue(ctx, native_getter);
        JSAtom atom = JS_NewAtom(ctx, "nativeObject");
        const int def_rc = JS_DefinePropertyGetSet(
            ctx,
            prototype,
            atom,
            native_getter,
            native_setter,
            JS_PROP_CONFIGURABLE);
        JS_FreeAtom(ctx, atom);
        if (def_rc < 0) {
          JS_FreeValue(ctx, created_native_object_getter);
          created_native_object_getter = JS_UNDEFINED;
          clear_quickjs_pending_exception(ctx);
        }
      }
    }
  }
#endif
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  created_native_object_proto = JS_DupValue(ctx, prototype);
#endif
  JS_SetClassProto(ctx, g_quickjs_typed_godot_object_class_id, prototype);

  JSClassDef rid_class_definition = {};
  rid_class_definition.class_name = "GodotTSXTypedRid";
  rid_class_definition.finalizer = quickjs_typed_rid_finalizer;
  JS_NewClass(runtime, g_quickjs_typed_rid_class_id, &rid_class_definition);
  JSValue rid_prototype = JS_NewObject(ctx);
  JS_SetClassProto(ctx, g_quickjs_typed_rid_class_id, rid_prototype);

  JSClassDef callable_class_definition = {};
  callable_class_definition.class_name = "GodotTSXTypedCallable";
  callable_class_definition.finalizer = quickjs_typed_callable_finalizer;
  JS_NewClass(runtime, g_quickjs_typed_callable_class_id, &callable_class_definition);
  JSValue callable_prototype = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, callable_prototype, "isValid", JS_NewCFunction(ctx, quickjs_typed_callable_is_valid, "isValid", 0));
  JS_SetPropertyStr(ctx, callable_prototype, "call", JS_NewCFunction(ctx, quickjs_typed_callable_call, "call", 0));
  JS_SetPropertyStr(ctx, callable_prototype, "callv", JS_NewCFunction(ctx, quickjs_typed_callable_callv, "callv", 1));
  JS_SetClassProto(ctx, g_quickjs_typed_callable_class_id, callable_prototype);

  JSClassDef array_cell_class_definition = {};
  array_cell_class_definition.class_name = "GodotTSXVariantArrayCell";
  array_cell_class_definition.finalizer = quickjs_variant_cell_finalizer;
  JS_NewClass(runtime, g_quickjs_variant_cell_array_class_id, &array_cell_class_definition);
  JSValue array_cell_prototype = JS_NewObject(ctx);
  JSAtom length_atom = JS_NewAtom(ctx, "length");
  JS_DefinePropertyGetSet(
      ctx,
      array_cell_prototype,
      length_atom,
      JS_NewCFunction(ctx, quickjs_variant_cell_length, "get length", 0),
      JS_UNDEFINED,
      JS_PROP_CONFIGURABLE);
  JS_FreeAtom(ctx, length_atom);
  JS_SetPropertyStr(ctx, array_cell_prototype, "get", JS_NewCFunction(ctx, quickjs_variant_cell_get, "get", 1));
  JS_SetPropertyStr(ctx, array_cell_prototype, "set", JS_NewCFunction(ctx, quickjs_variant_cell_set, "set", 2));
  JS_SetPropertyStr(ctx, array_cell_prototype, "push", JS_NewCFunction(ctx, quickjs_variant_cell_push, "push", 1));
  JS_SetPropertyStr(ctx, array_cell_prototype, "duplicate", JS_NewCFunction(ctx, quickjs_variant_cell_duplicate, "duplicate", 1));
  JS_SetPropertyStr(ctx, array_cell_prototype, "snapshot", JS_NewCFunction(ctx, quickjs_variant_cell_snapshot, "snapshot", 0));
  JS_SetPropertyStr(ctx, array_cell_prototype, "dispose", JS_NewCFunction(ctx, quickjs_variant_cell_dispose, "dispose", 0));
  JS_SetClassProto(ctx, g_quickjs_variant_cell_array_class_id, array_cell_prototype);

  for (Variant::Type packed_type : k_quickjs_packed_array_types) {
    const JSClassID class_id = g_quickjs_packed_array_class_ids[size_t(packed_type)];
    JSClassDef packed_array_class_definition = {};
    packed_array_class_definition.class_name = "GodotTSXPackedArrayCell";
    packed_array_class_definition.finalizer = quickjs_variant_cell_finalizer;
    JS_NewClass(runtime, class_id, &packed_array_class_definition);
    JSValue packed_array_prototype = JS_NewObject(ctx);
    JSAtom packed_length_atom = JS_NewAtom(ctx, "length");
    JS_DefinePropertyGetSet(
        ctx,
        packed_array_prototype,
        packed_length_atom,
        JS_NewCFunction(ctx, quickjs_variant_cell_length, "get length", 0),
        JS_UNDEFINED,
        JS_PROP_CONFIGURABLE);
    JS_FreeAtom(ctx, packed_length_atom);
    JS_SetPropertyStr(ctx, packed_array_prototype, "get", JS_NewCFunction(ctx, quickjs_variant_cell_get, "get", 1));
    JS_SetPropertyStr(ctx, packed_array_prototype, "set", JS_NewCFunction(ctx, quickjs_variant_cell_set, "set", 2));
    JS_SetPropertyStr(ctx, packed_array_prototype, "push", JS_NewCFunction(ctx, quickjs_variant_cell_push, "push", 1));
    JS_SetPropertyStr(ctx, packed_array_prototype, "clear", JS_NewCFunction(ctx, quickjs_variant_cell_clear, "clear", 0));
    JS_SetPropertyStr(ctx, packed_array_prototype, "duplicate", JS_NewCFunction(ctx, quickjs_variant_cell_duplicate, "duplicate", 0));
    JS_SetPropertyStr(ctx, packed_array_prototype, "snapshot", JS_NewCFunction(ctx, quickjs_variant_cell_snapshot, "snapshot", 0));
    JS_SetPropertyStr(ctx, packed_array_prototype, "dispose", JS_NewCFunction(ctx, quickjs_variant_cell_dispose, "dispose", 0));
    JS_SetClassProto(ctx, class_id, packed_array_prototype);
  }

  JSClassDef dictionary_cell_class_definition = {};
  dictionary_cell_class_definition.class_name = "GodotTSXVariantDictionaryCell";
  dictionary_cell_class_definition.finalizer = quickjs_variant_cell_finalizer;
  JS_NewClass(runtime, g_quickjs_variant_cell_dictionary_class_id, &dictionary_cell_class_definition);
  JSValue dictionary_cell_prototype = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, dictionary_cell_prototype, "get", JS_NewCFunction(ctx, quickjs_variant_cell_get, "get", 1));
  JS_SetPropertyStr(ctx, dictionary_cell_prototype, "set", JS_NewCFunction(ctx, quickjs_variant_cell_set, "set", 2));
  JS_SetPropertyStr(ctx, dictionary_cell_prototype, "has", JS_NewCFunction(ctx, quickjs_variant_cell_has, "has", 1));
  JS_SetPropertyStr(ctx, dictionary_cell_prototype, "erase", JS_NewCFunction(ctx, quickjs_variant_cell_erase, "erase", 1));
  JS_SetPropertyStr(ctx, dictionary_cell_prototype, "entries", JS_NewCFunction(ctx, quickjs_variant_cell_entries, "entries", 0));
  JS_SetPropertyStr(ctx, dictionary_cell_prototype, "duplicate", JS_NewCFunction(ctx, quickjs_variant_cell_duplicate, "duplicate", 1));
  JS_SetPropertyStr(ctx, dictionary_cell_prototype, "snapshot", JS_NewCFunction(ctx, quickjs_variant_cell_snapshot, "snapshot", 0));
  JS_SetPropertyStr(ctx, dictionary_cell_prototype, "dispose", JS_NewCFunction(ctx, quickjs_variant_cell_dispose, "dispose", 0));
  JS_SetClassProto(ctx, g_quickjs_variant_cell_dictionary_class_id, dictionary_cell_prototype);
  g_quickjs_registered_runtimes.push_back(runtime);
  }
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  if (JS_IsFunction(ctx, created_native_object_getter)) {
    QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
    if (cache != nullptr) {
      JS_FreeValue(ctx, cache->installed_native_object_getter);
      cache->installed_native_object_getter = created_native_object_getter;
      created_native_object_getter = JS_UNDEFINED;
    }
  }
  JS_FreeValue(ctx, created_native_object_getter);
#if defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
  {
    QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
    if (cache != nullptr) {
      if (JS_IsObject(created_native_object_proto)) {
        JS_FreeValue(ctx, cache->native_object_proto);
        cache->native_object_proto = created_native_object_proto;
        created_native_object_proto = JS_UNDEFINED;
      }
      if (JS_IsFunction(ctx, created_call_by_id_fn)) {
        JS_FreeValue(ctx, cache->installed_call_by_id_fn);
        cache->installed_call_by_id_fn = created_call_by_id_fn;
        created_call_by_id_fn = JS_UNDEFINED;
      }
      if (JS_IsUndefined(cache->array_proto)) {
        capture_quickjs_numeric_emit_intrinsics(ctx, cache);
      }
    }
  }
  JS_FreeValue(ctx, created_call_by_id_fn);
  JS_FreeValue(ctx, created_native_object_proto);
#endif
#endif
}

struct QuickJsGeneratedClassRegistrationContext {
  JSContext *ctx = nullptr;
  JSValue namespace_object;
};

void register_quickjs_generated_class_constructor(
    const GodotTSXGeneratedTypedClassInfo &info,
    void *user_data) {
  QuickJsGeneratedClassRegistrationContext *context =
      static_cast<QuickJsGeneratedClassRegistrationContext *>(user_data);
  if (context == nullptr || context->ctx == nullptr || !info.constructible) {
    return;
  }

  JSValue constructor = JS_NewCFunction2(
      context->ctx,
      reinterpret_cast<JSCFunction *>(quickjs_typed_construct_godot_object),
      info.name,
      0,
      JS_CFUNC_constructor_magic,
      encode_quickjs_ctor_class_magic(info.class_id));
  JS_SetPropertyStr(context->ctx, context->namespace_object, info.name, constructor);
}

} // namespace

void register_typed_godot_bindings(JSContext *ctx, GodotTSXTypedBindingRegistry *registry) {
  ensure_generated_bindings_registered(registry);
  if (ctx == nullptr || registry == nullptr) {
    return;
  }

  reset_quickjs_variant_cell_debug_stats(JS_GetRuntime(ctx));
  ensure_quickjs_typed_array_intrinsics(ctx);
  ensure_quickjs_typed_class(ctx);
  remember_quickjs_context_registry(ctx, registry);

  JSValue global = JS_GetGlobalObject(ctx);
  JSValue typed_namespace = JS_NewObjectClass(ctx, g_quickjs_typed_godot_object_class_id);
  QuickJsTypedGodotObjectOpaque *namespace_opaque = new QuickJsTypedGodotObjectOpaque;
  namespace_opaque->registry = registry;
  JS_SetOpaque(typed_namespace, namespace_opaque);
  JS_SetPropertyStr(ctx, typed_namespace, "directNativeObjectInstances", JS_NewBool(ctx, false));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "wrap",
      JS_NewCFunction(ctx, quickjs_wrap_typed_godot_object, "wrap", 2));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "constructObject",
      JS_NewCFunction(ctx, quickjs_construct_typed_godot_object, "constructObject", 2));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "freeObject",
      JS_NewCFunction(ctx, quickjs_free_typed_godot_object, "freeObject", 1));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "queueFreeObject",
      JS_NewCFunction(ctx, quickjs_free_typed_godot_object, "queueFreeObject", 1));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "callSingletonTypedMethod",
      JS_NewCFunction(ctx, quickjs_call_singleton_typed_method, "callSingletonTypedMethod", 3));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "callStaticTypedMethod",
      JS_NewCFunction(ctx, quickjs_call_static_typed_method, "callStaticTypedMethod", 3));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "callUtilityFunction",
      JS_NewCFunction(ctx, quickjs_call_utility_function, "callUtilityFunction", 2));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "callBuiltinMethod",
      JS_NewCFunction(ctx, quickjs_call_builtin_typed_method, "callBuiltinMethod", 4));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "callStaticBuiltinMethod",
      JS_NewCFunction(ctx, quickjs_call_static_builtin_typed_method, "callStaticBuiltinMethod", 3));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "createCallableFromFunction",
      JS_NewCFunction(ctx, quickjs_create_callable_from_function, "createCallableFromFunction", 1));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "getParentClassId",
      JS_NewCFunction(ctx, quickjs_get_parent_class_id, "getParentClassId", 1));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "registerMathPrototypes",
      JS_NewCFunction(ctx, quickjs_register_math_prototypes, "registerMathPrototypes", 3));
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "installDirectClassPrototypes",
      JS_NewCFunction(ctx, quickjs_install_direct_class_prototypes, "installDirectClassPrototypes", 2));
#endif
  QuickJsGeneratedClassRegistrationContext class_registration;
  class_registration.ctx = ctx;
  class_registration.namespace_object = typed_namespace;
  visit_generated_godot_typed_classes(register_quickjs_generated_class_constructor, &class_registration);
  JS_SetPropertyStr(ctx, global, "__godottsxTypedGodot", typed_namespace);
  JS_FreeValue(ctx, global);
}

void invalidate_variant_cell_wrappers(JSRuntime *runtime, GodotTSXTypedBindingRegistry *registry) {
  (void)runtime;
  std::lock_guard<std::mutex> lock(g_quickjs_variant_cell_mutex);
  for (QuickJsVariantCellOpaque *opaque : g_quickjs_variant_cells) {
    if (opaque == nullptr || opaque->registry != registry) continue;
    if (!opaque->disposed && opaque->handle.is_valid()) {
      registry->variant_cells().release(opaque->handle);
    }
    opaque->disposed = true;
    opaque->registry = nullptr;
    opaque->release_queue.reset();
    opaque->variant_type = Variant::NIL;
  }
  g_quickjs_variant_cells.erase(
      std::remove_if(
          g_quickjs_variant_cells.begin(),
          g_quickjs_variant_cells.end(),
          [registry](QuickJsVariantCellOpaque *opaque) {
            return opaque == nullptr || opaque->registry == nullptr || opaque->registry == registry;
          }),
      g_quickjs_variant_cells.end());
}

void dispose_quickjs_typed_godot_bindings(JSRuntime *runtime, GodotTSXTypedBindingRegistry *registry) {
  if (registry != nullptr) {
    invalidate_quickjs_function_callables(registry);
    invalidate_variant_cell_wrappers(runtime, registry);
  }
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  if (runtime != nullptr) {
    g_quickjs_registered_runtimes.erase(
        std::remove(g_quickjs_registered_runtimes.begin(), g_quickjs_registered_runtimes.end(), runtime),
        g_quickjs_registered_runtimes.end());
  }
  if (registry != nullptr) {
    forget_quickjs_registry(registry);
    g_quickjs_bootstrapped_registries.erase(
        std::remove(g_quickjs_bootstrapped_registries.begin(), g_quickjs_bootstrapped_registries.end(), registry),
        g_quickjs_bootstrapped_registries.end());
  }
}

void dispose_quickjs_typed_array_intrinsics(JSContext *ctx) {
  if (ctx == nullptr) return;
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  g_quickjs_typed_array_intrinsic_caches.erase(
      std::remove_if(
          g_quickjs_typed_array_intrinsic_caches.begin(),
          g_quickjs_typed_array_intrinsic_caches.end(),
          [ctx](QuickJsTypedArrayIntrinsicCache &entry) {
            if (entry.context != ctx) return false;
            JS_FreeValue(ctx, entry.length_getter);
            entry.length_getter = JS_UNDEFINED;
            entry.context = nullptr;
            return true;
          }),
      g_quickjs_typed_array_intrinsic_caches.end());
  if (g_quickjs_last_math_proto_cache != nullptr && g_quickjs_last_math_proto_cache->context == ctx) {
    g_quickjs_last_math_proto_cache = nullptr;
  }
  g_quickjs_math_proto_caches.erase(
      std::remove_if(
          g_quickjs_math_proto_caches.begin(),
          g_quickjs_math_proto_caches.end(),
          [ctx](QuickJsMathProtoCache &entry) {
            if (entry.context != ctx) return false;
            JS_FreeValue(ctx, entry.vec2_proto);
            JS_FreeValue(ctx, entry.vec3_proto);
            JS_FreeValue(ctx, entry.color_proto);
            JS_FreeValue(ctx, entry.str_vector2);
            JS_FreeValue(ctx, entry.str_vector3);
            JS_FreeValue(ctx, entry.str_color);
            JS_FreeValue(ctx, entry.tmpl_vec2);
            JS_FreeValue(ctx, entry.tmpl_vec3);
            JS_FreeValue(ctx, entry.tmpl_color);
            JS_FreeValue(ctx, entry.wrap_native_fn);
            JS_FreeValue(ctx, entry.resolve_ctor_fn);
            JS_FreeValue(ctx, entry.typed_godot_object_proto);
            JS_FreeValue(ctx, entry.orig_to_native_typed_object_fn);
            JS_FreeValue(ctx, entry.installed_native_object_getter);
            JS_FreeValue(ctx, entry.fallback_emit_signal_fn);
            JS_FreeValue(ctx, entry.installed_fast_emit_signal_fn);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
            JS_FreeValue(ctx, entry.native_object_proto);
            JS_FreeValue(ctx, entry.orig_typed_godot_object_proto);
            JS_FreeValue(ctx, entry.orig_object_proto);
            JS_FreeValue(ctx, entry.orig_fallback_emit_signal_fn);
            JS_FreeValue(ctx, entry.orig_get_direct_native_object_fn);
            JS_FreeValue(ctx, entry.orig_call_direct_typed_method_fn);
            JS_FreeValue(ctx, entry.orig_call_typed_method_fn);
            JS_FreeValue(ctx, entry.installed_call_by_id_fn);
            JS_FreeValue(ctx, entry.typed_godot_object_ctor);
            JS_FreeValue(ctx, entry.orig_vec2_proto);
            JS_FreeValue(ctx, entry.orig_vec3_proto);
            JS_FreeValue(ctx, entry.orig_color_proto);
            JS_FreeValue(ctx, entry.vec2_ctor);
            JS_FreeValue(ctx, entry.vec3_ctor);
            JS_FreeValue(ctx, entry.color_ctor);
            JS_FreeValue(ctx, entry.array_proto);
            JS_FreeValue(ctx, entry.orig_array_map_fn);
            JS_FreeValue(ctx, entry.orig_array_iterator_fn);
            JS_FreeValue(ctx, entry.array_iterator_proto);
            JS_FreeValue(ctx, entry.orig_array_iterator_next_fn);
            JS_FreeValue(ctx, entry.array_ctor);
            JS_FreeValue(ctx, entry.orig_array_species_getter);
            JS_FreeValue(ctx, entry.fn_proto);
            JS_FreeValue(ctx, entry.orig_fn_has_instance_fn);
            entry.numeric_direct_proto_captured = false;
            entry.numeric_math_protos_captured = false;
            entry.numeric_emit_tainted = false;
#endif
            for (JSValue &p : entry.direct_class_protos_low) {
              JS_FreeValue(ctx, p);
              p = JS_UNDEFINED;
            }
            for (auto &kv : entry.direct_class_protos_ext) {
              JS_FreeValue(ctx, kv.second);
            }
            entry.direct_class_protos_ext.clear();
            for (JSValue &gfn : entry.fallback_prop_getters) {
              JS_FreeValue(ctx, gfn);
              gfn = JS_UNDEFINED;
            }
            for (JSValue &sfn : entry.fallback_prop_setters) {
              JS_FreeValue(ctx, sfn);
              sfn = JS_UNDEFINED;
            }
            for (JSValue &gfn : entry.installed_fast_prop_getters) {
              JS_FreeValue(ctx, gfn);
              gfn = JS_UNDEFINED;
            }
            for (JSValue &sfn : entry.installed_fast_prop_setters) {
              JS_FreeValue(ctx, sfn);
              sfn = JS_UNDEFINED;
            }
            entry.direct_native_proto_enabled = false;
            if (entry.atom_x != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_x);
            if (entry.atom_y != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_y);
            if (entry.atom_z != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_z);
            if (entry.atom_w != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_w);
            if (entry.atom_r != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_r);
            if (entry.atom_g != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_g);
            if (entry.atom_b != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_b);
            if (entry.atom_a != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_a);
            if (entry.atom_godot_type != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_godot_type);
            if (entry.atom_native_object != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_native_object);
            if (entry.atom_to_godot_variant != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_to_godot_variant);
            if (entry.atom_to_native_typed_object != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_to_native_typed_object);
            if (entry.atom_native_variant_marker != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_native_variant_marker);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH && \
    defined(GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT) && GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT
            if (entry.atom_get_direct_native_object != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_get_direct_native_object);
            if (entry.atom_call_direct_typed_method != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_call_direct_typed_method);
            if (entry.atom_call_typed_method != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_call_typed_method);
            if (entry.atom_call_by_id != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_call_by_id);
            if (entry.atom_map != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_map);
            if (entry.atom_constructor != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_constructor);
            if (entry.atom_next != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_next);
            if (entry.atom_symbol_iterator != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_symbol_iterator);
            if (entry.atom_symbol_species != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_symbol_species);
            if (entry.atom_symbol_has_instance != JS_ATOM_NULL) JS_FreeAtom(ctx, entry.atom_symbol_has_instance);
#endif
            entry.context = nullptr;
            return true;
          }),
      g_quickjs_math_proto_caches.end());
}

void set_quickjs_colocated_signal_hook(QuickJsColocatedSignalHook hook) {
  g_quickjs_colocated_signal_hook = hook;
}

void set_quickjs_colocated_object_disposed_hook(QuickJsColocatedObjectDisposedHook hook) {
  g_quickjs_colocated_object_disposed_hook = hook;
}

JSValue quickjs_make_typed_godot_object_wrapper(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle) {
  return make_quickjs_typed_godot_object(ctx, registry, class_id, object_handle, owns_handle);
}

JSValue quickjs_variant_to_js_value(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value) {
  JSValue js_val = variant_to_quickjs_value(ctx, registry, value);
  if (JS_IsObject(js_val)) {
    QuickJsTypedGodotObjectOpaque *op =
        static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(js_val, g_quickjs_typed_godot_object_class_id));
    if (op != nullptr && op->object_handle != 0) {
      QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
      if (cache != nullptr && !cache->direct_native_proto_enabled &&
          JS_IsFunction(ctx, cache->wrap_native_fn)) {
        JSValue wargs[2] = { js_val, JS_NewUint32(ctx, op->class_id) };
        JSValue wrapped = JS_Call(ctx, cache->wrap_native_fn, JS_UNDEFINED, 2, wargs);
        if (!JS_IsException(wrapped) && JS_IsObject(wrapped)) {
          JS_FreeValue(ctx, js_val);
          return wrapped;
        }
        if (JS_IsException(wrapped)) clear_quickjs_pending_exception(ctx);
        else JS_FreeValue(ctx, wrapped);
      }
    }
  }
  return js_val;
}

QuickJsUnwrapStatus quickjs_pin_typed_godot_object(
    JSContext *ctx,
    JSValueConst value,
    QuickJsPinnedTypedObject &out_pin) {
  out_pin.reset();
  if (!JS_IsObject(value) || g_quickjs_typed_godot_object_class_id == 0) {
    return QuickJsUnwrapStatus::NOT_TYPED_OBJECT;
  }
  QuickJsTypedGodotObjectOpaque *direct =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(value, g_quickjs_typed_godot_object_class_id));
  if (direct != nullptr) {
    if (direct->object_handle == 0) {
      return QuickJsUnwrapStatus::DISPOSED;
    }
    out_pin.ctx = ctx;
    out_pin.kept_value = ctx != nullptr ? JS_DupValue(ctx, value) : JS_UNDEFINED;
    out_pin.opaque = direct;
    out_pin.class_id = direct->class_id;
    out_pin.object_handle = direct->object_handle;
    return QuickJsUnwrapStatus::OK;
  }
  if (ctx != nullptr) {
    QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
    JSValue inner = (cache != nullptr && cache->atom_native_object != JS_ATOM_NULL)
        ? JS_GetProperty(ctx, value, cache->atom_native_object)
        : JS_GetPropertyStr(ctx, value, "nativeObject");
    if (JS_IsException(inner)) {
      return QuickJsUnwrapStatus::EXCEPTION;
    }
    if (JS_IsObject(inner)) {
      QuickJsTypedGodotObjectOpaque *wrapped =
          static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(inner, g_quickjs_typed_godot_object_class_id));
      if (wrapped != nullptr) {
        if (wrapped->object_handle == 0) {
          JS_FreeValue(ctx, inner);
          return QuickJsUnwrapStatus::DISPOSED;
        }
        out_pin.ctx = ctx;
        out_pin.kept_value = inner;
        out_pin.opaque = wrapped;
        out_pin.class_id = wrapped->class_id;
        out_pin.object_handle = wrapped->object_handle;
        return QuickJsUnwrapStatus::OK;
      }
    }
    JS_FreeValue(ctx, inner);
  }
  return QuickJsUnwrapStatus::NOT_TYPED_OBJECT;
}

bool quickjs_peek_direct_typed_godot_object(
    JSValueConst value,
    uint32_t &out_class_id,
    uint64_t &out_handle) {
  out_class_id = 0;
  out_handle = 0;
  if (!JS_IsObject(value) || JS_IsProxy(value) || g_quickjs_typed_godot_object_class_id == 0) {
    return false;
  }
  QuickJsTypedGodotObjectOpaque *direct =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(value, g_quickjs_typed_godot_object_class_id));
  if (direct == nullptr || direct->object_handle == 0 || direct->registry == nullptr) {
    return false;
  }
  if (direct->registry->resolve_object_ptr(direct->object_handle, direct->class_id) == nullptr) {
    return false;
  }
  out_class_id = direct->class_id;
  out_handle = direct->object_handle;
  return true;
}

bool quickjs_is_trusted_fast_prop_accessor(
    JSContext *ctx,
    JSValueConst declaring_proto,
    const char *prop_name,
    JSValueConst live_getter,
    JSValueConst live_setter,
    JSValueConst expected_orig_getter,
    JSValueConst expected_orig_setter,
    bool require_setter) {
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM) && GODOTTSX_COLOCATED_QJS_FAST_PATH
  if (ctx == nullptr || prop_name == nullptr || !JS_IsObject(declaring_proto)) {
    return false;
  }
  QuickJsMathProtoCache *cache = ensure_quickjs_math_proto_cache(ctx);
  if (cache == nullptr || !cache->direct_native_proto_enabled) {
    return false;
  }
  for (int i = 0; i < kQuickJsFastPropSlotCount; ++i) {
    const QuickJsFastPropSlotSpec &spec = kQuickJsFastPropSlots[i];
    if (std::strcmp(spec.js_name, prop_name) != 0) {
      continue;
    }
    JSValueConst cached_proto = JS_UNDEFINED;
    if (spec.class_id >= kQuickJsDirectClassProtoLowBase &&
        spec.class_id < kQuickJsDirectClassProtoLowBase + kQuickJsDirectClassProtoLowCount) {
      cached_proto = cache->direct_class_protos_low[spec.class_id - kQuickJsDirectClassProtoLowBase];
    } else {
      auto it = cache->direct_class_protos_ext.find(spec.class_id);
      if (it != cache->direct_class_protos_ext.end()) {
        cached_proto = it->second;
      }
    }
    if (!JS_IsObject(cached_proto) || !quickjs_is_same_js_object(cached_proto, declaring_proto)) {
      continue;
    }
    const bool get_ok = !JS_IsFunction(ctx, expected_orig_getter) ||
        quickjs_is_same_js_object(live_getter, expected_orig_getter) ||
        (quickjs_is_same_js_object(live_getter, cache->installed_fast_prop_getters[i]) &&
         quickjs_is_same_js_object(cache->fallback_prop_getters[i], expected_orig_getter));
    const bool set_ok = !require_setter ||
        (JS_IsFunction(ctx, expected_orig_setter) &&
         (quickjs_is_same_js_object(live_setter, expected_orig_setter) ||
          (quickjs_is_same_js_object(live_setter, cache->installed_fast_prop_setters[i]) &&
           quickjs_is_same_js_object(cache->fallback_prop_setters[i], expected_orig_setter))));
    return get_ok && set_ok;
  }
  return false;
#else
  (void)ctx;
  (void)declaring_proto;
  (void)prop_name;
  (void)live_getter;
  (void)live_setter;
  (void)expected_orig_getter;
  (void)expected_orig_setter;
  (void)require_setter;
  return false;
#endif
}

Dictionary get_quickjs_variant_cell_debug_stats(JSRuntime *runtime) {
  Dictionary result;
  std::lock_guard<std::mutex> lock(g_quickjs_variant_cell_debug_stats_mutex);
  const QuickJsVariantCellDebugStats &stats = quickjs_variant_cell_debug_stats_locked(runtime);
  result["resetEpoch"] = int64_t(stats.reset_epoch);
  result["nativeCellCreateCount"] = int64_t(stats.native_cell_create_count);
  result["wrapperAllocationCount"] = int64_t(stats.wrapper_allocation_count);
  result["identityLookupCount"] = int64_t(stats.identity_lookup_count);
  result["identityComparisonCount"] = int64_t(stats.identity_comparison_count);
  return result;
}

} // namespace godot
