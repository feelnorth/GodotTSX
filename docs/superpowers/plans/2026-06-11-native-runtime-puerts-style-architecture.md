# 原生运行时 Puerts-like 架构 Implementation Plan

> **给 agentic workers：** REQUIRED SUB-SKILL：实施本计划时必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans`，并按任务逐项执行。步骤使用 checkbox（`- [ ]`）语法跟踪状态。

**目标：** 将 `native/jsbradge_runtime` 从验证期单目录结构整理为 Puerts-like 的 core、godot、backends、build 分层结构，同时保持现有商业验收基线不回退。

**架构：** 第一轮只做结构边界整理和构建清单显式化，不改变运行语义。保留 `native/jsbradge_runtime/SConstruct` 作为兼容入口，但把源文件清单、V8 SDK 解析、输出路径拆到 `native/jsbradge_runtime/build/scons/`，再逐步移动 backend、Godot 绑定层、core contract。

**技术栈：** Godot GDExtension C++、SCons/Python、QuickJS-ng、V8/wee8、JavaScriptCore、Node.js regression tests、PowerShell 验收命令。

---

## 文件结构

最终落地结构：

```text
native/jsbradge_runtime/
  SConstruct
  README.md
  build/scons/
    runtime_sources.py
    output_paths.py
    v8_backend.py
  include/jsbradge/
    native_js_runtime_backend.h
  core/
    jsbradge_runtime.cpp
    jsbradge_runtime.h
    unsupported_native_runtime_backend.cpp
    unsupported_native_runtime_backend.h
  godot/
    register_types.cpp
    register_types.h
    jsbradge_script.cpp
    jsbradge_script.h
    jsbradge_script_instance.cpp
    jsbradge_script_instance.h
    jsbradge_script_language.cpp
    jsbradge_script_language.h
    jsbradge_script_metadata.cpp
    jsbradge_script_metadata.h
    jsbradge_script_resource_loader.cpp
    jsbradge_script_resource_loader.h
    jsbradge_script_resource_saver.cpp
    jsbradge_script_resource_saver.h
  backends/
    quickjs/
      quickjs_runtime.cpp
      quickjs_runtime.h
    v8/
      v8_runtime.cpp
      v8_runtime.h
    javascriptcore/
      javascriptcore_runtime.cpp
      javascriptcore_runtime.h
  third_party/quickjs-ng/
