#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { writeNativeRuntimeArtifactProvenance } = require("./native-runtime-artifact-freshness.cjs");
const { generateWebCompactBindingsData } = require("./generate-web-compact-bindings.cjs");
const {
  isAotTsFile,
  canAutoCompileNormalTsModuleAsAot,
  compileProjectAotWebSideCpp,
} = require("../jsbradge-aot/compile-ts-aot.cjs");
const { scalarizeTsVectorSource } = require("../jsbradge-vector-scalarizer/scalarize-ts-vectors.cjs");

const defaultRoot = path.resolve(__dirname, "..", "..");

function collectProjectAutoAotFiles(root, projectSourceDir) {
  const results = [];
  if (!projectSourceDir || !fs.existsSync(projectSourceDir)) return results;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (
        ent.name === "node_modules" ||
        ent.name === "dist" ||
        ent.name === "build" ||
        ent.name === "bundle" ||
        ent.name === "libs" ||
        ent.name === "addons" ||
        ent.name.startsWith(".")
      ) {
        continue;
      }
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile() && ent.name.endsWith(".ts") && !ent.name.endsWith(".d.ts")) {
        const relPath = path.relative(projectSourceDir, full).replace(/\\/g, "/");
        const sourceText = fs.readFileSync(full, "utf8");
        const explicitAot = isAotTsFile(relPath, sourceText);
        if (explicitAot || canAutoCompileNormalTsModuleAsAot(root, { relPath, sourceText })) {
          results.push({
            relPath,
            sourceText,
            autoDetected: !explicitAot,
          });
        }
      }
    }
  };
  walk(projectSourceDir);
  return results;
}

function buildSideModuleHybridJsMap(aotFiles, exportedManifestEntries, root) {
  const ts = require(path.join(root, "node_modules", "typescript"));
  const sideModuleHybridJsByRelJs = {};
  for (const fileItem of aotFiles) {
    const relJs = String(fileItem.relPath || "").replace(/\\/g, "/").replace(/\.ts$/, ".js");
    const entriesForFile = exportedManifestEntries.filter(
      (e) => e.relPath === fileItem.relPath || e.relJs === relJs,
    );
    if (entriesForFile.length === 0) continue;
    const scalarizedTs = scalarizeTsVectorSource({
      ts,
      sourceText: fileItem.sourceText,
      fileName: fileItem.relPath,
      pureMathOnly: true,
    }).code;
    const transpiled = ts.transpileModule(scalarizedTs, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        removeComments: true,
        sourceMap: false,
      },
      fileName: fileItem.relPath,
    }).outputText;
    const wrapLines = [transpiled.trimEnd(), "", "(function() {"];
    for (const ent of entriesForFile) {
      wrapLines.push(
        `  if (typeof exports.${ent.exportName} === "function") {`,
        `    const _fb = exports.${ent.exportName};`,
        `    const _wf = function(..._args) { return typeof globalThis.__jsb_a === "function" ? globalThis.__jsb_a(${ent.slotId}, ..._args) : _fb(..._args); };`,
        `    _wf._s = ${ent.slotId};`,
        `    exports.${ent.exportName} = _wf;`,
        "  }",
      );
    }
    wrapLines.push("})();", "");
    sideModuleHybridJsByRelJs[relJs] = wrapLines.join("\n");
  }
  return sideModuleHybridJsByRelJs;
}

