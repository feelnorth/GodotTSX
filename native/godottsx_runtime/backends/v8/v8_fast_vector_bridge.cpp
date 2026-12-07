#include "v8_fast_vector_bridge.h"

// V8 Fast API 零分配通用向量签名直通桥实现：
// 完全基于 GodotTSXTypedBindingRegistry 签名元数据与引擎 ptrcall 描述符，
// 零具体类或具体方法硬编码，支持全量 Godot 类上的非逃逸 Vector2 / Vector3 跨界标量读写。

#if defined(GODOTTSX_WITH_V8)

#include "v8_runtime_internal.h"
#include "../../core/godottsx_bundle_crypto.h"
#include "../../core/godottsx_engine_typed_host_client.h"
#include "../../core/godottsx_native_method_plan.h"

#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector3.hpp>

#include <v8-fast-api-calls.h>

#include <cmath>
#include <cstdint>
#include <memory>
#include <mutex>
#include <unordered_map>

namespace godot {

namespace {

enum class V8FastVecSigKind : uint8_t {
  GET_VEC3 = 1,
  SET_VEC3 = 2,
  GET_VEC2 = 3,
  SET_VEC2 = 4,
};

// 直接映射的方法计划缓存槽位，避免在高频循环内重复查找哈希表
struct V8FastVecMethodCacheSlot {
  const GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t rx_cid = 0;
  uint32_t decl_cid = 0;
  uint32_t mid = 0;
  V8FastVecSigKind sig_kind = V8FastVecSigKind::GET_VEC3;
  GodotTSXEngineMethodHandleV1 engine_method = nullptr;
};

static constexpr uint32_t kFastVecCacheMask = 63u;

struct V8FastVectorTransformBridgeState {
  v8::Isolate *isolate = nullptr;
  V8TypedObjectArena *arena = nullptr;
  std::shared_ptr<v8::BackingStore> scratch_store;
  double *scratch = nullptr;
  V8FastVecMethodCacheSlot cache_slots[kFastVecCacheMask + 1u] = {};
};

std::mutex g_v8_fast_vec_bridges_mutex;
std::unordered_map<V8TypedObjectArena *, std::unique_ptr<V8FastVectorTransformBridgeState>>
    g_v8_fast_vec_bridges;

inline V8FastVectorTransformBridgeState *extract_fast_vec_bridge_state(
    v8::Local<v8::Value> data) noexcept {
  if (data.IsEmpty() || !data->IsExternal()) return nullptr;
  return static_cast<V8FastVectorTransformBridgeState *>(
      data.As<v8::External>()->Value());
}

// 从 JS 包装对象内部槽位提取无副作用令牌快照，严禁在 CFunction 内分配句柄或重入 JS
inline bool snapshot_fast_vec_receiver(
    V8TypedObjectArena *arena,
    v8::Local<v8::Object> receiver,
    V8TypedReceiverTokenSnapshot &out) noexcept {
  out = V8TypedReceiverTokenSnapshot();
  if (arena == nullptr || receiver.IsEmpty() ||
      receiver->InternalFieldCount() < GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
    return false;
  }
#if GODOTTSX_NATIVE_CALL_SPEED
  void *locator = receiver->GetAlignedPointerFromInternalField(0);
  if (locator == nullptr) return false;
  const v8::Local<v8::Value> generation = receiver->GetInternalField(1).As<v8::Value>();
  if (!generation->IsUint32()) return false;
  const uint32_t serial = generation.As<v8::Uint32>()->Value();
  if (serial == 0) return false;
  (void)arena->capture_record_locator(locator, serial, out);
#else
  out.candidate = static_cast<V8TypedObjectRecord *>(
      receiver->GetAlignedPointerFromInternalField(0));
  if (out.candidate == nullptr) return false;
  const v8::Local<v8::Value> generation = receiver->GetInternalField(1).As<v8::Value>();
  if (!generation->IsUint32()) {
    out = V8TypedReceiverTokenSnapshot();
    return false;
  }
  out.generation = generation.As<v8::Uint32>()->Value();
  if (out.generation == 0) {
    out = V8TypedReceiverTokenSnapshot();
    return false;
  }
  out.arena = arena;
  out.runtime_epoch = arena->runtime_id();
#endif
  return true;
}

inline bool decode_fast_vec_receiver(
    const V8TypedReceiverTokenSnapshot &snapshot,
    ValidatedV8TypedReceiver &out) noexcept {
  out = ValidatedV8TypedReceiver();
  if (snapshot.arena == nullptr) return false;
#if GODOTTSX_NATIVE_CALL_SPEED
  V8TypedCallbackAddressProof proof;
  (void)snapshot.arena->prove_wrapper_token_address(snapshot, &proof, 0);
  return snapshot.arena->resolve_record_pointer(
      snapshot.candidate,
      snapshot.runtime_epoch,
      snapshot.generation,
      out,
      V8TypedResolveRole::RECEIVER,
      &proof,
      0);
#else
  return snapshot.arena->resolve_record_pointer(
      snapshot.candidate,
      snapshot.runtime_epoch,
      snapshot.generation,
      out,
      V8TypedResolveRole::RECEIVER);
#endif
}

// 通用校验接收者生命周期、继承关系与原生方法签名族，命中缓存时仅一次槽位比对
inline GodotTSXEngineMethodHandleV1 resolve_fast_vec_method_and_receiver(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    V8FastVecSigKind sig_kind,
    void *&out_engine_obj) noexcept {
  out_engine_obj = nullptr;
  if (st == nullptr || st->arena == nullptr || st->scratch == nullptr ||
      decl_cid == 0 || mid == 0 ||
      !st->arena->is_owner_thread() || node_val.IsEmpty() || !node_val->IsObject()) {
    return nullptr;
  }

  V8TypedReceiverTokenSnapshot token;
  ValidatedV8TypedReceiver validated;
  if (!snapshot_fast_vec_receiver(st->arena, node_val.As<v8::Object>(), token) ||
      !decode_fast_vec_receiver(token, validated) ||
      validated.native_ptr == nullptr || validated.registry == nullptr) {
    return nullptr;
  }

  void *engine_obj = validated.engine_object_ptr != nullptr
      ? validated.engine_object_ptr
      : reinterpret_cast<void *>(validated.native_ptr->_owner);
  if (engine_obj == nullptr) return nullptr;

  const uint32_t slot_idx =
      ((validated.class_id * 2654435761u) ^ (mid * 2246822519u) ^
       (static_cast<uint32_t>(sig_kind) * 3266489917u)) &
      kFastVecCacheMask;
  V8FastVecMethodCacheSlot &slot = st->cache_slots[slot_idx];
  if (slot.reg == validated.registry &&
      slot.rx_cid == validated.class_id &&
      slot.decl_cid == decl_cid &&
      slot.mid == mid &&
      slot.sig_kind == sig_kind &&
      slot.engine_method != nullptr) {
    validated.registry->note_generated_method_dispatch();
    out_engine_obj = engine_obj;
    return slot.engine_method;
  }

  if (!validated.registry->is_typed_class_compatible(validated.class_id, decl_cid)) {
    return nullptr;
  }
  if (validated.registry->typed_method_disposal_mode(decl_cid, mid) !=
      GodotTSXTypedDisposalMode::NONE) {
    return nullptr;
  }

  const GodotTSXBoundNativeMethodPlan *plan =
      validated.registry->resolve_native_method_plan(decl_cid, mid, decl_cid);
  if (plan == nullptr || plan->engine_method == nullptr ||
      plan->spec == nullptr || plan->spec->signature == nullptr) {
    return nullptr;
  }

  const GodotTSXNativeSignaturePlan &sig = *plan->spec->signature;
  if (plan->spec->required_argument_count != sig.argument_count) {
    return nullptr;
  }

  bool sig_ok = false;
  switch (sig_kind) {
    case V8FastVecSigKind::GET_VEC3:
      sig_ok = (sig.argument_count == 0 &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3);
      break;
    case V8FastVecSigKind::SET_VEC3:
      sig_ok = (sig.argument_count == 1 && sig.arguments != nullptr &&
                sig.arguments[0].kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3 &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID);
      break;
    case V8FastVecSigKind::GET_VEC2:
      sig_ok = (sig.argument_count == 0 &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2);
      break;
    case V8FastVecSigKind::SET_VEC2:
      sig_ok = (sig.argument_count == 1 && sig.arguments != nullptr &&
                sig.arguments[0].kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2 &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID);
      break;
  }
  if (!sig_ok) return nullptr;

  slot.reg = validated.registry;
  slot.rx_cid = validated.class_id;
  slot.decl_cid = decl_cid;
  slot.mid = mid;
  slot.sig_kind = sig_kind;
  slot.engine_method = plan->engine_method;

  validated.registry->note_generated_method_dispatch();
  out_engine_obj = engine_obj;
  return plan->engine_method;
}

inline int32_t exec_fast_set_vec3(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    double x,
    double y,
    double z) noexcept {
  if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z)) return 0;
  void *engine_obj = nullptr;
  GodotTSXEngineMethodHandleV1 method = resolve_fast_vec_method_and_receiver(
      st, node_val, decl_cid, mid, V8FastVecSigKind::SET_VEC3, engine_obj);
  if (method == nullptr || engine_obj == nullptr) return 0;
  const Vector3 v(static_cast<real_t>(x), static_cast<real_t>(y), static_cast<real_t>(z));
  const void *ptrcall_args[1] = { &v };
  return godottsx_call_engine_typed_raw_ptrcall_unfused(
             method, engine_obj, ptrcall_args, nullptr)
      ? 1
      : 0;
}

