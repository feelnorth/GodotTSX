# 安装与项目初始化

[English](../en/01_install.md) | **简体中文**

本文介绍如何把 GodotTSX `v0.1.1` 接入全新的或已有的 Godot 4.6–4.8 项目。独立离线/在线安装路线与完整源码仓库路线均保留。

---

## 0. 先选择同一版本的发行资产

从 [GodotTSX GitHub Releases](https://github.com/feelnorth/GodotTSX/releases) 选择目标发行条目（例如 `v0.1.1`，下文示例统一用 `$releaseTag` 变量表示），切勿混合不同条目的文件。将下载的归档与 `SHA256SUMS.txt` 统一放到一个独立的下载目录（例如 `$downloadDir`），不要直接堆在 Godot 项目目录内。

| 资产 | 用途 |
| --- | --- |
| `godottsx-addon.zip` | 轻量 Godot 编辑器插件，包含中英双语自适应 Installer 与 Studio 面板（根路径直接为 `addons/godottsx_editor/`，适合手动解压到项目根）。 |
| `godottsx-assetlib.zip` | 同款编辑器插件的 Godot Asset Library 专用包（外层带单级 `godottsx-<version>/` 目录，适配编辑器默认的“忽略资产根目录”安装行为）。 |
| `godottsx-toolchain.tar.gz` | 独立 CLI、SDK、声明文件、Web/小游戏工具和模板。 |
| `godottsx-runtime-windows-x86_64.tar.gz` | Windows x86_64 V8 运行库，含 compact、speed 及对应 shipping 变体。 |
| `godottsx-runtime-macos-universal.tar.gz` | macOS Universal (arm64 + x86_64) JavaScriptCore 运行库。 |
| `godottsx-runtime-linux-x86_64.tar.gz` | Linux x86_64 QuickJS-ng 运行库。 |
| `godottsx-runtime-android.tar.gz` | Android arm64 / x86_64 V8 运行库（compact 与 speed）。 |
| `godottsx-runtime-ios.tar.gz` | iOS 真机 arm64 + 模拟器通用 JavaScriptCore `.xcframework` 运行库。 |
| `godottsx-runtime-web-wasm.tar.gz` | Web 静态单 WASM 运行库与 Web 模板。 |
| `godottsx-runtime-all-platforms.tar.gz` | 合并本次发布包含的全部平台运行库。 |
| `SHA256SUMS.txt` | 对上述归档做 SHA-256 校验。 |

本地离线实机验收在 Windows x86_64 上使用官方原版 Godot **4.6.2 / 4.7.2 / 4.8** 实测了原生 GDExtension V8 运行库、双语编辑器面板与完整 3D 示例闭环，并在 4.6.2 上实测了 V8 compact 与 speed 两档以及 Web 静态单 WASM（对应 Godot 4.6.2）、H5、微信和抖音项目生成。真实小游戏开发工具与真机环境请结合目标平台工具复测。

---

## 1. 环境准备

普通项目接入需要：

- **Godot Engine**：官方标准版 **Godot 4.6.2 – 4.8**（原生 GDExtension 已实机验证 4.6.2 / 4.7.2 / 4.8；Web/小游戏静态单 WASM 模板对应 4.6.2），不需要 `.NET` 版，也不需要自行编译编辑器。
- **编辑器界面语言**：**GodotTSX Studio** 会自动跟随 Godot 编辑器语言切换 **中文 / English**（中文环境显示简体中文，非中文环境默认显示英文），也可在项目设置 `godottsx/editor/language` 中显式设置为 `"auto"`、`"zh"` 或 `"en"`。
- **Node.js**：`v20.0.0` 或更高版本，用于运行独立 CLI 和 TypeScript 工具链。
- **代码编辑器**：推荐 Visual Studio Code。

源码仓库的完整测试还需要官方编辑器和导出模板。把 `Godot_v4.6.2-stable_win64.exe.zip` 与 `Godot_v4.6.2-stable_export_templates.tpz` 按仓库测试说明安装后，可在仓库根运行：

```powershell
node tools/windows-v8-public-gdextension/official-godot-receipts.cjs
```

这条回执命令只适用于源码仓库维护者，普通项目不需要执行。

---

## 2. 独立离线安装

下面的 PowerShell 示例将**下载目录（`$downloadDir`）**与**空白或已有 Godot 项目目录（`$project`）**严格分离，并使用带空格的目录名演示如何安全引用路径。先校验所选归档，再把插件与独立工具链解压到项目根目录、准备离线缓存并运行安装。已有项目请先备份，关闭编辑器。解压会替换插件和工具链目录中的同名文件，初始化也会更新受管配置。

### 2.0 校验所选归档（在解压和复制之前）

在解压或复制任何文件之前，先用同版本的 `SHA256SUMS.txt` 校验本次选中的归档。若缺少校验清单、缺少归档文件、清单缺少条目或 SHA-256 不一致，脚本会立即中止：

```powershell
$downloadDir = "D:\Downloads\godottsx-release"
$project = "D:\Projects\Godot TSX Demo"
$releaseTag = "v0.1.1" # 替换为所选 GodotTSX 发行条目的实际标签

$sumsPath = Join-Path $downloadDir "SHA256SUMS.txt"
if (-not (Test-Path -LiteralPath $sumsPath)) { throw "Missing SHA256SUMS.txt: $sumsPath" }

$expected = @{}
Get-Content -LiteralPath $sumsPath | ForEach-Object {
  if ($_ -match '^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$') {
    $expected[$matches[2].Trim()] = $matches[1].ToLowerInvariant()
  }
}

$selectedArchives = @(
  "godottsx-addon.zip",
  "godottsx-toolchain.tar.gz",
  "godottsx-runtime-windows-x86_64.tar.gz"
  # 如需导出 Web / H5 / 微信 / 抖音，请同时下载并取消下一行注释：
  # "godottsx-runtime-web-wasm.tar.gz"
)

foreach ($name in $selectedArchives) {
  $filePath = Join-Path $downloadDir $name
  if (-not (Test-Path -LiteralPath $filePath)) { throw "Missing archive: $filePath" }
  if (-not $expected.ContainsKey($name)) { throw "Missing SHA256SUMS entry: $name" }
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $filePath).Hash.ToLowerInvariant()
  if ($actual -ne $expected[$name]) {
    throw "SHA-256 mismatch for $name (expected $($expected[$name]), got $actual)"
  }
}
```

### 2.1 解压插件与独立工具链、准备离线缓存并初始化项目

> 若工程已安装旧版 GodotTSX 需要离线换版，请直接跳到[第 5 节](#5-升级已有项目)，不要先执行本节带 `--with-starter` 的首次初始化脚本。

校验通过后，在确认 `$project` 包含 `project.godot` 的前提下，将 `godottsx-addon.zip` 解压出 `addons/godottsx_editor/`、将 `godottsx-toolchain.tar.gz` 解压出 `libs/godottsx/`（不覆盖已有 `project.godot`、`tsconfig.json`、`export_presets.cfg`、场景或脚本），只把通过校验的运行时归档（Windows 必选、按需附带 Web）和 `SHA256SUMS.txt` 复制到全局缓存目录，然后切到项目根目录执行 `install-runtime` 和 `doctor`：

```powershell
if (-not (Test-Path -LiteralPath (Join-Path $project "project.godot"))) {
  throw "Not a Godot project root (missing project.godot): $project"
}

Expand-Archive -LiteralPath (Join-Path $downloadDir "godottsx-addon.zip") -DestinationPath $project -Force -ErrorAction Stop
tar -xzf (Join-Path $downloadDir "godottsx-toolchain.tar.gz") -C $project
if ($LASTEXITCODE -ne 0) { throw "Failed to extract godottsx-toolchain.tar.gz" }

$cache = Join-Path $env:USERPROFILE ".godottsx\cache\$releaseTag"
New-Item -ItemType Directory -Force -Path $cache | Out-Null
Copy-Item -LiteralPath $sumsPath -Destination (Join-Path $cache "SHA256SUMS.txt") -Force
foreach ($runtimeArchive in @("godottsx-runtime-windows-x86_64.tar.gz", "godottsx-runtime-web-wasm.tar.gz")) {
  if ($selectedArchives -contains $runtimeArchive) {
    Copy-Item -LiteralPath (Join-Path $downloadDir $runtimeArchive) `
      -Destination (Join-Path $cache $runtimeArchive) -Force
  }
}

Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"
node $cli install-runtime --project "$project" --platforms host `
  --profile compact --version $releaseTag --with-starter
if ($LASTEXITCODE -ne 0) { throw "Runtime installation failed" }
node $cli doctor --project "$project" --profile compact --version $releaseTag
```