```

新增和修改的测试：

```text
tests/native-runtime-layout-regression.cjs
tests/native-puerts-style-host-regression.cjs
tests/native-runtime-backend-registry-regression.cjs
tests/native-v8-runtime-regression.cjs
tests/native-jsc-target-evidence-regression.cjs
tests/validate-godot-scaffold.cjs
package.json
```

---

### 任务 1：新增原生目录结构回归门禁

**文件：**
- Create: `tests/native-runtime-layout-regression.cjs`
- Modify: `package.json`

- [ ] **步骤 1：编写当前结构下会失败的目录结构回归测试**

Create `tests/native-runtime-layout-regression.cjs` with this content:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeRoot = path.join(root, "native", "jsbradge_runtime");
const sconstructPath = path.join(runtimeRoot, "SConstruct");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
    packageJson.scripts["test:native-runtime-layout"],
    "node tests/native-runtime-layout-regression.cjs",
    "package.json must expose the native runtime layout regression gate.",
);

for (const relativePath of [
    "build/scons/runtime_sources.py",
    "build/scons/output_paths.py",
    "build/scons/v8_backend.py",
    "include/jsbradge/native_js_runtime_backend.h",
    "core/jsbradge_runtime.cpp",
    "core/jsbradge_runtime.h",
    "core/unsupported_native_runtime_backend.cpp",
    "core/unsupported_native_runtime_backend.h",
    "godot/register_types.cpp",
    "godot/jsbradge_script_language.cpp",
    "godot/jsbradge_script_instance.cpp",
    "godot/jsbradge_script_resource_loader.cpp",
    "godot/jsbradge_script_resource_saver.cpp",
    "backends/quickjs/quickjs_runtime.cpp",
    "backends/v8/v8_runtime.cpp",
    "backends/javascriptcore/javascriptcore_runtime.cpp",
    "third_party/quickjs-ng/quickjs.c",
]) {
    assert.ok(fs.existsSync(path.join(runtimeRoot, relativePath)), `missing native runtime layout file: ${relativePath}`);
}

const sconstruct = fs.readFileSync(sconstructPath, "utf8");
assert.doesNotMatch(sconstruct, /Glob\("src\/\*\.cpp"\)/, "SConstruct must not compile all native sources with src/*.cpp globbing.");
assert.match(sconstruct, /runtime_sources\.py/, "SConstruct must delegate source grouping to build/scons/runtime_sources.py.");
assert.match(sconstruct, /v8_backend\.py/, "SConstruct must delegate V8 backend discovery to build/scons/v8_backend.py.");
assert.match(sconstruct, /output_paths\.py/, "SConstruct must delegate output path construction to build/scons/output_paths.py.");

const runtimeSources = fs.readFileSync(path.join(runtimeRoot, "build", "scons", "runtime_sources.py"), "utf8");
for (const symbol of [
    "CORE_SOURCES",
    "GODOT_SOURCES",
    "BACKEND_SOURCES",
    "QUICKJS_THIRD_PARTY_SOURCES",
    "get_runtime_sources",
]) {
    assert.match(runtimeSources, new RegExp(symbol), `runtime_sources.py must define ${symbol}.`);
}

const godotFiles = listCppFiles(path.join(runtimeRoot, "godot"));
const backendFiles = [
    ...listCppFiles(path.join(runtimeRoot, "backends", "quickjs")),
    ...listCppFiles(path.join(runtimeRoot, "backends", "v8")),
    ...listCppFiles(path.join(runtimeRoot, "backends", "javascriptcore")),
];

for (const filePath of godotFiles) {
    const source = fs.readFileSync(filePath, "utf8");
    assert.doesNotMatch(source, /#include\s+[<"].*quickjs/i, `${relative(filePath)} must not include QuickJS headers directly.`);
    assert.doesNotMatch(source, /#include\s+[<"].*v8/i, `${relative(filePath)} must not include V8 headers directly.`);
    assert.doesNotMatch(source, /#include\s+[<"].*JavaScriptCore/i, `${relative(filePath)} must not include JavaScriptCore headers directly.`);
}

for (const filePath of backendFiles) {
    const source = fs.readFileSync(filePath, "utf8");
    if (filePath.includes(`${path.sep}quickjs${path.sep}`)) {
        assert.doesNotMatch(source, /#include\s+[<"].*v8/i, `${relative(filePath)} must not include V8 headers.`);
        assert.doesNotMatch(source, /#include\s+[<"].*JavaScriptCore/i, `${relative(filePath)} must not include JavaScriptCore headers.`);
    }
    if (filePath.includes(`${path.sep}v8${path.sep}`)) {
        assert.doesNotMatch(source, /#include\s+[<"].*quickjs/i, `${relative(filePath)} must not include QuickJS headers.`);
        assert.doesNotMatch(source, /#include\s+[<"].*JavaScriptCore/i, `${relative(filePath)} must not include JavaScriptCore headers.`);
    }
    if (filePath.includes(`${path.sep}javascriptcore${path.sep}`)) {
        assert.doesNotMatch(source, /#include\s+[<"].*quickjs/i, `${relative(filePath)} must not include QuickJS headers.`);
        assert.doesNotMatch(source, /#include\s+[<"].*v8/i, `${relative(filePath)} must not include V8 headers.`);
    }
}

console.log("Native runtime layout regression passed.");

function listCppFiles(dir) {
    if (!fs.existsSync(dir)) {
        return [];
    }
    return fs.readdirSync(dir)
        .filter(entry => entry.endsWith(".cpp"))
        .map(entry => path.join(dir, entry));
}

function relative(filePath) {
    return path.relative(root, filePath).replace(/\\/g, "/");
}
```

- [ ] **步骤 2：新增 package 脚本**

Modify `package.json` scripts to include:

```json
"test:native-runtime-layout": "node tests/native-runtime-layout-regression.cjs"
```

Also add `npm run test:native-runtime-layout` into `test:commercial` immediately before `npm run test:native-runtime-backend-dependencies`.

- [ ] **步骤 3：运行新测试并确认它在当前结构下失败**

Run:

```powershell
npm.cmd run test:native-runtime-layout
```

Expected: FAIL with `missing native runtime layout file: build/scons/runtime_sources.py` or `missing native runtime layout file: core/jsbradge_runtime.cpp`.

- [ ] **步骤 4：只提交失败测试**

Run:

```powershell
git add package.json tests/native-runtime-layout-regression.cjs
git commit -m "test: add native runtime layout boundary"
```

---

### 任务 2：显式化 SCons 源文件清单

