"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { files } = require("./kit/cli.cjs");
const root = path.resolve(__dirname, "../..");
const evidence = path.join(root, "artifacts/windows-v8-acceptance-package/20261030-01");
const output = path.resolve(process.argv[2] || path.join(evidence, "GodotTSX-0390-Windows-x64"));
const prior = path.join(root, "artifacts/windows-v8-object-return-boundary/20261029-01");
const long = path.join(root, "artifacts/windows-v8-long-session-report/20261030-01");
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const json = file => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n"); };
const rel = file => path.relative(root, file).replace(/\\/g, "/");
function copy(source, target) { fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(source, target); }
function fixed(file, expected) { if (hash(file) !== expected) throw new Error(`来源SHA不符：${file}`); }
function archive(source, target) {
  if (fs.existsSync(target)) throw new Error(`归档不得覆盖：${target}`);
  const result = cp.spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command",
    "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:GODOTTSX_ZIP_SOURCE,$env:GODOTTSX_ZIP_TARGET,[IO.Compression.CompressionLevel]::Optimal,$false)"],
    { encoding: "utf8", windowsHide: true, timeout: 300000,
      env: { ...process.env, GODOTTSX_ZIP_SOURCE: source, GODOTTSX_ZIP_TARGET: target } });
  if (result.error || result.status) throw new Error(result.stderr || String(result.error));
}
function assemble() {
  if (fs.existsSync(output)) throw new Error(`拒绝覆盖现有验收包：${output}`);
  const accepted = json(path.join(long, "long-v2-delivery.json"));
  if (!accepted.passed || !accepted.windowsCanonicalContractAccepted) throw new Error("0390原合同未通过");
  const provenanceFile = path.join(root, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json");
  const provenance = json(provenanceFile);
  const dll = path.join(prior, "qualified-products", provenance.artifactPath);
  const hostProvenanceFile = path.join(root, ".generated-checks/windows-v8-canonical-commercial/common-host-shared-v8.provenance.json");
  const hostProvenance = json(hostProvenanceFile);
  const host = path.join(root, hostProvenance.artifact);
  fixed(dll, accepted.currentReleaseSha256); fixed(host, accepted.hostSha256);
  if (provenance.artifactSha256 !== accepted.currentReleaseSha256 || hostProvenance.artifactSha256 !== accepted.hostSha256 ||
      provenance.engineTypedHostAbiSha256 !== hostProvenance.engineTypedHostAbiSha256 ||
      provenance.engineObjectHostAbiSha256 !== hostProvenance.engineObjectHostAbiSha256) throw new Error("Host／Runtime身份或ABI不符");
  for (const item of provenance.sources) fixed(path.join(root, item.path), item.sha256);
  fs.cpSync(path.join(__dirname, "kit"), output, { recursive: true });
  copy(dll, path.join(output, "bin/godottsx_runtime.dll"));
  copy(host, path.join(output, "bin/GodotHost.exe"));
  copy(provenanceFile, path.join(output, "provenance/runtime.json"));
  copy(hostProvenanceFile, path.join(output, "provenance/host.json"));
  copy(path.join(long, "long-v2-delivery.json"), path.join(output, "qualification/windows-contract.json"));
  copy(path.join(prior, "全部25项正式对比.csv"), path.join(output, "qualification/全部25项正式对比.csv"));
  copy(path.join(prior, "formal-result-summary.json"), path.join(output, "qualification/performance-summary.json"));
  copy(path.join(long, "long-v2-result-summary.json"), path.join(output, "qualification/long-session-summary.json"));
  fs.cpSync(path.join(root, "node_modules/typescript"), path.join(output, "compiler/typescript"), { recursive: true });
  const sdkInput = path.join(evidence, "sdk-input");
  fs.mkdirSync(sdkInput, { recursive: true }); fs.writeFileSync(path.join(sdkInput, "entry.js"), '"use strict";\n');
  buildMiniGameJsResources({ root, sourceDir: sdkInput, outputDir: path.join(output, "sdk/runtime"), bindingProfile: "speed", commercial: true });
  // 构建器产生的占位entry不是SDK的一部分。
  for (const name of ["entry.js", "entry.mjs.js", "godottsx.minigame-resources.json"]) fs.unlinkSync(path.join(output, "sdk/runtime", name));
  const ts = require(path.join(root, "node_modules/typescript"));
  const program = ts.createProgram([path.join(root, "js-core/index.ts")], {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020, moduleResolution: ts.ModuleResolutionKind.NodeJs,
    strict: true, skipLibCheck: true, lib: ["lib.es2020.d.ts"], declaration: true, emitDeclarationOnly: true,
    noEmitOnError: true, rootDir: path.join(root, "js-core"), outDir: path.join(output, "sdk/types") });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.some(item => item.category === ts.DiagnosticCategory.Error)) throw new Error(ts.formatDiagnostics(diagnostics,
    { getCurrentDirectory: () => root, getCanonicalFileName: file => file, getNewLine: () => "\n" }));
  const emit = program.emit(); if (emit.emitSkipped) throw new Error("SDK声明生成失败");
  const snapshot = path.join(evidence, "source-staging");
  fs.mkdirSync(snapshot, { recursive: false });
  const sources = new Map();
  for (const item of provenance.sources) sources.set(item.path, item.sha256);
  for (const directory of ["js-core", "native/godottsx_engine_typed_host", "tools/windows-v8-acceptance-package", "tools/godot-cpp-patch", "third_party/godot-engine-patches"]) {
    for (const file of files(path.join(root, directory))) if (!/\.(?:obj|exe|dll|lib|exp|pdb)$/.test(file)) sources.set(rel(file), hash(file));
  }
  for (const [file, sha256] of sources) { fixed(path.join(root, file), sha256); copy(path.join(root, file), path.join(snapshot, file)); }
  const sourceManifest = [...sources].map(([file, sha256]) => ({ path: file, sha256, bytes: fs.statSync(path.join(root, file)).size }));
  write(path.join(snapshot, "source-manifest.json"), { head: accepted.head, dirtySourceSnapshot: true,
    runtimeSourceFingerprint: provenance.sourceFingerprint, nativeBuildDependenciesIncluded: false, sources: sourceManifest });
  archive(snapshot, path.join(output, "sources.zip"));
  // 只清理本工具刚创建并成功归档的暂存，保留source-manifest及zip原件。
  write(path.join(evidence, "source-snapshot.json"), { archiveSha256: hash(path.join(output, "sources.zip")), sources: sourceManifest });
  if (path.resolve(snapshot) !== path.join(evidence, "source-staging")) throw new Error("源码暂存路径越界");
  fs.rmSync(snapshot, { recursive: true });
  const notices = [
    [".tools/godot-4.6.2-src/LICENSE.txt", "Godot-LICENSE.txt"],
    [".tools/godot-4.6.2-src/COPYRIGHT.txt", "Godot-COPYRIGHT.txt"],
    [".tools/godotjs-source/LICENSE", "GodotJS-LICENSE.txt"],
    [".tools/godot-cpp/LICENSE.md", "godot-cpp-LICENSE.txt"],
    ["node_modules/typescript/LICENSE.txt", "TypeScript-LICENSE.txt"],
    ["node_modules/typescript/ThirdPartyNoticeText.txt", "TypeScript-ThirdPartyNotice.txt"],
    ["artifacts/windows-v8-acceptance-package/20261030-01/external/V8-LICENSE.txt", "V8-LICENSE.txt"],
  ];
  for (const [source, name] of notices) copy(path.join(root, source), path.join(output, "notices", name));
  const manifest = { schema: "godottsx-windows-v8-kit-v1", release: "0390", platform: "windows-x86_64",
    runtimeSha256: accepted.currentReleaseSha256, hostSha256: accepted.hostSha256, sourceFingerprint: provenance.sourceFingerprint,
    typescriptVersion: ts.version, sourceFiles: sourceManifest.length, sourcesArchiveSha256: hash(path.join(output, "sources.zip")),
    existingWindowsContractPassed: true, packageWorkflowVerified: false, frozenPlatformsIncluded: false,
    files: files(output).map(file => ({ path: path.relative(output, file).replace(/\\/g, "/"), bytes: fs.statSync(file).size, sha256: hash(file) })).sort((a,b) => a.path.localeCompare(b.path)) };
  write(path.join(output, "kit-manifest.json"), manifest);
  write(path.join(evidence, "assembly.json"), { passed: true, output: rel(output), manifestSha256: hash(path.join(output, "kit-manifest.json")),
    files: manifest.files.length, bytes: manifest.files.reduce((sum,item) => sum + item.bytes,0), nativeSourcesMatched: provenance.sources.length,
    runtimeHostSdkAlgorithmChanged: false, benchmarkRuns: 0, workflowStillToValidate: true });
  console.log(`0390验收包装配完成：${output}，${manifest.files.length}文件`);
}
try { assemble(); } catch (error) { fs.mkdirSync(evidence,{recursive:true}); write(path.join(evidence, `assembly-failure-${Date.now()}.json`), { passed: false, error: String(error.stack || error) }); console.error(error.stack || error); process.exitCode = 1; }
