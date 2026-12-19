#include "web_hotupdate_tvm_bridge.h"

#include "godottsx_typed_abi_v2.h"
#include "web_compact_bindings.h"

#include "../core/godottsx_typed_binding_registry.h"
#include "../core/godottsx_typed_call_frame.h"
#include "../core/godottsx_typed_value_codec.h"

#include "../../godottsx_hotupdate_vm/ts_register_vm.h"
#include "../../godottsx_hotupdate_vm/p3_diag_counters.h"
#if !defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
#include "../../godottsx_hotupdate_vm/ts_register_vm.cpp"
#endif

#include <cmath>
#include <cstring>
#include <vector>

namespace {

using godottsx::hotupdate::TvBufferView;
using godottsx::hotupdate::TvCallResult;
using godottsx::hotupdate::TvHostBridge;
using godottsx::hotupdate::TvModuleProgram;
using godottsx::hotupdate::TvReturnKind;

struct CoLinearInstanceSlot {
  bool active = false;
  uint32_t runtime_id = 0;
  uint64_t godot_handle = 0;
  std::vector<double> fast_fields;
};

struct CoLinearTvmRuntime {
  TvModuleProgram program;
  std::vector<CoLinearInstanceSlot> slots;
  std::vector<double *> fields_ptrs;
  std::vector<uint32_t> fields_counts;
  std::vector<float> pos3d_staging;
  uint32_t active_runtime_id = 0;

  void clear() {
    program.clear();
    slots.clear();
    fields_ptrs.clear();
    fields_counts.clear();
    pos3d_staging.assign(16384u * 3u, 0.0f);
  }
};

CoLinearTvmRuntime &co_tvm() {
  static CoLinearTvmRuntime s_rt;
  if (s_rt.pos3d_staging.empty()) {
    s_rt.pos3d_staging.assign(16384u * 3u, 0.0f);
  }
  return s_rt;
}

uint64_t resolve_godot_handle(CoLinearTvmRuntime &rt, int32_t handle_or_inst) {
  if (handle_or_inst >= 0 && static_cast<size_t>(handle_or_inst) < rt.slots.size() &&
      rt.slots[static_cast<size_t>(handle_or_inst)].active &&
      rt.slots[static_cast<size_t>(handle_or_inst)].godot_handle != 0) {
    return rt.slots[static_cast<size_t>(handle_or_inst)].godot_handle;
  }
  return static_cast<uint64_t>(static_cast<uint32_t>(handle_or_inst));
}

godot::GodotTSXTypedBindingRegistry *resolve_reg(CoLinearTvmRuntime &rt, int32_t handle_or_inst) {
  uint32_t rid = rt.active_runtime_id;
  if (handle_or_inst >= 0 && static_cast<size_t>(handle_or_inst) < rt.slots.size() &&
      rt.slots[static_cast<size_t>(handle_or_inst)].runtime_id != 0) {
    rid = rt.slots[static_cast<size_t>(handle_or_inst)].runtime_id;
  }
  return godot::godottsx_web_typed_abi_resolve_registry(rid);
}

void cb_gd_ptrcall_void_0(void *opaque_ctx, int32_t handle_or_inst, uint32_t class_id, uint32_t method_id) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return;
  godot::GodotTSXTypedBindingRegistry *reg = resolve_reg(*rt, handle_or_inst);
  if (reg == nullptr) return;
  godot::GodotTSXTypedCallFrame frame;
  (void)godot::web_compact_call_method(
      *reg,
      class_id,
      method_id,
      resolve_godot_handle(*rt, handle_or_inst),
      frame,
      godot::GodotTSXTypedMethodCallKind::INSTANCE);
}

