<div align="center">

<img src="./doc/assets/logo.svg" alt="GodotTSX Logo" width="128" height="128" />

# GodotTSX

**TypeScript Runtime & Build Toolchain for Godot 4.6+**

[![CI](https://github.com/feelnorth/GodotTSX/actions/workflows/ci.yml/badge.svg)](https://github.com/feelnorth/GodotTSX/actions/workflows/ci.yml)
[![Godot Engine](https://img.shields.io/badge/Godot-4.6%2B-478CBF?logo=godotengine&logoColor=white)](https://godotengine.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![V8 Engine](https://img.shields.io/badge/V8-13.6-4B8BF5?logo=v8&logoColor=white)](https://v8.dev/)
[![GDExtension](https://img.shields.io/badge/ABI-Standard%20GDExtension-2EA44F)](./doc/en/README.md)
[![Docs EN](https://img.shields.io/badge/Docs-English-2563EB)](./doc/en/README.md)
[![Docs ZH](https://img.shields.io/badge/文档-简体中文-brightgreen)](./doc/README.md)
[![GitHub](https://img.shields.io/badge/GitHub-GodotTSX-181717?logo=github)](https://github.com/feelnorth/GodotTSX)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

[Full Documentation](./doc/en/README.md) · [Quick Start](#quick-start) · [3D Sample Project](#3d-sample-project-squash-the-creeps-3d) · [Architecture](#architecture) · [Benchmarks](#performance-measurements) · [Basic Usage](#basic-usage) · [Documentation](#documentation-index)

</div>

---

## Overview

**GodotTSX** is a TypeScript / JavaScript scripting runtime and build toolchain built on Godot's official public `GDExtension` ABI. **No engine source patches, custom Godot editor builds, or custom desktop/mobile export template compilations are required** — attach it as a standard addon to stock Godot 4.6.2+ projects.

It provides generated `.d.ts` declarations for Godot's engine APIs, `@gdclass` node component decorators, Chrome DevTools Protocol (CDP) source-map debugging and stateful Hot Module Replacement (HMR), and a CLI / editor export workflow for desktop, mobile, WebGL2 HTML5, and mini-game targets (with compile-time local vector scalarization, `defineStruct` contiguous memory views, and optional `ts2cpp` / `TS2CPP v2` C++20 static compilation).

## Release Assets & Compatibility

Download matching assets from [GitHub Releases](https://github.com/feelnorth/GodotTSX/releases) (for example `v0.1.2`): `godottsx-addon.zip` (or `godottsx-assetlib.zip` for Godot Asset Library's `Ignore asset root` installer), `godottsx-toolchain.tar.gz`, the platform runtime archive(s) you need (Windows, macOS, Linux, Android, iOS, Web, or `godottsx-runtime-all-platforms.tar.gz`), and `SHA256SUMS.txt`. Place them in a separate download folder, verify the selected archives against `SHA256SUMS.txt` before extracting or copying, and never mix assets across different releases.

Local offline verification tested stock Godot **4.6.2**, **4.7.2**, and **4.8** on Windows x86_64 (native GDExtension V8 runtime, editor Studio dock, and 3D sample gameplay), standalone Windows export and PCK patching (both V8 `compact` and `speed` profiles), static single-WASM Web/H5 (targeting Godot 4.6.2), and WeChat/Douyin project generation. C++20 AOT, binding trimming, and custom native builds require the full source repository and their host tools.

From a standalone project root, the CLI entry is `node ./libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs`. A source checkout can replace the entire `node $cli` prefix with `npm run godottsx --`. See the installation, export, and troubleshooting guides in [`doc/en/README.md`](./doc/en/README.md) and [`doc/README.md`](./doc/README.md).

### Features

- **Stock GDExtension Addon** — Runs on the official Godot 4.6.2–4.8 Standard Editor and export templates. `godottsx_runtime` registers the TypeScript script language automatically without manual bootstrap nodes or Autoloads.
- **Typed Godot APIs & Node Components** — Auto-generated `.d.ts` declarations for Godot classes, enums, methods, and signals. Attach `.ts` scripts to scene nodes using `@gdclass`, `@gdexport`, `@gdsignal`, and `@gdtool` with Inspector property editing.
- **Source-Map Breakpoints & Stateful HMR** — Built-in CDP server (default port `9229`) for VS Code `F5` breakpoints, an in-editor debugger dock, Android USB debugging, and single-file incremental HMR that preserves node instance state.
- **Compile-Time Transformations & Optional C++20 AOT** — Scalarizes non-escaping local `Vector2` / `Vector3` expressions at build time, provides `defineStruct` contiguous memory views, and optionally compiles pure numeric modules (`*.aot.ts`) or statically typed `@gdclass` classes (`--gdclass-aot`) into C++20 / Wasm code.
- **Multithreading** — Provides same-frame `parallelFor` and async `runTaskAsync` over Godot's `WorkerThreadPool`, plus a background multi-VM `WorkerPool` supporting `SharedArrayBuffer` and zero-copy `WorkerPool.transfer`.
- **Multi-Platform Packaging & Hot-Update** — Includes an editor build configuration window and `EditorExportPlugin` targeting **Windows, macOS (Universal arm64+x64 JSC), Linux x64 (Steam Deck), Android, iOS, HarmonyOS NEXT (`libjsvm.so` jitless)**, **WebGL2 HTML5 (Brotli/Gzip streaming decode & IndexedDB local cache)**, and **13 Mini-Game / Quick-Game (`.rpk`) platforms**, with package quota & mobile `ETC2/ASTC` texture checks, C++ binding tree-shaking (`--trim-bindings`), and dual-slot rollback `HotUpdate`.

### Prerequisites

| Requirement | Version | Notes |
| :--- | :--- | :--- |
| **Godot Engine** | `4.6.2 – 4.8` (Official Standard) | Tested on stock Godot 4.6.2 / 4.7.2 / 4.8 Standard Editor & official export templates (no `.NET` build or custom engine compilation needed; static Web/Mini-Game single-WASM template targets 4.6.2) |
| **Node.js** | `v20.0.0+` | Runs TypeScript type-checking, `godottsx-cli` incremental bundling, and export packaging |
| **Code Editor** | VS Code (Optional) | Supports `.d.ts` IntelliSense and `F5` CDP source-map breakpoint debugging |

---

## Quick Start

### 1. Initialize a Godot Project

#### Option A: In-Editor Installer Wizard (No Repo Clone Needed)
1. Install **GodotTSX - TypeScript Runtime & Studio** from the Godot **AssetLib** tab, or download `godottsx-addon.zip` (plus `godottsx-toolchain.tar.gz`, the runtime archive(s) you need, and `SHA256SUMS.txt` when installing offline) from one release entry (e.g. `v0.1.2`) into a separate download folder, verify the selected archives against `SHA256SUMS.txt`, and extract `addons/` into your Godot 4.6.2–4.8 project root.
2. Enable **GodotTSX Studio** under **Project -> Project Settings -> Plugins** — the **GodotTSX Installer** wizard opens automatically (also accessible via **Project -> Tools -> GodotTSX: One-Click Installer & Setup Wizard...**). The Studio UI follows your Godot Editor locale (**English** or **Simplified Chinese**, overridable via Project Setting `godottsx/editor/language`: `"auto"` / `"en"` / `"zh"`).
3. Select the target release tag (e.g. `v0.1.2`, or keep `latest` for the newest release; for offline setup, prepare `%USERPROFILE%\.godottsx\cache\<releaseTag>\` plus `godottsx-toolchain.tar.gz` — see [01. Installation](./doc/en/01_install.md)).
4. Click **One-Click Install & Initialize Project** to install the runtime, `.d.ts` declarations, `tsconfig.json`, `.vscode/launch.json`, and optional starter script, then click **Restart Editor to Activate Plugin**. Export modules (`Web / Mini-Game`, etc.) can be installed on demand.

#### Option B: CLI Setup
Follow [01. Installation & Project Initialization](./doc/en/01_install.md) to verify the selected archives in your download directory, extract `godottsx-addon.zip` and `godottsx-toolchain.tar.gz` into your project root, and copy the verified runtime archive(s) and `SHA256SUMS.txt` into `%USERPROFILE%\.godottsx\cache\$releaseTag\`. Then run from the project root:

```powershell
$project = "D:\Projects\Godot TSX Demo"
$releaseTag = "v0.1.2" # Replace with your target GodotTSX release tag
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

# Replace $project with the Godot project directory containing project.godot
node $cli install-runtime --project "$project" --platforms host --profile compact --version $releaseTag --with-starter

# Optional: run environment check
node $cli doctor --project "$project" --profile compact --version $releaseTag
```

The source-repository route remains available from the repository root with `npm install` and by replacing the entire `node $cli` prefix with `npm run godottsx --`. Do not copy only a single DLL or mix `latest` with another version.

> When upgrading an existing project, switch the addon, standalone toolchain, and native runtimes together to one matching release. `install-runtime` reuses an already-installed same-profile runtime by default (`skipped: true`), `--version` only selects the cache/download tag, do not pass `--force` offline, and standalone `upgrade` only runs script migrations and config refreshes without replacing already-installed runtime binaries. Close the editor, make a full project backup, and follow [01. Installation §5](./doc/en/01_install.md#5-upgrading-an-existing-project) to verify the new archives, move out the old addon/toolchain and target `addons/godottsx_runtime/bin/windows` and/or `bin/web` directories (keeping the managed Web template and its ownership record, without `--with-starter`), then re-run `install-runtime`, `upgrade --dry-run`, `upgrade`, and `doctor`. Re-export shipped packages and rebuild hot-update patches with the upgraded version.

### 2. Create a TypeScript Component

Right-click in the Godot FileSystem dock and select **New -> Script (Language: `GodotTSX`)**, or generate one from the CLI (pass `--dir scripts` to place it under `scripts/`; without `--dir`, `new-script` defaults to `scripts/ts/`):

```powershell
node $cli new-script --project "$project" --name HelloSpinner --base Node3D --dir scripts
```

Edit `scripts/HelloSpinner.ts`:

```ts
import { GodotBehaviour, Node3D, Vector3, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "HelloSpinner", base: "Node3D" })
export class HelloSpinner extends GodotBehaviour<Node3D> {
  @gdexport({ type: "float", min: 0, max: 10, step: 0.1 })
  rotateSpeed = 1.5;

  @gdexport("string")
  greeting = "Hello from GodotTSX TypeScript!";

  _ready(): void {
    this.owner.position = new Vector3(0, 1, 0);
    console.log(this.greeting);
  }

  _process(delta: number): void {
    this.owner.rotateY(this.rotateSpeed * delta);
  }
}
```

### 3. Bundle, Attach & Run

```powershell
node $cli bundle --project "$project" --sourcemap --watch
```

Open Godot Editor, create a 3D scene (`Node3D` root with a child `MeshInstance3D` cube, a sibling `Camera3D` at `(0, 1, 4)`, and a `DirectionalLight3D`), attach `res://scripts/HelloSpinner.ts` to the child **`MeshInstance3D`**, save the scene as `res://scenes/main.tscn` and set it as the Main Scene, adjust `rotateSpeed` in the **Inspector**, and press **`F5`** in Godot (or **`F5`** in VS Code to debug with breakpoints). See [02. Quickstart](./doc/en/02_quickstart.md) for details.

---

## 3D Sample Project: Squash the Creeps (3D)

[`sample-game/squash-the-creeps-3d`](./sample-game/squash-the-creeps-3d/README.md) is a 1:1 TypeScript port of Godot's official **"Your First 3D Game" (`Squash the Creeps`)** demo (`MIT` license, no `.gd` scripts), sharing the same scenes and 3D assets as Godot's official GDScript and C# (.NET) editions, with a built-in Godot UI virtual joystick & jump button (`TouchControls.ts`) for mobile and touch screens.

| Platform | Runtime Backend | Input | Status |
| :--- | :--- | :--- | :--- |
| **Windows (x64)** | Stock Godot 4.6.2 + V8 `13.6` | `WASD` / Arrow + `Space` | Verified (`npm run test:squash-the-creeps-3d` & desktop run) |
| **WebGL2 Browser (H5)** | Browser Host JS + Wasm | `WASD` / Arrow + `Space` + Mouse/Touch | Verified in Chromium WebGL2 |
| **Android (ARM64 APK)** | Stock Godot 4.6.2 + V8 `13.6` | Touch Virtual Joystick + `JUMP` | Verified on Android emulator APK |
| **WeChat MiniGame** | WeChat Wasm Subpackage + Brotli | `WASD`/`Space` + Touch Joystick + `JUMP` | Verified in WeChat DevTools |
| **Douyin MiniGame** | Douyin Wasm Subpackage + Brotli | Touch Virtual Joystick + `JUMP` (PC keyboard via `tt.onKeyDown`) | Verified in Douyin DevTools V4.5.6 |

```bash
# Initialize, bundle, and run headless gameplay verification
npm run godottsx -- init --project sample-game/squash-the-creeps-3d
npm run godottsx -- bundle --project sample-game/squash-the-creeps-3d --sourcemap
npm run test:squash-the-creeps-3d
```

---

## Architecture

GodotTSX is organized into three layers: the TypeScript SDK layer, the `godottsx-cli` compiler/packaging layer, and the native C++20 `GDExtension` runtime layer:

```mermaid
flowchart TD
    subgraph TS["Gameplay & SDK Layer (TypeScript)"]
        A["Node Components (@gdclass / @gdexport / @gdsignal)"]
        B["Contiguous Memory & Concurrency (defineStruct / parallelFor / WorkerPool)"]
        C["Hot-Update & Editor Extensions (HotUpdate / GodotTsEditorPlugin)"]
    end

    subgraph COMPILER["Compiler & Build Toolchain (godottsx-cli)"]
        D["Incremental Bundler & Stateful HMR (esbuild + SourceMap)"]
        E["Static Escape Analysis (Vector2/3 Scalarization + Struct Cursor Inlining)"]
        F["ts2cpp / TS2CPP v2 C++20 Compilation, Bytecode Encryption & Binding Trimming"]
    end

    subgraph RUNTIME["Native GDExtension Runtime (C++20)"]
        G["Multi-Platform Backends (V8 13.6 / JavaScriptCore / HarmonyOS JSVM / QuickJS-ng / Web Wasm)"]
        H["Typed Dispatch (Typed ptrcall + V8 Fast API)"]
        I["Multithreading (Multi-Isolate Pool + Godot WorkerThreadPool)"]
    end

    TS --> COMPILER --> RUNTIME --> GODOT["Official Stock Godot 4.6+ Engine"]
```

- Component lifecycle order: `@gdexport` property injection → `_ready()` → `_process(dt)` / `_physics_process(dt)` / `_input(event)` → `_exit_tree()` → `_notification(NOTIFICATION_PREDELETE)`.
- New V8 projects on Windows and Android default to the `speed` binding profile (pass `--profile compact` when minimizing binary size). Both profiles register per-frame and physics-frame callbacks only for script classes that define those hooks.

---

## Performance Measurements

The summary below comes from [`doc/en/11_performance_comparison.md`](./doc/en/11_performance_comparison.md), measured on a single Windows host (Intel Core i5-10400F, official Godot 4.6.2 `.NET` Windows release export template, 2026-12-29 `v0.1.2`) using 5-group interleaved timing with A/A duplicate-process controls. GodotTSX runs plain JavaScript on V8 (`speed` profile, without `ts2cpp` or `--gdclass-aot`).

All ratios are **`GodotTSX time ÷ other time`** (**below `1.00` means GodotTSX took less time; above `1.00` means GodotTSX took more time**):

| Suite / Representative Scenario | GodotTSX ÷ GDScript | GodotTSX ÷ C# (.NET 8) | Notes |
| :--- | :---: | :---: | :--- |
| **Reference 25-scenario geomean (recommended)** | `0.360` | `0.541` | Faster than GDScript in 18 scenarios, slower in 7 (includes 10 native-array packed items; see note) |
| **15 non-packed scenarios geomean (default / recommended)** | `0.888` / `0.742` | `0.855` / `0.714` | Remaining 15 scenarios excluding the 10 standalone packed items |
| **`frame_mixed` (composite frame logic, recommended)** | `0.440` | `0.616` | Methods, properties, Vector3 math, signals, and containers on 512 nodes |
| **`data_pipeline` (data round-trips, recommended)** | `0.902` | `0.249` | Array, Dictionary, TypedArray property, and buffer/cursor operations |
| **`scene_churn` (batch node create, attach & free)** | `1.234` | `0.974` | Slower than wrapperless GDScript; on par with C# |
| **`method_call` / `property_get_set` (single call)** | `0.555` / `0.264` | `1.857` / `1.949` | Faster than GDScript; ~8–18 ns per-call GDExtension boundary overhead vs in-engine C# |
| **Engine `Array` / `Dictionary` mutations** | `1.172` / `1.191` | `0.176` / `0.224` | Slightly slower than GDScript's native `Variant` containers; faster than GodotSharp `Variant` marshaling |
| **`object_create_free` / `object_explicit_free`** | `1.415` / `2.146` | `1.080` / `0.752` | Empty node create + immediate `free()` reflects external VM wrapper & weak-handle setup/teardown |
| **Per-frame callbacks 6-cell geomean (1000 / 4000 nodes)** | `1.090` | `1.755` | 4000-node empty `_process`: `918.7 µs/frame` (GD `817.7 µs`, C# `707.2 µs`); `signal_2arg`: `0.889–0.941× GD` |

> Note: In the 10 standalone packed scenarios and the packed portions of `frame_mixed` and `data_pipeline`, both C# and GodotTSX recommended writing operate on native language arrays/cursors (`T[]` / `List<T>` vs `TypedArray` / `defineStruct`) rather than cross-boundary engine `Packed*Array` containers. For full per-scenario timings, 5-group min–max ranges, GodotJS comparisons, non-comparable item explanations, and reproduction commands, see **[11. Performance Comparison](./doc/en/11_performance_comparison.md)**.

---

## Basic Usage

### 1. Inspector Exports & Custom Signals

```ts
import { GodotBehaviour, Node3D, gdclass, gdexport, gdsignal } from "godottsx/godot";

@gdclass({ name: "HealthActor", base: "Node3D" })
@gdsignal("healthChanged", ["current:int", "max:int"])
export class HealthActor extends GodotBehaviour<Node3D> {
  @gdexport({ type: "int", min: 1, max: 9999 })
  maxHp = 100;

  private currentHp = 100;

  _ready(): void {
    this.currentHp = this.maxHp;
  }

  takeDamage(amount: number): void {
    this.currentHp = Math.max(0, this.currentHp - amount);
    this.emitSignal("healthChanged", this.currentHp, this.maxHp);
  }
}
```

### 2. Contiguous Memory Structs (`defineStruct`)

For large homogeneous entity arrays (projectiles, unit states, lockstep snapshots), define fixed-layout structs over an `ArrayBuffer` or `SharedArrayBuffer`. Non-escaping local cursors inline into direct `TypedArray` index accesses at compile time:

```ts
import { defineStruct } from "godottsx/godot";

export const BulletStruct = defineStruct({
  x: "f32",
  y: "f32",
  vx: "f32",
  vy: "f32",
  hp: "i32",
});

const bullets = BulletStruct.allocate(10000, { shared: true });

export function stepBullets(dt: number): void {
  const c = bullets.cursor(0);
  for (let i = 0; i < bullets.length; i++) {
    c.bind(i);
    if (c.hp <= 0) continue;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
  }
}
```

### 3. `ts2cpp` Numeric Modules & `import * as` Calls

```ts
// scripts/kernels/combat_math.ts
export function applyHits(hp: Float64Array, attack: number, armor: Float64Array): void {
  for (let i = 0; i < hp.length; i++) {
    const damage = (attack * 100) / (100 + Math.max(0, armor[i]));
    hp[i] -= Math.max(1, damage);
  }
}
```

```ts
// Caller
import * as CombatMath from "./kernels/combat_math";

CombatMath.applyHits(new Float64Array([100, 200]), 50, new Float64Array([20, 80]));
```

### 4. Multithreading & Background VM Pool

```ts
import { WorkerPool, parallelFor, runTaskAsync } from "godottsx/godot";
import * as PhysicsKernels from "./kernels/physics_kernels.aot";
import { buildChunkHeightMap } from "./workers/worker_tasks";

// 1) Same-frame multi-core range execution (in-place Float32Array update)
parallelFor(PhysicsKernels.stepSwarmRange, stateBuffer, entityCount, dt, 0.98);

// 2) Cross-frame async execution on native worker threads
const totalEnergy = await runTaskAsync(PhysicsKernels.reduceKineticEnergy, stateBuffer, entityCount);

// 3) Background multi-Isolate task with SharedArrayBuffer & zero-copy WorkerPool.transfer
const report = await WorkerPool.run(
  { timeoutMs: 5000 },
  buildChunkHeightMap,
  sharedHeightView,
  WorkerPool.transfer(scratchBuffer),
  1.25,
);
```

### 5. Dual-Slot Rollback Patching (`HotUpdate`)

```ts
import { HotUpdate } from "godottsx/godot";

HotUpdate.beginBootAttempt();
const status = await HotUpdate.checkAndUpdate({
  manifestUrl: "https://cdn.example.com/hotupdate/hotupdate.minigame.manifest.json",
  fetchJson: async (url) => (await fetch(url)).json(),
  fetchBytes: async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()),
});
HotUpdate.markBootHealthy();
```

---

## Editor Workbench & CLI Commands

Enabling **`GodotTSX Studio`** under **Project -> Project Settings -> Plugins** provides a bottom editor dock and a standalone build configuration window (`Project -> Tools -> GodotTSX: 打开构建与全平台发布中心...`):

```text
GodotTSX Studio (Editor Bottom Dock & Build Profiles Window)
├── TS Build & Watch
│   ├── Full rebuild / single-file incremental watch (--watch)
│   └── Stateful Hot Module Replacement (HMR) toggle
├── Source & CDP Debugger
│   ├── Line breakpoints & VS Code launch.json generator
│   ├── Launch with debugger / Attach to running process (port 9229)
│   └── Call stack, instance/local variable inspector & step controls
└── Build & Multi-Platform Export (Per-Platform Build Profiles)
    ├── Platform tree: Windows, macOS, Linux, Android, iOS, HarmonyOS NEXT, WebGL2 H5 (5 containers), 13 Mini-Games / .rpk
    ├── Persistent profiles (.godottsx/export-profiles.json) & 25-yr RPK X.509 certificate generator
    ├── Package quota checks, GDPC .pck size attribution & mobile ETC2/ASTC texture checks
    ├── Platform DevTools / DevEco Studio preview launcher
    └── Web Wasm engine module trimming config (godottsx.trim.json & SCons custom.py)
```

### Common CLI Commands

| Command | Description |
| :--- | :--- |
| `npm run godottsx -- init --project <dir>` | Initialize a Godot project with runtime addons, `.d.ts` types, Web export exclusions, `tsconfig.json`, and VS Code `F5` config |
| `npm run godottsx -- upgrade --project <dir>` | Preview/run lifecycle migrations and refresh managed configs & SDK declarations (for standalone offline runtime switches, see [01 §5](./doc/en/01_install.md#5-upgrading-an-existing-project)) |
| `npm run godottsx -- new-script --project <dir> --name <Cls>` | Generate a `@gdclass` TypeScript component script |
| `npm run godottsx -- bundle --project <dir> --sourcemap --watch` | Run incremental compilation with stateful HMR |
| `npm run godottsx -- export-windows --project <dir> --gdclass-aot --trim-bindings` | Export Windows release build (with optional `TS2CPP v2` C++20 compilation, AEAD `.jse`, and C++ binding tree-shaking) |
| `npm run godottsx -- export-macos --project <dir> --arch universal` | Stage macOS Universal (`arm64` + `x86_64`) JavaScriptCore desktop release |
| `npm run godottsx -- export-linux --project <dir> --arch x86_64` | Stage Linux x64 / Steam Deck desktop release (`.so`) |
| `npm run godottsx -- export-android --project <dir> --archs arm64 --gdclass-aot` | Export Android release APK |
| `npm run godottsx -- prepare-ohos --project <dir> --bundle-name <id>` | Generate HarmonyOS NEXT native project (`0 RUN_DYN_CODE`, `libjsvm.so` jitless + `TS2CPP v2` + Ed25519 `.pak`) |
| `npm run godottsx -- export-web-h5 --project <dir> --channel <standard\|itch\|poki\|discord\|telegram>` | Package WebGL2 H5 build (Brotli/Gzip streaming decode, strict CSP, mobile touch audio unlock, adaptive DPR & optional ZIP) |
| `npm run godottsx -- export-minigame --project <dir> --platform <id\|all>` | Package any or all 13 mini-game / signed `.rpk` quick-game targets (supports `--remote-url` & `--rpk-sign release`) |
| `npm run godottsx -- audit-minigame --project <dir> --platform <id>` | Check 4MB/30MB quotas, inspect `.pck` Top-N assets, and detect mobile `ETC2/ASTC` texture format issues |
| `npm run godottsx -- hotupdate-build --project <dir> --version <v>` | Build `vendor.jse + logic.jse` encrypted hot-update patches and offline symbol maps |

---

## Platform & Runtime Backend Matrix

| Target Platform | Script Backend | Optional Static Compilation (`ts2cpp` / `TS2CPP v2`) | Multithreading | Release Format & Options |
| :--- | :--- | :--- | :--- | :--- |
| **Windows (x64)** | V8 (`13.6`) | MSVC C++20 machine code | Multi-Isolate + `WorkerThreadPool` | AEAD `.jse` + Ed25519 signature + binding trim |
| **macOS (Universal)** | Apple `JavaScriptCore.framework` | Static C++20 AOT (`arm64` + `x86_64`) | Multi-`JSContextGroup` + Native Pool | Universal `.dylib` + `EditorExportPlugin` |
| **Linux (x64 / Steam Deck)** | `QuickJS-ng` | Native C++20 shared library | Main / Native Pool | `.so` + `EditorExportPlugin` |
| **Android (arm64 / x64)** | V8 (`13.6`) | Clang NDK C++20 machine code | Multi-Isolate + `WorkerThreadPool` | AEAD `.jse` + Ed25519 signature + binding trim |
| **HarmonyOS NEXT** | System `libjsvm.so` (`jitless`) | Clang OHOS NDK C++20 machine code | Native Worker Threads | `0 RUN_DYN_CODE` + Ed25519 `.pak` |
| **iOS** | Apple JavaScriptCore | Static C++20 AOT (`W^X` compliant) | Multi-`JSContextGroup` + Native Pool | `.xcframework` / Static AOT C++ + encrypted bundle |
| **WebGL2 (HTML5)** | Browser Host JS + Wasm (Standard / Itch / Poki / Discord / Telegram) | WebAssembly SIMD | Wasm Range Dispatch / Main Fallback | Strict CSP (no `eval`), Brotli/Gzip stream, IndexedDB cache |
| **13 Mini-Games & Quick-Games** | WeChat / Douyin / QQ / Alipay / Taobao / Meituan / Bilibili / Kuaishou / Huawei / OPPO / vivo / Xiaomi / Honor | Platform `WebAssembly` SIMD | Wasm Range Dispatch / Main Fallback | `eval`-free `.jse` Hot-Update & RSA signed `.rpk` |

---

## Repository Layout

```text
GodotTSX/
├── doc/                                  # Bilingual Developer Documentation
│   ├── en/                               # English chapters (README + Chapters 01 ~ 11)
│   ├── zhcn/                             # Simplified Chinese chapters (Chapters 01 ~ 11)
│   └── README.md                         # Chinese documentation index & SDK reference
├── js-core/                              # TypeScript Core SDK Source
│   ├── struct-view.ts                    # defineStruct contiguous memory views & inlined cursors
│   ├── worker-runtime.ts                 # parallelFor / runTaskAsync / WorkerPool concurrency APIs
│   └── hot-update.ts                     # HotUpdate A/B dual-slot SHA-256 & rollback client
├── native/
│   └── godottsx_runtime/                 # GDExtension C++20 Native Runtime Source
│       ├── core/                         # Object registry, lifecycle & archive loader
│       ├── backends/                     # V8 13.6, JavaScriptCore, QuickJS-ng & Web Typed ABI v2
│       └── generated/                    # Auto-generated Godot typed ptrcall bindings
├── ohos-host/                            # HarmonyOS NEXT C++20 JSVM-API host & ArkTS project template
├── mini-game-host/                       # 13-platform mini-game / quick-game adapter, PCK cache & splash
├── tools/
│   ├── godottsx-cli/                     # CLI entry (`godottsx`)
│   ├── godottsx-aot/                     # ts2cpp & TS2CPP v2 static C++20 / Wasm compilers
│   ├── godottsx-vector-scalarizer/       # Vector2/3 escape scalarizer & struct cursor inliner
│   ├── godottsx-hotupdate/               # Hot-update compiler & offline crash symbolicator
│   ├── package-web-h5/                   # WebGL2 H5 packager (Standard / Itch / Poki / Discord / Telegram)
│   └── package-domestic-minigame/        # RPK X.509 signer, GDPC .pck auditor & DevTools launcher
└── sample-game/
    ├── dodge-the-creeps-2d/              # Zero-asset 2D survival sample (Area2D / RigidBody2D / HUD)
    ├── squash-the-creeps-3d/             # Official MIT Godot "Squash the Creeps (3D)" TypeScript port
    └── high-performance-patterns/        # Runnable AOT, struct cursor & multithreading sample
```

---

## Usage Notes

1. **`ts2cpp` & `TS2CPP v2` Static Compilation**:
   - Batch tight loops inside exported numeric functions or pass `*.aot.ts` kernels to `parallelFor` / `runTaskAsync`. Tiny per-entity helper calls are usually faster left in V8 unless native binary compilation is specifically needed.
   - For `@gdclass` C++20 compilation (`--gdclass-aot`), add explicit type annotations on fields, `Map<K, V>`, `Set<T>`, and cross-file helper classes; check `.godottsx/aot-audit-report.json` after building to inspect any dynamic syntax fallbacks.
2. **Per-Frame Loops (`_process` / `_physics_process`)**:
   - Non-escaping local `Vector2` / `Vector3` chains are scalarized on the stack automatically; for 10,000+ homogeneous records, use `defineStruct` buffers traversed with a local `.cursor(0)`.
3. **Object Lifetime (`RefCounted` vs `Node`)**:
   - `RefCounted` subclasses (`Resource`, `Material`, `FileAccess`) are managed by reference count and GC; scene-tree `Node`s are owned by their parent and freed via `node.queueFree()` (unparented `new Node3D()` instances must be freed explicitly via `free()` / `queueFree()`).
4. **Thread Boundaries**:
   - Do not pass live Godot `Node` handles into `WorkerPool.run` (rejected with `JSB_WORKER_GODOT_HANDLE_FORBIDDEN`). Exchange numeric buffers via `SharedArrayBuffer` or `WorkerPool.transfer(typedArray)` and apply scene updates on the main thread after `await`.

---

## Documentation Index

Tutorials and reference guides are available in **English** ([`doc/en/README.md`](./doc/en/README.md)) and **Simplified Chinese** ([`doc/README.md`](./doc/README.md)):

| Chapter | Summary |
| :--- | :--- |
| **01. [Installation & Project Initialization](./doc/en/01_install.md)** | Prerequisites, `init` / `upgrade` workflow, generated layout & `npm` packages |
| **02. [Quickstart — Hello World](./doc/en/02_quickstart.md)** | Creating your first `.ts` component, incremental watch, node mounting & Inspector properties |
| **03. [Components, Inspector Exports & Signals](./doc/en/03_component_and_lifecycle.md)** | `@gdclass` lifecycle hooks, `@gdexport` hints, `@gdsignal`, and `@gdtool` editor extensions |
| **04. [Godot API Interop & Ecosystem](./doc/en/04_godot_interop.md)** | Naming conventions, math value types, object ownership & `npm` boundaries |
| **05. [Breakpoint Debugging & Hot Module Replacement](./doc/en/05_debugging_and_hmr.md)** | VS Code `F5` launch/attach, `GodotTSX Studio` debugger, Android USB debugging & HMR |
| **06. [Performance, `defineStruct` & `ts2cpp` AOT](./doc/en/06_performance_and_aot.md)** | Escape analysis, `defineStruct` contiguous views, `ts2cpp` kernel rules |
| **07. [Multithreading & Zero-Copy Concurrency](./doc/en/07_multithreading.md)** | `parallelFor`, `runTaskAsync`, `WorkerPool.run`, `SharedArrayBuffer` & `AbortController` |
| **08. [Multi-Platform Packaging, Trimming & Hot-Update](./doc/en/08_build_and_hotupdate.md)** | Build window, Desktop/Mobile/HarmonyOS NEXT, 13 Mini-Games/`.rpk`, PCK checks & `HotUpdate` |
| **09. [FAQ & CLI Command Reference](./doc/en/09_faq_and_cli.md)** | Troubleshooting, `.wasm.br` vs `.pck` size breakdown & `godottsx-cli` flags reference |
| **10. [`TS2CPP v2` Class & Cross-Module C++20 Guide](./doc/en/10_ts2cpp_v2_gdclass_guide.md)** | `@gdclass` C++20 static compilation rules, `ptrcall` slot table, symbol ordering & audit reports |
| **11. [Performance Comparison](./doc/en/11_performance_comparison.md)** | Same-machine interleaved timings against GDScript, C# and GodotJS, A/A controls, caveats & reproduction |

### Companion Sample Projects

- **[Dodge the Creeps (2D) — Zero-Asset 2D Starter Sample](./sample-game/dodge-the-creeps-2d/README.md)** — Self-contained 2D survival game built with `Polygon2D`, `Area2D`, `RigidBody2D`, `CanvasLayer` HUD, keyboard + pointer/touch controls, and headless verification (`npm run test:dodge-the-creeps-2d`).
- **[Squash the Creeps (3D) — Official MIT TypeScript Port](./sample-game/squash-the-creeps-3d/README.md)** — 3D action demo ported 1:1 from Godot's official `godot-demo-projects` (`MIT` license), demonstrating `@gdclass` / `@gdnode` / `@gdcomp` / `@gdsignal` / `asScript` and touch virtual joystick controls (`TouchControls.ts`).
- **[Performance & Multithreading Sample](./sample-game/high-performance-patterns/README.en.md)** — Runnable showcase covering `.aot.ts` kernels, `import * as` calls, `defineStruct` cursors, `parallelFor`, and `WorkerPool` (verified via `npm run test:developer-guide-patterns`).

---

## Building from Source

To build the C++20 `GDExtension` native runtime from source:

```powershell
npm run verify:godot-cpp-patch
npm run build:native-runtime-windows-release-v8
npm run test:developer-guide-patterns
```

---

## Contributing, Security & License

- See [CONTRIBUTING.md](./CONTRIBUTING.md) for issue and pull request guidelines.
- See [SECURITY.md](./SECURITY.md) to report security vulnerabilities privately.
- Released under the [MIT License](./LICENSE).
