"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const PROTECTED_STUB_MAGIC = "GDR_SC01\n";
const STEALTH_RUNTIME_DLL_NAME = "gd_native_core.dll";
const STEALTH_GDEXT_ENTRY_SYMBOL = "gd_native_core_init";
const STEALTH_GDEXT_RES_PATH = "res://.godot/gd_native_core.gdextension";
const STEALTH_ARCHIVE_RES_PATH = "res://_r/core_data.pak";
const STEALTH_RUNTIME_NODE_CLASS = "GdNativeCoreNode";
const JSE_META_MASK_TAG = Buffer.from("jb-m2", "utf8");
const JSE_HKDF_INFO = Buffer.from("jb-c2", "utf8");

const JSE_FLAG_V8_BYTECODE = 1 << 0;
const JSE_FLAG_PROFILE_SPEED = 1 << 1;
const JSE_FLAG_PROFILE_COMPACT = 1 << 2;
const JSE_FLAG_AST_OBFUSCATED = 1 << 3;
const JSE_FLAG_NATIVE_AOT = 1 << 4;
const JSE_FLAG_PCK_INTEGRITY = 1 << 5;

// 4 dispersed 64-byte whitebox key shards (16B locator overwritten at stamp time + 16B shard salt + 32B masked share)
const SHARD_LOCATOR_MAGICS = [
  Buffer.from([
    0xd1, 0x8a, 0x4f, 0x23, 0x9c, 0x7e, 0x11, 0xb5,
    0x62, 0xf0, 0x38, 0xa9, 0x54, 0xc7, 0x0e, 0x83,
  ]),
  Buffer.from([
    0x7b, 0x35, 0xe2, 0x91, 0x08, 0xd4, 0x6a, 0x5f,
    0xc3, 0x19, 0x8e, 0x47, 0xf6, 0x2c, 0xb0, 0x71,
  ]),
  Buffer.from([
    0x4e, 0xc9, 0x17, 0x86, 0xb2, 0x53, 0xf8, 0x3d,
    0x95, 0x60, 0x2a, 0xe1, 0x7c, 0x04, 0xd8, 0xab,
  ]),
  Buffer.from([
    0x93, 0x26, 0xbd, 0x64, 0xe7, 0x1a, 0x75, 0xc0,
    0x3f, 0x88, 0xd2, 0x59, 0x0b, 0xf4, 0x41, 0x9e,
  ]),
];

// Legacy v2 constant retained only so security tests can assert zero occurrences in binaries
const SLOT_LOCATOR_MAGIC = SHARD_LOCATOR_MAGICS[0];

function rotl32(x, n) {
  return (((x << n) | (x >>> (32 - n))) >>> 0);
}

function wbDeriveShardMask(shardIdx, shardSeed16, textSha32) {
  if (!Buffer.isBuffer(shardSeed16) || shardSeed16.length !== 16) {
    throw new Error("shardSeed16 必须为 16 字节 Buffer。");
  }
  if (!Buffer.isBuffer(textSha32) || textSha32.length !== 32) {
    throw new Error("textSha32 必须为 32 字节 Buffer。");
  }
  const v = new Uint32Array(8);
  for (let i = 0; i < 8; i += 1) {
    const sWord = shardSeed16.readUInt32LE((i & 3) * 4);
    const tWord = textSha32.readUInt32LE(i * 4);
    const rotN = ((i * 5 + shardIdx * 3) & 31) | 1;
    const mixC = (Math.imul(shardIdx + 1, 0x9e3779b1) + Math.imul(i, 0x85ebca77)) >>> 0;
    v[i] = (tWord ^ rotl32(sWord, rotN) ^ mixC) >>> 0;
  }

  for (let r = 0; r < 12; r += 1) {
    const rc = (Math.imul(r + 1, 0x27d4eb2f) ^ Math.imul(shardIdx, 0x165667b1)) >>> 0;
    for (let i = 0; i < 8; i += 1) {
      let x = (v[i] + rotl32(v[(i + 1) & 7], 7) + rc) >>> 0;
      x = (x ^ (Math.imul(x, (x | 5) >>> 0) >>> 11)) >>> 0;
      const rAmt = ((i * 3 + r * 5) % 29) + 1;
      x = rotl32(x, rAmt);
      v[i] = (x ^ v[(i + 3) & 7]) >>> 0;
    }
  }

  const outMask = Buffer.alloc(32);
  for (let i = 0; i < 8; i += 1) {
    outMask.writeUInt32LE(v[i] >>> 0, i * 4);
  }
  return outMask;
}

function getDefaultUnstampedMasterKey() {
  return crypto.createHash("sha256").update(Buffer.from("jb-dev-unstamped-key-v3", "utf8")).digest();
}

function deriveKeyFromInput(rawInput) {
  const trimmed = String(rawInput || "").trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(trimmed, "utf8"),
      Buffer.from("godottsx-project-key-v1", "utf8"),
      Buffer.from("master-key", "utf8"),
      32,
    ),
  );
}

function ensureProjectReleaseKey(projectDir, explicitKey) {
  const fromArg = explicitKey || process.env.GODOTTSX_RELEASE_KEY || "";
  if (String(fromArg).trim()) {
    return {
      key: deriveKeyFromInput(fromArg),
      source: explicitKey ? "cli-option" : "env:GODOTTSX_RELEASE_KEY",
      keyFilePath: null,
    };
  }

  const godottsxHiddenDir = path.join(projectDir, ".godottsx");
  fs.mkdirSync(godottsxHiddenDir, { recursive: true });
  const gdignorePath = path.join(godottsxHiddenDir, ".gdignore");
  if (!fs.existsSync(gdignorePath)) {
    fs.writeFileSync(gdignorePath, "", "utf8");
  }

  const keyFilePath = path.join(godottsxHiddenDir, "windows-release.key");
  if (fs.existsSync(keyFilePath)) {
    const existingHex = fs.readFileSync(keyFilePath, "utf8").trim();
    if (/^[0-9a-fA-F]{64}$/.test(existingHex)) {
      return {
        key: Buffer.from(existingHex, "hex"),
        source: "project-keyfile",
        keyFilePath,
      };
    }
  }

  const generated = crypto.randomBytes(32);
  fs.writeFileSync(keyFilePath, generated.toString("hex") + "\n", { encoding: "utf8", mode: 0o600 });
  return {
    key: generated,
    source: "generated-project-keyfile",
    keyFilePath,
  };
}

function recomputePeChecksum(peBuffer) {
  if (peBuffer.length < 0x40 || peBuffer.readUInt16LE(0) !== 0x5a4d) {
    return;
  }
  const peOffset = peBuffer.readUInt32LE(0x3c);
  if (peOffset + 24 + 68 > peBuffer.length) {
    return;
  }
  if (peBuffer.readUInt32LE(peOffset) !== 0x00004550) {
    return;
  }
  const optionalHeaderOffset = peOffset + 24;
  const checksumOffset = optionalHeaderOffset + 64;
  peBuffer.writeUInt32LE(0, checksumOffset);

  let sum = 0;
  const evenLen = peBuffer.length & ~1;
  if ((peBuffer.byteOffset & 1) === 0) {
    const words = new Uint16Array(peBuffer.buffer, peBuffer.byteOffset, evenLen >>> 1);
    for (let i = 0; i < words.length; i += 1) {
      sum += words[i];
    }
  } else {
    for (let i = 0; i < evenLen; i += 2) {
      sum += peBuffer.readUInt16LE(i);
    }
  }
  if (peBuffer.length & 1) {
    sum += peBuffer[peBuffer.length - 1];
  }
  while (sum > 0xffff) {
    sum = (sum & 0xffff) + Math.floor(sum / 0x10000);
  }
  const checksum = ((sum + peBuffer.length) >>> 0);
  peBuffer.writeUInt32LE(checksum, checksumOffset);
}

