#pragma once

#include "../core/godottsx_native_method_plan.h"

#if defined(GODOTTSX_WITH_V8)
namespace godot {
extern const GodotTSXNativeMethodSpec generated_godot_native_method_specs[];
const GodotTSXNativeMethodSpec *find_generated_godot_native_method_spec(uint32_t declaring_class_id, uint32_t method_id);
#if GODOTTSX_ENABLE_TEST_PROBES
bool validate_generated_godot_native_signature_executors(uint32_t &checked);
#endif
} // namespace godot

// 生成索引只在 V8 分支引用；历史非 V8 源不链接新调用内核。
#define GODOTTSX_GENERATED_NATIVE_METHOD_SPEC(index) (&::godot::generated_godot_native_method_specs[index])
#else
#define GODOTTSX_GENERATED_NATIVE_METHOD_SPEC(index) nullptr
#endif