double cb_gd_ptrcall_f64_1(
    void *opaque_ctx,
    int32_t handle_or_inst,
    uint32_t class_id,
    uint32_t method_id,
    double a0) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return 0.0;
  godot::GodotTSXTypedBindingRegistry *reg = resolve_reg(*rt, handle_or_inst);
  if (reg == nullptr) return 0.0;
  godot::GodotTSXTypedCallFrame frame;
  frame.push(godot::GodotTSXTypedValueCodec::encode_float(a0));
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_method(
      *reg,
      class_id,
      method_id,
      resolve_godot_handle(*rt, handle_or_inst),
      frame,
      godot::GodotTSXTypedMethodCallKind::INSTANCE);
  if (res.error != godot::GodotTSXTypedError::OK) return 0.0;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::FLOAT) return res.value.typed.float_value;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::INT) return static_cast<double>(res.value.typed.int_value);
  if (res.value.kind == godot::GodotTSXTypedReturnKind::BOOL) return res.value.typed.bool_value ? 1.0 : 0.0;
  return 0.0;
}

void cb_gd_ptrcall_vec3(
    void *opaque_ctx,
    int32_t handle_or_inst,
    uint32_t class_id,
    uint32_t method_id,
    double x,
    double y,
    double z) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return;
  godot::GodotTSXTypedBindingRegistry *reg = resolve_reg(*rt, handle_or_inst);
  if (reg == nullptr) {
    if (handle_or_inst >= 0 && static_cast<size_t>(handle_or_inst * 3 + 2) < rt->pos3d_staging.size()) {
      float *p = rt->pos3d_staging.data() + handle_or_inst * 3;
      p[0] = static_cast<float>(x);
      p[1] = static_cast<float>(y);
      p[2] = static_cast<float>(z);
    }
    return;
  }
  godot::GodotTSXTypedCallFrame frame;
  frame.push(godot::GodotTSXTypedValueCodec::encode_vector3(godot::Vector3(x, y, z)));
  (void)godot::web_compact_call_method(
      *reg,
      class_id,
      method_id,
      resolve_godot_handle(*rt, handle_or_inst),
      frame,
      godot::GodotTSXTypedMethodCallKind::INSTANCE);
}

void cb_gd_prop_set_f64(
    void *opaque_ctx,
    int32_t handle_or_inst,
    uint32_t class_id,
    uint32_t prop_id,
    double val) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return;
  godot::GodotTSXTypedBindingRegistry *reg = resolve_reg(*rt, handle_or_inst);
  if (reg == nullptr) return;
  const godot::GodotTSXTypedValue arg = godot::GodotTSXTypedValueCodec::encode_float(val);
  (void)godot::web_compact_call_property_set(
      *reg,
      class_id,
      prop_id,
      resolve_godot_handle(*rt, handle_or_inst),
      &arg,
      1);
}

double cb_gd_prop_get_f64(
    void *opaque_ctx,
    int32_t handle_or_inst,
    uint32_t class_id,
    uint32_t prop_id) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return 0.0;
  godot::GodotTSXTypedBindingRegistry *reg = resolve_reg(*rt, handle_or_inst);
  if (reg == nullptr) return 0.0;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(
      *reg,
      class_id,
      prop_id,
      resolve_godot_handle(*rt, handle_or_inst));
  if (res.error != godot::GodotTSXTypedError::OK) return 0.0;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::FLOAT) return res.value.typed.float_value;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::INT) return static_cast<double>(res.value.typed.int_value);
  return 0.0;
}

inline bool resolve_generic_target(
    CoLinearTvmRuntime &rt,
    int32_t h,
    uint32_t expected_decl_cid,
    godot::GodotTSXTypedBindingRegistry *&out_reg,
    uint32_t &out_target_cid,
    uint64_t &out_gh) {
  godot::GodotTSXTypedBindingRegistry *reg = resolve_reg(rt, h);
  if (reg == nullptr) return false;
  const uint64_t gh = resolve_godot_handle(rt, h);
  if (gh == 0) return false;
  godot::GodotTSXTypedObjectHandle *entry = reg->method_plan_handle_store().resolve(gh, 0);
  if (entry == nullptr || entry->native_ptr == nullptr || entry->class_id == 0) return false;
  if (expected_decl_cid != 0 && entry->class_id != expected_decl_cid &&
      !reg->is_typed_object_compatible(entry->native_ptr, entry->class_id, expected_decl_cid)) {
    return false;
  }
  out_reg = reg;
  out_target_cid = entry->class_id;
  out_gh = gh;
  return true;
}

