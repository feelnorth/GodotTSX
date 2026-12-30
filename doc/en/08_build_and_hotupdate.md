# Multi-Platform Packaging, Trimming & Hot-Update

**English** | [简体中文](../zhcn/08_build_and_hotupdate.md)

This guide covers the **GodotTSX Build & Export Center** and `godottsx-cli` routes for desktop, mobile, Web, and mini-game artifacts, distinguishing between the standalone toolchain route and the full source-repository route (as of `v0.1.0`).

## 0. Standalone toolchain vs. source-repository delivery boundary

- Standalone Windows export requires the official Godot 4.6.2 editor, the official Windows x86_64 release export template, and a valid Main Scene (`run/main_scene`). By default it produces `MyGame.exe`, `MyGame.pck`, and `gd_native_core.dll` (add `--write-report` to also emit `distribution.json`). Compact and speed must use their own same-build, provenance-recorded four-variant runtime set.
- The standalone toolchain delivers signed, obfuscated V8 bytecode and does not include a local C++20 relink. `--gdclass-aot`, `--trim-bindings`, explicit `*.aot.ts`, and custom native bindings belong to the full source-repository route.
- A Windows patch (`hotupdate-build --target windows`) produces only `patch.windows.pck` and `hotupdate.windows.manifest.json` (no `.sym.json`), and the shipped EXE does not auto-download or auto-load a patch PCK on startup. Verification copies the v1 folder, keeps the v1 EXE and DLL untouched, replaces only `<AppName>.pck` with `patch.windows.pck`, and restarts. This is separate from the mini-game hot-update route (`vendor.jse` / `logic.jse` / `hotupdate.minigame.manifest.json` plus an isolated `.sym.json`).
- Web installs the custom static template and managed `"Web"` preset via `install-runtime --platforms web --version $releaseTag`, explicitly creates `build\web`, waits for Godot `--import --quit`, exports `build/web/index.js`, `index.wasm`, and `index.pck` via the `"Web"` preset, and then runs `export-web-h5` (with optional ZIP at `<out>\dist\godottsx-web-h5-<channel>.zip`) and `export-minigame` (`--platform wechat` / `--platform douyin`). A stock Godot Web template alone is not enough for this integration.
- Local offline acceptance exercised Windows x86_64 V8 (compact/speed) and Web/H5/WeChat/Douyin project generation; validate real WeChat/Douyin DevTools, physical devices, and remote CDNs on their respective hosts before shipping.

---

## 1. Visual Build & Export Center (Recommended)

Modeled on commercial game engine workflows (Unity `Build Profiles` / Cocos Creator `Build Panel`), GodotTSX provides a dedicated Master-Detail Build & Export Center inside the Godot Editor:

- **How to Open**:
  1. Top menu: **`Project -> Tools -> GodotTSX: 打开构建与全平台发布中心...`** (opens a resizable `1060 × 700` standalone window);
  2. Or click **`[↗ 独立大窗]`** in the top-right corner of the **`GodotTSX Studio -> 构建与全平台发布`** bottom dock tab.
- **Core Capabilities**:
  - **Categorized Target Tree & Live Filter**: Targets are organized into Desktop, Native Mobile & HarmonyOS, Overseas WebGL2 / HTML5, Mini-Games (8 platforms), Hardware Quick-Games (`.rpk`, 5 platforms), and Batch & Engine Pipelines with instant keyword filtering.
  - **Per-Platform Persistent Build Profiles**: Each platform independently remembers its `AppID`, `packageName`, screen `orientation`, `versionName` / `versionCode`, remote CDN URL, `.rpk` signing certificate settings, and IDE executable path in `.godottsx/export-profiles.json`.
  - **One-Click Pre-Flight & Preview Toolbar**: Run **Package & Mobile Texture Audits**, launch the platform's **Official DevTools / DevEco Studio**, or open the build output folder directly from the header bar.

---

## 2. Desktop, Mobile Native & HarmonyOS NEXT Exports

### 2.1 Hardened Windows Desktop Export

#### Standalone preview toolchain (initial Windows export)

Install the matching Windows runtime archive from Chapter 01, verify that official Godot 4.6.2 console and the official Windows x86_64 release export template are installed, and confirm the project has a valid Main Scene from Chapter 02 (such as `res://scenes/main.tscn`). The standalone toolchain uses V8 signed bytecode; do not pass `--gdclass-aot` or `--trim-bindings`:

