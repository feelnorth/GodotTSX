#!/usr/bin/env node
"use strict";

// 独立发行版本与配对回归（RELEASE-R2C1-VERSIONS/R1）：
// 1) 验证根 package.json、package-lock.json（顶层与根包记录）及 plugin.cfg 基础版本统一为 0.2.0；
// 2) 验证打包版本优先级（显式 --version > GODOTTSX_RELEASE_TAG > 根包默认 v0.2.0）与插件/工具链清单同次配对；
// 3) 验证独立模式与源码模式（含无 .git 源码副本）生成 libs/godottsx/package.json 的合法 SemVer 规则：
//    v0.2.0 / 0.2.0-beta.2 / v0.2.0-dev.r2c.versions / latest 通道 / 无 baseVersion 旧清单（含前导零短哈希与无 gitRev）；
// 4) 验证真实归档版本/仓库错配（含可选历史错配目录只读检验）被上层回归准确拒绝并说明矛盾；
// 5) 验证真实配对归档在 compact 与 speed 双档初装、重复同步与 bundle 后，保持用户根 package.json 与自定义脚本完整，
//    且下载缓存键 --version 与发行标签不同时不影响生成 SDK 的真实发行版本。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const {
  packageGodotAddon,
  readRootProductBaseVersion,
} = require("../tools/package-godot-addon/package-godot-addon.cjs");

const repoRoot = path.resolve(__dirname, "..");
const SEMVER_STRICT_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function parseArgs(argv) {
  const options = {
    archiveDir: "",
    legacyMismatchDir: "",
    reportJson: "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--archive-dir" && argv[i + 1]) {
      options.archiveDir = path.resolve(argv[++i]);
    } else if (arg.startsWith("--archive-dir=")) {
      options.archiveDir = path.resolve(arg.slice("--archive-dir=".length));
    } else if (arg === "--legacy-mismatch-dir" && argv[i + 1]) {
      options.legacyMismatchDir = path.resolve(argv[++i]);
    } else if (arg.startsWith("--legacy-mismatch-dir=")) {
      options.legacyMismatchDir = path.resolve(arg.slice("--legacy-mismatch-dir=".length));
    } else if (arg === "--report-json" && argv[i + 1]) {
      options.reportJson = path.resolve(argv[++i]);
    } else if (arg.startsWith("--report-json=")) {
      options.reportJson = path.resolve(arg.slice("--report-json=".length));
    }
  }
  return options;
}

function readZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, `无效 ZIP：${zipPath}`);
  const count = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map();
  let pos = cdOffset;
  for (let i = 0; i < count; i += 1) {
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const rawComp = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? Buffer.from(rawComp) : zlib.inflateRawSync(rawComp);
    entries.set(name, data);
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractZipToDir(zipPath, destDir) {
  for (const [name, data] of readZipEntries(zipPath).entries()) {
    const dst = path.join(destDir, name);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, data);
  }
}

function extractTarGzToDir(tarPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const res = childProcess.spawnSync("tar", ["-xzf", tarPath, "-C", destDir], {
    cwd: destDir,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `解压 tar.gz 失败：${res.stderr}`);
}

function buildIsolatedEnv(rootDir, extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(NODE_|GODOTTSX_|npm_config_prefix)/i.test(k)) continue;
    env[k] = v;
  }
  env.npm_config_offline = "true";
  for (const key of ["HOME", "USERPROFILE", "GODOTTSX_CACHE_DIR"]) {
    const dir = path.join(rootDir, key);
    fs.mkdirSync(dir, { recursive: true });
    env[key] = dir;
  }
  return { ...env, ...extra };
}

function createBlankProject(projDir, name) {
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(
    path.join(projDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      `config/name="${name}"`,
      "",
      "[editor_plugins]",
      'enabled=PackedStringArray("res://addons/other_plugin/plugin.cfg")',
      "",
    ].join("\n"),
    "utf8",
  );
}

