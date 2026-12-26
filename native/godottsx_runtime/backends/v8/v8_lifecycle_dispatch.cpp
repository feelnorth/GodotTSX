#include "v8_runtime_internal.h"
#include "../../core/godottsx_bundle_crypto.h"
#if GODOTTSX_SHIPPING
#include "v8_shipping_kernels_enc.inc"
#endif

#include <godot_cpp/classes/input.hpp>
#include <godot_cpp/godot.hpp>

#include <chrono>
#include <cmath>
#include <unordered_map>

#if defined(_WIN32)
extern "C" __declspec(dllimport) void __stdcall GetSystemTimeAsFileTime(void *lpSystemTimeAsFileTime);
#endif

namespace godot {

#if defined(GODOTTSX_WITH_V8)
namespace {
_FORCE_INLINE_ bool v8_explicit_microtasks_pending(v8::Isolate *iso, v8::Local<v8::Context> ctx) noexcept {
#if GODOTTSX_NATIVE_CALL_SPEED
  return iso != nullptr && iso->GetMicrotasksPolicy() == v8::MicrotasksPolicy::kExplicit &&
      v8_microtask_queue_has_pending_fast(ctx->GetMicrotaskQueue());
#else
  (void)iso; (void)ctx; return false;
#endif
}
} // namespace
#endif

#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

namespace {

std::atomic<uint32_t> g_next_registered_dispatch_id{1};

inline uint32_t pack_pending_dbg_state(int32_t dbg_slot, uint32_t dbg_method) noexcept {
  if (dbg_slot < 0 || uint32_t(dbg_slot) >= 65535u) return 0u;
  return ((static_cast<uint32_t>(dbg_slot) + 1u) & 0xFFFFu) | (dbg_method << 16);
}

bool fast_own_data_property(
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    v8::Local<v8::String> key,
    v8::Local<v8::Value> &out) {
  if (object.IsEmpty() || object->IsProxy() || object->HasNamedLookupInterceptor()) return false;
  if (object->HasRealNamedCallbackProperty(context, key).FromMaybe(true)) return false;
  if (!object->HasRealNamedProperty(context, key).FromMaybe(false)) return false;
  return object->Get(context, key).ToLocal(&out);
}

bool try_extract_ascii_128(const String &text, uint8_t (&ascii)[128], int &out_len) noexcept {
  const int64_t len = text.length();
  if (len <= 0 || len > 128) return false;
  const char32_t *src = text.ptr();
  for (int64_t i = 0; i < len; ++i) {
    const char32_t c = src[i];
    if (c == 0 || c >= 0x80) return false;
    ascii[i] = static_cast<uint8_t>(c);
  }
  out_len = static_cast<int>(len);
  return true;
}

v8::Local<v8::String> fast_make_v8_string_ascii_or_utf8(v8::Isolate *isolate, const String &text) {
  if (text.length() == 0) return v8::String::Empty(isolate);
  uint8_t ascii[128];
  int ascii_len = 0;
  v8::Local<v8::String> out;
  if (try_extract_ascii_128(text, ascii, ascii_len) &&
      v8::String::NewFromOneByte(isolate, ascii, v8::NewStringType::kNormal, ascii_len).ToLocal(&out)) {
    return out;
  }
  return make_v8_string(isolate, text);
}

v8::Local<v8::String> get_cached_meta_string(
    v8::Isolate *isolate, RegisteredLifecycleDispatch *dispatch, const String &text) {
  if (text.is_empty()) return v8::String::Empty(isolate);
  if (dispatch != nullptr) {
    const char32_t *text_ptr = text.ptr();
    for (const auto &slot : dispatch->meta_string_cache) {
      if (!slot.value.IsEmpty() && (slot.key.ptr() == text_ptr || slot.key == text)) {
        return slot.value.Get(isolate);
      }
    }
  }
  v8::Local<v8::String> created;
  uint8_t ascii[128];
  int ascii_len = 0;
  if (try_extract_ascii_128(text, ascii, ascii_len)) {
    (void)v8::String::NewFromOneByte(isolate, ascii, v8::NewStringType::kInternalized, ascii_len).ToLocal(&created);
  }
  if (created.IsEmpty()) created = fast_make_v8_string_ascii_or_utf8(isolate, text);
  if (dispatch != nullptr && !created.IsEmpty() && text.length() <= 256) {
    auto &slot = dispatch->meta_string_cache[dispatch->next_meta_string_slot];
    slot.key = text;
    slot.value.Reset(isolate, created);
    dispatch->next_meta_string_slot = (dispatch->next_meta_string_slot + 1) & (dispatch->meta_string_cache.size() - 1);
  }
  return created;
}

v8::Local<v8::String> get_event_type_v8_string(
    v8::Isolate *isolate,
    RegisteredLifecycleDispatch *dispatch,
    uint32_t method_id,
    const String &fallback_event_type) {
  if (dispatch != nullptr) {
    switch (method_id) {
      case 1:
        if (!dispatch->ev_v8_start.IsEmpty()) return dispatch->ev_v8_start.Get(isolate);
        break;
      case 2:
        if (!dispatch->ev_v8_update.IsEmpty()) return dispatch->ev_v8_update.Get(isolate);
        break;
      case 3:
        if (!dispatch->ev_v8_physics_update.IsEmpty()) return dispatch->ev_v8_physics_update.Get(isolate);
        break;
      case 5:
        if (!dispatch->ev_v8_dispose.IsEmpty()) return dispatch->ev_v8_dispose.Get(isolate);
        break;
      case 6:
        if (!dispatch->ev_v8_enter_tree.IsEmpty()) return dispatch->ev_v8_enter_tree.Get(isolate);
        break;
      default:
        break;
    }
  }
  return get_cached_meta_string(isolate, dispatch, fallback_event_type);
}

uint16_t ingest_exported_class_spec_tuple(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    uint32_t cur_epoch,
    v8::Local<v8::Array> tuple,
    const String *known_class_name = nullptr) {
  if (dispatch == nullptr || tuple.IsEmpty() || tuple->Length() < 6) {
    return 0xFFFFu;
  }
  v8::Local<v8::Value> v_name, v_slot, v_hookless, v_reg_hk, v_upd, v_exit;
  if (!tuple->Get(local_context, 0).ToLocal(&v_name) || !v_name->IsString() ||
      !tuple->Get(local_context, 1).ToLocal(&v_slot) || !v_slot->IsUint32() ||
      !tuple->Get(local_context, 2).ToLocal(&v_hookless) || !v_hookless->IsBoolean() ||
      !tuple->Get(local_context, 3).ToLocal(&v_reg_hk) ||
      !tuple->Get(local_context, 4).ToLocal(&v_upd) ||
      !tuple->Get(local_context, 5).ToLocal(&v_exit)) {
    return 0xFFFFu;
  }
  const uint32_t cls_slot = v_slot.As<v8::Uint32>()->Value();
  if (cls_slot >= 64u) {
    return 0xFFFFu;
  }
  if (cls_slot >= dispatch->script_classes.size()) {
    dispatch->script_classes.resize(cls_slot + 1u);
  }
  auto &sc = dispatch->script_classes[cls_slot];
  sc.class_name = known_class_name != nullptr
      ? *known_class_name
      : read_v8_primitive_string(v8_isolate, v_name.As<v8::String>());
  sc.verified_epoch = cur_epoch;
  sc.is_hookless = v_hookless->BooleanValue(v8_isolate);
  sc.clear_persistent_locals();
  if (v_reg_hk->IsFunction()) sc.spec_register_hookless.Reset(v8_isolate, v_reg_hk.As<v8::Function>());
  else sc.spec_register_hookless.Reset();
  if (v_upd->IsFunction()) sc.spec_hot_update.Reset(v8_isolate, v_upd.As<v8::Function>());
  else sc.spec_hot_update.Reset();
  if (v_exit->IsFunction()) sc.spec_hot_exit.Reset(v8_isolate, v_exit.As<v8::Function>());
  else sc.spec_hot_exit.Reset();
  v8::Local<v8::Value> v_phys;
  if (tuple->Length() >= 7 && tuple->Get(local_context, 6).ToLocal(&v_phys) && v_phys->IsFunction()) {
    sc.spec_hot_physics.Reset(v8_isolate, v_phys.As<v8::Function>());
  } else {
    sc.spec_hot_physics.Reset();
  }
  return static_cast<uint16_t>(cls_slot);
}

uint16_t find_script_class_slot(
    const RegisteredLifecycleDispatch *dispatch,
    const String &class_name) noexcept {
  if (dispatch == nullptr || class_name.is_empty()) {
    return 0xFFFFu;
  }
  const char32_t *ptr = class_name.ptr();
  const size_t n = dispatch->script_classes.size();
  for (size_t i = 0; i < n; ++i) {
    const auto &sc = dispatch->script_classes[i];
    if (!sc.class_name.is_empty() &&
        (sc.class_name.ptr() == ptr || sc.class_name == class_name)) {
      return static_cast<uint16_t>(i);
    }
  }
  return 0xFFFFu;
}

uint16_t query_and_ingest_script_class_slot(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    uint32_t cur_epoch,
    const String &class_name,
    v8::Local<v8::String> v8_class_name) {
  if (dispatch == nullptr || dispatch->query_class_dispatch_spec.IsEmpty() || v8_class_name.IsEmpty()) {
    return 0xFFFFu;
  }
  v8::TryCatch q_tc(v8_isolate);
  v8::Local<v8::Value> q_arg = v8_class_name;
  v8::Local<v8::Value> q_res;
  if (!dispatch->query_class_dispatch_spec.Get(v8_isolate)
           ->Call(local_context, v8::Undefined(v8_isolate), 1, &q_arg)
           .ToLocal(&q_res) ||
      !q_res->IsArray()) {
    return 0xFFFFu;
  }
  const uint16_t cls_slot = ingest_exported_class_spec_tuple(
      v8_isolate, local_context, dispatch, cur_epoch, q_res.As<v8::Array>(), &class_name);
  if (cls_slot < dispatch->script_classes.size()) {
    dispatch->script_classes[cls_slot].dynamic_probed = true;
  }
  return cls_slot;
}

bool ensure_fast_host_meta_bound(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard = nullptr) {
  if (dispatch == nullptr || dispatch->bind_host_meta.IsEmpty()) {
    return false;
  }
  if (dispatch->host_meta_cached) {
    return true;
  }
  const auto global = local_context->Global();
  v8::Local<v8::Value> host_val;
  if (!fast_own_data_property(local_context, global, dispatch->key_host.Get(v8_isolate), host_val) ||
      !host_val->IsObject() || host_val->IsProxy()) {
    return false;
  }
  const auto host = host_val.As<v8::Object>();
  if (host->IsApiWrapper() || host->HasNamedLookupInterceptor() || host->HasIndexedLookupInterceptor()) {
    return false;
  }
  const auto frozen_own_data = [&](v8::Local<v8::Object> obj,
                                   v8::Local<v8::String> key,
                                   v8::Local<v8::Value> &out) -> bool {
    v8::PropertyAttribute attrs = v8::None;
    return obj->GetRealNamedPropertyAttributes(local_context, key).To(&attrs) &&
        (attrs & v8::ReadOnly) != 0 && (attrs & v8::DontDelete) != 0 &&
        fast_own_data_property(local_context, obj, key, out);
  };
  v8::Local<v8::Value> meta_val;
  if (!frozen_own_data(host, dispatch->key_fast_meta.Get(v8_isolate), meta_val) ||
      !meta_val->IsObject() || meta_val->IsProxy()) {
    return false;
  }
  const auto meta = meta_val.As<v8::Object>();
  if (meta->IsApiWrapper() || meta->HasNamedLookupInterceptor() || meta->HasIndexedLookupInterceptor()) {
    return false;
  }
  const auto non_intercepted_obj = [](v8::Local<v8::Value> v) -> bool {
    if (!v->IsObject() || v->IsProxy()) return false;
    const auto o = v.As<v8::Object>();
    return !o->IsApiWrapper() && !o->HasNamedLookupInterceptor() && !o->HasIndexedLookupInterceptor();
  };
  v8::Local<v8::Value> m_host_proto, m_instances, m_fn_proto, m_stock_call, m_map_proto;
  v8::Local<v8::Value> m_map_get, m_map_has, m_map_set, m_map_del;
  v8::Local<v8::Value> m_typed, m_native_typed, m_res_typed, m_reg_typed, m_unreg_typed, m_unreg_native;
  v8::Local<v8::Value> m_reg_ver, m_disp_ver, m_unreg_ver;
  if (!frozen_own_data(meta, dispatch->key_host_prototype.Get(v8_isolate), m_host_proto) ||
      !non_intercepted_obj(m_host_proto) ||
      !frozen_own_data(meta, dispatch->key_instances.Get(v8_isolate), m_instances) ||
      !m_instances->IsMap() || !non_intercepted_obj(m_instances) ||
      !frozen_own_data(meta, dispatch->key_lifecycle_fn_proto.Get(v8_isolate), m_fn_proto) ||
      !non_intercepted_obj(m_fn_proto) ||
      !frozen_own_data(meta, dispatch->key_stock_call.Get(v8_isolate), m_stock_call) ||
      !m_stock_call->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_lifecycle_map_proto.Get(v8_isolate), m_map_proto) ||
      !non_intercepted_obj(m_map_proto) ||
      !frozen_own_data(meta, dispatch->key_stock_map_get.Get(v8_isolate), m_map_get) ||
      !m_map_get->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_stock_map_has.Get(v8_isolate), m_map_has) ||
      !m_map_has->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_stock_map_set.Get(v8_isolate), m_map_set) ||
      !m_map_set->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_stock_map_delete.Get(v8_isolate), m_map_del) ||
      !m_map_del->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_stock_typed_lifecycle.Get(v8_isolate), m_typed) ||
      !m_typed->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_stock_native_typed_lifecycle.Get(v8_isolate), m_native_typed) ||
      !m_native_typed->IsFunction() || !non_intercepted_obj(m_native_typed) ||
      !frozen_own_data(meta, dispatch->key_stock_resume_typed.Get(v8_isolate), m_res_typed) ||
      !m_res_typed->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_stock_register_typed.Get(v8_isolate), m_reg_typed) ||
      !m_reg_typed->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_stock_unregister_typed.Get(v8_isolate), m_unreg_typed) ||
      !m_unreg_typed->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_stock_unregister_native_typed.Get(v8_isolate), m_unreg_native) ||
      !m_unreg_native->IsFunction() || !non_intercepted_obj(m_unreg_native) ||
      !frozen_own_data(meta, dispatch->key_register_verified.Get(v8_isolate), m_reg_ver) ||
      !m_reg_ver->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_dispatch_verified.Get(v8_isolate), m_disp_ver) ||
      !m_disp_ver->IsFunction() ||
      !frozen_own_data(meta, dispatch->key_unregister_verified.Get(v8_isolate), m_unreg_ver) ||
      !m_unreg_ver->IsFunction()) {
    return false;
  }
  if (dispatch->verified_console_entries.IsEmpty() &&
      guard != nullptr && guard->epoch_words != nullptr && guard->epoch_words[0] != 0 &&
      !global->IsProxy() && !global->HasNamedLookupInterceptor() &&
      !dispatch->object_prototype.IsEmpty() && !dispatch->array_prototype.IsEmpty() &&
      !dispatch->json_object.IsEmpty() && !dispatch->canonical_json_stringify.IsEmpty()) {
    const auto known_own_data = [&](v8::Local<v8::Object> obj,
                                    v8::Local<v8::String> key,
                                    v8::Local<v8::Value> &out) -> bool {
      return !obj->HasRealNamedCallbackProperty(local_context, key).FromMaybe(true) &&
          obj->HasRealNamedProperty(local_context, key).FromMaybe(false) &&
          obj->Get(local_context, key).ToLocal(&out);
    };
    const auto obj_proto = dispatch->object_prototype.Get(v8_isolate);
    const auto arr_proto = dispatch->array_prototype.Get(v8_isolate);
    const auto to_json_key = dispatch->key_to_json.Get(v8_isolate);
    const auto json_obj = dispatch->json_object.Get(v8_isolate);
    v8::Local<v8::Value> gt_val, cur_json, cur_stringify, entries_val;
    if (known_own_data(global, dispatch->key_global_this.Get(v8_isolate), gt_val) &&
        gt_val->StrictEquals(global) &&
        obj_proto->GetPrototype()->IsNull() &&
        arr_proto->GetPrototype()->StrictEquals(obj_proto) &&
        !obj_proto->HasRealNamedProperty(local_context, to_json_key).FromMaybe(true) &&
        !arr_proto->HasRealNamedProperty(local_context, to_json_key).FromMaybe(true) &&
        known_own_data(global, dispatch->key_json.Get(v8_isolate), cur_json) &&
        cur_json->StrictEquals(json_obj) &&
        !json_obj->IsProxy() && !json_obj->HasNamedLookupInterceptor() &&
        known_own_data(json_obj, dispatch->key_stringify.Get(v8_isolate), cur_stringify) &&
        cur_stringify->StrictEquals(dispatch->canonical_json_stringify.Get(v8_isolate)) &&
        known_own_data(global, dispatch->key_console_entries.Get(v8_isolate), entries_val) &&
        entries_val->IsArray()) {
      const auto arr = entries_val.As<v8::Array>();
      v8::PropertyAttribute len_attrs = v8::None;
      if (arr->Length() == 0 &&
          arr->GetPrototype()->StrictEquals(arr_proto) &&
          !arr->HasRealNamedProperty(local_context, to_json_key).FromMaybe(true) &&
          !arr->IsProxy() && !arr->IsApiWrapper() && arr->InternalFieldCount() == 0 &&
          !arr->HasNamedLookupInterceptor() && !arr->HasIndexedLookupInterceptor() &&
          arr->GetRealNamedPropertyAttributes(
              local_context, v8::String::NewFromUtf8Literal(v8_isolate, "length")).To(&len_attrs) &&
          (len_attrs & v8::ReadOnly) == 0) {
        dispatch->verified_console_entries.Reset(v8_isolate, arr);
        if (!dispatch->bind_console_array.IsEmpty()) {
          v8::Local<v8::Value> bind_arg = arr;
          v8::Local<v8::Value> spec_res;
          (void)dispatch->bind_console_array.Get(v8_isolate)
              ->Call(local_context, global, 1, &bind_arg)
              .ToLocal(&spec_res);
        }
        guard->epoch_words[2] = guard->epoch_words[0];
      }
    }
  }
  dispatch->clear_persistent_fallback_locals();
  for (auto &sc : dispatch->script_classes) {
    sc.class_name = String();
    sc.verified_epoch = 0;
    sc.is_hookless = false;
    sc.dynamic_probed = false;
    sc.clear_persistent_locals();
    sc.spec_register_hookless.Reset();
    sc.spec_hot_update.Reset();
    sc.spec_hot_physics.Reset();
    sc.spec_hot_exit.Reset();
  }
  dispatch->script_classes.clear();

  v8::Local<v8::Value> bind_argv[] = { host, meta };
  v8::Local<v8::Value> bind_res;
  if (!dispatch->bind_host_meta.Get(v8_isolate)->Call(local_context, global, 2, bind_argv).ToLocal(&bind_res)) {
    return false;
  }
  const uint32_t bound_epoch =
      (guard != nullptr && guard->epoch_words != nullptr) ? guard->epoch_words[0] : 0u;
  if (bind_res->IsArray()) {
    const auto specs_arr = bind_res.As<v8::Array>();
    const uint32_t count = std::min<uint32_t>(64u, specs_arr->Length());
    for (uint32_t i = 0; i < count; ++i) {
      v8::Local<v8::Value> item;
      if (specs_arr->Get(local_context, i).ToLocal(&item) && item->IsArray()) {
        (void)ingest_exported_class_spec_tuple(
            v8_isolate, local_context, dispatch, bound_epoch, item.As<v8::Array>());
      }
    }
  }
  dispatch->cached_host.Reset(v8_isolate, host);
  dispatch->cached_host_proto.Reset(v8_isolate, m_host_proto.As<v8::Object>());
  dispatch->cached_instances.Reset(v8_isolate, m_instances.As<v8::Map>());
  dispatch->cached_fn_proto.Reset(v8_isolate, m_fn_proto.As<v8::Object>());
  dispatch->cached_map_proto.Reset(v8_isolate, m_map_proto.As<v8::Object>());
  dispatch->cached_stock_reg_typed.Reset(v8_isolate, m_reg_typed);
  dispatch->cached_factories.Reset();
  dispatch->verified_register_epoch = 0;
  for (auto &rm : dispatch->reg_fast_mru) {
    rm.epoch = 0;
    rm.script_class_slot = 0xFFFFu;
  }
  dispatch->host_meta_cached = true;
  return true;
}

bool ensure_bound_and_base_no_callbacks(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    v8::Local<v8::Object> global,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard = nullptr) {
  if (dispatch == nullptr || dispatch->bind_host_meta.IsEmpty() || dispatch->promise_prototype.IsEmpty()) {
    return false;
  }
  if (global->HasRealNamedCallbackProperty(local_context, dispatch->key_host.Get(v8_isolate)).FromMaybe(true)) {
    return false;
  }
  if (!dispatch->host_meta_cached) {
    if (!ensure_fast_host_meta_bound(v8_isolate, local_context, dispatch, guard)) {
      return false;
    }
  } else {
    v8::Local<v8::Value> cur_host;
    if (!global->HasRealNamedProperty(local_context, dispatch->key_host.Get(v8_isolate)).FromMaybe(false) ||
        !global->Get(local_context, dispatch->key_host.Get(v8_isolate)).ToLocal(&cur_host)) {
      return false;
    }
    if (!cur_host->StrictEquals(dispatch->cached_host.Get(v8_isolate))) {
      dispatch->host_meta_cached = false;
      if (!ensure_fast_host_meta_bound(v8_isolate, local_context, dispatch, guard)) {
        return false;
      }
    }
  }
  const auto host = dispatch->cached_host.Get(v8_isolate);
  const auto instances = dispatch->cached_instances.Get(v8_isolate);
  const auto fn_proto = dispatch->cached_fn_proto.Get(v8_isolate);
  const auto map_proto = dispatch->cached_map_proto.Get(v8_isolate);
  const auto promise_proto = dispatch->promise_prototype.Get(v8_isolate);
  return !global->HasRealNamedCallbackProperty(local_context, dispatch->key_global_this.Get(v8_isolate)).FromMaybe(true) &&
      !host->HasRealNamedCallbackProperty(local_context, dispatch->key_instances.Get(v8_isolate)).FromMaybe(true) &&
      !fn_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_call.Get(v8_isolate)).FromMaybe(true) &&
      !promise_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_then.Get(v8_isolate)).FromMaybe(true) &&
      !instances->HasRealNamedCallbackProperty(local_context, dispatch->key_get.Get(v8_isolate)).FromMaybe(true) &&
      !instances->HasRealNamedCallbackProperty(local_context, dispatch->key_has.Get(v8_isolate)).FromMaybe(true) &&
      !instances->HasRealNamedCallbackProperty(local_context, dispatch->key_set.Get(v8_isolate)).FromMaybe(true) &&
      !instances->HasRealNamedCallbackProperty(local_context, dispatch->key_delete.Get(v8_isolate)).FromMaybe(true) &&
      !map_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_get.Get(v8_isolate)).FromMaybe(true) &&
      !map_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_has.Get(v8_isolate)).FromMaybe(true) &&
      !map_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_set.Get(v8_isolate)).FromMaybe(true) &&
      !map_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_delete.Get(v8_isolate)).FromMaybe(true);
}

bool verify_destroy_no_callbacks(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard);

bool verify_dispatch_no_callbacks(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard) {
  if (guard != nullptr && guard->epoch_words != nullptr &&
      dispatch != nullptr && dispatch->host_meta_cached &&
      guard->epoch_words[0] != 0 &&
      guard->epoch_words[0] == guard->epoch_words[1]) {
    return true;
  }
  const auto global = local_context->Global();
  if (!ensure_bound_and_base_no_callbacks(v8_isolate, local_context, global, dispatch, guard)) {
    if (guard != nullptr && guard->epoch_words != nullptr) guard->epoch_words[1] = 0;
    return false;
  }
  const auto host = dispatch->cached_host.Get(v8_isolate);
  const auto host_proto = dispatch->cached_host_proto.Get(v8_isolate);
#if !GODOTTSX_SHIPPING
  const auto debug_key = dispatch->key_debug_state.Get(v8_isolate);
#endif
  if (global->HasRealNamedCallbackProperty(local_context, dispatch->key_dispatch.Get(v8_isolate)).FromMaybe(true) ||
#if !GODOTTSX_SHIPPING
      global->HasRealNamedCallbackProperty(local_context, debug_key).FromMaybe(true) ||
#endif
      host->HasRealNamedCallbackProperty(local_context, dispatch->key_dispatch_typed.Get(v8_isolate)).FromMaybe(true) ||
      host->HasRealNamedCallbackProperty(local_context, dispatch->key_dispatch_native_typed.Get(v8_isolate)).FromMaybe(true) ||
      host->HasRealNamedCallbackProperty(local_context, dispatch->key_resume_typed.Get(v8_isolate)).FromMaybe(true) ||
      host_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_dispatch_typed.Get(v8_isolate)).FromMaybe(true) ||
      host_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_dispatch_native_typed.Get(v8_isolate)).FromMaybe(true) ||
      host_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_resume_typed.Get(v8_isolate)).FromMaybe(true)) {
    if (guard != nullptr && guard->epoch_words != nullptr) guard->epoch_words[1] = 0;
    return false;
  }
