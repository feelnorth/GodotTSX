"use strict";

// Godot 4 (4.6+) 二进制 PCK v3 读写器（零外部依赖、确定性输出）。
// 严格对齐 Godot 源码 core/io/pck_packer.cpp 与 core/io/file_access_pack.cpp：
// - Header magic: 0x43504447 ("GDPC" LE)
// - Format version: 3 (PACK_FORMAT_VERSION_V3)
// - Engine version: 4.6.2 (可配置)
// - Flags: PACK_REL_FILEBASE (1 << 1)
// - File base / directory offset / per-file payload 均按 alignment（默认 32 字节）对齐
// - 每条目写入 4 字节对齐的 UTF-8 相对路径（无 res:// 前缀）、相对 file_base 的 64 位偏移、长度、MD5 及 flags。

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const GDPC_MAGIC = 0x43504447; // "GDPC" LE
const PACK_FORMAT_VERSION_V2 = 2;
const PACK_FORMAT_VERSION_V3 = 3;
const PACK_DIR_ENCRYPTED = 1 << 0;
const PACK_REL_FILEBASE = 1 << 1;
const PACK_SPARSE_BUNDLE = 1 << 2;

const PACK_FILE_ENCRYPTED = 1 << 0;
const PACK_FILE_REMOVAL = 1 << 1;
const PACK_FILE_DELTA = 1 << 2;

const DEFAULT_ALIGNMENT = 32;

function getPad(alignment, size) {
  const rest = size % alignment;
  return rest > 0 ? alignment - rest : 0;
}

function normalizePckEntryPath(rawPath) {
  let clean = String(rawPath || "")
    .trim()
    .replace(/\\/g, "/");
  if (clean.startsWith("res://")) {
    clean = clean.slice("res://".length);
  }
  while (clean.startsWith("/")) {
    clean = clean.slice(1);
  }
  const parts = [];
  for (const seg of clean.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      throw new Error(`PCK 条目路径不得包含目录穿越 (..)：${rawPath}`);
    }
    parts.push(seg);
  }
  if (parts.length === 0) {
    throw new Error(`无效的空 PCK 条目路径：${rawPath}`);
  }
  return parts.join("/");
}

/**
 * 构建 Godot 4 兼容的 PCK v3 二进制缓冲。
 *
 * @param {Array<{ path: string, data?: Buffer|Uint8Array|string, sourcePath?: string, removal?: boolean }>} rawEntries
 * @param {{ alignment?: number, engineVersion?: [number, number, number] }} [options]
 * @returns {{ buffer: Buffer, sha256: string, fileBase: number, dirOffset: number, entries: Array<{ path: string, offset: number, size: number, md5: string, flags: number }> }}
 */
