# FAQ & CLI Command Reference

**English** | [简体中文](../zhcn/09_faq_and_cli.md)

---

## Frequently Asked Questions (FAQ)

### Q0: Which files should I download for a release (e.g. `v0.1.2`)?
Choose one release entry on GitHub Releases and note its release tag (`$releaseTag`, for example `v0.1.2`). Download the assets you need from that same entry into a separate download folder: `godottsx-addon.zip` (or `godottsx-assetlib.zip`), `godottsx-toolchain.tar.gz`, the platform runtime archive(s) you need (such as `godottsx-runtime-windows-x86_64.tar.gz`, `godottsx-runtime-web-wasm.tar.gz`, or `godottsx-runtime-all-platforms.tar.gz`), and `SHA256SUMS.txt`. Never mix files across different releases.

### Q0.1: How is the standalone CLI different from the source-repository CLI?
In a standalone project, run `node .\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs` from the project root. In a source checkout, **replace the entire `node $cli` prefix** with `npm run godottsx --` (do not replace only `$cli`, which would produce an invalid `node npm ...` command). The standalone Windows exporter delivers signed, obfuscated V8 bytecode and does not support `--gdclass-aot`, `--trim-bindings`, or explicit `.aot.ts` modules; those features require the full source repository, native link inputs, and their host tools.

### Q0.2: How does `install-runtime` work offline, and how do I switch versions offline on an existing project?
For a new or first-time setup, follow [Installation & Project Initialization](./01_install.md) to verify the selected archives against `SHA256SUMS.txt` in your download folder, extract `godottsx-addon.zip` and `godottsx-toolchain.tar.gz` into the project root, and copy the verified `godottsx-runtime-windows-x86_64.tar.gz` (plus `godottsx-runtime-web-wasm.tar.gz` if needed) and `SHA256SUMS.txt` into `%USERPROFILE%\.godottsx\cache\$releaseTag\`. Then run from the project root:

```powershell
$project = "D:\Projects\Godot TSX Demo"
$releaseTag = "v0.1.2"
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

node $cli install-runtime --project "$project" --platforms host `
  --profile compact --version $releaseTag --with-starter
node $cli doctor --project "$project" --profile compact --version $releaseTag
```