function computePeTextSectionInfo(dllBuffer) {
  if (!Buffer.isBuffer(dllBuffer) || dllBuffer.length < 0x200 || dllBuffer.readUInt16LE(0) !== 0x5a4d) {
    throw new Error("目标文件不是有效的 Windows PE64 DLL。");
  }
  const peOffset = dllBuffer.readUInt32LE(0x3c);
  if (peOffset + 24 > dllBuffer.length || dllBuffer.readUInt32LE(peOffset) !== 0x00004550) {
    throw new Error("PE NT Header 签名无效。");
  }
  const numSections = dllBuffer.readUInt16LE(peOffset + 6);
  const optHdrSize = dllBuffer.readUInt16LE(peOffset + 20);
  const secTableOffset = peOffset + 24 + optHdrSize;

  for (let i = 0; i < numSections; i += 1) {
    const so = secTableOffset + i * 40;
    if (so + 40 > dllBuffer.length) break;
    if (
      dllBuffer[so + 0] === 0x2e && // '.'
      dllBuffer[so + 1] === 0x74 && // 't'
      dllBuffer[so + 2] === 0x65 && // 'e'
      dllBuffer[so + 3] === 0x78 && // 'x'
      dllBuffer[so + 4] === 0x74 && // 't'
      dllBuffer[so + 5] === 0x00
    ) {
      const virtualSize = dllBuffer.readUInt32LE(so + 8);
      const sizeOfRawData = dllBuffer.readUInt32LE(so + 16);
      const pointerToRawData = dllBuffer.readUInt32LE(so + 20);
      const textLen = Math.min(virtualSize, sizeOfRawData);
      if (textLen === 0 || pointerToRawData + textLen > dllBuffer.length) {
        throw new Error("PE .text 段范围越界或为空。");
      }
      const sha256 = crypto
        .createHash("sha256")
        .update(dllBuffer.subarray(pointerToRawData, pointerToRawData + textLen))
        .digest();
      return {
        rawStart: pointerToRawData,
        rawEnd: pointerToRawData + sizeOfRawData,
        hashedLength: textLen,
        sha256,
      };
    }
  }
  throw new Error("未在目标 DLL 中找到 .text 代码段。");
}

function findUnstampedWhiteboxShardOffsets(dllBuffer) {
  const offsets = [];
  for (let s = 0; s < 4; s += 1) {
    const magic = SHARD_LOCATOR_MAGICS[s];
    const matches = [];
    let searchFrom = 0;
    while (searchFrom <= dllBuffer.length - 64) {
      const idx = dllBuffer.indexOf(magic, searchFrom);
      if (idx < 0 || idx + 64 > dllBuffer.length) {
        break;
      }
      let zeroTail = true;
      for (let j = 16; j < 64; j += 1) {
        if (dllBuffer[idx + j] !== 0) {
          zeroTail = false;
          break;
        }
      }
      if (zeroTail) {
        matches.push(idx);
      }
      searchFrom = idx + 1;
    }
    if (matches.length !== 1) {
      throw new Error(
        `无法在目标 shipping DLL 中唯一定位白盒密钥分片 #${s}（命中数=${matches.length}）；请确认输入为未烙印的原始 v3 shipping godottsx_runtime.dll。`,
      );
    }
    offsets.push(matches[0]);
  }
  return offsets;
}

function rewritePeExportIdentityInPlace(peBuffer, { dllName, exportSymbol }) {
  if (!dllName || !exportSymbol) return;
  const peOffset = peBuffer.readUInt32LE(0x3c);
  const numSections = peBuffer.readUInt16LE(peOffset + 6);
  const optHdrSize = peBuffer.readUInt16LE(peOffset + 20);
  const optOff = peOffset + 24;
  const secTableOff = optOff + optHdrSize;

  const rvaToRaw = (rva) => {
    for (let i = 0; i < numSections; i += 1) {
      const so = secTableOff + i * 40;
      const vs = peBuffer.readUInt32LE(so + 8);
      const va = peBuffer.readUInt32LE(so + 12);
      const rs = peBuffer.readUInt32LE(so + 16);
      const raw = peBuffer.readUInt32LE(so + 20);
      const span = Math.max(vs, rs);
      if (rva >= va && rva < va + span) {
        return { off: raw + (rva - va), secEnd: raw + rs };
      }
    }
    throw new Error(`无法将导出目录 RVA 0x${rva.toString(16)} 映射到文件偏移。`);
  };

  const expDirEntryOff = optOff + 112;
  const expRva = peBuffer.readUInt32LE(expDirEntryOff);
  const expSize = peBuffer.readUInt32LE(expDirEntryOff + 4);
  if (expRva === 0 || expSize < 64) {
    throw new Error("目标 shipping DLL 缺少最小导出表，无法重写隐身导出符号。");
  }
  const { off: eo, secEnd } = rvaToRaw(expRva);
  const nFuncs = peBuffer.readUInt32LE(eo + 20);
  const nNames = peBuffer.readUInt32LE(eo + 24);
  if (nFuncs !== 1 || nNames !== 1) {
    throw new Error(`目标 shipping DLL 导出数量异常 (funcs=${nFuncs}, names=${nNames})。`);
  }

  const dllBytes = Buffer.from(`${dllName}\0`, "ascii");
  const symBytes = Buffer.from(`${exportSymbol}\0`, "ascii");
  const dllNameOff = 52;
  const symNameOff = dllNameOff + dllBytes.length;
  const newExpSize = (symNameOff + symBytes.length + 3) & ~3;
  const clearSpan = Math.max(expSize, newExpSize);
  if (eo + clearSpan > secEnd) {
    throw new Error("重写隐身导出表超出段边界。");
  }
  // Verify any expanded tail [expSize .. newExpSize) is already zero-padded
  for (let p = expSize; p < newExpSize; p += 1) {
    if (peBuffer[eo + p] !== 0) {
      throw new Error("导出表尾部空间不足以容纳目标符号名。");
    }
  }

  peBuffer.fill(0, eo + dllNameOff, eo + clearSpan);
  peBuffer.writeUInt32LE((expRva + dllNameOff) >>> 0, eo + 12); // IMAGE_EXPORT_DIRECTORY.Name
  peBuffer.writeUInt32LE((expRva + symNameOff) >>> 0, eo + 44); // AddressOfNames[0]
  dllBytes.copy(peBuffer, eo + dllNameOff);
  symBytes.copy(peBuffer, eo + symNameOff);
  peBuffer.writeUInt32LE(newExpSize >>> 0, expDirEntryOff + 4);
}

