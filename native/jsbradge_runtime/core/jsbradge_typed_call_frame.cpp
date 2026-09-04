#include "jsbradge_typed_call_frame.h"

#include <new>

namespace godot {

JsBradgeTypedCallFrame::~JsBradgeTypedCallFrame() {
  reset();
}

JsBradgeTypedValue *JsBradgeTypedCallFrame::value_at(int index) {
  return std::launder(reinterpret_cast<JsBradgeTypedValue *>(
      values_storage + sizeof(JsBradgeTypedValue) * index));
}

const JsBradgeTypedValue *JsBradgeTypedCallFrame::value_at(int index) const {
  return std::launder(reinterpret_cast<const JsBradgeTypedValue *>(
      values_storage + sizeof(JsBradgeTypedValue) * index));
}

JsBradgeTypedArgDescriptorV2 *JsBradgeTypedCallFrame::descriptor_at(int index) {
  return std::launder(reinterpret_cast<JsBradgeTypedArgDescriptorV2 *>(
      descriptors_storage + sizeof(JsBradgeTypedArgDescriptorV2) * index));
}

const JsBradgeTypedArgDescriptorV2 *JsBradgeTypedCallFrame::descriptor_at(int index) const {
  return std::launder(reinterpret_cast<const JsBradgeTypedArgDescriptorV2 *>(
      descriptors_storage + sizeof(JsBradgeTypedArgDescriptorV2) * index));
}

JsBradgeTypedMutationRecordV2 *JsBradgeTypedCallFrame::mutation_at(int index) {
  return std::launder(reinterpret_cast<JsBradgeTypedMutationRecordV2 *>(
      mutation_records_storage + sizeof(JsBradgeTypedMutationRecordV2) * index));
}

const JsBradgeTypedMutationRecordV2 *JsBradgeTypedCallFrame::mutation_at(int index) const {
  return std::launder(reinterpret_cast<const JsBradgeTypedMutationRecordV2 *>(
      mutation_records_storage + sizeof(JsBradgeTypedMutationRecordV2) * index));
}

bool JsBradgeTypedCallFrame::push(const JsBradgeTypedValue &value) {
  JsBradgeTypedArgDescriptorV2 descriptor;
  descriptor.value = value;
  descriptor.flags = JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
  return push_v2(descriptor);
}

bool JsBradgeTypedCallFrame::push_v2(const JsBradgeTypedArgDescriptorV2 &descriptor) {
  if (count >= JSBRADGE_TYPED_MAX_ARGS) {
    overflow = true;
    return false;
  }
  ::new (static_cast<void *>(descriptors_storage +
      sizeof(JsBradgeTypedArgDescriptorV2) * count))
      JsBradgeTypedArgDescriptorV2(descriptor);
  ::new (static_cast<void *>(values_storage +
      sizeof(JsBradgeTypedValue) * count))
      JsBradgeTypedValue(descriptor.value);
  count += 1;
  return true;
}

bool JsBradgeTypedCallFrame::push_mutation(const JsBradgeTypedMutationRecordV2 &mutation) {
  if (mutation_count >= JSBRADGE_TYPED_MAX_ARGS) {
    overflow = true;
    return false;
  }
  JsBradgeTypedMutationRecordV2 *stored = ::new (
      static_cast<void *>(mutation_records_storage +
          sizeof(JsBradgeTypedMutationRecordV2) * mutation_count))
      JsBradgeTypedMutationRecordV2(mutation);
  mutation_count += 1;
  if ((stored->value.flags & JSBRADGE_TYPED_ARG_NATIVE_VARIANT) != 0) {
    stored->value.native_variant_view.input = &stored->native_variant_value;
  }
  return true;
}

const JsBradgeTypedArgDescriptorV2 *JsBradgeTypedCallFrame::descriptor(int argument_index) const {
  return argument_index < 0 || argument_index >= count
      ? nullptr
      : descriptor_at(argument_index);
}

const JsBradgeNativeVariantView *JsBradgeTypedCallFrame::native_variant_view(int argument_index) const {
  const JsBradgeTypedArgDescriptorV2 *value = descriptor(argument_index);
  return value == nullptr || (value->flags & JSBRADGE_TYPED_ARG_NATIVE_VARIANT) == 0
      ? nullptr
      : &value->native_variant_view;
}

bool JsBradgeTypedCallFrame::stage_mutation(int argument_index, const Variant &value) {
  const JsBradgeTypedArgDescriptorV2 *source = descriptor(argument_index);
  if (source == nullptr) {
    return false;
  }
  if ((source->flags & JSBRADGE_TYPED_ARG_OUTPUT) == 0) {
    return true;
  }
  const bool has_handle =
      (source->flags & JSBRADGE_TYPED_ARG_HANDLE) != 0 &&
      source->handle.is_valid();
  const bool has_native_variant =
      (source->flags & JSBRADGE_TYPED_ARG_NATIVE_VARIANT) != 0 &&
      source->native_variant_record != nullptr &&
      source->native_variant_view.input != nullptr &&
      source->native_variant_view.inout != nullptr &&
      source->native_variant_view.type == value.get_type();
  if (!has_handle && !has_native_variant) {
    return false;
  }
  JsBradgeTypedMutationRecordV2 mutation;
  mutation.argument_index = uint32_t(argument_index);
  mutation.value = *source;
  if (has_native_variant) {
    mutation.native_variant_value = value;
    mutation.value.native_variant_view.input = &mutation.native_variant_value;
  } else {
    JsBradgeTypedValue encoded;
    if (!JsBradgeTypedValueCodec::from_variant(value, encoded)) {
      return false;
    }
    mutation.value.value = encoded;
  }
  return push_mutation(mutation);
}

bool JsBradgeTypedCallFrame::has_output_descriptors() const {
  for (int index = 0; index < count; index += 1) {
    if ((descriptor_at(index)->flags & JSBRADGE_TYPED_ARG_OUTPUT) != 0) {
      return true;
    }
  }
  return false;
}

void JsBradgeTypedCallFrame::clear_mutations() {
  while (mutation_count > 0) {
    mutation_count -= 1;
    mutation_at(mutation_count)->~JsBradgeTypedMutationRecordV2();
  }
}

const JsBradgeTypedValue *JsBradgeTypedCallFrame::data() const {
  return count == 0 ? nullptr : value_at(0);
}

const JsBradgeTypedArgDescriptorV2 *JsBradgeTypedCallFrame::data_v2() const {
  return count == 0 ? nullptr : descriptor_at(0);
}

const JsBradgeTypedMutationRecordV2 *JsBradgeTypedCallFrame::mutations() const {
  return mutation_count == 0 ? nullptr : mutation_at(0);
}

int JsBradgeTypedCallFrame::size() const {
  return count;
}

int JsBradgeTypedCallFrame::mutation_size() const {
  return mutation_count;
}

bool JsBradgeTypedCallFrame::overflowed() const {
  return overflow;
}

void JsBradgeTypedCallFrame::reset() {
  clear_mutations();
  while (count > 0) {
    count -= 1;
    descriptor_at(count)->~JsBradgeTypedArgDescriptorV2();
    value_at(count)->~JsBradgeTypedValue();
  }
  overflow = false;
}

} // namespace godot
