#include "native/godottsx_runtime/core/godottsx_builtin_tag.h"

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
  using godot::GodotTSXBuiltinTag;
  using godot::classify_godottsx_builtin_tag;
  using godot::godottsx_builtin_tag_uses_native_codec;

  assert(classify_godottsx_builtin_tag(U"Vector2i") == GodotTSXBuiltinTag::VECTOR2I);
  assert(classify_godottsx_builtin_tag(U"Vector3i") == GodotTSXBuiltinTag::VECTOR3I);
  assert(classify_godottsx_builtin_tag(U"Vector4") == GodotTSXBuiltinTag::VECTOR4);
  assert(classify_godottsx_builtin_tag(U"Vector4i") == GodotTSXBuiltinTag::VECTOR4I);
  assert(classify_godottsx_builtin_tag(U"Quaternion") == GodotTSXBuiltinTag::QUATERNION);
  assert(classify_godottsx_builtin_tag(U"Plane") == GodotTSXBuiltinTag::PLANE);
  assert(classify_godottsx_builtin_tag(U"Basis") == GodotTSXBuiltinTag::BASIS);
  assert(classify_godottsx_builtin_tag(U"Transform2D") == GodotTSXBuiltinTag::TRANSFORM2D);
  assert(classify_godottsx_builtin_tag(U"Transform3D") == GodotTSXBuiltinTag::TRANSFORM3D);
  assert(classify_godottsx_builtin_tag(U"Rect2") == GodotTSXBuiltinTag::RECT2);
  assert(classify_godottsx_builtin_tag(U"Rect2i") == GodotTSXBuiltinTag::RECT2I);
  assert(classify_godottsx_builtin_tag(U"AABB") == GodotTSXBuiltinTag::AABB);
  assert(classify_godottsx_builtin_tag(U"Projection") == GodotTSXBuiltinTag::PROJECTION);
  assert(classify_godottsx_builtin_tag(U"PackedByteArray") == GodotTSXBuiltinTag::PACKED_BYTE_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedInt32Array") == GodotTSXBuiltinTag::PACKED_INT32_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedInt64Array") == GodotTSXBuiltinTag::PACKED_INT64_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedFloat32Array") == GodotTSXBuiltinTag::PACKED_FLOAT32_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedFloat64Array") == GodotTSXBuiltinTag::PACKED_FLOAT64_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedStringArray") == GodotTSXBuiltinTag::PACKED_STRING_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedVector2Array") == GodotTSXBuiltinTag::PACKED_VECTOR2_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedVector3Array") == GodotTSXBuiltinTag::PACKED_VECTOR3_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedVector4Array") == GodotTSXBuiltinTag::PACKED_VECTOR4_ARRAY);
  assert(classify_godottsx_builtin_tag(U"PackedColorArray") == GodotTSXBuiltinTag::PACKED_COLOR_ARRAY);

  assert(classify_godottsx_builtin_tag(U"Vector2") == GodotTSXBuiltinTag::UNKNOWN);
  assert(classify_godottsx_builtin_tag(U"Vector3") == GodotTSXBuiltinTag::UNKNOWN);
  assert(classify_godottsx_builtin_tag(U"Color") == GodotTSXBuiltinTag::UNKNOWN);
  assert(classify_godottsx_builtin_tag(U"vector3i") == GodotTSXBuiltinTag::UNKNOWN);
  assert(classify_godottsx_builtin_tag(std::u32string_view(U"Vector3i\0x", 10)) == GodotTSXBuiltinTag::UNKNOWN);
  assert(classify_godottsx_builtin_tag(U"") == GodotTSXBuiltinTag::UNKNOWN);
  assert(classify_godottsx_builtin_tag(std::u32string_view(U"\0", 1)) == GodotTSXBuiltinTag::UNKNOWN);
  assert(classify_godottsx_builtin_tag(U"Vector3x") == GodotTSXBuiltinTag::UNKNOWN);
  assert(classify_godottsx_builtin_tag(U"Vector\u4e09i") == GodotTSXBuiltinTag::UNKNOWN);
  const std::u32string long_unknown(4096, U'X');
  assert(classify_godottsx_builtin_tag(long_unknown) == GodotTSXBuiltinTag::UNKNOWN);

  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::VECTOR2I));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::VECTOR3I));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::VECTOR4));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::VECTOR4I));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::QUATERNION));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PLANE));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::BASIS));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::TRANSFORM2D));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::TRANSFORM3D));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::RECT2));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::RECT2I));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::AABB));
  assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PROJECTION));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_BYTE_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_INT32_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_INT64_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_FLOAT32_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_FLOAT64_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_STRING_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_VECTOR2_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_VECTOR3_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_VECTOR4_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_COLOR_ARRAY));
  assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::UNKNOWN));

  const std::size_t allocations_before = allocation_count;
  {
    ForbidAllocations guard;
    assert(classify_godottsx_builtin_tag(U"Vector3i") == GodotTSXBuiltinTag::VECTOR3I);
    assert(classify_godottsx_builtin_tag(U"PackedVector4Array") == GodotTSXBuiltinTag::PACKED_VECTOR4_ARRAY);
    assert(classify_godottsx_builtin_tag(long_unknown) == GodotTSXBuiltinTag::UNKNOWN);
    assert(godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::VECTOR3I));
    assert(!godottsx_builtin_tag_uses_native_codec(GodotTSXBuiltinTag::PACKED_INT32_ARRAY));
  }
  assert(forbidden_allocation_count == 0);
  assert(allocation_count == allocations_before);

  std::cout << "v8-builtin-tag: 23 tags, boundaries, native-codec set, zero allocations passed\n";
}
