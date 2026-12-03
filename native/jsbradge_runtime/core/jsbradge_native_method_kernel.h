#pragma once

#include "jsbradge_native_value.h"
#include "jsbradge_typed_handles.h"
#include "jsbradge_typed_binding_registry.h"

#include <span>

namespace godot {

struct JsBradgeValidatedObjectCall;
class JsBradgeTypedCallFrame;

// 同一次调用的借用视图，不拥有对象或参数，不延长 arena/native 寿命。
// 普通 native-slot 不再为此构造旧 carrier 内嵌的 16 个校验槽。
struct JsBradgeNativeValidatedCall {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  JsBradgeValidatedObject receiver;
  std::span<const JsBradgeValidatedObject> arguments;
  JsBradgeTypedMethodCallKind method_call_kind = JsBradgeTypedMethodCallKind::INSTANCE;

  JsBradgeNativeValidatedCall() = default;
  JsBradgeNativeValidatedCall(const JsBradgeValidatedObjectCall &source)
      : registry(source.registry), receiver(source.receiver),
        arguments(source.arguments), method_call_kind(source.method_call_kind) {}
};

#if JSBRADGE_NATIVE_CALL_SPEED
// Callback-local Object argument authority. A fixed native receiver is already
// canonical and goes to the prepared Host boundary as an Engine pointer; it is
// deliberately absent here, along with generic method-call routing state.
struct JsBradgeNativeArgumentObjects {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  std::span<const JsBradgeValidatedObject> arguments;
};
#endif
// raw Ref 槽的所有权来自声明返回类型；销毁时不能按动态 Object 类型猜测。
struct JsBradgeNativeCallResult {
  JsBradgeTypedError error = JsBradgeTypedError::OK;
  JsBradgeNativeValue value;
  void *object_value = nullptr;
  bool owns_ptrcall_ref = false;

  JsBradgeNativeCallResult() = default;
  ~JsBradgeNativeCallResult();
  JsBradgeNativeCallResult(const JsBradgeNativeCallResult &) = delete;
  JsBradgeNativeCallResult &operator=(const JsBradgeNativeCallResult &) = delete;
  bool initialize(const JsBradgeNativeSignaturePlan &signature);
  void *return_pointer();
  void *engine_object() const;
};

bool jsbradge_invoke_native_method_plan(
    const JsBradgeBoundNativeMethodPlan &plan,
    const JsBradgeNativeValidatedCall &validated,
    std::span<JsBradgeNativeValue> arguments,
    int supplied_argument_count,
    JsBradgeNativeCallResult &result,
    bool numeric_frame_entry = false);

// Numeric/compact validation; fixed V8 callbacks use cold admission plus dynamic
// token/class/argc checks. All routes retain the single prepared Host boundary.
bool jsbradge_validate_native_method_call(
    const JsBradgeBoundNativeMethodPlan &plan, const JsBradgeNativeValidatedCall &validated,
    int supplied_argument_count, size_t argument_capacity, bool has_argument_storage,
    JsBradgeTypedError &error);
bool jsbradge_invoke_prepared_native_method(
    const JsBradgeBoundNativeMethodPlan &plan, const JsBradgeNativeValidatedCall &validated,
    const void **native_arguments, void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, JsBradgeTypedError &error);

#if JSBRADGE_NATIVE_CALL_SPEED
// Internal prepared entry: the fixed V8 caller retains canonical/lease/post
// checks. Generic/numeric callers keep their original full validated view.
bool jsbradge_invoke_prepared_native_method(
    const JsBradgeBoundNativeMethodPlan &plan, JsBradgeTypedBindingRegistry *registry,
    JsBradgeEngineObjectV1 engine_object, const void **native_arguments,
    void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, JsBradgeTypedError &error);
bool jsbradge_invoke_prepared_native_method_unfused(
    const JsBradgeBoundNativeMethodPlan &plan, JsBradgeTypedBindingRegistry *registry,
    JsBradgeEngineObjectV1 engine_object, const void **native_arguments,
    void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, JsBradgeTypedError &error);
#endif
// 数字 ID 兼容入口共享同一 bound spec/native invoker，不注册逐 API thunk。
JsBradgeTypedCallResult jsbradge_invoke_native_method_frame(
    const JsBradgeBoundNativeMethodPlan &plan,
    const JsBradgeValidatedObjectCall &validated,
    JsBradgeTypedCallFrame &frame);

#if JSBRADGE_ENABLE_TEST_PROBES
Dictionary jsbradge_native_method_kernel_self_test();
#endif

} // namespace godot