**文件：**
- Create: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Create: `native/jsbradge_runtime/build/scons/output_paths.py`
- Create: `native/jsbradge_runtime/build/scons/v8_backend.py`
- Modify: `native/jsbradge_runtime/SConstruct`
- Modify: `tests/native-runtime-layout-regression.cjs`

- [ ] **步骤 1：为当前文件位置创建 `runtime_sources.py`**

Create `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
QUICKJS_DIR = "third_party/quickjs-ng"

CORE_SOURCES = [
    "src/jsbradge_runtime.cpp",
    "src/unsupported_native_runtime_backend.cpp",
]

GODOT_SOURCES = [
    "src/register_types.cpp",
    "src/jsbradge_script.cpp",
    "src/jsbradge_script_instance.cpp",
    "src/jsbradge_script_language.cpp",
    "src/jsbradge_script_metadata.cpp",
    "src/jsbradge_script_resource_loader.cpp",
    "src/jsbradge_script_resource_saver.cpp",
]

BACKEND_SOURCES = [
    "src/quickjs_runtime.cpp",
    "src/v8_runtime.cpp",
    "src/javascriptcore_runtime.cpp",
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
        "src",
        QUICKJS_DIR,
    ]
```

- [ ] **步骤 2：创建 `v8_backend.py`**

Create `native/jsbradge_runtime/build/scons/v8_backend.py`:

```python
import os


def split_arg_list(value):
    return [item for item in str(value).replace(";", ",").split(",") if item]


def normalize_path(value):
    return os.path.normpath(str(value)) if value else ""


def platform_v8_lib_env_name(platform_name):
    if str(platform_name) == "windows":
        return "JSBRADGE_V8_WINDOWS_LIB_DIR"
    if str(platform_name) == "android":
        return "JSBRADGE_V8_ANDROID_LIB_DIR"
    return "JSBRADGE_V8_LIB_DIR"


def resolve_puerts_v8_backend(backend_root, platform_name, arch_name):
    if not backend_root:
        return {}
    root = normalize_path(backend_root)
    include_dir = os.path.join(root, "Inc")
    if str(platform_name) == "android":
        abi = "arm64-v8a" if str(arch_name) in ("arm64", "arm64-v8a", "aarch64") else str(arch_name)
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
    backend_root = arguments.get("v8_backend_root", os.environ.get("JSBRADGE_V8_BACKEND_ROOT", ""))
    puerts_backend = resolve_puerts_v8_backend(backend_root, platform_name, arch_name)
    include_dir = arguments.get("v8_include_dir", os.environ.get("JSBRADGE_V8_INCLUDE_DIR", puerts_backend.get("include_dir", "")))
    lib_dir = arguments.get(
        "v8_lib_dir",
        os.environ.get(platform_v8_lib_env_name(platform_name), os.environ.get("JSBRADGE_V8_LIB_DIR", puerts_backend.get("lib_dir", ""))),
    )
    libs = arguments.get("v8_libs", os.environ.get("JSBRADGE_V8_LIBS", puerts_backend.get("libs", "")))

    if include_dir:
        env.Append(CPPPATH=[include_dir])
    if lib_dir:
        env.Append(LIBPATH=[lib_dir])
    if libs:
        env.Append(LIBS=split_arg_list(libs))
    if include_dir and (lib_dir or libs):
        defines = ["JSBRADGE_WITH_V8"]
        if backend_root:
            defines += [
                "JSBRADGE_V8_BACKEND_PUERTS_WEE8",
                "V8_94_OR_NEWER",
                "V8_118_OR_NEWER",
                "V8_129_OR_NEWER",
                "V8_136_OR_NEWER",
            ]
            if str(platform_name) == "windows":
                defines += ["BUILDING_V8_SHARED", "PLATFORM_WINDOWS"]
                env.Append(LIBS=["winmm", "dbghelp", "shlwapi"])
                env.Append(CXXFLAGS=["/std:c++20", "/Zc:__cplusplus"])
            elif str(platform_name) == "android":
                defines += ["PLATFORM_ANDROID_ARM64"]
                env.Append(LIBS=["log"])
                env.Append(CXXFLAGS=["-std=c++20"])
        env.Append(CPPDEFINES=defines)
    return {
        "backend_root": backend_root,
        "include_dir": include_dir,
        "lib_dir": lib_dir,
        "libs": libs,
    }
```

- [ ] **步骤 3：创建 `output_paths.py`**

Create `native/jsbradge_runtime/build/scons/output_paths.py`:

