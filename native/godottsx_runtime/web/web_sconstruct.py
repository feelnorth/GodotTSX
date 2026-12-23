#!/usr/bin/env python
import os
import sys

build_scons_dir = os.path.join("build", "scons")
for required_helper in (
    "output_paths.py",
    "verify_godot_cpp_checkout.py",
):
    required_helper_path = os.path.join(build_scons_dir, required_helper)
    if not os.path.exists(required_helper_path):
        raise FileNotFoundError(required_helper_path)

if build_scons_dir not in sys.path:
    sys.path.insert(0, build_scons_dir)

from output_paths import (
    runtime_output_path,
    runtime_shared_object_target,
)
from verify_godot_cpp_checkout import verify_godot_cpp_checkout


def configure_web_link_response_file(env, platform_name):
    if str(platform_name) != "web" or os.name != "nt":
        return
    env["SHLINKCOM_POSIX"] = (
        env["SHLINKCOM"]
        .replace("$TARGET", "$TARGET.posix")
        .replace("$SOURCES", "$SOURCES.posix")
    )
    env["SHLINKCOM"] = "${TEMPFILE(SHLINKCOM_POSIX)}"


def is_repo_local_godot_cpp_dir(candidate_path, default_path):
    candidate_exists = os.path.exists(candidate_path)
    default_exists = os.path.exists(default_path)
    if candidate_exists and default_exists:
        return os.path.samefile(candidate_path, default_path)
    return os.path.normcase(os.path.realpath(candidate_path)) == os.path.normcase(
        os.path.realpath(default_path)
    )


default_godot_cpp_dir = os.path.normpath(os.path.join("..", "..", ".tools", "godot-cpp"))
godot_cpp_dir = ARGUMENTS.get("godot_cpp_dir", os.environ.get("GODOT_CPP_DIR", default_godot_cpp_dir))
if is_repo_local_godot_cpp_dir(godot_cpp_dir, default_godot_cpp_dir):
    godot_cpp_lock_path = os.path.normpath(
        os.path.join("..", "..", "third_party", "godot-cpp-patches", "godot-cpp-lock.json")
    )
    verify_godot_cpp_checkout(godot_cpp_dir, godot_cpp_lock_path)

ARGUMENTS["platform"] = "web"
if "threads" not in ARGUMENTS:
    ARGUMENTS["threads"] = "no"
runtime_object_root = ARGUMENTS.pop("runtime_object_root", "")
project_aot_cpp = ARGUMENTS.pop("project_aot_cpp", "")
output_wasm_path = ARGUMENTS.pop("output_wasm_path", "")

def resolve_canonical_path(path_value):
    return os.path.realpath(os.path.abspath(path_value))


def is_subpath_of(child_path, parent_path):
    try:
        return os.path.commonpath([
            os.path.normcase(child_path),
            os.path.normcase(parent_path),
        ]) == os.path.normcase(parent_path)
    except ValueError:
        return False


def has_user_prefix_map_flags(env):
    prefixes = ("-ffile-prefix-map=", "-fmacro-prefix-map=", "-fdebug-prefix-map=")
    for key in ("CCFLAGS", "CXXFLAGS", "CFLAGS"):
        for item in env.get(key, []):
            if any(str(item).startswith(prefix) for prefix in prefixes):
                return True
    for env_key in ("CFLAGS", "CXXFLAGS", "EMCC_CFLAGS"):
        raw = str(env.get("ENV", {}).get(env_key, "") or os.environ.get(env_key, ""))
        if any(prefix in raw for prefix in prefixes):
            return True
    return False


def configure_web_source_path_prefix_map(env, repo_root, godot_cpp_root, extra_mappings=()):
    if not extra_mappings and has_user_prefix_map_flags(env):
        return
    repo_real = resolve_canonical_path(repo_root)
    mappings = [(repo_real, ".")]
    seen_norm = {os.path.normcase(repo_real)}
    if godot_cpp_root:
        godot_cpp_real = resolve_canonical_path(godot_cpp_root)
        if not is_subpath_of(godot_cpp_real, repo_real) and os.path.normcase(godot_cpp_real) not in seen_norm:
            mappings.append((godot_cpp_real, "godot-cpp"))
            seen_norm.add(os.path.normcase(godot_cpp_real))
    for raw_root, virtual_prefix in extra_mappings:
        if not raw_root:
            continue
        root_real = resolve_canonical_path(raw_root)
        if not is_subpath_of(root_real, repo_real) and os.path.normcase(root_real) not in seen_norm:
            mappings.append((root_real, virtual_prefix))
            seen_norm.add(os.path.normcase(root_real))

    prefix_flags = []
    for src_root, dst_prefix in mappings:
        posix_root = src_root.replace("\\", "/")
        prefix_flags.append(f"-ffile-prefix-map={posix_root}={dst_prefix}")
        if os.name == "nt" and src_root != posix_root:
            prefix_flags.append(f"-ffile-prefix-map={src_root}={dst_prefix}")
    if prefix_flags:
        env.AppendUnique(CCFLAGS=prefix_flags)


