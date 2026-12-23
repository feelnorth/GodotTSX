#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeDir = path.join(root, "native", "godottsx_runtime");
const outputPathsPath = path.join(runtimeDir, "build", "scons", "output_paths.py");
const runtimeSourcesPath = path.join(runtimeDir, "build", "scons", "runtime_sources.py");
const sconstructPath = path.join(runtimeDir, "SConstruct");
const windowsV8BuildPath = path.join(
  root,
  "tools/native-runtime-build-toolchain/build-windows-v8.cjs",
);
const nativeRuntimeArtifactFreshnessPath = path.join(
  root,
  "tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs",
);
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.deepEqual(
  listInTreeObjectFiles(runtimeDir),
  [],
  "native/godottsx_runtime 源码树不得残留旧 SCons .o/.os/.obj；所有中间产物必须写入隔离输出目录。",
);

assert.equal(
  packageJson.scripts["test:native-runtime-build-output-isolation"],
  "node tests/native-runtime-build-output-isolation-regression.cjs",
);

const sourceGraph = readPythonJson(`
import json
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(runtimeSourcesPath))}''')
from runtime_sources import get_include_dirs, get_runtime_sources
print(json.dumps({
    "sources": get_runtime_sources("v8", "windows"),
    "includeDirs": get_include_dirs("v8", "windows"),
}))
`);
assert.ok(
  sourceGraph.sources.some(source => source === "backends/v8/v8_runtime.cpp"),
  "Windows V8 源码图必须包含 V8 backend。",
);
for (const forbidden of [
  /^backends\/quickjs\//u,
  /^backends\/javascriptcore\//u,
  /^third_party\/quickjs-ng\//u,
  /^web\//u,
  /unsupported_native_runtime_backend\.cpp$/u,
]) {
  assert.ok(
    sourceGraph.sources.every(source => !forbidden.test(source)),
    `Windows V8 源码图不得包含 ${forbidden}`,
  );
}
for (const forbiddenDir of [
  "backends/quickjs",
  "backends/javascriptcore",
  "third_party/quickjs-ng",
  "web",
]) {
  assert.equal(
    sourceGraph.includeDirs.includes(forbiddenDir),
    false,
    `Windows V8 include 图不得包含 ${forbiddenDir}`,
  );
}

const paths = normalizePathValues(readPythonJson(`
import json
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(outputPathsPath))}''')
from output_paths import runtime_build_key, runtime_object_root, runtime_shared_object_target, runtime_output_path

quickjs_target = runtime_shared_object_target("windows", "template_debug", "arm64", "", "core/godottsx_runtime.cpp")
v8_target = runtime_shared_object_target("windows", "template_debug", "arm64", "v8", "core/godottsx_runtime.cpp")
quickjs_c_target = runtime_shared_object_target("windows", "template_debug", "arm64", "", "third_party/quickjs-ng/quickjs.c")
web_target = runtime_shared_object_target("web", "template_release", "wasm32", "", "core/godottsx_runtime.cpp")
android_target = runtime_shared_object_target("android", "template_release", "arm64", "", "core/godottsx_runtime.cpp")
windows_decorated_target = runtime_shared_object_target(
    "windows",
    "template_debug",
    "arm64",
    "",
    "core/godottsx_runtime.cpp",
    shared_object_suffix=".windows.template_debug.x86_64.obj",
)
long_decorated_target = runtime_shared_object_target(
    "windows",
    "template_release",
    "x86_64",
    "v8",
    "backends/v8/" + ("x" * 180) + ".cpp",
    shared_object_suffix=".windows.template_release.x86_64.obj",
)
print(json.dumps({
    "quickjsBuildKey": runtime_build_key(""),
    "v8BuildKey": runtime_build_key("v8"),
    "quickjsRoot": runtime_object_root("windows", "template_debug", "arm64", ""),
    "v8Root": runtime_object_root("windows", "template_debug", "arm64", "v8"),
    "releaseV8Root": runtime_object_root("windows", "template_release", "x86_64", "v8"),
    "quickjsTarget": quickjs_target,
    "v8Target": v8_target,
    "quickjsCTarget": quickjs_c_target,
    "webTarget": web_target,
    "androidTarget": android_target,
    "windowsDecoratedTarget": windows_decorated_target,
    "longDecoratedTarget": long_decorated_target,
    "quickjsArtifact": runtime_output_path("windows", "arm64", "template_debug", "", {}),
    "v8Artifact": runtime_output_path("windows", "arm64", "template_debug", "v8", {}),
    "legacyProbeArtifact": runtime_output_path("windows", "x86_64", "template_release", "v8", {}, True, "compact"),
}))
`));

