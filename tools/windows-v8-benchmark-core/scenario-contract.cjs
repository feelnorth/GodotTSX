"use strict";

const CORE_SCENARIOS = Object.freeze([
  "object_create_free",
  "object_return_first_materialization",
  "object_identity_cache_hit",
  "object_explicit_free",
  "node_parent_destroy",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
  "array_create_push_get_mutate",
  "dictionary_create_set_get_mutate",
  "packed_byte_array_create_index_read_write",
  "packed_int32_array_create_index_read_write",
  "packed_int64_array_create_index_read_write",
  "packed_float32_array_create_index_read_write",
  "packed_float64_array_create_index_read_write",
  "packed_string_array_create_index_read_write",
  "packed_vector2_array_create_index_read_write",
  "packed_vector3_array_create_index_read_write",
  "packed_vector4_array_create_index_read_write",
  "packed_color_array_create_index_read_write",
]);

const COMMERCIAL_WORKLOAD_SCENARIOS = Object.freeze([
  "frame_mixed",
  "scene_churn",
  "data_pipeline",
]);

const ALLOWED_SAMPLE_SCENARIOS = Object.freeze([
  ...CORE_SCENARIOS,
  ...COMMERCIAL_WORKLOAD_SCENARIOS,
]);

module.exports = {
  ALLOWED_SAMPLE_SCENARIOS,
  COMMERCIAL_WORKLOAD_SCENARIOS,
  CORE_SCENARIOS,
};
