"use strict";

const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  getMiniGamePlatformSpec,
} = require("../../mini-game-host/shared-sdk/platform-registry.js");
const {
  createWechatDevToolsCliCandidates,
} = require("../wechat-devtools/resolve-wechat-devtools.cjs");
const {
  createDouyinDevToolsOpenCommand,
  WINDOWS_EXE_NAME: DOUYIN_EXE_NAME,
} = require("../douyin-devtools/resolve-douyin-devtools.cjs");
const {
  loadProjectExportProfiles,
} = require("../minigame-project-config/export-profiles-store.cjs");

const PLATFORM_IDE_DESCRIPTORS = Object.freeze({
  wechat: {
    ideName: "微信开发者工具",
    envKeys: ["WECHAT_DEVTOOLS_CLI", "WX_DEVTOOLS_CLI"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: ["open", "--project", targetDir] }),
    candidates: (env) => createWechatDevToolsCliCandidates(env),
  },
  douyin: {
    ideName: "抖音开发者工具",
    envKeys: ["DOUYIN_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => createDouyinDevToolsOpenCommand({ executablePath: exe, projectPath: targetDir }),
    candidates: (env) => {
      const list = [env.DOUYIN_DEVTOOLS_EXE];
      if (env.DOUYIN_DEVTOOLS_ROOT) {
        list.push(path.join(env.DOUYIN_DEVTOOLS_ROOT, DOUYIN_EXE_NAME));
      }
      list.push(path.join("D:\\soft\\@bytedminiprogram-ide", DOUYIN_EXE_NAME));
      for (const p of [env.LOCALAPPDATA, env.PROGRAMFILES, env["PROGRAMFILES(X86)"]]) {
        if (p) {
          list.push(path.join(p, "@bytedminiprogram-ide", DOUYIN_EXE_NAME));
          list.push(path.join(p, "抖音开发者工具", DOUYIN_EXE_NAME));
        }
      }
      return list;
    },
  },
  qq: {
    ideName: "QQ 小程序开发者工具",
    envKeys: ["QQ_DEVTOOLS_CLI", "QQ_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) =>
      exe.toLowerCase().endsWith("cli.bat")
        ? { file: exe, args: ["-o", targetDir] }
        : { file: exe, args: [targetDir] },
    candidates: (env) => {
      const list = [env.QQ_DEVTOOLS_CLI, env.QQ_DEVTOOLS_EXE];
      for (const p of [env.LOCALAPPDATA, env.PROGRAMFILES, env["PROGRAMFILES(X86)"]]) {
        if (p) {
          list.push(path.join(p, "QQ小程序开发者工具", "cli.bat"));
          list.push(path.join(p, "Tencent", "QQ小程序开发者工具", "cli.bat"));
          list.push(path.join(p, "QQ小程序开发者工具", "QQ小程序开发者工具.exe"));
        }
      }
      return list;
    },
  },
  alipay: {
    ideName: "支付宝小程序开发者工具 (MiniStudio)",
    envKeys: ["ALIPAY_DEVTOOLS_CLI", "ALIPAY_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => {
      const list = [env.ALIPAY_DEVTOOLS_CLI, env.ALIPAY_DEVTOOLS_EXE];
      for (const p of [env.LOCALAPPDATA, env.PROGRAMFILES, env["PROGRAMFILES(X86)"]]) {
        if (p) {
          list.push(path.join(p, "小程序开发者工具", "小程序开发者工具.exe"));
          list.push(path.join(p, "Alipay", "MiniProgramStudio", "小程序开发者工具.exe"));
        }
      }
      return list;
    },
  },
  taobao: {
    ideName: "淘宝开发者工具 / 阿里小程序 IDE",
    envKeys: ["TAOBAO_DEVTOOLS_EXE", "ALIPAY_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => {
      const list = [env.TAOBAO_DEVTOOLS_EXE, env.ALIPAY_DEVTOOLS_EXE];
      for (const p of [env.LOCALAPPDATA, env.PROGRAMFILES, env["PROGRAMFILES(X86)"]]) {
        if (p) {
          list.push(path.join(p, "淘宝开发者工具", "淘宝开发者工具.exe"));
          list.push(path.join(p, "小程序开发者工具", "小程序开发者工具.exe"));
        }
      }
      return list;
    },
  },
  meituan: {
    ideName: "美团小游戏开发者工具",
    envKeys: ["MEITUAN_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.MEITUAN_DEVTOOLS_EXE,
      ...collectProgramCandidates(env, ["美团开发者工具\\美团开发者工具.exe", "MeituanDevTools\\MeituanDevTools.exe"]),
    ],
  },
  bilibili: {
    ideName: "哔哩哔哩小游戏开发者工具",
    envKeys: ["BILIBILI_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.BILIBILI_DEVTOOLS_EXE,
      ...collectProgramCandidates(env, ["biligame-devtools\\biligame-devtools.exe", "哔哩哔哩小游戏开发者工具\\哔哩哔哩小游戏开发者工具.exe"]),
    ],
  },
  kuaishou: {
    ideName: "快手开发者工具",
    envKeys: ["KUAISHOU_DEVTOOLS_EXE", "KS_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.KUAISHOU_DEVTOOLS_EXE,
      env.KS_DEVTOOLS_EXE,
      ...collectProgramCandidates(env, ["快手开发者工具\\快手开发者工具.exe", "KSDevTools\\快手开发者工具.exe"]),
    ],
  },
  huawei: {
    ideName: "华为快应用 IDE (Huawei QuickApp IDE)",
    envKeys: ["HUAWEI_QUICKAPP_IDE_EXE", "QUICKGAME_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.HUAWEI_QUICKAPP_IDE_EXE,
      env.QUICKGAME_DEVTOOLS_EXE,
      ...collectProgramCandidates(env, [
        "Huawei\\QuickApp IDE\\QuickApp IDE.exe",
        "Huawei QuickApp IDE\\Huawei QuickApp IDE.exe",
      ]),
    ],
  },
  oppo: {
    ideName: "OPPO 快游戏调试器 / QuickApp Tool",
    envKeys: ["OPPO_QUICKGAME_IDE_EXE", "QUICKGAME_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.OPPO_QUICKGAME_IDE_EXE,
      env.QUICKGAME_DEVTOOLS_EXE,
      ...collectProgramCandidates(env, ["OPPO QuickGame IDE\\OPPO QuickGame IDE.exe"]),
    ],
  },
  vivo: {
    ideName: "vivo 快应用官方调试工具",
    envKeys: ["VIVO_QUICKGAME_IDE_EXE", "QUICKGAME_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.VIVO_QUICKGAME_IDE_EXE,
      env.QUICKGAME_DEVTOOLS_EXE,
      ...collectProgramCandidates(env, ["vivo QuickApp IDE\\vivo QuickApp IDE.exe"]),
    ],
  },
  xiaomi: {
    ideName: "小米快应用开发者工具",
    envKeys: ["XIAOMI_QUICKGAME_IDE_EXE", "QUICKGAME_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.XIAOMI_QUICKGAME_IDE_EXE,
      env.QUICKGAME_DEVTOOLS_EXE,
      ...collectProgramCandidates(env, ["Xiaomi QuickApp IDE\\Xiaomi QuickApp IDE.exe"]),
    ],
  },
  honor: {
    ideName: "荣耀快应用 IDE",
    envKeys: ["HONOR_QUICKGAME_IDE_EXE", "QUICKGAME_DEVTOOLS_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.HONOR_QUICKGAME_IDE_EXE,
      env.QUICKGAME_DEVTOOLS_EXE,
      ...collectProgramCandidates(env, ["Honor QuickApp IDE\\Honor QuickApp IDE.exe"]),
    ],
  },
  ohos: {
    ideName: "华为 DevEco Studio (HarmonyOS NEXT)",
    envKeys: ["DEVECO_STUDIO_EXE"],
    buildCommand: (exe, targetDir) => ({ file: exe, args: [targetDir] }),
    candidates: (env) => [
      env.DEVECO_STUDIO_EXE,
      "D:\\soft\\DevEco Studio\\bin\\devecostudio64.exe",
      ...collectProgramCandidates(env, [
        "Huawei\\DevEco Studio\\bin\\devecostudio64.exe",
        "DevEco Studio\\bin\\devecostudio64.exe",
      ]),
    ],
  },
});

function collectProgramCandidates(env, relSuffixes) {
  const out = [];
  for (const base of [env.LOCALAPPDATA, env.PROGRAMFILES, env["PROGRAMFILES(X86)"]]) {
    if (!base) continue;
    for (const rel of relSuffixes) {
      out.push(path.join(base, rel));
    }
  }
  return out;
}

function uniqueExistingOrValidCandidates(rawList) {
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const clean = typeof item === "string" ? item.trim() : "";
    if (!clean) continue;
    const norm = process.platform === "win32" ? clean.toLowerCase() : clean;
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(clean);
  }
  return out;
}

