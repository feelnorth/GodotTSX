#include "native/jsbradge_runtime/core/jsbradge_builtin_tag.h"

#include <cassert>
#include <cstddef>
#include <cstdlib>
#include <iostream>
#include <new>
#include <string>
#include <string_view>

namespace {

std::size_t allocation_count = 0;
std::size_t forbidden_allocation_count = 0;
bool allocations_forbidden = false;

struct ForbidAllocations {
  ForbidAllocations() { allocations_forbidden = true; }
  ~ForbidAllocations() { allocations_forbidden = false; }
};

}  // namespace

void *operator new(std::size_t size) {
  ++allocation_count;
  if (allocations_forbidden) ++forbidden_allocation_count;
  if (void *memory = std::malloc(size)) return memory;
  throw std::bad_alloc();
}

void operator delete(void *memory) noexcept { std::free(memory); }
void operator delete(void *memory, std::size_t) noexcept { std::free(memory); }

int main() {
  using godot::JsBradgeBuiltinTag;
  using godot::classify_jsbradge_builtin_tag;
  using godot::jsbradge_builtin_tag_uses_native_codec;

  assert(classify_jsbradge_builtin_tag(U"Vector2i") == JsBradgeBuiltinTag::VECTOR2I);
  assert(classify_jsbradge_builtin_tag(U"Vector3i") == JsBradgeBuiltinTag::VECTOR3I);
  assert(classify_jsbradge_builtin_tag(U"Vector4") == JsBradgeBuiltinTag::VECTOR4);
  assert(classify_jsbradge_builtin_tag(U"Vector4i") == JsBradgeBuiltinTag::VECTOR4I);
  assert(classify_jsbradge_builtin_tag(U"Quaternion") == JsBradgeBuiltinTag::QUATERNION);
  assert(classify_jsbradge_builtin_tag(U"Plane") == JsBradgeBuiltinTag::PLANE);
  assert(classify_jsbradge_builtin_tag(U"Basis") == JsBradgeBuiltinTag::BASIS);
  assert(classify_jsbradge_builtin_tag(U"Transform2D") == JsBradgeBuiltinTag::TRANSFORM2D);
  assert(classify_jsbradge_builtin_tag(U"Transform3D") == JsBradgeBuiltinTag::TRANSFORM3D);
  assert(classify_jsbradge_builtin_tag(U"Rect2") == JsBradgeBuiltinTag::RECT2);
  assert(classify_jsbradge_builtin_tag(U"Rect2i") == JsBradgeBuiltinTag::RECT2I);
  assert(classify_jsbradge_builtin_tag(U"AABB") == JsBradgeBuiltinTag::AABB);
  assert(classify_jsbradge_builtin_tag(U"Projection") == JsBradgeBuiltinTag::PROJECTION);
  assert(classify_jsbradge_builtin_tag(U"PackedByteArray") == JsBradgeBuiltinTag::PACKED_BYTE_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedInt32Array") == JsBradgeBuiltinTag::PACKED_INT32_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedInt64Array") == JsBradgeBuiltinTag::PACKED_INT64_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedFloat32Array") == JsBradgeBuiltinTag::PACKED_FLOAT32_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedFloat64Array") == JsBradgeBuiltinTag::PACKED_FLOAT64_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedStringArray") == JsBradgeBuiltinTag::PACKED_STRING_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedVector2Array") == JsBradgeBuiltinTag::PACKED_VECTOR2_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedVector3Array") == JsBradgeBuiltinTag::PACKED_VECTOR3_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedVector4Array") == JsBradgeBuiltinTag::PACKED_VECTOR4_ARRAY);
  assert(classify_jsbradge_builtin_tag(U"PackedColorArray") == JsBradgeBuiltinTag::PACKED_COLOR_ARRAY);

  assert(classify_jsbradge_builtin_tag(U"Vector2") == JsBradgeBuiltinTag::UNKNOWN);
  assert(classify_jsbradge_builtin_tag(U"Vector3") == JsBradgeBuiltinTag::UNKNOWN);
  assert(classify_jsbradge_builtin_tag(U"Color") == JsBradgeBuiltinTag::UNKNOWN);
  assert(classify_jsbradge_builtin_tag(U"vector3i") == JsBradgeBuiltinTag::UNKNOWN);
  assert(classify_jsbradge_builtin_tag(std::u32string_view(U"Vector3i\0x", 10)) == JsBradgeBuiltinTag::UNKNOWN);
  assert(classify_jsbradge_builtin_tag(U"") == JsBradgeBuiltinTag::UNKNOWN);
  assert(classify_jsbradge_builtin_tag(std::u32string_view(U"\0", 1)) == JsBradgeBuiltinTag::UNKNOWN);
  assert(classify_jsbradge_builtin_tag(U"Vector3x") == JsBradgeBuiltinTag::UNKNOWN);
  assert(classify_jsbradge_builtin_tag(U"Vector\u4e09i") == JsBradgeBuiltinTag::UNKNOWN);
  const std::u32string long_unknown(4096, U'X');
  assert(classify_jsbradge_builtin_tag(long_unknown) == JsBradgeBuiltinTag::UNKNOWN);

  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::VECTOR2I));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::VECTOR3I));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::VECTOR4));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::VECTOR4I));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::QUATERNION));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PLANE));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::BASIS));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::TRANSFORM2D));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::TRANSFORM3D));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::RECT2));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::RECT2I));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::AABB));
  assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PROJECTION));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_BYTE_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_INT32_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_INT64_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_FLOAT32_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_FLOAT64_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_STRING_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_VECTOR2_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_VECTOR3_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_VECTOR4_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_COLOR_ARRAY));
  assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::UNKNOWN));

  const std::size_t allocations_before = allocation_count;
  {
    ForbidAllocations guard;
    assert(classify_jsbradge_builtin_tag(U"Vector3i") == JsBradgeBuiltinTag::VECTOR3I);
    assert(classify_jsbradge_builtin_tag(U"PackedVector4Array") == JsBradgeBuiltinTag::PACKED_VECTOR4_ARRAY);
    assert(classify_jsbradge_builtin_tag(long_unknown) == JsBradgeBuiltinTag::UNKNOWN);
    assert(jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::VECTOR3I));
    assert(!jsbradge_builtin_tag_uses_native_codec(JsBradgeBuiltinTag::PACKED_INT32_ARRAY));
  }
  assert(forbidden_allocation_count == 0);
  assert(allocation_count == allocations_before);

  std::cout << "v8-builtin-tag: 23 tags, boundaries, native-codec set, zero allocations passed\n";
}
