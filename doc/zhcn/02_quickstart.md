# 快速开始（Hello World）

[English](../en/02_quickstart.md) | **简体中文**

完成[安装与项目初始化](./01_install.md)后，只需三步即可在 Godot 场景中运行你的第一个 TypeScript 组件。

---

## 第一步：创建 TypeScript 组件脚本

你可以通过以下任一方式创建脚本：

### 方式 A：在 Godot 编辑器内右键新建
1. 在编辑器左下角 **文件系统 (FileSystem)** 面板右键点击 `scripts` 目录，选择 **新建 -> 脚本 (New Script)**。
2. 在弹窗中将 **语言 (Language)** 选择为 **`GodotTSX`**，路径填写 `res://scripts/HelloSpinner.ts`，点击 **创建**。

### 方式 B：使用命令行脚手架生成
```bash
npm run godottsx -- new-script --project E:/my_godot_game --name HelloSpinner --base Node3D --dir scripts
```

打开生成的 `scripts/HelloSpinner.ts`，编写如下代码：

```ts
import { GodotBehaviour, Node3D, Vector3, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "HelloSpinner", base: "Node3D" })
export class HelloSpinner extends GodotBehaviour<Node3D> {
  // 导出属性到 Godot Inspector 面板，支持可视化调节
  @gdexport({ type: "float", min: 0, max: 10, step: 0.1 })
  rotateSpeed = 1.5;

  @gdexport("string")
  greeting = "Hello from GodotTSX TypeScript!";

  // 节点进入场景树就绪时调用一次（对应 GDScript 的 _ready）
  _ready(): void {
    console.log(this.greeting);
    this.owner.position = new Vector3(0, 1, 0);
  }

  // 每渲染帧调用（对应 GDScript 的 _process）
  _process(delta: number): void {
    this.owner.rotateY(this.rotateSpeed * delta);
  }
}
```

---

## 第二步：编译脚本并开启自动监听

在开发阶段，开启 `bundle --watch` 增量监听（如果在编辑器启用了 `GodotTSX Studio` 面板的“保存自动增量打包”，也可以直接在面板勾选开启）：

```bash
npm run godottsx -- bundle --project E:/my_godot_game --sourcemap --watch
```

每次在 VS Code 中修改并保存 `.ts` 文件，编译器只会在数毫秒内重编发生变更的单个文件。

---

## 第三步：挂载到节点并运行场景

1. 在 Godot 编辑器中新建一个 3D 场景，添加根节点 `Node3D`，并在其下放一个 `MeshInstance3D`（例如新建一个 `BoxMesh` 方便观察旋转）和 `Camera3D`。
2. 将 `res://scripts/HelloSpinner.ts` 直接拖拽到 `MeshInstance3D`（或根 `Node3D`）右侧 **检查器 (Inspector)** 底部的 **`Script`** 槽位上。
3. 此时 Inspector 面板上会立即显示出 `rotateSpeed` 滑条与 `greeting` 输入框，可直接修改数值。
4. 按 **`F5`**（或运行当前场景 **`F6`**），即可看到方块平滑旋转，同时在底部输出面板打印：
   ```text
   Hello from GodotTSX TypeScript!
   ```

---

上一篇：[安装与项目初始化](./01_install.md) ｜ 下一篇：[组件声明、属性导出与信号](./03_component_and_lifecycle.md)