inline int32_t exec_fast_get_vec3(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid) noexcept {
  void *engine_obj = nullptr;
  GodotTSXEngineMethodHandleV1 method = resolve_fast_vec_method_and_receiver(
      st, node_val, decl_cid, mid, V8FastVecSigKind::GET_VEC3, engine_obj);
  if (method == nullptr || engine_obj == nullptr) return 0;
  Vector3 v;
  if (!godottsx_call_engine_typed_raw_ptrcall_unfused(
          method, engine_obj, nullptr, &v)) {
    return 0;
  }
  st->scratch[0] = static_cast<double>(v.x);
  st->scratch[1] = static_cast<double>(v.y);
  st->scratch[2] = static_cast<double>(v.z);
  return 1;
}

inline int32_t exec_fast_set_vec2(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    double x,
    double y) noexcept {
  if (!std::isfinite(x) || !std::isfinite(y)) return 0;
  void *engine_obj = nullptr;
  GodotTSXEngineMethodHandleV1 method = resolve_fast_vec_method_and_receiver(
      st, node_val, decl_cid, mid, V8FastVecSigKind::SET_VEC2, engine_obj);
  if (method == nullptr || engine_obj == nullptr) return 0;
  const Vector2 v(static_cast<real_t>(x), static_cast<real_t>(y));
  const void *ptrcall_args[1] = { &v };
  return godottsx_call_engine_typed_raw_ptrcall_unfused(
             method, engine_obj, ptrcall_args, nullptr)
      ? 1
      : 0;
}

