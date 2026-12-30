"use strict";

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const {
  getMiniGamePlatformSpec,
} = require("../../mini-game-host/shared-sdk/platform-registry.js");
const {
  loadProjectExportProfiles,
} = require("../minigame-project-config/export-profiles-store.cjs");

const GDPC_MAGIC = 0x43504447; // "GDPC" LE
const PACK_DIR_ENCRYPTED = 1 << 0;

function parseGodotPckBuffer(pckBuffer) {
  if (!Buffer.isBuffer(pckBuffer) || pckBuffer.length < 40) {
    throw new Error("无效的 Godot PCK 数据：文件长度不足。");
  }
  const magic = pckBuffer.readUInt32LE(0);
  if (magic !== GDPC_MAGIC) {
    throw new Error(`无效的 Godot PCK 魔数：0x${magic.toString(16)}`);
  }
  const packVersion = pckBuffer.readUInt32LE(4);
  const engineMajor = pckBuffer.readUInt32LE(8);
  const engineMinor = pckBuffer.readUInt32LE(12);
  const enginePatch = pckBuffer.readUInt32LE(16);

  let packFlags = 0;
  let fileBase = 0;
  let dirOffset = 0;
  if (packVersion >= 3) {
    packFlags = pckBuffer.readUInt32LE(20);
    fileBase = Number(pckBuffer.readBigUInt64LE(24));
    dirOffset = Number(pckBuffer.readBigUInt64LE(32));
  } else if (packVersion === 2) {
    packFlags = pckBuffer.readUInt32LE(20);
    fileBase = Number(pckBuffer.readBigUInt64LE(24));
    dirOffset = 32 + 16 * 4; // 64 bytes reserved
  } else {
    dirOffset = 20 + 16 * 4;
  }

  if ((packFlags & PACK_DIR_ENCRYPTED) !== 0) {
    return {
      packVersion,
      godotVersion: `${engineMajor}.${engineMinor}.${enginePatch}`,
      encryptedDirectory: true,
      totalPckBytes: pckBuffer.length,
      fileCount: 0,
      entries: [],
    };
  }

  if (dirOffset < 0 || dirOffset + 4 > pckBuffer.length) {
    throw new Error(`Godot PCK 目录偏移越界：${dirOffset}`);
  }
  const fileCount = pckBuffer.readUInt32LE(dirOffset);
  let cursor = dirOffset + 4;
  const entries = [];

  for (let i = 0; i < fileCount; i += 1) {
    if (cursor + 4 > pckBuffer.length) break;
    const pathLen = pckBuffer.readUInt32LE(cursor);
    cursor += 4;
    if (cursor + pathLen + 36 > pckBuffer.length) break;
    const rawPath = pckBuffer
      .subarray(cursor, cursor + pathLen)
      .toString("utf8")
      .replace(/\0+$/g, "")
      .replace(/^res:\/\//, "");
    cursor += pathLen;
    const offset = Number(pckBuffer.readBigUInt64LE(cursor));
    const size = Number(pckBuffer.readBigUInt64LE(cursor + 8));
    const md5Hex = pckBuffer.subarray(cursor + 16, cursor + 32).toString("hex");
    const entryFlags = pckBuffer.readUInt32LE(cursor + 32);
    cursor += 36;

    entries.push({
      path: rawPath,
      category: classifyPckEntryCategory(rawPath),
      offset: fileBase + offset,
      size,
      md5: md5Hex,
      flags: entryFlags,
    });
  }

  return {
    packVersion,
    godotVersion: `${engineMajor}.${engineMinor}.${enginePatch}`,
    encryptedDirectory: false,
    totalPckBytes: pckBuffer.length,
    fileCount: entries.length,
    entries,
  };
}

function classifyPckEntryCategory(relPath) {
  const lower = relPath.toLowerCase();
  if (
    lower.endsWith(".d.ts") ||
    lower.includes("libs/godottsx/") ||
    lower.includes("bundle/godottsx/generated/")
  ) {
    return "redundant_editor_types";
  }
  if (lower.endsWith(".ctex") || /\.(?:png|jpg|jpeg|webp|ktx|svg|tga|bmp)$/.test(lower)) {
    return "textures";
  }
  if (/\.(?:ogg|oggvorbisstr|mp3|mp3str|wav|sample)$/.test(lower)) {
    return "audio";
  }
  if (/\.(?:scn|tscn|mesh|res|tres|glb|gltf|fbx)$/.test(lower)) {
    return "scenes_and_meshes";
  }
  if (/\.(?:ttf|otf|woff|woff2|fontdata)$/.test(lower)) {
    return "fonts";
  }
  if (/\.(?:js|jse|mjs|cjs|ts|gd|gdc)$/.test(lower)) {
    return "scripts";
  }
  return "other";
}

function readImageDimensionsFast(absFilePath) {
  let fd;
  try {
    fd = fs.openSync(absFilePath, "r");
    const head = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, head, 0, 64, 0);
    if (bytesRead < 24) return null;

    // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR at 16..24
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
      return {
        format: "png",
        width: head.readUInt32BE(16),
        height: head.readUInt32BE(20),
      };
    }

    // WebP: "RIFF" .... "WEBP"
    if (head.subarray(0, 4).toString("ascii") === "RIFF" && head.subarray(8, 12).toString("ascii") === "WEBP") {
      const chunkType = head.subarray(12, 16).toString("ascii");
      if (chunkType === "VP8X" && bytesRead >= 30) {
        const w = 1 + (head[24] | (head[25] << 8) | (head[26] << 16));
        const h = 1 + (head[27] | (head[28] << 8) | (head[29] << 16));
        return { format: "webp", width: w, height: h };
      }
      if (chunkType === "VP8 " && bytesRead >= 30) {
        return {
          format: "webp",
          width: head.readUInt16LE(26) & 0x3fff,
          height: head.readUInt16LE(28) & 0x3fff,
        };
      }
      if (chunkType === "VP8L" && bytesRead >= 25) {
        const b0 = head[21];
        const b1 = head[22];
        const b2 = head[23];
        const b3 = head[24];
        return {
          format: "webp",
          width: 1 + (((b1 & 0x3f) << 8) | b0),
          height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
        };
      }
    }

    // JPEG: FF D8 ... scan SOF0/SOF2 markers
    if (head[0] === 0xff && head[1] === 0xd8) {
      const stat = fs.fstatSync(fd);
      const scanLen = Math.min(stat.size, 65536);
      const jpgBuf = Buffer.alloc(scanLen);
      fs.readSync(fd, jpgBuf, 0, scanLen, 0);
      let pos = 2;
      while (pos + 9 < scanLen) {
        if (jpgBuf[pos] !== 0xff) {
          pos += 1;
          continue;
        }
        const marker = jpgBuf[pos + 1];
        if (marker === 0xff) {
          pos += 1;
          continue;
        }
        if (marker === 0xd8 || marker === 0xd9) {
          pos += 2;
          continue;
        }
        const segLen = jpgBuf.readUInt16BE(pos + 2);
        if (marker >= 0xc0 && marker <= 0xc3 && marker !== 0xc4) {
          return {
            format: "jpeg",
            height: jpgBuf.readUInt16BE(pos + 5),
            width: jpgBuf.readUInt16BE(pos + 7),
          };
        }
        if (segLen < 2) break;
        pos += 2 + segLen;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function scanMobileTextureCompliance(projectDir) {
  const projectGodotPath = path.join(projectDir, "project.godot");
  const issues = [];
  const warnings = [];
  let etc2AstcSetting = "default_true";

  if (fs.existsSync(projectGodotPath)) {
    const text = fs.readFileSync(projectGodotPath, "utf8");
    const m = text.match(/^\s*textures\/vram_compression\/import_etc2_astc\s*=\s*(true|false)\s*$/m);
    if (m) {
      etc2AstcSetting = m[1] === "true" ? "explicit_true" : "explicit_false";
    }
  }

  const skipDirs = new Set([".git", ".godot", "build", "dist", "node_modules", "addons"]);
  let totalTextures = 0;
  let vramCompressedCount = 0;
  let oversizedUncompressedCount = 0;

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name) && !entry.name.startsWith(".")) {
          walk(path.join(dir, entry.name));
        }
      } else if (/\.(?:png|jpg|jpeg|webp|tga|bmp)\.import$/i.test(entry.name)) {
        const importAbs = path.join(dir, entry.name);
        const srcAbs = importAbs.slice(0, -".import".length);
        const relTex = path.relative(projectDir, srcAbs).replace(/\\/g, "/");
        const importText = fs.readFileSync(importAbs, "utf8");
        if (!/type="CompressedTexture2D"|importer="texture"/i.test(importText)) {
          continue;
        }
        totalTextures += 1;
        const modeMatch = importText.match(/^\s*compress\/mode\s*=\s*(\d+)\s*$/m);
        const compressMode = modeMatch ? Number(modeMatch[1]) : 0;

        if (compressMode === 2) {
          vramCompressedCount += 1;
          // Check imported .ctex variants if .godot/imported exists
          const s3tcOnly =
            importText.includes(".s3tc.ctex") &&
            !importText.includes(".etc2.ctex") &&
            !importText.includes(".astc.ctex");
          const bptcOnly =
            importText.includes(".bptc.ctex") &&
            !importText.includes(".etc2.ctex") &&
            !importText.includes(".astc.ctex");

          if (etc2AstcSetting === "explicit_false" || s3tcOnly || bptcOnly) {
            issues.push({
              code: "MOBILE_VRAM_TEXTURE_BLACK_BLOCK_RISK",
              severity: "error",
              file: relTex,
              message: `纹理开启了 VRAM 显存压缩 (compress/mode=2)，但缺少移动端/WebGL2 必需的 ETC2/ASTC 变体（当前仅桌面 S3TC/BPTC 或 import_etc2_astc=false），在小游戏/鸿蒙/Android 真机上会导致贴图黑块或加载失败。`,
              fix: `在项目设置开启 rendering/textures/vram_compression/import_etc2_astc = true 并重新导入纹理。`,
            });
          }
        } else if (fs.existsSync(srcAbs)) {
          const dims = readImageDimensionsFast(srcAbs);
          if (dims && (dims.width > 2048 || dims.height > 2048)) {
            oversizedUncompressedCount += 1;
            const estVramMb = +((dims.width * dims.height * 4) / (1024 * 1024)).toFixed(2);
            warnings.push({
              code: "OVERSIZED_UNCOMPRESSED_TEXTURE_VRAM",
              severity: "warning",
              file: relTex,
              dimensions: `${dims.width}x${dims.height}`,
              estimatedRgba8VramMb: estVramMb,
              message: `超大未压缩贴图 (${dims.width}x${dims.height}，单张解码约占 ${estVramMb} MB RGBA8 显存)，在微信/抖音 iOS 高性能模式容易触发 WebGL 显存峰值强退。`,
              fix: `建议将贴图尺寸控制在 2048x2048 以内，或改为 VRAM Compressed (ETC2/ASTC)。`,
            });
          }
        }
      }
    }
  }

  walk(projectDir);

  if (etc2AstcSetting === "explicit_false" && vramCompressedCount === 0) {
    warnings.push({
      code: "PROJECT_ETC2_ASTC_DISABLED",
      severity: "warning",
      file: "project.godot",
      message: "project.godot 显式关闭了 import_etc2_astc=false；后续若新增 VRAM 压缩贴图将在手机/小游戏端产生黑块。",
      fix: "建议在 project.godot 的 [rendering] 段设置 textures/vram_compression/import_etc2_astc=true。",
    });
  }

  return {
    etc2AstcSetting,
    totalTextures,
    vramCompressedCount,
    oversizedUncompressedCount,
    issues,
    warnings,
  };
}

