#pragma once

#include "jsbradge_engine_typed_host_abi.h"

#include <cstdint>
#include <span>

#ifndef JSBRADGE_NATIVE_CALL_SPEED
#define JSBRADGE_NATIVE_CALL_SPEED 0
#endif

namespace godot {

struct JsBradgeNativeValue;
struct JsBradgeNativeSignaturePlan;
struct JsBradgeNativeMethodSpec;
struct JsBradgeNativeValidatedCall;
struct JsBradgeNativeCallResult;

// Code and immutable metadata only; no Object lifetime or identity state.
struct JsBradgeNativeSignatureExecutor {
  bool (*matches)(const JsBradgeNativeSignaturePlan &signature);
  bool (*prepare)(
      const JsBradgeNativeMethodSpec &spec,
      const JsBradgeNativeValidatedCall &validated,
      std::span<JsBradgeNativeValue> arguments,
      int supplied_argument_count,
      JsBradgeNativeCallResult &result,
      const void **native_arguments,
      void *&native_return);
};

enum class JsBradgeNativeReturnOwnership : uint8_t {
  VALUE,
  BORROWED_OBJECT,
  PTRCALL_REF_TRANSFER,
};

// 此描述符只描述 native ABI/codec；方法名字仅用于注册期 Host 校验。
struct JsBradgeNativeTypeSpec {
  uint32_t kind = JSBRADGE_ENGINE_TYPED_VALUE_VOID;
  uint32_t class_id = 0;
};

struct JsBradgeNativeSignaturePlan {
  uint32_t signature_id = 0;
  uint32_t argument_count = 0;
  const JsBradgeNativeTypeSpec *arguments = nullptr;
  JsBradgeNativeTypeSpec return_type;
  JsBradgeNativeReturnOwnership return_ownership =
      JsBradgeNativeReturnOwnership::VALUE;
#if JSBRADGE_NATIVE_CALL_SPEED
  const JsBradgeNativeSignatureExecutor *executor = nullptr;
#endif
};

using JsBradgeNativeDefaultInitializer = void (*)(JsBradgeNativeValue &value);

struct JsBradgeNativeDefaultSpec {
  uint32_t argument_index = 0;
  JsBradgeNativeDefaultInitializer initialize = nullptr;
#if JSBRADGE_NATIVE_CALL_SPEED
  // Placement construction into the declared actual native type, only when absent.
  void (*initialize_storage)(void *) = nullptr;
#endif
};

struct JsBradgeNativeMethodSpec {
  uint32_t declaring_class_id = 0;
  uint32_t method_id = 0;
  uint32_t method_hash = 0;
  uint32_t required_argument_count = 0;
  const char *class_name = nullptr;
  const char *method_name = nullptr;
  bool is_const = false;
  const JsBradgeNativeSignaturePlan *signature = nullptr;
  const JsBradgeEngineTypedMethodDescriptorV1 *engine_descriptor = nullptr;
  uint32_t default_count = 0;
  const JsBradgeNativeDefaultSpec *defaults = nullptr;
};

struct JsBradgeBoundNativeMethodPlan {
  const JsBradgeNativeMethodSpec *spec = nullptr;
  JsBradgeEngineMethodHandleV1 engine_method = nullptr;
  bool resolution_attempted = false;
};

} // namespace godot
