#!/usr/bin/env python
import os
import sys

build_scons_dir = os.path.join("build", "scons")
for required_helper in (
    "verify_godot_cpp_checkout.py",
):
    required_helper_path = os.path.join(build_scons_dir, required_helper)
    if not os.path.exists(required_helper_path):
        raise FileNotFoundError(required_helper_path)

if build_scons_dir not in sys.path:
    sys.path.insert(0, build_scons_dir)

from verify_godot_cpp_checkout import verify_godot_cpp_checkout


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
ARGUMENTS["arch"] = "wasm32"
ARGUMENTS["target"] = "template_release"
ARGUMENTS["threads"] = "no"
ARGUMENTS["optimize"] = "size"
ARGUMENTS["lto"] = "thin"
ARGUMENTS["use_hot_reload"] = "no"
ARGUMENTS["build_library"] = "no"
ARGUMENTS["debug_symbols"] = "no"

default_out_dir = os.path.normpath(os.path.join("..", "..", ".generated-checks", "web-static-runtime"))
out_dir = os.path.abspath(ARGUMENTS.pop("static_out_dir", os.environ.get("GODOTTSX_WEB_STATIC_OUT_DIR", default_out_dir)))
coloc_direct_ptrcall_arg = str(
    ARGUMENTS.pop("coloc_direct_ptrcall", os.environ.get("GODOTTSX_COLOCATED_DIRECT_PTRCALL", "1"))
).strip().lower()
coloc_direct_ptrcall_val = 1 if coloc_direct_ptrcall_arg in ("1", "yes", "true", "on") else 0
coloc_qjs_fast_path_arg = str(
    ARGUMENTS.pop("coloc_qjs_fast_path", os.environ.get("GODOTTSX_COLOCATED_QJS_FAST_PATH", "1"))
).strip().lower()
coloc_qjs_fast_path_val = 1 if coloc_qjs_fast_path_arg in ("1", "yes", "true", "on") else 0
p3_diag_counters_arg = str(
    ARGUMENTS.pop("p3_diag_counters", os.environ.get("GODOTTSX_P3_DIAG_COUNTERS", "0"))
).strip().lower()
p3_diag_counters_val = 1 if p3_diag_counters_arg in ("1", "yes", "true", "on") else 0
coloc_qjs_numeric_emit_arg = str(
    ARGUMENTS.pop("coloc_qjs_numeric_emit", os.environ.get("GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT", "1"))
).strip().lower()
coloc_qjs_numeric_emit_val = 1 if coloc_qjs_numeric_emit_arg in ("1", "yes", "true", "on") else 0
obj_dir = os.path.join(out_dir, "obj")
os.makedirs(obj_dir, exist_ok=True)

godot_cpp_env = Environment(tools=["default"], PLATFORM="")
Export(env=godot_cpp_env)
base_env = SConscript(os.path.join(godot_cpp_dir, "SConstruct"))


def remove_matching_flags(env, key, blocked_prefixes_or_values):
    existing = list(env.get(key, []))
    filtered = []
    for flag in existing:
        text = str(flag)
        if any(text == item or text.startswith(item) for item in blocked_prefixes_or_values):
            continue
        filtered.append(flag)
    env[key] = filtered


def replace_flags(env, key, old_flags, new_flags):
    existing = list(env.get(key, []))
    old_set = set(old_flags)
    env[key] = [flag for flag in existing if str(flag) not in old_set]
    if new_flags:
        env.AppendUnique(**{key: new_flags})


static_env = base_env.Clone()
static_env["ENV"] = os.environ.copy()
if "${TEMPFILE" not in str(static_env.get("ARCOM", "")):
    static_env["ARCOM_POSIX"] = (
        static_env["ARCOM"]
        .replace("$TARGET", "$TARGET.posix")
        .replace("$SOURCES", "$SOURCES.posix")
    )
    static_env["ARCOM"] = "${TEMPFILE(ARCOM_POSIX)}"

for key in ("CCFLAGS", "CXXFLAGS", "LINKFLAGS"):
    remove_matching_flags(
        static_env,
        key,
        (
            "-sSIDE_MODULE",
            "-fPIC",
            "-shared",
            "-sWASM_BIGINT",
            "-sSUPPORT_LONGJMP",
            "-O3",
            "-O2",
            "-Os",
        ),
    )
    static_env.AppendUnique(**{key: ["-Oz", "-sSUPPORT_LONGJMP='emscripten'"]})

