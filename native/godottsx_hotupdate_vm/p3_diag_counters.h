#pragma once

#include <cstdint>

#if defined(GODOTTSX_P3_DIAG_COUNTERS) && GODOTTSX_P3_DIAG_COUNTERS

#include <cstdio>
#include <cstring>
#include <string>

#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>
#endif

namespace godottsx::p3diag {

enum DiagLayer : uint8_t {
  LAYER_NONE = 0,
  LAYER_MODULE_EXPORT = 1,
  LAYER_INSTANCE_TICK_TVM = 2,
  LAYER_INSTANCE_TICK_QJS = 3,
  LAYER_TRAMPOLINE = 4,
  LAYER_TVM_EXEC = 5,
  LAYER_COLINEAR_TVM = 6,
  LAYER_COUNT = 7,
};

constexpr uint32_t kMaxTrackedFuncIds = 256u;
constexpr uint32_t kMaxLayerDepth = 64u;

struct P3DiagState {
  // 0 = off, 1 = counters only, 2 = counters + exclusive/inclusive boundary timing
  uint32_t mode = 0;

  // Entry & dispatch counters
  uint64_t module_export_calls = 0;
  uint64_t instance_call_json_calls = 0;
  uint64_t instance_tick_calls = 0;
  uint64_t instance_tick_requested_ticks = 0;
  uint64_t instance_tick_tvm_direct_ticks = 0;
  uint64_t instance_tick_qjs_ticks = 0;
  uint64_t instance_tick_guard_fallbacks = 0;
  uint64_t instance_tick_traps = 0;
  uint64_t instance_tick_qjs_exceptions = 0;
  uint64_t direct_lifecycle_ticks = 0;
  uint64_t direct_lifecycle_physics_ticks = 0;

  // QuickJS -> TVM trampoline counters
  uint64_t trampoline_calls = 0;
  uint64_t trampoline_guard_fallbacks = 0;
  uint64_t trampoline_traps = 0;
  uint64_t trampoline_qjs_exceptions = 0;

  // TvModuleProgram::execute counters
  uint64_t tvm_exec_top_calls = 0;
  uint64_t tvm_exec_nested_calls = 0;
  uint64_t tvm_exec_traps = 0;

  // TVM -> Godot generic host call counters
  uint64_t tvm_gd_prop_get_vec3 = 0;
  uint64_t tvm_gd_prop_set_vec3 = 0;
  uint64_t tvm_gd_prop_get_vec2 = 0;
  uint64_t tvm_gd_prop_set_vec2 = 0;
  uint64_t tvm_gd_prop_get_f64 = 0;
  uint64_t tvm_gd_prop_set_f64 = 0;
  uint64_t tvm_gd_prop_get_bool = 0;
  uint64_t tvm_gd_prop_set_bool = 0;
  uint64_t tvm_gd_prop_get_color = 0;
  uint64_t tvm_gd_prop_set_color = 0;
  uint64_t tvm_gd_call_0 = 0;
  uint64_t tvm_gd_call_1_num = 0;
  uint64_t tvm_gd_call_1_vec3 = 0;
  uint64_t tvm_gd_call_1_vec2 = 0;
  uint64_t tvm_gd_call_1_obj = 0;
  uint64_t tvm_gd_call_failures = 0;

  // QuickJS -> Godot engine call counters
  uint64_t qjs_fast_prop_get = 0;
  uint64_t qjs_fast_prop_set = 0;
  uint64_t qjs_fast_emit_signal = 0;
  uint64_t qjs_fast_emit_signal_fallback = 0;
  uint64_t qjs_typed_method_call = 0;
  uint64_t qjs_typed_prop_get = 0;
  uint64_t qjs_typed_prop_set = 0;
  uint64_t qjs_typed_construct = 0;
  uint64_t qjs_signal_dispatch = 0;