bool cb_gd_generic_prop_get_vec3(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, double *out_xyz) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr || out_xyz == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(*reg, target_cid, pid, gh, f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 5) { out_xyz[0] = f64[0]; out_xyz[1] = f64[1]; out_xyz[2] = f64[2]; return true; }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, pid, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VECTOR3) {
    out_xyz[0] = res.value.typed.vector3.x; out_xyz[1] = res.value.typed.vector3.y; out_xyz[2] = res.value.typed.vector3.z;
    return true;
  }
  return false;
}

bool cb_gd_generic_prop_set_vec3(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, double x, double y, double z) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_vec3(*reg, target_cid, pid, gh, x, y, z);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue tv = godot::GodotTSXTypedValueCodec::encode_vector3(godot::Vector3(x, y, z));
  return godot::web_compact_call_property_set(*reg, target_cid, pid, gh, &tv, 1).error == godot::GodotTSXTypedError::OK;
}

bool cb_gd_generic_prop_get_vec2(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, double *out_xy) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr || out_xy == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(*reg, target_cid, pid, gh, f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 4) { out_xy[0] = f64[0]; out_xy[1] = f64[1]; return true; }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, pid, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::VECTOR2) {
    out_xy[0] = res.value.typed.vector2.x; out_xy[1] = res.value.typed.vector2.y; return true;
  }
  return false;
}

bool cb_gd_generic_prop_set_vec2(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, double x, double y) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_vec2(*reg, target_cid, pid, gh, x, y);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue tv = godot::GodotTSXTypedValueCodec::encode_vector2(godot::Vector2(x, y));
  return godot::web_compact_call_property_set(*reg, target_cid, pid, gh, &tv, 1).error == godot::GodotTSXTypedError::OK;
}

bool cb_gd_generic_prop_get_f64(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, double *out_val) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr || out_val == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(*reg, target_cid, pid, gh, f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 1 || tag == 2 || tag == 3) { *out_val = f64[0]; return true; }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, pid, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::FLOAT) { *out_val = res.value.typed.float_value; return true; }
  if (res.value.kind == godot::GodotTSXTypedReturnKind::INT) { *out_val = static_cast<double>(res.value.typed.int_value); return true; }
  return false;
}

bool cb_gd_generic_prop_set_f64(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, double val, bool is_int) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_number(*reg, target_cid, pid, gh, val, is_int);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue tv = is_int
      ? godot::GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(val))
      : godot::GodotTSXTypedValueCodec::encode_float(val);
  return godot::web_compact_call_property_set(*reg, target_cid, pid, gh, &tv, 1).error == godot::GodotTSXTypedError::OK;
}

bool cb_gd_generic_prop_get_bool(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, int32_t *out_val) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr || out_val == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(*reg, target_cid, pid, gh, f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 1) { *out_val = f64[0] != 0.0 ? 1 : 0; return true; }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, pid, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::BOOL) { *out_val = res.value.typed.bool_value ? 1 : 0; return true; }
  return false;
}

bool cb_gd_generic_prop_set_bool(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, bool val) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_bool(*reg, target_cid, pid, gh, val);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue tv = godot::GodotTSXTypedValueCodec::encode_bool(val);
  return godot::web_compact_call_property_set(*reg, target_cid, pid, gh, &tv, 1).error == godot::GodotTSXTypedError::OK;
}

bool cb_gd_generic_prop_get_color(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, double *out_rgba) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr || out_rgba == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_get_prop(*reg, target_cid, pid, gh, f64, nullptr, 0, nullptr, nullptr, nullptr);
  if (tag == 10) { for (int k = 0; k < 4; ++k) out_rgba[k] = f64[k]; return true; }
  if (tag < 0) return false;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_property_get(*reg, target_cid, pid, gh);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::COLOR) {
    out_rgba[0] = res.value.typed.color.r; out_rgba[1] = res.value.typed.color.g;
    out_rgba[2] = res.value.typed.color.b; out_rgba[3] = res.value.typed.color.a;
    return true;
  }
  return false;
}

