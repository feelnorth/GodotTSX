import hashlib
import os


DEFAULT_RUNTIME_OBJECT_ROOT = os.path.join("..", "..", ".tools", "o")
RUNTIME_OBJECT_ID_HEX_LENGTH = 20
V8_SCONS_ARGUMENTS = (
    "v8_backend_root",
    "v8_include_dir",
    "v8_lib_dir",
    "v8_libs",
    "v8_defines",
)
V8_ENVIRONMENT_VARIABLES = (
    "GODOTTSX_V8_BACKEND_ROOT",
    "GODOTTSX_V8_INCLUDE_DIR",
    "GODOTTSX_V8_LIB_DIR",
    "GODOTTSX_V8_WINDOWS_LIB_DIR",
    "GODOTTSX_V8_ANDROID_LIB_DIR",
    "GODOTTSX_V8_LIBS",
)
WINDOWS_RESERVED_DEVICE_NAMES = frozenset(("CON", "PRN", "AUX", "NUL"))
RUNTIME_OBJECT_CONFIGURATION_KEYS = (
    "threads",
    "precision",
    "dev_build",
    "ios_simulator",
    "debug_symbols",
    "optimize",
    "lto",
    "use_mingw",
    "use_llvm",
    "debug_crt",
    "use_static_cpp",
    "deprecated",
    "generate_template_get_node",
    "api_version",
)


def is_windows_reserved_device_name(segment):
    name = str(segment or "").rstrip(". ").split(".", 1)[0].upper()
    return name in WINDOWS_RESERVED_DEVICE_NAMES or (
        len(name) == 4 and name[:3] in ("COM", "LPT") and name[3] in "123456789"
    )


def validate_path_segment(value, name):
    segment = str(value or "").strip()
    if not segment or not segment.replace("-", "").replace("_", "").isalnum():
        raise ValueError(name + " path segment may only contain letters, numbers, '-' and '_'.")
    if is_windows_reserved_device_name(segment):
        raise ValueError(name + " path segment may not use a Windows reserved device name.")
    return segment


def validate_source_path_segment(value):
    segment = str(value or "").strip()
    if not segment or not segment.replace("-", "").replace("_", "").replace(".", "").isalnum():
        raise ValueError("runtime source path must contain safe path segments.")
    if is_windows_reserved_device_name(segment):
        raise ValueError("runtime source path may not use a Windows reserved device name.")
    return segment


def validate_runtime_variant(runtime_variant):
    variant = str(runtime_variant or "").strip()
    if variant and not variant.replace("-", "").replace("_", "").isalnum():
        raise ValueError("runtime_variant may only contain letters, numbers, '-' and '_'.")
    return variant


def runtime_build_key(runtime_variant):
    variant = validate_runtime_variant(runtime_variant)
    if variant in (
        "v8-test-probes",
        "v8-shipping",
        "v8-speed",
        "v8-speed-shipping",
        "v8-speed-value-fast",
        "v8-speed-test-probes",
        "v8-speed-direct",
        "v8-speed-value-fast-direct",
        "v8-speed-direct-test-probes",
    ):
        return variant
    return "v8" if variant == "v8" else "quickjs"


def _custom_object_root_segments(object_root):
    requested_root = str(object_root or "").strip()
    if not requested_root:
        return None
    normalized_root = requested_root.replace("\\", "/")
    if os.path.isabs(requested_root) or ":" in normalized_root:
        raise ValueError("runtime_object_root must be a relative path with safe path segments.")
    segments = normalized_root.split("/")
    if any(segment in ("", ".", "..") for segment in segments):
        raise ValueError("runtime_object_root must be a relative path with safe path segments.")
    return [validate_path_segment(segment, "runtime_object_root") for segment in segments]


def runtime_object_configuration_fingerprint(build_configuration):
    values = []
    for key in RUNTIME_OBJECT_CONFIGURATION_KEYS:
        value = build_configuration.get(key, "") if build_configuration else ""
        if isinstance(value, bool):
            value = "yes" if value else "no"
        values.append(key + "=" + str(value).strip())
    return hashlib.sha256("\n".join(values).encode("utf-8")).hexdigest()[:16]


def runtime_object_root(platform_name, target_name, arch_name, runtime_variant, object_root="", build_configuration=None):
    root_segments = _custom_object_root_segments(object_root)
    root = os.path.join(*root_segments) if root_segments else DEFAULT_RUNTIME_OBJECT_ROOT
    return os.path.join(
        root,
        validate_path_segment(platform_name, "platform"),
        validate_path_segment(target_name, "target"),
        validate_path_segment(arch_name, "arch"),
        runtime_build_key(runtime_variant),
        "config-" + runtime_object_configuration_fingerprint(build_configuration),
    )


def default_shared_object_suffix(platform_name):
    return ".o" if str(platform_name) in ("android", "web") else ".obj"


