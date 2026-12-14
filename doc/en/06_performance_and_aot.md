# Performance, `defineStruct` & `ts2cpp` Native AOT

**English** | [简体中文](../zhcn/06_performance_and_aot.md)

For standard UI, state machines, and general gameplay logic, idiomatic TypeScript runs with ample frame headroom out of the box. For math-heavy loops, tens of thousands of active entities, and compute-intensive algorithms, this chapter details GodotTSX's compile-time optimizations, contiguous memory primitives, and freestanding static C++20 compilation.

Complete runnable examples are available in [`sample-game/high-performance-patterns/`](../../sample-game/high-performance-patterns/README.en.md).

---

## 1. Automatic Zero-Allocation Escape Optimization

During release bundling, GodotTSX performs static escape analysis on local `Vector2` / `Vector3` expressions and scalarizes non-escaping operations automatically — **no manual vector object pooling is required**:

```ts
_process(dt: number): void {
  // Non-escaping local reads & chained arithmetic: scalarized into stack doubles + native fast path (0 heap allocations)
  const current = this.owner.position;
  const target = this.followNode.position;
  const step = target.sub(current).normalized().scale(this.speed * dt);
  this.owner.position = current.add(step);

  // Escaping reference stored into an external array: compiler automatically materializes an independent Vector3 instance
  this.pathHistory.push(this.owner.getPosition());
}
```

---

## 2. Contiguous Binary Memory Views (`defineStruct`)

When managing 10,000+ homogeneous records (bullet hell projectiles, RTS units, ECS components, lockstep snapshots), standard JS object arrays (`Array<{ x: number, y: number }>`) incur heap fragmentation and GC marking overhead.

`defineStruct` defines naturally aligned, strongly-typed binary records over a single `ArrayBuffer` or `SharedArrayBuffer`:

```ts
import { defineStruct } from "godottsx/godot";

// 1. Declare naturally aligned struct schema
export const ProjectileStruct = defineStruct({
  x: "f32",
  y: "f32",
  vx: "f32",
  vy: "f32",
  hp: "i32",
  team: "u8",
});

// 2. Allocate contiguous memory for 10,000 entities ({ shared: true } enables zero-copy worker sharing)
const projectiles = ProjectileStruct.allocate(10000, { shared: true });

// 3. Traverse via a local cursor (inlined at compile time into direct TypedArray index reads/writes, 0 GC)
export function stepProjectiles(dt: number): number {
  const c = projectiles.cursor(0);
  let active = 0;
  for (let i = 0; i < projectiles.length; i++) {
    c.bind(i);
    if (c.hp <= 0) continue;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    active++;
  }
  return active;
}
```

### `defineStruct` API Reference

| Method / Property | Description |
| :--- | :--- |
| `defineStruct(schema)` | Defines a struct layout supporting `"f32" \| "f64" \| "i32" \| "u32" \| "i16" \| "u16" \| "i8" \| "u8"` |
| `Struct.allocate(count, { shared? })` | Allocates a contiguous view for `count` elements (`shared: true` allocates a `SharedArrayBuffer`) |
| `Struct.over(source, count?, byteOffset?)` | Zero-copy struct view over an existing `ArrayBuffer`, `SharedArrayBuffer`, or `TypedArray` |
| `view.cursor(initialIndex?)` | Lightweight cursor object; `c.bind(i)` enables property-style element access in tight loops |
| `view.getField(i, field)` / `setField(i, field, v)` | Random read/write of a single field by element index |
| `view.copyElement(dstIdx, srcView, srcIdx)` | Copies an entire struct element by raw byte stride |
| `packedArray.toSharedTypedArray()` | Obtains a direct `TypedArray` view over a Godot native `Packed*Array` without copying |

---

## 3. Freestanding Numeric Static Compilation (`ts2cpp` Auto-AOT)

When building native AOT targets, the build machine requires Python and SCons, plus MSVC x64 + Windows SDK (for Windows) or Android NDK (for Android). The monolithic linker verifies base runtime provenance and object fingerprints, recording the final binary SHA-256 and generated C++ fingerprints under `.godottsx/aot-provenance/`.

Pure numeric functions that do not touch scene-tree nodes (pathfinding cores, force-field solvers, combat formulas, checksums) are transpiled directly to **C++20** and compiled into native machine code on Windows / Android / iOS / HarmonyOS NEXT, or **WebAssembly SIMD** on Web and Mini-Games.