function collectFilesRecursive(rootDir) {
  const results = [];
  if (!fs.existsSync(rootDir)) return results;
  function walk(curr) {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const abs = path.join(curr, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else {
        results.push({
          relPath: path.relative(rootDir, abs).replace(/\\/g, "/"),
          bytes: fs.statSync(abs).size,
        });
      }
    }
  }
  walk(rootDir);
  return results;
}

function isIgnoredByPackOptions(relPath, ignoreRules) {
  if (!Array.isArray(ignoreRules)) return false;
  for (const rule of ignoreRules) {
    if (!rule || !rule.value) continue;
    const val = String(rule.value).replace(/\\/g, "/").replace(/\/+$/, "");
    if (rule.type === "file" && relPath === val) return true;
    if (rule.type === "folder" && (relPath === val || relPath.startsWith(`${val}/`))) return true;
  }
  return false;
}

function inspectExportedPackageQuotas(exportDir, spec) {
  if (!exportDir || !fs.existsSync(exportDir)) {
    return {
      inspected: false,
      exportDir: exportDir || null,
      reason: "export_dir_not_built_yet",
    };
  }

  let ignoreRules = [];
  let subpackageRoots = [];
  const manifestPath = path.join(exportDir, "manifest.json");
  const gameJsonPath = path.join(exportDir, "game.json");
  const projCfgPath = path.join(exportDir, "project.config.json");
  const miniProjPath = path.join(exportDir, "mini.project.json");

  try {
    if (fs.existsSync(manifestPath)) {
      const mj = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (mj.packOptions && Array.isArray(mj.packOptions.ignore)) ignoreRules = mj.packOptions.ignore;
      if (Array.isArray(mj.subpackages)) {
        subpackageRoots = mj.subpackages.map((s) => ({
          name: s.name,
          prefix: String(s.root || s.resource || s.name).replace(/\\/g, "/").replace(/\/+$/, "") + "/",
        }));
      }
    } else {
      if (fs.existsSync(gameJsonPath)) {
        const gj = JSON.parse(fs.readFileSync(gameJsonPath, "utf8"));
        if (Array.isArray(gj.subpackages)) {
          subpackageRoots = gj.subpackages.map((s) => ({
            name: s.name,
            prefix: String(s.root || s.name).replace(/\\/g, "/").replace(/\/+$/, "") + "/",
          }));
        }
      }
      const cfgCandidate = fs.existsSync(projCfgPath) ? projCfgPath : fs.existsSync(miniProjPath) ? miniProjPath : "";
      if (cfgCandidate) {
        const cj = JSON.parse(fs.readFileSync(cfgCandidate, "utf8"));
        if (cj.packOptions && Array.isArray(cj.packOptions.ignore)) ignoreRules = cj.packOptions.ignore;
      }
    }
  } catch {
    // Fallback to raw scan
  }

  const allFiles = collectFilesRecursive(exportDir).filter(
    (f) =>
      !f.relPath.startsWith("sign/") &&
      !f.relPath.startsWith("dist/") &&
      !isIgnoredByPackOptions(f.relPath, ignoreRules),
  );

  let mainPackageBytes = 0;
  let totalUploadBytes = 0;
  const subpackages = {};
  for (const sp of subpackageRoots) {
    subpackages[sp.name] = 0;
  }

  for (const file of allFiles) {
    totalUploadBytes += file.bytes;
    const matchedSp = subpackageRoots.find((sp) => file.relPath.startsWith(sp.prefix));
    if (matchedSp) {
      subpackages[matchedSp.name] = (subpackages[matchedSp.name] || 0) + file.bytes;
    } else {
      mainPackageBytes += file.bytes;
    }
  }

  const maxMainBytes = (spec && spec.maxMainPackageBytes) || 4 * 1024 * 1024;
  const maxTotalBytes = (spec && spec.maxTotalPackageBytes) || 20 * 1024 * 1024;

  // QuickGame .rpk inspection
  let rpkAudit = null;
  if (spec && spec.family === "quickgame-rpk") {
    const distDir = path.join(exportDir, "dist");
    if (fs.existsSync(distDir)) {
      const rpks = fs.readdirSync(distDir).filter((f) => f.endsWith(".rpk"));
      if (rpks.length > 0) {
        const releaseRpk = rpks.find((f) => f.endsWith(".release.rpk"));
        const chosen = releaseRpk || rpks[0];
        const rpkBytes = fs.statSync(path.join(distDir, chosen)).size;
        rpkAudit = {
          fileName: chosen,
          rpkBytes,
          signingMode: releaseRpk ? "release" : "debug",
          storeReady: Boolean(releaseRpk),
        };
      }
    }
  }

  return {
    inspected: true,
    exportDir,
    mainPackageBytes,
    maxMainPackageBytes: maxMainBytes,
    mainQuotaRatio: +(mainPackageBytes / maxMainBytes).toFixed(4),
    mainOverLimit: mainPackageBytes > maxMainBytes,
    totalUploadBytes,
    maxTotalPackageBytes: maxTotalBytes,
    totalQuotaRatio: +(totalUploadBytes / maxTotalBytes).toFixed(4),
    totalOverLimit: totalUploadBytes > maxTotalBytes,
    subpackages,
    topUploadFiles: [...allFiles].sort((a, b) => b.bytes - a.bytes).slice(0, 8),
    rpkAudit,
  };
}