`install-runtime` 在目标平台与档位**尚未安装**时会优先复用 `%USERPROFILE%\.godottsx\cache\$releaseTag\` 中已校验的匹配归档，安装运行库和 SDK 声明，保留业务脚本，并在缺失时生成 `tsconfig.json`、`.vscode/launch.json`、`godottsx.minigame.json` 和受管 Web 排除规则；若目标平台与同档位运行库**已存在于工程中**，默认优先复用既有安装并跳过安装（输出 `binaries.skipped: true`），`--version` 仅用于选择本次读取的缓存或下载标签，不会直接替换已装同档运行库；离线环境请勿使用 `--force`（`--force` 会绕过本地缓存尝试联网下载）。已有项目换版升级请严格按[第 5 节](#5-升级已有项目)操作，不要先套用本节的 `--with-starter`。其中 `--with-starter` **仅在工程当前还没有任何 `.ts` 文件时**才会生成 `scripts/HelloGodotTSX.ts`。`doctor` 输出中 `ready` 应为 `true`，且 `installedRuntimes.windows.installed` 为 `true`。注意 `doctor` 只检查工程内文件、Node 版本与目标缓存路径是否存在，**不会**校对已安装文件是否与 `--version` 同版本或同批次（已装好的工程传不存在的缓存标签时 `ready` 仍可为 `true` 且 `issues` 为空）；版本与同批一致性请始终以第 2.0 节的 `SHA256SUMS.txt` 校验以及 `addons/godottsx_editor/installer_manifest.json`、`libs/godottsx/prebuilt/toolchain-manifest.json` 核对为准。若要使用速度档位，请把两条命令中的 `compact` 改为 `speed`（不传 `--profile` 时，Windows / Android 新工程默认使用 `speed`），并确保所有归档来自同一个发布条目。

如果使用能联网的环境，可将 `--version $releaseTag` 传给 `install-runtime`，让 CLI 从该明确标签下载并校验归档。网络不可用时，先确认缓存文件名、缓存版本目录和 `SHA256SUMS.txt` 一致，再重试。缓存损坏时删除对应版本目录后重新校验并复制，不要把另一版本的归档改名冒充当前版本。

### 2.2 Godot 插件向导

1. 校验 `SHA256SUMS.txt` 后，把 `godottsx-addon.zip` 中的 `addons/` 解压到项目根目录。
2. 离线使用向导时，把选用的运行时归档和 `SHA256SUMS.txt` 放进 `%USERPROFILE%\.godottsx\cache\$releaseTag\`。将 `godottsx-toolchain.tar.gz` 也放入该缓存，或提前解压到项目根目录。
3. 打开 Godot 4.6.2，进入 **项目 -> 项目设置 -> 插件**，启用 **GodotTSX Studio**，弹出 **GodotTSX Installer** 向导。
4. 确认向导中的 **发行版本标签**（如 `$releaseTag` / `v0.1.0`，或在线使用默认的 `latest` 获取最新正式版），并按需选择 `compact` 或 `speed` 档位。
5. 点击 **「一键安装所选平台并初始化项目」**。在线环境会下载并缓存该标签对应的运行库，离线环境会直接复用上一步准备好的缓存与工具链。
6. 点击 **「重启编辑器激活插件」**。

插件安装和运行时激活是两个动作：编辑器插件负责面板和向导，`addons/godottsx_runtime/` 中的 GDExtension 负责在项目加载和运行时注册 GodotTSX 脚本语言。首次接入后请执行一次 `doctor` 确认运行库状态。

### 2.3 源码仓库路线

需要修改原生代码、运行仓库测试、启用 C++20 AOT / 绑定裁剪或构建其他平台时，才使用完整源码仓库：

```powershell
$releaseTag = "v0.1.0" # 替换为目标发行标签
git clone https://github.com/feelnorth/GodotTSX.git
Set-Location .\GodotTSX
npm install
npm run download:runtime-binaries -- "--platforms=windows,web" "--version=$releaseTag"
npm run godottsx -- init --project "$project"
```

源码路线的 `npm install`、原生编译、完整测试和自定义 AOT 不属于轻量预览安装的前置条件。

---

## 3. 生成工程结构并启用插件

`init` 或 `install-runtime` 会在目标工程中生成或更新以下内容，不会覆盖已有场景和业务脚本：

```text
项目根目录/
├── addons/godottsx_runtime/   # Windows / Web 等已安装的 GDExtension 运行库
├── addons/godottsx_editor/    # GodotTSX Studio 与 Installer
├── libs/godottsx/             # SDK 与 Godot API .d.ts
├── scripts/                   # 你的 TypeScript 源码
├── bundle/                    # 编译后的 JavaScript 与清单
├── .vscode/launch.json        # VS Code 调试配置
├── export_presets.cfg         # Web 导出排除规则
├── tsconfig.json              # godottsx/godot 路径映射
└── project.godot
```

打开 Godot 后，运行时 GDExtension 会自动注册 GodotTSX 脚本语言，不需要手动创建启动节点或 Autoload。需要构建监听、断点面板和发布中心时，在 **项目 -> 项目设置 -> 插件** 启用 **GodotTSX Studio**。

---

## 4. 引入第三方 npm 模块（可选）

纯 JavaScript / TypeScript 依赖可以在项目根独立管理：

```powershell
Set-Location "$project"
npm init -y
$packageName = Read-Host "npm package name"
if ($packageName) { npm install -- $packageName }
```

请保留项目现有的脚本、配置和签名材料。不要为了重新安装运行库删除整个项目目录。

---

## 5. 升级已有项目

已有项目需要把插件（`addons/godottsx_editor/`）、独立工具链（`libs/godottsx/`）与工程已用的全部运行库成套切换到同一新版本。升级前请先明确三条 CLI 行为边界：

- **已装同档优先复用**：工程内已有目标平台且同档位运行库时，`install-runtime` 默认直接复用并返回 `binaries.skipped: true`；`--version` 仅用于选择读取哪个标签的缓存或下载源，不会覆盖已装同档运行库。
- **离线不要使用 `--force`**：`--force` 会跳过本地缓存尝试联网下载。
- **独立包 `upgrade` 不会切换已装运行库**：仅做脚本钩子迁移、受管配置与声明刷新，不替换已安装的 `addons/godottsx_runtime/bin/windows`、`bin/web` 或受管 Web 模板。

请勿对已有项目使用第 2.1 节的 `--with-starter`，也不要直接覆盖解压到旧工具链目录（避免旧残留混入新件）。按以下两段步骤操作（若任意步骤失败，立即停止并从完整备份恢复）：

1. **关闭 Godot 编辑器**，按[第 2.0 节](#20-校验所选归档在解压和复制之前)在同一 PowerShell 会话中校验好 `$downloadDir`、`$project`、`$sumsPath`、`$releaseTag` 与 `$selectedArchives`（需切换 Web 时务必取消 2.0 中 `godottsx-runtime-web-wasm.tar.gz` 的注释并一并校验）。
2. **完整备份、同盘移出旧件、换新包并执行重装与迁移预演**（将完整备份与移出目录放在 `$project` 同盘外部且拒绝覆盖既有目录，避免跨盘移动目录失败；**保留** `export_templates/web_nothreads_release.zip` 与 `.godottsx/managed-web-template.json` 供受管归属校验，避免覆盖自备用户模板）：

```powershell
# 沿用第 2.0 节已校验的 $downloadDir、$project、$sumsPath、$selectedArchives 与 $releaseTag
$bindingProfile = "compact"     # 按工程原档位填写 compact 或 speed
$platforms = "windows,web"      # Windows 宿主示例：按工程已用平台填 windows 或 windows,web