static_env.AppendUnique(CCFLAGS=["-msimd128"])

godot_cpp_abs = os.path.abspath(godot_cpp_dir)
godot_cpp_sources = (
    sorted(static_env.Glob(os.path.join(godot_cpp_abs, "src", "*.cpp")))
    + sorted(static_env.Glob(os.path.join(godot_cpp_abs, "src", "classes", "*.cpp")))
    + sorted(static_env.Glob(os.path.join(godot_cpp_abs, "src", "core", "*.cpp")))
    + sorted(static_env.Glob(os.path.join(godot_cpp_abs, "src", "variant", "*.cpp")))
    + sorted(static_env.Glob(os.path.join(godot_cpp_abs, "gen", "src", "*.cpp")))
    + sorted(static_env.Glob(os.path.join(godot_cpp_abs, "gen", "src", "classes", "*.cpp")))
    + sorted(static_env.Glob(os.path.join(godot_cpp_abs, "gen", "src", "core", "*.cpp")))
    + sorted(static_env.Glob(os.path.join(godot_cpp_abs, "gen", "src", "variant", "*.cpp")))
)
if not godot_cpp_sources:
    raise RuntimeError(f"No godot-cpp C++ sources found under {godot_cpp_abs}.")

godot_cpp_objs = []
for src_node in godot_cpp_sources:
    src_abs = src_node.get_abspath()
    rel = os.path.relpath(src_abs, godot_cpp_abs)
    obj_target = os.path.join(obj_dir, "godot_cpp", rel + ".o")
    godot_cpp_objs.extend(static_env.StaticObject(target=obj_target, source=src_node))

godot_cpp_lib = static_env.StaticLibrary(
    target=os.path.join(out_dir, "libgodot_cpp_web_static.a"),
    source=godot_cpp_objs,
)

runtime_env = static_env.Clone()
replace_flags(runtime_env, "CXXFLAGS", ["-std=gnu++17", "-std=c++17"], ["-std=c++20"])
runtime_env.Append(
    CPPPATH=[
        os.path.join(godot_cpp_abs, "include"),
        os.path.join(godot_cpp_abs, "gen", "include"),
        ".",
        "include",
        "include/godottsx",
        "core",
        "godot",
        "backends/v8",
        "backends/quickjs",
        "backends/javascriptcore",
        "third_party/quickjs-ng",
        "../godottsx_hotupdate_vm",
        "web",
    ]
)
runtime_env.Append(
    CPPDEFINES=[
        ("GODOTTSX_RUNTIME_VARIANT_V8", 0),
        ("GODOTTSX_ENABLE_TEST_PROBES", 0),
        ("GODOTTSX_SHIPPING", 0),
        ("GODOTTSX_DIRECT_GDEXTENSION_CALL", 0),
        ("GODOTTSX_NATIVE_VARIANT_VALUE_FAST", 0),
        ("GODOTTSX_WEB_DIRECT_LIFECYCLE", 1),
        ("GODOTTSX_COLOCATED_HOTUPDATE_VM", 1),
        ("GODOTTSX_P3_DIAG_COUNTERS", p3_diag_counters_val),
    ]
)


def apply_exact_replacements(text, src_rel, replacements):
    updated = text
    for old, new in replacements:
        count = updated.count(old)
        if count != 1:
            raise RuntimeError(
                f"Web static overlay anchor mismatch in {src_rel}: expected 1 match, got {count} for snippet: {old[:100]!r}"
            )
        updated = updated.replace(old, new, 1)
    return updated


def write_web_overlay_source(src_rel, gen_dir, replacements):
    with open(src_rel, "r", encoding="utf-8") as fp:
        original = fp.read()
    patched = apply_exact_replacements(original, src_rel, replacements)
    os.makedirs(gen_dir, exist_ok=True)
    out_path = os.path.join(gen_dir, os.path.basename(src_rel))
    existing = None
    if os.path.exists(out_path):
        with open(out_path, "r", encoding="utf-8") as fp:
            existing = fp.read()
    if existing != patched:
        with open(out_path, "w", encoding="utf-8", newline="\n") as fp:
            fp.write(patched)
    return out_path


