// 独立GDExtension所有权回归：不链接JsBradge，不改变引擎或生产Host。
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <cstring>
#include <cstdint>
#include <utility>
namespace {
constexpr char marker[] = "JsBradge-Dictionary-Move-Ownership-20261021";
struct Count { int blocks = 0; bool complete = false; };
bool matches(const void *p, size_t bytes) {
  __try {
    const auto *h = static_cast<const uint64_t *>(p);
    return h[1] == bytes && h[2] == bytes &&
        std::memcmp(static_cast<const char *>(p) + 24, marker, sizeof(marker)) == 0;
  } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
Count count_blocks(size_t bytes) {
  Count out; HANDLE heap = GetProcessHeap();
  if (!HeapLock(heap)) return out;
  PROCESS_HEAP_ENTRY e{}; unsigned entries = 0; const auto start = GetTickCount64();
  while (HeapWalk(heap, &e)) {
    if ((e.wFlags & PROCESS_HEAP_ENTRY_BUSY) && e.cbData == bytes + 24 && matches(e.lpData, bytes)) ++out.blocks;
    if (++entries > 2000000 || ((entries & 255) == 0 && GetTickCount64() - start > 2000)) break;
  }
  out.complete = GetLastError() == ERROR_NO_MORE_ITEMS;
  HeapUnlock(heap); return out;
}
// 不内联，确保使用实际链接库的operator=，不把模型当真实依赖验证。
__declspec(noinline) void assign_move(godot::Dictionary &a, godot::Dictionary &b) { a = std::move(b); }
__declspec(noinline) void assign_copy(godot::Dictionary &a, const godot::Dictionary &b) { a = b; }
godot::PackedByteArray payload(int64_t bytes) {
  godot::PackedByteArray a; a.resize(bytes); a.fill(0x4d);
  std::memcpy(a.ptrw(), marker, sizeof(marker)); return a;
}
bool check(const godot::Dictionary &a, int64_t bytes, bool typed) {
  if (!a.has("payload")) return false;
  const godot::PackedByteArray p = a["payload"];
  return p.size() == bytes && std::memcmp(p.ptr(), marker, sizeof(marker)) == 0 &&
      (!typed || (a.get_typed_key_builtin() == godot::Variant::STRING &&
                  a.get_typed_value_builtin() == godot::Variant::PACKED_BYTE_ARRAY));
}
bool exercise(int mode, int64_t bytes) {
  using namespace godot;
  Dictionary target;
  if (mode == 2) {
    target["payload"] = payload(bytes);
    for (int i = 0; i < 8; ++i) { assign_move(target, target); if (!check(target, bytes, false)) return false; }
  } else if (mode == 3) {
    target["payload"] = payload(bytes); Dictionary alias(target);
    assign_move(target, alias);
    if (!check(target, bytes, false) || !check(alias, bytes, false)) return false;
  } else {
    for (int i = 0; i < 8; ++i) {
      Dictionary source;
      if (mode == 4) source.set_typed(Variant::STRING, StringName(), Variant(), Variant::PACKED_BYTE_ARRAY, StringName(), Variant());
      source["payload"] = payload(bytes);
      if (mode == 0) assign_copy(target, source); else assign_move(target, source);
      if (!check(target, bytes, mode == 4) || !check(source, bytes, mode == 4)) return false;
    }
    Dictionary empty; assign_move(target, empty);
    if (!target.is_empty() || !empty.is_empty()) return false;
  }
  return true;
}
}
namespace godot {
class JsBradgeDictionaryMoveProbe : public RefCounted {
  GDCLASS(JsBradgeDictionaryMoveProbe, RefCounted)
 protected:
  static void _bind_methods() { ClassDB::bind_method(D_METHOD("run"), &JsBradgeDictionaryMoveProbe::run); }
 public:
  Dictionary run() const {
    Dictionary result; Array rows; bool passed = true;
    for (int mode = 0; mode < 5; ++mode) {
      const int64_t bytes = 1048721 + 4096 * mode;
      const auto before = count_blocks(bytes); const bool semantic = exercise(mode, bytes); const auto after = count_blocks(bytes);
      Dictionary row; row["mode"] = mode; row["semantic"] = semantic;
      row["beforeBlocks"] = before.blocks; row["afterBlocks"] = after.blocks;
      row["heapComplete"] = before.complete && after.complete;
      passed = passed && semantic && before.complete && after.complete && before.blocks == 0 && after.blocks == 0;
      rows.push_back(row);
    }
    result["passed"] = passed; result["rows"] = rows; return result;
  }
};
}
void initialize_move_probe(godot::ModuleInitializationLevel level) {
  if (level == godot::MODULE_INITIALIZATION_LEVEL_SCENE) godot::ClassDB::register_class<godot::JsBradgeDictionaryMoveProbe>();
}
void terminate_move_probe(godot::ModuleInitializationLevel) {}
extern "C" GDExtensionBool GDE_EXPORT jsbradge_dictionary_move_probe_library_init(
    GDExtensionInterfaceGetProcAddress proc, GDExtensionClassLibraryPtr library, GDExtensionInitialization *initialization) {
  godot::GDExtensionBinding::InitObject init(proc, library, initialization);
  init.register_initializer(initialize_move_probe); init.register_terminator(terminate_move_probe);
  init.set_minimum_library_initialization_level(godot::MODULE_INITIALIZATION_LEVEL_SCENE); return init.init();
}
