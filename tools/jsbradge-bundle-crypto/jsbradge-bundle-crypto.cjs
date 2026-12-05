"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const PROTECTED_STUB_MAGIC = "JSBPSTUB1\n";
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
      Buffer.from("jsbradge-project-key-v1", "utf8"),
      Buffer.from("master-key", "utf8"),
      32,
    ),
  );
}

function ensureProjectReleaseKey(projectDir, explicitKey) {
  const fromArg = explicitKey || process.env.JSBRADGE_RELEASE_KEY || "";
  if (String(fromArg).trim()) {
    return {
      key: deriveKeyFromInput(fromArg),
      source: explicitKey ? "cli-option" : "env:JSBRADGE_RELEASE_KEY",
      keyFilePath: null,
    };
  }

  const jsbradgeHiddenDir = path.join(projectDir, ".jsbradge");
  fs.mkdirSync(jsbradgeHiddenDir, { recursive: true });
  const gdignorePath = path.join(jsbradgeHiddenDir, ".gdignore");
  if (!fs.existsSync(gdignorePath)) {
    fs.writeFileSync(gdignorePath, "", "utf8");
  }

  const keyFilePath = path.join(jsbradgeHiddenDir, "windows-release.key");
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
        `无法在目标 shipping DLL 中唯一定位白盒密钥分片 #${s}（命中数=${matches.length}）；请确认输入为未烙印的原始 v3 shipping jsbradge_runtime.dll。`,
      );
    }
    offsets.push(matches[0]);
  }
  return offsets;
}

function stampShippingDllKey(srcDllBuffer, masterKey32) {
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

function encodeLengthPrefixedBuffer(buf) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(buf.length >>> 0, 0);
  return Buffer.concat([lenBuf, buf]);
}

