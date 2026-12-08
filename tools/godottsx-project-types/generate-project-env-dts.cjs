#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const IGNORED_DIRS = new Set([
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

const ASSET_EXTENSIONS = new Set([
  ".tscn",
  ".scn",
  ".tres",
  ".res",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".svg",
  ".glb",
  ".gltf",
  ".fbx",
  ".obj",
  ".wav",
  ".ogg",
  ".mp3",
  ".gdshader",
  ".ttf",
  ".otf",
  ".json",
]);

function writeFileIfChanged(filePath, content) {
  if (fs.existsSync(filePath)) {
    try {
      if (fs.readFileSync(filePath, "utf8") === content) {
        return false;
      }
    } catch {
      // overwrite unreadable file
    }
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  return true;
}

function parseGodotInputActions(projectDir) {
  const actions = new Set();
  const godotFile = path.join(projectDir, "project.godot");
  if (!fs.existsSync(godotFile)) return [];
  const lines = fs.readFileSync(godotFile, "utf8").split(/\r?\n/);
  let inInputSection = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(";")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      inInputSection = line === "[input]";
      continue;
    }
    if (!inInputSection) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    let key = line.slice(0, eqIdx).trim();
    if (key.startsWith('"') && key.endsWith('"') && key.length >= 2) {
      key = key.slice(1, -1);
    }
    if (key) {
      actions.add(key);
    }
  }
  return [...actions].sort();
}

function parseTscnNodePaths(tscnContent) {
  const paths = new Set();
  const lines = tscnContent.split(/\r?\n/);
  let currentNodeFullRel = "";
  let currentNodeName = "";

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith("[node ")) {
      const nameMatch = line.match(/\bname="([^"]+)"/);
      const parentMatch = line.match(/\bparent="([^"]+)"/);
      currentNodeName = nameMatch ? nameMatch[1] : "";
      currentNodeFullRel = "";
      if (!currentNodeName || !parentMatch) {
        // Scene root node has no `parent` attribute
        continue;
      }
      const parent = parentMatch[1];
      const fullRel = parent === "." ? currentNodeName : `${parent}/${currentNodeName}`;
      currentNodeFullRel = fullRel;
      paths.add(fullRel);
      paths.add(currentNodeName);
      if (parent === ".") {
        paths.add(`../${currentNodeName}`);
      } else {
        // Also add sub-suffixes for nested UI containers (e.g. Header/TitleLabel inside SafeArea/Header/TitleLabel)
        const segments = fullRel.split("/");
        for (let i = 1; i < segments.length; i += 1) {
          paths.add(segments.slice(i).join("/"));
        }
      }
      continue;
    }
    if (line.startsWith("[")) {
      currentNodeFullRel = "";
      currentNodeName = "";
      continue;
    }
    if (currentNodeName && /^unique_name_in_owner\s*=\s*true\b/.test(line)) {
      paths.add(`%${currentNodeName}`);
      void currentNodeFullRel;
    }
  }
  return paths;
}

function scanProjectResourcesAndNodes(projectDir) {
  const resPaths = [];
  const nodePaths = new Set();

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) walk(abs);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!ASSET_EXTENSIONS.has(ext)) continue;
      const rel = path.relative(projectDir, abs).replace(/\\/g, "/");
      resPaths.push(`res://${rel}`);
      if (ext === ".tscn") {
        try {
          const content = fs.readFileSync(abs, "utf8");
          for (const p of parseTscnNodePaths(content)) {
            nodePaths.add(p);
          }
        } catch {
          // ignore unreadable scene
        }
      }
    }
  }

  walk(projectDir);
  // Prioritize .tscn / .tres scenes & resources first and cap union size to 2500 so 10,000+ asset projects keep instant TS completions
  resPaths.sort((a, b) => {
    const aScene = a.endsWith(".tscn") || a.endsWith(".tres") ? 0 : 1;
    const bScene = b.endsWith(".tscn") || b.endsWith(".tres") ? 0 : 1;
    if (aScene !== bScene) return aScene - bScene;
    return a.localeCompare(b);
  });
  return {
    resPaths: resPaths.slice(0, 2500),
    nodePaths: [...nodePaths].sort().slice(0, 2500),
  };
}

function formatStringUnion(items) {
  if (!items || items.length === 0) return "never";
  return items.map((s) => JSON.stringify(s)).join(" | ");
}

