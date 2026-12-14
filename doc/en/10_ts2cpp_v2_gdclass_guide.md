# `TS2CPP v2` Class & Cross-Module C++20 Machine-Code Guide

**English** | [简体中文](../zhcn/10_ts2cpp_v2_gdclass_guide.md)

Beyond compiling standalone pure-math files (`*.aot.ts`) into multi-core kernels (covered in [Chapter 06: Performance, `defineStruct` & `ts2cpp` AOT](./06_performance_and_aot.md)), GodotTSX includes **`TS2CPP v2` — an IL2CPP-class hybrid compiler for full gameplay architectures**.

When `--gdclass-aot` is enabled (optional on Windows / Android exports, and **enabled by default on HarmonyOS NEXT native exports**), the build pipeline inspects your entire TypeScript project with the TypeScript `TypeChecker`:
- **100% statically typed `@gdclass` components and cross-file helper modules free of `any` or dynamic reflection** are automatically transpiled into **C++20** and linked directly into the native runtime binary (`.dll` / `.so`) as stripped machine code;
- **Scripts using dynamic JavaScript features** (`any`, untyped `JSON.parse` indexing, dynamic third-party `npm` libraries) require zero project restructuring — they automatically fall back to encrypted bytecode (`.v8bc` / `JSVM` code cache). **Native C++20 classes and bytecode classes coexist seamlessly in the same scene and remain overridable by live `HotUpdate` patches.**

---

## 1. Defense-in-Depth Against AI-Era Reverse Engineering

Even when plaintext JS is compiled into bytecode, reverse-engineering agents can often reconstruct game logic if readable engine class/method strings or contiguous function layouts remain exposed. `TS2CPP v2` eliminates semantic recovery cues across four physical layers:

1. **Direct Compilation to Native C++20 Machine Code**: Eligible `@gdclass` scripts produce zero JS bytecode, compiling directly to optimized `x86_64` / `ARM64` native instructions with zero GC allocations.
2. **`.rdata`-Zero Plaintext Engine Strings & Per-Build Shuffled Bare `ptrcall` Slots**: Generated C++ never resolves methods by plaintext names at call sites. Instead, it invokes bare `GDExtensionMethodBindPtr` slots indexed through a per-package cryptographically shuffled table (`engine_ptrcall.hpp`), while ClassDB registration strings are XOR-encrypted at compile time (leaving zero plaintext engine method names in `.rdata`).
3. **Multi-TU Sharding & Physical Linker Function Interleaving**: Generated C++ methods are sharded across multiple translation units and physically interleaved across tens of thousands of runtime functions in `.text` via MSVC `/Gy` + `/ORDER` (Windows) and LLVM Clang `--symbol-ordering-file` (Android / HarmonyOS NEXT), eliminating any contiguous "business logic address block".
4. **Live `HotUpdate` Escape Hatch**: Runtime instantiation checks an atomic hot-update override gate — if an online `.jse` patch delivers a newer version of an AOT-compiled class, nodes seamlessly switch to the patched bytecode implementation without shipping a new native binary.

---

## 2. Supported Strongly-Typed TypeScript Matrix

Follow these typing conventions in everyday gameplay code to achieve **100% automatic C++20 machine-code promotion**:

| Construct | ✅ Promoted Directly to C++20 Machine Code | ❌ Falls Back to Encrypted Bytecode |
| :--- | :--- | :--- |
| **Type Annotations** | Explicit types on all fields, parameters, return types, and empty collections (`hp: number = 100`, `targets: Node3D[] = []`) | Explicit or implicit `any` / `unknown`, untyped `const arr = []`, dynamic property indexing `obj[key]` |
| **`@gdclass` Components** | `extends GodotBehaviour<T>`, `@gdexport` fields, `_ready` / `_process` / `_physics_process` / `_input`, typed methods | Custom stateful JS `constructor` side effects, runtime `prototype` mutation, `eval` / `new Function` |
| **Cross-File Helper Modules** | Cross-file `import` of typed `enum`, top-level `const` primitives, typed `export function`, and **plain data/state `export class` (mapped to zero-GC `std::shared_ptr<T>`)** | Dynamic reflection `npm` libraries, anonymous untyped `export default` literals |
| **Generic Containers** | `Array<T>` (`push`/`pop`/`length`/indexing/`for...of`), `Map<K, V>` (`set`/`has`/`delete`/`clear`/`size` & **`map.get(k) ?? fallback`**), `Set<T>` (`add`/`has`/`delete`/`clear`/`size`) | `WeakMap`, `Proxy`, `Reflect`, `Object.keys/entries` over arbitrary dictionaries |
| **Godot Value Types & Singletons** | `Vector2` / `Vector3` / `Color` constructors, static constants (`ZERO`/`ONE`/`UP`), full geometric methods (`add`/`sub`/`lerp`/`dot`/`cross`/`distanceTo`/`normalized`); `Time`, `Input`, `Engine` static calls | Mixing engine handles inside untyped object literal bags |
| **Control Flow** | `if / else`, ternary `?:`, `for`, `for...of`, `while`, `do...while`, `switch / case`, `Math.*` | Closures mutating captured outer locals, `async / await` state machines |