  // Standalone CoLinear Web TVM bridge counters (web_hotupdate_tvm_bridge.cpp)
  uint64_t colinear_tvm_call_f64 = 0;
  uint64_t colinear_tvm_call_buf = 0;
  uint64_t colinear_tvm_tick_batch = 0;

  // Per-funcId execution counts (top-level + nested)
  uint64_t func_exec_counts[kMaxTrackedFuncIds]{};
  uint64_t func_trampoline_counts[kMaxTrackedFuncIds]{};

  // Exclusive & inclusive time per layer (ms, non-double-counted via active layer stack)
  double layer_exclusive_ms[LAYER_COUNT]{};
  double layer_inclusive_ms[LAYER_COUNT]{};
  uint8_t stack_layer[kMaxLayerDepth]{};
  double stack_start_ms[kMaxLayerDepth]{};
  double stack_resume_ms[kMaxLayerDepth]{};
  uint32_t stack_depth = 0;
};

extern P3DiagState g_p3_diag_state;

inline P3DiagState &state() noexcept {
  return g_p3_diag_state;
}

inline double now_ms() noexcept {
#if defined(__EMSCRIPTEN__)
  return emscripten_get_now();
#else
  return 0.0;
#endif
}

inline void reset() noexcept {
  const uint32_t prev_mode = state().mode;
  std::memset(&state(), 0, sizeof(P3DiagState));
  state().mode = prev_mode;
}

inline void set_mode(uint32_t m) noexcept {
  if (m == 2u) {
    state().mode = 2u;
  } else if (m == 1u) {
    state().mode = 1u;
  } else {
    state().mode = 0u;
  }
}

struct ScopedLayerTimer {
  bool active = false;
  uint8_t layer = LAYER_NONE;
  uint32_t saved_depth = 0;

  explicit ScopedLayerTimer(DiagLayer l) noexcept {
    P3DiagState &st = state();
    if (__builtin_expect(st.mode < 2u, 1)) return;
    if (st.stack_depth >= kMaxLayerDepth) return;
    const double t = now_ms();
    if (st.stack_depth > 0u) {
      const uint32_t parent_idx = st.stack_depth - 1u;
      const uint8_t parent_layer = st.stack_layer[parent_idx];
      if (parent_layer < LAYER_COUNT) {
        st.layer_exclusive_ms[parent_layer] += (t - st.stack_resume_ms[parent_idx]);
      }
    }
    saved_depth = st.stack_depth;
    st.stack_layer[saved_depth] = static_cast<uint8_t>(l);
    st.stack_start_ms[saved_depth] = t;
    st.stack_resume_ms[saved_depth] = t;
    st.stack_depth = saved_depth + 1u;
    layer = static_cast<uint8_t>(l);
    active = true;
  }