```powershell
$project = "D:\Projects\Godot TSX Demo"
$godot = "D:\Tools\Godot\Godot_v4.6.2-stable_win64_console.exe"
$winTemplate = Join-Path $env:APPDATA "Godot\export_templates\4.6.2.stable\windows_release_x86_64.exe"

Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

node $cli export-windows --project "$project" --profile compact `
  --godot "$godot" --template "$winTemplate" `
  --out "build\windows-compact" --name MyGame
```

For the speed variant, activate the speed runtime first with `node $cli install-runtime --project "$project" --platforms host --profile speed --version $releaseTag`, then switch `--profile compact` to `--profile speed` with a separate output directory (such as `build\windows-speed`). A successful run outputs `MyGame.exe`, `MyGame.pck`, and `gd_native_core.dll` (add `--write-report` if you also want `distribution.json`). If the target directory already contains legacy `godottsx_aot.dll` or `godottsx_runtime.dll`, the CLI rejects the commit before writing and leaves the existing directory intact; choose a fresh directory or back up and remove the conflicting files before retrying.

#### Windows patch build and local copy replacement verification

While keeping the same project release and signing keys (`.godottsx/windows-release.key` or `GODOTTSX_RELEASE_KEY`, and `.godottsx/ed25519-signing.key`), `--profile`, and `--template`, you can build a Windows PCK patch after editing a gameplay script:

1. Modify a gameplay `.ts` script (for example, change `new Vector3(0, 1, 0)` to `new Vector3(0, 2, 0)` and update the greeting inside `scripts/HelloSpinner.ts`);
2. Run `hotupdate-build --target windows` from the project root (**note**: `--target windows` writes only `patch.windows.pck` and `hotupdate.windows.manifest.json` and does not emit mini-game symbol files, so do **not** pass `--out-sym`):

```powershell
node $cli hotupdate-build --project "$project" --version 1.1.0 --target windows `
  --profile compact --godot "$godot" --template "$winTemplate" `
  --out "build\hotupdate\1.1.0"
```

3. Copy the v1 release directory to a separate test folder, keep the original `MyGame.exe` and `gd_native_core.dll` byte-identical, **replace only `MyGame.pck` with `patch.windows.pck`**, and relaunch to verify the updated behavior (pass `--headless` for automated runs):

```powershell
$v1Dir = Join-Path $project "build\windows-compact"
$patchedDir = Join-Path $project "build\windows-compact-patched"
if (Test-Path -LiteralPath $patchedDir) { throw "Choose a new test directory: $patchedDir" }
Copy-Item -LiteralPath $v1Dir -Destination $patchedDir -Recurse -ErrorAction Stop
Copy-Item -LiteralPath (Join-Path $project "build\hotupdate\1.1.0\patch.windows.pck") `
  -Destination (Join-Path $patchedDir "MyGame.pck") -Force -ErrorAction Stop

& (Join-Path $patchedDir "MyGame.exe")
```

- **Windows manifest vs. mini-game offline symbols**:
  - `--target windows` outputs only `patch.windows.pck` and `hotupdate.windows.manifest.json` (`version`, `target`, `pckUrl`, `pckSha256`, `pckBytes`). The exported `MyGame.exe` does **not** automatically download or load `patch.windows.pck` on startup — replacing `<AppName>.pck` manually (or via an external launcher before starting the EXE) is required.
  - `--target minigame` (or the mini-game part of `--target all`) is what emits `godottsx.minigame.jse`, `godottsx.vendor.jse`, `godottsx.logic.jse`, `godottsx_hotupdate_vm.wasm.br`, `hotupdate.minigame.manifest.json`, and the isolated offline symbol map (default `.godottsx/symbols/hotupdate-<version>.jse.sym.json`, overridable via `--out-sym` outside `--out`). Never place private keys or offline symbol files inside a delivery directory.

#### Full source-repository route

Use the full source repository with MSVC/SCons, native link inputs, and matching runtime builds when you need C++20 AOT, binding trimming, or explicit `.aot.ts` modules:

```bash
npm run godottsx -- export-windows \
  --project E:/my_godot_game \
  --gdclass-aot \
  --trim-bindings \
  --out build/windows \
  --name MyGame