function locateAndAnalyzePck(projectDir, exportDir) {
  const candidates = [];
  if (exportDir) {
    candidates.push(
      { path: path.join(exportDir, "godot", "index.pck"), compressed: false },
      { path: path.join(exportDir, "godot", "index.bin"), compressed: false },
      { path: path.join(exportDir, "godot-pack", "index.pck.deflate.bin.txt"), compressed: true },
    );
  }
  candidates.push({ path: path.join(projectDir, "build", "web", "index.pck"), compressed: false });

  for (const cand of candidates) {
    if (!fs.existsSync(cand.path)) continue;
    try {
      const raw = fs.readFileSync(cand.path);
      const pckBuf = cand.compressed ? zlib.inflateRawSync(raw) : raw;
      const parsed = parseGodotPckBuffer(pckBuf);
      const byCategory = {};
      for (const e of parsed.entries) {
        if (!byCategory[e.category]) {
          byCategory[e.category] = { count: 0, bytes: 0 };
        }
        byCategory[e.category].count += 1;
        byCategory[e.category].bytes += e.size;
      }
      const topEntries = [...parsed.entries].sort((a, b) => b.size - a.size).slice(0, 10);
      return {
        analyzed: true,
        sourcePath: cand.path,
        compressedOnDiskBytes: cand.compressed ? raw.length : null,
        ...parsed,
        byCategory,
        topEntries,
      };
    } catch (err) {
      return {
        analyzed: false,
        sourcePath: cand.path,
        error: err.message,
      };
    }
  }
  return { analyzed: false, sourcePath: null };
}

