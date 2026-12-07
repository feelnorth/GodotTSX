#include "godottsx_typed_call_frame.h"

#include <new>

namespace godot {

GodotTSXTypedCallFrame::~GodotTSXTypedCallFrame() {
  reset();
}

GodotTSXTypedValue *GodotTSXTypedCallFrame::value_at(int index) {
  return std::launder(reinterpret_cast<GodotTSXTypedValue *>(
      values_storage + sizeof(GodotTSXTypedValue) * index));
}

const GodotTSXTypedValue *GodotTSXTypedCallFrame::value_at(int index) const {
  return std::launder(reinterpret_cast<const GodotTSXTypedValue *>(
      values_storage + sizeof(GodotTSXTypedValue) * index));
}

GodotTSXTypedArgDescriptorV2 *GodotTSXTypedCallFrame::descriptor_at(int index) {
  return std::launder(reinterpret_cast<GodotTSXTypedArgDescriptorV2 *>(
      descriptors_storage + sizeof(GodotTSXTypedArgDescriptorV2) * index));
}

const GodotTSXTypedArgDescriptorV2 *GodotTSXTypedCallFrame::descriptor_at(int index) const {
  return std::launder(reinterpret_cast<const GodotTSXTypedArgDescriptorV2 *>(
      descriptors_storage + sizeof(GodotTSXTypedArgDescriptorV2) * index));
}

GodotTSXTypedMutationRecordV2 *GodotTSXTypedCallFrame::mutation_at(int index) {
  return std::launder(reinterpret_cast<GodotTSXTypedMutationRecordV2 *>(
      mutation_records_storage + sizeof(GodotTSXTypedMutationRecordV2) * index));
}

const GodotTSXTypedMutationRecordV2 *GodotTSXTypedCallFrame::mutation_at(int index) const {
  return std::launder(reinterpret_cast<const GodotTSXTypedMutationRecordV2 *>(
      mutation_records_storage + sizeof(GodotTSXTypedMutationRecordV2) * index));
}

bool GodotTSXTypedCallFrame::push(const GodotTSXTypedValue &value) {
  GodotTSXTypedArgDescriptorV2 descriptor;
  descriptor.value = value;
  descriptor.flags = GODOTTSX_TYPED_ARG_INPUT | GODOTTSX_TYPED_ARG_SNAPSHOT;
  return push_v2(descriptor);
}

bool GodotTSXTypedCallFrame::push_v2(const GodotTSXTypedArgDescriptorV2 &descriptor) {
  if (count >= GODOTTSX_TYPED_MAX_ARGS) {
    overflow = true;
    return false;
  }
  ::new (static_cast<void *>(descriptors_storage +
      sizeof(GodotTSXTypedArgDescriptorV2) * count))
      GodotTSXTypedArgDescriptorV2(descriptor);
  ::new (static_cast<void *>(values_storage +
      sizeof(GodotTSXTypedValue) * count))
      GodotTSXTypedValue(descriptor.value);
  count += 1;
  return true;
}

bool GodotTSXTypedCallFrame::push_mutation(const GodotTSXTypedMutationRecordV2 &mutation) {
  if (mutation_count >= GODOTTSX_TYPED_MAX_ARGS) {
    overflow = true;
    return false;
  }
  GodotTSXTypedMutationRecordV2 *stored = ::new (
      static_cast<void *>(mutation_records_storage +
          sizeof(GodotTSXTypedMutationRecordV2) * mutation_count))
      GodotTSXTypedMutationRecordV2(mutation);
  mutation_count += 1;
  if ((stored->value.flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) != 0) {
    stored->value.native_variant_view.input = &stored->native_variant_value;
  }
  return true;
}

const GodotTSXTypedArgDescriptorV2 *GodotTSXTypedCallFrame::descriptor(int argument_index) const {
  return argument_index < 0 || argument_index >= count
      ? nullptr
      : descriptor_at(argument_index);
}

const GodotTSXNativeVariantView *GodotTSXTypedCallFrame::native_variant_view(int argument_index) const {
  const GodotTSXTypedArgDescriptorV2 *value = descriptor(argument_index);
  return value == nullptr || (value->flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) == 0
      ? nullptr
      : &value->native_variant_view;
}

bool GodotTSXTypedCallFrame::stage_mutation(int argument_index, const Variant &value) {
  const GodotTSXTypedArgDescriptorV2 *source = descriptor(argument_index);
  if (source == nullptr) {
    return false;
  }
  if ((source->flags & GODOTTSX_TYPED_ARG_OUTPUT) == 0) {
    return true;
  }
  const bool has_handle =
      (source->flags & GODOTTSX_TYPED_ARG_HANDLE) != 0 &&
      source->handle.is_valid();
  const bool has_native_variant =
      (source->flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) != 0 &&
      source->native_variant_record != nullptr &&
      source->native_variant_view.input != nullptr &&
      source->native_variant_view.inout != nullptr &&
      source->native_variant_view.type == value.get_type();
  if (!has_handle && !has_native_variant) {
    return false;
  }
  GodotTSXTypedMutationRecordV2 mutation;
  mutation.argument_index = uint32_t(argument_index);
  mutation.value = *source;
  if (has_native_variant) {
    mutation.native_variant_value = value;
    mutation.value.native_variant_view.input = &mutation.native_variant_value;
  } else {
    GodotTSXTypedValue encoded;
    if (!GodotTSXTypedValueCodec::from_variant(value, encoded)) {
      return false;
    }
    mutation.value.value = encoded;
  }
  return push_mutation(mutation);
}

bool GodotTSXTypedCallFrame::has_output_descriptors() const {
  for (int index = 0; index < count; index += 1) {
    if ((descriptor_at(index)->flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0) {
      return true;
    }
  }
  return false;
}

void GodotTSXTypedCallFrame::clear_mutations() {
  while (mutation_count > 0) {
    mutation_count -= 1;
    mutation_at(mutation_count)->~GodotTSXTypedMutationRecordV2();
  }
}

const GodotTSXTypedValue *GodotTSXTypedCallFrame::data() const {
  return count == 0 ? nullptr : value_at(0);
}

const GodotTSXTypedArgDescriptorV2 *GodotTSXTypedCallFrame::data_v2() const {
  return count == 0 ? nullptr : descriptor_at(0);
}

const GodotTSXTypedMutationRecordV2 *GodotTSXTypedCallFrame::mutations() const {
  return mutation_count == 0 ? nullptr : mutation_at(0);
}

int GodotTSXTypedCallFrame::size() const {
  return count;
}

int GodotTSXTypedCallFrame::mutation_size() const {
  return mutation_count;
}

bool GodotTSXTypedCallFrame::overflowed() const {
  return overflow;
}

void GodotTSXTypedCallFrame::reset() {
  clear_mutations();
  while (count > 0) {
    count -= 1;
    descriptor_at(count)->~GodotTSXTypedArgDescriptorV2();
    value_at(count)->~GodotTSXTypedValue();
  }
  overflow = false;
}

} // namespace godot
