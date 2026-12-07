#pragma once

#include "godottsx_build_config.h"
#include "godottsx_engine_object_host_abi.h"

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/variant/dictionary.hpp>

#include <cstdint>

namespace godot {

struct GodotTSXEngineObjectHostClientSnapshot {
  bool available = false;
  bool abi_valid = false;
  uint64_t capabilities = 0;
  uint32_t godot_version_major = 0;
  uint32_t godot_version_minor = 0;
  uint32_t godot_version_patch = 0;
};

const GodotTSXObjectHostV1 *godottsx_engine_object_host();
GodotTSXEngineObjectHostClientSnapshot
godottsx_engine_object_host_client_snapshot();

#if GODOTTSX_ENABLE_TEST_PROBES
Dictionary godottsx_run_engine_object_host_probe(
    Object *external_object,
    const Ref<RefCounted> &external_refcounted);
#endif

} // namespace godot