repo_root_dir = resolve_canonical_path(os.path.join("..", ".."))
godot_cpp_env = Environment(tools=["default"], PLATFORM="")
configure_web_source_path_prefix_map(godot_cpp_env, repo_root_dir, godot_cpp_dir)
Export(env=godot_cpp_env)
base_env = SConscript(os.path.join(godot_cpp_dir, "SConstruct"))
env = base_env.Clone()
env["SHLIBPREFIX"] = ""

web_response_link_sources = []
if os.name == "nt":
    web_response_link_sources = list(env.get("LIBS", []))
    env["LIBS"] = []
    env["_LIBFLAGS"] = " ".join(
        '"{}"'.format(str(value).replace("\\", "/"))
        for value in web_response_link_sources
    )
configure_web_link_response_file(env, "web")

platform_name = "web"
arch_name = ARGUMENTS.get("arch", env.get("arch", "wasm32"))
target_name = ARGUMENTS.get("target", env.get("target", "template_release"))

env.Append(CPPPATH=[
    os.path.abspath(os.path.join(godot_cpp_dir, "include")),
    os.path.abspath(os.path.join(godot_cpp_dir, "gen", "include")),
    "include",
    "include/godottsx",
    "core",
    "godot",
    "backends/v8",
    "backends/quickjs",
    "backends/javascriptcore",
    "third_party/quickjs-ng",
    "web",
])


def replace_flags(env, key, old_flags, new_flags):
    existing = list(env.get(key, []))
    old_set = set(old_flags)
    env[key] = [flag for flag in existing if str(flag) not in old_set]
    if new_flags:
        env.Append(**{key: new_flags})


replace_flags(env, "CXXFLAGS", ["-std=gnu++17", "-std=c++17"], ["-std=c++20"])
for flag_key in ("CCFLAGS", "CXXFLAGS", "LINKFLAGS"):
    replace_flags(env, flag_key, ["-O3", "-O2"], ["-Oz"])
for flag_key in ("CCFLAGS", "LINKFLAGS"):
    replace_flags(env, flag_key, ["-sSIDE_MODULE=1"], ["-sSIDE_MODULE=2"])
    replace_flags(
        env,
        flag_key,
        ["-sSUPPORT_LONGJMP='wasm'", '-sSUPPORT_LONGJMP="wasm"', "-sSUPPORT_LONGJMP=wasm"],
        ["-sSUPPORT_LONGJMP='emscripten'"],
    )

base_exported_functions = [
    "_godottsx_runtime_library_init",
    "_godottsx_typed_abi_version",
    "_godottsx_typed_abi_capabilities",
    "_godottsx_typed_abi_runtime_id",
    "_godottsx_typed_abi_alloc",
    "_godottsx_typed_abi_free",
    "_godottsx_typed_abi_dispatch_v2",
    "_godottsx_typed_abi_resume_v2",
    "_godottsx_typed_abi_discard_v2",
    "_godottsx_typed_container_batch_read",
    "_godottsx_typed_container_batch_write",
    "_godottsx_hotupdate_tvm_reset",
    "_godottsx_hotupdate_tvm_load_raw",
    "_godottsx_hotupdate_tvm_bind_instance",
    "_godottsx_hotupdate_tvm_fields_ptr",
    "_godottsx_hotupdate_tvm_call_f64",
    "_godottsx_hotupdate_tvm_call_buf",
    "_godottsx_hotupdate_tvm_tick_batch",
    "_godottsx_hotupdate_tvm_last_trap",
]
if project_aot_cpp:
    base_exported_functions.extend([
        "_jb_wasm_init",
        "_jb_wasm_arena_reset",
        "_jb_wasm_arena_alloc",
        "_jb_wasm_dispatch",
        "_jb_wasm_parallel_range",
    ])

env.Append(
    LINKFLAGS=[
        "-Wl,--strip-debug",
        "-sEXPORTED_FUNCTIONS=[" + ",".join(f"'{fn}'" for fn in base_exported_functions) + "]",
        *[f"-Wl,--export={fn[1:]}" for fn in base_exported_functions],
    ]
)

