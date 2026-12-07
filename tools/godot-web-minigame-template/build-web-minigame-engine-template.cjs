#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { generateWebCompactBindingsData } = require("../native-runtime-build-toolchain/generate-web-compact-bindings.cjs");
const { trimConfigToSconsFlags } = require("../godottsx-trim/trim-config-and-scanner.cjs");

const root = path.resolve(__dirname, "..", "..");
const godotSrcDir = path.join(root, ".tools", "godot-4.6.2-src");
const runtimeDir = path.join(root, "native", "godottsx_runtime");
const webStaticSconstructRelativePath = path.join("web", "web_static_sconstruct.py");
const staticOutDir = path.join(root, ".generated-checks", "web-static-runtime");
const customModulesDir = path.join(root, "tools", "godot-web-minigame-template", "custom_modules");
const emsdkRoot = path.join(root, ".tools", "emsdk");
const builtDlinkZipPath = path.join(godotSrcDir, "bin", "godot.web.template_release.wasm32.nothreads.dlink.zip");
const builtStaticZipPath = path.join(godotSrcDir, "bin", "godot.web.template_release.wasm32.nothreads.zip");
const targetDlinkTemplateZipPath = path.join(root, "godot-js-bridge-demo", "export_templates", "web_dlink_nothreads_release.zip");
const targetStaticTemplateZipPath = path.join(root, "godot-js-bridge-demo", "export_templates", "web_nothreads_release.zip");
const STATIC_TEMPLATE_ZIP_BY_PROFILE = Object.freeze({
  full: targetStaticTemplateZipPath,
  "3d-lite": path.join(root, "godot-js-bridge-demo", "export_templates", "web_nothreads_release_3d_lite.zip"),
  "2d-lite": path.join(root, "godot-js-bridge-demo", "export_templates", "web_nothreads_release_2d_lite.zip"),
  "2d-ultra": path.join(root, "godot-js-bridge-demo", "export_templates", "web_nothreads_release_2d_ultra.zip"),
});
const backupDir = path.join(root, ".generated-checks", "web-template-backup");
const jobs = Math.max(1, Math.min(os.cpus().length, 16));

const REQUIRED_TYPED_ABI_EXPORTS = Object.freeze([
  "godottsx_typed_abi_version",
  "godottsx_typed_abi_capabilities",
  "godottsx_typed_abi_runtime_id",
  "godottsx_typed_abi_alloc",
  "godottsx_typed_abi_free",
  "godottsx_typed_abi_dispatch_v2",
  "godottsx_typed_abi_resume_v2",
  "godottsx_typed_abi_discard_v2",
  "godottsx_typed_container_batch_read",
  "godottsx_typed_container_batch_write",
]);

const REQUIRED_FAST_TYPED_ABI_EXPORTS = Object.freeze([
  "godottsx_web_fast_call_0",
  "godottsx_web_fast_call_bool1",
  "godottsx_web_fast_call_num1",
  "godottsx_web_fast_call_str1",
  "godottsx_web_fast_call_obj1",
  "godottsx_web_fast_call_vec2",
  "godottsx_web_fast_call_vec3",
  "godottsx_web_fast_call_num2",
  "godottsx_web_fast_call_vec3_2",
  "godottsx_web_fast_get_prop",
  "godottsx_web_fast_set_bool",
  "godottsx_web_fast_set_number",
  "godottsx_web_fast_set_str",
  "godottsx_web_fast_set_vec2",
  "godottsx_web_fast_set_vec3",
  "godottsx_web_fast_set_vec4",
  "godottsx_web_fast_set_obj",
  "godottsx_web_fast_construct",
  "godottsx_web_fast_singleton_0",
  "godottsx_web_fast_singleton_int1",
  "godottsx_web_fast_singleton_str1",
  "godottsx_web_fast_free_object",
]);

// 小游戏真机（尤其抖音安卓 Krypton / 较旧 V8）只稳定兼容 MVP + bulk-memory/mutable-globals/nontrapping/sign-ext/simd/multivalue；
// 严禁传 `--all-features`，否则 Binaryen `wasm-opt -Oz` 会自动启用 `--enable-gc`/`--enable-reference-types`，
// 把内部函数签名改写为 `0x64`（WasmGC ref），导致旧 V8 报 `invalid value type 'stringref'` 拒绝实例化。
const WASM_OPT_MINIGAME_COMPAT_FEATURE_FLAGS = Object.freeze([
  "--mvp-features",
  "--enable-bulk-memory",
  "--enable-mutable-globals",
  "--enable-nontrapping-float-to-int",
  "--enable-sign-ext",
  "--enable-simd",
  "--enable-multivalue",
]);
const ALLOWED_MINIGAME_WASM_VALTYPES = new Set([0x7f, 0x7e, 0x7d, 0x7c, 0x7b]);

