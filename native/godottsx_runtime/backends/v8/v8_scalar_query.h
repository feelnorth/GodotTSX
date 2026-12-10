#pragma once

#if defined(GODOTTSX_WITH_V8)
#include <v8.h>
#include <atomic>
#include <cstddef>
#include <cstdint>

namespace godot {

enum class V8ScalarQueryKind : uint8_t { BOOL, INT32, UINT32 };

struct V8ScalarQuery {
  uint64_t key;
  uint32_t hash;
  uint32_t index;
  V8ScalarQueryKind kind;
  // A generated entry outlives every isolate and every callback-data object.
  mutable std::atomic<v8::FunctionCallback> ordinary{nullptr};
};

const V8ScalarQuery *generated_v8_scalar_query(uint32_t declaring_class_id, uint32_t method_id);
#if GODOTTSX_ENABLE_TEST_PROBES
const V8ScalarQuery *generated_v8_property_query(uint32_t declaring_class_id, uint32_t property_id);
size_t generated_v8_scalar_query_count();
const V8ScalarQuery &generated_v8_scalar_query_at(size_t index);
#endif

} // namespace godot
#endif
