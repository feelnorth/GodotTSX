#include "web_direct_lifecycle.h"

#include <godot_cpp/variant/char_string.hpp>

#include <emscripten/emscripten.h>

#include <unordered_map>
#include <vector>

extern "C" {

EM_JS(void, jsbradge_em_bind_slot_utf8, (int32_t slot_id, const char *ptr, int32_t len), {
  var g = typeof globalThis !== "undefined" ? globalThis : self;
  if (typeof g.__jsbradgeWebDirectBindSlotUtf8 === "function") {
    g.__jsbradgeWebDirectBindSlotUtf8(slot_id | 0, HEAPU8, ptr >>> 0, len | 0);
  }
});

EM_JS(void, jsbradge_em_unbind_slot, (int32_t slot_id), {
  var g = typeof globalThis !== "undefined" ? globalThis : self;
  if (typeof g.__jsbradgeWebDirectUnbindSlot === "function") {
    g.__jsbradgeWebDirectUnbindSlot(slot_id | 0);
  }
});

EM_JS(int32_t, jsbradge_em_direct_tick, (int32_t slot_id, int32_t method_id, double delta), {
  var g = typeof globalThis !== "undefined" ? globalThis : self;
  if (typeof g.__jsbradgeWebDirectTick === "function") {
    return g.__jsbradgeWebDirectTick(slot_id | 0, method_id | 0, delta) | 0;
  }
  return 0;
});

EM_JS(
    int32_t,
    jsbradge_em_direct_start,
    (int32_t slot_id,
     const char *handle_ptr,
     int32_t handle_len,
     const char *class_ptr,
     int32_t class_len,
     uint32_t obj_class_id,
     uint32_t obj_lo,
     uint32_t obj_hi),
    {
      var g = typeof globalThis !== "undefined" ? globalThis : self;
      if (typeof g.__jsbradgeWebDirectStart === "function") {
        return (
            g.__jsbradgeWebDirectStart(
                slot_id | 0,
                HEAPU8,
                handle_ptr >>> 0,
                handle_len | 0,
                class_ptr >>> 0,
                class_len | 0,
                obj_class_id >>> 0,
                obj_lo >>> 0,
                obj_hi >>> 0) |
            0);
      }
      return 0;
    });

EM_JS(int32_t, jsbradge_em_direct_enter_tree, (int32_t slot_id), {
  var g = typeof globalThis !== "undefined" ? globalThis : self;
  if (typeof g.__jsbradgeWebDirectEnterTree === "function") {
    return g.__jsbradgeWebDirectEnterTree(slot_id | 0) | 0;
  }
  return 0;
});

EM_JS(int32_t, jsbradge_em_direct_exit_tree, (int32_t slot_id), {
  var g = typeof globalThis !== "undefined" ? globalThis : self;
  if (typeof g.__jsbradgeWebDirectExitTree === "function") {
    return g.__jsbradgeWebDirectExitTree(slot_id | 0) | 0;
  }
  return 0;
});

EM_JS(int32_t, jsbradge_em_direct_destroy, (int32_t slot_id), {
  var g = typeof globalThis !== "undefined" ? globalThis : self;
  if (typeof g.__jsbradgeWebDirectDestroy === "function") {
    return g.__jsbradgeWebDirectDestroy(slot_id | 0) | 0;
  }
  return 0;
});

EM_JS(int32_t, jsbradge_em_emit_event_utf8, (const char *ptr, int32_t len), {
  var g = typeof globalThis !== "undefined" ? globalThis : self;
  if (typeof g.__jsbradgeReceiveGodotEventUtf8 === "function") {
    g.__jsbradgeReceiveGodotEventUtf8(HEAPU8, ptr >>> 0, len | 0);
    return 1;
  }
  return 0;
});

} // extern "C"