```python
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
    if str(platform_name) == "android":
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "android", config_dir, str(arch_name), "libjsbradge_runtime")
    if str(platform_name) == "ios":
        ios_simulator = str(env.get("ios_simulator", "no")) == "yes"
        ios_suffix = ".simulator" if ios_simulator else ""
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "ios", config_dir, "libjsbradge_runtime.ios." + str(target_name) + ios_suffix)
    if str(platform_name) == "macos":
        return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "macos", config_dir, "libjsbradge_runtime")
    return os.path.join("..", "..", "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", str(platform_name), config_dir, "jsbradge_runtime")
```

- [ ] **步骤 4：改写 `SConstruct`，让它使用 helper 模块**

Replace the current top-level helper functions and `Glob("src/*.cpp")` logic in `native/jsbradge_runtime/SConstruct` with imports from the new helper modules. The resulting file must include this structure:

```python
#!/usr/bin/env python
import os
import sys

build_scons_dir = os.path.join("build", "scons")
if build_scons_dir not in sys.path:
    sys.path.insert(0, build_scons_dir)

from output_paths import runtime_output_path
from runtime_sources import get_include_dirs, get_runtime_sources
from v8_backend import configure_v8

default_godot_cpp_dir = os.path.normpath(os.path.join("..", "..", ".tools", "godot-cpp"))
godot_cpp_dir = ARGUMENTS.get("godot_cpp_dir", os.environ.get("GODOT_CPP_DIR", default_godot_cpp_dir))
env = SConscript(os.path.join(godot_cpp_dir, "SConstruct"))
env.Append(CPPPATH=get_include_dirs())

platform_name = ARGUMENTS.get("platform", env.get("platform", "windows"))
arch_name = ARGUMENTS.get("arch", env.get("arch", "arm64"))
target_name = ARGUMENTS.get("target", env.get("target", "template_debug"))

if platform_name == "windows":
    env.Append(CFLAGS=["/std:c11"])

configure_v8(env, ARGUMENTS, platform_name, arch_name)

sources = get_runtime_sources()
runtime_variant = str(ARGUMENTS.get("runtime_variant", os.environ.get("JSBRADGE_RUNTIME_VARIANT", ""))).strip()

if str(platform_name) == "ios":
    env.Append(FRAMEWORKS=["JavaScriptCore"])
    library = env.StaticLibrary(
        target=runtime_output_path(platform_name, arch_name, target_name, runtime_variant, env),
        source=sources,
    )
elif str(platform_name) == "macos":
    env.Append(FRAMEWORKS=["JavaScriptCore"])
    library = env.SharedLibrary(
        target=runtime_output_path(platform_name, arch_name, target_name, runtime_variant, env),
        source=sources,
    )
else:
    library = env.SharedLibrary(
        target=runtime_output_path(platform_name, arch_name, target_name, runtime_variant, env),
        source=sources,
    )

Default(library)
```

- [ ] **步骤 5：阶段 A 暂时放宽目录结构测试**

In `tests/native-runtime-layout-regression.cjs`, keep the checks for `build/scons/*.py` and `SConstruct` no-glob behavior. For the directory existence checks, only require files that exist after Task 2:

```js
for (const relativePath of [
    "build/scons/runtime_sources.py",
    "build/scons/output_paths.py",
    "build/scons/v8_backend.py",
    "src/jsbradge_runtime.cpp",
    "src/quickjs_runtime.cpp",
    "src/v8_runtime.cpp",
    "src/javascriptcore_runtime.cpp",
    "third_party/quickjs-ng/quickjs.c",
]) {
    assert.ok(fs.existsSync(path.join(runtimeRoot, relativePath)), `missing native runtime layout file: ${relativePath}`);
}
```

Keep the final directory-boundary checks disabled until Task 3 by guarding them:

```js
const finalLayoutReady = fs.existsSync(path.join(runtimeRoot, "backends"));
if (finalLayoutReady) {
    // existing godot/backend isolation checks stay inside this block
}
```

- [ ] **步骤 6：验证阶段 A**

Run:

```powershell
npm.cmd run test:native-runtime-layout
python -m SCons -C native/jsbradge_runtime platform=windows target=template_release
npm.cmd run test:native-runtime-backend-registry
git diff --check
```

Expected:

```text
Native runtime layout regression passed.
scons: done building targets.
Native runtime backend registry regression passed.
```

- [ ] **步骤 7：提交阶段 A**

Run:

```powershell
git add native/jsbradge_runtime/SConstruct native/jsbradge_runtime/build/scons tests/native-runtime-layout-regression.cjs package.json
git commit -m "build: make native runtime sources explicit"
```

