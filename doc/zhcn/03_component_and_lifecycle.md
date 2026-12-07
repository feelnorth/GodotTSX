# 组件声明、属性导出与信号

JsBradge 提供了一套贴合 Godot 原生工作流的 TypeScript 装饰器，用于将脚本类与场景节点绑定、暴露编辑器属性、声明自定义信号以及扩展编辑器工具。

---

## 1. 组件声明与生命周期（`@gdclass`）

所有需要直接挂载到 Godot 节点上的脚本类，均继承自泛型基类 `GodotBehaviour<TNode>` 并标注 `@gdclass`：

```ts
import { CharacterBody2D, GodotBehaviour, InputEvent, gdclass } from "jsbradge/godot";

@gdclass({ name: "PlayerActor", base: "CharacterBody2D" })
export class PlayerActor extends GodotBehaviour<CharacterBody2D> {
  Start(): void {
    // 通过 this.owner 访问所挂载的强类型 Godot 节点实例
    console.log("Node name:", this.owner.getName());
  }

  Update(delta: number): void {
    void delta;
  }

  PhysicsUpdate(fixedDelta: number): void {
    void fixedDelta;
    this.owner.moveAndSlide();
  }

  OnInput(event: InputEvent): void {
    void event;
  }

  OnDestroy(): void {
    // 节点退出场景树或销毁时触发清理逻辑
  }
}
```

### 生命周期映射表

| TypeScript 方法 | 对应 Godot 原生回调 | 触发时机与说明 |
| :--- | :--- | :--- |
| `Start()` | `_ready()` | 节点及其子节点进入场景树就绪后触发一次；此时 `@gdexport` 属性已注入完毕 |
| `Update(delta: number)` | `_process(delta)` | 每个渲染帧触发 |
| `PhysicsUpdate(delta: number)` | `_physics_process(delta)` | 每个固定物理步长触发 |
| `OnInput(event: InputEvent)` | `_input(event)` | 收到输入事件时触发 |
| `OnDestroy()` | `_exit_tree()` / 销毁 | 节点离开场景树或实例释放时触发 |

> [!TIP]
> **按需注册机制**：运行时只会为脚本类中**实际定义了**的生命周期方法向引擎申请回调。如果一个静态道具组件只写了 `Start()` 而未定义 `Update()`，它在运行期不会产生任何每帧空转调度开销。

---

## 2. 导出属性到检查器（`@gdexport`）

使用 `@gdexport` 可将类成员属性直接暴露到 Godot 编辑器的 **Inspector** 面板中，策划或美术在编辑器中调整的数值会在 `Start()` 执行前自动注入实例。

```ts
import { Color, GodotBehaviour, Node2D, NodePath, Vector2, gdclass, gdexport } from "jsbradge/godot";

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
import { Area3D, GodotBehaviour, Node3D, gdclass, gdsignal } from "jsbradge/godot";

@gdclass({ name: "HealthComponent", base: "Node3D" })
@gdsignal("healthChanged", ["current:int", "max:int"])
@gdsignal("died", ["killerName:string"])
export class HealthComponent extends GodotBehaviour<Node3D> {
  private hp = 100;

  Start(): void {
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
import { GodotBehaviour, Node2D, gdclass, gdexport, gdtool } from "jsbradge/godot";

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
import { GodotTsEditorPlugin, registerEditorPlugin, type GodotTsEditorHostBridge } from "jsbradge/godot";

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
