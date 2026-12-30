"use strict";

// GodotTSX 跨平台构建期资源分包编译器（Asset Bundle Compiler）
// 核心能力：
// 1. 全项目依赖图扫描：解析 .tscn / .tres / .import / .uid / 脚本 preload("res://...")，支持 Godot 4 uid:// 反查；
// 2. 自动共享依赖抽包（autoExtractShared）：被 >= sharedMinFanIn 个业务包共同依赖的资产自动提升至共享包，实现非脚本资产零重复；
// 3. Godot 4 专属防踩踏：禁止子 PCK 写入 res://.godot/uid_cache.bin / global_script_class_cache.cfg，并在 catalog.uidMap 聚合 UID 映射；
// 4. 目标平台 VRAM 压缩贴图裁剪：mobile/minigame/web 仅保留 .astc.ctex/.etc2.ctex（剔除 .s3tc/.bptc），desktop/windows 反之；
// 5. 拓扑依赖闭包计算 + 循环依赖阻断检测 + 内容寻址 PCK v3 输出 + 可选 Brotli/Gzip + 可选 Ed25519 签名与验签。

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const {
  BUNDLE_CATALOG_SCHEMA,
  DEFAULT_BUNDLE_CONFIG_FILENAME,
  loadProjectBundleConfig,
  normalizeBundleConfig,
  normalizeResPrefix,
  resolvePlatformTextureVariantPolicy,
  sanitizeBundleFileStem,
} = require("./bundle-config.cjs");
const {
  parseGodotPckBuffer,
  writeGodotPckV3File,
} = require("./pck-writer.cjs");
const {
  ensureProjectEd25519SigningKey,
} = require("../godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");

const CATALOG_SIGNATURE_DOMAIN = "GODOTTSX-ASSET-BUNDLE-CATALOG-V1";
const CATALOG_SIGNATURE_DOMAIN_BUF = Buffer.from(`${CATALOG_SIGNATURE_DOMAIN}\0`, "utf8");
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const FORBIDDEN_SUB_BUNDLE_PATHS = new Set([
  ".godot/uid_cache.bin",
  ".godot/global_script_class_cache.cfg",
]);

const DEFAULT_IGNORED_TOP_DIRS = new Set([
  ".git",
  ".godot",
  ".godottsx",
  "build",
  "dist",
  "node_modules",
  "export_templates",
]);

const SCRIPT_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".gd", ".cs"]);
const TEXT_RESOURCE_EXTENSIONS = new Set([".tscn", ".tres", ".gdshader", ".gdshaderinc", ".cfg"]);
const ROOT_CLOSURE_EXTENSIONS = new Set([".tscn", ".tres", ".scn", ".res", ".fnt"]);

function toPosixRel(projectDir, absPath) {
  return path.relative(projectDir, absPath).replace(/\\/g, "/");
}

function toResPath(relPosix) {
  return `res://${String(relPosix || "").replace(/^\/+/, "")}`;
}