bool cb_gd_generic_prop_set_color(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t pid, double r, double g, double b, double a) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  const int32_t rc = godot::web_compact_fast_set_vec4(*reg, target_cid, pid, gh, r, g, b, a, 2);
  if (rc == godot::JSB_TYPED_ABI_OK) return true;
  if (rc != godot::kWebFastRetNeedSlowPath) return false;
  const godot::GodotTSXTypedValue tv = godot::GodotTSXTypedValueCodec::encode_color(godot::Color(r, g, b, a));
  return godot::web_compact_call_property_set(*reg, target_cid, pid, gh, &tv, 1).error == godot::GodotTSXTypedError::OK;
}

bool cb_gd_generic_call_0(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t mid, double *out_f64, int32_t *out_i32) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_0(*reg, target_cid, mid, gh, f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  if (tag >= 0 && tag != godot::kWebFastRetNeedSlowPath && tag != godot::kWebFastRetSlowVariant) {
    if (out_f64) *out_f64 = (tag == 1 || tag == 2 || tag == 3) ? f64[0] : 0.0;
    if (out_i32) *out_i32 = (tag == 1 || tag == 2 || tag == 3) ? static_cast<int32_t>(f64[0]) : 0;
    return true;
  }
  if (tag < 0) return false;
  godot::GodotTSXTypedCallFrame frame;
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_method(*reg, target_cid, mid, gh, frame, godot::GodotTSXTypedMethodCallKind::INSTANCE);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::FLOAT) {
    if (out_f64) *out_f64 = res.value.typed.float_value;
    if (out_i32) *out_i32 = static_cast<int32_t>(res.value.typed.float_value);
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::INT) {
    if (out_f64) *out_f64 = static_cast<double>(res.value.typed.int_value);
    if (out_i32) *out_i32 = static_cast<int32_t>(res.value.typed.int_value);
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::BOOL) {
    if (out_f64) *out_f64 = res.value.typed.bool_value ? 1.0 : 0.0;
    if (out_i32) *out_i32 = res.value.typed.bool_value ? 1 : 0;
  }
  return true;
}

bool cb_gd_generic_call_1_num(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t mid, double arg, bool is_bool, bool is_int, double *out_f64, int32_t *out_i32) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_1_num(*reg, target_cid, mid, gh, arg, is_bool, is_int, f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  if (tag >= 0 && tag != godot::kWebFastRetNeedSlowPath && tag != godot::kWebFastRetSlowVariant) {
    if (out_f64) *out_f64 = (tag == 1 || tag == 2 || tag == 3) ? f64[0] : 0.0;
    if (out_i32) *out_i32 = (tag == 1 || tag == 2 || tag == 3) ? static_cast<int32_t>(f64[0]) : 0;
    return true;
  }
  if (tag < 0) return false;
  godot::GodotTSXTypedCallFrame frame;
  if (is_bool) frame.push(godot::GodotTSXTypedValueCodec::encode_bool(arg != 0.0));
  else if (is_int) frame.push(godot::GodotTSXTypedValueCodec::encode_int(static_cast<int64_t>(arg)));
  else frame.push(godot::GodotTSXTypedValueCodec::encode_float(arg));
  const godot::GodotTSXTypedCallResult res = godot::web_compact_call_method(*reg, target_cid, mid, gh, frame, godot::GodotTSXTypedMethodCallKind::INSTANCE);
  if (res.error != godot::GodotTSXTypedError::OK) return false;
  if (res.value.kind == godot::GodotTSXTypedReturnKind::FLOAT) {
    if (out_f64) *out_f64 = res.value.typed.float_value;
    if (out_i32) *out_i32 = static_cast<int32_t>(res.value.typed.float_value);
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::INT) {
    if (out_f64) *out_f64 = static_cast<double>(res.value.typed.int_value);
    if (out_i32) *out_i32 = static_cast<int32_t>(res.value.typed.int_value);
  } else if (res.value.kind == godot::GodotTSXTypedReturnKind::BOOL) {
    if (out_f64) *out_f64 = res.value.typed.bool_value ? 1.0 : 0.0;
    if (out_i32) *out_i32 = res.value.typed.bool_value ? 1 : 0;
  }
  return true;
}