gen_src_dir = os.path.join(out_dir, "gen_src")

web_runtime_overlay = write_web_overlay_source(
    "core/godottsx_runtime.cpp",
    gen_src_dir,
    [
        (
            '#include "../generated/godot_typed_binding_ids.h"\n'
            '#include "../generated/godot_builtin_method_bindings.h"\n'
            '#include "../generated/godot_ptrcall_bindings.h"\n'
            '#include "../generated/godot_typed_bindings.h"\n'
            "#if defined(WEB_ENABLED)\n"
            '#include "../web/godottsx_typed_abi_v2.h"\n'
            "#if defined(GODOTTSX_WEB_DIRECT_LIFECYCLE)\n"
            '#include "../web/web_direct_lifecycle.h"\n'
            "#endif\n"
            "#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)\n"
            '#include "../web/web_colocated_hotupdate_bridge.h"\n'
            "#endif\n"
            "#endif",
            '#include "generated/godot_typed_binding_ids.h"\n'
            '#include "generated/godot_builtin_method_bindings.h"\n'
            '#include "generated/godot_ptrcall_bindings.h"\n'
            '#include "generated/godot_typed_bindings.h"\n'
            "#if defined(WEB_ENABLED)\n"
            '#include "web/godottsx_typed_abi_v2.h"\n'
            "#if defined(GODOTTSX_WEB_DIRECT_LIFECYCLE)\n"
            '#include "web/web_direct_lifecycle.h"\n'
            "#endif\n"
            "#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)\n"
            '#include "web/web_colocated_hotupdate_bridge.h"\n'
            "#endif\n"
            "#endif",
        ),
    ],
)