---

## 3. End-to-End Strongly-Typed Cross-Module Example

### 3.1 Cross-File Data Class, Enum & Helper Function (`scripts/combat/CombatTypes.ts`)
```ts
export enum ElementType {
  Physical = 0,
  Fire = 1,
  Ice = 2,
}

export const MAX_COMBO_STACKS: number = 5;

// Strongly-typed helper class: compiled to C++20 struct + std::shared_ptr with zero V8 heap allocation
export class BuffState {
  id: number = 0;
  remainSec: number = 0;
  multiplier: number = 1.0;

  constructor(id: number, remainSec: number, multiplier: number) {
    this.id = id;
    this.remainSec = remainSec;
    this.multiplier = multiplier;
  }

  tick(dt: number): boolean {
    this.remainSec -= dt;
    return this.remainSec > 0;
  }
}

export function calcElementMultiplier(elem: ElementType, stacks: number): number {
  switch (elem) {
    case ElementType.Fire:
      return 1.0 + Math.min(stacks, MAX_COMBO_STACKS) * 0.15;
    case ElementType.Ice:
      return 1.0 + Math.min(stacks, MAX_COMBO_STACKS) * 0.1;
    default:
      return 1.0;
  }
}
```

### 3.2 Scene-Attached `@gdclass` Component (`scripts/combat/HeroCombatController.ts`)
```ts
import { GodotBehaviour, Node3D, Vector3, Input, gdclass, gdexport } from "godottsx/godot";
import { BuffState, ElementType, calcElementMultiplier } from "./CombatTypes";

@gdclass({ name: "HeroCombatController", base: "Node3D" })
export class HeroCombatController extends GodotBehaviour<Node3D> {
  @gdexport({ type: "float", min: 1, max: 500, step: 1 })
  moveSpeed: number = 12.0;

  private cooldowns: Map<number, number> = new Map<number, number>();
  private activeBuffs: BuffState[] = [];
  private comboCount: number = 0;

  _ready(): void {
    this.cooldowns.set(1, 0.0);
    this.activeBuffs.push(new BuffState(101, 10.0, 1.25));
  }

  _process(delta: number): void {
    // 1. Map lookup with `??` default unboxes directly to a native C++ primitive value
    const cdLeft: number = this.cooldowns.get(1) ?? 0.0;
    if (cdLeft > 0.0) {
      this.cooldowns.set(1, Math.max(0.0, cdLeft - delta));
    }

    // 2. Iterate over cross-file C++20 helper class instances
    for (const buff of this.activeBuffs) {
      if (buff.tick(delta)) {
        const bonus: number = calcElementMultiplier(ElementType.Fire, this.comboCount) * buff.multiplier;
        void bonus;
      }
    }

    // 3. Input singleton & zero-allocation Vector3 translation
    if (Input.isActionPressed("ui_right")) {
      const pos: Vector3 = this.owner.position;
      this.owner.position = pos.add(new Vector3(this.moveSpeed * delta, 0, 0));
    }
  }
}
```

---

## 4. Raising Machine-Code Coverage via `aot-dynamic-audit.md`

Every release export with `--gdclass-aot` (or `prepare-ohos`) automatically writes two audit reports under `.godottsx/`:

- `.godottsx/aot-dynamic-audit.md` (human-readable Markdown audit report)
- `.godottsx/aot-audit-report.json` (machine-readable CI JSON report)

The report highlights:
1. **Project-Wide Line-of-Code (LOC) Native Machine-Code Coverage %** across all `@gdclass` components and helper modules;
2. **Quick-Win Rewrite Priority Table**: ranks large core gameplay files that fell back to bytecode due to just 1–2 minor dynamic constructs (such as an unannotated empty array or a local `any`), with exact file paths, line numbers, and concrete rewrite hints.

---

Previous: [FAQ & CLI Command Reference](./09_faq_and_cli.md) ｜ Related: [Multi-Platform Packaging, Trimming & Hot-Update](./08_build_and_hotupdate.md) ｜ Home: [Documentation Index](./README.md)
