# FAQ & CLI Command Reference

**English** | [简体中文](../zhcn/09_faq_and_cli.md)

---

## Frequently Asked Questions (FAQ)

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

Syntax: `npm run godottsx -- <command> [options]` (or `node tools/godottsx-cli/godottsx-cli.cjs <command> [options]`)

| Subcommand | Common Flags | Description |
| :--- | :--- | :--- |
| **`init`** | `--project <dir>` `[--profile compact\|speed]` | Initialize a Godot project with `addons/`, `libs/godottsx/`, `tsconfig.json`, clean Web export preset, `godottsx.minigame.json`, and `.gitignore` key guards |
| **`upgrade`** | `--project <dir>` `[--profile compact\|speed]` `[--dry-run]` | Upgrade runtime binaries, Studio Export Center addon, and `.d.ts` types while preserving gameplay scripts |
| **`new-script`** | `--project <dir> --name <ClassName>` `[--base Node3D]` `[--dir scripts/ts]` | Scaffold a `@gdclass` TypeScript component script |
| **`bundle`** | `--project <dir>` `[--sourcemap]` `[--watch]` `[--release]` `[--minify]` | Bundle project TypeScript; combine with `--sourcemap --watch` during development for millisecond incremental builds & HMR |
| **`codegen`** | `--project <dir>` | Scan project scenes and scripts to refresh strongly-typed project environment declarations |
| **`export-windows`** | `--project <dir>` `[--out <dir>]` `[--name <Exe>]` `[--gdclass-aot]` `[--trim-bindings]` | Export hardened Windows executable (supports `TS2CPP v2` C++20 machine code, `/ORDER` shuffling, AEAD `.jse`, and C++ binding trimming) |
| **`export-macos`** | `--project <dir>` `[--arch universal\|arm64\|x86_64]` `[--out <dir>]` `[--name <App>]` | Stage macOS Universal (`JavaScriptCore.framework` `.dylib`) desktop release |
| **`export-linux`** | `--project <dir>` `[--arch x86_64\|arm64]` `[--out <dir>]` `[--name <App>]` | Stage Linux x64 / Steam Deck desktop release (`.so`) |
| **`export-android`** | `--project <dir>` `[--out <apk>]` `[--archs arm64]` `[--gdclass-aot]` `[--trim-bindings]` | Export hardened Android release APK |
| **`prepare-ios`** | `--project <dir>` `[--out <dir>]` `[--profile compact\|speed]` | Generate iOS / macOS JavaScriptCore `W^X`-compliant static AOT integration bundle |
| **`prepare-ohos`** | `--project <dir>` `[--bundle-name <id>]` `[--archs arm64-v8a]` `[--out <dir>]` | Generate Huawei HarmonyOS NEXT native project (`0 RUN_DYN_CODE`, `libjsvm.so` jitless + `TS2CPP v2` + Ed25519 `.pak`) |
| **`export-web-h5`** | `--project <dir>` `[--channel standard\|itch\|poki\|discord\|telegram]` `[--compression br-gz\|gz\|br\|none]` `[--max-dpr 2]` `[--scale-mode responsive\|fit-landscape\|fit-portrait]` `[--zip]` | Package zero-business-coupling Overseas WebGL2 H5 streaming build (Brotli/Gzip decode, strict CSP, mobile touch audio unlock & adaptive DPR) |
| **`export-minigame`** | `--project <dir> --platform <wechat\|...\|honor\|all>` `[--app-id <id>]` `[--remote-url <url>]` `[--rpk-sign debug\|release]` `[--use-saved-profile]` | Export any or all 13 mini-game and signed `.rpk` quick-game targets |
| **`quickgame-cert`** | `--project <dir>` `[--cn <pkg>]` `[--org <Studio>]` `[--years 25]` `[--overwrite]` | Generate a 25-year RSA-2048 X.509 production signing certificate pair for `.rpk` store submission |
| **`audit-minigame`** | `--project <dir>` `[--platform wechat]` `[--out <dir>]` `[--fail-on-error]` | Verify 4MB/30MB quotas, unpack `GDPC` `.pck` Top-N assets, and check mobile `ETC2/ASTC` texture compliance |
| **`open-devtools`** | `--project <dir> --platform <wechat\|...\|ohos>` `[--ide <exe>]` `[--dry-run]` | Locate and launch the official platform DevTools or DevEco Studio on the exported build folder |
| **`hotupdate-build`** | `--project <dir>` `[--version <ver>]` `[--target minigame\|windows\|all]` | Build dual-core `vendor.jse + logic.jse` encrypted hot-update bundles and isolated offline symbol maps |
| **`symbolicate`** | `--sym <sym.json>` `--error <trapString>` | Symbolicate production hot-update trap codes back to original `.ts` file paths and line numbers |
| **`trim-native`** | `--project <dir>` `[--platform windows\|android]` `[--arch x86_64\|arm64]` `[--shipping]` | Scan project class closure and build a tree-shaken native runtime library |
| **`trim-scan`** | `--project <dir>` `[--trim-config <path>]` `[--fail-on-error]` | Statically verify `godottsx.trim.json` against `.tscn`, `.tres`, and `.ts` engine references |
| **`trim-generate-custom-py`** | `--project <dir>` `[--out custom.py]` | Generate SCons `custom.py` from `godottsx.trim.json` for custom Web Wasm template builds |

---

Previous: [Multi-Platform Packaging, Trimming & Hot-Update](./08_build_and_hotupdate.md) ｜ Next: [`TS2CPP v2` Class & Cross-Module C++20 Guide](./10_ts2cpp_v2_gdclass_guide.md) ｜ Home: [Documentation Index](./README.md)
