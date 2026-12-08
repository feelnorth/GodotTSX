"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { parseTsAuthoringScriptMetadata } = require("./parse-godottsx-script-metadata.cjs");

const IGNORED_SCAN_DIRS = new Set([
  ".godot",
  ".git",
  ".vscode",
  "node_modules",
  "build",
  "addons",
  "libs",
  "bundle",
  "dist",
  "export_templates",
  ".generated-checks",
]);

function scanAllProjectTsFiles(projectDir) {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_SCAN_DIRS.has(entry.name)) walk(abs);
        continue;
      }
      if (!entry.name.endsWith(".ts") || entry.name.endsWith(".d.ts")) continue;
      const rel = path.relative(projectDir, abs).replace(/\\/g, "/");
      files.push({ absPath: abs, relPath: rel, resPath: `res://${rel}` });
    }
  }
  walk(projectDir);
  files.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return files;
}

function createTsProgramForProject({ ts, repoRoot, projectDir, allTsFiles, lifecycleOnly = false }) {
  const fileMap = new Map();
  const rootNames = [];
  for (const f of allTsFiles) {
    const absNorm = path.resolve(f.absPath || path.join(projectDir, f.relPath)).replace(/\\/g, "/");
    fileMap.set(absNorm, String(f.sourceText ?? fs.readFileSync(absNorm, "utf8")));
    rootNames.push(absNorm);
  }

  const projectTypes = path.resolve(projectDir, "libs/godottsx/types");
  const typesDir = fs.existsSync(path.join(projectTypes, "index.d.ts")) ? projectTypes : path.resolve(repoRoot, "dist/js-core");
  const index = path.join(typesDir, "index.d.ts");
  const godotEntry = path.join(typesDir, "godot.d.ts");
  const ambientTypes = path.join(projectTypes, "project.env.d.ts");
  if (!lifecycleOnly && fs.existsSync(ambientTypes)) rootNames.push(ambientTypes);

  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true,
    baseUrl: path.resolve(projectDir).replace(/\\/g, "/"),
    paths: {
      godottsx: [index],
      "godottsx/godot": [fs.existsSync(godotEntry) ? godotEntry : index],
      "godottsx/*": [path.join(typesDir, "*")],
    },
  };

  const defaultHost = ts.createCompilerHost(compilerOptions, true);
  const customHost = {
    ...defaultHost,
    fileExists(fileName) {
      const norm = path.resolve(fileName).replace(/\\/g, "/");
      return fileMap.has(norm) || defaultHost.fileExists(fileName);
    },
    readFile(fileName) {
      const norm = path.resolve(fileName).replace(/\\/g, "/");
      if (fileMap.has(norm)) return fileMap.get(norm);
      return defaultHost.readFile(fileName);
    },
    getSourceFile(fileName, languageVersion) {
      const norm = path.resolve(fileName).replace(/\\/g, "/");
      if (fileMap.has(norm)) {
        return ts.createSourceFile(norm, fileMap.get(norm), languageVersion, true, ts.ScriptKind.TS);
      }
      return defaultHost.getSourceFile(fileName, languageVersion);
    },
  };
  if (lifecycleOnly) {
    // SDK 的可选方法声明没有实现体。编辑器构建只解析用户继承链，避免载入整套引擎绑定。
    compilerOptions.noLib = true;
    compilerOptions.types = [];
    const resolver = ts.createModuleResolutionCache(projectDir, defaultHost.getCanonicalFileName, compilerOptions);
    customHost.resolveModuleNames = (names, containingFile) => names.map(name =>
      name === "godottsx" || name.startsWith("godottsx/") ? undefined :
        ts.resolveModuleName(name, containingFile, compilerOptions, customHost, resolver).resolvedModule);
  }

  const program = ts.createProgram(rootNames, compilerOptions, customHost);
  return {
    program,
    checker: program.getTypeChecker(),
    fileMap,
  };
}

function projectAuthoringMetadata(project, { program, checker } = createTsProgramForProject(project), trackSources = false) {
  const result = new Map();
  for (const file of project.allTsFiles) {
    const sf = program.getSourceFile(path.resolve(file.absPath || path.join(project.projectDir, file.relPath)));
    if (!sf) continue;
    try {
      const sources = trackSources ? new Set([sf.fileName]) : undefined;
      const meta = parseTsAuthoringScriptMetadata(sf.text, { sourceFile: sf, checker, lifecycleSources: sources });
      if (sources) meta.lifecycleSources = [...sources];
      result.set(file.resPath || "res://" + file.relPath, meta);
    } catch {
      // 辅助模块没有组件元数据，原有的脚本诊断仍在导出时产生。
    }
  }
  return result;
}

module.exports = { scanAllProjectTsFiles, createTsProgramForProject, projectAuthoringMetadata };