def validate_shared_object_suffix(value):
    suffix = str(value or "").strip()
    if not suffix.startswith(".") or len(suffix) == 1:
        raise ValueError("SharedObject suffix must be a non-empty filename suffix.")
    if "/" in suffix or "\\" in suffix or ":" in suffix:
        raise ValueError("SharedObject suffix must not contain path separators or drive prefixes.")
    components = suffix[1:].split(".")
    if any(not component for component in components):
        raise ValueError("SharedObject suffix must contain non-empty filename components.")
    for component in components:
        validate_path_segment(component, "SharedObject suffix")
    return suffix


def runtime_shared_object_target(
    platform_name,
    target_name,
    arch_name,
    runtime_variant,
    source_path,
    object_root="",
    shared_object_suffix="",
    build_configuration=None,
):
    normalized_source = str(source_path or "").replace("\\", "/")
    source_segments = normalized_source.split("/")
    if any(segment in ("", ".", "..") for segment in source_segments):
        raise ValueError("runtime source path must contain safe path segments.")
    safe_source_segments = [validate_source_path_segment(segment) for segment in source_segments]
    source_name = safe_source_segments.pop()
    source_stem, source_extension = os.path.splitext(source_name)
    if not source_stem or not source_extension:
        raise ValueError("runtime source path must include a filename extension.")
    source_kind = source_extension[1:].replace(".", "_")
    validate_path_segment(source_kind, "runtime source extension")
    normalized_stem = source_stem.replace(".", "_")
    validate_path_segment(normalized_stem, "runtime source filename")
    source_identity = hashlib.sha256(normalized_source.encode("utf-8")).hexdigest()[:RUNTIME_OBJECT_ID_HEX_LENGTH]
    suffix = validate_shared_object_suffix(shared_object_suffix or default_shared_object_suffix(platform_name))
    object_filename = "o" + source_identity + suffix
    return os.path.join(
        runtime_object_root(platform_name, target_name, arch_name, runtime_variant, object_root, build_configuration),
        *safe_source_segments,
        object_filename,
    )


def _v8_backend_inputs(backend_root, platform_name, arch_name):
    if not backend_root:
        return "", "", ""
    root = os.path.normpath(str(backend_root))
    include_dir = os.path.join(root, "Inc")
    if str(platform_name) == "android":
        abi = "arm64-v8a" if str(arch_name) in ("arm64", "arm64-v8a", "aarch64") else "x64" if str(arch_name) in ("x86_64", "x64") else str(arch_name)
        return include_dir, os.path.join(root, "Lib", "Android", abi), "wee8"
    if str(platform_name) == "windows":
        return include_dir, os.path.join(root, "Lib", "Win64"), "wee8"
    return include_dir, "", "wee8"


def _platform_v8_lib_env_name(platform_name):
    if str(platform_name) == "windows":
        return "GODOTTSX_V8_WINDOWS_LIB_DIR"
    if str(platform_name) == "android":
        return "GODOTTSX_V8_ANDROID_LIB_DIR"
    return "GODOTTSX_V8_LIB_DIR"


def _split_v8_libraries(value):
    return [item.strip() for item in str(value or "").replace(";", ",").split(",") if item.strip()]


def _v8_library_exists(lib_dir, library, platform_name):
    if os.path.isfile(library):
        return True
    candidates = [library]
    if str(platform_name) == "windows":
        candidates.append(library + ".lib")
    else:
        candidates.extend(("lib" + library + ".a", "lib" + library + ".so", library + ".a"))
    return any(os.path.isfile(os.path.join(lib_dir, candidate)) for candidate in candidates)


def validate_runtime_variant_v8_configuration(arguments, environment, platform_name="windows", arch_name="x86_64"):
    runtime_variant = validate_runtime_variant(arguments.get("runtime_variant", environment.get("GODOTTSX_RUNTIME_VARIANT", "")))
    has_v8_configuration = any(str(arguments.get(key, "")).strip() for key in V8_SCONS_ARGUMENTS) or any(
        str(environment.get(key, "")).strip() for key in V8_ENVIRONMENT_VARIABLES
    )
    if runtime_variant != "v8" and has_v8_configuration:
        raise ValueError("V8 configuration requires runtime_variant=v8.")
    if runtime_variant != "v8":
        return runtime_variant

    backend_root = arguments.get("v8_backend_root", environment.get("GODOTTSX_V8_BACKEND_ROOT", ""))
    backend_include_dir, backend_lib_dir, backend_libs = _v8_backend_inputs(backend_root, platform_name, arch_name)
    include_dir = arguments.get("v8_include_dir", environment.get("GODOTTSX_V8_INCLUDE_DIR", backend_include_dir))
    lib_dir = arguments.get(
        "v8_lib_dir",
        environment.get(_platform_v8_lib_env_name(platform_name), environment.get("GODOTTSX_V8_LIB_DIR", backend_lib_dir)),
    )
    libraries = _split_v8_libraries(arguments.get("v8_libs", environment.get("GODOTTSX_V8_LIBS", backend_libs)))
    has_valid_include = bool(include_dir) and os.path.isfile(os.path.join(str(include_dir), "v8.h"))
    has_valid_link_inputs = bool(lib_dir) and os.path.isdir(str(lib_dir)) and bool(libraries) and all(
        _v8_library_exists(str(lib_dir), library, platform_name) for library in libraries
    )
    if not has_valid_include or not has_valid_link_inputs:
        raise ValueError("runtime_variant=v8 requires valid V8 include and link inputs.")
    return runtime_variant