bool cb_gd_generic_call_1_vec2(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t mid, double x, double y) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  return godot::web_compact_fast_call_1_vec2_void(*reg, target_cid, mid, gh, x, y) == godot::JSB_TYPED_ABI_OK;
}

bool cb_gd_generic_call_1_vec3(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t mid, double x, double y, double z) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_1_vec3(*reg, target_cid, mid, gh, x, y, z, f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  if (tag >= 0 && tag != godot::kWebFastRetNeedSlowPath && tag != godot::kWebFastRetSlowVariant) return true;
  if (tag < 0) return false;
  godot::GodotTSXTypedCallFrame frame;
  frame.push(godot::GodotTSXTypedValueCodec::encode_vector3(godot::Vector3(x, y, z)));
  return godot::web_compact_call_method(*reg, target_cid, mid, gh, frame, godot::GodotTSXTypedMethodCallKind::INSTANCE).error == godot::GodotTSXTypedError::OK;
}

bool cb_gd_generic_call_1_obj(void *opaque_ctx, int32_t h, uint32_t cid, uint32_t mid, int32_t arg_h) {
  auto *rt = static_cast<CoLinearTvmRuntime *>(opaque_ctx);
  if (rt == nullptr) return false;
  godot::GodotTSXTypedBindingRegistry *reg = nullptr;
  uint32_t target_cid = 0;
  uint64_t gh = 0;
  if (!resolve_generic_target(*rt, h, cid, reg, target_cid, gh)) return false;
  const uint64_t agh = resolve_godot_handle(*rt, arg_h);
  godot::GodotTSXTypedObjectHandle *arg_entry = agh != 0 ? reg->method_plan_handle_store().resolve(agh, 0) : nullptr;
  const uint32_t arg_cid = arg_entry != nullptr ? arg_entry->class_id : 0u;
  double f64[4] = {};
  const int32_t tag = godot::web_compact_fast_call_1_obj(*reg, target_cid, mid, gh, arg_cid, agh, f64, nullptr, 0, nullptr, nullptr, nullptr, nullptr);
  if (tag >= 0 && tag != godot::kWebFastRetNeedSlowPath && tag != godot::kWebFastRetSlowVariant) return true;
  if (tag < 0) return false;
  godot::GodotTSXTypedCallFrame frame;
  frame.push(godot::GodotTSXTypedValueCodec::encode_object(arg_cid, agh));
  return godot::web_compact_call_method(*reg, target_cid, mid, gh, frame, godot::GodotTSXTypedMethodCallKind::INSTANCE).error == godot::GodotTSXTypedError::OK;
}