web_script_instance_overlay = write_web_overlay_source(
    "godot/godottsx_script_instance.cpp",
    gen_src_dir,
    [
        (
            '#include "godottsx_typed_class_id.h"',
            '#include "godottsx_typed_class_id.h"\n#include "web_direct_lifecycle.h"',
        ),
        (
            "#else\n"
            "    if (sn_raw_eq(*name, lang->sn_ready) || sn_raw_eq(*name, lang->sn_process) ||\n"
            "        sn_raw_eq(*name, lang->sn_physics_process) || sn_raw_eq(*name, lang->sn_exit_tree)) {\n"
            "      return true;\n"
            "    }\n"
            "#endif",
            "#else\n"
            "    if (sn_raw_eq(*name, lang->sn_process)) {\n"
            "      return instance != nullptr && instance->metadata.has_process_hook;\n"
            "    }\n"
            "    if (sn_raw_eq(*name, lang->sn_physics_process)) {\n"
            "      return instance != nullptr && instance->metadata.has_physics_process_hook;\n"
            "    }\n"
            "    if (sn_raw_eq(*name, lang->sn_ready) || sn_raw_eq(*name, lang->sn_exit_tree)) {\n"
            "      return true;\n"
            "    }\n"
            "#endif",
        ),
        (
            "#else\n"
            '    if (*name == StringName("_ready") || *name == StringName("_process") ||\n'
            '        *name == StringName("_physics_process") || *name == StringName("_exit_tree")) {\n'
            "      return true;\n"
            "    }\n"
            "#endif",
            "#else\n"
            '    if (*name == StringName("_process")) {\n'
            "      return instance != nullptr && instance->metadata.has_process_hook;\n"
            "    }\n"
            '    if (*name == StringName("_physics_process")) {\n'
            "      return instance != nullptr && instance->metadata.has_physics_process_hook;\n"
            "    }\n"
            '    if (*name == StringName("_ready") || *name == StringName("_exit_tree")) {\n'
            "      return true;\n"
            "    }\n"
            "#endif",
        ),
        (
            "                runtime->call_typed_delta_lifecycle_fast(\n"
            "                    instance->optional_handle_or_empty(),\n"
            "                    instance->cached_fast_record,\n"
            "                    2,\n"
            "                    delta,\n"
            "                    instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,\n"
            "                    instance->cold->ascii_handle_len);\n"
            "              }\n"
            "            } else {\n"
            "              instance->cold->last_call_delta = delta;\n"
            "              instance->cold->has_last_call_delta = true;\n"
            "            }\n"
            "          } else {\n"
            "            instance->cold->last_call_delta = delta;\n"
            "            instance->cold->has_last_call_delta = true;\n"
            "          }\n"
            "        }\n"
            "      }\n"
            "#else\n"
            "      const bool ok = true;",
            "                runtime->call_typed_delta_lifecycle_fast(\n"
            "                    instance->optional_handle_or_empty(),\n"
            "                    instance->cached_fast_record,\n"
            "                    2,\n"
            "                    delta,\n"
            "                    instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,\n"
            "                    instance->cold->ascii_handle_len);\n"
            "              }\n"
            "            } else {\n"
            "              instance->cold->last_call_delta = delta;\n"
            "              instance->cold->has_last_call_delta = true;\n"
            "            }\n"
            "          } else {\n"
            "            instance->cold->last_call_delta = delta;\n"
            "            instance->cold->has_last_call_delta = true;\n"
            "          }\n"
            "        }\n"
            "      }\n"
            "#else\n"
            "      const bool ok = instance->metadata.has_process_hook;",
        ),
        (
            "                runtime->call_typed_delta_lifecycle_fast(\n"
            "                    instance->optional_handle_or_empty(),\n"
            "                    instance->cached_fast_record,\n"
            "                    3,\n"
            "                    delta,\n"
            "                    instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,\n"
            "                    instance->cold->ascii_handle_len);\n"
            "              }\n"
            "            } else {\n"
            "              instance->cold->last_call_delta = delta;\n"
            "              instance->cold->has_last_call_delta = true;\n"
            "            }\n"
            "          } else {\n"
            "            instance->cold->last_call_delta = delta;\n"
            "            instance->cold->has_last_call_delta = true;\n"
            "          }\n"
            "        }\n"
            "      }\n"
            "#else\n"
            "      const bool ok = true;",
            "                runtime->call_typed_delta_lifecycle_fast(\n"
            "                    instance->optional_handle_or_empty(),\n"
            "                    instance->cached_fast_record,\n"
            "                    3,\n"
            "                    delta,\n"
            "                    instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,\n"
            "                    instance->cold->ascii_handle_len);\n"
            "              }\n"
            "            } else {\n"
            "              instance->cold->last_call_delta = delta;\n"
            "              instance->cold->has_last_call_delta = true;\n"
            "            }\n"
            "          } else {\n"
            "            instance->cold->last_call_delta = delta;\n"
            "            instance->cold->has_last_call_delta = true;\n"
            "          }\n"
            "        }\n"
            "      }\n"
            "#else\n"
            "      const bool ok = instance->metadata.has_physics_process_hook;",
        ),
        (
            "    case Node::NOTIFICATION_PROCESS: {\n"
            "      if (instance->dispatched_process_in_call) {",
            "    case Node::NOTIFICATION_PROCESS: {\n"
            "      if (!instance->metadata.has_process_hook) {\n"
            "        instance->cold->has_last_call_delta = false;\n"
            "        return;\n"
            "      }\n"
            "      if (instance->dispatched_process_in_call) {",
        ),
        (
            "      runtime->call_typed_delta_lifecycle_compact(instance->ensure_handle(), 2, delta);",
            "      if (godottsx_web_try_direct_tick(instance, 2, delta)) {\n"
            "        return;\n"
            "      }\n"
            "      runtime->call_typed_delta_lifecycle_compact(instance->ensure_handle(), 2, delta);",
        ),
        (
            "    case Node::NOTIFICATION_PHYSICS_PROCESS: {\n"
            "      if (instance->dispatched_physics_process_in_call) {",
            "    case Node::NOTIFICATION_PHYSICS_PROCESS: {\n"
            "      if (!instance->metadata.has_physics_process_hook) {\n"
            "        instance->cold->has_last_call_delta = false;\n"
            "        return;\n"
            "      }\n"
            "      if (instance->dispatched_physics_process_in_call) {",
        ),
        (
            "      runtime->call_typed_delta_lifecycle_compact(instance->ensure_handle(), 3, delta);",
            "      if (godottsx_web_try_direct_tick(instance, 3, delta)) {\n"
            "        return;\n"
            "      }\n"
            "      runtime->call_typed_delta_lifecycle_compact(instance->ensure_handle(), 3, delta);",
        ),
        (
            "    case Node::NOTIFICATION_ENTER_TREE: {\n"
            "      if (instance->runtime_record_registered && !instance->active_in_tree) {\n"
            "        if (GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast()) {\n"
            "          runtime->register_script_instance();\n"
            "          instance->active_in_tree = true;",
            "    case Node::NOTIFICATION_ENTER_TREE: {\n"
            "      if (instance->runtime_record_registered && !instance->active_in_tree) {\n"
            "        if (GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast()) {\n"
            "          runtime->register_script_instance();\n"
            "          instance->active_in_tree = true;\n"
            "          if (!godottsx_web_try_direct_enter_tree(instance)) {\n"
            "            godottsx_web_bind_instance_slot(instance, instance->ensure_handle());\n"
            "            godottsx_web_try_direct_enter_tree(instance);\n"
            "          }",
        ),
        (
            "    payload[\"object\"] = object_ref_result[\"value\"];\n"
            "\n"
            "    Dictionary register_result;\n"
            "#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8\n"
            "    const bool registered_ok = runtime->register_native_ts_instance(payload, register_result);\n"
            "#else\n"
            "    register_result = runtime->register_ts_instance(payload);\n"
            "    const bool registered_ok = bool(Variant(register_result.get(\"ok\", false)));\n"
            "#endif\n"
            "    if (!registered_ok) {\n"
            "      Dictionary cleanup = runtime->unregister_ts_instance(materialized_handle);\n"
            "      record_script_instance_registration_failure(\n"
            "          runtime,\n"
            "          instance,\n"
            "          \"instance-register\",\n"
            "          register_result,\n"
            "          cleanup);\n"
            "      return;\n"
            "    }\n"
            "    instance->runtime_record_registered = true;\n"
            "    if (is_commercial_script(instance)) {\n"
            "      if (instance->script.is_valid()) {\n"
            "        runtime->record_commercial_script_diagnostic(\n"
            "            instance->script->get_commercial_diagnostic_ref());\n"
            "      } else {\n"
            "        Dictionary diagnostic;\n"
            "        diagnostic[\"className\"] = instance->metadata.class_name;\n"
            "        diagnostic[jsb_key_source_path()] = \"\";\n"
            "        diagnostic[jsb_key_manifest_path()] = instance->metadata.bundle_manifest_path;\n"
            "        diagnostic[\"owner\"] = instance->metadata.owner;\n"
            "        runtime->record_commercial_script_diagnostic(diagnostic);\n"
            "      }\n"
            "    }\n"
            "  }\n"
            "\n"
            "  if (!run_ready) return;\n"
            "  if (!instance->active_in_tree) {\n"
            "    runtime->register_script_instance();\n"
            "    instance->active_in_tree = true;\n"
            "  }\n"
            "  instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::READY, nullptr, 0);",
            "    const Dictionary web_obj_ref_dict = object_ref_result[\"value\"];\n"
            "    payload[\"object\"] = web_obj_ref_dict;\n"
            "\n"
            "    Dictionary register_result;\n"
            "#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8\n"
            "    const bool registered_ok = runtime->register_native_ts_instance(payload, register_result);\n"
            "#else\n"
            "    register_result = runtime->register_ts_instance(payload);\n"
            "    const bool registered_ok = bool(Variant(register_result.get(\"ok\", false)));\n"
            "#endif\n"
            "    if (!registered_ok) {\n"
            "      Dictionary cleanup = runtime->unregister_ts_instance(materialized_handle);\n"
            "      record_script_instance_registration_failure(\n"
            "          runtime,\n"
            "          instance,\n"
            "          \"instance-register\",\n"
            "          register_result,\n"
            "          cleanup);\n"
            "      return;\n"
            "    }\n"
            "    instance->runtime_record_registered = true;\n"
            "    if (is_commercial_script(instance)) {\n"
            "      if (instance->script.is_valid()) {\n"
            "        runtime->record_commercial_script_diagnostic(\n"
            "            instance->script->get_commercial_diagnostic_ref());\n"
            "      } else {\n"
            "        Dictionary diagnostic;\n"
            "        diagnostic[\"className\"] = instance->metadata.class_name;\n"
            "        diagnostic[jsb_key_source_path()] = \"\";\n"
            "        diagnostic[jsb_key_manifest_path()] = instance->metadata.bundle_manifest_path;\n"
            "        diagnostic[\"owner\"] = instance->metadata.owner;\n"
            "        runtime->record_commercial_script_diagnostic(diagnostic);\n"
            "      }\n"
            "    }\n"
            "    if (run_ready && !instance->cold->exported_properties) {\n"
            "      if (!instance->active_in_tree) {\n"
            "        runtime->register_script_instance();\n"
            "        instance->active_in_tree = true;\n"
            "      }\n"
            "      const uint32_t web_obj_class_id = static_cast<uint32_t>(int64_t(web_obj_ref_dict.get(\"typedClassId\", 0)));\n"
            "      const int64_t web_obj_handle_i64 = int64_t(web_obj_ref_dict.get(\"typedObjectHandle\", 0));\n"
            "      if (web_obj_handle_i64 > 0 &&\n"
            "          godottsx_web_try_direct_start(\n"
            "              instance,\n"
            "              materialized_handle,\n"
            "              instance->metadata.class_name,\n"
            "              web_obj_class_id,\n"
            "              static_cast<uint64_t>(web_obj_handle_i64))) {\n"
            "        return;\n"
            "      }\n"
            "    }\n"
            "  }\n"
            "\n"
            "  if (!run_ready) return;\n"
            "  if (!instance->active_in_tree) {\n"
            "    runtime->register_script_instance();\n"
            "    instance->active_in_tree = true;\n"
            "  }\n"
            "  instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::READY, nullptr, 0);\n"
            "  if (instance->runtime_record_registered) {\n"
            "    godottsx_web_bind_instance_slot(instance, instance->ensure_handle());\n"
            "  }",
        ),
        (
            "    case Node::NOTIFICATION_EXIT_TREE: {\n"
            "      GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast();\n"
            "      if (instance->runtime_record_registered) {\n"
            "        if (runtime != nullptr) {\n"
            "#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8\n"
            "          if (instance->cached_fast_record == nullptr ||\n"
            "              !runtime->call_typed_exit_tree_cached_fast(instance->cached_fast_record))\n"
            "#endif\n"
            "          {\n"
            "            runtime->call_typed_lifecycle(\n"
            "                instance->optional_handle_or_empty(),\n"
            "                static_cast<uint32_t>(GodotTSXLifecycleMethodId::EXIT_TREE),\n"
            "                nullptr,\n"
            "                0,\n"
            "                instance->cached_fast_record,\n"
            "                instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,\n"
            "                instance->cold->ascii_handle_len);\n"
            "          }\n"
            "        } else {\n"
            "          instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::EXIT_TREE, nullptr, 0);\n"
            "          runtime = instance->resolve_cached_runtime_fast();\n"
            "        }\n"
            "      }",
            "    case Node::NOTIFICATION_EXIT_TREE: {\n"
            "      GodotTSXRuntime *runtime = instance->resolve_cached_runtime_fast();\n"
            "      if (instance->runtime_record_registered && !godottsx_web_try_direct_exit_tree(instance)) {\n"
            "        if (runtime != nullptr) {\n"
            "#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8\n"
            "          if (instance->cached_fast_record == nullptr ||\n"
            "              !runtime->call_typed_exit_tree_cached_fast(instance->cached_fast_record))\n"
            "#endif\n"
            "          {\n"
            "            runtime->call_typed_lifecycle(\n"
            "                instance->optional_handle_or_empty(),\n"
            "                static_cast<uint32_t>(GodotTSXLifecycleMethodId::EXIT_TREE),\n"
            "                nullptr,\n"
            "                0,\n"
            "                instance->cached_fast_record,\n"
            "                instance->cold->ascii_handle_len != 0 ? instance->cold->ascii_handle : nullptr,\n"
            "                instance->cold->ascii_handle_len);\n"
            "          }\n"
            "        } else {\n"
            "          instance->dispatch_typed_lifecycle(GodotTSXLifecycleMethodId::EXIT_TREE, nullptr, 0);\n"
            "          runtime = instance->resolve_cached_runtime_fast();\n"
            "        }\n"
            "      }",
        ),
        (
            "void free_func(GodotTSXScriptInstance *instance) {\n"
            "  if (instance == nullptr) return;\n"
            "  instance->~GodotTSXScriptInstance();\n"
            "  script_instance_slab_pool().release(instance);\n"
            "}",
            "void free_func(GodotTSXScriptInstance *instance) {\n"
            "  if (instance == nullptr) return;\n"
            "  godottsx_web_direct_destroy(instance);\n"
            "  instance->~GodotTSXScriptInstance();\n"
            "  script_instance_slab_pool().release(instance);\n"
            "}",
        ),
    ],
)