function stampShippingDllKey(srcDllBuffer, masterKey32, options = {}) {
  if (!Buffer.isBuffer(masterKey32) || masterKey32.length !== 32) {
    throw new Error("masterKey32 必须为 32 字节 Buffer。");
  }
  const outDll = Buffer.from(srcDllBuffer);
  const shardOffsets = findUnstampedWhiteboxShardOffsets(outDll);
  const textInfo = computePeTextSectionInfo(outDll);

  for (const off of shardOffsets) {
    if (off >= textInfo.rawStart && off < textInfo.rawEnd) {
      throw new Error("白盒密钥分片不应位于 .text 只读代码段内。");
    }
  }

  const useLegacyExport = options && options.preserveLegacyExport === true;
  const targetDllName = useLegacyExport ? "" : String(options.dllName || STEALTH_RUNTIME_DLL_NAME);
  const targetExportSymbol = useLegacyExport ? "" : String(options.exportSymbol || STEALTH_GDEXT_ENTRY_SYMBOL);
  if (!useLegacyExport) {
    rewritePeExportIdentityInPlace(outDll, {
      dllName: targetDllName,
      exportSymbol: targetExportSymbol,
    });
  }

  // Split masterKey32 into 4 random XOR shares (4-of-4 threshold secret sharing)
  const shares = [
    crypto.randomBytes(32),
    crypto.randomBytes(32),
    crypto.randomBytes(32),
    Buffer.alloc(32),
  ];
  for (let i = 0; i < 32; i += 1) {
    shares[3][i] = (masterKey32[i] ^ shares[0][i] ^ shares[1][i] ^ shares[2][i]) & 0xff;
  }

  // Compute 64-bit PRF verification tag bound to shares[0..2] + .text SHA-256
  const macInput = Buffer.concat([shares[0], shares[1], shares[2], textInfo.sha256]);
  const fullVerifyTag = crypto.createHmac("sha256", masterKey32).update(macInput).digest();
  const verifyTag8 = fullVerifyTag.subarray(0, 8);

  for (let s = 0; s < 4; s += 1) {
    const off = shardOffsets[s];
    let header16;
    if (s < 3) {
      do {
        header16 = crypto.randomBytes(16);
      } while (header16.equals(SHARD_LOCATOR_MAGICS[s]));
    } else {
      let tailNoise8 = crypto.randomBytes(8);
      header16 = Buffer.concat([verifyTag8, tailNoise8]);
      while (header16.equals(SHARD_LOCATOR_MAGICS[3])) {
        tailNoise8 = crypto.randomBytes(8);
        header16 = Buffer.concat([verifyTag8, tailNoise8]);
      }
    }

    let seed16 = crypto.randomBytes(16);
    if (seed16.every((b) => b === 0)) {
      seed16[0] = 1;
    }
    const mask32 = wbDeriveShardMask(s, seed16, textInfo.sha256);
    const maskedShare = Buffer.alloc(32);
    for (let i = 0; i < 32; i += 1) {
      maskedShare[i] = (shares[s][i] ^ mask32[i]) & 0xff;
    }

    header16.copy(outDll, off + 0);
    seed16.copy(outDll, off + 16);
    maskedShare.copy(outDll, off + 32);
    mask32.fill(0);
    shares[s].fill(0);
  }
  macInput.fill(0);
  fullVerifyTag.fill(0);

  recomputePeChecksum(outDll);

  for (let s = 0; s < 4; s += 1) {
    if (outDll.indexOf(SHARD_LOCATOR_MAGICS[s]) !== -1) {
      throw new Error(`烙印后 DLL 仍残留分片 #${s} 定位魔数，安全校验失败。`);
    }
  }
  if (outDll.indexOf(masterKey32) !== -1) {
    throw new Error("烙印后 DLL 出现明文主密钥字节序列，安全校验失败。");
  }
  const postTextInfo = computePeTextSectionInfo(outDll);
  if (!postTextInfo.sha256.equals(textInfo.sha256)) {
    throw new Error("烙印过程意外修改了 .text 段字节，安全校验失败。");
  }

  return {
    stampedDll: outDll,
    slotOffset: shardOffsets[0],
    shardOffsets,
    textSectionSha256: textInfo.sha256.toString("hex"),
    sha256: crypto.createHash("sha256").update(outDll).digest("hex"),
  };
}

function computeElfRxSegmentInfo(soBuffer) {
  if (
    !Buffer.isBuffer(soBuffer) ||
    soBuffer.length < 64 ||
    soBuffer[0] !== 0x7f ||
    soBuffer[1] !== 0x45 ||
    soBuffer[2] !== 0x4c ||
    soBuffer[3] !== 0x46 ||
    soBuffer[4] !== 2 || // ELFCLASS64
    soBuffer[5] !== 1    // ELFDATA2LSB
  ) {
    throw new Error("目标文件不是有效的 64-bit Little-Endian ELF 共享库 (.so)。");
  }
  const phOff = Number(soBuffer.readBigUInt64LE(32));
  const phEntSize = soBuffer.readUInt16LE(54);
  const phNum = soBuffer.readUInt16LE(56);
  if (phOff <= 0 || phEntSize < 56 || phOff + phEntSize * phNum > soBuffer.length) {
    throw new Error("ELF64 Program Header 表范围越界。");
  }

  for (let i = 0; i < phNum; i += 1) {
    const base = phOff + i * phEntSize;
    const pType = soBuffer.readUInt32LE(base + 0);
    const pFlags = soBuffer.readUInt32LE(base + 4);
    if (pType !== 1 || (pFlags & 1) === 0) {
      continue; // PT_LOAD == 1, PF_X == 1
    }
    const pOffset = Number(soBuffer.readBigUInt64LE(base + 8));
    const pFilesz = Number(soBuffer.readBigUInt64LE(base + 32));
    if (pFilesz <= 0 || pOffset + pFilesz > soBuffer.length) {
      throw new Error("ELF64 可执行 PT_LOAD 段范围越界。");
    }
    const sha256 = crypto
      .createHash("sha256")
      .update(soBuffer.subarray(pOffset, pOffset + pFilesz))
      .digest();
    return {
      rawStart: pOffset,
      rawEnd: pOffset + pFilesz,
      hashedLength: pFilesz,
      sha256,
    };
  }
  throw new Error("未在目标 ELF64 .so 中找到可执行 PT_LOAD (PF_X) 段。");
}

