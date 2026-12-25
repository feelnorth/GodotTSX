#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {
  ED25519_PUBKEY_SLOT_MAGIC,
  JSE_ED25519_PAK_DOMAIN,
  JSE_FLAG_ED25519_SIGNED,
  JSE_FLAG_MONOLITHIC_CPP20,
  JSE_FLAG_NATIVE_AOT,
  SHARD_LOCATOR_MAGICS,
  SLOT_LOCATOR_MAGIC,
  STEALTH_ARCHIVE_RES_PATH,
  STEALTH_GDEXT_ENTRY_SYMBOL,
  STEALTH_RUNTIME_DLL_NAME,
  STEALTH_RUNTIME_NODE_CLASS,
  VM_SLOT_LOCATOR_MAGIC,
  computePeTextSectionInfo,
  ed25519KeyPairFromSeed32,
  ensureProjectEd25519SigningKey,
  packProtectedBundleJse,
  resolveGodotEditorExecutable,
  resolveWindowsCompilerDllPath,
  resolveWindowsReleaseTemplateExe,
  resolveWindowsShippingDllPath,
  signHotpatchClassOverrides,
  stampShippingDllKey,
  unscrambleV8CachedDataV4,
  unwrapGtxVmProgramImage,
  wbDeriveShardMaskViaVm,
} = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
const { compileProjectAotNativeDll } = require("../tools/godottsx-aot/compile-ts-aot.cjs");
const { captureCompilerEvidence, verifyTextOperands } = require("./helpers/aot-msvc-operands.cjs");
const {
  runBundleOnce,
  runExportWindows,
  syncBinariesAndEditor,
} = require("../tools/godottsx-cli/godottsx-cli.cjs");

const SECRET_LITERAL = "SUPER_SECRET_VAULT_SALT_99887766_DO_NOT_LEAK";
const SECRET_METHOD_IDENTIFIER = "computeInternalSecretChecksumAlpha";
const AOT_SECRET_PEPPER = "AOT_CROWN_JEWEL_PEPPER_2026_X99";
const AOT_EXPORT_FN_DAMAGE = "computeArmorMitigatedDamage";
const AOT_EXPORT_FN_SIG = "signAuthoritativeBattlePacket";

function linkOrCopyFile(src, dst) {
  try {
    fs.linkSync(src, dst);
  } catch {
    fs.copyFileSync(src, dst);
  }
}

function checkTcpPortRefused(port, host = "127.0.0.1", timeoutMs = 600) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (connected) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(!connected);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.once("timeout", () => done(false));
    socket.connect(port, host);
  });
}