```
- `--gdclass-aot`: Enables [`TS2CPP v2`](./10_ts2cpp_v2_gdclass_guide.md) to compile strongly-typed `@gdclass` components and helper modules directly into C++20 machine code with `/ORDER` symbol shuffling; remaining dynamic scripts are AST-obfuscated, compiled to source-free V8 bytecode, encrypted with ChaCha20-Poly1305 AEAD (`.jse`), and signed with an offline Ed25519 key.
- `--trim-bindings`: Statically scans the project's referenced Godot class inheritance closure and physically compiles out unused C++ bindings (typically reducing the native runtime library by `> 60%`).

### 2.2 Hardened Android APK Export
```bash
npm run godottsx -- export-android \
  --project E:/my_godot_game \
  --archs arm64 \
  --gdclass-aot \
  --trim-bindings \
  --package-name com.example.mygame \
  --out build/android/MyGame.apk
```

### 2.3 Huawei HarmonyOS NEXT Native (`.hap`) Export
To satisfy AppGallery's strict **`0 RUN_DYN_CODE` (zero dynamic executable JIT pages)** security policy, GodotTSX pairs HarmonyOS NEXT's official C-ABI **`libjsvm.so` (`jitless` mode)** with **`TS2CPP v2` C++20 machine-code compilation**, shuffled bare `ptrcall` slots, and Ed25519-signed `.pak` archives:

```bash
npm run godottsx -- prepare-ohos \
  --project E:/my_godot_game \
  --bundle-name com.studio.mygame \
  --archs arm64-v8a
```
Outputs a complete Stage-model `hvigor` project under `build/harmonyos-next/` ready to open, build, and sign in **DevEco Studio**.

### 2.4 iOS `W^X`-Compliant Static AOT Preparation
```bash
npm run godottsx -- prepare-ios --project E:/my_godot_game --out build/ios-jsc-aot
```
Generates `godottsx_ios_static_aot.cpp` alongside a minified bundle for Apple's built-in `JavaScriptCore` (`W^X` compliant, zero dynamic JIT).

### 2.5 macOS Universal (`.dylib` / `JavaScriptCore`) & Linux x64 (`.so`) Desktop Exports
Prebuilt macOS Universal (`arm64` + `x86_64`, linked against Apple's built-in `JavaScriptCore.framework`) and Linux x64 (`QuickJS-ng` portable `.so`, Ubuntu / Arch / Steam Deck ready) binaries are built automatically by `.github/workflows/release-binaries.yml` and published to GitHub Releases. Running `npm run download:runtime-binaries` automatically detects your host OS (`windows`, `macos`, or `linux`) and fetches the matching desktop binary alongside Android and Web (`--platforms=all` fetches all 5 platforms):

```bash
# macOS Universal (Apple Silicon + Intel)
npm run godottsx -- export-macos --project E:/my_godot_game --arch universal --out build/macos

# Linux x86_64 / Steam Deck
npm run godottsx -- export-linux --project E:/my_godot_game --arch x86_64 --out build/linux
```

### 2.6 Universal Cross-Platform `EditorExportPlugin` Hygiene
When exporting directly through Godot's built-in **Project -> Export** dialog on **Windows, macOS, Linux, Android, iOS, or Web**, `GodotTSXUniversalExporter` automatically:
- Syncs fresh TypeScript bundles (`bundle --release` / `--sourcemap`) prior to native desktop/mobile exports;
- Strips dev-only bloat and secrets (`res://libs/`, `addons/godottsx_editor/`, `.godottsx/`, `tests/`, `node_modules/`, `*.d.ts`, `*.map`, `*.key`, `*.pem`, `*.keystore`), unrelated OS binaries from `addons/godottsx_runtime/bin/`, and duplicate JS bundles on Web exports so they never leak into shipped `.pck` / `.apk` / `.app` packages.

---

## 3. 13 Mini-Game & Hardware Quick-Game (`.rpk`) Targets

| Family | Supported `--platform` IDs | Output & Runtime Features |
| :--- | :--- | :--- |
| **Mini-Games (8 Platforms)** | `wechat`, `douyin`, `qq`, `alipay`, `taobao`, `meituan` (lowercase path enforcement), `bilibili` (HighPerformance+), `kuaishou` | Platform project folder + Brotli `.wasm.br` subpackage + zero-2D-context-poisoning native boot progress splash |
| **Hardware Quick-Games (5 Platforms)** | `huawei`, `oppo`, `vivo`, `xiaomi`, `honor` | QuickGame project + signed `dist/<package>.debug.rpk` or store-ready `dist/<package>.release.rpk` |
| **Batch Matrix** | `all` (all 13 targets), `domestic-extended` (11 extended targets) | Single-command batch packaging; `--use-saved-profile` applies each platform's saved `AppID` and certificate |

