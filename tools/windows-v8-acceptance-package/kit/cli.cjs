#!/usr/bin/env node
"use strict";

// 独立开发包入口；不访问仓库、全局npm依赖或其它平台。
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");
const kit = __dirname;
const slash = value => value.replace(/\\/g, "/");
const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const writeJson = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n"); };
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const file = path.join(dir, item.name);
    if (item.isSymbolicLink()) throw new Error(`不接受符号链接：${file}`);
    return item.isDirectory() ? files(file) : [file];
  });
}
function inside(parent, target) {
  const relative = path.relative(parent, target);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error(`目标必须在专属目录内：${target}`);
  return target;
}
function verify(all = false) {
  const manifest = readJson(path.join(kit, "kit-manifest.json"));
  for (const item of manifest.files) {
    if (all || item.path.startsWith("bin/") || item.path.startsWith("sdk/runtime/")) {
      const file = inside(kit, path.resolve(kit, item.path));
      if (sha(file) !== item.sha256) throw new Error(`验收包文件已变化：${item.path}`);
    }
  }
  return manifest;
}
function requireProject(project) {
  const marker = path.join(project, "godottsx.project.json");
  if (!fs.existsSync(marker) || readJson(marker).schema !== "godottsx-windows-v8-project-v1") throw new Error(`不是本包创建的工程：${project}`);
}
function create(project) {
  verify(true);
  if (fs.existsSync(project)) throw new Error(`拒绝覆盖已有目录：${project}`);
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(kit, "starter"), project, { recursive: true });
  const dll = path.join(project, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  fs.mkdirSync(path.dirname(dll), { recursive: true });
  fs.copyFileSync(path.join(kit, "bin/godottsx_runtime.dll"), dll);
  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(project, ".godot/extension_list.cfg"), "res://addons/godottsx_runtime/runtime.gdextension\n");
  fs.writeFileSync(path.join(project, ".godot/.gdignore"), "");
  fs.writeFileSync(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
  console.log(`工程已创建：${project}`);
}