web_script_overlay = write_web_overlay_source(
    "godot/godottsx_script.cpp",
    gen_src_dir,
    [
        (
            "#else\n"
            "    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_ready._native_ptr()) ||\n"
            "        m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_process._native_ptr()) ||\n"
            "        m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_physics_process._native_ptr()) ||\n"
            "        m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_exit_tree._native_ptr())) {\n"
            "      return true;\n"
            "    }\n"
            "#endif",
            "#else\n"
            "    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_process._native_ptr())) {\n"
            "      return metadata.has_process_hook;\n"
            "    }\n"
            "    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_physics_process._native_ptr())) {\n"
            "      return metadata.has_physics_process_hook;\n"
            "    }\n"
            "    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_ready._native_ptr()) ||\n"
            "        m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_exit_tree._native_ptr())) {\n"
            "      return true;\n"
            "    }\n"
            "#endif",
        ),
        (
            "#else\n"
            '    if (method == StringName("_ready") || method == StringName("_process") ||\n'
            '        method == StringName("_physics_process") || method == StringName("_exit_tree")) {\n'
            "      return true;\n"
            "    }\n"
            "#endif",
            "#else\n"
            '    if (method == StringName("_process")) return metadata.has_process_hook;\n'
            '    if (method == StringName("_physics_process")) return metadata.has_physics_process_hook;\n'
            '    if (method == StringName("_ready") || method == StringName("_exit_tree")) {\n'
            "      return true;\n"
            "    }\n"
            "#endif",
        ),
    ],
)