function generateProjectEnvDts(projectDir) {
  const typesDir = path.join(projectDir, "libs/godottsx/types");
  if (!fs.existsSync(typesDir)) {
    return null;
  }
  const inputActions = parseGodotInputActions(projectDir);
  const { resPaths, nodePaths } = scanProjectResourcesAndNodes(projectDir);

  const lines = [
    "// Auto-generated by godottsx-cli — provides quote (\"\") IntelliSense for project inputs, res:// assets, and .tscn node paths.",
    'import "./behaviour-runtime.js";',
    'import "./generated/godot.typed.generated.js";',
    "",
    'declare module "./behaviour-runtime.js" {',
    "  interface GodotTSXProjectTypes {",
  ];
  if (inputActions.length > 0) {
    lines.push(`    readonly inputActions: ${formatStringUnion(inputActions)};`);
  }
  if (resPaths.length > 0) {
    lines.push(`    readonly resPaths: ${formatStringUnion(resPaths)};`);
  }
  if (nodePaths.length > 0) {
    lines.push(`    readonly nodePaths: ${formatStringUnion(nodePaths)};`);
  }
  lines.push(
    "  }",
    "}",
    "",
    'declare module "./generated/godot.typed.generated.js" {',
    "  interface Node {",
    '    getNode<T extends Node = Node>(path: import("./behaviour-runtime.js").ProjectNodePath): T;',
    '    getNodeOrNull<T extends Node = Node>(path: import("./behaviour-runtime.js").ProjectNodePath): T | null;',
    '    hasNode(path: import("./behaviour-runtime.js").ProjectNodePath): boolean;',
    "  }",
    "}",
    "",
  );

  const dtsPath = path.join(typesDir, "project.env.d.ts");
  const changed = writeFileIfChanged(dtsPath, lines.join("\n"));
  return {
    dtsPath,
    changed,
    inputActionCount: inputActions.length,
    resPathCount: resPaths.length,
    nodePathCount: nodePaths.length,
  };
}

function ensureVscodeCodeSnippets(projectDir) {
  const snippetsPath = path.join(projectDir, ".vscode/godottsx.code-snippets");
  const snippets = {
    "GodotTSX @gdclass Behaviour": {
      prefix: ["gdc", "gdclass"],
      scope: "typescript",
      description: "创建带 @gdclass、@gdexport 与生命周期的 GodotTSX TypeScript 节点脚本",
      body: [
        'import { GodotBehaviour, gdclass, gdexport, gdnode } from "godottsx/godot";',
        "",
        '@gdclass({ name: "${TM_FILENAME_BASE}", base: "${1:Node3D}" })',
        "export class ${TM_FILENAME_BASE} extends GodotBehaviour {",
        '  @gdexport({ type: "float", min: 0, max: 1000, step: 1 })',
        "  ${2:speed} = ${3:100};",
        "",
        "  _ready(): void {",
        "    $0",
        "  }",
        "",
        "  _process(delta: number): void {",
        "    void delta;",
        "  }",
        "}",
      ],
    },
    "GodotTSX @gdexport Property": {
      prefix: ["gde", "gdexport"],
      scope: "typescript",
      description: "导出属性到 Godot 检查器 (Inspector)",
      body: [
        '@gdexport("${1:float}")',
        "${2:propName} = ${3:0};",
      ],
    },
    "GodotTSX @gdexport Range Property": {
      prefix: ["gder", "gdexportrange"],
      scope: "typescript",
      description: "导出带滑条范围的数值属性到 Godot 检查器",
      body: [
        '@gdexport({ type: "${1:float}", min: ${2:0}, max: ${3:100}, step: ${4:1} })',
        "${5:speed} = ${6:10};",
      ],
    },
    "GodotTSX @gdnode Child Binding": {
      prefix: ["gdn", "gdnode"],
      scope: "typescript",
      description: "自动按路径绑定 Godot 子节点引用（对标 @onready $Path）",
      body: [
        '@gdnode("${1:ChildNode}")',
        "${2:childNode}!: ${3:Label};",
      ],
    },
    "GodotTSX @gdcomp TS Component Binding": {
      prefix: ["gdcp", "gdcomp"],
      scope: "typescript",
      description: "零跨界开销绑定目标节点上的 TypeScript 脚本组件实例",
      body: [
        '@gdcomp(${1:TargetScript}, "${2:../TargetNode}")',
        "${3:targetComp}!: ${1:TargetScript};",
      ],
    },
    "GodotTSX @gdsignal Declaration": {
      prefix: ["gds", "gdsignal"],
      scope: "typescript",
      description: "声明暴露给 Godot 编辑器信号面板的 @gdsignal",
      body: [
        '@gdsignal("${1:onEvent}", ["${2:value}:${3:int}"])',
      ],
    },
  };
  writeFileIfChanged(snippetsPath, JSON.stringify(snippets, null, 2) + "\n");
  return snippetsPath;
}

module.exports = {
  ensureVscodeCodeSnippets,
  generateProjectEnvDts,
  parseGodotInputActions,
  parseTscnNodePaths,
  scanProjectResourcesAndNodes,
};

if (require.main === module) {
  const targetDir = path.resolve(process.argv[2] || process.cwd());
  const res = generateProjectEnvDts(targetDir);
  const snip = ensureVscodeCodeSnippets(targetDir);
  console.log(JSON.stringify({ ok: true, projectDir: targetDir, envDts: res, snippetsPath: snip }, null, 2));
}