if (-not (Test-Path -LiteralPath (Join-Path $project "project.godot"))) {
  throw "Not a Godot project root (missing project.godot): $project"
}

$platformList = $platforms -split ',' | ForEach-Object { $_.Trim().ToLowerInvariant() } | Where-Object { $_ }
if (-not ($platformList -contains "windows")) {
  throw "Windows host runtime must be included in `$platforms (use 'windows' or 'windows,web')"
}
$requiredRuntimeArchives = @("godottsx-runtime-windows-x86_64.tar.gz")
if ($platformList -contains "web") {
  $requiredRuntimeArchives += "godottsx-runtime-web-wasm.tar.gz"
}
foreach ($reqArchive in $requiredRuntimeArchives) {
  if (-not ($selectedArchives -contains $reqArchive)) {
    throw "Required runtime archive not verified in Section 2.0 `$selectedArchives: $reqArchive"
  }
  if (-not (Test-Path -LiteralPath (Join-Path $downloadDir $reqArchive))) {
    throw "Missing verified runtime archive in `$downloadDir: $reqArchive"
  }
}

$projectFull = (Resolve-Path -LiteralPath $project).Path
$projectParent = Split-Path -Parent $projectFull
$projectLeaf = Split-Path -Leaf $projectFull
$backupDir = Join-Path $projectParent "$projectLeaf-before-$releaseTag"
$movedOldDir = Join-Path $projectParent "$projectLeaf-replaced-$releaseTag"
if (Test-Path -LiteralPath $backupDir) { throw "Backup directory already exists (refusing overwrite): $backupDir" }
if (Test-Path -LiteralPath $movedOldDir) { throw "Staging directory already exists (refusing overwrite): $movedOldDir" }

