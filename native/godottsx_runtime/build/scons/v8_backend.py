import os


def split_arg_list(value):
    return [item for item in str(value).replace(";", ",").split(",") if item]


def normalize_path(value):
    return os.path.normpath(str(value)) if value else ""


def remove_compiler_flag(env, flag):
    for key in ("CCFLAGS", "CXXFLAGS"):
        env[key] = [existing for existing in env.get(key, []) if str(existing) != flag]


def platform_v8_lib_env_name(platform_name):
    if str(platform_name) == "windows":
        return "GODOTTSX_V8_WINDOWS_LIB_DIR"
    if str(platform_name) == "android":
        return "GODOTTSX_V8_ANDROID_LIB_DIR"
    return "GODOTTSX_V8_LIB_DIR"


def resolve_puerts_v8_backend(backend_root, platform_name, arch_name):
    if not backend_root:
        return {}
    root = normalize_path(backend_root)
    include_dir = os.path.join(root, "Inc")
    if str(platform_name) == "android":
        abi = "arm64-v8a" if str(arch_name) in ("arm64", "arm64-v8a", "aarch64") else "x64" if str(arch_name) in ("x86_64", "x64") else str(arch_name)
        return {
            "include_dir": include_dir,
            "lib_dir": os.path.join(root, "Lib", "Android", abi),
            "libs": "wee8",
        }
    if str(platform_name) == "windows":
        return {
            "include_dir": include_dir,
            "lib_dir": os.path.join(root, "Lib", "Win64"),
            "libs": "wee8",
        }
    return {
        "include_dir": include_dir,
        "lib_dir": "",
        "libs": "wee8",
    }


def configure_v8(env, arguments, platform_name, arch_name):
    backend_root = arguments.get("v8_backend_root", os.environ.get("GODOTTSX_V8_BACKEND_ROOT", ""))
    puerts_backend = resolve_puerts_v8_backend(backend_root, platform_name, arch_name)
    include_dir = arguments.get("v8_include_dir", os.environ.get("GODOTTSX_V8_INCLUDE_DIR", puerts_backend.get("include_dir", "")))
    lib_dir = arguments.get(
        "v8_lib_dir",
        os.environ.get(platform_v8_lib_env_name(platform_name), os.environ.get("GODOTTSX_V8_LIB_DIR", puerts_backend.get("lib_dir", ""))),
    )
    libs = arguments.get("v8_libs", os.environ.get("GODOTTSX_V8_LIBS", puerts_backend.get("libs", "")))

    if include_dir:
        env.Append(CPPPATH=[include_dir])
    if lib_dir:
        env.Append(LIBPATH=[lib_dir])
    if libs:
        env.Append(LIBS=split_arg_list(libs))
    if include_dir and (lib_dir or libs):
        defines = ["GODOTTSX_WITH_V8"]
        if backend_root:
            defines += [
                "GODOTTSX_V8_BACKEND_PUERTS_WEE8",
                "V8_94_OR_NEWER",
                "V8_118_OR_NEWER",
                "V8_129_OR_NEWER",
                "V8_136_OR_NEWER",
            ]
            if str(platform_name) == "windows":
                defines += ["BUILDING_V8_SHARED", "PLATFORM_WINDOWS"]
                env.Append(LIBS=["winmm", "dbghelp", "shlwapi"])
                remove_compiler_flag(env, "/std:c++17")
                env.Append(CCFLAGS=["/Gy"])
                env.Append(CXXFLAGS=["/std:c++20", "/Zc:__cplusplus", "/EHsc"])
            elif str(platform_name) == "android":
                if str(arch_name) in ("x86_64", "x64"):
                    defines += ["PLATFORM_ANDROID_X64", "PLATFORM_ANDROID_x64"]
                else:
                    defines += ["PLATFORM_ANDROID_ARM64"]
                env.Append(LIBS=["log"])
                remove_compiler_flag(env, "-fno-exceptions")
                remove_compiler_flag(env, "-std=gnu++17")
                remove_compiler_flag(env, "-std=c++17")
                env.Append(CXXFLAGS=["-std=c++20", "-fexceptions", "-ffunction-sections", "-fdata-sections"])
                env.Append(CCFLAGS=["-ffunction-sections", "-fdata-sections"])
                link_flags = [
                    "-Wl,-z,max-page-size=16384",
                    "-Wl,--gc-sections",
                    "-Wl,--exclude-libs,ALL",
                    "-Wl,--no-undefined",
                ]
                if "debug" not in str(arguments.get("target", "")):
                    link_flags.append("-Wl,-s")
                env.Append(LINKFLAGS=link_flags)
        env.Append(CPPDEFINES=defines)
    return {
        "backend_root": backend_root,
        "include_dir": include_dir,
        "lib_dir": lib_dir,
        "libs": libs,
    }