function stripResPrefix(resPath) {
  return String(resPath || "").replace(/^res:\/\//, "").replace(/^\/+/, "");
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function globToRegExp(glob) {
  const escaped = String(glob || "")
    .replace(/\\/g, "/")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "__DOUBLE_STAR__")
    .replace(/\*/g, "[^/]*")
    .replace(/__DOUBLE_STAR__/g, ".*")
    .replace(/\?/g, "[^/]");
  return new RegExp(`^${escaped}$`, "i");
}

function matchesGlobList(resPath, globs) {
  if (!Array.isArray(globs) || globs.length === 0) return false;
  const rel = stripResPrefix(resPath);
  for (const g of globs) {
    const norm = stripResPrefix(g);
    const re = globToRegExp(norm);
    if (re.test(rel) || re.test(resPath)) return true;
  }
  return false;
}

/**
 * 扫描项目内所有源文件、.import 文件、.uid 文件与 .godot/imported/ 产物映射。
 */
function scanProjectAssetGraph(projectDir, config) {
  const resolvedProject = path.resolve(projectDir);
  const variantPolicy = resolvePlatformTextureVariantPolicy(config.targetPlatform);
  const excludePrefixes = new Set([
    "res://addons/godottsx_editor",
    "res://.godottsx",
    ...config.baseExclude,
  ]);

  const allSourceRes = new Set(); // res://path/to/asset.png (不含 .import / .uid)
  const importInfoByRes = new Map(); // res://... -> { importRel, destFiles: string[], droppedDestFiles: string[], uid?: string, importer?: string, compressMode?: number }
  const uidToRes = new Map(); // uid://... -> res://...
  const resToUid = new Map(); // res://... -> uid://...

  function isExcludedPath(resPath) {
    for (const ex of excludePrefixes) {
      if (resPath === ex || resPath.startsWith(`${ex}/`)) return true;
    }
    return false;
  }

  function walk(dirAbs) {
    if (!fs.existsSync(dirAbs)) return;
    for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
      const full = path.join(dirAbs, entry.name);
      const rel = toPosixRel(resolvedProject, full);
      const resPath = toResPath(rel);
      if (entry.isDirectory()) {
        if (dirAbs === resolvedProject && DEFAULT_IGNORED_TOP_DIRS.has(entry.name)) {
          continue;
        }
        if (entry.name.startsWith(".") && entry.name !== ".import") continue;
        if (isExcludedPath(resPath)) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (isExcludedPath(resPath)) continue;
      if (entry.name === "project.godot" || entry.name === "export_presets.cfg" || entry.name === DEFAULT_BUNDLE_CONFIG_FILENAME) {
        continue;
      }
      if (entry.name.endsWith(".d.ts") || entry.name.endsWith(".map") || entry.name.endsWith(".key") || entry.name.endsWith(".pem")) {
        continue;
      }

      if (entry.name.endsWith(".uid")) {
        const targetRes = resPath.slice(0, -".uid".length);
        const uidText = fs.readFileSync(full, "utf8").trim();
        if (uidText.startsWith("uid://")) {
          uidToRes.set(uidText, targetRes);
          resToUid.set(targetRes, uidText);
        }
        continue;
      }

      if (entry.name.endsWith(".import")) {
        const targetRes = resPath.slice(0, -".import".length);
        const parsed = parseGodotImportFile(full, resolvedProject, variantPolicy);
        importInfoByRes.set(targetRes, {
          importRel: rel,
          ...parsed,
        });
        if (parsed.uid) {
          uidToRes.set(parsed.uid, targetRes);
          resToUid.set(targetRes, parsed.uid);
        }
        continue;
      }

      allSourceRes.add(resPath);

      // 解析 .tscn / .tres 头部的 uid="uid://..."
      const ext = path.extname(entry.name).toLowerCase();
      if (ext === ".tscn" || ext === ".tres") {
        const head = readHeadUtf8(full, 1024);
        const headerUid = head.match(/^\[(?:gd_scene|gd_resource)[^\]]*\buid="(uid:\/\/[^"]+)"/m);
        if (headerUid && headerUid[1]) {
          uidToRes.set(headerUid[1], resPath);
          resToUid.set(resPath, headerUid[1]);
        }
      }
    }
  }

  walk(resolvedProject);

  // 解析每个文本资源的直接依赖（ext_resource path / uid / preload / load）
  const directDepsByRes = new Map();
  for (const resPath of allSourceRes) {
    const absPath = path.join(resolvedProject, stripResPrefix(resPath));
    const ext = path.extname(resPath).toLowerCase();
    const deps = new Set();

    if (TEXT_RESOURCE_EXTENSIONS.has(ext)) {
      const content = fs.readFileSync(absPath, "utf8");
      // 1. ext_resource: 优先解析 path="res://..."，若只有 uid 则用 uidToRes 反查
      for (const m of content.matchAll(/\[ext_resource\s+([^\]]+)\]/g)) {
        const attrs = m[1];
        const pathMatch = attrs.match(/\bpath="(res:\/\/[^"]+)"/);
        const uidMatch = attrs.match(/\buid="(uid:\/\/[^"]+)"/);
        let depRes = pathMatch ? pathMatch[1] : "";
        if (!depRes && uidMatch && uidToRes.has(uidMatch[1])) {
          depRes = uidToRes.get(uidMatch[1]);
        }
        if (depRes && depRes !== resPath && allSourceRes.has(depRes)) {
          deps.add(depRes);
        }
      }
      // 2. 其他直接 res:// 路径引用（如 shader include / theme / preload）
      for (const m of content.matchAll(/(?:preload|load|#include)\s*\(\s*"(res:\/\/[^"]+)"\s*\)|#include\s+"(res:\/\/[^"]+)"/g)) {
        const depRes = m[1] || m[2] || "";
        if (depRes && depRes !== resPath && allSourceRes.has(depRes)) {
          deps.add(depRes);
        }
      }
    }

    directDepsByRes.set(resPath, [...deps].sort());
  }

  return {
    projectDir: resolvedProject,
    allSourceRes,
    importInfoByRes,
    uidToRes,
    resToUid,
    directDepsByRes,
    variantPolicy,
  };
}

function readHeadUtf8(absPath, maxBytes) {
  let fd;
  try {
    fd = fs.openSync(absPath, "r");
    const buf = Buffer.alloc(maxBytes);
    const n = fs.readSync(fd, buf, 0, maxBytes, 0);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function parseGodotImportFile(importAbsPath, projectDir, variantPolicy) {
  const text = fs.readFileSync(importAbsPath, "utf8");
  const uidMatch = text.match(/^\s*uid="(uid:\/\/[^"]+)"\s*$/m);
  const importerMatch = text.match(/^\s*importer="([^"]+)"\s*$/m);
  const compressModeMatch = text.match(/^\s*compress\/mode=(\d+)\s*$/m);

  const rawPaths = new Set();
  for (const m of text.matchAll(/^\s*path(?:\.[A-Za-z0-9_]+)?="(res:\/\/\.godot\/imported\/[^"]+)"\s*$/gm)) {
    rawPaths.add(m[1]);
  }
  const destFilesMatch = text.match(/^\s*dest_files=\[([^\]]*)\]/m);
  if (destFilesMatch) {
    for (const m of destFilesMatch[1].matchAll(/"(res:\/\/\.godot\/imported\/[^"]+)"/g)) {
      rawPaths.add(m[1]);
    }
  }

  const allExisting = [];
  for (const resP of rawPaths) {
    const rel = stripResPrefix(resP);
    const abs = path.join(projectDir, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      allExisting.push(rel);
    }
  }

  // 按目标平台裁剪 VRAM 压缩贴图变体（例如 mobile/minigame/web 剔除 .s3tc.ctex/.bptc.ctex）
  let kept = allExisting;
  const dropped = [];
  if (variantPolicy && variantPolicy.droppedSuffixes.length > 0 && allExisting.length > 1) {
    const nonDropped = [];
    for (const rel of allExisting) {
      const lower = rel.toLowerCase();
      if (variantPolicy.droppedSuffixes.some((s) => lower.endsWith(s))) {
        dropped.push(rel);
      } else {
        nonDropped.push(rel);
      }
    }
    // 安全兜底：仅当剔除后仍至少有 1 份有效变体时才裁剪，绝不把唯一贴图删光
    if (nonDropped.length > 0) {
      kept = nonDropped;
    } else {
      dropped.length = 0;
    }
  }

  return {
    uid: uidMatch ? uidMatch[1] : "",
    importer: importerMatch ? importerMatch[1] : "",
    compressMode: compressModeMatch ? Number(compressModeMatch[1]) : null,
    destFiles: kept.sort(),
    droppedDestFiles: dropped.sort(),
  };
}

