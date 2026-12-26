#include "v8_fast_vector_bridge.h"

// V8 Fast API 零分配通用向量签名直通桥实现：
// 完全基于 GodotTSXTypedBindingRegistry 签名元数据与引擎 ptrcall 描述符，
// 零具体类或具体方法硬编码，支持全量 Godot 类上的非逃逸 Vector2 / Vector3 跨界标量读写。

#if defined(GODOTTSX_WITH_V8)

#include "v8_runtime_internal.h"
#include "../../core/godottsx_bundle_crypto.h"
#include "../../core/godottsx_engine_typed_host_client.h"
#include "../../core/godottsx_native_method_plan.h"
#include "../../core/godottsx_native_value.h"
#include "../../core/godottsx_public_gdextension.h"

#include <godot_cpp/classes/class_db_singleton.hpp>
#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/core/gdextension_interface_loader.hpp>
#include <godot_cpp/core/object.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector4.hpp>

#include <v8-fast-api-calls.h>

#include <cmath>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace godot {

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
bool godottsx_v8_fast_api_object_layout_and_hnum_type(int &out_hnum_type) noexcept;
#endif

namespace {

enum class V8FastVecSigKind : uint8_t {
  GET_VEC3 = 1,
  SET_VEC3 = 2,
  GET_VEC2 = 3,
  SET_VEC2 = 4,
  GET_VEC4 = 5,
  SET_VEC4 = 6,
  CALL_SN1_BOOL = 7,
  CALL_SN1_INT = 8,
  CALL_SN1_FLOAT = 9,
  CALL_SN1_VOID = 10,
  CALL_SN2_FLOAT = 11,
  CALL_SN4_VEC2 = 12,
};

inline bool is_fast_vec4_value_kind(uint32_t kind) noexcept {
  return kind == GODOTTSX_ENGINE_TYPED_VALUE_COLOR ||
         kind == GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION ||
         kind == GODOTTSX_ENGINE_TYPED_VALUE_RECT2 ||
         kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4;
}

static constexpr uint32_t kMaxFastTrailingScalarDefaults = 3u;
static constexpr uint32_t kMaxInternedStringNames = 65536u;

struct V8FastScalarDefaultSlot {
  uint32_t kind = 0;
  uint8_t b = 0;
  int64_t i = 0;
  double f = 0.0;

  const void *storage_ptr() const noexcept {
    switch (kind) {
      case GODOTTSX_ENGINE_TYPED_VALUE_BOOL:
        return &b;
      case GODOTTSX_ENGINE_TYPED_VALUE_INT:
        return &i;
      case GODOTTSX_ENGINE_TYPED_VALUE_FLOAT:
        return &f;
      default:
        return nullptr;
    }
  }
};

// 直接映射的方法计划缓存槽位，避免在高频循环内重复查找哈希表
struct V8FastVecMethodCacheSlot {
  const GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t rx_cid = 0;
  uint32_t decl_cid = 0;
  uint32_t mid = 0;
  uint32_t value_kind = 0;
  V8FastVecSigKind sig_kind = V8FastVecSigKind::GET_VEC3;
  uint8_t supplied_sn_count = 0;
  uint8_t trailing_default_count = 0;
  uint8_t fast_hnum_pad = 0;
  int16_t fast_hnum_type = 0;
  V8FastScalarDefaultSlot trailing_defaults[kMaxFastTrailingScalarDefaults] = {};
  void *singleton_engine_obj = nullptr;
  GodotTSXEngineMethodHandleV1 engine_method = nullptr;
  GDExtensionMethodBindPtr raw_method_bind = nullptr;
};

static constexpr uint32_t kFastVecCacheMask = 127u;
static constexpr uint32_t kFastBatchTokenCacheMask = 63u;

struct V8FastBatchTokenCacheSlot {
  uint32_t batch_id = 0;
  uint32_t topology_version = 0;
  std::vector<V8TypedReceiverTokenSnapshot> tokens;
};

struct V8FastVectorTransformBridgeState {
  v8::Isolate *isolate = nullptr;
  V8TypedObjectArena *arena = nullptr;
  std::shared_ptr<v8::BackingStore> scratch_store;
  double *scratch = nullptr;
  V8FastVecMethodCacheSlot cache_slots[kFastVecCacheMask + 1u] = {};
#if GODOTTSX_ENABLE_TEST_PROBES
  uint64_t vector_plan_lookups = 0;
#endif
  V8FastBatchTokenCacheSlot batch_token_slots[kFastBatchTokenCacheMask + 1u] = {};
  std::vector<std::unique_ptr<StringName>> interned_string_names;
  std::unordered_map<std::string, uint32_t> interned_sn_by_utf8;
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

// 只读取包装对象的内部槽。临时句柄在快照返回前释放。
inline bool snapshot_fast_vec_receiver(
    V8TypedObjectArena *arena,
    v8::Local<v8::Object> receiver,
    V8TypedReceiverTokenSnapshot &out) noexcept {
  out = V8TypedReceiverTokenSnapshot();
  if (arena == nullptr || receiver.IsEmpty() ||
      receiver->InternalFieldCount() < GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
    return false;
  }
  v8::HandleScope handles(v8::Isolate::GetCurrent());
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
    void *&out_engine_obj,
    uint32_t *out_value_kind = nullptr) noexcept {
  out_engine_obj = nullptr;
  if (out_value_kind != nullptr) *out_value_kind = 0;
  if (st == nullptr || st->arena == nullptr || st->scratch == nullptr ||
      decl_cid == 0 || mid == 0 ||
      !st->arena->is_owner_thread() || node_val.IsEmpty() || !node_val->IsObject()) {
    return nullptr;
  }

  V8TypedReceiverTokenSnapshot token;
  ValidatedV8TypedReceiver validated;
  if (!snapshot_fast_vec_receiver(st->arena, node_val.As<v8::Object>(), token) ||
      !decode_fast_vec_receiver(token, validated) ||
      validated.registry == nullptr) {
    return nullptr;
  }

  void *engine_obj = validated.engine_object_ptr != nullptr
      ? validated.engine_object_ptr
      : (validated.native_ptr != nullptr
             ? reinterpret_cast<void *>(validated.native_ptr->_owner)
             : nullptr);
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
      slot.sig_kind == sig_kind) {
    if (slot.engine_method == nullptr) return nullptr;
    validated.registry->note_generated_method_dispatch();
    out_engine_obj = engine_obj;
    if (out_value_kind != nullptr) *out_value_kind = slot.value_kind;
    return slot.engine_method;
  }

#if GODOTTSX_ENABLE_TEST_PROBES
  ++st->vector_plan_lookups;
#endif
  const auto cache_rejection = [&]() -> GodotTSXEngineMethodHandleV1 {
    slot = {};
    slot.reg = validated.registry;
    slot.rx_cid = validated.class_id;
    slot.decl_cid = decl_cid;
    slot.mid = mid;
    slot.sig_kind = sig_kind;
    return nullptr;
  };
  if (!validated.registry->is_typed_class_compatible(validated.class_id, decl_cid)) {
    return cache_rejection();
  }
  if (validated.registry->typed_method_disposal_mode(decl_cid, mid) !=
      GodotTSXTypedDisposalMode::NONE) {
    return cache_rejection();
  }

  const GodotTSXBoundNativeMethodPlan *plan =
      validated.registry->resolve_native_method_plan(decl_cid, mid, decl_cid);
  if (plan == nullptr || plan->engine_method == nullptr ||
      plan->spec == nullptr || plan->spec->signature == nullptr) {
    return cache_rejection();
  }

  const GodotTSXNativeSignaturePlan &sig = *plan->spec->signature;
  if (plan->spec->required_argument_count != sig.argument_count) {
    return cache_rejection();
  }

