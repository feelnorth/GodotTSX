#!/usr/bin/env node
"use strict";

// 可复用发行二进制绝对源码路径检查器：
// - 支持直接二进制（.dll / .exe / .so / .dylib / .wasm / .a / .lib / .node）
// - 递归透视嵌套压缩层：.tar.gz、.zip（纯 Node 严格解析）、.br（Brotli）、.gz（Gzip）
// - 识别 Windows 盘符（含正/反斜杠及 UTF-16LE）、Windows UNC 以及常见 Unix/macOS/Linux CI 构建根绝对 C/C++/ObjC 源码路径
// - 允许正常相对路径（如 ./src/...、native/...、godot-cpp/...）与 Emscripten 规范虚拟前缀（/emsdk/...）
// - 全部报告与异常输出均自动脱敏，仅暴露归档内相对成员名、命中数量、唯一源码基名与路径类别，绝不回显宿主机绝对路径。

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const BINARY_EXT_RE = /\.(?:dll|exe|so|dylib|wasm|a|lib|node)$/i;
const SOURCE_EXT_GROUP = "(?:c|cc|cpp|cxx|h|hh|hpp|hxx|inl|inc|m|mm)";

const WINDOWS_DRIVE_ASCII_RE = new RegExp(
  `([A-Za-z]:(?:\\\\|/(?![/\\\\]))[^\\x00\\r\\n"'<>|*?\\x01-\\x1f]{1,400}\\.${SOURCE_EXT_GROUP})(?=[\\x00\\r\\n"'\\])},;:]|$)`,
  "gi",
);

const WINDOWS_UNC_ASCII_RE = new RegExp(
  `(\\\\\\\\[A-Za-z0-9_.-]+\\\\[^\\x00\\r\\n"'<>|*?\\x01-\\x1f]{1,400}\\.${SOURCE_EXT_GROUP})(?=[\\x00\\r\\n"'\\])},;:]|$)`,
  "gi",
);

const UNIX_BUILD_ROOT_ASCII_RE = new RegExp(
  `(/(?:Users|home|workspace|work|builds?|src|mnt|opt|var|tmp|root|runner|github|private/tmp|private/var|Volumes|cygdrive)/[^\\x00\\r\\n"'<>|*?\\x01-\\x1f]{1,400}\\.${SOURCE_EXT_GROUP})(?=[\\x00\\r\\n"'\\])},;:]|$)`,
  "gi",
);

const UTF16_WINDOWS_DRIVE_RE = new RegExp(
  `^[A-Za-z]:(?:\\\\|/(?![/\\\\]))[^\\x00\\r\\n"'<>|*?\\x01-\\x1f]{1,400}\\.${SOURCE_EXT_GROUP}$`,
  "i",
);

const UTF16_WINDOWS_UNC_RE = new RegExp(
  `^\\\\\\\\[A-Za-z0-9_.-]+\\\\[^\\x00\\r\\n"'<>|*?\\x01-\\x1f]{1,400}\\.${SOURCE_EXT_GROUP}$`,
  "i",
);

const URL_SCHEME_SUFFIX_RE = /(?:https?|file|res|user|data|blob|ftp|ws|wss)$/i;

function isDelimiterByte(code) {
  return (
    code <= 0x20 ||
    code >= 0x7f ||
    code === 0x22 || // "
    code === 0x27 || // '
    code === 0x28 || // (
    code === 0x5b || // [
    code === 0x7b || // {
    code === 0x2c || // ,
    code === 0x3b    // ;
  );
}

function isUtf16PathTerminator(cu) {
  return (
    cu <= 0x1f ||
    cu === 0x22 || // "
    cu === 0x27 || // '
    cu === 0x3c || // <
    cu === 0x3e || // >
    cu === 0x7c || // |
    cu === 0x2a || // *
    cu === 0x3f || // ?
    cu === 0x5d || // ]
    cu === 0x29 || // )
    cu === 0x7d || // }
    cu === 0x2c || // ,
    cu === 0x3b || // ;
    cu === 0x7f
  );
}

function isUtf16BoundaryBefore(buf, startOffset) {
  if (startOffset < 2) return true;
  const prevCu = buf.readUInt16LE(startOffset - 2);
  if (prevCu <= 0x20 || prevCu === 0x7f) return true;
  if (
    prevCu === 0x22 ||
    prevCu === 0x27 ||
    prevCu === 0x28 ||
    prevCu === 0x5b ||
    prevCu === 0x7b ||
    prevCu === 0x2c ||
    prevCu === 0x3b
  ) {
    return true;
  }
  return false;
}