/**
 * 展开 splitBySubdir 规则并分配每个显式分包的根资产集合。
 */
function expandBundleRules(graph, config) {
  const expanded = [];
  const usedNames = new Set();

  for (const rule of config.bundles) {
    if (!rule.splitBySubdir) {
      expanded.push({ ...rule });
      usedNames.add(rule.name);
      continue;
    }

    const subdirBuckets = new Map(); // subName -> roots[]
    const directFiles = [];

    for (const rootRes of rule.roots) {
      const prefix = `${rootRes}/`;
      for (const resPath of graph.allSourceRes) {
        if (resPath === rootRes) {
          directFiles.push(resPath);
          continue;
        }
        if (!resPath.startsWith(prefix)) continue;
        const rest = resPath.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash < 0) {
          directFiles.push(resPath);
        } else {
          const subName = rest.slice(0, slash);
          const subRoot = `${rootRes}/${subName}`;
          if (!subdirBuckets.has(subName)) subdirBuckets.set(subName, new Set());
          subdirBuckets.get(subName).add(subRoot);
        }
      }
    }

    const sortedSubNames = [...subdirBuckets.keys()].sort();
    for (const subName of sortedSubNames) {
      const childName = `${rule.name}/${subName}`;
      if (usedNames.has(childName)) {
        throw new Error(`splitBySubdir 展开后分包名冲突：${childName}`);
      }
      usedNames.add(childName);
      expanded.push({
        ...rule,
        name: childName,
        roots: [...subdirBuckets.get(subName)].sort(),
        splitBySubdir: false,
      });
    }
    if (directFiles.length > 0 && !usedNames.has(rule.name)) {
      usedNames.add(rule.name);
      expanded.push({
        ...rule,
        roots: directFiles.sort(),
        splitBySubdir: false,
      });
    }
  }

  return expanded;
}

function collectTransitiveDeps(startRes, directDepsByRes, cycleSink) {
  const visited = new Set();
  const stack = [];
  const stackSet = new Set();
  const ordered = [];

  function dfs(node) {
    if (stackSet.has(node)) {
      const idx = stack.indexOf(node);
      cycleSink.push([...stack.slice(idx), node]);
      return;
    }
    if (visited.has(node)) return;
    visited.add(node);
    stack.push(node);
    stackSet.add(node);
    const deps = directDepsByRes.get(node) || [];
    for (const dep of deps) {
      dfs(dep);
      if (dep !== startRes) {
        ordered.push(dep);
      }
    }
    stack.pop();
    stackSet.delete(node);
  }

  dfs(startRes);
  return [...new Set(ordered)];
}

/**
 * 求解分包归属、共享依赖自动抽包与无环包依赖 DAG。
 */