  ~ScopedLayerTimer() noexcept {
    if (!active) return;
    P3DiagState &st = state();
    const double t = now_ms();
    if (st.stack_depth > saved_depth) {
      if (layer < LAYER_COUNT) {
        st.layer_exclusive_ms[layer] += (t - st.stack_resume_ms[saved_depth]);
        st.layer_inclusive_ms[layer] += (t - st.stack_start_ms[saved_depth]);
      }
      st.stack_depth = saved_depth;
      if (st.stack_depth > 0u) {
        st.stack_resume_ms[st.stack_depth - 1u] = t;
      }
    }
  }
};

inline std::string to_json() {
  const P3DiagState &s = state();
  std::string out = "{";
  auto add_u64 = [&](const char *k, uint64_t v, bool comma = true) {
    if (comma) out += ",";
    out += "\"";
    out += k;
    out += "\":";
    out += std::to_string(v);
  };
  auto add_f64 = [&](const char *k, double v, bool comma = true) {
    if (comma) out += ",";
    out += "\"";
    out += k;
    out += "\":";
    char buf[48];
    std::snprintf(buf, sizeof(buf), "%.6f", v);
    out += buf;
  };
  add_u64("mode", s.mode, false);
  add_u64("moduleExportCalls", s.module_export_calls);
  add_u64("instanceCallJsonCalls", s.instance_call_json_calls);
  add_u64("instanceTickCalls", s.instance_tick_calls);
  add_u64("instanceTickRequestedTicks", s.instance_tick_requested_ticks);
  add_u64("instanceTickTvmDirectTicks", s.instance_tick_tvm_direct_ticks);
  add_u64("instanceTickQjsTicks", s.instance_tick_qjs_ticks);
  add_u64("instanceTickGuardFallbacks", s.instance_tick_guard_fallbacks);
  add_u64("instanceTickTraps", s.instance_tick_traps);
  add_u64("instanceTickQjsExceptions", s.instance_tick_qjs_exceptions);
  add_u64("directLifecycleTicks", s.direct_lifecycle_ticks);
  add_u64("directLifecyclePhysicsTicks", s.direct_lifecycle_physics_ticks);
  add_u64("trampolineCalls", s.trampoline_calls);
  add_u64("trampolineGuardFallbacks", s.trampoline_guard_fallbacks);
  add_u64("trampolineTraps", s.trampoline_traps);
  add_u64("trampolineQjsExceptions", s.trampoline_qjs_exceptions);
  add_u64("tvmExecTopCalls", s.tvm_exec_top_calls);
  add_u64("tvmExecNestedCalls", s.tvm_exec_nested_calls);
  add_u64("tvmExecTraps", s.tvm_exec_traps);
  add_u64("tvmGdPropGetVec3", s.tvm_gd_prop_get_vec3);
  add_u64("tvmGdPropSetVec3", s.tvm_gd_prop_set_vec3);
  add_u64("tvmGdPropGetVec2", s.tvm_gd_prop_get_vec2);
  add_u64("tvmGdPropSetVec2", s.tvm_gd_prop_set_vec2);
  add_u64("tvmGdPropGetF64", s.tvm_gd_prop_get_f64);
  add_u64("tvmGdPropSetF64", s.tvm_gd_prop_set_f64);
  add_u64("tvmGdPropGetBool", s.tvm_gd_prop_get_bool);
  add_u64("tvmGdPropSetBool", s.tvm_gd_prop_set_bool);
  add_u64("tvmGdPropGetColor", s.tvm_gd_prop_get_color);
  add_u64("tvmGdPropSetColor", s.tvm_gd_prop_set_color);
  add_u64("tvmGdCall0", s.tvm_gd_call_0);
  add_u64("tvmGdCall1Num", s.tvm_gd_call_1_num);
  add_u64("tvmGdCall1Vec3", s.tvm_gd_call_1_vec3);
  add_u64("tvmGdCall1Vec2", s.tvm_gd_call_1_vec2);
  add_u64("tvmGdCall1Obj", s.tvm_gd_call_1_obj);
  add_u64("tvmGdCallFailures", s.tvm_gd_call_failures);
  add_u64("qjsFastPropGet", s.qjs_fast_prop_get);
  add_u64("qjsFastPropSet", s.qjs_fast_prop_set);
  add_u64("qjsFastEmitSignal", s.qjs_fast_emit_signal);
  add_u64("qjsFastEmitSignalFallback", s.qjs_fast_emit_signal_fallback);
  add_u64("qjsTypedMethodCall", s.qjs_typed_method_call);
  add_u64("qjsTypedPropGet", s.qjs_typed_prop_get);
  add_u64("qjsTypedPropSet", s.qjs_typed_prop_set);
  add_u64("qjsTypedConstruct", s.qjs_typed_construct);
  add_u64("qjsSignalDispatch", s.qjs_signal_dispatch);
  add_u64("colinearTvmCallF64", s.colinear_tvm_call_f64);
  add_u64("colinearTvmCallBuf", s.colinear_tvm_call_buf);
  add_u64("colinearTvmTickBatch", s.colinear_tvm_tick_batch);

  out += ",\"funcExecCounts\":{";
  bool first = true;
  for (uint32_t i = 0; i < kMaxTrackedFuncIds; ++i) {
    if (s.func_exec_counts[i] == 0) continue;
    if (!first) out += ",";
    first = false;
    out += "\"" + std::to_string(i) + "\":" + std::to_string(s.func_exec_counts[i]);
  }
  out += "},\"funcTrampolineCounts\":{";
  first = true;
  for (uint32_t i = 0; i < kMaxTrackedFuncIds; ++i) {
    if (s.func_trampoline_counts[i] == 0) continue;
    if (!first) out += ",";
    first = false;
    out += "\"" + std::to_string(i) + "\":" + std::to_string(s.func_trampoline_counts[i]);
  }
  out += "},\"layerExclusiveMs\":{";
  add_f64("moduleExport", s.layer_exclusive_ms[LAYER_MODULE_EXPORT], false);
  add_f64("instanceTickTvm", s.layer_exclusive_ms[LAYER_INSTANCE_TICK_TVM]);
  add_f64("instanceTickQjs", s.layer_exclusive_ms[LAYER_INSTANCE_TICK_QJS]);
  add_f64("trampoline", s.layer_exclusive_ms[LAYER_TRAMPOLINE]);
  add_f64("tvmExec", s.layer_exclusive_ms[LAYER_TVM_EXEC]);
  add_f64("colinearTvm", s.layer_exclusive_ms[LAYER_COLINEAR_TVM]);
  out += "},\"layerInclusiveMs\":{";
  add_f64("moduleExport", s.layer_inclusive_ms[LAYER_MODULE_EXPORT], false);
  add_f64("instanceTickTvm", s.layer_inclusive_ms[LAYER_INSTANCE_TICK_TVM]);
  add_f64("instanceTickQjs", s.layer_inclusive_ms[LAYER_INSTANCE_TICK_QJS]);
  add_f64("trampoline", s.layer_inclusive_ms[LAYER_TRAMPOLINE]);
  add_f64("tvmExec", s.layer_inclusive_ms[LAYER_TVM_EXEC]);
  add_f64("colinearTvm", s.layer_inclusive_ms[LAYER_COLINEAR_TVM]);
  out += "}}";
  return out;
}

} // namespace godottsx::p3diag