WEB_SLIM_SOURCES = [
    ("core/godottsx_runtime.cpp", web_runtime_overlay),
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
    ("godot/godottsx_script.cpp", web_script_overlay),
    ("godot/godottsx_script_instance.cpp", web_script_instance_overlay),
    "godot/godottsx_script_language.cpp",
    "godot/godottsx_script_metadata.cpp",
    "godot/godottsx_script_resource_loader.cpp",
    "godot/godottsx_script_resource_saver.cpp",
    "backends/v8/v8_runtime.cpp",
    "backends/v8/v8_protected_bytecode.cpp",
    "backends/v8/v8_worker_pool.cpp",
    "backends/v8/v8_fast_console.cpp",
    "backends/v8/v8_inspector_debug.cpp",
    "backends/javascriptcore/javascriptcore_runtime.cpp",
    "backends/javascriptcore/javascriptcore_worker_pool.cpp",
    "web/godottsx_typed_abi_v2.cpp",
    "web/web_compact_bindings.cpp",
    "web/web_direct_lifecycle.cpp",
    "web/web_hotupdate_tvm_bridge.cpp",
]

runtime_objs = []
for entry in WEB_SLIM_SOURCES:
    if isinstance(entry, tuple):
        logical_name, source_path = entry
    else:
        logical_name = entry
        source_path = entry
    obj_target = os.path.join(obj_dir, "godottsx", logical_name + ".o")
    runtime_objs.extend(runtime_env.StaticObject(target=obj_target, source=source_path))