inline int32_t exec_fast_get_vec2(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid) noexcept {
  void *engine_obj = nullptr;
  GodotTSXEngineMethodHandleV1 method = resolve_fast_vec_method_and_receiver(
      st, node_val, decl_cid, mid, V8FastVecSigKind::GET_VEC2, engine_obj);
  if (method == nullptr || engine_obj == nullptr) return 0;
  Vector2 v;
  if (!godottsx_call_engine_typed_raw_ptrcall_unfused(
          method, engine_obj, nullptr, &v)) {
    return 0;
  }
  st->scratch[0] = static_cast<double>(v.x);
  st->scratch[1] = static_cast<double>(v.y);
  return 1;
}

int32_t v8_fast_c_set_vec3(
    v8::Local<v8::Object>,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    double x,
    double y,
    double z,
    v8::FastApiCallbackOptions &opts) {
  return exec_fast_set_vec3(
      extract_fast_vec_bridge_state(opts.data), node_val, decl_cid, mid, x, y, z);
}

void v8_slow_set_vec3(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 6 || !args[1]->IsUint32() || !args[2]->IsUint32() ||
      !args[3]->IsNumber() || !args[4]->IsNumber() || !args[5]->IsNumber()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_set_vec3(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Number>()->Value(),
      args[4].As<v8::Number>()->Value(),
      args[5].As<v8::Number>()->Value()));
}

int32_t v8_fast_c_get_vec3(
    v8::Local<v8::Object>,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    v8::FastApiCallbackOptions &opts) {
  return exec_fast_get_vec3(
      extract_fast_vec_bridge_state(opts.data), node_val, decl_cid, mid);
}

void v8_slow_get_vec3(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 3 || !args[1]->IsUint32() || !args[2]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_get_vec3(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value()));
}

int32_t v8_fast_c_set_vec2(
    v8::Local<v8::Object>,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    double x,
    double y,
    v8::FastApiCallbackOptions &opts) {
  return exec_fast_set_vec2(
      extract_fast_vec_bridge_state(opts.data), node_val, decl_cid, mid, x, y);
}

void v8_slow_set_vec2(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 5 || !args[1]->IsUint32() || !args[2]->IsUint32() ||
      !args[3]->IsNumber() || !args[4]->IsNumber()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_set_vec2(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Number>()->Value(),
      args[4].As<v8::Number>()->Value()));
}