namespace godot {

namespace {

std::unordered_map<const void *, int32_t> g_instance_slots;
std::vector<int32_t> g_free_slots;
int32_t g_next_slot_id = 1;

int32_t acquire_or_allocate_slot(const void *instance_ptr) {
  const auto existing = g_instance_slots.find(instance_ptr);
  if (existing != g_instance_slots.end() && existing->second > 0) {
    return existing->second;
  }
  int32_t slot_id = 0;
  if (!g_free_slots.empty()) {
    slot_id = g_free_slots.back();
    g_free_slots.pop_back();
  } else {
    slot_id = g_next_slot_id++;
  }
  g_instance_slots[instance_ptr] = slot_id;
  return slot_id;
}

void release_slot_id(const void *instance_ptr, int32_t slot_id) {
  g_instance_slots.erase(instance_ptr);
  if (slot_id > 0) {
    g_free_slots.push_back(slot_id);
  }
}

} // namespace

void jsbradge_web_bind_instance_slot(const void *instance_ptr, const String &handle) {
  if (instance_ptr == nullptr || handle.is_empty()) {
    return;
  }
  const int32_t slot_id = acquire_or_allocate_slot(instance_ptr);
  const CharString utf8 = handle.utf8();
  const char *data = utf8.get_data();
  const int32_t len = static_cast<int32_t>(utf8.length());
  if (data != nullptr && len > 0) {
    jsbradge_em_bind_slot_utf8(slot_id, data, len);
  }
}

void jsbradge_web_unbind_instance_slot(const void *instance_ptr) {
  if (instance_ptr == nullptr) {
    return;
  }
  const auto found = g_instance_slots.find(instance_ptr);
  if (found == g_instance_slots.end()) {
    return;
  }
  const int32_t slot_id = found->second;
  release_slot_id(instance_ptr, slot_id);
  if (slot_id > 0) {
    jsbradge_em_unbind_slot(slot_id);
  }
}

bool jsbradge_web_try_direct_tick(const void *instance_ptr, int32_t method_id, double delta) {
  if (instance_ptr == nullptr) {
    return false;
  }
  const auto found = g_instance_slots.find(instance_ptr);
  if (found == g_instance_slots.end() || found->second <= 0) {
    return false;
  }
  return jsbradge_em_direct_tick(found->second, method_id, delta) != 0;
}

bool jsbradge_web_try_direct_start(
    const void *instance_ptr,
    const String &handle,
    const String &class_name,
    uint32_t typed_class_id,
    uint64_t typed_object_handle) {
  if (instance_ptr == nullptr || handle.is_empty() || class_name.is_empty() || typed_object_handle == 0) {
    return false;
  }
  const int32_t slot_id = acquire_or_allocate_slot(instance_ptr);
  const CharString handle_utf8 = handle.utf8();
  const CharString class_utf8 = class_name.utf8();
  const char *handle_ptr = handle_utf8.get_data();
  const char *class_ptr = class_utf8.get_data();
  const int32_t handle_len = static_cast<int32_t>(handle_utf8.length());
  const int32_t class_len = static_cast<int32_t>(class_utf8.length());
  if (handle_ptr == nullptr || handle_len <= 0 || class_ptr == nullptr || class_len <= 0) {
    release_slot_id(instance_ptr, slot_id);
    return false;
  }
  const int32_t handled = jsbradge_em_direct_start(
      slot_id,
      handle_ptr,
      handle_len,
      class_ptr,
      class_len,
      typed_class_id,
      static_cast<uint32_t>(typed_object_handle),
      static_cast<uint32_t>(typed_object_handle >> 32u));
  if (handled != 0) {
    return true;
  }
  release_slot_id(instance_ptr, slot_id);
  return false;
}

bool jsbradge_web_try_direct_enter_tree(const void *instance_ptr) {
  if (instance_ptr == nullptr) {
    return false;
  }
  const auto found = g_instance_slots.find(instance_ptr);
  if (found == g_instance_slots.end() || found->second <= 0) {
    return false;
  }
  return jsbradge_em_direct_enter_tree(found->second) != 0;
}

bool jsbradge_web_try_direct_exit_tree(const void *instance_ptr) {
  if (instance_ptr == nullptr) {
    return false;
  }
  const auto found = g_instance_slots.find(instance_ptr);
  if (found == g_instance_slots.end() || found->second <= 0) {
    return false;
  }
  return jsbradge_em_direct_exit_tree(found->second) != 0;
}

void jsbradge_web_direct_destroy(const void *instance_ptr) {
  if (instance_ptr == nullptr) {
    return;
  }
  const auto found = g_instance_slots.find(instance_ptr);
  if (found == g_instance_slots.end()) {
    return;
  }
  const int32_t slot_id = found->second;
  release_slot_id(instance_ptr, slot_id);
  if (slot_id > 0) {
    jsbradge_em_direct_destroy(slot_id);
  }
}

bool jsbradge_web_emit_event_utf8(const char *utf8_ptr, int32_t utf8_len) {
  if (utf8_ptr == nullptr || utf8_len <= 0) {
    return false;
  }
  return jsbradge_em_emit_event_utf8(utf8_ptr, utf8_len) != 0;
}

} // namespace godot