# P1 Colocated QuickJS-ng (-O2, QJS_DISABLE_PARSER=1) compiled as native wasm32 objects so
# link-time ThinLTO / -Oz does not downgrade interpreter dispatch to -Oz.
qjs_env = static_env.Clone()
for key in ("CCFLAGS", "CFLAGS", "CXXFLAGS"):
    remove_matching_flags(
        qjs_env,
        key,
        ("-Oz", "-Os", "-O3", "-O2", "-O1", "-flto", "-std="),
    )
qjs_env.AppendUnique(
    CCFLAGS=[
        "-O2",
        "-msimd128",
        "-fno-lto",
        "-fno-exceptions",
        "-Wno-implicit-const-int-float-conversion",
        "-Wno-unused-parameter",
    ]
)
qjs_env.Append(
    CPPPATH=["third_party/quickjs-ng"],
    CPPDEFINES=[
        ("_GNU_SOURCE", None),
        ("CONFIG_VERSION", '"2026-01-01"'),
        ("QJS_DISABLE_PARSER", 1),
    ],
)
for qjs_file in ("quickjs.c", "dtoa.c", "libregexp.c", "libunicode.c"):
    src_path = os.path.join("third_party", "quickjs-ng", qjs_file)
    obj_target = os.path.join(obj_dir, "godottsx", "quickjs_ng", qjs_file + ".o")
    runtime_objs.extend(qjs_env.StaticObject(target=obj_target, source=src_path))