---

### 任务 3：把 Backend 源码移动到独立目录

**文件：**
- Move: `native/jsbradge_runtime/src/quickjs_runtime.*` -> `native/jsbradge_runtime/backends/quickjs/`
- Move: `native/jsbradge_runtime/src/v8_runtime.*` -> `native/jsbradge_runtime/backends/v8/`
- Move: `native/jsbradge_runtime/src/javascriptcore_runtime.*` -> `native/jsbradge_runtime/backends/javascriptcore/`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Modify tests that read direct backend paths.

- [ ] **步骤 1：使用 git 移动文件**

Run:

```powershell
New-Item -ItemType Directory -Force native\jsbradge_runtime\backends\quickjs,native\jsbradge_runtime\backends\v8,native\jsbradge_runtime\backends\javascriptcore
git mv native\jsbradge_runtime\src\quickjs_runtime.cpp native\jsbradge_runtime\backends\quickjs\quickjs_runtime.cpp
git mv native\jsbradge_runtime\src\quickjs_runtime.h native\jsbradge_runtime\backends\quickjs\quickjs_runtime.h
git mv native\jsbradge_runtime\src\v8_runtime.cpp native\jsbradge_runtime\backends\v8\v8_runtime.cpp
git mv native\jsbradge_runtime\src\v8_runtime.h native\jsbradge_runtime\backends\v8\v8_runtime.h
git mv native\jsbradge_runtime\src\javascriptcore_runtime.cpp native\jsbradge_runtime\backends\javascriptcore\javascriptcore_runtime.cpp
git mv native\jsbradge_runtime\src\javascriptcore_runtime.h native\jsbradge_runtime\backends\javascriptcore\javascriptcore_runtime.h
```

- [ ] **步骤 2：更新源文件清单和 include 目录**

Change `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
BACKEND_SOURCES = [
    "backends/quickjs/quickjs_runtime.cpp",
    "backends/v8/v8_runtime.cpp",
    "backends/javascriptcore/javascriptcore_runtime.cpp",
]


def get_include_dirs():
    return [
        "src",
        "backends/quickjs",
        "backends/v8",
        "backends/javascriptcore",
        QUICKJS_DIR,
    ]
```

- [ ] **步骤 3：更新直接路径断言**

Run:

```powershell
rg -n "src/(quickjs_runtime|v8_runtime|javascriptcore_runtime)|src\\(quickjs_runtime|v8_runtime|javascriptcore_runtime)" tests tools docs native
```

For each hit in tests, replace old paths with new paths:

```js
read("native/jsbradge_runtime/backends/quickjs/quickjs_runtime.cpp")
read("native/jsbradge_runtime/backends/v8/v8_runtime.cpp")
read("native/jsbradge_runtime/backends/javascriptcore/javascriptcore_runtime.cpp")
```

Do not change generated evidence file paths unless a test explicitly asserts source layout.

- [ ] **步骤 4：启用 backend 目录检查**

In `tests/native-runtime-layout-regression.cjs`, require:

```js
"backends/quickjs/quickjs_runtime.cpp",
"backends/v8/v8_runtime.cpp",
"backends/javascriptcore/javascriptcore_runtime.cpp",
```

and remove these old required files:

```js
"src/quickjs_runtime.cpp",
"src/v8_runtime.cpp",
"src/javascriptcore_runtime.cpp",
```

- [ ] **步骤 5：验证 backend 移动**

Run:

```powershell
npm.cmd run test:native-runtime-layout
npm.cmd run test:native-runtime-backend-registry
npm.cmd run test:native-v8-runtime
npm.cmd run test:native-jsc-target-evidence
python -m SCons -C native/jsbradge_runtime platform=windows target=template_release
git diff --check
```

Expected:

```text
Native runtime layout regression passed.
Native runtime backend registry regression passed.
Native V8 runtime regression passed.
```

`test:native-jsc-target-evidence` must pass as a template/static runner gate; it must not claim iOS/macOS target evidence closed.

- [ ] **步骤 6：提交 backend 移动**

Run:

```powershell
git add native/jsbradge_runtime tests package.json
git commit -m "refactor: split native runtime backends"
```

---

### 任务 4：把 Godot 绑定源码移动到 `godot/`

**文件：**
- Move Godot binding files from `native/jsbradge_runtime/src/` to `native/jsbradge_runtime/godot/`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Modify tests reading old Godot binding paths.

