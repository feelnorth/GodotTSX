#pragma once

#include "godottsx_native_value.h"
#include "godottsx_typed_handles.h"
#include "godottsx_typed_binding_registry.h"

#include <span>

namespace godot {

struct GodotTSXValidatedObjectCall;
class GodotTSXTypedCallFrame;

// 同一次调用的借用视图，不拥有对象或参数，不延长 arena/native 寿命。
// 普通 native-slot 不再为此构造旧 carrier 内嵌的 16 个校验槽。
struct GodotTSXNativeValidatedCall {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXValidatedObject receiver;
  std::span<const GodotTSXValidatedObject> arguments;
  GodotTSXTypedMethodCallKind method_call_kind = GodotTSXTypedMethodCallKind::INSTANCE;

  GodotTSXNativeValidatedCall() = default;
  GodotTSXNativeValidatedCall(const GodotTSXValidatedObjectCall &source)
      : registry(source.registry), receiver(source.receiver),
        arguments(source.arguments), method_call_kind(source.method_call_kind) {}
};

#if GODOTTSX_NATIVE_CALL_SPEED
// Callback-local Object argument authority. A fixed native receiver is already
// canonical and goes to the prepared Host boundary as an Engine pointer; it is
// deliberately absent here, along with generic method-call routing state.
struct GodotTSXNativeArgumentObjects {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  std::span<const GodotTSXValidatedObject> arguments;
};
#endif
// raw Ref 槽的所有权来自声明返回类型；销毁时不能按动态 Object 类型猜测。
struct GodotTSXNativeCallResult {
  GodotTSXTypedError error = GodotTSXTypedError::OK;
  GodotTSXNativeValue value;
  void *object_value = nullptr;
  bool owns_ptrcall_ref = false;

  GodotTSXNativeCallResult() = default;
  ~GodotTSXNativeCallResult();
  GodotTSXNativeCallResult(const GodotTSXNativeCallResult &) = delete;
  GodotTSXNativeCallResult &operator=(const GodotTSXNativeCallResult &) = delete;
  bool initialize(const GodotTSXNativeSignaturePlan &signature);
  void *return_pointer();
  void *engine_object() const;
};

bool godottsx_invoke_native_method_plan(
    const GodotTSXBoundNativeMethodPlan &plan,
    const GodotTSXNativeValidatedCall &validated,
    std::span<GodotTSXNativeValue> arguments,
    int supplied_argument_count,
    GodotTSXNativeCallResult &result,
    bool numeric_frame_entry = false);

// Numeric/compact validation; fixed V8 callbacks use cold admission plus dynamic
// token/class/argc checks. All routes retain the single prepared Host boundary.
bool godottsx_validate_native_method_call(
    const GodotTSXBoundNativeMethodPlan &plan, const GodotTSXNativeValidatedCall &validated,
    int supplied_argument_count, size_t argument_capacity, bool has_argument_storage,
    GodotTSXTypedError &error);
bool godottsx_invoke_prepared_native_method(
    const GodotTSXBoundNativeMethodPlan &plan, const GodotTSXNativeValidatedCall &validated,
    const void **native_arguments, void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, GodotTSXTypedError &error);

#if GODOTTSX_NATIVE_CALL_SPEED
// Internal prepared entry: the fixed V8 caller retains canonical/lease/post
// checks. Generic/numeric callers keep their original full validated view.
bool godottsx_invoke_prepared_native_method(
    const GodotTSXBoundNativeMethodPlan &plan, GodotTSXTypedBindingRegistry *registry,
    GodotTSXEngineObjectV1 engine_object, const void **native_arguments,
    void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, GodotTSXTypedError &error);
bool godottsx_invoke_prepared_native_method_unfused(
    const GodotTSXBoundNativeMethodPlan &plan, GodotTSXTypedBindingRegistry *registry,
    GodotTSXEngineObjectV1 engine_object, const void **native_arguments,
    void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, GodotTSXTypedError &error);
#endif
// 数字 ID 兼容入口共享同一 bound spec/native invoker，不注册逐 API thunk。
GodotTSXTypedCallResult godottsx_invoke_native_method_frame(
    const GodotTSXBoundNativeMethodPlan &plan,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame);

#if GODOTTSX_ENABLE_TEST_PROBES
Dictionary godottsx_native_method_kernel_self_test();
#endif

} // namespace godot