### 3.1 Local Subpackage Mode vs Remote CDN Mode (with Persistent LRU Disk Cache)
```bash
# Mode A: Local subpackage mode (main PCK packed into godot-pack subpackage — zero CDN setup required)
npm run godottsx -- export-minigame --project E:/my_godot_game --platform qq --app-id 1108100302

# Mode B: Remote CDN mode (strips PCK from upload package; caches to device storage by SHA-256 with automatic LRU eviction)
npm run godottsx -- export-minigame \
  --project E:/my_godot_game \
  --platform wechat \
  --remote-url https://cdn.example.com/mygame/v1
```

### 3.2 QuickGame (`.rpk`) 25-Year RSA-2048 X.509 Release Certificate Signing
Hardware quick-game app stores require a production RSA X.509 certificate with `>= 25 years` validity rather than a debug self-signed certificate:

```bash
# 1. Generate a 25-year RSA-2048 release certificate pair (.godottsx/quickgame-sign/release/, protected against accidental overwrite)
npm run godottsx -- quickgame-cert --project E:/my_godot_game --cn com.studio.mygame --org "MyGame Studio"

# 2. Export a store-ready .release.rpk signed with the release certificate
npm run godottsx -- export-minigame \
  --project E:/my_godot_game \
  --platform huawei \
  --package-name com.studio.mygame.huawei \
  --rpk-sign release
```

### 3.3 Package Quota Gate, `GDPC` `.pck` Asset Attribution & Mobile Texture Auditor
Run `audit-minigame` before store submission to catch package rejections and mobile GPU black-texture bugs early:

```bash
npm run godottsx -- audit-minigame --project E:/my_godot_game --platform wechat --fail-on-error
```
1. **Main-package (`4 MB`) & total subpackage (`20~30 MB`) quota verification**, plus `.rpk` `debug` vs `release` certificate readiness;
2. **Zero-dependency Godot 4 `GDPC` v2/v3 `.pck` binary unpacker**: ranks the Top-10 heaviest packaged files by category and warns if editor-only `.d.ts` files leaked into `.pck`;
3. **Mobile / WebGL2 `ETC2/ASTC` texture black-block detection**: flags an error if `VRAM Compressed` textures lack mobile `ETC2/ASTC` variants (`import_etc2_astc=false` or desktop-only `S3TC/BPTC`), and warns on uncompressed `> 2048×2048` textures with exact RGBA8 VRAM estimates.

### 3.4 Web Wasm Engine Subsystem Trimming (`godottsx.trim.json`)
```bash
npm run godottsx -- trim-scan --project E:/my_godot_game --fail-on-error
npm run godottsx -- trim-generate-custom-py --project E:/my_godot_game --out custom.py
```

---

## 4. Overseas WebGL2 / HTML5 Streaming Release (`export-web-h5`)

### 4.0 Preview package Web, H5, and WeChat/Douyin route

Verify `godottsx-runtime-web-wasm.tar.gz` and copy it into `%USERPROFILE%\.godottsx\cache\$releaseTag\` as shown in Chapter 01, and ensure the project has a Main Scene (`res://scenes/main.tscn`, matching `mainScene` in `godottsx.minigame.json`). Then run the following steps sequentially from the project root to install the Web static runtime and template, bundle TypeScript, create `build\web`, wait for Godot import, export the installed `"Web"` preset, package H5, and generate standalone WeChat and Douyin mini-game projects:

