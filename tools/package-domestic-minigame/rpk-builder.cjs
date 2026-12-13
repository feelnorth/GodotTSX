"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

// CRC32 查表实现（用于标准 ZIP/RPK 与默认 PNG 图标生成，零第三方依赖）
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : (c >>> 1) >>> 0;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ASN.1 DER 编码辅助函数，用于生成可被 crypto.X509Certificate 验证的标准 X.509 v3 RSA-2048 调试证书
function derLength(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derNode(tag, content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
}

function derSequence(items) {
  return derNode(0x30, items);
}

function derSet(items) {
  return derNode(0x31, items);
}

function derOid(oidStr) {
  const parts = oidStr.split(".").map(Number);
  const out = [40 * parts[0] + parts[1]];
  for (let i = 2; i < parts.length; i += 1) {
    let val = parts[i];
    if (val === 0) {
      out.push(0);
      continue;
    }
    const stack = [];
    while (val > 0) {
      stack.unshift(val & 0x7f);
      val = Math.floor(val / 128);
    }
    for (let j = 0; j < stack.length - 1; j += 1) {
      stack[j] |= 0x80;
    }
    out.push(...stack);
  }
  return derNode(0x06, Buffer.from(out));
}

function derInteger(bufOrNum) {
  let bytes;
  if (typeof bufOrNum === "number") {
    if (bufOrNum === 0) bytes = Buffer.from([0]);
    else {
      const arr = [];
      let v = bufOrNum;
      while (v > 0) {
        arr.unshift(v & 0xff);
        v = Math.floor(v / 256);
      }
      bytes = Buffer.from(arr);
    }
  } else {
    bytes = Buffer.from(bufOrNum);
  }
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0 && (bytes[start + 1] & 0x80) === 0) {
    start += 1;
  }
  bytes = bytes.subarray(start);
  if ((bytes[0] & 0x80) !== 0) {
    bytes = Buffer.concat([Buffer.from([0x00]), bytes]);
  }
  return derNode(0x02, bytes);
}

function derUtf8String(text) {
  return derNode(0x0c, Buffer.from(String(text), "utf8"));
}

function derPrintableString(text) {
  return derNode(0x13, Buffer.from(String(text), "ascii"));
}

function derUtcTime(date) {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return derNode(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, "ascii"));
}