#if !GODOTTSX_SHIPPING
  const bool has_own_debug = global->HasRealNamedProperty(local_context, debug_key).FromMaybe(false);
  if (!has_own_debug) {
    if (!global->GetRealNamedPropertyAttributesInPrototypeChain(local_context, debug_key).IsNothing()) {
      if (guard != nullptr && guard->epoch_words != nullptr) guard->epoch_words[1] = 0;
      return false;
    }
  }
#endif
  if (guard != nullptr && guard->epoch_words != nullptr &&
      guard->epoch_words[0] != 0 &&
      dispatch->verified_destroy_epoch != guard->epoch_words[0]) {
    if (!global->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister.Get(v8_isolate)).FromMaybe(true) &&
        !global->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_by_handle.Get(v8_isolate)).FromMaybe(true) &&
        !host->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_typed.Get(v8_isolate)).FromMaybe(true) &&
        !host->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_native_typed.Get(v8_isolate)).FromMaybe(true) &&
        !host_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_typed.Get(v8_isolate)).FromMaybe(true) &&
        !host_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_native_typed.Get(v8_isolate)).FromMaybe(true)) {
      dispatch->verified_destroy_epoch = guard->epoch_words[0];
    }
  }
  return true;
}

bool verify_register_no_callbacks(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard,
    const String &class_name,
    v8::Local<v8::String> v8_class_name,
    bool &out_class_has_own_factory,
    uint16_t &out_script_class_slot) {
  out_class_has_own_factory = false;
  out_script_class_slot = 0xFFFFu;
  const char32_t *class_name_ptr = class_name.ptr();
  if (guard != nullptr && guard->epoch_words != nullptr &&
      dispatch->host_meta_cached &&
      guard->epoch_words[0] != 0 &&
      guard->epoch_words[0] == dispatch->verified_register_epoch &&
      !dispatch->cached_factories.IsEmpty()) {
    const uint32_t cur_epoch = dispatch->verified_register_epoch;
    for (const auto &slot : dispatch->verified_reg_classes) {
      if (slot.epoch == cur_epoch && !slot.name.IsEmpty() &&
          ((!slot.key.is_empty() && slot.key.ptr() == class_name_ptr) ||
           slot.name.Get(v8_isolate)->StrictEquals(v8_class_name))) {
        out_class_has_own_factory = true;
        out_script_class_slot = slot.script_class_slot;
        return true;
      }
    }
  }
  const auto global = local_context->Global();
  if (!dispatch->host_meta_cached &&
      !ensure_bound_and_base_no_callbacks(v8_isolate, local_context, global, dispatch, guard)) {
    dispatch->verified_register_epoch = 0;
    return false;
  }
  const auto host = dispatch->cached_host.Get(v8_isolate);
  const auto factories_key = dispatch->key_factories.Get(v8_isolate);
  const auto host_proto = dispatch->cached_host_proto.Get(v8_isolate);
  if (global->HasRealNamedCallbackProperty(local_context, dispatch->key_register.Get(v8_isolate)).FromMaybe(true) ||
      host->HasRealNamedCallbackProperty(local_context, dispatch->key_register_typed.Get(v8_isolate)).FromMaybe(true) ||
      host_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_register_typed.Get(v8_isolate)).FromMaybe(true) ||
      host->HasRealNamedCallbackProperty(local_context, factories_key).FromMaybe(true)) {
    dispatch->verified_register_epoch = 0;
    return false;
  }
  v8::Local<v8::Value> factories_val;
  if (!host->HasRealNamedProperty(local_context, factories_key).FromMaybe(false) ||
      !host->Get(local_context, factories_key).ToLocal(&factories_val) ||
      !factories_val->IsObject() || factories_val->IsProxy() || factories_val->IsFunction()) {
    dispatch->verified_register_epoch = 0;
    return false;
  }
  const auto factories = factories_val.As<v8::Object>();
  if (factories->IsApiWrapper() || factories->InternalFieldCount() != 0 ||
      factories->HasNamedLookupInterceptor() || factories->HasIndexedLookupInterceptor() ||
      factories->HasRealNamedCallbackProperty(local_context, v8_class_name).FromMaybe(true)) {
    dispatch->verified_register_epoch = 0;
    return false;
  }
  bool has_own_fn = false;
  if (factories->HasRealNamedProperty(local_context, v8_class_name).FromMaybe(false)) {
    v8::Local<v8::Value> fac_fn;
    if (factories->Get(local_context, v8_class_name).ToLocal(&fac_fn) && fac_fn->IsFunction()) {
      has_own_fn = true;
    }
  } else {
    if (!factories->GetRealNamedPropertyAttributesInPrototypeChain(local_context, v8_class_name).IsNothing()) {
      dispatch->verified_register_epoch = 0;
      return false;
    }
  }
  if (!dispatch->cached_factories.IsEmpty() &&
      !factories->StrictEquals(dispatch->cached_factories.Get(v8_isolate))) {
    for (auto &slot : dispatch->verified_reg_classes) {
      slot.key = String();
      slot.epoch = 0;
      slot.script_class_slot = 0xFFFFu;
    }
    for (auto &rm : dispatch->reg_fast_mru) {
      rm.epoch = 0;
      rm.script_class_slot = 0xFFFFu;
    }
  }
  dispatch->cached_factories.Reset(v8_isolate, factories);
  if (guard != nullptr && guard->epoch_words != nullptr && guard->epoch_words[0] != 0) {
    dispatch->verified_register_epoch = guard->epoch_words[0];
    if (dispatch->verified_destroy_epoch != guard->epoch_words[0]) {
      (void)verify_destroy_no_callbacks(v8_isolate, local_context, dispatch, guard);
    }
    if (has_own_fn) {
      out_class_has_own_factory = true;
      uint16_t cls_slot = find_script_class_slot(dispatch, class_name);
      if (cls_slot == 0xFFFFu) {
        cls_slot = query_and_ingest_script_class_slot(
            v8_isolate, local_context, dispatch, guard->epoch_words[0], class_name, v8_class_name);
      } else if (dispatch->script_classes[cls_slot].verified_epoch != guard->epoch_words[0]) {
        cls_slot = query_and_ingest_script_class_slot(
            v8_isolate, local_context, dispatch, guard->epoch_words[0], class_name, v8_class_name);
      }
      out_script_class_slot = cls_slot;
      bool updated = false;
      for (auto &slot : dispatch->verified_reg_classes) {
        if (!slot.name.IsEmpty() && slot.name.Get(v8_isolate)->StrictEquals(v8_class_name)) {
          slot.key = class_name;
          slot.epoch = guard->epoch_words[0];
          slot.script_class_slot = cls_slot;
          updated = true;
          break;
        }
      }
      if (!updated) {
        auto &dst = dispatch->verified_reg_classes[dispatch->next_verified_reg_class_slot];
        dst.key = class_name;
        dst.name.Reset(v8_isolate, v8_class_name);
        dst.epoch = guard->epoch_words[0];
        dst.script_class_slot = cls_slot;
        dispatch->next_verified_reg_class_slot =
            (dispatch->next_verified_reg_class_slot + 1) & (dispatch->verified_reg_classes.size() - 1);
      }
    }
  }
  return true;
}

bool verify_destroy_no_callbacks(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard) {
  if (guard != nullptr && guard->epoch_words != nullptr &&
      dispatch != nullptr && dispatch->host_meta_cached &&
      guard->epoch_words[0] != 0 &&
      guard->epoch_words[0] == dispatch->verified_destroy_epoch) {
    return true;
  }
  const auto global = local_context->Global();
  if (!ensure_bound_and_base_no_callbacks(v8_isolate, local_context, global, dispatch, guard)) {
    if (dispatch != nullptr) dispatch->verified_destroy_epoch = 0;
    return false;
  }
  const auto host = dispatch->cached_host.Get(v8_isolate);
  const auto host_proto = dispatch->cached_host_proto.Get(v8_isolate);
#if !GODOTTSX_SHIPPING
  const auto debug_key = dispatch->key_debug_state.Get(v8_isolate);
#endif
  bool ok = !global->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister.Get(v8_isolate)).FromMaybe(true) &&
      !global->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_by_handle.Get(v8_isolate)).FromMaybe(true) &&
#if !GODOTTSX_SHIPPING
      !global->HasRealNamedCallbackProperty(local_context, debug_key).FromMaybe(true) &&
#endif
      !host->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_typed.Get(v8_isolate)).FromMaybe(true) &&
      !host->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_native_typed.Get(v8_isolate)).FromMaybe(true) &&
      !host_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_typed.Get(v8_isolate)).FromMaybe(true) &&
      !host_proto->HasRealNamedCallbackProperty(local_context, dispatch->key_unregister_native_typed.Get(v8_isolate)).FromMaybe(true);
#if !GODOTTSX_SHIPPING
  if (ok && !global->HasRealNamedProperty(local_context, debug_key).FromMaybe(false)) {
    if (!global->GetRealNamedPropertyAttributesInPrototypeChain(local_context, debug_key).IsNothing()) {
      ok = false;
    }
  }
#endif
  if (ok) {
    if (dispatch != nullptr && guard != nullptr && guard->epoch_words != nullptr &&
        guard->epoch_words[0] != 0) {
      dispatch->verified_destroy_epoch = guard->epoch_words[0];
    }
  } else if (dispatch != nullptr) {
    dispatch->verified_destroy_epoch = 0;
  }
  return ok;
}

String extract_rejected_promise_message(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    v8::Local<v8::Value> rej) {
  if (rej.IsEmpty()) {
    return String();
  }
  if (rej->IsObject() && dispatch != nullptr && !dispatch->key_message.IsEmpty()) {
    v8::TryCatch msg_tc(v8_isolate);
    v8::Local<v8::Value> msg_val;
    if (rej.As<v8::Object>()->Get(local_context, dispatch->key_message.Get(v8_isolate)).ToLocal(&msg_val) &&
        msg_val->BooleanValue(v8_isolate)) {
      return v8_string_to_godot(v8_isolate, msg_val);
    }
  }
  return v8_string_to_godot(v8_isolate, rej);
}

} // namespace

v8::Local<v8::String> get_cached_dispatch_string(
    v8::Isolate *isolate,
    RegisteredLifecycleDispatch *dispatch,
    const String &text) {
  if (dispatch != nullptr) {
    const char32_t *text_ptr = text.ptr();
    for (const auto &slot : dispatch->string_cache) {
      if (!slot.value.IsEmpty() &&
          (slot.key.ptr() == text_ptr || slot.key == text)) {
        return slot.value.Get(isolate);
      }
    }
  }
  v8::Local<v8::String> created = fast_make_v8_string_ascii_or_utf8(isolate, text);
  if (dispatch != nullptr && !created.IsEmpty() && text.length() <= 128) {
    auto &slot = dispatch->string_cache[dispatch->next_string_slot];
    slot.key = text;
    slot.value.Reset(isolate, created);
    dispatch->next_string_slot =
        (dispatch->next_string_slot + 1) & (dispatch->string_cache.size() - 1);
  }
  return created;
}

void flush_pending_hookless_state_in_scope(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard,
    bool flush_debug_state) {
  if (guard != nullptr) {
    guard->invalidate_hookless_snapshot();
  }
  if (dispatch == nullptr || dispatch->flush_deferred.IsEmpty()) {
    return;
  }
  const bool has_deferred_slots = dispatch->has_deferred_destroys();
  const int32_t dbg_slot = dispatch->pending_debug_state_slot;
  const uint32_t dbg_method = dispatch->pending_debug_state_method;
  dispatch->pending_debug_state_slot = -1;
  dispatch->pending_debug_state_method = 0;
#if GODOTTSX_SHIPPING
  flush_debug_state = false;
  (void)dbg_slot;
  (void)dbg_method;
#endif
  if (!has_deferred_slots && (!flush_debug_state || dbg_slot < 0)) {
    return;
  }
  v8::TryCatch flush_tc(v8_isolate);
  const auto global = local_context->Global();
#if !GODOTTSX_SHIPPING
  if (flush_debug_state && dbg_slot >= 0 && uint32_t(dbg_slot) < dispatch->hot_slots.size() &&
      uint32_t(dbg_slot) < 65535u &&
      dispatch->hot_slots[size_t(dbg_slot)].has_js_slot_strings &&
      !global->HasRealNamedCallbackProperty(
          local_context, dispatch->key_debug_state.Get(v8_isolate)).FromMaybe(true)) {
    const uint32_t dbg_packed = pack_pending_dbg_state(dbg_slot, dbg_method);
    v8::Local<v8::Value> arg = v8::Integer::NewFromUnsigned(v8_isolate, dbg_packed);
    (void)dispatch->flush_deferred.Get(v8_isolate)->Call(local_context, global, 1, &arg);
    dispatch->reclaim_flushed_hot_slots();
    return;
  }
#endif
  if (has_deferred_slots) {
    (void)dispatch->flush_deferred.Get(v8_isolate)->Call(local_context, global, 0, nullptr);
    dispatch->reclaim_flushed_hot_slots();
  }
}

v8::MaybeLocal<v8::Value> own_lifecycle_data(
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    v8::Local<v8::String> name) {
  v8::Local<v8::Value> descriptor;
  if (!object->GetOwnPropertyDescriptor(context, name).ToLocal(&descriptor) || !descriptor->IsObject()) return {};
  const auto data = descriptor.As<v8::Object>();
  const auto value = v8::String::NewFromUtf8Literal(context->GetIsolate(), "value");
  if (!data->HasOwnProperty(context, value).FromMaybe(false)) return {};
  return data->Get(context, value);
}

v8::MaybeLocal<v8::Value> registered_lifecycle_entry(v8::Local<v8::Context> context) {
  auto *isolate = context->GetIsolate();
  const auto global = context->Global();
  v8::Local<v8::Value> global_this;
  v8::Local<v8::Value> host;
  JSB_SCOPED_OBF_STR(k_beh_host, "__godottsxNativeBehaviourHost", 0x57a2b301u);
  JSB_SCOPED_OBF_STR(k_disp_reg_lc, "__godottsxDispatchRegisteredLifecycleV1", 0x57a2b302u);
  if (!own_lifecycle_data(context, global, v8::String::NewFromUtf8Literal(isolate, "globalThis")).ToLocal(&global_this) ||
      !global_this->StrictEquals(global) ||
      !own_lifecycle_data(context, global, v8::String::NewFromUtf8(isolate, k_beh_host.c_str()).ToLocalChecked()).ToLocal(&host) ||
      !host->IsObject() || host->IsProxy()) return {};
  const auto receiver = host.As<v8::Object>();
  if (receiver->IsApiWrapper() || receiver->HasNamedLookupInterceptor() || receiver->HasIndexedLookupInterceptor()) return {};
  return own_lifecycle_data(context, receiver,
      v8::String::NewFromUtf8(isolate, k_disp_reg_lc.c_str()).ToLocalChecked());
}

bool prepare_registered_lifecycle_arguments(
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    V8TypedObjectArena *arena,
    const Dictionary &payload,
    v8::Local<v8::Value> *argv,
    v8::Local<v8::Object> &owner_wrapper) {
  if (registry == nullptr || arena == nullptr || !arena->is_owner_thread()) return false;
  auto *isolate = context->GetIsolate();
  const int64_t method = int64_t(payload.get("methodId", 0));
  const Array args = payload["args"];
  if (method == 1 || method == 5) {
    if (!args.is_empty()) return false;
  } else if (method == 2 || method == 3) {
    if (args.size() != 1 || (Variant(args[0]).get_type() != Variant::INT && Variant(args[0]).get_type() != Variant::FLOAT)) return false;
  } else {
    return false;
  }

  const Variant source_lines = payload.get("sourceMemberLines", Variant());
  if (source_lines.get_type() != Variant::NIL) {
    if (source_lines.get_type() != Variant::DICTIONARY) return false;
    const Dictionary lines = source_lines;
    const Array keys = lines.keys();
    for (int64_t index = 0; index < keys.size(); ++index) {
      const Variant key = keys[index];
      if ((key.get_type() != Variant::STRING && key.get_type() != Variant::STRING_NAME) ||
          Variant(lines[key]).get_type() != Variant::INT) return false;
    }
  }

  const Variant owner_value = payload.get("object", Variant());
  if (owner_value.get_type() != Variant::DICTIONARY) return false;
  const Dictionary owner = owner_value;
  const Variant marker = owner.get(JSB_OBF_GD_STR("__godottsxBackendTypedObjectRef", 0x31a2b306u), Variant());
  const Variant class_id_value = owner.get(JSB_OBF_GD_STR("typedClassId", 0x31a2b304u), Variant());
  const Variant handle_value = owner.get(JSB_OBF_GD_STR("typedObjectHandle", 0x31a2b305u), Variant());
  if (marker.get_type() != Variant::BOOL || !bool(marker) ||
      class_id_value.get_type() != Variant::INT || handle_value.get_type() != Variant::INT) return false;
  const int64_t class_id = int64_t(class_id_value);
  const int64_t handle = int64_t(handle_value);
  if (class_id <= 0 || class_id > UINT32_MAX || handle <= 0 || handle > INT64_C(9007199254740991)) return false;

  size_t visited = 0;
  if (!make_script_instance_data(isolate, context, args, false, 0, visited).ToLocal(&argv[3])) return false;
  JSB_SCOPED_OBF_STR(mk_str, "__godottsxBackendTypedObjectRef", 0x31a2b306u);
  const auto marker_key = v8::String::NewFromUtf8(isolate, mk_str.c_str()).ToLocalChecked();
  const auto object_prototype = v8::Object::New(isolate)->GetPrototype();
  const auto array_prototype = argv[3].As<v8::Object>()->GetPrototype();
  // The full scanner looks for an inherited marker even on plain data and arrays.
  if (!object_prototype->IsObject() || object_prototype->IsProxy() ||
      !array_prototype->IsObject() || array_prototype->IsProxy() ||
      !object_prototype.As<v8::Object>()->GetPrototype()->IsNull() ||
      !array_prototype.As<v8::Object>()->GetPrototype()->StrictEquals(object_prototype) ||
      object_prototype.As<v8::Object>()->HasOwnProperty(context, marker_key).FromMaybe(true) ||
      array_prototype.As<v8::Object>()->HasOwnProperty(context, marker_key).FromMaybe(true)) return false;

  if (!registry->retain_object(uint64_t(handle))) return false;
  Object *native_owner = registry->resolve_object_ptr_for_lifetime_guard(uint64_t(handle), uint32_t(class_id));
  V8TypedObjectRecord *record = native_owner == nullptr ? nullptr : arena->find_identity_record(native_owner);
  if (record != nullptr && record->opaque.class_id == uint32_t(class_id) &&
      !record->native_destroyed.load(std::memory_order_acquire) && !record->js_object.IsEmpty()) {
    owner_wrapper = record->js_object.Get(isolate);
  }
  if (!registry->release_object(uint64_t(handle)) || owner_wrapper.IsEmpty()) return false;
  argv[1] = make_v8_string(isolate, String(payload.get("handle", "")));
  argv[2] = v8::Integer::New(isolate, int32_t(method));
  return !argv[1].IsEmpty();
}

#endif // defined(GODOTTSX_WITH_V8) && defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

void V8Runtime::capture_native_destroy_dispatch() {
#if defined(GODOTTSX_WITH_V8)
  delete static_cast<v8::Global<v8::Function> *>(native_destroy_adapter);
  native_destroy_adapter = nullptr;
  if (isolate == nullptr || context == nullptr) return;
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  const auto &local_context = owner_ctx.local_context;
  v8::Local<v8::Value> adapter;
  JSB_SCOPED_OBF_STR(k_unreg_by_h, "__godottsxNativeUnregisterInstanceByHandle", 0x57a2b303u);
  if (own_lifecycle_data(local_context, local_context->Global(),
          v8::String::NewFromUtf8(v8_isolate, k_unreg_by_h.c_str()).ToLocalChecked()).ToLocal(&adapter) &&
      adapter->IsFunction()) {
    native_destroy_adapter = new v8::Global<v8::Function>(v8_isolate, adapter.As<v8::Function>());
  }
#endif
}