function auditMiniGamePackageAndAssets({
  projectDir,
  platform = "wechat",
  outputDir = "",
  bundleCatalogPath = "",
}) {
  const resolvedProjectDir = path.resolve(projectDir);
  const cleanPlatform = String(platform || "wechat").trim().toLowerCase();
  const spec = getMiniGamePlatformSpec(cleanPlatform) || getMiniGamePlatformSpec("wechat");
  const { profiles } = loadProjectExportProfiles(resolvedProjectDir);
  const savedMg = profiles.minigames && profiles.minigames[spec.id];
  const resolvedExportDir = outputDir
    ? path.resolve(resolvedProjectDir, outputDir)
    : path.resolve(resolvedProjectDir, (savedMg && savedMg.outDir) || spec.defaultOutputDir);

  const textureAudit = scanMobileTextureCompliance(resolvedProjectDir);
  const quotaAudit = inspectExportedPackageQuotas(resolvedExportDir, spec);
  const pckAudit = locateAndAnalyzePck(resolvedProjectDir, resolvedExportDir);

  const errors = [...textureAudit.issues];
  const warnings = [...textureAudit.warnings];

  // 可选：如工程已编译跨平台资源分包目录，一并纳入包体合规体检（校验依赖环、重复资源、uid_cache 泄漏、签名和大小）
  let bundleAudit = null;
  const resolvedCatalogPath = bundleCatalogPath
    ? path.resolve(resolvedProjectDir, bundleCatalogPath)
    : path.join(resolvedProjectDir, "build", "asset-bundles", "asset-bundles.catalog.json");
  if (fs.existsSync(resolvedCatalogPath) && fs.statSync(resolvedCatalogPath).isFile()) {
    try {
      const { auditAssetBundleCatalog } = require("../godottsx-asset-bundle/compile-asset-bundles.cjs");
      bundleAudit = auditAssetBundleCatalog({
        projectDir: resolvedProjectDir,
        catalogPath: resolvedCatalogPath,
      });
      for (const bErr of bundleAudit.errors || []) {
        errors.push({
          code: bErr.code || "ASSET_BUNDLE_AUDIT_ERROR",
          severity: "error",
          message: `[资源分包] ${bErr.message}`,
        });
      }
      for (const bWarn of bundleAudit.warnings || []) {
        warnings.push({
          code: bWarn.code || "ASSET_BUNDLE_AUDIT_WARNING",
          severity: "warning",
          message: `[资源分包] ${bWarn.message}`,
        });
      }
    } catch (bundleErr) {
      warnings.push({
        code: "ASSET_BUNDLE_AUDIT_SKIPPED",
        severity: "warning",
        message: `无法校验资源分包目录 (${resolvedCatalogPath})：${bundleErr && bundleErr.message ? bundleErr.message : bundleErr}`,
      });
    }
  }

  if (quotaAudit.inspected) {
    if (quotaAudit.mainOverLimit) {
      errors.push({
        code: "MAIN_PACKAGE_QUOTA_EXCEEDED",
        severity: "error",
        message: `${spec.displayName} 主包体积 ${(quotaAudit.mainPackageBytes / 1024 / 1024).toFixed(2)} MB 超出平台硬上限 ${(quotaAudit.maxMainPackageBytes / 1024 / 1024).toFixed(1)} MB！提审上传将被平台直接拦截。`,
      });
    }
    if (quotaAudit.totalOverLimit) {
      warnings.push({
        code: "TOTAL_SUBPACKAGE_QUOTA_EXCEEDED",
        severity: "warning",
        message: `${spec.displayName} 全部分包总上传体积 ${(quotaAudit.totalUploadBytes / 1024 / 1024).toFixed(2)} MB 超出平台常规总上限 ${(quotaAudit.maxTotalPackageBytes / 1024 / 1024).toFixed(1)} MB，建议切换「主资源包 (PCK) 模式 -> 远程 CDN 模式」剥离首包 PCK。`,
      });
    }
    if (quotaAudit.rpkAudit && !quotaAudit.rpkAudit.storeReady) {
      warnings.push({
        code: "QUICKGAME_DEBUG_CERT_NOT_FOR_STORE",
        severity: "warning",
        message: `当前快游戏产物 (${quotaAudit.rpkAudit.fileName}) 使用的是调试自签名证书 (debug)，仅限本地真机调试器加载；上架应用市场前请切换为「正式版证书签名 (release)」。`,
      });
    }
  }

  if (
    pckAudit.analyzed &&
    pckAudit.byCategory &&
    pckAudit.byCategory.redundant_editor_types &&
    pckAudit.byCategory.redundant_editor_types.bytes > 0
  ) {
    const wastedMb = (pckAudit.byCategory.redundant_editor_types.bytes / 1024 / 1024).toFixed(2);
    warnings.push({
      code: "PCK_CONTAINS_REDUNDANT_DTS_FILES",
      severity: "warning",
      message: `检测到 .pck 内打入了 ${pckAudit.byCategory.redundant_editor_types.count} 个开发期 .d.ts 类型声明文件（白白占用 ${wastedMb} MB 包体）。建议在 Godot Web 导出预设 exclude_filter 中加入 "*.d.ts, libs/godottsx/types/**"。`,
    });
  }

  const report = {
    ok: errors.length === 0,
    command: "audit-minigame",
    platform: spec.id,
    displayName: spec.displayName,
    projectDir: resolvedProjectDir,
    exportDir: resolvedExportDir,
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
    quotaAudit,
    textureAudit: {
      etc2AstcSetting: textureAudit.etc2AstcSetting,
      totalTextures: textureAudit.totalTextures,
      vramCompressedCount: textureAudit.vramCompressedCount,
      oversizedUncompressedCount: textureAudit.oversizedUncompressedCount,
    },
    pckAudit: pckAudit.analyzed
      ? {
          analyzed: true,
          sourcePath: pckAudit.sourcePath,
          godotVersion: pckAudit.godotVersion,
          packVersion: pckAudit.packVersion,
          totalPckBytes: pckAudit.totalPckBytes,
          compressedOnDiskBytes: pckAudit.compressedOnDiskBytes,
          fileCount: pckAudit.fileCount,
          byCategory: pckAudit.byCategory,
          topEntries: pckAudit.topEntries.map((e) => ({
            path: e.path,
            category: e.category,
            bytes: e.size,
          })),
        }
      : pckAudit,
    ...(bundleAudit ? { bundleAudit } : {}),
  };

  report.formattedSummary = formatAuditSummaryText(report);
  return report;
}