function derGeneralizedTime(date) {
  const yyyy = String(date.getUTCFullYear()).padStart(4, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return derNode(0x18, Buffer.from(`${yyyy}${mm}${dd}${hh}${mi}${ss}Z`, "ascii"));
}

function derX509Time(date) {
  const year = date.getUTCFullYear();
  return year >= 1950 && year <= 2049 ? derUtcTime(date) : derGeneralizedTime(date);
}

function derBitString(rawBytes) {
  return derNode(0x03, Buffer.concat([Buffer.from([0x00]), rawBytes]));
}

function toPem(label, derBuffer) {
  const b64 = derBuffer.toString("base64");
  const lines = [];
  for (let i = 0; i < b64.length; i += 64) {
    lines.push(b64.slice(i, i + 64));
  }
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

function generateSelfSignedQuickGameCert(optionsOrCommonName = "GodotTSX QuickGame Debug") {
  const opts =
    typeof optionsOrCommonName === "string"
      ? { commonName: optionsOrCommonName }
      : optionsOrCommonName || {};
  const commonName = String(opts.commonName || "GodotTSX QuickGame Release").trim();
  const organization = String(opts.organization || "GodotTSX").trim();
  const organizationalUnit = String(opts.organizationalUnit || "GameEngine").trim();
  const country = String(opts.country || "CN").trim().slice(0, 2).toUpperCase() || "CN";
  const validityYears = Math.max(1, Math.min(50, Number(opts.validityYears) || 25));

  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const pkcs8Pem = privateKey.export({ type: "pkcs8", format: "pem" });

  // SHA256withRSA: 1.2.840.113549.1.1.11
  const sigAlg = derSequence([derOid("1.2.840.113549.1.1.11"), Buffer.from([0x05, 0x00])]);
  const rdnName = derSequence([
    derSet([derSequence([derOid("2.5.4.6"), derPrintableString(country)])]),
    derSet([derSequence([derOid("2.5.4.10"), derUtf8String(organization)])]),
    derSet([derSequence([derOid("2.5.4.11"), derUtf8String(organizationalUnit)])]),
    derSet([derSequence([derOid("2.5.4.3"), derUtf8String(commonName)])]),
  ]);

  const notBefore = new Date(Date.UTC(2026, 0, 1, 0, 0, 0));
  const notAfter = new Date(Date.UTC(2026 + validityYears, 0, 1, 0, 0, 0));
  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  const tbsCert = derSequence([
    derNode(0xa0, derInteger(2)), // X.509 v3
    derInteger(serial),
    sigAlg,
    rdnName,
    derSequence([derX509Time(notBefore), derX509Time(notAfter)]),
    rdnName,
    spkiDer,
  ]);

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(tbsCert);
  signer.end();
  const signature = signer.sign(privateKey);

  const certDer = derSequence([tbsCert, sigAlg, derBitString(signature)]);
  const certPem = toPem("CERTIFICATE", certDer);
  const x509 = new crypto.X509Certificate(certPem);
  if (!x509.verify(publicKey)) {
    throw new Error("生成的快游戏 X.509 调试证书自验签失败。");
  }
  return {
    privateKeyPem: pkcs8Pem,
    certificatePem: certPem,
    fingerprintSha256: x509.fingerprint256,
  };
}

function ensureQuickGameDebugSigningFiles(projectRoot, outputDir, commonName) {
  const projectSignDir = path.join(projectRoot, ".godottsx", "quickgame-sign", "debug");
  const privCache = path.join(projectSignDir, "private.pem");
  const certCache = path.join(projectSignDir, "certificate.pem");
  let privateKeyPem;
  let certificatePem;
  let fingerprintSha256;
  if (fs.existsSync(privCache) && fs.existsSync(certCache)) {
    privateKeyPem = fs.readFileSync(privCache, "utf8");
    certificatePem = fs.readFileSync(certCache, "utf8");
    fingerprintSha256 = new crypto.X509Certificate(certificatePem).fingerprint256;
  } else {
    const generated = generateSelfSignedQuickGameCert(commonName);
    privateKeyPem = generated.privateKeyPem;
    certificatePem = generated.certificatePem;
    fingerprintSha256 = generated.fingerprintSha256;
    fs.mkdirSync(projectSignDir, { recursive: true });
    fs.writeFileSync(privCache, privateKeyPem, "utf8");
    fs.writeFileSync(certCache, certificatePem, "utf8");
  }

  const pkgSignDebugDir = path.join(outputDir, "sign", "debug");
  fs.mkdirSync(pkgSignDebugDir, { recursive: true });
  fs.writeFileSync(path.join(pkgSignDebugDir, "private.pem"), privateKeyPem, "utf8");
  fs.writeFileSync(path.join(pkgSignDebugDir, "certificate.pem"), certificatePem, "utf8");
  return { signingMode: "debug", privateKeyPem, certificatePem, fingerprintSha256, certPath: certCache, keyPath: privCache };
}

function verifyQuickGameCertKeyPair(certificatePem, privateKeyPem, label = "快游戏签名证书") {
  let x509;
  try {
    x509 = new crypto.X509Certificate(certificatePem);
  } catch (err) {
    throw new Error(`${label} certificate.pem 解析失败：${err.message}`);
  }
  let privKey;
  try {
    privKey = crypto.createPrivateKey(privateKeyPem);
  } catch (err) {
    throw new Error(`${label} private.pem 私钥解析失败：${err.message}`);
  }
  const probe = Buffer.from("godottsx-rpk-cert-key-match-probe", "utf8");
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(probe);
  signer.end();
  const sig = signer.sign(privKey);
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(probe);
  verifier.end();
  if (!verifier.verify(x509.publicKey, sig)) {
    throw new Error(`${label} 的 certificate.pem 与 private.pem 公私钥不匹配，请检查证书对是否成套。`);
  }
  return {
    fingerprintSha256: x509.fingerprint256,
    subject: x509.subject,
    validFrom: x509.validFrom,
    validTo: x509.validTo,
  };
}

function generateQuickGameReleaseSigningFiles({
  projectRoot,
  certDir = "",
  commonName = "GodotTSX QuickGame Release",
  organization = "GodotTSX Studio",
  organizationalUnit = "Release",
  country = "CN",
  validityYears = 25,
  overwrite = false,
} = {}) {
  const targetDir = certDir
    ? path.resolve(projectRoot, certDir)
    : path.join(path.resolve(projectRoot), ".godottsx", "quickgame-sign", "release");
  const privPath = path.join(targetDir, "private.pem");
  const certPath = path.join(targetDir, "certificate.pem");

  if (!overwrite && fs.existsSync(privPath) && fs.existsSync(certPath)) {
    const certificatePem = fs.readFileSync(certPath, "utf8");
    const privateKeyPem = fs.readFileSync(privPath, "utf8");
    const verified = verifyQuickGameCertKeyPair(certificatePem, privateKeyPem, "现有快游戏正式证书");
    return {
      created: false,
      reusedExisting: true,
      certDir: targetDir,
      certPath,
      keyPath: privPath,
      ...verified,
    };
  }

  const generated = generateSelfSignedQuickGameCert({
    commonName,
    organization,
    organizationalUnit,
    country,
    validityYears,
  });
  const verified = verifyQuickGameCertKeyPair(generated.certificatePem, generated.privateKeyPem, "新生成快游戏正式证书");
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(privPath, generated.privateKeyPem, { encoding: "utf8", mode: 0o600 });
  fs.writeFileSync(certPath, generated.certificatePem, "utf8");
  return {
    created: true,
    reusedExisting: false,
    certDir: targetDir,
    certPath,
    keyPath: privPath,
    ...verified,
  };
}

function resolveQuickGameSigningFiles({
  projectRoot,
  outputDir,
  commonName,
  signingMode = "debug",
  releaseCertPath = "",
  releaseKeyPath = "",
}) {
  if (signingMode !== "release") {
    return ensureQuickGameDebugSigningFiles(projectRoot, outputDir, commonName);
  }
  const defaultReleaseDir = path.join(projectRoot, ".godottsx", "quickgame-sign", "release");
  const resolvedCertPath = releaseCertPath
    ? path.resolve(projectRoot, releaseCertPath)
    : path.join(defaultReleaseDir, "certificate.pem");
  const resolvedKeyPath = releaseKeyPath
    ? path.resolve(projectRoot, releaseKeyPath)
    : path.join(defaultReleaseDir, "private.pem");

  if (!fs.existsSync(resolvedCertPath) || !fs.existsSync(resolvedKeyPath)) {
    throw new Error(
      `已启用快游戏正式版签名 (release)，但未找到正式证书文件：\n` +
        `  certificate.pem: ${resolvedCertPath}\n` +
        `  private.pem: ${resolvedKeyPath}\n` +
        `请在发布中心点击「一键生成正式版 RSA 签名证书」或运行：npm run godottsx -- quickgame-cert --project .`,
    );
  }
  const certificatePem = fs.readFileSync(resolvedCertPath, "utf8");
  const privateKeyPem = fs.readFileSync(resolvedKeyPath, "utf8");
  const verified = verifyQuickGameCertKeyPair(certificatePem, privateKeyPem, "快游戏正式版签名证书");

  const pkgSignReleaseDir = path.join(outputDir, "sign", "release");
  fs.mkdirSync(pkgSignReleaseDir, { recursive: true });
  fs.writeFileSync(path.join(pkgSignReleaseDir, "private.pem"), privateKeyPem, "utf8");
  fs.writeFileSync(path.join(pkgSignReleaseDir, "certificate.pem"), certificatePem, "utf8");
  return {
    signingMode: "release",
    privateKeyPem,
    certificatePem,
    fingerprintSha256: verified.fingerprintSha256,
    subject: verified.subject,
    validTo: verified.validTo,
    certPath: resolvedCertPath,
    keyPath: resolvedKeyPath,
  };
}

function createDefaultLogoPngBuffer() {
  const width = 64;
  const height = 64;
  const rawRows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (width * 4 + 1);
    rawRows[rowOffset] = 0; // Filter: None
    for (let x = 0; x < width; x += 1) {
      const px = rowOffset + 1 + x * 4;
      const border = x < 4 || x >= width - 4 || y < 4 || y >= height - 4;
      rawRows[px] = border ? 56 : 31;
      rawRows[px + 1] = border ? 189 : 98;
      rawRows[px + 2] = border ? 248 : 214;
      rawRows[px + 3] = 255;
    }
  }
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  function pngChunk(typeStr, dataBuf) {
    const typeBuf = Buffer.from(typeStr, "ascii");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(dataBuf.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, dataBuf])), 0);
    return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(rawRows, { level: 9 });
  return Buffer.concat([
    pngSig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function createZipArchiveBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, "/"), "utf8");
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const alreadyCompressed = /\.(?:br|txt|png|rpk)$/i.test(entry.name);
    const deflated = alreadyCompressed ? null : zlib.deflateRawSync(rawData, { level: 6 });
    const useDeflate = Boolean(deflated && deflated.length < rawData.length);
    const body = useDeflate ? deflated : rawData;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(rawData);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5821, 12); // deterministic DOS date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(body.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, body);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5821, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(body.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + body.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}