def configuration_name(target_name):
    return "debug" if "debug" in str(target_name) else "release"


def validate_binding_profile(arguments, platform_name, runtime_variant):
    default = "speed" if platform_name in ("windows", "android") and runtime_variant == "v8" else "compact"
    profile = str(arguments.get("binding_profile", default))
    if profile not in ("compact", "speed"):
        raise ValueError("binding_profile must be 'compact' or 'speed'.")
    if profile == "speed" and (str(platform_name) not in ("windows", "android") or str(runtime_variant) != "v8"):
        raise ValueError("binding_profile=speed is only supported for Windows/Android V8.")
    return profile


def configuration_dir(target_name, runtime_variant):
    configuration = configuration_name(target_name)
    variant = str(runtime_variant or "").strip()
    validate_runtime_variant(variant)
    return configuration + ("-" + variant if variant else "")


def runtime_output_path(
    platform_name,
    arch_name,
    target_name,
    runtime_variant,
    env,
    enable_test_probes=False,
    binding_profile=None,
    direct_engine_calls=False,
    value_fast=False,
    shipping=False,
):
    arguments = {} if binding_profile is None else {"binding_profile": binding_profile}
    profile = validate_binding_profile(arguments, platform_name, runtime_variant)
    if shipping:
        if (
            str(platform_name) not in ("windows", "android") or
            str(runtime_variant) != "v8" or
            str(target_name) != "template_release" or
            enable_test_probes
        ):
            raise ValueError("Shipping output is only valid for non-probe Windows/Android V8 template_release builds.")
        shipping_suffix = "v8-speed-shipping" if profile == "speed" else "v8-shipping"
        if str(platform_name) == "android":
            return os.path.join(
                "..",
                "..",
                ".generated-checks",
                "native-runtime-shipping",
                "android",
                configuration_dir(target_name, shipping_suffix),
                str(arch_name),
                "libgodottsx_runtime",
            )
        return os.path.join(
            "..",
            "..",
            ".generated-checks",
            "native-runtime-shipping",
            "windows",
            configuration_dir(target_name, shipping_suffix),
            "godottsx_runtime",
        )
    if profile == "speed":
        if direct_engine_calls and (
            str(platform_name) != "windows" or
            str(runtime_variant) != "v8"
        ):
            raise ValueError("direct_engine_calls is only supported for Windows V8.")
        if enable_test_probes and str(target_name) != "template_release":
            raise ValueError("Speed test-probes require template_release.")
        if value_fast and (
            str(platform_name) != "windows" or
            str(runtime_variant) != "v8" or
            str(target_name) != "template_release" or
            enable_test_probes
        ):
            raise ValueError("value_fast is only supported for the non-probe Windows V8 speed release profile.")
        suffix = "v8-speed"
        if value_fast:
            suffix += "-value-fast"
        if direct_engine_calls:
            suffix += "-direct"
        if enable_test_probes:
            suffix += "-test-probes"
        if str(platform_name) == "android":
            return os.path.join(
                "..", "..", ".generated-checks", "native-runtime-speed", "android",
                configuration_dir(target_name, suffix), str(arch_name), "libgodottsx_runtime",
            )
        return os.path.join("..", "..", ".generated-checks", "native-runtime-speed", "windows",
                            configuration_dir(target_name, suffix), "godottsx_runtime")
    if enable_test_probes:
        if (
            str(platform_name) != "windows" or
            str(runtime_variant) != "v8" or
            str(target_name) != "template_release"
        ):
            raise ValueError("Test-probe output is only valid for the Windows V8 template_release runtime.")
        return os.path.join(
            "..",
            "..",
            ".generated-checks",
            "native-runtime-test-probes",
            "windows",
            "release-v8-test-probes",
            "godottsx_runtime",
        )
    config_dir = configuration_dir(target_name, runtime_variant)
    if str(platform_name) == "web":
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "web", config_dir, "godottsx_runtime")
    if str(platform_name) == "android":
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "android", config_dir, str(arch_name), "libgodottsx_runtime")
    if str(platform_name) == "ios":
        ios_simulator = str(env.get("ios_simulator", "no")).strip().lower() in ("yes", "true", "1")
        ios_suffix = ".simulator" if ios_simulator else ""
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "ios", config_dir, "libgodottsx_runtime.ios." + str(target_name) + ios_suffix + ".a")
    if str(platform_name) == "macos":
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "macos", config_dir, "libgodottsx_runtime")
    return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", str(platform_name), config_dir, "godottsx_runtime")