```powershell
$project = "D:\Projects\Godot TSX Demo"
$godot = "D:\Tools\Godot\Godot_v4.6.2-stable_win64_console.exe"
$releaseTag = "<tag>" # Replace with the same preview release tag used in Chapter 01
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

# 1. Install the static Web runtime and template from offline cache (writes/upgrades the managed "Web" preset)
node $cli install-runtime --project "$project" --platforms web --version $releaseTag
node $cli bundle --project "$project" --sourcemap

# 2. Explicitly create build\web, wait for Godot import to finish, and export via the installed "Web" preset
New-Item -ItemType Directory -Force -Path (Join-Path $project "build\web") | Out-Null
& "$godot" --headless --path "$project" --import --quit
& "$godot" --headless --path "$project" --export-release "Web" (Join-Path $project "build\web\index.html")

# 3. Package the standard H5 folder and single-file ZIP (written under <out>\dist\, i.e. build\web-h5\dist\godottsx-web-h5-standard.zip)
node $cli export-web-h5 --project "$project" --channel standard `
  --compression br-gz --scale-mode responsive --max-dpr 2 `
  --out "build\web-h5" --zip

# 4. Generate standalone WeChat and Douyin mini-game projects from the same build\web export
node $cli export-minigame --project "$project" --platform wechat --out "build\wechatgame"
node $cli export-minigame --project "$project" --platform douyin --out "build\douyingame"
```

- **Expected outputs**:
  - The static Web template is built with `module_gdscript_enabled=no` and does not include a GDScript loader for `.gd` / `.gdc` scripts; keep scene and gameplay scripts in TypeScript (`.ts`) when exporting for Web, H5, or mini-games to avoid runtime load failures from mixed `.gd` scripts.
  - Godot's static Web export creates `index.html`, `index.js`, `index.wasm`, and `index.pck` inside `build\web\` (`export-web-h5` and `export-minigame` consume these files; they do not replace Godot's Web export).
  - `export-web-h5 --out "build\web-h5" --zip` populates `build\web-h5\` (`index.html`, `godottsx-h5-manifest.json`, `_headers`, `vercel.json`, `nginx-brotli.conf`, `godot\index.wasm.br` / `.pck.br`) and writes the uploadable ZIP to **`build\web-h5\dist\godottsx-web-h5-standard.zip`** (`<out>\dist\godottsx-web-h5-<channel>.zip`, not `<project>\dist\`).
  - `export-minigame --platform wechat` and `--platform douyin` write `game.js`, `game.json`, `project.config.json`, `godottsx.package.json`, `godot\index.wasm.br`, and `godot-pack\index.pck.deflate.bin.txt` into `build\wechatgame\` and `build\douyingame\`. This preview checked offline project generation and package integrity; it does not claim acceptance in real platform DevTools or on physical devices.
- **Same-name custom template & preset conflicts**:
  - If the project already contains an unmanaged or user-modified `export_templates/web_nothreads_release.zip` whose content differs from the release static template, `install-runtime --platforms web` refuses to overwrite it and leaves the existing template, runtime payload, and `export_presets.cfg` untouched. Either rename your custom template and update `custom_template/release` to point to it, or back up and remove `export_templates/web_nothreads_release.zip` before reinstalling.
  - If `export_presets.cfg` already has a non-Web preset named `"Web"` or multiple presets named `"Web"`, the tool preserves `export_presets.cfg` untouched and reports the conflict; rename the conflicting preset before retrying.

Aligned with Cocos Creator 3.8's overseas web publishing workflow while staying **100% pure-framework and zero-business-coupled** (no ad, payment, or login SDK lock-in), `export-web-h5` turns any Godot Web export into a strict-CSP, compressed streaming WebGL2 release for five target containers:

| `--channel` | Target Container | Default Output Dir, Compression & ZIP Path | Container Features |
| :--- | :--- | :--- | :--- |
| **`standard`** | Self-hosted CDN / Cloudflare Pages / Vercel / Nginx | `build/web-h5`, `br-gz` (with `--zip`: `<out>/dist/godottsx-web-h5-standard.zip`) | Emits `_headers`, `vercel.json`, `nginx-brotli.conf`, and `manifest.webmanifest` |
| **`itch`** | Itch.io HTML5 Embed | `build/web-h5-itch`, `gz` + `<out>/dist/godottsx-web-h5-itch.zip` | 100% relative `./` paths, zero-config browser `DecompressionStream('gzip')` |
| **`poki`** | Poki / CrazyGames Portal iframe | `build/web-h5-poki`, `gz` + `<out>/dist/godottsx-web-h5-poki.zip` | Arrow/Space iframe scroll-key guard + strict CSP zero-inline shell |
| **`discord`** | Discord Activities Container | `build/web-h5-discord`, `gz` + `<out>/dist/godottsx-web-h5-discord.zip` | Strict CSP (`script-src 'self' 'wasm-unsafe-eval'`, zero inline `<script>`, zero `eval()` / `new Function()`) |
| **`telegram`** | Telegram Mini Apps WebView | `build/web-h5-telegram`, `gz` + `<out>/dist/godottsx-web-h5-telegram.zip` | Safe-area inset CSS (`100dvh`) + automatic `Telegram.WebApp.ready()` / `expand()` viewport expansion |

```bash
# 1. Self-hosted CDN build with dual Brotli (.wasm.br / .pck.br) + Gzip streaming fallback
npm run godottsx -- export-web-h5 \
  --project E:/my_godot_game \
  --channel standard \
  --compression br-gz \
  --max-dpr 2 \
  --scale-mode responsive

