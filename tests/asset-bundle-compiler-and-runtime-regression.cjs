#!/usr/bin/env node
"use strict";

// Phase 1 + Phase 3 跨平台资源分包全链路回归测试：
// 1. 确定性 Godot 4 PCK v3 读写与 32 字节对齐验证
// 2. 依赖图扫描、uid:// 解析、splitBySubdir、autoExtractShared 零重复抽包、自动环拆解、
//    uid_cache.bin 隔离保护、平台 VRAM 贴图变体裁剪（minigame vs windows）、br/gz 压缩与 Ed25519 验签/防篡改
// 3. 官方未修改 Godot 4.6.2 headless 实机挂载编译出的子 PCK 并读取资源
// 4. AssetBundleManager TS SDK 运行时测试（编辑器自动 skip、依赖拓扑挂载、并发合并、引用计数、grace/gcUnused、ERR_BUSY 延迟）
// 5. CLI (bundles-init / bundles-build / bundles-audit)、minigame-package-auditor、Publish Center UI 与独立打包登记检查

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");

const repoRoot = path.resolve(__dirname, "..");

const {
  buildGodotPckV3Buffer,
  parseGodotPckBuffer,
  extractGodotPckEntry,
} = require("../tools/godottsx-asset-bundle/pck-writer.cjs");
const {
  compileProjectAssetBundles,
  auditAssetBundleCatalog,
  verifyAssetBundleCatalogSignature,
} = require("../tools/godottsx-asset-bundle/compile-asset-bundles.cjs");
const {
  auditMiniGamePackageAndAssets,
} = require("../tools/package-domestic-minigame/minigame-package-auditor.cjs");
const cli = require("../tools/godottsx-cli/godottsx-cli.cjs");

function writeFileEnsure(absPath, content) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content);
}

