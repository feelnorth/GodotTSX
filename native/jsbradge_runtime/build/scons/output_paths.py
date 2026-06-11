import os


def configuration_name(target_name):
    return "debug" if "debug" in str(target_name) else "release"


def configuration_dir(target_name, runtime_variant):
    configuration = configuration_name(target_name)
    variant = str(runtime_variant or "").strip()
    if variant and not variant.replace("-", "").replace("_", "").isalnum():
        raise ValueError("runtime_variant may only contain letters, numbers, '-' and '_'.")
    return configuration + ("-" + variant if variant else "")


def runtime_output_path(platform_name, arch_name, target_name, runtime_variant, env):
    config_dir = configuration_dir(target_name, runtime_variant)
    if str(platform_name) == "web":
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "web", config_dir, "jsbradge_runtime")
    if str(platform_name) == "android":
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "android", config_dir, str(arch_name), "libjsbradge_runtime")
    if str(platform_name) == "ios":
        ios_simulator = str(env.get("ios_simulator", "no")) == "yes"
        ios_suffix = ".simulator" if ios_simulator else ""
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "ios", config_dir, "libjsbradge_runtime.ios." + str(target_name) + ios_suffix)
    if str(platform_name) == "macos":
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "macos", config_dir, "libjsbradge_runtime")
    return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", str(platform_name), config_dir, "jsbradge_runtime")