#define JB_P3_DIAG_INC(field) \
  do { \
    if (__builtin_expect(::godottsx::p3diag::state().mode != 0u, 0)) { \
      ::godottsx::p3diag::state().field += 1u; \
    } \
  } while (0)

#define JB_P3_DIAG_ADD(field, delta) \
  do { \
    if (__builtin_expect(::godottsx::p3diag::state().mode != 0u, 0)) { \
      ::godottsx::p3diag::state().field += static_cast<uint64_t>(delta); \
    } \
  } while (0)

#define JB_P3_DIAG_INC_FUNC(arr, fid) \
  do { \
    if (__builtin_expect(::godottsx::p3diag::state().mode != 0u, 0)) { \
      const uint32_t _fid = static_cast<uint32_t>(fid); \
      if (_fid < ::godottsx::p3diag::kMaxTrackedFuncIds) { \
        ::godottsx::p3diag::state().arr[_fid] += 1u; \
      } \
    } \
  } while (0)

#define JB_P3_DIAG_CAT_IMPL(a, b) a##b
#define JB_P3_DIAG_CAT(a, b) JB_P3_DIAG_CAT_IMPL(a, b)
#define JB_P3_DIAG_SCOPE(layer) \
  ::godottsx::p3diag::ScopedLayerTimer JB_P3_DIAG_CAT(_p3_diag_scope_, __LINE__)(::godottsx::p3diag::layer)

#else

#define JB_P3_DIAG_INC(field) ((void)0)
#define JB_P3_DIAG_ADD(field, delta) ((void)0)
#define JB_P3_DIAG_INC_FUNC(arr, fid) ((void)0)
#define JB_P3_DIAG_SCOPE(layer) ((void)0)

#endif