function resolveDefaultTargetExportDir(projectDir, platform, savedProfiles) {
  if (platform === "ohos") {
    const customOhos = savedProfiles && savedProfiles.ohos && savedProfiles.ohos.outDir;
    return path.resolve(projectDir, customOhos || "build/harmonyos-next");
  }
  const spec = getMiniGamePlatformSpec(platform);
  if (!spec) {
    throw new Error(`不支持的开发者工具目标平台：${platform}`);
  }
  const savedMg = savedProfiles && savedProfiles.minigames && savedProfiles.minigames[platform];
  const relOrAbs = (savedMg && savedMg.outDir) || spec.defaultOutputDir;
  return path.resolve(projectDir, relOrAbs);
}

function probePlatformDevTools({
  projectDir,
  platform,
  targetExportDir = "",
  idePathOverride = "",
  env = process.env,
}) {
  const key = String(platform || "").trim().toLowerCase();
  const desc = PLATFORM_IDE_DESCRIPTORS[key];
  if (!desc) {
    throw new Error(`暂不支持自动唤起该目标的官方开发者工具：${platform}`);
  }
  const resolvedProjectDir = path.resolve(projectDir);
  const { profiles } = loadProjectExportProfiles(resolvedProjectDir);
  const savedIdePath =
    key === "ohos"
      ? (profiles.ohos && profiles.ohos.devtoolsPath) || ""
      : (profiles.minigames && profiles.minigames[key] && profiles.minigames[key].devtoolsPath) || "";

  const exportDir = targetExportDir
    ? path.resolve(resolvedProjectDir, targetExportDir)
    : resolveDefaultTargetExportDir(resolvedProjectDir, key, profiles);

  const candidates = uniqueExistingOrValidCandidates([
    idePathOverride,
    savedIdePath,
    ...desc.candidates(env),
  ]);

  let resolvedExe = "";
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        resolvedExe = path.resolve(cand);
        break;
      }
    } catch {
      // Ignore unreadable path
    }
  }

  if (!resolvedExe) {
    return {
      ok: false,
      found: false,
      platform: key,
      ideName: desc.ideName,
      exportDir,
      exportDirExists: fs.existsSync(exportDir),
      checkedCandidates: candidates,
      envHint: `可在发布中心填写「开发者工具可执行文件路径」，或配置环境变量 ${desc.envKeys.join(" / ")}。`,
    };
  }

  const cmd = desc.buildCommand(resolvedExe, exportDir);
  return {
    ok: true,
    found: true,
    platform: key,
    ideName: desc.ideName,
    executablePath: cmd.file,
    args: cmd.args,
    exportDir,
    exportDirExists: fs.existsSync(exportDir),
  };
}

