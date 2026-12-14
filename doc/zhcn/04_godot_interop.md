# Godot API 互操作与生态

[English](../en/04_godot_interop.md) | **简体中文**

本文介绍如何在 TypeScript 中调用 Godot 引擎类、全局单例、内置数学值类型，以及跨语言对象生命周期的注意事项。

---

## 1. 导入与命名映射规则

所有 Godot 引擎公开的原生类、全局单例、枚举以及内置数学类型均统一从 `"godottsx/godot"`（或 `"godottsx"`）导入。

- **类名与枚举**：与 Godot 官方文档完全一致，采用 `PascalCase`（如 `Node3D`、`CharacterBody2D`、`RigidBody3D`、`FileAccess`）。
- **方法名与属性名**：自动由 Godot 的 `snake_case` 映射为符合 TypeScript 习惯的 `camelCase`：
  - `node.get_global_position()` -> `node.getGlobalPosition()`（或直接读写属性 `node.globalPosition`）
  - `body.move_and_slide()` -> `body.moveAndSlide()`
  - `Input.is_action_pressed("jump")` -> `Input.isActionPressed("jump")`

---

## 2. 创建节点、调用单例与加载资源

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
    // 1. 调用全局单例
    console.log("当前物理帧率配置:", Engine.getPhysicsTicksPerSecond());
    console.log("启动毫秒时间戳:", Time.getTicksMsec());

    // 2. 代码动态创建原生节点并挂入场景树
    const marker = new MeshInstance3D();
    marker.setName("DynamicMarker");
    marker.position = new Vector3(2, 0, -4);
    this.owner.addChild(marker);

    // 3. 加载并实例化 PackedScene 预制体
    const res = ResourceLoader.load("res://scenes/Enemy.tscn");
    if (res) {
      const scene = res as PackedScene;
      const instance = scene.instantiate() as Node3D;
      this.owner.addChild(instance);
    }
  }

  _process(delta: number): void {
    if (Input.isActionJustPressed("ui_accept")) {
      console.log("空格/确认键按下，帧间隔:", delta);
    }
  }
}
```

---

## 3. 内置值类型（Value Types）操作

`Vector2`、`Vector3`、`Vector4`、`Quaternion`、`Basis`、`Transform2D`、`Transform3D`、`Rect2`、`AABB`、`Color` 等类型在 TypeScript 中提供完整的不可变算子方法（避免无意原地篡改坐标引发状态污染）：

```ts
import { Vector2, Vector3 } from "godottsx/godot";

// 常用静态常量（已冻结只读）
const up = Vector3.UP;       // (0, 1, 0)
const zero = Vector2.ZERO;   // (0, 0)

// 链式向量运算
const a = new Vector3(1, 2, 3);
const b = new Vector3(4, 6, 3);
const dir = b.sub(a).normalized();
const next = a.add(dir.scale(5.0));
const dist = a.distanceTo(b);
const dotVal = a.dot(b);
```

> [!NOTE]
> 在函数和循环内部像上面这样使用链式运算时，**无需担心 `new Vector3` 产生垃圾回收（GC）开销**——GodotTSX 编译器会在构建期自动将不逃逸的局部向量运算拆解为纯浮点数寄存器计算，详见[性能优化指南](./06_performance_and_aot.md)。

---

## 4. 对象生命周期与内存管理规则

Godot 引擎对象分为两大类，与 TypeScript GC 的协作规则与 GDScript / C# 一致：

1. **引用计数对象（继承自 `RefCounted`，如 `Resource`、`Material`、`Mesh`、`FileAccess`、`PacketPeer`）**
   - 由 GodotTSX 自动绑定引用计数；当 TypeScript 中没有任何变量引用该包装对象后，会在安全点自动释放引用计数，**无需手动销毁**。
2. **手动/场景树管理对象（继承自 `Node` 或非引用计数 `Object`）**
   - 已通过 `addChild` 挂入场景树的 `Node`，生命周期归父节点与场景树管理；需要移除并销毁节点时，请显式调用 `node.queueFree()`（推荐）或 `node.free()`。
   - 一旦底层 C++ 节点已被引擎销毁，若脚本仍持有旧的 JS 引用并尝试调用其方法，运行时会安全拦截并抛出明确的已销毁诊断错误，**绝不会触发野指针崩溃（悬垂指针内存访问违例）**。

---

## 5. 使用 npm 生态包

任何纯 ECMAScript 规范的第三方 `npm` 库（不强依赖 Node.js 专属底层模块如 `fs`/`net`/`child_process` 或浏览器 DOM `document`），均可直接 `import` 使用：

```ts
// 例如安装并引入轻量状态机、数学库或协议编解码库
import { encodePacket } from "tiny-packet-codec";
```

无论是在开发模式、Windows/Android 独立包还是微信/抖音小游戏热更包中，打包器均会自动解析并合并所需的 `node_modules` 依赖。

---

上一篇：[组件声明、属性导出与信号](./03_component_and_lifecycle.md) ｜ 下一篇：[断点调试与热重载（HMR）](./05_debugging_and_hmr.md)