  bool sig_ok = false;
  uint32_t matched_val_kind = 0;
  switch (sig_kind) {
    case V8FastVecSigKind::GET_VEC3:
      sig_ok = (sig.argument_count == 0 &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3);
      matched_val_kind = GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3;
      break;
    case V8FastVecSigKind::SET_VEC3:
      sig_ok = (sig.argument_count == 1 && sig.arguments != nullptr &&
                sig.arguments[0].kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3 &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID);
      matched_val_kind = GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3;
      break;
    case V8FastVecSigKind::GET_VEC2:
      sig_ok = (sig.argument_count == 0 &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2);
      matched_val_kind = GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2;
      break;
    case V8FastVecSigKind::SET_VEC2:
      sig_ok = (sig.argument_count == 1 && sig.arguments != nullptr &&
                sig.arguments[0].kind == GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2 &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID);
      matched_val_kind = GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2;
      break;
    case V8FastVecSigKind::GET_VEC4:
      sig_ok = (sig.argument_count == 0 &&
                is_fast_vec4_value_kind(sig.return_type.kind));
      matched_val_kind = sig.return_type.kind;
      break;
    case V8FastVecSigKind::SET_VEC4:
      sig_ok = (sig.argument_count == 1 && sig.arguments != nullptr &&
                is_fast_vec4_value_kind(sig.arguments[0].kind) &&
                sig.return_type.kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID);
      matched_val_kind = sig.arguments != nullptr ? sig.arguments[0].kind : 0;
      break;
    default:
      sig_ok = false;
      break;
  }
  if (!sig_ok) return cache_rejection();

  slot.reg = validated.registry;
  slot.rx_cid = validated.class_id;
  slot.decl_cid = decl_cid;
  slot.mid = mid;
  slot.value_kind = matched_val_kind;
  slot.sig_kind = sig_kind;
  slot.engine_method = plan->engine_method;

