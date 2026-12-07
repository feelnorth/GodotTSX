#pragma once

#include "godottsx_typed_value_codec.h"
#include "godottsx_native_variant_arena.h"
#include "godottsx_variant_cell_store.h"

#include <cstddef>
#include <cstdint>

namespace godot {

static constexpr int GODOTTSX_TYPED_MAX_ARGS = 16;

enum GodotTSXTypedArgFlags : uint32_t {
  GODOTTSX_TYPED_ARG_INPUT = 1u << 0,
  GODOTTSX_TYPED_ARG_OUTPUT = 1u << 1,
  GODOTTSX_TYPED_ARG_INOUT = GODOTTSX_TYPED_ARG_INPUT | GODOTTSX_TYPED_ARG_OUTPUT,
  GODOTTSX_TYPED_ARG_HANDLE = 1u << 2,
  GODOTTSX_TYPED_ARG_SNAPSHOT = 1u << 3,
  GODOTTSX_TYPED_ARG_NATIVE_VARIANT = 1u << 4,
};

struct GodotTSXNativeVariantView {
  const Variant *input = nullptr;
  Variant *inout = nullptr;
  Variant::Type type = Variant::NIL;
};

struct GodotTSXTypedArgDescriptorV2 {
  GodotTSXTypedValue value;
  GodotTSXVariantCellHandle handle;
  GodotTSXNativeVariantRecord *native_variant_record = nullptr;
  GodotTSXNativeVariantView native_variant_view;
  uint32_t flags = GODOTTSX_TYPED_ARG_INPUT;
};

struct GodotTSXTypedMutationRecordV2 {
  uint32_t argument_index = 0;
  GodotTSXTypedArgDescriptorV2 value;
  Variant native_variant_value;
};

class GodotTSXTypedCallFrame {
public:
  GodotTSXTypedCallFrame() = default;
  ~GodotTSXTypedCallFrame();
  GodotTSXTypedCallFrame(const GodotTSXTypedCallFrame &) = delete;
  GodotTSXTypedCallFrame &operator=(const GodotTSXTypedCallFrame &) = delete;
  GodotTSXTypedCallFrame(GodotTSXTypedCallFrame &&) = delete;
  GodotTSXTypedCallFrame &operator=(GodotTSXTypedCallFrame &&) = delete;

  bool push(const GodotTSXTypedValue &value);
  bool push_v2(const GodotTSXTypedArgDescriptorV2 &descriptor);
  bool push_mutation(const GodotTSXTypedMutationRecordV2 &mutation);
  const GodotTSXTypedArgDescriptorV2 *descriptor(int argument_index) const;
  const GodotTSXNativeVariantView *native_variant_view(int argument_index) const;
  bool stage_mutation(int argument_index, const Variant &value);
  bool has_output_descriptors() const;
  void clear_mutations();
  const GodotTSXTypedValue *data() const;
  const GodotTSXTypedArgDescriptorV2 *data_v2() const;
  const GodotTSXTypedMutationRecordV2 *mutations() const;
  int size() const;
  int mutation_size() const;
  bool overflowed() const;
  void reset();

private:
  GodotTSXTypedValue *value_at(int index);
  const GodotTSXTypedValue *value_at(int index) const;
  GodotTSXTypedArgDescriptorV2 *descriptor_at(int index);
  const GodotTSXTypedArgDescriptorV2 *descriptor_at(int index) const;
  GodotTSXTypedMutationRecordV2 *mutation_at(int index);
  const GodotTSXTypedMutationRecordV2 *mutation_at(int index) const;

  alignas(GodotTSXTypedValue) std::byte values_storage[
      sizeof(GodotTSXTypedValue) * GODOTTSX_TYPED_MAX_ARGS];
  alignas(GodotTSXTypedArgDescriptorV2) std::byte descriptors_storage[
      sizeof(GodotTSXTypedArgDescriptorV2) * GODOTTSX_TYPED_MAX_ARGS];
  alignas(GodotTSXTypedMutationRecordV2) std::byte mutation_records_storage[
      sizeof(GodotTSXTypedMutationRecordV2) * GODOTTSX_TYPED_MAX_ARGS];
  int count = 0;
  int mutation_count = 0;
  bool overflow = false;
};

} // namespace godot