# 1) 同盘工程外完整备份（先确认已关闭 Godot 编辑器）
Copy-Item -LiteralPath $projectFull -Destination $backupDir -Recurse -ErrorAction Stop

# 2) 同盘安全移出旧插件、旧工具链与需切换的运行库子目录（保留受管 Web 模板与归属记录）
New-Item -ItemType Directory -Path $movedOldDir -ErrorAction Stop | Out-Null
$toMove = @("addons\godottsx_editor", "libs\godottsx", "addons\godottsx_runtime\bin\windows")
if ($platformList -contains "web") { $toMove += "addons\godottsx_runtime\bin\web" }
foreach ($rel in $toMove) {
  $srcPath = Join-Path $projectFull $rel
  if (Test-Path -LiteralPath $srcPath) {
    $dstPath = Join-Path $movedOldDir $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dstPath) -ErrorAction Stop | Out-Null
    Move-Item -LiteralPath $srcPath -Destination $dstPath -ErrorAction Stop
  }
}

# 3) 解压新版插件与工具链，并准备新标签离线缓存
Expand-Archive -LiteralPath (Join-Path $downloadDir "godottsx-addon.zip") -DestinationPath $projectFull -Force -ErrorAction Stop
tar -xzf (Join-Path $downloadDir "godottsx-toolchain.tar.gz") -C $projectFull
if ($LASTEXITCODE -ne 0) { throw "Failed to extract godottsx-toolchain.tar.gz" }