function formatBytesHuman(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function formatAuditSummaryText(report) {
  const lines = [];
  lines.push(`=== GodotTSX 小游戏包体配额与移动端资源合规体检 (${report.displayName}) ===`);
  lines.push(
    `体检结论: ${report.ok ? "通过 (0 阻断错误)" : `发现 ${report.errorCount} 项阻断风险`} | 预警: ${report.warningCount} 项`,
  );

  if (report.quotaAudit && report.quotaAudit.inspected) {
    const q = report.quotaAudit;
    lines.push(
      `[包体配额] 上传主包: ${formatBytesHuman(q.mainPackageBytes)} / ${formatBytesHuman(q.maxMainPackageBytes)} (${(q.mainQuotaRatio * 100).toFixed(1)}%) | 总上传包体: ${formatBytesHuman(q.totalUploadBytes)} / ${formatBytesHuman(q.maxTotalPackageBytes)} (${(q.totalQuotaRatio * 100).toFixed(1)}%)`,
    );
    const spParts = Object.entries(q.subpackages || {}).map(([k, v]) => `${k}: ${formatBytesHuman(v)}`);
    if (spParts.length > 0) {
      lines.push(`  分包明细: ${spParts.join(" | ")}`);
    }
    if (q.rpkAudit) {
      lines.push(
        `  快游戏 RPK: ${q.rpkAudit.fileName} (${formatBytesHuman(q.rpkAudit.rpkBytes)}) | 签名级别: ${q.rpkAudit.signingMode.toUpperCase()}`,
      );
    }
  } else {
    lines.push(`[包体配额] 目标导出目录尚未生成 (${report.exportDir})，导出后可查看精确主包/分包配额占比。`);
  }

  const t = report.textureAudit;
  lines.push(
    `[移动端贴图防黑块] 扫描贴图: ${t.totalTextures} 张 | VRAM 压缩贴图: ${t.vramCompressedCount} 张 | ETC2/ASTC 配置: ${t.etc2AstcSetting} | >2048 未压缩大图: ${t.oversizedUncompressedCount} 张`,
  );

  if (report.pckAudit && report.pckAudit.analyzed) {
    const p = report.pckAudit;
    lines.push(
      `[PCK 资源包归因] Godot ${p.godotVersion} (PCK v${p.packVersion}) | 原始大小: ${formatBytesHuman(p.totalPckBytes)} | 文件数: ${p.fileCount}`,
    );
    for (const item of (p.topEntries || []).slice(0, 5)) {
      lines.push(`  - ${formatBytesHuman(item.bytes).padStart(9, " ")}  [${item.category}] ${item.path}`);
    }
  }

  if (report.bundleAudit) {
    const b = report.bundleAudit;
    lines.push(
      `[资源分包体检] 版本: ${b.version || "unknown"} | 目标平台: ${b.targetPlatform || "all"} | 分包数: ${b.bundleCount || 0} | 总大小: ${formatBytesHuman(b.totalPckBytes || 0)} | 错误: ${b.errorCount || 0}`,
    );
  }

  for (const err of report.errors) {
    lines.push(`[ERROR] ${err.message}`);
  }
  for (const warn of report.warnings) {
    lines.push(`[WARN]  ${warn.message}`);
  }
  return lines.join("\n");
}

module.exports = {
  parseGodotPckBuffer,
  readImageDimensionsFast,
  scanMobileTextureCompliance,
  inspectExportedPackageQuotas,
  auditMiniGamePackageAndAssets,
  formatAuditSummaryText,
};