assert.equal(paths.quickjsBuildKey, "quickjs");
assert.equal(paths.v8BuildKey, "v8");
assert.match(paths.quickjsRoot, /windows\/template_debug\/arm64\/quickjs\/config-[0-9a-f]{16}$/);
assert.match(paths.v8Root, /windows\/template_debug\/arm64\/v8\/config-[0-9a-f]{16}$/);
assert.match(paths.releaseV8Root, /windows\/template_release\/x86_64\/v8\/config-[0-9a-f]{16}$/);
assert.match(paths.releaseV8Root, /^\.\.\/\.\.\/\.tools\/o\//);
assert.match(paths.quickjsTarget, /windows\/template_debug\/arm64\/quickjs\/config-[0-9a-f]{16}\/core\/o[0-9a-f]{20}\.obj$/);
assert.match(paths.v8Target, /windows\/template_debug\/arm64\/v8\/config-[0-9a-f]{16}\/core\/o[0-9a-f]{20}\.obj$/);
assert.match(paths.quickjsCTarget, /third_party\/quickjs-ng\/o[0-9a-f]{20}\.obj$/);
assert.match(paths.webTarget, /web\/template_release\/wasm32\/quickjs\/config-[0-9a-f]{16}\/core\/o[0-9a-f]{20}\.o$/);
assert.match(paths.androidTarget, /android\/template_release\/arm64\/quickjs\/config-[0-9a-f]{16}\/core\/o[0-9a-f]{20}\.o$/);
assert.match(paths.windowsDecoratedTarget, /o[0-9a-f]{20}\.windows\.template_debug\.x86_64\.obj$/);
assert.match(paths.longDecoratedTarget, /backends\/v8\/o[0-9a-f]{20}\.windows\.template_release\.x86_64\.obj$/);
assert.ok(path.posix.basename(paths.longDecoratedTarget).length <= 64, "Long source names must map to bounded object filenames.");
assert.ok(paths.longDecoratedTarget.length <= 160, "Default decorated object targets must keep Windows path headroom.");
assert.notEqual(paths.quickjsTarget, paths.v8Target, "QuickJS and V8 SharedObject targets must not collide.");
assert.notEqual(paths.quickjsTarget, paths.quickjsCTarget, "Same-basename C and C++ sources must not collide.");
assert.doesNotMatch(paths.quickjsTarget, /\.cpp$/i, "SharedObject targets must not retain a C++ source suffix.");
assert.doesNotMatch(paths.quickjsCTarget, /\.c$/i, "SharedObject targets must not retain a C source suffix.");
assert.equal(paths.quickjsArtifact, "../../godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/debug/godottsx_runtime");
assert.equal(paths.v8Artifact, "../../.generated-checks/native-runtime-speed/windows/debug-v8-speed/godottsx_runtime");
assert.equal(paths.legacyProbeArtifact, "../../.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime");

assert.throws(
  () => readPythonJson(`
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(outputPathsPath))}''')
from output_paths import runtime_object_root
runtime_object_root("windows/escape", "template_debug", "arm64", "")
`),
  /path segment/i,
  "object path segments must reject traversal and separators.",
);

for (const reservedName of ["CON", "nul", "AUX", "PRN", "COM1", "com9", "LPT1", "lpt9"]) {
  assert.throws(
    () => readPythonJson(`
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(outputPathsPath))}''')
from output_paths import runtime_object_root
runtime_object_root("${reservedName}", "template_debug", "arm64", "")
`),
    /reserved/i,
    `Windows reserved device name ${reservedName} must be rejected from object paths.`,
  );
}

assert.throws(
  () => readPythonJson(`
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(outputPathsPath))}''')
from output_paths import runtime_object_root
runtime_object_root("windows.preview", "template_debug", "arm64", "")
`),
  /path segment/i,
  "object path segments must reject file-like names.",
);

assert.throws(
  () => readPythonJson(`
import os
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(outputPathsPath))}''')
from output_paths import validate_runtime_variant_v8_configuration
validate_runtime_variant_v8_configuration({"runtime_variant": "quickjs", "v8_backend_root": "C:/v8"}, os.environ)
`),
  /runtime_variant=v8/i,
  "V8 SCons arguments must fail closed unless runtime_variant=v8.",
);

assert.equal(
  runPython(`
import os
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(outputPathsPath))}''')
from output_paths import validate_runtime_variant_v8_configuration
print(validate_runtime_variant_v8_configuration({"runtime_variant": "v8", "v8_backend_root": r'''${toPythonPath(path.join(root, ".third_party_cache", "puerts-backend-v8", "v8_13.6.233.17"))}'''}, os.environ, "windows", "x86_64"))
`).trim(),
  "v8",
);

assert.throws(
  () => readPythonJson(`
import os
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(outputPathsPath))}''')
from output_paths import validate_runtime_variant_v8_configuration
validate_runtime_variant_v8_configuration({"runtime_variant": "v8"}, os.environ, "windows", "x86_64")
`),
  /include.*link|link.*include/i,
  "runtime_variant=v8 must fail closed without valid include and link inputs.",
);

const v8BackendRoot = path.join(root, ".third_party_cache", "puerts-backend-v8", "v8_13.6.233.17");
assert.equal(
  runPython(`
import os
import sys
sys.path.insert(0, r'''${toPythonPath(path.dirname(outputPathsPath))}''')
from output_paths import validate_runtime_variant_v8_configuration
print(validate_runtime_variant_v8_configuration({"runtime_variant": "v8", "v8_backend_root": r'''${toPythonPath(v8BackendRoot)}'''}, os.environ, "windows", "x86_64"))
`).trim(),
  "v8",
  "Puerts V8 backend configuration must provide valid include and Windows link inputs.",
);

const sconstruct = fs.readFileSync(sconstructPath, "utf8");
const windowsV8BuildSource = fs.readFileSync(windowsV8BuildPath, "utf8");
const nativeRuntimeArtifactFreshnessSource = fs.readFileSync(nativeRuntimeArtifactFreshnessPath, "utf8");
assert.match(windowsV8BuildSource, /GODOTTSX_WINDOWS_V8_BUILD_JOBS/u);
assert.match(windowsV8BuildSource, /`-j\$\{jobs\}`/u);
assert.match(windowsV8BuildSource, /jobs must be a positive integer/u);
assert.match(
  sconstruct,
  /base_env = SConscript\(os\.path\.join\(godot_cpp_dir, "SConstruct"\)\)\s*\r?\n\s*env = base_env\.Clone\(\)/,
  "godot-cpp must keep its base Environment while the runtime uses a clone.",
);
assert.doesNotMatch(sconstruct, /^env = SConscript\(/m, "runtime configuration must not mutate the Environment returned by godot-cpp.");
assert.doesNotMatch(
  sconstruct,
  /base_env\.(?:Append|SharedObject|StaticLibrary|SharedLibrary|AddPostAction)\(/,
  "runtime includes, flags, V8 setup, objects and libraries must not be applied to the godot-cpp base Environment.",
);
assert.match(sconstruct, /"runtime_object_root"/, "runtime_object_root must be a GodotTSX-only SCons argument.");
assert.match(sconstruct, /validate_runtime_variant_v8_configuration/, "SConstruct must validate variant/V8 configuration before setup.");
assert.match(
  sconstruct,
  /get_runtime_sources\(runtime_variant, platform_name\)/u,
  "SConstruct 必须按 Runtime 变体和平台选择源码图。",
);
assert.match(
  sconstruct,
  /GODOTTSX_RUNTIME_VARIANT_V8/u,
  "Windows V8 编译必须发布独立的变体宏。",
);
assert.match(sconstruct, /if runtime_variant == "v8":\s*\r?\n\s*configure_v8\(/, "V8 setup must run only for the v8 variant.");
assert.match(sconstruct, /env\.SharedObject\(/, "runtime sources must use explicit isolated SharedObject targets.");
assert.match(sconstruct, /runtime_shared_object_target\(/, "runtime SharedObject targets must use the isolated output path helper.");
assert.match(
  sconstruct,
  /env\.subst\("\$SHOBJSUFFIX"\) or env\.subst\("\$OBJSUFFIX"\)/,
  "SharedObject targets must use SCons' shared suffix with the platform object suffix fallback.",
);
assert.match(sconstruct, /default_godot_cpp_dir = os\.path\.normpath\(os\.path\.join\("\.\.", "\.\.", "\.tools", "godot-cpp"\)\)/);
assert.doesNotMatch(sconstruct, /godot-cpp[\\/]scons[\\/]objects/, "godot-cpp's own library output path must not be variant-forked.");
assert.match(windowsV8BuildSource, /createWindowsV8BuildDescriptor/u);
assert.match(
  windowsV8BuildSource,
  /const preBuildInputPaths = windowsV8RuntimeBuildInputPaths[\s\S]*createBuildInputSnapshot\(root, preBuildInputPaths\);[\s\S]*childProcess\.spawnSync[\s\S]*const buildInputPaths = windowsV8RuntimeBuildInputPaths\(root, \{ target \}\);[\s\S]*writeNativeRuntimeArtifactProvenance/u,
  "Windows V8 构建必须在启动 SCons 前校验静态构建输入，并在构建完成后记录完整 provenance 输入闭包。",
);
assert.match(nativeRuntimeArtifactFreshnessSource, /runtimeVariant: "v8"/u);
assert.match(nativeRuntimeArtifactFreshnessSource, /lifetimeBackend: "public-gdextension-v1"/u);
assert.match(windowsV8BuildSource, /testProbes/u);

const windowsQuickJsTargets = getRuntimeSharedObjectTargets(
  runSConsDryRun(["platform=windows", "target=template_debug", "threads=yes", "precision=single", "dev_build=no", "ios_simulator=no", "runtime_object_root=output-isolation-test"]),
  "output-isolation-test",
);
assert.ok(windowsQuickJsTargets.length > 0, "Windows dry-run must schedule runtime SharedObject builders.");
assert.ok(windowsQuickJsTargets.every(target => target.endsWith(".obj")), "Windows SharedObject dry-run targets must end in .obj.");
assert.ok(windowsQuickJsTargets.every(target => !/\.(?:c|cpp)$/i.test(target)), "Windows SharedObject targets must not retain source suffixes.");
assert.ok(
  windowsQuickJsTargets.some(target => /o[0-9a-f]{20}(?:\.[A-Za-z0-9_-]+)*\.obj$/i.test(target)),
  "Windows dry-run must isolate C source objects with an explicit .obj target.",
);

const windowsV8Targets = getRuntimeSharedObjectTargets(
  runSConsDryRun([
    "platform=windows",
    "target=template_debug",
    "runtime_variant=v8",
    "v8_backend_root=../../.third_party_cache/puerts-backend-v8/v8_13.6.233.17",
    "runtime_object_root=output-isolation-test-v8",
  ]),
  "output-isolation-test-v8",
);
assert.ok(windowsV8Targets.length > 0, "V8 Windows dry-run must schedule runtime SharedObject builders.");
assert.ok(windowsV8Targets.every(target => target.endsWith(".obj")), "V8 Windows SharedObject targets must end in .obj.");
for (const forbiddenTarget of [
  /backends[\\/]quickjs/iu,
  /backends[\\/]javascriptcore/iu,
  /third_party[\\/]quickjs-ng/iu,
  /[\\/]web[\\/]/iu,
  /unsupported_native_runtime_backend/iu,
]) {
  assert.ok(
    windowsV8Targets.every(target => !forbiddenTarget.test(target)),
    `V8 Windows dry-run 不得调度 ${forbiddenTarget}`,
  );
}
assert.throws(
  () => runSConsDryRun(["platform=windows", "target=template_debug", "runtime_variant=v8", "runtime_object_root=output-isolation-v8-missing"]),
  /V8.*include.*link|include.*link.*V8/i,
  "V8 dry-run must fail closed when no valid V8 include/link inputs are supplied.",
);

const axisRoots = new Set([
  getRuntimeObjectRoot(runSConsDryRun(["platform=windows", "target=template_debug", "threads=yes", "precision=single", "dev_build=no", "ios_simulator=no", "runtime_object_root=output-isolation-axis"]), "output-isolation-axis"),
  getRuntimeObjectRoot(runSConsDryRun(["platform=windows", "target=template_debug", "threads=no", "precision=single", "dev_build=no", "ios_simulator=no", "runtime_object_root=output-isolation-axis"]), "output-isolation-axis"),
  getRuntimeObjectRoot(runSConsDryRun(["platform=windows", "target=template_debug", "threads=yes", "precision=double", "dev_build=no", "ios_simulator=no", "runtime_object_root=output-isolation-axis"]), "output-isolation-axis"),
  getRuntimeObjectRoot(runSConsDryRun(["platform=windows", "target=template_debug", "threads=yes", "precision=single", "dev_build=yes", "ios_simulator=no", "runtime_object_root=output-isolation-axis"]), "output-isolation-axis"),
  getRuntimeObjectRoot(runSConsDryRun(["platform=windows", "target=template_debug", "threads=yes", "precision=single", "dev_build=no", "ios_simulator=yes", "runtime_object_root=output-isolation-axis"]), "output-isolation-axis"),
]);
assert.equal(axisRoots.size, 5, "Compile axes must produce distinct runtime object roots.");

for (const suffix of [".o", ".obj"]) {
  const builderTargets = runStandaloneSharedObjectDryRun(suffix);
  assert.equal(builderTargets.length, 2, "Standalone SCons builder dry-run must schedule both C and C++ objects.");
  assert.ok(builderTargets.every(target => target.endsWith(suffix)), `SCons SharedObject builder targets must end in ${suffix}.`);
  assert.notEqual(builderTargets[0], builderTargets[1], "Standalone C and C++ SharedObject targets must not collide.");
}

console.log("Native runtime build output isolation regression passed.");

function readPythonJson(script) {
  return JSON.parse(runPython(script));
}

function runPython(script) {
  try {
    return childProcess.execFileSync("python", ["-c", script], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const details = error.stderr || error.stdout || error.message;
    throw new Error(String(details).trim());
  }
}

function toPythonPath(filePath) {
  return filePath.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function normalizePathValues(values) {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value).replace(/\\/g, "/")]));
}

function listInTreeObjectFiles(directory) {
  const matches = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      matches.push(...listInTreeObjectFiles(target));
    } else if (entry.isFile() && /\.(?:o|os|obj)$/iu.test(entry.name)) {
      matches.push(path.relative(root, target).replace(/\\/g, "/"));
    }
  }
  return matches.sort();
}

function runSConsDryRun(argumentsList) {
  try {
    return childProcess.execFileSync("python", ["-m", "SCons", "-n", "--tree=derived,prune", "-C", runtimeDir, ...argumentsList], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    const details = error.stderr || error.stdout || error.message;
    throw new Error(String(details).trim());
  }
}

function getRuntimeSharedObjectTargets(dryRunOutput, objectRoot) {
  return [...new Set(dryRunOutput
    .replace(/\r/g, "")
    .split("\n")
    .map(line => line.replace(/^[\s|+\\-]*/, "").replace(/\\/g, "/"))
    .filter(line => line.includes(`${objectRoot}/`) && /\.(?:obj|o)$/.test(line)))];
}

function getRuntimeObjectRoot(dryRunOutput, objectRoot) {
  const target = getRuntimeSharedObjectTargets(dryRunOutput, objectRoot)[0];
  assert.ok(target, `SCons dry-run did not schedule a runtime target under ${objectRoot}.`);
  return target.split("/").slice(0, -2).join("/");
}

function runStandaloneSharedObjectDryRun(suffix) {
  const tempDir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "godottsx-shobj-"));
  try {
    fs.writeFileSync(path.join(tempDir, "same.cpp"), "int cpp_source() { return 0; }\n");
    fs.writeFileSync(path.join(tempDir, "same.c"), "int c_source(void) { return 0; }\n");
    fs.writeFileSync(
      path.join(tempDir, "SConstruct"),
      [
        "env = Environment()",
        `env['SHOBJSUFFIX'] = '${suffix}'`,
        `env.SharedObject(target='objects/same_cpp${suffix}', source='same.cpp')`,
        `env.SharedObject(target='objects/same_c${suffix}', source='same.c')`,
      ].join("\n"),
    );
    const output = childProcess.execFileSync("python", ["-m", "SCons", "-n", "-C", tempDir], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const normalizedOutput = output.replace(/\\/g, "/");
    const targets = ["same_cpp", "same_c"].filter(name => normalizedOutput.includes(`objects/${name}${suffix}`));
    assert.equal(targets.length, 2, `SCons dry-run did not emit explicit ${suffix} SharedObject targets.`);
    return targets.map(name => `objects/${name}${suffix}`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