env.Append(CPPDEFINES=[
    ("GODOTTSX_RUNTIME_VARIANT_V8", 0),
    ("GODOTTSX_ENABLE_TEST_PROBES", 0),
    ("GODOTTSX_DIRECT_GDEXTENSION_CALL", 0),
    ("GODOTTSX_NATIVE_VARIANT_VALUE_FAST", 0),
])

WEB_SLIM_SOURCES = [
    "core/godottsx_runtime.cpp",
    "core/godottsx_bundle_crypto.cpp",
    "core/godottsx_ed25519.cpp",
    "core/godottsx_engine_object_host_client.cpp",
    "core/godottsx_engine_typed_host_client.cpp",
    "core/godottsx_native_class_registry.cpp",
    "core/godottsx_native_method_kernel.cpp",
    "core/godottsx_native_variant_arena.cpp",
    "core/godottsx_typed_call_frame.cpp",
    "core/godottsx_variant_cell_store.cpp",
    "core/godottsx_typed_return.cpp",
    "core/godottsx_typed_class_id.cpp",
    "core/godottsx_typed_binding_registry.cpp",
    "core/godottsx_typed_handles.cpp",
    "core/godottsx_typed_value_codec.cpp",
    "core/godottsx_complex_variant_codec.cpp",
    "core/godottsx_runtime_payload_store.cpp",
    "core/native_godot_variant_codec.cpp",
    "core/unsupported_native_runtime_backend.cpp",
    "generated/godot_builtin_method_bindings.cpp",
    "godot/register_types.cpp",
    "godot/godottsx_script.cpp",
    "godot/godottsx_script_instance.cpp",
    "godot/godottsx_script_language.cpp",
    "godot/godottsx_script_metadata.cpp",
    "godot/godottsx_script_resource_loader.cpp",
    "godot/godottsx_script_resource_saver.cpp",
    "backends/v8/v8_runtime.cpp",
    "backends/v8/v8_fast_console.cpp",
    "backends/v8/v8_inspector_debug.cpp",
    "backends/javascriptcore/javascriptcore_runtime.cpp",
    "backends/javascriptcore/javascriptcore_worker_pool.cpp",
    "web/godottsx_typed_abi_v2.cpp",
    "web/web_compact_bindings.cpp",
]

shared_objects = [
    env.SharedObject(
        target=runtime_shared_object_target(
            platform_name,
            target_name,
            arch_name,
            "web-slim",
            source,
            runtime_object_root,
            env.subst("$SHOBJSUFFIX") or env.subst("$OBJSUFFIX"),
            env,
        ),
        source=source,
    )
    for source in WEB_SLIM_SOURCES
]

tvm_simd_env = env.Clone()
replace_flags(tvm_simd_env, "CXXFLAGS", ["-Oz"], ["-O3", "-msimd128"])
shared_objects.append(
    tvm_simd_env.SharedObject(
        target=runtime_shared_object_target(
            platform_name,
            target_name,
            arch_name,
            "web-slim",
            "web/web_hotupdate_tvm_bridge.cpp",
            runtime_object_root,
            tvm_simd_env.subst("$SHOBJSUFFIX") or tvm_simd_env.subst("$OBJSUFFIX"),
            tvm_simd_env,
        ),
        source="web/web_hotupdate_tvm_bridge.cpp",
    )
)

if project_aot_cpp:
    aot_env = env.Clone()
    configure_web_source_path_prefix_map(
        aot_env,
        repo_root_dir,
        godot_cpp_dir,
        extra_mappings=((os.path.dirname(os.path.abspath(project_aot_cpp)), "project_aot"),),
    )
    replace_flags(aot_env, "CXXFLAGS", ["-Oz"], ["-O3", "-msimd128"])
    aot_obj_path = os.path.splitext(os.path.abspath(project_aot_cpp))[0] + (
        aot_env.subst("$SHOBJSUFFIX") or aot_env.subst("$OBJSUFFIX") or ".o"
    )
    shared_objects.append(aot_env.SharedObject(target=aot_obj_path, source=os.path.abspath(project_aot_cpp)))

target_wasm = (
    os.path.abspath(output_wasm_path)
    if output_wasm_path
    else runtime_output_path(
        platform_name,
        arch_name,
        target_name,
        "",
        env,
        False,
        "compact",
        False,
        False,
    )
)

library = env.SharedLibrary(
    target=target_wasm,
    source=shared_objects,
)

if web_response_link_sources:
    env.Depends(library, web_response_link_sources)

canonicalize_wasm_tool = os.path.normpath(
    os.path.join("..", "..", "tools", "web-wasm-side-module-abi", "canonicalize-side-module-wasm.cjs")
)
env.AddPostAction(library, Action(f'node "{canonicalize_wasm_tool}" --file "$TARGET"'))

Default(library)
