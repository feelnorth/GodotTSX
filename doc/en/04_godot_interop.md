# Godot API Interop & Ecosystem

**English** | [简体中文](../zhcn/04_godot_interop.md)

This chapter covers calling Godot engine classes, global singletons, and built-in math value types from TypeScript, along with cross-language object ownership rules and `npm` package compatibility.

---

## 1. Imports & Naming Conventions

All public Godot classes, global singletons, enums, and built-in value types are imported from `"godottsx/godot"` (or `"godottsx"`):

- **Class & Enum Names**: Identical to the official Godot documentation in `PascalCase` (`Node3D`, `CharacterBody2D`, `RigidBody3D`, `FileAccess`).
- **Methods & Properties**: Automatically mapped from Godot's `snake_case` to idiomatic TypeScript `camelCase`:
  - `node.get_global_position()` -> `node.getGlobalPosition()` (or property `node.globalPosition`)
  - `body.move_and_slide()` -> `body.moveAndSlide()`
  - `Input.is_action_pressed("jump")` -> `Input.isActionPressed("jump")`

---

## 2. Spawning Nodes, Calling Singletons & Loading Resources

```ts
import {
  Engine,
  GodotBehaviour,
  Input,
  MeshInstance3D,
  Node3D,
  PackedScene,
  ResourceLoader,
  Time,
  Vector3,
  gdclass,
} from "godottsx/godot";

@gdclass({ name: "SpawnerExample", base: "Node3D" })
export class SpawnerExample extends GodotBehaviour<Node3D> {
  _ready(): void {
    // 1. Global engine singletons
    console.log("Configured physics tick rate:", Engine.getPhysicsTicksPerSecond());
    console.log("Uptime (ms):", Time.getTicksMsec());

    // 2. Dynamically construct native nodes and attach to the scene tree
    const marker = new MeshInstance3D();
    marker.setName("DynamicMarker");
    marker.position = new Vector3(2, 0, -4);
    this.owner.addChild(marker);

    // 3. Load and instantiate a PackedScene prefab
    const res = ResourceLoader.load("res://scenes/Enemy.tscn");
    if (res) {
      const scene = res as PackedScene;
      const instance = scene.instantiate() as Node3D;
      this.owner.addChild(instance);
    }
  }

  _process(delta: number): void {
    if (Input.isActionJustPressed("ui_accept")) {
      console.log("Confirm pressed, frame delta:", delta);
    }
  }
}
```

---

## 3. Immutable Built-In Math Value Types

`Vector2`, `Vector3`, `Vector4`, `Quaternion`, `Basis`, `Transform2D`, `Transform3D`, `Rect2`, `AABB`, and `Color` expose immutable chainable operators in TypeScript, preventing accidental in-place mutation bugs:

```ts
import { Vector2, Vector3 } from "godottsx/godot";

// Frozen read-only constants
const up = Vector3.UP;       // (0, 1, 0)
const zero = Vector2.ZERO;   // (0, 0)

// Chainable vector arithmetic
const a = new Vector3(1, 2, 3);
const b = new Vector3(4, 6, 3);
const dir = b.sub(a).normalized();
const next = a.add(dir.scale(5.0));
const dist = a.distanceTo(b);
const dotVal = a.dot(b);
```

> [!NOTE]
> Chaining `new Vector3(...)` inside functions and loops **does not cause GC pressure** — GodotTSX's static escape analyzer automatically scalarizes non-escaping local vector math into stack floating-point operations at build time. See [Performance, `defineStruct` & `ts2cpp` AOT](./06_performance_and_aot.md).

---

## 4. Object Ownership & Memory Safety

Godot objects fall into two ownership categories, matching GDScript and C# conventions:

1. **Reference-Counted Objects (`RefCounted` subclasses such as `Resource`, `Material`, `Mesh`, `FileAccess`, `PacketPeer`)**
   - Automatically bound to TypeScript garbage collection. Once no JS variable references the wrapper, its native reference count is decremented at a safe point with **no manual disposal needed**.
2. **Manually / Scene-Tree Owned Objects (`Node` and non-refcounted `Object` subclasses)**
   - A `Node` added to the scene tree via `addChild` is owned by its parent node. Destroy it explicitly with `node.queueFree()` (recommended) or `node.free()`.
   - If the underlying C++ node has already been destroyed by the engine and stale TypeScript code attempts to call a method on it, the runtime safely intercepts the call and throws a clear diagnostic error — **never causing a dangling-pointer crash or memory access violation**.

---

## 5. Third-Party `npm` Packages

Any standard ECMAScript `npm` package (that does not depend on Node.js-only native modules like `fs` / `net` / `child_process` or browser DOM globals like `document`) can be imported directly:

```ts
import { encodePacket } from "tiny-packet-codec";
```

The bundler automatically resolves and packs required `node_modules` dependencies across desktop V8, mobile, HarmonyOS NEXT, and mini-game hot-update builds. For file I/O and networking, use Godot's cross-platform `FileAccess`, `HTTPRequest`, and `WebSocketPeer` APIs.

---

Previous: [Components, Inspector Exports & Signals](./03_component_and_lifecycle.md) ｜ Next: [Breakpoint Debugging & Hot Module Replacement](./05_debugging_and_hmr.md)