function openPlatformDevTools(options = {}) {
  const probe = probePlatformDevTools(options);
  if (!probe.found) {
    return {
      ...probe,
      launched: false,
      error: "devtools_executable_not_found",
      message: `未在本机默认路径检测到 ${probe.ideName}。${probe.envHint}`,
    };
  }
  if (!probe.exportDirExists) {
    return {
      ...probe,
      ok: false,
      launched: false,
      error: "export_directory_not_built",
      message: `目标导出工程目录尚未生成：${probe.exportDir}。请先点击右下角「立即导出」完成构建，再打开开发者工具。`,
    };
  }
  if (options.dryRun || options.probeOnly) {
    return {
      ...probe,
      launched: false,
      dryRun: true,
      message: `[Dry-Run] 已就绪：${probe.executablePath} ${probe.args.join(" ")}`,
    };
  }

  const isBat = process.platform === "win32" && /\.(?:bat|cmd)$/i.test(probe.executablePath);
  const spawnFile = isBat ? "cmd.exe" : probe.executablePath;
  const spawnArgs = isBat ? ["/c", probe.executablePath, ...probe.args] : probe.args;
  const child = cp.spawn(spawnFile, spawnArgs, {
    cwd: probe.exportDir,
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();

  return {
    ...probe,
    launched: true,
    pid: child.pid || null,
    message: `已唤起 ${probe.ideName} 打开工程：${probe.exportDir}`,
  };
}

module.exports = {
  PLATFORM_IDE_DESCRIPTORS,
  probePlatformDevTools,
  openPlatformDevTools,
};
