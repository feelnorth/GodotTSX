<div align="center">

<img src="./doc/assets/logo.svg" alt="GodotTSX Logo" width="128" height="128" />

# GodotTSX

**Commercial-Grade High-Performance TypeScript Runtime & Engineering Toolchain for Godot 4.6+**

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

[Full Documentation](./doc/en/README.md) · [Quick Launch](#-quick-launch) · [Official 3D Sample](#-official-3d-sample-squash-the-creeps-3d) · [Architecture](#️-core-architecture) · [Usage Tour](#-core-usage-tour) · [Best Practices](#-best-practices)

</div>

---

## Overview

**GodotTSX** is a high-performance TypeScript / JavaScript game development framework built on Godot's official public `GDExtension` ABI. **Zero engine source patches, zero custom Godot editor builds, and zero custom export template compilations are required** — attach GodotTSX to any stock Godot 4.6.2+ project with a single CLI command.

Designed for both indie teams and large-scale commercial productions, GodotTSX combines **TypeScript developer velocity** (full `.d.ts` IntelliSense across 1,000+ Godot classes, VS Code `F5` source-map breakpoints, stateful module-level Hot Module Replacement, and standard `npm` ecosystem compatibility) with **native-tier runtime performance** (typed `ptrcall` & V8 Fast API dispatch, compile-time local vector escape scalarization, zero-GC `defineStruct` contiguous memory cursors, `ts2cpp` / `TS2CPP v2` C++20 machine-code AOT compilation, and zero-copy multi-core concurrency), backed by source-free AEAD bytecode encryption, C++ binding tree-shaking, a commercial Master-Detail Build & Export Center, and dual-slot crash-rollback hot updates.

## Release Assets & Compatibility

Download matching assets from [GitHub Releases](https://github.com/feelnorth/GodotTSX/releases) (for example `v0.1.1`): `godottsx-addon.zip` (or `godottsx-assetlib.zip` for Godot Asset Library's `Ignore asset root` installer), `godottsx-toolchain.tar.gz`, the platform runtime archive(s) you need (Windows, macOS, Linux, Android, iOS, Web, or `godottsx-runtime-all-platforms.tar.gz`), and `SHA256SUMS.txt`. Place them in a separate download folder, verify the selected archives against `SHA256SUMS.txt` before extracting or copying, and never mix assets across different releases.

Local offline verification exercised stock Godot **4.6.2**, **4.7.2**, and **4.8** on Windows x86_64 (native GDExtension V8 runtime, editor Studio dock, and full 3D sample gameplay), standalone Windows export and PCK patching (both V8 compact and speed profiles), static single-WASM Web/H5 (targeting Godot 4.6.2), and WeChat/Douyin project generation. C++20 AOT, binding trimming, and custom native builds require the full source repository and their host tools.

From the standalone project root, the CLI entry is `node ./libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs`. A source checkout can replace the entire `node $cli` prefix with `npm run godottsx --`. See the full bilingual installation, export, and troubleshooting guides in [`doc/README.md`](./doc/README.md) and [`doc/en/README.md`](./doc/en/README.md).

### Key Highlights

- **Zero Engine Modification & Zero Boilerplate** — Runs directly on the official stock Godot 4.6.2 Standard Editor and export templates. `godottsx_runtime` registers the TypeScript script language automatically with no bootstrap singleton nodes or manual Autoloads.
- **Full Strong Typing & Native Node Components** — Auto-generated `.d.ts` declarations covering 1,000+ Godot classes, enums, methods, and signals. Attach `.ts` scripts directly to scene nodes using `@gdclass`, `@gdexport`, `@gdsignal`, and `@gdtool` with live Inspector editing.
- **Source-Level Breakpoints & Stateful HMR** — Built-in Chrome DevTools Protocol (CDP) server on port `9229` for one-key VS Code `F5` debugging, an in-editor visual debugger dock, Android USB remote debugging, and millisecond single-file incremental HMR that preserves live node state.
- **Multi-Tier Native Acceleration (`ts2cpp` & `TS2CPP v2`)** — Eliminates local `Vector2` / `Vector3` heap allocations at compile time, provides zero-GC `defineStruct` contiguous memory views, compiles pure numeric kernels (`*.aot.ts`) to native C++20 / Wasm SIMD, and optionally compiles strongly-typed `@gdclass` components and helper classes directly into C++20 machine code with shuffled bare `ptrcall` slots and `/ORDER` linker symbol interleaving.
- **Zero-Copy Multi-Core Concurrency** — Includes same-frame multi-core `parallelFor` and async `runTaskAsync` powered by Godot's `WorkerThreadPool`, plus a multi-Isolate / multi-ContextGroup `WorkerPool` supporting `SharedArrayBuffer` and zero-copy `WorkerPool.transfer`.
- **20+ Platform Release Pipeline & Dual-Core Hot-Update** — Unified Build & Export Center and cross-platform `EditorExportPlugin` for **Windows, macOS (Universal arm64+x64 JSC), Linux x64 (Steam Deck), Android, iOS, HarmonyOS NEXT (native `libjsvm.so` jitless)**, **Overseas WebGL2 H5 containers (Standard CDN / Itch.io / Poki / Discord / Telegram with Brotli `.wasm.br`/`.pck.br` streaming decode, IndexedDB SHA-256 instant-repeat cache, mobile touch audio unlock & adaptive DPR)**, and **13 Mini-Game / Hardware Quick-Game (`.rpk`) platforms**, featuring package quota & mobile `ETC2/ASTC` texture auditing, C++ binding tree-shaking (`> 60%` binary reduction), and dual-core (`vendor.jse` + `logic.jse`) crash-auto-rollback `HotUpdate`.

### Prerequisites

| Requirement | Version | Notes |
| :--- | :--- | :--- |
| **Godot Engine** | `4.6.2 – 4.8` (Official Standard) | Native GDExtension verified on stock Godot 4.6.2 / 4.7.2 / 4.8 Standard Editor & official export templates (no `.NET` build or custom engine compilation needed; static Web/Mini-Game single-WASM template targets 4.6.2) |
| **Node.js** | `v20.0.0+` | Runs TypeScript type-checking, `godottsx-cli` incremental bundling, and multi-platform packaging |
| **Code Editor** | VS Code (Recommended) | Out-of-the-box `.d.ts` IntelliSense and `F5` CDP source-level breakpoint debugging |

---

## 🚀 Quick Launch

### 1. Initialize a Godot Project

#### Option A: In-Editor 1-Click Installer (Recommended — HybridCLR-style, No Repo Clone Needed)
1. Install **GodotTSX - TypeScript Runtime & Studio** from the Godot **AssetLib** tab, or download `godottsx-addon.zip` (plus `godottsx-toolchain.tar.gz`, the runtime archive(s) you need, and `SHA256SUMS.txt` when installing offline) from one release entry (e.g. `v0.1.1`) into a separate download folder, verify the selected archives against `SHA256SUMS.txt`, and extract `addons/` into your Godot 4.6.2–4.8 project root.
2. Enable **GodotTSX Studio** under **Project -> Project Settings -> Plugins** — the **GodotTSX Installer** wizard opens automatically (also accessible via **Project -> Tools -> GodotTSX: One-Click Installer & Setup Wizard...**). The Studio UI automatically matches your Godot Editor locale (**English** or **Simplified Chinese**, overridable via Project Setting `godottsx/editor/language`: `"auto"` / `"en"` / `"zh"`).
3. Select the target release tag (e.g. `v0.1.1`, or keep `latest` for the newest formal release; for offline setup, prepare `%USERPROFILE%\.godottsx\cache\<releaseTag>\` plus the extracted or cached `godottsx-toolchain.tar.gz` — see [01. Installation](./doc/en/01_install.md)).
4. Click **One-Click Install & Initialize Project** to install the runtime, `.d.ts` declarations, `tsconfig.json`, `.vscode/launch.json`, and optional starter script, then click **Restart Editor to Activate Plugin**. Export modules (`Web / Mini-Game`, etc.) can be installed on demand.

#### Option B: CLI One-Command Setup
Follow [01. Installation & Project Initialization](./doc/en/01_install.md) to verify the selected archives in your download directory, extract `godottsx-addon.zip` and `godottsx-toolchain.tar.gz` into your project root, and copy the verified runtime archive(s) and `SHA256SUMS.txt` into `%USERPROFILE%\.godottsx\cache\$releaseTag\`. Then run from the project root:

```powershell
$project = "D:\Projects\Godot TSX Demo"
$releaseTag = "v0.1.1" # Replace with your target GodotTSX release tag
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

# Replace $project with the Godot project directory containing project.godot
node $cli install-runtime --project "$project" --platforms host --profile compact --version $releaseTag --with-starter

# Optional: run environment health check anytime
node $cli doctor --project "$project" --profile compact --version $releaseTag
```

The source-repository route remains available from the repository root with `npm install` and by replacing the entire `node $cli` prefix with `npm run godottsx --`. Do not copy only a DLL or mix `latest` with another version.

> When upgrading an existing project, switch the addon, standalone toolchain, and native runtimes together to one matching release. `install-runtime` reuses an already-installed same-profile runtime by default (`skipped: true`), `--version` only selects the cache/download tag, do not pass `--force` offline, and standalone `upgrade` only runs script migrations and config refreshes without replacing already-installed runtime binaries. Close the editor, make a full project backup, and follow [01. Installation §5](./doc/en/01_install.md#5-upgrading-an-existing-project) to verify the new archives, move out the old addon/toolchain and target `addons/godottsx_runtime/bin/windows` and/or `bin/web` directories (keeping the managed Web template and its ownership record, and avoiding Section 2.1's `--with-starter`), then re-run `install-runtime`, `upgrade --dry-run`, `upgrade`, and `doctor`. Re-export shipped packages and rebuild hot-update patches with the upgraded version.

### 2. Create Your First TypeScript Component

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

### 3. Watch, Attach & Run

```powershell
node $cli bundle --project "$project" --sourcemap --watch
```

Open Godot Editor, create a 3D scene (`Node3D` root with a child `MeshInstance3D` cube, a stationary sibling `Camera3D` at `(0, 1, 4)`, and a `DirectionalLight3D`), attach `res://scripts/HelloSpinner.ts` to the child **`MeshInstance3D`** (not the root `Node3D`, so the camera does not spin with the cube), save the scene as `res://scenes/main.tscn` and set it as the Main Scene, tweak `rotateSpeed` in the **Inspector**, and press **`F5`** in Godot (or **`F5`** in VS Code to launch with breakpoints attached). See [02. Quickstart](./doc/en/02_quickstart.md) for the complete walkthrough.

---

## 🎮 Official 3D Sample: Squash the Creeps (3D)

[`sample-game/squash-the-creeps-3d`](./sample-game/squash-the-creeps-3d/README.md) is a complete **1:1 TypeScript port** of Godot's official **"Your First 3D Game" (`Squash the Creeps`)** demo (`MIT` license, zero `.gd` glue scripts), sharing identical scenes and 3D assets with Godot's official GDScript and C# (.NET) editions for direct **3-way code and performance comparisons**, plus a built-in zero-texture mobile virtual joystick & jump button (`TouchControls.ts`).

### 5-Platform Live-Verified Status

| Platform | Runtime Backend | Input Verified | Verification Status |
| :--- | :--- | :--- | :--- |
| **Windows (x64)** | Stock Godot 4.6.2 + V8 `13.6` | `WASD` / Arrow + `Space` | Verified (`npm run test:squash-the-creeps-3d` & desktop playtest, 0 errors) |
| **WebGL2 Browser (H5)** | Browser Host JS + Wasm | `WASD` / Arrow + `Space` + Mouse/Touch | Verified (live Chromium WebGL2 playtest, 0 errors) |
| **Android (ARM64 APK)** | Stock Godot 4.6.2 + V8 `13.6` | Touch Virtual Joystick + `JUMP` | Verified (live Android emulator APK launch & touch playtest, 0 errors) |
| **WeChat MiniGame** | WeChat Wasm Subpackage + Brotli | `WASD`/`Space` + Touch Joystick + `JUMP` | Verified (live WeChat DevTools simulator + multi-touch playtest, 0 errors) |
| **Douyin MiniGame** | Douyin Wasm Subpackage + Brotli | Touch Virtual Joystick + `JUMP` (PC keyboard via `tt.onKeyDown`) | Verified (live Douyin DevTools V4.5.6 playtest, 0 errors) |

### Run & Export in One Command

```bash
# 1. Initialize & bundle the official 3D sample, then open sample-game/squash-the-creeps-3d/project.godot in Godot 4.6.2+
npm run godottsx -- init --project sample-game/squash-the-creeps-3d
npm run godottsx -- bundle --project sample-game/squash-the-creeps-3d --sourcemap

# 2. Automated Godot 4.6.2 headless end-to-end verification
npm run test:squash-the-creeps-3d

# 3. Export to WebGL2 H5 / Android / WeChat MiniGame / Douyin MiniGame
npm run godottsx -- export-web-h5 --project sample-game/squash-the-creeps-3d --channel standard
npm run godottsx -- export-android --project sample-game/squash-the-creeps-3d --archs arm64
npm run godottsx -- export-minigame --project sample-game/squash-the-creeps-3d --platform wechat --orientation landscape
npm run godottsx -- export-minigame --project sample-game/squash-the-creeps-3d --platform douyin --orientation landscape
```

> See the full sample walkthrough, GDScript vs C# vs GodotTSX code comparison, and `stressMobBurst` benchmark toggle in [`sample-game/squash-the-creeps-3d/README.md`](./sample-game/squash-the-creeps-3d/README.md).

---

## 🏗️ Core Architecture

GodotTSX uses a **three-tier decoupled architecture** (TypeScript SDK Tier / Compiler & Build Toolchain Tier / Native C++20 `GDExtension` Multi-Backend Runtime Tier):

```mermaid
flowchart TD
    subgraph TS["Gameplay & SDK Tier (TypeScript)"]
        A["Node Components (@gdclass / @gdexport / @gdsignal)"]
        B["Contiguous Memory & Concurrency (defineStruct / parallelFor / WorkerPool)"]
        C["Hot-Update & Editor Extensions (HotUpdate / GodotTsEditorPlugin)"]
    end

    subgraph COMPILER["Compiler & Optimization Toolchain (godottsx-cli)"]
        D["Millisecond Incremental Bundler & Stateful HMR (esbuild + SourceMap)"]
        E["Static Escape Analysis (Vector2/3 Scalarization + Struct Cursor Inlining)"]
        F["ts2cpp / TS2CPP v2 C++20 AOT, AEAD Bytecode Encryption & Binding Tree-Shaker"]
    end

    subgraph RUNTIME["Native GDExtension Runtime (C++20)"]
        G["Multi-Platform Backends (V8 13.6 / JavaScriptCore / HarmonyOS JSVM / Web & Mini-Game)"]
        H["Zero-Boxing Bridge (Typed ptrcall + V8 Fast API + Shuffled AOT Slots)"]
        I["Multi-Core Scheduler (Multi-Isolate Pool + Godot WorkerThreadPool)"]
    end

    TS --> COMPILER --> RUNTIME --> GODOT["Official Stock Godot 4.6+ Engine (Zero Engine Source Edits)"]
```

### Component Runtime Lifecycle

```text
Node Ready:    @gdexport property injection → _ready()
Frame Ticks:   _process(dt) / _physics_process(dt) / _input(event)
Tree Exit:     _exit_tree()    Pre-Destruction: _notification(NOTIFICATION_PREDELETE)
```

- New V8 projects on Windows and Android default to the `speed` binding profile (or `--profile compact` when minimizing binary size). Both profiles subscribe to per-frame and physics-frame ticks strictly on demand based on the hooks actually defined by each script class.

---

## 💻 Core Usage Tour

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

### 2. Zero-GC Contiguous Memory Structs (`defineStruct`)

For 10,000+ homogeneous entities (bullet hell, RTS units, ECS state, lockstep snapshots), define naturally aligned structs over a single `ArrayBuffer` or `SharedArrayBuffer`. Non-escaping local cursors are inlined into direct `TypedArray` index reads/writes at compile time with **zero GC overhead**:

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

### 3. `ts2cpp` Native Numeric Kernels & `import * as` Namespace Calls

Pass batch `TypedArray` buffers into numeric kernels so tight loops execute entirely in native C++20 / Wasm SIMD machine code:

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
// Gameplay caller
import * as CombatMath from "./kernels/combat_math";

CombatMath.applyHits(new Float64Array([100, 200]), 50, new Float64Array([20, 80]));
```

### 4. Multi-Core Data Parallelism & Background Isolate Pool

```ts
import { WorkerPool, parallelFor, runTaskAsync } from "godottsx/godot";
import * as PhysicsKernels from "./kernels/physics_kernels.aot";
import { buildChunkHeightMap } from "./workers/worker_tasks";

// 1) Same-frame multi-core synchronous range execution (in-place Float32Array update)
parallelFor(PhysicsKernels.stepSwarmRange, stateBuffer, entityCount, dt, 0.98);

// 2) Cross-frame native async reduction without blocking the main render thread
const totalEnergy = await runTaskAsync(PhysicsKernels.reduceKineticEnergy, stateBuffer, entityCount);

// 3) Multi-Isolate background task with SharedArrayBuffer & zero-copy WorkerPool.transfer
const report = await WorkerPool.run(
  { timeoutMs: 5000 },
  buildChunkHeightMap,
  sharedHeightView,
  WorkerPool.transfer(scratchBuffer),
  1.25,
);
```

### 5. Dual-Core Crash-Rollback Patching — `HotUpdate`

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

## 🛠️ In-Editor Workbench & CLI Toolchain

### Godot Editor Workbench (`GodotTSX Studio`)

Enable **`GodotTSX Studio`** under **Project -> Project Settings -> Plugins** to access the integrated bottom dock and the standalone **Build & Export Center** window (`Project -> Tools -> GodotTSX: 打开构建与全平台发布中心...`):

```text
GodotTSX Studio (Editor Bottom Dock & Standalone Build Profiles Window)
├── TS Build & Watch
│   ├── One-click full rebuild / automatic single-file incremental watch
│   └── Live stateful Hot Module Replacement (HMR) toggle
├── Source & CDP Debugger
│   ├── Gutter line breakpoints & VS Code launch.json generator
│   ├── ▶ Launch with debugger / Attach to live session (port 9229)
│   └── Live call stack, `this` / local variable inspector & step controls
└── Build & Multi-Platform Export Center (Master-Detail Build Profiles)
    ├── Categorized platform tree: Windows, macOS, Linux, Android, iOS, HarmonyOS NEXT, Overseas WebGL2 H5 (5 containers), 13 Mini-Games / .rpk
    ├── Per-platform persistent profiles (.godottsx/export-profiles.json) & 25-yr RPK X.509 cert signer
    ├── 1-click Package Quota, GDPC .pck Asset Attribution & Mobile ETC2/ASTC Texture Auditor
    ├── 1-click Official Platform DevTools / DevEco Studio preview launcher
    └── Visual Web Wasm engine module trimmer (godottsx.trim.json & SCons custom.py)
```

### Common CLI Commands

| Command | Description |
| :--- | :--- |
| `npm run godottsx -- init --project <dir>` | Initialize a Godot project with runtime addons, `.d.ts` types, clean Web export exclusions, `tsconfig.json`, and VS Code `F5` config |
| `npm run godottsx -- upgrade --project <dir>` | Preview/run lifecycle migrations and refresh managed configs & SDK declarations (for standalone offline runtime switches, follow [01 §5](./doc/en/01_install.md#5-upgrading-an-existing-project)) |
| `npm run godottsx -- new-script --project <dir> --name <Cls>` | Scaffold a `@gdclass` TypeScript component script |
| `npm run godottsx -- bundle --project <dir> --sourcemap --watch` | Run millisecond incremental compilation with stateful HMR |
| `npm run godottsx -- export-windows --project <dir> --gdclass-aot --trim-bindings` | Export hardened Windows release (with `TS2CPP v2` C++20 machine code, AEAD `.jse`, and C++ binding tree-shaking) |
| `npm run godottsx -- export-macos --project <dir> --arch universal` | Stage macOS Universal (`arm64` + `x86_64`) JavaScriptCore desktop release |
| `npm run godottsx -- export-linux --project <dir> --arch x86_64` | Stage Linux x64 / Steam Deck desktop release (`.so`) |
| `npm run godottsx -- export-android --project <dir> --archs arm64 --gdclass-aot` | Export hardened Android release APK |
| `npm run godottsx -- prepare-ohos --project <dir> --bundle-name <id>` | Generate Huawei HarmonyOS NEXT native project (`0 RUN_DYN_CODE`, `libjsvm.so` jitless + `TS2CPP v2` + Ed25519 `.pak`) |
| `npm run godottsx -- export-web-h5 --project <dir> --channel <standard\|itch\|poki\|discord\|telegram>` | Package zero-business-coupling Overseas WebGL2 H5 (Brotli `.wasm.br` / `.pck.br` + Gzip streaming decode, strict CSP, mobile touch audio unlock, adaptive DPR & optional ZIP) |
| `npm run godottsx -- export-minigame --project <dir> --platform <id\|all>` | Package any or all 13 mini-game / signed `.rpk` quick-game targets (supports `--remote-url` & `--rpk-sign release`) |
| `npm run godottsx -- audit-minigame --project <dir> --platform <id>` | Audit 4MB/30MB quotas, unpack `.pck` Top-N assets, and detect mobile `ETC2/ASTC` texture black-block risks |
| `npm run godottsx -- hotupdate-build --project <dir> --version <v>` | Build dual-core `vendor.jse + logic.jse` encrypted hot-update patches and offline symbol maps |

---

## 🌍 Platform & Backend Matrix

| Target Platform | Script Backend | Native Acceleration (`ts2cpp` / `TS2CPP v2`) | Multithreading | Release Protection & Artifact |
| :--- | :--- | :--- | :--- | :--- |
| **Windows (x64)** | V8 (`13.6`) | MSVC C++20 Machine Code (`/ORDER` shuffled) | Multi-Isolate + `WorkerThreadPool` | Source-free AEAD `.jse` + Ed25519 + Binding Trim |
| **macOS (Universal)** | Apple `JavaScriptCore.framework` | Static C++20 AOT (`arm64` + `x86_64`) | Multi-`JSContextGroup` + Native Pool | Universal `.dylib` via Cloud Release + Clean `EditorExportPlugin` |
| **Linux (x64 / Steam Deck)** | Portable `QuickJS-ng` | Native C++20 Shared Library | Main / Native Pool | `.so` via Cloud Release + Clean `EditorExportPlugin` |
| **Android (arm64 / x64)** | V8 (`13.6`) | Clang NDK C++20 Machine Code | Multi-Isolate + `WorkerThreadPool` | Source-free AEAD `.jse` + Ed25519 + Binding Trim |
| **HarmonyOS NEXT** | Official `libjsvm.so` (C-ABI `jitless`) | Clang OHOS NDK C++20 Machine Code | Native Worker Threads | `0 RUN_DYN_CODE` AppGallery Strict + Ed25519 `.pak` |
| **iOS** | Apple JavaScriptCore | Static C++20 AOT (`W^X` compliant) | Multi-`JSContextGroup` + Native Pool | Static AOT C++ + Encrypted Bundle Kit |
| **Overseas WebGL2 (HTML5)** | Browser Host JS (Standard CDN / Itch.io / Poki / Discord / Telegram) | WebAssembly SIMD | Wasm Range Dispatch / Main Fallback | Strict CSP Zero-`eval`, Brotli/Gzip Stream, IndexedDB SHA-256 Cache, Touch Audio Unlock & Adaptive DPR |
| **13 Mini-Games & Quick-Games** | WeChat / Douyin / QQ / Alipay / Taobao / Meituan / Bilibili / Kuaishou / Huawei / OPPO / vivo / Xiaomi / Honor | Platform `WebAssembly` SIMD | Wasm Range Dispatch / Main Fallback | `eval`-free Dual-Core `.jse` Hot-Update & 25-yr RSA Signed `.rpk` |

---

## 📁 Repository Layout

```text
GodotTSX/
├── doc/                                  # Bilingual Developer Documentation & API Guides
│   ├── en/                               # Full English documentation suite (README + Chapters 01 ~ 10)
│   ├── zhcn/                             # Full Simplified Chinese documentation suite (Chapters 01 ~ 10)
│   └── README.md                         # Chinese documentation index & SDK cheat sheet
├── js-core/                              # TypeScript Core SDK Source
│   ├── struct-view.ts                    # defineStruct contiguous memory views & inlined cursors
│   ├── worker-runtime.ts                 # parallelFor / runTaskAsync / WorkerPool concurrency APIs
│   └── hot-update.ts                     # HotUpdate A/B dual-slot SHA-256 & crash-rollback client
├── native/
│   └── godottsx_runtime/                 # GDExtension C++20 Native Runtime Source
│       ├── core/                         # Unified lifecycle, object registry & encrypted archive loader
│       ├── backends/                     # V8 13.6, JavaScriptCore & Web Typed ABI v2 backends
│       └── generated/                    # Auto-generated full Godot typed ptrcall bindings
├── ohos-host/                            # HarmonyOS NEXT C++20 JSVM-API native host & ArkTS stage template
├── mini-game-host/                       # Universal 13-platform mini-game / quick-game adapter, PCK cache & splash
├── tools/
│   ├── godottsx-cli/                     # Unified engineering CLI (`godottsx`)
│   ├── godottsx-aot/                     # ts2cpp & TS2CPP v2 static C++20 / Wasm SIMD compilers
│   ├── godottsx-vector-scalarizer/       # Vector2/3 escape scalarizer & struct cursor inliner
│   ├── godottsx-hotupdate/               # Dual-core hot-update compiler & offline crash symbolicator
│   ├── package-web-h5/                   # Overseas WebGL2 H5 packager (Standard CDN / Itch / Poki / Discord / Telegram)
│   └── package-domestic-minigame/        # RPK X.509 signer, GDPC .pck auditor & official DevTools launcher
└── sample-game/
    ├── squash-the-creeps-3d/             # Official MIT Godot "Squash the Creeps (3D)" 1:1 TypeScript port (3-way GDScript / C# / TS showcase)
    └── high-performance-patterns/        # End-to-end runnable high-performance & multithreading sample
```

---

## 💡 Best Practices

1. **`ts2cpp` & `TS2CPP v2` Native Compilation**:
   - Batch entity loops inside exported numeric functions or pass `*.aot.ts` kernels to `parallelFor` / `runTaskAsync`. Keep tiny per-entity helper calls in V8 unless native binary protection is explicitly desired (`computeHitDamage` × 1M median: V8 `13 ms` vs cross-ABI freestanding call `276 ms`).
   - For full `@gdclass` C++20 compilation (`--gdclass-aot`), annotate explicit types on fields, `Map<K, V>`, `Set<T>`, and cross-file helper classes; inspect `.godottsx/aot-audit-report.json` (and the Markdown audit summary in `.godottsx/`) after building to eliminate unintentional `any` fallbacks.
2. **Hot Frame Loops (`_process` / `_physics_process`)**:
   - Chain `this.owner.position` and `Vector3` math freely inside functions (non-escaping intermediates are scalarized on the stack with 0 allocations), and store 10k+ homogeneous states in `defineStruct` buffers traversed with a local `.cursor(0)`.
   - Avoid allocating thousands of `{ x, y }` object literals per frame.
3. **Cross-Language Object Ownership (`RefCounted` vs `Node`)**:
   - `RefCounted` subclasses (`Resource`, `Material`, `FileAccess`) are reference-counted automatically by GC; scene-tree `Node`s are owned by their parent and destroyed via `node.queueFree()` (unparented `new Node3D()` instances must be freed explicitly via `free()` / `queueFree()`).
4. **Thread Safety**:
   - Never pass live Godot `Node` handles into `WorkerPool.run` (guarded by `JSB_WORKER_GODOT_HANDLE_FORBIDDEN`). Compute over `SharedArrayBuffer` or `WorkerPool.transfer(typedArray)` on worker threads and apply node updates on the main thread after `await`.

---

## 📚 Documentation Index

Complete tutorials and references are available in both **English** ([`doc/en/README.md`](./doc/en/README.md)) and **Simplified Chinese** ([`doc/README.md`](./doc/README.md)):

| Chapter | Summary |
| :--- | :--- |
| **01. [Installation & Project Initialization](./doc/en/01_install.md)** | Prerequisites, `init` / `upgrade` workflow, generated layout & `npm` packages |
| **02. [Quickstart — Hello World](./doc/en/02_quickstart.md)** | Creating your first `.ts` component, incremental watch, node mounting & Inspector tuning |
| **03. [Components, Inspector Exports & Signals](./doc/en/03_component_and_lifecycle.md)** | `@gdclass` lifecycle hooks, `@gdexport` hints, `@gdsignal`, and `@gdtool` editor extensions |
| **04. [Godot API Interop & Ecosystem](./doc/en/04_godot_interop.md)** | Naming conventions, immutable math value types, memory ownership & `npm` boundaries |
| **05. [Breakpoint Debugging & Hot Module Replacement](./doc/en/05_debugging_and_hmr.md)** | VS Code `F5` launch/attach, `GodotTSX Studio` debugger, Android USB debugging & stateful HMR |
| **06. [Performance, `defineStruct` & `ts2cpp` AOT](./doc/en/06_performance_and_aot.md)** | Escape analysis, `defineStruct` contiguous views, `ts2cpp` kernel rules |
| **07. [Multithreading & Zero-Copy Concurrency](./doc/en/07_multithreading.md)** | `parallelFor`, `runTaskAsync`, `WorkerPool.run`, `SharedArrayBuffer` & `AbortController` |
| **08. [Multi-Platform Packaging, Trimming & Hot-Update](./doc/en/08_build_and_hotupdate.md)** | Standalone Build Center, Desktop/Mobile/HarmonyOS NEXT, 13 Mini-Games/`.rpk`, PCK auditor & `HotUpdate` |
| **09. [FAQ & CLI Command Reference](./doc/en/09_faq_and_cli.md)** | Troubleshooting, `.wasm.br` vs `.pck` size guide & complete `godottsx-cli` reference |
| **10. [`TS2CPP v2` Class & Cross-Module C++20 Guide](./doc/en/10_ts2cpp_v2_gdclass_guide.md)** | Full `@gdclass` C++20 promotion rules, shuffled bare `ptrcall` slots, `/ORDER` shuffling & audit reports |
| **11. [Performance Comparison](./doc/en/11_performance_comparison.md)** | Same-machine measurements against GDScript, C# and other Godot scripting options, test method, non-comparable items & reproduction |

### Companion Sample Projects

- **[Squash the Creeps (3D) — Official MIT 1:1 TypeScript Port](./sample-game/squash-the-creeps-3d/README.md)** — Complete 3D action game ported 1:1 from Godot's official `godot-demo-projects` (`MIT` license) with zero `.gd` glue, full `@gdclass` / `@gdnode` / `@gdcomp` / `@gdsignal` / `asScript` ergonomics, built-in mobile virtual joystick + jump controls (`TouchControls.ts`), and `stressMobBurst` toggle for **GDScript vs C# (.NET) vs GodotTSX (TypeScript)** comparisons — live-verified across **Windows, WebGL2 H5, Android, WeChat MiniGame, and Douyin MiniGame**.
- **[High-Performance & Multithreading Sample](./sample-game/high-performance-patterns/README.en.md)** — End-to-end runnable showcase covering `.aot.ts` kernels, `import * as` calls, `defineStruct` cursors, `parallelFor`, and `WorkerPool` (verified headlessly via `npm run test:developer-guide-patterns`).

---

## 🔬 Building from Source

To build the C++20 native `GDExtension` runtime from source:

```powershell
# Verify godot-cpp patches, build Windows V8 native runtime, and run developer guide verification
npm run verify:godot-cpp-patch
npm run build:native-runtime-windows-release-v8
npm run test:developer-guide-patterns
```

---

## 📄 Contributing, Security & License

- Contributions are welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md).
- To report a security vulnerability privately, see [SECURITY.md](./SECURITY.md).
- Released under the [MIT License](./LICENSE).
