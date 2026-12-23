#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const defaultRoot = path.resolve(__dirname, "..", "..");

function captureWindowsEmsdkEnv(root, envScript) {
  const cmdInput = `@call "${envScript}" >nul\r\n@set\r\n@exit /b\r\n`;
  const res = childProcess.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/q"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, EMSDK_QUIET: "1" },
    input: cmdInput,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`加载 Emscripten 环境失败：${res.stderr || res.stdout || "unknown"}`);
  }
  const env = { ...process.env };
  for (const line of String(res.stdout || "").split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq > 0) env[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return env;
}

function resolveEmccCommand(root) {
  const emsdkRoot = path.join(root, ".tools", "emsdk");
  const emscriptenDir = path.join(emsdkRoot, "upstream", "emscripten");
  if (process.platform === "win32") {
    const envScript = path.join(emsdkRoot, "emsdk_env.bat");
    if (!fs.existsSync(envScript)) {
      throw new Error(`缺少 Emscripten 环境脚本：${envScript}`);
    }
    const env = captureWindowsEmsdkEnv(root, envScript);
    const pyExe =
      env.EMSDK_PYTHON ||
      path.join(emsdkRoot, "python", "3.13.3_64bit", "python.exe");
    return {
      env,
      emcc: { bin: pyExe, prefix: ["-E", path.join(emscriptenDir, "emcc.py")] },
      empp: { bin: pyExe, prefix: ["-E", path.join(emscriptenDir, "em++.py")] },
    };
  }
  return {
    env: { ...process.env, EMSDK_QUIET: "1" },
    emcc: { bin: path.join(emscriptenDir, "emcc"), prefix: [] },
    empp: { bin: path.join(emscriptenDir, "em++"), prefix: [] },
  };
}

function runTool(toolSpec, args, cwd, env) {
  const res = childProcess.spawnSync(toolSpec.bin, [...toolSpec.prefix, ...args], {
    cwd,
    env,
    encoding: "utf8",
    windowsHide: true,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`命令执行失败 (${path.basename(toolSpec.bin)} exit=${res.status}):\n${res.stdout || ""}\n${res.stderr || ""}`);
  }
  return res;
}

const SHIPPING_EXPORTS = [
  "_jb_hu_init",
  "_jb_hu_dispose",
  "_jb_hu_alloc",
  "_jb_hu_free",
  "_jb_hu_get_node_pos3d_buffer",
  "_jb_hu_set_master_key",
  "_jb_hu_get_last_error",
  "_jb_hu_get_last_trap_json",
  "_jb_hu_get_script_meta_json",
  "_jb_hu_load_vendor_jse",
  "_jb_hu_load_jse",
  "_jb_hu_call_tvm_f64",
  "_jb_hu_call_tvm_buf_step",
  "_jb_hu_instantiate_gdclass",
  "_jb_hu_tick_instance",
  "_jb_hu_tick_instance_n",
  "_jb_hu_call_instance_json",
  "_jb_hu_call_module_export_json",
];

function buildClangPrefixMapArgs(rootDir) {
  const absRoot = path.resolve(rootDir);
  let canonicalRoot = absRoot;
  try {
    canonicalRoot = fs.realpathSync.native ? fs.realpathSync.native(absRoot) : fs.realpathSync(absRoot);
  } catch {
    canonicalRoot = absRoot;
  }
  const posixRoot = canonicalRoot.replace(/\\/g, "/");
  const args = [`-ffile-prefix-map=${posixRoot}=.`];
  if (canonicalRoot !== posixRoot) {
    args.push(`-ffile-prefix-map=${canonicalRoot}=.`);
  }
  return args;
}

