# Components, Inspector Exports & Signals

**English** | [简体中文](../zhcn/03_component_and_lifecycle.md)

GodotTSX provides TypeScript decorators aligned directly with Godot's native workflow for binding classes to scene nodes, exposing Inspector properties, declaring custom signals, and authoring live editor tools.

---

## 1. Component Declaration & Lifecycle (`@gdclass`)

Every script attached directly to a Godot scene node extends `GodotBehaviour<TNode>` and carries the `@gdclass` decorator:

```ts
import { CharacterBody2D, GodotBehaviour, InputEvent, NOTIFICATION_PREDELETE, gdclass } from "godottsx/godot";

@gdclass({ name: "PlayerActor", base: "CharacterBody2D" })
export class PlayerActor extends GodotBehaviour<CharacterBody2D> {
  _ready(): void {
    // Access the strongly-typed host Godot node via `this.owner`
    console.log("Node name:", this.owner.getName());
  }

  _process(delta: number): void {
    void delta;
  }

  _physics_process(fixedDelta: number): void {
    void fixedDelta;
    this.owner.moveAndSlide();
  }

  _input(event: InputEvent): void {
    void event;
  }

  _notification(what: number): void {
    if (what !== NOTIFICATION_PREDELETE) return;
    // Final teardown hook before the underlying object is destroyed
  }
}
```

### Lifecycle Hook Reference

| Godot Method | When It Fires |
| :--- | :--- |
| `_ready()` | Node and its children have entered the tree; `@gdexport` properties are already injected |
| `_process(delta: number)` | Every rendered frame |
| `_physics_process(delta: number)` | Every fixed physics tick |
| `_input(event: InputEvent)` | Native engine input events |
| `_exit_tree()` | Node leaves the scene tree (including `remove_child()`) |
| `_notification(what: number)` | Engine notifications sent to the node, including `NOTIFICATION_PREDELETE` |

Use `this.$("Player")`, `this.owner.getNode(...)`, or `this.owner.getParent()` to locate another node, then call `this.getScriptInstance(node, Player)` to obtain its typed TypeScript component instance. Instance-scoped timers created via `this.context.setTimeout(fn, ms)` and `this.wait(seconds)` are automatically cancelled when the instance is cleaned up. For recurring intervals, attach a Godot `Timer` node and subscribe with `this.listenSignal(timer, "timeout", callback)`.

`OnPropertyChanged(name, value)` fires when a registered live instance receives a property write from the engine or Inspector (direct assignments inside TypeScript and pre-ready initial scene injection bypass this callback). `OnReload()` fires after a hot-reload transaction restores an active instance.

> [!TIP]
> **Zero-Idle Hook Subscription**: GodotTSX only registers per-frame callbacks with Godot for lifecycle methods **actually defined** on your class. A prop component that defines `_ready()` without `_process()` incurs zero per-frame dispatch overhead at runtime.

---

## 2. Exposing Properties to the Inspector (`@gdexport`)

`@gdexport` exposes class properties directly in the Godot **Inspector** dock. Values configured in `.tscn` scenes are injected automatically before `_ready()` executes:

```ts
import { Color, GodotBehaviour, Node2D, NodePath, Vector2, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "WeaponConfigDemo", base: "Node2D" })
export class WeaponConfigDemo extends GodotBehaviour<Node2D> {
  // 1. Scalar primitives
  @gdexport("int")
  ammoCapacity = 30;

  @gdexport("bool")
  autoReload = true;

  @gdexport("string")
  weaponTitle = "Plasma Rifle";

  // 2. Float with Inspector range slider
  @gdexport({ type: "float", min: 0.05, max: 5.0, step: 0.05 })
  fireInterval = 0.2;

  // 3. Dropdown enum selector
  @gdexport({ type: "int", hint: "enum", hintString: "Single,Burst,Auto" })
  fireMode = 0;

  // 4. Multiline text & file picker dialog
  @gdexport({ type: "string", hint: "multiline" })
  description = "";

  @gdexport({ type: "string", hint: "file", hintString: "*.json" })
  configJsonPath = "";

  // 5. Built-in Godot math value types
  @gdexport("Vector2")
  muzzleOffset = new Vector2(24, -6);

  @gdexport("Color")
  muzzleFlashColor = new Color(1, 0.85, 0.3, 1);

  // 6. NodePath & Resource references (drag PackedScene / Texture2D directly into the Inspector)
  @gdexport("NodePath")
  aimTargetPath: NodePath | string = "";

  @gdexport("PackedScene")
  bulletPrefab: unknown = null;
}
```

---

## 3. Custom Signals & Event Subscription (`@gdsignal`)

Signals declared with `@gdsignal` appear in Godot's **Node -> Signals** dock for visual wiring and can also be emitted or connected in code:

```ts
import { Area3D, GodotBehaviour, Node3D, gdclass, gdsignal } from "godottsx/godot";

@gdclass({ name: "HealthComponent", base: "Node3D" })
@gdsignal("healthChanged", ["current:int", "max:int"])
@gdsignal("died", ["killerName:string"])
export class HealthComponent extends GodotBehaviour<Node3D> {
  private hp = 100;

  _ready(): void {
    // Connect to a native Godot node signal (e.g. Area3D body_entered)
    const hitbox = this.owner.getNodeOrNull("Hitbox") as Area3D | null;
    if (hitbox) {
      hitbox.connect("body_entered", (body: Node3D) => {
        this.applyDamage(25, body.getName());
      });
    }
  }

  applyDamage(amount: number, sourceName: string): void {
    this.hp = Math.max(0, this.hp - amount);
    this.emitSignal("healthChanged", this.hp, 100);
    if (this.hp === 0) {
      this.emitSignal("died", sourceName);
    }
  }
}
```

---

## 4. Live In-Editor Scripts (`@gdtool`) & Editor Plugins

### 4.1 `@gdtool` Viewport Preview Scripts
Adding `@gdtool` (analogous to GDScript's `@tool`) runs the component inside the Godot Editor viewport and invokes `OnPropertyChanged` whenever you tweak exported fields in the Inspector:

```ts
import { GodotBehaviour, Node2D, gdclass, gdexport, gdtool } from "godottsx/godot";

@gdtool
@gdclass({ name: "CircleGizmoPreview", base: "Node2D" })
export class CircleGizmoPreview extends GodotBehaviour<Node2D> {
  @gdexport({ type: "float", min: 10, max: 500 })
  radius = 64;

  OnPropertyChanged(propertyName: string, value: unknown): void {
    console.log("Inspector changed:", propertyName, value);
    this.owner.queueRedraw();
  }
}
```

### 4.2 Extending Godot Editor Menus in TypeScript
Subclass `GodotTsEditorPlugin` and call `registerEditorPlugin` to add custom tool menu items or editor helpers in TypeScript:

```ts
import { GodotTsEditorPlugin, registerEditorPlugin, type GodotTsEditorHostBridge } from "godottsx/godot";

class SceneCheckPlugin extends GodotTsEditorPlugin {
  onEnterTree(host: GodotTsEditorHostBridge): void {
    super.onEnterTree(host);
    host.addToolMenuItem?.("Validate Selected Nodes", () => {
      const selected = host.getSelectedNodes?.() ?? [];
      console.log("Selected node count:", selected.length);
    });
  }
}

registerEditorPlugin("SceneCheckPlugin", SceneCheckPlugin);
```

---

Previous: [Quickstart — Hello World](./02_quickstart.md) ｜ Next: [Godot API Interop & Ecosystem](./04_godot_interop.md)