function encodeLengthPrefixedUtf8(str) {
  return encodeLengthPrefixedBuffer(Buffer.from(String(str || ""), "utf8"));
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

  const hasEmbeddedAot = Boolean(
    aotPayload &&
      Buffer.isBuffer(aotPayload.rawAotPeBuffer) &&
      aotPayload.rawAotPeBuffer.length > 0 &&
      Number.isInteger(aotPayload.entryRva) &&
      aotPayload.entryRva > 0,
  );

  const sanitizedManifest = {
    ...parsedManifest,
    name: "app",
    buildMode: "protected-v8-bytecode-v2",
    scripts: [],
    sourceMaps: [],
  };
  delete sanitizedManifest.bundleBaseUrl;
  delete sanitizedManifest._af;
  delete sanitizedManifest._ah;
  if (pckIntegrityManifest && typeof pckIntegrityManifest === "object") {
    sanitizedManifest._pi = pckIntegrityManifest;
  }

  const bundleSalt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const contentKey = Buffer.from(
    crypto.hkdfSync("sha256", masterKey32, bundleSalt, JSE_HKDF_INFO, 32),
  );
  const innerTag4 = crypto.createHash("sha256").update(contentKey).digest().subarray(0, 4);

  const chunks = [
    innerTag4,
    encodeLengthPrefixedUtf8(JSON.stringify(sanitizedManifest)),
    encodeLengthPrefixedUtf8(JSON.stringify(scriptMetadataMap || {})),
  ];

  const modCountBuf = Buffer.alloc(4);
  modCountBuf.writeUInt32LE(bytecodeModules.length >>> 0, 0);
  chunks.push(modCountBuf);

  for (const mod of bytecodeModules) {
    const idStr = String(mod.moduleId || "");
    const bcBuf = Buffer.isBuffer(mod.bytecode) ? mod.bytecode : Buffer.from(mod.bytecode);
    const utf16Len = Number(mod.utf16Length);
    if (!idStr || bcBuf.length === 0 || !Number.isInteger(utf16Len) || utf16Len <= 0) {
      throw new Error(`无效的字节码模块条目：${idStr}`);
    }
    const metaBuf = Buffer.alloc(8);
    metaBuf.writeUInt32LE(utf16Len >>> 0, 0);
    metaBuf.writeUInt32LE(bcBuf.length >>> 0, 4);
    chunks.push(encodeLengthPrefixedUtf8(idStr), metaBuf, bcBuf);
  }

  if (hasEmbeddedAot) {
    const constKeyBuf = Buffer.isBuffer(aotPayload.constUnmaskKeyBuffer) && aotPayload.constUnmaskKeyBuffer.length === 8
      ? aotPayload.constUnmaskKeyBuffer
      : Buffer.alloc(8, 0);
    const aotHeaderBuf = Buffer.alloc(20);
    aotHeaderBuf.writeUInt32LE(aotPayload.entryRva >>> 0, 0);
    aotHeaderBuf.writeUInt32LE((aotPayload.sessionSlotMask || 0) >>> 0, 4);
    constKeyBuf.copy(aotHeaderBuf, 8, 0, 8);
    aotHeaderBuf.writeUInt32LE(aotPayload.rawAotPeBuffer.length >>> 0, 16);
    chunks.push(aotHeaderBuf, aotPayload.rawAotPeBuffer);
  }

  const innerPlaintext = Buffer.concat(chunks);

  let flags =
    JSE_FLAG_V8_BYTECODE |
    (profile === "speed" ? JSE_FLAG_PROFILE_SPEED : JSE_FLAG_PROFILE_COMPACT);
  if (astObfuscated) flags |= JSE_FLAG_AST_OBFUSCATED;
  if (hasEmbeddedAot) flags |= JSE_FLAG_NATIVE_AOT;
  if (pckIntegrityManifest) flags |= JSE_FLAG_PCK_INTEGRITY;

  const plainMeta = Buffer.alloc(16);
  plainMeta.writeUInt32LE(2, 0); // format_version = 2 (headerless high-entropy container)
  plainMeta.writeUInt32LE(flags >>> 0, 4);
  plainMeta.writeUInt32LE(v8VersionTag >>> 0, 8);
  plainMeta.writeUInt32LE(innerPlaintext.length >>> 0, 12);

  const metaMaskDigest = crypto
    .createHash("sha256")
    .update(masterKey32)
    .update(bundleSalt)
    .update(JSE_META_MASK_TAG)
    .digest();

  const header = Buffer.alloc(52);
  bundleSalt.copy(header, 0); // [0..15]
  nonce.copy(header, 16);     // [16..27]
  for (let i = 0; i < 16; i += 1) {
    header[28 + i] = (plainMeta[i] ^ metaMaskDigest[i]) & 0xff; // [28..43]
  }
  const headerMac8 = crypto
    .createHmac("sha256", masterKey32)
    .update(header.subarray(0, 44))
    .digest()
    .subarray(0, 8);
  headerMac8.copy(header, 44); // [44..51]

  const cipher = crypto.createCipheriv("chacha20-poly1305", contentKey, nonce, { authTagLength: 16 });
  cipher.setAAD(header, { plaintextLength: innerPlaintext.length });
  const ciphertext = Buffer.concat([cipher.update(innerPlaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  contentKey.fill(0);
  plainMeta.fill(0);
  metaMaskDigest.fill(0);
  innerPlaintext.fill(0);

  return Buffer.concat([header, ciphertext, authTag]);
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
    process.env.JSBRADGE_OFFICIAL_GODOT_BIN,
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
  throw new Error("未找到 Godot 4.6.2 可执行文件，请通过 --godot 或 JSBRADGE_OFFICIAL_GODOT_BIN 指定路径。");
}

function resolveWindowsReleaseTemplateExe(explicitTemplateExe, repoRoot) {
  const appData = process.env.APPDATA || "";
  const candidates = [
    explicitTemplateExe,
    process.env.JSBRADGE_WINDOWS_RELEASE_TEMPLATE,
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
        repoRoot ? path.join(repoRoot, ".generated-checks/native-runtime-speed/windows/release-v8-speed/jsbradge_runtime.dll") : "",
        path.join(projectDir, "addons/jsbradge_runtime/bin/windows/release-v8-speed/jsbradge_runtime.dll"),
        path.join(projectDir, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"),
      ]
    : [
        repoRoot ? path.join(repoRoot, "godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll") : "",
        path.join(projectDir, "addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"),
        path.join(projectDir, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"),
      ];
  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) {
      return cand;
    }
  }
  throw new Error(`未找到用于离线编译 V8 字节码的 ${profile} 开发态 jsbradge_runtime.dll。`);
}

function resolveWindowsShippingDllPath(repoRoot, projectDir, profile) {
  const candidates = profile === "speed"
    ? [
        repoRoot ? path.join(repoRoot, ".generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/jsbradge_runtime.dll") : "",
        path.join(projectDir, "addons/jsbradge_runtime/bin/windows/shipping/speed/jsbradge_runtime.dll"),
      ]
    : [
        repoRoot ? path.join(repoRoot, ".generated-checks/native-runtime-shipping/windows/release-v8-shipping/jsbradge_runtime.dll") : "",
        path.join(projectDir, "addons/jsbradge_runtime/bin/windows/shipping/compact/jsbradge_runtime.dll"),
      ];
  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) {
      return cand;
    }
  }
  throw new Error(`未找到未烙印的 Windows ${profile} shipping jsbradge_runtime.dll；请先运行 npm run build:native-runtime-windows-shipping-v8。`);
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
    const binDir = path.join(tempRoot, "addons/jsbradge_runtime/bin/windows/release");
    fs.mkdirSync(binDir, { recursive: true });
    fs.copyFileSync(compilerDllPath, path.join(binDir, "jsbradge_runtime.dll"));

    fs.writeFileSync(
      path.join(tempRoot, "addons/jsbradge_runtime/jsbradge_runtime.gdextension"),
      [
        "[configuration]",
        'entry_symbol = "jsbradge_runtime_library_init"',
        'compatibility_minimum = "4.3"',
        "reloadable = false",
        "",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        'windows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        'windows.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        "",
      ].join("\n"),
      "utf8",
    );

    fs.mkdirSync(path.join(tempRoot, ".godot"), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, ".godot/extension_list.cfg"),
      "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n",
      "utf8",
    );

    fs.writeFileSync(
      path.join(tempRoot, "project.godot"),
      [
        "; Engine configuration file.",
        "config_version=5",
        "",
        "[application]",
        'config/name="JsBradgeBytecodeCompiler"',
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
        '\tif not ClassDB.class_exists("JsBradgeRuntime"):',
        '\t\tprinterr("jsbradge_runtime_extension_not_loaded")',
        "\t\tquit(3)",
        "\t\treturn",
        '\tvar rt: Object = ClassDB.instantiate("JsBradgeRuntime")',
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
          JSBRADGE_V8_BYTECODE_MODE: "1",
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
  getDefaultUnstampedMasterKey,
  ensureProjectReleaseKey,
  stampShippingDllKey,
  packProtectedBundleJse,
  escapeNonAsciiJsSource,
  resolveGodotEditorExecutable,
  resolveWindowsReleaseTemplateExe,
  resolveWindowsCompilerDllPath,
  resolveWindowsShippingDllPath,
  compileBytecodeAndMetadataViaGodot,
};