function buildSignedQuickGameRpk({
  outputDir,
  packageName,
  privateKeyPem,
  certificatePem,
  includedRelativeFiles,
  outRpkRelPath = `dist/${packageName}.debug.rpk`,
}) {
  const entries = [];
  const manifestLines = ["Manifest-Version: 1.0", "Created-By: GodotTSX QuickGame RPK Packager", ""];

  const sortedFiles = [...includedRelativeFiles].sort();
  for (const rel of sortedFiles) {
    const abs = path.join(outputDir, rel);
    const data = fs.readFileSync(abs);
    const digestB64 = crypto.createHash("sha256").update(data).digest("base64");
    entries.push({ name: rel, data });
    manifestLines.push(`Name: ${rel}`, `SHA-256-Digest: ${digestB64}`, "");
  }

  const manifestMfBytes = Buffer.from(manifestLines.join("\r\n"), "utf8");
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(manifestMfBytes);
  signer.end();
  const signatureBytes = signer.sign(privateKeyPem);

  entries.push({ name: "META-INF/MANIFEST.MF", data: manifestMfBytes });
  entries.push({ name: "META-INF/CERT.PEM", data: Buffer.from(certificatePem, "utf8") });
  entries.push({ name: "META-INF/CERT.SIG", data: signatureBytes });

  const rpkBuffer = createZipArchiveBuffer(entries);
  const rpkAbsPath = path.join(outputDir, outRpkRelPath);
  fs.mkdirSync(path.dirname(rpkAbsPath), { recursive: true });
  fs.writeFileSync(rpkAbsPath, rpkBuffer);

  return {
    rpkPath: rpkAbsPath,
    rpkRelPath: outRpkRelPath.replace(/\\/g, "/"),
    rpkBytes: rpkBuffer.length,
    rpkSha256: crypto.createHash("sha256").update(rpkBuffer).digest("hex"),
    entryCount: entries.length,
  };
}

module.exports = {
  crc32,
  generateSelfSignedQuickGameCert,
  verifyQuickGameCertKeyPair,
  generateQuickGameReleaseSigningFiles,
  resolveQuickGameSigningFiles,
  ensureQuickGameDebugSigningFiles,
  createDefaultLogoPngBuffer,
  createZipArchiveBuffer,
  buildSignedQuickGameRpk,
};