- [ ] **步骤 1：移动 Godot 绑定文件**

Run:

```powershell
New-Item -ItemType Directory -Force native\jsbradge_runtime\godot
git mv native\jsbradge_runtime\src\register_types.cpp native\jsbradge_runtime\godot\register_types.cpp
git mv native\jsbradge_runtime\src\register_types.h native\jsbradge_runtime\godot\register_types.h
git mv native\jsbradge_runtime\src\jsbradge_script.cpp native\jsbradge_runtime\godot\jsbradge_script.cpp
git mv native\jsbradge_runtime\src\jsbradge_script.h native\jsbradge_runtime\godot\jsbradge_script.h
git mv native\jsbradge_runtime\src\jsbradge_script_instance.cpp native\jsbradge_runtime\godot\jsbradge_script_instance.cpp
git mv native\jsbradge_runtime\src\jsbradge_script_instance.h native\jsbradge_runtime\godot\jsbradge_script_instance.h
git mv native\jsbradge_runtime\src\jsbradge_script_language.cpp native\jsbradge_runtime\godot\jsbradge_script_language.cpp
git mv native\jsbradge_runtime\src\jsbradge_script_language.h native\jsbradge_runtime\godot\jsbradge_script_language.h
git mv native\jsbradge_runtime\src\jsbradge_script_metadata.cpp native\jsbradge_runtime\godot\jsbradge_script_metadata.cpp
git mv native\jsbradge_runtime\src\jsbradge_script_metadata.h native\jsbradge_runtime\godot\jsbradge_script_metadata.h
git mv native\jsbradge_runtime\src\jsbradge_script_resource_loader.cpp native\jsbradge_runtime\godot\jsbradge_script_resource_loader.cpp
git mv native\jsbradge_runtime\src\jsbradge_script_resource_loader.h native\jsbradge_runtime\godot\jsbradge_script_resource_loader.h
git mv native\jsbradge_runtime\src\jsbradge_script_resource_saver.cpp native\jsbradge_runtime\godot\jsbradge_script_resource_saver.cpp
git mv native\jsbradge_runtime\src\jsbradge_script_resource_saver.h native\jsbradge_runtime\godot\jsbradge_script_resource_saver.h
```

- [ ] **步骤 2：更新源文件清单和 include 目录**

Change `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
GODOT_SOURCES = [
    "godot/register_types.cpp",
    "godot/jsbradge_script.cpp",
    "godot/jsbradge_script_instance.cpp",
    "godot/jsbradge_script_language.cpp",
    "godot/jsbradge_script_metadata.cpp",
    "godot/jsbradge_script_resource_loader.cpp",
    "godot/jsbradge_script_resource_saver.cpp",
]


def get_include_dirs():
    return [
        "src",
        "godot",
        "backends/quickjs",
        "backends/v8",
        "backends/javascriptcore",
        QUICKJS_DIR,
    ]
```

- [ ] **步骤 3：更新直接路径断言**

Run:

```powershell
rg -n "src/(register_types|jsbradge_script|jsbradge_script_instance|jsbradge_script_language|jsbradge_script_metadata|jsbradge_script_resource)" tests tools docs native
```

Replace old reads with `native/jsbradge_runtime/godot/<file>`.

- [ ] **步骤 4：验证 Godot 绑定移动**

Run:

```powershell
npm.cmd run test:native-runtime-layout
npm.cmd run test:native-script-language-scaffold
npm.cmd run test:native-script-language-debugger
npm.cmd run test:godot-ts-commercial-dev-workflow
python -m SCons -C native/jsbradge_runtime platform=windows target=template_release
git diff --check
```

Expected:

```text
Native runtime layout regression passed.
Native script language scaffold regression passed.
Native script language debugger regression passed.
```

- [ ] **步骤 5：提交 Godot 绑定移动**

Run:

```powershell
git add native/jsbradge_runtime tests tools package.json
git commit -m "refactor: split godot native bindings"
```

---

### 任务 5：移动 Core 和公共 Contract 文件

