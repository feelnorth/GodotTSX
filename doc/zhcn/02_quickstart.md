# 快速开始（Hello World）

[English](../en/02_quickstart.md) | **简体中文**

完成[安装与项目初始化](./01_install.md)后，只需三步即可在 Godot 场景中运行第一个 TypeScript 组件。独立工具链在项目根目录执行；如果使用完整源码仓库路线，请将**整段命令前缀 `node $cli`** 替换为 `npm run godottsx --`（例如 `npm run godottsx -- bundle --project "$project" --sourcemap`），不要只替换 `$cli`，否则会拼出无效的 `node npm ...` 命令。

```powershell
$project = "D:\Projects\Godot TSX Demo"
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"
```

---

## 第一步：创建 TypeScript 组件脚本

如果在第 01 章运行 `install-runtime --with-starter` 时工程里还没有任何 `.ts` 文件，CLI 会先自动生成一个起步脚本 `scripts/HelloGodotTSX.ts`（若工程里已存在任意 `.ts` 文件，`--with-starter` 会跳过生成）。下面我们再创建一个可在 3D 场景中直接观察变换变化的旋转组件 `HelloSpinner`。

你可以在 Godot 编辑器内创建，也可以用独立 CLI 生成模板：

### 方式 A：在 Godot 编辑器内右键新建

1. 在编辑器左下角 **文件系统 (FileSystem)** 面板右键点击 `scripts` 目录，选择 **新建 -> 脚本 (New Script)**。
2. 在弹窗中将 **语言 (Language)** 选择为 **`GodotTSX`**，路径填写 `res://scripts/HelloSpinner.ts`，点击 **创建**。

### 方式 B：使用 CLI 脚手架生成

`new-script` 不传 `--dir` 时默认将脚本生成在 **`scripts/ts/<ClassName>.ts`**（`res://scripts/ts/<ClassName>.ts`）。下面显式传入 `--dir scripts`，生成到 **`scripts/HelloSpinner.ts`**（`res://scripts/HelloSpinner.ts`）：

```powershell
node $cli new-script --project "$project" --name HelloSpinner --base Node3D --dir scripts
```

打开生成的 `scripts/HelloSpinner.ts`，编写以下同时兼容默认 `compact` 与 `speed` 档位的组件代码：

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
    this.owner.position = new Vector3(0, 1, 0);
    console.log(this.greeting);
  }

  // 每渲染帧调用（对应 GDScript 的 _process）
  _process(delta: number): void {
    this.owner.rotateY(this.rotateSpeed * delta);
  }
}
```

### 强类型智能提示（VS Code / TypeScript）

第 01 章初始化生成的 `tsconfig.json` 已将 `"godottsx/godot"` 映射到 `libs/godottsx/types/`（覆盖 Godot 4.6 原生类、枚举、属性与方法签名）。在 VS Code 中打开项目目录即可获得 `Node3D`、`Vector3`、`@gdexport` 等完整补全；新增场景或节点路径后，也可运行 `node $cli codegen --project "$project"` 刷新项目级环境声明。

---

## 第二步：编译脚本、开启增量监听与热重载

开发阶段先执行一次编译，再按需保持增量监听：

```powershell
node $cli bundle --project "$project" --sourcemap
node $cli bundle --project "$project" --sourcemap --watch
```

- 也可以在 Godot 编辑器底部的 **`GodotTSX Studio`** 面板中开启 **“保存自动增量打包”**，替代第二条 `--watch` 命令。
- 每次保存 `.ts` 文件后，CLI 会仅增量更新变更模块对应的 `bundle/` 文件与 SourceMap；若开启了模块级保状态热重载（HMR，详见[断点调试与热重载](./05_debugging_and_hmr.md)），运行中的场景可直接加载新逻辑并保留既有状态。

---

## 第三步：搭建场景、挂载节点、设为默认主场景并验证

1. 在 Godot 编辑器中新建一个 3D 场景，按以下层级摆放节点（保持相机静止，仅让方块节点自身旋转）：
   - 根节点 `Main`（`Node3D`）：保持静止，**不要**把旋转脚本挂在根节点上；
   - 子节点 `SpinnerCube`（`MeshInstance3D`）：分配一个 `BoxMesh`，初始位置保持 `(0, 0, 0)`；
   - 同级子节点 `Camera3D`：放在 `(0, 1, 4)`，默认朝向 `-Z` 正对方块；
   - 同级子节点 `DirectionalLight3D`：提供基础光照便于观察方块旋转。
2. 将 `res://scripts/HelloSpinner.ts` **仅拖拽到子 `SpinnerCube`（`MeshInstance3D`）** 右侧 **检查器 (Inspector)** 底部的 **Script** 槽位。如果误挂到根 `Node3D`，子节点 `Camera3D` 会随方块一起旋转，导致画面里看不出方块在转。
3. 在 Inspector 面板确认可见 `rotateSpeed` 滑条与 `greeting` 文本框，并可按需调参。
4. 将场景保存为 **`res://scenes/main.tscn`**，并在 **项目 -> 项目设置 -> 应用 -> 运行 -> 主场景 (Main Scene)** 中选择 `res://scenes/main.tscn`（同时与 `godottsx.minigame.json` 默认 `mainScene` 对齐，也是 `F5` 与后续导出必需的入口）。
5. 按 **`F5`** 运行主场景（或按 **`F6`** 运行当前场景），按以下**可观察状态**确认生效（不要单靠 `console.log` 判定）：
   - **画面与节点变换变化**：进入运行后，`SpinnerCube` 的位置会立即从 `(0, 0, 0)` 抬升至 `(0, 1, 0)`，并绕 Y 轴持续旋转，而 `Camera3D` 保持静止；在 Godot **远程场景树 (Remote)** 中观察 `SpinnerCube.position.y` 变为 `1.0`、`rotation.y` 随帧持续变化；
   - **零报错与日志辅助确认**：输出面板无脚本或 GDExtension 报错，并打印：

```text
Hello from GodotTSX TypeScript!
```

`install-runtime` 负责安装运行库和 SDK，`bundle` 负责编译生成 `bundle/` 业务产物，插件启用并重启编辑器后才能在界面中使用 `GodotTSX` 脚本语言和 Studio 面板。首次运行失败时，先在项目根执行 `node $cli doctor --project "$project"`，再按 [FAQ 与 CLI 命令参考](./09_faq_and_cli.md) 排查。

---

上一篇：[安装与项目初始化](./01_install.md) ｜ 下一篇：[组件声明、属性导出与信号](./03_component_and_lifecycle.md)
