#pragma once

#include "godottsx_engine_typed_host_abi.h"

#include <cstdint>
#include <span>

#ifndef GODOTTSX_NATIVE_CALL_SPEED
#define GODOTTSX_NATIVE_CALL_SPEED 0
#endif

namespace godot {

struct GodotTSXNativeValue;
struct GodotTSXNativeSignaturePlan;
struct GodotTSXNativeMethodSpec;
struct GodotTSXNativeValidatedCall;
struct GodotTSXNativeCallResult;

// Code and immutable metadata only; no Object lifetime or identity state.
struct GodotTSXNativeSignatureExecutor {
  bool (*matches)(const GodotTSXNativeSignaturePlan &signature);
  bool (*prepare)(
      const GodotTSXNativeMethodSpec &spec,
      const GodotTSXNativeValidatedCall &validated,
      std::span<GodotTSXNativeValue> arguments,
      int supplied_argument_count,
      GodotTSXNativeCallResult &result,
      const void **native_arguments,
      void *&native_return);
};

enum class GodotTSXNativeReturnOwnership : uint8_t {
  VALUE,
  BORROWED_OBJECT,
  PTRCALL_REF_TRANSFER,
};

// 此描述符只描述 native ABI/codec；方法名字仅用于注册期 Host 校验。
struct GodotTSXNativeTypeSpec {
  uint32_t kind = GODOTTSX_ENGINE_TYPED_VALUE_VOID;
  uint32_t class_id = 0;
};

struct GodotTSXNativeSignaturePlan {
  uint32_t signature_id = 0;
  uint32_t argument_count = 0;
  const GodotTSXNativeTypeSpec *arguments = nullptr;
  GodotTSXNativeTypeSpec return_type;
  GodotTSXNativeReturnOwnership return_ownership =
      GodotTSXNativeReturnOwnership::VALUE;
#if GODOTTSX_NATIVE_CALL_SPEED
  const GodotTSXNativeSignatureExecutor *executor = nullptr;
#endif
};

using GodotTSXNativeDefaultInitializer = void (*)(GodotTSXNativeValue &value);

struct GodotTSXNativeDefaultSpec {
  uint32_t argument_index = 0;
  GodotTSXNativeDefaultInitializer initialize = nullptr;
#if GODOTTSX_NATIVE_CALL_SPEED
  // Placement construction into the declared actual native type, only when absent.
  void (*initialize_storage)(void *) = nullptr;
#endif
};

struct GodotTSXNativeMethodSpec {
  uint32_t declaring_class_id = 0;
  uint32_t method_id = 0;
  uint32_t method_hash = 0;
  uint32_t required_argument_count = 0;
  const char *class_name = nullptr;
  const char *method_name = nullptr;
  bool is_const = false;
  const GodotTSXNativeSignaturePlan *signature = nullptr;
  const GodotTSXEngineTypedMethodDescriptorV1 *engine_descriptor = nullptr;
  uint32_t default_count = 0;
  const GodotTSXNativeDefaultSpec *defaults = nullptr;
};

struct GodotTSXBoundNativeMethodPlan {
  const GodotTSXNativeMethodSpec *spec = nullptr;
  GodotTSXEngineMethodHandleV1 engine_method = nullptr;
  bool resolution_attempted = false;
};

} // namespace godot