function solveBundleAssignments(graph, config) {
  const rules = expandBundleRules(graph, config);
  const explicitOwnersByRes = new Map(); // resPath -> bundleName (按规则顺序首个匹配为主归属)
  const bundleRootsMap = new Map(); // bundleName -> Set<resPath>
  const bundleMetaMap = new Map(); // bundleName -> { name, priority, preload, isShared }

  for (const rule of rules) {
    const rootSet = new Set();
    for (const resPath of graph.allSourceRes) {
      const inRoot = rule.roots.some((r) => resPath === r || resPath.startsWith(`${r}/`));
      if (!inRoot) continue;
      if (rule.include.length > 0 && !matchesGlobList(resPath, rule.include)) continue;
      if (rule.exclude.length > 0 && matchesGlobList(resPath, rule.exclude)) continue;
      if (explicitOwnersByRes.has(resPath)) continue;
      explicitOwnersByRes.set(resPath, rule.name);
      rootSet.add(resPath);
    }
    bundleRootsMap.set(rule.name, rootSet);
    bundleMetaMap.set(rule.name, {
      name: rule.name,
      priority: rule.priority,
      preload: rule.preload,
      isShared: false,
    });
  }

  // 统计所有显式包传递引用到的每个非脚本资源被多少个包引用
  const resourceCycles = [];
  const resClosureCache = new Map();
  const getClosure = (resPath) => {
    if (!resClosureCache.has(resPath)) {
      resClosureCache.set(resPath, collectTransitiveDeps(resPath, graph.directDepsByRes, resourceCycles));
    }
    return resClosureCache.get(resPath);
  };

  const referencedByBundles = new Map(); // resPath -> Set<bundleName>
  for (const [bundleName, rootSet] of bundleRootsMap.entries()) {
    for (const resPath of rootSet) {
      if (!referencedByBundles.has(resPath)) referencedByBundles.set(resPath, new Set());
      referencedByBundles.get(resPath).add(bundleName);
      for (const dep of getClosure(resPath)) {
        if (!referencedByBundles.has(dep)) referencedByBundles.set(dep, new Set());
        referencedByBundles.get(dep).add(bundleName);
      }
    }
  }

  // 最终资源归属表：每个非脚本资产只归属恰好 1 个包（零重复！）
  const finalOwnerByRes = new Map(); // resPath -> bundleName
  const bundleResourcesMap = new Map(); // bundleName -> Set<resPath>
  const ensureBundleBucket = (name, meta) => {
    if (!bundleResourcesMap.has(name)) bundleResourcesMap.set(name, new Set());
    if (!bundleMetaMap.has(name)) bundleMetaMap.set(name, meta);
  };

  for (const [bundleName, rootSet] of bundleRootsMap.entries()) {
    ensureBundleBucket(bundleName, bundleMetaMap.get(bundleName));
    for (const r of rootSet) {
      finalOwnerByRes.set(r, bundleName);
      bundleResourcesMap.get(bundleName).add(r);
    }
  }

  const hoistedSharedAssets = [];
  const chooseSharedBundleName = (resPath) => {
    if (config.sharedGrouping === "single") {
      return `${config.sharedBundlePrefix}/common`;
    }
    const rel = stripResPrefix(resPath);
    const parts = rel.split("/");
    const bucket = parts.length >= 2 ? parts[0] : "common";
    return `${config.sharedBundlePrefix}/${bucket}`;
  };

  // 对未被任何显式包直接拥有的传递依赖（或跨多包共享且允许自动抽包的资产）进行归属分配
  for (const [resPath, refBundles] of referencedByBundles.entries()) {
    const ext = path.extname(resPath).toLowerCase();
    // 脚本不打入资源子包（由主包 / TS 热更字节码包管理）
    if (SCRIPT_EXTENSIONS.has(ext)) {
      continue;
    }

    const existingOwner = finalOwnerByRes.get(resPath);
    if (existingOwner) {
      // 已被某个显式包拥有：保留其归属，其它包通过 bundle DAG 依赖该包（零重复！）
      continue;
    }

    if (config.autoExtractShared && refBundles.size >= config.sharedMinFanIn) {
      const sharedName = chooseSharedBundleName(resPath);
      ensureBundleBucket(sharedName, {
        name: sharedName,
        priority: 5,
        preload: true,
        isShared: true,
      });
      finalOwnerByRes.set(resPath, sharedName);
      bundleResourcesMap.get(sharedName).add(resPath);
      hoistedSharedAssets.push({ resource: resPath, sharedBundle: sharedName, fanIn: refBundles.size });
    } else {
      // 仅被单一包引用（或关闭 autoExtractShared）：归属字典序首个引用包，依然保证零重复
      const firstRef = [...refBundles].sort()[0];
      ensureBundleBucket(firstRef, bundleMetaMap.get(firstRef));
      finalOwnerByRes.set(resPath, firstRef);
      bundleResourcesMap.get(firstRef).add(resPath);
    }
  }

  // 构建包级直接依赖图并检查循环依赖
  const buildBundleDirectDeps = () => {
    const depMap = new Map();
    for (const [bundleName, resSet] of bundleResourcesMap.entries()) {
      const deps = new Set();
      for (const resPath of resSet) {
        for (const depRes of graph.directDepsByRes.get(resPath) || []) {
          const depOwner = finalOwnerByRes.get(depRes);
          if (depOwner && depOwner !== bundleName) {
            deps.add(depOwner);
          }
        }
      }
      depMap.set(bundleName, [...deps].sort());
    }
    return depMap;
  };

  let bundleDirectDeps = buildBundleDirectDeps();
  let bundleCycles = findGraphCycles(bundleDirectDeps);

  // 若开启 autoExtractShared 且发现包间互依赖，尝试将引发环路的被引用目标资产提升至 shared/common 破环
  if (bundleCycles.length > 0 && config.autoExtractShared) {
    const sharedCommon = `${config.sharedBundlePrefix}/common`;
    const cycleBundles = new Set(bundleCycles.flat());
    const toHoist = new Set();
    for (const bName of cycleBundles) {
      for (const resPath of bundleResourcesMap.get(bName) || []) {
        for (const depRes of graph.directDepsByRes.get(resPath) || []) {
          const depOwner = finalOwnerByRes.get(depRes);
          if (depOwner && depOwner !== bName && cycleBundles.has(depOwner)) {
            toHoist.add(depRes);
          }
        }
      }
    }
    if (toHoist.size > 0) {
      ensureBundleBucket(sharedCommon, {
        name: sharedCommon,
        priority: 5,
        preload: true,
        isShared: true,
      });
      for (const resPath of toHoist) {
        const prevOwner = finalOwnerByRes.get(resPath);
        if (prevOwner && prevOwner !== sharedCommon) {
          bundleResourcesMap.get(prevOwner)?.delete(resPath);
          finalOwnerByRes.set(resPath, sharedCommon);
          bundleResourcesMap.get(sharedCommon).add(resPath);
          hoistedSharedAssets.push({ resource: resPath, sharedBundle: sharedCommon, fanIn: 2, reason: "cycle-break" });
        }
      }
      bundleDirectDeps = buildBundleDirectDeps();
      bundleCycles = findGraphCycles(bundleDirectDeps);
    }
  }

  // 剔除空包（例如拆包后所有资产都被提升）
  for (const [bName, resSet] of [...bundleResourcesMap.entries()]) {
    if (resSet.size === 0) {
      bundleResourcesMap.delete(bName);
      bundleDirectDeps.delete(bName);
      bundleMetaMap.delete(bName);
    }
  }
  bundleDirectDeps = buildBundleDirectDeps();
  bundleCycles = findGraphCycles(bundleDirectDeps);

  // 为每个包计算拓扑展平后的包依赖闭包（被依赖项在前，保证确定性挂载顺序）
  const bundleDepClosure = new Map();
  if (bundleCycles.length === 0) {
    for (const bundleName of bundleResourcesMap.keys()) {
      const visited = new Set();
      const order = [];
      const visit = (cur) => {
        if (visited.has(cur)) return;
        visited.add(cur);
        for (const dep of bundleDirectDeps.get(cur) || []) {
          visit(dep);
          if (dep !== bundleName) order.push(dep);
        }
      };
      visit(bundleName);
      bundleDepClosure.set(bundleName, [...new Set(order)]);
    }
  }

  return {
    bundleResourcesMap,
    bundleMetaMap,
    bundleDirectDeps,
    bundleDepClosure,
    finalOwnerByRes,
    hoistedSharedAssets,
    resourceCycles,
    bundleCycles,
    getResClosure: getClosure,
  };
}