function buildHotUpdateWasmArtifacts(options = {}) {
  const root = path.resolve(options.root || defaultRoot);
  const prefixMapArgs = buildClangPrefixMapArgs(root);
  const outDir = options.outDir
    ? path.resolve(options.outDir)
    : path.join(root, "tools", "godottsx-hotupdate", "bin");
  fs.mkdirSync(outDir, { recursive: true });

  const qjsDir = path.join(root, "native", "godottsx_runtime", "third_party", "quickjs-ng");
  const vmDir = path.join(root, "native", "godottsx_hotupdate_vm");
  const { env, emcc, empp } = resolveEmccCommand(root);

  const tmpObjDir = fs.mkdtempSync(path.join(os.tmpdir(), "jb-hu-wasm-build-"));
  try {
    const qjsCFiles = ["quickjs.c", "dtoa.c", "libregexp.c", "libunicode.c"];

    function compileVariant({ disableParser, enableCompilerExport, outWasmPath, optFlag }) {
      const objs = [];
      const cDefines = [
        "-D_GNU_SOURCE",
        "-DCONFIG_VERSION=\"2026-01-01\"",
        ...(disableParser ? ["-DQJS_DISABLE_PARSER=1"] : []),
      ];
      for (const cFile of qjsCFiles) {
        const src = path.join(qjsDir, cFile);
        const obj = path.join(tmpObjDir, `${disableParser ? "ship" : "comp"}_${cFile}.o`);
        runTool(
          emcc,
          [
            optFlag,
            "-msimd128",
            "-fno-exceptions",
            "-Wno-implicit-const-int-float-conversion",
            "-Wno-unused-parameter",
            ...prefixMapArgs,
            `-I${qjsDir}`,
            ...cDefines,
            "-c",
            src,
            "-o",
            obj,
          ],
          root,
          env,
        );
        objs.push(obj);
      }

      const cppSources = ["ts_register_vm.cpp", "hotupdate_dual_vm.cpp"];
      for (const cppFile of cppSources) {
        const src = path.join(vmDir, cppFile);
        const obj = path.join(tmpObjDir, `${disableParser ? "ship" : "comp"}_${cppFile}.o`);
        runTool(
          empp,
          [
            "-O3",
            "-std=c++20",
            "-msimd128",
            "-fno-exceptions",
            "-fno-rtti",
            ...prefixMapArgs,
            `-I${qjsDir}`,
            `-I${vmDir}`,
            ...(disableParser ? ["-DQJS_DISABLE_PARSER=1"] : []),
            ...(enableCompilerExport ? ["-DJB_ENABLE_QJS_COMPILER=1"] : []),
            "-c",
            src,
            "-o",
            obj,
          ],
          root,
          env,
        );
        objs.push(obj);
      }

      const exportedList = enableCompilerExport
        ? [...SHIPPING_EXPORTS, "_jb_qjs_compile_commonjs_bytecode"]
        : SHIPPING_EXPORTS;

      runTool(
        empp,
        [
          "-O3",
          "-msimd128",
          "-fno-exceptions",
          "-fno-rtti",
          "-Wl,--strip-debug",
          "-Wl,--gc-sections",
          "-sSTANDALONE_WASM=1",
          "--no-entry",
          "-sALLOW_MEMORY_GROWTH=1",
          "-sINITIAL_MEMORY=8388608",
          "-sSTACK_SIZE=1048576",
          "-sERROR_ON_UNDEFINED_SYMBOLS=0",
          `-sEXPORTED_FUNCTIONS=[${exportedList.map((e) => `'${e}'`).join(",")}]`,
          ...objs,
          "-o",
          outWasmPath,
        ],
        root,
        env,
      );
    }

    const shippingWasmPath = path.join(outDir, "godottsx_hotupdate_vm.wasm");
    const shippingBrotliPath = path.join(outDir, "godottsx_hotupdate_vm.wasm.br");
    const compilerWasmPath = path.join(outDir, "qjs_compiler.wasm");

    // 1. Shipping Dual-Tier Minigame Hot-Update VM (-DQJS_DISABLE_PARSER=1: zero parser, zero eval, -Oz QuickJS + -O3 TVM/SIMD)
    compileVariant({
      disableParser: true,
      enableCompilerExport: false,
      outWasmPath: shippingWasmPath,
      optFlag: "-Oz",
    });

    // 2. Build-time CLI Compiler WASM (used in Node.js to precompile JS/npm modules to exact wasm32 QuickJS bytecode)
    compileVariant({
      disableParser: false,
      enableCompilerExport: true,
      outWasmPath: compilerWasmPath,
      optFlag: "-O2",
    });

    const shippingBytes = fs.readFileSync(shippingWasmPath);
    const brotliBytes = zlib.brotliCompressSync(shippingBytes, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
    });
    fs.writeFileSync(shippingBrotliPath, brotliBytes);

    // Validate WebAssembly module imports & exports (ensure zero __start_em_asm / eval!)
    const mod = new WebAssembly.Module(shippingBytes);
    const imports = WebAssembly.Module.imports(mod);
    const exports = WebAssembly.Module.exports(mod).map((e) => e.name);
    if (exports.includes("__start_em_asm") || exports.includes("__stop_em_asm")) {
      throw new Error("Shipping hot-update VM WASM must not contain EM_ASM eval segments.");
    }

    return {
      shippingWasmPath,
      shippingBrotliPath,
      compilerWasmPath,
      shippingSizeBytes: shippingBytes.length,
      shippingBrotliBytes: brotliBytes.length,
      compilerSizeBytes: fs.statSync(compilerWasmPath).size,
      imports,
      exports,
    };
  } finally {
    fs.rmSync(tmpObjDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const info = buildHotUpdateWasmArtifacts();
  console.log(
    JSON.stringify(
      {
        shippingWasmBytes: info.shippingSizeBytes,
        shippingWasmKiB: +(info.shippingSizeBytes / 1024).toFixed(2),
        shippingBrotliBytes: info.shippingBrotliBytes,
        shippingBrotliKiB: +(info.shippingBrotliBytes / 1024).toFixed(2),
        compilerWasmKiB: +(info.compilerSizeBytes / 1024).toFixed(2),
        imports: info.imports,
        exports: info.exports,
      },
      null,
      2,
    ),
  );
}

module.exports = {
  buildClangPrefixMapArgs,
  buildHotUpdateWasmArtifacts,
};