# P1 Colocated Tier-2 TVM (-O3 -msimd128, matching standalone hot-update VM).
tvm_env = static_env.Clone()
for key in ("CCFLAGS", "CXXFLAGS"):
    remove_matching_flags(
        tvm_env,
        key,
        ("-Oz", "-Os", "-O3", "-O2", "-O1", "-flto"),
    )
replace_flags(tvm_env, "CXXFLAGS", ["-std=gnu++17", "-std=c++17"], ["-std=c++20"])
tvm_env.AppendUnique(
    CCFLAGS=[
        "-O3",
        "-msimd128",
        "-fno-lto",
        "-fno-exceptions",
    ],
    CXXFLAGS=["-fno-rtti"],
)
tvm_env.Append(
    CPPPATH=["../godottsx_hotupdate_vm"],
    CPPDEFINES=[("GODOTTSX_P3_DIAG_COUNTERS", p3_diag_counters_val)],
)
tvm_src_abs = os.path.abspath(os.path.join("..", "godottsx_hotupdate_vm", "ts_register_vm.cpp"))
runtime_objs.extend(
    tvm_env.StaticObject(
        target=os.path.join(obj_dir, "godottsx", "hotupdate_vm", "ts_register_vm.cpp.o"),
        source=tvm_src_abs,
    )
)

# P1 Colocated .jse v2 loader & dual-VM host bridge (-O2 -msimd128, QJS_DISABLE_PARSER=1).
coloc_env = runtime_env.Clone()
for key in ("CCFLAGS", "CXXFLAGS"):
    remove_matching_flags(
        coloc_env,
        key,
        ("-Oz", "-Os", "-O3", "-O2", "-O1", "-flto"),
    )
coloc_env.AppendUnique(
    CCFLAGS=[
        "-O2",
        "-msimd128",
        "-fno-lto",
        "-fno-exceptions",
    ],
)
coloc_env.Append(
    CPPDEFINES=[
        ("QJS_DISABLE_PARSER", 1),
        ("GODOTTSX_COLOCATED_DIRECT_PTRCALL", coloc_direct_ptrcall_val),
        ("GODOTTSX_COLOCATED_QJS_FAST_PATH", coloc_qjs_fast_path_val),
    ]
)
dual_vm_src_abs = os.path.abspath(os.path.join("..", "godottsx_hotupdate_vm", "hotupdate_dual_vm.cpp"))
runtime_objs.extend(
    coloc_env.StaticObject(
        target=os.path.join(obj_dir, "godottsx", "hotupdate_vm", "hotupdate_dual_vm.cpp.o"),
        source=dual_vm_src_abs,
    )
)

# P1 Batch 3 §1: Full Godot Typed SDK bindings for colocated QuickJS (-Oz for Brotli budget).
qjs_typed_env = runtime_env.Clone()
qjs_typed_env.Append(
    CPPDEFINES=[
        ("QJS_DISABLE_PARSER", 1),
        ("GODOTTSX_COLOCATED_QJS_FAST_PATH", coloc_qjs_fast_path_val),
        ("GODOTTSX_COLOCATED_QJS_NUMERIC_EMIT", coloc_qjs_numeric_emit_val),
    ]
)
runtime_objs.extend(
    qjs_typed_env.StaticObject(
        target=os.path.join(obj_dir, "godottsx", "backends", "quickjs", "quickjs_typed_bindings.cpp.o"),
        source="backends/quickjs/quickjs_typed_bindings.cpp",
    )
)

runtime_lib = runtime_env.StaticLibrary(
    target=os.path.join(out_dir, "libgodottsx_web_static.a"),
    source=runtime_objs,
)

Default(godot_cpp_lib, runtime_lib)