**文件：**
- Move: `native_js_runtime_backend.h` -> `include/jsbradge/native_js_runtime_backend.h`
- Move: `jsbradge_runtime.*` -> `core/`
- Move: `unsupported_native_runtime_backend.*` -> `core/`
- Modify includes across `core/`, `godot/`, `backends/`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`

- [ ] **步骤 1：移动 core 文件**

Run:

```powershell
New-Item -ItemType Directory -Force native\jsbradge_runtime\include\jsbradge,native\jsbradge_runtime\core
git mv native\jsbradge_runtime\src\native_js_runtime_backend.h native\jsbradge_runtime\include\jsbradge\native_js_runtime_backend.h
git mv native\jsbradge_runtime\src\jsbradge_runtime.cpp native\jsbradge_runtime\core\jsbradge_runtime.cpp
git mv native\jsbradge_runtime\src\jsbradge_runtime.h native\jsbradge_runtime\core\jsbradge_runtime.h
git mv native\jsbradge_runtime\src\unsupported_native_runtime_backend.cpp native\jsbradge_runtime\core\unsupported_native_runtime_backend.cpp
git mv native\jsbradge_runtime\src\unsupported_native_runtime_backend.h native\jsbradge_runtime\core\unsupported_native_runtime_backend.h
```

- [ ] **步骤 2：更新源文件清单和 include 目录**

Change `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/unsupported_native_runtime_backend.cpp",
]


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
```

- [ ] **步骤 3：更新 C++ include**

Run:

```powershell
rg -n '#include "native_js_runtime_backend.h"|#include "jsbradge_runtime.h"|#include "unsupported_native_runtime_backend.h"' native\jsbradge_runtime
```

Apply these replacements:

```cpp
#include "native_js_runtime_backend.h"
```

becomes:

```cpp
#include "jsbradge/native_js_runtime_backend.h"
```

Keep these includes unchanged because `core` is in include path:

```cpp
#include "jsbradge_runtime.h"
#include "unsupported_native_runtime_backend.h"
```

If a moved file includes a Godot-layer header, keep the include local and verify that dependency is intentional. `core/` may depend on Godot basic types and dispatcher entry points, but backend directories must not depend on `godot/jsbradge_script_language.h`.

- [ ] **步骤 4：更新测试**

Run:

```powershell
rg -n "src/(native_js_runtime_backend|jsbradge_runtime|unsupported_native_runtime_backend)" tests tools docs native
```

Replace direct reads with:

```js
read("native/jsbradge_runtime/include/jsbradge/native_js_runtime_backend.h")
read("native/jsbradge_runtime/core/jsbradge_runtime.cpp")
read("native/jsbradge_runtime/core/unsupported_native_runtime_backend.cpp")
```

- [ ] **步骤 5：验证 core 移动**

Run:

```powershell
npm.cmd run test:native-runtime-layout
npm.cmd run test:native-runtime-backend-registry
npm.cmd run test:native-runtime-backend-implementation
npm.cmd run test:puerts-style-runtime
python -m SCons -C native/jsbradge_runtime platform=windows target=template_release
git diff --check
```

Expected:

```text
Native runtime layout regression passed.
Native runtime backend registry regression passed.
Native runtime backend implementation is closed.
Puerts-style runtime regression passed.
```

- [ ] **步骤 6：提交 core 移动**

Run:

```powershell
git add native/jsbradge_runtime tests tools package.json
git commit -m "refactor: split native runtime core"
```

---

### 任务 6：更新文档和商业验收边界报告

**文件：**
- Modify: `native/jsbradge_runtime/README.md`
- Modify: `docs/superpowers/specs/2026-06-11-native-runtime-puerts-style-architecture-design.md`
- Modify: `docs/project/native-runtime-backend-extension-contract.md`
- Modify generated commercial reports if their generators encode native paths.

- [ ] **步骤 1：更新 native README**

Replace the structure section in `native/jsbradge_runtime/README.md` with:

```md
# JsBradge Native Runtime

这个 GDExtension 供 Godot 编辑器、Windows、Android、后续 iOS/macOS 使用。native 代码按 Puerts-like 结构分层：

- `include/jsbradge/`：公共 runtime backend contract。
- `core/`：backend registry、bridge dispatch、启动诊断、bundle 安装和公共运行时聚合。
- `godot/`：GDExtension 注册、ScriptLanguage、ScriptInstance、脚本资源加载和保存。
- `backends/quickjs/`：QuickJS-ng 运行时后端。
- `backends/v8/`：V8/wee8 运行时后端。
- `backends/javascriptcore/`：JavaScriptCore 运行时后端。
- `build/scons/`：SCons 源文件清单、V8 SDK 解析和输出路径。
- `third_party/quickjs-ng/`：随仓库提交的 QuickJS-ng 源码。

小游戏包不得包含本目录内的原生 JS 引擎 artifact；微信和抖音继续使用宿主 JS VM。