function decodeBoundedUtf16LePath(buf, startOffset, maxUnits = 512) {
  const maxEnd = Math.min(buf.length, startOffset + maxUnits * 2);
  let endOffset = startOffset;
  while (endOffset + 1 < maxEnd) {
    const cu = buf.readUInt16LE(endOffset);
    if (isUtf16PathTerminator(cu)) break;
    endOffset += 2;
  }
  if (endOffset <= startOffset) return "";
  return buf.subarray(startOffset, endOffset).toString("utf16le");
}

const UTF16_COLON_BACKSLASH = Buffer.from([0x3a, 0x00, 0x5c, 0x00]);
const UTF16_COLON_SLASH = Buffer.from([0x3a, 0x00, 0x2f, 0x00]);
const UTF16_DOUBLE_BACKSLASH = Buffer.from([0x5c, 0x00, 0x5c, 0x00]);

function scanUtf16LeAbsolutePaths(buf, uniquePaths, categories) {
  const len = buf.length;
  if (len < 8) return;

  // 使用原生 C++ Buffer.indexOf 精确搜索 UTF-16LE 的 ":\"、":/" 与 "\\"（自动覆盖奇偶两种对齐），再对命中位有界解码
  for (const [needle, isSlash] of [
    [UTF16_COLON_BACKSLASH, false],
    [UTF16_COLON_SLASH, true],
  ]) {
    let pos = 2;
    while (pos + 4 <= len) {
      const idx = buf.indexOf(needle, pos);
      if (idx < 0) break;
      pos = idx + 1;
      const start = idx - 2;
      const cu0 = buf.readUInt16LE(start);
      if (!((cu0 >= 0x41 && cu0 <= 0x5a) || (cu0 >= 0x61 && cu0 <= 0x7a))) {
        continue;
      }
      if (isSlash && idx + 5 < len && buf.readUInt16LE(idx + 4) === 0x2f) {
        continue; // 跳过 wide URL scheme（如 https://）
      }
      if (!isUtf16BoundaryBefore(buf, start)) {
        continue;
      }
      const candidate = decodeBoundedUtf16LePath(buf, start);
      if (candidate && UTF16_WINDOWS_DRIVE_RE.test(candidate)) {
        uniquePaths.add(`utf16le:${candidate}`);
        categories.add("windows-drive-utf16le");
      }
    }
  }

  let uncPos = 0;
  while (uncPos + 6 <= len) {
    const idx = buf.indexOf(UTF16_DOUBLE_BACKSLASH, uncPos);
    if (idx < 0) break;
    uncPos = idx + 1;
    if (idx + 5 >= len) break;
    const cu2 = buf.readUInt16LE(idx + 4);
    if (cu2 === 0x5c || cu2 <= 0x20 || cu2 === 0x7f) {
      continue;
    }
    if (!isUtf16BoundaryBefore(buf, idx)) {
      continue;
    }
    const candidate = decodeBoundedUtf16LePath(buf, idx);
    if (candidate && UTF16_WINDOWS_UNC_RE.test(candidate)) {
      uniquePaths.add(`utf16le:${candidate}`);
      categories.add("windows-unc-utf16le");
    }
  }
}