# 2. Portal / messaging container single-file upload ZIP (Itch.io / Poki / Discord / Telegram)
npm run godottsx -- export-web-h5 \
  --project E:/my_godot_game \
  --channel telegram \
  --orientation landscape \
  --max-dpr 1.5 \
  --zip
```

### Key Runtime Capabilities Built Into `boot-h5.js`
- **Dual Streaming Compression + IndexedDB SHA-256 Persistent Cache**: Uses CDN `Content-Encoding: br` streaming when available (`~66%` smaller Wasm + PCK) and falls back to native `DecompressionStream('gzip')` on static hosts with `\0asm` / `GDPC` header checks. Decoded assets are stored in browser `IndexedDB` keyed by `rawSha256` so repeat visits load from local cache without re-downloading, with automatic invalidation on version changes and fallback in private browsing modes.
- **Mobile First-Touch WebAudio Unlock & Lifecycle**: Wraps `AudioContext` / `webkitAudioContext` to unlock audio on the first `pointerdown` / `touchstart` / `keydown` gesture, and suspends/resumes audio automatically on `visibilitychange` and `pagehide`/`pageshow`.
- **Adaptive DPR Canvas & Zero-Business Host Bus**: Caps pixel ratio via `--max-dpr` (preventing 3× Retina mobile GPU throttling), supports `responsive` / `fit-landscape` / `fit-portrait` scaling, and exposes a pure-technical `window.GodotTSXWebHost` API (`on`, `off`, `getState`, `unlockAudio`, `suspendAudio`, `resumeAudio`, `resize`, `setMaxDpr`) so game code can attach optional portal hooks externally without touching framework templates.

---

## 5. Dual-Core Crash-Rollback Patching — `HotUpdate`

For `eval`-restricted mini-games, JIT-disabled iOS, and desktop live ops, GodotTSX provides **A/B dual-slot atomic persistence**, **pure-TS `SHA-256` verification**, **automatic crash rollback**, and **`vendor.jse` + `logic.jse` split caching**.

### 5.1 Building Hot-Update Patches
```bash
npm run godottsx -- hotupdate-build \
  --project E:/my_godot_game \
  --version 1.1.0 \
  --target all
```
- Emits `hotupdate.*.manifest.json`, cached framework/dependency bundle `godottsx.vendor.jse`, and lightweight gameplay patch `godottsx.logic.jse` under `build/hotupdate/1.1.0/`.
- Archives offline crash symbol maps outside the CDN folder under `.godottsx/symbols/hotupdate-1.1.0.jse.sym.json`.

### 5.2 Client Boot Integration
```ts
import { HotUpdate } from "godottsx/godot";

export async function checkGameHotUpdate(): Promise<void> {
  // 1. Record boot attempt: automatically rolls back to the previous healthy slot after consecutive startup crashes
  HotUpdate.beginBootAttempt();

  // 2. Fetch manifest, reuse cached vendor.jse, verify SHA-256 on logic.jse, and activate atomically
  const result = await HotUpdate.checkAndUpdate({
    manifestUrl: "https://cdn.example.com/hotupdate/hotupdate.minigame.manifest.json",
    fetchJson: async (url) => (await fetch(url)).json(),
    fetchBytes: async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()),
    onProgress(info) {
      console.log(`[${info.phase}] ${info.percent}%`);
    },
  });

  if (result.updated) {
    console.log(`Activated patch ${result.version}`);
  }
}

