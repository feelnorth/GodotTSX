# 组件声明、属性导出与信号

[English](../en/03_component_and_lifecycle.md) | **简体中文**

GodotTSX 提供了一套贴合 Godot 原生工作流的 TypeScript 装饰器，用于将脚本类与场景节点绑定、暴露编辑器属性、声明自定义信号以及扩展编辑器工具。

---

## 1. 组件声明与生命周期（`@gdclass`）

所有需要直接挂载到 Godot 节点上的脚本类，均继承自泛型基类 `GodotBehaviour<TNode>` 并标注 `@gdclass`：

```ts
import { CharacterBody2D, GodotBehaviour, InputEvent, NOTIFICATION_PREDELETE, gdclass } from "godottsx/godot";

@gdclass({ name: "PlayerActor", base: "CharacterBody2D" })
export class PlayerActor extends GodotBehaviour<CharacterBody2D> {
  _ready(): void {
    // 通过 this.owner 访问所挂载的强类型 Godot 节点实例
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
    // 对象即将释放，可以在这里清理脚本持有的资源
  }
}
```

### 生命周期映射表

| Godot 方法 | 触发时机 |
| :--- | :--- |
| `_ready()` | 节点和子节点就绪，导出属性已注入 |
| `_process(delta: number)` | 每个渲染帧 |
| `_physics_process(delta: number)` | 每次固定物理步 |
| `_input(event: InputEvent)` | 引擎传入原生输入事件 |
| `_exit_tree()` | 节点离开场景树，包括 `remove_child()` |
| `_notification(what: number)` | 引擎发给节点的通知，包括处理帧通知及释放前的 `NOTIFICATION_PREDELETE`。定义后，每次通知都会进入脚本 |

可先用 `this.$("Player")`、`getNode()` 或 `getParent()` 找到节点，再调用 `this.getScriptInstance(node, Player)` 取得挂载的脚本实例。`this.context.setTimeout(fn, ms)` 和 `this.wait(seconds)` 跟随实例清理。重复触发可使用 Godot 的 Timer 节点并通过 `this.listenSignal(timer, "timeout", callback)` 监听。

无显式 `manifest` 的组件可将 `start`、`update`、`physicsUpdate`、`input`、`dispose` 和 `FixedUpdate` 用作普通方法，供 GDScript 或信号调用。

`OnPropertyChanged(name, value)` 在已注册实例收到引擎属性写入后调用，此时字段已更新。脚本内直接赋值和注册前的场景属性注入均跳过此回调。`OnReload()` 在重载事务恢复实例时调用。碰撞事件使用 Area2D 或 Area3D 的信号，可在编辑器连接，也可调用 `this.listenSignal(area, "body_entered", callback)`。

> [!TIP]
> **按需注册机制**：运行时只会为脚本类中**实际定义了**的生命周期方法向引擎申请回调。如果一个静态道具组件只写了 `_ready()` 而未定义 `_process()`，它在运行期不会产生任何每帧空转调度开销。

---

## 2. 导出属性到检查器（`@gdexport`）

使用 `@gdexport` 可将类成员属性直接暴露到 Godot 编辑器的 **Inspector** 面板中，策划或美术在编辑器中调整的数值会在 `_ready()` 执行前自动注入实例。

```ts
import { Color, GodotBehaviour, Node2D, NodePath, Vector2, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "WeaponConfigDemo", base: "Node2D" })
export class WeaponConfigDemo extends GodotBehaviour<Node2D> {
  // 1. 基础标量类型
  @gdexport("int")
  ammoCapacity = 30;

  @gdexport("bool")
  autoReload = true;

  @gdexport("string")
  weaponTitle = "Plasma Rifle";

  // 2. 带范围滑条的浮点数
  @gdexport({ type: "float", min: 0.05, max: 5.0, step: 0.05 })
  fireInterval = 0.2;

  // 3. 下拉枚举菜单
  @gdexport({ type: "int", hint: "enum", hintString: "Single,Burst,Auto" })
  fireMode = 0;

  // 4. 多行文本与文件路径选择框
  @gdexport({ type: "string", hint: "multiline" })
  description = "";

  @gdexport({ type: "string", hint: "file", hintString: "*.json" })
  configJsonPath = "";

  // 5. Godot 内置数学值类型
  @gdexport("Vector2")
  muzzleOffset = new Vector2(24, -6);

  @gdexport("Color")
  muzzleFlashColor = new Color(1, 0.85, 0.3, 1);

  // 6. 节点路径与资源引用（支持在 Inspector 中直接拖入 PackedScene / Texture2D 等资源）
  @gdexport("NodePath")
  aimTargetPath: NodePath | string = "";

  @gdexport("PackedScene")
  bulletPrefab: unknown = null;
}
```

---

## 3. 自定义信号与事件监听（`@gdsignal`）

通过 `@gdsignal` 声明的信号会出现在 Godot 编辑器的 **节点 (Node) -> 信号 (Signals)** 面板中，既支持编辑器可视化连线，也支持在代码中发射与监听：

```ts
import { Area3D, GodotBehaviour, Node3D, gdclass, gdsignal } from "godottsx/godot";

@gdclass({ name: "HealthComponent", base: "Node3D" })
@gdsignal("healthChanged", ["current:int", "max:int"])
@gdsignal("died", ["killerName:string"])
export class HealthComponent extends GodotBehaviour<Node3D> {
  private hp = 100;

  _ready(): void {
    // 监听引擎原生节点的信号（如 Area3D 的 bodyEntered）
    const hitbox = this.owner.getNodeOrNull("Hitbox") as Area3D | null;
    if (hitbox) {
      hitbox.connect("body_entered", (body: Node3D) => {
        this.applyDamage(25, body.getName());
      });
    }
  }

  applyDamage(amount: number, sourceName: string): void {
    this.hp = Math.max(0, this.hp - amount);
    // 发射自定义信号
    this.emitSignal("healthChanged", this.hp, 100);
    if (this.hp === 0) {
      this.emitSignal("died", sourceName);
    }
  }
}
```

---

## 4. 编辑器内实时脚本（`@gdtool`）与编辑器插件

### 4.1 `@gdtool` 实时预览脚本
与 GDScript 的 `@tool` 类似，在组件类上添加 `@gdtool` 后，该脚本可在 Godot 编辑器视口内直接运行，并可通过 `OnPropertyChanged` 实时响应 Inspector 参数修改：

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

### 4.2 使用 TypeScript 扩展编辑器菜单/面板
继承 `GodotTsEditorPlugin` 并调用 `registerEditorPlugin` 即可用 TypeScript 编写编辑器辅助工具：

```ts
import { GodotTsEditorPlugin, registerEditorPlugin, type GodotTsEditorHostBridge } from "godottsx/godot";

class SceneCheckPlugin extends GodotTsEditorPlugin {
  onEnterTree(host: GodotTsEditorHostBridge): void {
    super.onEnterTree(host);
    host.addToolMenuItem?.("校验当前选中节点", () => {
      const selected = host.getSelectedNodes?.() ?? [];
      console.log("当前选中节点数量：", selected.length);
    });
  }
}

registerEditorPlugin("SceneCheckPlugin", SceneCheckPlugin);
```

---

上一篇：[快速开始（Hello World）](./02_quickstart.md) ｜ 下一篇：[Godot API 互操作与生态](./04_godot_interop.md)