function findGraphCycles(adjMap) {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map();
  const stack = [];
  const cycles = [];

  for (const node of [...adjMap.keys()].sort()) {
    color.set(node, WHITE);
  }

  function dfs(u) {
    color.set(u, GRAY);
    stack.push(u);
    for (const v of adjMap.get(u) || []) {
      const c = color.get(v) || WHITE;
      if (c === GRAY) {
        const idx = stack.indexOf(v);
        cycles.push([...stack.slice(idx), v]);
      } else if (c === WHITE) {
        dfs(v);
      }
    }
    stack.pop();
    color.set(u, BLACK);
  }

  for (const node of [...adjMap.keys()].sort()) {
    if (color.get(node) === WHITE) {
      dfs(node);
    }
  }
  return cycles;
}

function canonicalCatalogPayloadForSigning(catalog) {
  const clone = { ...catalog };
  delete clone.signature;
  return Buffer.from(JSON.stringify(clone), "utf8");
}

function signAssetBundleCatalog(catalog, projectDir, explicitSigningKey) {
  const kp = ensureProjectEd25519SigningKey(projectDir, explicitSigningKey);
  const payload = canonicalCatalogPayloadForSigning(catalog);
  const msg = Buffer.concat([CATALOG_SIGNATURE_DOMAIN_BUF, payload]);
  const sig = crypto.sign(null, msg, kp.privateKey);
  return {
    algorithm: "ed25519",
    domain: CATALOG_SIGNATURE_DOMAIN,
    publicKeyHex: kp.publicKey32.toString("hex"),
    signatureHex: sig.toString("hex"),
    keySource: kp.source,
  };
}

function verifyAssetBundleCatalogSignature(catalog, expectedPublicKeyHex = "") {
  const sigObj = catalog && catalog.signature;
  if (!sigObj || typeof sigObj !== "object") {
    return { ok: false, reason: "MISSING_SIGNATURE" };
  }
  if (sigObj.algorithm !== "ed25519" || sigObj.domain !== CATALOG_SIGNATURE_DOMAIN) {
    return { ok: false, reason: "UNSUPPORTED_SIGNATURE_ALGORITHM" };
  }
  const pubHex = String(sigObj.publicKeyHex || "").trim().toLowerCase();
  const sigHex = String(sigObj.signatureHex || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(pubHex) || !/^[0-9a-f]{128}$/.test(sigHex)) {
    return { ok: false, reason: "MALFORMED_SIGNATURE_HEX" };
  }
  if (expectedPublicKeyHex && pubHex !== String(expectedPublicKeyHex).trim().toLowerCase()) {
    return { ok: false, reason: "PUBLIC_KEY_MISMATCH" };
  }
  const spkiDer = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pubHex, "hex")]);
  const publicKey = crypto.createPublicKey({ key: spkiDer, format: "der", type: "spki" });
  const payload = canonicalCatalogPayloadForSigning(catalog);
  const msg = Buffer.concat([CATALOG_SIGNATURE_DOMAIN_BUF, payload]);
  const verified = crypto.verify(null, msg, publicKey, Buffer.from(sigHex, "hex"));
  return verified ? { ok: true, publicKeyHex: pubHex } : { ok: false, reason: "SIGNATURE_INVALID" };
}

