const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const generatedBuildRoot = path.join(projectPath, "build");
const buildDir = path.join(projectPath, "build", "web");
const generatedWechatPackageDir = path.join(projectPath, "build", "wechatgame");
const generatedDouyinPackageDir = path.join(projectPath, "build", "douyingame");
const outputPath = path.join(buildDir, "index.html");
const templatesDir = path.join(process.env.APPDATA ?? "", "Godot", "export_templates", "4.6.2.stable");
const projectConfigPath = path.join(projectPath, "project.godot");
const webExportMetadataPath = path.join(buildDir, "jsbradge.web-export.json");
const exportProfiles = {
  default: {
    name: "default",
    mainScene: "res://scenes/main.tscn",
  },
  basketball: {
    name: "basketball",
    mainScene: "res://scenes/basketball/basketball_demo_web.tscn",
  },
};

const candidates = [
  process.env.GODOT_BIN,
  process.env.GODOT4_BIN,
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  "godot",
  "godot4",
].filter(Boolean);

function existsOrCommand(candidate) {
  return candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate);
}

function assertInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  if (!resolvedChild.startsWith(resolvedParent)) {
    throw new Error(`Refusing to write outside project: ${resolvedChild}`);
  }
}

if (!fs.existsSync(path.join(projectPath, "export_presets.cfg"))) {
  console.error("Missing godot-js-bridge-demo/export_presets.cfg.");
  process.exit(1);
}

if (!fs.existsSync(templatesDir)) {
  console.error(`Missing Godot 4.6.2 export templates: ${templatesDir}`);
  process.exit(1);
}

const godot = candidates.find(existsOrCommand);
if (!godot) {
  console.error("Godot executable not found. Set GODOT_BIN or install Godot under D:\\soft\\Godot_v4.6.2.");
  process.exit(1);
}

assertInside(buildDir, projectPath);
assertInside(generatedWechatPackageDir, projectPath);
assertInside(generatedDouyinPackageDir, projectPath);
ensureGodotIgnoresGeneratedBuilds();
assertNoRunningGodotEditor();
removeGodotHotReloadCopies();
removeGeneratedPackageIfPossible(generatedWechatPackageDir, "WeChat");
removeGeneratedPackageIfPossible(generatedDouyinPackageDir, "Douyin");
fs.rmSync(buildDir, { recursive: true, force: true });
fs.mkdirSync(buildDir, { recursive: true });

const exportProfile = resolveExportProfile();
const originalProjectConfig = fs.readFileSync(projectConfigPath, "utf8");
const patchedProjectConfig = patchProjectMainScene(originalProjectConfig, exportProfile.mainScene);
let restoredProjectConfig = false;

try {
  if (patchedProjectConfig !== originalProjectConfig) {
    fs.writeFileSync(projectConfigPath, patchedProjectConfig, "utf8");
  }

  const result = spawnSync(godot, ["--headless", "--path", projectPath, "--export-release", "Web", outputPath], {
    cwd: projectPath,
    encoding: "utf8",
    stdio: "pipe",
  });

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    console.error(result.error.message);
    process.exitCode = 1;
    return;
  }
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    return;
  }

  for (const filename of ["index.html", "index.js", "index.wasm", "index.pck"]) {
    const filePath = path.join(buildDir, filename);
    if (!fs.existsSync(filePath)) {
      console.error(`Missing exported file: ${filePath}`);
      process.exitCode = 1;
      return;
    }
    if (fs.statSync(filePath).size <= 0) {
      console.error(`Exported file is empty: ${filePath}`);
      process.exitCode = 1;
      return;
    }
  }

  writeWebExportMetadata(exportProfile, godot);
console.log(`Godot Web/WASM export smoke validation passed for profile ${exportProfile.name}.`);
} finally {
  if (patchedProjectConfig !== originalProjectConfig) {
    fs.writeFileSync(projectConfigPath, originalProjectConfig, "utf8");
    restoredProjectConfig = true;
  }
  if (restoredProjectConfig) {
    console.log("Restored godot-js-bridge-demo/project.godot after temporary export main_scene override.");
  }
}

