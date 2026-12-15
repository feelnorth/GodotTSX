#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const {
  generateSelfSignedQuickGameCert,
  generateQuickGameReleaseSigningFiles,
  verifyQuickGameCertKeyPair,
} = require("../tools/package-domestic-minigame/rpk-builder.cjs");
const {
  loadProjectExportProfiles,
  saveProjectExportProfiles,
} = require("../tools/minigame-project-config/export-profiles-store.cjs");
const {
  openPlatformDevTools,
} = require("../tools/package-domestic-minigame/open-platform-devtools.cjs");
const {
  parseGodotPckBuffer,
  auditMiniGamePackageAndAssets,
} = require("../tools/package-domestic-minigame/minigame-package-auditor.cjs");
const {
  runExportMiniGame,
  cmdQuickGameCert,
  cmdOpenDevTools,
  cmdAuditMiniGame,
} = require("../tools/godottsx-cli/godottsx-cli.cjs");

const repoRoot = path.resolve(__dirname, "..");
const demoProject = path.join(repoRoot, "godot-js-bridge-demo");

function createCustomDimensionsPng(width, height) {
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(13, 0);
  const crcBuf = Buffer.alloc(4);
  return Buffer.concat([pngSig, lenBuf, Buffer.from("IHDR", "ascii"), ihdr, crcBuf]);
}

function createSyntheticGodotPckV3Buffer(entries) {
  // Header: magic(4) + pack_version=3(4) + major=4(4) + minor=6(4) + patch=2(4) + flags=2(4) + file_base=112(8) + dir_offset(8) + reserved(16*4=64) = 104, padded to 112
  const header = Buffer.alloc(112, 0);
  header.writeUInt32LE(0x43504447, 0); // GDPC
  header.writeUInt32LE(3, 4);
  header.writeUInt32LE(4, 8);
  header.writeUInt32LE(6, 12);
  header.writeUInt32LE(2, 16);
  header.writeUInt32LE(2, 20);
  header.writeBigUInt64LE(112n, 24);

  const payloads = [];
  const dirParts = [];
  const countBuf = Buffer.alloc(4);
  countBuf.writeUInt32LE(entries.length, 0);
  dirParts.push(countBuf);

  let relOffset = 0;
  for (const item of entries) {
    const data = Buffer.isBuffer(item.data) ? item.data : Buffer.from(String(item.data), "utf8");
    payloads.push(data);
    let pathBuf = Buffer.from(item.path, "utf8");
    const pad = (4 - (pathBuf.length % 4)) % 4;
    if (pad > 0) {
      pathBuf = Buffer.concat([pathBuf, Buffer.alloc(pad, 0)]);
    }
    const entryHead = Buffer.alloc(4);
    entryHead.writeUInt32LE(pathBuf.length, 0);
    const meta = Buffer.alloc(36, 0);
    meta.writeBigUInt64LE(BigInt(relOffset), 0);
    meta.writeBigUInt64LE(BigInt(data.length), 8);
    crypto.createHash("md5").update(data).digest().copy(meta, 16);
    meta.writeUInt32LE(0, 32);
    dirParts.push(entryHead, pathBuf, meta);
    relOffset += data.length;
  }

  const payloadTotal = payloads.reduce((acc, b) => acc + b.length, 0);
  const dirOffset = 112 + payloadTotal;
  header.writeBigUInt64LE(BigInt(dirOffset), 32);
  return Buffer.concat([header, ...payloads, ...dirParts]);
}

function extractZipEntriesMap(zipBuffer) {
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= zipBuffer.length) {
    const sig = zipBuffer.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = zipBuffer.readUInt16LE(offset + 8);
    const compSize = zipBuffer.readUInt32LE(offset + 18);
    const nameLen = zipBuffer.readUInt16LE(offset + 26);
    const extraLen = zipBuffer.readUInt16LE(offset + 28);
    const name = zipBuffer.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const compBody = zipBuffer.subarray(dataStart, dataStart + compSize);
    const raw = method === 8 ? zlib.inflateRawSync(compBody) : Buffer.from(compBody);
    entries.set(name, raw);
    offset = dataStart + compSize;
  }
  return entries;
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-profiles-auditor-"));
const tempHuaweiExportDir = path.join(demoProject, "build", `test-huawei-release-${process.pid}`);