// 3. Call once the main scene renders stably to clear crash counters and lock the slot as healthy
export function onMainSceneEnteredSafely(): void {
  HotUpdate.markBootHealthy();
}
```

---

## 6. Cross-Platform On-Demand Asset Bundles & Safe Unmount (`AssetBundle`)

When medium-to-large games ship hundreds of megabytes of textures, meshes, scenes, and levels, single-PCK initial downloads and Web/Mini-Game memory ceilings become bottlenecks. GodotTSX ships a **zero-config single-PCK compatible** cross-platform Asset Bundle system that keeps official Godot Editor and official native export templates untouched:

- **Deterministic Build-Time Bundle Compiler**: Reads `godottsx.bundles.json`, resolves full `.tscn` / `.tres` / `.import` / `.uid` / `uid://` dependency graphs, hoists shared assets with **zero duplication (`autoExtractShared`)** and automatic cycle breaking, trims platform VRAM texture variants (`.astc/.etc2` vs `.s3tc/.bptc`), strips global `uid_cache.bin` from sub-PCKs so sub-packs never clobber the host UID table, and emits deterministic Godot 4 `GDPC` v3 `.pck` files plus an Ed25519-signable `asset-bundles.catalog.json`.
- **Mini-Game 2A Zero-MEMFS Host-Disk Streaming**: The static Web WASM template embeds `PackSourceHostDisk` with a 64 KiB read-ahead window backed by `minigame-bundle-disk-bridge.js` (`openSync`/`readSync` + LRU `fd` pool), reading bytes directly from `USER_DATA_PATH` on disk with **0 bytes copied into Emscripten MEMFS** — eliminating 120 MB+ OOM crashes on Mini-Games.
- **Browser H5 2B Layered Safe Unmount**: Extends `PackedData` in the static Web WASM template with layered mount/unmount, active open-file `ERR_BUSY` protection, and shadow restoration. `GodotTSXWebHost.bundles` pairs with `IndexedDB` caching and reclaims 100% of MEMFS memory on unmount via `_godottsx_pack_unmount` + `FS.unlink`.
- **Native & Editor Zero-Intrusion**: Desktop/mobile native builds download bundles to `user://godottsx_bundles/` and call official `ProjectSettings.load_resource_pack` (OS disk seek, 0 payload RAM). Editor mode automatically skips bundle mounting and loads `res://` directly.

### 6.1 Initialize, Compile & Audit
```bash
# 1. Scaffold starter godottsx.bundles.json rules
npm run godottsx -- bundles-init --project E:/my_godot_game

# 2. Compile deterministic Godot 4 PCK v3 bundles with optional Ed25519 catalog signature
npm run godottsx -- bundles-build \
  --project E:/my_godot_game \
  --platform minigame \
  --version 1.0.0 \
  --sign

# 3. Audit dependency graph, duplicate assets, uid_cache isolation, SHA-256 & signature
npm run godottsx -- bundles-audit \
  --project E:/my_godot_game \
  --fail-on-error

# 4. Optional: coordinate bundle catalog digest inside hotupdate manifest
npm run godottsx -- hotupdate-build \
  --project E:/my_godot_game \
  --version 1.1.0 \
  --target minigame \
  --bundle-catalog build/asset-bundles/asset-bundles.catalog.json
```
You can also manage bundle initialization, builds, and audits visually in the Godot Editor under **Publish Center -> Batch & Pipeline Tools -> Asset Bundles (.pck)**.

### 6.2 TypeScript Runtime Usage (`AssetBundle`)
```ts
import { AssetBundle } from "godottsx/godot";

export async function enterChapter1(): Promise<void> {
  // 1. Initialize catalog (auto-skips mounting in Editor mode for zero-friction iteration)
  await AssetBundle.init({
    catalogUrl: "https://cdn.example.com/bundles/asset-bundles.catalog.json",
    baseUrl: "https://cdn.example.com/bundles",
    unusedGraceMs: 15_000,
  });

  // 2. Automatically downloads, verifies, and mounts target bundle + shared dependencies in topological order
  const sceneHandle = await AssetBundle.load("res://levels/chapter_01/main.tscn");
  console.log("Loaded:", sceneHandle.path, "from bundle:", sceneHandle.bundleName);

  // 3. Release handle and safely unmount unused bundles (defers cleanly if any file stream is still open)
  sceneHandle.release();
  await AssetBundle.gcUnused({ force: true });
}
```

---

Previous: [Multithreading & Zero-Copy Concurrency](./07_multithreading.md) ｜ Next: [FAQ & CLI Command Reference](./09_faq_and_cli.md)