function stampShippingElfKey(srcSoBuffer, masterKey32) {
  if (!Buffer.isBuffer(masterKey32) || masterKey32.length !== 32) {
    throw new Error("masterKey32 必须为 32 字节 Buffer。");
  }
  const outSo = Buffer.from(srcSoBuffer);
  const shardOffsets = findUnstampedWhiteboxShardOffsets(outSo);
  const rxInfo = computeElfRxSegmentInfo(outSo);

  for (const off of shardOffsets) {
    if (off >= rxInfo.rawStart && off < rxInfo.rawEnd) {
      throw new Error("白盒密钥分片不应位于 ELF PF_X 只读可执行段内。");
    }
  }

  const shares = [
    crypto.randomBytes(32),
    crypto.randomBytes(32),
    crypto.randomBytes(32),
    Buffer.alloc(32),
  ];
  for (let i = 0; i < 32; i += 1) {
    shares[3][i] = (masterKey32[i] ^ shares[0][i] ^ shares[1][i] ^ shares[2][i]) & 0xff;
  }

  const macInput = Buffer.concat([shares[0], shares[1], shares[2], rxInfo.sha256]);
  const fullVerifyTag = crypto.createHmac("sha256", masterKey32).update(macInput).digest();
  const verifyTag8 = fullVerifyTag.subarray(0, 8);

  for (let s = 0; s < 4; s += 1) {
    const off = shardOffsets[s];
    let header16;
    if (s < 3) {
      do {
        header16 = crypto.randomBytes(16);
      } while (header16.equals(SHARD_LOCATOR_MAGICS[s]));
    } else {
      let tailNoise8 = crypto.randomBytes(8);
      header16 = Buffer.concat([verifyTag8, tailNoise8]);
      while (header16.equals(SHARD_LOCATOR_MAGICS[3])) {
        tailNoise8 = crypto.randomBytes(8);
        header16 = Buffer.concat([verifyTag8, tailNoise8]);
      }
    }

    let seed16 = crypto.randomBytes(16);
    if (seed16.every((b) => b === 0)) {
      seed16[0] = 1;
    }
    const mask32 = wbDeriveShardMask(s, seed16, rxInfo.sha256);
    const maskedShare = Buffer.alloc(32);
    for (let i = 0; i < 32; i += 1) {
      maskedShare[i] = (shares[s][i] ^ mask32[i]) & 0xff;
    }

    header16.copy(outSo, off + 0);
    seed16.copy(outSo, off + 16);
    maskedShare.copy(outSo, off + 32);
    mask32.fill(0);
    shares[s].fill(0);
  }
  macInput.fill(0);
  fullVerifyTag.fill(0);

  for (let s = 0; s < 4; s += 1) {
    if (outSo.indexOf(SHARD_LOCATOR_MAGICS[s]) !== -1) {
      throw new Error(`烙印后 .so 仍残留分片 #${s} 定位魔数，安全校验失败。`);
    }
  }
  if (outSo.indexOf(masterKey32) !== -1) {
    throw new Error("烙印后 .so 出现明文主密钥字节序列，安全校验失败。");
  }
  const postRxInfo = computeElfRxSegmentInfo(outSo);
  if (!postRxInfo.sha256.equals(rxInfo.sha256)) {
    throw new Error("烙印过程意外修改了 ELF PF_X 可执行段字节，安全校验失败。");
  }

  return {
    stampedSo: outSo,
    slotOffset: shardOffsets[0],
    shardOffsets,
    rxSegmentSha256: rxInfo.sha256.toString("hex"),
    sha256: crypto.createHash("sha256").update(outSo).digest("hex"),
  };
}

function encodeLengthPrefixedBuffer(buf) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(buf.length >>> 0, 0);
  return Buffer.concat([lenBuf, buf]);
}

function encodeLengthPrefixedUtf8(str) {
  return encodeLengthPrefixedBuffer(Buffer.from(String(str || ""), "utf8"));
}

function encodeU32LE(val) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(val >>> 0, 0);
  return b;
}

function createV3MixPrng(modKey32, moduleIndex) {
  let a = ((modKey32.readUInt32LE(0) ^ Math.imul(moduleIndex >>> 0, 0x9e3779b1)) | 1) >>> 0;
  let b = ((modKey32.readUInt32LE(4) ^ 0x85ebca77) | 1) >>> 0;
  let c = ((modKey32.readUInt32LE(8) ^ 0xc2b2ae3d) | 1) >>> 0;
  let d = ((modKey32.readUInt32LE(12) ^ 0x27d4eb2f) | 1) >>> 0;
  return {
    nextU32() {
      const t = (b << 9) >>> 0;
      let r = Math.imul(a, 5) >>> 0;
      r = Math.imul(rotl32(r, 7), 9) >>> 0;
      c = (c ^ a) >>> 0;
      d = (d ^ b) >>> 0;
      b = (b ^ c) >>> 0;
      a = (a ^ d) >>> 0;
      c = (c ^ t) >>> 0;
      d = rotl32(d, 11);
      return r >>> 0;
    },
  };
}

function buildV3VariableBlocksAndPerm(len, modKey32, moduleIndex) {
  const prng = createV3MixPrng(modKey32, moduleIndex);
  const blocks = [];
  let pos = 0;
  while (pos < len) {
    const step = 13 + (prng.nextU32() % 67);
    const blen = Math.min(len - pos, step);
    blocks.push({ start: pos, length: blen });
    pos += blen;
  }
  const k = blocks.length;
  const perm = new Uint32Array(k);
  for (let i = 0; i < k; i += 1) perm[i] = i;
  for (let i = k; i > 1; i -= 1) {
    const idx = i - 1;
    const j = prng.nextU32() % i;
    const tmp = perm[idx];
    perm[idx] = perm[j];
    perm[j] = tmp;
  }
  return { blocks, perm };
}

function scrambleV8CachedDataV3(rawBuf, modKey32, moduleIndex) {
  const len = rawBuf.length;
  if (len === 0) return Buffer.alloc(0);

  const whitened = Buffer.allocUnsafe(len);
  let wState = (modKey32.readUInt32LE(16) ^ Math.imul(moduleIndex >>> 0, 0x165667b1)) >>> 0;
  const wKey = (modKey32.readUInt32LE(20) | 1) >>> 0;
  const wXor = modKey32.readUInt32LE(24) >>> 0;
  for (let i = 0; i < len; i += 1) {
    if ((i & 3) === 0) {
      wState = (wState + wKey + Math.imul(i >>> 0, 0x9e3779b9)) >>> 0;
      wState = (wState ^ (Math.imul(wState, (wState | 5) >>> 0) >>> 11)) >>> 0;
      wState = (rotl32(wState, 13) ^ wXor) >>> 0;
    }
    const maskB = (wState >>> ((i & 3) * 8)) & 0xff;
    whitened[i] = (rawBuf[i] ^ maskB) & 0xff;
  }

  const { blocks, perm } = buildV3VariableBlocksAndPerm(len, modKey32, moduleIndex);
  const out = Buffer.allocUnsafe(len);
  let dstOff = 0;
  for (let m = 0; m < perm.length; m += 1) {
    const span = blocks[perm[m]];
    whitened.copy(out, dstOff, span.start, span.start + span.length);
    dstOff += span.length;
  }
  whitened.fill(0);
  return out;
}