void setup_bridge(CoLinearTvmRuntime &rt, int32_t self_inst_id, TvHostBridge &bridge) {
  bridge.opaque_ctx = &rt;
  bridge.self_node_handle = self_inst_id;
  if (self_inst_id >= 0 && static_cast<size_t>(self_inst_id) < rt.fields_ptrs.size()) {
    bridge.fast_this_fields = rt.fields_ptrs[static_cast<size_t>(self_inst_id)];
    bridge.fast_this_count = rt.fields_counts[static_cast<size_t>(self_inst_id)];
  }
  bridge.fast_obj_fields_table = rt.fields_ptrs.empty() ? nullptr : rt.fields_ptrs.data();
  bridge.fast_obj_counts_table = rt.fields_counts.empty() ? nullptr : rt.fields_counts.data();
  bridge.fast_obj_table_cap = static_cast<uint32_t>(rt.fields_ptrs.size());
  bridge.gd_pos3d_table = rt.pos3d_staging.data();
  bridge.gd_pos3d_cap = static_cast<uint32_t>(rt.pos3d_staging.size() / 3u);
  bridge.gd_ptrcall_void_0 = &cb_gd_ptrcall_void_0;
  bridge.gd_ptrcall_f64_1 = &cb_gd_ptrcall_f64_1;
  bridge.gd_ptrcall_vec3 = &cb_gd_ptrcall_vec3;
  bridge.gd_prop_set_f64 = &cb_gd_prop_set_f64;
  bridge.gd_prop_get_f64 = &cb_gd_prop_get_f64;
  bridge.gd_generic_prop_get_vec3 = &cb_gd_generic_prop_get_vec3;
  bridge.gd_generic_prop_set_vec3 = &cb_gd_generic_prop_set_vec3;
  bridge.gd_generic_prop_get_vec2 = &cb_gd_generic_prop_get_vec2;
  bridge.gd_generic_prop_set_vec2 = &cb_gd_generic_prop_set_vec2;
  bridge.gd_generic_prop_get_f64 = &cb_gd_generic_prop_get_f64;
  bridge.gd_generic_prop_set_f64 = &cb_gd_generic_prop_set_f64;
  bridge.gd_generic_prop_get_bool = &cb_gd_generic_prop_get_bool;
  bridge.gd_generic_prop_set_bool = &cb_gd_generic_prop_set_bool;
  bridge.gd_generic_prop_get_color = &cb_gd_generic_prop_get_color;
  bridge.gd_generic_prop_set_color = &cb_gd_generic_prop_set_color;
  bridge.gd_generic_call_0 = &cb_gd_generic_call_0;
  bridge.gd_generic_call_1_num = &cb_gd_generic_call_1_num;
  bridge.gd_generic_call_1_vec3 = &cb_gd_generic_call_1_vec3;
  bridge.gd_generic_call_1_vec2 = &cb_gd_generic_call_1_vec2;
  bridge.gd_generic_call_1_obj = &cb_gd_generic_call_1_obj;
}

} // namespace