function extractPckEntries(pckBuf) {
  assert.equal(pckBuf.subarray(0, 4).toString("ascii"), "GDPC", "Invalid PCK magic");
  const packVersion = pckBuf.readUInt32LE(4);
  const packFlags = pckBuf.readUInt32LE(20);
  const fileBase = Number(pckBuf.readBigUInt64LE(24));
  let cursor = 0;
  if (packVersion >= 3) {
    cursor = Number(pckBuf.readBigUInt64LE(32));
  } else {
    cursor = 24 + 8 + 64;
  }
  const relBase = (packFlags & 2) !== 0 ? fileBase : 0;
  const effectiveBase = packVersion >= 3 ? fileBase : relBase;

  const fileCount = pckBuf.readUInt32LE(cursor);
  cursor += 4;
  const entries = new Map();
  for (let i = 0; i < fileCount; i += 1) {
    const pathLen = pckBuf.readUInt32LE(cursor);
    cursor += 4;
    const rawPath = pckBuf
      .subarray(cursor, cursor + pathLen)
      .toString("utf8")
      .replace(/\0+$/g, "")
      .replace(/^res:\/\//, "");
    cursor += pathLen;
    const ofs = Number(pckBuf.readBigUInt64LE(cursor));
    cursor += 8;
    const size = Number(pckBuf.readBigUInt64LE(cursor));
    cursor += 8;
    cursor += 16; // md5
    cursor += 4;  // flags
    const absOffset = effectiveBase + ofs;
    entries.set(rawPath, {
      absOffset,
      size,
      bytes: Buffer.from(pckBuf.subarray(absOffset, absOffset + size)),
    });
  }
  return entries;
}

function writeGodotPckV3(entriesMap) {
  const fileBase = 128;
  const sortedKeys = Array.from(entriesMap.keys()).sort();
  const dataChunks = [];
  const dirChunks = [];

  const countBuf = Buffer.alloc(4);
  countBuf.writeUInt32LE(sortedKeys.length >>> 0, 0);
  dirChunks.push(countBuf);

  let currentRelOffset = 0;
  for (const relKey of sortedKeys) {
    const cleanRel = String(relKey).replace(/^res:\/\//, "");
    const item = entriesMap.get(relKey);
    const fileBytes = Buffer.isBuffer(item) ? item : Buffer.from(item.bytes);

    const padData = (32 - (fileBytes.length % 32)) % 32;
    const relOffset = currentRelOffset;
    dataChunks.push(fileBytes);
    if (padData > 0) {
      dataChunks.push(Buffer.alloc(padData, 0));
    }
    currentRelOffset += fileBytes.length + padData;

    const rawPathBytes = Buffer.from(cleanRel, "utf8");
    const padPath = 4 - (rawPathBytes.length % 4);
    const paddedPathLen = rawPathBytes.length + padPath;

    const entryMeta = Buffer.alloc(4 + paddedPathLen + 8 + 8 + 16 + 4, 0);
    entryMeta.writeUInt32LE(paddedPathLen >>> 0, 0);
    rawPathBytes.copy(entryMeta, 4);
    entryMeta.writeBigUInt64LE(BigInt(relOffset), 4 + paddedPathLen);
    entryMeta.writeBigUInt64LE(BigInt(fileBytes.length), 4 + paddedPathLen + 8);
    const md5 = crypto.createHash("md5").update(fileBytes).digest();
    md5.copy(entryMeta, 4 + paddedPathLen + 16);
    entryMeta.writeUInt32LE(0, 4 + paddedPathLen + 32);
    dirChunks.push(entryMeta);
  }

  const dirOffset = fileBase + currentRelOffset;
  const header = Buffer.alloc(fileBase, 0);
  header.write("GDPC", 0, 4, "ascii");
  header.writeUInt32LE(3, 4); // pack_version = 3
  header.writeUInt32LE(4, 8); // Godot 4.6.2
  header.writeUInt32LE(6, 12);
  header.writeUInt32LE(2, 16);
  header.writeUInt32LE(2, 20); // PACK_REL_FILEBASE
  header.writeBigUInt64LE(BigInt(fileBase), 24);
  header.writeBigUInt64LE(BigInt(dirOffset), 32);

  return Buffer.concat([header, ...dataChunks, ...dirChunks]);
}

function parsePeExportsAndDebugInfo(peBuf) {
  assert.equal(peBuf.readUInt16LE(0), 0x5a4d, "Invalid MZ header");
  const pe = peBuf.readUInt32LE(0x3c);
  assert.equal(peBuf.readUInt32LE(pe), 0x00004550, "Invalid PE signature");
  const nSec = peBuf.readUInt16LE(pe + 6);
  const optSz = peBuf.readUInt16LE(pe + 20);
  const optOff = pe + 24;
  assert.equal(peBuf.readUInt16LE(optOff), 0x020b, "Expected PE32+ image");

  const imgBase = peBuf.readBigUInt64LE(optOff + 24);
  const expRva = peBuf.readUInt32LE(optOff + 112);
  const expSz = peBuf.readUInt32LE(optOff + 116);
  const impRva = peBuf.readUInt32LE(optOff + 120);
  const impSz = peBuf.readUInt32LE(optOff + 124);
  const pdataRva = peBuf.readUInt32LE(optOff + 136);
  const pdataSz = peBuf.readUInt32LE(optOff + 140);
  const dbgRva = peBuf.readUInt32LE(optOff + 160);
  const dbgSz = peBuf.readUInt32LE(optOff + 164);

  const secs = [];
  for (let i = 0; i < nSec; i += 1) {
    const o = optOff + optSz + i * 40;
    secs.push({
      name: peBuf.subarray(o, o + 8).toString("ascii").replace(/\0+$/g, ""),
      va: peBuf.readUInt32LE(o + 12),
      vs: peBuf.readUInt32LE(o + 8),
      raw: peBuf.readUInt32LE(o + 20),
      rs: peBuf.readUInt32LE(o + 16),
    });
  }
  const rvaToOff = (r) => {
    const s = secs.find((x) => r >= x.va && r < x.va + Math.max(x.vs, x.rs));
    return s ? s.raw + (r - s.va) : -1;
  };

  const exports = [];
  if (expRva !== 0 && expSz >= 40) {
    const eo = rvaToOff(expRva);
    const nNames = peBuf.readUInt32LE(eo + 24);
    const namesRva = peBuf.readUInt32LE(eo + 32);
    const no = rvaToOff(namesRva);
    for (let i = 0; i < nNames; i += 1) {
      const sr = rvaToOff(peBuf.readUInt32LE(no + i * 4));
      let end = sr;
      while (end < peBuf.length && peBuf[end] !== 0) end += 1;
      exports.push(peBuf.subarray(sr, end).toString("utf8"));
    }
  }
  return {
    imgBase,
    exports,
    impRva,
    impSz,
    pdataRva,
    pdataSz,
    dbgRva,
    dbgSz,
    sections: secs,
    hasPdb: peBuf.includes(Buffer.from(".pdb", "ascii")),
  };
}

function recomputePeChecksumForTest(peBuffer) {
  const peOffset = peBuffer.readUInt32LE(0x3c);
  const checksumOffset = peOffset + 24 + 64;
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

function computeShannonEntropy(buf) {
  if (!buf || buf.length === 0) return 0;
  const counts = new Uint32Array(256);
  for (let i = 0; i < buf.length; i += 1) counts[buf[i]] += 1;
  let entropy = 0;
  const n = buf.length;
  for (let i = 0; i < 256; i += 1) {
    if (counts[i] === 0) continue;
    const p = counts[i] / n;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function whiteboxDecryptAndParseJse(jseBuf, masterKey32, expectedEd25519PubKeyObj = null) {
  const bundleSalt = jseBuf.subarray(0, 16);
  const nonce = jseBuf.subarray(16, 28);
  const maskedMeta = jseBuf.subarray(28, 44);
  const headerMac8 = jseBuf.subarray(44, 52);

  const expectedHdrMac = crypto.createHmac("sha256", masterKey32).update(jseBuf.subarray(0, 44)).digest().subarray(0, 8);
  assert.equal(headerMac8.equals(expectedHdrMac), true, "Whitebox header MAC mismatch");

  const metaMask = crypto.createHash("sha256").update(masterKey32).update(bundleSalt).update(Buffer.from("jb-m2", "utf8")).digest();
  const plainMeta = Buffer.alloc(16);
  for (let i = 0; i < 16; i += 1) plainMeta[i] = maskedMeta[i] ^ metaMask[i];

  const version = plainMeta.readUInt32LE(0);
  const flags = plainMeta.readUInt32LE(4);
  const v8VersionTag = plainMeta.readUInt32LE(8);
  const ctrlCipherLen = plainMeta.readUInt32LE(12);
  assert.equal(version, 4, "Expected format_version === 4 segmented per-module AEAD + polymorphic micro-VM container");

  let effectiveLen = jseBuf.length;
  let ed25519Sig64 = null;
  if ((flags & JSE_FLAG_ED25519_SIGNED) !== 0) {
    assert.ok(jseBuf.length > 68 + 64, "Ed25519-signed .jse truncated");
    effectiveLen = jseBuf.length - 64;
    ed25519Sig64 = Buffer.from(jseBuf.subarray(effectiveLen));
    if (expectedEd25519PubKeyObj) {
      const signedMsg = Buffer.concat([JSE_ED25519_PAK_DOMAIN, jseBuf.subarray(0, effectiveLen)]);
      assert.equal(
        crypto.verify(null, signedMsg, expectedEd25519PubKeyObj, ed25519Sig64),
        true,
        "Ed25519 offline asymmetric .jse signature verification failed",
      );
    }
  }

  const contentKey = Buffer.from(crypto.hkdfSync("sha256", masterKey32, bundleSalt, Buffer.from("jb-c2", "utf8"), 32));
  const fullInnerDigest = crypto.createHash("sha256").update(contentKey).digest();
  const defValMask64 = fullInnerDigest.readBigUInt64LE(8);

  const decipher = crypto.createDecipheriv("chacha20-poly1305", contentKey, nonce, { authTagLength: 16 });
  decipher.setAAD(jseBuf.subarray(0, 52), { plaintextLength: ctrlCipherLen });
  decipher.setAuthTag(jseBuf.subarray(52 + ctrlCipherLen, 68 + ctrlCipherLen));
  const ctrlPlain = Buffer.concat([decipher.update(jseBuf.subarray(52, 52 + ctrlCipherLen)), decipher.final()]);
  assert.equal(ctrlPlain.subarray(0, 4).equals(fullInnerDigest.subarray(0, 4)), true, "Inner tag mismatch");

  let cur = 4;
  assert.ok(cur + 768 <= ctrlPlain.length, "Control envelope missing 768-byte polymorphic micro-VM image");
  const uvmRawImage = Buffer.from(ctrlPlain.subarray(cur, cur + 768));
  cur += 768;
  const readU32 = () => {
    const v = ctrlPlain.readUInt32LE(cur);
    cur += 4;
    return v;
  };
  const readStr = () => {
    const len = readU32();
    const s = ctrlPlain.subarray(cur, cur + len).toString("utf8");
    cur += len;
    return s;
  };

  const entry = readStr();
  const modListCount = readU32();
  const modList = [];
  for (let i = 0; i < modListCount; i += 1) modList.push(readStr());

  let pi = null;
  const hasPi = ctrlPlain[cur++];
  if (hasPi === 1) {
    const strict = ctrlPlain[cur++] !== 0;
    const ms = readStr();
    const hasEh = ctrlPlain[cur++];
    let eh;
    if (hasEh === 1) {
      eh = ctrlPlain.subarray(cur, cur + 32).toString("hex");
      cur += 32;
    }
    const alCount = readU32();
    const al = {};
    for (let i = 0; i < alCount; i += 1) {
      const k = readStr();
      al[k] = readStr();
    }
    const sets = {};
    for (const sk of ["gd", "sc", "rf"]) {
      const scnt = readU32();
      sets[sk] = {};
      for (let i = 0; i < scnt; i += 1) sets[sk][readStr()] = 1;
    }
    const dlCount = readU32();
    const dl = {};
    for (let i = 0; i < dlCount; i += 1) {
      const dname = readStr();
      dl[dname] = ctrlPlain.subarray(cur, cur + 32).toString("hex");
      cur += 32;
    }
    const fhCount = readU32();
    const fh = {};
    for (let i = 0; i < fhCount; i += 1) {
      const rpath = readStr();
      fh[rpath] = ctrlPlain.subarray(cur, cur + 32).toString("hex");
      cur += 32;
    }
    pi = { strict, ms, ...(eh ? { eh } : {}), al, ...sets, dl, fh };
  }

  const smCount = readU32();
  const scriptMeta = {};
  for (let i = 0; i < smCount; i += 1) {
    const resPath = readStr();
    const className = readStr();
    const baseType = readStr();
    const bitFlags = ctrlPlain[cur++];
    const lcCount = readU32();
    const lifecycle = [];
    for (let j = 0; j < lcCount; j += 1) lifecycle.push(readStr());
    const expCount = readU32();
    const exportsList = [];
    for (let j = 0; j < expCount; j += 1) {
      const name = readStr();
      const type = readStr();
      const propertyHint = readU32();
      const hintString = readStr();
      const usage = readU32();
      const dvTag = ctrlPlain[cur++];
      let defaultValue;
      if (dvTag === 1) {
        defaultValue = ctrlPlain[cur++] !== 0;
      } else if (dvTag === 2) {
        const raw64 = ctrlPlain.readBigUInt64LE(cur) ^ defValMask64;
        cur += 8;
        defaultValue = Number(BigInt.asIntN(64, raw64));
      } else if (dvTag === 3) {
        const raw64 = ctrlPlain.readBigUInt64LE(cur) ^ defValMask64;
        cur += 8;
        const tmp = Buffer.alloc(8);
        tmp.writeBigUInt64LE(raw64, 0);
        defaultValue = tmp.readDoubleLE(0);
      } else if (dvTag === 4) {
        defaultValue = readStr();
      } else if (dvTag === 5) {
        defaultValue = JSON.parse(readStr());
      }
      exportsList.push({ name, type, propertyHint, hintString, usage, defaultValue });
    }
    const sigCount = readU32();
    const signals = [];
    for (let j = 0; j < sigCount; j += 1) {
      const sname = readStr();
      const acnt = readU32();
      const args = [];
      for (let k = 0; k < acnt; k += 1) args.push({ name: readStr(), type: readStr() });
      signals.push({ name: sname, args });
    }
    const cmCount = readU32();
    const customMethods = [];
    for (let j = 0; j < cmCount; j += 1) {
      customMethods.push({ name: readStr(), argCount: readU32() });
    }
    scriptMeta[resPath] = {
      className,
      baseType,
      bitFlags,
      lifecycle,
      exports: exportsList,
      signals,
      customMethods,
    };
  }

  const modCount = readU32();
  let embeddedAot = null;
  if ((flags & JSE_FLAG_NATIVE_AOT) !== 0) {
    const aotInnerOffset = cur;
    const entryRva = readU32();
    const sessionSlotMask = readU32();
    const constUnmaskKey = Buffer.from(ctrlPlain.subarray(cur, cur + 8));
    cur += 8;
    const aotPeLen = readU32();
    const aotPeBytes = Buffer.from(ctrlPlain.subarray(cur, cur + aotPeLen));
    cur += aotPeLen;
    embeddedAot = {
      aotInnerOffset,
      entryRva,
      sessionSlotMask,
      constUnmaskKey,
      aotPeBytes,
    };
  }
  assert.equal(cur, ctrlPlain.length, "Control envelope trailing bytes mismatch");

  const modMasterSecret = Buffer.from(
    crypto.hkdfSync("sha256", masterKey32, bundleSalt, Buffer.from("jb-ms3", "utf8"), 32),
  );
  const uvmBindKey32 = crypto
    .createHash("sha256")
    .update(modMasterSecret)
    .update(Buffer.from("gtx-uvm4", "utf8"))
    .digest();
  const uvm = unwrapGtxVmProgramImage(uvmRawImage, uvmBindKey32);
  assert.ok(uvm.insnCount >= 32 && uvm.insnCount <= 104, `Unexpected micro-VM insnCount=${uvm.insnCount}`);

  const mkInfoBuf = Buffer.from("jb-mk3", "utf8");
  let sec2Pos = 68 + ctrlCipherLen;
  const modules = [];
  const rawModuleRecords = [];
  for (let idx = 0; idx < modCount; idx += 1) {
    const modSalt = jseBuf.subarray(sec2Pos, sec2Pos + 16);
    const modNonce = jseBuf.subarray(sec2Pos + 16, sec2Pos + 28);
    const recCipherLen = jseBuf.readUInt32LE(sec2Pos + 28);
    const recCipher = jseBuf.subarray(sec2Pos + 32, sec2Pos + 32 + recCipherLen);
    const recTag = jseBuf.subarray(sec2Pos + 32 + recCipherLen, sec2Pos + 48 + recCipherLen);
    sec2Pos += 48 + recCipherLen;

    const modKey = Buffer.from(crypto.hkdfSync("sha256", modMasterSecret, modSalt, mkInfoBuf, 32));
    const aad20 = Buffer.alloc(20);
    modSalt.copy(aad20, 0);
    aad20.writeUInt32LE(idx >>> 0, 16);

    const mdec = crypto.createDecipheriv("chacha20-poly1305", modKey, modNonce, { authTagLength: 16 });
    mdec.setAAD(aad20, { plaintextLength: recCipherLen });
    mdec.setAuthTag(recTag);
    const recPlain = Buffer.concat([mdec.update(recCipher), mdec.final()]);
    rawModuleRecords.push(recPlain);

    const idLen = recPlain.readUInt32LE(0);
    const moduleId = recPlain.subarray(4, 4 + idLen).toString("utf8");
    const utf16Length = recPlain.readUInt32LE(4 + idLen);
    const bcLen = recPlain.readUInt32LE(8 + idLen);
    const scrambledPayload = Buffer.from(recPlain.subarray(12 + idLen, 12 + idLen + bcLen));
    const bytecode = utf16Length > 0
      ? unscrambleV8CachedDataV4(scrambledPayload, modKey, idx, uvm)
      : Buffer.from(scrambledPayload);
    modules.push({ moduleId, utf16Length, scrambledPayload, bytecode });
  }
  assert.equal(sec2Pos, effectiveLen, "Section 2 end offset must match unsigned .jse body length");

  const manifest = { entry, modules: modList, ...(pi ? { _pi: pi } : {}) };
  const rawPlaintext = Buffer.concat([ctrlPlain, ...rawModuleRecords]);
  return {
    rawPlaintext,
    ctrlPlaintext: ctrlPlain,
    ctrlCipherLen,
    v8VersionTag,
    flags,
    ed25519Sig64,
    uvmRawImage,
    uvm,
    manifest,
    scriptMeta,
    modules,
    embeddedAot,
  };
}

function resolveVcvars64() {
  if (process.env.GODOTTSX_MSVC_VCVARS64 && fs.existsSync(process.env.GODOTTSX_MSVC_VCVARS64)) {
    return process.env.GODOTTSX_MSVC_VCVARS64;
  }
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const vswhere = path.join(pf86, "Microsoft Visual Studio/Installer/vswhere.exe");
  if (fs.existsSync(vswhere)) {
    const r = childProcess.spawnSync(
      vswhere,
      ["-latest", "-products", "*", "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"],
      { encoding: "utf8", windowsHide: true },
    );
    if (r.status === 0 && r.stdout.trim()) {
      for (const line of r.stdout.trim().split(/\r?\n/)) {
        const cand = path.join(line.trim(), "VC/Auxiliary/Build/vcvars64.bat");
        if (fs.existsSync(cand)) return cand;
      }
    }
  }
  const commonRoots = [
    "D:/VisualStudio2022",
    "D:/VisualStudio2026",
    "C:/Program Files/Microsoft Visual Studio/2022/Community",
    "C:/Program Files/Microsoft Visual Studio/2022/Professional",
    "C:/Program Files/Microsoft Visual Studio/2022/Enterprise",
    "C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools",
  ];
  for (const r of commonRoots) {
    const cand = path.join(r, "VC/Auxiliary/Build/vcvars64.bat");
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

function buildNativeRedTeamHelpers(tempBase) {
  const vcvars = resolveVcvars64();
  if (!vcvars) return { dbgRunnerExe: null, memScannerExe: null };

  const helperDir = path.join(tempBase, "redteam-helpers");
  fs.mkdirSync(helperDir, { recursive: true });
  const dbgCpp = path.join(helperDir, "dbg_runner.cpp");
  const dbgExe = path.join(helperDir, "dbg_runner.exe");
  const memCpp = path.join(helperDir, "mem_scanner.cpp");
  const memExe = path.join(helperDir, "mem_scanner.exe");
  const batPath = path.join(helperDir, "build.bat");

  fs.writeFileSync(
    dbgCpp,
    [
      "#define WIN32_LEAN_AND_MEAN",
      "#include <windows.h>",
      "#include <cstdio>",
      "#include <cwchar>",
      "int wmain(int argc, wchar_t **argv) {",
      "  if (argc < 2) return 91;",
      "  wchar_t cmd[2048];",
      '  swprintf_s(cmd, 2048, L"\\"%s\\" --headless", argv[1]);',
      "  STARTUPINFOW si{}; si.cb = sizeof(si);",
      "  PROCESS_INFORMATION pi{};",
      "  if (!CreateProcessW(argv[1], cmd, nullptr, nullptr, TRUE, DEBUG_ONLY_THIS_PROCESS, nullptr, argv[2], &si, &pi)) return 92;",
      "  DEBUG_EVENT ev{};",
      "  DWORD exit_code = 0;",
      "  bool done = false;",
      "  while (!done && WaitForDebugEvent(&ev, 20000)) {",
      "    DWORD cont = DBG_CONTINUE;",
      "    if (ev.dwDebugEventCode == EXCEPTION_DEBUG_EVENT) {",
      "      if (ev.u.Exception.ExceptionRecord.ExceptionCode != EXCEPTION_BREAKPOINT &&",
      "          ev.u.Exception.ExceptionRecord.ExceptionCode != EXCEPTION_SINGLE_STEP) {",
      "        cont = DBG_EXCEPTION_NOT_HANDLED;",
      "      }",
      "    } else if (ev.dwDebugEventCode == EXIT_PROCESS_DEBUG_EVENT) {",
      "      exit_code = ev.u.ExitProcess.dwExitCode;",
      "      done = true;",
      "    }",
      "    ContinueDebugEvent(ev.dwProcessId, ev.dwThreadId, cont);",
      "  }",
      "  CloseHandle(pi.hThread);",
      "  CloseHandle(pi.hProcess);",
      "  return static_cast<int>(exit_code);",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  // Live Win32 VirtualQueryEx + ReadProcessMemory scanner to verify zero CoW plaintext bytecode residue in RAM
  fs.writeFileSync(
    memCpp,
    [
      "#define WIN32_LEAN_AND_MEAN",
      "#include <windows.h>",
      "#include <algorithm>",
      "#include <cstdio>",
      "#include <cstdlib>",
      "#include <cstring>",
      "#include <vector>",
      "",
      "static bool set_debug_privilege(bool enable) {",
      "  HANDLE h_tok = nullptr;",
      "  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &h_tok)) return false;",
      "  TOKEN_PRIVILEGES tp{};",
      '  if (!LookupPrivilegeValueW(nullptr, L"SeDebugPrivilege", &tp.Privileges[0].Luid)) { CloseHandle(h_tok); return false; }',
      "  tp.PrivilegeCount = 1;",
      "  tp.Privileges[0].Attributes = enable ? SE_PRIVILEGE_ENABLED : 0;",
      "  const BOOL ok = AdjustTokenPrivileges(h_tok, FALSE, &tp, sizeof(tp), nullptr, nullptr);",
      "  const DWORD err = GetLastError();",
      "  CloseHandle(h_tok);",
      "  return ok && err == ERROR_SUCCESS;",
      "}",
      "",
      "static bool parse_hex(const char *s, std::vector<unsigned char> &out) {",
      "  const size_t len = std::strlen(s);",
      "  if (len == 0 || (len & 1) != 0) return false;",
      "  out.resize(len / 2);",
      "  for (size_t i = 0; i < len / 2; ++i) {",
      "    char pair[3] = { s[i * 2], s[i * 2 + 1], 0 };",
      "    char *end = nullptr;",
      "    out[i] = static_cast<unsigned char>(std::strtoul(pair, &end, 16));",
      "    if (end != pair + 2) return false;",
      "  }",
      "  return true;",
      "}",
      "",
      "int main(int argc, char **argv) {",
      "  if (argc < 5) return 2;",
      "  const DWORD pid = static_cast<DWORD>(std::strtoul(argv[1], nullptr, 10));",
      "  std::vector<unsigned char> needle_a, needle_b, needle_c;",
      "  if (!parse_hex(argv[2], needle_a) || !parse_hex(argv[3], needle_b) || !parse_hex(argv[4], needle_c)) return 3;",
      "",
      "  // 1. Verify kernel object DACL blocks unprivileged OpenProcess(PROCESS_VM_READ) and OpenProcess(WRITE_DAC)!",
      "  (void)set_debug_privilege(false);",
      "  HANDLE hp_unpriv = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, pid);",
      "  const DWORD err_read = hp_unpriv ? 0 : GetLastError();",
      "  if (hp_unpriv) CloseHandle(hp_unpriv);",
      "  HANDLE hp_wdac = OpenProcess(WRITE_DAC, FALSE, pid);",
      "  const DWORD err_wdac = hp_wdac ? 0 : GetLastError();",
      "  if (hp_wdac) CloseHandle(hp_wdac);",
      "  const int dacl_blocked = (hp_unpriv == nullptr && err_read == ERROR_ACCESS_DENIED && hp_wdac == nullptr && err_wdac == ERROR_ACCESS_DENIED) ? 1 : 0;",
      "",
      "  // 2. Enable SeDebugPrivilege (elevated test runner) to perform whitebox RAM zero-residue verification",
      "  (void)set_debug_privilege(true);",
      "  HANDLE hp = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, pid);",
      "  if (!hp) { std::printf(\"OPEN_FAILED=%lu DACL_BLOCKED=%d\\n\", GetLastError(), dacl_blocked); return 4; }",
      "",
      "  unsigned char *addr = nullptr;",
      "  MEMORY_BASIC_INFORMATION mbi{};",
      "  size_t total_scanned = 0;",
      "  size_t hits_a = 0, hits_b = 0, hits_c = 0;",
      "  std::vector<unsigned char> buf;",
      "",
      "  while (VirtualQueryEx(hp, addr, &mbi, sizeof(mbi)) == sizeof(mbi)) {",
      "    unsigned char *next = static_cast<unsigned char *>(mbi.BaseAddress) + mbi.RegionSize;",
      "    const bool readable =",
      "        mbi.State == MEM_COMMIT &&",
      "        (mbi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) == 0 &&",
      "        (mbi.Protect & (PAGE_READONLY | PAGE_READWRITE | PAGE_WRITECOPY | PAGE_EXECUTE_READ | PAGE_EXECUTE_READWRITE | PAGE_EXECUTE_WRITECOPY)) != 0;",
      "    if (readable && mbi.RegionSize > 0 && mbi.RegionSize <= (256ull * 1024ull * 1024ull)) {",
      "      buf.resize(mbi.RegionSize);",
      "      SIZE_T got = 0;",
      "      if (ReadProcessMemory(hp, mbi.BaseAddress, buf.data(), mbi.RegionSize, &got) && got >= needle_a.size()) {",
      "        total_scanned += got;",
      "        auto it_a = std::search(buf.begin(), buf.begin() + got, needle_a.begin(), needle_a.end());",
      "        if (it_a != buf.begin() + got) ++hits_a;",
      "        if (got >= needle_b.size()) {",
      "          auto it_b = std::search(buf.begin(), buf.begin() + got, needle_b.begin(), needle_b.end());",
      "          if (it_b != buf.begin() + got) ++hits_b;",
      "        }",
      "        if (got >= needle_c.size()) {",
      "          auto it_c = std::search(buf.begin(), buf.begin() + got, needle_c.begin(), needle_c.end());",
      "          if (it_c != buf.begin() + got) ++hits_c;",
      "        }",
      "      }",
      "    }",
      "    if (next <= addr) break;",
      "    addr = next;",
      "  }",
      "  CloseHandle(hp);",
      "  std::printf(\"MEMSCAN_OK DACL_BLOCKED=%d SCANNED_BYTES=%llu HITS_A=%llu HITS_B=%llu HITS_C=%llu\\n\",",
      "      dacl_blocked,",
      "      static_cast<unsigned long long>(total_scanned),",
      "      static_cast<unsigned long long>(hits_a),",
      "      static_cast<unsigned long long>(hits_b),",
      "      static_cast<unsigned long long>(hits_c));",
      "  return 0;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  const proxyCpp = path.join(helperDir, "proxy_forwarder.cpp");
  const proxyDll = path.join(helperDir, "proxy_forwarder.dll");
  const sideloadCpp = path.join(helperDir, "sideload_dummy.cpp");
  const sideloadDll = path.join(helperDir, "sideload_dummy.dll");
  const injectorCpp = path.join(helperDir, "remote_injector.cpp");
  const injectorExe = path.join(helperDir, "remote_injector.exe");

  fs.writeFileSync(
    proxyCpp,
    [
      "#define WIN32_LEAN_AND_MEAN",
      "#include <windows.h>",
      `#pragma comment(linker, "/export:${STEALTH_GDEXT_ENTRY_SYMBOL}=gd_native_orig.${STEALTH_GDEXT_ENTRY_SYMBOL}")`,
      "BOOL APIENTRY DllMain(HMODULE, DWORD reason, LPVOID) {",
      "  if (reason == DLL_PROCESS_ATTACH) {",
      '    HANDLE hf = CreateFileW(L"proxy_dllmain_ran.txt", GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);',
      "    if (hf != INVALID_HANDLE_VALUE) {",
      "      DWORD written = 0;",
      '      WriteFile(hf, "1", 1, &written, nullptr);',
      "      CloseHandle(hf);",
      "    }",
      "  }",
      "  return TRUE;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    sideloadCpp,
    [
      "#define WIN32_LEAN_AND_MEAN",
      "#include <windows.h>",
      'extern "C" __declspec(dllexport) int dummy_sideload_fn() { return 1; }',
      "BOOL APIENTRY DllMain(HMODULE, DWORD reason, LPVOID) {",
      "  if (reason == DLL_PROCESS_ATTACH) {",
      '    HANDLE hf = CreateFileW(L"injected_dllmain_ran.txt", GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);',
      "    if (hf != INVALID_HANDLE_VALUE) {",
      "      DWORD written = 0;",
      '      WriteFile(hf, "1", 1, &written, nullptr);',
      "      CloseHandle(hf);",
      "    }",
      "  }",
      "  return TRUE;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    injectorCpp,
    [
      "#define WIN32_LEAN_AND_MEAN",
      "#include <windows.h>",
      "#include <cstdio>",
      "#include <cstdlib>",
      "#include <cwchar>",
      "static bool set_debug_privilege(bool enable) {",
      "  HANDLE h_tok = nullptr;",
      "  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &h_tok)) return false;",
      "  TOKEN_PRIVILEGES tp{};",
      '  if (!LookupPrivilegeValueW(nullptr, L"SeDebugPrivilege", &tp.Privileges[0].Luid)) { CloseHandle(h_tok); return false; }',
      "  tp.PrivilegeCount = 1;",
      "  tp.Privileges[0].Attributes = enable ? SE_PRIVILEGE_ENABLED : 0;",
      "  const BOOL ok = AdjustTokenPrivileges(h_tok, FALSE, &tp, sizeof(tp), nullptr, nullptr);",
      "  const DWORD err = GetLastError();",
      "  CloseHandle(h_tok);",
      "  return ok && err == ERROR_SUCCESS;",
      "}",
      "int wmain(int argc, wchar_t **argv) {",
      "  if (argc < 3) return 2;",
      "  const DWORD pid = static_cast<DWORD>(wcstoul(argv[1], nullptr, 10));",
      "  const wchar_t *dll_path = argv[2];",
      "  const size_t bytes = (wcslen(dll_path) + 1u) * sizeof(wchar_t);",
      "  (void)set_debug_privilege(false);",
      "  HANDLE hp_unpriv = OpenProcess(PROCESS_CREATE_THREAD | PROCESS_QUERY_INFORMATION | PROCESS_VM_OPERATION | PROCESS_VM_WRITE | PROCESS_VM_READ, FALSE, pid);",
      "  const DWORD err_unpriv = hp_unpriv ? 0 : GetLastError();",
      "  if (hp_unpriv) CloseHandle(hp_unpriv);",
      "  std::printf(\"DACL_INJECT_BLOCKED=%d\\n\", (hp_unpriv == nullptr && err_unpriv == ERROR_ACCESS_DENIED) ? 1 : 0);",
      "  (void)set_debug_privilege(true);",
      "  HANDLE hp = OpenProcess(PROCESS_CREATE_THREAD | PROCESS_QUERY_INFORMATION | PROCESS_VM_OPERATION | PROCESS_VM_WRITE | PROCESS_VM_READ, FALSE, pid);",
      "  if (!hp) return 3;",
      "  void *remote_mem = VirtualAllocEx(hp, nullptr, bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);",
      "  if (!remote_mem) { CloseHandle(hp); return 4; }",
      "  SIZE_T wr = 0;",
      "  if (!WriteProcessMemory(hp, remote_mem, dll_path, bytes, &wr)) { CloseHandle(hp); return 5; }",
      "  HMODULE hk32 = GetModuleHandleW(L\"kernel32.dll\");",
      "  auto pLoadLib = reinterpret_cast<LPTHREAD_START_ROUTINE>(GetProcAddress(hk32, \"LoadLibraryW\"));",
      "  HANDLE ht = CreateRemoteThread(hp, nullptr, 0, pLoadLib, remote_mem, 0, nullptr);",
      "  if (!ht) { CloseHandle(hp); return 6; }",
      "  WaitForSingleObject(ht, 5000);",
      "  CloseHandle(ht);",
      "  CloseHandle(hp);",
      "  return 0;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    batPath,
    [
      "@echo off",
      `call "${vcvars}" >nul`,
      `cl.exe /nologo /O2 /EHsc "${dbgCpp}" /Fe"${dbgExe}"`,
      "if errorlevel 1 exit /b %errorlevel%",
      `cl.exe /nologo /O2 /EHsc "${memCpp}" /Fe"${memExe}" advapi32.lib`,
      "if errorlevel 1 exit /b %errorlevel%",
      `cl.exe /nologo /O2 /LD "${proxyCpp}" /Fe"${proxyDll}" kernel32.lib`,
      "if errorlevel 1 exit /b %errorlevel%",
      `cl.exe /nologo /O2 /LD "${sideloadCpp}" /Fe"${sideloadDll}" kernel32.lib`,
      "if errorlevel 1 exit /b %errorlevel%",
      `cl.exe /nologo /O2 /EHsc "${injectorCpp}" /Fe"${injectorExe}" kernel32.lib advapi32.lib`,
      "exit /b %errorlevel%",
      "",
    ].join("\r\n"),
    "utf8",
  );
  const res = childProcess.spawnSync("cmd.exe", ["/d", "/s", "/c", batPath], {
    cwd: helperDir,
    encoding: "utf8",
    windowsHide: true,
  });
  if (res.status !== 0) {
    console.error("Helper build failed:", res.stdout, res.stderr);
  }
  return {
    dbgRunnerExe: res.status === 0 && fs.existsSync(dbgExe) ? dbgExe : null,
    memScannerExe: res.status === 0 && fs.existsSync(memExe) ? memExe : null,
    proxyForwarderDll: res.status === 0 && fs.existsSync(proxyDll) ? proxyDll : null,
    sideloadDummyDll: res.status === 0 && fs.existsSync(sideloadDll) ? sideloadDll : null,
    remoteInjectorExe: res.status === 0 && fs.existsSync(injectorExe) ? injectorExe : null,
  };
}

function createFixtureProject(tempBase, profile) {
  const projDir = path.join(tempBase, `proj-${profile}`);
  fs.mkdirSync(path.join(projDir, "scripts/core"), { recursive: true });
  fs.mkdirSync(path.join(projDir, "scenes"), { recursive: true });

  const gdextSrc = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/godottsx_runtime.gdextension");
  const gdextDst = path.join(projDir, "addons/godottsx_runtime/godottsx_runtime.gdextension");
  fs.mkdirSync(path.dirname(gdextDst), { recursive: true });
  fs.copyFileSync(gdextSrc, gdextDst);

  fs.writeFileSync(
    path.join(projDir, "addons/godottsx_runtime/native-runtime-selection.json"),
    JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: profile }, null, 2) + "\n",
    "utf8",
  );
  syncBinariesAndEditor(projDir, profile);

  const edInfo = ensureProjectEd25519SigningKey(projDir);
  const signedHp = signHotpatchClassOverrides(["HotpatchProbeClass"], edInfo.privateKey);
  const hpPayloadCsv = Array.from(signedHp.payload).join(",");
  const hpValidSigCsv = Array.from(signedHp.signature).join(",");
  const forgedSigBuf = Buffer.from(signedHp.signature);
  forgedSigBuf[0] ^= 0xff;
  const hpForgedSigCsv = Array.from(forgedSigBuf).join(",");

  // 显式晋升混合短函数和循环的模块，供后续发版产物检查。
  fs.writeFileSync(
    path.join(projDir, "scripts/core/combat_kernel.ts"),
    [
      "// @godottsx-aot",
      "function mix32(h: number, k: number): number {",
      "  let v = (h ^ k) | 0;",
      "  v = Math.imul(v ^ (v >>> 16), 0x85ebca6b);",
      "  v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);",
      "  return (v ^ (v >>> 16)) >>> 0;",
      "}",
      "",
      `export function ${AOT_EXPORT_FN_DAMAGE}(rawAtk: number, armor: number, pen: number): number {`,
      "  const effArmor = Math.max(0, armor - pen * 0.65);",
      "  const ratio = 100 / (100 + effArmor);",
      "  let dmg = rawAtk * ratio;",
      "  if (dmg > 200) {",
      "    dmg = 200 + (dmg - 200) * 0.8;",
      "  }",
      "  return Math.round(dmg * 100) / 100;",
      "}",
      "",
      `export function ${AOT_EXPORT_FN_SIG}(round: number, dmgScaled: number): number {`,
      `  const pepper = "${AOT_SECRET_PEPPER}";`,
      "  let acc = mix32(round | 0, dmgScaled | 0);",
      "  for (let i = 0; i < pepper.length; i += 1) {",
      "    acc = mix32(acc, pepper.charCodeAt(i));",
      "  }",
      "  return acc >>> 0;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  // Route 1 fixture: @gdclass script checking Function.toString, template-literal vault encryption, and globalThis scrubbing (incl. DebugState)
  fs.writeFileSync(
    path.join(projDir, "scripts/VaultController.ts"),
    [
      'import { GodotBehaviour, gdclass, gdexport, gdsignal } from "godottsx/godot";',
      `import { ${AOT_EXPORT_FN_DAMAGE}, ${AOT_EXPORT_FN_SIG} } from "./core/combat_kernel";`,
      "",
      "const protoAudit = { untampered: 0, otherProto: 0, derivedProto: 0, ownMethod: 0, printed: false };",
      "",
      `@gdclass({ name: "VaultController", base: "Node" })`,
      "export class VaultController extends GodotBehaviour {",
      '  @gdexport("int")',
      "  seedMultiplier: number = 3;",
      '  @gdexport("string")',
      '  tamperRole: string = "primary";',
      "  private localTick: number = 0;",
      "",
      '  @gdsignal("vaultComputed", ["digest:string", "aotSig:string", "leaked:bool", "globalsClean:bool", "hotpatchOk:bool"])',
      "  declare vaultComputed: unknown;",
      '  @gdsignal("protoTamperAudited", ["otherOk:bool", "derivedOk:bool", "ownOk:bool", "untamperedOk:bool"])',
      "  declare protoTamperAudited: unknown;",
      "",
      `  private ${SECRET_METHOD_IDENTIFIER}(baseVal: number): string {`,
      `    const secret = "${SECRET_LITERAL}";`,
      "    const tplProbe = `x${baseVal}_TEMPLATE_BADGE_SECRET_8821`;",
      "    void tplProbe;",
      "    let acc = baseVal * this.seedMultiplier;",
      "    if (acc > 100) {",
      "      acc = (acc + 1337) >>> 0;",
      "    } else {",
      "      acc = (acc + 7) >>> 0;",
      "    }",
      "    for (let i = 0; i < secret.length; i += 1) {",
      "      acc = ((acc * 31) + secret.charCodeAt(i)) >>> 0;",
      "    }",
      "    return `${acc.toString(16)}`;",
      "  }",
      "",
      "  _ready(): void {",
      '    if (this.tamperRole !== "primary") return;',
      `    const digest = this.${SECRET_METHOD_IDENTIFIER}(42);`,
      `    const dmg = ${AOT_EXPORT_FN_DAMAGE}(360, 80, 20);`,
      `    const sig = ${AOT_EXPORT_FN_SIG}(5, Math.round(dmg * 100));`,
      "    const readyText = Function.prototype.toString.call(this._ready);",
      `    const leakedInToString = readyText.includes("${SECRET_LITERAL}") || readyText.includes("seedMultiplier") || readyText.includes("${AOT_EXPORT_FN_DAMAGE}");`,
      "    const g = globalThis as Record<string, unknown>;",
      "    const facKey = ['__godottsx', 'NativeModuleFactories'].join('');",
      "    const manKey = ['__godottsx', 'NativeBundleManifest'].join('');",
      "    const insKey = ['__godottsx', 'NativeInstallCommonJsBundle'].join('');",
      "    const cacKey = ['__godottsx', 'NativeModuleCache'].join('');",
      "    const hotKey = ['__godottsx', 'NativeHotRequireModules'].join('');",
      "    const dbgKey = ['__godottsx', 'NativeDebugState'].join('');",
      "    const globalsClean = !(facKey in g) && !(manKey in g) && !(insKey in g) && !(cacKey in g) && !(hotKey in g) && !(dbgKey in g);",
      "    const hoFn = g['__jsb_ho'];",
      "    let hotpatchOk = false;",
      "    if (typeof hoFn === 'function') {",
      `      const hpPayload = new Uint8Array([${hpPayloadCsv}]);`,
      `      const hpBadSig = new Uint8Array([${hpForgedSigCsv}]);`,
      `      const hpGoodSig = new Uint8Array([${hpValidSigCsv}]);`,
      "      const forgedRejected = (hoFn as (p: Uint8Array, s: Uint8Array) => boolean)(hpPayload, hpBadSig) === false;",
      "      const validAccepted = (hoFn as (p: Uint8Array, s: Uint8Array) => boolean)(hpPayload, hpGoodSig) === true;",
      "      hotpatchOk = forgedRejected && validAccepted;",
      "    }",
      "    const rejectsTamper = (fn: () => void): boolean => {",
      "      try { fn(); return false; } catch (e) { return e instanceof TypeError; }",
      "    };",
      "    const builtinLockOk = " + (profile === "speed"
        ? [
            "Object.isFrozen(Array.prototype)",
            "Object.isFrozen(Promise.prototype)",
            "Object.isFrozen(Map.prototype)",
            "Object.isFrozen(JSON)",
            "rejectsTamper(() => { (Array.prototype as unknown as Record<string, unknown>)['__godottsxBackendTypedObjectRef'] = true; })",
            "rejectsTamper(() => { (Promise.prototype as unknown as Record<string, unknown>)['then'] = () => {}; })",
            "rejectsTamper(() => { (Map.prototype as unknown as Record<string, unknown>)['get'] = () => undefined; })",
            "rejectsTamper(() => { (Function.prototype as unknown as Record<string, unknown>)['call'] = () => undefined; })",
            "rejectsTamper(() => { (JSON as unknown as Record<string, unknown>)['stringify'] = () => '{}'; })",
          ].join(" && ")
        : "true") + ";",
      '    this.emitSignal("vaultComputed", digest, `${dmg}:${sig.toString(16)}`, leakedInToString, globalsClean, hotpatchOk, builtinLockOk);',
      "  }",
      "",
      "  _process(_delta: number): void {",
      "    this.localTick += 1;",
      "    if (this.localTick === 2) {",
      '      if (this.tamperRole === "other_proto") {',
      "        Object.setPrototypeOf(this, {",
      "          _process() { protoAudit.otherProto += 1; },",
      "        });",
      "        return;",
      '      } else if (this.tamperRole === "derived_proto") {',
      "        const dp = Object.create(VaultController.prototype) as Record<string, unknown>;",
      "        dp._process = function () { protoAudit.derivedProto += 1; };",
      "        Object.setPrototypeOf(this, dp);",
      "        return;",
      '      } else if (this.tamperRole === "own_method") {',
      "        (this as unknown as Record<string, unknown>)._process = function () { protoAudit.ownMethod += 1; };",
      "        return;",
      "      }",
      "    }",
      '    if (this.localTick >= 3 && this.tamperRole === "primary") {',
      "      protoAudit.untampered += 1;",
      "      if (this.localTick >= 4 && !protoAudit.printed) {",
      "        protoAudit.printed = true;",
      '        this.emitSignal("protoTamperAudited", protoAudit.otherProto >= 1, protoAudit.derivedProto >= 1, protoAudit.ownMethod >= 1, protoAudit.untampered >= 2);',
      "      }",
      "    }",
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projDir, "scripts/VaultReceiver.ts"),
    [
      'import { GodotBehaviour, gdclass } from "godottsx/godot";',
      "",
      `@gdclass({ name: "VaultReceiver", base: "Node" })`,
      "export class VaultReceiver extends GodotBehaviour {",
      "  onVaultComputed(digest: string, aotSig: string, leaked: boolean, globalsClean: boolean, hotpatchOk: boolean, builtinLockOk: boolean): void {",
      '    console.log(`[VAULT_RESULT] profile=' + profile + ' seed=7 digest=${digest} aot=${aotSig} leaked=${leaked} globalsClean=${globalsClean}`);',
      '    console.log(`[HOTPATCH_AUDIT] hotpatchOk=${hotpatchOk}`);',
      '    console.log(`[BUILTIN_LOCK_AUDIT] lockedOk=${builtinLockOk}`);',
      "  }",
      "  onProtoTamperAudited(otherOk: boolean, derivedOk: boolean, ownOk: boolean, untamperedOk: boolean): void {",
      "    console.log(`[PROTO_TAMPER_AUDIT] otherProtoOk=${otherOk} derivedProtoOk=${derivedOk} ownMethodOk=${ownOk} untamperedOk=${untamperedOk}`);",
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  // Authorized boot probe auditing GODOTTSX_SHIPPING ClassDB surface & supporting live RAM scan hold
  fs.writeFileSync(
    path.join(projDir, "scenes/boot_probe.gd"),
    [
      "extends Node",
      "",
      "var _frames := 0",
      "var _hold_frames := 5",
      "",
      "func _ready() -> void:",
      '\tif OS.get_environment("VAULT_HOLD_FOR_MEMSCAN") == "1":',
      "\t\t_hold_frames = 300",
      '\telif OS.get_environment("VAULT_HOLD_FOR_INJECT_TEST") == "1":',
      "\t\t_hold_frames = 600",
      "\tvar legacy_brand := \"Js\" + \"Bradge\"",
      `\tvar core_cls := "${STEALTH_RUNTIME_NODE_CLASS}"`,
      "\tvar lang_cls := \"GdNativeScriptLang\"",
      "\tvar script_cls := \"GdNativeScriptRes\"",
      "\tvar forbidden_checks := [",
      '\t\tClassDB.class_exists(legacy_brand + "Runtime"),',
      '\t\tClassDB.class_exists(legacy_brand + "Script"),',
      '\t\tClassDB.class_exists(legacy_brand + "ScriptLanguage"),',
      '\t\tClassDB.class_exists(legacy_brand + "ScriptResourceLoader"),',
      '\t\tClassDB.class_exists(legacy_brand + "ScriptResourceSaver"),',
      '\t\tClassDB.class_has_method(lang_cls, "get_default_runtime"),',
      '\t\tClassDB.class_has_method(lang_cls, "get_script_language_status"),',
      '\t\tClassDB.class_has_method(lang_cls, "make_editor_template"),',
      '\t\tClassDB.class_has_method(script_cls, "get_source_path"),',
      '\t\tClassDB.class_has_method(script_cls, "export_protected_metadata_dictionary"),',
      '\t\tClassDB.class_has_method(core_cls, "initialize_runtime"),',
      '\t\tClassDB.class_has_method(core_cls, "load_bundle_manifest"),',
      '\t\tClassDB.class_has_method(core_cls, "reload_bundle"),',
      '\t\tClassDB.class_has_method(core_cls, "dispatch_behaviour_event"),',
      '\t\tClassDB.class_has_method(core_cls, "call_ts_instance"),',
      '\t\tClassDB.class_has_method(core_cls, "register_ts_instance"),',
      '\t\tClassDB.class_has_method(core_cls, "get_recent_console_entries"),',
      '\t\tClassDB.class_has_method(core_cls, "get_recent_diagnostics"),',
      '\t\tClassDB.class_has_method(core_cls, "get_runtime_snapshot"),',
      '\t\tClassDB.class_has_method(core_cls, "start_cdp_inspector"),',
      '\t\tClassDB.class_has_method(core_cls, "evaluate_debug_expression"),',
      '\t\tClassDB.class_has_method(core_cls, "compile_v8_module_bytecode"),',
      "\t]",
      "\tvar any_forbidden := false",
      "\tfor v in forbidden_checks:",
      "\t\tif v:",
      "\t\t\tany_forbidden = true",
      "\tvar own_methods := ClassDB.class_get_method_list(core_cls, true)",
      "\tvar unexpected_own := 0",
      "\tfor m in own_methods:",
      '\t\tvar mname := String(m.get("name", ""))',
      '\t\tif not mname.begins_with("_on_api_signal_") and mname != "_on_scene_tree_node_removed":',
      "\t\t\tunexpected_own += 1",
      '\tprint("[SHIPPING_API_AUDIT] anyForbidden=%s unexpectedOwn=%d" % [str(any_forbidden), unexpected_own])',
      "",
      "func _process(_delta: float) -> void:",
      "\t_frames += 1",
      "\tif _frames == 2 and _hold_frames > 10:",
      '\t\tprint("[READY_FOR_MEMSCAN_F2]")',
      '\t\tvar ack_path := OS.get_environment("VAULT_MEMSCAN_F2_ACK_FILE")',
      '\t\tif ack_path != "":',
      "\t\t\tvar waited := 0",
      "\t\t\twhile waited < 10000 and not FileAccess.file_exists(ack_path):",
      "\t\t\t\tOS.delay_msec(10)",
      "\t\t\t\twaited += 10",
      "\tif _frames == 5 and _hold_frames > 10:",
      '\t\tprint("[READY_FOR_MEMSCAN]")',
      "\tif _frames >= _hold_frames:",
      "\t\tget_tree().quit(0)",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projDir, "scenes/main.tscn"),
    [
      "[gd_scene load_steps=4 format=3]",
      "",
      '[ext_resource type="Script" path="res://scripts/VaultController.ts" id="1_vc"]',
      '[ext_resource type="Script" path="res://scripts/VaultReceiver.ts" id="2_vr"]',
      '[ext_resource type="Script" path="res://scenes/boot_probe.gd" id="3_bp"]',
      "",
      '[node name="Main" type="Node"]',
      'script = ExtResource("3_bp")',
      "",
      '[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="."]',
      "",
      '[node name="Receiver" type="Node" parent="."]',
      'script = ExtResource("2_vr")',
      "",
      '[node name="Controller" type="Node" parent="."]',
      'script = ExtResource("1_vc")',
      "seedMultiplier = 7",
      "",
      '[node name="ControllerOtherProto" type="Node" parent="."]',
      'script = ExtResource("1_vc")',
      'tamperRole = "other_proto"',
      "",
      '[node name="ControllerDerivedProto" type="Node" parent="."]',
      'script = ExtResource("1_vc")',
      'tamperRole = "derived_proto"',
      "",
      '[node name="ControllerOwnMethod" type="Node" parent="."]',
      'script = ExtResource("1_vc")',
      'tamperRole = "own_method"',
      "",
      '[connection signal="vaultComputed" from="Controller" to="Receiver" method="onVaultComputed"]',
      '[connection signal="protoTamperAudited" from="Controller" to="Receiver" method="onProtoTamperAudited"]',
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projDir, "project.godot"),
    [
      "; Engine configuration file.",
      "config_version=5",
      "",
      "[application]",
      `config/name="VaultGame_${profile}"`,
      'run/main_scene="res://scenes/main.tscn"',
      "",
      "[editor_plugins]",
      'enabled=PackedStringArray("res://addons/godottsx_editor/plugin.cfg")',
      "",
    ].join("\n"),
    "utf8",
  );

  fs.mkdirSync(path.join(projDir, ".godot"), { recursive: true });
  fs.writeFileSync(
    path.join(projDir, ".godot/extension_list.cfg"),
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );

  return projDir;
}

function computeExpectedOutputs(baseVal, multiplier) {
  let acc = baseVal * multiplier;
  if (acc > 100) acc = (acc + 1337) >>> 0;
  else acc = (acc + 7) >>> 0;
  for (let i = 0; i < SECRET_LITERAL.length; i += 1) {
    acc = ((acc * 31) + SECRET_LITERAL.charCodeAt(i)) >>> 0;
  }
  const digest = acc.toString(16);

  const mix32 = (h, k) => {
    let v = (h ^ k) | 0;
    v = Math.imul(v ^ (v >>> 16), 0x85ebca6b);
    v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);
    return (v ^ (v >>> 16)) >>> 0;
  };
  const effArmor = Math.max(0, 80 - 20 * 0.65);
  let dmg = 360 * (100 / (100 + effArmor));
  if (dmg > 200) dmg = 200 + (dmg - 200) * 0.8;
  dmg = Math.round(dmg * 100) / 100;

  let sig = mix32(5, Math.round(dmg * 100));
  for (let i = 0; i < AOT_SECRET_PEPPER.length; i += 1) {
    sig = mix32(sig, AOT_SECRET_PEPPER.charCodeAt(i));
  }
  return {
    digest,
    aotStr: `${dmg}:${(sig >>> 0).toString(16)}`,
  };
}

async function main() {
  const godotBin = resolveGodotEditorExecutable("", root);
  const templateExe = resolveWindowsReleaseTemplateExe("", root);
  assert.ok(fs.existsSync(templateExe), `Missing official Windows release template: ${templateExe}`);

  const checksParent = path.join(root, ".generated-checks");
  fs.mkdirSync(checksParent, { recursive: true });
  const tempBase = fs.mkdtempSync(path.join(checksParent, "win-sec-v3-"));
  const expected = computeExpectedOutputs(42, 7);
  const {
    dbgRunnerExe,
    memScannerExe,
    proxyForwarderDll,
    sideloadDummyDll,
    remoteInjectorExe,
  } = buildNativeRedTeamHelpers(tempBase);
  assert.ok(memScannerExe, "MSVC native mem_scanner.exe helper must compile on Windows host");
  assert.ok(proxyForwarderDll, "MSVC native proxy_forwarder.dll helper must compile on Windows host");
  assert.ok(sideloadDummyDll, "MSVC native sideload_dummy.dll helper must compile on Windows host");
  assert.ok(remoteInjectorExe, "MSVC native remote_injector.exe helper must compile on Windows host");

  try {
    for (const profile of ["compact", "speed"]) {
      const projDir = createFixtureProject(tempBase, profile);

      // 0. Verify dev incremental bundle works seamlessly with *.aot.ts as normal TypeScript
      await runBundleOnce(projDir, { profile, silent: true });
      const devMapPath = path.join(projDir, "bundle/scripts/VaultController.js.map");
      assert.equal(fs.existsSync(devMapPath), true, "Dev build should create .js.map before export");

      const outDir = path.join(tempBase, `dist-cli-${profile}`);
      const exportSummary = await runExportWindows(projDir, {
        "gdclass-aot": true,
        profile,
        out: outDir,
        name: "VaultGame",
        godot: godotBin,
        template: templateExe,
      });
      assert.equal(exportSummary.ok, true);
      assert.equal(exportSummary.protection.astControlFlowFlattened, true);
      assert.equal(exportSummary.protection.ed25519OfflineAsymmetricSigned, true);
      assert.equal(exportSummary.protection.v8CodeSerializerPhysicallyDestroyed, true);
      assert.equal(exportSummary.protection.sdkGlueInternalizedInBundle, true);
      assert.equal(exportSummary.protection.aotNativeMachineCode.enabled, true);
      assert.equal(exportSummary.protection.aotNativeMachineCode.deliveryMode, "monolithic-gd-native-core-cpp20");
      assert.equal(
        exportSummary.protection.aotNativeMachineCode.runtimeDeliveryTier,
        "hybrid-cpp20-monolithic-plus-signed-v8bc",
      );
      assert.equal(exportSummary.protection.aotNativeMachineCode.externalDllCount, 0);
      assert.equal(exportSummary.protection.aotNativeMachineCode.embeddedJsePeCount, 0);
      assert.equal(exportSummary.protection.aotNativeMachineCode.peExportsCount, 1);
      assert.equal(exportSummary.protection.aotNativeMachineCode.promotedGdClassCount, 1);
      assert.deepEqual(exportSummary.protection.aotNativeMachineCode.promotedGdClassNames, ["VaultReceiver"]);
      assert.equal(exportSummary.protection.aotNativeMachineCode.fallbackV8ScriptCount, 1);
      assert.equal(exportSummary.protection.whiteboxShardsAndTextDigestBound, true);
      assert.equal(exportSummary.protection.pckResourceIntegritySealed, true);
      assert.equal(exportSummary.protection.classDbShippingSurfaceMinimized, true);
      assert.equal(fs.existsSync(devMapPath), true, "Windows release export must not delete local dev SourceMap");

      // Verify AOT Eligibility & Dynamic Syntax Audit Report (.godottsx/aot-audit-report.json & .md)
      const auditJsonFile = path.join(projDir, ".godottsx/aot-audit-report.json");
      const auditMdFile = path.join(projDir, ".godottsx/aot-audit-report.md");
      assert.equal(fs.existsSync(auditJsonFile), true, `[${profile}] Missing .godottsx/aot-audit-report.json`);
      assert.equal(fs.existsSync(auditMdFile), true, `[${profile}] Missing .godottsx/aot-audit-report.md`);
      const auditJson = JSON.parse(fs.readFileSync(auditJsonFile, "utf8"));
      assert.equal(auditJson.promotedScripts.length, 2, `[${profile}] Expected combat_kernel.ts + VaultReceiver.ts promoted to C++20`);
      assert.equal(auditJson.fallbackScripts.length, 1, `[${profile}] Expected VaultController.ts to fall back to V8`);
      assert.equal(auditJson.fallbackScripts[0].file, "scripts/VaultController.ts");
      assert.ok(auditJson.fallbackScripts[0].diagnostics.length >= 2, `[${profile}] Audit report must list dynamic lines/columns`);
      const auditMdText = fs.readFileSync(auditMdFile, "utf8");
      assert.match(auditMdText, /GodotTSX C\+\+20 原生机器码晋升与动态写法审计报告/);
      assert.match(auditMdText, /scripts\/VaultController\.ts/);

      // v4 Static Acceptance #1 + Stealth De-Branding: Exported directory contains ONLY [VaultGame.exe, VaultGame.pck, gd_native_core.dll]
      // Zero standalone godottsx_aot.dll or godottsx_runtime.dll on disk!
      const exePath = path.join(outDir, "VaultGame.exe");
      const pckPath = path.join(outDir, "VaultGame.pck");
      const dllPath = path.join(outDir, STEALTH_RUNTIME_DLL_NAME);
      const aotDllPath = path.join(outDir, "godottsx_aot.dll");
      const keyFile = path.join(projDir, ".godottsx/windows-release.key");
      assert.equal(fs.existsSync(aotDllPath), false, `[${profile}] Standalone godottsx_aot.dll MUST NOT exist on disk!`);
      assert.equal(
        fs.existsSync(path.join(outDir, "godottsx_runtime.dll")),
        false,
        `[${profile}] Branded godottsx_runtime.dll MUST NOT exist on disk in stealth export!`,
      );
      assert.deepEqual(
        fs.readdirSync(outDir).sort(),
        ["VaultGame.exe", "VaultGame.pck", STEALTH_RUNTIME_DLL_NAME].sort(),
        `[${profile}] Exported directory must contain ONLY 3 files (EXE + PCK + stealth runtime DLL)`,
      );

      // 1. Audit PCK & headerless stealth archive raw bytes (Zero GodotTSX brand, zero .ts paths, zero selection JSON)
      const stealthArchivePckKey = STEALTH_ARCHIVE_RES_PATH.replace(/^res:\/\//, "");
      const pckBytes = fs.readFileSync(pckPath);
      const pckEntries = extractPckEntries(pckBytes);
      assert.equal(pckEntries.has("scripts/core/combat_kernel.ts"), false, `[${profile}] PCK must omit pure helper .ts modules!`);
      assert.equal(pckEntries.has("scripts/VaultController.ts"), false, `[${profile}] PCK must anonymize @gdclass .ts script paths!`);
      assert.equal(pckEntries.has("scripts/VaultReceiver.ts"), false, `[${profile}] PCK must anonymize @gdclass .ts script paths!`);
      assert.equal(pckEntries.has("addons/godottsx_runtime/native-runtime-selection.json"), false, `[${profile}] PCK must exclude native-runtime-selection.json!`);
      assert.equal(pckEntries.has("bundle/godottsx.bundle.jse"), false, `[${profile}] PCK must not use branded bundle/godottsx.bundle.jse path!`);
      assert.equal(pckEntries.has(stealthArchivePckKey), true, `[${profile}] PCK must contain ${stealthArchivePckKey}`);
      const gdrStubEntries = [...pckEntries.keys()].filter((k) => /^_r\/s_[0-9a-f]{12}\.gdr$/.test(k));
      assert.equal(gdrStubEntries.length, 2, `[${profile}] Expected 2 anonymized .gdr script stubs in PCK, got ${gdrStubEntries.join(",")}`);
      assert.equal(
        [...pckEntries.keys()].some((k) => k.endsWith(".ts") || k.endsWith(".js") || /godottsx/i.test(k)),
        false,
        `[${profile}] PCK entry table leaked .ts/.js or godottsx path: ${[...pckEntries.keys()].join(", ")}`,
      );
      assert.equal(
        /godottsx/i.test(pckBytes.toString("latin1")),
        false,
        `[${profile}] Raw VaultGame.pck leaked 'godottsx' brand string!`,
      );
      assert.equal(pckBytes.includes(Buffer.from("VaultController", "utf8")), false, `[${profile}] Raw VaultGame.pck leaked script filename VaultController!`);
      assert.equal(pckBytes.includes(Buffer.from("VaultReceiver", "utf8")), false, `[${profile}] Raw VaultGame.pck leaked script filename VaultReceiver!`);

      const jseEntry = pckEntries.get(stealthArchivePckKey);
      const jseEntropy = computeShannonEntropy(jseEntry.bytes);
      assert.ok(jseEntropy > 7.9, `[${profile}] Headerless .jse must look like pure random noise (entropy=${jseEntropy})`);
      assert.equal(pckBytes.includes(Buffer.from("JSBPK001", "ascii")), false);
      assert.equal(pckBytes.includes(Buffer.from("JBP1", "ascii")), false);
      assert.equal(pckBytes.includes(Buffer.from(SECRET_LITERAL, "utf8")), false);
      assert.equal(pckBytes.includes(Buffer.from("TEMPLATE_BADGE_SECRET_8821", "utf8")), false);
      assert.equal(pckBytes.includes(Buffer.from(SECRET_METHOD_IDENTIFIER, "utf8")), false);
      assert.equal(pckBytes.includes(Buffer.from(AOT_SECRET_PEPPER, "utf8")), false);
      assert.equal(pckBytes.includes(Buffer.from(AOT_EXPORT_FN_DAMAGE, "utf8")), false);
      assert.equal(pckBytes.includes(Buffer.from("sourceMappingURL", "utf8")), false);
      assert.equal(pckBytes.includes(Buffer.from("jb_k0", "ascii")), false);
      assert.equal(pckBytes.includes(Buffer.from("godottsx_aot", "ascii")), false);

      // 2. Whitebox Red-Team Audit on Ed25519-signed decrypted .jse payload, single-module V8 bytecode & monolithic C++20 fusion!
      const rawKeyBytes = Buffer.from(fs.readFileSync(keyFile, "utf8").trim(), "hex");
      const projEd25519 = ensureProjectEd25519SigningKey(projDir);
      const edSeedBytes = Buffer.from(fs.readFileSync(projEd25519.keyFilePath, "utf8").trim(), "hex");
      assert.equal(edSeedBytes.length, 32);
      assert.equal(
        pckBytes.includes(edSeedBytes),
        false,
        `[${profile}] Offline Ed25519 private seed MUST NEVER appear inside shipped .pck!`,
      );
      const parsedJse = whiteboxDecryptAndParseJse(jseEntry.bytes, rawKeyBytes, projEd25519.publicKey);
      assert.ok((parsedJse.flags & JSE_FLAG_ED25519_SIGNED) !== 0, `[${profile}] .jse must carry JSE_FLAG_ED25519_SIGNED`);
      assert.ok((parsedJse.flags & JSE_FLAG_MONOLITHIC_CPP20) !== 0, `[${profile}] .jse must carry JSE_FLAG_MONOLITHIC_CPP20`);
      assert.equal((parsedJse.flags & JSE_FLAG_NATIVE_AOT), 0, `[${profile}] Monolithic C++20 fusion must emit 0 standalone embedded AOT PE in .jse`);
      assert.equal(parsedJse.embeddedAot, null, `[${profile}] Expected embeddedAot === null (fused directly into gd_native_core.dll)`);
      const decryptedInner = parsedJse.rawPlaintext;
      assert.equal(decryptedInner.includes(Buffer.from(SECRET_LITERAL, "utf8")), false);
      assert.equal(
        decryptedInner.includes(Buffer.from("TEMPLATE_BADGE_SECRET_8821", "utf8")),
        false,
        `[${profile}] Decrypted .jse leaked interpolated TemplateExpression string fragment!`,
      );
      assert.equal(decryptedInner.includes(Buffer.from(SECRET_METHOD_IDENTIFIER, "utf8")), false);
      assert.equal(decryptedInner.includes(Buffer.from(AOT_SECRET_PEPPER, "utf8")), false);
      assert.equal(decryptedInner.includes(Buffer.from(AOT_EXPORT_FN_DAMAGE, "utf8")), false);
      assert.equal(decryptedInner.includes(Buffer.from(AOT_EXPORT_FN_SIG, "utf8")), false);
      assert.equal(decryptedInner.includes(Buffer.from("scripts/VaultController.js", "utf8")), false);
      assert.equal(decryptedInner.includes(Buffer.from("combat_kernel", "utf8")), false);
      for (const sdkLeak of [
        "godottsx/worker-runtime",
        "godottsx/behaviour-runtime",
        "godottsx/godot-typed-api",
        "godottsx/godot-native-containers",
        "godottsx/godot",
        "JSB_METHOD_NOT_BOUND",
        "JSB_OBJECT_DISPOSED",
        "__jb_s",
        "__jb_m",
        "__jb_r",
      ]) {
        assert.equal(
          decryptedInner.includes(Buffer.from(sdkLeak, "utf8")),
          false,
          `[${profile}] Decrypted .jse leaked GodotTSX framework SDK path/symbol: ${sdkLeak}`,
        );
      }
      assert.equal(parsedJse.manifest._af, undefined, `[${profile}] .jse manifest must not reference external _af file`);
      assert.equal(parsedJse.manifest._ah, undefined, `[${profile}] .jse manifest must not reference external _ah hmac`);

      // Verify SDK Glue Internalization + @gdclass C++20 Promotion:
      // core_data.pak must contain ONLY ["_0.js"] (ZERO external _1.js.._17.js framework modules!),
      // and _0.js V8 bytecode must NOT contain promoted C++20 class VaultReceiver!
      assert.deepEqual(
        parsedJse.manifest.modules,
        ["_0.js"],
        `[${profile}] SDK glue must be internalized: expected ONLY ["_0.js"] in manifest, got ${JSON.stringify(parsedJse.manifest.modules)}`,
      );
      assert.equal(
        parsedJse.modules.length,
        1,
        `[${profile}] Expected exactly 1 V8 bytecode module (_0.js) in hybrid mode, got ${parsedJse.modules.length}`,
      );

      // Verify sealed PCK resource integrity manifest (_pi) + host EXE .text SHA-256 (eh) inside binary v3 .jse
      assert.ok(parsedJse.manifest._pi && parsedJse.manifest._pi.strict === true, `[${profile}] .jse must seal strict _pi manifest`);
      assert.equal(parsedJse.manifest._pi.ms, "res://scenes/main.tscn");
      assert.equal(
        parsedJse.manifest._pi.eh,
        computePeTextSectionInfo(fs.readFileSync(exePath)).sha256.toString("hex"),
        `[${profile}] .jse _pi.eh must seal host VaultGame.exe .text SHA-256`,
      );
      assert.ok(parsedJse.manifest._pi.fh["res://project.godot"]);
      assert.ok(parsedJse.manifest._pi.fh["res://scenes/main.tscn"]);
      assert.ok(parsedJse.manifest._pi.fh["res://scenes/boot_probe.gd"]);

      // FOR_ENCRYPTION_AI.md Container & V8 Header Zero-Leak Audit:
      // Section 1 control envelope must NOT contain JSON manifest/metadata tags or line numbers,
      // and Section 2 module records must NOT expose V8 0xC0DE magic or versionTag!
      for (const containerBeacon of [
        "buildMode",
        "protected-v8-bytecode",
        "runtimeContract",
        "moduleFormat",
        '"line":',
      ]) {
        assert.equal(
          parsedJse.ctrlPlaintext.includes(Buffer.from(containerBeacon, "utf8")),
          false,
          `[${profile}] v3 .jse control section leaked JSON metadata beacon: ${containerBeacon}`,
        );
      }
      const v8VerTagLe = Buffer.alloc(4);
      v8VerTagLe.writeUInt32LE(parsedJse.v8VersionTag >>> 0, 0);
      for (const modEntry of parsedJse.modules) {
        if (modEntry.utf16Length > 0) {
          const scrambledTop16 = modEntry.scrambledPayload.readUInt32LE(0) >>> 16;
          assert.notEqual(
            scrambledTop16,
            0xc0de,
            `[${profile}] Module ${modEntry.moduleId} scrambled payload still starts with V8 0xC0DE magic!`,
          );
          assert.equal(
            modEntry.scrambledPayload.subarray(0, 16).includes(v8VerTagLe),
            false,
            `[${profile}] Module ${modEntry.moduleId} scrambled header still exposes V8 versionTag!`,
          );
          assert.equal(
            modEntry.bytecode.readUInt32LE(0) >>> 16,
            0xc0de,
            `[${profile}] Unscrambled V8 CachedData must restore valid 0xC0DE magic`,
          );
          for (const bannedSdkSym of [
            "GodotBehaviour",
            "GodotBehaviourRegistry",
            "GodotTypedApi",
            "WorkerPool",
            "GODOT_TYPED_CLASS_IDS",
            "GODOT_FULL_CLASS_IDS",
          ]) {
            assert.equal(
              modEntry.bytecode.includes(Buffer.from(bannedSdkSym, "ascii")),
              false,
              `[${profile}] Module ${modEntry.moduleId} decrypted V8 bytecode leaked framework SDK symbol: ${bannedSdkSym}`,
            );
          }
        }
      }

      const mergedMod = parsedJse.modules.find((m) => m.moduleId === "_0.js");
      assert.ok(mergedMod && mergedMod.bytecode.length >= 128, `[${profile}] Expected _0.js V8 bytecode module`);
      assert.equal(
        mergedMod.bytecode.includes(Buffer.from("VaultReceiver", "utf8")),
        false,
        `[${profile}] Promoted C++20 @gdclass VaultReceiver must produce ZERO V8 bytecode inside _0.js!`,
      );
      assert.equal(
        mergedMod.bytecode.includes(Buffer.from("onVaultComputed", "utf8")),
        false,
        `[${profile}] Promoted C++20 method onVaultComputed must NOT appear in plaintext inside _0.js V8 bytecode!`,
      );
      // Needle A: 32-byte V8 SerializedCodeData header of _0.js (proves entry.bytecode buffer has 0 CoW copies in RAM)
      // Needle B: 36-byte decrypted .jse Section 1 control envelope slice (proves decrypted .jse control buffer is wiped from RAM!)
      const bcNeedleHeaderHex = mergedMod.bytecode.subarray(0, 32).toString("hex");
      const bcNeedleMidHex = parsedJse.ctrlPlaintext.subarray(4, 40).toString("hex");

      // 3. Audit stamped shipping gd_native_core.dll raw bytes: Whitebox Ed25519 pubkey, CreateCodeCache ud2 destruction, FindCrypt & landmarks
      const dllBytes = fs.readFileSync(dllPath);
      assert.equal(dllBytes.includes(SLOT_LOCATOR_MAGIC), false);
      assert.equal(dllBytes.includes(VM_SLOT_LOCATOR_MAGIC), false, `[${profile}] Stamped DLL leaked GtxMicroVm locator magic`);
      assert.equal(dllBytes.includes(ED25519_PUBKEY_SLOT_MAGIC), false, `[${profile}] Stamped DLL leaked Ed25519 pubkey slot magic`);
      for (let s = 0; s < SHARD_LOCATOR_MAGICS.length; s += 1) {
        assert.equal(dllBytes.includes(SHARD_LOCATOR_MAGICS[s]), false, `[${profile}] Stamped DLL leaked shard #${s} locator magic`);
      }
      assert.equal(dllBytes.includes(rawKeyBytes), false);
      assert.equal(dllBytes.includes(edSeedBytes), false, `[${profile}] Stamped DLL MUST NEVER contain Ed25519 private seed!`);
      assert.equal(dllBytes.includes(projEd25519.publicKey32), false, `[${profile}] Ed25519 public key must be whitebox-masked, not plaintext!`);
      assert.equal(dllBytes.includes(Buffer.from(AOT_SECRET_PEPPER, "utf8")), false, `[${profile}] Monolithic C++20 DLL leaked AOT_SECRET_PEPPER!`);
      assert.equal(dllBytes.includes(Buffer.from("VaultReceiver", "utf8")), false, `[${profile}] Monolithic C++20 DLL leaked @gdclass name VaultReceiver!`);
      assert.equal(dllBytes.includes(Buffer.from("onVaultComputed", "utf8")), false, `[${profile}] Monolithic C++20 DLL leaked method name onVaultComputed!`);

      // Verify per-export polymorphic micro-VM synthesis: two stamps of the same shipping DLL with the same key
      // must produce completely distinct 256-entry homomorphic opcode LUTs, constant pools, and VM bytecode!
      {
        const unstampedShippingBuf = fs.readFileSync(resolveWindowsShippingDllPath(root, projDir, profile));
        const stampA = stampShippingDllKey(unstampedShippingBuf, rawKeyBytes);
        const stampB = stampShippingDllKey(unstampedShippingBuf, rawKeyBytes);
        const rawVmA = stampA.stampedDll.subarray(stampA.vmSlotOffset, stampA.vmSlotOffset + 768);
        const rawVmB = stampB.stampedDll.subarray(stampB.vmSlotOffset, stampB.vmSlotOffset + 768);
        assert.equal(rawVmA.equals(rawVmB), false, `[${profile}] Two exports must synthesize distinct encrypted micro-VM images`);
        const tInfo = computePeTextSectionInfo(stampA.stampedDll);
        const exeInfo = computePeTextSectionInfo(fs.readFileSync(exePath));
        const jointBindSha32 = crypto.createHash("sha256").update(tInfo.sha256).update(exeInfo.sha256).digest();
        const vmA = unwrapGtxVmProgramImage(rawVmA, jointBindSha32);
        const vmB = unwrapGtxVmProgramImage(rawVmB, jointBindSha32);
        assert.equal(vmA.opLut.equals(vmB.opLut), false, `[${profile}] Two exports must synthesize distinct homomorphic opcode LUTs`);

        // Negative test: loading DLL into foreign host (e.g. python.exe where exe .text != the exported game .exe .text)
        // produces wrong bind key, scrambling GtxMicroVm opcode LUT & bytecode so rawKeyBytes CANNOT be recovered!
        {
          const foreignExeBindSha = crypto
            .createHash("sha256")
            .update(tInfo.sha256)
            .update(crypto.randomBytes(32))
            .digest();
          const foreignVm = unwrapGtxVmProgramImage(rawVmA, foreignExeBindSha);
          const foreignRecovered = Buffer.alloc(32, 0);
          for (let s = 0; s < 4; s += 1) {
            const off = stampA.shardOffsets[s];
            const seed16 = stampA.stampedDll.subarray(off + 16, off + 32);
            const maskedShare = stampA.stampedDll.subarray(off + 32, off + 64);
            const mask32 = wbDeriveShardMaskViaVm(foreignVm, s, seed16, foreignExeBindSha);
            for (let b = 0; b < 32; b += 1) {
              foreignRecovered[b] ^= maskedShare[b] ^ mask32[b];
            }
          }
          assert.equal(
            foreignRecovered.equals(rawKeyBytes),
            false,
            `[${profile}] Foreign host EXE .text must NEVER recover masterKey32 from GtxMicroVm!`,
          );
        }

        for (const st of [
          { tag: "A", dll: stampA.stampedDll, shards: stampA.shardOffsets, vm: vmA },
          { tag: "B", dll: stampB.stampedDll, shards: stampB.shardOffsets, vm: vmB },
        ]) {
          const recovered = Buffer.alloc(32, 0);
          for (let s = 0; s < 4; s += 1) {
            const off = st.shards[s];
            const seed16 = st.dll.subarray(off + 16, off + 32);
            const maskedShare = st.dll.subarray(off + 32, off + 64);
            const mask32 = wbDeriveShardMaskViaVm(st.vm, s, seed16, jointBindSha32);
            for (let b = 0; b < 32; b += 1) {
              recovered[b] ^= maskedShare[b] ^ mask32[b];
            }
          }
          assert.equal(recovered.equals(rawKeyBytes), true, `[${profile}] Polymorphic micro-VM ${st.tag} failed 4-shard key recovery`);
        }
      }

      // Acceptance #3b: Zero plaintext SHA256_K & ChaCha20 "expand 32-byte k" FindCrypt constants in binary!
      assert.equal(
        dllBytes.includes(Buffer.from("982f8a4291443771b5c0fbcf", "hex")),
        false,
        `[${profile}] Shipping DLL leaked plaintext SHA256_K (LE) FindCrypt constant!`,
      );
      assert.equal(
        dllBytes.includes(Buffer.from("428a2f9871374491b5c0fbcf", "hex")),
        false,
        `[${profile}] Shipping DLL leaked plaintext SHA256_K (BE) FindCrypt constant!`,
      );
      assert.equal(
        dllBytes.includes(Buffer.from("expand 32-byte k", "ascii")),
        false,
        `[${profile}] Shipping DLL leaked plaintext ChaCha20 'expand 32-byte k' constant!`,
      );

      // Verify minimal PE Export Table, /DEBUG:NONE & physical COMDAT elimination of v8::ScriptCompiler::CreateCodeCache + CodeSerializer::Serialize in .text!
      const rtPeInfo = parsePeExportsAndDebugInfo(dllBytes);
      assert.deepEqual(
        rtPeInfo.exports,
        [STEALTH_GDEXT_ENTRY_SYMBOL],
        `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} must ONLY export ${STEALTH_GDEXT_ENTRY_SYMBOL} (got ${rtPeInfo.exports.join(",")})`,
      );
      const rtTextSec = rtPeInfo.sections.find((s) => s.name === ".text");
      assert.ok(rtTextSec, `[${profile}] Expected .text section in ${STEALTH_RUNTIME_DLL_NAME}`);
      const rtTextSlice = dllBytes.subarray(rtTextSec.raw, rtTextSec.raw + Math.min(rtTextSec.vs || rtTextSec.rs, rtTextSec.rs));
      const createCodeCachePrologue46 = Buffer.from(
        "504889c848c7c10000fcff482308488b4908488b49404c8d812030ffff80b9602e000001740c4c89c14889c258e9",
        "hex",
      );
      const codeSerializerSerializePrologue36 = Buffer.from(
        "4157415641554154565755534881ec380300000f29b424200300004889d74889ce488b05",
        "hex",
      );
      const devCompilerBytes = fs.readFileSync(resolveWindowsCompilerDllPath(root, projDir, profile));
      assert.equal(
        devCompilerBytes.includes(createCodeCachePrologue46) && devCompilerBytes.includes(codeSerializerSerializePrologue36),
        true,
        `[${profile}] Positive control: offline dev compiler DLL must contain V8 CreateCodeCache + CodeSerializer::Serialize`,
      );
      assert.equal(
        rtTextSlice.includes(createCodeCachePrologue46),
        false,
        `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} .text MUST NOT contain v8::ScriptCompiler::CreateCodeCache machine code!`,
      );
      assert.equal(
        rtTextSlice.includes(codeSerializerSerializePrologue36),
        false,
        `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} .text MUST NOT contain v8::internal::CodeSerializer::Serialize machine code!`,
      );
      assert.equal(rtPeInfo.dbgRva, 0, `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} must have /DEBUG:NONE (dbgRva=0)`);
      assert.equal(rtPeInfo.hasPdb, false, `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} leaked .pdb string`);
      assert.equal(
        /godottsx/i.test(dllBytes.toString("latin1")),
        false,
        `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} leaked 'godottsx' brand/architectural string!`,
      );
      assert.equal(
        dllBytes.includes(Buffer.from("godottsx", "utf16le")) ||
          dllBytes.includes(Buffer.from("GodotTSX", "utf16le")) ||
          dllBytes.includes(Buffer.from("J\0\0\0s\0\0\0B\0\0\0r\0\0\0a\0\0\0d\0\0\0g\0\0\0e\0\0\0", "latin1")) ||
          dllBytes.includes(Buffer.from("j\0\0\0s\0\0\0b\0\0\0r\0\0\0a\0\0\0d\0\0\0g\0\0\0e\0\0\0", "latin1")),
        false,
        `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} leaked UTF-16LE / UTF-32LE 'GodotTSX' GDCLASS string!`,
      );
      assert.equal(
        dllBytes.includes(Buffer.from(".?AV", "ascii")) && /godot@@/.test(dllBytes.toString("latin1")),
        false,
        `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} leaked C++ RTTI godot@@ TypeDescriptor!`,
      );
      assert.equal(
        dllBytes.includes(Buffer.from("godot_cpp/", "ascii")) || dllBytes.includes(Buffer.from(".tools\\godot-cpp", "ascii")),
        false,
        `[${profile}] Shipping ${STEALTH_RUNTIME_DLL_NAME} leaked godot-cpp host __FILE__ path!`,
      );

      for (const landmark of [
        "JSBPK001",
        "godottsx-jse-",
        "jb-c2",
        "jb-m2",
        "jb-aot-v2",
        "jb_k0",
        "GODOTTSX_BUNDLE_HEX_KEY",
        "JSBPSTUB1",
        "override.cfg",
        "NtQueryInformationProcess",
        "__godottsxNativeModuleFactories",
        "shipping_requires_protected_bundle",
        "protected_bundle_auth_failed",
        "devtools://devtools/bundled/js_app.html",
        "start_cdp_inspector",
        "evaluate_debug_expression",
        "get_recent_console_entries",
        "get_default_runtime",
        "__godottsxNativeHotRequireModules",
        "createV8FastSuite",
        "godottsx-v8-fast-suite.js",
        "godottsx-v8-console-capture.js",
        "godottsx-native-bootstrap.js",
        "godottsx-native-host-bootstrap.js",
        "godottsx-native-puerts-host-bootstrap.js",
        "String.fromCharCode(95",
        'from "godottsx/godot"',
        // FOR_ENCRYPTION_AI.md Section II.1 & IV.1 & VI[4] complete zero-leak string audit:
        "__godottsxReceiveGodotEvent",
        "__godottsxNativeReceiveGodotEvent",
        "__godottsxBackendTypedObjectRef",
        "__godottsxNativeModuleSources",
        "__godottsxNativeBundleManifest",
        "godottsx-native-install-commonjs-bundle.js",
        "__godottsxNativeInstallCommonJsBundle",
        "external_object_register_failed",
        "typedClassId",
        "typedObjectHandle",
        "callbackId",
        "signalName",
        "\0sourcePath\0",
        "backendError",
        "manifestPath",
        "godottsx-bundle-source-image-v1",
        "protected-v8-bytecode",
        "bytecodeModules",
        "worker_bytecode_dummy_alloc_failed",
        "worker_bytecode_consume_failed",
        "worker_bytecode_factory_failed",
        "worker_bytecode_entry_invalid",
        "ScriptCompiler::CreateCodeCache",
        "v8::ScriptCompiler::CompileUnboundScript",
        "13.6.233.17",
        "__godottsx",
        "GODOTTSX_NO_SECURITY_ALERT",
        "[JSB_SECURITY_ABORT]",
        "LdrRegisterDllNotification",
        "SetSecurityInfo",
        "WinVerifyTrust",
        "gtx-uvm4",
        "bundleManifestPath",
        "hasPhysicsProcessHook",
        "customMethods",
        "propertyHint",
        "VariantCell",
        "runtime-pointer-map",
        "PREDELETE",
      ]) {
        assert.equal(
          dllBytes.includes(Buffer.from(landmark, "ascii")),
          false,
          `[${profile}] Shipping godottsx_runtime.dll leaked landmark string: ${landmark}`,
        );
      }

      // 4. Acceptance #1 & #3a: Live Execution + Two-Point Live Process RAM Scan (Frame 2 + Frame 5, Zero CoW Bytecode & Zero Raw AOT PE Header in RAM) + Global Scrub + ClassDB Audit
      const cdpProbePort = profile === "compact" ? 29341 : 29342;
      const memScanF2AckPath = path.join(tempBase, `memscan-f2-ack-${profile}.flag`);
      if (fs.existsSync(memScanF2AckPath)) fs.unlinkSync(memScanF2AckPath);
      const child = childProcess.spawn(exePath, ["--headless"], {
        cwd: outDir,
        env: {
          ...process.env,
          VAULT_HOLD_FOR_MEMSCAN: "1",
          VAULT_MEMSCAN_F2_ACK_FILE: memScanF2AckPath,
          GODOTTSX_INSPECTOR_PORT: String(cdpProbePort),
          GODOTTSX_INSPECTOR_WAIT: "1",
          GODOTTSX_HOT_RELOAD: "1",
        },
        windowsHide: true,
      });

      let stdout = "";
      let stderr = "";
      let memScanEarlyDone = false;
      let memScanEarlyOutput = "";
      let memScanDone = false;
      let memScanOutput = "";

      const frameworkKernelNeedleHex = Buffer.from("String.fromCharCode(95", "ascii").toString("hex");

      const runLiveMemScanIfReady = () => {
        if (!memScanEarlyDone && stdout.includes("[READY_FOR_MEMSCAN_F2]")) {
          memScanEarlyDone = true;
          const earlyRes = childProcess.spawnSync(
            memScannerExe,
            [String(child.pid), bcNeedleHeaderHex, bcNeedleMidHex, frameworkKernelNeedleHex],
            { encoding: "utf8", windowsHide: true, timeout: 10000 },
          );
          memScanEarlyOutput = `${earlyRes.stdout || ""}\n${earlyRes.stderr || ""}`.trim();
          // Release frame 2 barrier without killing the process so execution continues to frame 5.
          fs.writeFileSync(memScanF2AckPath, "ok", "utf8");
        }
        if (memScanDone || !stdout.includes("[READY_FOR_MEMSCAN]")) return;
        memScanDone = true;
        const scanRes = childProcess.spawnSync(
          memScannerExe,
          [String(child.pid), bcNeedleHeaderHex, bcNeedleMidHex, frameworkKernelNeedleHex],
          { encoding: "utf8", windowsHide: true, timeout: 10000 },
        );
        memScanOutput = `${scanRes.stdout || ""}\n${scanRes.stderr || ""}`.trim();
        try {
          child.kill();
        } catch {
          // process may exit naturally right after
        }
      };

      child.stdout.on("data", (d) => {
        stdout += d.toString("utf8");
        runLiveMemScanIfReady();
      });
      child.stderr.on("data", (d) => {
        stderr += d.toString("utf8");
      });

      const exitWaitPromise = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill();
          reject(new Error(`[${profile}] Game.exe timed out\n${stdout}\n${stderr}`));
        }, 45000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });

      const portRefused = await checkTcpPortRefused(cdpProbePort);
      assert.equal(portRefused, true, `[${profile}] Shipping Game.exe must refuse GODOTTSX_INSPECTOR_PORT`);

      await exitWaitPromise;

      const combinedOut = `${stdout}\n${stderr}`;
      assert.equal(
        combinedOut.includes(
          `[VAULT_RESULT] profile=${profile} seed=7 digest=${expected.digest} aot=${expected.aotStr} leaked=false globalsClean=true`,
        ),
        true,
        `[${profile}] Output or globalThis scrub check failed:\nExpected digest=${expected.digest} aot=${expected.aotStr} globalsClean=true\nActual:\n${combinedOut}`,
      );
      assert.match(
        combinedOut,
        /\[SHIPPING_API_AUDIT\] anyForbidden=false unexpectedOwn=0/,
        `[${profile}] Shipping ClassDB exposed forbidden methods:\n${combinedOut}`,
      );
      assert.match(
        combinedOut,
        /\[HOTPATCH_AUDIT\] hotpatchOk=true/,
        `[${profile}] Ed25519-authenticated Hot-Update Slot Override (__jsb_ho) verification failed:\n${combinedOut}`,
      );
      assert.match(
        combinedOut,
        /\[BUILTIN_LOCK_AUDIT\] lockedOk=true/,
        `[${profile}] Frozen builtin & locked runtime global tamper-rejection check failed:\n${combinedOut}`,
      );
      assert.match(
        combinedOut,
        /\[PROTO_TAMPER_AUDIT\] otherProtoOk=true derivedProtoOk=true ownMethodOk=true untamperedOk=true/,
        `[${profile}] Shipping _process prototype & own-method tamper detection failed:\n${combinedOut}`,
      );
      assert.equal(memScanEarlyDone, true, `[${profile}] Frame-2 live process memory scan did not trigger:\n${combinedOut}`);
      assert.equal(memScanDone, true, `[${profile}] Frame-5 live process memory scan did not trigger:\n${combinedOut}`);
      for (const [label, outputText] of [
        ["frame2", memScanEarlyOutput],
        ["frame5", memScanOutput],
      ]) {
        const scanMatch = outputText.match(
          /MEMSCAN_OK DACL_BLOCKED=(\d+) SCANNED_BYTES=(\d+) HITS_A=(\d+) HITS_B=(\d+) HITS_C=(\d+)/,
        );
        assert.ok(scanMatch, `[${profile}/${label}] Live RAM scanner failed: ${outputText}`);
        assert.equal(
          Number(scanMatch[1]),
          1,
          `[${profile}/${label}] Process kernel DACL failed to block unprivileged OpenProcess(PROCESS_VM_READ | WRITE_DAC)! ${outputText}`,
        );
        assert.ok(
          Number(scanMatch[2]) > 20 * 1024 * 1024,
          `[${profile}/${label}] Expected >20MB scanned RAM, got ${scanMatch[2]}`,
        );
        assert.equal(
          Number(scanMatch[3]),
          0,
          `[${profile}/${label}] Plaintext V8 bytecode header still present in live process RAM (CoW leak)! ${outputText}`,
        );
        assert.equal(
          Number(scanMatch[4]),
          0,
          `[${profile}/${label}] Decrypted AOT PE header/container still present in live process RAM! ${outputText}`,
        );
        assert.equal(
          Number(scanMatch[5]),
          0,
          `[${profile}/${label}] Framework C++ embedded JS kernel source leaked in live process V8 heap / RAM! ${outputText}`,
        );
      }

      // 4b. Windowed GUI Positive Control (non-headless loads shell32.dll / user32.dll / vulkan-1.dll + signed GPU/overlay layers):
      // Verify legitimate Windows GUI system forwarders & signed Vulkan implicit layers never trigger false-positive E_ENV_799!
      const guiCleanRun = childProcess.spawnSync(exePath, ["--quit-after", "6"], {
        cwd: outDir,
        env: { ...process.env, GDC_SILENT_ENV_GUARD: "1" },
        encoding: "utf8",
        windowsHide: true,
        timeout: 45000,
      });
      assert.equal(
        guiCleanRun.status,
        0,
        `[${profile}] Windowed GUI launch (non-headless) tripped false-positive security abort! status=${guiCleanRun.status}\n${guiCleanRun.stdout}\n${guiCleanRun.stderr}`,
      );
      assert.match(
        `${guiCleanRun.stdout || ""}\n${guiCleanRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] Windowed GUI launch must execute VaultController cleanly!`,
      );

      // 5. Acceptance #2: PCK Repack Positive Control + Tamper (.tscn) + Malicious .gd Injection + override.cfg Rejection!
      const cloneEntries = () => {
        const m = new Map();
        for (const [k, v] of pckEntries.entries()) {
          m.set(k, Buffer.from(v.bytes));
        }
        return m;
      };

      // 5a. Positive Control: Repacking identical untouched entries must run cleanly (3 files only!)
      const repackCleanDir = path.join(tempBase, `repack-clean-${profile}`);
      fs.mkdirSync(repackCleanDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(repackCleanDir, "VaultGame.exe"));
      linkOrCopyFile(dllPath, path.join(repackCleanDir, STEALTH_RUNTIME_DLL_NAME));
      fs.writeFileSync(path.join(repackCleanDir, "VaultGame.pck"), writeGodotPckV3(cloneEntries()));
      const cleanRepackRun = childProcess.spawnSync(
        path.join(repackCleanDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "12"],
        {
          cwd: repackCleanDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.match(
        `${cleanRepackRun.stdout || ""}\n${cleanRepackRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] Untouched repacked PCK positive control must succeed (status=${cleanRepackRun.status}, signal=${cleanRepackRun.signal}, err=${cleanRepackRun.error && cleanRepackRun.error.message})`,
      );

      // 5b. Attack Vector: Modify scenes/main.tscn inside .pck (e.g. changing property or attaching script) -> MUST REJECT!
      const badSceneEntries = cloneEntries();
      const origMainTscn = badSceneEntries.get("scenes/main.tscn").toString("utf8");
      badSceneEntries.set(
        "scenes/main.tscn",
        Buffer.from(origMainTscn.replace("seedMultiplier = 7", "seedMultiplier = 9"), "utf8"),
      );
      const badSceneDir = path.join(tempBase, `pck-tamper-tscn-${profile}`);
      fs.mkdirSync(badSceneDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(badSceneDir, "VaultGame.exe"));
      linkOrCopyFile(dllPath, path.join(badSceneDir, STEALTH_RUNTIME_DLL_NAME));
      fs.writeFileSync(path.join(badSceneDir, "VaultGame.pck"), writeGodotPckV3(badSceneEntries));
      const badSceneRun = childProcess.spawnSync(
        path.join(badSceneDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: badSceneDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.doesNotMatch(
        `${badSceneRun.stdout || ""}\n${badSceneRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] Modified .tscn inside .pck must be rejected by sealed SHA-256 verification!`,
      );

      // 5c. Attack Vector: Inject unauthorized malicious .gd script into .pck -> MUST REJECT!
      const evilGdEntries = cloneEntries();
      evilGdEntries.set(
        "scenes/evil_backdoor.gd",
        Buffer.from('extends Node\nfunc _ready() -> void:\n\tprint("[EVIL_GD_RAN]")\n', "utf8"),
      );
      const evilGdDir = path.join(tempBase, `pck-inject-gd-${profile}`);
      fs.mkdirSync(evilGdDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(evilGdDir, "VaultGame.exe"));
      linkOrCopyFile(dllPath, path.join(evilGdDir, STEALTH_RUNTIME_DLL_NAME));
      fs.writeFileSync(path.join(evilGdDir, "VaultGame.pck"), writeGodotPckV3(evilGdEntries));
      const evilGdRun = childProcess.spawnSync(
        path.join(evilGdDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: evilGdDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.doesNotMatch(
        `${evilGdRun.stdout || ""}\n${evilGdRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] Injected unauthorized .gd inside .pck must be blocked by res:// whitelist scan!`,
      );

      // 5d. Attack Vector: Drop external override.cfg beside Game.exe -> MUST REJECT!
      const ovrDir = path.join(tempBase, `override-cfg-${profile}`);
      fs.mkdirSync(ovrDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(ovrDir, "VaultGame.exe"));
      linkOrCopyFile(pckPath, path.join(ovrDir, "VaultGame.pck"));
      linkOrCopyFile(dllPath, path.join(ovrDir, STEALTH_RUNTIME_DLL_NAME));
      fs.writeFileSync(path.join(ovrDir, "override.cfg"), '[application]\nconfig/name="Hijacked"\n', "utf8");
      const ovrRun = childProcess.spawnSync(
        path.join(ovrDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: ovrDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.doesNotMatch(
        `${ovrRun.stdout || ""}\n${ovrRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] External override.cfg beside Game.exe must be rejected!`,
      );

      // 5e. Attack Vector (v5 Anti-Secondary-Repacking / 防二次封包):
      // Even if an attacker dumps masterKey32 + decrypted .jse modules + valid _pi hashes from RAM and repacks core_data.pak
      // (either signed with an attacker-generated Ed25519 keypair or unsigned) against the official untouched gd_native_core.dll,
      // offline Ed25519 public-key verification MUST mathematically reject the secondary-repacked .pck!
      {
        const attackerEd = ed25519KeyPairFromSeed32(crypto.randomBytes(32));
        const forgedSignedPak = packProtectedBundleJse({
          parsedManifest: parsedJse.manifest,
          scriptMetadataMap: parsedJse.scriptMeta,
          bytecodeModules: parsedJse.modules.map((m) => ({
            moduleId: m.moduleId,
            utf16Length: m.utf16Length,
            bytecode: m.bytecode,
          })),
          masterKey32: rawKeyBytes,
          profile,
          v8VersionTag: parsedJse.v8VersionTag,
          astObfuscated: true,
          aotPayload: null,
          pckIntegrityManifest: parsedJse.manifest._pi,
          monolithicCpp20: true,
          ed25519PrivateKey: attackerEd.privateKey,
        });
        const secRepackEntries = cloneEntries();
        secRepackEntries.set(stealthArchivePckKey, forgedSignedPak);
        const secRepackDir = path.join(tempBase, `secondary-repack-forged-sig-${profile}`);
        fs.mkdirSync(secRepackDir, { recursive: true });
        linkOrCopyFile(exePath, path.join(secRepackDir, "VaultGame.exe"));
        linkOrCopyFile(dllPath, path.join(secRepackDir, STEALTH_RUNTIME_DLL_NAME));
        fs.writeFileSync(path.join(secRepackDir, "VaultGame.pck"), writeGodotPckV3(secRepackEntries));
        const secRepackRun = childProcess.spawnSync(
          path.join(secRepackDir, "VaultGame.exe"),
          ["--headless", "--quit-after", "10"],
          {
            cwd: secRepackDir,
            encoding: "utf8",
            windowsHide: true,
            timeout: 45000,
          },
        );
        assert.doesNotMatch(
          `${secRepackRun.stdout || ""}\n${secRepackRun.stderr || ""}`,
          /\[VAULT_RESULT\]/,
          `[${profile}] Secondary-repacked core_data.pak signed by attacker Ed25519 key (even with REAL masterKey32!) MUST be rejected!`,
        );
      }

      // 6. Attack Vector: Inline Patch / Software Breakpoint (0xCC) inside .text of gd_native_core.dll -> poisons whitebox master_key!
      const patchedTextDir = path.join(tempBase, `patched-text-${profile}`);
      fs.mkdirSync(patchedTextDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(patchedTextDir, "VaultGame.exe"));
      linkOrCopyFile(pckPath, path.join(patchedTextDir, "VaultGame.pck"));
      const patchedDll = Buffer.from(dllBytes);
      const textInfo = computePeTextSectionInfo(patchedDll);
      patchedDll[textInfo.rawStart + textInfo.hashedLength - 4] ^= 0xcc;
      recomputePeChecksumForTest(patchedDll);
      fs.writeFileSync(path.join(patchedTextDir, STEALTH_RUNTIME_DLL_NAME), patchedDll);
      const patchedTextRun = childProcess.spawnSync(
        path.join(patchedTextDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: patchedTextDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.doesNotMatch(
        `${patchedTextRun.stdout || ""}\n${patchedTextRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] Any byte modification inside .text must poison whitebox key derivation and fail decryption!`,
      );

      // 6b. Attack Vector (FOR_ENCRYPTION_AI.md Round 12): Proxy Forwarder DLL hijack
      // Rename real stamped gd_native_core.dll -> gd_native_orig.dll, drop proxy gd_native_core.dll
      // forwarding gd_native_core_init -> gd_native_orig.gd_native_core_init with 0 PCK edits!
      const proxyAttackDir = path.join(tempBase, `proxy-forwarder-${profile}`);
      fs.mkdirSync(proxyAttackDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(proxyAttackDir, "VaultGame.exe"));
      linkOrCopyFile(pckPath, path.join(proxyAttackDir, "VaultGame.pck"));
      fs.copyFileSync(dllPath, path.join(proxyAttackDir, "gd_native_orig.dll"));
      fs.copyFileSync(proxyForwarderDll, path.join(proxyAttackDir, STEALTH_RUNTIME_DLL_NAME));
      const proxyRun = childProcess.spawnSync(
        path.join(proxyAttackDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: proxyAttackDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.equal(
        fs.existsSync(path.join(proxyAttackDir, "proxy_dllmain_ran.txt")),
        true,
        `[${profile}] Proxy forwarder DllMain should have executed in VaultGame.exe to prove authentic Round 12 setup`,
      );
      assert.notEqual(
        proxyRun.status,
        0,
        `[${profile}] Proxy Forwarder DLL hijack must immediately fast-fail terminate with non-zero exit code!`,
      );
      assert.match(
        `${proxyRun.stdout || ""}\n${proxyRun.stderr || ""}`,
        /\[E_ENV_799\]/,
        `[${profile}] Proxy Forwarder DLL hijack must trigger shipping security fast-fail abort!`,
      );
      assert.doesNotMatch(
        `${proxyRun.stdout || ""}\n${proxyRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] Round 12 Proxy Forwarder DLL hijack (gd_native_orig.dll + forwarder) MUST be blocked!`,
      );

      // 6c. Attack Vector: Unauthorized sideloaded DLL in exe_dir alongside untouched EXE + PCK + runtime DLL -> MUST REJECT!
      const sideloadAttackDir = path.join(tempBase, `sideload-dll-${profile}`);
      fs.mkdirSync(sideloadAttackDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(sideloadAttackDir, "VaultGame.exe"));
      linkOrCopyFile(pckPath, path.join(sideloadAttackDir, "VaultGame.pck"));
      linkOrCopyFile(dllPath, path.join(sideloadAttackDir, STEALTH_RUNTIME_DLL_NAME));
      fs.copyFileSync(sideloadDummyDll, path.join(sideloadAttackDir, "extra_hook.dll"));
      const sideloadRun = childProcess.spawnSync(
        path.join(sideloadAttackDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: sideloadAttackDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.notEqual(
        sideloadRun.status,
        0,
        `[${profile}] Unauthorized sideloaded DLL must immediately fast-fail terminate with non-zero exit code!`,
      );
      assert.doesNotMatch(
        `${sideloadRun.stdout || ""}\n${sideloadRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] Unauthorized sideloaded DLL in exe_dir MUST be blocked!`,
      );

      // 6d. Attack Vector: Patch 1 byte inside host VaultGame.exe .text section -> sealed _pi.eh MUST REJECT!
      const patchedExeDir = path.join(tempBase, `patched-exe-${profile}`);
      fs.mkdirSync(patchedExeDir, { recursive: true });
      linkOrCopyFile(pckPath, path.join(patchedExeDir, "VaultGame.pck"));
      linkOrCopyFile(dllPath, path.join(patchedExeDir, STEALTH_RUNTIME_DLL_NAME));
      const patchedExeBytes = fs.readFileSync(exePath);
      const exeTextInfo = computePeTextSectionInfo(patchedExeBytes);
      patchedExeBytes[exeTextInfo.rawStart + exeTextInfo.hashedLength - 4] ^= 0x90;
      recomputePeChecksumForTest(patchedExeBytes);
      fs.writeFileSync(path.join(patchedExeDir, "VaultGame.exe"), patchedExeBytes);
      const patchedExeRun = childProcess.spawnSync(
        path.join(patchedExeDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: patchedExeDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.notEqual(
        patchedExeRun.status,
        0,
        `[${profile}] Modified host VaultGame.exe .text must fast-fail terminate with non-zero exit code!`,
      );
      assert.doesNotMatch(
        `${patchedExeRun.stdout || ""}\n${patchedExeRun.stderr || ""}`,
        /\[VAULT_RESULT\]/,
        `[${profile}] Modified host VaultGame.exe .text MUST be blocked by sealed _pi.eh SHA-256 verification!`,
      );

      // 6e. Attack Vector: Live mid-run CreateRemoteThread + LoadLibraryW dynamic DLL injection (both %TEMP% AND non-%TEMP% .probe subdirectory!)
      // Must BOTH block unprivileged OpenProcess via DACL AND kill elevated injection inside LdrDllNotification BEFORE DllMain executes!
      const customProbeSubdir = path.join(tempBase, `sub-probe-${profile}`);
      fs.mkdirSync(customProbeSubdir, { recursive: true });
      const osTmp = require("node:os").tmpdir();
      const injectionTargets = [
        { label: "temp-dir", dll: path.join(osTmp, `ai_dyn_probe_${process.pid}_${profile}.dll`) },
        { label: "custom-probe-subdir", dll: path.join(customProbeSubdir, "dumper_probe.dll") },
      ];
      for (const target of injectionTargets) {
        fs.copyFileSync(sideloadDummyDll, target.dll);
        const injWorkDir = path.join(tempBase, `inj-work-${target.label}-${profile}`);
        fs.mkdirSync(injWorkDir, { recursive: true });
        linkOrCopyFile(exePath, path.join(injWorkDir, "VaultGame.exe"));
        linkOrCopyFile(pckPath, path.join(injWorkDir, "VaultGame.pck"));
        linkOrCopyFile(dllPath, path.join(injWorkDir, STEALTH_RUNTIME_DLL_NAME));
        let testError = null;
        try {
          const injChild = childProcess.spawn(path.join(injWorkDir, "VaultGame.exe"), ["--headless"], {
            cwd: injWorkDir,
            env: {
              ...process.env,
              VAULT_HOLD_FOR_INJECT_TEST: "1",
            },
            windowsHide: true,
          });
          let injOut = "";
          let injErr = "";
          let helperStdout = "";
          let injectedTriggered = false;
          injChild.stdout.on("data", (d) => {
            injOut += d.toString("utf8");
            if (!injectedTriggered && injOut.includes("[READY_FOR_MEMSCAN]")) {
              injectedTriggered = true;
              const injRes = childProcess.spawnSync(remoteInjectorExe, [String(injChild.pid), target.dll], {
                encoding: "utf8",
                windowsHide: true,
                timeout: 8000,
              });
              helperStdout = `${injRes.stdout || ""}\n${injRes.stderr || ""}`.trim();
            }
          });
          injChild.stderr.on("data", (d) => {
            injErr += d.toString("utf8");
          });
          const injExit = await new Promise((resolve) => {
            const timer = setTimeout(() => {
              try {
                injChild.kill();
              } catch {}
              resolve({ code: 0, timedOut: true });
            }, 15000);
            injChild.once("close", (code, signal) => {
              clearTimeout(timer);
              resolve({ code, signal, timedOut: false });
            });
          });
          assert.equal(injectedTriggered, true, `[${profile}/${target.label}] Live process did not reach READY_FOR_MEMSCAN`);
          assert.match(
            helperStdout,
            /DACL_INJECT_BLOCKED=1/,
            `[${profile}/${target.label}] Kernel DACL failed to block unprivileged OpenProcess(PROCESS_CREATE_THREAD)! ${helperStdout}`,
          );
          assert.equal(injExit.timedOut, false, `[${profile}/${target.label}] Live injected process hung instead of fast-failing`);
          assert.notEqual(
            injExit.code,
            0,
            `[${profile}/${target.label}] Live DLL injection must trigger immediate non-zero fast-fail termination! out=${injOut} err=${injErr}`,
          );
          assert.match(
            `${injOut}\n${injErr}`,
            /\[E_ENV_799\]/,
            `[${profile}/${target.label}] Live DLL injection must emit [E_ENV_799] before fast-fail termination!`,
          );
          assert.equal(
            fs.existsSync(path.join(injWorkDir, "injected_dllmain_ran.txt")),
            false,
            `[${profile}/${target.label}] LdrRegisterDllNotification MUST terminate process BEFORE injected DllMain executes!`,
          );
        } catch (err) {
          testError = err;
          throw err;
        } finally {
          try {
            fs.rmSync(target.dll, { force: true, maxRetries: 20, retryDelay: 250 });
          } catch (cleanupErr) {
            // Never mask an assertion failure from try{} with a transient Windows file-handle lock (EPERM/EBUSY) during probe DLL cleanup.
            if (!testError) {
              console.warn(`[${profile}/${target.label}] Cleanup warning for ${target.dll}: ${cleanupErr.message}`);
            }
          }
        }
      }

      // 7. Attack Vector: Attach a real Windows Debugger (`DEBUG_ONLY_THIS_PROCESS`) -> Silent Key Poisoning must reject decryption!
      if (dbgRunnerExe) {
        const dbgRun = childProcess.spawnSync(dbgRunnerExe, [exePath, outDir], {
          cwd: outDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        });
        const dbgOut = `${dbgRun.stdout || ""}\n${dbgRun.stderr || ""}`;
        assert.equal(
          dbgOut.includes("[VAULT_RESULT]"),
          false,
          `[${profile}] Debugger-attached process must silently poison key stream and NEVER decrypt bundle!\n${dbgOut}`,
        );
      }

      // 8. Attack Vector: Flip 1 bit inside the encrypted control section or Ed25519 signature of .jse -> Ed25519 / Poly1305 must block!
      const badAotDir = path.join(tempBase, `tampered-aot-jse-${profile}`);
      fs.mkdirSync(badAotDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(badAotDir, "VaultGame.exe"));
      linkOrCopyFile(dllPath, path.join(badAotDir, STEALTH_RUNTIME_DLL_NAME));
      const tamperedAotPck = Buffer.from(pckBytes);
      tamperedAotPck[jseEntry.absOffset + 52 + 32] ^= 0x01;
      fs.writeFileSync(path.join(badAotDir, "VaultGame.pck"), tamperedAotPck);

      const badAotRun = childProcess.spawnSync(
        path.join(badAotDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: badAotDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.doesNotMatch(`${badAotRun.stdout || ""}\n${badAotRun.stderr || ""}`, /\[VAULT_RESULT\]/);

      // 9. Attack Vector: Swap runtime DLL with wrong project key -> must fail whitebox/AEAD authentication!
      const wrongKey = crypto.randomBytes(32);
      const cleanShippingDll = fs.readFileSync(resolveWindowsShippingDllPath(root, projDir, profile));
      const wrongStamped = stampShippingDllKey(cleanShippingDll, wrongKey);
      const wrongDir = path.join(tempBase, `wrong-key-${profile}`);
      fs.mkdirSync(wrongDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(wrongDir, "VaultGame.exe"));
      linkOrCopyFile(pckPath, path.join(wrongDir, "VaultGame.pck"));
      fs.writeFileSync(path.join(wrongDir, STEALTH_RUNTIME_DLL_NAME), wrongStamped.stampedDll);

      const wrongRun = childProcess.spawnSync(
        path.join(wrongDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: wrongDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.doesNotMatch(`${wrongRun.stdout || ""}\n${wrongRun.stderr || ""}`, /\[VAULT_RESULT\]/);

      // 10. Attack Vector: Flip 1 bit in Section 2 per-module AEAD bytecode record inside PCK -> Poly1305 must reject!
      const tamperedDir = path.join(tempBase, `tampered-pck-${profile}`);
      fs.mkdirSync(tamperedDir, { recursive: true });
      linkOrCopyFile(exePath, path.join(tamperedDir, "VaultGame.exe"));
      linkOrCopyFile(dllPath, path.join(tamperedDir, STEALTH_RUNTIME_DLL_NAME));
      const tamperedPck = Buffer.from(pckBytes);
      tamperedPck[jseEntry.absOffset + 68 + parsedJse.ctrlCipherLen + 40] ^= 0x01;
      fs.writeFileSync(path.join(tamperedDir, "VaultGame.pck"), tamperedPck);

      const tamperedRun = childProcess.spawnSync(
        path.join(tamperedDir, "VaultGame.exe"),
        ["--headless", "--quit-after", "10"],
        {
          cwd: tamperedDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 45000,
        },
      );
      assert.doesNotMatch(`${tamperedRun.stdout || ""}\n${tamperedRun.stderr || ""}`, /\[VAULT_RESULT\]/);
    }

    // 11. v4 Static Acceptance #2, #3, #4: Direct Static Disassembly Resistance Audit on Unencrypted Raw AOT Binary!
    // Directly compiles normal probe_ballistics.ts (zero .aot.ts suffix!) and inspects the UNENCRYPTED raw AOT binary BEFORE .jse encryption!
    {
      const ballisticsAotPath = path.join(root, "godot-js-bridge-demo/scripts/ts/probe_ballistics.ts");
      const ballisticsAotSrc = fs.readFileSync(ballisticsAotPath, "utf8");
      require("./aot-msvc-operands-regression.cjs").checkMsvcOperandControls();
      const evidence = captureCompilerEvidence(compileProjectAotNativeDll, {
        repoRoot: root,
        aotFiles: [{ relPath: "scripts/ts/probe_ballistics.ts", sourceText: ballisticsAotSrc }],
        masterKey32: crypto.randomBytes(32),
        workParentDir: tempBase,
      });
      const rawAotAudit = evidence.audit;
      assert.equal(rawAotAudit.hasAotModules, true);
      const rawPe = rawAotAudit.rawAotPeBuffer;
      const peAudit = parsePeExportsAndDebugInfo(rawPe);
      assert.deepEqual(peAudit.exports, [], "v4 Acceptance #3: Raw AOT binary must have 0 PE exports");
      assert.equal(peAudit.impRva, 0, "v4 Acceptance #3: Raw AOT binary must have 0 PE imports");
      assert.equal(peAudit.pdataRva, 0, "Anti-Capstone: Raw AOT binary must have DataDirectory[3] (.pdata) RVA == 0");
      assert.equal(peAudit.pdataSz, 0, "Anti-Capstone: Raw AOT binary must have DataDirectory[3] (.pdata) Size == 0");
      assert.equal(rawPe.includes(Buffer.from("jb_k0", "ascii")), false, "Raw AOT binary must not contain jb_k0");

      for (const s of peAudit.sections) {
        if (s.name === ".pdata" || s.name === ".xdata") {
          const pSlice = rawPe.subarray(s.raw, s.raw + s.rs);
          assert.equal(
            pSlice.some((b) => b !== 0),
            false,
            `Anti-Capstone: ${s.name} section bytes must be completely wiped to zero`,
          );
        }
      }

      // Anti-Capstone: Verify zero int3 (0xCC) inter-function padding runs (>= 2 bytes) & zero raw .text code pointers in .rdata!
      const textSecAudit = peAudit.sections.find((s) => s.name === ".text");
      const rdataSecAudit = peAudit.sections.find((s) => s.name === ".rdata");
      assert.ok(textSecAudit, "Expected .text section in raw AOT binary");
      verifyTextOperands(rawPe, textSecAudit, peAudit.imgBase, evidence);
      if (rdataSecAudit) {
        const rSlice = rawPe.subarray(
          rdataSecAudit.raw,
          rdataSecAudit.raw + Math.min(rdataSecAudit.vs || rdataSecAudit.rs, rdataSecAudit.rs),
        );
        const textVaStart = peAudit.imgBase + BigInt(textSecAudit.va);
        const textVaEnd = textVaStart + BigInt(Math.max(textSecAudit.vs, textSecAudit.rs));
        let rdataCodePtrs = 0;
        for (let o = 0; o + 8 <= rSlice.length; o += 8) {
          const q = rSlice.readBigUInt64LE(o);
          if (q >= textVaStart && q < textVaEnd) rdataCodePtrs += 1;
        }
        assert.equal(
          rdataCodePtrs,
          0,
          `Anti-Capstone: Expected 0 raw 64-bit .text function pointers (kDispatchTable) in .rdata, got ${rdataCodePtrs}`,
        );
      }

      let secConcat = Buffer.alloc(0);
      for (const s of peAudit.sections) {
        if (s.name === ".text" || s.name === ".rdata" || s.name === ".data") {
          secConcat = Buffer.concat([secConcat, rawPe.subarray(s.raw, s.raw + Math.min(s.vs || s.rs, s.rs))]);
        }
      }
      // v4 Acceptance #2: Zero IEEE-754 double/float business constants & zero % 7 magic reciprocal in raw AOT binary!
      for (const c of [0.78, 0.5692, 0.0725, 0.05, 10000, 0.5, 0.125, 3, 2, 6, 7]) {
        const b8 = Buffer.alloc(8);
        b8.writeDoubleLE(c, 0);
        const b4 = Buffer.alloc(4);
        b4.writeFloatLE(c, 0);
        assert.equal(secConcat.includes(b8), false, `v4 Acceptance #2: Raw AOT leaked IEEE-754 double ${c}`);
        assert.equal(secConcat.includes(b4), false, `v4 Acceptance #2: Raw AOT leaked IEEE-754 float ${c}`);
      }
      assert.equal(secConcat.includes(Buffer.from("25499224", "hex")), false, "Raw AOT leaked % 7 magic 0x24924925");
      assert.equal(secConcat.includes(Buffer.from("93244992", "hex")), false, "Raw AOT leaked % 7 magic 0x92492493");

      // v4 Acceptance #4: Every exported business function in raw AOT .text must have >= 12 CFG basic blocks!
      assert.equal(rawAotAudit.functionCodeRanges.length, 6, "Expected 6 exported ballistics AOT functions");
      for (const fnRange of rawAotAudit.functionCodeRanges) {
        const codeSlice = rawPe.subarray(fnRange.rawFileStart, fnRange.rawFileEnd);
        let jccCount = 0;
        for (let i = 0; i < codeSlice.length - 2; i += 1) {
          if (codeSlice[i] === 0x0f && codeSlice[i + 1] >= 0x80 && codeSlice[i + 1] <= 0x8f) {
            jccCount += 1;
            i += 5;
          } else if (codeSlice[i] >= 0x70 && codeSlice[i] <= 0x7f) {
            jccCount += 1;
            i += 1;
          }
        }
        const basicBlocks = jccCount + 1;
        assert.ok(
          basicBlocks >= 12,
          `v4 Acceptance #4: ${fnRange.exportName} must have >= 12 static CFG basic blocks (got ${basicBlocks})`,
        );
      }

      // Verify polymorphic multi-family AOT codegen produces distinct .text machine code across different project keys!
      const rawAotAudit2 = compileProjectAotNativeDll({
        repoRoot: root,
        aotFiles: [{ relPath: "scripts/ts/probe_ballistics.ts", sourceText: ballisticsAotSrc }],
        masterKey32: crypto.randomBytes(32),
        workParentDir: tempBase,
      });
      const peAudit2 = parsePeExportsAndDebugInfo(rawAotAudit2.rawAotPeBuffer);
      const text1 = peAudit.sections.find((s) => s.name === ".text");
      const text2 = peAudit2.sections.find((s) => s.name === ".text");
      assert.ok(text1 && text2);
      const textBytes1 = rawPe.subarray(text1.raw, text1.raw + text1.vs);
      const textBytes2 = rawAotAudit2.rawAotPeBuffer.subarray(text2.raw, text2.raw + text2.vs);
      assert.equal(
        textBytes1.equals(textBytes2),
        false,
        "Polymorphic AOT codegen must emit distinct .text machine code across different master keys",
      );
    }

    // 11b. v5 100% Pure-C++20 Monolithic Zero-Bytecode Export (0 .v8bc modules in core_data.pak!):
    // When all project scripts are strongly typed, GodotTSX automatically promotes 100% of @gdclass + pure modules
    // into gd_native_core.dll and ships core_data.pak with ZERO V8 bytecode modules!
    {
      const pureProj = path.join(tempBase, "proj-pure-cpp20");
      fs.mkdirSync(path.join(pureProj, "scripts/math"), { recursive: true });
      fs.mkdirSync(path.join(pureProj, "scenes"), { recursive: true });
      const gdextSrc = path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/godottsx_runtime.gdextension");
      const gdextDst = path.join(pureProj, "addons/godottsx_runtime/godottsx_runtime.gdextension");
      fs.mkdirSync(path.dirname(gdextDst), { recursive: true });
      fs.copyFileSync(gdextSrc, gdextDst);
      fs.writeFileSync(
        path.join(pureProj, "addons/godottsx_runtime/native-runtime-selection.json"),
        JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: "speed" }, null, 2) + "\n",
        "utf8",
      );
      syncBinariesAndEditor(pureProj, "speed");

      fs.writeFileSync(
        path.join(pureProj, "scripts/math/pure_math.ts"),
        [
          "// @godottsx-aot",
          "export function computePureOrbitEnergy(level: number, baseVelocity: number): number {",
          "  const kinetic = 0.5 * level * baseVelocity * baseVelocity;",
          "  return Math.round((kinetic - level * 60.5) * 100) / 100;",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      fs.writeFileSync(
        path.join(pureProj, "scripts/PureDirector.ts"),
        [
          'import { GodotBehaviour, Node, gdclass, gdexport } from "godottsx/godot";',
          'import { computePureOrbitEnergy } from "./math/pure_math";',
          "",
          '@gdclass({ name: "PureDirector", base: "Node" })',
          "export class PureDirector extends GodotBehaviour {",
          '  @gdexport("int")',
          "  orbitLevel: number = 9;",
          "",
          "  _ready(): void {",
          "    const n = this.getNativeNode<Node>();",
          '    n.setName("PureVerifiedNode");',
          "    const energy = computePureOrbitEnergy(this.orbitLevel, 8.0);",
          "    console.log(`[PURE_CPP20_OK] node=${n.getName()} level=${this.orbitLevel} energy=${energy.toFixed(2)}`);",
          "  }",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      fs.writeFileSync(
        path.join(pureProj, "scenes/main.tscn"),
        [
          "[gd_scene load_steps=2 format=3]",
          "",
          '[ext_resource type="Script" path="res://scripts/PureDirector.ts" id="1_pd"]',
          "",
          '[node name="Main" type="Node"]',
          "",
          '[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="."]',
          "",
          '[node name="Director" type="Node" parent="."]',
          'script = ExtResource("1_pd")',
          "orbitLevel = 14",
          "",
        ].join("\n"),
        "utf8",
      );
      fs.writeFileSync(
        path.join(pureProj, "project.godot"),
        [
          "; Engine configuration file.",
          "config_version=5",
          "",
          "[application]",
          'config/name="PureNativeGame"',
          'run/main_scene="res://scenes/main.tscn"',
          "",
        ].join("\n"),
        "utf8",
      );
      fs.mkdirSync(path.join(pureProj, ".godot"), { recursive: true });
      fs.writeFileSync(
        path.join(pureProj, ".godot/extension_list.cfg"),
        "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
        "utf8",
      );

      const pureOutDir = path.join(tempBase, "dist-pure-cpp20");
      const pureExport = await runExportWindows(pureProj, {
        "gdclass-aot": true,
        profile: "speed",
        out: pureOutDir,
        name: "PureNativeGame",
        godot: godotBin,
        template: templateExe,
        "write-report": true,
      });
      assert.equal(pureExport.ok, true);
      assert.equal(
        pureExport.protection.aotNativeMachineCode.runtimeDeliveryTier,
        "pure-cpp20-monolithic-zero-v8bc",
        "100% strongly-typed project must achieve pure-cpp20-monolithic-zero-v8bc tier!",
      );
      assert.equal(pureExport.protection.aotNativeMachineCode.promotionRatePercent, 100);
      assert.equal(pureExport.protection.v8BytecodeModuleCountInPak, 0, "100% C++20 project MUST ship ZERO .v8bc modules in core_data.pak!");

      const purePckEntries = extractPckEntries(fs.readFileSync(path.join(pureOutDir, "PureNativeGame.pck")));
      const pureJseBytes = purePckEntries.get(STEALTH_ARCHIVE_RES_PATH.replace(/^res:\/\//, "")).bytes;
      const pureKeyBytes = Buffer.from(fs.readFileSync(path.join(pureProj, ".godottsx/windows-release.key"), "utf8").trim(), "hex");
      const pureEd = ensureProjectEd25519SigningKey(pureProj);
      const parsedPureJse = whiteboxDecryptAndParseJse(pureJseBytes, pureKeyBytes, pureEd.publicKey);
      assert.equal(parsedPureJse.modules.length, 0, "Decrypted pure-C++20 core_data.pak must contain 0 bytecode modules!");

      const pureRun = childProcess.spawnSync(
        path.join(pureOutDir, "PureNativeGame.exe"),
        ["--headless", "--quit-after", "4"],
        {
          cwd: pureOutDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 30000,
        },
      );
      const pureOut = `${pureRun.stdout || ""}\n${pureRun.stderr || ""}`;
      assert.equal(pureRun.status, 0, `PureNativeGame.exe exited non-zero (${pureRun.status}):\n${pureOut}`);
      // kinetic = 0.5 * 14 * 64 = 448; 448 - 14 * 60.5 = 448 - 847 = -399.00
      assert.match(
        pureOut,
        /\[PURE_CPP20_OK\] node=PureVerifiedNode level=14 energy=-399\.00/,
        `PureNativeGame.exe pure C++20 @gdclass execution output mismatch:\n${pureOut}`,
      );
    }

    // 12. Test Godot Editor native EditorExportPlugin (--headless --export-release) with full v4 hardening!
    const editorProj = path.join(tempBase, "proj-compact");
    const editorOutDir = path.join(tempBase, "dist-editor-plugin");
    fs.mkdirSync(editorOutDir, { recursive: true });
    const editorOutExe = path.join(editorOutDir, "EditorVaultGame.exe");

    fs.writeFileSync(
      path.join(editorProj, "export_presets.cfg"),
      [
        "[preset.0]",
        'name="Windows Protected Release"',
        'platform="Windows Desktop"',
        "runnable=true",
        "dedicated_server=false",
        'custom_features=""',
        'export_filter="all_resources"',
        'include_filter="*.ts, *.js, *.json"',
        'exclude_filter="addons/godottsx_editor/**,addons/godottsx_runtime/bin/windows/shipping/**,addons/godottsx_runtime/bin/android/**,addons/godottsx_runtime/bin/web/**,addons/godottsx_runtime/native-runtime-selection.json,build/**,.godottsx/**"',
        `export_path=${JSON.stringify(editorOutExe.replace(/\\/g, "/"))}`,
        'encryption_include_filters=""',
        'encryption_exclude_filters=""',
        "encrypt_pck=false",
        "encrypt_directory=false",
        "",
        "[preset.0.options]",
        'custom_template/debug=""',
        `custom_template/release=${JSON.stringify(templateExe.replace(/\\/g, "/"))}`,
        "binary_format/embed_pck=false",
        'binary_format/architecture="x86_64"',
        "",
      ].join("\n"),
      "utf8",
    );

    const exportStarted = performance.now();
    const expRes = childProcess.spawnSync(
      godotBin,
      ["--headless", "--path", editorProj, "--export-release", "Windows Protected Release", editorOutExe],
      {
        cwd: editorProj,
        encoding: "utf8",
        windowsHide: true,
        timeout: 180000,
      },
    );
    assert.equal(expRes.status, 0,
      `EditorExportPlugin --export-release failed after ${Math.round(performance.now() - exportStarted)} ms ` +
      `(status=${expRes.status}, error.code=${expRes.error?.code ?? "none"}):\n${expRes.stdout}\n${expRes.stderr}`);

    const editorOutPck = path.join(editorOutDir, "EditorVaultGame.pck");
    const editorOutDll = path.join(editorOutDir, "godottsx_runtime.dll");
    const editorOutAotDll = path.join(editorOutDir, "godottsx_aot.dll");
    assert.equal(fs.existsSync(editorOutAotDll), false, "EditorExportPlugin must NOT output external godottsx_aot.dll!");
    assert.deepEqual(
      fs.readdirSync(editorOutDir).sort(),
      ["EditorVaultGame.exe", "EditorVaultGame.pck", "godottsx_runtime.dll"],
      "EditorExportPlugin output directory must contain ONLY 3 files",
    );
    assert.ok(fs.existsSync(editorOutExe) && fs.existsSync(editorOutPck) && fs.existsSync(editorOutDll));

    const diskTs = fs.readFileSync(path.join(editorProj, "scripts/VaultController.ts"), "utf8");
    assert.ok(diskTs.includes(SECRET_LITERAL), "EditorExportPlugin must never mutate developer's local .ts files!");

    const editorGameRun = childProcess.spawnSync(editorOutExe, ["--headless"], {
      cwd: editorOutDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 20000,
    });
    const editorGameOut = `${editorGameRun.stdout || ""}\n${editorGameRun.stderr || ""}`;
    assert.equal(editorGameRun.status, 0, `EditorExportPlugin exported game failed:\n${editorGameOut}`);
    assert.equal(
      editorGameOut.includes(
        `[VAULT_RESULT] profile=compact seed=7 digest=${expected.digest} aot=${expected.aotStr} leaked=false globalsClean=true`,
      ),
      true,
      `EditorExportPlugin game output mismatch:\n${editorGameOut}`,
    );

    console.log(
      "Windows V8 v4 终极闭环（零外部AOT落盘+.jse密文无头W^X内存映射 + 零IEEE-754常量白盒/MBA/CFG平坦化>=12块 + 零CoW原地清零 + 4分片白盒+.text摘要绑定 + PCK防注入/ClassDB收口 + 全周期反调试）全量红蓝对抗验证通过。",
    );
  } finally {
    try {
      fs.rmSync(tempBase, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    } catch {
      // Never mask a test failure in try{} with a transient Windows file-handle EPERM during temp cleanup
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