function isValidPathBoundary(text, matchStart, isWasmBuffer = false) {
  if (matchStart <= 0) return true;
  const prev1 = text.charCodeAt(matchStart - 1);
  if (isDelimiterByte(prev1)) return true;
  // 排除相对路径前缀（./、../、foo/bar）
  if (prev1 === 0x2e || prev1 === 0x2f || prev1 === 0x5c) return false;
  // WASM 主动数据段首条字符串紧跟在 0x0b(end) + ULEB128 长度字节之后，长度字节可能恰好落在可见 ASCII 范围
  if (isWasmBuffer) {
    if (matchStart >= 2 && text.charCodeAt(matchStart - 2) === 0x0b) return true;
    if (matchStart >= 3 && text.charCodeAt(matchStart - 2) >= 0x80 && text.charCodeAt(matchStart - 3) === 0x0b) return true;
    if (matchStart >= 4 && text.charCodeAt(matchStart - 2) >= 0x80 && text.charCodeAt(matchStart - 3) >= 0x80 && text.charCodeAt(matchStart - 4) === 0x0b) return true;
  }
  return false;
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function normalizeEntryName(rawName) {
  return String(rawName || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");
}

function classifyAbsolutePath(rawPath) {
  if (/^[A-Za-z]:[/\\]/.test(rawPath)) return "windows-drive";
  if (/^\\\\/.test(rawPath)) return "windows-unc";
  const m = rawPath.match(/^\/([^/]+)\//);
  return m ? `unix-${m[1].toLowerCase()}` : "unix-abs";
}

function extractBasename(rawPath) {
  const norm = String(rawPath || "").replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function scanBufferForAbsoluteSourcePaths(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const isWasmBuffer =
    buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x61 && buf[2] === 0x73 && buf[3] === 0x6d;
  const uniquePaths = new Set();
  const categories = new Set();

  // 使用 latin1 按块定位候选字节范围，再按 UTF-8 解码真实命中切片，保留中文/Unicode 基名且无整块宽解码开销
  const CHUNK_SIZE = 32 * 1024 * 1024;
  const OVERLAP = 512;
  for (let offset = 0; offset < buf.length; offset += CHUNK_SIZE) {
    const start = Math.max(0, offset - (offset > 0 ? OVERLAP : 0));
    const end = Math.min(buf.length, offset + CHUNK_SIZE);
    const text = buf.subarray(start, end).toString("latin1");

    for (const [kind, regex] of [
      ["win", WINDOWS_DRIVE_ASCII_RE],
      ["unc", WINDOWS_UNC_ASCII_RE],
      ["unix", UNIX_BUILD_ROOT_ASCII_RE],
    ]) {
      regex.lastIndex = 0;
      let m;
      while ((m = regex.exec(text)) !== null) {
        const matchedLatin1 = m[1];
        if (!matchedLatin1) continue;
        if (kind === "win") {
          const isBackslash = matchedLatin1[2] === "\\";
          if (!isBackslash) {
            const lookbehind = text.slice(Math.max(0, m.index - 8), m.index + 1);
            if (URL_SCHEME_SUFFIX_RE.test(lookbehind)) continue;
          }
          if (!isValidPathBoundary(text, m.index, isWasmBuffer)) continue;
        } else {
          if (!isValidPathBoundary(text, m.index, isWasmBuffer)) continue;
        }
        const absStart = start + m.index;
        const absEnd = absStart + matchedLatin1.length;
        const decodedUtf8 = buf.subarray(absStart, absEnd).toString("utf8");
        uniquePaths.add(decodedUtf8);
        categories.add(classifyAbsolutePath(decodedUtf8));
      }
    }
  }

  scanUtf16LeAbsolutePaths(buf, uniquePaths, categories);

  const basenames = new Set();
  for (const item of uniquePaths) {
    const clean = item.startsWith("utf16le:") ? item.slice("utf16le:".length) : item;
    basenames.add(extractBasename(clean));
  }

  return {
    ok: uniquePaths.size === 0,
    bytes: buf.length,
    sha256: sha256Buffer(buf),
    absoluteSourcePathCount: uniquePaths.size,
    sourceBasenames: [...basenames].sort(),
    categories: [...categories].sort(),
  };
}

function readZipEntriesFromBuffer(buf, label = "zip") {
  if (buf.length < 22) {
    throw new Error(`ZIP 归档体积异常过小：${label}`);
  }
  const searchStart = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= searchStart; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error(`ZIP 归档缺少 EOCD：${label}`);
  }
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset + cdSize > buf.length) {
    throw new Error(`ZIP Central Directory 越界：${label}`);
  }
  const entries = [];
  let pos = cdOffset;
  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`ZIP Central Directory 条目 #${idx} 损坏：${label}`);
    }
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = normalizeEntryName(buf.toString("utf8", pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith("/")) continue;
    if (name.startsWith("/") || name.split("/").includes("..")) {
      throw new Error(`ZIP 归档包含非法路径：${label} -> ${name}`);
    }
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`ZIP 本地头损坏（${name}）：${label}`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.length) {
      throw new Error(`ZIP 数据越界（${name}）：${label}`);
    }
    const compressed = buf.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      data = Buffer.from(compressed);
    } else if (method === 8) {
      data = zlib.inflateRawSync(compressed);
    } else {
      throw new Error(`ZIP 不支持的压缩方法 ${method}（${name}）：${label}`);
    }
    if (data.length !== uncompSize) {
      throw new Error(`ZIP 解压长度不匹配（${name}）：${label}`);
    }
    entries.push({ name, data });
  }
  return entries;
}