extern "C" {

int32_t godottsx_hotupdate_tvm_reset() {
  co_tvm().clear();
  return 0;
}

int32_t godottsx_hotupdate_tvm_load_raw(const uint8_t *tvm_bytes, uint32_t tvm_len) {
  if (tvm_bytes == nullptr || tvm_len < 16u) return -1;
  CoLinearTvmRuntime &rt = co_tvm();
  TvModuleProgram parsed;
  if (!parsed.deserialize(tvm_bytes, tvm_len)) {
    return -2;
  }
  rt.program = std::move(parsed);
  return static_cast<int32_t>(rt.program.functions.size());
}

uintptr_t godottsx_hotupdate_tvm_bind_instance(
    int32_t inst_id,
    uint32_t runtime_id,
    uint32_t handle_lo,
    uint32_t handle_hi,
    uint32_t field_count) {
  if (inst_id < 0 || inst_id > (1024 * 1024) || field_count > 4096u) return 0;
  CoLinearTvmRuntime &rt = co_tvm();
  if (runtime_id != 0) rt.active_runtime_id = runtime_id;
  const size_t idx = static_cast<size_t>(inst_id);
  if (idx >= rt.slots.size()) {
    rt.slots.resize(idx + 1u);
    rt.fields_ptrs.resize(idx + 1u, nullptr);
    rt.fields_counts.resize(idx + 1u, 0u);
  }
  CoLinearInstanceSlot &slot = rt.slots[idx];
  slot.active = true;
  slot.runtime_id = runtime_id;
  slot.godot_handle = (static_cast<uint64_t>(handle_hi) << 32) | static_cast<uint64_t>(handle_lo);
  const uint32_t nfields = field_count > 0u ? field_count : static_cast<uint32_t>(rt.program.atom_names.size());
  slot.fast_fields.assign(nfields > 0u ? nfields : 1u, 0.0);
  rt.fields_ptrs[idx] = slot.fast_fields.data();
  rt.fields_counts[idx] = static_cast<uint32_t>(slot.fast_fields.size());
  return reinterpret_cast<uintptr_t>(slot.fast_fields.data());
}

uintptr_t godottsx_hotupdate_tvm_fields_ptr(int32_t inst_id) {
  CoLinearTvmRuntime &rt = co_tvm();
  if (inst_id < 0 || static_cast<size_t>(inst_id) >= rt.fields_ptrs.size()) return 0;
  return reinterpret_cast<uintptr_t>(rt.fields_ptrs[static_cast<size_t>(inst_id)]);
}

double godottsx_hotupdate_tvm_call_f64(
    uint32_t func_id,
    int32_t self_inst_id,
    double a0,
    double a1,
    double a2,
    double a3,
    uint32_t argc) {
  CoLinearTvmRuntime &rt = co_tvm();
  JB_P3_DIAG_INC(colinear_tvm_call_f64);
  JB_P3_DIAG_SCOPE(LAYER_COLINEAR_TVM);
  const double af[4] = {a0, a1, a2, a3};
  const int32_t ai[4] = {
      static_cast<int32_t>(a0),
      static_cast<int32_t>(a1),
      static_cast<int32_t>(a2),
      static_cast<int32_t>(a3),
  };
  TvHostBridge bridge;
  setup_bridge(rt, self_inst_id, bridge);
  TvCallResult res;
  if (!rt.program.execute(func_id, af, ai, nullptr, argc > 4u ? 4u : argc, &bridge, res, 0)) {
    return NAN;
  }
  return res.f64_val;
}

int32_t godottsx_hotupdate_tvm_call_buf(
    uint32_t func_id,
    int32_t self_inst_id,
    uint8_t *buf_ptr,
    uint32_t buf_byte_len,
    int32_t i_arg,
    double f_arg0,
    double f_arg1,
    double *out_f64) {
  CoLinearTvmRuntime &rt = co_tvm();
  JB_P3_DIAG_INC(colinear_tvm_call_buf);
  JB_P3_DIAG_SCOPE(LAYER_COLINEAR_TVM);
  if (buf_ptr == nullptr && buf_byte_len > 0u) return -1;
  TvBufferView bufs[4]{};
  bufs[0] = {buf_ptr, buf_byte_len};
  const double af[4] = {0.0, static_cast<double>(i_arg), f_arg0, f_arg1};
  const int32_t ai[4] = {0, i_arg, static_cast<int32_t>(f_arg0), static_cast<int32_t>(f_arg1)};
  TvHostBridge bridge;
  setup_bridge(rt, self_inst_id, bridge);
  TvCallResult res;
  if (!rt.program.execute(func_id, af, ai, bufs, 4u, &bridge, res, 0)) {
    return -2;
  }
  if (out_f64 != nullptr) {
    *out_f64 = res.f64_val;
  }
  return 0;
}

int32_t godottsx_hotupdate_tvm_tick_batch(
    const int32_t *inst_ids_ptr,
    uint32_t count,
    uint32_t func_id,
    double delta) {
  CoLinearTvmRuntime &rt = co_tvm();
  JB_P3_DIAG_INC(colinear_tvm_tick_batch);
  JB_P3_DIAG_SCOPE(LAYER_COLINEAR_TVM);
  if (inst_ids_ptr == nullptr && count > 0u) return -1;
  TvHostBridge bridge;
  setup_bridge(rt, -1, bridge);
  const double af[1] = {delta};
  const int32_t ai[1] = {static_cast<int32_t>(delta)};
  TvCallResult res;
  for (uint32_t i = 0; i < count; ++i) {
    const int32_t iid = inst_ids_ptr[i];
    if (iid >= 0 && static_cast<size_t>(iid) < rt.fields_ptrs.size()) {
      bridge.fast_this_fields = rt.fields_ptrs[static_cast<size_t>(iid)];
      bridge.fast_this_count = rt.fields_counts[static_cast<size_t>(iid)];
    } else {
      bridge.fast_this_fields = nullptr;
      bridge.fast_this_count = 0;
    }
    if (!rt.program.execute(func_id, af, ai, nullptr, 1u, &bridge, res, 0)) {
      return -2;
    }
  }
  return 0;
}

int32_t godottsx_hotupdate_tvm_last_trap(uint32_t *out_u32_4) {
  CoLinearTvmRuntime &rt = co_tvm();
  const auto &t = rt.program.last_trap;
  if (out_u32_4 != nullptr) {
    out_u32_4[0] = t.trapped ? 1u : 0u;
    out_u32_4[1] = t.func_id;
    out_u32_4[2] = t.pc;
    out_u32_4[3] = static_cast<uint32_t>(t.trap_code);
  }
  return t.trapped ? 1 : 0;
}

}
