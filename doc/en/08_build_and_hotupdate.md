# Multi-Platform Packaging, Trimming & Hot-Update

**English** | [简体中文](../zhcn/08_build_and_hotupdate.md)

This guide covers exporting production builds from the **GodotTSX Build & Export Center** or `godottsx-cli` across **Windows, Android, iOS/macOS, Huawei HarmonyOS NEXT**, **Overseas WebGL2 H5 containers (Standard CDN / Itch.io / Poki / Discord / Telegram)**, and **all 13 Mini-Game & Hardware Quick-Game (`.rpk`) platforms**, along with engine module trimming, package quota & mobile texture auditing, and dual-core crash-rollback hot updates.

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

Aligned with Cocos Creator 3.8's overseas web publishing workflow while staying **100% pure-framework and zero-business-coupled** (no ad, payment, or login SDK lock-in), `export-web-h5` turns any Godot Web export into a strict-CSP, compressed streaming WebGL2 release for five target containers:

| `--channel` | Target Container | Default Compression & Packaging | Container Features |
| :--- | :--- | :--- | :--- |
| **`standard`** | Self-hosted CDN / Cloudflare Pages / Vercel / Nginx | `br-gz` (Brotli `.wasm.br`/`.pck.br` + Gzip fallback), folder output | Emits `_headers`, `vercel.json`, `nginx-brotli.conf`, and `manifest.webmanifest` |
| **`itch`** | Itch.io HTML5 Embed | `gz` + single-file `dist/godottsx-web-h5-itch.zip` | 100% relative `./` paths, zero-config browser `DecompressionStream('gzip')` |
| **`poki`** | Poki / CrazyGames Portal iframe | `gz` + single-file `dist/godottsx-web-h5-poki.zip` | Arrow/Space iframe scroll-key guard + strict CSP zero-inline shell |
| **`discord`** | Discord Activities Container | `gz` + single-file `dist/godottsx-web-h5-discord.zip` | Strict CSP (`script-src 'self' 'wasm-unsafe-eval'`, zero inline `<script>`, zero `eval()` / `new Function()`) |
| **`telegram`** | Telegram Mini Apps WebView | `gz` + single-file `dist/godottsx-web-h5-telegram.zip` | Safe-area inset CSS (`100dvh`) + automatic `Telegram.WebApp.ready()` / `expand()` viewport expansion |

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
- **Dual Streaming Compression + IndexedDB SHA-256 Persistent Cache**: Automatically takes CDN `Content-Encoding: br` zero-overhead streaming when available (`~66%` smaller Wasm + PCK) and transparently falls back to native C++ `DecompressionStream('gzip')` on static portal hosts with `\0asm` / `GDPC` magic-byte verification. Decoded assets are cached in browser `IndexedDB` keyed by `rawSha256`, delivering **`0 KB` repeat-visit cold-starts** with automatic invalidation on version upgrades and quota-safe fallback in private browsing modes.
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

Previous: [Multithreading & Zero-Copy Concurrency](./07_multithreading.md) ｜ Next: [FAQ & CLI Command Reference](./09_faq_and_cli.md)