function parseTarOctal(buf, start, len) {
  const slice = buf.subarray(start, start + len);
  if (slice.length > 0 && (slice[0] & 0x80) !== 0) {
    let val = 0n;
    for (let i = 1; i < slice.length; i += 1) {
      val = (val << 8n) | BigInt(slice[i]);
    }
    return Number(val);
  }
  const str = slice.toString("ascii").replace(/\0.*$/, "").trim();
  return str ? parseInt(str, 8) : 0;
}

function readTarString(buf, start, len) {
  const slice = buf.subarray(start, start + len);
  const zero = slice.indexOf(0);
  return (zero >= 0 ? slice.subarray(0, zero) : slice).toString("utf8");
}

function parsePaxRecords(buf) {
  const map = {};
  let offset = 0;
  while (offset < buf.length) {
    const spaceIdx = buf.indexOf(0x20, offset);
    if (spaceIdx <= offset) break;
    const recLen = parseInt(buf.subarray(offset, spaceIdx).toString("ascii"), 10);
    if (!Number.isFinite(recLen) || recLen <= 0 || offset + recLen > buf.length) break;
    const record = buf.subarray(spaceIdx + 1, offset + recLen - 1).toString("utf8");
    const eqIdx = record.indexOf("=");
    if (eqIdx > 0) map[record.slice(0, eqIdx)] = record.slice(eqIdx + 1);
    offset += recLen;
  }
  return map;
}

function isInspectableMemberName(name) {
  const lower = String(name || "").toLowerCase();
  return (
    BINARY_EXT_RE.test(lower) ||
    lower.endsWith(".zip") ||
    lower.endsWith(".tar.gz") ||
    lower.endsWith(".tgz") ||
    /\.(?:dll|exe|so|dylib|wasm|a|lib|node)\.(?:br|gz)$/i.test(lower)
  );
}