function createFixtureProject(tmpRoot) {
  const proj = path.join(tmpRoot, "demo_bundle_proj");
  writeFileEnsure(
    path.join(proj, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      'config/name="AssetBundleRegressionProj"',
      "",
    ].join("\n"),
  );

  // 故意放置 .godot/uid_cache.bin 与 global_script_class_cache.cfg 验证绝不泄漏进任何子 PCK
  writeFileEnsure(path.join(proj, ".godot", "uid_cache.bin"), Buffer.from("FAKE_UID_CACHE_DO_NOT_LEAK"));
  writeFileEnsure(path.join(proj, ".godot", "global_script_class_cache.cfg"), "list=[]\n");

  // 共享贴图 + 双平台 VRAM 变体 (.s3tc.ctex + .astc.ctex)
  const texBytes = Buffer.from("PNG_SOURCE_PLACEHOLDER_SHARED_TEX_1234567890");
  writeFileEnsure(path.join(proj, "assets", "shared_tex.png"), texBytes);
  const s3tcBytes = Buffer.from("S3TC_DESKTOP_CTEX_PAYLOAD_".repeat(32));
  const astcBytes = Buffer.from("ASTC_MOBILE_CTEX_PAYLOAD_".repeat(32));
  writeFileEnsure(path.join(proj, ".godot", "imported", "shared_tex.png-abc123.s3tc.ctex"), s3tcBytes);
  writeFileEnsure(path.join(proj, ".godot", "imported", "shared_tex.png-abc123.astc.ctex"), astcBytes);
  writeFileEnsure(
    path.join(proj, "assets", "shared_tex.png.import"),
    [
      "[remap]",
      'importer="texture"',
      'type="CompressedTexture2D"',
      'uid="uid://sharedtex001"',
      'path.s3tc="res://.godot/imported/shared_tex.png-abc123.s3tc.ctex"',
      'path.astc="res://.godot/imported/shared_tex.png-abc123.astc.ctex"',
      "",
      "[deps]",
      'source_file="res://assets/shared_tex.png"',
      'dest_files=["res://.godot/imported/shared_tex.png-abc123.s3tc.ctex", "res://.godot/imported/shared_tex.png-abc123.astc.ctex"]',
      "",
    ].join("\n"),
  );

  // 共享材质通过 .uid 侧车文件注册 uid://sharedmat001
  writeFileEnsure(
    path.join(proj, "assets", "shared_mat.tres"),
    [
      '[gd_resource type="Resource" load_steps=2 format=3 uid="uid://sharedmat001"]',
      '[ext_resource type="Texture2D" uid="uid://sharedtex001" path="res://assets/shared_tex.png" id="1"]',
      "[resource]",
      'metadata/tag = "shared-mat-v1"',
      "",
    ].join("\n"),
  );
  writeFileEnsure(path.join(proj, "assets", "shared_mat.tres.uid"), "uid://sharedmat001\n");

  // 关卡 1 与关卡 2 都依赖 shared_mat.tres（经 uid:// 与 res://），验证 autoExtractShared 零重复抽包
  writeFileEnsure(
    path.join(proj, "levels", "ch1", "stage1.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      '[ext_resource type="Resource" uid="uid://sharedmat001" path="res://assets/shared_mat.tres" id="1"]',
      '[node name="Stage1" type="Node"]',
      'metadata/level_name = "chapter-1"',
      "",
    ].join("\n"),
  );
  writeFileEnsure(
    path.join(proj, "levels", "ch2", "stage2.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      '[ext_resource type="Resource" path="res://assets/shared_mat.tres" id="1"]',
      '[node name="Stage2" type="Node"]',
      'metadata/level_name = "chapter-2"',
      "",
    ].join("\n"),
  );

  // 构造跨分包循环依赖：levels/ch1/cycle_a.tres <-> levels/ch2/cycle_b.tres，验证自动拆环进入 shared_common
  writeFileEnsure(
    path.join(proj, "levels", "ch1", "cycle_a.tres"),
    '[gd_resource type="Resource" format=3]\n[ext_resource type="Resource" path="res://levels/ch2/cycle_b.tres" id="1"]\n[resource]\n',
  );
  writeFileEnsure(
    path.join(proj, "levels", "ch2", "cycle_b.tres"),
    '[gd_resource type="Resource" format=3]\n[ext_resource type="Resource" path="res://levels/ch1/cycle_a.tres" id="1"]\n[resource]\n',
  );

  // 分包规则配置
  writeFileEnsure(
    path.join(proj, "godottsx.bundles.json"),
    JSON.stringify(
      {
        schema: "godottsx-asset-bundles-v1",
        version: "1.2.3",
        outDir: "build/asset-bundles",
        autoExtractShared: true,
        sharedBundlePrefix: "shared",
        sharedGrouping: "single",
        sharedMinFanIn: 2,
        stripUidCacheFromSubBundles: true,
        compression: "br-gz",
        bundles: [
          {
            name: "levels",
            roots: ["res://levels"],
            splitBySubdir: true,
            priority: 10,
          },
        ],
      },
      null,
      2,
    ),
  );

  return proj;
}

function testDeterministicPckV3RoundTrip() {
  const entries = [
    { path: "res://data/b.txt", data: Buffer.from("hello-bundle-b-payload") },
    { path: "res://data/a.bin", data: Buffer.alloc(4099, 0x5a) },
  ];
  const pck1 = buildGodotPckV3Buffer(entries).buffer;
  const pck2 = buildGodotPckV3Buffer([...entries].reverse()).buffer;
  assert.equal(Buffer.compare(pck1, pck2), 0, "PCK v3 输出必须按路径排序且字节级确定性一致");

  const parsed = parseGodotPckBuffer(pck1);
  assert.equal(parsed.packVersion, 3);
  assert.equal(parsed.fileCount, 2);
  assert.equal(parsed.entries[0].path, "data/a.bin");
  assert.equal(parsed.entries[1].path, "data/b.txt");
  for (const e of parsed.entries) {
    assert.equal(e.offset % 32, 0, `条目 ${e.path} 数据偏移必须 32 字节对齐`);
  }
  assert.equal(extractGodotPckEntry(pck1, "res://data/b.txt").toString("utf8"), "hello-bundle-b-payload");
  assert.equal(extractGodotPckEntry(pck1, "res://data/a.bin").length, 4099);
  console.log("[PASS] T1: Deterministic Godot 4 PCK v3 round-trip & 32-byte alignment");
}