  validated.registry->note_generated_method_dispatch();
  out_engine_obj = engine_obj;
  if (out_value_kind != nullptr) *out_value_kind = matched_val_kind;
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

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zz")
#endif
_NO_INLINE_ void v8_slow_set_vec3_fallback_zz(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 6 || !args[1]->IsUint32() || !args[2]->IsUint32() ||
      !args[3]->IsNumber() || !args[4]->IsNumber() || !args[5]->IsNumber()) {
    args.GetReturnValue().Set(0);
    return;
  }
  V8FastVectorTransformBridgeState *st = extract_fast_vec_bridge_state(args.Data());
  const uint32_t decl_cid = args[1].As<v8::Uint32>()->Value();
  const uint32_t mid = args[2].As<v8::Uint32>()->Value();
  const int32_t ok = exec_fast_set_vec3(
      st,
      args[0],
      decl_cid,
      mid,
      args[3].As<v8::Number>()->Value(),
      args[4].As<v8::Number>()->Value(),
      args[5].As<v8::Number>()->Value());
#if GODOTTSX_PUBLIC_GDEXTENSION
  if (ok != 0 && st != nullptr &&
      godottsx_engine_typed_host() == godottsx_public_typed_api() &&
      gdextension_interface::object_method_bind_ptrcall != nullptr) {
    int ht = -1;
    const bool ht_ok = godottsx_v8_fast_api_object_layout_and_hnum_type(ht) &&
                       ht > 0 && ht <= 32767;
    for (V8FastVecMethodCacheSlot &slot : st->cache_slots) {
      if (slot.engine_method != nullptr &&
          slot.decl_cid == decl_cid &&
          slot.mid == mid &&
          slot.sig_kind == V8FastVecSigKind::SET_VEC3 &&
          slot.reg != nullptr) {
        if (slot.raw_method_bind == nullptr) {
          const GodotTSXBoundNativeMethodPlan *plan =
              const_cast<GodotTSXTypedBindingRegistry *>(slot.reg)
                  ->resolve_native_method_plan(decl_cid, mid, decl_cid);
          if (plan != nullptr && plan->spec != nullptr &&
              plan->spec->engine_descriptor != nullptr &&
              plan->spec->engine_descriptor->is_static == 0) {
            slot.raw_method_bind = reinterpret_cast<GDExtensionMethodBindPtr>(
                const_cast<void *>(godottsx_public_typed::extract_ptrcall_binding(slot.engine_method)));
          }
        }
        if (ht_ok && slot.raw_method_bind != nullptr) {
          slot.fast_hnum_type = static_cast<int16_t>(ht);
        }
      }
    }
  }
#endif
  args.GetReturnValue().Set(ok);
}
#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif

#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zs")
#endif
void v8_slow_set_vec3(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (V8_UNLIKELY(args.Length() != 6)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  V8FastVectorTransformBridgeState *st = extract_fast_vec_bridge_state(args.Data());
  if (V8_UNLIKELY(st == nullptr || st->arena == nullptr || st->scratch == nullptr)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }

  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  const A raw_decl = v8::internal::ValueHelper::ValueAsAddress(*args[1]);
  const A raw_mid = v8::internal::ValueHelper::ValueAsAddress(*args[2]);
  if (V8_UNLIKELY(I::HasHeapObjectTag(raw_decl) || I::HasHeapObjectTag(raw_mid))) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  const int smi_decl = I::SmiValue(raw_decl);
  const int smi_mid = I::SmiValue(raw_mid);
  if (V8_UNLIKELY(smi_decl <= 0 || smi_mid <= 0)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  const uint32_t decl_cid = static_cast<uint32_t>(smi_decl);
  const uint32_t mid = static_cast<uint32_t>(smi_mid);

  v8::Local<v8::Value> node_val = args[0];
  if (V8_UNLIKELY(node_val.IsEmpty())) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*node_val);
  if (V8_UNLIKELY(!I::HasHeapObjectTag(obj))) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  const A map = I::LoadMap(obj);
  if (V8_UNLIKELY(map == v8::internal::kNullAddress)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  const int instance_type = I::ReadRawField<uint16_t>(map, I::kMapInstanceTypeOffset);
  if (V8_UNLIKELY(instance_type < I::kFirstJSApiObjectType ||
                  instance_type > I::kLastJSApiObjectType)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  constexpr uint8_t kMinTwoEmbedderWords = static_cast<uint8_t>(
      (I::kJSAPIObjectWithEmbedderSlotsHeaderSize +
       GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT * I::kEmbedderDataSlotSize) /
      v8::internal::kApiTaggedSize);
  const uint8_t instance_words = I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize);
  const uint8_t inobj_start_words = I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize + 1);
  if (V8_UNLIKELY(instance_words < kMinTwoEmbedderWords ||
                  inobj_start_words < kMinTwoEmbedderWords)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  void *const fast_locator = reinterpret_cast<void *>(
      I::ReadRawField<A>(obj, I::kJSAPIObjectWithEmbedderSlotsHeaderSize));
  if (V8_UNLIKELY(fast_locator == nullptr)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  const A raw_slot1 = I::ReadRawField<A>(
      obj, I::kJSAPIObjectWithEmbedderSlotsHeaderSize + I::kEmbedderDataSlotSize);
  if (V8_UNLIKELY(I::HasHeapObjectTag(raw_slot1))) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }
  const int smi = I::SmiValue(raw_slot1);
  if (V8_UNLIKELY(smi <= 0)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }

  GodotTSXEngineObjectV1 engine_obj = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  uint32_t rx_cid = 0;
  if (V8_UNLIKELY(!st->arena->resolve_fast_api_receiver_direct(
          fast_locator,
          static_cast<uint32_t>(smi),
          engine_obj,
          registry,
          rx_cid) ||
      engine_obj == nullptr || registry == nullptr)) {
    v8_slow_set_vec3_fallback_zz(args);
    return;
  }

  const uint32_t slot_idx =
      ((rx_cid * 2654435761u) ^ (mid * 2246822519u) ^
       (static_cast<uint32_t>(V8FastVecSigKind::SET_VEC3) * 3266489917u)) &
      kFastVecCacheMask;
  const V8FastVecMethodCacheSlot &slot = st->cache_slots[slot_idx];
  const int hnum_type = slot.fast_hnum_type;
  if (V8_LIKELY(slot.reg == registry &&
                slot.rx_cid == rx_cid &&
                slot.decl_cid == decl_cid &&
                slot.mid == mid &&
                slot.sig_kind == V8FastVecSigKind::SET_VEC3 &&
                slot.raw_method_bind != nullptr &&
                hnum_type > 0)) {
    const auto read_f64 = [hnum_type](v8::Local<v8::Value> val, double &out) noexcept -> bool {
      const A raw = v8::internal::ValueHelper::ValueAsAddress(*val);
      if (!I::HasHeapObjectTag(raw)) {
        out = static_cast<double>(I::SmiValue(raw));
        return true;
      }
      if (V8_LIKELY(I::GetInstanceType(raw) == hnum_type)) {
        out = I::ReadRawField<double>(raw, 8);
        return true;
      }
      return false;
    };
    double x = 0.0, y = 0.0, z = 0.0;
    if (V8_LIKELY(read_f64(args[3], x) && read_f64(args[4], y) && read_f64(args[5], z) &&
                  std::isfinite(x) && std::isfinite(y) && std::isfinite(z))) {
      registry->note_generated_method_dispatch();
      const Vector3 v(static_cast<real_t>(x), static_cast<real_t>(y), static_cast<real_t>(z));
      const void *ptrcall_args[1] = { &v };
      gdextension_interface::object_method_bind_ptrcall(
          slot.raw_method_bind, engine_obj, ptrcall_args, nullptr);
      args.GetReturnValue().Set(1);
      return;
    }
  }
  v8_slow_set_vec3_fallback_zz(args);
}
#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif
#else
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
#endif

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

inline int32_t exec_fast_set_vec4(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    double c0,
    double c1,
    double c2,
    double c3) noexcept {
  if (!std::isfinite(c0) || !std::isfinite(c1) || !std::isfinite(c2) || !std::isfinite(c3)) {
    return 0;
  }
  void *engine_obj = nullptr;
  uint32_t val_kind = 0;
  GodotTSXEngineMethodHandleV1 method = resolve_fast_vec_method_and_receiver(
      st, node_val, decl_cid, mid, V8FastVecSigKind::SET_VEC4, engine_obj, &val_kind);
  if (method == nullptr || engine_obj == nullptr) return 0;

  switch (val_kind) {
    case GODOTTSX_ENGINE_TYPED_VALUE_COLOR: {
      const Color v(static_cast<float>(c0), static_cast<float>(c1), static_cast<float>(c2), static_cast<float>(c3));
      const void *ptrcall_args[1] = { &v };
      return godottsx_call_engine_typed_raw_ptrcall_unfused(method, engine_obj, ptrcall_args, nullptr) ? 1 : 0;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION: {
      const Quaternion v(static_cast<real_t>(c0), static_cast<real_t>(c1), static_cast<real_t>(c2), static_cast<real_t>(c3));
      const void *ptrcall_args[1] = { &v };
      return godottsx_call_engine_typed_raw_ptrcall_unfused(method, engine_obj, ptrcall_args, nullptr) ? 1 : 0;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_RECT2: {
      const Rect2 v(static_cast<real_t>(c0), static_cast<real_t>(c1), static_cast<real_t>(c2), static_cast<real_t>(c3));
      const void *ptrcall_args[1] = { &v };
      return godottsx_call_engine_typed_raw_ptrcall_unfused(method, engine_obj, ptrcall_args, nullptr) ? 1 : 0;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4: {
      const Vector4 v(static_cast<real_t>(c0), static_cast<real_t>(c1), static_cast<real_t>(c2), static_cast<real_t>(c3));
      const void *ptrcall_args[1] = { &v };
      return godottsx_call_engine_typed_raw_ptrcall_unfused(method, engine_obj, ptrcall_args, nullptr) ? 1 : 0;
    }
    default:
      return 0;
  }
}

inline int32_t exec_fast_get_vec4(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid) noexcept {
  void *engine_obj = nullptr;
  uint32_t val_kind = 0;
  GodotTSXEngineMethodHandleV1 method = resolve_fast_vec_method_and_receiver(
      st, node_val, decl_cid, mid, V8FastVecSigKind::GET_VEC4, engine_obj, &val_kind);
  if (method == nullptr || engine_obj == nullptr) return 0;

  switch (val_kind) {
    case GODOTTSX_ENGINE_TYPED_VALUE_COLOR: {
      Color v;
      if (!godottsx_call_engine_typed_raw_ptrcall_unfused(method, engine_obj, nullptr, &v)) return 0;
      st->scratch[0] = static_cast<double>(v.r);
      st->scratch[1] = static_cast<double>(v.g);
      st->scratch[2] = static_cast<double>(v.b);
      st->scratch[3] = static_cast<double>(v.a);
      return 1;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION: {
      Quaternion v;
      if (!godottsx_call_engine_typed_raw_ptrcall_unfused(method, engine_obj, nullptr, &v)) return 0;
      st->scratch[0] = static_cast<double>(v.x);
      st->scratch[1] = static_cast<double>(v.y);
      st->scratch[2] = static_cast<double>(v.z);
      st->scratch[3] = static_cast<double>(v.w);
      return 1;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_RECT2: {
      Rect2 v;
      if (!godottsx_call_engine_typed_raw_ptrcall_unfused(method, engine_obj, nullptr, &v)) return 0;
      st->scratch[0] = static_cast<double>(v.position.x);
      st->scratch[1] = static_cast<double>(v.position.y);
      st->scratch[2] = static_cast<double>(v.size.x);
      st->scratch[3] = static_cast<double>(v.size.y);
      return 1;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4: {
      Vector4 v;
      if (!godottsx_call_engine_typed_raw_ptrcall_unfused(method, engine_obj, nullptr, &v)) return 0;
      st->scratch[0] = static_cast<double>(v.x);
      st->scratch[1] = static_cast<double>(v.y);
      st->scratch[2] = static_cast<double>(v.z);
      st->scratch[3] = static_cast<double>(v.w);
      return 1;
    }
    default:
      return 0;
  }
}

void v8_slow_set_vec4(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 7 || !args[1]->IsUint32() || !args[2]->IsUint32() ||
      !args[3]->IsNumber() || !args[4]->IsNumber() || !args[5]->IsNumber() || !args[6]->IsNumber()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_set_vec4(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Number>()->Value(),
      args[4].As<v8::Number>()->Value(),
      args[5].As<v8::Number>()->Value(),
      args[6].As<v8::Number>()->Value()));
}

int32_t v8_fast_c_get_vec4(
    v8::Local<v8::Object>,
    v8::Local<v8::Value> node_val,
    uint32_t decl_cid,
    uint32_t mid,
    v8::FastApiCallbackOptions &opts) {
  return exec_fast_get_vec4(
      extract_fast_vec_bridge_state(opts.data), node_val, decl_cid, mid);
}

void v8_slow_get_vec4(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 3 || !args[1]->IsUint32() || !args[2]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_get_vec4(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value()));
}

// ---------------------------------------------------------------------------
// 编译期 StringName 字面量驻留与零分配实例/单例方法直通（零具体类/方法硬编码）
// ---------------------------------------------------------------------------

void v8_intern_string_name_literal(const v8::FunctionCallbackInfo<v8::Value> &args) {
  V8FastVectorTransformBridgeState *st = extract_fast_vec_bridge_state(args.Data());
  if (st == nullptr || st->isolate == nullptr || st->arena == nullptr ||
      !st->arena->is_owner_thread() || args.Length() < 1 || !args[0]->IsString()) {
    args.GetReturnValue().Set(-1);
    return;
  }
  v8::String::Utf8Value utf8(st->isolate, args[0]);
  if (*utf8 == nullptr || utf8.length() > 1024) {
    args.GetReturnValue().Set(-1);
    return;
  }
  const std::string key(*utf8, static_cast<size_t>(utf8.length()));
  const auto existing = st->interned_sn_by_utf8.find(key);
  if (existing != st->interned_sn_by_utf8.end()) {
    args.GetReturnValue().Set(static_cast<int32_t>(existing->second));
    return;
  }
  if (st->interned_string_names.size() >= kMaxInternedStringNames) {
    args.GetReturnValue().Set(-1);
    return;
  }
  String gd_str;
  gd_str.parse_utf8(key.c_str(), static_cast<int>(key.size()));
  const uint32_t slot_id = static_cast<uint32_t>(st->interned_string_names.size());
  st->interned_string_names.push_back(std::make_unique<StringName>(gd_str));
  st->interned_sn_by_utf8.emplace(key, slot_id);
  args.GetReturnValue().Set(static_cast<int32_t>(slot_id));
}

inline const V8FastVecMethodCacheSlot *resolve_fast_sn_method_and_target(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> target_val,
    uint32_t decl_cid,
    uint32_t mid,
    V8FastVecSigKind sig_kind,
    uint32_t supplied_sn_count,
    uint32_t expected_return_kind,
    void *&out_engine_obj) noexcept {
  out_engine_obj = nullptr;
  if (st == nullptr || st->arena == nullptr || st->scratch == nullptr ||
      decl_cid == 0 || mid == 0 || !st->arena->is_owner_thread() || target_val.IsEmpty()) {
    return nullptr;
  }

  GodotTSXTypedBindingRegistry *registry = nullptr;
  uint32_t rx_cid = 0;
  void *engine_obj = nullptr;
  const bool is_singleton_call = target_val->IsNull();

  if (is_singleton_call) {
    registry = st->arena->binding_registry();
    if (registry == nullptr) return nullptr;
    rx_cid = 0;
  } else if (target_val->IsObject()) {
    V8TypedReceiverTokenSnapshot token;
    ValidatedV8TypedReceiver validated;
    if (!snapshot_fast_vec_receiver(st->arena, target_val.As<v8::Object>(), token) ||
        !decode_fast_vec_receiver(token, validated) ||
        validated.registry == nullptr) {
      return nullptr;
    }
    engine_obj = validated.engine_object_ptr != nullptr
        ? validated.engine_object_ptr
        : (validated.native_ptr != nullptr
               ? reinterpret_cast<void *>(validated.native_ptr->_owner)
               : nullptr);
    if (engine_obj == nullptr) return nullptr;
    registry = validated.registry;
    rx_cid = validated.class_id;
  } else {
    return nullptr;
  }

  const uint32_t slot_idx =
      (((rx_cid ^ (decl_cid * 1597334677u)) * 2654435761u) ^ (mid * 2246822519u) ^
       (static_cast<uint32_t>(sig_kind) * 3266489917u)) &
      kFastVecCacheMask;
  V8FastVecMethodCacheSlot &slot = st->cache_slots[slot_idx];
  if (slot.reg == registry &&
      slot.rx_cid == rx_cid &&
      slot.decl_cid == decl_cid &&
      slot.mid == mid &&
      slot.sig_kind == sig_kind &&
      (slot.engine_method != nullptr || slot.raw_method_bind != nullptr)) {
    if (is_singleton_call) {
      if (slot.singleton_engine_obj == nullptr) return nullptr;
      out_engine_obj = slot.singleton_engine_obj;
    } else {
      out_engine_obj = engine_obj;
    }
    registry->note_generated_method_dispatch();
    return &slot;
  }

  if (!is_singleton_call && !registry->is_typed_class_compatible(rx_cid, decl_cid)) {
    return nullptr;
  }
  if (registry->typed_method_disposal_mode(decl_cid, mid) != GodotTSXTypedDisposalMode::NONE ||
      registry->typed_method_packed_array_signature(decl_cid, mid) != 0) {
    return nullptr;
  }

  uint32_t trailing_count = 0;
  V8FastScalarDefaultSlot decoded_defaults[kMaxFastTrailingScalarDefaults] = {};
  void *resolved_singleton_obj = nullptr;
  GodotTSXEngineMethodHandleV1 resolved_engine_method = nullptr;
  GDExtensionMethodBindPtr resolved_raw_mb = nullptr;

  const GodotTSXBoundNativeMethodPlan *plan =
      registry->resolve_native_method_plan(decl_cid, mid, decl_cid);
  if (plan != nullptr && plan->engine_method != nullptr &&
      plan->spec != nullptr && plan->spec->signature != nullptr) {
    const GodotTSXNativeSignaturePlan &sig = *plan->spec->signature;
    if (sig.return_type.kind != expected_return_kind ||
        plan->spec->required_argument_count > supplied_sn_count ||
        sig.argument_count < supplied_sn_count ||
        sig.argument_count > supplied_sn_count + kMaxFastTrailingScalarDefaults ||
        sig.arguments == nullptr) {
      return nullptr;
    }
    for (uint32_t i = 0; i < supplied_sn_count; ++i) {
      if (sig.arguments[i].kind != GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME) {
        return nullptr;
      }
    }

    trailing_count = sig.argument_count - supplied_sn_count;
    for (uint32_t t = 0; t < trailing_count; ++t) {
      const uint32_t arg_idx = supplied_sn_count + t;
      const uint32_t arg_kind = sig.arguments[arg_idx].kind;
      if (arg_kind != GODOTTSX_ENGINE_TYPED_VALUE_BOOL &&
          arg_kind != GODOTTSX_ENGINE_TYPED_VALUE_INT &&
          arg_kind != GODOTTSX_ENGINE_TYPED_VALUE_FLOAT) {
        return nullptr;
      }
      const GodotTSXNativeDefaultSpec *matched_def = nullptr;
      if (plan->spec->defaults != nullptr) {
        for (uint32_t d = 0; d < plan->spec->default_count; ++d) {
          if (plan->spec->defaults[d].argument_index == arg_idx &&
              plan->spec->defaults[d].initialize != nullptr) {
            matched_def = &plan->spec->defaults[d];
            break;
          }
        }
      }
      if (matched_def == nullptr) return nullptr;
      GodotTSXNativeValue tmp_val;
      matched_def->initialize(tmp_val);
      decoded_defaults[t].kind = arg_kind;
      if (arg_kind == GODOTTSX_ENGINE_TYPED_VALUE_BOOL) {
        const bool *bp = tmp_val.get_if<bool>();
        if (bp == nullptr) return nullptr;
        decoded_defaults[t].b = *bp ? uint8_t(1) : uint8_t(0);
      } else if (arg_kind == GODOTTSX_ENGINE_TYPED_VALUE_INT) {
        const int64_t *ip = tmp_val.get_if<int64_t>();
        if (ip == nullptr) return nullptr;
        decoded_defaults[t].i = *ip;
      } else if (arg_kind == GODOTTSX_ENGINE_TYPED_VALUE_FLOAT) {
        if (const double *fp = tmp_val.get_if<double>()) {
          decoded_defaults[t].f = *fp;
        } else if (const int64_t *ip = tmp_val.get_if<int64_t>()) {
          decoded_defaults[t].f = static_cast<double>(*ip);
        } else {
          return nullptr;
        }
      }
    }

    if (is_singleton_call) {
      if (plan->spec->class_name == nullptr ||
          gdextension_interface::global_get_singleton == nullptr) {
        return nullptr;
      }
      Engine *eng = Engine::get_singleton();
      const StringName singleton_sn(plan->spec->class_name);
      if (eng == nullptr || !eng->has_singleton(singleton_sn)) {
        return nullptr;
      }
      resolved_singleton_obj =
          gdextension_interface::global_get_singleton(singleton_sn._native_ptr());
      if (resolved_singleton_obj == nullptr) {
        return nullptr;
      }
      engine_obj = resolved_singleton_obj;
    }
    resolved_engine_method = plan->engine_method;
  } else if (is_singleton_call) {
    GodotTSXMethodBindPtrcallBinding mb_binding;
    GDExtensionObjectPtr singleton_owner = nullptr;
    if (!registry->resolve_singleton_methodbind_ptrcall(
            decl_cid, mid, mb_binding, singleton_owner) ||
        singleton_owner == nullptr || mb_binding.method_bind == nullptr) {
      return nullptr;
    }
    ClassDBSingleton *cdb = ClassDBSingleton::get_singleton();
    if (cdb == nullptr) return nullptr;
    const StringName cls_sn(mb_binding.class_name);
    const StringName mem_sn(mb_binding.member_name);
    const TypedArray<Dictionary> methods_arr = cdb->class_get_method_list(cls_sn);
    bool matched_method = false;
    MethodInfo minfo;
    for (int64_t i = 0; i < methods_arr.size(); ++i) {
      const Dictionary entry = methods_arr[i];
      if (StringName(entry["name"]) == mem_sn) {
        minfo = MethodInfo::from_dict(entry);
        matched_method = true;
        break;
      }
    }
    if (!matched_method ||
        (minfo.flags & GDEXTENSION_METHOD_FLAG_STATIC) != 0 ||
        (minfo.flags & GDEXTENSION_METHOD_FLAG_VARARG) != 0) {
      return nullptr;
    }
    const bool has_ret = minfo.return_val.type != Variant::NIL ||
        (minfo.return_val.usage & PROPERTY_USAGE_NIL_IS_VARIANT) != 0;
    bool ret_ok = false;
    switch (expected_return_kind) {
      case GODOTTSX_ENGINE_TYPED_VALUE_VOID:
        ret_ok = !has_ret;
        break;
      case GODOTTSX_ENGINE_TYPED_VALUE_BOOL:
        ret_ok = has_ret && minfo.return_val.type == Variant::BOOL;
        break;
      case GODOTTSX_ENGINE_TYPED_VALUE_INT:
        ret_ok = has_ret && minfo.return_val.type == Variant::INT;
        break;
      case GODOTTSX_ENGINE_TYPED_VALUE_FLOAT:
        ret_ok = has_ret && minfo.return_val.type == Variant::FLOAT;
        break;
      case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2:
        ret_ok = has_ret && minfo.return_val.type == Variant::VECTOR2;
        break;
      default:
        ret_ok = false;
        break;
    }
    if (!ret_ok) return nullptr;

    const uint32_t total_args = static_cast<uint32_t>(minfo.arguments.size());
    if (total_args != mb_binding.argument_count ||
        total_args < supplied_sn_count ||
        total_args > supplied_sn_count + kMaxFastTrailingScalarDefaults) {
      return nullptr;
    }
    for (uint32_t i = 0; i < supplied_sn_count; ++i) {
      if (minfo.arguments[i].type != Variant::STRING_NAME) {
        return nullptr;
      }
    }
    trailing_count = total_args - supplied_sn_count;
    const size_t def_size = minfo.default_arguments.size();
    if (def_size < static_cast<size_t>(trailing_count)) {
      return nullptr;
    }
    for (uint32_t t = 0; t < trailing_count; ++t) {
      const uint32_t arg_idx = supplied_sn_count + t;
      const Variant::Type arg_vtype = minfo.arguments[arg_idx].type;
      const Variant &def_val =
          minfo.default_arguments[def_size - static_cast<size_t>(trailing_count) + t];
      if (arg_vtype == Variant::BOOL && def_val.get_type() == Variant::BOOL) {
        decoded_defaults[t].kind = GODOTTSX_ENGINE_TYPED_VALUE_BOOL;
        decoded_defaults[t].b = bool(def_val) ? uint8_t(1) : uint8_t(0);
      } else if (arg_vtype == Variant::INT && def_val.get_type() == Variant::INT) {
        decoded_defaults[t].kind = GODOTTSX_ENGINE_TYPED_VALUE_INT;
        decoded_defaults[t].i = int64_t(def_val);
      } else if (arg_vtype == Variant::FLOAT &&
                 (def_val.get_type() == Variant::FLOAT || def_val.get_type() == Variant::INT)) {
        decoded_defaults[t].kind = GODOTTSX_ENGINE_TYPED_VALUE_FLOAT;
        decoded_defaults[t].f = double(def_val);
      } else {
        return nullptr;
      }
    }
    resolved_singleton_obj = singleton_owner;
    resolved_raw_mb = mb_binding.method_bind;
    engine_obj = resolved_singleton_obj;
  } else {
    return nullptr;
  }

  slot.reg = registry;
  slot.rx_cid = rx_cid;
  slot.decl_cid = decl_cid;
  slot.mid = mid;
  slot.value_kind = expected_return_kind;
  slot.sig_kind = sig_kind;
  slot.supplied_sn_count = static_cast<uint8_t>(supplied_sn_count);
  slot.trailing_default_count = static_cast<uint8_t>(trailing_count);
  for (uint32_t t = 0; t < kMaxFastTrailingScalarDefaults; ++t) {
    slot.trailing_defaults[t] = decoded_defaults[t];
  }
  slot.singleton_engine_obj = resolved_singleton_obj;
  slot.engine_method = resolved_engine_method;
  slot.raw_method_bind = resolved_raw_mb;

  registry->note_generated_method_dispatch();
  out_engine_obj = engine_obj;
  return &slot;
}

inline bool invoke_fast_sn_ptrcall(
    const V8FastVecMethodCacheSlot *slot,
    void *engine_obj,
    const void **ptrcall_args,
    void *ret_ptr) noexcept {
  if (slot->raw_method_bind != nullptr) {
    if (gdextension_interface::object_method_bind_ptrcall == nullptr) return false;
    gdextension_interface::object_method_bind_ptrcall(
        slot->raw_method_bind, engine_obj, ptrcall_args, ret_ptr);
    return true;
  }
  return slot->engine_method != nullptr &&
      godottsx_call_engine_typed_raw_ptrcall_unfused(
          slot->engine_method, engine_obj, ptrcall_args, ret_ptr);
}

inline int32_t exec_fast_call_sn1(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> target_val,
    uint32_t decl_cid,
    uint32_t mid,
    uint32_t sn0_slot,
    V8FastVecSigKind sig_kind,
    uint32_t expected_return_kind) noexcept {
  if (st == nullptr || sn0_slot >= st->interned_string_names.size()) return 0;
  const StringName *sn0 = st->interned_string_names[sn0_slot].get();
  if (sn0 == nullptr) return 0;
  void *engine_obj = nullptr;
  const V8FastVecMethodCacheSlot *slot = resolve_fast_sn_method_and_target(
      st, target_val, decl_cid, mid, sig_kind, 1u, expected_return_kind, engine_obj);
  if (slot == nullptr || engine_obj == nullptr) return 0;

  const void *ptrcall_args[1u + kMaxFastTrailingScalarDefaults];
  ptrcall_args[0] = sn0->_native_ptr();
  for (uint32_t t = 0; t < slot->trailing_default_count; ++t) {
    ptrcall_args[1u + t] = slot->trailing_defaults[t].storage_ptr();
  }

  switch (expected_return_kind) {
    case GODOTTSX_ENGINE_TYPED_VALUE_BOOL: {
      uint8_t ret_b = 0;
      if (!invoke_fast_sn_ptrcall(slot, engine_obj, ptrcall_args, &ret_b)) {
        return 0;
      }
      st->scratch[0] = ret_b != 0 ? 1.0 : 0.0;
      return 1;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_INT: {
      int64_t ret_i = 0;
      if (!invoke_fast_sn_ptrcall(slot, engine_obj, ptrcall_args, &ret_i)) {
        return 0;
      }
      if (ret_i < -9007199254740991LL || ret_i > 9007199254740991LL) {
        return 0;
      }
      st->scratch[0] = static_cast<double>(ret_i);
      return 1;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_FLOAT: {
      double ret_f = 0.0;
      if (!invoke_fast_sn_ptrcall(slot, engine_obj, ptrcall_args, &ret_f)) {
        return 0;
      }
      st->scratch[0] = ret_f;
      return 1;
    }
    case GODOTTSX_ENGINE_TYPED_VALUE_VOID: {
      return invoke_fast_sn_ptrcall(slot, engine_obj, ptrcall_args, nullptr)
          ? 1
          : 0;
    }
    default:
      return 0;
  }
}

inline int32_t exec_fast_call_sn2_float(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> target_val,
    uint32_t decl_cid,
    uint32_t mid,
    uint32_t sn0_slot,
    uint32_t sn1_slot) noexcept {
  if (st == nullptr ||
      sn0_slot >= st->interned_string_names.size() ||
      sn1_slot >= st->interned_string_names.size()) {
    return 0;
  }
  const StringName *sn0 = st->interned_string_names[sn0_slot].get();
  const StringName *sn1 = st->interned_string_names[sn1_slot].get();
  if (sn0 == nullptr || sn1 == nullptr) return 0;
  void *engine_obj = nullptr;
  const V8FastVecMethodCacheSlot *slot = resolve_fast_sn_method_and_target(
      st,
      target_val,
      decl_cid,
      mid,
      V8FastVecSigKind::CALL_SN2_FLOAT,
      2u,
      GODOTTSX_ENGINE_TYPED_VALUE_FLOAT,
      engine_obj);
  if (slot == nullptr || engine_obj == nullptr) return 0;

  const void *ptrcall_args[2u + kMaxFastTrailingScalarDefaults];
  ptrcall_args[0] = sn0->_native_ptr();
  ptrcall_args[1] = sn1->_native_ptr();
  for (uint32_t t = 0; t < slot->trailing_default_count; ++t) {
    ptrcall_args[2u + t] = slot->trailing_defaults[t].storage_ptr();
  }
  double ret_f = 0.0;
  if (!invoke_fast_sn_ptrcall(slot, engine_obj, ptrcall_args, &ret_f)) {
    return 0;
  }
  st->scratch[0] = ret_f;
  return 1;
}

inline int32_t exec_fast_call_sn4_vec2(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Value> target_val,
    uint32_t decl_cid,
    uint32_t mid,
    uint32_t sn0_slot,
    uint32_t sn1_slot,
    uint32_t sn2_slot,
    uint32_t sn3_slot) noexcept {
  if (st == nullptr ||
      sn0_slot >= st->interned_string_names.size() ||
      sn1_slot >= st->interned_string_names.size() ||
      sn2_slot >= st->interned_string_names.size() ||
      sn3_slot >= st->interned_string_names.size()) {
    return 0;
  }
  const StringName *sn0 = st->interned_string_names[sn0_slot].get();
  const StringName *sn1 = st->interned_string_names[sn1_slot].get();
  const StringName *sn2 = st->interned_string_names[sn2_slot].get();
  const StringName *sn3 = st->interned_string_names[sn3_slot].get();
  if (sn0 == nullptr || sn1 == nullptr || sn2 == nullptr || sn3 == nullptr) return 0;
  void *engine_obj = nullptr;
  const V8FastVecMethodCacheSlot *slot = resolve_fast_sn_method_and_target(
      st,
      target_val,
      decl_cid,
      mid,
      V8FastVecSigKind::CALL_SN4_VEC2,
      4u,
      GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2,
      engine_obj);
  if (slot == nullptr || engine_obj == nullptr) return 0;

  const void *ptrcall_args[4u + kMaxFastTrailingScalarDefaults];
  ptrcall_args[0] = sn0->_native_ptr();
  ptrcall_args[1] = sn1->_native_ptr();
  ptrcall_args[2] = sn2->_native_ptr();
  ptrcall_args[3] = sn3->_native_ptr();
  for (uint32_t t = 0; t < slot->trailing_default_count; ++t) {
    ptrcall_args[4u + t] = slot->trailing_defaults[t].storage_ptr();
  }
  Vector2 ret_v;
  if (!invoke_fast_sn_ptrcall(slot, engine_obj, ptrcall_args, &ret_v)) {
    return 0;
  }
  st->scratch[0] = static_cast<double>(ret_v.x);
  st->scratch[1] = static_cast<double>(ret_v.y);
  return 1;
}

void v8_slow_call_sn1_bool(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 4 || !args[1]->IsUint32() || !args[2]->IsUint32() || !args[3]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_call_sn1(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Uint32>()->Value(),
      V8FastVecSigKind::CALL_SN1_BOOL,
      GODOTTSX_ENGINE_TYPED_VALUE_BOOL));
}

void v8_slow_call_sn1_int(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 4 || !args[1]->IsUint32() || !args[2]->IsUint32() || !args[3]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_call_sn1(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Uint32>()->Value(),
      V8FastVecSigKind::CALL_SN1_INT,
      GODOTTSX_ENGINE_TYPED_VALUE_INT));
}

void v8_slow_call_sn1_float(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 4 || !args[1]->IsUint32() || !args[2]->IsUint32() || !args[3]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_call_sn1(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Uint32>()->Value(),
      V8FastVecSigKind::CALL_SN1_FLOAT,
      GODOTTSX_ENGINE_TYPED_VALUE_FLOAT));
}

void v8_slow_call_sn1_void(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 4 || !args[1]->IsUint32() || !args[2]->IsUint32() || !args[3]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_call_sn1(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Uint32>()->Value(),
      V8FastVecSigKind::CALL_SN1_VOID,
      GODOTTSX_ENGINE_TYPED_VALUE_VOID));
}

int32_t v8_fast_c_call_sn2_float(
    v8::Local<v8::Object>,
    v8::Local<v8::Value> target_val,
    uint32_t decl_cid,
    uint32_t mid,
    uint32_t sn0,
    uint32_t sn1,
    v8::FastApiCallbackOptions &opts) {
  return exec_fast_call_sn2_float(
      extract_fast_vec_bridge_state(opts.data), target_val, decl_cid, mid, sn0, sn1);
}

void v8_slow_call_sn2_float(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 5 || !args[1]->IsUint32() || !args[2]->IsUint32() ||
      !args[3]->IsUint32() || !args[4]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_call_sn2_float(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Uint32>()->Value(),
      args[4].As<v8::Uint32>()->Value()));
}

int32_t v8_fast_c_call_sn4_vec2(
    v8::Local<v8::Object>,
    v8::Local<v8::Value> target_val,
    uint32_t decl_cid,
    uint32_t mid,
    uint32_t sn0,
    uint32_t sn1,
    uint32_t sn2,
    uint32_t sn3,
    v8::FastApiCallbackOptions &opts) {
  return exec_fast_call_sn4_vec2(
      extract_fast_vec_bridge_state(opts.data), target_val, decl_cid, mid, sn0, sn1, sn2, sn3);
}

void v8_slow_call_sn4_vec2(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() != 7 || !args[1]->IsUint32() || !args[2]->IsUint32() ||
      !args[3]->IsUint32() || !args[4]->IsUint32() ||
      !args[5]->IsUint32() || !args[6]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(exec_fast_call_sn4_vec2(
      extract_fast_vec_bridge_state(args.Data()),
      args[0],
      args[1].As<v8::Uint32>()->Value(),
      args[2].As<v8::Uint32>()->Value(),
      args[3].As<v8::Uint32>()->Value(),
      args[4].As<v8::Uint32>()->Value(),
      args[5].As<v8::Uint32>()->Value(),
      args[6].As<v8::Uint32>()->Value()));
}

// ---------------------------------------------------------------------------
// 批量节点向量变换单次跨界直通（bsv3 / bsv2，零具体类/方法硬编码）
// 支持可选 (batchId, topologyVersion) 令牌快照缓存：拓扑未变时零 V8 数组/句柄访问，
// 每帧在纯 C++ 循环内逐节点校验 Arena 代际活性并直连 ptrcall。
// ---------------------------------------------------------------------------

inline GodotTSXEngineMethodHandleV1 resolve_fast_vec_method_from_validated(
    V8FastVectorTransformBridgeState *st,
    const ValidatedV8TypedReceiver &validated,
    uint32_t decl_cid,
    uint32_t mid,
    V8FastVecSigKind sig_kind,
    void *&out_engine_obj) noexcept {
  out_engine_obj = validated.engine_object_ptr != nullptr
      ? validated.engine_object_ptr
      : (validated.native_ptr != nullptr
             ? reinterpret_cast<void *>(validated.native_ptr->_owner)
             : nullptr);
  if (out_engine_obj == nullptr || validated.registry == nullptr) return nullptr;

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
    return slot.engine_method;
  }

  if (!validated.registry->is_typed_class_compatible(validated.class_id, decl_cid) ||
      validated.registry->typed_method_disposal_mode(decl_cid, mid) !=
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
  if (plan->spec->required_argument_count != sig.argument_count ||
      sig.argument_count != 1 || sig.arguments == nullptr ||
      sig.return_type.kind != GODOTTSX_ENGINE_TYPED_VALUE_VOID) {
    return nullptr;
  }
  const uint32_t expected_arg_kind =
      sig_kind == V8FastVecSigKind::SET_VEC3
          ? GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3
          : GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2;
  if (sig.arguments[0].kind != expected_arg_kind) {
    return nullptr;
  }
  slot.reg = validated.registry;
  slot.rx_cid = validated.class_id;
  slot.decl_cid = decl_cid;
  slot.mid = mid;
  slot.value_kind = expected_arg_kind;
  slot.sig_kind = sig_kind;
  slot.engine_method = plan->engine_method;
  validated.registry->note_generated_method_dispatch();
  return plan->engine_method;
}

inline const std::vector<V8TypedReceiverTokenSnapshot> *prepare_batch_token_cache(
    V8FastVectorTransformBridgeState *st,
    v8::Local<v8::Context> ctx,
    v8::Local<v8::Array> nodes_arr,
    uint32_t count,
    uint32_t batch_id,
    uint32_t topology_version) {
  if (batch_id == 0 || topology_version == 0) return nullptr;
  V8FastBatchTokenCacheSlot &bslot =
      st->batch_token_slots[(batch_id * 2654435761u) & kFastBatchTokenCacheMask];
  if (bslot.batch_id == batch_id &&
      bslot.topology_version == topology_version &&
      bslot.tokens.size() >= static_cast<size_t>(count)) {
    return &bslot.tokens;
  }
  const uint32_t arr_len = nodes_arr->Length();
  if (count > arr_len) return nullptr;
  std::vector<V8TypedReceiverTokenSnapshot> captured;
  captured.reserve(arr_len);
  for (uint32_t i = 0; i < arr_len; ++i) {
    v8::Local<v8::Value> nv;
    if (!nodes_arr->Get(ctx, i).ToLocal(&nv) || nv.IsEmpty() || !nv->IsObject()) {
      return nullptr;
    }
    V8TypedReceiverTokenSnapshot tok;
    if (!snapshot_fast_vec_receiver(st->arena, nv.As<v8::Object>(), tok)) {
      return nullptr;
    }
    captured.push_back(tok);
  }
  bslot.batch_id = batch_id;
  bslot.topology_version = topology_version;
  bslot.tokens = std::move(captured);
  return &bslot.tokens;
}

void v8_batch_set_vec3(const v8::FunctionCallbackInfo<v8::Value> &args) {
  V8FastVectorTransformBridgeState *st = extract_fast_vec_bridge_state(args.Data());
  if (st == nullptr || st->isolate == nullptr || st->arena == nullptr ||
      !st->arena->is_owner_thread() || args.Length() < 7 ||
      !args[0]->IsArray() || !args[1]->IsUint32() || !args[2]->IsUint32() ||
      !args[3]->IsTypedArray() || !args[4]->IsUint32() ||
      !args[5]->IsUint32() || !args[6]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }

  v8::Local<v8::Array> nodes_arr = args[0].As<v8::Array>();
  const uint32_t decl_cid = args[1].As<v8::Uint32>()->Value();
  const uint32_t mid = args[2].As<v8::Uint32>()->Value();
  const uint32_t count = args[4].As<v8::Uint32>()->Value();
  const uint32_t stride_elems = args[5].As<v8::Uint32>()->Value();
  const uint32_t offset_elems = args[6].As<v8::Uint32>()->Value();
  const uint32_t batch_id =
      (args.Length() >= 9 && args[7]->IsUint32()) ? args[7].As<v8::Uint32>()->Value() : 0u;
  const uint32_t topology_ver =
      (args.Length() >= 9 && args[8]->IsUint32()) ? args[8].As<v8::Uint32>()->Value() : 0u;
  if (count == 0 || decl_cid == 0 || mid == 0) {
    args.GetReturnValue().Set(0);
    return;
  }
  if (stride_elems < 3 || (batch_id == 0 && count > nodes_arr->Length())) {
    args.GetReturnValue().Set(0);
    return;
  }

  const bool is_f32 = args[3]->IsFloat32Array();
  const bool is_f64 = args[3]->IsFloat64Array();
  if (!is_f32 && !is_f64) {
    args.GetReturnValue().Set(0);
    return;
  }

  v8::Local<v8::TypedArray> ta = args[3].As<v8::TypedArray>();
  const size_t total_elems = ta->Length();
  const uint64_t required_elems =
      static_cast<uint64_t>(count - 1u) * static_cast<uint64_t>(stride_elems) +
      static_cast<uint64_t>(offset_elems) + 3ULL;
  if (required_elems > static_cast<uint64_t>(total_elems)) {
    args.GetReturnValue().Set(0);
    return;
  }

  std::shared_ptr<v8::BackingStore> store = ta->Buffer()->GetBackingStore();
  if (!store || store->Data() == nullptr) {
    args.GetReturnValue().Set(0);
    return;
  }
  const uint8_t *raw_base = static_cast<const uint8_t *>(store->Data()) + ta->ByteOffset();
  const float *f32_ptr = is_f32 ? reinterpret_cast<const float *>(raw_base) : nullptr;
  const double *f64_ptr = is_f64 ? reinterpret_cast<const double *>(raw_base) : nullptr;

  v8::Local<v8::Context> ctx = st->isolate->GetCurrentContext();
  const std::vector<V8TypedReceiverTokenSnapshot> *cached_tokens =
      prepare_batch_token_cache(st, ctx, nodes_arr, count, batch_id, topology_ver);
  if (cached_tokens != nullptr) {
    const GodotTSXTypedBindingRegistry *homo_reg = nullptr;
    uint32_t homo_rx_cid = 0;
    GodotTSXEngineMethodHandleV1 homo_method = nullptr;
    uint32_t done = 0;
    for (; done < count; ++done) {
      const size_t base =
          static_cast<size_t>(done) * static_cast<size_t>(stride_elems) +
          static_cast<size_t>(offset_elems);
      const double x = is_f32 ? static_cast<double>(f32_ptr[base]) : f64_ptr[base];
      const double y = is_f32 ? static_cast<double>(f32_ptr[base + 1u]) : f64_ptr[base + 1u];
      const double z = is_f32 ? static_cast<double>(f32_ptr[base + 2u]) : f64_ptr[base + 2u];
      if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z)) break;

      ValidatedV8TypedReceiver validated;
      if (!decode_fast_vec_receiver((*cached_tokens)[done], validated) ||
          validated.registry == nullptr) {
        break;
      }
      void *engine_obj = nullptr;
      GodotTSXEngineMethodHandleV1 method = nullptr;
      if (validated.registry == homo_reg && validated.class_id == homo_rx_cid &&
          homo_method != nullptr) {
        engine_obj = validated.engine_object_ptr != nullptr
            ? validated.engine_object_ptr
            : (validated.native_ptr != nullptr
                   ? reinterpret_cast<void *>(validated.native_ptr->_owner)
                   : nullptr);
        if (engine_obj == nullptr) break;
        validated.registry->note_generated_method_dispatch();
        method = homo_method;
      } else {
        method = resolve_fast_vec_method_from_validated(
            st, validated, decl_cid, mid, V8FastVecSigKind::SET_VEC3, engine_obj);
        if (method == nullptr || engine_obj == nullptr) break;
        homo_reg = validated.registry;
        homo_rx_cid = validated.class_id;
        homo_method = method;
      }
      const Vector3 v(static_cast<real_t>(x), static_cast<real_t>(y), static_cast<real_t>(z));
      const void *ptrcall_args[1] = { &v };
      if (!godottsx_call_engine_typed_raw_ptrcall_unfused(
              method, engine_obj, ptrcall_args, nullptr)) {
        break;
      }
    }
    args.GetReturnValue().Set(static_cast<int32_t>(done));
    return;
  }

  if (count > nodes_arr->Length()) {
    args.GetReturnValue().Set(0);
    return;
  }
  uint32_t done = 0;
  for (; done < count; ++done) {
    v8::Local<v8::Value> node_val;
    if (!nodes_arr->Get(ctx, done).ToLocal(&node_val)) {
      break;
    }
    const size_t base =
        static_cast<size_t>(done) * static_cast<size_t>(stride_elems) +
        static_cast<size_t>(offset_elems);
    const double x = is_f32 ? static_cast<double>(f32_ptr[base]) : f64_ptr[base];
    const double y = is_f32 ? static_cast<double>(f32_ptr[base + 1u]) : f64_ptr[base + 1u];
    const double z = is_f32 ? static_cast<double>(f32_ptr[base + 2u]) : f64_ptr[base + 2u];
    if (exec_fast_set_vec3(st, node_val, decl_cid, mid, x, y, z) == 0) {
      break;
    }
  }
  args.GetReturnValue().Set(static_cast<int32_t>(done));
}

void v8_batch_set_vec2(const v8::FunctionCallbackInfo<v8::Value> &args) {
  V8FastVectorTransformBridgeState *st = extract_fast_vec_bridge_state(args.Data());
  if (st == nullptr || st->isolate == nullptr || st->arena == nullptr ||
      !st->arena->is_owner_thread() || args.Length() < 7 ||
      !args[0]->IsArray() || !args[1]->IsUint32() || !args[2]->IsUint32() ||
      !args[3]->IsTypedArray() || !args[4]->IsUint32() ||
      !args[5]->IsUint32() || !args[6]->IsUint32()) {
    args.GetReturnValue().Set(0);
    return;
  }

  v8::Local<v8::Array> nodes_arr = args[0].As<v8::Array>();
  const uint32_t decl_cid = args[1].As<v8::Uint32>()->Value();
  const uint32_t mid = args[2].As<v8::Uint32>()->Value();
  const uint32_t count = args[4].As<v8::Uint32>()->Value();
  const uint32_t stride_elems = args[5].As<v8::Uint32>()->Value();
  const uint32_t offset_elems = args[6].As<v8::Uint32>()->Value();
  const uint32_t batch_id =
      (args.Length() >= 9 && args[7]->IsUint32()) ? args[7].As<v8::Uint32>()->Value() : 0u;
  const uint32_t topology_ver =
      (args.Length() >= 9 && args[8]->IsUint32()) ? args[8].As<v8::Uint32>()->Value() : 0u;
  if (count == 0 || decl_cid == 0 || mid == 0) {
    args.GetReturnValue().Set(0);
    return;
  }
  if (stride_elems < 2 || (batch_id == 0 && count > nodes_arr->Length())) {
    args.GetReturnValue().Set(0);
    return;
  }

  const bool is_f32 = args[3]->IsFloat32Array();
  const bool is_f64 = args[3]->IsFloat64Array();
  if (!is_f32 && !is_f64) {
    args.GetReturnValue().Set(0);
    return;
  }

  v8::Local<v8::TypedArray> ta = args[3].As<v8::TypedArray>();
  const size_t total_elems = ta->Length();
  const uint64_t required_elems =
      static_cast<uint64_t>(count - 1u) * static_cast<uint64_t>(stride_elems) +
      static_cast<uint64_t>(offset_elems) + 2ULL;
  if (required_elems > static_cast<uint64_t>(total_elems)) {
    args.GetReturnValue().Set(0);
    return;
  }

  std::shared_ptr<v8::BackingStore> store = ta->Buffer()->GetBackingStore();
  if (!store || store->Data() == nullptr) {
    args.GetReturnValue().Set(0);
    return;
  }
  const uint8_t *raw_base = static_cast<const uint8_t *>(store->Data()) + ta->ByteOffset();
  const float *f32_ptr = is_f32 ? reinterpret_cast<const float *>(raw_base) : nullptr;
  const double *f64_ptr = is_f64 ? reinterpret_cast<const double *>(raw_base) : nullptr;

  v8::Local<v8::Context> ctx = st->isolate->GetCurrentContext();
  const std::vector<V8TypedReceiverTokenSnapshot> *cached_tokens =
      prepare_batch_token_cache(st, ctx, nodes_arr, count, batch_id, topology_ver);
  if (cached_tokens != nullptr) {
    const GodotTSXTypedBindingRegistry *homo_reg = nullptr;
    uint32_t homo_rx_cid = 0;
    GodotTSXEngineMethodHandleV1 homo_method = nullptr;
    uint32_t done = 0;
    for (; done < count; ++done) {
      const size_t base =
          static_cast<size_t>(done) * static_cast<size_t>(stride_elems) +
          static_cast<size_t>(offset_elems);
      const double x = is_f32 ? static_cast<double>(f32_ptr[base]) : f64_ptr[base];
      const double y = is_f32 ? static_cast<double>(f32_ptr[base + 1u]) : f64_ptr[base + 1u];
      if (!std::isfinite(x) || !std::isfinite(y)) break;

      ValidatedV8TypedReceiver validated;
      if (!decode_fast_vec_receiver((*cached_tokens)[done], validated) ||
          validated.registry == nullptr) {
        break;
      }
      void *engine_obj = nullptr;
      GodotTSXEngineMethodHandleV1 method = nullptr;
      if (validated.registry == homo_reg && validated.class_id == homo_rx_cid &&
          homo_method != nullptr) {
        engine_obj = validated.engine_object_ptr != nullptr
            ? validated.engine_object_ptr
            : (validated.native_ptr != nullptr
                   ? reinterpret_cast<void *>(validated.native_ptr->_owner)
                   : nullptr);
        if (engine_obj == nullptr) break;
        validated.registry->note_generated_method_dispatch();
        method = homo_method;
      } else {
        method = resolve_fast_vec_method_from_validated(
            st, validated, decl_cid, mid, V8FastVecSigKind::SET_VEC2, engine_obj);
        if (method == nullptr || engine_obj == nullptr) break;
        homo_reg = validated.registry;
        homo_rx_cid = validated.class_id;
        homo_method = method;
      }
      const Vector2 v(static_cast<real_t>(x), static_cast<real_t>(y));
      const void *ptrcall_args[1] = { &v };
      if (!godottsx_call_engine_typed_raw_ptrcall_unfused(
              method, engine_obj, ptrcall_args, nullptr)) {
        break;
      }
    }
    args.GetReturnValue().Set(static_cast<int32_t>(done));
    return;
  }

  if (count > nodes_arr->Length()) {
    args.GetReturnValue().Set(0);
    return;
  }
  uint32_t done = 0;
  for (; done < count; ++done) {
    v8::Local<v8::Value> node_val;
    if (!nodes_arr->Get(ctx, done).ToLocal(&node_val)) {
      break;
    }
    const size_t base =
        static_cast<size_t>(done) * static_cast<size_t>(stride_elems) +
        static_cast<size_t>(offset_elems);
    const double x = is_f32 ? static_cast<double>(f32_ptr[base]) : f64_ptr[base];
    const double y = is_f32 ? static_cast<double>(f32_ptr[base + 1u]) : f64_ptr[base + 1u];
    if (exec_fast_set_vec2(st, node_val, decl_cid, mid, x, y) == 0) {
      break;
    }
  }
  args.GetReturnValue().Set(static_cast<int32_t>(done));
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

  static const v8::CFunction cf_gv3 = v8::CFunction::Make(v8_fast_c_get_vec3);
  static const v8::CFunction cf_gv2 = v8::CFunction::Make(v8_fast_c_get_vec2);
  static const v8::CFunction cf_gv4 = v8::CFunction::Make(v8_fast_c_get_vec4);
  static const v8::CFunction cf_csn2_f = v8::CFunction::Make(v8_fast_c_call_sn2_float);
  static const v8::CFunction cf_csn4_v2 = v8::CFunction::Make(v8_fast_c_call_sn4_vec2);

  v8::Local<v8::ObjectTemplate> vf_tmpl = v8::ObjectTemplate::New(isolate);
#if GODOTTSX_ENABLE_TEST_PROBES
  auto fast_callbacks = v8::ObjectTemplate::New(isolate);
  vf_tmpl->Set(v8::String::NewFromUtf8Literal(isolate, "fastCallbacks"), fast_callbacks, ro_attrs);
#endif
  const auto bind_fn = [&](const char *name, v8::FunctionCallback slow_cb, int len, const v8::CFunction *cfunc) {
    auto key = v8::String::NewFromUtf8(isolate, name).ToLocalChecked();
#if GODOTTSX_ENABLE_TEST_PROBES
    fast_callbacks->Set(key, v8::Boolean::New(isolate, cfunc != nullptr), ro_attrs);
#endif
    vf_tmpl->Set(
        key,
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

  // Godot setters may deliver synchronous signals or notifications back into JavaScript.
  // Only ordinary V8 callbacks may run these engine calls.
  bind_fn("sv3", v8_slow_set_vec3, 6, nullptr);
  bind_fn("gv3", v8_slow_get_vec3, 3, &cf_gv3);
  bind_fn("sv2", v8_slow_set_vec2, 5, nullptr);
  bind_fn("gv2", v8_slow_get_vec2, 3, &cf_gv2);
  bind_fn("sv4", v8_slow_set_vec4, 7, nullptr);
#if GODOTTSX_ENABLE_TEST_PROBES
  bind_fn("vectorPlanLookups", [](const v8::FunctionCallbackInfo<v8::Value> &args) {
    const auto *state = extract_fast_vec_bridge_state(args.Data());
    args.GetReturnValue().Set(static_cast<double>(state->vector_plan_lookups));
  }, 0, nullptr);
  bind_fn("localHandleCount", [](const v8::FunctionCallbackInfo<v8::Value> &args) {
    args.GetReturnValue().Set(v8::HandleScope::NumberOfHandles(args.GetIsolate()));
  }, 0, nullptr);
#endif
  bind_fn("gv4", v8_slow_get_vec4, 3, &cf_gv4);
  bind_fn("isn", v8_intern_string_name_literal, 1, nullptr);
  bind_fn("csn1_b", v8_slow_call_sn1_bool, 4, nullptr);
  bind_fn("csn1_i", v8_slow_call_sn1_int, 4, nullptr);
  bind_fn("csn1_f", v8_slow_call_sn1_float, 4, nullptr);
  bind_fn("csn1_v", v8_slow_call_sn1_void, 4, nullptr);
  bind_fn("csn2_f", v8_slow_call_sn2_float, 5, &cf_csn2_f);
  bind_fn("csn4_v2", v8_slow_call_sn4_vec2, 7, &cf_csn4_v2);
  bind_fn("bsv3", v8_batch_set_vec3, 7, nullptr);
  bind_fn("bsv2", v8_batch_set_vec2, 7, nullptr);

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