void V8Runtime::capture_registered_lifecycle_dispatch() {
#if defined(GODOTTSX_WITH_V8)
  delete static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  registered_lifecycle_dispatch = nullptr;
  if (isolate == nullptr || context == nullptr) return;
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  const auto &local_context = owner_ctx.local_context;
  v8::TryCatch try_catch(v8_isolate);
  const auto global = local_context->Global();
  v8::Local<v8::Value> canonical;
  v8::Local<v8::Value> adapter;
  JSB_SCOPED_OBF_STR(k_disp_tl, "__godottsxNativeDispatchTypedLifecycle", 0x57a2b304u);
  JSB_SCOPED_OBF_STR(k_inv_reg_lc, "__godottsxNativeInvokeRegisteredLifecycle", 0x57a2b305u);
  if (!own_lifecycle_data(local_context, global, v8::String::NewFromUtf8(v8_isolate,
          k_disp_tl.c_str()).ToLocalChecked()).ToLocal(&canonical) || !canonical->IsFunction() ||
      !own_lifecycle_data(local_context, global, v8::String::NewFromUtf8(v8_isolate,
          k_inv_reg_lc.c_str()).ToLocalChecked()).ToLocal(&adapter) || !adapter->IsFunction()) return;
  auto bundle_dispatch = std::make_unique<RegisteredLifecycleDispatch>();
  {
    uint32_t did = g_next_registered_dispatch_id.fetch_add(1, std::memory_order_relaxed);
    if (did == 0) {
      did = g_next_registered_dispatch_id.fetch_add(1, std::memory_order_relaxed);
    }
    bundle_dispatch->dispatch_id = did;
    const uint32_t init_cap = RegisteredLifecycleDispatch::kInitialSlotCapacity;
    bundle_dispatch->hot_slots.resize(init_cap);
    bundle_dispatch->hot_slots_fast.resize(init_cap);
    bundle_dispatch->free_hot_slots.reserve(init_cap);
    for (uint32_t slot_i = init_cap; slot_i > 0; --slot_i) {
      bundle_dispatch->free_hot_slots.push_back(slot_i - 1u);
    }
    bundle_dispatch->slot_flags_backing = v8::ArrayBuffer::NewBackingStore(v8_isolate, init_cap);
    bundle_dispatch->slot_flags_bytes =
        static_cast<uint8_t *>(bundle_dispatch->slot_flags_backing->Data());
    std::memset(bundle_dispatch->slot_flags_bytes, 0, init_cap);
    auto slot_ab = v8::ArrayBuffer::New(v8_isolate, bundle_dispatch->slot_flags_backing);
    auto slot_u8 = v8::Uint8Array::New(slot_ab, 0, init_cap);
    bundle_dispatch->slot_flags_array.Reset(v8_isolate, slot_u8);

    const size_t ctrl_bytes = RegisteredLifecycleDispatch::kSlotCtrlWords * sizeof(uint32_t);
    bundle_dispatch->slot_ctrl_backing = v8::ArrayBuffer::NewBackingStore(v8_isolate, ctrl_bytes);
    bundle_dispatch->slot_ctrl_words =
        static_cast<uint32_t *>(bundle_dispatch->slot_ctrl_backing->Data());
    std::memset(bundle_dispatch->slot_ctrl_words, 0, ctrl_bytes);
    bundle_dispatch->slot_ctrl_words[2] = init_cap;
    auto ctrl_ab = v8::ArrayBuffer::New(v8_isolate, bundle_dispatch->slot_ctrl_backing);
    auto ctrl_u32 = v8::Uint32Array::New(ctrl_ab, 0, RegisteredLifecycleDispatch::kSlotCtrlWords);
    bundle_dispatch->slot_ctrl_array.Reset(v8_isolate, ctrl_u32);
  }
  bundle_dispatch->canonical.Reset(v8_isolate, canonical.As<v8::Function>());
  bundle_dispatch->adapter.Reset(v8_isolate, adapter.As<v8::Function>());
  v8::Local<v8::Value> canonical_register = v8::Null(v8_isolate);
  {
    v8::Local<v8::Value> val;
    JSB_SCOPED_OBF_STR(k_reg_inst, "__godottsxNativeRegisterInstance", 0x57a2b306u);
    if (own_lifecycle_data(local_context, global, v8::String::NewFromUtf8(v8_isolate,
            k_reg_inst.c_str()).ToLocalChecked()).ToLocal(&val) && val->IsFunction()) {
      bundle_dispatch->canonical_register.Reset(v8_isolate, val.As<v8::Function>());
      canonical_register = val;
    }
  }
  v8::Local<v8::Value> canonical_unregister = v8::Null(v8_isolate);
  {
    v8::Local<v8::Value> val;
    JSB_SCOPED_OBF_STR(k_unreg_inst, "__godottsxNativeUnregisterInstance", 0x57a2b307u);
    if (own_lifecycle_data(local_context, global, v8::String::NewFromUtf8(v8_isolate,
            k_unreg_inst.c_str()).ToLocalChecked()).ToLocal(&val) && val->IsFunction()) {
      bundle_dispatch->canonical_unregister.Reset(v8_isolate, val.As<v8::Function>());
      canonical_unregister = val;
    }
  }
  v8::Local<v8::Value> canonical_unregister_by_handle = v8::Null(v8_isolate);
  {
    v8::Local<v8::Value> val;
    JSB_SCOPED_OBF_STR(k_unreg_h, "__godottsxNativeUnregisterInstanceByHandle", 0x57a2b308u);
    if (own_lifecycle_data(local_context, global, v8::String::NewFromUtf8(v8_isolate,
            k_unreg_h.c_str()).ToLocalChecked()).ToLocal(&val) && val->IsFunction()) {
      canonical_unregister_by_handle = val;
    }
  }
  v8::Local<v8::Value> json_val;
  if (own_lifecycle_data(local_context, global, v8::String::NewFromUtf8Literal(v8_isolate, "JSON")).ToLocal(&json_val) &&
      json_val->IsObject()) {
    bundle_dispatch->json_object.Reset(v8_isolate, json_val.As<v8::Object>());
    v8::Local<v8::Value> stringify_val;
    if (own_lifecycle_data(local_context, json_val.As<v8::Object>(),
            v8::String::NewFromUtf8Literal(v8_isolate, "stringify")).ToLocal(&stringify_val) &&
        stringify_val->IsFunction()) {
      bundle_dispatch->canonical_json_stringify.Reset(v8_isolate, stringify_val.As<v8::Function>());
    }
  }
  v8::Local<v8::Value> obj_proto = v8::Object::New(v8_isolate)->GetPrototype();
  v8::Local<v8::Value> arr_proto = v8::Array::New(v8_isolate, 0)->GetPrototype();
  if (obj_proto->IsObject()) bundle_dispatch->object_prototype.Reset(v8_isolate, obj_proto.As<v8::Object>());
  if (arr_proto->IsObject()) bundle_dispatch->array_prototype.Reset(v8_isolate, arr_proto.As<v8::Object>());
  {
    v8::Local<v8::Promise::Resolver> tmp_resolver;
    if (v8::Promise::Resolver::New(local_context).ToLocal(&tmp_resolver)) {
      v8::Local<v8::Value> p_proto = tmp_resolver->GetPromise()->GetPrototype();
      if (p_proto->IsObject() && !p_proto->IsProxy() &&
          !p_proto.As<v8::Object>()->IsApiWrapper() &&
          !p_proto.As<v8::Object>()->HasNamedLookupInterceptor()) {
        bundle_dispatch->promise_prototype.Reset(v8_isolate, p_proto.As<v8::Object>());
      }
    }
  }

  auto init_key = [&](v8::Global<v8::String> &slot, const char *literal) {
    v8::Local<v8::String> key;
    if (v8::String::NewFromUtf8(v8_isolate, literal, v8::NewStringType::kInternalized).ToLocal(&key)) {
      slot.Reset(v8_isolate, key);
    }
  };
  init_key(bundle_dispatch->ev_v8_start, "godot.behaviour.start");
  init_key(bundle_dispatch->ev_v8_update, "godot.behaviour.update");
  init_key(bundle_dispatch->ev_v8_physics_update, "godot.behaviour.physics_update");
  init_key(bundle_dispatch->ev_v8_dispose, "godot.behaviour.dispose");
  init_key(bundle_dispatch->ev_v8_enter_tree, "godot.behaviour.enter_tree");
  init_key(bundle_dispatch->key_global_this, "globalThis");
  {
    JSB_SCOPED_OBF_STR(k_host_k, "__godottsxNativeBehaviourHost", 0x57a2b309u);
    JSB_SCOPED_OBF_STR(k_entry_k, "__godottsxDispatchRegisteredLifecycleV1", 0x57a2b30au);
    JSB_SCOPED_OBF_STR(k_fmeta_k, "__godottsxFastHostMetaV1", 0x57a2b30bu);
    JSB_SCOPED_OBF_STR(k_disp, "__godottsxNativeDispatchTypedLifecycle", 0x42b3c401u);
    init_key(bundle_dispatch->key_host, k_host_k.c_str());
    init_key(bundle_dispatch->key_entry, k_entry_k.c_str());
    init_key(bundle_dispatch->key_fast_meta, k_fmeta_k.c_str());
    init_key(bundle_dispatch->key_dispatch, k_disp.c_str());
  }
#if !GODOTTSX_SHIPPING
  init_key(bundle_dispatch->key_debug_state, "__godottsxNativeDebugState");
#endif
  {
    JSB_SCOPED_OBF_STR(k_reg, "__godottsxNativeRegisterInstance", 0x42b3c402u);
    JSB_SCOPED_OBF_STR(k_unrh, "__godottsxNativeUnregisterInstanceByHandle", 0x42b3c403u);
    JSB_SCOPED_OBF_STR(k_unr, "__godottsxNativeUnregisterInstance", 0x42b3c404u);
    JSB_SCOPED_OBF_STR(k_mrk, "__godottsxBackendTypedObjectRef", 0x31a2b306u);
    JSB_SCOPED_OBF_STR(k_con, "__godottsxConsoleEntries", 0x42b3c405u);
    init_key(bundle_dispatch->key_register, k_reg.c_str());
    init_key(bundle_dispatch->key_unregister_by_handle, k_unrh.c_str());
    init_key(bundle_dispatch->key_unregister, k_unr.c_str());
    init_key(bundle_dispatch->key_marker, k_mrk.c_str());
    init_key(bundle_dispatch->key_console_entries, k_con.c_str());
  }
  init_key(bundle_dispatch->key_to_json, "toJSON"); init_key(bundle_dispatch->key_then, "then");
  init_key(bundle_dispatch->key_message, "message"); init_key(bundle_dispatch->key_json, "JSON");
  init_key(bundle_dispatch->key_stringify, "stringify"); init_key(bundle_dispatch->key_dispatch_typed, "dispatchTypedLifecycle");
  init_key(bundle_dispatch->key_dispatch_native_typed, "dispatchNativeTypedLifecycle"); init_key(bundle_dispatch->key_register_typed, "registerTypedInstance");
  init_key(bundle_dispatch->key_resume_typed, "resumeTypedInstance"); init_key(bundle_dispatch->key_unregister_typed, "unregisterTypedInstance");
  init_key(bundle_dispatch->key_unregister_native_typed, "unregisterNativeTypedInstance"); init_key(bundle_dispatch->key_instances, "instances");
  init_key(bundle_dispatch->key_factories, "factories"); init_key(bundle_dispatch->key_call, "call");
  init_key(bundle_dispatch->key_get, "get"); init_key(bundle_dispatch->key_has, "has");
  init_key(bundle_dispatch->key_set, "set"); init_key(bundle_dispatch->key_delete, "delete");
  init_key(bundle_dispatch->key_host_prototype, "hostPrototype"); init_key(bundle_dispatch->key_stock_typed_lifecycle, "stockTypedLifecycle");
  init_key(bundle_dispatch->key_stock_native_typed_lifecycle, "stockNativeTypedLifecycle"); init_key(bundle_dispatch->key_stock_register_typed, "stockRegisterTypedInstance");
  init_key(bundle_dispatch->key_stock_resume_typed, "stockResumeTypedInstance"); init_key(bundle_dispatch->key_stock_unregister_typed, "stockUnregisterTypedInstance");
  init_key(bundle_dispatch->key_stock_unregister_native_typed, "stockUnregisterNativeTypedInstance"); init_key(bundle_dispatch->key_lifecycle_fn_proto, "lifecycleFunctionPrototype");
  init_key(bundle_dispatch->key_stock_call, "stockLifecycleCall"); init_key(bundle_dispatch->key_lifecycle_map_proto, "lifecycleMapPrototype");
  init_key(bundle_dispatch->key_stock_map_get, "stockLifecycleMapGet"); init_key(bundle_dispatch->key_stock_map_has, "stockLifecycleMapHas");
  init_key(bundle_dispatch->key_stock_map_set, "stockLifecycleMapSet"); init_key(bundle_dispatch->key_stock_map_delete, "stockLifecycleMapDelete");
  init_key(bundle_dispatch->key_register_verified, "registerVerified"); init_key(bundle_dispatch->key_dispatch_verified, "dispatchVerified");
  init_key(bundle_dispatch->key_unregister_verified, "unregisterVerified"); init_key(bundle_dispatch->key_s, "s");
  init_key(bundle_dispatch->key_e, "e"); init_key(bundle_dispatch->key_level, "level");
  init_key(bundle_dispatch->key_values, "values"); init_key(bundle_dispatch->key_timestamp, "timestamp");
  static constexpr const char *kIdxLiterals[8] = { "0", "1", "2", "3", "4", "5", "6", "7" };
  for (size_t i = 0; i < 8; ++i) init_key(bundle_dispatch->idx_keys[i], kIdxLiterals[i]);

  {
    auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
    v8::Local<v8::Value> suite_factory_val;
#if GODOTTSX_SHIPPING
    const bool suite_compiled_ok =
        v8_compile_and_run_encrypted_kernel(
            v8_isolate,
            local_context,
            shipping_kernels::kFastSuiteKernelData,
            shipping_kernels::kFastSuiteKernelLen,
            shipping_kernels::kFastSuiteKernelSeedLo,
            shipping_kernels::kFastSuiteKernelSeedHi,
            &suite_factory_val,
            true) &&
        suite_factory_val->IsFunction();
#else
    v8::ScriptOrigin origin(v8::String::NewFromUtf8Literal(v8_isolate, "godottsx-v8-fast-suite.js"));
    v8::Local<v8::Script> compiled_suite;
    static constexpr const char kFastSuiteKernelSource[] =
#include "v8_fast_suite_js.inc"
        ;
    const bool suite_compiled_ok =
        v8::Script::Compile(
            local_context,
            v8::String::NewFromUtf8Literal(v8_isolate, kFastSuiteKernelSource),
            &origin)
            .ToLocal(&compiled_suite) &&
        compiled_suite->Run(local_context).ToLocal(&suite_factory_val) &&
        suite_factory_val->IsFunction();
#endif
    if (suite_compiled_ok) {
      v8::Local<v8::Value> epoch_arg = (guard != nullptr && !guard->epoch_array.IsEmpty())
          ? guard->epoch_array.Get(v8_isolate).As<v8::Value>()
          : v8::Null(v8_isolate).As<v8::Value>();
      v8::Local<v8::Value> json_arg = !bundle_dispatch->json_object.IsEmpty()
          ? bundle_dispatch->json_object.Get(v8_isolate).As<v8::Value>()
          : v8::Null(v8_isolate).As<v8::Value>();
      v8::Local<v8::Value> stringify_arg = !bundle_dispatch->canonical_json_stringify.IsEmpty()
          ? bundle_dispatch->canonical_json_stringify.Get(v8_isolate).As<v8::Value>()
          : v8::Null(v8_isolate).As<v8::Value>();
      v8::Local<v8::Value> console_get_vals_arg = (guard != nullptr && !guard->console_entry_get_vals.IsEmpty())
          ? guard->console_entry_get_vals.Get(v8_isolate).As<v8::Value>()
          : v8::Null(v8_isolate).As<v8::Value>();
      v8::Local<v8::Value> slot_flags_arg = !bundle_dispatch->slot_flags_array.IsEmpty()
          ? bundle_dispatch->slot_flags_array.Get(v8_isolate).As<v8::Value>()
          : v8::Null(v8_isolate).As<v8::Value>();
      v8::Local<v8::Value> slot_ctrl_arg = !bundle_dispatch->slot_ctrl_array.IsEmpty()
          ? bundle_dispatch->slot_ctrl_array.Get(v8_isolate).As<v8::Value>()
          : v8::Null(v8_isolate).As<v8::Value>();
      v8::Local<v8::Value> delta_arg = (guard != nullptr && !guard->delta_array.IsEmpty())
          ? guard->delta_array.Get(v8_isolate).As<v8::Value>()
          : v8::Null(v8_isolate).As<v8::Value>();
      v8::Local<v8::Function> is_plain_proto_fn;
      (void)v8::Function::New(local_context, [](const v8::FunctionCallbackInfo<v8::Value> &args) {
        if (args.Length() < 1 || !args[0]->IsObject()) {
          args.GetReturnValue().Set(false);
          return;
        }
        v8::Local<v8::Value> cur = args[0];
        for (int depth = 0; depth < 12; ++depth) {
          if (cur->IsNull()) {
            args.GetReturnValue().Set(true);
            return;
          }
          if (!cur->IsObject() || cur->IsProxy()) {
            args.GetReturnValue().Set(false);
            return;
          }
          const auto obj = cur.As<v8::Object>();
          if (obj->IsApiWrapper() ||
              obj->HasNamedLookupInterceptor() || obj->HasIndexedLookupInterceptor()) {
            args.GetReturnValue().Set(false);
            return;
          }
          cur = obj->GetPrototypeV2();
        }
        args.GetReturnValue().Set(false);
      }).ToLocal(&is_plain_proto_fn);
      v8::Local<v8::Value> plain_proto_arg = !is_plain_proto_fn.IsEmpty()
          ? is_plain_proto_fn.As<v8::Value>()
          : v8::Null(v8_isolate).As<v8::Value>();
      v8::Local<v8::Value> init_argv[] = {
          global, canonical, canonical_register, canonical_unregister,
          canonical_unregister_by_handle, epoch_arg, json_arg, stringify_arg,
          console_get_vals_arg, slot_flags_arg, slot_ctrl_arg, delta_arg, plain_proto_arg,
#if GODOTTSX_SHIPPING
          v8::Integer::New(v8_isolate, 2),
#elif !defined(DEBUG_ENABLED) && !GODOTTSX_ENABLE_TEST_PROBES
          v8::Integer::New(v8_isolate, 1),
#else
          v8::Integer::New(v8_isolate, 0),
#endif
      };
      v8::Local<v8::Value> suite_arr_val;
      if (suite_factory_val.As<v8::Function>()->Call(local_context, global, 14, init_argv).ToLocal(&suite_arr_val) &&
          suite_arr_val->IsArray()) {
        const auto suite_arr = suite_arr_val.As<v8::Array>();
        auto grab_fn = [&](uint32_t idx, v8::Global<v8::Function> &slot) {
          v8::Local<v8::Value> v;
          if (suite_arr->Get(local_context, idx).ToLocal(&v) && v->IsFunction()) slot.Reset(v8_isolate, v.As<v8::Function>());
        };
        grab_fn(0, bundle_dispatch->bind_host_meta); grab_fn(1, bundle_dispatch->fast_turn);
        grab_fn(2, bundle_dispatch->can_fast_register); grab_fn(3, bundle_dispatch->fast_register);
        grab_fn(4, bundle_dispatch->fast_destroy); grab_fn(5, bundle_dispatch->bind_console_array);
        grab_fn(6, bundle_dispatch->fast_console_drain); grab_fn(7, bundle_dispatch->fast_register_and_start);
        v8::Local<v8::Value> db_val;
        if (suite_arr->Get(local_context, 8).ToLocal(&db_val) && db_val->IsArray()) {
          bundle_dispatch->drain_box.Reset(v8_isolate, db_val.As<v8::Array>());
        }
        grab_fn(9, bundle_dispatch->flush_deferred); grab_fn(10, bundle_dispatch->bind_console_get_vals);
        grab_fn(11, bundle_dispatch->verify_hookless); grab_fn(12, bundle_dispatch->fast_slot_turn);
        grab_fn(13, bundle_dispatch->flush_console_ring); grab_fn(14, bundle_dispatch->fast_slot_destroy);
        grab_fn(15, bundle_dispatch->post_async_console); grab_fn(16, bundle_dispatch->fast_console_push);
        grab_fn(17, bundle_dispatch->fast_log2_direct); grab_fn(18, bundle_dispatch->fast_hot_update_turn);
        grab_fn(19, bundle_dispatch->fast_hot_exit_turn); grab_fn(20, bundle_dispatch->fast_register_hookless);
        grab_fn(21, bundle_dispatch->grow_slot_flags); grab_fn(22, bundle_dispatch->query_class_dispatch_spec);
        grab_fn(23, bundle_dispatch->fast_hot_physics_turn);
        if (!bundle_dispatch->fast_log2_direct.IsEmpty()) {
          JSB_SCOPED_OBF_STR(k_fl2d, "__godottsxFastLog2Direct", 0x57a2b30cu);
          (void)global->DefineOwnProperty(
              local_context,
              v8::String::NewFromUtf8(v8_isolate, k_fl2d.c_str()).ToLocalChecked(),
              bundle_dispatch->fast_log2_direct.Get(v8_isolate),
              static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete | v8::DontEnum));
        }
        if (guard != nullptr && !guard->bind_fast_console_push.IsEmpty() &&
            !bundle_dispatch->fast_console_push.IsEmpty()) {
          v8::Local<v8::Value> bind_args[2] = {
            bundle_dispatch->fast_console_push.Get(v8_isolate),
            !bundle_dispatch->fast_log2_direct.IsEmpty()
                ? bundle_dispatch->fast_log2_direct.Get(v8_isolate).As<v8::Value>()
                : v8::Null(v8_isolate).As<v8::Value>(),
          };
          (void)guard->bind_fast_console_push.Get(v8_isolate)->Call(
              local_context, global, 2, bind_args);
        }
      }
    }
  }
  bump_descriptor_mutation_epoch();
  registered_lifecycle_dispatch = bundle_dispatch.release();
#endif
}

uint32_t V8Runtime::try_find_known_object_class_id(Object *object) const noexcept {
  uint32_t cid = 0;
  (void)try_find_known_object_record(object, cid);
  return cid;
}

void *V8Runtime::try_find_known_object_record(Object *object, uint32_t &out_class_id) const noexcept {
  out_class_id = 0;
#if defined(GODOTTSX_WITH_V8)
  if (object != nullptr && typed_object_arena != nullptr && typed_object_arena->is_owner_thread()) {
    if (V8TypedObjectRecord *rec = typed_object_arena->find_identity_record(object)) {
      if (rec->active && !rec->finalization_complete &&
          !rec->native_destroyed.load(std::memory_order_acquire) &&
          !rec->js_object.IsEmpty()) {
        out_class_id = rec->opaque.class_id;
        return rec;
      }
    }
  }
#else
  (void)object;
#endif
  return nullptr;
}

void *V8Runtime::try_prebind_borrowed_node_owner_fast(
    Object *owner_object,
    uint32_t typed_class_id) {
#if defined(GODOTTSX_WITH_V8)
  if (debug_hook_enabled || isolate == nullptr || context == nullptr ||
      typed_binding_registry == nullptr || typed_object_arena == nullptr ||
      owner_object == nullptr || typed_class_id == 0 ||
      !typed_object_arena->is_owner_thread() ||
      !typed_object_arena->js_turn_journal_active_fast()) {
    return nullptr;
  }
  if (V8TypedObjectRecord *existing = typed_object_arena->find_identity_record(owner_object)) {
    if (existing->active && !existing->finalization_complete &&
        existing->opaque.class_id == typed_class_id &&
        !existing->native_destroyed.load(std::memory_order_acquire) &&
        !existing->js_object.IsEmpty()) {
      return existing;
    }
  }
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  if (!v8_isolate->InContext() || v8_isolate->HasPendingException()) {
    return nullptr;
  }
  v8::HandleScope handle_scope(v8_isolate);
  const auto local_context = v8_isolate->GetCurrentContext();
  if (local_context.IsEmpty() ||
      *static_cast<v8::Global<v8::Context> *>(context) != local_context) {
    return nullptr;
  }
  std::optional<v8::MicrotasksScope> suppress_mt;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (typed_object_arena->object_boilerplate_clone_disabled() ||
      typed_object_arena->find_object_boilerplate(typed_class_id).IsEmpty())
#endif
  {
    suppress_mt.emplace(local_context, v8::MicrotasksScope::kDoNotRunMicrotasks);
  }
  V8TypedObjectRecord *resolved_record = nullptr;
  v8::Local<v8::Object> wrapper;
  if (!materialize_v8_borrowed_known_node_owner(
           v8_isolate,
           local_context,
           typed_binding_registry,
           typed_class_id,
           owner_object,
           resolved_record)
           .ToLocal(&wrapper)) {
    return nullptr;
  }
  return resolved_record;
#else
  (void)owner_object;
  (void)typed_class_id;
  return nullptr;
#endif
}

