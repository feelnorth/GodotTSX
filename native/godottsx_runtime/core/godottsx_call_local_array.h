#pragma once

#include <cstddef>
#include <new>
#include <span>

namespace godot {

// 仅调用栈局部存储。placement array-new 建立真正的 T[count]，span 不跨
// 独立对象做指针算术；标准非分配形式不需要 array cookie 额外空间。
template <typename T, int Capacity>
class GodotTSXCallLocalArray {
public:
  GodotTSXCallLocalArray() = default;
  ~GodotTSXCallLocalArray() {
    while (count > 0) values[--count].~T();
  }
  GodotTSXCallLocalArray(const GodotTSXCallLocalArray &) = delete;
  GodotTSXCallLocalArray &operator=(const GodotTSXCallLocalArray &) = delete;
  GodotTSXCallLocalArray(GodotTSXCallLocalArray &&) = delete;
  GodotTSXCallLocalArray &operator=(GodotTSXCallLocalArray &&) = delete;

  bool initialize(int requested_count) {
    if (initialized || requested_count < 0 || requested_count > Capacity) return false;
    // count 只在整个数组构造成功后发布；中途 C++ 异常由 array-new 逆序回滚。
    if (requested_count != 0) {
      values = ::new (static_cast<void *>(storage)) T[requested_count];
    }
    count = requested_count;
    initialized = true;
    return true;
  }
  T &operator[](int index) { return values[index]; }
  const T &operator[](int index) const { return values[index]; }
  T *data() { return values; }
  int size() const { return count; }
  std::span<T> span() { return {values, static_cast<size_t>(count)}; }

private:
  static_assert(Capacity > 0);
  alignas(T) std::byte storage[sizeof(T) * Capacity];
  T *values = nullptr;
  int count = 0;
  bool initialized = false;
};

} // namespace godot