function buildGodotPckV3Buffer(rawEntries, options = {}) {
  if (!Array.isArray(rawEntries)) {
    throw new Error("buildGodotPckV3Buffer 需要数组形式的条目列表。");
  }
  const alignment = Number(options.alignment || DEFAULT_ALIGNMENT);
  if (!Number.isInteger(alignment) || alignment <= 0) {
    throw new Error(`无效的 PCK 对齐字节数：${options.alignment}`);
  }
  const [verMajor, verMinor, verPatch] = Array.isArray(options.engineVersion) && options.engineVersion.length === 3
    ? options.engineVersion.map((n) => Number(n) >>> 0)
    : [4, 6, 2];

  // 去重并按路径字典序排序，确保构建 100% 确定性
  const deduped = new Map();
  for (const item of rawEntries) {
    const relPath = normalizePckEntryPath(item.path);
    if (deduped.has(relPath)) {
      throw new Error(`PCK 内存在重复路径：${relPath}`);
    }
    const isRemoval = Boolean(item.removal);
    let dataBuf;
    if (isRemoval) {
      dataBuf = Buffer.alloc(0);
    } else if (Buffer.isBuffer(item.data)) {
      dataBuf = item.data;
    } else if (item.data instanceof Uint8Array) {
      dataBuf = Buffer.from(item.data.buffer, item.data.byteOffset, item.data.byteLength);
    } else if (typeof item.data === "string") {
      dataBuf = Buffer.from(item.data, "utf8");
    } else if (typeof item.sourcePath === "string" && item.sourcePath) {
      dataBuf = fs.readFileSync(item.sourcePath);
    } else {
      throw new Error(`PCK 条目缺少数据载荷或 sourcePath：${relPath}`);
    }
    deduped.set(relPath, {
      path: relPath,
      data: dataBuf,
      removal: isRemoval,
    });
  }

  const sortedEntries = [...deduped.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  // Header: 4(magic) + 4(ver) + 12(engine) + 4(flags) + 8(file_base) + 8(dir_offset) + 64(reserved) = 104 B
  const headerRawSize = 104;
  const headerPad = getPad(alignment, headerRawSize);
  const fileBase = headerRawSize + headerPad;

  // 计算各文件数据段偏移与目录段偏移
  const payloadParts = [];
  const metaList = [];
  let cursor = fileBase;

  for (const entry of sortedEntries) {
    const absOffset = cursor;
    const relOffset = absOffset - fileBase;
    const size = entry.removal ? 0 : entry.data.length;
    const md5Buf = entry.removal
      ? Buffer.alloc(16)
      : crypto.createHash("md5").update(entry.data).digest();
    const flags = entry.removal ? PACK_FILE_REMOVAL : 0;

    if (!entry.removal && size > 0) {
      payloadParts.push(entry.data);
      cursor += size;
      const pad = getPad(alignment, cursor);
      if (pad > 0) {
        payloadParts.push(Buffer.alloc(pad));
        cursor += pad;
      }
    }

    metaList.push({
      path: entry.path,
      absOffset,
      relOffset,
      size,
      md5Buf,
      md5Hex: md5Buf.toString("hex"),
      flags,
    });
  }

  const dirPad = getPad(alignment, cursor);
  if (dirPad > 0) {
    payloadParts.push(Buffer.alloc(dirPad));
    cursor += dirPad;
  }
  const dirOffset = cursor;

  // 构建 Header
  const header = Buffer.alloc(fileBase);
  header.writeUInt32LE(GDPC_MAGIC, 0);
  header.writeUInt32LE(PACK_FORMAT_VERSION_V3, 4);
  header.writeUInt32LE(verMajor, 8);
  header.writeUInt32LE(verMinor, 12);
  header.writeUInt32LE(verPatch, 16);
  header.writeUInt32LE(PACK_REL_FILEBASE, 20);
  header.writeBigUInt64LE(BigInt(fileBase), 24);
  header.writeBigUInt64LE(BigInt(dirOffset), 32);
  // 40..103 为 16 个 reserved uint32 (已置 0)，104..fileBase-1 为对齐 padding (已置 0)

  // 构建目录段
  const dirParts = [];
  const countBuf = Buffer.alloc(4);
  countBuf.writeUInt32LE(metaList.length >>> 0, 0);
  dirParts.push(countBuf);

  for (const m of metaList) {
    const pathBuf = Buffer.from(m.path, "utf8");
    const pathPad = getPad(4, pathBuf.length);
    const paddedPathLen = pathBuf.length + pathPad;

    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32LE(paddedPathLen >>> 0, 0);
    dirParts.push(lenBuf, pathBuf);
    if (pathPad > 0) {
      dirParts.push(Buffer.alloc(pathPad));
    }

    const tail = Buffer.alloc(36);
    tail.writeBigUInt64LE(BigInt(m.relOffset), 0);
    tail.writeBigUInt64LE(BigInt(m.size), 8);
    m.md5Buf.copy(tail, 16, 0, 16);
    tail.writeUInt32LE(m.flags >>> 0, 32);
    dirParts.push(tail);
  }

  const buffer = Buffer.concat([header, ...payloadParts, ...dirParts]);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  return {
    buffer,
    sha256,
    fileBase,
    dirOffset,
    entries: metaList.map((m) => ({
      path: m.path,
      offset: m.absOffset,
      size: m.size,
      md5: m.md5Hex,
      flags: m.flags,
    })),
  };
}

function writeGodotPckV3File(outPath, rawEntries, options = {}) {
  const built = buildGodotPckV3Buffer(rawEntries, options);
  const absOut = path.resolve(outPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, built.buffer);
  return {
    path: absOut,
    bytes: built.buffer.length,
    sha256: built.sha256,
    fileCount: built.entries.length,
    fileBase: built.fileBase,
    dirOffset: built.dirOffset,
    entries: built.entries,
  };
}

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
  if (packVersion >= PACK_FORMAT_VERSION_V3) {
    packFlags = pckBuffer.readUInt32LE(20);
    fileBase = Number(pckBuffer.readBigUInt64LE(24));
    dirOffset = Number(pckBuffer.readBigUInt64LE(32));
  } else if (packVersion === PACK_FORMAT_VERSION_V2) {
    packFlags = pckBuffer.readUInt32LE(20);
    fileBase = Number(pckBuffer.readBigUInt64LE(24));
    dirOffset = 32 + 16 * 4;
  } else {
    dirOffset = 20 + 16 * 4;
  }

  if ((packFlags & PACK_DIR_ENCRYPTED) !== 0) {
    return {
      packVersion,
      godotVersion: `${engineMajor}.${engineMinor}.${enginePatch}`,
      packFlags,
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
    if (cursor + 4 > pckBuffer.length) {
      throw new Error(`Godot PCK 目录条目 #${i} 路径长度截断。`);
    }
    const pathLen = pckBuffer.readUInt32LE(cursor);
    cursor += 4;
    const entryMetaBytes = packVersion >= PACK_FORMAT_VERSION_V2 ? 36 : 32;
    if (cursor + pathLen + entryMetaBytes > pckBuffer.length) {
      throw new Error(`Godot PCK 目录条目 #${i} 元数据截断。`);
    }
    const rawPath = pckBuffer
      .subarray(cursor, cursor + pathLen)
      .toString("utf8")
      .replace(/\0+$/g, "")
      .replace(/^res:\/\//, "");
    cursor += pathLen;
    const relOffset = Number(pckBuffer.readBigUInt64LE(cursor));
    const size = Number(pckBuffer.readBigUInt64LE(cursor + 8));
    const md5Hex = pckBuffer.subarray(cursor + 16, cursor + 32).toString("hex");
    const flags = packVersion >= PACK_FORMAT_VERSION_V2 ? pckBuffer.readUInt32LE(cursor + 32) : 0;
    cursor += entryMetaBytes;

    entries.push({
      path: rawPath,
      offset: fileBase + relOffset,
      size,
      md5: md5Hex,
      flags,
    });
  }

  return {
    packVersion,
    godotVersion: `${engineMajor}.${engineMinor}.${enginePatch}`,
    packFlags,
    encryptedDirectory: false,
    totalPckBytes: pckBuffer.length,
    fileCount: entries.length,
    entries,
  };
}

function extractGodotPckEntry(pckBuffer, targetPath) {
  const clean = normalizePckEntryPath(targetPath);
  const parsed = parseGodotPckBuffer(pckBuffer);
  const hit = parsed.entries.find((e) => e.path === clean);
  if (!hit || (hit.flags & PACK_FILE_REMOVAL) !== 0) {
    return null;
  }
  if (hit.offset < 0 || hit.offset + hit.size > pckBuffer.length) {
    throw new Error(`Godot PCK 条目载荷越界：${clean}`);
  }
  return Buffer.from(pckBuffer.subarray(hit.offset, hit.offset + hit.size));
}

module.exports = {
  DEFAULT_ALIGNMENT,
  GDPC_MAGIC,
  PACK_DIR_ENCRYPTED,
  PACK_FILE_DELTA,
  PACK_FILE_ENCRYPTED,
  PACK_FILE_REMOVAL,
  PACK_FORMAT_VERSION_V2,
  PACK_FORMAT_VERSION_V3,
  PACK_REL_FILEBASE,
  PACK_SPARSE_BUNDLE,
  buildGodotPckV3Buffer,
  extractGodotPckEntry,
  normalizePckEntryPath,
  parseGodotPckBuffer,
  writeGodotPckV3File,
};
