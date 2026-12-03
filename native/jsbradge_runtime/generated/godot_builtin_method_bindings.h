#pragma once

#include <cstdint>

namespace godot {

static constexpr int JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS = 16;

enum class JsBradgeGeneratedBuiltinDefaultKind : uint8_t {
  NIL = 0,
  BOOL,
  INT,
  FLOAT,
  STRING,
  VECTOR2,
  VECTOR3,
  COLOR,
};

struct JsBradgeGeneratedBuiltinDefaultArgument {
  int argument_index;
  JsBradgeGeneratedBuiltinDefaultKind kind;
  bool bool_value;
  int64_t int_value;
  double components[4];
  const char *string_value;
};

struct JsBradgeGeneratedBuiltinMethodBinding {
  uint32_t builtin_class_id;
  uint32_t method_id;
  const char *builtin_class;
  const char *method_name;
  uint32_t method_hash;
  const char *return_type;
  const char *argument_types[JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS];
  int argument_count;
  int minimum_argument_count;
  bool is_static;
  bool is_vararg;
  bool is_const;
  uint64_t packed_array_signature;
  const JsBradgeGeneratedBuiltinDefaultArgument *default_arguments;
  int default_argument_count;
};

const JsBradgeGeneratedBuiltinMethodBinding *find_generated_godot_builtin_method_binding(
    uint32_t builtin_class_id,
    uint32_t method_id);

} // namespace godot