function unscrambleV8CachedDataV3(scrambledBuf, modKey32, moduleIndex) {
  const len = scrambledBuf.length;
  if (len === 0) return Buffer.alloc(0);

  const { blocks, perm } = buildV3VariableBlocksAndPerm(len, modKey32, moduleIndex);
  const restored = Buffer.allocUnsafe(len);
  let srcOff = 0;
  for (let m = 0; m < perm.length; m += 1) {
    const span = blocks[perm[m]];
    scrambledBuf.copy(restored, span.start, srcOff, srcOff + span.length);
    srcOff += span.length;
  }

  let wState = (modKey32.readUInt32LE(16) ^ Math.imul(moduleIndex >>> 0, 0x165667b1)) >>> 0;
  const wKey = (modKey32.readUInt32LE(20) | 1) >>> 0;
  const wXor = modKey32.readUInt32LE(24) >>> 0;
  for (let i = 0; i < len; i += 1) {
    if ((i & 3) === 0) {
      wState = (wState + wKey + Math.imul(i >>> 0, 0x9e3779b9)) >>> 0;
      wState = (wState ^ (Math.imul(wState, (wState | 5) >>> 0) >>> 11)) >>> 0;
      wState = (rotl32(wState, 13) ^ wXor) >>> 0;
    }
    const maskB = (wState >>> ((i & 3) * 8)) & 0xff;
    restored[i] = (restored[i] ^ maskB) & 0xff;
  }
  return restored;
}

function encodeBinaryPiSection(pi) {
  if (!pi || typeof pi !== "object") {
    return Buffer.from([0]);
  }
  const parts = [Buffer.from([1, pi.strict ? 1 : 0]), encodeLengthPrefixedUtf8(pi.ms || "")];
  const ehHex = typeof pi.eh === "string" ? pi.eh.trim().toLowerCase() : "";
  if (/^[0-9a-f]{64}$/.test(ehHex)) {
    parts.push(Buffer.from([1]), Buffer.from(ehHex, "hex"));
  } else {
    parts.push(Buffer.from([0]));
  }

  const alEntries = Object.entries(pi.al && typeof pi.al === "object" ? pi.al : {});
  parts.push(encodeU32LE(alEntries.length));
  for (const [k, v] of alEntries) {
    parts.push(encodeLengthPrefixedUtf8(k), encodeLengthPrefixedUtf8(String(v)));
  }

  for (const setKey of ["gd", "sc", "rf"]) {
    const keys = Object.keys(pi[setKey] && typeof pi[setKey] === "object" ? pi[setKey] : {});
    parts.push(encodeU32LE(keys.length));
    for (const p of keys) {
      parts.push(encodeLengthPrefixedUtf8(p));
    }
  }

  const dlEntries = Object.entries(pi.dl && typeof pi.dl === "object" ? pi.dl : {}).filter(
    ([, hex]) => typeof hex === "string" && /^[0-9a-fA-F]{64}$/.test(hex.trim()),
  );
  parts.push(encodeU32LE(dlEntries.length));
  for (const [dname, hex] of dlEntries) {
    parts.push(encodeLengthPrefixedUtf8(dname.toLowerCase()), Buffer.from(hex.trim(), "hex"));
  }

  const fhEntries = Object.entries(pi.fh && typeof pi.fh === "object" ? pi.fh : {});
  parts.push(encodeU32LE(fhEntries.length));
  for (const [resPath, hex] of fhEntries) {
    const cleanHex = String(hex || "").trim();
    if (!/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
      throw new Error(`_pi.fh 中存在无效的 SHA-256 摘要 (${resPath}): ${cleanHex}`);
    }
    parts.push(encodeLengthPrefixedUtf8(resPath), Buffer.from(cleanHex, "hex"));
  }
  return Buffer.concat(parts);
}

function encodeBinaryScriptMetadataSection(scriptMetadataMap, defValMask64) {
  const entries = Object.entries(scriptMetadataMap || {});
  const parts = [encodeU32LE(entries.length)];
  for (const [resPath, rawMeta] of entries) {
    const meta = rawMeta && typeof rawMeta === "object" ? rawMeta : {};
    let bitFlags = 0;
    if (meta.autoProcess !== false) bitFlags |= 1 << 0;
    if (meta.isTool) bitFlags |= 1 << 1;
    if (meta.hasProcessHook !== false) bitFlags |= 1 << 2;
    if (meta.hasPhysicsProcessHook !== false) bitFlags |= 1 << 3;
    if (meta.hasInputHook) bitFlags |= 1 << 4;
    if (meta.isCommercial) bitFlags |= 1 << 5;
    if (meta.owner === "javascript") bitFlags |= 1 << 6;

    parts.push(
      encodeLengthPrefixedUtf8(resPath),
      encodeLengthPrefixedUtf8(meta.className || ""),
      encodeLengthPrefixedUtf8(meta.baseType || "Node"),
      Buffer.from([bitFlags & 0xff]),
    );

    const lcList = Array.isArray(meta.lifecycle) ? meta.lifecycle : [];
    parts.push(encodeU32LE(lcList.length));
    for (const lc of lcList) {
      parts.push(encodeLengthPrefixedUtf8(String(lc)));
    }

    const expList = Array.isArray(meta.exports) ? meta.exports : [];
    parts.push(encodeU32LE(expList.length));
    for (const exp of expList) {
      if (!exp || typeof exp !== "object") continue;
      const eType = String(exp.type || "Variant");
      parts.push(
        encodeLengthPrefixedUtf8(exp.name || ""),
        encodeLengthPrefixedUtf8(eType),
        encodeU32LE(Number(exp.propertyHint ?? 0) >>> 0),
        encodeLengthPrefixedUtf8(exp.hintString || ""),
        encodeU32LE(Number(exp.usage ?? 6) >>> 0),
      );
      const dv = exp.defaultValue;
      if (dv === undefined || dv === null) {
        parts.push(Buffer.from([0]));
      } else if (typeof dv === "boolean") {
        parts.push(Buffer.from([1, dv ? 1 : 0]));
      } else if (typeof dv === "number" && Number.isFinite(dv)) {
        if (eType === "int" || (Number.isSafeInteger(dv) && eType !== "float")) {
          const b8 = Buffer.alloc(8);
          b8.writeBigUInt64LE(BigInt.asUintN(64, BigInt(Math.trunc(dv))) ^ defValMask64, 0);
          parts.push(Buffer.from([2]), b8);
        } else {
          const tmp = Buffer.alloc(8);
          tmp.writeDoubleLE(dv, 0);
          const masked = tmp.readBigUInt64LE(0) ^ defValMask64;
          tmp.writeBigUInt64LE(masked, 0);
          parts.push(Buffer.from([3]), tmp);
        }
      } else if (typeof dv === "string") {
        parts.push(Buffer.from([4]), encodeLengthPrefixedUtf8(dv));
      } else {
        parts.push(Buffer.from([5]), encodeLengthPrefixedUtf8(JSON.stringify(dv)));
      }
    }

    // Strip source line numbers completely in shipping binary metadata!
    const sigList = Array.isArray(meta.signals) ? meta.signals : [];
    parts.push(encodeU32LE(sigList.length));
    for (const sig of sigList) {
      const sargs = Array.isArray(sig && sig.args) ? sig.args : [];
      parts.push(encodeLengthPrefixedUtf8((sig && sig.name) || ""), encodeU32LE(sargs.length));
      for (const a of sargs) {
        parts.push(
          encodeLengthPrefixedUtf8((a && a.name) || ""),
          encodeLengthPrefixedUtf8((a && a.type) || "Variant"),
        );
      }
    }

    const mList = Array.isArray(meta.customMethods) ? meta.customMethods : [];
    parts.push(encodeU32LE(mList.length));
    for (const m of mList) {
      parts.push(
        encodeLengthPrefixedUtf8((m && m.name) || ""),
        encodeU32LE(Number((m && m.argCount) ?? 0) >>> 0),
      );
    }
  }
  return Buffer.concat(parts);
}