function runCli(cliPath, args, cwd, env, expectOk = true) {
  const res = childProcess.spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (expectOk) {
    assert.equal(
      res.status,
      0,
      `CLI 执行失败 (exit=${res.status}): ${args.join(" ")}\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
    );
  }
  return res;
}

function runPackSubprocess(outDir, extraArgs, env) {
  const packScript = path.join(repoRoot, "tools", "package-godot-addon", "package-godot-addon.cjs");
  const res = childProcess.spawnSync(process.execPath, [packScript, "--out", outDir, ...extraArgs], {
    cwd: repoRoot,
    env,
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  assert.equal(
    res.status,
    0,
    `package-godot-addon 执行失败 (exit=${res.status}):\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
  );
  return JSON.parse(res.stdout.trim());
}

function readAddonInstallerManifest(addonZipPath) {
  const entries = readZipEntries(addonZipPath);
  assert.ok(entries.has("addons/godottsx_editor/installer_manifest.json"));
  return JSON.parse(entries.get("addons/godottsx_editor/installer_manifest.json").toString("utf8"));
}

function assertSdkPackageValid(projDir, expectedVersion, expectedMode) {
  const sdkPkgPath = path.join(projDir, "libs", "godottsx", "package.json");
  assert.ok(fs.existsSync(sdkPkgPath), `缺少 ${sdkPkgPath}`);
  const sdkPkg = JSON.parse(fs.readFileSync(sdkPkgPath, "utf8"));
  assert.equal(sdkPkg.name, "godottsx");
  assert.equal(sdkPkg.version, expectedVersion, `期望 SDK version=${expectedVersion}，实际=${sdkPkg.version}`);
  assert.match(sdkPkg.version, SEMVER_STRICT_RE);
  assert.equal(sdkPkg.private, true);
  assert.equal(sdkPkg.main, "./sdk/godottsx/index.js");
  assert.equal(sdkPkg.types, "./types/index.d.ts");
  assert.deepEqual(sdkPkg.exports, {
    ".": {
      types: "./types/index.d.ts",
      default: "./sdk/godottsx/index.js",
    },
    "./godot": {
      types: "./types/godot.d.ts",
      default: "./sdk/godottsx/godot.js",
    },
  });
  assert.ok(sdkPkg.godottsx && sdkPkg.godottsx.mode === expectedMode);
  return sdkPkg;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx r2c1 版本回归 "));
  const baseEnv = buildIsolatedEnv(path.join(tmpRoot, "env"));
  const report = {
    ok: false,
    rootSources: {},
    packagingPrecedence: {},
    standaloneSdkVersionMatrix: {},
    sourceModeNoGit: {},
    pairingMismatchControls: {},
    realArchiveChecks: null,
  };

  try {
    // 1) 根版本真值核验
    const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    const rootLock = JSON.parse(fs.readFileSync(path.join(repoRoot, "package-lock.json"), "utf8"));
    const pluginCfg = fs.readFileSync(
      path.join(repoRoot, "godot-js-bridge-demo", "addons", "godottsx_editor", "plugin.cfg"),
      "utf8",
    );
    const pluginVer = (pluginCfg.match(/^\s*version\s*=\s*"([^"]+)"/m) || [])[1] || "";
    const baseVersion = readRootProductBaseVersion();
    assert.equal(baseVersion, "0.2.0");
    assert.equal(rootPkg.version, "0.2.0");
    assert.equal(rootLock.version, "0.2.0");
    assert.equal(rootLock.packages[""].version, "0.2.0");
    assert.equal(pluginVer, "0.2.0");
    report.rootSources = {
      packageJson: rootPkg.version,
      packageLockTop: rootLock.version,
      packageLockRoot: rootLock.packages[""].version,
      pluginCfg: pluginVer,
    };

    // 2) 打包版本优先级：无参数默认 v0.2.0 < GODOTTSX_RELEASE_TAG < 显式 --version
    const defaultPackDir = path.join(tmpRoot, "pack_default");
    const defaultPack = runPackSubprocess(defaultPackDir, [], baseEnv);
    const defaultAddonMan = readAddonInstallerManifest(defaultPack.addonZipPath);
    assert.equal(defaultPack.version, "v0.2.0");
    assert.equal(defaultAddonMan.version, "v0.2.0");
    assert.equal(defaultAddonMan.baseVersion, "0.2.0");
    assert.equal(defaultPack.toolchainManifest.version, "v0.2.0");
    assert.equal(defaultPack.toolchainManifest.baseVersion, "0.2.0");
    assert.equal(defaultAddonMan.repo, defaultPack.toolchainManifest.repo);

    const envPackDir = path.join(tmpRoot, "pack_env_tag");
    const envPack = runPackSubprocess(envPackDir, [], {
      ...baseEnv,
      GODOTTSX_RELEASE_TAG: "v0.2.0-env.preview",
    });
    const envAddonMan = readAddonInstallerManifest(envPack.addonZipPath);
    assert.equal(envPack.version, "v0.2.0-env.preview");
    assert.equal(envAddonMan.version, "v0.2.0-env.preview");
    assert.equal(envAddonMan.baseVersion, "0.2.0");
    assert.equal(envPack.toolchainManifest.version, "v0.2.0-env.preview");
    assert.equal(envPack.toolchainManifest.baseVersion, "0.2.0");

    const cliOverrideDir = path.join(tmpRoot, "pack_cli_override");
    const cliOverridePack = runPackSubprocess(
      cliOverrideDir,
      ["--version", "v0.2.0-cli.override", "--repo", "example/GodotTSX"],
      {
        ...baseEnv,
        GODOTTSX_RELEASE_TAG: "v0.2.0-env.preview",
      },
    );
    const cliOverrideAddonMan = readAddonInstallerManifest(cliOverridePack.addonZipPath);
    assert.equal(cliOverridePack.version, "v0.2.0-cli.override");
    assert.equal(cliOverrideAddonMan.version, "v0.2.0-cli.override");
    assert.equal(cliOverridePack.toolchainManifest.version, "v0.2.0-cli.override");
    assert.equal(cliOverrideAddonMan.repo, "example/GodotTSX");
    assert.equal(cliOverridePack.toolchainManifest.repo, "example/GodotTSX");

    report.packagingPrecedence = {
      defaultTag: defaultPack.version,
      envTag: envPack.version,
      cliOverrideTag: cliOverridePack.version,
      cliOverrideRepo: cliOverrideAddonMan.repo,
    };

    // 3) 独立脱仓模式生成 SDK 版本矩阵（常规标签、无 v 标签、预发布标签、latest 通道、无 baseVersion 旧清单、前导零哈希、无 gitRev）
    const basePackDir = path.join(tmpRoot, "pack_matrix_base");
    const basePack = packageGodotAddon(["--out", basePackDir, "--version", "v0.2.0"]);
    const matrixCases = [
      {
        name: "releaseTagV020",
        mutateManifest(m) {
          m.version = "v0.2.0";
          m.baseVersion = "0.2.0";
          m.gitRev = "4d9c763f";
        },
        expectedVersion: "0.2.0",
        expectedSource: "toolchain-manifest-version",
      },
      {
        name: "unprefixedPrerelease",
        mutateManifest(m) {
          m.version = "0.2.0-beta.2";
          m.baseVersion = "0.2.0";
          m.gitRev = "4d9c763f";
        },
        expectedVersion: "0.2.0-beta.2",
        expectedSource: "toolchain-manifest-version",
      },
      {
        name: "prefixedDevPreview",
        mutateManifest(m) {
          m.version = "v0.2.0-dev.r2c.versions";
          m.baseVersion = "0.2.0";
          m.gitRev = "4d9c763f";
        },
        expectedVersion: "0.2.0-dev.r2c.versions",
        expectedSource: "toolchain-manifest-version",
      },
      {
        name: "latestChannelWithBaseVersion",
        mutateManifest(m) {
          m.version = "latest";
          m.baseVersion = "0.2.0";
          m.gitRev = "4d9c763f";
        },
        expectedVersion: "0.2.0-standalone.4d9c763f",
        expectedSource: "toolchain-manifest-baseVersion-fallback",
      },
      {
        name: "legacyManifestLatestNoBaseVersion",
        mutateManifest(m) {
          m.version = "latest";
          delete m.baseVersion;
          m.gitRev = "4d9c763f";
        },
        expectedVersion: "0.2.0-standalone.4d9c763f",
        expectedSource: "addon-plugin-cfg-fallback",
      },
      {
        name: "legacyManifestLeadingZeroGitRev",
        mutateManifest(m) {
          m.version = "latest";
          delete m.baseVersion;
          m.gitRev = "0123456";
        },
        expectedVersion: "0.2.0-standalone.g0123456",
        expectedSource: "addon-plugin-cfg-fallback",
      },
      {
        name: "legacyManifestNoGitRev",
        mutateManifest(m) {
          m.version = "latest";
          delete m.baseVersion;
          delete m.gitRev;
          delete m.gitCommit;
        },
        expectedVersion: "0.2.0-standalone",
        expectedSource: "addon-plugin-cfg-fallback",
      },
    ];

    for (const tc of matrixCases) {
      const projDir = path.join(tmpRoot, `matrix_${tc.name}`);
      createBlankProject(projDir, `Matrix_${tc.name}`);
      extractZipToDir(basePack.addonZipPath, projDir);
      extractTarGzToDir(basePack.toolchainTarPath, projDir);
      const manPath = path.join(projDir, "libs", "godottsx", "prebuilt", "toolchain-manifest.json");
      const man = JSON.parse(fs.readFileSync(manPath, "utf8"));
      tc.mutateManifest(man);
      fs.writeFileSync(manPath, JSON.stringify(man, null, 2) + "\n", "utf8");

      const cliPath = path.join(projDir, "libs", "godottsx", "tools", "godottsx-cli", "godottsx-cli.cjs");
      runCli(cliPath, ["init", "--profile", "compact", "--with-starter", "--project", projDir], projDir, baseEnv, true);
      const sdkPkg = assertSdkPackageValid(projDir, tc.expectedVersion, "standalone");
      assert.equal(sdkPkg.godottsx.versionSource, tc.expectedSource);
      assert.notEqual(sdkPkg.version, "latest", "绝不能将 latest 通道名写成 npm 版本");
      report.standaloneSdkVersionMatrix[tc.name] = {
        version: sdkPkg.version,
        versionSource: sdkPkg.godottsx.versionSource,
        gitRev: sdkPkg.godottsx.gitRev,
      };
    }

    // 4) 无 .git 源码副本测试（分别测试无环境变量与传入 GODOTTSX_SOURCE_COMMIT）
    const fakeNoGitRepo = path.join(tmpRoot, "no_git_source_repo");
    fs.mkdirSync(path.join(fakeNoGitRepo, "js-core"), { recursive: true });
    fs.mkdirSync(path.join(fakeNoGitRepo, "godot-js-bridge-demo", "addons", "godottsx_editor"), { recursive: true });
    fs.mkdirSync(path.join(fakeNoGitRepo, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "windows", "release-v8"), {
      recursive: true,
    });
    fs.mkdirSync(path.join(fakeNoGitRepo, ".generated-checks", "native-runtime-speed", "windows", "release-v8-speed"), {
      recursive: true,
    });
    const synthCompactDll = path.join(fakeNoGitRepo, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll");
    const synthSpeedDll = path.join(fakeNoGitRepo, ".generated-checks", "native-runtime-speed", "windows", "release-v8-speed", "godottsx_runtime.dll");
    fs.writeFileSync(synthCompactDll, Buffer.from("SYNTH_NO_GIT_COMPACT_DLL"));
    fs.writeFileSync(`${synthCompactDll}.provenance.json`, JSON.stringify({ schemaVersion: 1, build: { bindingProfile: "compact" } }) + "\n", "utf8");
    fs.writeFileSync(synthSpeedDll, Buffer.from("SYNTH_NO_GIT_SPEED_DLL"));
    fs.writeFileSync(`${synthSpeedDll}.provenance.json`, JSON.stringify({ schemaVersion: 1, build: { bindingProfile: "speed" } }) + "\n", "utf8");
    fs.copyFileSync(path.join(repoRoot, "package.json"), path.join(fakeNoGitRepo, "package.json"));
    fs.cpSync(path.join(repoRoot, "js-core"), path.join(fakeNoGitRepo, "js-core"), { recursive: true });
    fs.copyFileSync(
      path.join(repoRoot, "godot-js-bridge-demo", "project.godot"),
      path.join(fakeNoGitRepo, "godot-js-bridge-demo", "project.godot"),
    );
    fs.cpSync(path.join(repoRoot, "dist"), path.join(fakeNoGitRepo, "dist"), { recursive: true });
    fs.cpSync(path.join(repoRoot, "tools"), path.join(fakeNoGitRepo, "tools"), { recursive: true });
    fs.cpSync(
      path.join(repoRoot, "godot-js-bridge-demo", "addons", "godottsx_editor"),
      path.join(fakeNoGitRepo, "godot-js-bridge-demo", "addons", "godottsx_editor"),
      { recursive: true },
    );
    fs.cpSync(
      path.join(repoRoot, "godot-js-bridge-demo", "addons", "godottsx_runtime", "godottsx_runtime.gdextension"),
      path.join(fakeNoGitRepo, "godot-js-bridge-demo", "addons", "godottsx_runtime", "godottsx_runtime.gdextension"),
    );
    fs.symlinkSync(path.join(repoRoot, "node_modules"), path.join(fakeNoGitRepo, "node_modules"), "junction");

    const noGitCli = path.join(fakeNoGitRepo, "tools", "godottsx-cli", "godottsx-cli.cjs");
    const runNoGitSync = (projDir, profile, env) => {
      const script = [
        'const cli = require(process.argv[1]);',
        'const res = cli.syncBinariesAndEditor(process.argv[2], process.argv[3], { skipRuntimeBinarySync: true });',
        'console.log(JSON.stringify(res));',
      ].join("\n");
      const r = childProcess.spawnSync(process.execPath, ["-e", script, noGitCli, projDir, profile], {
        cwd: fakeNoGitRepo,
        env,
        encoding: "utf8",
        timeout: 60000,
      });
      if (r.error) throw r.error;
      assert.equal(r.status, 0, `无 .git 源码同步失败 (exit=${r.status}):\n${r.stdout}\n${r.stderr}`);
      return JSON.parse(r.stdout.trim());
    };
    const noGitProjA = path.join(tmpRoot, "no_git_proj_plain");
    createBlankProject(noGitProjA, "NoGitPlain");
    runNoGitSync(noGitProjA, "compact", baseEnv);
    const sdkNoGitPlain = assertSdkPackageValid(noGitProjA, "0.2.0", "source");
    assert.equal(sdkNoGitPlain.godottsx.gitRev, "local");

    const noGitProjB = path.join(tmpRoot, "no_git_proj_env_commit");
    createBlankProject(noGitProjB, "NoGitEnvCommit");
    const envCommit = "4d9c763f685145d44aaab72632e2a33dcd97ab0e";
    runNoGitSync(noGitProjB, "speed", { ...baseEnv, GODOTTSX_SOURCE_COMMIT: envCommit });
    const sdkNoGitEnv = assertSdkPackageValid(noGitProjB, "0.2.0", "source");
    assert.equal(sdkNoGitEnv.godottsx.gitRev, "4d9c763f");
    assert.equal(sdkNoGitEnv.godottsx.gitCommit, envCommit);
    report.sourceModeNoGit = {
      withoutCommitEnv: { version: sdkNoGitPlain.version, gitRev: sdkNoGitPlain.godottsx.gitRev },
      withCommitEnv: {
        version: sdkNoGitEnv.version,
        gitRev: sdkNoGitEnv.godottsx.gitRev,
        gitCommit: sdkNoGitEnv.godottsx.gitCommit,
      },
    };

    // 5) 真实插件与工具链错配拒绝（版本错配 + repo 错配 + 可选历史错配目录只读复核）
    const upperTest = path.join(repoRoot, "tests", "standalone-addon-toolchain-regression.cjs");
    const mismatchVerDir = path.join(tmpRoot, "mismatch_version_dir");
    fs.mkdirSync(mismatchVerDir, { recursive: true });
    fs.copyFileSync(envPack.addonZipPath, path.join(mismatchVerDir, "godottsx-addon.zip"));
    fs.copyFileSync(defaultPack.toolchainTarPath, path.join(mismatchVerDir, "godottsx-toolchain.tar.gz"));
    const misVerRes = childProcess.spawnSync(
      process.execPath,
      [upperTest, "--archive-dir", mismatchVerDir, "--skip-godot"],
      { cwd: repoRoot, env: baseEnv, encoding: "utf8", timeout: 120000 },
    );
    assert.notEqual(misVerRes.status, 0, "版本错配归档必须被上层回归拒绝");
    assert.match(
      `${misVerRes.stdout}\n${misVerRes.stderr}`,
      /版本不配对.*v0\.2\.0-env\.preview.*v0\.2\.0/,
      `版本错配报错未明确指出两份矛盾版本：${misVerRes.stderr}`,
    );

    const mismatchRepoDir = path.join(tmpRoot, "mismatch_repo_dir");
    fs.mkdirSync(mismatchRepoDir, { recursive: true });
    const repoBPackDir = path.join(tmpRoot, "pack_repo_b");
    const repoBPack = runPackSubprocess(
      repoBPackDir,
      ["--version", "v0.2.0-cli.override", "--repo", "other-org/GodotTSX"],
      baseEnv,
    );
    fs.copyFileSync(cliOverridePack.addonZipPath, path.join(mismatchRepoDir, "godottsx-addon.zip"));
    fs.copyFileSync(repoBPack.toolchainTarPath, path.join(mismatchRepoDir, "godottsx-toolchain.tar.gz"));
    const misRepoRes = childProcess.spawnSync(
      process.execPath,
      [upperTest, "--archive-dir", mismatchRepoDir, "--skip-godot"],
      { cwd: repoRoot, env: baseEnv, encoding: "utf8", timeout: 120000 },
    );
    assert.notEqual(misRepoRes.status, 0, "仓库标识错配归档必须被上层回归拒绝");
    assert.match(
      `${misRepoRes.stdout}\n${misRepoRes.stderr}`,
      /仓库标识（repo）不配对.*example\/GodotTSX.*other-org\/GodotTSX/,
      `仓库错配报错未明确指出两份矛盾 repo：${misRepoRes.stderr}`,
    );

    let legacyMismatchChecked = false;
    if (options.legacyMismatchDir && fs.existsSync(options.legacyMismatchDir)) {
      const legacyRes = childProcess.spawnSync(
        process.execPath,
        [upperTest, "--archive-dir", options.legacyMismatchDir, "--skip-godot"],
        { cwd: repoRoot, env: baseEnv, encoding: "utf8", timeout: 120000 },
      );
      assert.notEqual(legacyRes.status, 0, "已知旧离线错配目录必须被拒绝");
      assert.match(`${legacyRes.stdout}\n${legacyRes.stderr}`, /版本不配对/);
      legacyMismatchChecked = true;
    }

    report.pairingMismatchControls = {
      versionMismatchRejected: true,
      repoMismatchRejected: true,
      legacyKnownMismatchRejected: legacyMismatchChecked,
    };

    // 6) 若提供 --archive-dir，对实际交付目录做 compact/speed 双档初装、重复同步与 bundle 后版本及用户配置保留校验
    if (options.archiveDir) {
      const realAddon = path.join(options.archiveDir, "godottsx-addon.zip");
      const realToolchain = path.join(options.archiveDir, "godottsx-toolchain.tar.gz");
      const addonMan = readAddonInstallerManifest(realAddon);
      const realCheck = { profiles: {} };

      for (const profile of ["compact", "speed"]) {
        const proj = path.join(tmpRoot, `real_archive_${profile} 验收工程`);
        createBlankProject(proj, `RealVersion_${profile}`);
        // 预先放置用户自定义根 package.json 与自定义脚本，验证全程不破坏
        const userRootPkg = {
          name: "my-user-game",
          version: "9.9.9",
          private: true,
          scripts: { lint: "echo keep-user-script" },
          dependencies: { godottsx: "file:./libs/godottsx" },
        };
        fs.writeFileSync(path.join(proj, "package.json"), JSON.stringify(userRootPkg, null, 2) + "\n", "utf8");
        fs.mkdirSync(path.join(proj, "scripts"), { recursive: true });
        const customTs = 'import { GodotBehaviour, Node, gdclass } from "godottsx/godot";\n@gdclass({ name: "KeepUserActor", base: "Node" })\nexport class KeepUserActor extends GodotBehaviour<Node> {}\n';
        fs.writeFileSync(path.join(proj, "scripts", "KeepUserActor.ts"), customTs, "utf8");

        extractZipToDir(realAddon, proj);
        extractTarGzToDir(realToolchain, proj);
        const tcMan = JSON.parse(
          fs.readFileSync(path.join(proj, "libs", "godottsx", "prebuilt", "toolchain-manifest.json"), "utf8"),
        );
        assert.equal(addonMan.version, tcMan.version);
        assert.equal(addonMan.repo, tcMan.repo);
        const expectedVer = tcMan.version.replace(/^[vV]/, "");

        const cliPath = path.join(proj, "libs", "godottsx", "tools", "godottsx-cli", "godottsx-cli.cjs");
        runCli(cliPath, ["init", "--profile", profile, "--project", proj], proj, baseEnv, true);
        const afterInit = assertSdkPackageValid(proj, expectedVer, "standalone");

        runCli(cliPath, ["bundle", "--release", "--project", proj], proj, baseEnv, true);
        const afterBundle = assertSdkPackageValid(proj, expectedVer, "standalone");

        runCli(cliPath, ["init", "--profile", profile, "--project", proj], proj, baseEnv, true);
        const afterRepeatInit = assertSdkPackageValid(proj, expectedVer, "standalone");

        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(proj, "package.json"), "utf8")), userRootPkg);
        assert.equal(fs.readFileSync(path.join(proj, "scripts", "KeepUserActor.ts"), "utf8"), customTs);

        realCheck.profiles[profile] = {
          addonVersion: addonMan.version,
          toolchainVersion: tcMan.version,
          afterInitVersion: afterInit.version,
          afterBundleVersion: afterBundle.version,
          afterRepeatInitVersion: afterRepeatInit.version,
          userRootPackagePreserved: true,
          customScriptPreserved: true,
        };
      }
      report.realArchiveChecks = realCheck;
    }

    report.ok = true;
    if (options.reportJson) {
      fs.mkdirSync(path.dirname(options.reportJson), { recursive: true });
      fs.writeFileSync(options.reportJson, JSON.stringify(report, null, 2) + "\n", "utf8");
    }
    console.log("Standalone release version & pairing regression passed.");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