### 3.1 Supported Freestanding Kernel Subset

| Dimension | Supported | Keep in Standard Gameplay Scripts (or `TS2CPP v2` `@gdclass`) |
| :--- | :--- | :--- |
| **Top-Level Structure** | Synchronous `export function`, file-local helper `function`, `type` / `interface`, non-exported constants | `class` wrappers in `*.aot.ts` (even static utility classes), `async / await` |
| **Parameters & Return Types** | `number`, `boolean`, `string`, `void`, `Float32Array`, `Float64Array`, `Int32Array`, `Uint32Array`, `Uint8Array`, `number[]` | Godot `Node`/`Resource` handles, object literals `{ a: 1 }`, callbacks |
| **Function Body** | Arithmetic & bitwise ops, `if/else`, `for/while/do-while`, `switch`, `Math.*`, local `Vector2`/`Vector3` math, intra-file calls | Engine API calls, mutable closure captures, `try / catch`, `console.log` |

### 3.2 Recommended Module Organization (`import * as`)

Because freestanding `*.aot.ts` kernels export top-level functions (mapping directly to stateless C function pointers for multi-core `parallelFor`), use standard TypeScript `import * as` namespace imports to preserve familiar `Namespace.method(...)` call sites:

```ts
// ❌ Not valid inside *.aot.ts: wrapped in an `export class`
export class DamageFormula {
  public static calcHit(atk: number, armor: number, crit: number): number {
    return Math.max(1, (atk - armor * 0.6) * crit);
  }
}
```

```ts
// ✅ scripts/kernels/damage_formula.ts
export function applyHits(hp: Float64Array, attack: number, armor: Float64Array): void {
  for (let i = 0; i < hp.length; i++) {
    const damage = attack - armor[i] * 0.6;
    hp[i] -= Math.max(1, damage);
  }
}
```

```ts
// Caller: identical dot-call ergonomics via namespace import
import * as DamageFormula from "./kernels/damage_formula";

DamageFormula.applyHits(new Float64Array([100, 200]), 50, new Float64Array([20, 80]));
```

### 3.3 Auto-Promotion vs Explicit `*.aot.ts` Strict Mode

1. **Standard `.ts` files (Automatic Selection)**:
   The compiler promotes a pure numeric module automatically when every exported function contains a loop or is passed as a kernel to `parallelFor` / `runTaskAsync`. Modules exporting short non-loop helpers stay in V8 automatically.
2. **`*.aot.ts` suffix or `// @godottsx-aot` header (Explicit Strict Mode)**:
   Short per-entity scalar functions should normally remain in V8 (in Windows `speed` benchmarks, 1,000,000 scalar calls to `computeHitDamage` take `13 ms` median in V8 vs `276 ms` across the freestanding AOT boundary). Use `*.aot.ts` or `// @godottsx-aot` on short functions only when native binary code protection is explicitly required.
   To compile entire `@gdclass` gameplay components and cross-file helper classes to native C++20 machine code, enable `--gdclass-aot` — see [Chapter 10: `TS2CPP v2` Class & Cross-Module C++20 Guide](./10_ts2cpp_v2_gdclass_guide.md).

---

## 4. Representative Workload Benchmarks

Measured on the same Windows x64 workstation comparing stock **Godot 4.6.2** (`GodotTSX`) against official **Godot 4.6.2 `.NET` (C# RyuJIT)** on equivalent scenes:

| Workload | GodotTSX (TypeScript) | Godot 4.6.2 `.NET` (C#) | Mechanism |
| :--- | :--- | :--- | :--- |
| **`Node3D` transform read/write round-trip × 200,000** | `~26.5 ms` | `~29.3 ms` | Local `Vector3` escape elimination + V8 Fast API direct path |
| **Contiguous struct traversal (10k entities × multi-step)** | `~13.3 ms` (`defineStruct`) | On par with raw `Float32Array` (`~13.4 ms`) | Compile-time cursor inlining, 0 object allocations |
| **Dense numeric kernels (force fields / bullet stepping)** | Native C++20 machine-code tier | RyuJIT machine-code tier | `*.aot.ts` compiled directly to native binary via `ts2cpp` |

---

Previous: [Breakpoint Debugging & Hot Module Replacement](./05_debugging_and_hmr.md) ｜ Next: [Multithreading & Zero-Copy Concurrency](./07_multithreading.md)
