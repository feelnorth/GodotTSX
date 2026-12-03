"use strict";

const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const assert = require("node:assert/strict"), crypto = require("node:crypto");
const root = path.resolve(__dirname, "../..");
const evidence = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-01");
const base = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-02");
const out = path.join(base, "JsBradge-b947-GDExtension-Windows-x64");
const prior = path.join(root, "artifacts/windows-v8-acceptance-package/20261030-01/JsBradge-c88a-Windows-x64");
const releaseSha256 = "b94768dd058567001fb62759573d7d4f4fbdf22d425d375d292fe6f38089520e";
const hash = data => crypto.createHash("sha256").update(data).digest("hex");
const sha = file => hash(fs.readFileSync(file));
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, value) => fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n", {flag: "wx"});
function files(directory) {
  return fs.readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    assert.ok(!entry.isSymbolicLink());
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file) : [file];
  });
}
const stage = process.argv[2];
assert.ok(["prepare", "validate", "seal"].includes(stage));
if (stage === "prepare") {
  assert.equal(read(path.join(evidence, "export-acceptance.json")).passed, true);
  assert.ok(!fs.existsSync(out)); fs.mkdirSync(out);
  const project = path.join(out, "project"); fs.mkdirSync(project);
  const sourceProject = path.join(evidence, "acceptance-project");
  for (const entry of fs.readdirSync(sourceProject)) {
    if ([".godot", ".jsbradge", "使用说明.md"].includes(entry)) continue;
    fs.cpSync(path.join(sourceProject, entry), path.join(project, entry), {recursive: true, errorOnExist: true});
  }
  fs.mkdirSync(path.join(project, ".godot"));
  for (const entry of [".gdignore", "extension_list.cfg", "global_script_class_cache.cfg"])
    fs.copyFileSync(path.join(sourceProject, ".godot", entry), path.join(project, ".godot", entry));
  assert.equal(sha(path.join(project, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll")), releaseSha256);
  fs.cpSync(path.join(evidence, "acceptance-export"), path.join(out, "export"), {recursive: true, errorOnExist: true});

  // Reuse the qualified compiler, SDK, source-map conversion and transactional
  // bundle writer. This package exposes only build/verify; engine launch/export
  // belongs to the user's official editor and official export templates.
  const manifest = read(path.join(prior, "kit-manifest.json"));
  const sourceFile = path.join(prior, "cli.cjs");
  assert.equal(sha(sourceFile), manifest.files.find(file => file.path === "cli.cjs").sha256);
  const source = fs.readFileSync(sourceFile, "utf8");
  const hostAt = source.indexOf("function host(project,");
  const createAt = source.indexOf("function create(project)");
  const mapsAt = source.indexOf("// 将编译器的真实VLQ映射");
  assert.ok(createAt > 0 && mapsAt > createAt && hostAt > mapsAt);
  const buildOnly = source.slice(0, createAt) + source.slice(mapsAt, hostAt) +
    '\ntry {\n  const [command, project] = process.argv.slice(2);\n' +
    '  if (command === "verify") { verify(true); console.log("编译工具SHA核验通过"); }\n' +
    '  else if (command === "build" && project) build(path.resolve(project));\n' +
    '  else throw new Error("用法：node build-tools/cli.cjs build <工程目录> | verify；运行和导出使用官方Godot。");\n' +
    '} catch (error) { console.error(error.message || error); process.exitCode = 1; }\n';
  const tool = path.join(out, "build-tools"); fs.mkdirSync(tool);
  write(path.join(tool, "cli.cjs"), buildOnly);
  for (const item of manifest.files.filter(file => /^(compiler|sdk|notices)\//.test(file.path))) {
    const sourcePath = path.join(prior, item.path), target = path.join(tool, item.path);
    assert.equal(sha(sourcePath), item.sha256, item.path);
    fs.mkdirSync(path.dirname(target), {recursive: true}); fs.copyFileSync(sourcePath, target);
  }
  write(path.join(tool, "kit-manifest.json"), {schema: "jsbradge-build-tools-v1",
    compilerVersion: manifest.typescriptVersion, reusedQualifiedBuildBody: true,
    sourceCliSha256: sha(sourceFile), retainedBuildBodySha256: hash(source.slice(mapsAt, hostAt)),
    engineIncluded: false, files: files(tool).map(file => ({path: path.relative(tool, file).replace(/\\/g, "/"), sha256: sha(file)}))});
  fs.cpSync(path.join(tool, "notices"), path.join(out, "notices"), {recursive: true});
  write(path.join(out, "开始验收.md"), `# JsBradge 官方 Godot GDExtension 验收包

Windows x64 / Godot 4.6.2 / Windows V8 speed（b947）。本包不包含定制引擎。

1. 直接运行 export/Game.exe，查看 TypeScript 创建的文字和节点运动。
2. 用官方 Godot 4.6.2 编辑器导入 project/project.godot，然后运行主场景。
   src/Player.ts 直接挂在 Player 节点脚本槽，业务运行于 DLL 内的 V8。
3. 修改 TypeScript 后，在本包目录执行：

   node build-tools/cli.cjs build project

   Node.js 仅供开发期编译，运行工程和导出程序不需要 Node.js。
   已运行的工程会观察构建完成标记并 reload；本迁移包的长期 reload 资格尚未验收。
4. 在官方编辑器中选择“导出 / Windows Desktop”，使用官方 4.6.2 导出模板。
   不需要自行构建 Godot。project 中已配置导出预设。

新 DLL SHA256：${releaseSha256}

本包是公开 GDExtension 的 Windows 功能验收版本。性能和长期资格待单独验证，
不能继承旧 c88a 结果；compact 和冻结平台没有迁移验收。
完整证据和失败记录在仓库 artifacts/windows-v8-public-gdextension/20261030-01、02。
`);
  write(path.join(base, "package-preparation.json"), {passed: true, out, releaseSha256,
    officialExportVerified: true, compilerAndSdkCopiedFromQualifiedPackage: true,
    compilerBodyChanged: false, oldCustomHostIncluded: false, formalBenchmark: false});
  console.log(JSON.stringify({prepared: out}));
} else if (stage === "validate") {
  assert.equal(read(path.join(base, "package-preparation.json")).passed, true);
  const editor = path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe");
  assert.equal(sha(editor), "975bf1d254b989ee12b64df4d07da692a31175f72424baa180f1078bfc0d71b0");
  const results = [];
  function run(exe, args, name) {
    const result = cp.spawnSync(exe, args, {cwd: out, windowsHide: true, encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024});
    const output = (result.stdout || "") + (result.stderr || "");
    write(path.join(base, "package-" + name + ".log"), output);
    const record = {name, executable: exe, args, status: result.status, signal: result.signal, error: result.error?.message || null};
    write(path.join(base, "package-" + name + ".json"), record); results.push(record);
    assert.ifError(result.error); assert.equal(result.status, 0, output.slice(-5000));
    assert.doesNotMatch(output, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u);
    return output;
  }
  run(process.execPath, ["build-tools/cli.cjs", "verify"], "verify");
  run(process.execPath, ["build-tools/cli.cjs", "build", "project"], "build");
  const output = run(editor, ["--headless", "--path", path.join(out, "project"), "--", "--smoke"], "run");
  const report = JSON.parse(output.match(/^jsbradge_smoke:([^\r\n]+)/m)?.[1] || "null");
  assert.equal(report?.label, "TypeScript on official Godot / GDExtension");
  assert.equal(report.scriptCount, 1); assert.deepEqual(report.diagnostics, []);
  write(path.join(base, "package-validation.json"), {passed: true, results, report, formalBenchmark: false});
  console.log(JSON.stringify({passed: true, package: out}));
} else {
  assert.equal(read(path.join(base, "package-validation.json")).passed, true);
  for (let i = 1; i <= 13; i++) assert.equal(read(path.join(evidence, "correctness-template-v3", String(i).padStart(2, "0") + ".json")).passed, true);
  for (const runtime of ["release", "test-probes"]) {
    const execution = read(path.join(base, runtime + "-full-nontiming-v2/execution.json"));
    assert.equal(execution.status, 0); assert.equal(execution.limitReason, null);
    const report = read(path.join(base, runtime + "-full-nontiming-v2/report.json"));
    assert.equal(report.ok, true); assert.equal(report.captures.length, 642);
    assert.equal(report.result.rounds.length, 40);
  }
  write(path.join(out, "qualification.json"), {schema: "jsbradge-public-gdextension-acceptance-v1",
    releaseSha256, publicGdextensionFunctionalValidationPassed: true,
    originalCorrectnessCommands: 13, fullNonTimingScenarios: 25, fullNonTimingRoundsPerDll: 40,
    currentDllFormalPerformanceVerified: false, currentDllLongSessionVerified: false,
    officialEditorAndExportTemplateVerified: true, engineBuilt: false, frozenPlatformsTested: false});
  const items = files(out).filter(file => {
    const relative = path.relative(out, file).replace(/\\/g, "/");
    return !relative.startsWith("project/.godot/") || ["project/.godot/extension_list.cfg", "project/.godot/global_script_class_cache.cfg", "project/.godot/.gdignore"].includes(relative);
  }).map(file => ({source: file, path: path.relative(out, file).replace(/\\/g, "/"), sha256: sha(file)}));
  const archive = out + ".zip", metadata = path.join(base, "package-archive-input.json");
  write(metadata, {archive, items});
  const script = "import zipfile,json,sys,hashlib; m=json.load(open(sys.argv[1],encoding='utf8')); z=zipfile.ZipFile(m['archive'],'x',zipfile.ZIP_DEFLATED,compresslevel=6); [(z.write(i['source'],i['path'])) for i in m['items']]; z.close(); z=zipfile.ZipFile(m['archive']); assert len(z.namelist())==len(m['items']); assert all(hashlib.sha256(z.read(i['path'])).hexdigest()==i['sha256'] for i in m['items']); print(len(m['items']))";
  const packed = cp.spawnSync(path.join(root, ".tools/py-scons/Scripts/python.exe"), ["-c", script, metadata], {windowsHide: true, encoding: "utf8", timeout: 120000});
  assert.ifError(packed.error); assert.equal(packed.status, 0, packed.stderr);
  write(path.join(base, "package-seal.json"), {passed: true, archive, sha256: sha(archive), bytes: fs.statSync(archive).size, files: items.length, eachArchiveEntryVerified: true});
  console.log(JSON.stringify({passed: true, archive, bytes: fs.statSync(archive).size}));
}