int32_t v8_fast_c_get_vec2(
    v8::Local<v8::Object>,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    v8::FastApiCallbackOptions &opts) {
  return exec_fast_get_vec2(
      extract_fast_vec_bridge_state(opts.data), node_val, decl_cid, mid);
}

void v8_slow_get_vec2(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 3 || !args[1]->IsUint32() || !args[2]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_get_vec2(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value()));
}

} // namespace

void dispose_v8_fast_vector_transform_bridge(V8TypedObjectArena *arena) noexcept {
  if (arena == nullptr) return;
  std::lock_guard<std::mutex> lock(g_v8_fast_vec_bridges_mutex);
  g_v8_fast_vec_bridges.erase(arena);
}

void install_v8_fast_vector_transform_bridge(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8TypedObjectArena *arena) {
  if (isolate == nullptr || context.IsEmpty() || arena == nullptr) return;
  godottsx_enable_engine_typed_host_client();

  auto state = std::make_unique<V8FastVectorTransformBridgeState>();
  state->isolate = isolate;
  state->arena = arena;
  v8::Local<v8::ArrayBuffer> ab = v8::ArrayBuffer::New(isolate, sizeof(double) * 4);
  state->scratch_store = ab->GetBackingStore();
  state->scratch = static_cast<double *>(state->scratch_store->Data());
  if (state->scratch == nullptr) return;
  state->scratch[0] = 0.0;
  state->scratch[1] = 0.0;
  state->scratch[2] = 0.0;
  state->scratch[3] = 0.0;

  V8FastVectorTransformBridgeState *raw_state = state.get();
  {
    std::lock_guard<std::mutex> lock(g_v8_fast_vec_bridges_mutex);
    g_v8_fast_vec_bridges[arena] = std::move(state);
  }

  v8::Local<v8::External> ext_data = v8::External::New(isolate, raw_state);
  const auto ro_attrs = static_cast<v8::PropertyAttribute>(
      v8::ReadOnly | v8::DontDelete | v8::DontEnum);

  static const v8::CFunction cf_sv3 = v8::CFunction::Make(v8_fast_c_set_vec3);
  static const v8::CFunction cf_gv3 = v8::CFunction::Make(v8_fast_c_get_vec3);
  static const v8::CFunction cf_sv2 = v8::CFunction::Make(v8_fast_c_set_vec2);
  static const v8::CFunction cf_gv2 = v8::CFunction::Make(v8_fast_c_get_vec2);

  v8::Local<v8::ObjectTemplate> vf_tmpl = v8::ObjectTemplate::New(isolate);
  const auto bind_fn = [&](const char *name, v8::FunctionCallback slow_cb, int len, const v8::CFunction *cfunc) {
    vf_tmpl->Set(
        v8::String::NewFromUtf8(isolate, name).ToLocalChecked(),
        v8::FunctionTemplate::New(
            isolate,
            slow_cb,
            ext_data,
            v8::Local<v8::Signature>(),
            len,
            v8::ConstructorBehavior::kThrow,
            v8::SideEffectType::kHasSideEffect,
            cfunc),
        ro_attrs);
  };

  bind_fn("sv3", v8_slow_set_vec3, 6, &cf_sv3);
  bind_fn("gv3", v8_slow_get_vec3, 3, &cf_gv3);
  bind_fn("sv2", v8_slow_set_vec2, 5, &cf_sv2);
  bind_fn("gv2", v8_slow_get_vec2, 3, &cf_gv2);

  v8::Local<v8::Object> vf_obj;
  if (!vf_tmpl->NewInstance(context).ToLocal(&vf_obj)) {
    dispose_v8_fast_vector_transform_bridge(arena);
    return;
  }
  v8::Local<v8::Float64Array> scratch_f64 = v8::Float64Array::New(ab, 0, 4);
  (void)vf_obj->DefineOwnProperty(
      context, v8::String::NewFromUtf8Literal(isolate, "s"), scratch_f64, ro_attrs);

  JSB_SCOPED_OBF_STR(k_jb_vf, "__jsb_vf", 0x6b3a91c4u);
  (void)context->Global()->DefineOwnProperty(
      context,
      v8::String::NewFromUtf8(isolate, k_jb_vf.c_str()).ToLocalChecked(),
      vf_obj,
      ro_attrs);
}

} // namespace godot

#endif // defined(GODOTTSX_WITH_V8)