try {
  // 1. Test 25-year X.509 Release Certificate generation, reuse protection, and mismatch detection
  const certProj = path.join(tempRoot, "cert-proj");
  fs.mkdirSync(certProj, { recursive: true });
  const certRes1 = cmdQuickGameCert({
    project: certProj,
    cn: "com.studio.sample",
    org: "Sample Studio",
    years: 25,
    silent: true,
  });
  assert.equal(certRes1.ok, true);
  assert.equal(certRes1.created, true);
  assert.ok(fs.existsSync(certRes1.certPath));
  assert.ok(fs.existsSync(certRes1.keyPath));
  assert.match(certRes1.subject, /CN=com\.studio\.sample/);
  assert.match(certRes1.validTo, /2051/);

  const certRes2 = generateQuickGameReleaseSigningFiles({
    projectRoot: certProj,
    overwrite: false,
  });
  assert.equal(certRes2.created, false);
  assert.equal(certRes2.reusedExisting, true);
  assert.equal(certRes2.fingerprintSha256, certRes1.fingerprintSha256);

  const otherCert = generateSelfSignedQuickGameCert("other-key");
  assert.throws(
    () => verifyQuickGameCertKeyPair(fs.readFileSync(certRes1.certPath, "utf8"), otherCert.privateKeyPem),
    /公私钥不匹配/,
  );

  // 2. Test Build Profiles Store round-trip
  const profProj = path.join(tempRoot, "prof-proj");
  fs.mkdirSync(profProj, { recursive: true });
  saveProjectExportProfiles(profProj, {
    selectedTargetId: "qq",
    bindingProfile: "speed",
    minigames: {
      qq: { appId: "110999888", orientation: "portrait", versionName: "2.0.0", versionCode: 8 },
      huawei: { packageName: "com.studio.hw.game", signingMode: "release" },
    },
  });
  const loadedProf = loadProjectExportProfiles(profProj);
  assert.equal(loadedProf.exists, true);
  assert.equal(loadedProf.profiles.selectedTargetId, "qq");
  assert.equal(loadedProf.profiles.bindingProfile, "speed");
  assert.equal(loadedProf.profiles.minigames.qq.appId, "110999888");
  assert.equal(loadedProf.profiles.minigames.qq.orientation, "portrait");
  assert.equal(loadedProf.profiles.minigames.huawei.signingMode, "release");

  // 3. Test Real Huawei .rpk Export with Release Certificate, Custom PackageName, Portrait Orientation & Version Overrides
  const expSummary = runExportMiniGame(
    demoProject,
    {
      platform: "huawei",
      out: path.relative(demoProject, tempHuaweiExportDir),
      "app-id": "109876543",
      "package-name": "com.studio.sample.hw",
      orientation: "portrait",
      "version-name": "2.3.1",
      "version-code": "15",
      "rpk-sign": "release",
      "rpk-cert": certRes1.certPath,
      "rpk-key": certRes1.keyPath,
      silent: true,
    },
    [],
  );
  assert.equal(expSummary.ok, true);
  const hwManifest = JSON.parse(fs.readFileSync(path.join(tempHuaweiExportDir, "manifest.json"), "utf8"));
  assert.equal(hwManifest.package, "com.studio.sample.hw");
  assert.equal(hwManifest.appId, "109876543");
  assert.equal(hwManifest.orientation, "portrait");
  assert.equal(hwManifest.versionName, "2.3.1");
  assert.equal(hwManifest.versionCode, 15);

  const releaseRpkPath = path.join(tempHuaweiExportDir, "dist", "com.studio.sample.hw.release.rpk");
  assert.ok(fs.existsSync(releaseRpkPath), "Expected .release.rpk artifact");
  assert.ok(fs.existsSync(path.join(tempHuaweiExportDir, "sign", "release", "certificate.pem")));
  const rpkEntries = extractZipEntriesMap(fs.readFileSync(releaseRpkPath));
  assert.ok(rpkEntries.has("META-INF/MANIFEST.MF"));
  assert.ok(rpkEntries.has("META-INF/CERT.PEM"));
  assert.ok(rpkEntries.has("META-INF/CERT.SIG"));
  const embeddedX509 = new crypto.X509Certificate(rpkEntries.get("META-INF/CERT.PEM"));
  assert.equal(embeddedX509.fingerprint256, certRes1.fingerprintSha256);
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(rpkEntries.get("META-INF/MANIFEST.MF"));
  verifier.end();
  assert.equal(verifier.verify(embeddedX509.publicKey, rpkEntries.get("META-INF/CERT.SIG")), true);

  // Audit the real exported Huawei release package + real Godot 4.6.2 demo PCK!
  const demoAudit = cmdAuditMiniGame(
    {
      project: demoProject,
      platform: "huawei",
      out: path.relative(demoProject, tempHuaweiExportDir),
      silent: true,
    },
    [],
  );
  assert.equal(demoAudit.quotaAudit.inspected, true);
  assert.equal(demoAudit.quotaAudit.mainOverLimit, false);
  assert.equal(demoAudit.quotaAudit.rpkAudit.signingMode, "release");
  assert.equal(demoAudit.quotaAudit.rpkAudit.storeReady, true);
  assert.equal(demoAudit.pckAudit.analyzed, true);
  assert.equal(demoAudit.pckAudit.godotVersion, "4.6.2");
  assert.ok(demoAudit.pckAudit.fileCount > 10);

  // 4. Test DevTools Resolver & Dry-Run Launcher across WeChat, Douyin, QQ & DevEco Studio (HarmonyOS NEXT)
  const fakeIdeBinDir = path.join(tempRoot, "fake-ides");
  fs.mkdirSync(fakeIdeBinDir, { recursive: true });
  const fakeWxCli = path.join(fakeIdeBinDir, "cli.bat");
  const fakeDyExe = path.join(fakeIdeBinDir, "抖音开发者工具.exe");
  const fakeDevEcoExe = path.join(fakeIdeBinDir, "devecostudio64.exe");
  fs.writeFileSync(fakeWxCli, "@echo off\r\n", "utf8");
  fs.writeFileSync(fakeDyExe, "MZ", "utf8");
  fs.writeFileSync(fakeDevEcoExe, "MZ", "utf8");

  const wxOpenDry = cmdOpenDevTools(
    {
      project: demoProject,
      platform: "wechat",
      "target-dir": path.relative(demoProject, tempHuaweiExportDir),
      ide: fakeWxCli,
      "dry-run": true,
      silent: true,
    },
    [],
  );
  assert.equal(wxOpenDry.ok, true);
  assert.equal(wxOpenDry.dryRun, true);
  assert.deepEqual(wxOpenDry.args, ["open", "--project", tempHuaweiExportDir]);

  const dyOpenDry = openPlatformDevTools({
    projectDir: demoProject,
    platform: "douyin",
    targetExportDir: tempHuaweiExportDir,
    idePathOverride: fakeDyExe,
    dryRun: true,
  });
  assert.equal(dyOpenDry.ok, true);
  assert.match(dyOpenDry.args[2], /^bytedanceide:\?path=/);

  const ohosOpenDry = openPlatformDevTools({
    projectDir: demoProject,
    platform: "ohos",
    targetExportDir: tempHuaweiExportDir,
    idePathOverride: fakeDevEcoExe,
    dryRun: true,
  });
  assert.equal(ohosOpenDry.ok, true);
  assert.equal(ohosOpenDry.executablePath, fakeDevEcoExe);

  const missingDirOpen = openPlatformDevTools({
    projectDir: demoProject,
    platform: "ohos",
    targetExportDir: path.join(tempRoot, "non-existent-build-dir"),
    idePathOverride: fakeDevEcoExe,
    dryRun: true,
  });
  assert.equal(missingDirOpen.ok, false);
  assert.equal(missingDirOpen.error, "export_directory_not_built");

  // 5. Test Synthetic Godot PCK v3 Parser + Mobile Texture VRAM Black-Block & 4MB Main-Package Quota Gate
  const badProj = path.join(tempRoot, "bad-mobile-proj");
  fs.mkdirSync(path.join(badProj, "art"), { recursive: true });
  fs.mkdirSync(path.join(badProj, "build", "web"), { recursive: true });
  fs.mkdirSync(path.join(badProj, "build", "wechatgame"), { recursive: true });

  fs.writeFileSync(
    path.join(badProj, "project.godot"),
    [
      "; Engine configuration file.",
      "config_version=5",
      "[rendering]",
      "textures/vram_compression/import_etc2_astc=false",
      "",
    ].join("\n"),
    "utf8",
  );
  // Texture 1: VRAM compressed (mode=2) while import_etc2_astc=false -> Black-block error!
  fs.writeFileSync(path.join(badProj, "art", "hero.png"), createCustomDimensionsPng(512, 512));
  fs.writeFileSync(
    path.join(badProj, "art", "hero.png.import"),
    '[remap]\nimporter="texture"\ntype="CompressedTexture2D"\npath.s3tc="res://.godot/imported/hero.s3tc.ctex"\n[params]\ncompress/mode=2\n',
    "utf8",
  );
  // Texture 2: Uncompressed 4096x2048 -> 32 MB RGBA8 VRAM warning!
  fs.writeFileSync(path.join(badProj, "art", "bg_4k.png"), createCustomDimensionsPng(4096, 2048));
  fs.writeFileSync(
    path.join(badProj, "art", "bg_4k.png.import"),
    '[remap]\nimporter="texture"\ntype="CompressedTexture2D"\n[params]\ncompress/mode=0\n',
    "utf8",
  );
  // Synthetic PCK containing redundant .d.ts
  const synPck = createSyntheticGodotPckV3Buffer([
    { path: "libs/godottsx/types/generated/godot.typed.generated.d.ts", data: Buffer.alloc(65536, 0x41) },
    { path: "scenes/main.scn", data: Buffer.alloc(2048, 0x42) },
  ]);
  const parsedSyn = parseGodotPckBuffer(synPck);
  assert.equal(parsedSyn.fileCount, 2);
  fs.writeFileSync(path.join(badProj, "build", "web", "index.pck"), synPck);

  // Over-4MB main package file in build/wechatgame
  fs.writeFileSync(path.join(badProj, "build", "wechatgame", "game.json"), JSON.stringify({ subpackages: [] }), "utf8");
  fs.writeFileSync(path.join(badProj, "build", "wechatgame", "oversized_main.bin"), Buffer.alloc(4 * 1024 * 1024 + 4096, 0x7a));

  const badAudit = auditMiniGamePackageAndAssets({
    projectDir: badProj,
    platform: "wechat",
  });
  assert.equal(badAudit.ok, false);
  const errCodes = badAudit.errors.map((e) => e.code);
  const warnCodes = badAudit.warnings.map((w) => w.code);
  assert.ok(errCodes.includes("MOBILE_VRAM_TEXTURE_BLACK_BLOCK_RISK"), `Expected black-block error, got ${errCodes}`);
  assert.ok(errCodes.includes("MAIN_PACKAGE_QUOTA_EXCEEDED"), `Expected main package quota error, got ${errCodes}`);
  assert.ok(warnCodes.includes("OVERSIZED_UNCOMPRESSED_TEXTURE_VRAM"), `Expected 4K VRAM warning, got ${warnCodes}`);
  assert.ok(warnCodes.includes("PCK_CONTAINS_REDUNDANT_DTS_FILES"), `Expected .d.ts redundancy warning, got ${warnCodes}`);
  assert.match(badAudit.formattedSummary, /发现 2 项阻断风险/);

  console.log("Mini-game Build Profiles, RPK Release Certificate, DevTools Launcher & Package Auditor regression passed.");
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
  fs.rmSync(tempHuaweiExportDir, { recursive: true, force: true });
}
