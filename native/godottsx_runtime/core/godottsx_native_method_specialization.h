#pragma once

#include "godottsx_native_method_codec.h"

#include <array>
#include <utility>

namespace godot {

// Generated only by an explicit speed build. No receiver or Object cache.
template <uint32_t ReturnKind, GodotTSXNativeReturnOwnership Ownership, uint32_t... ArgumentKinds>
struct GodotTSXNativeSpecializedSignature {
  static constexpr size_t argument_count = sizeof...(ArgumentKinds);
  static_assert(argument_count <= GODOTTSX_TYPED_MAX_ARGS);
  inline static constexpr std::array<uint32_t, argument_count> kinds{ArgumentKinds...};

  static bool matches(const GodotTSXNativeSignaturePlan &signature) {
    if (signature.argument_count != argument_count || signature.return_type.kind != ReturnKind ||
        signature.return_ownership != Ownership ||
        (argument_count != 0 && signature.arguments == nullptr)) return false;
    for (size_t index = 0; index < argument_count; ++index) {
      if (signature.arguments[index].kind != kinds[index]) return false;
    }
    return true;
  }

  template <size_t Index, uint32_t Kind>
  static bool prepare_one(
      const GodotTSXNativeMethodSpec &spec,
      const GodotTSXNativeValidatedCall &validated,
      std::span<GodotTSXNativeValue> arguments,
      int supplied_argument_count,
      GodotTSXNativeCallResult &result,
      const void **native_arguments) {
    if (Index >= size_t(supplied_argument_count)) {
      const size_t default_index = Index - spec.required_argument_count;
      if (spec.defaults == nullptr || default_index >= spec.default_count ||
          spec.defaults[default_index].argument_index != Index ||
          spec.defaults[default_index].initialize == nullptr) {
        result.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
        return false;
      }
      spec.defaults[default_index].initialize(arguments[Index]);
    }
    native_arguments[Index] = godottsx_prepare_native_argument<Kind>(
        spec.signature->arguments[Index].class_id, int(Index), validated, arguments[Index]);
    if (native_arguments[Index] == nullptr) {
      result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    return true;
  }

  template <size_t... Indices>
  static bool prepare_arguments(
      const GodotTSXNativeMethodSpec &spec,
      const GodotTSXNativeValidatedCall &validated,
      std::span<GodotTSXNativeValue> arguments,
      int supplied_argument_count,
      GodotTSXNativeCallResult &result,
      const void **native_arguments,
      std::index_sequence<Indices...>) {
    // Built-in && sequences arguments left-to-right and stops on the first error.
    return (prepare_one<Indices, ArgumentKinds>(
        spec, validated, arguments, supplied_argument_count, result, native_arguments) && ...);
  }

  static bool prepare(
      const GodotTSXNativeMethodSpec &spec,
      const GodotTSXNativeValidatedCall &validated,
      std::span<GodotTSXNativeValue> arguments,
      int supplied_argument_count,
      GodotTSXNativeCallResult &result,
      const void **native_arguments,
      void *&native_return) {
    // The common invoker checks receiver, arity and spans. The cold binding
    // path checks matches() before it publishes a usable MethodBind.
    if (!prepare_arguments(spec, validated, arguments, supplied_argument_count,
            result, native_arguments, std::make_index_sequence<argument_count>{})) return false;
    if (!godottsx_initialize_native_result<ReturnKind, Ownership>(result)) {
      result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    native_return = godottsx_native_result_pointer<ReturnKind>(result);
    return true;
  }

  inline static constexpr GodotTSXNativeSignatureExecutor executor{matches, prepare};
};

} // namespace godot