$cache = Join-Path $env:USERPROFILE ".godottsx\cache\$releaseTag"
New-Item -ItemType Directory -Force -Path $cache -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath $sumsPath -Destination (Join-Path $cache "SHA256SUMS.txt") -Force -ErrorAction Stop
foreach ($reqArchive in $requiredRuntimeArchives) {
  Copy-Item -LiteralPath (Join-Path $downloadDir $reqArchive) `
    -Destination (Join-Path $cache $reqArchive) -Force -ErrorAction Stop
}

# 4) 重新安装目标平台运行库（离线不加 --force，已有工程不加 --with-starter）并预览脚本迁移
Set-Location -LiteralPath $projectFull
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"
node $cli install-runtime --project "$projectFull" --platforms $platforms `
  --profile $bindingProfile --version $releaseTag
if ($LASTEXITCODE -ne 0) { throw "Runtime switch failed; restore from $backupDir" }

node $cli upgrade --project "$projectFull" --profile $bindingProfile --dry-run
if ($LASTEXITCODE -ne 0) { throw "Upgrade dry-run failed; restore from $backupDir" }
```

3. **核对上一步输出后再执行正式 `upgrade` 与 `doctor`**：确认 `install-runtime` 输出中 `binaries.skipped` 为 `false`、`binaries.installedFromCache` 包含本次切换的全部平台，且 `upgrade --dry-run` 迁移预览符合预期后，再执行下面的独立代码块（并核对 `addons/godottsx_editor/installer_manifest.json` 与 `libs/godottsx/prebuilt/toolchain-manifest.json` 版本一致）：

```powershell
node $cli upgrade --project "$projectFull" --profile $bindingProfile
if ($LASTEXITCODE -ne 0) { throw "Upgrade failed; restore from $backupDir" }

node $cli doctor --project "$projectFull" --profile $bindingProfile --version $releaseTag
if ($LASTEXITCODE -ne 0) { throw "Doctor check failed; restore from $backupDir" }
```

源码仓库路线升级时，可将 `node $cli` 前缀替换为 `npm run godottsx --`。

已发行的 EXE、PCK、运行库和热更新补丁需要使用同一版本重新构建。Windows 导出前要确认目标目录没有旧版 `godottsx_aot.dll` 或 `godottsx_runtime.dll`，也不要让 compact 与 speed 运行库混用。已有同名文件时先换用空目录或备份后清理冲突，CLI 会在提交前拒绝遗留冲突。

下一篇：[快速开始（Hello World）](./02_quickstart.md)