function resolveExportProfile(env = process.env) {
  const requested = (readCliOption("profile") || env.JSBRADGE_MINIGAME_PROFILE || env.JSBRADGE_WECHAT_PROFILE || "default").trim().toLowerCase();
  const normalized = requested === "puerts-basketball" ? "basketball" : requested;
  const baseProfile = exportProfiles[normalized];
  if (!baseProfile) {
    console.error(`Invalid JSBRADGE_WECHAT_PROFILE: ${requested}. Expected one of: ${Object.keys(exportProfiles).join(", ")}`);
    process.exit(1);
  }
  const explicitMainScene = (env.JSBRADGE_GODOT_MAIN_SCENE || "").trim();
  const mainScene = explicitMainScene || baseProfile.mainScene;
  assertValidResourceScene(mainScene);
  return {
    name: baseProfile.name,
    mainScene,
  };
}

function readCliOption(name) {
  const prefix = `--${name}=`;
  for (let i = 2; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg === `--${name}`) {
      return process.argv[i + 1] || "";
    }
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length);
    }
  }
  return "";
}

function assertValidResourceScene(mainScene) {
  if (!/^res:\/\/[A-Za-z0-9_./-]+\.tscn$/.test(mainScene)) {
    throw new Error(`Invalid Godot main scene resource path: ${mainScene}`);
  }
  const projectRelativePath = mainScene.replace(/^res:\/\//, "");
  const filePath = path.join(projectPath, projectRelativePath);
  assertInside(filePath, projectPath);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Godot main scene does not exist: ${filePath}`);
  }
}

function patchProjectMainScene(source, mainScene) {
  if (!/run\/main_scene="[^"]+"/.test(source)) {
    throw new Error("Unable to find run/main_scene in godot-js-bridge-demo/project.godot.");
  }
  return source.replace(/run\/main_scene="[^"]+"/, `run/main_scene="${mainScene}"`);
}

function writeWebExportMetadata(exportProfile, godotExecutable) {
  const metadata = {
    generatedBy: "tests/run-godot-web-export.cjs",
    exportedAt: new Date().toISOString(),
    profile: exportProfile.name,
    mainScene: exportProfile.mainScene,
    godot: String(godotExecutable),
    template: {
      kind: "web_minigame",
      godotVersion: "4.6.2",
      rendererProfile: "gl_compatibility_minigame",
    },
  };
  fs.writeFileSync(webExportMetadataPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
}

function ensureGodotIgnoresGeneratedBuilds() {
  fs.mkdirSync(generatedBuildRoot, { recursive: true });
  fs.writeFileSync(path.join(generatedBuildRoot, ".gdignore"), "\n", "utf8");
}

function assertNoRunningGodotEditor() {
  if (process.platform !== "win32") {
    return;
  }
  const result = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      "Get-Process | Where-Object { $_.ProcessName -like '*Godot*' } | Select-Object -ExpandProperty Id",
    ],
    { encoding: "utf8", stdio: "pipe" },
  );
  if (result.status !== 0) {
    return;
  }
  const processIds = result.stdout.trim().split(/\s+/).filter(Boolean);
  if (processIds.length === 0) {
    return;
  }
  console.error(
    "检测到 Godot 编辑器仍在运行。请先关闭 Godot 编辑器，再重新执行微信/抖音小游戏包验收命令。Windows 会锁住 GDExtension DLL，编辑器打开时导出会触发 jsbradge_runtime.dll 热加载失败。",
  );
  process.exit(1);
}

function removeGodotHotReloadCopies() {
  for (const relativeDir of [
    "addons/jsbradge_runtime/bin/windows/debug",
    "addons/jsbradge_runtime/bin/windows/release",
  ]) {
    const dir = path.join(projectPath, relativeDir);
    if (!fs.existsSync(dir)) {
      continue;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith("~jsbradge_runtime.dll")) {
        fs.rmSync(path.join(dir, entry.name), { force: true });
      }
    }
  }
}

function removeGeneratedPackageIfPossible(packageDir, platformName) {
  try {
    fs.rmSync(packageDir, { recursive: true, force: true });
  } catch (error) {
    if (error && (error.code === "EBUSY" || error.code === "EPERM")) {
      console.warn(
        `Skipping locked generated ${platformName} package: ${packageDir}. ` +
          "Godot export presets exclude build/**, so this locked DevTools directory will not be packed into the Web export.",
      );
      return;
    }
    throw error;
  }
}