function packProtectedBundleJse({
  parsedManifest,
  scriptMetadataMap = {},
  bytecodeModules = [],
  masterKey32,
  profile = "compact",
  v8VersionTag = 0,
  astObfuscated = true,
  aotPayload = null,
  pckIntegrityManifest = null,
}) {
  if (!Buffer.isBuffer(masterKey32) || masterKey32.length !== 32) {
    throw new Error("packProtectedBundleJse 需要 32 字节 masterKey32。");
  }
  if (!Array.isArray(bytecodeModules) || bytecodeModules.length === 0) {
    throw new Error("packProtectedBundleJse 至少需要 1 个已编译的 V8 字节码模块。");
  }

  const rawAotBin = aotPayload
    ? aotPayload.rawAotBinaryBuffer || aotPayload.rawAotElfBuffer || aotPayload.rawAotPeBuffer
    : null;
  const hasEmbeddedAot = Boolean(
    aotPayload &&
      Buffer.isBuffer(rawAotBin) &&
      rawAotBin.length > 0 &&
      Number.isInteger(aotPayload.entryRva) &&
      aotPayload.entryRva > 0,
  );

  const entryStr = String((parsedManifest && parsedManifest.entry) || "_0.js");
  const modList = Array.isArray(parsedManifest && parsedManifest.modules)
    ? parsedManifest.modules.map((m) => String(m))
    : bytecodeModules.map((m) => String(m.moduleId || ""));

  const bundleSalt = crypto.randomBytes(16);
  const ctrlNonce = crypto.randomBytes(12);
  const contentKey = Buffer.from(
    crypto.hkdfSync("sha256", masterKey32, bundleSalt, JSE_HKDF_INFO, 32),
  );
  const modMasterSecret = Buffer.from(
    crypto.hkdfSync("sha256", masterKey32, bundleSalt, Buffer.from("jb-ms3", "utf8"), 32),
  );
  const fullInnerDigest = crypto.createHash("sha256").update(contentKey).digest();
  const innerTag4 = fullInnerDigest.subarray(0, 4);
  const defValMask64 = fullInnerDigest.readBigUInt64LE(8);

  const ctrlChunks = [
    innerTag4,
    encodeLengthPrefixedUtf8(entryStr),
    encodeU32LE(modList.length),
    ...modList.map((m) => encodeLengthPrefixedUtf8(m)),
    encodeBinaryPiSection(pckIntegrityManifest),
    encodeBinaryScriptMetadataSection(scriptMetadataMap, defValMask64),
    encodeU32LE(bytecodeModules.length),
  ];

  if (hasEmbeddedAot) {
    const constKeyBuf = Buffer.isBuffer(aotPayload.constUnmaskKeyBuffer) && aotPayload.constUnmaskKeyBuffer.length === 8
      ? aotPayload.constUnmaskKeyBuffer
      : Buffer.alloc(8, 0);
    const aotHeaderBuf = Buffer.alloc(20);
    aotHeaderBuf.writeUInt32LE(aotPayload.entryRva >>> 0, 0);
    aotHeaderBuf.writeUInt32LE((aotPayload.sessionSlotMask || 0) >>> 0, 4);
    constKeyBuf.copy(aotHeaderBuf, 8, 0, 8);
    aotHeaderBuf.writeUInt32LE(rawAotBin.length >>> 0, 16);
    ctrlChunks.push(aotHeaderBuf, rawAotBin);
  }

  const ctrlPlaintext = Buffer.concat(ctrlChunks);

  // Section 2: Per-module independently encrypted & non-periodically permuted code records
  let allSourcelessBytecode = true;
  const modRecordBuffers = [];
  const mkInfoBuf = Buffer.from("jb-mk3", "utf8");
  for (let idx = 0; idx < bytecodeModules.length; idx += 1) {
    const mod = bytecodeModules[idx];
    const idStr = String(mod.moduleId || "");
    const bcBuf = Buffer.isBuffer(mod.bytecode) ? mod.bytecode : Buffer.from(mod.bytecode);
    const utf16Len = Number(mod.utf16Length ?? 0);
    if (!idStr || bcBuf.length === 0 || !Number.isInteger(utf16Len) || utf16Len < 0) {
      throw new Error(`无效的加密模块条目：${idStr}`);
    }
    if (utf16Len === 0) {
      allSourcelessBytecode = false;
    }

    const modSalt = crypto.randomBytes(16);
    const modNonce = crypto.randomBytes(12);
    const modKey = Buffer.from(crypto.hkdfSync("sha256", modMasterSecret, modSalt, mkInfoBuf, 32));
    const payloadBytes = utf16Len > 0 ? scrambleV8CachedDataV3(bcBuf, modKey, idx) : Buffer.from(bcBuf);

    const metaBuf = Buffer.alloc(8);
    metaBuf.writeUInt32LE(utf16Len >>> 0, 0);
    metaBuf.writeUInt32LE(payloadBytes.length >>> 0, 4);
    const recPlain = Buffer.concat([encodeLengthPrefixedUtf8(idStr), metaBuf, payloadBytes]);

    const aad20 = Buffer.alloc(20);
    modSalt.copy(aad20, 0);
    aad20.writeUInt32LE(idx >>> 0, 16);

    const mcipher = crypto.createCipheriv("chacha20-poly1305", modKey, modNonce, { authTagLength: 16 });
    mcipher.setAAD(aad20, { plaintextLength: recPlain.length });
    const recCipher = Buffer.concat([mcipher.update(recPlain), mcipher.final()]);
    const recTag = mcipher.getAuthTag();

    const recHdr = Buffer.alloc(32);
    modSalt.copy(recHdr, 0);
    modNonce.copy(recHdr, 16);
    recHdr.writeUInt32LE(recCipher.length >>> 0, 28);
    modRecordBuffers.push(recHdr, recCipher, recTag);

    modKey.fill(0);
    payloadBytes.fill(0);
    recPlain.fill(0);
  }
  modMasterSecret.fill(0);

  let flags =
    (allSourcelessBytecode ? JSE_FLAG_V8_BYTECODE : 0) |
    (profile === "speed" ? JSE_FLAG_PROFILE_SPEED : JSE_FLAG_PROFILE_COMPACT);
  if (astObfuscated) flags |= JSE_FLAG_AST_OBFUSCATED;
  if (hasEmbeddedAot) flags |= JSE_FLAG_NATIVE_AOT;
  if (pckIntegrityManifest) flags |= JSE_FLAG_PCK_INTEGRITY;

  const plainMeta = Buffer.alloc(16);
  plainMeta.writeUInt32LE(3, 0); // format_version = 3 (segmented per-module AEAD + binary tagless metadata)
  plainMeta.writeUInt32LE(flags >>> 0, 4);
  plainMeta.writeUInt32LE(v8VersionTag >>> 0, 8);
  plainMeta.writeUInt32LE(ctrlPlaintext.length >>> 0, 12);

  const metaMaskDigest = crypto
    .createHash("sha256")
    .update(masterKey32)
    .update(bundleSalt)
    .update(JSE_META_MASK_TAG)
    .digest();

  const header = Buffer.alloc(52);
  bundleSalt.copy(header, 0); // [0..15]
  ctrlNonce.copy(header, 16);  // [16..27]
  for (let i = 0; i < 16; i += 1) {
    header[28 + i] = (plainMeta[i] ^ metaMaskDigest[i]) & 0xff; // [28..43]
  }
  const headerMac8 = crypto
    .createHmac("sha256", masterKey32)
    .update(header.subarray(0, 44))
    .digest()
    .subarray(0, 8);
  headerMac8.copy(header, 44); // [44..51]

  const cipher = crypto.createCipheriv("chacha20-poly1305", contentKey, ctrlNonce, { authTagLength: 16 });
  cipher.setAAD(header, { plaintextLength: ctrlPlaintext.length });
  const ctrlCiphertext = Buffer.concat([cipher.update(ctrlPlaintext), cipher.final()]);
  const ctrlAuthTag = cipher.getAuthTag();

  contentKey.fill(0);
  plainMeta.fill(0);
  metaMaskDigest.fill(0);
  fullInnerDigest.fill(0);
  ctrlPlaintext.fill(0);

  return Buffer.concat([header, ctrlCiphertext, ctrlAuthTag, ...modRecordBuffers]);
}