bool V8Runtime::try_call_native_destroy_fast(
    const String &handle,
    ScriptInstanceReceipt::Status &out_status,
    std::unique_ptr<Dictionary> &out_error,
    FastSlotHint *slot_hint,
    const char *ascii_handle,
    uint32_t ascii_handle_len) {
  out_status = ScriptInstanceReceipt::Status::None;
  out_error.reset();
#if defined(GODOTTSX_WITH_V8)
  if (!debug_hook_enabled && isolate != nullptr && context != nullptr &&
      native_destroy_adapter != nullptr && registered_lifecycle_dispatch != nullptr &&
      (typed_object_arena == nullptr || typed_object_arena->is_owner_thread())) {
    auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
    auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
    auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
    if (typed_object_arena != nullptr &&
        !typed_object_arena->js_turn_journal_active_fast() &&
        !is_in_use() &&
        guard != nullptr && guard->epoch_words != nullptr &&
        slot_hint != nullptr &&
        slot_hint->dispatch_id == dispatch->dispatch_id &&
        slot_hint->slot_index < dispatch->hot_slots.size()) {
      const uint32_t cur_epoch = guard->epoch_words[0];
      const uint32_t idx = slot_hint->slot_index;
      auto &slot = dispatch->hot_slots[idx];
      if (cur_epoch != 0 &&
          dispatch->host_meta_cached &&
          dispatch->verified_destroy_epoch == cur_epoch &&
          slot.occupied && !slot.deferred_destroy_queued &&
          slot.generation == slot_hint->slot_generation &&
          dispatch->slots_enabled() &&
          (dispatch->slot_flags_bytes[idx] & (1u | 8u)) == 8u &&
          dispatch->slot_ctrl_words[3] < RegisteredLifecycleDispatch::kMaxDeferredQueue) {
        if (guard->epoch_words[4] != cur_epoch &&
            guard->epoch_words[1] == cur_epoch &&
            guard->epoch_words[2] == cur_epoch &&
            !dispatch->verify_hookless.IsEmpty()) {
          ScopedV8OwnerContext vh_ctx(this, v8_isolate, context);
          const auto &lctx = vh_ctx.local_context;
          v8::MicrotasksScope suppress_mt(lctx, v8::MicrotasksScope::kDoNotRunMicrotasks);
          v8::Local<v8::Value> vh_res;
          (void)dispatch->verify_hookless.Get(v8_isolate)
              ->Call(lctx, v8::Undefined(v8_isolate), 0, nullptr)
              .ToLocal(&vh_res);
        }
        if (guard->epoch_words[4] == cur_epoch) {
          const uint32_t qi = dispatch->slot_ctrl_words[3]++;
          dispatch->slot_ctrl_words[8u + qi] = idx;
          dispatch->slot_flags_bytes[idx] = 2u;
          slot.deferred_destroy_queued = true;
          dispatch->sync_hot_slot_fast(idx, true);
          dispatch->deferred_reclaim_slots.push_back(idx);
          slot_hint->slot_index = UINT32_MAX;
          out_status = ScriptInstanceReceipt::Status::Destroyed;
#if GODOTTSX_ENABLE_TEST_PROBES
          script_instance_data_results += 1;
          native_unregistration_status_replies += 1;
#endif
          function_call_count += 1;
          return true;
        }
      }
    }
    if (!dispatch->fast_destroy.IsEmpty()) {
      if (!dispatch->deferred_reclaim_slots.empty()) {
        dispatch->reclaim_flushed_hot_slots();
      }
      uint32_t matched_slot_idx = UINT32_MAX;
      if (slot_hint != nullptr &&
          slot_hint->dispatch_id == dispatch->dispatch_id &&
          slot_hint->slot_index < dispatch->hot_slots.size()) {
        const auto &slot = dispatch->hot_slots[slot_hint->slot_index];
        if (slot.occupied && !slot.deferred_destroy_queued &&
            slot.generation == slot_hint->slot_generation) {
          matched_slot_idx = slot_hint->slot_index;
        }
      }
      const bool was_destroy_idle = !is_in_use();
      ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
      const auto &local_context = owner_ctx.local_context;
      v8::TryCatch try_catch(v8_isolate);
      const uint32_t destroy_epoch_before =
          (guard != nullptr && guard->epoch_words != nullptr) ? guard->epoch_words[0] : 0;
      if (verify_destroy_no_callbacks(v8_isolate, local_context, dispatch, guard)) {
        if ((typed_object_arena == nullptr ||
             has_pending_v8_function_callable_cleanup() ||
             !typed_object_arena->refresh_js_owned_node_states_at_safepoint_fast() ||
             !typed_object_arena->drain_gc_queue_at_safepoint_deferred_native_destroy()) &&
            !enter_fast_turn_safepoint()) {
          out_error = std::make_unique<Dictionary>(last_error.duplicate(true));
          return true;
        }
        const int32_t saved_dbg_slot = dispatch->pending_debug_state_slot;
        const uint32_t saved_dbg_method = dispatch->pending_debug_state_method;
        uint32_t dbg_packed = 0;
        if (saved_dbg_slot >= 0 && uint32_t(saved_dbg_slot) < dispatch->hot_slots.size() &&
            uint32_t(saved_dbg_slot) < 65535u &&
            dispatch->hot_slots[size_t(saved_dbg_slot)].has_js_slot_strings) {
          dbg_packed = pack_pending_dbg_state(saved_dbg_slot, saved_dbg_method);
          dispatch->pending_debug_state_slot = -1;
          dispatch->pending_debug_state_method = 0;
        } else if (dispatch->pending_debug_state_slot >= 0) {
          flush_pending_hookless_state_in_scope(v8_isolate, local_context, dispatch, guard, true);
        }
        const auto undef_recv = v8::Undefined(v8_isolate);
        v8::Local<v8::Value> call_result;
        bool called = false;
        bool used_fast_slot_destroy = false;
        if (matched_slot_idx < dispatch->hot_slots.size() &&
            guard != nullptr && guard->epoch_words != nullptr &&
            dispatch->slot_ctrl_words != nullptr &&
            !dispatch->fast_slot_destroy.IsEmpty() &&
            dispatch->hot_slots[matched_slot_idx].has_js_slot_strings) {
          guard->epoch_words[5] = matched_slot_idx;
          dispatch->slot_ctrl_words[4] = dbg_packed;
          {
            ScopedV8JsTurn turn_scope(typed_object_arena);
            called = dispatch->fast_slot_destroy.Get(v8_isolate)
                ->Call(local_context, undef_recv, 0, nullptr)
                .ToLocal(&call_result);
          }
          if (called && call_result->IsInt32() && call_result.As<v8::Int32>()->Value() == -201) {
            dispatch->slot_ctrl_words[4] = 0;
            dbg_packed = 0;
            called = false;
            call_result.Clear();
          } else {
            used_fast_slot_destroy = true;
          }
        }
        if (!used_fast_slot_destroy) {
          if (dispatch->slot_ctrl_words != nullptr) {
            dispatch->slot_ctrl_words[4] = 0;
          }
          String fallback_handle;
          const String &resolved_handle = (!handle.is_empty() || ascii_handle == nullptr || ascii_handle_len == 0)
              ? handle
              : (fallback_handle = String::utf8(ascii_handle, static_cast<int64_t>(ascii_handle_len)));
          const auto v8_handle = get_cached_dispatch_string(v8_isolate, dispatch, resolved_handle);
          const uint32_t js_slot_arg = matched_slot_idx < dispatch->hot_slots.size()
              ? matched_slot_idx
              : 0x7fffffffu;
          v8::Local<v8::Value> destroy_argv[3] = {
            v8_handle,
            v8::Integer::NewFromUnsigned(v8_isolate, js_slot_arg),
            v8::Integer::NewFromUnsigned(v8_isolate, dbg_packed),
          };
          ScopedV8JsTurn turn_scope(typed_object_arena);
          called = dispatch->fast_destroy.Get(v8_isolate)
              ->Call(local_context, undef_recv, 3, destroy_argv)
              .ToLocal(&call_result);
        }
        if (!called) {
          if (dispatch->slot_ctrl_words != nullptr) dispatch->slot_ctrl_words[4] = 0;
          dispatch->reclaim_flushed_hot_slots();
          last_error = make_exception_error(
              "v8_exception", try_catch, JSB_OBF_GD_STR("__godottsxNativeUnregisterInstanceByHandle", 0x57a2b30du));
          (void)exit_fast_turn_safepoint();
          out_error = std::make_unique<Dictionary>(last_error.duplicate(true));
          return true;
        }
        if (call_result->IsInt32() && call_result.As<v8::Int32>()->Value() == -2) {
          if (dispatch->slot_ctrl_words != nullptr) dispatch->slot_ctrl_words[4] = 0;
          if (dbg_packed != 0) {
            dispatch->pending_debug_state_slot = saved_dbg_slot;
            dispatch->pending_debug_state_method = saved_dbg_method;
            flush_pending_hookless_state_in_scope(v8_isolate, local_context, dispatch, guard, true);
          }
          dispatch->reclaim_flushed_hot_slots();
          dispatch->verified_destroy_epoch = 0;
          dispatch->host_meta_cached = false;
          if (guard != nullptr && guard->epoch_words != nullptr) guard->epoch_words[1] = 0;
          (void)exit_fast_turn_safepoint();
          return false;
        }
        if (!dispatch->deferred_reclaim_slots.empty()) {
          dispatch->reclaim_flushed_hot_slots();
        }
        if (destroy_epoch_before != 0 && guard != nullptr && guard->epoch_words != nullptr &&
            guard->epoch_words[0] == destroy_epoch_before) {
          dispatch->verified_destroy_epoch = destroy_epoch_before;
        }
        const bool destroy_checkpoint_ran =
            (typed_object_arena == nullptr || !typed_object_arena->js_turn_journal_active_fast()) &&
            (was_destroy_idle || v8::MicrotasksScope::GetCurrentDepth(v8_isolate) == 0) &&
            !v8_explicit_microtasks_pending(v8_isolate, local_context);
        if ((!destroy_checkpoint_ran ||
             typed_object_arena == nullptr ||
             typed_object_arena->has_pending_fast_exit_gc_work() ||
             has_allocated_v8_native_variant_wrappers(native_variant_wrapper_state) ||
             has_pending_v8_function_callable_cleanup()) &&
            !exit_fast_turn_safepoint(destroy_checkpoint_ran)) {
          out_error = std::make_unique<Dictionary>(last_error.duplicate(true));
          return true;
        }
        const auto release_matched_slot = [&]() noexcept {
          if (matched_slot_idx < dispatch->hot_slots.size()) {
            dispatch->release_hot_slot_immediate(matched_slot_idx);
            if (slot_hint != nullptr) {
              slot_hint->slot_index = UINT32_MAX;
            }
          }
        };
        if (call_result->IsInt32()) {
          const int32_t code = call_result.As<v8::Int32>()->Value();
          if (code == 1 || code == 2) {
            release_matched_slot();
            out_status = code == 1
                ? ScriptInstanceReceipt::Status::Destroyed
                : ScriptInstanceReceipt::Status::Missing;
#if GODOTTSX_ENABLE_TEST_PROBES
            script_instance_data_results += 1;
            native_unregistration_status_replies += 1;
#endif
            function_call_count += 1;
            return true;
          }
        } else if (call_result->IsPromise()) {
          const auto promise = call_result.As<v8::Promise>();
          function_call_count += 1;
          const auto p_state = promise->State();
          if (p_state == v8::Promise::kFulfilled) {
            const auto p_res = promise->Result();
            const int32_t state = p_res->IsInt32()
                ? p_res.As<v8::Int32>()->Value()
                : (used_fast_slot_destroy ? 1 : 0);
            if (state == 1 || state == 2) {
              release_matched_slot();
              out_status = state == 1
                  ? ScriptInstanceReceipt::Status::Destroyed
                  : ScriptInstanceReceipt::Status::Missing;
#if GODOTTSX_ENABLE_TEST_PROBES
              script_instance_data_results += 1;
              native_unregistration_status_replies += 1;
#endif
              return true;
            }
          } else if (p_state == v8::Promise::kPending) {
            release_matched_slot();
            auto err = std::make_unique<Dictionary>();
            (*err)["ok"] = false;
            (*err)["error"] = "runtime_promise_pending";
            (*err)["errorCode"] = "runtime_promise_pending";
            (*err)["message"] = "JavaScript Runtime promise remained pending after the job checkpoint.";
            (*err)["functionName"] = JSB_OBF_GD_STR("__godottsxNativeUnregisterInstanceByHandle", 0x57a2b30du);
            out_error = std::move(err);
            return true;
          } else if (p_state == v8::Promise::kRejected) {
            release_matched_slot();
            const auto rej = promise->Result();
            promise->MarkAsHandled();
            auto err = std::make_unique<Dictionary>();
            (*err)["ok"] = false;
            (*err)["error"] = "native_promise_rejected";
            (*err)["errorCode"] = "native_promise_rejected";
            (*err)["message"] = extract_rejected_promise_message(v8_isolate, local_context, dispatch, rej);
            out_error = std::move(err);
            return true;
          }
        } else if (call_result->IsObject()) {
          const auto box = call_result.As<v8::Object>();
          v8::Local<v8::Value> s_val;
          if (box->Get(local_context, dispatch->key_s.Get(v8_isolate)).ToLocal(&s_val) && s_val->IsInt32()) {
            release_matched_slot();
            function_call_count += 1;
            const int32_t state = s_val.As<v8::Int32>()->Value();
            if (state == 1 || state == 2) {
              out_status = state == 1
                  ? ScriptInstanceReceipt::Status::Destroyed
                  : ScriptInstanceReceipt::Status::Missing;
#if GODOTTSX_ENABLE_TEST_PROBES
              script_instance_data_results += 1;
              native_unregistration_status_replies += 1;
#endif
              return true;
            }
            if (state == 0) {
              auto err = std::make_unique<Dictionary>();
              (*err)["ok"] = false;
              (*err)["error"] = "runtime_promise_pending";
              (*err)["errorCode"] = "runtime_promise_pending";
              (*err)["message"] = "JavaScript Runtime promise remained pending after the job checkpoint.";
              (*err)["functionName"] = JSB_OBF_GD_STR("__godottsxNativeUnregisterInstanceByHandle", 0x57a2b30du);
              out_error = std::move(err);
              return true;
            }
            v8::Local<v8::Value> e_val;
            (void)box->Get(local_context, dispatch->key_e.Get(v8_isolate)).ToLocal(&e_val);
            auto err = std::make_unique<Dictionary>();
            (*err)["ok"] = false;
            (*err)["error"] = "native_promise_rejected";
            (*err)["errorCode"] = "native_promise_rejected";
            (*err)["message"] = e_val.IsEmpty() ? String() : v8_string_to_godot(v8_isolate, e_val);
            out_error = std::move(err);
            return true;
          }
        }
        release_matched_slot();
        return false;
      }
    }
  }
#endif
  (void)slot_hint;
  (void)ascii_handle;
  (void)ascii_handle_len;
  return false;
}

#endif // defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
Dictionary V8Runtime::call_native_destroy_function(const String &handle, ScriptInstanceReceipt *receipt) {
  if (receipt != nullptr) *receipt = {};
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_RUNTIME_VARIANT_V8
  if (receipt != nullptr) {
    ScriptInstanceReceipt::Status fast_status = ScriptInstanceReceipt::Status::None;
    std::unique_ptr<Dictionary> fast_err;
    if (try_call_native_destroy_fast(handle, fast_status, fast_err)) {
      if (fast_err != nullptr) {
        return *fast_err;
      }
      if (fast_status != ScriptInstanceReceipt::Status::None) {
        receipt->status = fast_status;
        receipt->handle = handle;
        return {};
      }
    }
  }
#endif
  Dictionary payload;
  return call_function_internal(
      JSB_OBF_GD_STR("__godottsxNativeUnregisterInstanceByHandle", 0x57a2b30du), payload, true, false, receipt, &handle);
}
#endif

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

#if defined(GODOTTSX_WITH_V8)
namespace {
void set_pending_promise_outcome(V8Runtime::NativeFastLifecycleOutcome &outcome) {
  Dictionary err;
  err["ok"] = false; err["error"] = "runtime_promise_pending"; err["errorCode"] = "runtime_promise_pending";
  err["message"] = "JavaScript Runtime promise remained pending after the job checkpoint.";
  err["functionName"] = JSB_OBF_GD_STR("__godottsxNativeDispatchTypedLifecycle", 0x57a2b30eu);
  outcome.handled = true; outcome.ok = false; outcome.set_fallback_js_result(err);
}
void set_rejected_promise_outcome(V8Runtime::NativeFastLifecycleOutcome &outcome, const String &msg) {
  Dictionary err;
  err["ok"] = false; err["error"] = "native_promise_rejected"; err["errorCode"] = "native_promise_rejected";
  err["message"] = msg;
  outcome.handled = true; outcome.ok = false; outcome.set_fallback_js_result(err);
}
#if defined(_MSC_VER)
#pragma code_seg(".text$zz")
#endif
_NO_INLINE_ int invoke_fused_delta_post_call_cold_bridge(
    V8Runtime *self, void *v8_isolate_raw, const void *local_context_raw, const void *undef_recv_raw,
    void *try_catch_raw, bool invoked, const void *call_result_raw, uint32_t cur_epoch,
    uint32_t method_id, int32_t saved_dbg_slot, uint32_t saved_dbg_method,
    int (*post_call_fn)(V8Runtime *, void *, const void *, const void *, void *, bool, const void *, uint32_t, uint32_t, int32_t, uint32_t, V8Runtime::NativeFastLifecycleOutcome &),
    void *runtime_ctx, void *fast_rec, V8Runtime::FusedDeltaNonTrivialCallback on_non_trivial) {
  V8Runtime::NativeFastLifecycleOutcome cold_outcome;
  const int post_res = post_call_fn(
      self, v8_isolate_raw, local_context_raw, undef_recv_raw, try_catch_raw,
      invoked, call_result_raw, cur_epoch, method_id, saved_dbg_slot, saved_dbg_method, cold_outcome);
  if (post_res <= 0) return post_res;
  if (on_non_trivial != nullptr) on_non_trivial(runtime_ctx, fast_rec, method_id, cold_outcome);
  return 2;
}
#if defined(_MSC_VER)
#pragma code_seg()
#endif
} // namespace
#endif

#if defined(_MSC_VER)
#pragma code_seg(".text$zz")
#endif
_NO_INLINE_ int V8Runtime::complete_outer_delta_slot_turn_post_call_cold(
    void *v8_isolate_raw,
    const void *local_context_raw,
    const void *undef_recv_raw,
    void *try_catch_raw,
    bool invoked,
    const void *call_result_raw,
    uint32_t cur_epoch,
    uint32_t method_id,
    int32_t saved_dbg_slot,
    uint32_t saved_dbg_method,
    NativeFastLifecycleOutcome &outcome) {
#if defined(GODOTTSX_WITH_V8)
  auto *v8_isolate = static_cast<v8::Isolate *>(v8_isolate_raw);
  const auto &local_context = *static_cast<const v8::Local<v8::Context> *>(local_context_raw);
  const auto &undef_recv = *static_cast<const v8::Local<v8::Value> *>(undef_recv_raw);
  auto &try_catch = *static_cast<v8::TryCatch *>(try_catch_raw);
  const auto &call_result = *static_cast<const v8::Local<v8::Value> *>(call_result_raw);
  auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);

  const auto drain_into_outcome = [&](bool record_turn_probe = true) {
    const auto drain_status = try_drain_fast_console_in_scope(
        v8_isolate, local_context, dispatch, guard, debug_hook_enabled, evaluation_count,
        &outcome.fast_console_entries
#if GODOTTSX_ENABLE_TEST_PROBES
        , console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies
#endif
        , record_turn_probe);
    if (drain_status == FastConsoleDrainStatus::Declined) {
      Array drained = drain_console_entries();
      if (!drained.is_empty()) {
        outcome.set_console_entries(drained);
      }
    }
  };

  if (!invoked) {
    evaluation_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
    script_instance_debug_state_installs += 1;
#endif
    last_error = make_exception_error("v8_exception", try_catch, JSB_OBF_GD_STR("__godottsxNativeDispatchTypedLifecycle", 0x57a2b30eu));
    (void)exit_fast_turn_safepoint();
    drain_into_outcome();
    outcome.handled = true;
    outcome.ok = false;
    outcome.set_fallback_js_result(last_error.duplicate(true));
    return 1;
  }

  const uint32_t pre_async_word = guard->epoch_words[7];
  if (pre_async_word == 0 && call_result->IsInt32()) {
    const int32_t raw_val = call_result.As<v8::Int32>()->Value();
    if (raw_val == -201) {
      dispatch->pending_debug_state_slot = saved_dbg_slot;
      dispatch->pending_debug_state_method = saved_dbg_method;
      (void)exit_fast_turn_safepoint(true);
      return 0;
    }
    if (raw_val == -2) {
      if (saved_dbg_slot >= 0) {
        dispatch->pending_debug_state_slot = saved_dbg_slot;
        dispatch->pending_debug_state_method = saved_dbg_method;
        flush_pending_hookless_state_in_scope(v8_isolate, local_context, dispatch, guard, true);
      }
      dispatch->host_meta_cached = false;
      guard->epoch_words[1] = 0;
      (void)exit_fast_turn_safepoint();
#if GODOTTSX_ENABLE_TEST_PROBES
      ++registered_lifecycle_declines;
#endif
      return -1;
    }
    if (guard->epoch_words[0] == cur_epoch) {
      guard->epoch_words[1] = cur_epoch;
    }
    evaluation_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
    script_instance_debug_state_installs += 1;
#endif
    const bool skip_cp = !typed_object_arena->js_turn_journal_active_fast() &&
        !v8_explicit_microtasks_pending(v8_isolate, local_context);
    if ((!skip_cp ||
         typed_object_arena->has_pending_fast_exit_gc_work() ||
         has_allocated_v8_native_variant_wrappers(native_variant_wrapper_state) ||
         has_pending_v8_function_callable_cleanup()) &&
        !exit_fast_turn_safepoint(skip_cp)) {
      outcome.handled = true;
      outcome.ok = false;
      outcome.set_fallback_js_result(last_error.duplicate(true));
      return 1;
    }
    const int32_t code = raw_val & 15;
    if (code >= 1 && code <= 7) {
#if GODOTTSX_ENABLE_TEST_PROBES
      ++registered_lifecycle_calls;
      script_instance_data_results += 1;
#endif
      function_call_count += 1;
      outcome.handled = true;
      outcome.ok = true;
      outcome.fast_status = static_cast<FastLifecycleStatus>(code);
      const auto console_empty = [&](bool js_verified) noexcept -> bool {
        return !debug_hook_enabled &&
            guard->epoch_words[0] == cur_epoch &&
            guard->epoch_words[2] == cur_epoch &&
            !dispatch->verified_console_entries.IsEmpty() &&
            ((js_verified && skip_cp) ||
             dispatch->verified_console_entries.Get(v8_isolate)->Length() == 0);
      };
      if ((raw_val & 16) != 0 && console_empty(true)) {
#if GODOTTSX_ENABLE_TEST_PROBES
        record_fast_console_drain_probe(
            v8_isolate, local_context,
            console_drain_script, console_drain_compiles,
            console_drain_cache_hits, console_drain_empty_replies,
            /*is_empty=*/true);
#endif
        evaluation_count += 1;
      } else if ((raw_val & 64) != 0) {
#if GODOTTSX_ENABLE_TEST_PROBES
        record_fast_console_drain_probe(
            v8_isolate, local_context,
            console_drain_script, console_drain_compiles,
            console_drain_cache_hits, console_drain_empty_replies,
            /*is_empty=*/false);
#endif
        evaluation_count += 1;
        if (!console_empty(true)) {
          drain_into_outcome(false);
        }
      } else if ((raw_val & 32) != 0 &&
                 parse_packed_fast_console_drain_box(
                     v8_isolate, local_context, dispatch, outcome.fast_console_entries)) {
#if GODOTTSX_ENABLE_TEST_PROBES
        record_fast_console_drain_probe(
            v8_isolate, local_context,
            console_drain_script, console_drain_compiles,
            console_drain_cache_hits, console_drain_empty_replies,
            /*is_empty=*/false);
#endif
        evaluation_count += 1;
        if (!console_empty(false)) {
          drain_into_outcome(false);
        }
      } else {
        drain_into_outcome();
      }
      return 1;
    }
    return -1;
  }

  if (guard->epoch_words[0] == cur_epoch) {
    guard->epoch_words[1] = cur_epoch;
  }
  evaluation_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
  script_instance_debug_state_installs += 1;
#endif
  const bool skip_cp = !typed_object_arena->js_turn_journal_active_fast() &&
      !v8_explicit_microtasks_pending(v8_isolate, local_context);
  if ((!skip_cp ||
       typed_object_arena->has_pending_fast_exit_gc_work() ||
       has_allocated_v8_native_variant_wrappers(native_variant_wrapper_state) ||
       has_pending_v8_function_callable_cleanup()) &&
      !exit_fast_turn_safepoint(skip_cp)) {
    outcome.handled = true;
    outcome.ok = false;
    outcome.set_fallback_js_result(last_error.duplicate(true));
    return 1;
  }

  const auto console_empty_after_async = [&](bool js_verified) noexcept -> bool {
    return !debug_hook_enabled &&
        guard->epoch_words[0] == cur_epoch &&
        guard->epoch_words[2] == cur_epoch &&
        !dispatch->verified_console_entries.IsEmpty() &&
        ((js_verified && skip_cp) ||
         dispatch->verified_console_entries.Get(v8_isolate)->Length() == 0);
  };

  if (call_result->IsPromise()) {
    const auto promise = call_result.As<v8::Promise>();
    function_call_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
    ++registered_lifecycle_calls;
#endif
    const auto p_state = promise->State();
    if (p_state == v8::Promise::kFulfilled) {
      int32_t resolved_code = 0;
      if (guard->epoch_words[3] == 3u) {
        resolved_code = (method_id == 2 ? 2 : 3);
      } else {
        const auto p_res = promise->Result();
        resolved_code = (p_res != undef_recv && p_res->IsInt32())
            ? p_res.As<v8::Int32>()->Value()
            : (method_id == 2 ? 2 : (method_id == 3 ? 3 : (method_id == 5 ? 4 : 5)));
      }
      if (resolved_code >= 1 && resolved_code <= 7) {
#if GODOTTSX_ENABLE_TEST_PROBES
        script_instance_data_results += 1;
#endif
        outcome.handled = true;
        outcome.ok = true;
        outcome.fast_status = static_cast<FastLifecycleStatus>(resolved_code);
        const uint32_t async_word = guard->epoch_words[7];
        guard->epoch_words[7] = 0u;
        const uint32_t async_epoch = async_word & 0x7fffffffu;
        if (async_epoch != 0 &&
            async_epoch == (cur_epoch & 0x7fffffffu) &&
            console_empty_after_async(true)) {
          const bool had_buffered = (async_word & 0x80000000u) != 0;
          (void)had_buffered;
#if GODOTTSX_ENABLE_TEST_PROBES
          record_fast_console_drain_probe(
              v8_isolate, local_context,
              console_drain_script, console_drain_compiles,
              console_drain_cache_hits, console_drain_empty_replies,
              /*is_empty=*/!had_buffered);
#endif
          evaluation_count += 1;
        } else if (!debug_hook_enabled && !dispatch->post_async_console.IsEmpty()) {
          v8::Local<v8::Value> pac_res;
          const bool pac_ok = dispatch->post_async_console.Get(v8_isolate)->Call(local_context, undef_recv, 0, nullptr).ToLocal(&pac_res);
          const int32_t pac_code = (pac_ok && pac_res->IsInt32()) ? pac_res.As<v8::Int32>()->Value() : -1;
          if (pac_code == 0 && console_empty_after_async(false)) {
#if GODOTTSX_ENABLE_TEST_PROBES
            record_fast_console_drain_probe(v8_isolate, local_context, console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies, true);
#endif
            evaluation_count += 1;
          } else if (pac_code == 2) {
#if GODOTTSX_ENABLE_TEST_PROBES
            record_fast_console_drain_probe(v8_isolate, local_context, console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies, false);
#endif
            evaluation_count += 1;
            if (!console_empty_after_async(false)) drain_into_outcome(false);
          } else {
            drain_into_outcome();
          }
        } else {
          drain_into_outcome();
        }
        return 1;
      }
    } else if (p_state == v8::Promise::kPending) {
      set_pending_promise_outcome(outcome);
      drain_into_outcome();
      return 1;
    } else if (p_state == v8::Promise::kRejected) {
      const auto rej = promise->Result();
      promise->MarkAsHandled();
      set_rejected_promise_outcome(outcome, extract_rejected_promise_message(v8_isolate, local_context, dispatch, rej));
      drain_into_outcome();
      return 1;
    }
  }

  if (call_result->IsObject()) {
    const auto box = call_result.As<v8::Object>();
    v8::Local<v8::Value> s_val;
    if (box->Get(local_context, dispatch->key_s.Get(v8_isolate)).ToLocal(&s_val) && s_val->IsInt32()) {
      function_call_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
      ++registered_lifecycle_calls;
#endif
      const int32_t state = s_val.As<v8::Int32>()->Value();
      if (state >= 1 && state <= 7) {
#if GODOTTSX_ENABLE_TEST_PROBES
        script_instance_data_results += 1;
#endif
        outcome.handled = true; outcome.ok = true;
        outcome.fast_status = static_cast<FastLifecycleStatus>(state);
      } else if (state == 0) {
        set_pending_promise_outcome(outcome);
      } else {
        v8::Local<v8::Value> e_val;
        (void)box->Get(local_context, dispatch->key_e.Get(v8_isolate)).ToLocal(&e_val);
        set_rejected_promise_outcome(outcome, e_val.IsEmpty() ? String() : v8_string_to_godot(v8_isolate, e_val));
      }
      drain_into_outcome();
      return 1;
    }
  }
  return -1;
