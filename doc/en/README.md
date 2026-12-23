# GodotTSX Developer Documentation

**English** | [简体中文](../README.md)

**GodotTSX** is a commercial-grade, high-performance TypeScript scripting solution for **Godot 4.6+**. Built strictly on Godot's official public `GDExtension` ABI, it runs out of the box **without patching engine source code or recompiling the Godot Editor and official export templates**.

Back to Repository Home: [`README.md`](../../README.md)

## v0.2.0 Developer Preview

When the preview release is available on [GitHub Releases](https://github.com/feelnorth/GodotTSX/releases), choose the single entry explicitly marked **v0.2.0 Developer Preview**, download `godottsx-addon.zip`, `godottsx-toolchain.tar.gz`, the runtime archives you need (Windows and optionally Web), and `SHA256SUMS.txt` into a separate download folder, and verify `SHA256SUMS.txt` before extracting or copying. Avoid `latest` and never mix files across versions. This preview used stock Godot 4.6.2 on Windows x86_64 to exercise V8 compact/speed, Windows export and PCK patching, and to check static single-WASM Web, H5, WeChat, and Douyin project generation offline. In this preview, `godottsx-runtime-all-platforms.tar.gz` combines Windows and Web only.

Android, macOS, Linux, iOS, HarmonyOS, real mini-game DevTools or devices, online updates, and remote CI are outside this acceptance round. From a standalone project root, run `node ./libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs` (in a source checkout, replace the entire `node $cli` prefix with `npm run godottsx --`). Use the full source repository for C++20 AOT, binding trimming, or other native-platform builds. Start with [01. Installation & Project Initialization](./01_install.md) for the complete setup and delivery path.

---

## Compilation & Runtime Pipeline Overview

```mermaid
flowchart LR
    A["TypeScript Source\n(scripts/*.ts / *.aot.ts)"] --> B["godottsx-cli Pipeline"]
    B --> C["Development Mode (--watch)\nMillisecond Incremental Build + SourceMap + Stateful HMR"]
    B --> D["Production Release (export-* / hotupdate-build)\nVector/Cursor Inlining + ts2cpp / TS2CPP v2 C++20 + AEAD Bytecode"]
    C --> E["Stock Godot 4.6+ Engine\n(V8 / JSC / HarmonyOS JSVM / Web & Mini-Games)"]
    D --> E
```

---

## Table of Contents

| Stage | Chapter | Topics Covered |
| :--- | :--- | :--- |
| **Getting Started** | [01. Installation & Project Initialization](./01_install.md) | System prerequisites, `init` / `upgrade` onboarding, generated folder layout & third-party `npm` dependencies |
| **Getting Started** | [02. Quickstart — Hello World](./02_quickstart.md) | Authoring your first `@gdclass` component, incremental watch, mounting onto nodes & live Inspector tuning |
| **Fundamentals** | [03. Components, Inspector Exports & Signals](./03_component_and_lifecycle.md) | `GodotBehaviour<T>` lifecycle hooks, `@gdexport` hints, `@gdsignal` & `@gdtool` editor plugins |
| **Fundamentals** | [04. Godot API Interop & Ecosystem](./04_godot_interop.md) | Class/singleton naming conventions, immutable math value types, `RefCounted` vs `Node` memory rules & `npm` boundaries |
| **Debugging** | [05. Breakpoint Debugging & Hot Module Replacement](./05_debugging_and_hmr.md) | VS Code `F5` launch/attach breakpoints, `GodotTSX Studio` dock, Android USB debugging & stateful HMR |
| **Advanced** | [06. Performance, `defineStruct` & `ts2cpp` AOT](./06_performance_and_aot.md) | Local vector escape scalarization, `defineStruct` contiguous memory views, `ts2cpp` kernel rules |
| **Advanced** | [07. Multithreading & Zero-Copy Concurrency](./07_multithreading.md) | Same-frame `parallelFor`, async `runTaskAsync`, multi-Isolate `WorkerPool` & thread-safety boundaries |
| **Delivery** | [08. Multi-Platform Packaging, Trimming & Hot-Update](./08_build_and_hotupdate.md) | Standalone Build Center, Desktop/Mobile/HarmonyOS NEXT, Overseas WebGL2 H5 (5 containers), 13 Mini-Games/`.rpk`, PCK & texture auditor, `HotUpdate` |
| **Reference** | [09. FAQ & CLI Command Reference](./09_faq_and_cli.md) | Troubleshooting common issues, `.wasm.br` vs `.pck` size guide & complete `godottsx-cli` flags reference |
| **Deep Dive** | [10. `TS2CPP v2` Class & Cross-Module C++20 Guide](./10_ts2cpp_v2_gdclass_guide.md) | `@gdclass` & cross-file helper C++20 machine-code rules, shuffled bare `ptrcall` slots, `/ORDER` shuffling & audit reports |
| **Reference** | [11. Performance Comparison](./11_performance_comparison.md) | Same-machine interleaved measurements against GDScript, C# and other Godot scripting options, A/A control, times and ratios for 25 scenarios and per-frame callbacks, non-comparable items & reproduction commands |

---

## Core SDK API Cheat Sheet

All public decorators, runtime helpers, and Godot engine types are imported from `"godottsx/godot"`:

### 1. Components & Decorators
- `GodotBehaviour<TNode>`: Base class for node-attached scripts (exposes strongly-typed `this.owner` and `emitSignal(name, ...args)`).
- `@gdclass({ name, base })`: Declares the component class name and host Godot node base class.
- `@gdexport(typeOrConfig)`: Exposes fields to the Godot Inspector (supports range sliders, enums, multiline strings, file paths, and `Resource` slots).
- `@gdsignal(name, argSpecs?)`: Declares custom signals visible in the Godot Editor Signals dock.
- `@gdtool`: Enables live execution inside the Godot Editor viewport with `OnPropertyChanged(name, value)` callbacks.
- `@fast` / `@hotpath`: Marks hot methods in mini-game hot-update bundles for Tier-2 register/SIMD bytecode acceleration.

### 2. Contiguous Memory Structs (`defineStruct`)
- `defineStruct(schema)`: Defines a naturally aligned binary struct (`"f32" | "f64" | "i32" | "u32" | "i16" | "u16" | "i8" | "u8"`).
- `Struct.allocate(count, { shared?: boolean })`: Allocates a contiguous buffer (`shared: true` uses `SharedArrayBuffer`).
- `Struct.over(bufferOrView, count?, byteOffset?)`: Wraps an existing `ArrayBuffer` or `TypedArray` with zero copying.
- `view.cursor(initialIndex?)`: Creates a reusable cursor (`c.bind(i)` and field reads/writes on non-escaping local cursors are inlined at compile time with zero allocation).
- `view.getField(i, field)` / `view.setField(i, field, val)` / `view.copyElement(dstIdx, srcView, srcIdx)`: Random element access and byte-stride copying.
- `packedArray.toSharedTypedArray()`: Obtains a direct `TypedArray` view over a Godot `Packed*Array`'s underlying C++ memory.

### 3. Multithreading & Zero-Copy Concurrency
- `parallelFor(kernel, buf, count, ...args)`: Dispatches `*.aot.ts` range kernels synchronously across CPU cores within the current frame via Godot's `WorkerThreadPool`.
- `runTaskAsync([options,] kernel, ...args)`: Executes `*.aot.ts` kernels asynchronously on native worker threads and resolves a `Promise` on the main thread.
- `WorkerPool.run([options,] fn, ...args)`: Dispatches exported task functions to a background multi-VM pool (supports `{ timeoutMs, signal }`).
- `WorkerPool.transfer(bufferOrView)`: Transfers `ArrayBuffer` / `TypedArray` ownership across threads with zero copying.
- `WorkerPool.configure({ maxWorkers? })` / `WorkerPool.stats()` / `WorkerPool.isMultiThreaded()`: Configures and inspects the worker VM pool.

### 4. Dual-Core Patching — `HotUpdate`
- `HotUpdate.beginBootAttempt()`: Increments the active slot's boot attempt counter (automatically rolls back if consecutive startup crashes hit the threshold).
- `HotUpdate.checkAndUpdate(options)`: Fetches the manifest, reuses cached `vendor.jse`, verifies SHA-256 on `logic.jse` / `.pck`, and atomically switches slots.
- `HotUpdate.markBootHealthy()`: Marks the active slot healthy and resets crash counters once the main scene renders stably.
- `HotUpdate.rollback()` / `HotUpdate.getState()`: Manually rolls back to the previous healthy slot or inspects the current hot-update state snapshot.

### 5. Editor Extensions
- `GodotTsEditorPlugin` / `GodotTsInspectorPlugin` / `registerEditorPlugin(id, PluginClass)`: Extend Godot Editor tool menus and custom inspectors in TypeScript.

---

## Companion Sample Projects

- **[Squash the Creeps (3D) — Official MIT 1:1 TypeScript Port](../../sample-game/squash-the-creeps-3d/README.md)** — Complete zero-`.gd` 3D action game ported 1:1 from Godot's official demo projects, demonstrating physics collisions, `@gdsignal`, `@gdcomp`, built-in mobile virtual joystick + jump controls (`TouchControls.ts`), and side-by-side GDScript / C# (.NET) / TypeScript comparison — live-verified across Windows, WebGL2 H5, Android, WeChat MiniGame, and Douyin MiniGame.
- **[High-Performance & Multithreading Sample](../../sample-game/high-performance-patterns/README.en.md)** — Runnable end-to-end sample demonstrating `*.aot.ts` native kernels, `import * as` namespace calls, zero-GC `defineStruct` cursors, `parallelFor`, and `WorkerPool.run`.
