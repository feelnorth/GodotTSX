QUICKJS_DIR = "third_party/quickjs-ng"

CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/jsbradge_typed_call_frame.cpp",
    "core/jsbradge_typed_return.cpp",
    "core/jsbradge_typed_class_id.cpp",
    "core/jsbradge_typed_binding_registry.cpp",
    "core/jsbradge_typed_handles.cpp",
    "core/jsbradge_typed_value_codec.cpp",
    "core/jsbradge_complex_variant_codec.cpp",
    "core/jsbradge_generic_binding_registry.cpp",
    "core/jsbradge_generic_variant_codec.cpp",
    "generated/godot_typed_bindings.cpp",
    "generated/godot_generic_bindings.cpp",
    "generated/godot_ptrcall_bindings.cpp",
    "generated/godot_builtin_method_bindings.cpp",
    "core/native_godot_object_store.cpp",
    "core/native_godot_variant_codec.cpp",
    "core/unsupported_native_runtime_backend.cpp",
]

GODOT_SOURCES = [
    "godot/register_types.cpp",
    "godot/jsbradge_script.cpp",
    "godot/jsbradge_script_instance.cpp",
    "godot/jsbradge_script_language.cpp",
    "godot/jsbradge_script_metadata.cpp",
    "godot/jsbradge_script_resource_loader.cpp",
    "godot/jsbradge_script_resource_saver.cpp",
]

BACKEND_SOURCES = [
    "backends/quickjs/quickjs_runtime.cpp",
    "backends/quickjs/quickjs_typed_bindings.cpp",
    "backends/v8/v8_runtime.cpp",
    "backends/v8/v8_typed_bindings.cpp",
    "backends/javascriptcore/javascriptcore_runtime.cpp",
    "backends/javascriptcore/javascriptcore_typed_bindings.cpp",
]

QUICKJS_THIRD_PARTY_SOURCES = [
    f"{QUICKJS_DIR}/quickjs.c",
    f"{QUICKJS_DIR}/libregexp.c",
    f"{QUICKJS_DIR}/libunicode.c",
    f"{QUICKJS_DIR}/dtoa.c",
]


def get_runtime_sources():
    return CORE_SOURCES + GODOT_SOURCES + BACKEND_SOURCES + QUICKJS_THIRD_PARTY_SOURCES


def get_include_dirs():
    return [
        "include",
        "include/jsbradge",
        "core",
        "godot",
        "backends/quickjs",
        "backends/v8",
        "backends/javascriptcore",
        QUICKJS_DIR,
    ]