// 通用 2D+3D 商业小游戏官方 SCons 模块裁剪开关（保留完整 2D/3D 场景、物理、寻路、常规 GUI、音频、纹理压缩与 GDExtension 动态链接）
const WEB_MINIGAME_COMMON_SCONS_FLAGS = [
  "platform=web",
  "target=template_release",
  "arch=wasm32",
  "threads=no",
  "optimize=size",
  "disable_advanced_gui=yes",
  "disable_xr=yes",
  "module_GodotJS_enabled=no",
  "module_gdscript_enabled=no",
  "module_mono_enabled=no",
  "module_jolt_physics_enabled=no",
  "module_text_server_adv_enabled=no",
  "module_text_server_fb_enabled=yes",
  "module_gltf_enabled=no",
  "module_fbx_enabled=no",
  "module_csg_enabled=no",
  "module_vhacd_enabled=no",
  "module_xatlas_unwrap_enabled=no",
  "module_meshoptimizer_enabled=no",
  "module_lightmapper_rd_enabled=no",
  "module_openxr_enabled=no",
  "module_webxr_enabled=no",
  "module_mobile_vr_enabled=no",
  "module_camera_enabled=no",
  "module_webrtc_enabled=no",
  "module_websocket_enabled=no",
  "module_enet_enabled=no",
  "module_upnp_enabled=no",
  "module_multiplayer_enabled=no",
  "module_jsonrpc_enabled=no",
  "module_mbedtls_enabled=no",
  "module_theora_enabled=no",
  "module_interactive_music_enabled=no",
  "module_betsy_enabled=no",
  "module_cvtt_enabled=no",
  "module_dds_enabled=no",
  "module_hdr_enabled=no",
  "module_tga_enabled=no",
  "module_bmp_enabled=no",
  "module_objectdb_profiler_enabled=no",
];

const WEB_MINIGAME_SCONS_FLAGS = [
  ...WEB_MINIGAME_COMMON_SCONS_FLAGS.slice(0, 4),
  "dlink_enabled=yes",
  ...WEB_MINIGAME_COMMON_SCONS_FLAGS.slice(4),
];

const WEB_MINIGAME_STATIC_SCONS_FLAGS = [
  ...WEB_MINIGAME_COMMON_SCONS_FLAGS.slice(0, 4),
  "dlink_enabled=no",
  ...WEB_MINIGAME_COMMON_SCONS_FLAGS.slice(4),
  `custom_modules=${customModulesDir.replace(/\\/g, "/")}`,
];

const WEB_MINIGAME_PROFILE_FLAGS = Object.freeze({
  full: Object.freeze([]),
  "3d-lite": Object.freeze([
    "disable_physics_2d=yes",
    "disable_navigation_2d=yes",
    "disable_navigation_3d=yes",
    "module_godot_physics_2d_enabled=no",
    "module_navigation_2d_enabled=no",
    "module_navigation_3d_enabled=no",
    "module_gridmap_enabled=no",
    "module_noise_enabled=no",
    "module_svg_enabled=no",
    "module_tinyexr_enabled=no",
    "module_zip_enabled=no",
    "module_regex_enabled=no",
    "module_astcenc_enabled=no",
    "module_etcpak_enabled=no",
    "module_bcdec_enabled=no",
    "module_ktx_enabled=no",
    "module_msdfgen_enabled=no",
    "module_webp_enabled=no",
  ]),
  "2d-lite": Object.freeze([
    "disable_3d=yes",
    "disable_physics_3d=yes",
    "disable_navigation_2d=yes",
    "disable_navigation_3d=yes",
    "module_godot_physics_3d_enabled=no",
    "module_navigation_2d_enabled=no",
    "module_navigation_3d_enabled=no",
    "module_gridmap_enabled=no",
    "module_noise_enabled=no",
    "module_svg_enabled=no",
    "module_tinyexr_enabled=no",
    "module_zip_enabled=no",
    "module_regex_enabled=no",
    "module_astcenc_enabled=no",
    "module_etcpak_enabled=no",
    "module_bcdec_enabled=no",
    "module_ktx_enabled=no",
    "module_msdfgen_enabled=no",
    "module_webp_enabled=no",
  ]),
  // 极限纯 2D 小游戏裁剪档位（Brotli q11 实测 ~2.91 MiB / 3.06 MB）：
  // 适用于无内置 2D 物理与内置动态矢量字体（TextServerFB/FreeType）需求的轻量纯 2D 项目（文字走位图字/图集字或平台字体），可直接装入 4 MB 主包。
  "2d-ultra": Object.freeze([
    "debug_symbols=no",
    "deprecated=no",
    "minizip=no",
    "brotli=no",
    "vulkan=no",
    "use_volk=no",
    "disable_exceptions=yes",
    "disable_3d=yes",
    "disable_physics_2d=yes",
    "disable_physics_3d=yes",
    "disable_navigation_2d=yes",
    "disable_navigation_3d=yes",
    "disable_overrides=yes",
    "module_text_server_fb_enabled=no",
    "module_freetype_enabled=no",
    "module_godot_physics_2d_enabled=no",
    "module_godot_physics_3d_enabled=no",
    "module_navigation_2d_enabled=no",
    "module_navigation_3d_enabled=no",
    "module_basis_universal_enabled=no",
    "module_astcenc_enabled=no",
    "module_etcpak_enabled=no",
    "module_bcdec_enabled=no",
    "module_ktx_enabled=no",
    "module_hdr_enabled=no",
    "module_tga_enabled=no",
    "module_bmp_enabled=no",
    "module_jpg_enabled=no",
    "module_webp_enabled=no",
    "module_svg_enabled=no",
    "module_tinyexr_enabled=no",
    "module_ogg_enabled=no",
    "module_vorbis_enabled=no",
    "module_mp3_enabled=no",
    "module_gridmap_enabled=no",
    "module_noise_enabled=no",
    "module_raycast_enabled=no",
    "module_msdfgen_enabled=no",
    "module_regex_enabled=no",
    "module_zip_enabled=no",
  ]),
});