function writeCompressedVariants(rawBuf, pckAbsPath, relPath, compression) {
  const compressed = {};
  if (compression === "br" || compression === "br-gz") {
    const brBuf = zlib.brotliCompressSync(rawBuf, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 6,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: rawBuf.length,
      },
    });
    fs.writeFileSync(`${pckAbsPath}.br`, brBuf);
    compressed.brPath = `${relPath}.br`;
    compressed.brBytes = brBuf.length;
    compressed.brSha256 = sha256Buffer(brBuf);
  }
  if (compression === "gz" || compression === "br-gz") {
    const gzBuf = zlib.gzipSync(rawBuf, { level: 6 });
    fs.writeFileSync(`${pckAbsPath}.gz`, gzBuf);
    compressed.gzPath = `${relPath}.gz`;
    compressed.gzBytes = gzBuf.length;
    compressed.gzSha256 = sha256Buffer(gzBuf);
  }
  return compressed;
}

/**
 * 执行构建期资源分包编译，产出内容寻址 .pck 文件集与 asset-bundles.catalog.json。
 */
function compileProjectAssetBundles(options = {}) {
  const projectDir = path.resolve(String(options.projectDir || process.cwd()));
  let config;
  let configPath = "";

  if (options.config && typeof options.config === "object") {
    config = normalizeBundleConfig(options.config, options.overrides || {});
  } else {
    const loaded = loadProjectBundleConfig(projectDir, options.configPath || "", options.overrides || {});
    if (!loaded.exists || !loaded.config) {
      throw new Error(`未找到分包配置文件：${loaded.configPath}（可先运行 godottsx bundles-init 创建）。`);
    }
    config = loaded.config;
    configPath = loaded.configPath;
  }

  const outDir = path.resolve(projectDir, options.outDir || config.outDir);
  const bundlesSubDir = path.join(outDir, "bundles");

  const graph = scanProjectAssetGraph(projectDir, config);
  const solved = solveBundleAssignments(graph, config);

  if (solved.bundleCycles.length > 0) {
    const formatted = solved.bundleCycles.map((c) => c.join(" -> ")).join("; ");
    throw new Error(`检测到无法自动消解的分包循环依赖：${formatted}`);
  }

  fs.mkdirSync(bundlesSubDir, { recursive: true });
  // 清理旧内容寻址 .pck / .br / .gz，避免陈旧产物残留
  for (const entry of fs.readdirSync(bundlesSubDir, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:pck|pck\.br|pck\.gz)$/i.test(entry.name)) {
      fs.unlinkSync(path.join(bundlesSubDir, entry.name));
    }
  }

  const catalogBundles = [];
  let totalPckBytes = 0;
  let totalDroppedVariantCount = 0;
  const uidMap = {};

  const sortedBundleNames = [...solved.bundleResourcesMap.keys()].sort();
  for (const bundleName of sortedBundleNames) {
    const resList = [...solved.bundleResourcesMap.get(bundleName)].sort();
    const meta = solved.bundleMetaMap.get(bundleName);
    const pckEntries = [];
    const seenPckPaths = new Set();
    const resourceDependencies = {};

    const addEntryUnique = (relPath, absSrcPath) => {
      const cleanRel = stripResPrefix(relPath);
      if (config.stripUidCacheFromSubBundles && FORBIDDEN_SUB_BUNDLE_PATHS.has(cleanRel)) {
        return;
      }
      if (seenPckPaths.has(cleanRel)) return;
      seenPckPaths.add(cleanRel);
      pckEntries.push({ path: cleanRel, sourcePath: absSrcPath });
    };

    for (const resPath of resList) {
      const rel = stripResPrefix(resPath);
      const absPath = path.join(projectDir, rel);
      const imp = graph.importInfoByRes.get(resPath);

      if (graph.resToUid.has(resPath)) {
        uidMap[graph.resToUid.get(resPath)] = resPath;
      }

      if (imp && imp.destFiles.length > 0) {
        // Godot 4 导入型资源（贴图/音频/网格）：打包 .import + 经平台裁剪后的 .godot/imported/* 产物
        addEntryUnique(imp.importRel, path.join(projectDir, imp.importRel));
        for (const importedRel of imp.destFiles) {
          addEntryUnique(importedRel, path.join(projectDir, importedRel));
        }
        totalDroppedVariantCount += imp.droppedDestFiles.length;
      } else {
        // 原生资源（.tscn / .tres / .json / .bytes 等）直接打入，若存在 .uid 伴随文件也同步打入
        addEntryUnique(rel, absPath);
        if (imp) {
          addEntryUnique(imp.importRel, path.join(projectDir, imp.importRel));
        }
        const uidFileRel = `${rel}.uid`;
        const uidFileAbs = path.join(projectDir, uidFileRel);
        if (fs.existsSync(uidFileAbs)) {
          addEntryUnique(uidFileRel, uidFileAbs);
        }
      }

      // 为场景/资源根节点记录构建期资源级依赖闭包
      const ext = path.extname(resPath).toLowerCase();
      if (ROOT_CLOSURE_EXTENSIONS.has(ext)) {
        const resClosure = solved
          .getResClosure(resPath)
          .filter((d) => !SCRIPT_EXTENSIONS.has(path.extname(d).toLowerCase()));
        if (resClosure.length > 0) {
          resourceDependencies[resPath] = resClosure;
        }
      }
    }

    // 先写到临时名算内容 SHA-256，再按内容寻址命名 <stem>.<sha16>.pck
    const stem = sanitizeBundleFileStem(bundleName);
    const tmpPckPath = path.join(bundlesSubDir, `.${stem}.tmp.pck`);
    const written = writeGodotPckV3File(tmpPckPath, pckEntries, {
      engineVersion: options.engineVersion || [4, 6, 2],
    });
    const fileName = `${stem}.${written.sha256.slice(0, 16)}.pck`;
    const finalAbsPath = path.join(bundlesSubDir, fileName);
    fs.renameSync(tmpPckPath, finalAbsPath);

    const relPath = `bundles/${fileName}`;
    const rawBuf = fs.readFileSync(finalAbsPath);
    const compressed = writeCompressedVariants(rawBuf, finalAbsPath, relPath, config.compression);
    totalPckBytes += written.bytes;

    catalogBundles.push({
      name: bundleName,
      fileName,
      relPath,
      sha256: written.sha256,
      bytes: written.bytes,
      fileCount: written.fileCount,
      priority: meta.priority,
      preload: meta.preload,
      isShared: Boolean(meta.isShared),
      dependencies: solved.bundleDepClosure.get(bundleName) || [],
      directDependencies: solved.bundleDirectDeps.get(bundleName) || [],
      resources: resList,
      resourceDependencies,
      compressed,
    });
  }

  // 排序 uidMap 键保证确定性输出
  const sortedUidMap = {};
  for (const k of Object.keys(uidMap).sort()) {
    sortedUidMap[k] = uidMap[k];
  }

  const catalog = {
    schema: BUNDLE_CATALOG_SCHEMA,
    version: config.version,
    targetPlatform: config.targetPlatform,
    compression: config.compression,
    createdAt: options.fixedCreatedAt || new Date().toISOString(),
    stripUidCacheFromSubBundles: config.stripUidCacheFromSubBundles,
    uidMap: sortedUidMap,
    bundles: catalogBundles,
    summary: {
      bundleCount: catalogBundles.length,
      sharedBundleCount: catalogBundles.filter((b) => b.isShared).length,
      totalPckBytes,
      totalResources: catalogBundles.reduce((acc, b) => acc + b.resources.length, 0),
      hoistedSharedAssetCount: solved.hoistedSharedAssets.length,
      droppedTextureVariantCount: totalDroppedVariantCount,
      resourceCycleCount: solved.resourceCycles.length,
    },
  };

  let signingMeta = null;
  if (config.signCatalog) {
    const sig = signAssetBundleCatalog(catalog, projectDir, options.ed25519SigningKey || "");
    signingMeta = { keySource: sig.keySource, publicKeyHex: sig.publicKeyHex };
    catalog.signature = {
      algorithm: sig.algorithm,
      domain: sig.domain,
      publicKeyHex: sig.publicKeyHex,
      signatureHex: sig.signatureHex,
    };
  }

  const catalogPath = path.join(outDir, "asset-bundles.catalog.json");
  const catalogJson = JSON.stringify(catalog, null, 2) + "\n";
  fs.writeFileSync(catalogPath, catalogJson, "utf8");
  const catalogSha256 = sha256Buffer(Buffer.from(catalogJson, "utf8"));

  return {
    ok: true,
    projectDir,
    configPath: configPath || null,
    outDir,
    catalogPath,
    catalogSha256,
    catalog,
    hoistedSharedAssets: solved.hoistedSharedAssets,
    resourceCycles: solved.resourceCycles,
    signing: signingMeta,
  };
}

