#pragma once

#include <cstdint>

namespace godot {

static constexpr int JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS = 16;

struct JsBradgeGeneratedBuiltinMethodBinding {
  uint32_t builtin_class_id;
  uint32_t method_id;
  const char *builtin_class;
  const char *method_name;
  uint32_t method_hash;
  const char *return_type;
  const char *argument_types[JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS];
  int argument_count;
};

const JsBradgeGeneratedBuiltinMethodBinding *find_generated_godot_builtin_method_binding(
    uint32_t builtin_class_id,
    uint32_t method_id);

} // namespace godot