function readTarGzInspectableMembers(archivePath) {
  const tarBuf = zlib.gunzipSync(fs.readFileSync(archivePath));
  const members = [];
  let offset = 0;
  let pendingPax = null;
  let pendingLongName = "";

  while (offset + 512 <= tarBuf.length) {
    const hdr = tarBuf.subarray(offset, offset + 512);
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (hdr[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const typeFlag = String.fromCharCode(hdr[156] || 0x30);
    const size = parseTarOctal(hdr, 124, 12);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tarBuf.length) {
      throw new Error(`tar 归档截断：${path.basename(archivePath)}`);
    }
    const nextOffset = dataStart + Math.ceil(size / 512) * 512;

    if (typeFlag === "x") {
      pendingPax = parsePaxRecords(tarBuf.subarray(dataStart, dataEnd));
      offset = nextOffset;
      continue;
    }
    if (typeFlag === "g") {
      offset = nextOffset;
      continue;
    }
    if (typeFlag === "L") {
      pendingLongName = tarBuf.subarray(dataStart, dataEnd).toString("utf8").replace(/\0+$/, "");
      offset = nextOffset;
      continue;
    }

    let rawName = pendingLongName || (pendingPax && pendingPax.path) || "";
    if (!rawName) {
      const namePart = readTarString(hdr, 0, 100);
      const prefixPart = readTarString(hdr, 345, 155);
      rawName = prefixPart ? `${prefixPart}/${namePart}` : namePart;
    }
    pendingPax = null;
    pendingLongName = "";

    const normalized = normalizeEntryName(rawName);
    if (normalized.startsWith("/") || normalized.split("/").includes("..")) {
      throw new Error(`tar 归档包含越界路径：${path.basename(archivePath)} -> ${normalized}`);
    }
    const isRegularFile = typeFlag === "0" || typeFlag === "\0";
    if (isRegularFile && normalized && normalized !== "." && !normalized.endsWith("/")) {
      if (isInspectableMemberName(normalized)) {
        members.push({
          name: normalized,
          data: Buffer.from(tarBuf.subarray(dataStart, dataEnd)),
        });
      }
    }
    offset = nextOffset;
  }
  return members;
}

function scanBufferCached(buffer, scanCache) {
  if (!scanCache) {
    return scanBufferForAbsoluteSourcePaths(buffer);
  }
  const digest = sha256Buffer(buffer);
  const cached = scanCache.get(digest);
  if (cached && cached.bytes === buffer.length) {
    return {
      ok: cached.ok,
      bytes: cached.bytes,
      sha256: cached.sha256,
      absoluteSourcePathCount: cached.absoluteSourcePathCount,
      sourceBasenames: [...cached.sourceBasenames],
      categories: [...cached.categories],
    };
  }
  const fresh = scanBufferForAbsoluteSourcePaths(buffer);
  scanCache.set(digest, fresh);
  return {
    ok: fresh.ok,
    bytes: fresh.bytes,
    sha256: fresh.sha256,
    absoluteSourcePathCount: fresh.absoluteSourcePathCount,
    sourceBasenames: [...fresh.sourceBasenames],
    categories: [...fresh.categories],
  };
}

function inspectBinaryMemberBytes(memberPath, buffer, options = {}) {
  const normPath = normalizeEntryName(memberPath);
  const lower = normPath.toLowerCase();
  const depth = options.depth || 0;
  const scanCache = options.scanCache || null;
  if (depth > 4) {
    throw new Error(`归档嵌套层数超限：${normPath}`);
  }
  const results = [];

  if (lower.endsWith(".zip")) {
    const zipEntries = readZipEntriesFromBuffer(buffer, normPath);
    for (const entry of zipEntries) {
      if (isInspectableMemberName(entry.name)) {
        results.push(
          ...inspectBinaryMemberBytes(`${normPath}::${entry.name}`, entry.data, { depth: depth + 1, scanCache }),
        );
      }
    }
    return results;
  }

  if (/\.(?:dll|exe|so|dylib|wasm|a|lib|node)\.br$/i.test(lower)) {
    const decompressed = zlib.brotliDecompressSync(buffer);
    const scan = scanBufferCached(decompressed, scanCache);
    results.push({
      member: `${normPath}::[brotli]`,
      compressedBytes: buffer.length,
      compressedSha256: sha256Buffer(buffer),
      bytes: scan.bytes,
      sha256: scan.sha256,
      absoluteSourcePathCount: scan.absoluteSourcePathCount,
      sourceBasenames: scan.sourceBasenames,
      categories: scan.categories,
    });
    return results;
  }

  if (/\.(?:dll|exe|so|dylib|wasm|a|lib|node)\.gz$/i.test(lower)) {
    const decompressed = zlib.gunzipSync(buffer);
    const scan = scanBufferCached(decompressed, scanCache);
    results.push({
      member: `${normPath}::[gzip]`,
      compressedBytes: buffer.length,
      compressedSha256: sha256Buffer(buffer),
      bytes: scan.bytes,
      sha256: scan.sha256,
      absoluteSourcePathCount: scan.absoluteSourcePathCount,
      sourceBasenames: scan.sourceBasenames,
      categories: scan.categories,
    });
    return results;
  }

  if (BINARY_EXT_RE.test(lower)) {
    const scan = scanBufferCached(buffer, scanCache);
    results.push({
      member: normPath,
      bytes: scan.bytes,
      sha256: scan.sha256,
      absoluteSourcePathCount: scan.absoluteSourcePathCount,
      sourceBasenames: scan.sourceBasenames,
      categories: scan.categories,
    });
  }

  return results;
}

function assertCleanBinaryPathResults(results, label) {
  const violations = results.filter((r) => r.absoluteSourcePathCount > 0);
  if (violations.length > 0) {
    const details = violations
      .map(
        (v) =>
          `${v.member} (count=${v.absoluteSourcePathCount}, categories=${v.categories.join("/")}, basenames=${v.sourceBasenames.join(",")})`,
      )
      .join("; ");
    throw new Error(`${label} 检测到构建机绝对源码路径：${details}`);
  }
  return {
    ok: true,
    checkedCount: results.length,
    totalViolations: 0,
    members: results,
  };
}

function verifyTarGzArchiveBinaryPaths(archivePath, options = {}) {
  const absArchive = path.resolve(archivePath);
  const label = options.label || path.basename(absArchive);
  const scanCache = options.scanCache || new Map();
  const rawMembers = readTarGzInspectableMembers(absArchive);
  const results = [];
  for (const m of rawMembers) {
    results.push(...inspectBinaryMemberBytes(m.name, m.data, { scanCache }));
  }
  if (options.throwOnViolation !== false) {
    return assertCleanBinaryPathResults(results, label);
  }
  const totalViolations = results.reduce((acc, r) => acc + r.absoluteSourcePathCount, 0);
  return {
    ok: totalViolations === 0,
    checkedCount: results.length,
    totalViolations,
    members: results,
  };
}

function verifyZipArchiveBinaryPaths(zipPath, options = {}) {
  const absZip = path.resolve(zipPath);
  const label = options.label || path.basename(absZip);
  const scanCache = options.scanCache || null;
  const results = inspectBinaryMemberBytes(path.basename(absZip), fs.readFileSync(absZip), { scanCache });
  if (options.throwOnViolation !== false) {
    return assertCleanBinaryPathResults(results, label);
  }
  const totalViolations = results.reduce((acc, r) => acc + r.absoluteSourcePathCount, 0);
  return {
    ok: totalViolations === 0,
    checkedCount: results.length,
    totalViolations,
    members: results,
  };
}

function verifyBinaryFilePaths(filePath, options = {}) {
  const absFile = path.resolve(filePath);
  const label = options.label || path.basename(absFile);
  const scanCache = options.scanCache || null;
  const results = inspectBinaryMemberBytes(path.basename(absFile), fs.readFileSync(absFile), { scanCache });
  if (options.throwOnViolation !== false) {
    return assertCleanBinaryPathResults(results, label);
  }
  const totalViolations = results.reduce((acc, r) => acc + r.absoluteSourcePathCount, 0);
  return {
    ok: totalViolations === 0,
    checkedCount: results.length,
    totalViolations,
    members: results,
  };
}

function verifyReleaseDirBinaryPaths(releaseDir, options = {}) {
  const absDir = path.resolve(releaseDir);
  const scanCache = options.scanCache || new Map();
  const entries = fs.readdirSync(absDir, { withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => d.name)
    .sort();
  const archives = {};
  const allMembers = [];
  for (const name of entries) {
    const fullPath = path.join(absDir, name);
    let report = null;
    if (name.endsWith(".tar.gz") || name.endsWith(".tgz")) {
      report = verifyTarGzArchiveBinaryPaths(fullPath, { label: name, throwOnViolation: false, scanCache });
    } else if (name.endsWith(".zip")) {
      report = verifyZipArchiveBinaryPaths(fullPath, { label: name, throwOnViolation: false, scanCache });
    } else if (isInspectableMemberName(name)) {
      report = verifyBinaryFilePaths(fullPath, { label: name, throwOnViolation: false, scanCache });
    }
    if (report) {
      archives[name] = report;
      for (const m of report.members) {
        allMembers.push({ ...m, member: `${name}::${m.member}` });
      }
    }
  }
  if (options.throwOnViolation !== false) {
    assertCleanBinaryPathResults(allMembers, "发行目录二进制路径检查");
  }
  const totalViolations = allMembers.reduce((acc, m) => acc + m.absoluteSourcePathCount, 0);
  return {
    ok: totalViolations === 0,
    archiveCount: Object.keys(archives).length,
    checkedBinaryCount: allMembers.length,
    totalViolations,
    archives,
  };
}

function main(argv = process.argv.slice(2)) {
  let mode = "";
  let target = "";
  let noThrow = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--file" && argv[i + 1]) {
      mode = "file";
      target = argv[++i];
    } else if (a.startsWith("--file=")) {
      mode = "file";
      target = a.slice("--file=".length);
    } else if (a === "--archive" && argv[i + 1]) {
      mode = "archive";
      target = argv[++i];
    } else if (a.startsWith("--archive=")) {
      mode = "archive";
      target = a.slice("--archive=".length);
    } else if (a === "--release-dir" && argv[i + 1]) {
      mode = "release-dir";
      target = argv[++i];
    } else if (a.startsWith("--release-dir=")) {
      mode = "release-dir";
      target = a.slice("--release-dir=".length);
    } else if (a === "--report-only") {
      noThrow = true;
    } else {
      throw new Error(`未知参数：${a}`);
    }
  }
  if (!mode || !target) {
    throw new Error("用法：--file <path> | --archive <tar.gz|zip> | --release-dir <dir> [--report-only]");
  }
  let res;
  if (mode === "file") {
    res = verifyBinaryFilePaths(target, { throwOnViolation: !noThrow });
  } else if (mode === "archive") {
    res = target.toLowerCase().endsWith(".zip")
      ? verifyZipArchiveBinaryPaths(target, { throwOnViolation: !noThrow })
      : verifyTarGzArchiveBinaryPaths(target, { throwOnViolation: !noThrow });
  } else {
    res = verifyReleaseDirBinaryPaths(target, { throwOnViolation: !noThrow });
  }
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exit(1);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`[check-release-binary-paths] 失败：${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  BINARY_EXT_RE,
  assertCleanBinaryPathResults,
  inspectBinaryMemberBytes,
  isInspectableMemberName,
  scanBufferForAbsoluteSourcePaths,
  verifyBinaryFilePaths,
  verifyReleaseDirBinaryPaths,
  verifyTarGzArchiveBinaryPaths,
  verifyZipArchiveBinaryPaths,
};
