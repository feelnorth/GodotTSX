import os

QUICKJS_DIR = "third_party/quickjs-ng"


def _discover_generated_typed_binding_shards():
    runtime_root = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
    gen_dir = os.path.join(runtime_root, "generated")
    if os.path.isdir(gen_dir):
        shards = sorted(
            f"generated/{name}"
            for name in os.listdir(gen_dir)
            if name.startswith("godot_typed_bindings_shard_") and name.endswith(".cpp")
        )
        if shards:
            return shards
    return [
        f"generated/godot_typed_bindings_shard_{index:03d}.cpp"
        for index in range(20)
    ]


GENERATED_TYPED_BINDING_SOURCES = [
    "generated/godot_typed_bindings.cpp",
    *_discover_generated_typed_binding_shards(),
]

CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/jsbradge_bundle_crypto.cpp",
    "core/jsbradge_engine_object_host_client.cpp",
    "core/jsbradge_engine_typed_host_client.cpp",
    "core/jsbradge_native_method_kernel.cpp",
    "core/jsbradge_native_variant_arena.cpp",
    "core/jsbradge_typed_call_frame.cpp",
    "core/jsbradge_variant_cell_store.cpp",
    "core/jsbradge_typed_return.cpp",
    "core/jsbradge_typed_class_id.cpp",
    "core/jsbradge_typed_binding_registry.cpp",
    "core/jsbradge_typed_handles.cpp",
    "core/jsbradge_typed_value_codec.cpp",
    "core/jsbradge_complex_variant_codec.cpp",
    *GENERATED_TYPED_BINDING_SOURCES,
    "generated/godot_v8_fast_bindings.cpp",
    "generated/godot_native_method_plans.cpp",
    "generated/godot_ptrcall_bindings.cpp",
    "generated/godot_builtin_method_bindings.cpp",
    "core/jsbradge_runtime_payload_store.cpp",
    "core/native_godot_variant_codec.cpp",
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

V8_BACKEND_SOURCES = [
    "backends/v8/v8_runtime.cpp",
    "backends/v8/v8_fast_vector_bridge.cpp",
    "backends/v8/v8_protected_bytecode.cpp",
    "backends/v8/v8_worker_pool.cpp",
    "backends/v8/v8_lifecycle_dispatch.cpp",
    "backends/v8/v8_fast_console.cpp",
    "backends/v8/v8_inspector_debug.cpp",
    "backends/v8/v8_cdp_server.cpp",
    "backends/v8/v8_native_variant_container_methods.cpp",
    "backends/v8/v8_native_variant_wrapper.cpp",
    "backends/v8/v8_string_conversion.cpp",
    "backends/v8/v8_typed_object_arena.cpp",
    "backends/v8/v8_typed_bindings.cpp",
]

PORTABLE_BACKEND_SOURCES = [
    "backends/quickjs/quickjs_runtime.cpp",
    "backends/quickjs/quickjs_typed_bindings.cpp",
    *V8_BACKEND_SOURCES,
    "backends/javascriptcore/javascriptcore_runtime.cpp",
    "backends/javascriptcore/javascriptcore_typed_bindings.cpp",
    "backends/javascriptcore/javascriptcore_worker_pool.cpp",
]

QUICKJS_THIRD_PARTY_SOURCES = [
    f"{QUICKJS_DIR}/quickjs.c",
    f"{QUICKJS_DIR}/libregexp.c",
    f"{QUICKJS_DIR}/libunicode.c",
    f"{QUICKJS_DIR}/dtoa.c",
]


def get_runtime_sources(runtime_variant, platform_name):
    if str(runtime_variant) == "v8":
        public_sources = ([
            "core/jsbradge_public_object_api.cpp",
            "core/jsbradge_public_typed_api.cpp",
        ] if str(platform_name) in ("windows", "android") else [])
        return CORE_SOURCES + GODOT_SOURCES + V8_BACKEND_SOURCES + public_sources
    sources = (
        CORE_SOURCES
        + ["core/unsupported_native_runtime_backend.cpp"]
        + GODOT_SOURCES
        + PORTABLE_BACKEND_SOURCES
        + QUICKJS_THIRD_PARTY_SOURCES
    )
    if str(platform_name) == "web":
        sources.append("web/jsbradge_typed_abi_v2.cpp")
    return sources


def get_include_dirs(runtime_variant, platform_name):
    include_dirs = [
        "include",
        "include/jsbradge",
        "core",
        "godot",
        "backends/v8",
    ]
    if str(runtime_variant) != "v8":
        include_dirs.extend([
            "backends/quickjs",
            "backends/javascriptcore",
            QUICKJS_DIR,
        ])
    if str(platform_name) == "web":
        include_dirs.append("web")
    return include_dirs