function resolvePython() {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", process.platform === "win32" ? "python.exe" : "python"),
    process.platform === "win32" ? "python.exe" : "python3",
    "python",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!path.isAbsolute(candidate) || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error("未找到可用于编译 Godot Web 导出模板的 Python 3（请检查 .tools/py-scons）。");
}

function captureWindowsEnvironment(envScript) {
  const commandInput = `@call "${envScript}" >nul\r\n@set\r\n@exit /b\r\n`;
  const result = childProcess.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/q"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, EMSDK_QUIET: "1" },
    input: commandInput,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`加载 Emscripten 环境失败：${String(result.stderr || result.stdout || "unknown error").trim()}`);
  }
  const environment = { ...process.env };
  for (const line of String(result.stdout || "").split(/\r?\n/)) {
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    environment[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return environment;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

// WebGL2 标准最低片元着色器 uniform 向量上限为 256（微信开发者工具模拟器 SwiftShader 及部分移动端 GPU 均为 256）。
// Godot 4.6 默认 MAX_DIRECTIONAL_LIGHTS=8 会仅在平行光阴影 UBO 上占用 184 个 vec4，导致标准 PBR 材质达到 261 个 vec4 超限。
// 将 GLES3 平行光槽位统一收敛为 4（与 sky_globals.max_directional_lights=4 对齐），可直降 92 个 vec4（261 -> 169 <= 256）且保持 C++/GLSL 阴影索引完全对称。
function ensureGles3Webgl2UniformBudgetPatch(srcRoot) {
  const rasterizerPath = path.join(srcRoot, "drivers", "gles3", "rasterizer_scene_gles3.cpp");
  if (!fs.existsSync(rasterizerPath)) {
    throw new Error(`缺少 GLES3 场景渲染器源码文件：${rasterizerPath}`);
  }
  const original = fs.readFileSync(rasterizerPath, "utf8");
  if (original.includes("GLES3_MAX_DIRECTIONAL_LIGHTS")) {
    return false;
  }
  const anchorPattern = /(#ifdef GLES3_ENABLED\r?\n)/;
  if (!anchorPattern.test(original)) {
    throw new Error("未能在 rasterizer_scene_gles3.cpp 中定位 #ifdef GLES3_ENABLED 锚点。");
  }
  let patched = original.replace(
    anchorPattern,
    "$1\nstatic constexpr uint32_t GLES3_MAX_DIRECTIONAL_LIGHTS = 4;\n",
  );
  patched = patched.replace(/\bRendererSceneRender::MAX_DIRECTIONAL_LIGHTS\b/g, "GLES3_MAX_DIRECTIONAL_LIGHTS");
  patched = patched.replace(/\bMAX_DIRECTIONAL_LIGHTS\b/g, "GLES3_MAX_DIRECTIONAL_LIGHTS");
  if (patched === original) {
    throw new Error("未能将 GLES3_MAX_DIRECTIONAL_LIGHTS 写入 rasterizer_scene_gles3.cpp。");
  }
  fs.writeFileSync(rasterizerPath, patched, "utf8");
  return true;
}

// Emscripten 下 clock_gettime() 会编译为 WASI _clock_time_get(i32, i64, i32)，每次引擎调用 get_ticks_usec() 都会触发 V8 js-to-wasm i64 BigInt 堆装箱。
// 在 WEB_ENABLED 下改用 emscripten_get_now() (f64 毫秒)，彻底消除每帧时钟 BigInt 分配。
function ensureWebEmscriptenClockPatch(srcRoot) {
  const osUnixPath = path.join(srcRoot, "drivers", "unix", "os_unix.cpp");
  if (!fs.existsSync(osUnixPath)) {
    throw new Error(`缺少 Unix OS 源码文件：${osUnixPath}`);
  }
  const original = fs.readFileSync(osUnixPath, "utf8");
  const sentinel = "/* GODOTTSX_WEB_EMSCRIPTEN_CLOCK_PATCH */";
  if (original.includes(sentinel) || original.includes("_web_clock_start_ms")) {
    return false;
  }

  let patched = original;

  const headerAnchor = /(\r?\nstatic uint64_t _clock_start = 0;\r?\n)/;
  if (!headerAnchor.test(patched)) {
    throw new Error("未能在 os_unix.cpp 中定位 static uint64_t _clock_start = 0; 锚点。");
  }
  patched = patched.replace(
    headerAnchor,
    `\n${sentinel}\n#ifdef WEB_ENABLED\n#include <emscripten/emscripten.h>\n#endif$1`,
  );

  const setupClockAnchor = /(\t_clock_start = mach_absolute_time\(\) \* _clock_scale;\r?\n\}\r?\n)(#else\r?\n#if defined\(CLOCK_MONOTONIC_RAW\) && !defined\(WEB_ENABLED\))/;
  if (!setupClockAnchor.test(patched)) {
    throw new Error("未能在 os_unix.cpp 中定位 _setup_clock() 的 #else 锚点。");
  }
  patched = patched.replace(
    setupClockAnchor,
    "$1#elif defined(WEB_ENABLED)\nstatic double _web_clock_start_ms = 0.0;\nstatic void _setup_clock() {\n\t_web_clock_start_ms = emscripten_get_now();\n\t_clock_start = static_cast<uint64_t>(_web_clock_start_ms * 1000.0);\n}\n$2",
  );

  const getTicksAnchor = /(uint64_t OS_Unix::get_ticks_usec\(\) const \{\r?\n#if defined\(__APPLE__\)\r?\n\tuint64_t longtime = mach_absolute_time\(\) \* _clock_scale;\r?\n)(#else\r?\n\t\/\/ Unchecked return\. Static analyzers might complain\.)/;
  if (!getTicksAnchor.test(patched)) {
    throw new Error("未能在 os_unix.cpp 中定位 OS_Unix::get_ticks_usec() 的 #else 锚点。");
  }
  patched = patched.replace(
    getTicksAnchor,
    "$1#elif defined(WEB_ENABLED)\n\tconst double elapsed_ms = emscripten_get_now() - _web_clock_start_ms;\n\tuint64_t longtime = _clock_start + (elapsed_ms > 0.0 ? static_cast<uint64_t>(elapsed_ms * 1000.0) : 0);\n$2",
  );

  if (patched === original) {
    throw new Error("未能将 Emscripten 时钟补丁写入 os_unix.cpp。");
  }
  fs.writeFileSync(osUnixPath, patched, "utf8");
  return true;
}

function resolveCliOption(argv, flagName, defaultValue) {
  let value = defaultValue;
  const prefix = `--${flagName}=`;
  const flag = `--${flagName}`;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || "");
    if (arg.startsWith(prefix)) {
      value = arg.slice(prefix.length).trim().toLowerCase();
    } else if (arg === flag && i + 1 < argv.length) {
      value = String(argv[i + 1] || "").trim().toLowerCase();
      i += 1;
    }
  }
  return value;
}

function resolveBuildMode(argv = process.argv.slice(2)) {
  const mode = resolveCliOption(argv, "mode", "static");
  if (mode !== "static" && mode !== "dlink") {
    throw new Error(`无效的 Web 导出模板构建模式：${mode}（可选：static、dlink）。`);
  }
  return mode;
}

function resolveBuildProfile(argv = process.argv.slice(2)) {
  const profile = resolveCliOption(argv, "profile", "full");
  if (!Object.prototype.hasOwnProperty.call(WEB_MINIGAME_PROFILE_FLAGS, profile)) {
    throw new Error(`无效的 Web 导出模板裁剪档位：${profile}（可选：full、3d-lite、2d-lite、2d-ultra）。`);
  }
  return profile;
}

/** 按 `key=value` 的 `key` 合并多组 SCons 参数，后置覆盖前置并保持顺序去重。 */
function mergeSconsFlags(...flagGroups) {
  const merged = [];
  const indexByKey = new Map();
  for (const group of flagGroups) {
    if (!Array.isArray(group)) continue;
    for (const rawFlag of group) {
      const flag = String(rawFlag || "").trim();
      if (!flag) continue;
      const eqIndex = flag.indexOf("=");
      const key = eqIndex > 0 ? flag.slice(0, eqIndex) : flag;
      if (indexByKey.has(key)) {
        merged[indexByKey.get(key)] = flag;
      } else {
        indexByKey.set(key, merged.length);
        merged.push(flag);
      }
    }
  }
  return merged;
}

function resolveLtoMode(argv = process.argv.slice(2), mode = "static") {
  const lto = resolveCliOption(argv, "lto", mode === "static" ? "full" : "auto");
  if (!["full", "thin", "auto"].includes(lto)) {
    throw new Error(`无效的 LTO 选项：${lto}（可选：full、thin、auto）。`);
  }
  return lto;
}

function resolveWasmOptMode(argv = process.argv.slice(2), mode = "static") {
  const wasmOpt = resolveCliOption(argv, "wasm-opt", mode === "static" ? "oz" : "none");
  if (!["oz", "os", "strip", "none"].includes(wasmOpt)) {
    throw new Error(`无效的 wasm-opt 选项：${wasmOpt}（可选：oz、os、strip、none）。`);
  }
  return wasmOpt;
}

function resolveWasmOptBinary() {
  const exeName = process.platform === "win32" ? "wasm-opt.exe" : "wasm-opt";
  const candidate = path.join(emsdkRoot, "upstream", "bin", exeName);
  if (fs.existsSync(candidate)) {
    return candidate;
  }
  throw new Error(`未找到 Binaryen wasm-opt 工具：${candidate}`);
}

function optimizeMainWasmAndRepackZip(python, builtZipPath, targetTemplateZipPath, mainWasmPath, wasmOptMode, env) {
  const rawBytes = fs.statSync(mainWasmPath).size;
  if (wasmOptMode === "none") {
    fs.mkdirSync(path.dirname(targetTemplateZipPath), { recursive: true });
    fs.copyFileSync(builtZipPath, targetTemplateZipPath);
    return { mainWasmRawBytes: rawBytes, mainWasmAfterOptBytes: rawBytes };
  }
  const wasmOptBin = resolveWasmOptBinary();
  const optArgs = [];
  if (wasmOptMode === "oz") {
    optArgs.push("-Oz");
  } else if (wasmOptMode === "os") {
    optArgs.push("-Os");
  } else {
    optArgs.push("--dce", "--merge-functions");
  }
  optArgs.push(...WASM_OPT_MINIGAME_COMPAT_FEATURE_FLAGS, "--strip-debug", "--strip-producers");
  const tmpOptPath = `${mainWasmPath}.opt.tmp`;
  if (fs.existsSync(tmpOptPath)) {
    fs.unlinkSync(tmpOptPath);
  }
  runCommandOrThrow(
    wasmOptBin,
    [...optArgs, "-o", tmpOptPath, mainWasmPath],
    env,
    `Binaryen wasm-opt（${wasmOptMode}）优化失败`,
  );
  assertWasmTypedAbiExports(tmpOptPath);
  assertWasmMiniGameFeatureCompat(tmpOptPath, `wasm-opt(${wasmOptMode}) 输出主模块`);
  fs.renameSync(tmpOptPath, mainWasmPath);
  const afterOptBytes = fs.statSync(mainWasmPath).size;

  fs.mkdirSync(path.dirname(targetTemplateZipPath), { recursive: true });
  const repackScript = [
    "import sys, zipfile",
    "src_zip, dst_zip, wasm_path = sys.argv[1], sys.argv[2], sys.argv[3]",
    "with zipfile.ZipFile(src_zip, 'r') as zin, zipfile.ZipFile(dst_zip, 'w', zipfile.ZIP_DEFLATED) as zout:",
    "    for info in zin.infolist():",
    "        if info.filename == 'godot.wasm':",
    "            zout.write(wasm_path, 'godot.wasm', compress_type=zipfile.ZIP_DEFLATED)",
    "        else:",
    "            zout.writestr(info, zin.read(info.filename))",
  ].join("\n");
  runCommandOrThrow(
    python,
    ["-c", repackScript, builtZipPath, targetTemplateZipPath, mainWasmPath],
    env,
    "重打包优化后的 Web 导出模板压缩包失败",
  );
  return { mainWasmRawBytes: rawBytes, mainWasmAfterOptBytes: afterOptBytes };
}

function runCommandOrThrow(command, args, env, failureMessage) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${failureMessage}（退出码 ${result.status ?? 1}）。`);
  }
}

function assertWasmTypedAbiExports(wasmPath) {
  if (!fs.existsSync(wasmPath)) {
    throw new Error(`未找到待校验的 WebAssembly 文件：${wasmPath}`);
  }
  const wasmModule = new WebAssembly.Module(fs.readFileSync(wasmPath));
  const exportMap = new Map(
    WebAssembly.Module.exports(wasmModule).map(entry => [entry.name, entry.kind]),
  );
  const required = [...REQUIRED_TYPED_ABI_EXPORTS, ...REQUIRED_FAST_TYPED_ABI_EXPORTS];
  const missing = required.filter(
    name => exportMap.get(name) !== "function",
  );
  if (missing.length > 0) {
    throw new Error(
      `静态单 .wasm 模板缺少必需的 Typed ABI v2 函数导出：${missing.join(", ")}`,
    );
  }
  return required.length;
}

function assertWasmMiniGameFeatureCompat(wasmPathOrBuffer, label = "WebAssembly 模块") {
  const bytes = Buffer.isBuffer(wasmPathOrBuffer) || wasmPathOrBuffer instanceof Uint8Array
    ? Buffer.from(wasmPathOrBuffer.buffer, wasmPathOrBuffer.byteOffset, wasmPathOrBuffer.byteLength)
    : fs.readFileSync(String(wasmPathOrBuffer));
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error(`${label} 不是合法的 WebAssembly 二进制模块（魔数不匹配）。`);
  }
  let pos = 8;
  function readUleb(context) {
    let result = 0;
    let shift = 0;
    while (pos < bytes.length) {
      const b = bytes[pos++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) {
        return result >>> 0;
      }
      shift += 7;
      if (shift > 35) {
        throw new Error(`${label} LEB128 编码越界（${context} @+${pos - 1}）。`);
      }
    }
    throw new Error(`${label} 在读取 ${context} 时意外截断。`);
  }
  let typeCount = 0;
  while (pos < bytes.length) {
    const sectionId = bytes[pos++];
    const sectionSize = readUleb(`section(${sectionId}) size`);
    const sectionEnd = pos + sectionSize;
    if (sectionEnd > bytes.length) {
      throw new Error(`${label} section(${sectionId}) 长度越界。`);
    }
    if (sectionId === 13) {
      throw new Error(`${label} 包含 Tag/Exception-Handling section(13) @+${pos - 1}，不兼容小游戏真机运行环境。`);
    }
    if (sectionId === 1) {
      typeCount = readUleb("type section count");
      for (let i = 0; i < typeCount; i += 1) {
        const formOffset = pos;
        const form = bytes[pos++];
        if (form !== 0x60) {
          throw new Error(
            `${label} Type[${i}] 含不兼容复合类型 form=0x${form.toString(16)} @+${formOffset}（疑似 WasmGC）。`,
          );
        }
        for (const kindLabel of ["param", "result"]) {
          const count = readUleb(`Type[${i}].${kindLabel} count`);
          for (let j = 0; j < count; j += 1) {
            const valOffset = pos;
            const valType = bytes[pos++];
            if (!ALLOWED_MINIGAME_WASM_VALTYPES.has(valType)) {
              const hint = valType === 0x64 || valType === 0x63
                ? "（WasmGC ref / 旧 V8 会报 invalid value type 'stringref'）"
                : "";
              throw new Error(
                `${label} Type[${i}].${kindLabel}[${j}] 含小游戏真机不兼容值类型 0x${valType.toString(16)} @+${valOffset}${hint}。`,
              );
            }
          }
        }
      }
    }
    pos = sectionEnd;
  }
  return { typeCount, byteLength: bytes.length };
}

function main() {
  const argv = process.argv.slice(2);
  const mode = resolveBuildMode(argv);
  const profile = resolveBuildProfile(argv);
  const lto = resolveLtoMode(argv, mode);
  const wasmOpt = resolveWasmOptMode(argv, mode);
  const repackOnly = argv.includes("--repack-only");
  const trimConfigFlag = argv.find((a) => a.startsWith("--trim-config="));
  const trimConfigPath = trimConfigFlag ? path.resolve(trimConfigFlag.slice("--trim-config=".length)) : "";
  const customTrimFlags = trimConfigPath
    ? trimConfigToSconsFlags(JSON.parse(fs.readFileSync(trimConfigPath, "utf8")))
    : [];
  if (repackOnly && mode !== "static") {
    throw new Error("--repack-only 仅支持 --mode=static。");
  }
  const python = resolvePython();
  const envScript = path.join(emsdkRoot, process.platform === "win32" ? "emsdk_env.bat" : "emsdk_env.sh");
  if (!repackOnly && !fs.existsSync(godotSrcDir)) {
    throw new Error(`缺少本地 Godot 4.6.2 源码目录：${godotSrcDir}`);
  }
  if (!repackOnly && !fs.existsSync(envScript)) {
    throw new Error(`缺少 Emscripten 环境脚本：${envScript}`);
  }

  if (!repackOnly) {
    ensureGles3Webgl2UniformBudgetPatch(godotSrcDir);
    ensureWebEmscriptenClockPatch(godotSrcDir);
  }

  const builtZipPath = mode === "static" ? builtStaticZipPath : builtDlinkZipPath;
  const targetTemplateZipPath = mode === "static"
    ? STATIC_TEMPLATE_ZIP_BY_PROFILE[profile]
    : targetDlinkTemplateZipPath;
  const backupPrefix = mode === "static"
    ? (profile === "full" ? "web_nothreads_release" : `web_nothreads_release_${profile.replace(/-/g, "_")}`)
    : "web_dlink_nothreads_release";

  if (fs.existsSync(targetTemplateZipPath)) {
    const existingSha = sha256File(targetTemplateZipPath).slice(0, 8);
    fs.mkdirSync(backupDir, { recursive: true });
    const backupPath = path.join(backupDir, `${backupPrefix}.${existingSha}.zip`);
    if (!fs.existsSync(backupPath)) {
      fs.copyFileSync(targetTemplateZipPath, backupPath);
    }
  }

  const mainStaticWasmPath = path.join(godotSrcDir, "bin", "godot.web.template_release.wasm32.nothreads.wasm");
  let sconsEnv = { ...process.env, EMSDK_QUIET: "1" };

  if (repackOnly) {
    if (!fs.existsSync(builtZipPath)) {
      throw new Error(`--repack-only 缺少未优化静态构建产物：${builtZipPath}`);
    }
    const extractScript = [
      "import sys, zipfile",
      "src_zip, dst_wasm = sys.argv[1], sys.argv[2]",
      "with zipfile.ZipFile(src_zip, 'r') as zin:",
      "    with open(dst_wasm, 'wb') as fout:",
      "        fout.write(zin.read('godot.wasm'))",
    ].join("\n");
    fs.mkdirSync(path.dirname(mainStaticWasmPath), { recursive: true });
    runCommandOrThrow(
      python,
      ["-c", extractScript, builtZipPath, mainStaticWasmPath],
      sconsEnv,
      "从 builtStaticZipPath 提取未优化 godot.wasm 失败",
    );
  } else {
    if (fs.existsSync(builtZipPath)) {
      fs.unlinkSync(builtZipPath);
    }

    const baseBuildEnv = captureWindowsEnvironment(envScript);
    sconsEnv = { ...baseBuildEnv, EMSDK_QUIET: "1" };

    if (mode === "static") {
      generateWebCompactBindingsData({ root });
      fs.mkdirSync(staticOutDir, { recursive: true });
      const staticSconsArgs = [
        "-m",
        "SCons",
        "-C",
        runtimeDir,
        "-f",
        webStaticSconstructRelativePath,
        `-j${jobs}`,
        `static_out_dir=${staticOutDir.replace(/\\/g, "/")}`,
      ];
      runCommandOrThrow(
        python,
        staticSconsArgs,
        sconsEnv,
        "GodotTSX 静态 Web 运行时归档构建失败",
      );

      const staticRuntimeLibPath = path.join(staticOutDir, "libgodottsx_web_static.a").replace(/\\/g, "/");
      const staticGodotCppLibPath = path.join(staticOutDir, "libgodot_cpp_web_static.a").replace(/\\/g, "/");
      if (!fs.existsSync(staticRuntimeLibPath) || !fs.existsSync(staticGodotCppLibPath)) {
        throw new Error("未能生成静态链接所需的 libgodottsx_web_static.a 或 libgodot_cpp_web_static.a。");
      }
      sconsEnv.GODOTTSX_STATIC_RUNTIME_LIB = staticRuntimeLibPath;
      sconsEnv.GODOTTSX_STATIC_GODOT_CPP_LIB = staticGodotCppLibPath;
    }

    const baseSconsFlags = mode === "static" ? WEB_MINIGAME_STATIC_SCONS_FLAGS : WEB_MINIGAME_SCONS_FLAGS;
    const profileFlags = mode === "static" ? WEB_MINIGAME_PROFILE_FLAGS[profile] : [];
    const sconsFlags = mergeSconsFlags(baseSconsFlags, profileFlags, customTrimFlags, [`lto=${lto}`]);
    const sconsArgs = ["-m", "SCons", "-C", godotSrcDir, `-j${jobs}`, ...sconsFlags];
    runCommandOrThrow(
      python,
      sconsArgs,
      sconsEnv,
      `Godot Web 小游戏${mode === "static" ? `静态单 Wasm（${profile}）` : "精简"}导出模板构建失败`,
    );
  }

  if (!fs.existsSync(builtZipPath)) {
    throw new Error(`未找到生成的 Godot Web 导出模板压缩包：${builtZipPath}`);
  }

  if (mode === "static") {
    const mainWasmPath = mainStaticWasmPath;
    const mainJsPath = path.join(godotSrcDir, "bin", "godot.web.template_release.wasm32.nothreads.js");
    const typedAbiExportsCount = assertWasmTypedAbiExports(mainWasmPath);
    const optStats = optimizeMainWasmAndRepackZip(python, builtZipPath, targetTemplateZipPath, mainWasmPath, wasmOpt, sconsEnv);
    const mainWasmBytesBuffer = fs.readFileSync(mainWasmPath);
    const mainWasmBrotliBytes = zlib.brotliCompressSync(mainWasmBytesBuffer).length;
    const summary = {
      mode,
      profile,
      lto,
      wasmOpt,
      repackOnly,
      templateZipPath: path.relative(root, targetTemplateZipPath).replace(/\\/g, "/"),
      templateZipBytes: fs.statSync(targetTemplateZipPath).size,
      templateZipSha256: sha256File(targetTemplateZipPath),
      mainWasmRawBytes: optStats.mainWasmRawBytes,
      mainWasmAfterOptBytes: optStats.mainWasmAfterOptBytes,
      mainWasmBytes: optStats.mainWasmAfterOptBytes,
      mainWasmBrotliBytes,
      mainJsBytes: fs.existsSync(mainJsPath) ? fs.statSync(mainJsPath).size : 0,
      typedAbiExportsCount,
    };
    console.log(`Godot Web 小游戏静态单 .wasm 导出模板已生成：\n${JSON.stringify(summary, null, 2)}`);
    return;
  }

  fs.mkdirSync(path.dirname(targetTemplateZipPath), { recursive: true });
  fs.copyFileSync(builtZipPath, targetTemplateZipPath);

  const sideWasmPath = path.join(godotSrcDir, "bin", "godot.side.web.template_release.wasm32.nothreads.dlink.wasm");
  const mainWasmPath = path.join(godotSrcDir, "bin", "godot.web.template_release.wasm32.nothreads.dlink.wasm");
  const summary = {
    mode,
    templateZipPath: path.relative(root, targetTemplateZipPath).replace(/\\/g, "/"),
    templateZipBytes: fs.statSync(targetTemplateZipPath).size,
    templateZipSha256: sha256File(targetTemplateZipPath),
    sideWasmBytes: fs.existsSync(sideWasmPath) ? fs.statSync(sideWasmPath).size : 0,
    mainWasmBytes: fs.existsSync(mainWasmPath) ? fs.statSync(mainWasmPath).size : 0,
  };
  console.log(`Godot Web 小游戏精简导出模板已生成：\n${JSON.stringify(summary, null, 2)}`);
}

if (require.main === module) {
  main();
}

module.exports = {
  REQUIRED_FAST_TYPED_ABI_EXPORTS,
  REQUIRED_TYPED_ABI_EXPORTS,
  STATIC_TEMPLATE_ZIP_BY_PROFILE,
  WASM_OPT_MINIGAME_COMPAT_FEATURE_FLAGS,
  WEB_MINIGAME_PROFILE_FLAGS,
  WEB_MINIGAME_SCONS_FLAGS,
  WEB_MINIGAME_STATIC_SCONS_FLAGS,
  assertWasmMiniGameFeatureCompat,
  assertWasmTypedAbiExports,
  ensureGles3Webgl2UniformBudgetPatch,
  ensureWebEmscriptenClockPatch,
  main,
  mergeSconsFlags,
  resolveBuildProfile,
  resolveLtoMode,
  resolveWasmOptMode,
};