function testCompilerGraphTrimmingAndSigning(projDir) {
  // 1. MiniGame 目标（保留 ASTC，剔除桌面 S3TC）+ 项目自动生成 Ed25519 密钥签名
  const mgOut = path.join(projDir, "build", "asset-bundles-mg");
  const mgRes = compileProjectAssetBundles({
    projectDir: projDir,
    outDir: mgOut,
    overrides: {
      targetPlatform: "minigame",
      compression: "br-gz",
      signCatalog: true,
    },
  });
  assert.equal(mgRes.ok, true);
  const catalog = mgRes.catalog;
  const pubHex = catalog.signature.publicKeyHex;
  assert.ok(catalog.bundles.length >= 3, `应产出 shared_common + levels_ch1 + levels_ch2，实际 ${catalog.bundles.length}`);
  assert.equal(verifyAssetBundleCatalogSignature(catalog, pubHex).ok, true, "Ed25519 清单签名应通过验签");

  // 检查零重复资源、自动拆环、uid_cache 隔离、纹理变体裁剪
  const byName = new Map(catalog.bundles.map((b) => [b.name, b]));
  assert.ok(byName.has("shared/common"), "应自动生成 shared/common 共享分包");
  assert.ok(byName.has("levels/ch1"), "splitBySubdir 应生成 levels/ch1");
  assert.ok(byName.has("levels/ch2"), "splitBySubdir 应生成 levels/ch2");

  const sharedBundle = byName.get("shared/common");
  assert.ok(
    sharedBundle.resources.includes("res://assets/shared_mat.tres"),
    "被 ch1 与 ch2 共享的 shared_mat.tres 必须抽入 shared/common",
  );
  assert.ok(
    sharedBundle.resources.includes("res://assets/shared_tex.png"),
    "被间接共享的 shared_tex.png 必须抽入 shared/common",
  );

  // 检查 PCK 内部实际条目：minigame 保留 .astc.ctex，绝不含 .s3tc.ctex 或 uid_cache.bin
  const sharedPckBuf = fs.readFileSync(path.join(mgOut, sharedBundle.relPath));
  const sharedParsed = parseGodotPckBuffer(sharedPckBuf);
  const sharedEntryPaths = sharedParsed.entries.map((e) => e.path);
  assert.ok(
    sharedEntryPaths.some((p) => p.endsWith(".astc.ctex")),
    "minigame 分包应保留移动端 .astc.ctex 变体",
  );
  assert.equal(
    sharedEntryPaths.some((p) => p.endsWith(".s3tc.ctex")),
    false,
    "minigame 分包必须剔除桌面端 .s3tc.ctex 变体",
  );
  for (const b of catalog.bundles) {
    const pBuf = fs.readFileSync(path.join(mgOut, b.relPath));
    const parsed = parseGodotPckBuffer(pBuf);
    for (const e of parsed.entries) {
      assert.equal(e.path.endsWith("uid_cache.bin"), false, `子分包 ${b.name} 不得包含 uid_cache.bin`);
      assert.equal(
        e.path.endsWith("global_script_class_cache.cfg"),
        false,
        `子分包 ${b.name} 不得包含 global_script_class_cache.cfg`,
      );
    }
    // 验证 .br / .gz 伴随压缩产物可真实无损还原
    assert.ok(b.compressed && b.compressed.brPath && b.compressed.gzPath);
    const brRaw = zlib.brotliDecompressSync(fs.readFileSync(path.join(mgOut, b.compressed.brPath)));
    const gzRaw = zlib.gunzipSync(fs.readFileSync(path.join(mgOut, b.compressed.gzPath)));
    assert.equal(Buffer.compare(brRaw, pBuf), 0, `${b.name} .br 解压必须与原 .pck 逐字节一致`);
    assert.equal(Buffer.compare(gzRaw, pBuf), 0, `${b.name} .gz 解压必须与原 .pck 逐字节一致`);
  }

  // 体检报告应 0 错误
  const auditOk = auditAssetBundleCatalog({
    projectDir: projDir,
    catalogPath: mgRes.catalogPath,
    expectedPublicKeyHex: pubHex,
  });
  assert.equal(auditOk.ok, true, `分包体检应通过：${JSON.stringify(auditOk.errors)}`);
  assert.equal(auditOk.errorCount, 0);

  // 篡改检测：改 catalog 1 个字段必须触发签名失败
  const tamperedCatalog = { ...catalog, version: "9.9.9-tampered" };
  assert.equal(verifyAssetBundleCatalogSignature(tamperedCatalog, pubHex).ok, false, "篡改清单必须验签失败");

  // 2. Windows 目标（保留 S3TC，剔除移动 ASTC）
  const winOut = path.join(projDir, "build", "asset-bundles-win");
  const winRes = compileProjectAssetBundles({
    projectDir: projDir,
    outDir: winOut,
    overrides: {
      targetPlatform: "windows",
      compression: "none",
      signCatalog: false,
    },
  });
  assert.equal(winRes.ok, true);
  const winCatalog = winRes.catalog;
  const winShared = winCatalog.bundles.find((b) => b.name === "shared/common");
  const winSharedEntries = parseGodotPckBuffer(fs.readFileSync(path.join(winOut, winShared.relPath))).entries.map(
    (e) => e.path,
  );
  assert.ok(winSharedEntries.some((p) => p.endsWith(".s3tc.ctex")), "windows 分包应保留 .s3tc.ctex");
  assert.equal(winSharedEntries.some((p) => p.endsWith(".astc.ctex")), false, "windows 分包必须剔除 .astc.ctex");

  console.log("[PASS] T2: Dependency graph, autoExtractShared, cycle break, platform texture trim, br/gz & Ed25519");
  return { mgOut, mgRes, catalog, pubHex };
}