#else
  (void)v8_isolate_raw; (void)local_context_raw; (void)undef_recv_raw; (void)try_catch_raw;
  (void)invoked; (void)call_result_raw; (void)cur_epoch; (void)method_id;
  (void)saved_dbg_slot; (void)saved_dbg_method; (void)outcome;
  return 0;
#endif
}
#if defined(_MSC_VER)
#pragma code_seg()
#endif

#if defined(_MSC_VER)
#pragma code_seg(".text$zz")
#endif
#if defined(GODOTTSX_WITH_V8)
_NO_INLINE_ bool verify_hot_slot_owner_liveness_cold(
    RegisteredLifecycleDispatch *dispatch, V8TypedObjectArena *arena, uint32_t idx,
    uint32_t typed_class_id, uint64_t typed_object_handle, uint64_t expected_liveness) noexcept {
  auto &slot = dispatch->hot_slots[idx]; V8TypedObjectRecord *rec = slot.owner_record;
  if (typed_class_id == 0 || slot.typed_class_id != typed_class_id ||
      (slot.typed_object_handle != typed_object_handle && slot.typed_object_handle != 0) ||
      rec == nullptr || slot.owner_arena_runtime_id != arena->runtime_id() ||
      rec->opaque.arena != arena || rec->opaque.runtime_id != slot.owner_arena_runtime_id ||
      rec->opaque.generation != slot.owner_generation || rec->opaque.class_id != typed_class_id) return false;
  if (V8_UNLIKELY(rec->hot_slot_bound.load(std::memory_order_relaxed) == 0)) {
    rec->hot_slot_bound.exchange(1u, std::memory_order_acq_rel);
  }
  const uint64_t e1 = g_v8_record_liveness_epoch.load(std::memory_order_acquire);
  if (!rec->active || rec->finalization_complete ||
      rec->native_destroyed.load(std::memory_order_acquire) || rec->js_object.IsEmpty()) return false;
  if (slot.typed_object_handle == 0 && typed_object_handle != 0) {
    slot.typed_object_handle = typed_object_handle; dispatch->hot_slots_fast[idx].typed_object_handle = typed_object_handle;
  }
  const uint64_t e2 = g_v8_record_liveness_epoch.load(std::memory_order_acquire);
  if (e1 == expected_liveness && e2 == expected_liveness && expected_liveness != 0) {
    dispatch->hot_slots_fast[idx].verified_owner_seq = dispatch->active_owner_liveness_seq;
  }
  return true;
}
#endif
#if defined(_MSC_VER)
#pragma code_seg(".text$zp")
#endif
int V8Runtime::try_dispatch_fused_clean_delta_turn_fast(
    uint32_t typed_class_id,
    uint64_t &typed_object_handle,
    uint32_t method_id,
    double delta,
    const FastSlotHint &slot_hint,
    void *runtime_ctx,
    void *fast_rec,
    FusedDeltaNonTrivialCallback on_non_trivial) {
#if defined(GODOTTSX_WITH_V8)
  auto *pscope = static_cast<V8PersistentOwnerScopeState *>(persistent_owner_scope_state);
  if (V8_UNLIKELY(debug_hook_enabled || !persistent_context_entered || pscope == nullptr ||
      isolate == nullptr || typed_binding_registry == nullptr || typed_object_arena == nullptr ||
      active_v8_entry_depth != 0u || !typed_object_arena->is_owner_thread() ||
      typed_object_arena->js_turn_journal_active_on_owner_thread_fast() ||
      typed_object_arena->has_active_external_v8_entry_fast() || !std::isfinite(delta))) {
    return 0;
  }
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  if (V8_UNLIKELY(!v8_isolate_matches_current_fast(v8_isolate))) return 0;
  auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
  if (dispatch == nullptr || guard == nullptr || guard->epoch_words == nullptr ||
      guard->delta_word == nullptr || !dispatch->host_meta_cached ||
      dispatch->fast_slot_turn.IsEmpty() || dispatch->verified_console_entries.IsEmpty() ||
      slot_hint.dispatch_id != dispatch->dispatch_id ||
      slot_hint.slot_index >= dispatch->hot_slots.size()) {
    return 0;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  if (use_legacy_console_drain_for_probe()) return 0;
#endif
  const uint32_t cur_epoch = guard->epoch_words[0];
  if (cur_epoch == 0 || cur_epoch != guard->epoch_words[1] || cur_epoch != guard->epoch_words[2]) {
    return 0;
  }
  if (V8_UNLIKELY(!dispatch->deferred_reclaim_slots.empty())) dispatch->reclaim_flushed_hot_slots();
  const uint32_t matched_slot_idx = slot_hint.slot_index;
  const uint64_t cur_liveness = g_v8_record_liveness_epoch.load(std::memory_order_acquire);
  if (V8_UNLIKELY(cur_liveness != dispatch->cached_owner_liveness_epoch ||
      typed_object_arena->runtime_id() != dispatch->cached_owner_arena_runtime_id)) {
    dispatch->advance_owner_liveness_seq_cold(cur_liveness, typed_object_arena->runtime_id());
  }
  const auto &sf = dispatch->hot_slots_fast[matched_slot_idx];
  if (V8_UNLIKELY(sf.generation != slot_hint.slot_generation ||
      (sf.flags & RegisteredLifecycleDispatch::HotSlotFast::kReadyMask) !=
          RegisteredLifecycleDispatch::HotSlotFast::kReadyExpected ||
      typed_class_id == 0 || sf.typed_class_id != typed_class_id ||
      (sf.typed_object_handle != typed_object_handle && sf.typed_object_handle != 0))) return 0;
  if (V8_UNLIKELY(sf.verified_owner_seq != dispatch->active_owner_liveness_seq ||
      (sf.typed_object_handle == 0 && typed_object_handle != 0))) {
    if (!verify_hot_slot_owner_liveness_cold(
            dispatch, typed_object_arena, matched_slot_idx, typed_class_id, typed_object_handle, cur_liveness)) return 0;
  }
  uint64_t sp_epoch = 0; bool sp_clean_cached = false;
  if (V8_UNLIKELY(!verify_pre_call_safepoint_clean_on_owner_thread_fast(pscope, typed_object_arena, sp_epoch, sp_clean_cached))) return 0;
  const uint16_t cls_slot = sf.script_class_slot;
  auto *cls_entry = cls_slot < dispatch->script_classes.size() ? &dispatch->script_classes[cls_slot] : nullptr;
  const v8::Global<v8::Function> *selected_global_fn = &dispatch->fast_slot_turn;
  v8::Local<v8::Function> fn_local;
  if (method_id == 2) {
    if (cls_entry != nullptr && !cls_entry->spec_hot_update.IsEmpty()) {
      selected_global_fn = &cls_entry->spec_hot_update;
      fn_local = resolve_persistent_turn_fn_before_inner_scope(
          v8_isolate, pscope, *selected_global_fn, cls_entry->persistent_upd_scope_epoch, cls_entry->persistent_hot_update);
    } else if (!dispatch->fast_hot_update_turn.IsEmpty()) {
      selected_global_fn = &dispatch->fast_hot_update_turn;
      fn_local = resolve_persistent_turn_fn_before_inner_scope(
          v8_isolate, pscope, *selected_global_fn, dispatch->persistent_fallback_upd_epoch, dispatch->persistent_fast_hot_update_turn);
    } else {
      fn_local = resolve_persistent_turn_fn_before_inner_scope(
          v8_isolate, pscope, *selected_global_fn, dispatch->persistent_slot_turn_epoch, dispatch->persistent_fast_slot_turn);
    }
  } else {
    if (cls_entry != nullptr && !cls_entry->spec_hot_physics.IsEmpty()) {
      selected_global_fn = &cls_entry->spec_hot_physics;
      fn_local = resolve_persistent_turn_fn_before_inner_scope(
          v8_isolate, pscope, *selected_global_fn, cls_entry->persistent_phys_scope_epoch, cls_entry->persistent_hot_physics);
    } else if (!dispatch->fast_hot_physics_turn.IsEmpty()) {
      selected_global_fn = &dispatch->fast_hot_physics_turn;
      fn_local = resolve_persistent_turn_fn_before_inner_scope(
          v8_isolate, pscope, *selected_global_fn, dispatch->persistent_fallback_phys_epoch, dispatch->persistent_fast_hot_physics_turn);
    } else {
      fn_local = resolve_persistent_turn_fn_before_inner_scope(
          v8_isolate, pscope, *selected_global_fn, dispatch->persistent_slot_turn_epoch, dispatch->persistent_fast_slot_turn);
    }
  }

  ScopedV8RuntimeEntry entry(this);
  v8::HandleScope turn_hs(v8_isolate);
  if (V8_UNLIKELY(fn_local.IsEmpty())) fn_local = selected_global_fn->Get(v8_isolate);
  v8::TryCatch try_catch(v8_isolate);

  struct OuterTurnGuard {
    uint32_t *words;
    uint32_t saved;
    explicit OuterTurnGuard(V8ContextGuardState *g) noexcept
        : words(g->epoch_words), saved(g->epoch_words[3]) {
      if (V8_UNLIKELY(saved != 0u)) words[3] = 0u;
    }
    ~OuterTurnGuard() noexcept {
      if (V8_UNLIKELY(saved != 0u)) words[3] = saved;
    }
  } outer_guard(guard);

  const int32_t saved_dbg_slot = dispatch->pending_debug_state_slot;
  const uint32_t saved_dbg_method = dispatch->pending_debug_state_method;
  if (V8_UNLIKELY(saved_dbg_slot != -1)) dispatch->pending_debug_state_slot = -1;
  if (V8_UNLIKELY(saved_dbg_method != 0u)) dispatch->pending_debug_state_method = 0u;
  guard->epoch_words[5] = (matched_slot_idx << 8) | (method_id | 16u);
  guard->delta_word[0] = delta + 0.0;

  v8::Local<v8::Value> call_result;
  bool invoked = false;
  {
    ScopedV8OwnerThreadJsTurn turn_scope(typed_object_arena);
    invoked = fn_local->Call(pscope->local_context, pscope->undefined_value, 0, nullptr).ToLocal(&call_result);
    if (V8_UNLIKELY(invoked && pscope->callable_cache.explicit_microtask_policy &&
                    v8_microtask_queue_has_pending_fast(pscope->callable_cache.microtask_queue))) {
      v8_isolate->PerformMicrotaskCheckpoint();
    }
  }
  if (V8_UNLIKELY(!dispatch->deferred_reclaim_slots.empty())) dispatch->reclaim_flushed_hot_slots();

  int32_t raw_val = 0;
  if (V8_LIKELY(invoked && guard->epoch_words[7] == 0u && try_decode_v8_int32_fast(call_result, raw_val))) {
    const int32_t code = raw_val & 15;
    if (V8_LIKELY((raw_val & ~31) == 0 && (raw_val & 16) != 0 && code >= 1 && code <= 7 &&
        !debug_hook_enabled && !typed_object_arena->js_turn_journal_active_on_owner_thread_fast() &&
        verify_post_call_safepoint_clean_fast(typed_object_arena, sp_epoch, sp_clean_cached) &&
        !has_allocated_v8_native_variant_wrappers(native_variant_wrapper_state) &&
        guard->epoch_words[0] == cur_epoch && guard->epoch_words[2] == cur_epoch &&
        !dispatch->verified_console_entries.IsEmpty())) {
      if (V8_UNLIKELY(guard->epoch_words[1] != cur_epoch)) guard->epoch_words[1] = cur_epoch;
      evaluation_count += 2;
      function_call_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
      script_instance_debug_state_installs += 1;
      ++registered_lifecycle_calls;
      script_instance_data_results += 1;
      record_fast_console_drain_probe(
          v8_isolate, pscope->local_context, console_drain_script,
          console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies, true);
#endif
      return 1;
    }
  }

  return invoke_fused_delta_post_call_cold_bridge(
      this, v8_isolate, &pscope->local_context, &pscope->undefined_value, &try_catch,
      invoked, &call_result, cur_epoch, method_id, saved_dbg_slot, saved_dbg_method,
      [](V8Runtime *rt, void *iso_r, const void *ctx_r, const void *undef_r, void *tc_r,
         bool inv, const void *res_r, uint32_t ep, uint32_t mid, int32_t s_slot, uint32_t s_meth,
         NativeFastLifecycleOutcome &out) -> int {
        return rt->complete_outer_delta_slot_turn_post_call_cold(
            iso_r, ctx_r, undef_r, tc_r, inv, res_r, ep, mid, s_slot, s_meth, out);
      },
      runtime_ctx, fast_rec, on_non_trivial);
#else
  (void)typed_class_id; (void)typed_object_handle; (void)method_id; (void)delta;
  (void)slot_hint; (void)runtime_ctx; (void)fast_rec; (void)on_non_trivial;
  return 0;
#endif
}
#if defined(_MSC_VER)
#pragma code_seg()
#endif

int V8Runtime::try_dispatch_outer_delta_slot_turn_fast(
    uint32_t typed_class_id, uint64_t typed_object_handle, uint32_t method_id,
    double delta, NativeFastLifecycleOutcome &outcome, FastSlotHint *slot_hint) {
#if defined(GODOTTSX_WITH_V8)
  if ((method_id == 2 || method_id == 3) && slot_hint != nullptr) {
    uint64_t handle_copy = typed_object_handle;
    const int fused = try_dispatch_fused_clean_delta_turn_fast(
        typed_class_id, handle_copy, method_id, delta, *slot_hint,
        &outcome, nullptr,
        [](void *ctx, void *, uint32_t, NativeFastLifecycleOutcome &cold_out) {
          *static_cast<NativeFastLifecycleOutcome *>(ctx) = std::move(cold_out);
        });
    if (fused == 1) {
      outcome.handled = true; outcome.ok = true;
      outcome.fast_status = method_id == 2 ? FastLifecycleStatus::Updated : FastLifecycleStatus::PhysicsUpdated;
      return 1;
    }
    if (fused != 0) return fused > 0 ? 1 : fused;
  }
  if (debug_hook_enabled || isolate == nullptr || context == nullptr ||
      typed_binding_registry == nullptr || typed_object_arena == nullptr ||
      !typed_object_arena->is_owner_thread() ||
      typed_object_arena->js_turn_journal_active_fast() || !std::isfinite(delta)) {
    return 0;
  }
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  if (active_v8_entry_depth != 0u || typed_object_arena->has_active_external_v8_entry_fast() ||
      (persistent_isolate_entered ? (v8::Isolate::GetCurrent() != v8_isolate) : v8_isolate->IsInUse())) {
    return 0;
  }
  auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
  if (dispatch == nullptr || guard == nullptr || guard->epoch_words == nullptr ||
      guard->delta_word == nullptr || !dispatch->host_meta_cached ||
      dispatch->fast_slot_turn.IsEmpty() || dispatch->verified_console_entries.IsEmpty() ||
      slot_hint == nullptr || slot_hint->dispatch_id != dispatch->dispatch_id ||
      slot_hint->slot_index >= dispatch->hot_slots.size()) {
    return 0;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  if (use_legacy_console_drain_for_probe()) return 0;
#endif
  const uint32_t cur_epoch = guard->epoch_words[0];
  if (cur_epoch == 0 || cur_epoch != guard->epoch_words[1] || cur_epoch != guard->epoch_words[2]) return 0;
  if (!dispatch->deferred_reclaim_slots.empty()) dispatch->reclaim_flushed_hot_slots();
  const uint32_t matched_slot_idx = slot_hint->slot_index;
  auto &slot = dispatch->hot_slots[matched_slot_idx];
  if (!slot.occupied || slot.deferred_destroy_queued ||
      slot.generation != slot_hint->slot_generation || !slot.has_js_slot_strings) {
    return 0;
  }
  if (method_id != 6) {
    const V8TypedObjectRecord *rec = slot.owner_record;
    if (typed_class_id == 0 || slot.typed_class_id != typed_class_id ||
        (slot.typed_object_handle != typed_object_handle && slot.typed_object_handle != 0) ||
        rec == nullptr || slot.owner_arena_runtime_id != typed_object_arena->runtime_id() ||
        rec->opaque.arena != typed_object_arena ||
        rec->opaque.runtime_id != slot.owner_arena_runtime_id ||
        rec->opaque.generation != slot.owner_generation ||
        rec->opaque.class_id != typed_class_id || !rec->active || rec->finalization_complete ||
        rec->native_destroyed.load(std::memory_order_acquire) || rec->js_object.IsEmpty()) {
      return 0;
    }
    if (slot.typed_object_handle == 0 && typed_object_handle != 0) {
      slot.typed_object_handle = typed_object_handle; dispatch->sync_hot_slot_fast(matched_slot_idx, false);
    }
  }

  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  const auto &local_context = owner_ctx.local_context;
  v8::TryCatch try_catch(v8_isolate);
  if ((has_pending_v8_function_callable_cleanup() ||
       !typed_object_arena->refresh_js_owned_node_states_at_safepoint_fast() ||
       !typed_object_arena->drain_gc_queue_at_safepoint_deferred_native_destroy()) &&
      !enter_fast_turn_safepoint()) {
    outcome.handled = true;
    outcome.ok = false;
    outcome.set_fallback_js_result(last_error.duplicate(true));
    return 1;
  }

  struct OuterTurnGuard {
    uint32_t *words;
    uint32_t saved;
    explicit OuterTurnGuard(V8ContextGuardState *g) noexcept
        : words(g->epoch_words), saved(g->epoch_words[3]) {
      if (V8_UNLIKELY(saved != 0u)) words[3] = 0u;
    }
    ~OuterTurnGuard() noexcept {
      if (V8_UNLIKELY(saved != 0u)) words[3] = saved;
    }
  } outer_guard(guard);

  const int32_t saved_dbg_slot = dispatch->pending_debug_state_slot;
  const uint32_t saved_dbg_method = dispatch->pending_debug_state_method;
  if (V8_UNLIKELY(saved_dbg_slot != -1)) dispatch->pending_debug_state_slot = -1;
  if (V8_UNLIKELY(saved_dbg_method != 0u)) dispatch->pending_debug_state_method = 0u;
  guard->epoch_words[5] = (matched_slot_idx << 8) | (method_id | 16u);
  guard->delta_word[0] = delta != 0.0 ? delta : 0.0;

  const uint16_t cls_slot = slot.script_class_slot;
  const auto *cls_entry = cls_slot < dispatch->script_classes.size() ? &dispatch->script_classes[cls_slot] : nullptr;
  const v8::Global<v8::Function> *selected_turn_fn = &dispatch->fast_slot_turn;
  if (method_id == 2) {
    if (cls_entry != nullptr && !cls_entry->spec_hot_update.IsEmpty()) selected_turn_fn = &cls_entry->spec_hot_update;
    else if (!dispatch->fast_hot_update_turn.IsEmpty()) selected_turn_fn = &dispatch->fast_hot_update_turn;
  } else if (method_id == 3) {
    if (cls_entry != nullptr && !cls_entry->spec_hot_physics.IsEmpty()) selected_turn_fn = &cls_entry->spec_hot_physics;
    else if (!dispatch->fast_hot_physics_turn.IsEmpty()) selected_turn_fn = &dispatch->fast_hot_physics_turn;
  } else if (method_id == 5) {
    if (cls_entry != nullptr && !cls_entry->spec_hot_exit.IsEmpty()) selected_turn_fn = &cls_entry->spec_hot_exit;
    else if (!dispatch->fast_hot_exit_turn.IsEmpty()) selected_turn_fn = &dispatch->fast_hot_exit_turn;
  }

  const v8::Local<v8::Value> undef_recv = v8::Undefined(v8_isolate);
  v8::Local<v8::Value> call_result;
  bool invoked = false;
  {
    ScopedV8JsTurn turn_scope(typed_object_arena);
    invoked = selected_turn_fn->Get(v8_isolate)->Call(local_context, undef_recv, 0, nullptr).ToLocal(&call_result);
  }
  if (!dispatch->deferred_reclaim_slots.empty()) dispatch->reclaim_flushed_hot_slots();

  return complete_outer_delta_slot_turn_post_call_cold(
      v8_isolate, &local_context, &undef_recv, &try_catch,
      invoked, &call_result, cur_epoch, method_id, saved_dbg_slot, saved_dbg_method, outcome);
#else
  (void)typed_class_id; (void)typed_object_handle; (void)method_id;
  (void)delta; (void)outcome; (void)slot_hint;
  return 0;
#endif
}

int V8Runtime::try_dispatch_outer_exit_tree_cached_fast(
    uint32_t typed_class_id, uint64_t typed_object_handle,
    NativeFastLifecycleOutcome &outcome, FastSlotHint *slot_hint) {
#if defined(GODOTTSX_WITH_V8)
  if (debug_hook_enabled || isolate == nullptr || context == nullptr ||
      typed_binding_registry == nullptr || typed_object_arena == nullptr ||
      !typed_object_arena->is_owner_thread() || typed_object_arena->js_turn_journal_active_fast()) {
    return 0;
  }
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  if (active_v8_entry_depth != 0u || typed_object_arena->has_active_external_v8_entry_fast() ||
      (persistent_isolate_entered ? (v8::Isolate::GetCurrent() != v8_isolate) : v8_isolate->IsInUse())) {
    return 0;
  }
  auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
  if (dispatch == nullptr || guard == nullptr || guard->epoch_words == nullptr ||
      !dispatch->host_meta_cached || slot_hint == nullptr ||
      slot_hint->dispatch_id != dispatch->dispatch_id || slot_hint->slot_index >= dispatch->hot_slots.size()) {
    return 0;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  if (use_legacy_console_drain_for_probe()) return 0;
#endif
  const uint32_t cur_epoch = guard->epoch_words[0];
  const uint32_t idx = slot_hint->slot_index;
  auto &slot = dispatch->hot_slots[idx];
  if (cur_epoch == 0 || cur_epoch != guard->epoch_words[1] || cur_epoch != guard->epoch_words[2] ||
      !slot.occupied || slot.deferred_destroy_queued || slot.generation != slot_hint->slot_generation) {
    return 0;
  }
  bool hookless_probe_ok = true;
#if GODOTTSX_ENABLE_TEST_PROBES
  hookless_probe_ok = console_drain_script != nullptr;
#endif
  if (hookless_probe_ok && dispatch->slots_enabled() && idx < 65535u &&
      (dispatch->slot_flags_bytes[idx] & (1u | 4u)) == 4u) {
    if (guard->epoch_words[4] != cur_epoch && !dispatch->verify_hookless.IsEmpty()) {
      ScopedV8OwnerContext vh_ctx(this, v8_isolate, context);
      const auto &lctx = vh_ctx.local_context;
      v8::MicrotasksScope suppress_mt(lctx, v8::MicrotasksScope::kDoNotRunMicrotasks);
      v8::Local<v8::Value> vh_res;
      (void)dispatch->verify_hookless.Get(v8_isolate)->Call(lctx, v8::Undefined(v8_isolate), 0, nullptr).ToLocal(&vh_res);
    }
    if (guard->epoch_words[4] == cur_epoch) {
      const V8TypedObjectRecord *rec = slot.owner_record;
      if (typed_class_id != 0 && slot.typed_class_id == typed_class_id &&
          (slot.typed_object_handle == typed_object_handle || slot.typed_object_handle == 0) &&
          rec != nullptr && slot.owner_arena_runtime_id == typed_object_arena->runtime_id() &&
          rec->opaque.arena == typed_object_arena && rec->opaque.runtime_id == slot.owner_arena_runtime_id &&
          rec->opaque.generation == slot.owner_generation && rec->opaque.class_id == typed_class_id &&
          rec->active && !rec->finalization_complete &&
          !rec->native_destroyed.load(std::memory_order_acquire) && !rec->js_object.IsEmpty()) {
        if (slot.typed_object_handle == 0 && typed_object_handle != 0) {
          slot.typed_object_handle = typed_object_handle; dispatch->sync_hot_slot_fast(idx, false);
        }
        dispatch->slot_flags_bytes[idx] |= 2u;
        dispatch->pending_debug_state_slot = int32_t(idx);
        dispatch->pending_debug_state_method = 5;
        evaluation_count += 2;
        function_call_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
        script_instance_debug_state_installs += 1; ++registered_lifecycle_calls;
        script_instance_data_results += 1; ++console_drain_cache_hits; ++console_drain_empty_replies;
#endif
        outcome.handled = true; outcome.ok = true;
        outcome.fast_status = FastLifecycleStatus::ExitedTree;
        return 1;
      }
    }
  }
  return try_dispatch_outer_delta_slot_turn_fast(typed_class_id, typed_object_handle, 5u, 0.0, outcome, slot_hint);
#else
  (void)typed_class_id; (void)typed_object_handle; (void)outcome; (void)slot_hint;
  return 0;
#endif
}

bool V8Runtime::dispatch_native_typed_lifecycle_fast(
    const String &handle, const String &class_name, const String &source_path, Object *owner_object,
    uint32_t typed_class_id, uint64_t typed_object_handle, bool plain_source_lines, bool register_first,
    uint32_t method_id, const String &event_type, bool has_delta, double delta,
    NativeFastLifecycleOutcome &outcome, void (*on_registered)(void *), void *on_registered_ctx,
    FastSlotHint *slot_hint, void *known_owner_record, bool owner_identity_checked,
    const char *ascii_handle, uint32_t ascii_handle_len) {
  outcome.reset();
#if defined(GODOTTSX_WITH_V8)
  if (plain_source_lines && !register_first && (method_id == 2 || method_id == 3) && has_delta) {
    const int fast_res = try_dispatch_outer_delta_slot_turn_fast(
        typed_class_id, typed_object_handle, method_id, delta, outcome, slot_hint);
    if (fast_res != 0) {
      return fast_res > 0;
    }
  }
  if (!plain_source_lines || debug_hook_enabled || isolate == nullptr || context == nullptr ||
      typed_binding_registry == nullptr || typed_object_arena == nullptr ||
      !typed_object_arena->is_owner_thread()) {
    return false;
  }
  if (method_id != 1 && method_id != 2 && method_id != 3 && method_id != 5 && method_id != 6) {
    return false;
  }
  if (has_delta && !std::isfinite(delta)) {
    return false;
  }
  auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
  if (dispatch == nullptr || dispatch->fast_turn.IsEmpty() ||
      (register_first && (dispatch->can_fast_register.IsEmpty() || dispatch->fast_register.IsEmpty()))) {
    return false;
  }
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);

  if (!register_first && (method_id == 5 || method_id == 6) && !has_delta &&
      guard != nullptr && guard->epoch_words != nullptr &&
      dispatch->host_meta_cached &&
      slot_hint != nullptr &&
      slot_hint->dispatch_id == dispatch->dispatch_id &&
      slot_hint->slot_index < dispatch->hot_slots.size() &&
      slot_hint->slot_index < 65535u) {
    const uint32_t cur_epoch = guard->epoch_words[0];
    const uint32_t idx = slot_hint->slot_index;
    const auto &slot = dispatch->hot_slots[idx];
    bool probe_ok = true;
#if GODOTTSX_ENABLE_TEST_PROBES
    probe_ok = !use_legacy_console_drain_for_probe() && console_drain_script != nullptr;
#endif
    if (probe_ok && cur_epoch != 0 &&
        guard->epoch_words[1] == cur_epoch &&
        guard->epoch_words[2] == cur_epoch &&
        slot.occupied && !slot.deferred_destroy_queued &&
        slot.generation == slot_hint->slot_generation &&
        dispatch->slots_enabled() &&
        (dispatch->slot_flags_bytes[idx] & (method_id == 5 ? 4u : (4u | 8u))) != 0) {
      if (guard->epoch_words[4] != cur_epoch &&
          !dispatch->verify_hookless.IsEmpty()) {
        if (!typed_object_arena->js_turn_journal_active_fast() && !is_in_use()) {
          ScopedV8OwnerContext vh_ctx(this, v8_isolate, context);
          const auto &lctx = vh_ctx.local_context;
          v8::MicrotasksScope suppress_mt(lctx, v8::MicrotasksScope::kDoNotRunMicrotasks);
          v8::Local<v8::Value> vh_res;
          (void)dispatch->verify_hookless.Get(v8_isolate)
              ->Call(lctx, v8::Undefined(v8_isolate), 0, nullptr)
              .ToLocal(&vh_res);
        } else if (typed_object_arena->js_turn_journal_active_fast() && v8_isolate->InContext()) {
          v8::HandleScope hs(v8_isolate);
          const auto lctx = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
          if (v8_isolate->GetCurrentContext() == lctx) {
            v8::MicrotasksScope suppress_mt(lctx, v8::MicrotasksScope::kDoNotRunMicrotasks);
            v8::Local<v8::Value> vh_res;
            (void)dispatch->verify_hookless.Get(v8_isolate)
                ->Call(lctx, v8::Undefined(v8_isolate), 0, nullptr)
                .ToLocal(&vh_res);
          }
        }
      }
      if (guard->epoch_words[4] == cur_epoch) {
        bool console_known_empty = false;
        if (!typed_object_arena->js_turn_journal_active_fast() && !is_in_use()) {
          console_known_empty = true;
        } else if (typed_object_arena->js_turn_journal_active_fast() && v8_isolate->InContext() &&
                   !dispatch->verified_console_entries.IsEmpty() &&
                   dispatch->verified_console_entries.Get(v8_isolate)->Length() == 0) {
          console_known_empty = true;
        }
        if (console_known_empty) {
          if (method_id == 5) {
            const V8TypedObjectRecord *rec = slot.owner_record;
            if (typed_class_id != 0 &&
                slot.typed_class_id == typed_class_id &&
                (slot.typed_object_handle == typed_object_handle || slot.typed_object_handle == 0) &&
                rec != nullptr &&
                slot.owner_arena_runtime_id == typed_object_arena->runtime_id() &&
                rec->opaque.arena == typed_object_arena &&
                rec->opaque.runtime_id == slot.owner_arena_runtime_id &&
                rec->opaque.generation == slot.owner_generation &&
                rec->opaque.class_id == typed_class_id &&
                rec->active && !rec->finalization_complete &&
                !rec->native_destroyed.load(std::memory_order_acquire) &&
                !rec->js_object.IsEmpty() &&
                (dispatch->slot_flags_bytes[idx] & (1u | 4u)) == 4u) {
              if (slot.typed_object_handle == 0 && typed_object_handle != 0) {
                dispatch->hot_slots[idx].typed_object_handle = typed_object_handle; dispatch->sync_hot_slot_fast(idx, false);
              }
              dispatch->slot_flags_bytes[idx] |= 2u;
              dispatch->pending_debug_state_slot = int32_t(idx);
              dispatch->pending_debug_state_method = 5;
              evaluation_count += 2;
              function_call_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
              script_instance_debug_state_installs += 1;
              ++registered_lifecycle_calls;
              script_instance_data_results += 1;
              ++console_drain_cache_hits;
              ++console_drain_empty_replies;
#endif
              outcome.handled = true;
              outcome.ok = true;
              outcome.fast_status = FastLifecycleStatus::ExitedTree;
              return true;
            }
          } else {
            if ((dispatch->slot_flags_bytes[idx] & (4u | 8u)) != 0) {
              dispatch->slot_flags_bytes[idx] &= static_cast<uint8_t>(~2u);
              dispatch->pending_debug_state_slot = int32_t(idx);
              dispatch->pending_debug_state_method = 6;
              evaluation_count += 2;
              function_call_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
              script_instance_debug_state_installs += 1;
              ++registered_lifecycle_calls;
              script_instance_data_results += 1;
              ++console_drain_cache_hits;
              ++console_drain_empty_replies;
#endif
              outcome.handled = true;
              outcome.ok = true;
              outcome.fast_status = FastLifecycleStatus::EnteredTree;
              return true;
            }
          }
        }
      }
    }
  }

  if (!register_first && (method_id == 5 || method_id == 6) && !has_delta) {
    const int fast_res = try_dispatch_outer_delta_slot_turn_fast(
        typed_class_id, typed_object_handle, method_id, 0.0, outcome, slot_hint);
    if (fast_res != 0) {
      return fast_res > 0;
    }
  }

  if (!dispatch->deferred_reclaim_slots.empty()) {
    dispatch->reclaim_flushed_hot_slots();
  }
  uint32_t matched_slot_idx = UINT32_MAX;
  if (!register_first && slot_hint != nullptr &&
      slot_hint->dispatch_id == dispatch->dispatch_id &&
      slot_hint->slot_index < dispatch->hot_slots.size()) {
    const auto &slot = dispatch->hot_slots[slot_hint->slot_index];
    if (slot.occupied && !slot.deferred_destroy_queued &&
        slot.generation == slot_hint->slot_generation) {
      matched_slot_idx = slot_hint->slot_index;
    }
  }

  const bool already_entered_isolate =
      typed_object_arena->js_turn_journal_active_fast() && v8_isolate->InContext();
  const bool was_isolate_idle = !already_entered_isolate && !is_in_use();
  const bool skip_turn_scopes = already_entered_isolate || can_use_persistent_owner_context_fast();
  ScopedV8RuntimeEntry entry_guard(this);
  OptionalV8IsolateScope isolate_scope(v8_isolate, skip_turn_scopes);
  v8::HandleScope handle_scope(v8_isolate);
  const auto local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  OptionalV8ContextScope context_scope(
      local_context,
      skip_turn_scopes && (!already_entered_isolate || v8_isolate->GetCurrentContext() == local_context));
  v8::TryCatch try_catch(v8_isolate);
  const auto undef_recv = v8::Undefined(v8_isolate);

  if (!verify_dispatch_no_callbacks(v8_isolate, local_context, dispatch, guard)) {
#if GODOTTSX_ENABLE_TEST_PROBES
    if (!register_first) {
      ++registered_lifecycle_declines;
    }
#endif
    return false;
  }

  v8::Local<v8::String> lazy_v8_handle;
  auto ensure_v8_handle = [&]() -> bool {
    if (!lazy_v8_handle.IsEmpty()) {
      return true;
    }
    if ((register_first && slot_hint != nullptr && ascii_handle != nullptr && ascii_handle_len > 0) ||
        (handle.is_empty() && ascii_handle != nullptr && ascii_handle_len > 0)) {
      (void)v8::String::NewFromOneByte(
          v8_isolate,
          reinterpret_cast<const uint8_t *>(ascii_handle),
          v8::NewStringType::kNormal,
          static_cast<int>(ascii_handle_len))
          .ToLocal(&lazy_v8_handle);
    } else if (register_first && slot_hint != nullptr) {
      lazy_v8_handle = fast_make_v8_string_ascii_or_utf8(v8_isolate, handle);
    } else {
      lazy_v8_handle = get_cached_dispatch_string(v8_isolate, dispatch, handle);
    }
    return !lazy_v8_handle.IsEmpty();
  };
  const bool slot_has_cached_strings = !register_first &&
      matched_slot_idx < dispatch->hot_slots.size() &&
      dispatch->hot_slots[matched_slot_idx].has_js_slot_strings;
  if (!slot_has_cached_strings && !ensure_v8_handle()) {
    return false;
  }

  if (!register_first && method_id != 6) {
    if (typed_class_id == 0 || (typed_object_handle == 0 && matched_slot_idx >= dispatch->hot_slots.size())) {
      return false;
    }
    bool cached_wrapper_live = false;
    if (matched_slot_idx < dispatch->hot_slots.size()) {
      auto &slot = dispatch->hot_slots[matched_slot_idx];
      const V8TypedObjectRecord *rec = slot.owner_record;
      if (slot.typed_class_id == typed_class_id &&
          (slot.typed_object_handle == typed_object_handle || slot.typed_object_handle == 0) &&
          rec != nullptr &&
          slot.owner_arena_runtime_id == typed_object_arena->runtime_id() &&
          rec->opaque.arena == typed_object_arena &&
          rec->opaque.runtime_id == slot.owner_arena_runtime_id &&
          rec->opaque.generation == slot.owner_generation &&
          rec->opaque.class_id == typed_class_id &&
          rec->active && !rec->finalization_complete &&
          !rec->native_destroyed.load(std::memory_order_acquire) &&
          !rec->js_object.IsEmpty()) {
        if (slot.typed_object_handle == 0 && typed_object_handle != 0) {
          slot.typed_object_handle = typed_object_handle; dispatch->sync_hot_slot_fast(matched_slot_idx, false);
        }
        cached_wrapper_live = true;
      }
    }
    if (!cached_wrapper_live) {
      if (typed_object_handle == 0) {
        return false;
      }
      for (const auto &entry : dispatch->owner_cache) {
        if (entry.handle == typed_object_handle && entry.record != nullptr &&
            typed_object_arena->owns_record(entry.record) &&
            entry.record->active &&
            !entry.record->finalization_complete &&
            entry.record->opaque.generation == entry.generation &&
            entry.record->opaque.class_id == typed_class_id &&
            !entry.record->native_destroyed.load(std::memory_order_acquire) &&
            !entry.record->js_object.IsEmpty()) {
          cached_wrapper_live = true;
          break;
        }
      }
    }
    if (!cached_wrapper_live) {
      if (!typed_binding_registry->retain_object(typed_object_handle)) {
        return false;
      }
      Object *native_owner = typed_binding_registry->resolve_object_ptr_for_lifetime_guard(
          typed_object_handle, typed_class_id);
      V8TypedObjectRecord *record =
          native_owner == nullptr ? nullptr : typed_object_arena->find_identity_record(native_owner);
      const bool wrapper_live = record != nullptr &&
          record->opaque.class_id == typed_class_id &&
          !record->native_destroyed.load(std::memory_order_acquire) &&
          !record->js_object.IsEmpty();
      if (!typed_binding_registry->release_object(typed_object_handle) || !wrapper_live) {
        return false;
      }
      auto &slot = dispatch->owner_cache[dispatch->next_owner_slot];
      slot = { typed_object_handle, record, record->opaque.generation, typed_class_id };
      dispatch->next_owner_slot = (dispatch->next_owner_slot + 1) & (dispatch->owner_cache.size() - 1);
      if (matched_slot_idx < dispatch->hot_slots.size()) {
        auto &hs = dispatch->hot_slots[matched_slot_idx];
        hs.typed_class_id = typed_class_id;
        hs.typed_object_handle = typed_object_handle;
        hs.owner_record = record;
        hs.owner_generation = record->opaque.generation;
        hs.owner_arena_runtime_id = typed_object_arena->runtime_id(); dispatch->sync_hot_slot_fast(matched_slot_idx, true);
      }
    }
  }

  if (!already_entered_isolate &&
      typed_object_arena->has_pending_fast_turn_safepoint_work() &&
      !enter_fast_turn_safepoint()) {
    outcome.handled = true;
    outcome.ok = false;
    outcome.set_fallback_js_result(last_error.duplicate(true));
    return true;
  }

  struct ScopedEpochWord3 {
    uint32_t *words = nullptr;
    uint32_t saved = 0;
    uint32_t saved7 = 0;
    bool nested = false;
    ScopedEpochWord3(V8ContextGuardState *g, bool is_nested) noexcept
        : words(g != nullptr ? g->epoch_words : nullptr),
          saved(words != nullptr ? words[3] : 0u),
          saved7((is_nested && words != nullptr) ? words[7] : 0u),
          nested(is_nested) {
      if (words != nullptr) {
        words[3] = 0u;
        if (is_nested) words[7] = 0u;
      }
    }
    ~ScopedEpochWord3() {
      if (words != nullptr) {
        words[3] = saved;
        if (nested) {
          if (saved7 != 0u &&
              words[0] != 0u &&
              words[0] == words[2] &&
              (saved7 & 0x7fffffffu) == (words[0] & 0x7fffffffu)) {
            words[7] = saved7;
          } else {
            words[7] = 0u;
          }
        }
      }
    }
  } scoped_epoch_word3(guard, already_entered_isolate);

  v8::Local<v8::String> lazy_v8_event_type;
  v8::Local<v8::String> lazy_v8_source_path;
  auto ensure_turn_strings = [&]() -> bool {
    if (!ensure_v8_handle()) {
      return false;
    }
    if (lazy_v8_event_type.IsEmpty()) {
      lazy_v8_event_type = get_event_type_v8_string(v8_isolate, dispatch, method_id, event_type);
    }
    if (lazy_v8_source_path.IsEmpty()) {
      lazy_v8_source_path = get_cached_meta_string(v8_isolate, dispatch, source_path);
    }
    return !lazy_v8_event_type.IsEmpty() && !lazy_v8_source_path.IsEmpty();
  };

  const auto drain_into_outcome = [&](bool record_turn_probe = true) {
    const auto drain_status = try_drain_fast_console_in_scope(
        v8_isolate, local_context, dispatch, guard, debug_hook_enabled, evaluation_count,
        &outcome.fast_console_entries
#if GODOTTSX_ENABLE_TEST_PROBES
        , console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies
#endif
        , record_turn_probe);
    if (drain_status == FastConsoleDrainStatus::Declined) {
      Array drained = drain_console_entries();
      if (!drained.is_empty()) {
        outcome.set_console_entries(drained);
      }
    }
  };

  v8::Local<v8::Value> call_result;
  bool invoked = false;
  bool fused_register_and_start_used = false;
  bool direct_start_promise_used = false;
  uint32_t dispatch_epoch_before =
      (guard != nullptr && guard->epoch_words != nullptr) ? guard->epoch_words[0] : 0;
  bool allow_js_console_fast = !debug_hook_enabled &&
      guard != nullptr && guard->epoch_words != nullptr &&
      guard->epoch_words[0] != 0 &&
      guard->epoch_words[0] == guard->epoch_words[2];
#if GODOTTSX_ENABLE_TEST_PROBES
  allow_js_console_fast = allow_js_console_fast && !use_legacy_console_drain_for_probe();
#endif
  uint32_t packed_method_id = method_id | (allow_js_console_fast ? 16u : 0u);

  if (register_first) {
    const auto str_cow = [](const String &s) noexcept -> uintptr_t {
      return *reinterpret_cast<const uintptr_t *>(s._native_ptr());
    };
    const auto str_empty_fast = [&](const String &s) noexcept -> bool {
      return str_cow(s) == 0 || s.is_empty();
    };
    if (typed_class_id == 0 || (typed_object_handle == 0 && owner_object == nullptr) || !ensure_v8_handle()) {
      if (!already_entered_isolate) (void)exit_fast_turn_safepoint(true);
      return false;
    }
    v8::Local<v8::String> v8_class_name;
    bool class_has_own_factory = false;
    uint16_t resolved_cls_slot = 0xFFFFu;
    size_t matched_mru_idx = dispatch->reg_fast_mru.size();
    const uint32_t cur_reg_ep =
        (guard != nullptr && guard->epoch_words != nullptr) ? guard->epoch_words[0] : 0;
    const uintptr_t cls_cow = str_cow(class_name);
    const uintptr_t src_cow = str_cow(source_path);
    bool hit_reg_mru = false;
    if (cur_reg_ep != 0 &&
        cls_cow != 0 &&
        dispatch->host_meta_cached &&
        cur_reg_ep == dispatch->verified_register_epoch &&
        !dispatch->cached_factories.IsEmpty()) {
      for (size_t mi = 0; mi < dispatch->reg_fast_mru.size(); ++mi) {
        const auto &rm = dispatch->reg_fast_mru[mi];
        if (rm.epoch == cur_reg_ep &&
            str_cow(rm.cls_key) == cls_cow &&
            str_cow(rm.src_key) == src_cow &&
            !rm.v8_cls.IsEmpty() &&
            (!rm.v8_src.IsEmpty() || str_empty_fast(source_path))) {
          v8_class_name = rm.v8_cls.Get(v8_isolate);
          lazy_v8_source_path = !rm.v8_src.IsEmpty()
              ? rm.v8_src.Get(v8_isolate)
              : v8::String::Empty(v8_isolate);
          class_has_own_factory = true;
          resolved_cls_slot = rm.script_class_slot;
          matched_mru_idx = mi;
          hit_reg_mru = true;
          break;
        }
      }
    }
    if (!hit_reg_mru) {
      if (lazy_v8_source_path.IsEmpty()) {
        lazy_v8_source_path = get_cached_meta_string(v8_isolate, dispatch, source_path);
        if (lazy_v8_source_path.IsEmpty()) {
          if (!already_entered_isolate) (void)exit_fast_turn_safepoint(true);
          return false;
        }
      }
      v8_class_name = get_cached_meta_string(v8_isolate, dispatch, class_name);
      if (v8_class_name.IsEmpty() ||
          !verify_register_no_callbacks(
              v8_isolate,
              local_context,
              dispatch,
              guard,
              class_name,
              v8_class_name,
              class_has_own_factory,
              resolved_cls_slot)) {
        if (!already_entered_isolate) (void)exit_fast_turn_safepoint(true);
        return false;
      }
      if (class_has_own_factory && guard != nullptr && guard->epoch_words != nullptr &&
          guard->epoch_words[0] != 0 &&
          guard->epoch_words[0] == dispatch->verified_register_epoch) {
        matched_mru_idx = dispatch->next_reg_fast_mru & (dispatch->reg_fast_mru.size() - 1u);
        dispatch->next_reg_fast_mru += 1;
        auto &dst = dispatch->reg_fast_mru[matched_mru_idx];
        dst.cls_key = class_name;
        dst.src_key = source_path;
        dst.v8_cls.Reset(v8_isolate, v8_class_name);
        if (str_empty_fast(source_path)) {
          dst.v8_src.Reset();
        } else {
          dst.v8_src.Reset(v8_isolate, lazy_v8_source_path);
        }
        dst.epoch = dispatch->verified_register_epoch;
        dst.script_class_slot = resolved_cls_slot;
      }
    }

    const bool can_use_fused = method_id == 1 && !has_delta &&
        class_has_own_factory &&
        ((ascii_handle != nullptr && ascii_handle_len > 0) || !str_empty_fast(handle)) &&
        (hit_reg_mru || !str_empty_fast(class_name)) &&
        !dispatch->fast_register_and_start.IsEmpty() &&
        !dispatch->canonical_register.IsEmpty() &&
        !dispatch->cached_factories.IsEmpty() &&
        !dispatch->cached_stock_reg_typed.IsEmpty() &&
        guard != nullptr && guard->epoch_words != nullptr &&
        guard->epoch_words[0] != 0 &&
        guard->epoch_words[0] == guard->epoch_words[1] &&
        guard->epoch_words[0] == dispatch->verified_register_epoch;

    const int32_t saved_reg_dbg_slot = dispatch->pending_debug_state_slot;
    const uint32_t saved_reg_dbg_method = dispatch->pending_debug_state_method;
    uint32_t reg_dbg_packed = 0;
    if (can_use_fused && saved_reg_dbg_slot >= 0 &&
        uint32_t(saved_reg_dbg_slot) < dispatch->hot_slots.size() &&
        uint32_t(saved_reg_dbg_slot) < 65535u &&
        dispatch->hot_slots[size_t(saved_reg_dbg_slot)].has_js_slot_strings) {
      reg_dbg_packed = pack_pending_dbg_state(saved_reg_dbg_slot, saved_reg_dbg_method);
      dispatch->pending_debug_state_slot = -1;
      dispatch->pending_debug_state_method = 0;
    } else if (dispatch->pending_debug_state_slot >= 0) {
      flush_pending_hookless_state_in_scope(v8_isolate, local_context, dispatch, guard, true);
    }

    v8::Local<v8::Object> owner_wrapper;
    V8TypedObjectRecord *resolved_owner_record = nullptr;
    bool owner_wrapper_ready = false;
    auto restore_reg_dbg_and_flush = [&]() {
      if (dispatch->slot_ctrl_words != nullptr) {
        dispatch->slot_ctrl_words[4] = 0;
      }
      if (reg_dbg_packed != 0) {
        dispatch->pending_debug_state_slot = saved_reg_dbg_slot;
        dispatch->pending_debug_state_method = saved_reg_dbg_method;
        reg_dbg_packed = 0;
        flush_pending_hookless_state_in_scope(v8_isolate, local_context, dispatch, guard, true);
      }
    };
    auto materialize_owner_wrapper = [&]() -> bool {
      if (owner_wrapper_ready) {
        return true;
      }
      if (owner_object != nullptr) {
        V8TypedObjectRecord *existing = nullptr;
        if (owner_identity_checked) {
          auto *cand_rec = static_cast<V8TypedObjectRecord *>(known_owner_record);
          if (cand_rec != nullptr &&
              cand_rec->opaque.arena == typed_object_arena &&
              cand_rec->opaque.runtime_id == typed_object_arena->runtime_id()) {
            existing = cand_rec;
          }
        } else {
          existing = typed_object_arena->find_identity_record(owner_object);
        }
        if (existing != nullptr &&
            existing->active && !existing->finalization_complete &&
            existing->opaque.class_id == typed_class_id &&
            !existing->native_destroyed.load(std::memory_order_acquire) &&
            !existing->js_object.IsEmpty()) {
          owner_wrapper = existing->js_object.Get(v8_isolate);
          resolved_owner_record = existing;
          owner_wrapper_ready = true;
          return true;
        }
        if (typed_object_handle == 0) {
          if (!materialize_v8_borrowed_known_node_owner(
                   v8_isolate,
                   local_context,
                   typed_binding_registry,
                   typed_class_id,
                   owner_object,
                   resolved_owner_record)
                   .ToLocal(&owner_wrapper)) {
            restore_reg_dbg_and_flush();
            if (!already_entered_isolate) (void)exit_fast_turn_safepoint();
            return false;
          }
          owner_wrapper_ready = true;
          return true;
        }
      }
      GodotTSXTypedReturnValue owner_rv{};
      if (typed_object_handle != 0) {
        if (!typed_binding_registry->retain_object(typed_object_handle)) {
          restore_reg_dbg_and_flush();
          if (!already_entered_isolate) (void)exit_fast_turn_safepoint();
          return false;
        }
        owner_rv = GodotTSXTypedReturnValue{
          GodotTSXTypedReturnKind::OBJECT_HANDLE,
          GodotTSXTypedValueCodec::encode_object(typed_class_id, typed_object_handle),
          Variant()
        };
      } else {
        owner_rv = GodotTSXTypedReturnValue{
          GodotTSXTypedReturnKind::OBJECT_POINTER,
          GodotTSXTypedValueCodec::encode_object_pointer(typed_class_id, owner_object),
          Variant()
        };
      }
      v8::Local<v8::Value> materialized_val;
      if (!godot_typed_return_to_v8_value(
              v8_isolate, local_context, typed_binding_registry, owner_rv).ToLocal(&materialized_val) ||
          !materialized_val->IsObject() || materialized_val->IsNull()) {
        restore_reg_dbg_and_flush();
        if (!already_entered_isolate) (void)exit_fast_turn_safepoint();
        return false;
      }
      owner_wrapper = materialized_val.As<v8::Object>();
      owner_wrapper_ready = true;
      if (owner_object != nullptr) {
        if (V8TypedObjectRecord *rec = typed_object_arena->find_identity_record(owner_object)) {
          if (rec->opaque.class_id == typed_class_id &&
              !rec->native_destroyed.load(std::memory_order_acquire) &&
              !rec->js_object.IsEmpty()) {
            resolved_owner_record = rec;
            if (typed_object_handle != 0) {
              auto &slot = dispatch->owner_cache[dispatch->next_owner_slot];
              slot = { typed_object_handle, rec, rec->opaque.generation, typed_class_id };
              dispatch->next_owner_slot = (dispatch->next_owner_slot + 1) & (dispatch->owner_cache.size() - 1);
            }
          }
        }
      }
      return true;
    };

    const uint32_t reg_slot_idx =
        slot_hint != nullptr ? dispatch->alloc_hot_slot(v8_isolate, local_context) : UINT32_MAX;
    auto bind_registered_hot_slot = [&]() {
      if (reg_slot_idx < dispatch->hot_slots.size() && slot_hint != nullptr) {
        const uint32_t post_ep =
            (guard != nullptr && guard->epoch_words != nullptr) ? guard->epoch_words[0] : 0;
        if (resolved_cls_slot == 0xFFFFu && post_ep != 0) {
          resolved_cls_slot = query_and_ingest_script_class_slot(
              v8_isolate, local_context, dispatch, post_ep, class_name, v8_class_name);
          if (resolved_cls_slot != 0xFFFFu && matched_mru_idx < dispatch->reg_fast_mru.size() &&
              dispatch->reg_fast_mru[matched_mru_idx].epoch == post_ep) {
            dispatch->reg_fast_mru[matched_mru_idx].script_class_slot = resolved_cls_slot;
          }
        }
        auto &hs = dispatch->hot_slots[reg_slot_idx];
        hs.verified_epoch = post_ep;
        hs.script_class_slot = resolved_cls_slot;
        hs.typed_class_id = typed_class_id;
        hs.typed_object_handle = typed_object_handle;
        hs.owner_record = resolved_owner_record;
        hs.owner_generation =
            resolved_owner_record != nullptr ? resolved_owner_record->opaque.generation : 0;
        hs.owner_arena_runtime_id = typed_object_arena->runtime_id();
        hs.has_js_slot_strings = true; dispatch->sync_hot_slot_fast(reg_slot_idx, true);
        slot_hint->dispatch_id = dispatch->dispatch_id;
        slot_hint->slot_index = reg_slot_idx;
        slot_hint->slot_generation = hs.generation;
      }
    };
    auto abandon_reg_hot_slot = [&]() noexcept {
      if (reg_slot_idx < dispatch->hot_slots.size()) {
        dispatch->release_hot_slot_immediate(reg_slot_idx);
      }
    };

    if (can_use_fused) {
      if (!materialize_owner_wrapper()) {
        abandon_reg_hot_slot();
        return false;
      }
      dispatch_epoch_before = guard->epoch_words[0];
      allow_js_console_fast = !debug_hook_enabled &&
          guard->epoch_words[0] != 0 &&
          guard->epoch_words[0] == guard->epoch_words[2];
#if GODOTTSX_ENABLE_TEST_PROBES
      allow_js_console_fast = allow_js_console_fast && !use_legacy_console_drain_for_probe();
#endif
      packed_method_id = method_id | (allow_js_console_fast ? 16u : 0u);
      const uint32_t js_reg_slot = reg_slot_idx < dispatch->hot_slots.size()
          ? reg_slot_idx
          : 0x03ffffffu;
      guard->epoch_words[3] = 0;
      guard->epoch_words[5] = packed_method_id | (js_reg_slot << 5);
      if (dispatch->slot_ctrl_words != nullptr) {
        dispatch->slot_ctrl_words[4] = reg_dbg_packed;
      }

      v8::Local<v8::Value> fused_argv[] = {
          lazy_v8_handle,
          v8_class_name,
          owner_wrapper,
          lazy_v8_source_path,
          dispatch->cached_factories.Get(v8_isolate),
      };
      bool tried_hookless_entry = false;
      if (reg_slot_idx < dispatch->hot_slots.size() &&
          resolved_cls_slot < dispatch->script_classes.size()) {
        auto &sc = dispatch->script_classes[resolved_cls_slot];
        if (sc.is_hookless &&
            sc.verified_epoch == dispatch_epoch_before &&
            !sc.spec_register_hookless.IsEmpty()) {
          tried_hookless_entry = true;
          {
            ScopedV8JsTurn turn_scope(typed_object_arena);
            invoked = sc.spec_register_hookless.Get(v8_isolate)
                ->Call(local_context, undef_recv, 5, fused_argv)
                .ToLocal(&call_result);
          }
          if (invoked && call_result->IsInt32() &&
              call_result.As<v8::Int32>()->Value() == -202) {
            sc.verified_epoch = 0;
            invoked = false;
            tried_hookless_entry = false;
            call_result.Clear();
            guard->epoch_words[3] = 0;
            guard->epoch_words[5] = packed_method_id | (js_reg_slot << 5);
          }
        }
      }
      if (!tried_hookless_entry) {
        ScopedV8JsTurn turn_scope(typed_object_arena);
        invoked = dispatch->fast_register_and_start.Get(v8_isolate)
            ->Call(local_context, undef_recv, 5, fused_argv)
            .ToLocal(&call_result);
      }
      if (!dispatch->deferred_reclaim_slots.empty()) {
        dispatch->reclaim_flushed_hot_slots();
      }
      const uint32_t stage_word = guard->epoch_words[3];

      if (invoked && call_result->IsInt32() &&
          (call_result.As<v8::Int32>()->Value() == -200 ||
           call_result.As<v8::Int32>()->Value() == -201)) {
        if (call_result.As<v8::Int32>()->Value() == -200) {
          restore_reg_dbg_and_flush();
        } else {
          if (dispatch->slot_ctrl_words != nullptr) dispatch->slot_ctrl_words[4] = 0;
          reg_dbg_packed = 0;
        }
        guard->epoch_words[3] = 0;
        invoked = false;
        call_result.Clear();
      } else {
        if (dispatch->slot_ctrl_words != nullptr) dispatch->slot_ctrl_words[4] = 0;
        reg_dbg_packed = 0;
        if (!invoked) {
          if (stage_word == 0) {
            abandon_reg_hot_slot();
            last_error = make_exception_error("v8_exception", try_catch, JSB_OBF_GD_STR("__godottsxNativeRegisterInstance", 0x57a2b30fu));
            (void)exit_fast_turn_safepoint();
            outcome.handled = true;
            outcome.ok = false;
            outcome.set_fallback_js_result(last_error.duplicate(true));
            return true;
          }
          bind_registered_hot_slot();
          matched_slot_idx = reg_slot_idx;
          function_call_count += 1;
          outcome.registered = true;
#if GODOTTSX_ENABLE_TEST_PROBES
          script_instance_data_results += 1;
          native_registration_status_replies += 1;
#endif
          if (on_registered != nullptr) {
            on_registered(on_registered_ctx);
          }
        } else if (call_result->IsInt32() && call_result.As<v8::Int32>()->Value() <= -100) {
          abandon_reg_hot_slot();
          const int32_t reg_code = -(call_result.As<v8::Int32>()->Value() + 100);
          (void)exit_fast_turn_safepoint();
          function_call_count += 1;
          Dictionary err;
          err["ok"] = false;
          err["handle"] = !handle.is_empty()
              ? handle
              : (ascii_handle != nullptr && ascii_handle_len > 0
                    ? String::utf8(ascii_handle, static_cast<int64_t>(ascii_handle_len))
                    : String());
          if (reg_code == 2) {
            err["status"] = "missing_factory";
            err["errorCode"] = "ts_behaviour_factory_missing";
          } else if (reg_code == 3) {
            err["status"] = "already_registered";
            err["errorCode"] = "ts_instance_register_failed";
          } else {
            err["errorCode"] = "ts_instance_register_failed";
          }
          outcome.handled = true;
          outcome.ok = false;
          outcome.set_fallback_js_result(err);
          return true;
        } else {
          bind_registered_hot_slot();
          matched_slot_idx = reg_slot_idx;
          if (stage_word == 3u) {
            direct_start_promise_used = true;
          }
          function_call_count += 1;
          outcome.registered = true;
#if GODOTTSX_ENABLE_TEST_PROBES
          script_instance_data_results += 1;
          native_registration_status_replies += 1;
#endif
          if (on_registered != nullptr) {
            on_registered(on_registered_ctx);
          }
          if (call_result->IsInt32() && call_result.As<v8::Int32>()->Value() == 256) {
            dispatch->host_meta_cached = false;
            guard->epoch_words[1] = 0;
            (void)exit_fast_turn_safepoint();
#if GODOTTSX_ENABLE_TEST_PROBES
            ++registered_lifecycle_declines;
#endif
            return false;
          }
        }
        fused_register_and_start_used = true;
      }
    }

    if (!fused_register_and_start_used) {
      v8::Local<v8::Value> check_argv[] = { lazy_v8_handle, v8_class_name };
      v8::Local<v8::Value> check_res;
      bool check_called = false;
      {
        ScopedV8JsTurn turn_scope(typed_object_arena);
        check_called = dispatch->can_fast_register.Get(v8_isolate)
            ->Call(local_context, undef_recv, 2, check_argv)
            .ToLocal(&check_res);
      }
      dispatch->reclaim_flushed_hot_slots();
      if (!check_called || !check_res->IsInt32()) { abandon_reg_hot_slot(); (void)exit_fast_turn_safepoint(); return false; }
      const int32_t pre_code = check_res.As<v8::Int32>()->Value();
      if (pre_code == -2) {
        abandon_reg_hot_slot(); dispatch->host_meta_cached = false;
        if (guard != nullptr && guard->epoch_words != nullptr) guard->epoch_words[1] = 0;
        (void)exit_fast_turn_safepoint(); return false;
      }
      if (pre_code != 1) {
        abandon_reg_hot_slot(); (void)exit_fast_turn_safepoint(); function_call_count += 1;
        Dictionary err; err["ok"] = false;
        err["handle"] = !handle.is_empty() ? handle : (ascii_handle != nullptr && ascii_handle_len > 0 ? String::utf8(ascii_handle, static_cast<int64_t>(ascii_handle_len)) : String());
        if (pre_code == 2) { err["status"] = "missing_factory"; err["errorCode"] = "ts_behaviour_factory_missing"; }
        else { if (pre_code == 3) err["status"] = "already_registered"; err["errorCode"] = "ts_instance_register_failed"; }
        outcome.handled = true; outcome.ok = false; outcome.set_fallback_js_result(err); return true;
      }
      if (!materialize_owner_wrapper()) { abandon_reg_hot_slot(); return false; }
      const uint32_t js_reg_slot = reg_slot_idx < dispatch->hot_slots.size() ? reg_slot_idx : 0x7fffffffu;
      v8::Local<v8::Value> reg_argv[] = { lazy_v8_handle, v8_class_name, owner_wrapper, v8::Integer::NewFromUnsigned(v8_isolate, js_reg_slot), lazy_v8_source_path };
      v8::Local<v8::Value> reg_res; bool reg_called = false;
      {
        ScopedV8JsTurn turn_scope(typed_object_arena);
        reg_called = dispatch->fast_register.Get(v8_isolate)->Call(local_context, undef_recv, 5, reg_argv).ToLocal(&reg_res);
      }
      dispatch->reclaim_flushed_hot_slots();
      if (!reg_called) {
        abandon_reg_hot_slot();
        last_error = make_exception_error("v8_exception", try_catch, JSB_OBF_GD_STR("__godottsxNativeRegisterInstance", 0x57a2b30fu));
        (void)exit_fast_turn_safepoint(); outcome.handled = true; outcome.ok = false; outcome.set_fallback_js_result(last_error.duplicate(true)); return true;
      }
      function_call_count += 1;
      const int32_t reg_code = reg_res->IsInt32() ? reg_res.As<v8::Int32>()->Value() : 0;
      if (reg_code != 1) {
        abandon_reg_hot_slot(); (void)exit_fast_turn_safepoint();
        Dictionary err; err["ok"] = false; err["handle"] = handle;
        if (reg_code == 2) { err["status"] = "missing_factory"; err["errorCode"] = "ts_behaviour_factory_missing"; }
        else { if (reg_code == 3) err["status"] = "already_registered"; err["errorCode"] = "ts_instance_register_failed"; }
        outcome.handled = true; outcome.ok = false; outcome.set_fallback_js_result(err); return true;
      }
      bind_registered_hot_slot();
      matched_slot_idx = reg_slot_idx;
      outcome.registered = true;
#if GODOTTSX_ENABLE_TEST_PROBES
      script_instance_data_results += 1;
      native_registration_status_replies += 1;
#endif
      if (on_registered != nullptr) {
        on_registered(on_registered_ctx);
      }
      if (!verify_dispatch_no_callbacks(v8_isolate, local_context, dispatch, guard)) {
        (void)exit_fast_turn_safepoint();
#if GODOTTSX_ENABLE_TEST_PROBES
        ++registered_lifecycle_declines;
#endif
        return false;
      }
    }
  }

  if (!fused_register_and_start_used) {
    dispatch->pending_debug_state_slot = -1;
    dispatch->pending_debug_state_method = 0;
    dispatch_epoch_before =
        (guard != nullptr && guard->epoch_words != nullptr) ? guard->epoch_words[0] : 0;
    allow_js_console_fast = !debug_hook_enabled &&
        guard != nullptr && guard->epoch_words != nullptr &&
        guard->epoch_words[0] != 0 &&
        guard->epoch_words[0] == guard->epoch_words[2];
#if GODOTTSX_ENABLE_TEST_PROBES
    allow_js_console_fast = allow_js_console_fast && !use_legacy_console_drain_for_probe();
#endif
    if (guard != nullptr && guard->epoch_words != nullptr) {
      guard->epoch_words[3] = 0;
    }
    packed_method_id = method_id | (allow_js_console_fast ? 16u : 0u);
    const double rounded_delta = (has_delta && delta != 0.0) ? delta : 0.0;
    bool used_slot_turn = false;
    if (matched_slot_idx < dispatch->hot_slots.size() &&
        guard != nullptr && guard->epoch_words != nullptr && guard->delta_word != nullptr &&
        !dispatch->fast_slot_turn.IsEmpty()) {
      guard->epoch_words[5] = (matched_slot_idx << 8) | packed_method_id;
      guard->delta_word[0] = rounded_delta;
      {
        const uint16_t cls_slot = dispatch->hot_slots[matched_slot_idx].script_class_slot;
        const v8::Global<v8::Function> *slot_turn_fn = &dispatch->fast_slot_turn;
        if (method_id == 5) {
          if (cls_slot < dispatch->script_classes.size() &&
              !dispatch->script_classes[cls_slot].spec_hot_exit.IsEmpty()) {
            slot_turn_fn = &dispatch->script_classes[cls_slot].spec_hot_exit;
          } else if (!dispatch->fast_hot_exit_turn.IsEmpty()) {
            slot_turn_fn = &dispatch->fast_hot_exit_turn;
          }
        }
        ScopedV8JsTurn turn_scope(typed_object_arena);
        invoked = slot_turn_fn->Get(v8_isolate)
            ->Call(local_context, undef_recv, 0, nullptr)
            .ToLocal(&call_result);
      }
      dispatch->reclaim_flushed_hot_slots();
      if (invoked && call_result->IsInt32() && call_result.As<v8::Int32>()->Value() == -201) {
        invoked = false;
        call_result.Clear();
      } else {
        used_slot_turn = true;
      }
    }
    if (!used_slot_turn) {
      if (!ensure_turn_strings()) {
        if (!already_entered_isolate) (void)exit_fast_turn_safepoint();
        return false;
      }
      if (guard != nullptr && guard->epoch_words != nullptr) {
        guard->epoch_words[3] = 0;
      }
      const uint32_t js_turn_slot = matched_slot_idx < dispatch->hot_slots.size()
          ? matched_slot_idx
          : 0x7fffffffu;
      v8::Local<v8::Value> turn_argv[] = {
          lazy_v8_event_type,
          lazy_v8_source_path,
          lazy_v8_handle,
          v8::Integer::NewFromUnsigned(v8_isolate, packed_method_id),
          v8::Number::New(v8_isolate, rounded_delta),
          v8::Integer::NewFromUnsigned(v8_isolate, js_turn_slot),
      };
      {
        ScopedV8JsTurn turn_scope(typed_object_arena);
        invoked = dispatch->fast_turn.Get(v8_isolate)->Call(local_context, undef_recv, 6, turn_argv).ToLocal(&call_result);
      }
      dispatch->reclaim_flushed_hot_slots();
    }
  } else {
    dispatch->pending_debug_state_slot = -1;
    dispatch->pending_debug_state_method = 0;
  }

  if (!invoked) {
    evaluation_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
    script_instance_debug_state_installs += 1;
#endif
    last_error = make_exception_error("v8_exception", try_catch, JSB_OBF_GD_STR("__godottsxNativeDispatchTypedLifecycle", 0x57a2b30eu));
    (void)exit_fast_turn_safepoint();
    drain_into_outcome();
    outcome.handled = true;
    outcome.ok = false;
    outcome.set_fallback_js_result(last_error.duplicate(true));
    return true;
  }
  if (call_result->IsInt32() && call_result.As<v8::Int32>()->Value() == -2) {
    dispatch->host_meta_cached = false;
    if (guard != nullptr && guard->epoch_words != nullptr) guard->epoch_words[1] = 0;
    (void)exit_fast_turn_safepoint();
#if GODOTTSX_ENABLE_TEST_PROBES
    ++registered_lifecycle_declines;
#endif
    return false;
  }
  if (dispatch_epoch_before != 0 &&
      guard != nullptr && guard->epoch_words != nullptr &&
      guard->epoch_words[0] == dispatch_epoch_before) {
    guard->epoch_words[1] = dispatch_epoch_before;
  }
  evaluation_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
  script_instance_debug_state_installs += 1;
#endif
  const bool journal_still_active = typed_object_arena->js_turn_journal_active_fast();
  const bool skip_inner_checkpoint =
      ((!journal_still_active &&
        (was_isolate_idle || v8::MicrotasksScope::GetCurrentDepth(v8_isolate) == 0)) ||
       (journal_still_active && call_result->IsInt32())) &&
      !v8_explicit_microtasks_pending(v8_isolate, local_context);
  if (!(already_entered_isolate && skip_inner_checkpoint) &&
      (!skip_inner_checkpoint ||
       typed_object_arena->has_pending_fast_exit_gc_work() ||
       has_allocated_v8_native_variant_wrappers(native_variant_wrapper_state) ||
       has_pending_v8_function_callable_cleanup()) &&
      !exit_fast_turn_safepoint(skip_inner_checkpoint)) {
    outcome.handled = true;
    outcome.ok = false;
    outcome.set_fallback_js_result(last_error.duplicate(true));
    return true;
  }

  const auto fast_console_verified_empty_after_turn = [&](bool js_already_verified_empty = false) noexcept -> bool {
    return !debug_hook_enabled && guard != nullptr && guard->epoch_words != nullptr &&
        dispatch_epoch_before != 0 &&
        guard->epoch_words[0] == dispatch_epoch_before &&
        guard->epoch_words[0] == guard->epoch_words[2] &&
        !dispatch->verified_console_entries.IsEmpty() &&
        ((js_already_verified_empty && skip_inner_checkpoint) ||
         dispatch->verified_console_entries.Get(v8_isolate)->Length() == 0);
  };

  if (call_result->IsInt32()) {
    const int32_t raw_val = call_result.As<v8::Int32>()->Value();
    const int32_t code = raw_val & 15;
    if (code >= 1 && code <= 7) {
#if GODOTTSX_ENABLE_TEST_PROBES
      ++registered_lifecycle_calls;
      script_instance_data_results += 1;
#endif
      function_call_count += 1;
      outcome.handled = true;
      outcome.ok = true;
      outcome.fast_status = static_cast<FastLifecycleStatus>(code);
      if ((raw_val & 16) != 0 && fast_console_verified_empty_after_turn(/*js_already_verified_empty=*/true)) {
#if GODOTTSX_ENABLE_TEST_PROBES
        record_fast_console_drain_probe(
            v8_isolate, local_context,
            console_drain_script, console_drain_compiles,
            console_drain_cache_hits, console_drain_empty_replies,
            /*is_empty=*/true);
#endif
        evaluation_count += 1;
      } else if ((raw_val & 64) != 0) {
#if GODOTTSX_ENABLE_TEST_PROBES
        record_fast_console_drain_probe(
            v8_isolate, local_context,
            console_drain_script, console_drain_compiles,
            console_drain_cache_hits, console_drain_empty_replies,
            /*is_empty=*/false);
#endif
        evaluation_count += 1;
        if (!fast_console_verified_empty_after_turn(/*js_already_verified_empty=*/true)) {
          drain_into_outcome(/*record_turn_probe=*/false);
        }
      } else if ((raw_val & 32) != 0 &&
                 parse_packed_fast_console_drain_box(
                     v8_isolate, local_context, dispatch, outcome.fast_console_entries)) {
#if GODOTTSX_ENABLE_TEST_PROBES
        record_fast_console_drain_probe(
            v8_isolate, local_context,
            console_drain_script, console_drain_compiles,
            console_drain_cache_hits, console_drain_empty_replies,
            /*is_empty=*/false);
#endif
        evaluation_count += 1;
        if (!fast_console_verified_empty_after_turn()) {
          drain_into_outcome(/*record_turn_probe=*/false);
        }
      } else {
        drain_into_outcome();
      }
      return true;
    }
  }

  if (call_result->IsPromise()) {
    const auto promise = call_result.As<v8::Promise>();
    function_call_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
    ++registered_lifecycle_calls;
#endif
    const auto p_state = promise->State();
    if (p_state == v8::Promise::kFulfilled) {
      int32_t resolved_code = 0;
      if (direct_start_promise_used) {
        resolved_code = 1;
        if (matched_slot_idx < dispatch->hot_slots.size() && dispatch->slot_flags_bytes != nullptr) {
          dispatch->slot_flags_bytes[matched_slot_idx] |= 64u;
        }
      } else {
        const auto p_res = promise->Result();
        if (p_res->IsInt32()) {
          resolved_code = p_res.As<v8::Int32>()->Value();
        } else if (method_id == 2) {
          resolved_code = 2;
        } else if (method_id == 3) {
          resolved_code = 3;
        } else if (method_id == 5) {
          resolved_code = 4;
        }
      }
      if (resolved_code >= 1 && resolved_code <= 7) {
#if GODOTTSX_ENABLE_TEST_PROBES
        script_instance_data_results += 1;
#endif
        outcome.handled = true;
        outcome.ok = true;
        outcome.fast_status = static_cast<FastLifecycleStatus>(resolved_code);
        const uint32_t async_word =
            (guard != nullptr && guard->epoch_words != nullptr) ? guard->epoch_words[7] : 0u;
        if (guard != nullptr && guard->epoch_words != nullptr) {
          guard->epoch_words[7] = 0u;
        }
        const uint32_t async_epoch = async_word & 0x7fffffffu;
        if ((packed_method_id & 16u) != 0 && async_epoch != 0 &&
            async_epoch == (dispatch_epoch_before & 0x7fffffffu) &&
            fast_console_verified_empty_after_turn()) {
          const bool had_buffered = (async_word & 0x80000000u) != 0;
          if (!had_buffered && dispatch->hookless_proto_count() != 0 &&
              guard != nullptr && guard->epoch_words != nullptr &&
              guard->epoch_words[4] != dispatch_epoch_before &&
              !dispatch->verify_hookless.IsEmpty()) {
            v8::MicrotasksScope suppress_mt(local_context, v8::MicrotasksScope::kDoNotRunMicrotasks);
            v8::TryCatch vh_tc(v8_isolate);
            v8::Local<v8::Value> vh_res;
            (void)dispatch->verify_hookless.Get(v8_isolate)
                ->Call(local_context, undef_recv, 0, nullptr)
                .ToLocal(&vh_res);
          }
#if GODOTTSX_ENABLE_TEST_PROBES
          record_fast_console_drain_probe(
              v8_isolate, local_context,
              console_drain_script, console_drain_compiles,
              console_drain_cache_hits, console_drain_empty_replies,
              /*is_empty=*/!had_buffered);
#endif
          evaluation_count += 1;
                } else if ((packed_method_id & 16u) != 0 && !debug_hook_enabled && !dispatch->post_async_console.IsEmpty()) {
          v8::Local<v8::Value> pac_res;
          const bool pac_ok = dispatch->post_async_console.Get(v8_isolate)->Call(local_context, undef_recv, 0, nullptr).ToLocal(&pac_res);
          const int32_t pac_code = (pac_ok && pac_res->IsInt32()) ? pac_res.As<v8::Int32>()->Value() : -1;
          if (pac_code == 0 && fast_console_verified_empty_after_turn()) {
#if GODOTTSX_ENABLE_TEST_PROBES
            record_fast_console_drain_probe(v8_isolate, local_context, console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies, true);
#endif
            evaluation_count += 1;
          } else if (pac_code == 2) {
#if GODOTTSX_ENABLE_TEST_PROBES
            record_fast_console_drain_probe(v8_isolate, local_context, console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies, false);
#endif
            evaluation_count += 1;
            if (!fast_console_verified_empty_after_turn()) drain_into_outcome(false);
          } else {
            drain_into_outcome();
          }
        } else {
          drain_into_outcome();
        }
        return true;
      }
    } else if (p_state == v8::Promise::kPending) {
      set_pending_promise_outcome(outcome);
      drain_into_outcome();
      return true;
    } else if (p_state == v8::Promise::kRejected) {
      const auto rej = promise->Result();
      promise->MarkAsHandled();
      set_rejected_promise_outcome(outcome, extract_rejected_promise_message(v8_isolate, local_context, dispatch, rej));
      drain_into_outcome();
      return true;
    }
  }

  if (call_result->IsObject()) {
    const auto box = call_result.As<v8::Object>();
    v8::Local<v8::Value> s_val;
    if (box->Get(local_context, dispatch->key_s.Get(v8_isolate)).ToLocal(&s_val) && s_val->IsInt32()) {
      function_call_count += 1;
#if GODOTTSX_ENABLE_TEST_PROBES
      ++registered_lifecycle_calls;
#endif
      const int32_t state = s_val.As<v8::Int32>()->Value();
      if (state >= 1 && state <= 7) {
#if GODOTTSX_ENABLE_TEST_PROBES
        script_instance_data_results += 1;
#endif
        outcome.handled = true; outcome.ok = true;
        outcome.fast_status = static_cast<FastLifecycleStatus>(state);
      } else if (state == 0) {
        set_pending_promise_outcome(outcome);
      } else {
        v8::Local<v8::Value> e_val;
        (void)box->Get(local_context, dispatch->key_e.Get(v8_isolate)).ToLocal(&e_val);
        set_rejected_promise_outcome(outcome, e_val.IsEmpty() ? String() : v8_string_to_godot(v8_isolate, e_val));
      }
      drain_into_outcome();
      return true;
    }
  }
#else
  (void)handle; (void)class_name; (void)source_path; (void)owner_object; (void)typed_class_id;
  (void)typed_object_handle; (void)plain_source_lines; (void)register_first; (void)method_id;
  (void)event_type; (void)has_delta; (void)delta; (void)slot_hint; (void)known_owner_record;
  (void)owner_identity_checked; (void)ascii_handle; (void)ascii_handle_len;
#endif
  (void)on_registered; (void)on_registered_ctx;
  return false;
}

void V8Runtime::bump_descriptor_mutation_epoch() {
#if defined(GODOTTSX_WITH_V8)
  if (auto *guard = static_cast<V8ContextGuardState *>(context_guard_state)) {
    guard->bump_epoch();
  }
#endif
}

bool V8Runtime::advance_session_timers(
    std::vector<FastConsoleEntry> *out_fast_console,
    bool *out_console_drained) {
#if defined(GODOTTSX_WITH_V8)
  const String driver_name = JSB_OBF_GD_STR("__godottsxNativePumpTimers", 0x57a2b310u);
  last_error.clear();
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  const auto &local_context = owner_ctx.local_context;
  if (!enter_js_turn_safepoint()) return false;

  auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
  flush_pending_hookless_state_in_scope(
      v8_isolate,
      local_context,
      static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch),
      guard,
      true);
  v8::TryCatch try_catch(v8_isolate);
  JSB_SCOPED_OBF_STR(pump_fallback_str, "__godottsxNativePumpTimers", 0x42b3c406u);
  const auto pump_key = (guard != nullptr && !guard->key_pump_timers.IsEmpty())
      ? guard->key_pump_timers.Get(v8_isolate)
      : v8::String::NewFromUtf8(v8_isolate, pump_fallback_str.c_str()).ToLocalChecked();
  v8::Local<v8::Value> driver;
  if (!local_context->Global()->Get(local_context, pump_key).ToLocal(&driver) ||
      !driver->IsFunction()) {
    last_error = try_catch.HasCaught()
        ? make_exception_error("v8_exception", try_catch, driver_name)
        : make_error("v8_session_timer_driver_missing", "V8 session timer driver is missing.", driver_name);
    (void)exit_js_turn_safepoint();
    return false;
  }

  session_timers_pending = false;
  next_session_timer_due_ms = INT64_MAX;
  safe_not_due_until_tsc = 0;
  v8::Local<v8::Value> remaining;
  bool ran;
  {
    ScopedV8JsTurn turn_scope(typed_object_arena);
    ran = driver.As<v8::Function>()->Call(local_context, local_context->Global(), 0, nullptr).ToLocal(&remaining);
  }
  if (!ran) {
    session_timers_pending = true;
    next_session_timer_due_ms = 0;
    safe_not_due_until_tsc = 0;
    last_error = make_exception_error("v8_exception", try_catch, driver_name);
    (void)exit_js_turn_safepoint();
    return false;
  }
  if (!remaining->IsFalse()) {
    session_timers_pending = true;
    int64_t rem_due = 0;
    if (remaining->IsNumber()) {
      const double d = remaining.As<v8::Number>()->Value();
      if (std::isfinite(d) && d > 0.0 && d < double(INT64_MAX / 2)) {
        rem_due = int64_t(std::floor(d));
      }
    }
    if (rem_due < next_session_timer_due_ms) {
      next_session_timer_due_ms = rem_due;
      safe_not_due_until_tsc = 0;
    }
  }
  const bool ok = exit_js_turn_safepoint();
  if (ok && out_fast_console != nullptr && out_console_drained != nullptr) {
    auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
    std::vector<FastConsoleEntry> tail_entries;
    const auto drain_status = try_drain_fast_console_in_scope(
        v8_isolate, local_context, dispatch, guard, debug_hook_enabled, evaluation_count,
        &tail_entries
#if GODOTTSX_ENABLE_TEST_PROBES
        , console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies
#endif
        );
    if (drain_status != FastConsoleDrainStatus::Declined) {
      flush_buffered_fast_console_in_scope(
          v8_isolate, local_context, dispatch, guard, *out_fast_console);
      if (!tail_entries.empty()) {
        if (out_fast_console->empty()) {
          *out_fast_console = std::move(tail_entries);
        } else {
          out_fast_console->reserve(out_fast_console->size() + tail_entries.size());
          for (auto &e : tail_entries) {
            out_fast_console->push_back(std::move(e));
          }
        }
      }
      *out_console_drained = true;
    }
  }
  return ok;
#else
  (void)out_fast_console;
  (void)out_console_drained;
  return false;
#endif
}

bool V8Runtime::has_due_session_timers() const noexcept {
  if (!session_timers_pending) return false;
  if (next_session_timer_due_ms <= 0) return true;
#if defined(_WIN32) && (defined(_M_X64) || defined(__x86_64__))
  const uint64_t safe_tsc = safe_not_due_until_tsc;
  if (safe_tsc != 0 && __rdtsc() < safe_tsc) {
    return false;
  }
#endif
#if defined(_WIN32)
  struct {
    uint32_t low_date_time;
    uint32_t high_date_time;
  } ft{};
  GetSystemTimeAsFileTime(&ft);
  const uint64_t ticks_100ns =
      (static_cast<uint64_t>(ft.high_date_time) << 32) | static_cast<uint64_t>(ft.low_date_time);
  if (ticks_100ns > 116444736000000000ULL) {
    const int64_t coarse_now_ms =
        static_cast<int64_t>((ticks_100ns - 116444736000000000ULL) / 10000ULL);
    const int64_t slack_ms = next_session_timer_due_ms - (coarse_now_ms + 24);
    if (slack_ms > 0) {
#if defined(_M_X64) || defined(__x86_64__)
      const uint64_t win_ms = slack_ms > 200 ? 200ULL : static_cast<uint64_t>(slack_ms);
      safe_not_due_until_tsc = __rdtsc() + win_ms * 1500000ULL;
#endif
      return false;
    }
  }
#endif
  safe_not_due_until_tsc = 0;
  const int64_t now_ms = std::chrono::duration_cast<std::chrono::milliseconds>(
      std::chrono::system_clock::now().time_since_epoch()).count();
  return now_ms + 1 >= next_session_timer_due_ms;
}

#endif // defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
Dictionary V8Runtime::set_script_instance_debug_state(const Dictionary &value) {
#if GODOTTSX_SHIPPING
  (void)value;
  Dictionary result;
  result["ok"] = false;
  return result;
#elif defined(GODOTTSX_WITH_V8)
  const String filename = "godottsx-v8-set-global-json.js";
  last_error.clear();
  if ((isolate == nullptr || context == nullptr) && !initialize()) return last_error;
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  const auto &local_context = owner_ctx.local_context;
  v8::TryCatch try_catch(v8_isolate);
  size_t visited = 0;
  v8::Local<v8::Value> state;
  if (!make_script_instance_data(v8_isolate, local_context, value, true, 0, visited).ToLocal(&state)) {
    if (!try_catch.HasCaught()) return set_global_json("__godottsxNativeDebugState", value);
    last_error = make_exception_error("v8_exception", try_catch, filename);
    return last_error.duplicate(true);
  }
  if (!drain_pending_jobs()) return last_error.duplicate(true);
  auto *cached = static_cast<v8::Global<v8::Function> *>(script_instance_debug_setter);
  v8::Local<v8::Function> setter;
  if (cached != nullptr) {
    setter = cached->Get(v8_isolate);
  } else {
    v8::ScriptOrigin origin(make_v8_string(v8_isolate, filename));
    v8::ScriptCompiler::Source source(v8::String::NewFromUtf8Literal(v8_isolate,
        "globalThis.__godottsxNativeDebugState = state; return ({ ok: true });"), origin);
    v8::Local<v8::String> parameter = v8::String::NewFromUtf8Literal(v8_isolate, "state");
    if (!v8::ScriptCompiler::CompileFunction(local_context, &source, 1, &parameter).ToLocal(&setter)) {
      last_error = make_exception_error("v8_script_compile_failed", try_catch, filename);
      return last_error.duplicate(true);
    }
    script_instance_debug_setter = new v8::Global<v8::Function>(v8_isolate, setter);
#if GODOTTSX_ENABLE_TEST_PROBES
    script_instance_debug_setter_compiles += 1;
#endif
  }
  v8::Local<v8::Value> response;
  bool installed;
  {
    ScopedV8JsTurn turn_scope(typed_object_arena);
    installed = setter->Call(local_context, local_context->Global(), 1, &state).ToLocal(&response);
  }
  if (!installed) {
    last_error = make_exception_error("v8_exception", try_catch, filename);
    (void)drain_pending_jobs();
    return last_error.duplicate(true);
  }
  if (!drain_pending_jobs()) return last_error.duplicate(true);
#if GODOTTSX_ENABLE_TEST_PROBES
  script_instance_debug_state_installs += 1;
#endif
  evaluation_count += 1;
  Dictionary result;
  result["ok"] = true;
  result["value"] = v8_string_to_godot(v8_isolate, response);
  result["filename"] = filename;
  return result;
#else
  return set_global_json("__godottsxNativeDebugState", value);
#endif
}
#endif

#if defined(GODOTTSX_WITH_V8)
namespace {
struct CompactLifecycleDispatchCache {
  struct Hash { size_t operator()(const String &h) const { return h.hash(); } };
  uint64_t bound_eval_count = UINT64_MAX;
  bool verified = false;
  bool arg_array_in_use = false;
  v8::Global<v8::Object> host_object;
  v8::Global<v8::Function> dispatch_fn;
  v8::Global<v8::Function> pump_timers_fn;
  v8::Global<v8::Function> await_sync_fn;
  v8::Global<v8::Array> single_arg_array;
  v8::Global<v8::String> key_then;
  v8::Global<v8::String> key_host;
  std::unordered_map<String, v8::Global<v8::String>, Hash> handle_strings;
};
} // namespace
#endif

void V8Runtime::forget_compact_lifecycle_handle(const String &handle) noexcept {
#if defined(GODOTTSX_WITH_V8)
  if (compact_lifecycle_cache != nullptr) {
    static_cast<CompactLifecycleDispatchCache *>(compact_lifecycle_cache)->handle_strings.erase(handle);
  }
#else
  (void)handle;
#endif
}

void V8Runtime::clear_compact_lifecycle_cache() noexcept {
#if defined(GODOTTSX_WITH_V8)
  delete static_cast<CompactLifecycleDispatchCache *>(compact_lifecycle_cache);
  compact_lifecycle_cache = nullptr;
#endif
}

int V8Runtime::try_call_compact_delta_lifecycle(
    const String &handle, uint32_t method_id, double delta, bool pump_timers_now, Dictionary &out_js_result) {
  out_js_result.clear();
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || context == nullptr || (method_id != 2u && method_id != 3u)) return 0;
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  const bool nested = is_in_use();
  ScopedV8OwnerContext owner_ctx(this, v8_isolate, context);
  v8::Local<v8::Context> &local_context = owner_ctx.local_context;

  if (compact_lifecycle_cache == nullptr) compact_lifecycle_cache = new CompactLifecycleDispatchCache();
  auto &cache = *static_cast<CompactLifecycleDispatchCache *>(compact_lifecycle_cache);
#if !GODOTTSX_SHIPPING
  if (cache.verified && cache.bound_eval_count == evaluation_count && !cache.key_host.IsEmpty()) {
    v8::TryCatch hc_tc(v8_isolate);
    v8::Local<v8::Object> g = local_context->Global();
    v8::Local<v8::String> sh = cache.key_host.Get(v8_isolate);
    v8::Local<v8::Value> cur_host;
    if (g->HasRealNamedCallbackProperty(local_context, sh).FromMaybe(true) ||
        !g->Get(local_context, sh).ToLocal(&cur_host) || !cur_host->StrictEquals(cache.host_object.Get(v8_isolate))) {
      cache.bound_eval_count = UINT64_MAX;
    }
  }
#endif
  if (cache.bound_eval_count != evaluation_count) {
    cache.verified = false;
    cache.host_object.Reset();
    cache.dispatch_fn.Reset();
    cache.pump_timers_fn.Reset();
    cache.await_sync_fn.Reset();
    cache.single_arg_array.Reset();
    cache.key_then.Reset();
    cache.key_host.Reset();
    cache.bound_eval_count = evaluation_count;

    v8::TryCatch probe_tc(v8_isolate);
    v8::Local<v8::Object> global = local_context->Global();
    JSB_SCOPED_OBF_STR(k_host_sym, "__godottsxNativeBehaviourHost", 0x62b3c411u);
    JSB_SCOPED_OBF_STR(k_disp_native_sym, "dispatchNativeTypedLifecycle", 0x62b3c412u);
    JSB_SCOPED_OBF_STR(k_disp_typed_sym, "dispatchTypedLifecycle", 0x62b3c413u);
    JSB_SCOPED_OBF_STR(k_pump_sym, "__godottsxNativePumpTimers", 0x62b3c414u);
    JSB_SCOPED_OBF_STR(k_await_sym, "__godottsxNativeAwaitSync", 0x62b3c415u);
    JSB_SCOPED_OBF_STR(k_entry_sym, "__godottsxNativeDispatchTypedLifecycle", 0x62b3c416u);
    const auto mk_str = [&](const char *s) {
      return v8::String::NewFromUtf8(v8_isolate, s, v8::NewStringType::kInternalized).ToLocalChecked();
    };
    const v8::Local<v8::String> s_host = mk_str(k_host_sym.c_str());
    const v8::Local<v8::String> s_disp_native = mk_str(k_disp_native_sym.c_str());
    const v8::Local<v8::String> s_disp_typed = mk_str(k_disp_typed_sym.c_str());
    const v8::Local<v8::String> s_entry = mk_str(k_entry_sym.c_str());
    v8::Local<v8::Value> entry_val, host_val;
    if (!global->HasRealNamedCallbackProperty(local_context, s_entry).FromMaybe(true) &&
        !global->HasRealNamedCallbackProperty(local_context, s_host).FromMaybe(true) &&
        global->Get(local_context, s_entry).ToLocal(&entry_val) && entry_val->IsFunction() &&
        global->Get(local_context, s_host).ToLocal(&host_val) && host_val->IsObject()) {
      v8::Local<v8::Object> host_obj = host_val.As<v8::Object>();
      v8::Local<v8::Value> disp_val;
      if (!host_obj->HasRealNamedCallbackProperty(local_context, s_disp_native).FromMaybe(true) &&
          !host_obj->HasRealNamedCallbackProperty(local_context, s_disp_typed).FromMaybe(true)) {
        if (!host_obj->Get(local_context, s_disp_native).ToLocal(&disp_val) || !disp_val->IsFunction()) {
          (void)host_obj->Get(local_context, s_disp_typed).ToLocal(&disp_val);
        }
      }
      if (!disp_val.IsEmpty() && disp_val->IsFunction() && !probe_tc.HasCaught()) {
        cache.host_object.Reset(v8_isolate, host_obj);
        cache.dispatch_fn.Reset(v8_isolate, disp_val.As<v8::Function>());
        v8::Local<v8::Value> pump_val, await_val;
        if (global->Get(local_context, mk_str(k_pump_sym.c_str())).ToLocal(&pump_val) && pump_val->IsFunction()) {
          cache.pump_timers_fn.Reset(v8_isolate, pump_val.As<v8::Function>());
        }
        if (global->Get(local_context, mk_str(k_await_sym.c_str())).ToLocal(&await_val) && await_val->IsFunction()) {
          cache.await_sync_fn.Reset(v8_isolate, await_val.As<v8::Function>());
        }
        cache.single_arg_array.Reset(v8_isolate, v8::Array::New(v8_isolate, 1));
        cache.key_then.Reset(v8_isolate, v8::String::NewFromUtf8Literal(v8_isolate, "then", v8::NewStringType::kInternalized));
        cache.key_host.Reset(v8_isolate, s_host);
        cache.verified = true;
      }
    }
  }
  if (!cache.verified) return 0;
  if (!nested && !enter_js_turn_safepoint()) { out_js_result = last_error.duplicate(true); return -1; }

  v8::TryCatch try_catch(v8_isolate);
  const auto fail_exception = [&]() -> int {
    last_error = make_exception_error("v8_exception", try_catch, JSB_OBF_GD_STR("__godottsxNativeDispatchTypedLifecycle", 0x58a2b304u));
    if (!nested) (void)exit_js_turn_safepoint();
    out_js_result = last_error.duplicate(true);
    return -1;
  };
  if (pump_timers_now && !cache.pump_timers_fn.IsEmpty()) {
    v8::Local<v8::Value> pump_res;
    if (!cache.pump_timers_fn.Get(v8_isolate)->Call(local_context, local_context->Global(), 0, nullptr).ToLocal(&pump_res)) {
      return fail_exception();
    }
  }
  v8::Local<v8::String> v8_handle;
  {
    auto &slot = cache.handle_strings[handle];
    if (slot.IsEmpty()) {
      v8_handle = make_v8_string(v8_isolate, handle);
      if (try_catch.HasCaught() || v8_handle.IsEmpty()) {
        cache.handle_strings.erase(handle);
        return fail_exception();
      }
      slot.Reset(v8_isolate, v8_handle);
    } else {
      v8_handle = slot.Get(v8_isolate);
    }
  }
  v8::Local<v8::Value> delta_val = v8::Number::New(v8_isolate, delta);
  v8::Local<v8::Array> args_arr;
  const bool use_shared_arr = !cache.arg_array_in_use && !cache.single_arg_array.IsEmpty();
  struct ScopedArgArrGuard { bool *flag; ~ScopedArgArrGuard() { if (flag != nullptr) *flag = false; } }
      arr_guard{use_shared_arr ? &cache.arg_array_in_use : nullptr};
  if (use_shared_arr) {
    cache.arg_array_in_use = true;
    args_arr = cache.single_arg_array.Get(v8_isolate);
    if (!args_arr->Set(local_context, 0u, delta_val).FromMaybe(false)) return fail_exception();
  } else {
    args_arr = v8::Array::New(v8_isolate, &delta_val, 1);
  }
  v8::Local<v8::Value> argv[3] = { v8_handle, v8::Integer::NewFromUnsigned(v8_isolate, method_id), args_arr };
  v8::Local<v8::Value> call_result;
  if (!cache.dispatch_fn.Get(v8_isolate)->Call(local_context, cache.host_object.Get(v8_isolate), 3, argv).ToLocal(&call_result)) {
    return fail_exception();
  }
  bool is_thenable = call_result->IsPromise();
  if (!is_thenable && call_result->IsObject() && !cache.key_then.IsEmpty()) {
    v8::Local<v8::Value> then_val;
    if (!call_result.As<v8::Object>()->Get(local_context, cache.key_then.Get(v8_isolate)).ToLocal(&then_val)) return fail_exception();
    is_thenable = then_val->IsFunction();
  }
  if (!is_thenable) {
    if (!nested && !exit_js_turn_safepoint()) { out_js_result = last_error.duplicate(true); return -1; }
    function_call_count += 1;
    return 1;
  }
  v8::Local<v8::Value> envelope_val = call_result;
  if (!cache.await_sync_fn.IsEmpty() &&
      !cache.await_sync_fn.Get(v8_isolate)->Call(local_context, local_context->Global(), 1, &call_result).ToLocal(&envelope_val)) {
    return fail_exception();
  }
  if (nested && v8_explicit_microtasks_pending(v8_isolate, local_context)) v8_isolate->PerformMicrotaskCheckpoint();
  if (!nested && !exit_js_turn_safepoint()) { out_js_result = last_error.duplicate(true); return -1; }
  v8::Local<v8::String> json_str;
  if (!v8::JSON::Stringify(local_context, envelope_val).ToLocal(&json_str)) {
    out_js_result = make_error("v8_result_stringify_failed", "Failed to stringify V8 result.", JSB_OBF_GD_STR("__godottsxNativeDispatchTypedLifecycle", 0x58a2b304u));
    return -1;
  }
  function_call_count += 1;
  Dictionary decoded = json_to_dictionary(v8_string_to_godot(v8_isolate, json_str));
  if (decoded.has("pending")) {
    if (bool(Variant(decoded.get("pending", false)))) {
      out_js_result["ok"] = false;
      out_js_result["error"] = "runtime_promise_pending";
      out_js_result["errorCode"] = "runtime_promise_pending";
      out_js_result["message"] = "JavaScript Runtime promise remained pending after the job checkpoint.";
      return -1;
    }
    if (decoded.has("ok") && !bool(Variant(decoded.get("ok", false)))) { out_js_result = decoded; return -1; }
  }
  return 1;
#else
  (void)handle; (void)method_id; (void)delta; (void)pump_timers_now;
  return 0;
#endif
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
void V8Runtime::perform_frame_microtask_checkpoint() noexcept {
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || active_v8_entry_depth != 0u) return;
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  if (v8_isolate->GetMicrotasksPolicy() != v8::MicrotasksPolicy::kExplicit) return;
  if (v8::Isolate::GetCurrent() != v8_isolate) return;
  v8_isolate->PerformMicrotaskCheckpoint();
#endif
}
#endif

} // namespace godot