// 将编译器的真实VLQ映射转成0390已经支持的显式映射；不在Native端猜行号。
function explicitMappings(map, moduleName, sourceRelative, wrapperLines = 2) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let source = 0, originalLine = 0, originalColumn = 0;
  const result = [];
  for (const [line, text] of map.mappings.split(";").entries()) {
    let generatedColumn = 0;
    for (const segment of text.split(",").filter(Boolean)) {
      const values = []; let value = 0, shift = 0;
      for (const char of segment) {
        const digit = alphabet.indexOf(char);
        if (digit < 0 || shift > 30) throw new Error("非法source map VLQ");
        value += (digit & 31) * (2 ** shift);
        if (digit & 32) shift += 5;
        else { values.push(value & 1 ? -Math.floor(value / 2) : Math.floor(value / 2)); value = 0; shift = 0; }
      }
      if (shift || !values.length) throw new Error("截断的source map VLQ");
      generatedColumn += values[0];
      if (values.length < 4) continue;
      source += values[1]; originalLine += values[2]; originalColumn += values[3];
      if (source !== 0) throw new Error("每个业务模块应映射到自己的TS源");
      // The archived Function constructor contributes two lines. The current
      // CommonJS loader places the wrapped source on its original line.
      result.push({ generatedLine: line + 1 + wrapperLines, generatedColumn: generatedColumn + 1,
        source: `res://${sourceRelative}`, sourceLine: originalLine + 1, sourceColumn: originalColumn + 1 });
    }
  }
  return { ...map, file: moduleName, x_godottsxLineMappings: result };
}
function build(project) {
  requireProject(project); verify();
  const ts = require(path.join(kit, "compiler/typescript"));
  const sourceRoot = path.join(project, "src");
  const roots = files(sourceRoot).filter(file => file.endsWith(".ts"));
  const options = { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.NodeJs, strict: true, skipLibCheck: true,
    noEmitOnError: true, sourceMap: true, inlineSources: true, rootDir: sourceRoot,
    outDir: path.join(project, "bundle"), lib: ["lib.es2020.d.ts"],
    baseUrl: kit, paths: { "godottsx/godot": ["sdk/types/index.d.ts"] } };
  const program = ts.createProgram(roots, options);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.some(item => item.category === ts.DiagnosticCategory.Error)) {
    const format = { getCurrentDirectory: () => project, getCanonicalFileName: file => file, getNewLine: () => "\n" };
    throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, format));
  }
  const emitted = new Map();
  const emit = program.emit(undefined, (file, content) => emitted.set(file, content));
  if (emit.emitSkipped) throw new Error("TS输出被拒绝，保留旧bundle");
  const stage = path.join(project, ".godottsx", `stage-${process.pid}-${crypto.randomUUID()}`);
  fs.mkdirSync(stage, { recursive: true });
  fs.cpSync(path.join(kit, "sdk/runtime"), stage, { recursive: true });
  const sourceMaps = [];
  for (const [file, text] of emitted) {
    const relative = slash(path.relative(options.outDir, file));
    const target = inside(stage, path.resolve(stage, relative));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (relative.endsWith(".js.map")) {
      const js = relative.slice(0, -4);
      const source = `src/${js.slice(0, -3)}.ts`;
      writeJson(target, explicitMappings(JSON.parse(text), js, source));
      sourceMaps.push(relative);
    } else fs.writeFileSync(target, text);
  }
  const modules = files(stage).filter(file => file.endsWith(".js")).map(file => slash(path.relative(stage, file))).sort();
  if (!modules.includes("entry.js")) throw new Error("src/entry.ts没有生成entry.js");
  const scripts = [];
  for (const file of roots) {
    const text = fs.readFileSync(file, "utf8");
    const m = text.match(/@gdclass\s*\(\s*\{[^}]*\bname\s*:\s*["']([A-Za-z_$][\w$]*)["']/);
    const cls = m?.[1] || text.match(/export\s+(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/)?.[1];
    if (cls) scripts.push({ className: cls, source: `res://${slash(path.relative(project, file))}` });
  }
  writeJson(path.join(stage, "godottsx.bundle.json"), { name: "windows-acceptance-project", entry: "entry.js",
    moduleFormat: "commonjs", modules, sourceMaps, scripts, runtimeContract: "godottsx-jsenv-v1",
    supportedBackends: ["v8"], businessLogicOwner: "typescript", platforms: ["windows"] });
  const bundle = path.join(project, "bundle");
  const old = path.join(project, ".godottsx", `previous-${crypto.randomUUID()}`);
  if (fs.existsSync(bundle)) fs.renameSync(bundle, old);
  try { fs.renameSync(stage, bundle); }
  catch (error) { if (fs.existsSync(old)) fs.renameSync(old, bundle); throw error; }
  if (fs.existsSync(old)) { inside(path.join(project, ".godottsx"), old); fs.rmSync(old, { recursive: true }); }
  // 发布标记在完整bundle提交后写入；运行壳只观察此标记。
  writeJson(path.join(project, ".godottsx/built.json"), { buildId: crypto.randomUUID(), entry: "entry.js" });
  console.log(`TS构建通过：${roots.length}个源文件，${modules.length}个运行模块`);
}
function host(project, extra = [], sync = true) {
  requireProject(project); const manifest = verify();
  if (sha(path.join(project, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll")) !== manifest.runtimeSha256) throw new Error("工程Runtime与验收包不一致");
  const args = ["--path", project, ...extra];
  const binary = path.join(kit, "bin/GodotHost.exe");
  if (!sync) return cp.spawn(binary, args, { cwd: project, windowsHide: true, stdio: "inherit" });
  const result = cp.spawnSync(binary, args, { cwd: project, windowsHide: true, stdio: "inherit", timeout: 120000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Godot退出码：${result.status}`);
}
function dev(project, args) {
  build(project);
  const child = host(project, args, false);
  let previous = sourceDigest(project), running = false;
  const timer = setInterval(() => {
    const current = sourceDigest(project);
    if (running || current === previous) return;
    running = true; previous = current;
    try { build(project); } catch (error) { console.error(String(error.message || error)); }
    finally { running = false; }
  }, 500);
  child.on("exit", code => { clearInterval(timer); process.exitCode = code || 0; });
  process.on("SIGINT", () => child.kill());
}
function sourceDigest(project) {
  const hash = crypto.createHash("sha256");
  for (const file of files(path.join(project, "src")).filter(file => file.endsWith(".ts")).sort()) hash.update(file).update(fs.readFileSync(file));
  return hash.digest("hex");
}
function exportProject(project, output) {
  build(project);
  if (fs.existsSync(output)) throw new Error(`拒绝覆盖已有分发目录：${output}`);
  const contains = (parent, child) => { const relative = path.relative(parent, child); return !relative || !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`); };
  if (contains(output, project) || contains(project, output)) throw new Error("源工程与分发目录不能互相包含");
  fs.mkdirSync(output, { recursive: true });
  const included = projectResources(project).map(file => ({ source: file, resource: `res://${slash(path.relative(project, file))}` }));
  const metadata = path.join(project, ".godottsx/export-files.json");
  writeJson(metadata, { output: path.join(output, "Game.pck"), files: included });
  host(project, ["--headless", "--script", path.join(kit, "pack.gd"), "--", metadata]);
  fs.copyFileSync(path.join(kit, "bin/GodotHost.exe"), path.join(output, "Game.exe"));
  // 非编辑器Host的res://库路径在PCK中；OS_Windows按文件名回落到exe同目录。
  const dll = path.join(output, "godottsx_runtime.dll");
  fs.mkdirSync(path.dirname(dll), { recursive: true });
  fs.copyFileSync(path.join(kit, "bin/godottsx_runtime.dll"), dll);
  fs.cpSync(path.join(kit, "notices"), path.join(output, "notices"), { recursive: true });
  writeJson(path.join(output, "distribution.json"), { platform: "windows-x86_64", hostSha256: sha(path.join(output, "Game.exe")),
    runtimePath: "godottsx_runtime.dll", runtimeSha256: sha(dll), pckSha256: sha(path.join(output, "Game.pck")), nodeRequired: false });
  console.log(`Windows分发已生成：${output}`);
}
function projectResources(project) {
  const excluded = new Set([".git", ".godottsx", "node_modules", "build", "dist", ".vscode"]);
  const result = [];
  const visit = directory => {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, item.name), relative = slash(path.relative(project, file));
      const first = relative.split("/")[0];
      if (excluded.has(first)) continue;
      if (first === ".godot" && relative !== ".godot" && relative !== ".godot/imported" && !relative.startsWith(".godot/imported/") &&
          ![".godot/extension_list.cfg", ".godot/global_script_class_cache.cfg", ".godot/uid_cache.bin"].includes(relative)) continue;
      if (item.isSymbolicLink()) throw new Error(`导出资源不能越过工程边界：${file}`);
      if (item.isDirectory()) { visit(file); continue; }
      if (/\.(?:dll|lib|pdb|obj|exp|so|dylib)$/i.test(item.name)) continue;
      if (["godottsx.project.json", "package.json", "package-lock.json", "tsconfig.json"].includes(relative)) continue;
      result.push(file);
    }
  };
  visit(project);return result.sort();
}
async function main(args) {
  const command = args.shift() || "help";
  if (command === "verify") { verify(true); console.log("验收包SHA核验通过"); return; }
  const project = path.resolve(args.shift() || ".");
  if (command === "create") return create(project);
  if (command === "build") return build(project);
  if (command === "run") {
    build(project); const child = host(project, args, false);
    child.on("error", error => { console.error(error.message); process.exitCode = 1; });
    child.on("exit", code => { process.exitCode = code || 0; });
    process.on("SIGINT", () => child.kill());
    return;
  }
  if (command === "dev") return dev(project, args);
  if (command === "export") {
    const index = args.indexOf("--out");
    if (index < 0 || !args[index + 1]) throw new Error("export需要--out及尚不存在的目录");
    return exportProject(project, path.resolve(args[index + 1]));
  }
  if (command !== "help") throw new Error(`未知命令：${command}`);
  console.log("node cli.cjs verify | create <新工程目录> | build <工程> | run <工程> | dev <工程> | export <工程> --out <新分发目录>");
}
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message || error); process.exitCode = 1; });
module.exports = { explicitMappings, files, inside, projectResources };