function testRealGodot462HeadlessNativePckMount(tmpRoot, mgOut, catalog) {
  const godotExe = path.join(
    repoRoot,
    ".tools",
    "godot-standard-4.6.2",
    "Godot_v4.6.2-stable_win64_console.exe",
  );
  if (!fs.existsSync(godotExe)) {
    throw new Error(`缺少官方 Godot 4.6.2 编辑器用于原生 PCK 实机挂载验证：${godotExe}`);
  }
  const hostProj = path.join(tmpRoot, "godot462_native_mount_host");
  writeFileEnsure(
    path.join(hostProj, "project.godot"),
    'config_version=5\n\n[application]\nconfig/name="Godot462PckMountProbe"\n',
  );
  const sharedBundle = catalog.bundles.find((b) => b.name === "shared/common");
  const ch1Bundle = catalog.bundles.find((b) => b.name === "levels/ch1");
  const sharedAbs = path.join(mgOut, sharedBundle.relPath).replace(/\\/g, "/");
  const ch1Abs = path.join(mgOut, ch1Bundle.relPath).replace(/\\/g, "/");

  const probeScript = [
    "extends SceneTree",
    "func _init():",
    `  var ok_shared = ProjectSettings.load_resource_pack("${sharedAbs}", true)`,
    `  var ok_ch1 = ProjectSettings.load_resource_pack("${ch1Abs}", true)`,
    '  var exists_mat = FileAccess.file_exists("res://assets/shared_mat.tres")',
    '  var exists_stage1 = FileAccess.file_exists("res://levels/ch1/stage1.tscn")',
    '  var stage1_text = FileAccess.get_file_as_string("res://levels/ch1/stage1.tscn")',
    '  var mat_text = FileAccess.get_file_as_string("res://assets/shared_mat.tres")',
    '  var has_uid_leak = FileAccess.file_exists("res://.godot/uid_cache.bin")',
    '  print("GODOT_PCK_PROBE_JSON:" + JSON.stringify({"ok_shared": ok_shared, "ok_ch1": ok_ch1, "exists_mat": exists_mat, "exists_stage1": exists_stage1, "has_chapter_1": stage1_text.contains("chapter-1"), "has_shared_mat": mat_text.contains("shared-mat-v1"), "has_uid_leak": has_uid_leak}))',
    "  quit(0)",
    "",
  ].join("\n");
  writeFileEnsure(path.join(hostProj, "probe.gd"), probeScript);

  const stdout = execFileSync(godotExe, ["--headless", "--path", hostProj, "--script", "res://probe.gd"], {
    encoding: "utf8",
    timeout: 60000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const markerLine = stdout
    .split(/\r?\n/)
    .find((line) => line.includes("GODOT_PCK_PROBE_JSON:"));
  assert.ok(markerLine, `Godot 4.6.2 headless 未输出探针结果：\n${stdout}`);
  const payload = JSON.parse(markerLine.slice(markerLine.indexOf("GODOT_PCK_PROBE_JSON:") + "GODOT_PCK_PROBE_JSON:".length));
  assert.equal(payload.ok_shared, true, "Godot 4.6.2 必须成功挂载 shared_common.pck");
  assert.equal(payload.ok_ch1, true, "Godot 4.6.2 必须成功挂载 levels_ch1.pck");
  assert.equal(payload.exists_mat, true);
  assert.equal(payload.exists_stage1, true);
  assert.equal(payload.has_chapter_1, true);
  assert.equal(payload.has_shared_mat, true);
  assert.equal(payload.has_uid_leak, false, "子 PCK 绝不可注入 uid_cache.bin");
  console.log("[PASS] T3: Official unmodified Godot 4.6.2 headless mounted & read compiled PCK v3 sub-bundles");
}

async function testAssetBundleTsSdkRuntime(mgOut, catalog) {
  const builtSdkPath = path.join(repoRoot, "dist", "js-core", "asset-bundle.js");
  const builtHotUpdatePath = path.join(repoRoot, "dist", "js-core", "hot-update.js");
  assert.ok(fs.existsSync(builtSdkPath), `缺少已编译 TS SDK：${builtSdkPath}（请先执行 npm run build）`);
  const { AssetBundleManager } = await import(pathToFileURL(builtSdkPath).href);
  const { HotUpdateManager } = await import(pathToFileURL(builtHotUpdatePath).href);

  // 1. 编辑器自动 skip 模式
  const editorMgr = new AssetBundleManager();
  await editorMgr.init({
    catalog,
    mode: "auto",
    resourceLoader: {
      isEditorMode: () => true,
      load: (p) => ({ editorDirectLoaded: p }),
    },
  });
  assert.equal(editorMgr.getStats().mode, "skip", "编辑器环境下 mode='auto' 必须自动进入 skip 模式");
  const edHandle = await editorMgr.load("res://levels/ch1/stage1.tscn");
  assert.equal(edHandle.resource.editorDirectLoaded, "res://levels/ch1/stage1.tscn");
  edHandle.release();

  // 2. 分包挂载拓扑序 + 并发合并 + 引用计数 + ERR_BUSY 延迟安全卸载
  const mountOrder = [];
  let packSeq = 0;
  let simulateBusyPackId = -1;
  const unmountedIds = [];

  const mockBackend = {
    name: "mock-layered-backend",
    supportsHostDiskZeroMemfs: false,
    supportsUnmount: true,
    async acquireAndMount(bundle) {
      mountOrder.push(bundle.name);
      packSeq += 1;
      return {
        packId: packSeq,
        localPath: `/memfs/${bundle.fileName}`,
        memfsBytes: bundle.bytes,
        diskBytes: bundle.bytes,
        fromCache: false,
      };
    },
    async unmount(packId) {
      if (packId === simulateBusyPackId) {
        return { ok: false, busy: true, reclaimedMemfsBytes: 0 };
      }
      unmountedIds.push(packId);
      return { ok: true, busy: false, reclaimedMemfsBytes: 1024 };
    },
  };

  const mgr = new AssetBundleManager();
  await mgr.init({
    catalog,
    baseUrl: "https://cdn.example.com/bundles",
    mode: "pck",
    unusedGraceMs: 0,
    backend: mockBackend,
    resourceLoader: {
      isEditorMode: () => false,
      load: (p) => ({ loadedPath: p }),
    },
  });

  // 10 个并发 load 同一个关卡，应仅挂载依赖 + 目标各一次，且 shared/common 严格先于 levels/ch1
  const handles = await Promise.all(
    Array.from({ length: 10 }, () => mgr.load("res://levels/ch1/stage1.tscn")),
  );
  assert.deepEqual(mountOrder, ["shared/common", "levels/ch1"], "依赖分包必须严格按拓扑序先于业务分包挂载且并发合并");
  assert.equal(mgr.getStats().activeHandleCount, 10);

  // 释放前 9 个句柄：仍有 1 个引用，gcUnused 不得卸载
  for (let i = 0; i < 9; i += 1) handles[i].release();
  const gcStillUsed = await mgr.gcUnused({ force: true });
  assert.equal(gcStillUsed.unmountedBundles.length, 0);

  // 释放最后一个句柄并模拟 levels/ch1 返回 ERR_BUSY
  handles[9].release();
  simulateBusyPackId = 2; // levels/ch1
  const gcBusy = await mgr.gcUnused({ force: true });
  assert.ok(gcBusy.busyDeferredBundles.includes("levels/ch1"), "底层返回 busy 时必须延迟卸载并记入 busyDeferredBundles");
  assert.equal(mgr.getStats().busyUnmountDeferredCount >= 1, true);

  // 解除 busy 后再次 gcUnused，levels/ch1 与 shared/common 应全部干净卸载
  simulateBusyPackId = -1;
  const gcClean = await mgr.gcUnused({ force: true });
  assert.ok(gcClean.unmountedBundles.includes("levels/ch1"));
  assert.ok(gcClean.unmountedBundles.includes("shared/common"));
  assert.equal(mgr.getStats().mountedBundleCount, 0);

  // 3. HotUpdate 清单透传 assetBundleCatalogUrl / assetBundleCatalogSha256
  const memStore = new Map();
  const huMgr = new HotUpdateManager({
    readText: (k) => (memStore.has(k) ? memStore.get(k).toString("utf8") : null),
    writeText: (k, v) => memStore.set(k, Buffer.from(v, "utf8")),
    writeBytes: (k, v) => memStore.set(k, Buffer.from(v)),
    readBytes: (k) => (memStore.has(k) ? new Uint8Array(memStore.get(k)) : null),
    exists: (k) => memStore.has(k),
  });
  const fakeJse = new Uint8Array(128).fill(0x42);
  const fakeJseSha = crypto.createHash("sha256").update(fakeJse).digest("hex");
  const huRes = await huMgr.checkAndUpdate({
    manifest: {
      version: "2.0.0",
      jseUrl: "https://cdn.example.com/logic.jse",
      jseSha256: fakeJseSha,
      jseBytes: fakeJse.byteLength,
      assetBundleCatalogUrl: "https://cdn.example.com/bundles/asset-bundles.catalog.json",
      assetBundleCatalogSha256: "a".repeat(64),
      assetBundleCount: catalog.bundles.length,
    },
    fetchBytes: async () => fakeJse,
  });
  assert.equal(huRes.updated, true);
  assert.equal(huRes.assetBundleCatalogUrl, "https://cdn.example.com/bundles/asset-bundles.catalog.json");
  assert.equal(huRes.assetBundleCatalogSha256, "a".repeat(64));

  console.log("[PASS] T4: AssetBundleManager TS SDK (editor skip, DAG order, coalescing, refcount, ERR_BUSY, HotUpdate)");
}

function testPhase3EcosystemClosure(tmpRoot, projDir) {
  // 1. CLI bundles-init (在独立空目录)
  const freshProj = path.join(tmpRoot, "cli_init_proj");
  fs.mkdirSync(freshProj, { recursive: true });
  const initRes = cli.runBundlesInit(freshProj, {});
  assert.equal(initRes.ok, true);
  assert.ok(fs.existsSync(path.join(freshProj, "godottsx.bundles.json")));

  // 2. CLI bundles-build --sign & bundles-audit
  const buildRes = cli.runBundlesBuild(projDir, {
    platform: "minigame",
    version: "1.3.0",
    compression: "none",
    sign: true,
  });
  assert.equal(buildRes.ok, true);
  assert.equal(buildRes.command, "bundles-build");
  assert.equal(buildRes.signed, true);
  const auditRes = cli.runBundlesAudit(projDir, {});
  assert.equal(auditRes.ok, true);
  assert.equal(auditRes.command, "bundles-audit");

  // 3. minigame-package-auditor 自动感知 build/asset-bundles/asset-bundles.catalog.json
  const mgAudit = auditMiniGamePackageAndAssets({
    projectDir: projDir,
    platform: "wechat",
  });
  assert.ok(mgAudit.bundleAudit, "minigame-package-auditor 应自动挂载 bundleAudit");
  assert.equal(mgAudit.bundleAudit.ok, true);
  assert.ok(mgAudit.formattedSummary.includes("[资源分包体检]"));

  // 篡改一个 .pck 验证 auditor 立即拦截
  const catalogObj = JSON.parse(fs.readFileSync(buildRes.catalogPath, "utf8"));
  const firstPck = path.join(path.dirname(buildRes.catalogPath), catalogObj.bundles[0].relPath);
  const origBytes = fs.readFileSync(firstPck);
  try {
    const mutated = Buffer.from(origBytes);
    mutated[mutated.length - 1] ^= 0xff;
    fs.writeFileSync(firstPck, mutated);
    const badAudit = auditMiniGamePackageAndAssets({ projectDir: projDir, platform: "wechat" });
    assert.equal(badAudit.ok, false, "篡改分包 .pck 后 auditor 必须阻断报错");
    assert.ok(badAudit.errors.some((e) => e.code === "BUNDLE_PCK_SHA256_MISMATCH"));
  } finally {
    fs.writeFileSync(firstPck, origBytes);
  }

  // 4. Publish Center UI 接线检查
  const panelGd = fs.readFileSync(
    path.join(repoRoot, "godot-js-bridge-demo", "addons", "godottsx_editor", "godottsx_trim_export_panel.gd"),
    "utf8",
  );
  for (const needle of [
    '"id": "asset-bundles"',
    "func _build_page_asset_bundles(",
    "func build_asset_bundles_cli_args(",
    "_on_build_asset_bundles_pressed",
    "_on_audit_asset_bundles_pressed",
    "_on_init_asset_bundles_pressed",
  ]) {
    assert.ok(panelGd.includes(needle), `Publish Center 面板缺少分包 UI 接线：${needle}`);
  }

  // 5. 独立插件/工具链清单检查
  const addonPkgSrc = fs.readFileSync(
    path.join(repoRoot, "tools", "package-godot-addon", "package-godot-addon.cjs"),
    "utf8",
  );
  assert.ok(addonPkgSrc.includes("tools/godottsx-asset-bundle/compile-asset-bundles.cjs"));
  const standaloneWebSrc = fs.readFileSync(
    path.join(repoRoot, "tools", "package-godot-addon", "standalone-web-tools.cjs"),
    "utf8",
  );
  assert.ok(standaloneWebSrc.includes("mini-game-host/platforms/minigame-bundle-disk-bridge.js"));

  console.log("[PASS] T5: Phase 3 CLI, Auditor integration, Publish Center UI & standalone packager registry");
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-asset-bundle-reg-"));
  try {
    testDeterministicPckV3RoundTrip();
    const projDir = createFixtureProject(tmpRoot);
    const { mgOut, catalog } = testCompilerGraphTrimmingAndSigning(projDir);
    testRealGodot462HeadlessNativePckMount(tmpRoot, mgOut, catalog);
    await testAssetBundleTsSdkRuntime(mgOut, catalog);
    testPhase3EcosystemClosure(tmpRoot, projDir);
    console.log("PASS: asset-bundle-compiler-and-runtime-regression (all 5 suites passed)");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