function buildProjectWebSideModuleWasm(options = {}) {
  const root = path.resolve(options.root || defaultRoot);
  const runtimeDir = path.join(root, "native", "jsbradge_runtime");
  const webSconstructRelativePath = path.join("web", "web_sconstruct.py");
  const python = resolvePython(root);
  const emsdkRoot = path.join(root, ".tools", "emsdk");
  const defaultArtifactPath = path.join(
    root,
    "godot-js-bridge-demo",
    "addons",
    "jsbradge_runtime",
    "bin",
    "web",
    "release",
    "jsbradge_runtime.wasm",
  );
  const artifactPath = options.outWasmPath ? path.resolve(options.outWasmPath) : defaultArtifactPath;
  const projectSourceDir = options.projectSourceDir ? path.resolve(options.projectSourceDir) : "";
  const jobs = Math.max(1, Math.min(os.cpus().length, 16));

  generateWebCompactBindingsData({ root });

  let tempAotDir = "";
  let aotFiles = [];
  let aotSideRes = { hasAotModules: false };
  try {
    const extraSconsArgs = [];
    if (projectSourceDir) {
      aotFiles = collectProjectAutoAotFiles(root, projectSourceDir);
      if (aotFiles.length > 0) {
        aotSideRes = compileProjectAotWebSideCpp({ repoRoot: root, aotFiles });
        if (aotSideRes.hasAotModules) {
          tempAotDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-web-side-aot-"));
          const cppPath = path.join(tempAotDir, "project_auto_aot_side.cpp");
          fs.writeFileSync(cppPath, aotSideRes.cppSource, "utf8");
          extraSconsArgs.push(`project_aot_cpp=${cppPath}`);
        }
      }
    }
    if (path.resolve(artifactPath) !== path.resolve(defaultArtifactPath)) {
      fs.mkdirSync(path.dirname(artifactPath), { recursive: true });
      extraSconsArgs.push(`output_wasm_path=${artifactPath}`);
    }
    if (fs.existsSync(artifactPath)) {
      fs.unlinkSync(artifactPath);
    }

    const result = process.platform === "win32"
      ? runWindowsBuild({ root, runtimeDir, webSconstructRelativePath, python, emsdkRoot, jobs, extraSconsArgs })
      : runPosixBuild({ root, runtimeDir, webSconstructRelativePath, python, emsdkRoot, jobs, extraSconsArgs });

    if (options.quiet !== true) {
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
    }
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(
        `Web 侧模块 Wasm 编译失败（status=${result.status}）：\n${result.stdout || ""}\n${result.stderr || ""}`,
      );
    }

    const writeProvenance =
      options.writeProvenance !== undefined
        ? Boolean(options.writeProvenance)
        : !projectSourceDir && path.resolve(artifactPath) === path.resolve(defaultArtifactPath);
    if (writeProvenance) {
      writeNativeRuntimeArtifactProvenance({
        root,
        artifactPath,
        artifactLabel: "web-release-wasm",
        build: {
          platform: "web",
          arch: "wasm32",
          target: "template_release",
          threads: "no",
          runtimeVariant: "minigame-host",
        },
      });
    }

    const wasmBuffer = fs.readFileSync(artifactPath);
    const sideModuleHybridJsByRelJs = aotSideRes.hasAotModules
      ? buildSideModuleHybridJsMap(aotFiles, aotSideRes.exportedManifestEntries, root)
      : {};

    return {
      wasmPath: artifactPath,
      wasmBytes: wasmBuffer.length,
      wasmSha256: crypto.createHash("sha256").update(wasmBuffer).digest("hex"),
      hasAutoAot: Boolean(aotSideRes.hasAotModules),
      exportedFunctionCount: aotSideRes.exportedFunctionCount || 0,
      exportedManifestEntries: aotSideRes.exportedManifestEntries || [],
      autoDetectedModules: aotFiles.filter((f) => f.autoDetected).map((f) => f.relPath),
      stubSourcesByRelJs: aotSideRes.stubSourcesByRelJs || {},
      sideModuleHybridJsByRelJs,
    };
  } finally {
    if (tempAotDir) {
      fs.rmSync(tempAotDir, { recursive: true, force: true });
    }
  }
}

function runWindowsBuild({ root, runtimeDir, webSconstructRelativePath, python, emsdkRoot, jobs, extraSconsArgs }) {
  const envScript = path.join(emsdkRoot, "emsdk_env.bat");
  assertFile(envScript, "Emscripten 环境脚本");
  const buildEnv = captureWindowsEnvironment(root, envScript);
  return childProcess.spawnSync(python, [
    "-m",
    "SCons",
    "-C",
    runtimeDir,
    "-f",
    webSconstructRelativePath,
    `-j${jobs}`,
    "platform=web",
    "arch=wasm32",
    "target=template_release",
    "threads=no",
    ...(extraSconsArgs || []),
  ], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    env: { ...buildEnv, EMSDK_QUIET: "1" },
  });
}

function captureWindowsEnvironment(root, envScript) {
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

function runPosixBuild({ root, runtimeDir, webSconstructRelativePath, python, emsdkRoot, jobs, extraSconsArgs }) {
  const envScript = path.join(emsdkRoot, "emsdk_env.sh");
  assertFile(envScript, "Emscripten 环境脚本");
  const quotedExtras = (extraSconsArgs || []).map(shellQuote).join(" ");
  const command = [
    `source ${shellQuote(envScript)} >/dev/null`,
    `EMSDK_QUIET=1 ${shellQuote(python)} -m SCons -C ${shellQuote(runtimeDir)} -f ${shellQuote(webSconstructRelativePath)} -j${jobs} platform=web arch=wasm32 target=template_release threads=no ${quotedExtras}`,
  ].join(" && ");
  return childProcess.spawnSync("bash", ["-lc", command], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, EMSDK_QUIET: "1" },
  });
}

function resolvePython(root) {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", process.platform === "win32" ? "python.exe" : "python"),
    process.platform === "win32" ? "python.exe" : "python3",
    "python",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!path.isAbsolute(candidate) || fs.existsSync(candidate)) return candidate;
  }
  throw new Error("未找到可用于 SCons 的 Python 3。请安装项目内 .tools/py-scons 或设置 PYTHON。");
}

function assertFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label}不存在：${filePath}`);
  }
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'"'"'`)}'`;
}

if (require.main === module) {
  let projectSourceDir = "";
  let outWasmPath = "";
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith("--project-source-dir=")) {
      projectSourceDir = arg.slice("--project-source-dir=".length);
    } else if (arg.startsWith("--out-wasm=")) {
      outWasmPath = arg.slice("--out-wasm=".length);
    }
  }
  buildProjectWebSideModuleWasm({
    root: defaultRoot,
    projectSourceDir: projectSourceDir || undefined,
    outWasmPath: outWasmPath || undefined,
  });
}

module.exports = {
  buildProjectWebSideModuleWasm,
  collectProjectAutoAotFiles,
};
