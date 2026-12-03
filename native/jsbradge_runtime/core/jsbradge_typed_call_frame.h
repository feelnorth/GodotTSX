#pragma once

#include "jsbradge_typed_value_codec.h"
#include "jsbradge_native_variant_arena.h"
#include "jsbradge_variant_cell_store.h"

#include <cstddef>
#include <cstdint>

namespace godot {

static constexpr int JSBRADGE_TYPED_MAX_ARGS = 16;

enum JsBradgeTypedArgFlags : uint32_t {
  JSBRADGE_TYPED_ARG_INPUT = 1u << 0,
  JSBRADGE_TYPED_ARG_OUTPUT = 1u << 1,
  JSBRADGE_TYPED_ARG_INOUT = JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_OUTPUT,
  JSBRADGE_TYPED_ARG_HANDLE = 1u << 2,
  JSBRADGE_TYPED_ARG_SNAPSHOT = 1u << 3,
  JSBRADGE_TYPED_ARG_NATIVE_VARIANT = 1u << 4,
};

struct JsBradgeNativeVariantView {
  const Variant *input = nullptr;
  Variant *inout = nullptr;
  Variant::Type type = Variant::NIL;
};

struct JsBradgeTypedArgDescriptorV2 {
  JsBradgeTypedValue value;
  JsBradgeVariantCellHandle handle;
  JsBradgeNativeVariantRecord *native_variant_record = nullptr;
  JsBradgeNativeVariantView native_variant_view;
  uint32_t flags = JSBRADGE_TYPED_ARG_INPUT;
};

struct JsBradgeTypedMutationRecordV2 {
  uint32_t argument_index = 0;
  JsBradgeTypedArgDescriptorV2 value;
  Variant native_variant_value;
};

class JsBradgeTypedCallFrame {
public:
  JsBradgeTypedCallFrame() = default;
  ~JsBradgeTypedCallFrame();
  JsBradgeTypedCallFrame(const JsBradgeTypedCallFrame &) = delete;
  JsBradgeTypedCallFrame &operator=(const JsBradgeTypedCallFrame &) = delete;
  JsBradgeTypedCallFrame(JsBradgeTypedCallFrame &&) = delete;
  JsBradgeTypedCallFrame &operator=(JsBradgeTypedCallFrame &&) = delete;

  bool push(const JsBradgeTypedValue &value);
  bool push_v2(const JsBradgeTypedArgDescriptorV2 &descriptor);
  bool push_mutation(const JsBradgeTypedMutationRecordV2 &mutation);
  const JsBradgeTypedArgDescriptorV2 *descriptor(int argument_index) const;
  const JsBradgeNativeVariantView *native_variant_view(int argument_index) const;
  bool stage_mutation(int argument_index, const Variant &value);
  bool has_output_descriptors() const;
  void clear_mutations();
  const JsBradgeTypedValue *data() const;
  const JsBradgeTypedArgDescriptorV2 *data_v2() const;
  const JsBradgeTypedMutationRecordV2 *mutations() const;
  int size() const;
  int mutation_size() const;
  bool overflowed() const;
  void reset();

private:
  JsBradgeTypedValue *value_at(int index);
  const JsBradgeTypedValue *value_at(int index) const;
  JsBradgeTypedArgDescriptorV2 *descriptor_at(int index);
  const JsBradgeTypedArgDescriptorV2 *descriptor_at(int index) const;
  JsBradgeTypedMutationRecordV2 *mutation_at(int index);
  const JsBradgeTypedMutationRecordV2 *mutation_at(int index) const;

  alignas(JsBradgeTypedValue) std::byte values_storage[
      sizeof(JsBradgeTypedValue) * JSBRADGE_TYPED_MAX_ARGS];
  alignas(JsBradgeTypedArgDescriptorV2) std::byte descriptors_storage[
      sizeof(JsBradgeTypedArgDescriptorV2) * JSBRADGE_TYPED_MAX_ARGS];
  alignas(JsBradgeTypedMutationRecordV2) std::byte mutation_records_storage[
      sizeof(JsBradgeTypedMutationRecordV2) * JSBRADGE_TYPED_MAX_ARGS];
  int count = 0;
  int mutation_count = 0;
  bool overflow = false;
};

} // namespace godot