普通 Windows/Android 商业包默认 runtime backend 为 `quickjs-ng`。V8 是可选 target evidence 后端，当前 Windows/Android V8 evidence 已闭合。JavaScriptCore 仍依赖 iOS/macOS 目标运行证据。
```

- [ ] **步骤 2：更新 extension contract 文档路径**

Run:

```powershell
rg -n "native/jsbradge_runtime/src|quickjs_runtime.cpp|v8_runtime.cpp|javascriptcore_runtime.cpp" docs tests tools
```

For documentation references, replace old paths with new layer paths. Do not rewrite historical spec descriptions unless they are current operational instructions.

- [ ] **步骤 3：当生成器输出依赖路径字符串时重新生成报告**

Run:

```powershell
npm.cmd run test:commercial-final-acceptance-report
npm.cmd run test:commercial-acceptance-index
```

If these commands update files under `docs/project/` or `.generated-checks/` tracked by git, inspect the diff and commit the generated updates with this task.

- [ ] **步骤 4：验证文档**

Run:

```powershell
npm.cmd run test:native-runtime-layout
npm.cmd run test:commercial-acceptance-index
git diff --check
```

Expected:

```text
Native runtime layout regression passed.
Commercial acceptance index regression passed.
```

- [ ] **步骤 5：提交文档**

Run:

```powershell
git add native/jsbradge_runtime/README.md docs tests tools
git commit -m "docs: document native runtime layout"
```

---

### 任务 7：完整回归并推送

**文件：**
- No planned source edits.
- Generated report files may update only if current generators produce tracked changes.

- [ ] **步骤 1：运行原生侧重点门禁**

Run:

```powershell
npm.cmd run test:native-runtime-layout
npm.cmd run test:native-runtime-backend-registry
npm.cmd run test:native-runtime-backend-implementation
npm.cmd run test:native-runtime-variant-staging
npm.cmd run test:native-v8-runtime
npm.cmd run test:native-jsc-target-evidence
```

Expected: all commands exit 0. `test:native-jsc-target-evidence` remains a template/static runner gate and does not close iOS/macOS target evidence.

- [ ] **步骤 2：运行 Godot 和平台基线门禁**

Run:

```powershell
npm.cmd run test:godot-ts-commercial-dev-workflow
npm.cmd run test:godot-windows-embedded-export
npm.cmd run validate:native-v8-target-evidence-closed
npm.cmd run test:web-minigame-native-runtime-isolation
```

Expected:

```text
Native V8 target evidence is closed.
Web mini-game native runtime isolation regression passed.
```

- [ ] **步骤 3：运行最终当前状态门禁**

Run:

```powershell
npm.cmd run test:commercial-final-current-state
```

Expected:

```text
Commercial final current state gate passed.
```

- [ ] **步骤 4：运行最终闭合边界检查**

Run:

```powershell
npm.cmd run validate:commercial-final-closure
```

Expected: command exits non-zero and prints only these remaining blockers:

```text
blockingEvidence=native-jsc-target-evidence,native-target-platform-evidence
finalBlockers=native-jsc-target-evidence,native-target-platform-evidence,ios-device-validation-required,macos-runner-validation-required
```

Reject the refactor if the output mentions any of these as blockers:

```text
native-runtime-backend-dependencies
native-v8-target-evidence
wechat
douyin
windows
android
```

- [ ] **步骤 5：确认 git 状态并推送**

Run:

```powershell
git status --short
git log --oneline -5
git push origin HEAD:master
```

Expected:

```text
git status --short
```

prints no tracked or untracked changes before push.

---

## 自检

Spec 覆盖：

- 目标目录结构：Tasks 2-5 implement source, backend, Godot, core, include, and build/scons boundaries.
- 分层职责：Tasks 3-5 enforce backend isolation and Godot binding separation.
- 迁移策略 A-E：Tasks 2-6 map directly to A-E.
- 必跑门禁：Task 7 includes current-state, V8, mini-game isolation, Godot workflow, Windows export, final closure boundary check.
- 验收口径：Task 7 preserves the accepted non-Apple commercial baseline and keeps full closure blocked by iOS/macOS/JSC evidence.

占位扫描：

- The plan uses exact file paths, commands, expected outputs, and code snippets.
- No placeholder tokens are intentionally left for implementation.

类型和路径一致性：

- Runtime source helper paths use `native/jsbradge_runtime/...` consistently.
- Backend directories are `backends/quickjs`, `backends/v8`, and `backends/javascriptcore`.
- Public include path is `include/jsbradge/native_js_runtime_backend.h`.