function escapeNonAsciiJsSource(jsSource) {
  let out = "";
  for (let i = 0; i < jsSource.length; i += 1) {
    const code = jsSource.charCodeAt(i);
    if (code < 0x80) {
      out += jsSource[i];
    } else {
      out += "\\u" + code.toString(16).padStart(4, "0");
    }
  }
  return out;
}

function resolveGodotEditorExecutable(explicitGodotBin, repoRoot) {
  const candidates = [
    explicitGodotBin,
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    process.env.GODOT_BIN,
    process.env.GODOT_WINDOWS_EDITOR,
    repoRoot ? path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64_console.exe") : "",
    repoRoot ? path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe") : "",
    "D:/Godot_v4.6.2/Godot_v4.6.2-stable_win64_console.exe",
    "D:/Godot_v4.6.2/Godot_v4.6.2-stable_win64.exe",
    repoRoot ? path.join(repoRoot, ".tools/godot-4.6.2-stable/Godot_v4.6.2-stable_win64_console.exe") : "",
    repoRoot ? path.join(repoRoot, ".tools/godot-4.6.2-stable/Godot_v4.6.2-stable_win64.exe") : "",
    repoRoot ? path.join(repoRoot, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe") : "",
    "D:/soft/Godot_v4.6.2-stable_win64/Godot_v4.6.2-stable_win64_console.exe",
    "D:/soft/Godot_v4.6.2-stable_win64/Godot_v4.6.2-stable_win64.exe",
    "godot",
  ].filter(Boolean);
  for (const cand of candidates) {
    if (cand === "godot" || fs.existsSync(cand)) {
      return cand;
    }
  }
  throw new Error("未找到 Godot 4.6.2 可执行文件，请通过 --godot 或 GODOTTSX_OFFICIAL_GODOT_BIN 指定路径。");
}

function resolveWindowsReleaseTemplateExe(explicitTemplateExe, repoRoot) {
  const appData = process.env.APPDATA || "";
  const candidates = [
    explicitTemplateExe,
    process.env.GODOTTSX_WINDOWS_RELEASE_TEMPLATE,
    appData ? path.join(appData, "Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe") : "",
    repoRoot ? path.join(repoRoot, ".tools/godot-export-templates/4.6.2.stable/windows_release_x86_64.exe") : "",
    repoRoot ? path.join(repoRoot, ".tools/export_templates/4.6.2.stable/windows_release_x86_64.exe") : "",
  ].filter(Boolean);
  for (const cand of candidates) {
    if (fs.existsSync(cand)) {
      return cand;
    }
  }
  throw new Error("未找到官方 Godot 4.6.2 windows_release_x86_64.exe 导出模板，请安装官方导出模板或通过 --template 指定。");
}

function resolveWindowsCompilerDllPath(repoRoot, projectDir, profile) {
  const candidates = profile === "speed"
    ? [
        repoRoot ? path.join(repoRoot, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll") : "",
        path.join(projectDir, "addons/godottsx_runtime/bin/windows/release-v8-speed/godottsx_runtime.dll"),
        path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
      ]
    : [
        repoRoot ? path.join(repoRoot, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll") : "",
        path.join(projectDir, "addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"),
        path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
      ];
  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) {
      return cand;
    }
  }
  throw new Error(`未找到用于离线编译 V8 字节码的 ${profile} 开发态 godottsx_runtime.dll。`);
}

function resolveWindowsShippingDllPath(repoRoot, projectDir, profile) {
  const candidates = profile === "speed"
    ? [
        repoRoot ? path.join(repoRoot, ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll") : "",
        path.join(projectDir, "addons/godottsx_runtime/bin/windows/shipping/speed/godottsx_runtime.dll"),
      ]
    : [
        repoRoot ? path.join(repoRoot, ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll") : "",
        path.join(projectDir, "addons/godottsx_runtime/bin/windows/shipping/compact/godottsx_runtime.dll"),
      ];
  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) {
      return cand;
    }
  }
  throw new Error(`未找到未烙印的 Windows ${profile} shipping godottsx_runtime.dll；请先运行 npm run build:native-runtime-windows-shipping-v8。`);
}

function compileBytecodeAndMetadataViaGodot({
  godotBin,
  compilerDllPath,
  modulesToCompile,
  tsFilesToInspect,
  workParentDir,
}) {
  const baseTempParent = workParentDir || process.cwd();
  fs.mkdirSync(baseTempParent, { recursive: true });
  const tempRoot = fs.mkdtempSync(path.join(baseTempParent, "v8bc-"));
  try {
    const binDir = path.join(tempRoot, "addons/godottsx_runtime/bin/windows/release");
    fs.mkdirSync(binDir, { recursive: true });
    fs.copyFileSync(compilerDllPath, path.join(binDir, "godottsx_runtime.dll"));

    fs.writeFileSync(
      path.join(tempRoot, "addons/godottsx_runtime/godottsx_runtime.gdextension"),
      [
        "[configuration]",
        'entry_symbol = "godottsx_runtime_library_init"',
        'compatibility_minimum = "4.3"',
        "reloadable = false",
        "",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        "",
      ].join("\n"),
      "utf8",
    );

    fs.mkdirSync(path.join(tempRoot, ".godot"), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, ".godot/extension_list.cfg"),
      "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
      "utf8",
    );

    fs.writeFileSync(
      path.join(tempRoot, "project.godot"),
      [
        "; Engine configuration file.",
        "config_version=5",
        "",
        "[application]",
        'config/name="GodotTSXBytecodeCompiler"',
        "",
      ].join("\n"),
      "utf8",
    );

    // Stage module sources and .ts files inside tempRoot so Godot reads via res:// cleanly
    const jobSpec = {
      modules: [],
      tsScripts: [],
    };
    modulesToCompile.forEach((mod, idx) => {
      const rel = `staged_modules/m_${idx}.js`;
      const abs = path.join(tempRoot, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, escapeNonAsciiJsSource(mod.source), "utf8");
      jobSpec.modules.push({ moduleId: mod.moduleId, stagedResPath: `res://${rel}` });
    });

    tsFilesToInspect.forEach((tsFile) => {
      const rel = tsFile.relPath.replace(/\\/g, "/");
      const abs = path.join(tempRoot, "staged_ts", rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.copyFileSync(tsFile.absPath, abs);
      jobSpec.tsScripts.push({
        resPath: tsFile.resPath,
        stagedResPath: `res://staged_ts/${rel}`,
      });
    });

    fs.writeFileSync(path.join(tempRoot, "job.json"), JSON.stringify(jobSpec, null, 2), "utf8");

    fs.writeFileSync(
      path.join(tempRoot, "compile_job.gd"),
      [
        "extends SceneTree",
        "",
        "func _init() -> void:",
        '\tvar jf := FileAccess.open("res://job.json", FileAccess.READ)',
        "\tif jf == null:",
        '\t\tprinterr("job_json_missing")',
        "\t\tquit(2)",
        "\t\treturn",
        "\tvar job: Dictionary = JSON.parse_string(jf.get_as_text())",
        '\tif not ClassDB.class_exists("GodotTSXRuntime"):',
        '\t\tprinterr("godottsx_runtime_extension_not_loaded")',
        "\t\tquit(3)",
        "\t\treturn",
        '\tvar rt: Object = ClassDB.instantiate("GodotTSXRuntime")',
        '\tif not rt.has_method("compile_v8_module_bytecode"):',
        '\t\tprinterr("compile_v8_module_bytecode_missing")',
        "\t\tquit(4)",
        "\t\treturn",
        '\trt.call("initialize_runtime", {"requestedEngine": "v8"})',
        '\tvar version_tag: int = int(rt.call("get_v8_cached_data_version_tag"))',
        "\tvar out_modules := []",
        "\tvar idx := 0",
        '\tfor item in job.get("modules", []):',
        '\t\tvar mf := FileAccess.open(String(item["stagedResPath"]), FileAccess.READ)',
        "\t\tvar src := mf.get_as_text()",
        '\t\tvar res: Dictionary = rt.call("compile_v8_module_bytecode", src, String(item["moduleId"]))',
        '\t\tif not bool(res.get("ok", false)):',
        '\t\t\tprinterr("bytecode_compile_failed:" + JSON.stringify(res))',
        "\t\t\trt.call(\"dispose_runtime\")",
        "\t\t\trt.free()",
        "\t\t\tquit(5)",
        "\t\t\treturn",
        '\t\tvar bc_rel := "out_bc_" + str(idx) + ".bin"',
        '\t\tvar bf := FileAccess.open("res://" + bc_rel, FileAccess.WRITE)',
        '\t\tbf.store_buffer(res["bytecode"])',
        "\t\tbf.close()",
        "\t\tout_modules.append({",
        '\t\t\t"moduleId": String(item["moduleId"]),',
        '\t\t\t"utf16Length": int(res["utf16Length"]),',
        '\t\t\t"bytecodeFile": bc_rel',
        "\t\t})",
        "\t\tidx += 1",
        "\tvar out_meta := {}",
        '\tfor ts_item in job.get("tsScripts", []):',
        '\t\tvar script_res: Resource = ResourceLoader.load(String(ts_item["stagedResPath"]), "Script", ResourceLoader.CACHE_MODE_IGNORE)',
        '\t\tif script_res != null and script_res.has_method("export_protected_metadata_dictionary"):',
        '\t\t\tvar mdict: Dictionary = script_res.call("export_protected_metadata_dictionary")',
        '\t\t\tif not String(mdict.get("className", "")).is_empty():',
        '\t\t\t\tout_meta[String(ts_item["resPath"])] = mdict',
        '\tvar result_json := {',
        '\t\t"ok": true,',
        '\t\t"versionTag": version_tag,',
        '\t\t"modules": out_modules,',
        '\t\t"scriptMetadata": out_meta',
        "\t}",
        '\tvar out_f := FileAccess.open("res://result.json", FileAccess.WRITE)',
        "\tout_f.store_string(JSON.stringify(result_json))",
        "\tout_f.close()",
        '\trt.call("dispose_runtime")',
        "\trt.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
      "utf8",
    );

    const runRes = childProcess.spawnSync(
      godotBin,
      ["--headless", "--path", tempRoot, "--script", "res://compile_job.gd"],
      {
        env: {
          ...process.env,
          GODOTTSX_V8_BYTECODE_MODE: "1",
        },
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
      },
    );

    if (runRes.error) {
      throw runRes.error;
    }
    if (runRes.status !== 0) {
      throw new Error(
        `离线 V8 字节码编译进程退出码=${runRes.status}\nSTDOUT:\n${runRes.stdout || ""}\nSTDERR:\n${runRes.stderr || ""}`,
      );
    }

    const resultPath = path.join(tempRoot, "result.json");
    if (!fs.existsSync(resultPath)) {
      throw new Error(`离线 V8 字节码编译未产出 result.json\n${runRes.stdout || ""}\n${runRes.stderr || ""}`);
    }
    const parsed = JSON.parse(fs.readFileSync(resultPath, "utf8"));
    const bytecodeModules = parsed.modules.map((m) => ({
      moduleId: m.moduleId,
      utf16Length: m.utf16Length,
      bytecode: fs.readFileSync(path.join(tempRoot, m.bytecodeFile)),
    }));
    return {
      v8VersionTag: parsed.versionTag >>> 0,
      bytecodeModules,
      scriptMetadataMap: parsed.scriptMetadata || {},
    };
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

module.exports = {
  PROTECTED_STUB_MAGIC,
  STEALTH_RUNTIME_DLL_NAME,
  STEALTH_GDEXT_ENTRY_SYMBOL,
  STEALTH_GDEXT_RES_PATH,
  STEALTH_ARCHIVE_RES_PATH,
  STEALTH_RUNTIME_NODE_CLASS,
  SLOT_LOCATOR_MAGIC,
  SHARD_LOCATOR_MAGICS,
  JSE_FLAG_V8_BYTECODE,
  JSE_FLAG_PROFILE_SPEED,
  JSE_FLAG_PROFILE_COMPACT,
  JSE_FLAG_AST_OBFUSCATED,
  JSE_FLAG_NATIVE_AOT,
  JSE_FLAG_PCK_INTEGRITY,
  wbDeriveShardMask,
  computePeTextSectionInfo,
  computeElfRxSegmentInfo,
  getDefaultUnstampedMasterKey,
  ensureProjectReleaseKey,
  stampShippingDllKey,
  stampShippingElfKey,
  packProtectedBundleJse,
  scrambleV8CachedDataV3,
  unscrambleV8CachedDataV3,
  escapeNonAsciiJsSource,
  resolveGodotEditorExecutable,
  resolveWindowsReleaseTemplateExe,
  resolveWindowsCompilerDllPath,
  resolveWindowsShippingDllPath,
  compileBytecodeAndMetadataViaGodot,
};
