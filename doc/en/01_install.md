# Installation & Project Initialization

**English** | [简体中文](../zhcn/01_install.md)

This guide integrates GodotTSX `v0.1.1` into a new or existing Godot 4.6–4.8 project. It keeps both the standalone offline/online route and the full source-repository route.

---

## 0. Choose assets from one release entry

Choose your target release entry on [GodotTSX GitHub Releases](https://github.com/feelnorth/GodotTSX/releases) (for example `v0.1.1`, shown below as `$releaseTag`) and never mix files across different entries. Place the downloaded archives and `SHA256SUMS.txt` in a separate download folder (`$downloadDir`), not inside the Godot project root.

| Asset | Purpose |
| --- | --- |
| `godottsx-addon.zip` | Lightweight Godot editor addon with the bilingual EN/ZH Installer and Studio dock (`addons/godottsx_editor/` at archive root for direct extraction). |
| `godottsx-assetlib.zip` | Same editor addon wrapped in a single top-level directory (`godottsx-<version>/addons/godottsx_editor/`) for Godot Asset Library's default `Ignore asset root` installer. |
| `godottsx-toolchain.tar.gz` | Standalone CLI, SDK, declarations, Web/mini-game tools, and templates. |
| `godottsx-runtime-windows-x86_64.tar.gz` | Windows x86_64 V8 runtime with compact, speed, and matching shipping variants. |
| `godottsx-runtime-macos-universal.tar.gz` | macOS Universal (arm64 + x86_64) JavaScriptCore runtime. |
| `godottsx-runtime-linux-x86_64.tar.gz` | Linux x86_64 QuickJS-ng runtime. |
| `godottsx-runtime-android.tar.gz` | Android arm64 / x86_64 V8 runtime (compact and speed). |
| `godottsx-runtime-ios.tar.gz` | iOS device arm64 + simulator universal JavaScriptCore `.xcframework` runtime. |
| `godottsx-runtime-web-wasm.tar.gz` | Static single-WASM Web runtime and Web template. |
| `godottsx-runtime-all-platforms.tar.gz` | Combined archive containing all runtime platforms built for that release. |
| `SHA256SUMS.txt` | SHA-256 checksums for the archives above. |

Local offline verification exercised stock Godot **4.6.2**, **4.7.2**, and **4.8** on Windows x86_64 (native GDExtension V8 runtime, bilingual editor panels, and 3D sample gameplay) with both V8 compact and speed profiles on 4.6.2, plus static single-WASM Web (targeting Godot 4.6.2), H5, WeChat, and Douyin project generation. Validate real mini-game DevTools and target devices with your platform tools before store submission.

---

## 1. Prerequisites

For a normal project, install:

- **Godot Engine**: Official **Godot 4.6.2 – 4.8** Standard Edition (native GDExtension verified on 4.6.2 / 4.7.2 / 4.8; static Web/Mini-Game single-WASM template targets 4.6.2). The `.NET` edition and a custom editor build are not required.
- **Editor UI Language**: **GodotTSX Studio** automatically adapts to your Godot Editor locale (**English** by default for non-Chinese locales, **Simplified Chinese** for `zh*` locales). You can explicitly override it via Project Setting `godottsx/editor/language` (`"auto"`, `"en"`, or `"zh"`).
- **Node.js**: `v20.0.0` or newer for the standalone CLI and TypeScript toolchain.
- **Code editor**: Visual Studio Code is recommended.

The full source-repository test suite also needs the official editor and export templates. After installing `Godot_v4.6.2-stable_win64.exe.zip` and `Godot_v4.6.2-stable_export_templates.tpz` as described by the repository test instructions, maintainers can run:

```powershell
node tools/windows-v8-public-gdextension/official-godot-receipts.cjs
```

That receipt command is for source-repository maintainers. A normal project does not need it.

---

## 2. Standalone offline installation

The PowerShell examples below keep the **download directory (`$downloadDir`)** separate from your **blank or existing Godot project directory (`$project`)**, and use a path containing spaces to show safe quoting. Verify the selected archives first, then extract the addon and standalone toolchain into the project root, prepare the offline cache, and run installation. For an existing project, back it up and close the editor first. Extraction replaces matching files in the addon and toolchain directories. Initialization also updates managed settings.

### 2.0 Verify selected archives before extracting or copying

Before extracting or copying any file, verify every selected archive against the matching `SHA256SUMS.txt`. The script aborts immediately if `SHA256SUMS.txt` is missing, an archive file is missing, an archive has no checksum entry, or a SHA-256 digest does not match:

```powershell
$downloadDir = "D:\Downloads\godottsx-release"
$project = "D:\Projects\Godot TSX Demo"
$releaseTag = "v0.1.1" # Replace with your target GodotTSX release tag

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
  # If you also plan to export Web / H5 / WeChat / Douyin, download it and uncomment the next line:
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

### 2.1 Extract addon & standalone toolchain, prepare offline cache, and initialize the project

> If your project already has an earlier GodotTSX release installed and you are switching versions offline, go straight to [Section 5](#5-upgrading-an-existing-project) instead of running this section's `--with-starter` setup.

After verification passes, confirm `$project` contains `project.godot`, extract `godottsx-addon.zip` (writes `addons/godottsx_editor/`) and `godottsx-toolchain.tar.gz` (writes `libs/godottsx/`) into `$project` without overwriting existing `project.godot`, `tsconfig.json`, `export_presets.cfg`, scenes, or scripts, copy only the verified runtime archive(s) (Windows required, Web optional) and `SHA256SUMS.txt` into the cache directory, switch into `$project`, and run `install-runtime` and `doctor`:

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

When the target platform/profile runtime is **not yet installed**, `install-runtime` reuses verified matching archives in `%USERPROFILE%\.godottsx\cache\$releaseTag\`, installs the runtime and SDK declarations while keeping gameplay scripts, and creates missing `tsconfig.json`, `.vscode/launch.json`, `godottsx.minigame.json`, and managed Web export exclusions. When the same platform and profile are **already installed**, `install-runtime` reuses the existing installation by default (`binaries.skipped: true`); `--version` only selects which cache/download tag to read and does not replace an already-installed same-profile runtime. Do **not** pass `--force` offline (`--force` bypasses the local cache and attempts a network download). For existing-project version upgrades, follow [Section 5](#5-upgrading-an-existing-project) instead of applying Section 2.1's `--with-starter`. `--with-starter` generates `scripts/HelloGodotTSX.ts` **only when the project currently contains no `.ts` files**. `doctor` should report `ready: true` and `installedRuntimes.windows.installed: true`. Note that `doctor` only checks project file presence, Node version, and whether the cache path contains an archive — it does **not** verify that already-installed files match `--version` or came from the same release batch (an already-installed project still reports `ready: true` and `issues: []` even with a non-existent cache tag). Always verify release/batch alignment separately via Section 2.0's `SHA256SUMS.txt` check plus `addons/godottsx_editor/installer_manifest.json` and `libs/godottsx/prebuilt/toolchain-manifest.json`. To use the speed profile, change `compact` to `speed` in both commands (when `--profile` is omitted, new Windows/Android V8 projects default to `speed`) and keep every archive from the same release entry.

With network access, pass `--version $releaseTag` so the CLI downloads and verifies that explicit release entry. Offline, confirm the cache filename, version directory, and `SHA256SUMS.txt` match before retrying. If a cache is damaged, delete that version directory, re-verify, and copy the matching archive again. Never rename an archive from another release to impersonate the selected version.

### 2.2 Godot plugin wizard

1. After verifying `SHA256SUMS.txt`, extract `addons/` from `godottsx-addon.zip` into the project root.
2. For an offline install, put the selected runtime archives and `SHA256SUMS.txt` in `%USERPROFILE%\.godottsx\cache\$releaseTag\`. Put `godottsx-toolchain.tar.gz` in the same cache or extract it into the project root beforehand.
3. Open Godot 4.6.2, go to **Project -> Project Settings -> Plugins**, and enable **GodotTSX Studio** to open the **GodotTSX Installer** wizard.
4. Confirm the release tag field (e.g. `$releaseTag` / `v0.1.0`, or keep `latest` online for the newest formal release), and pick `compact` or `speed`.
5. Click **「一键安装所选平台并初始化项目」**. Online installs download and cache that tag's runtime; offline installs reuse the cache and toolchain prepared above.
6. Click **「重启编辑器激活插件」**.

Installing the addon and activating the runtime are separate steps: the addon supplies editor panels and the wizard, while `addons/godottsx_runtime/` provides the GDExtension that registers the GodotTSX script language when the project loads and runs. Run `doctor` after the first setup to confirm the runtime state.

### 2.3 Full source-repository route

Use the full repository only when you need native source changes, repository tests, C++20 AOT / binding trimming, or builds for other platforms:

```powershell
$releaseTag = "v0.1.0" # Replace with your target release tag
git clone https://github.com/feelnorth/GodotTSX.git
Set-Location .\GodotTSX
npm install
npm run download:runtime-binaries -- "--platforms=windows,web" "--version=$releaseTag"
npm run godottsx -- init --project "$project"
```

The source route's `npm install`, native compilation, full test suite, and custom AOT are not prerequisites for lightweight preview installation.

---

## 3. Generated project layout and plugin activation

`init` or `install-runtime` creates or updates the following items without overwriting existing scenes or gameplay scripts:

```text
project root/
├── addons/godottsx_runtime/   # Installed GDExtension runtime files
├── addons/godottsx_editor/    # GodotTSX Studio and Installer
├── libs/godottsx/             # SDK and Godot API .d.ts files
├── scripts/                   # Your TypeScript source
├── bundle/                    # Compiled JavaScript and manifest
├── .vscode/launch.json        # VS Code debug configuration
├── export_presets.cfg         # Web export exclusions
├── tsconfig.json              # godottsx/godot path mappings
└── project.godot
```

When Godot opens the project, the GDExtension registers the GodotTSX script language. You do not need to create a bootstrap node or an Autoload. Enable **GodotTSX Studio** under **Project -> Project Settings -> Plugins** when you need the build watcher, breakpoint panel, or Build & Export Center.

---

## 4. Installing third-party npm packages (optional)

Manage pure JavaScript / TypeScript dependencies in the project root:

```powershell
Set-Location "$project"
npm init -y
$packageName = Read-Host "npm package name"
if ($packageName) { npm install -- $packageName }
```

Keep the project's existing scripts, configuration, and signing material. Do not delete the whole project directory to reinstall a runtime.

---

## 5. Upgrading an existing project

Existing projects must switch the editor addon (`addons/godottsx_editor/`), standalone toolchain (`libs/godottsx/`), and all runtimes used by the project together to one matching release. Keep three CLI rules in mind:

- **Existing same-profile runtimes are reused by default**: when a target platform and profile are already installed, `install-runtime` reuses them and returns `binaries.skipped: true`; `--version` only selects which cache/download tag to read and does not overwrite an already-installed same-profile runtime.
- **Do not pass `--force` offline**: `--force` bypasses the local cache and attempts a network download.
- **Standalone `upgrade` does not switch installed runtimes**: it only runs lifecycle hook migrations and refreshes managed project settings/declarations without replacing `addons/godottsx_runtime/bin/windows`, `bin/web`, or the managed Web template.

Do not use Section 2.1's `--with-starter` on an existing project, and do not extract the new toolchain over the old directory (so leftover old files are never mistaken for new artifacts). Follow these two stages (if any step fails, stop and restore from the full backup):

1. **Close the Godot editor**, and run [Section 2.0](#20-verify-selected-archives-before-extracting-or-copying) in the same PowerShell session so `$downloadDir`, `$project`, `$sumsPath`, `$releaseTag`, and `$selectedArchives` are verified (uncomment `godottsx-runtime-web-wasm.tar.gz` in Section 2.0 if switching Web).
2. **Back up, move old files out on the same drive, swap archives, reinstall runtimes, and preview migration** (both backup/staging folders live outside `$project` on the same drive and refuse to overwrite existing folders, avoiding cross-drive `Move-Item` failures; **keep** `export_templates/web_nothreads_release.zip` and `.godottsx/managed-web-template.json` in place for managed ownership verification so custom user templates are never overwritten):

```powershell
# Reuses $downloadDir, $project, $sumsPath, $selectedArchives, and $releaseTag verified in Section 2.0
$bindingProfile = "compact"     # Keep the project's original profile: compact or speed
$platforms = "windows,web"      # Windows host example: switch all used platforms ('windows' or 'windows,web')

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

# 1) Create a full project backup on the same drive outside the project (after closing Godot)
Copy-Item -LiteralPath $projectFull -Destination $backupDir -Recurse -ErrorAction Stop

# 2) Move out the old addon, toolchain, and runtime bin folder(s) on the same drive
#    (keep export_templates/web_nothreads_release.zip and .godottsx/managed-web-template.json in place)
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

# 3) Extract the new addon & toolchain and populate the new tag's offline cache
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

# 4) Reinstall target runtimes (no --force offline; no --with-starter on existing projects) and preview migration
Set-Location -LiteralPath $projectFull
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"
node $cli install-runtime --project "$projectFull" --platforms $platforms `
  --profile $bindingProfile --version $releaseTag
if ($LASTEXITCODE -ne 0) { throw "Runtime switch failed; restore from $backupDir" }

node $cli upgrade --project "$projectFull" --profile $bindingProfile --dry-run
if ($LASTEXITCODE -ne 0) { throw "Upgrade dry-run failed; restore from $backupDir" }
```

3. **Review the output above before applying `upgrade` and `doctor`**: confirm `install-runtime` reported `binaries.skipped: false`, `binaries.installedFromCache` includes every switched platform, and the `upgrade --dry-run` preview matches expectations, then run this separate block (and check `addons/godottsx_editor/installer_manifest.json` and `libs/godottsx/prebuilt/toolchain-manifest.json` match the verified tag):

```powershell
node $cli upgrade --project "$projectFull" --profile $bindingProfile
if ($LASTEXITCODE -ne 0) { throw "Upgrade failed; restore from $backupDir" }

node $cli doctor --project "$projectFull" --profile $bindingProfile --version $releaseTag
if ($LASTEXITCODE -ne 0) { throw "Doctor check failed; restore from $backupDir" }
```

In a source checkout, replace the `node $cli` prefix with `npm run godottsx --`.

Previously shipped EXE, PCK, runtime, and hot-update artifacts must be rebuilt with the same version. Before a Windows export, check that the output directory has no legacy `godottsx_aot.dll` or `godottsx_runtime.dll`, and never mix compact and speed runtimes. If a same-name file already exists, move to an empty output directory or back it up and clear the conflict. The CLI rejects legacy conflicts before committing new output.

Next: [Quickstart — Hello World](./02_quickstart.md)