/**
 * 审计已生成的 asset-bundles.catalog.json 与 .pck 产物：
 * 校验 DAG 无环、零重复资源、无 uid_cache.bin 污染、平台贴图变体合规、SHA-256 一致、单包配额与可选 Ed25519 签名。
 */
function auditAssetBundleCatalog(options = {}) {
  const projectDir = path.resolve(String(options.projectDir || process.cwd()));
  const catalogPath = options.catalogPath
    ? path.resolve(projectDir, options.catalogPath)
    : path.join(projectDir, "build", "asset-bundles", "asset-bundles.catalog.json");

  const errors = [];
  const warnings = [];

  if (!fs.existsSync(catalogPath)) {
    return {
      ok: false,
      analyzed: false,
      catalogPath,
      errors: [{ code: "BUNDLE_CATALOG_NOT_FOUND", severity: "error", message: `未找到分包清单：${catalogPath}` }],
      warnings: [],
    };
  }

  const catalogDir = path.dirname(catalogPath);
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  if (catalog.schema !== BUNDLE_CATALOG_SCHEMA) {
    errors.push({
      code: "BUNDLE_CATALOG_INVALID_SCHEMA",
      severity: "error",
      message: `分包清单 schema 无效：${catalog.schema}（期望 ${BUNDLE_CATALOG_SCHEMA}）。`,
    });
  }

  if (catalog.signature || options.requireSignature || options.expectedPublicKeyHex) {
    const sigRes = verifyAssetBundleCatalogSignature(catalog, options.expectedPublicKeyHex || "");
    if (!sigRes.ok) {
      errors.push({
        code: "BUNDLE_CATALOG_SIGNATURE_INVALID",
        severity: "error",
        message: `分包清单 Ed25519 签名校验失败：${sigRes.reason}`,
      });
    }
  }

  const bundles = Array.isArray(catalog.bundles) ? catalog.bundles : [];
  const byName = new Map();
  const ownerByRes = new Map();
  const adj = new Map();
  const variantPolicy = resolvePlatformTextureVariantPolicy(options.targetPlatform || catalog.targetPlatform || "all");
  const maxWarnBytes = Number(options.maxSingleBundleWarnMB || 8) * 1024 * 1024;

  for (const b of bundles) {
    if (byName.has(b.name)) {
      errors.push({
        code: "BUNDLE_DUPLICATE_NAME",
        severity: "error",
        message: `清单内存在重复分包名：${b.name}`,
      });
    }
    byName.set(b.name, b);
    adj.set(b.name, Array.isArray(b.directDependencies) ? b.directDependencies : (b.dependencies || []));

    for (const resPath of b.resources || []) {
      if (ownerByRes.has(resPath)) {
        errors.push({
          code: "BUNDLE_DUPLICATE_RESOURCE",
          severity: "error",
          message: `资源 ${resPath} 重复出现在多个分包中：${ownerByRes.get(resPath)} 与 ${b.name}`,
        });
      } else {
        ownerByRes.set(resPath, b.name);
      }
    }

    if (b.bytes > maxWarnBytes) {
      warnings.push({
        code: "BUNDLE_OVERSIZED",
        severity: "warning",
        message: `分包 ${b.name} 体积 ${(b.bytes / 1024 / 1024).toFixed(2)} MB 超过建议阈值 ${(maxWarnBytes / 1024 / 1024).toFixed(1)} MB，建议进一步拆分以加快按需加载。`,
      });
    }

    // 实体 PCK 文件完整性 + 内部条目深度检查
    const pckAbs = path.resolve(catalogDir, b.relPath || path.join("bundles", b.fileName || ""));
    if (!fs.existsSync(pckAbs)) {
      errors.push({
        code: "BUNDLE_PCK_MISSING",
        severity: "error",
        message: `分包物理文件缺失：${b.name} -> ${pckAbs}`,
      });
      continue;
    }
    const pckBuf = fs.readFileSync(pckAbs);
    const actualSha = sha256Buffer(pckBuf);
    if (b.sha256 && actualSha !== b.sha256) {
      errors.push({
        code: "BUNDLE_PCK_SHA256_MISMATCH",
        severity: "error",
        message: `分包 ${b.name} SHA-256 校验失败：期望 ${b.sha256}，实际 ${actualSha}`,
      });
    }

    const parsed = parseGodotPckBuffer(pckBuf);
    for (const entry of parsed.entries) {
      if (FORBIDDEN_SUB_BUNDLE_PATHS.has(entry.path)) {
        errors.push({
          code: "BUNDLE_UID_CACHE_POLLUTION",
          severity: "error",
          message: `子分包 ${b.name} 包含禁止写入的全局缓存文件 ${entry.path}（会覆盖主包 UID 映射）。`,
        });
      }
      if (variantPolicy.droppedSuffixes.length > 0) {
        const lower = entry.path.toLowerCase();
        if (variantPolicy.droppedSuffixes.some((s) => lower.endsWith(s))) {
          warnings.push({
            code: "BUNDLE_WRONG_PLATFORM_TEXTURE_VARIANT",
            severity: "warning",
            message: `分包 ${b.name}（目标 ${variantPolicy.platform}）包含冗余非目标平台纹理变体：${entry.path}`,
          });
        }
      }
    }
  }

  // 检查缺失依赖与循环依赖
  for (const b of bundles) {
    for (const dep of b.dependencies || []) {
      if (!byName.has(dep)) {
        errors.push({
          code: "BUNDLE_MISSING_DEPENDENCY",
          severity: "error",
          message: `分包 ${b.name} 声明了不存在的依赖包：${dep}`,
        });
      }
    }
  }

  const cycles = findGraphCycles(adj);
  for (const cycle of cycles) {
    errors.push({
      code: "BUNDLE_DEPENDENCY_CYCLE",
      severity: "error",
      message: `分包依赖图存在循环依赖：${cycle.join(" -> ")}`,
    });
  }

  return {
    ok: errors.length === 0,
    analyzed: true,
    catalogPath,
    version: catalog.version,
    targetPlatform: catalog.targetPlatform,
    bundleCount: bundles.length,
    totalPckBytes: bundles.reduce((acc, b) => acc + (b.bytes || 0), 0),
    signed: Boolean(catalog.signature),
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
  };
}

module.exports = {
  CATALOG_SIGNATURE_DOMAIN,
  FORBIDDEN_SUB_BUNDLE_PATHS,
  auditAssetBundleCatalog,
  compileProjectAssetBundles,
  findGraphCycles,
  scanProjectAssetGraph,
  signAssetBundleCatalog,
  solveBundleAssignments,
  verifyAssetBundleCatalogSignature,
};