When switching an **existing project** to a newer release offline, keep these CLI rules in mind:
- **Existing same-profile runtimes are reused by default**: if the requested platform and profile are already installed in the project, `install-runtime` reuses them and returns `binaries.skipped: true`; `--version` only chooses which cache folder or release tag to read and does not overwrite an already-installed same-profile runtime.
- **Do not use `--force` offline**: `--force` bypasses the local global cache and attempts a network download.
- **Standalone `upgrade` does not switch runtimes**: in standalone mode, `upgrade` runs lifecycle migrations and refreshes managed configs/declarations, but does not replace already-installed `addons/godottsx_runtime/bin/windows`, `bin/web`, or the managed Web template.
- **Safe offline upgrade sequence**: close the editor and create a full project backup -> verify the new matching archives per [Section 2.0](./01_install.md#20-verify-selected-archives-before-extracting-or-copying) -> safely move the old `addons/godottsx_editor`, `libs/godottsx`, and the `addons/godottsx_runtime/bin/windows` and/or `bin/web` folders you are switching outside the project into a new backup folder (refusing to overwrite an existing backup so no stale old files mix with the new release) -> extract the new addon and toolchain and populate the new tag cache -> **keep** `export_templates/web_nothreads_release.zip` and `.godottsx/managed-web-template.json` in place for managed ownership verification (never overwriting custom user templates) -> re-run `install-runtime` with the project's actual platforms and original profile (without `--with-starter` or `--force`, confirming `binaries.skipped` is `false`) -> preview with `upgrade --dry-run`, run `upgrade`, then run `doctor`. See [Installation §5](./01_install.md#5-upgrading-an-existing-project) for the full PowerShell procedure.

Note: `doctor` only checks project files, `Node.js >= v20`, runtime binaries, Web template status, and whether an archive exists under the target cache directory (`installedRuntimes.<platform>.cachedArchiveExists`); it does **not** verify that already-installed files match `--version` or came from the same release batch (an already-installed project still reports `ready: true` and `issues: []` even with a non-existent cache tag). If offline installation fails (such as missing cache or leaving the wizard at `latest`), Node.js is missing or `< v20.0.0`, or you need to confirm version/profile alignment, separately verify `SHA256SUMS.txt`, the cache tag folder, `addons/godottsx_editor/installer_manifest.json`, `libs/godottsx/prebuilt/toolchain-manifest.json`, and `node -v`. Never copy only a DLL or rename an archive from another version or profile.

### Q0.3: How do I resolve a same-name custom Web template conflict or `export_presets.cfg` preset conflict?
- If the project already contains an unmanaged or user-modified `export_templates/web_nothreads_release.zip` with content different from the release static template, `install-runtime --platforms web` refuses to overwrite it and leaves the existing template, runtime payload, and `export_presets.cfg` untouched. Rename your custom template and point `custom_template/release` to it if you want to keep it, or back up and remove the conflicting file before reinstalling.
- If `export_presets.cfg` already has a non-Web preset named `"Web"` or multiple presets named `"Web"`, the tool leaves `export_presets.cfg` intact and reports the conflict; rename the conflicting preset first.
- Create `build\web` explicitly before exporting `build\web\index.html`, and verify `run/main_scene` in `project.godot` matches `mainScene` in `godottsx.minigame.json`.

### Q0.4: How do I handle Windows legacy output conflicts, `compact`/`speed` mismatches, or patch verification?
- If the output folder already contains legacy `godottsx_aot.dll` or `godottsx_runtime.dll`, `export-windows` aborts before commit and preserves the existing folder; export to a clean directory or back up and remove the conflicting files first.
- Before switching to `--profile speed` (or `--profile compact`), run `install-runtime --platforms host --profile <profile> --version $releaseTag` for that profile.
- `hotupdate-build --target windows` emits only `patch.windows.pck` and `hotupdate.windows.manifest.json`, and the exported EXE does not auto-load a patch PCK on startup. Keep the v1 EXE and `gd_native_core.dll` unchanged, replace only `<AppName>.pck` with `patch.windows.pck` in a copy of the v1 directory, and relaunch.

### Q0.5: Where does `new-script` write scripts, and when does `--with-starter` generate a starter script?
- Without `--dir`, `new-script` writes to **`scripts/ts/<ClassName>.ts`**; with `--dir scripts`, it writes to **`scripts/<ClassName>.ts`**.
- `install-runtime --with-starter` generates `scripts/HelloGodotTSX.ts` only when the project currently has zero `.ts` files; if any `.ts` file already exists, it skips generating it.

### Q1: Do I need to clone Godot's C++ source code or compile a custom Godot Editor / export template?
**No.** GodotTSX is built strictly on Godot 4.6's public `GDExtension` ABI. Download the official stock Godot 4.6.2 Standard Editor and export templates from `godotengine.org` and use them directly.

---

### Q2: Can production release builds be trivially decompiled back to readable TypeScript / JavaScript source?
**No.** Unlike legacy `.jsc` wrappers that merely encrypt plaintext `.js` files with a static symmetric key:
1. Strongly-typed modules and `@gdclass` classes (with `--gdclass-aot` / `TS2CPP v2`) are compiled directly into native C++20 machine code with shuffled bare `ptrcall` slots and `/ORDER` symbol interleaving;
2. Remaining dynamic scripts undergo AST control-flow flattening and constant pooling before being precompiled into source-free binary bytecode — plaintext source is discarded on the build machine and never exists in the shipped package or runtime memory;
3. Archives are sealed with per-project 256-bit ChaCha20-Poly1305 AEAD keys and offline Ed25519 asymmetric signatures.

---

### Q3: Why does an explicit `.aot.ts` file reject `export class` at the top level?
Freestanding `*.aot.ts` kernels map exported functions directly to stateless native C function pointers so they can be invoked across worker threads by `parallelFor` and `runTaskAsync`. Keep top-level `export function` declarations inside `*.aot.ts` and use `import * as MathUtil from "./kernels/math_util.aot"` at call sites for `MathUtil.calc(...)` ergonomics.

If you want to compile node-attached `@gdclass` classes and helper data classes to C++20 machine code, keep them as normal `.ts` files and build with `--gdclass-aot` — see [`TS2CPP v2` Class & Cross-Module C++20 Guide](./10_ts2cpp_v2_gdclass_guide.md).

---

### Q4: Does writing `this.owner.position.add(new Vector3(...))` inside `_process` cause per-frame GC spikes?
**No, as long as the intermediate vector does not escape the function.** GodotTSX's compile-time escape scalarizer rewrites local `Vector2` / `Vector3` chains into stack `double` arithmetic. Real `Vector` instances are allocated only when stored into arrays, assigned to object fields, or returned out of the function.

---

### Q5: Why does `WorkerPool.run` throw `JSB_WORKER_GODOT_HANDLE_FORBIDDEN`?
Worker tasks execute in separate background VM instances; mutating main-thread Godot scene-tree `Node`s concurrently from worker threads would cause engine data races. Pass coordinates and numeric state via `SharedArrayBuffer` or `Float32Array`, and update Godot nodes on the main thread after `await`.

---

### Q6: Which third-party `npm` packages work inside GodotTSX?
Any pure ECMAScript package (math utilities, state machines, behavior trees, table parsers, binary codecs) works out of the box. Packages requiring Node.js native modules (`fs`, `net`, `child_process`) or browser DOM globals (`window`, `document`) cannot run inside the game runtime — use Godot's cross-platform `FileAccess`, `HTTPRequest`, and `WebSocketPeer` APIs instead.

---

### Q7: How big are the Web / Mini-Game engine Wasm package (`.wasm.br`) vs the project resource `.pck`?
- **Engine Wasm Subpackage (`godot/index.wasm.br`)**: Only **`~4.8 MB`** for full 3D+2D, and **`< 3 MB`** when trimmed with the `2d-ultra` preset.
- **Project Resource Pack (`index.pck`)**: Contains only your scenes, meshes, textures, and audio. Development-only directories (`libs/godottsx/**` `.d.ts` files and desktop `bundle/**` JS, ~29 MB) are automatically excluded from Web exports by `godottsx init` and `upgrade`. Run `npm run godottsx -- audit-minigame` anytime to inspect the Top-10 largest entries inside `.pck`.

---

## CLI Command Reference

Standalone syntax (from the project root): `node .\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs <command> [options]`

Source-repository syntax (from the repository root, replacing the entire `node $cli` prefix): `npm run godottsx -- <command> [options]`

| Subcommand | Common Flags | Description |
| :--- | :--- | :--- |
| **`init`** | `--project <dir>` `[--profile compact\|speed]` `[--with-starter]` `[--no-enable-plugin]` | Initialize a Godot project with `addons/`, `libs/godottsx/`, `tsconfig.json`, clean Web export preset, `godottsx.minigame.json`, and `.gitignore` key guards |
| **`upgrade`** | `--project <dir>` `[--profile compact\|speed]` `[--dry-run]` | Preview/run lifecycle migrations and refresh managed project configs & SDK declarations while preserving gameplay scripts (in standalone mode it does not switch already-installed runtimes; follow [01_install.md §5](./01_install.md#5-upgrading-an-existing-project)) |
| **`new-script`** | `--project <dir> --name <ClassName>` `[--base Node3D]` `[--dir scripts/ts]` | Scaffold a `@gdclass` TypeScript component script (defaults to `scripts/ts`) |
| **`bundle`** | `--project <dir>` `[--profile compact\|speed]` `[--sourcemap]` `[--watch]` `[--release]` `[--minify]` | Bundle project TypeScript; combine with `--sourcemap --watch` during development for incremental builds & HMR |
| **`codegen`** | `--project <dir>` | Scan project scenes and scripts to refresh strongly-typed project environment declarations |
| **`install-runtime`** | `--project <dir>` `[--platforms host\|windows,android,web\|all]` `[--profile compact\|speed]` `[--version <tag>]` `[--cache-dir <dir>]` `[--with-starter]` `[--binaries-only]` `[--force]` | Install or reuse a runtime for one explicit release (reuses already-installed same-profile runtimes with `skipped: true`; `--version` selects cache/download tag; offline reads `%USERPROFILE%\.godottsx\cache\<tag>` without `--force`) |
| **`doctor`** | `--project <dir>` `[--profile compact\|speed]` `[--version <tag>]` `[--cache-dir <dir>]` | Check Node, project files, SDK, runtime binaries, Web template status, and target cache file presence (does not verify release/batch alignment; check manifests and `SHA256SUMS.txt` separately) |
| **`export-windows`** | `--project <dir>` `[--profile compact\|speed]` `[--godot <exe>]` `[--template <exe>]` `[--out <dir>]` `[--name <Exe>]` `[--write-report]` `[--key <secret>]` | Standalone export of signed, obfuscated V8 bytecode as EXE/PCK/DLL. `--gdclass-aot` and `--trim-bindings` are source-repository features |
| **`export-macos`** | `--project <dir>` `[--arch universal\|arm64\|x86_64]` `[--out <dir>]` `[--name <App>]` | Stage macOS Universal (`JavaScriptCore.framework` `.dylib`) desktop release |
| **`export-linux`** | `--project <dir>` `[--arch x86_64\|arm64]` `[--out <dir>]` `[--name <App>]` | Stage Linux x64 / Steam Deck desktop release (`.so`) |
| **`export-android`** | `--project <dir>` `[--out <apk>]` `[--archs arm64]` `[--gdclass-aot]` `[--trim-bindings]` | Export hardened Android release APK |
| **`prepare-ios`** | `--project <dir>` `[--out <dir>]` `[--profile compact\|speed]` | Generate iOS / macOS JavaScriptCore `W^X`-compliant static AOT integration bundle |
| **`prepare-ohos`** | `--project <dir>` `[--bundle-name <id>]` `[--archs arm64-v8a]` `[--out <dir>]` | Generate Huawei HarmonyOS NEXT native project (`0 RUN_DYN_CODE`, `libjsvm.so` jitless + `TS2CPP v2` + Ed25519 `.pak`) |
| **`export-web-h5`** | `--project <dir>` `[--channel standard\|itch\|poki\|discord\|telegram]` `[--compression br-gz\|gz\|br\|none]` `[--max-dpr 2]` `[--scale-mode responsive\|fit-landscape\|fit-portrait]` `[--orientation auto\|landscape\|portrait]` `[--out <dir>]` `[--zip\|--no-zip]` | Package zero-business-coupling Overseas WebGL2 H5 streaming build (Brotli/Gzip decode, strict CSP, mobile touch audio unlock, adaptive DPR & optional ZIP under `<out>/dist/`) |
| **`export-minigame`** | `--project <dir> --platform <wechat\|...\|honor\|all>` `[--out <dir>]` `[--orientation landscape\|portrait]` `[--app-id <id>]` `[--remote-url <url>]` `[--rpk-sign debug\|release]` `[--use-saved-profile]` | Export any or all 13 mini-game and signed `.rpk` quick-game targets |
| **`quickgame-cert`** | `--project <dir>` `[--cn <pkg>]` `[--org <Studio>]` `[--years 25]` `[--overwrite]` | Generate a 25-year RSA-2048 X.509 production signing certificate pair for `.rpk` store submission |
| **`audit-minigame`** | `--project <dir>` `[--platform wechat]` `[--out <dir>]` `[--fail-on-error]` | Verify 4MB/30MB quotas, unpack `GDPC` `.pck` Top-N assets, audit asset bundles if present, and check mobile `ETC2/ASTC` texture compliance |
| **`bundles-init`** | `--project <dir>` `[--out godottsx.bundles.json]` `[--force]` | Scaffold starter cross-platform asset bundle rules (`godottsx.bundles.json`) in the project root |
| **`bundles-build`** | `--project <dir>` `[--config godottsx.bundles.json]` `[--out build/asset-bundles]` `[--platform all\|minigame\|web-h5\|android\|ios\|windows]` `[--version 1.0.0]` `[--compression none\|br\|gz\|br-gz]` `[--sign]` | Scan Godot asset dependency graph, hoist shared bundles with zero duplication, trim platform VRAM textures, and emit deterministic Godot 4 PCK v3 bundles + `asset-bundles.catalog.json` |
| **`bundles-audit`** | `--project <dir>` `[--catalog build/asset-bundles/asset-bundles.catalog.json]` `[--public-key <hex>]` `[--fail-on-error]` | Audit compiled asset bundles for dependency cycles, duplicate assets, `uid_cache.bin` leaks, SHA-256 integrity, and optional Ed25519 signature |
| **`open-devtools`** | `--project <dir> --platform <wechat\|...\|ohos>` `[--ide <exe>]` `[--dry-run]` | Locate and launch the official platform DevTools or DevEco Studio on the exported build folder |
| **`hotupdate-build`** | `--project <dir>` `[--version <ver>]` `[--target minigame\|windows\|all]` `[--profile compact\|speed]` `[--godot <exe>]` `[--template <exe>]` `[--out <dir>]` `[--out-sym <file>]` `[--bundle-catalog <path>]` | Build hot-update outputs: `--target windows` emits `patch.windows.pck` + `hotupdate.windows.manifest.json`; `--target minigame` emits `vendor.jse` / `logic.jse`, `hotupdate.minigame.manifest.json`, and an isolated offline symbol map (`--out-sym`); pass `--bundle-catalog` to embed coordinated bundle catalog metadata |
| **`symbolicate`** | `--sym <sym.json>` `--error <trapString>` | Symbolicate production mini-game hot-update trap codes back to original `.ts` file paths and line numbers |
| **`trim-native`** | `--project <dir>` `[--platform windows\|android]` `[--arch x86_64\|arm64]` `[--shipping]` | Scan project class closure and build a tree-shaken native runtime library |
| **`trim-scan`** | `--project <dir>` `[--trim-config <path>]` `[--fail-on-error]` | Statically verify `godottsx.trim.json` against `.tscn`, `.tres`, and `.ts` engine references |
| **`trim-generate-custom-py`** | `--project <dir>` `[--out custom.py]` | Generate SCons `custom.py` from `godottsx.trim.json` for custom Web Wasm template builds |

---

Previous: [Multi-Platform Packaging, Trimming & Hot-Update](./08_build_and_hotupdate.md) ｜ Next: [`TS2CPP v2` Class & Cross-Module C++20 Guide](./10_ts2cpp_v2_gdclass_guide.md) ｜ Home: [Documentation Index](./README.md)
